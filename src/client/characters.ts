import type { CharactersRequest, CharactersResponse, CharactersView, Issue } from '../shared/protocol.ts';
import { CHARACTERS_PATH } from '../shared/protocol.ts';
import type { ConnectionStore } from './connection.ts';
import { readRoster, writeRoster } from './character-cache.ts';
import { isTextKey } from './locales.ts';
import type { TextKey } from './locales.ts';

/** Right-dock tab type holding the resonator list. */
export const CHARACTERS_TAB_ID = '@kitsunex07/dsh-wuwa-assistant/characters';
export const CHARACTERS_TAB_KIND = 'wuthering-waves-characters';

/** A roster answer for the current binding, or the report that there is no session. */
export type CharactersSnapshot = CharactersView | { connected: false; error?: Issue };

export interface CharactersState {
  view: CharactersSnapshot | null;
  busy: boolean;
  error?: TextKey;
  /** When the shown view came from the saved roster instead of a request. */
  cachedAt?: number;
  /**
   * Counts binding changes. A panel opened in an earlier epoch never reopens, even when the
   * account and bound role return to the ones it was opened in.
   */
  bindingEpoch: number;
  /** Failures of the latest update for rows that kept their saved details, keyed by resonator id. */
  updateIssues?: ReadonlyMap<number, Issue>;
}

export interface CharactersStore {
  getSnapshot(): CharactersState;
  subscribe(listener: () => void): () => void;
  /**
   * Show the saved roster, or read the roster once when nothing was saved.
   * Opening the tab never requests character details, and waits for the connection to report a session.
   */
  ensure(): void;
  /** The user's "update all" action: details for every owned resonator. */
  updateAll(): void;
  /** The user's per-row action: details for one resonator. */
  updateOne(id: number): void;
  dispose(): void;
}

type TransportWindow = Window & { __DSH_TRANSPORT__?: { fetch?: typeof fetch } };

async function callHost(payload: CharactersRequest, signal: AbortSignal): Promise<CharactersSnapshot> {
  const transport = (window as TransportWindow).__DSH_TRANSPORT__;
  const path = CHARACTERS_PATH.slice(1);
  const options = {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  };
  const response = await (transport?.fetch ? transport.fetch(path, options) : fetch(path, options));
  const value: CharactersResponse = await response.json();
  if (response.ok && 'connected' in value) return value;
  throw new Error('error' in value ? (value.error?.code ?? 'transport') : 'transport');
}

/** Results of one update, laid over the rows already on screen. */
function merge(view: CharactersView, next: CharactersView): CharactersView {
  const characters = new Map(view.characters.map(item => [item.id, item]));
  const failures = new Map(view.failures.map(item => [item.id, item]));
  for (const item of next.characters) {
    characters.set(item.id, item);
    failures.delete(item.id);
  }
  // A failed update never replaces details that already loaded.
  for (const item of next.failures) if (!characters.has(item.id)) failures.set(item.id, item);
  return {
    connected: true,
    roles: next.roles,
    selected: next.selected,
    order: next.order.length ? next.order : view.order,
    characters: [...characters.values()],
    failures: [...failures.values()],
  };
}

/** What the latest update reported for rows that keep their saved details, keyed by resonator id. */
function keptIssues(view: CharactersView, next: CharactersView): Map<number, Issue> {
  const kept = new Set(view.characters.map(item => item.id));
  const issues = new Map<number, Issue>();
  for (const item of next.failures) if (kept.has(item.id)) issues.set(item.id, item.error);
  return issues;
}

/** Shared resonator roster for the list tab; one request at a time, loaded on first entry. */
export function createCharacters(connection: ConnectionStore): CharactersStore {
  const listeners = new Set<() => void>();
  let state: CharactersState = { view: null, busy: false, bindingEpoch: 0 };
  let active: AbortController | null = null;
  /** Binding the running request was started for; a change makes its answer stale. */
  let generation = 0;
  /** A roster read is waiting for the running request to settle, so the two never overlap. */
  let queued = false;
  let loaded = false;
  /** The list was entered at least once; before that nothing is fetched. */
  let opened = false;
  let disposed = false;
  /** Account and bound role the cached view belongs to; `undefined` until the connection reports one. */
  let binding: string | undefined;

  /** Every binding change counts, so a panel opened before one never reopens on its own. */
  function publish(next: Omit<CharactersState, 'bindingEpoch'>) {
    state = { ...next, bindingEpoch: generation };
    for (const listener of listeners) listener();
  }

  function currentBinding(): string | undefined {
    const view = connection.getSnapshot().view;
    if (!view) return undefined;
    return view.connected ? `${view.account?.id ?? ''}/${view.selected ?? ''}` : 'signed-out';
  }

  // Another account or bound role must never show the previous roster.
  const unsubscribe = connection.subscribe(() => {
    if (connection.getSnapshot().switching) {
      active?.abort();
      generation += 1;
      binding = undefined;
      loaded = false;
      queued = false;
      publish({ view: null, busy: false });
      return;
    }
    const next = currentBinding();
    if (next === undefined) {
      // No session to name a saved roster by: wait for the connection, and show why it could not report one.
      const failure = connection.getSnapshot().error;
      if (opened && failure && !loaded && active === null && state.error !== failure.code) {
        publish({ view: null, busy: false, error: failure.code });
      }
      return;
    }
    if (next === binding) return;
    const first = binding === undefined;
    binding = next;
    if (first) {
      if (opened && active) queued = true;
      else if (opened) void loadForBinding();
      return;
    }
    generation += 1;
    loaded = false;
    // The running request is left alone: the host still counts it as busy, and its answer is
    // dropped below instead of covering the new binding.
    publish({ view: null, busy: active !== null });
    if (opened) {
      if (active) queued = true;
      else void loadForBinding();
    }
  });

  /** Storage key for the roster of the current binding; `undefined` until one exists. */
  function cacheKey(): string | undefined {
    const key = currentBinding();
    return key === undefined || key === 'signed-out' || key.startsWith('local:') ? undefined : key;
  }

  /** Show the saved roster for this binding, or read the roster when nothing was saved yet. */
  async function loadForBinding(): Promise<void> {
    if (disposed || loaded || active !== null) return;
    // The connection has not answered yet, so no saved roster can be named. Its next answer starts
    // this again; reading the roster now would overwrite the saved details with a bare roster.
    if (connection.getSnapshot().view === null) return;
    const key = cacheKey();
    if (!key) {
      request();
      return;
    }
    const cached = await readRoster(key);
    // A request started meanwhile, the binding changed, or the tab closed: the saved answer is stale.
    if (disposed || loaded || active !== null || key !== cacheKey()) return;
    if (!cached) {
      request();
      return;
    }
    loaded = true;
    publish({ view: cached.view, busy: false, cachedAt: cached.savedAt });
  }

  function request() {
    if (disposed || active) return;
    void run({ action: 'list' });
  }

  function apply(next: CharactersSnapshot, kind: 'list' | 'update') {
    if (!next.connected) {
      // The session is gone, so the host dropped the credentials and nothing stays usable.
      loaded = false;
      publish({ view: next, busy: false });
      return;
    }
    const previous = state.view?.connected ? state.view : undefined;
    // An update only replaces the rows it answered for; a list read defines the roster.
    const view = kind === 'update' && previous && previous.selected === next.selected ? merge(previous, next) : next;
    const verification = next.failures.some(failure => failure.error.code === 'upstream-verification');
    loaded = true;
    // Only an update can fail for a row that keeps its details; a list read defines the roster.
    const updateIssues = kind === 'update' ? keptIssues(view, next) : undefined;
    publish({ view, busy: false, error: verification ? 'upstream-verification' : undefined, updateIssues });
    const key = cacheKey();
    if (key && (view.characters.length > 0 || view.failures.length > 0)) {
      void writeRoster(key, {
        savedAt: Date.now(),
        // The cache keeps rows only: no error and no fetch timestamp.
        view: {
          connected: true,
          roles: view.roles,
          selected: view.selected,
          order: view.order,
          characters: view.characters,
          failures: view.failures,
        },
      });
    }
  }

  async function run(payload: CharactersRequest): Promise<void> {
    if (disposed || active) return;
    const controller = new AbortController();
    const startedAt = generation;
    active = controller;
    publish({ ...state, busy: true, error: undefined });
    try {
      const next = await callHost(payload, controller.signal);
      if (disposed || controller.signal.aborted || startedAt !== generation) return;
      apply(next, payload.action);
    } catch (failure) {
      if (disposed || controller.signal.aborted || startedAt !== generation) return;
      const reason = failure instanceof Error ? failure.message : 'transport';
      publish({ ...state, busy: false, error: isTextKey(reason) ? reason : 'transport' });
    } finally {
      if (active === controller) active = null;
      if (queued && !disposed) {
        queued = false;
        void loadForBinding();
      } else if (state.busy && !disposed) {
        publish({ ...state, busy: false });
      }
    }
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    ensure() {
      opened = true;
      // The saved roster is named by the session, so the list starts the connection itself.
      connection.ensure();
      void loadForBinding();
    },
    updateAll() {
      if (disposed || active) return;
      void run({ action: 'update' });
    },
    updateOne(id: number) {
      if (disposed || active) return;
      void run({ action: 'update', ids: [id] });
    },
    dispose() {
      disposed = true;
      unsubscribe();
      active?.abort();
      active = null;
      listeners.clear();
    },
  };
}
