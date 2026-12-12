/** The read-only `wuwa_db` tool mounted by the wuwa assistant preset. */
import { existsSync } from 'node:fs';
import { createCache } from './loader.ts';
import type { Selector } from './loader.ts';
import { checkStatement, MAX_BYTES, MAX_ROWS, MAX_SQL_LENGTH, QUERY_TIMEOUT, runReadOnlyQuery } from './query.ts';
import { BUDGET_BYTES, databaseFile, isCollection, KINDS } from './store.ts';
import { dbLocale } from './text.ts';
import type { DbText } from './text.ts';
import type { FetchLike } from './upstream.ts';

const DEFAULT_MAX_ROWS = 20;
const MAX_LOAD = 8;
const TOOL_TIMEOUT = 180_000;
const LANGS = ['zh', 'en', 'ja', 'ko'] as const;

const coverageNotes = {
  'single localized file': 'coverageSonata',
  'index only': 'coverageIndex',
  'exact title': 'coverageExact',
  'matched by search': 'coverageSearch',
  'no page': 'coverageMissing',
} as const;

const queryFailures = { open: 'queryOpen', forbidden: 'queryForbidden', sqlite: 'queryFailure' } as const;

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

interface Input {
  operation: 'describe' | 'query';
  sql?: string;
  load: Selector[];
  version: string;
  lang: string;
  maxRows: number;
}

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

function formatCoverageNote(value: unknown, t: DbText): string {
  if (value === null || value === undefined) return '';
  const note = String(value);
  const incomplete = /^incomplete: (\d+)$/.exec(note);
  const translated = incomplete
    ? t('coverageIncomplete', { count: incomplete[1] })
    : Object.hasOwn(coverageNotes, note)
      ? t(coverageNotes[note as keyof typeof coverageNotes])
      : note;
  return t('coverageNote', { note: translated });
}

function readInput(raw: unknown, t: DbText): Input {
  const args = (raw ?? {}) as Record<string, unknown>;
  const operation = args.operation;
  if (operation !== 'describe' && operation !== 'query') {
    throw new Error(t('operation'));
  }
  const unknown = Object.keys(args).filter(key => !Object.hasOwn(PARAMETERS.properties, key));
  if (unknown.length > 0) throw new Error(t('unknownArgument', { keys: unknown.join(', ') }));
  const input: Input = {
    operation,
    load: [],
    version: 'live',
    lang: 'zh',
    maxRows: DEFAULT_MAX_ROWS,
  };
  if (args.load !== undefined) {
    if (!Array.isArray(args.load) || args.load.some(item => typeof item !== 'string')) {
      throw new Error(t('loadArray'));
    }
    if (args.load.length > MAX_LOAD) throw new Error(t('loadLimit', { max: MAX_LOAD }));
    input.load = args.load.map(item => parseSelector(item as string, t));
  }
  if (args.version !== undefined) {
    if (typeof args.version !== 'string' || !/^[\w.+-]{1,32}$/.test(args.version)) {
      throw new Error(t('version'));
    }
    input.version = args.version;
  }
  if (args.lang !== undefined) {
    if (typeof args.lang !== 'string' || !LANGS.includes(args.lang as (typeof LANGS)[number])) {
      throw new Error(t('dataLanguage', { languages: LANGS.join(', ') }));
    }
    input.lang = args.lang;
  }
  if (args.maxRows !== undefined) {
    if (typeof args.maxRows !== 'number' || !Number.isInteger(args.maxRows) || args.maxRows < 1) {
      throw new Error(t('maxRows'));
    }
    input.maxRows = Math.min(args.maxRows, MAX_ROWS);
  }
  if (operation === 'query') {
    if (typeof args.sql !== 'string') throw new Error(t('sqlRequired'));
    const refusal = checkStatement(args.sql);
    if (refusal !== undefined) throw new Error(t('sqlRefused', { reason: t(refusal, { max: MAX_SQL_LENGTH }) }));
    input.sql = args.sql;
  }
  return input;
}

/** Parse one `load` selector into the range it names. */
export function parseSelector(value: string, t = dbLocale('en').t): Selector {
  const text = value.trim();
  const separator = text.indexOf(':');
  if (separator < 0) throw new Error(t('selectorPrefix', { value }));
  const source = text.slice(0, separator);
  const rest = text.slice(separator + 1).trim();
  if (source === 'wiki') {
    if (rest.length === 0 || rest.length > 200) throw new Error(t('wikiSelector'));
    return { source: 'wiki', text: rest };
  }
  if (source !== 'nanoka') throw new Error(t('unknownSource', { source }));
  const [rawKind, target, ...trailing] = rest.split(':');
  if (trailing.length > 0) throw new Error(t('selectorParts', { value }));
  const kind = KINDS.find(candidate => candidate === rawKind);
  if (kind === undefined) throw new Error(t('unknownKind', { kind: rawKind, kinds: KINDS.join(', ') }));
  if (target === undefined) return { source: 'nanoka', kind };
  if (target === 'current' && (kind === 'tower' || kind === 'slash')) {
    return { source: 'nanoka', kind, current: true };
  }
  if (target === 'index') {
    if (isCollection(kind) && kind !== 'item') throw new Error(t('noIndex', { kind }));
    return { source: 'nanoka', kind, indexOnly: true };
  }
  if (!/^\d{1,12}$/.test(target)) {
    throw new Error(t('selectorTarget', { value }));
  }
  return { source: 'nanoka', kind, ids: [target] };
}

export function createWuwaDb(options: WuwaDbOptions = {}) {
  const file = databaseFile(options.home);
  const now = options.now ?? Date.now;
  const { dictionary, t } = dbLocale(options.locale ?? Intl.DateTimeFormat().resolvedOptions().locale);
  const cache = createCache({ file, now, fetch: options.fetch, budgetBytes: options.budgetBytes ?? BUDGET_BYTES, t });

  async function readCoverage(): Promise<string[]> {
    if (!existsSync(file)) return [];
    const outcome = await runReadOnlyQuery(
      file,
      'SELECT source, version, lang, kind, scope, complete, records, note FROM coverage ORDER BY updated_at DESC LIMIT 20',
      { maxRows: 20, timeoutMs: 2_000 },
    );
    if (outcome.kind !== 'rows') return [];
    return outcome.rows.map(([source, version, lang, kind, scope, complete, rows, note]) =>
      t('coverageRow', {
        source: String(source),
        version: String(version),
        lang: String(lang),
        kind: String(kind),
        scope: String(scope),
        status: t(complete === 1 ? 'complete' : 'partial'),
        rows: String(rows),
        note: formatCoverageNote(note, t),
      }),
    );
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
      contract: dictionary.contract,
      coverage: await readCoverage(),
      notices: args.load.length > 0 ? [t('describeNoLoad')] : [],
    };
  }

  async function query(args: Input, exec: ToolRun): Promise<ToolValue> {
    const notices: string[] = [];
    const bindings =
      args.load.length > 0 ? await cache.load(args.load, args.version, args.lang, exec.signal, notices) : undefined;
    cache.open();
    const started = now();
    const outcome = await runReadOnlyQuery(file, args.sql ?? '', {
      maxRows: args.maxRows,
      timeoutMs: QUERY_TIMEOUT,
      bindings,
    });
    const elapsedMs = Math.max(0, now() - started);
    if (outcome.kind === 'timeout') {
      throw new Error(t('queryTimeout', { seconds: QUERY_TIMEOUT / 1000 }));
    }
    if (outcome.kind === 'failure') throw new Error(t(queryFailures[outcome.reason], { reason: outcome.message }));
    if (outcome.kind === 'exit') {
      const detail = outcome.detail.length > 0 ? `: ${outcome.detail}` : '';
      throw new Error(t('queryProcess', { code: outcome.code ?? t('queryExitUnknown'), detail }));
    }
    const fitted = fitRows(outcome.rows, outcome.truncated);
    if (fitted.rows.length === 0) {
      notices.push(t('noRows'));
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
      const suffix = value.truncated ? t('truncated') : '';
      lines.push(t('rowSummary', { rows: value.rowCount ?? 0, ms: value.elapsedMs ?? 0, suffix }));
      lines.push(t('columns', { columns: (value.columns ?? []).join(', ') }));
      lines.push(JSON.stringify(value.rows ?? []));
    }
    if (value.notices.length > 0) lines.push(`${t('notices')}\n${value.notices.map(item => `- ${item}`).join('\n')}`);
    const coverage = value.coverage.length > 0 ? value.coverage : [t('emptyCoverage')];
    lines.push(`${t('coverage')}\n${coverage.map(item => `- ${item}`).join('\n')}`);
    return [{ type: 'text', text: lines.join('\n') }];
  }

  return {
    tool: {
      name: 'wuwa_db',
      description: dictionary.description,
      parameters: {
        ...PARAMETERS,
        properties: {
          operation: { ...PARAMETERS.properties.operation, description: dictionary.parameters.operation },
          sql: { ...PARAMETERS.properties.sql, description: dictionary.parameters.sql },
          load: { ...PARAMETERS.properties.load, description: dictionary.parameters.load },
          version: { ...PARAMETERS.properties.version, description: dictionary.parameters.version },
          lang: { ...PARAMETERS.properties.lang, description: dictionary.parameters.lang },
          maxRows: { ...PARAMETERS.properties.maxRows, description: dictionary.parameters.maxRows },
        },
      },
      output: { schema: OUTPUT_SCHEMA, render },
      timeoutMs: TOOL_TIMEOUT,
      async execute(raw: unknown, exec: ToolRun): Promise<ToolValue> {
        const args = readInput(raw, t);
        return args.operation === 'describe' ? describe(args) : query(args, exec);
      },
    } satisfies ToolDefinition,
    dispose: cache.dispose,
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
