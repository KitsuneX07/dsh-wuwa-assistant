// Verify the combat kernel's equipment rebuild against the 39-character / 396-row panel benchmark.
//
// This is the formal-logic check: it rebuilds every character inside `src/host/combat/` from Nanoka
// base stats plus the actual weapon, echoes, sonata tiers and unlocked attribute nodes, then compares
// the kernel's values to the KuroBBS panel rows with the same interval model the stage-1.5 experiment
// used. It is offline: it reads the development export, the read-only `wuwa_db` cache and the
// prepared public weapon snapshots, and never writes or fetches.
//
// Usage:
//   node tools/combat-panel/verify-kernel.mjs
//   node tools/combat-panel/verify-kernel.mjs --json
//   node tools/combat-panel/verify-kernel.mjs --export <path> --db <sqlite> --weapons <dir>
//
// Exit code 0 means no row exceeded its interval and no kernel value was unmodeled.

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFromRebuild, resolveBreakList } from '../../src/host/combat/build.ts';
import {
  echoInputsFromCharacter,
  nanokaAttributeNodes,
  nanokaBaseStats,
  nanokaWeakness,
  sonataTierInputs,
  weaponInputFromNanoka,
} from '../../src/host/combat/adapters.ts';
import { ELEMENTS } from '../../src/shared/combat/units.ts';
import { compareCharacter, summarizeRows } from './lib/compare.mjs';
import { defaultDatabasePath, openNanoka } from './lib/nanoka.mjs';
import { readPreparedWeapons } from './lib/weapons.mjs';
import { DEFAULT_EXPORT, DEFAULT_LANG, DEFAULT_VERSION, cacheDirFor, defaultCacheRoot } from './prepare-weapon-data.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

function displayPath(path) {
  const home = process.env.DSH_HOME?.trim() ? process.env.DSH_HOME : join(homedir(), '.dsh');
  if (path === home || path.startsWith(`${home}${sep}`)) return `$DSH_HOME/${relative(home, path).replace(/\\/g, '/')}`;
  const relativePath = relative(ROOT, path);
  return relativePath.startsWith('..') ? basename(path) : relativePath.replace(/\\/g, '/');
}

function parseArgs(argv) {
  const options = {
    exportPath: DEFAULT_EXPORT,
    dbPath: defaultDatabasePath(),
    weaponCache: cacheDirFor(defaultCacheRoot(), DEFAULT_VERSION, DEFAULT_LANG),
    version: DEFAULT_VERSION,
    lang: DEFAULT_LANG,
    json: false,
    limit: 20,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--json') options.json = true;
    else if (argument === '--export') options.exportPath = resolve(argv[++index]);
    else if (argument === '--db') options.dbPath = resolve(argv[++index]);
    else if (argument === '--weapons') options.weaponCache = resolve(argv[++index]);
    else if (argument === '--version') options.version = argv[++index];
    else if (argument === '--lang') options.lang = argv[++index];
    else if (argument === '--limit') options.limit = Number(argv[++index]);
    else if (argument === '--help') {
      console.log('usage: node tools/combat-panel/verify-kernel.mjs [--export path] [--db sqlite] [--weapons dir] [--version 3.8] [--lang zh] [--json]');
      process.exit(0);
    } else {
      throw new Error(`unknown argument ${argument}`);
    }
  }
  return options;
}

function sonataSources(db, character) {
  const table = {};
  const pieces = new Map();
  for (const echo of character.echoes?.items ?? []) {
    const id = Number(echo.sonata?.id);
    if (!Number.isFinite(id)) continue;
    pieces.set(id, (pieces.get(id) ?? 0) + 1);
  }
  for (const id of pieces.keys()) {
    const set = db.sonataSet(id);
    if (!set?.set) continue;
    table[id] = Object.fromEntries(
      Object.entries(set.set).map(([count, tier]) => [count, { desc: tier.desc, param: tier.param }]),
    );
  }
  return { table, pieces };
}

/** Turn a kernel build into the value/source shape the experiment's comparison expects. */
function primaryFromBuild(build, element) {
  const values = { ...build.stats };
  values.elementStats = Object.fromEntries(ELEMENTS.map((name) => [name, build.stats[`elementDmg:${name}`] ?? 0]));
  values.elementDmg = values.elementStats[element] ?? 0;
  if (build.bases) {
    for (const [stat, base] of Object.entries(build.bases)) values[`${stat}Base`] = base;
  }
  return { values, sources: build.contributions, gaps: build.gaps };
}

function runCharacter(character, db, weapons) {
  const detail = db.character(character.id);
  const level = character.level;
  const breach = character.breach ?? 0;
  const element = character.element?.name ?? '冷凝';
  const breakList = resolveBreakList(character.skillBreakList);
  const nodes = nanokaAttributeNodes(detail);
  const prepared = weapons.byId.has(Number(character.weapon?.id))
    ? weapons.byId.get(Number(character.weapon?.id))
    : undefined;
  const weaponDetail = prepared ?? db.weapon(character.weapon?.id);
  const weapon = weaponInputFromNanoka(weaponDetail, {
    level: character.weapon?.level ?? level,
    breach: character.weapon?.breach ?? breach,
    resonanceLevel: character.weapon?.resonanceLevel ?? 1,
  });
  const echoes = echoInputsFromCharacter(character.echoes?.items ?? []);
  const sonata = sonataSources(db, character);
  const tiers = sonataTierInputs(sonata.table, sonata.pieces);
  const rebuild = {
    base: nanokaBaseStats(detail, breach, level),
    weakness: nanokaWeakness(detail),
    element,
    nodeState: breakList.state,
    nodeBounds: breakList.bounds,
    nodes: breakList.state === 'complete' ? nodes.value ?? [] : [],
    weapon: weapon.value ?? null,
    echoes: echoes.value ?? [],
    sonataTiers: tiers.value ?? [],
  };
  const primary = primaryFromBuild(buildFromRebuild(rebuild), element);
  const none = primaryFromBuild(
    buildFromRebuild({
      ...rebuild,
      nodeState: 'none',
      nodes: [],
    }),
    element,
  );
  const all = primaryFromBuild(
    buildFromRebuild({
      ...rebuild,
      nodeState: 'complete',
      nodes: nodes.value ?? [],
    }),
    element,
  );
  const rows = compareCharacter({
    character: { id: character.id, level, breach, element },
    panel: character.attributes ?? [],
    primary,
    bracket: {
      none,
      all,
      primaryIncludesNodes: breakList.state === 'complete',
    },
  });
  const adapterIssues = [
    ...nodes.issues,
    ...weapon.issues,
    ...echoes.issues,
    ...tiers.issues,
  ];
  return {
    id: character.id,
    element,
    nodeState: breakList.state,
    weaponOrigin: prepared ? 'public-cache' : weaponDetail ? 'dsh-cache' : 'missing',
    rows,
    summary: summarizeRows(rows),
    adapterIssues,
    kernel: primary.values,
    breakList,
  };
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!existsSync(options.exportPath)) {
    console.error(
      `verify-kernel needs the local development export (${displayPath(options.exportPath)}); pass --export <path>.`,
    );
    process.exit(2);
  }
  const exported = JSON.parse(readFileSync(options.exportPath, 'utf8'));
  const roles = exported.data?.roles ?? [];
  if (roles.length !== 1) throw new Error(`expected exactly one role in the export, found ${roles.length}`);
  const characters = [...(roles[0].roster?.characters ?? [])].sort((left, right) => left.id - right.id);
  if (characters.length === 0) throw new Error('the export has no characters');

  const weapons = readPreparedWeapons(options.weaponCache);
  const db = openNanoka(options.dbPath, { version: options.version, lang: options.lang });
  try {
    if (!db.hasVersion()) throw new Error(`the wuwa_db cache has no rows for version ${options.version}/${options.lang}`);
    const results = characters.map((character) => runCharacter(character, db, weapons));
    const totals = results.reduce(
      (total, result) => {
        for (const key of ['rows', 'exact', 'within', 'beyond', 'unmodeled', 'assumed', 'unknownSource']) {
          total[key] += result.summary[key];
        }
        total.kernelMismatch += result.adapterIssues.filter((item) => item.severity === 'error').length;
        return total;
      },
      { rows: 0, exact: 0, within: 0, beyond: 0, unmodeled: 0, assumed: 0, unknownSource: 0, kernelMismatch: 0 },
    );
    const beyondRows = results
      .flatMap((result) => result.rows.map((row) => ({ ...row, id: result.id })))
      .filter((row) => row.numeric === 'beyond');
    const unmodeledRows = results
      .flatMap((result) => result.rows.map((row) => ({ ...row, id: result.id })))
      .filter((row) => row.numeric === 'unmodeled');

    const summary = {
      export: displayPath(options.exportPath),
      database: basename(options.dbPath),
      weaponCache: displayPath(options.weaponCache),
      version: options.version,
      lang: options.lang,
      characters: results.length,
      ...totals,
      nodeStates: Object.fromEntries(
        Object.entries(
          results.reduce((counts, result) => {
            counts[result.nodeState] = (counts[result.nodeState] ?? 0) + 1;
            return counts;
          }, {}),
        ).sort(),
      ),
      weaponOrigins: Object.fromEntries(
        Object.entries(
          results.reduce((counts, result) => {
            counts[result.weaponOrigin] = (counts[result.weaponOrigin] ?? 0) + 1;
            return counts;
          }, {}),
        ).sort(),
      ),
    };

    if (options.json) {
      console.log(JSON.stringify({ summary, beyondRows, unmodeledRows }, null, 2));
    } else {
      console.log('combat kernel panel verification (offline)');
      console.log(`export      ${summary.export}`);
      console.log(`database    ${summary.database}  (${summary.version}/${summary.lang})`);
      console.log(`weapons     ${summary.weaponCache}  (${summary.weaponOrigins['public-cache'] ?? 0} public, ${summary.weaponOrigins['dsh-cache'] ?? 0} dsh)`);
      console.log(`characters  ${summary.characters}  nodes: ${JSON.stringify(summary.nodeStates)}`);
      console.log(
        `rows        ${summary.rows}  exact ${summary.exact}  within ${summary.within}  beyond ${summary.beyond}  unmodeled ${summary.unmodeled}`,
      );
      console.log(`adapter     ${summary.kernelMismatch} error issue(s)`);
      if (beyondRows.length > 0) {
        console.log('\nrows beyond their interval:');
        for (const row of beyondRows.slice(0, options.limit)) {
          console.log(`  ${row.id} ${row.name} ${row.stat} residual ${row.residual} interval [${row.interval.lower}, ${row.interval.upper}]`);
        }
      }
      if (unmodeledRows.length > 0) {
        console.log('\nunmodeled rows:');
        for (const row of unmodeledRows.slice(0, options.limit)) console.log(`  ${row.id} ${row.name}`);
      }
      const issueResults = results.filter((result) => result.adapterIssues.length > 0);
      if (issueResults.length > 0) {
        console.log('\nadapter issues:');
        for (const result of issueResults.slice(0, options.limit)) {
          for (const issue of result.adapterIssues) console.log(`  ${result.id} ${issue.code} ${issue.path}: ${issue.detail}`);
        }
      }
    }

    if (summary.beyond > 0 || summary.unmodeled > 0 || summary.kernelMismatch > 0) process.exitCode = 1;
  } finally {
    db.close();
  }
}

main();
