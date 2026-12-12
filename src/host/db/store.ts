/** SQLite cache shared by every session under one DSH home. */
import { mkdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const BUDGET_BYTES = 128 * 1024 * 1024;
export const COVERAGE_KEEP = 200;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS nanoka (
  version TEXT NOT NULL,
  lang TEXT NOT NULL,
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  level TEXT NOT NULL,
  name TEXT,
  url TEXT NOT NULL,
  data TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  PRIMARY KEY (version, lang, kind, id, level)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS wiki (
  lang TEXT NOT NULL,
  title TEXT NOT NULL,
  pageid INTEGER,
  revision TEXT,
  revision_at TEXT,
  url TEXT NOT NULL,
  data TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  PRIMARY KEY (lang, title)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS remote (
  url TEXT NOT NULL PRIMARY KEY,
  etag TEXT,
  last_modified TEXT,
  checked_at TEXT NOT NULL,
  status INTEGER NOT NULL,
  body TEXT
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS coverage (
  source TEXT NOT NULL,
  version TEXT NOT NULL,
  lang TEXT NOT NULL,
  kind TEXT NOT NULL,
  scope TEXT NOT NULL,
  complete INTEGER NOT NULL,
  records INTEGER NOT NULL,
  note TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (source, version, lang, kind, scope)
) WITHOUT ROWID;
CREATE VIEW IF NOT EXISTS entry AS
  SELECT 'nanoka' AS source, kind, level, id, name, version, lang, url, data, fetched_at FROM nanoka
  UNION ALL
  SELECT 'wiki' AS source, 'page' AS kind, 'page' AS level, title AS id, title AS name, revision AS version,
         lang, url, data, fetched_at FROM wiki;
`;

export const KINDS = [
  'character',
  'weapon',
  'echo',
  'monster',
  'tower',
  'slash',
  'newtower',
  'sonata',
  'item',
  'achievement',
  'diff',
] as const;
export type Kind = (typeof KINDS)[number];

export function isCollection(kind: Kind) {
  return kind === 'sonata' || kind === 'item' || kind === 'achievement' || kind === 'diff';
}

export interface NanokaRow {
  version: string;
  lang: string;
  kind: Kind;
  id: string;
  level: 'index' | 'detail';
  name?: string;
  url: string;
  data: string;
  fetchedAt: string;
}

export interface WikiRow {
  lang: string;
  title: string;
  pageid?: number;
  revision?: string;
  revisionAt?: string;
  url: string;
  data: string;
  fetchedAt: string;
}

export interface CoverageRow {
  source: string;
  version: string;
  lang: string;
  kind: string;
  scope: string;
  complete: boolean;
  records: number;
  note?: string;
  updatedAt: string;
}

export interface RemoteState {
  url: string;
  etag?: string;
  lastModified?: string;
  checkedAt: string;
  status: number;
  body?: string;
}

/** Resolve the cache directory: one DSH home holds one game-data cache. */
export function cacheDirectory(home?: string): string {
  const configured = home ?? process.env.DSH_HOME;
  const root = configured?.trim() ? configured : join(homedir(), '.dsh');
  return join(root, 'cache', 'wuwa-db');
}

export function databaseFile(home?: string): string {
  return join(cacheDirectory(home), 'wuwa.sqlite');
}

/** Open the cache for writing, creating the directory and schema when needed. */
export function openStore(file: string): DatabaseSync {
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec(SCHEMA);
  return db;
}

export function fileSize(file: string): number {
  try {
    return statSync(file).size;
  } catch {
    return 0;
  }
}

export function writeNanoka(db: DatabaseSync, rows: readonly NanokaRow[]): void {
  if (rows.length === 0) return;
  const statement = db.prepare(
    'INSERT OR REPLACE INTO nanoka (version, lang, kind, id, level, name, url, data, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  );
  for (const row of rows) {
    statement.run(
      row.version,
      row.lang,
      row.kind,
      row.id,
      row.level,
      row.name ?? null,
      row.url,
      row.data,
      row.fetchedAt,
    );
  }
}

export function writeWiki(db: DatabaseSync, row: WikiRow): void {
  db.prepare(
    'INSERT OR REPLACE INTO wiki (lang, title, pageid, revision, revision_at, url, data, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(
    row.lang,
    row.title,
    row.pageid ?? null,
    row.revision ?? null,
    row.revisionAt ?? null,
    row.url,
    row.data,
    row.fetchedAt,
  );
}

export function readRemote(db: DatabaseSync, url: string): RemoteState | undefined {
  const row = db
    .prepare('SELECT url, etag, last_modified, checked_at, status, body FROM remote WHERE url = ?')
    .get(url);
  if (!row) return;
  return {
    url: String(row.url),
    etag: row.etag === null ? undefined : String(row.etag),
    lastModified: row.last_modified === null ? undefined : String(row.last_modified),
    checkedAt: String(row.checked_at),
    status: Number(row.status),
    body: row.body === null ? undefined : String(row.body),
  };
}

export function writeRemote(db: DatabaseSync, state: RemoteState): void {
  db.prepare(
    'INSERT OR REPLACE INTO remote (url, etag, last_modified, checked_at, status, body) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(state.url, state.etag ?? null, state.lastModified ?? null, state.checkedAt, state.status, state.body ?? null);
}

/** Record how much of one source/version/kind the cache actually holds. */
export function writeCoverage(db: DatabaseSync, row: CoverageRow): void {
  db.prepare(
    'INSERT OR REPLACE INTO coverage (source, version, lang, kind, scope, complete, records, note, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(
    row.source,
    row.version,
    row.lang,
    row.kind,
    row.scope,
    row.complete ? 1 : 0,
    row.records,
    row.note ?? null,
    row.updatedAt,
  );
}

/**
 * Reclaim every cached version except the ones still worth keeping.
 * @returns the number of removed version rows.
 */
export function dropVersions(db: DatabaseSync, keep: readonly string[]): number {
  const kept = new Set(keep);
  const versions = db
    .prepare('SELECT DISTINCT version FROM nanoka')
    .all()
    .map(row => String(row.version));
  let removed = 0;
  for (const version of versions) {
    if (kept.has(version)) continue;
    removed += Number(db.prepare('DELETE FROM nanoka WHERE version = ?').run(version).changes);
    db.prepare("DELETE FROM remote WHERE url LIKE ? ESCAPE '\\'").run(`%/${escapeLike(version)}/%`);
  }
  for (const row of db.prepare('SELECT DISTINCT version FROM coverage WHERE source = ?').all('nanoka')) {
    if (kept.has(String(row.version))) continue;
    db.prepare('DELETE FROM coverage WHERE source = ? AND version = ?').run('nanoka', String(row.version));
  }
  return removed;
}

/** Drop the least recently fetched wiki pages, keeping the most recent ones. */
export function dropWikiPages(db: DatabaseSync, keep: number): number {
  return Number(
    db
      .prepare(
        'DELETE FROM wiki WHERE title IN (SELECT title FROM wiki ORDER BY fetched_at DESC, title DESC LIMIT -1 OFFSET ?)',
      )
      .run(keep).changes,
  );
}

export function dropCoverage(db: DatabaseSync, keep: number): number {
  return Number(
    db
      .prepare(
        `DELETE FROM coverage WHERE (source, version, lang, kind, scope) IN (
           SELECT source, version, lang, kind, scope FROM coverage ORDER BY updated_at DESC LIMIT -1 OFFSET ?)`,
      )
      .run(keep).changes,
  );
}

/** Drop refresh metadata that is older than the cutoff; nothing needs it back. */
export function dropStaleRemote(db: DatabaseSync, cutoff: string): number {
  return Number(db.prepare('DELETE FROM remote WHERE checked_at < ?').run(cutoff).changes);
}

export interface BudgetOptions {
  /** Disk budget in bytes. */
  budget?: number;
  /** Wiki pages kept while reclaiming. */
  keepWiki?: number;
  /** ISO cutoff for refresh metadata; older rows are dropped. */
  remoteCutoff?: string;
  /** Versions this call still needs; everything else is reclaimed first. */
  protectVersions?: readonly string[];
}

export interface BudgetOutcome {
  withinBudget: boolean;
  sizeBytes: number;
  removedVersions: number;
  removedRemote: number;
  removedPages: number;
}

/**
 * Bring the cache back under its disk budget, least useful data first: unused
 * refresh metadata, then every version this call does not need, then the least
 * recently fetched wiki pages. Reclaiming rows is what frees space; a vacuum
 * alone only returns pages that are already dead.
 */
export function enforceBudget(db: DatabaseSync, file: string, options: BudgetOptions = {}): BudgetOutcome {
  const budget = options.budget ?? BUDGET_BYTES;
  const cutoff = options.remoteCutoff ?? new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const removed: BudgetOutcome = {
    withinBudget: false,
    sizeBytes: fileSize(file),
    removedVersions: 0,
    removedRemote: 0,
    removedPages: 0,
  };
  const settle = (): BudgetOutcome => ({
    ...removed,
    sizeBytes: fileSize(file),
    withinBudget: fileSize(file) <= budget,
  });
  if (fileSize(file) <= budget) return settle();

  removed.removedRemote = dropStaleRemote(db, cutoff);
  db.exec('VACUUM');
  if (settle().withinBudget) return settle();

  if (options.protectVersions !== undefined) {
    removed.removedVersions = dropVersions(db, options.protectVersions);
    db.exec('VACUUM');
    if (settle().withinBudget) return settle();
  }

  for (const keep of [options.keepWiki ?? 200, 50, 0]) {
    removed.removedPages += dropWikiPages(db, keep);
    db.exec('VACUUM');
    if (settle().withinBudget) return settle();
  }

  return settle();
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, match => `\\${match}`);
}
