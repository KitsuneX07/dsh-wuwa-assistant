// Read-only view of the wuwa_db Nanoka cache. Opening a missing file does not create one.

import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { databaseFile } from '../db/store.ts';

export interface NanokaHit {
  version: string;
  lang: string;
  fetchedAt?: string;
  data: unknown;
}

export interface NanokaLookup {
  character(id: number): NanokaHit | undefined;
  weapon(id: number): NanokaHit | undefined;
  sonata(id: number): NanokaHit | undefined;
}

export function openNanokaLookup(options?: { home?: string; version?: string; lang?: string }): NanokaLookup {
  const file = databaseFile(options?.home);
  const version = options?.version;
  const lang = options?.lang ?? 'zh';
  return {
    character: id => readKind(file, 'character', id, lang, version),
    weapon: id => readKind(file, 'weapon', id, lang, version),
    sonata: id => readKind(file, 'sonata', id, lang, version),
  };
}

function readKind(
  file: string,
  kind: 'character' | 'weapon' | 'sonata',
  id: number,
  lang: string,
  version: string | undefined,
): NanokaHit | undefined {
  if (!existsSync(file)) return undefined;
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    const row = db
      .prepare(
        `SELECT data, version, lang, fetched_at FROM nanoka
         WHERE kind = ? AND id = ? AND lang = ? AND level = 'detail' AND (? IS NULL OR version = ?)
         ORDER BY fetched_at DESC LIMIT 1`,
      )
      .get(kind, String(id), lang, version ?? null, version ?? null) as
      | { data?: string; version?: string; lang?: string; fetched_at?: string }
      | undefined;
    if (!row || typeof row.data !== 'string' || typeof row.version !== 'string') return undefined;
    return {
      version: row.version,
      lang: typeof row.lang === 'string' ? row.lang : lang,
      ...(typeof row.fetched_at === 'string' ? { fetchedAt: row.fetched_at } : {}),
      data: JSON.parse(row.data) as unknown,
    };
  } catch {
    return undefined;
  } finally {
    db?.close();
  }
}
