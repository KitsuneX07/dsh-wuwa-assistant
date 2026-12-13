import { API_PATH, asRecord, CHARACTERS_PATH, checkInClock } from '../shared/protocol.ts';
import { DEVELOPMENT_PATH, MAX_IMPORT_BYTES } from '../shared/development.ts';
import { createDevelopment } from './development/service.ts';
import { localCharacters, localConnection, readState } from './development/store.ts';
import { createAccount, issue } from './account.ts';
import type { Credentials } from './grant.ts';
import { KuroError } from './kuro.ts';
import { COMBAT_PATH } from '../shared/combat/editor.ts';
import { createEditor } from './combat/editor.ts';

export const inject = ['connection', 'credentials'];

type Disposer = () => void | Promise<void>;

export interface ConnectionRoute {
  path: string;
  methods: readonly ['POST'];
  requestBody: 'streaming';
  fetch(request: Request): Promise<Response>;
}

export interface HostContext {
  effect(setup: () => Disposer): void;
  connection: { fetch: { register(route: ConnectionRoute): Disposer } };
  credentials: Credentials;
}

function json(value: unknown, status = 200): Response {
  return Response.json(value, { status, headers: { 'cache-control': 'no-store' } });
}

async function readInput(request: Request, limit: number): Promise<Record<string, unknown>> {
  if (request.headers.get('content-type')?.split(';', 1)[0] !== 'application/json' || !request.body) {
    throw new KuroError('invalid-input');
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        // The carrier drains the rest once the handler returns.
        void reader.cancel().catch(() => {});
        throw new KuroError('invalid-input');
      }
      text += decoder.decode(value, { stream: true });
    }
    const input = asRecord(JSON.parse(text + decoder.decode()));
    if (input) return input;
  } catch {
    request.signal.throwIfAborted();
  } finally {
    reader.releaseLock();
  }
  throw new KuroError('invalid-input');
}

export function apply(ctx: HostContext): void {
  const lifecycle = new AbortController();
  const account = createAccount(ctx.credentials);
  let source = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  let background: Promise<void> | undefined;
  let operating = false;

  function schedule(time?: string) {
    clearTimeout(timer);
    if (!time || lifecycle.signal.aborted) return;
    const now = Date.now();
    const { day } = checkInClock();
    const target = Date.parse(`${day}T${time}:00+08:00`);
    const delay = target > now ? target - now : target + 86400_000 - now;
    timer = setTimeout(startCheckIn, delay).unref();
  }

  function startCheckIn() {
    const signal = source.signal;
    if (signal.aborted) return;
    if (operating) {
      timer = setTimeout(startCheckIn, 1000).unref();
      return;
    }
    background = (async () => {
      try {
        if (readState().local) return;
        const view = await account.checkIn(signal);
        if (!signal.aborted) schedule(view.connected ? view.checkIn?.time : undefined);
      } catch (error) {
        if (!signal.aborted) console.warn('[wuwa-assistant] check-in', issue(error).code);
      }
    })();
  }

  const development = createDevelopment(ctx.credentials, () => {
    source.abort();
    source = new AbortController();
    account.dispose();
    clearTimeout(timer);
    startCheckIn();
  });

  function register(
    path: string,
    operate: (input: Record<string, unknown>, signal: AbortSignal) => Promise<unknown>,
  ): void {
    let busy: AbortSignal | undefined;
    ctx.effect(() =>
      ctx.connection.fetch.register({
        path,
        methods: ['POST'],
        requestBody: 'streaming',
        async fetch(request) {
          const generation = path === DEVELOPMENT_PATH ? lifecycle.signal : source.signal;
          const signal = AbortSignal.any([request.signal, lifecycle.signal, generation]);
          try {
            const input = await readInput(
              request,
              path === DEVELOPMENT_PATH ? MAX_IMPORT_BYTES + 4096 : path === COMBAT_PATH ? 2 * 1024 * 1024 : 8192,
            );
            signal.throwIfAborted();
            if (busy === generation) throw new KuroError('busy');
            busy = generation;
            try {
              const result = await operate(input, signal);
              signal.throwIfAborted();
              return json(result);
            } finally {
              if (busy === generation) busy = undefined;
            }
          } catch (error) {
            if (signal.aborted) return json({ error: { code: 'cancelled' } }, 408);
            const failure = issue(error);
            return json({ error: failure }, failure.code === 'cancelled' ? 408 : failure.code === 'busy' ? 409 : 400);
          }
        },
      }),
    );
  }

  register(DEVELOPMENT_PATH, development.run);
  register(COMBAT_PATH, createEditor(ctx.credentials, lifecycle.signal));
  register(API_PATH, async (input, signal) => {
    const state = readState();
    if (state.local) return localConnection(state, input);
    operating = true;
    try {
      await background;
      signal.throwIfAborted();
      const view = await account.operate(input, signal);
      signal.throwIfAborted();
      if ('connected' in view) {
        if (!view.connected || input.action === 'schedule-check-in') {
          schedule(view.connected ? view.checkIn?.time : undefined);
        }
        if (input.action !== 'check-in' && input.action !== 'schedule-check-in' && input.action !== 'check-in-status') {
          development.remember(view);
        }
      }
      return view;
    } finally {
      operating = false;
    }
  });
  register(CHARACTERS_PATH, async (input, signal) => {
    const action = input.action;
    if (action !== 'list' && action !== 'update') throw new KuroError('invalid-input');
    let ids: number[] | undefined;
    if (action === 'update' && input.ids !== undefined) {
      if (!Array.isArray(input.ids) || input.ids.some(id => typeof id !== 'number' || !Number.isInteger(id))) {
        throw new KuroError('invalid-input');
      }
      ids = input.ids as number[];
    }
    const state = readState();
    if (state.local) return localCharacters(state, action, ids);
    return account.characters(action, ids, signal);
  });
  startCheckIn();
  ctx.effect(() => () => {
    clearTimeout(timer);
    source.abort();
    lifecycle.abort();
    account.dispose();
  });
}
