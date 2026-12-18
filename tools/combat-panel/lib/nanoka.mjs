// Read-only access to the `wuwa_db` Nanoka cache.
//
// Every query is pinned to one game version and one language. The cache can hold several versions at
// once (for example `3.8` and `4.0.3`), so an unqualified `WHERE kind = ? AND id = ?` can silently
// return a row from a different version than the one requested. This helper never
// writes to the cache and never fetches anything.

import { DatabaseSync } from 'node:sqlite';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** Same layout as `src/host/db/store.ts`, resolved from DSH_HOME. */
export function defaultDatabasePath(home = process.env.DSH_HOME) {
  const root = home?.trim() ? home : join(homedir(), '.dsh');
  return join(root, 'cache', 'wuwa-db', 'wuwa.sqlite');
}

/**
 * Open the cache read-only, scoped to one version and language.
 * @param file `wuwa.sqlite`
 * @param options.version pinned game version, e.g. `3.8`
 * @param options.lang    pinned language, e.g. `zh`
 */
export function openNanoka(file, { version, lang } = {}) {
  const db = new DatabaseSync(file, { readOnly: true });
  const scope = { version: String(version), lang: String(lang) };
  const detail = db.prepare(
    'SELECT data FROM nanoka WHERE version = ? AND lang = ? AND kind = ? AND id = ? AND level = ?',
  );
  return {
    version: scope.version,
    lang: scope.lang,
    close: () => db.close(),
    /** Whether the pinned version is present at all; distinguishes "absent" from "absent for this id". */
    hasVersion() {
      const row = db
        .prepare('SELECT COUNT(*) AS rows FROM nanoka WHERE version = ? AND lang = ?')
        .get(scope.version, scope.lang);
      return Number(row?.rows ?? 0) > 0;
    },
    character(id) {
      const row = detail.get(scope.version, scope.lang, 'character', String(id), 'detail');
      return row ? JSON.parse(String(row.data)) : undefined;
    },
    /** One sonata set; each set is stored as its own row with the set id as the primary key. */
    sonataSet(id) {
      const row = detail.get(scope.version, scope.lang, 'sonata', String(id), 'detail');
      return row ? JSON.parse(String(row.data)) : undefined;
    },
    weapon(id) {
      const row = db
        .prepare("SELECT data FROM nanoka WHERE version = ? AND lang = ? AND kind = 'weapon' AND id = ? AND level = 'detail'")
        .get(scope.version, scope.lang, String(id));
      return row ? JSON.parse(String(row.data)) : undefined;
    },
  };
}
