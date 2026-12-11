import type { DatabaseSync } from 'node:sqlite';
import {
  COVERAGE_KEEP,
  dropCoverage,
  dropStaleRemote,
  dropVersions,
  enforceBudget,
  openStore,
  readRemote,
  writeCoverage,
  writeNanoka,
  writeRemote,
  writeWiki,
} from './store.ts';
import type { Kind, NanokaRow } from './store.ts';
import type { DbText } from './text.ts';
import {
  detailUrl,
  indexUrl,
  MANIFEST_URL,
  readDetailName,
  readIndexEntry,
  readManifest,
  readWikiPage,
  readWikiSearch,
  request,
  resolveVersion,
  sonataUrl,
  wikiPageUrl,
  wikiRevisionsUrl,
  wikiSearchUrl,
} from './upstream.ts';
import type { FetchLike, Manifest } from './upstream.ts';

const MANIFEST_TTL = 15 * 60_000;
const DATA_TTL = 12 * 60 * 60_000;
const WIKI_TTL = 24 * 60 * 60_000;
const REMOTE_MAX_AGE = 7 * 24 * 60 * 60_000;
const CONCURRENCY = 4;
const WIKI_SEARCH_LIMIT = 2;
const WIKI_KEEP = 200;

export type Selector =
  | { source: 'nanoka'; kind: Kind; ids?: string[]; indexOnly?: boolean }
  | { source: 'wiki'; text: string };

interface LoadState {
  lang: string;
  signal: AbortSignal;
  notice(message: string): void;
  manifest?: Manifest;
}

interface FetchFailure {
  kind: 'failed';
  message: string;
}

type FetchOutcome =
  | { kind: 'payload'; status: number; body: string }
  | { kind: 'unchanged'; status: number; body?: string }
  | { kind: 'missing'; status: number }
  | FetchFailure;

interface CacheOptions {
  file: string;
  now: () => number;
  fetch?: FetchLike;
  budgetBytes: number;
  t: DbText;
}

function reasonText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KiB`;
}

/** Limit how many requests of one load run at the same time. */
async function pool<T>(items: readonly T[], limit: number, run: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const item = items[next];
      next += 1;
      if (item === undefined) return;
      await run(item);
    }
  });
  await Promise.all(runners);
}

export function createCache({ file, now, fetch, budgetBytes, t }: CacheOptions) {
  let db: DatabaseSync | undefined;

  function store(): DatabaseSync {
    db ??= openStore(file);
    return db;
  }

  async function fetchUrl(state: LoadState, url: string, ttl: number, keepBody = false): Promise<FetchOutcome> {
    const database = store();
    const cached = readRemote(database, url);
    const checkedAt = cached === undefined ? Number.NaN : Date.parse(cached.checkedAt);
    if (cached !== undefined && Number.isFinite(checkedAt) && now() - checkedAt >= 0 && now() - checkedAt < ttl) {
      return { kind: 'unchanged', status: cached.status, body: cached.body };
    }
    const headers: Record<string, string> = {};
    if (cached?.status === 200) {
      if (cached.etag) headers['if-none-match'] = cached.etag;
      if (cached.lastModified) headers['if-modified-since'] = cached.lastModified;
    }
    try {
      const result = await request(url, { signal: state.signal, fetch, headers });
      const stamp = new Date(now()).toISOString();
      if (result.status === 304 && cached !== undefined) {
        writeRemote(database, { ...cached, checkedAt: stamp });
        return { kind: 'unchanged', status: 200, body: cached.body };
      }
      if (result.status === 200 && result.body !== undefined) {
        writeRemote(database, {
          url,
          etag: result.etag,
          lastModified: result.lastModified,
          checkedAt: stamp,
          status: 200,
          body: keepBody ? result.body : undefined,
        });
        return { kind: 'payload', status: 200, body: result.body };
      }
      writeRemote(database, { url, checkedAt: stamp, status: result.status });
      return { kind: 'missing', status: result.status };
    } catch (error) {
      if (state.signal.aborted) throw error;
      // A transient failure keeps whatever the cache already holds.
      return { kind: 'failed', message: reasonText(error) };
    }
  }

  async function loadManifest(state: LoadState): Promise<Manifest | undefined> {
    const outcome = await fetchUrl(state, MANIFEST_URL, MANIFEST_TTL, true);
    const body = outcome.kind === 'payload' ? outcome.body : outcome.kind === 'unchanged' ? outcome.body : undefined;
    if (outcome.kind === 'failed') {
      state.notice(t('manifestUnavailable', { reason: outcome.message }));
    } else if (outcome.kind === 'missing') {
      state.notice(t('manifestStatus', { status: outcome.status }));
    }
    const fallback = body ?? readRemote(store(), MANIFEST_URL)?.body;
    if (fallback === undefined) return;
    try {
      const manifest = readManifest(fallback);
      if (manifest === undefined) {
        state.notice(t('manifestVersions'));
        return;
      }
      state.manifest = manifest;
      return manifest;
    } catch (error) {
      state.notice(t('manifestUnreadable', { reason: reasonText(error) }));
    }
  }

  async function resolveVersionFor(state: LoadState, requested: string): Promise<string> {
    const manifest = state.manifest ?? (await loadManifest(state));
    if (manifest === undefined) {
      if (requested !== 'live' && requested !== 'latest') return requested;
      throw new Error(t('versionUnresolved', { version: requested }));
    }
    const version = resolveVersion(manifest, requested);
    if (version === undefined) {
      throw new Error(t('versionUnknown', { version: requested, versions: manifest.available.join(', ') }));
    }
    return version;
  }

  async function readIndex(
    state: LoadState,
    version: string,
    kind: Kind,
  ): Promise<{ ids: string[]; names: Map<string, string> }> {
    const url = indexUrl(version, kind);
    // The index file is language independent, so its body is kept to build rows
    // for another language without downloading it again.
    const outcome = await fetchUrl(state, url, DATA_TTL, true);
    const body = outcome.kind === 'payload' ? outcome.body : outcome.kind === 'unchanged' ? outcome.body : undefined;
    if (body !== undefined) {
      try {
        const parsed = JSON.parse(body) as Record<string, unknown>;
        const stamp = new Date(now()).toISOString();
        const rows: NanokaRow[] = [];
        for (const [id, entry] of Object.entries(parsed)) {
          if (!/^\d+$/.test(id)) continue;
          rows.push({
            version,
            lang: state.lang,
            kind,
            id,
            level: 'index',
            name: readIndexEntry(entry, state.lang).name,
            url,
            data: JSON.stringify(entry),
            fetchedAt: stamp,
          });
        }
        writeNanoka(store(), rows);
      } catch (error) {
        state.notice(t('indexUnreadable', { kind, reason: reasonText(error) }));
      }
    } else if (outcome.kind === 'failed') {
      state.notice(t('indexUnavailable', { kind, reason: outcome.message }));
    } else if (outcome.kind === 'missing') {
      state.notice(t('indexStatus', { kind, status: outcome.status }));
    }
    const rows = store()
      .prepare('SELECT id, name FROM nanoka WHERE version = ? AND lang = ? AND kind = ? AND level = ? ORDER BY id')
      .all(version, state.lang, kind, 'index');
    const names = new Map<string, string>();
    for (const row of rows) {
      if (row.name !== null) names.set(String(row.id), String(row.name));
    }
    return { ids: rows.map(row => String(row.id)), names };
  }

  async function writeSonata(state: LoadState, version: string, ids: readonly string[] | undefined): Promise<number> {
    const url = sonataUrl(version, state.lang);
    const outcome = await fetchUrl(state, url, DATA_TTL, true);
    const body = outcome.kind === 'payload' ? outcome.body : outcome.kind === 'unchanged' ? outcome.body : undefined;
    if (body !== undefined) {
      try {
        const parsed = JSON.parse(body) as Record<string, unknown>;
        const stamp = new Date(now()).toISOString();
        const rows: NanokaRow[] = [];
        for (const [key, entry] of Object.entries(parsed)) {
          const id = String((entry as { id?: unknown } | null)?.id ?? key);
          if (ids !== undefined && !ids.includes(id)) continue;
          rows.push({
            version,
            lang: state.lang,
            kind: 'sonata',
            id,
            level: 'detail',
            name: (entry as { name?: string } | null)?.name,
            url,
            data: JSON.stringify(entry),
            fetchedAt: stamp,
          });
        }
        writeNanoka(store(), rows);
      } catch (error) {
        state.notice(t('sonataUnreadable', { reason: reasonText(error) }));
      }
    } else if (outcome.kind === 'failed') {
      state.notice(t('sonataUnavailable', { reason: outcome.message }));
    } else if (outcome.kind === 'missing') {
      state.notice(t('sonataStatus', { status: outcome.status }));
    }
    return countDetails(version, state.lang, 'sonata');
  }

  function countDetails(version: string, lang: string, kind: Kind): number {
    const row = store()
      .prepare('SELECT count(*) AS total FROM nanoka WHERE version = ? AND lang = ? AND kind = ? AND level = ?')
      .get(version, lang, kind, 'detail');
    return Number(row?.total ?? 0);
  }

  async function ensureKind(
    state: LoadState,
    version: string,
    selector: { kind: Kind; ids?: string[]; indexOnly?: boolean },
  ): Promise<void> {
    const { kind, ids, indexOnly } = selector;
    const scope = indexOnly
      ? `nanoka:${kind}:index`
      : ids === undefined
        ? `nanoka:${kind}`
        : `nanoka:${kind}:${ids.join(',')}`;
    if (kind === 'sonata') {
      const records = await writeSonata(state, version, ids);
      writeCoverage(store(), {
        source: 'nanoka',
        version,
        lang: state.lang,
        kind,
        scope,
        complete: ids === undefined && records > 0,
        records,
        note: 'single localized file',
        updatedAt: new Date(now()).toISOString(),
      });
      return;
    }

    const index = await readIndex(state, version, kind);
    if (indexOnly === true) {
      // No detail request at all: names and IDs come from the index alone.
      writeCoverage(store(), {
        source: 'nanoka',
        version,
        lang: state.lang,
        kind,
        scope,
        complete: false,
        records: index.ids.length,
        note: 'index only',
        updatedAt: new Date(now()).toISOString(),
      });
      return;
    }
    const wanted = ids ?? index.ids;
    for (const id of ids ?? []) {
      if (!index.ids.includes(id)) state.notice(t('indexMissingEntity', { version, kind, id }));
    }
    const problems: string[] = [];
    await pool(wanted, CONCURRENCY, async id => {
      const url = detailUrl(version, state.lang, kind, id);
      const outcome = await fetchUrl(state, url, DATA_TTL);
      if (outcome.kind === 'payload') {
        try {
          const data: unknown = JSON.parse(outcome.body);
          writeNanoka(store(), [
            {
              version,
              lang: state.lang,
              kind,
              id,
              level: 'detail',
              name: readDetailName(data).name ?? index.names.get(id),
              url,
              data: outcome.body,
              fetchedAt: new Date(now()).toISOString(),
            },
          ]);
        } catch (error) {
          problems.push(id);
          state.notice(t('detailUnreadable', { kind, id, reason: reasonText(error) }));
        }
      } else if (outcome.kind === 'missing') {
        problems.push(id);
      } else if (outcome.kind === 'failed') {
        problems.push(id);
        state.notice(t('detailUnavailable', { kind, id, reason: outcome.message }));
      }
    });
    if (problems.length > 0) {
      state.notice(t('detailMissing', { version, kind, ids: problems.slice(0, 5).join(', ') }));
    }
    writeCoverage(store(), {
      source: 'nanoka',
      version,
      lang: state.lang,
      kind,
      scope,
      // A failed or missing record makes the snapshot incomplete, not the opposite.
      complete: ids === undefined && problems.length === 0 && wanted.length > 0,
      records:
        ids === undefined ? countDetails(version, state.lang, kind) : countLoaded(version, state.lang, kind, wanted),
      note: problems.length > 0 ? `incomplete: ${problems.length}` : undefined,
      updatedAt: new Date(now()).toISOString(),
    });
  }

  function countLoaded(version: string, lang: string, kind: Kind, ids: readonly string[]): number {
    if (ids.length === 0) return 0;
    const placeholders = ids.map(() => '?').join(', ');
    const row = store()
      .prepare(
        `SELECT count(*) AS total FROM nanoka WHERE version = ? AND lang = ? AND kind = ? AND level = 'detail' AND id IN (${placeholders})`,
      )
      .get(version, lang, kind, ...ids);
    return Number(row?.total ?? 0);
  }

  async function loadWikiTitle(state: LoadState, title: string): Promise<'loaded' | 'cached' | 'missing' | 'failed'> {
    const lang = 'zh';
    const url = wikiRevisionsUrl(lang, title);
    const outcome = await fetchUrl(state, url, WIKI_TTL);
    if (outcome.kind === 'unchanged') return outcome.status === 200 ? 'cached' : 'missing';
    if (outcome.kind === 'failed') {
      state.notice(t('wikiUnavailable', { title, reason: outcome.message }));
      return 'failed';
    }
    if (outcome.kind === 'missing') return 'missing';
    const page = readWikiPage(outcome.body);
    if (page === undefined) {
      // Remember the miss without claiming the page exists.
      writeRemote(store(), { url, checkedAt: new Date(now()).toISOString(), status: 404 });
      return 'missing';
    }
    writeWiki(store(), {
      lang,
      title: page.title,
      pageid: page.pageid,
      revision: page.revision,
      revisionAt: page.revisionAt,
      url: wikiPageUrl(lang, page.title),
      data: JSON.stringify({
        title: page.title,
        pageid: page.pageid,
        revid: page.revision,
        timestamp: page.revisionAt,
        wikitext: page.wikitext,
      }),
      fetchedAt: new Date(now()).toISOString(),
    });
    return 'loaded';
  }

  async function ensureWiki(state: LoadState, text: string): Promise<void> {
    const direct = await loadWikiTitle(state, text);
    let loaded = direct === 'loaded' || direct === 'cached' ? 1 : 0;
    if (direct === 'loaded' || direct === 'cached') {
      writeCoverage(store(), {
        source: 'wiki',
        version: 'page',
        lang: 'zh',
        kind: 'page',
        scope: `wiki:${text}`,
        complete: false,
        records: 1,
        note: 'exact title',
        updatedAt: new Date(now()).toISOString(),
      });
      return;
    }
    const url = wikiSearchUrl('zh', text, WIKI_SEARCH_LIMIT);
    const outcome = await fetchUrl(state, url, WIKI_TTL);
    if (outcome.kind === 'failed') {
      state.notice(t('wikiSearchUnavailable', { reason: outcome.message }));
    } else if (outcome.kind === 'payload') {
      const titles = readWikiSearch(outcome.body);
      for (const title of titles.slice(0, WIKI_SEARCH_LIMIT)) {
        const result = await loadWikiTitle(state, title);
        if (result === 'loaded' || result === 'cached') loaded += 1;
      }
      if (titles.length === 0) state.notice(t('wikiSearchEmpty', { text }));
      else state.notice(t('wikiSearchMatch', { text, titles: titles.slice(0, WIKI_SEARCH_LIMIT).join(', ') }));
    }
    writeCoverage(store(), {
      source: 'wiki',
      version: 'page',
      lang: 'zh',
      kind: 'page',
      scope: `wiki:${text}`,
      complete: false,
      records: loaded,
      note: loaded > 0 ? 'matched by search' : 'no page',
      updatedAt: new Date(now()).toISOString(),
    });
  }

  function maintain(version: string | undefined, state: LoadState): void {
    const database = store();
    const keep = new Set<string>();
    if (version !== undefined) keep.add(version);
    if (state.manifest) {
      keep.add(state.manifest.live);
      keep.add(state.manifest.latest);
    }
    if (keep.size > 0) dropVersions(database, [...keep]);
    dropStaleRemote(database, new Date(now() - REMOTE_MAX_AGE).toISOString());
    dropCoverage(database, COVERAGE_KEEP);
    const outcome = enforceBudget(database, file, {
      budget: budgetBytes,
      keepWiki: WIKI_KEEP,
      remoteCutoff: new Date(now() - REMOTE_MAX_AGE).toISOString(),
      protectVersions: keep.size > 0 ? [...keep] : undefined,
    });
    if (!outcome.withinBudget) {
      state.notice(t('budgetOverage', { size: formatBytes(outcome.sizeBytes), budget: formatBytes(budgetBytes) }));
    }
  }

  return {
    async load(
      selectors: readonly Selector[],
      requested: string,
      lang: string,
      signal: AbortSignal,
      notices: string[],
    ) {
      const state: LoadState = { lang, signal, notice: message => notices.push(message) };
      let version: string | undefined;
      for (const selector of selectors) {
        if (selector.source !== 'nanoka') continue;
        version ??= await resolveVersionFor(state, requested);
        await ensureKind(state, version, selector);
      }
      for (const selector of selectors) {
        if (selector.source === 'wiki') await ensureWiki(state, selector.text);
      }
      // Reclaim after either source, so a wiki-only workload also stays bounded.
      maintain(version, state);
    },
    open: store,
    dispose(): void {
      db?.close();
      db = undefined;
    },
  };
}
