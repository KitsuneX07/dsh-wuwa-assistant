// Read-only access to the `wuwa_db` Nanoka cache.
//
// Every query is pinned to one game version and one language. The cache can hold several versions at
// once (for example `3.8` and `4.0.3`), so an unqualified `WHERE kind = ? AND id = ?` can silently
// return a row from a different version than the one the experiment declares. The experiment never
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
    'SELECT data, fetched_at FROM nanoka WHERE version = ? AND lang = ? AND kind = ? AND id = ? AND level = ?',
  );
  return {
    version: scope.version,
    lang: scope.lang,
    close: () => db.close(),
    /** Versions and languages held by the cache, with the row counts this experiment relies on. */
    versions() {
      return db
        .prepare(
          'SELECT version, lang, kind, level, COUNT(*) AS rows FROM nanoka GROUP BY version, lang, kind, level ORDER BY version, lang, kind, level',
        )
        .all()
        .map((row) => ({
          version: String(row.version),
          lang: String(row.lang),
          kind: String(row.kind),
          level: String(row.level),
          rows: Number(row.rows),
        }));
    },
    /** Whether the pinned version is present at all; distinguishes "absent" from "absent for this id". */
    hasVersion() {
      const row = db
        .prepare('SELECT COUNT(*) AS rows FROM nanoka WHERE version = ? AND lang = ?')
        .get(scope.version, scope.lang);
      return Number(row?.rows ?? 0) > 0;
    },
    coverage() {
      return db
        .prepare(
          'SELECT version, lang, kind, scope, complete, records, note FROM coverage WHERE source = ? AND version = ? AND lang = ? ORDER BY kind, scope',
        )
        .all('nanoka', scope.version, scope.lang)
        .map((row) => ({
          version: String(row.version),
          lang: String(row.lang),
          kind: String(row.kind),
          scope: String(row.scope),
          complete: Number(row.complete) === 1,
          records: Number(row.records),
          note: row.note === null ? undefined : String(row.note),
        }));
    },
    character(id) {
      const row = detail.get(scope.version, scope.lang, 'character', String(id), 'detail');
      return row ? JSON.parse(String(row.data)) : undefined;
    },
    characterFetchedAt(id) {
      const row = detail.get(scope.version, scope.lang, 'character', String(id), 'detail');
      return row ? String(row.fetched_at) : undefined;
    },
    /** Base life/attack/defence for one ascension and level; boundaries can repeat between stages. */
    baseStats(detailRow, breach, level) {
      const stage = detailRow?.stats?.[String(breach)];
      const entry = stage?.[String(level)];
      if (!entry) return undefined;
      return { hp: Number(entry.life), atk: Number(entry.atk), def: Number(entry.def) };
    },
    /** Attribute nodes (`node_type = 4`) with the unlock group and the displayed value. */
    attributeNodes(detailRow) {
      const nodes = [];
      for (const [id, node] of Object.entries(detailRow?.skill_trees ?? {})) {
        if (Number(node.node_type) !== 4) continue;
        nodes.push({
          id,
          unlock: String(node.un_lock_condition ?? ''),
          name: String(node.skill?.name ?? ''),
          param: String(node.skill?.param?.[0] ?? ''),
        });
      }
      return nodes.sort((left, right) => Number(left.id) - Number(right.id));
    },
    /** Inherent-skill nodes (`node_type = 3`, skill type 固有技能); text only, never a panel stat. */
    inherentSkillNodes(detailRow) {
      const out = [];
      for (const [id, node] of Object.entries(detailRow?.skill_trees ?? {})) {
        if (Number(node.node_type) !== 3 || node.skill?.type !== '固有技能') continue;
        out.push({ id, name: String(node.skill?.name ?? ''), desc: String(node.skill?.desc ?? ''), param: node.skill?.param });
      }
      return out.sort((left, right) => Number(left.id) - Number(right.id));
    },
    /** Base rows that only exist in `stats_weakness`, not in the panel formula tables. */
    weakness(detailRow) {
      const weak = detailRow?.stats_weakness ?? {};
      return {
        breakRatio: Number.isFinite(Number(weak.break_weakness_ratio)) ? Number(weak.break_weakness_ratio) : undefined,
        mastery: Number.isFinite(Number(weak.weakness_mastery)) ? Number(weak.weakness_mastery) : undefined,
      };
    },
    /** Resonance chain text, keyed by chain order. */
    chainTexts(detailRow) {
      return Object.entries(detailRow?.chains ?? {}).map(([order, chain]) => ({
        order: Number(order),
        desc: String(chain.desc ?? ''),
        param: chain.param,
      }));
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
    weaponCachedIds() {
      return db
        .prepare("SELECT id FROM nanoka WHERE version = ? AND lang = ? AND kind = 'weapon' AND level = 'detail'")
        .all(scope.version, scope.lang)
        .map((row) => String(row.id));
    },
  };
}
