/** The read-only `wuwa_db` tool mounted by the wuwa assistant preset. */
import { existsSync } from 'node:fs';
import en from '../../../locale/en.json' with { type: 'json' };
import zh from '../../../locale/zh.json' with { type: 'json' };
import { checkStatement, MAX_BYTES, MAX_ROWS, QUERY_TIMEOUT, runReadOnlyQuery } from './query.ts';
import {
  BUDGET_BYTES,
  COVERAGE_KEEP,
  databaseFile,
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
const DEFAULT_MAX_ROWS = 20;
const CONCURRENCY = 4;
const MAX_LOAD = 8;
const WIKI_SEARCH_LIMIT = 2;
const TOOL_TIMEOUT = 180_000;
const WIKI_KEEP = 200;
const LANGS = ['zh', 'en', 'ja', 'ko'] as const;
const KINDS: readonly Kind[] = ['character', 'weapon', 'echo', 'sonata'];

type Dictionary = typeof zh.messages.wuwaDb;

export interface ToolRun {
  signal: AbortSignal;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  output: {
    schema: Record<string, unknown>;
    render(args: unknown, value: ToolValue): { type: 'text'; text: string }[];
  };
  timeoutMs?: number;
  execute(args: unknown, exec: ToolRun): Promise<ToolValue>;
}

export interface ToolsContext {
  effect(setup: () => () => void): void;
  tools: { register(definition: ToolDefinition): () => void };
}

export interface WuwaDbOptions {
  home?: string;
  fetch?: FetchLike;
  now?: () => number;
  locale?: string;
  budgetBytes?: number;
}

type Selector =
  | { source: 'nanoka'; kind: Kind; ids?: string[]; indexOnly?: boolean }
  | { source: 'wiki'; text: string };

interface Input {
  operation: 'describe' | 'query';
  sql?: string;
  load: Selector[];
  version: string;
  lang: string;
  maxRows: number;
}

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

export interface ToolValue {
  operation: 'describe' | 'query';
  contract?: string;
  statement?: string;
  columns?: string[];
  rows?: unknown[][];
  rowCount?: number;
  truncated?: boolean;
  elapsedMs?: number;
  coverage: string[];
  notices: string[];
}

const PARAMETERS = {
  type: 'object',
  properties: {
    operation: { type: 'string', enum: ['describe', 'query'] },
    sql: { type: 'string' },
    load: { type: 'array', items: { type: 'string' } },
    version: { type: 'string' },
    lang: { type: 'string', enum: [...LANGS] },
    maxRows: { type: 'integer' },
  },
  required: ['operation'],
  additionalProperties: false,
} as const;

const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    operation: { type: 'string', enum: ['describe', 'query'] },
    contract: { type: 'string' },
    statement: { type: 'string' },
    columns: { type: 'array', items: { type: 'string' } },
    rows: { type: 'array', items: { type: 'array' } },
    rowCount: { type: 'integer' },
    truncated: { type: 'boolean' },
    elapsedMs: { type: 'integer' },
    coverage: { type: 'array', items: { type: 'string' } },
    notices: { type: 'array', items: { type: 'string' } },
  },
  required: ['operation', 'coverage', 'notices'],
  additionalProperties: false,
} as const;

function dictionary(locale: string): Dictionary {
  return locale.toLowerCase().startsWith('zh') ? zh.messages.wuwaDb : (en.messages.wuwaDb as Dictionary);
}

function reasonText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KiB`;
}

function readInput(raw: unknown): Input {
  const args = (raw ?? {}) as Record<string, unknown>;
  const operation = args.operation;
  if (operation !== 'describe' && operation !== 'query') {
    throw new Error('operation must be describe or query');
  }
  const unknown = Object.keys(args).filter(key => !Object.hasOwn(PARAMETERS.properties, key));
  if (unknown.length > 0) throw new Error(`unknown argument ${unknown.join(', ')}`);
  const input: Input = {
    operation,
    load: [],
    version: 'live',
    lang: 'zh',
    maxRows: DEFAULT_MAX_ROWS,
  };
  if (args.load !== undefined) {
    if (!Array.isArray(args.load) || args.load.some(item => typeof item !== 'string')) {
      throw new Error('load must be an array of selectors such as "nanoka:character:1204" or "wiki:频整器"');
    }
    if (args.load.length > MAX_LOAD) throw new Error(`load accepts at most ${MAX_LOAD} selectors`);
    input.load = args.load.map(item => parseSelector(item as string));
  }
  if (args.version !== undefined) {
    if (typeof args.version !== 'string' || !/^[\w.+-]{1,32}$/.test(args.version)) {
      throw new Error('version must be live, latest, or a version listed by the Nanoka manifest');
    }
    input.version = args.version;
  }
  if (args.lang !== undefined) {
    if (typeof args.lang !== 'string' || !LANGS.includes(args.lang as (typeof LANGS)[number])) {
      throw new Error(`lang must be one of ${LANGS.join(', ')}`);
    }
    input.lang = args.lang;
  }
  if (args.maxRows !== undefined) {
    if (typeof args.maxRows !== 'number' || !Number.isInteger(args.maxRows) || args.maxRows < 1) {
      throw new Error('maxRows must be a positive integer');
    }
    input.maxRows = Math.min(args.maxRows, MAX_ROWS);
  }
  if (operation === 'query') {
    if (typeof args.sql !== 'string') throw new Error('sql is required when operation is query');
    const refusal = checkStatement(args.sql);
    if (refusal !== undefined) throw new Error(`sql refused: ${refusal}`);
    input.sql = args.sql;
  }
  return input;
}

/** Parse one `load` selector into the range it names. */
export function parseSelector(value: string): Selector {
  const text = value.trim();
  const separator = text.indexOf(':');
  if (separator < 0) throw new Error(`load selector "${value}" must start with nanoka: or wiki:`);
  const source = text.slice(0, separator);
  const rest = text.slice(separator + 1).trim();
  if (source === 'wiki') {
    if (rest.length === 0 || rest.length > 200) throw new Error('wiki selectors need a page title or search text');
    return { source: 'wiki', text: rest };
  }
  if (source !== 'nanoka') throw new Error(`unknown load source "${source}": use nanoka or wiki`);
  const [rawKind, target, ...trailing] = rest.split(':');
  if (trailing.length > 0) throw new Error(`load selector "${value}" has too many parts`);
  const kind = KINDS.find(candidate => candidate === rawKind);
  if (kind === undefined) throw new Error(`unknown Nanoka kind "${rawKind}": use ${KINDS.join(', ')}`);
  if (target === undefined) return { source: 'nanoka', kind };
  if (target === 'index') {
    if (kind === 'sonata') {
      throw new Error('sonata has no index level: the localized file holds every set, so use nanoka:sonata');
    }
    return { source: 'nanoka', kind, indexOnly: true };
  }
  if (!/^\d{1,12}$/.test(target)) {
    throw new Error(`load selector "${value}" needs a numeric entity ID or "index"`);
  }
  return { source: 'nanoka', kind, ids: [target] };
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

export function createWuwaDb(options: WuwaDbOptions = {}) {
  const file = databaseFile(options.home);
  const now = options.now ?? Date.now;
  const budgetBytes = options.budgetBytes ?? BUDGET_BYTES;
  const text = dictionary(options.locale ?? Intl.DateTimeFormat().resolvedOptions().locale);
  let db: ReturnType<typeof openStore> | undefined;
  const store = () => (db ??= openStore(file));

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
      const result = await request(url, { signal: state.signal, fetch: options.fetch, headers });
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
      state.notice(`Nanoka manifest unavailable (${outcome.message}); using the last cached copy`);
    } else if (outcome.kind === 'missing') {
      state.notice(`Nanoka manifest returned HTTP ${outcome.status}`);
    }
    const fallback = body ?? readRemote(store(), MANIFEST_URL)?.body;
    if (fallback === undefined) return;
    try {
      const manifest = readManifest(fallback);
      state.manifest = manifest;
      return manifest;
    } catch (error) {
      state.notice(`Nanoka manifest unreadable: ${reasonText(error)}`);
    }
  }

  async function resolveVersionFor(state: LoadState, requested: string): Promise<string> {
    const manifest = state.manifest ?? (await loadManifest(state));
    if (manifest === undefined) {
      if (requested !== 'live' && requested !== 'latest') return requested;
      throw new Error(
        `cannot resolve the Nanoka "${requested}" version: the manifest is unreachable and no version was given`,
      );
    }
    return resolveVersion(manifest, requested);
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
        state.notice(`Nanoka ${kind} index unreadable: ${reasonText(error)}`);
      }
    } else if (outcome.kind === 'failed') {
      state.notice(`Nanoka ${kind} index unavailable (${outcome.message})`);
    } else if (outcome.kind === 'missing') {
      state.notice(`Nanoka ${kind} index returned HTTP ${outcome.status}`);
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
        state.notice(`Nanoka sonata data unreadable: ${reasonText(error)}`);
      }
    } else if (outcome.kind === 'failed') {
      state.notice(`Nanoka sonata data unavailable (${outcome.message})`);
    } else if (outcome.kind === 'missing') {
      state.notice(`Nanoka sonata data returned HTTP ${outcome.status}`);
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
      if (!index.ids.includes(id)) state.notice(`the ${version} ${kind} index has no entity ${id}`);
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
          state.notice(`Nanoka ${kind} ${id} unreadable: ${reasonText(error)}`);
        }
      } else if (outcome.kind === 'missing') {
        problems.push(id);
      } else if (outcome.kind === 'failed') {
        problems.push(id);
        state.notice(`Nanoka ${kind} ${id} unavailable (${outcome.message})`);
      }
    });
    if (problems.length > 0) {
      state.notice(`Nanoka ${version} is missing ${kind} detail for ${problems.slice(0, 5).join(', ')}`);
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
      state.notice(`wiki ${title} unavailable (${outcome.message})`);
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
      state.notice(`wiki search unavailable (${outcome.message})`);
    } else if (outcome.kind === 'payload') {
      const titles = readWikiSearch(outcome.body);
      for (const title of titles.slice(0, WIKI_SEARCH_LIMIT)) {
        const result = await loadWikiTitle(state, title);
        if (result === 'loaded' || result === 'cached') loaded += 1;
      }
      if (titles.length === 0) state.notice(`wiki has no page or search hit for "${text}"`);
      else state.notice(`wiki matched "${text}" by search: ${titles.slice(0, WIKI_SEARCH_LIMIT).join(', ')}`);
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

  function maintain(versions: readonly string[], state: LoadState): void {
    const database = store();
    const keep = new Set(versions);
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
      state.notice(
        `the cache is ${formatBytes(outcome.sizeBytes)}, over its ${formatBytes(budgetBytes)} budget: the records this query needs were kept, so the cache stays above budget until more data can be evicted`,
      );
    }
  }

  async function readCoverage(): Promise<string[]> {
    if (!existsSync(file)) return [];
    const outcome = await runReadOnlyQuery(
      file,
      'SELECT source, version, lang, kind, scope, complete, records, note FROM coverage ORDER BY updated_at DESC LIMIT 20',
      { maxRows: 20, timeoutMs: 2_000 },
    );
    if (outcome.kind !== 'rows') return [];
    return outcome.rows.map(row => {
      const note = row[7] === null || row[7] === undefined ? '' : ` (${String(row[7])})`;
      return `${String(row[0])} ${String(row[1])} ${String(row[2])} ${String(row[3])} ${String(row[4])} ${
        row[5] === 1 ? 'complete' : 'partial'
      } ${String(row[6])} records${note}`;
    });
  }

  function fitRows(rows: unknown[][], truncated: boolean): { rows: unknown[][]; truncated: boolean } {
    const kept: unknown[][] = [];
    let bytes = 0;
    for (const row of rows) {
      const size = Buffer.byteLength(JSON.stringify(row) ?? '');
      if (bytes + size > MAX_BYTES) return { rows: kept, truncated: true };
      bytes += size;
      kept.push(row);
    }
    return { rows: kept, truncated };
  }

  async function describe(args: Input): Promise<ToolValue> {
    return {
      operation: 'describe',
      contract: text.contract,
      coverage: await readCoverage(),
      notices: args.load.length > 0 ? ['describe does not load data: pass the same load selectors to query'] : [],
    };
  }

  async function query(args: Input, exec: ToolRun): Promise<ToolValue> {
    const notices: string[] = [];
    const state: LoadState = { lang: args.lang, signal: exec.signal, notice: message => notices.push(message) };
    let version: string | undefined;
    const nanoka = args.load.filter(selector => selector.source === 'nanoka');
    if (nanoka.length > 0) {
      version = await resolveVersionFor(state, args.version);
      for (const selector of nanoka) {
        if (selector.source !== 'nanoka') continue;
        await ensureKind(state, version, selector);
      }
    }
    for (const selector of args.load) {
      if (selector.source !== 'wiki') continue;
      await ensureWiki(state, selector.text);
    }
    // Reclaim after either source, so a wiki-only workload also stays bounded.
    if (args.load.length > 0) maintain(version === undefined ? [] : [version], state);
    store();
    const started = now();
    const outcome = await runReadOnlyQuery(file, args.sql ?? '', { maxRows: args.maxRows, timeoutMs: QUERY_TIMEOUT });
    const elapsedMs = Math.max(0, now() - started);
    if (outcome.kind === 'timeout') {
      throw new Error(`the query exceeded ${QUERY_TIMEOUT / 1000} s and was stopped`);
    }
    if (outcome.kind === 'failure') throw new Error(outcome.message);
    const fitted = fitRows(outcome.rows, outcome.truncated);
    if (fitted.rows.length === 0) {
      notices.push('no rows matched; check coverage before concluding that the data does not exist');
    }
    return {
      operation: 'query',
      statement: args.sql,
      columns: outcome.columns,
      rows: fitted.rows,
      rowCount: fitted.rows.length,
      truncated: fitted.truncated,
      elapsedMs,
      coverage: await readCoverage(),
      notices,
    };
  }

  function render(_args: unknown, value: ToolValue): { type: 'text'; text: string }[] {
    const lines: string[] = [];
    if (value.operation === 'describe') {
      if (value.contract !== undefined) lines.push(value.contract);
    } else {
      const suffix = value.truncated ? ' (truncated)' : '';
      lines.push(`${value.rowCount ?? 0} row(s) in ${value.elapsedMs ?? 0} ms${suffix}`);
      lines.push(`columns: ${(value.columns ?? []).join(', ')}`);
      lines.push(JSON.stringify(value.rows ?? []));
    }
    if (value.notices.length > 0) lines.push(`notices:\n${value.notices.map(item => `- ${item}`).join('\n')}`);
    if (value.coverage.length > 0) lines.push(`coverage:\n${value.coverage.map(item => `- ${item}`).join('\n')}`);
    else lines.push('coverage:\n- the cache is empty; pass load selectors to fetch data');
    return [{ type: 'text', text: lines.join('\n') }];
  }

  return {
    tool: {
      name: 'wuwa_db',
      description: text.description,
      parameters: {
        ...PARAMETERS,
        properties: {
          operation: { ...PARAMETERS.properties.operation, description: text.parameters.operation },
          sql: { ...PARAMETERS.properties.sql, description: text.parameters.sql },
          load: { ...PARAMETERS.properties.load, description: text.parameters.load },
          version: { ...PARAMETERS.properties.version, description: text.parameters.version },
          lang: { ...PARAMETERS.properties.lang, description: text.parameters.lang },
          maxRows: { ...PARAMETERS.properties.maxRows, description: text.parameters.maxRows },
        },
      },
      output: { schema: OUTPUT_SCHEMA, render },
      timeoutMs: TOOL_TIMEOUT,
      async execute(raw: unknown, exec: ToolRun): Promise<ToolValue> {
        const args = readInput(raw);
        return args.operation === 'describe' ? describe(args) : query(args, exec);
      },
    } satisfies ToolDefinition,
    dispose(): void {
      db?.close();
      db = undefined;
    },
  };
}

export const inject = ['tools'];

/** Mount the tool in the preset scope that loaded this plugin. */
export function apply(ctx: ToolsContext): void {
  const db = createWuwaDb();
  ctx.effect(() => {
    const dispose = ctx.tools.register(db.tool);
    return () => {
      dispose();
      db.dispose();
    };
  });
}
