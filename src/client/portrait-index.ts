import { asRecord } from '../shared/protocol.ts';

/**
 * The shared Nanoka portrait index for the panel and the list avatar. Its `IconRolePile` art is
 * the game's own crop with its edge fade. The KuroBBS `portraitUrl` is not used here: it is a
 * landscape card that the panel would have to crop again.
 */

const manifestUrl = 'https://static.nanoka.cc/manifest.json';
const assetRoot = 'https://static.nanoka.cc/assets/ww/';
/** The CDN serves the game's `UI` folder as the asset root, so it is not part of the path. */
const gameRoot = '/Game/Aki/UI/';

function indexUrl(version: string): string {
  return `https://static.nanoka.cc/ww/${version}/character.json`;
}

/**
 * Turn an index `background` path into the image the CDN serves.
 * `/Game/Aki/UI/UIResources/…/T_IconRole_Pile_x_UI.T_IconRole_Pile_x_UI` becomes
 * `https://static.nanoka.cc/assets/ww/UIResources/…/T_IconRole_Pile_x_UI.webp`.
 * @param background - the `background` field of one index entry.
 * @returns the asset URL, or `undefined` for a path this build cannot read.
 */
export function assetUrl(background: string): string | undefined {
  if (!background.startsWith(gameRoot)) return undefined;
  const path = background.slice(gameRoot.length);
  // The Unreal path repeats the asset name after a dot; only the part before it is the asset.
  const dot = path.lastIndexOf('.');
  const asset = dot > 0 ? path.slice(0, dot) : path;
  return asset ? `${assetRoot}${asset}.webp` : undefined;
}

/**
 * Fold a name for comparison: case, spacing, and separator punctuation do not change which
 * resonator it is, while a variant's own suffix stays part of the name.
 * @param name - a name from either side.
 * @returns the comparable form; `秧秧` and `秧秧·玄翎` stay different.
 */
export function normalizeName(name: string): string {
  return name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s·・•\-—_]/g, '');
}

/** Localized names by game id, plus art lookups for entries with a usable background. */
export interface PortraitCatalog {
  names: ReadonlyMap<number, { zh?: string; en?: string }>;
  byId: ReadonlyMap<number, string>;
  /** Folded name to the ids that carry it; more than one means the name alone cannot decide. */
  byName: ReadonlyMap<string, readonly number[]>;
}

/**
 * Read the index into the lookups the panel uses.
 * @param value - the parsed `character.json` body.
 * @returns the catalog; empty when the body is not the expected object.
 */
export function parsePortraitCatalog(value: unknown): PortraitCatalog {
  const byId = new Map<number, string>();
  const byName = new Map<string, number[]>();
  const names = new Map<number, { zh?: string; en?: string }>();
  const entries = asRecord(value);
  if (!entries) return { byId, byName, names };
  for (const [key, entry] of Object.entries(entries)) {
    const id = Number(key);
    const record = asRecord(entry);
    if (!Number.isInteger(id) || !record) continue;
    const zh = typeof record.zh === 'string' ? record.zh : undefined;
    const en = typeof record.en === 'string' ? record.en : undefined;
    if (zh || en) names.set(id, { zh, en });
    const background = typeof record.background === 'string' ? record.background : undefined;
    const url = background ? assetUrl(background) : undefined;
    if (!url) continue;
    byId.set(id, url);
    for (const name of [zh, en]) {
      if (!name) continue;
      const folded = normalizeName(name);
      const ids = byName.get(folded);
      if (!ids) byName.set(folded, [id]);
      else if (!ids.includes(id)) ids.push(id);
    }
  }
  return { byId, byName, names };
}

/**
 * The art for one roster row.
 *
 * The game id decides first, so same-name entries such as the two `漂泊者·导电` rows keep their
 * own art. A name is used only when it belongs to exactly one entry, so `秧秧·玄翎` never falls
 * back to `秧秧` and an ambiguous name stays without art.
 * @param catalog - the loaded index.
 * @param id - the resonator's game id.
 * @param name - the name the roster shows.
 * @returns the asset URL, or `undefined` when the index has no unambiguous art for the row.
 */
export function portraitUrl(catalog: PortraitCatalog, id: number, name: string): string | undefined {
  const direct = catalog.byId.get(id);
  if (direct) return direct;
  const ids = catalog.byName.get(normalizeName(name));
  return ids?.length === 1 ? catalog.byId.get(ids[0]) : undefined;
}

export interface PortraitIndexState {
  status: 'idle' | 'loading' | 'ready' | 'failed';
  /** Nanoka game-data version the catalog came from; also scopes the artwork cache. */
  version?: string;
  catalog?: PortraitCatalog;
}

export interface PortraitIndexStore {
  getSnapshot(): PortraitIndexState;
  subscribe(listener: () => void): () => void;
  /** Load the index once for the session. The roster starts it so the first panel open waits less. */
  ensure(): void;
  dispose(): void;
}

async function readJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) throw new Error('portrait index');
  return response.json();
}

/** One shared index for the client: one request chain at a time, kept for the session. */
export function createPortraitIndex(): PortraitIndexStore {
  const listeners = new Set<() => void>();
  let state: PortraitIndexState = { status: 'idle' };
  let active: Promise<void> | undefined;
  let disposed = false;

  function publish(next: PortraitIndexState) {
    state = next;
    for (const listener of listeners) listener();
  }

  async function load(): Promise<void> {
    const manifest = asRecord(await readJson(manifestUrl));
    const version = asRecord(manifest?.ww)?.live;
    if (typeof version !== 'string' || !version) throw new Error('portrait manifest');
    publish({ status: 'ready', version, catalog: parsePortraitCatalog(await readJson(indexUrl(version))) });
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
      if (disposed || active || state.status === 'ready') return;
      publish({ status: 'loading' });
      active = load()
        .catch(() => {
          if (!disposed) publish({ status: 'failed' });
        })
        .finally(() => {
          active = undefined;
        });
    },
    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
}
