#!/usr/bin/env node
// Batch reconstruction of every static panel in one KuroBBS development export.
//
// Usage:
//   node tools/combat-panel/run-experiment.mjs                  # human-readable report, fully offline
//   node tools/combat-panel/run-experiment.mjs --json           # same numbers, machine-readable
//   node tools/combat-panel/run-experiment.mjs --explain 1102   # source breakdown for one role
//   node --test tools/combat-panel/
//
// Inputs are read-only and nothing is fetched: the export supplies equipment and, for validation
// only, the panel; the prepared public weapon snapshots and the `wuwa_db` cache supply base stats,
// attribute nodes, weapon parameters and sonata tiers. Run `prepare-weapon-data.mjs` once beforehand
// to fill the public cache; without it the run still works but falls back to the export's display
// strings and says so.

import { readFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BUCKET_EDGES, compareCharacter, format, formatInterval, residualBuckets, summarizeRows } from './lib/compare.mjs';
import { defaultDatabasePath, openNanoka } from './lib/nanoka.mjs';
import { reconstructPanel, resolveBreakList } from './lib/reconstruct.mjs';
import { fillPlaceholders, staticClausesFromText } from './lib/units.mjs';
import { readPreparedWeapons, weaponFromDetail } from './lib/weapons.mjs';
import { DEFAULT_VERSION, DEFAULT_LANG, cacheDirFor, defaultCacheRoot } from './prepare-weapon-data.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DEFAULT_EXPORT = join(ROOT, 'slop', 'ww-dev-data', 'wuwa-dev-2026-12-13.json');
export const DEFAULT_CACHE_ROOT = defaultCacheRoot();

/** The two stage-1 examples that have to be re-checked, by role id (see dev-docs/combat/combat-data-and-formulas.md). */
const STAGE_ONE_SAMPLES = [1102, 1205];

/** The two percentage rows whose raw value and displayed value are known to differ. */

const ASSUMPTIONS = [
  'A1 面板是静态聚合值：白值(角色基础+武器)先乘百分比，再加固定值；触发、限时、叠层效果不进面板。',
  'A2 百分比行与绝对值行分开结算，报告里也不互相加减。',
  'A3 声骸主副词条全部计入；`valid` 不是过滤器（已用只计 valid=true 的对照测量）。',
  'A4 套装按实际件数取阈值，只取纯属性档；触发型档位不计入。',
  'A5 武器常驻被动取 Nanoka 结构化参数（按版本、语言、装备 ID 与谐振阶数）；只有拿不到快照时才退回本地化文本，并标为假设。',
  'A6 共鸣链文本不计入面板（本批样本支持，但未证实游戏内规则）。',
  'A7 固有技能文本不在首版建模；本批有 26 名角色的两个固有技能均已解锁，其文本仍未出现在面板行里。',
  'A8 属性节点的激活状态来自导出 `skillBreakList` 的位置码；全满与全空是已证实状态，部分解锁标为未知（见映射依据）。',
  'A9 绝对值行的取整口径为候选最佳（只对最终值向下取整），不是已确认的游戏规则。',
  'A10 行的接受区间按“面板显示截断 + 仅显示精度输入”推导，是模型值；覆盖数不等于准确率。',
];

const MAPPING = [
  'M1 `skillBreakList` 是已激活的技能树位置码，不是数值：26 名发育角色的码集合完全相同（' +
    '2-1 2-2 2-3 2-4 2-5 3-1 3-2 3-3 3-4 3-5），另 13 名与 1408 为空。',
  'M2 位置码共 10 个，与 Nanoka `skill_trees` 中“8 个属性节点(node_type=4) + 2 个固有技能(node_type=3,固有技能)”数量一致；' +
    '延奏技能与谐度破坏不在其中。',
  'M3 面板只受属性节点影响：全满码集合按 8 个属性节点全部计入、空集合全部不计入，39 名角色的面板即可对上（见结果）。' +
    '这是“哪些计入面板的节点已激活”层面的证据，不是逐码身份的证据。',
  'M4 逐码到具体节点的对应关系没有样本可验证：本批只出现“全满”和“全空”两种状态，没有任何部分解锁的样本，' +
    '因此部分解锁时不猜映射，属性节点贡献一律标未知。',
];

const VARIANT_RULE = 'R1 历史假设（本报告只用它做对照）：突破 ≥ 6 的角色按属性节点全部激活，其余按未激活；不再作为主口径。';

/** Show a path without leaking the machine layout: repo-relative when possible, else the file name. */
function displayPath(path) {
  const relativePath = relative(ROOT, path);
  if (!relativePath.startsWith('..')) return relativePath.replace(/\\/g, '/');
  return basename(path);
}

function sonataTiersFor(db, character) {
  const tiers = {};
  for (const echo of character.echoes?.items ?? []) {
    const id = echo.sonata?.id;
    if (id === undefined || tiers[id]) continue;
    const set = db.sonataSet(id);
    if (!set) continue;
    tiers[id] = Object.fromEntries(
      Object.entries(set.set ?? {}).map(([pieces, tier]) => [pieces, { desc: tier.desc, param: tier.param }]),
    );
  }
  return tiers;
}

/**
 * Resolve the weapon snapshot for one character: prepared public cache first, then the read-only DSH
 * cache, then nothing (the export's display strings are used and the run says so).
 */
function weaponFor(character, db, weapons) {
  const level = character.weapon?.level;
  const breach = character.weapon?.breach ?? 0;
  const resonanceLevel = character.weapon?.resonanceLevel ?? 1;
  const prepared = weapons?.byId?.has(Number(character.weapon?.id)) ? weapons.byId.get(Number(character.weapon?.id)) : undefined;
  if (prepared) {
    return { detail: weaponFromDetail(prepared, { level, breach, resonanceLevel }), origin: 'public-cache' };
  }
  const cached = db.weapon(character.weapon?.id);
  if (cached) return { detail: weaponFromDetail(cached, { level, breach, resonanceLevel }), origin: 'dsh-cache' };
  return { detail: undefined, origin: 'export-display' };
}

function prepare(character, db, weapons) {
  const detail = db.character(character.id);
  const weapon = weaponFor(character, db, weapons);
  const descriptor = {
    id: character.id,
    level: character.level,
    breach: character.breach ?? 0,
    element: character.element?.name,
  };
  const input = {
    character: { ...descriptor, skillBreakList: character.skillBreakList },
    nanoka: {
      base: detail ? db.baseStats(detail, character.breach ?? 0, character.level) : undefined,
      attributeNodes: detail ? db.attributeNodes(detail) : [],
      weakness: detail ? db.weakness(detail) : {},
    },
    weapon: character.weapon,
    weaponDetail: weapon.detail,
    echoes: character.echoes?.items ?? [],
    sonataTiers: sonataTiersFor(db, character),
  };
  return {
    descriptor,
    input,
    panel: character.attributes ?? [],
    hasNanokaCharacter: Boolean(detail),
    weaponOrigin: weapon.origin,
    breakList: resolveBreakList(character.skillBreakList),
  };
}

/** The historical breach rule, kept only as a comparison variant. */
function breachRuleActivation(character) {
  return (character.breach ?? 0) >= 6 ? 'all' : 'none';
}

function runCharacter(character, db, weapons, options = {}) {
  const prepared = prepare(character, db, weapons);
  const none = reconstructPanel({
    ...prepared.input,
    options: { nodeActivation: 'none', weaponStats: 'auto', weaponPassive: 'auto' },
  });
  const all = reconstructPanel({
    ...prepared.input,
    options: { nodeActivation: 'all', weaponStats: 'auto', weaponPassive: 'auto' },
  });
  const primary = reconstructPanel({
    ...prepared.input,
    options: { nodeActivation: 'auto', weaponStats: 'auto', weaponPassive: 'auto', ...options.reconstruct },
  });
  const bracket = {
    none,
    all,
    primaryIncludesNodes: prepared.breakList.attributeNodes === 'all',
  };
  const rows = compareCharacter({
    character: prepared.descriptor,
    panel: prepared.panel,
    primary,
    bracket,
    displayModel: options.displayModel,
  });
  return {
    character,
    descriptor: prepared.descriptor,
    input: prepared.input,
    primary,
    none,
    all,
    rows,
    summary: summarizeRows(rows),
    weaponOrigin: prepared.weaponOrigin,
    hasEchoes: (character.echoes?.items ?? []).length > 0,
    sonataTiers: primary.sonataTiers,
    breakList: primary.breakList ?? prepared.breakList,
  };
}

/** Re-run every character with one option changed, so each assumption is measured, not asserted. */
function variantRun(characters, db, weapons, overrides = {}, displayModel) {
  const sums = { rows: 0, exact: 0, within: 0, beyond: 0, unmodeled: 0 };
  for (const character of characters) {
    const prepared = prepare(character, db, weapons);
    const nodeActivation = overrides.nodeActivation ?? 'auto';
    const activation =
      nodeActivation === 'breach-rule' ? breachRuleActivation(character) : nodeActivation;
    const reconstruction = reconstructPanel({
      ...prepared.input,
      options: {
        nodeActivation: activation,
        weaponStats: 'auto',
        weaponPassive: 'auto',
        rounding: 'floor-total',
        ...overrides.options,
      },
    });
    const summary = summarizeRows(
      compareCharacter({
        character: prepared.descriptor,
        panel: prepared.panel,
        primary: reconstruction,
        displayModel,
      }),
    );
    sums.rows += summary.rows;
    sums.exact += summary.exact;
    sums.within += summary.within;
    sums.beyond += summary.beyond;
    sums.unmodeled += summary.unmodeled;
  }
  return sums;
}

/** Counters behind assumptions A3/A4/A5/A6/A7, so the report cites measurements not beliefs. */
function evidence(characters, db, results, variants) {
  const chains = [];
  const inherent = [];
  const weaponCross = [];
  let invalidEchoStats = 0;
  for (const character of characters) {
    const detail = db.character(character.id);
    const weaponDetail = db.weapon(character.weapon?.id);
    if (weaponDetail) {
      const structured = weaponFromDetail(weaponDetail, {
        level: character.weapon.level,
        breach: character.weapon.breach ?? 0,
        resonanceLevel: character.weapon.resonanceLevel ?? 1,
      });
      const fromParam = (structured?.passive?.clauses ?? []).map((clause) => `${clause.key}:${clause.amount}`).sort();
      const fromText = staticClausesFromText(character.weapon.effectDescription)
        .map((clause) => `${clause.key}:${clause.amount}`)
        .sort();
      weaponCross.push({
        roleId: character.id,
        weaponId: character.weapon.id,
        fromParam,
        fromText,
        agree: JSON.stringify(fromParam) === JSON.stringify(fromText),
      });
    }
    if (!detail) continue;
    for (const chain of db.chainTexts(detail)) {
      const clauses = staticClausesFromText(fillPlaceholders(chain.desc, chain.param));
      if (clauses.length === 0) continue;
      const unlocked = (character.chains ?? []).find((row) => Number(row.order) === chain.order)?.unlocked === true;
      chains.push({ roleId: character.id, order: chain.order, unlocked, clauses });
    }
    for (const skill of db.inherentSkillNodes(detail)) {
      const clauses = staticClausesFromText(fillPlaceholders(skill.desc, skill.param));
      if (clauses.length > 0) inherent.push({ roleId: character.id, id: skill.id, clauses });
    }
    for (const echo of character.echoes?.items ?? []) {
      for (const stat of [...(echo.mainStats ?? []), ...(echo.subStats ?? [])]) {
        if (stat.valid === false) invalidEchoStats += 1;
      }
    }
  }
  const fivePiece = results.flatMap((result) => result.sonataTiers).filter((tier) => tier.pieces >= 5);
  return {
    chains,
    inherent,
    weaponCross,
    invalidEchoStats,
    echoVariant: variants.echoValidOnly,
    fivePiece: { reached: fivePiece.length, static: fivePiece.filter((tier) => tier.decision === 'static').length },
  };
}

function percent(part, total) {
  return total === 0 ? 'n/a' : `${((part / total) * 100).toFixed(1)}%`;
}

function coverage(part, total) {
  return `${part}/${total} (${percent(part, total)})`;
}

function line(...cells) {
  return cells.filter((cell) => cell !== '').join(' ');
}

/** One row per panel attribute name, with the unit so nothing is added across units. */
export function buildStatTable(rows) {
  const table = new Map();
  for (const row of rows) {
    if (row.numeric === 'unmodeled') continue;
    const entry = table.get(row.name) ?? {
      name: row.name,
      stat: row.stat,
      unit: row.unit,
      rows: 0,
      exact: 0,
      within: 0,
      beyond: 0,
      maxAbs: 0,
    };
    entry.rows += 1;
    entry[row.numeric] += 1;
    entry.maxAbs = Math.max(entry.maxAbs, Math.abs(row.residual));
    table.set(row.name, entry);
  }
  return [...table.values()].sort((left, right) => right.rows - left.rows || left.name.localeCompare(right.name));
}

/**
 * Every summary number must be reproducible from the per-attribute table and the per-unit table.
 * Throws instead of printing a report that does not add up.
 */
export function assertConsistent({ totals, statTable, units }) {
  const sum = (list, key) => list.reduce((total, entry) => total + entry[key], 0);
  if (sum(statTable, 'rows') !== totals.rows) {
    throw new Error(`stat table rows ${sum(statTable, 'rows')} != totals.rows ${totals.rows}`);
  }
  for (const key of ['exact', 'within', 'beyond']) {
    if (sum(statTable, key) !== totals[key]) {
      throw new Error(`stat table ${key} ${sum(statTable, key)} != totals.${key} ${totals[key]}`);
    }
  }
  if (totals.exact + totals.within + totals.beyond + totals.unmodeled !== totals.rows) {
    throw new Error('row status counts do not add up to the row total');
  }
  for (const [unit, bucket] of Object.entries(units)) {
    const subset = statTable.filter((entry) => entry.unit === unit);
    for (const key of ['rows', 'exact', 'within', 'beyond']) {
      if (sum(subset, key) !== bucket[key]) {
        throw new Error(`unit ${unit} ${key} ${sum(subset, key)} != ${bucket[key]}`);
      }
    }
  }
  const unitRows = Object.values(units).reduce((total, bucket) => total + bucket.rows, 0);
  if (unitRows !== totals.rows - totals.unmodeled) {
    throw new Error(`unit rows ${unitRows} != modelled rows ${totals.rows - totals.unmodeled}`);
  }
}

/** How many rows carry an assumption or an unknown source, split by origin kind. */
export function countAssumptionRows(rows) {
  const assumed = { node: 0, weaponText: 0, weaponConditional: 0, other: 0, any: 0 };
  const unknown = { weaponPassive: 0, breakList: 0, characterSheet: 0, other: 0, any: 0 };
  for (const row of rows) {
    const origins = row.assumedOrigins ?? [];
    if (origins.length > 0) assumed.any += 1;
    if (origins.some((origin) => origin.startsWith('node'))) assumed.node += 1;
    if (origins.some((origin) => origin.startsWith('kurobbs:weapon-passive-text'))) assumed.weaponText += 1;
    if (origins.some((origin) => origin.startsWith('weapon:passive:conditional-only'))) assumed.weaponConditional += 1;
    if (
      origins.some(
        (origin) =>
          !origin.startsWith('node') &&
          !origin.startsWith('kurobbs:weapon-passive-text') &&
          !origin.startsWith('weapon:passive:conditional-only'),
      )
    ) {
      assumed.other += 1;
    }
    const gaps = row.unknownGaps ?? [];
    if (gaps.length > 0) unknown.any += 1;
    if (gaps.some((origin) => origin.startsWith('weapon:passive'))) unknown.weaponPassive += 1;
    if (gaps.some((origin) => origin.startsWith('skill:break-list'))) unknown.breakList += 1;
    if (gaps.some((origin) => origin.startsWith('nanoka:'))) unknown.characterSheet += 1;
    if (gaps.some((origin) => !/^(weapon:passive|skill:break-list|nanoka:)/.test(origin))) unknown.other += 1;
  }
  return { assumed, unknown };
}

function table(rows) {
  const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => String(row[column]).length)));
  return rows
    .map((row) => row.map((cell, column) => String(cell).padEnd(widths[column])).join('  ').trimEnd())
    .join('\n');
}

function describeSources(reconstruction, descriptor) {
  const grouped = new Map();
  for (const source of reconstruction.sources) {
    const list = grouped.get(source.stat) ?? [];
    list.push(source);
    grouped.set(source.stat, list);
  }
  const out = [];
  for (const [stat, list] of [...grouped].sort((left, right) => left[0].localeCompare(right[0]))) {
    const total = list.reduce((sum, source) => sum + source.amount, 0);
    out.push(
      `  ${stat} = ${total.toFixed(3)} <- ${list
        .map(
          (source) =>
            `${source.origin}:${source.amount}${source.confidence === 'assumed' ? '(假设)' : ''}${
              source.resolution ? `(±${source.resolution})` : ''
            }`,
        )
        .join(', ')}`,
    );
  }
  const values = reconstruction.values;
  out.push(`  => 生命 ${values.hp} | 攻击 ${values.atk} | 防御 ${values.def}`);
  out.push(
    `     攻击白值 ${values.atkBase.white} × (1 + ${values.atkBase.percent}%) + 固定 ${values.atkBase.flat}，取整 ${values.atkBase.rounding}`,
  );
  out.push(
    `  元素行: ${Object.entries(values.elementStats)
      .map(([element, value]) => `${element} ${value}`)
      .join(' | ')}`,
  );
  out.push(`  自身元素 ${descriptor.element} = ${values.elementDmg}`);
  out.push(
    `  技能树: ${JSON.stringify(reconstruction.breakList ?? {})} → 属性节点 ${reconstruction.attributeNodes.state}` +
      `（计入 ${reconstruction.attributeNodes.applied}/${reconstruction.attributeNodes.available}）`,
  );
  out.push(
    `  武器: 数值来源 ${reconstruction.weaponStatsSource}，被动 ${reconstruction.weaponPassive.mode}` +
      (reconstruction.weaponPassive.status ? `（${reconstruction.weaponPassive.status}）` : ''),
  );
  if (reconstruction.gaps.length > 0) {
    const grouped = new Map();
    for (const gap of reconstruction.gaps) {
      const key = `${gap.origin}/${gap.certainty ?? 'unknown'}(${gap.reason})`;
      const stats = grouped.get(key) ?? new Set();
      stats.add(gap.stat ?? '*');
      grouped.set(key, stats);
    }
    out.push(`  缺口: ${[...grouped].map(([key, stats]) => `${key} [${[...stats].join(',')}]`).join('; ')}`);
  }
  return out.join('\n');
}

/**
 * Effect of the two display readings on concrete rows: the ones the truncation reading alone accepts.
 * Derived from the data, never from a hard-coded role id.
 */
function precisionReport(characters, db, weapons) {
  const rows = [];
  for (const character of characters) {
    const prepared = prepare(character, db, weapons);
    const raw = reconstructPanel({
      ...prepared.input,
      options: { nodeActivation: 'auto', weaponStats: 'auto', weaponPassive: 'auto' },
    });
    const shown = reconstructPanel({
      ...prepared.input,
      options: { nodeActivation: 'auto', weaponStats: 'export', weaponPassive: 'text' },
    });
    const panel = prepared.panel;
    const rawRows = compareCharacter({ character: prepared.descriptor, panel, primary: raw });
    const shownRows = compareCharacter({ character: prepared.descriptor, panel, primary: shown });
    for (const [index, rawRow] of rawRows.entries()) {
      const shownRow = shownRows[index];
      if (rawRow.predicted === undefined || shownRow.predicted === undefined) continue;
      if (Math.abs(rawRow.predicted - shownRow.predicted) <= 1e-9) continue;
      rows.push({
        roleId: character.id,
        name: rawRow.name,
        unit: rawRow.unit,
        rawPredicted: rawRow.predicted,
        shownPredicted: shownRow.predicted,
        panel: rawRow.panel,
        rawResidual: rawRow.residual,
        shownResidual: shownRow.residual,
        rawStatus: rawRow.numeric,
        shownStatus: shownRow.numeric,
      });
    }
  }
  const whiteChanges = [];
  for (const character of characters) {
    const prepared = prepare(character, db, weapons);
    const exportAttack = (character.weapon?.mainStats ?? []).find((stat) => stat.name === '攻击');
    if (!exportAttack || prepared.input.weaponDetail?.attack === undefined) continue;
    const shown = Number(String(exportAttack.value).replace('%', ''));
    const raw = prepared.input.weaponDetail.attack;
    if (Math.abs(raw - shown) <= 1e-9) continue;
    whiteChanges.push({ roleId: character.id, weaponId: character.weapon.id, shown, raw, delta: raw - shown });
  }
  return { rows, whiteChanges };
}

/** Full report plus its JSON twin, so the CLI and the test suite read the same numbers. */
export function runExperiment({
  exportPath = DEFAULT_EXPORT,
  dbPath = defaultDatabasePath(),
  weaponCache = cacheDirFor(DEFAULT_CACHE_ROOT, DEFAULT_VERSION, DEFAULT_LANG),
  version = DEFAULT_VERSION,
  lang = DEFAULT_LANG,
} = {}) {
  const exported = JSON.parse(readFileSync(exportPath, 'utf8'));
  const roles = exported.data?.roles ?? [];
  if (roles.length !== 1) throw new Error(`expected exactly one role in the export, found ${roles.length}`);
  const characters = [...(roles[0].roster?.characters ?? [])].sort((left, right) => left.id - right.id);
  if (characters.length === 0) throw new Error('the export has no characters');

  const weapons = readPreparedWeapons(weaponCache);
  const db = openNanoka(dbPath, { version, lang });
  try {
    if (!db.hasVersion()) throw new Error(`the wuwa_db cache has no rows for version ${version}/${lang}`);
    const results = characters.map((character) => runCharacter(character, db, weapons));
    const withEchoes = results.filter((result) => result.hasEchoes);
    const withoutEchoes = results.filter((result) => !result.hasEchoes);
    const totals = results.reduce(
      (total, result) => ({
        rows: total.rows + result.summary.rows,
        exact: total.exact + result.summary.exact,
        within: total.within + result.summary.within,
        beyond: total.beyond + result.summary.beyond,
        unmodeled: total.unmodeled + result.summary.unmodeled,
        assumed: total.assumed + result.summary.assumed,
        unknownSource: total.unknownSource + result.summary.unknownSource,
        strict: {
          rows: total.strict.rows + result.summary.strict.rows,
          exact: total.strict.exact + result.summary.strict.exact,
          within: total.strict.within + result.summary.strict.within,
          beyond: total.strict.beyond + result.summary.strict.beyond,
        },
      }),
      {
        rows: 0,
        exact: 0,
        within: 0,
        beyond: 0,
        unmodeled: 0,
        assumed: 0,
        unknownSource: 0,
        strict: { rows: 0, exact: 0, within: 0, beyond: 0 },
      },
    );
    const allRows = results.flatMap((result) => result.rows);
    const buckets = residualBuckets(allRows);
    const units = {};
    for (const row of allRows) {
      if (row.numeric === 'unmodeled') continue;
      const bucket = (units[row.unit] ??= { rows: 0, exact: 0, within: 0, beyond: 0, strict: 0, magnitudes: [] });
      bucket.rows += 1;
      bucket[row.numeric] += 1;
      if (!row.flags.includes('assumed-source') && !row.flags.includes('unknown-source')) bucket.strict += 1;
      bucket.magnitudes.push(Math.abs(row.residual));
    }
    for (const bucket of Object.values(units)) {
      bucket.magnitudes.sort((left, right) => left - right);
      bucket.median = bucket.magnitudes[Math.floor(bucket.magnitudes.length / 2)] ?? 0;
      bucket.max = bucket.magnitudes.at(-1) ?? 0;
      delete bucket.magnitudes;
    }
    // Per-attribute table, generated from the same rows the totals come from, and checked against
    // them; a drifting summary must fail the run instead of being pasted into the report.
    const statTable = buildStatTable(allRows);
    assertConsistent({ totals, statTable, units });
    const assumptionRows = countAssumptionRows(allRows);
    const variants = {
      breachRule: variantRun(characters, db, weapons, { nodeActivation: 'breach-rule' }),
      nodesNone: variantRun(characters, db, weapons, { nodeActivation: 'none' }),
      nodesAll: variantRun(characters, db, weapons, { nodeActivation: 'all' }),
      passiveNone: variantRun(characters, db, weapons, { options: { weaponPassive: 'none' } }),
      passiveText: variantRun(characters, db, weapons, { options: { weaponPassive: 'text' } }),
      weaponExportBasis: variantRun(characters, db, weapons, { options: { weaponStats: 'export', weaponPassive: 'text' } }),
      roundingFloat: variantRun(characters, db, weapons, { options: { rounding: 'float' } }),
      roundingFloorPerSource: variantRun(characters, db, weapons, { options: { rounding: 'floor-per-source' } }),
      roundingRoundPerSource: variantRun(characters, db, weapons, { options: { rounding: 'round-per-source' } }),
      echoValidOnly: variantRun(characters, db, weapons, { options: { echoFilter: 'valid-only' } }),
      displayRound: variantRun(characters, db, weapons, {}, 'round'),
    };
    const facts = evidence(characters, db, results, variants);
    const precision = precisionReport(characters, db, weapons);
    // Percent rows are compared before any panel truncation, so they carry the truncation evidence
    // directly: a 1-decimal truncating panel can only produce residuals in [0, 0.1).
    const EPS = 1e-9;
    const percentRows = allRows.filter((row) => row.numeric !== 'unmodeled' && row.unit === 'percent');
    const truncation = {
      rows: percentRows.length,
      negative: percentRows.filter((row) => row.residual < -EPS).length,
      insideOneStep: percentRows.filter((row) => row.residual >= -EPS && row.residual < 0.1).length,
      max: Number(
        percentRows.reduce((max, row) => Math.max(max, row.residual), 0).toFixed(6),
      ),
      truncationOnly: results.flatMap((result) =>
        result.rows
          .filter((row) => row.alternates?.round === 'beyond' && row.numeric !== 'beyond')
          .map((row) => ({
            roleId: result.character.id,
            name: row.name,
            unit: row.unit,
            predicted: row.predicted,
            panel: row.panel,
            residual: Number(row.residual.toFixed(6)),
            interval: row.interval,
          })),
      ),
    };
    const unresolved = results.flatMap((result) =>
      result.rows.filter((row) => row.numeric === 'beyond').map((row) => ({ result, row })),
    );
    const tierDecisions = results.flatMap((result) => result.sonataTiers);
    const tierCount = tierDecisions.reduce(
      (total, tier) => ({ ...total, [tier.decision]: (total[tier.decision] ?? 0) + 1 }),
      {},
    );
    const flagged = results.filter((result) => result.primary.gaps.length > 0);
    const stageOne = STAGE_ONE_SAMPLES.map((id) => results.find((result) => result.character.id === id)).filter(Boolean);

    const nodeStateCounts = results.reduce((total, result) => {
      const state = result.breakList.state;
      total[state] = (total[state] ?? 0) + 1;
      return total;
    }, {});
    const passiveStatusCounts = results.reduce((total, result) => {
      const status = result.primary.weaponPassive.status ?? result.primary.weaponPassive.mode;
      total[status] = (total[status] ?? 0) + 1;
      return total;
    }, {});
    const weaponOriginCounts = results.reduce((total, result) => {
      total[result.weaponOrigin] = (total[result.weaponOrigin] ?? 0) + 1;
      return total;
    }, {});

    const document = {
      tool: 'tools/combat-panel/run-experiment.mjs',
      export: { file: basename(exportPath), exportedAt: exported.exportedAt, schemaVersion: exported.schemaVersion },
      nanoka: { file: basename(dbPath), version: db.version, lang: db.lang, versions: db.versions() },
      weapons: {
        cache: `${version}/${lang}`,
        preparedAt: weapons.manifest?.preparedAt,
        prepared: weapons.byId.size,
        origins: weaponOriginCounts,
        missing: [...weapons.byId.entries()].filter(([, detail]) => detail === undefined).map(([id]) => id),
      },
      assumptions: ASSUMPTIONS,
      mapping: MAPPING,
      variant: VARIANT_RULE,
      nodeStates: nodeStateCounts,
      passiveStatus: passiveStatusCounts,
      characters: results.map((result) => ({
        roleId: result.character.id,
        level: result.character.level,
        breach: result.character.breach,
        element: result.descriptor.element,
        echoes: (result.character.echoes?.items ?? []).length,
        breakList: result.breakList,
        weaponOrigin: result.weaponOrigin,
        weaponPassive: result.primary.weaponPassive,
        rows: result.rows,
        summary: result.summary,
        gaps: result.primary.gaps,
      })),
      totals,
      variants,
      buckets,
      units,
      statTable,
      assumptionRows,
      evidence: facts,
      precision,
      truncation,
    };

    const out = [`# 战斗计算阶段 1.5：静态面板重建实验（离线、可复跑、修订版）`, ''];
    out.push('## 1. 数据来源与版本');
    out.push(line('  库街区开发导出:', displayPath(exportPath)));
    out.push(line('  格式:', exported.format, 'schemaVersion', exported.schemaVersion, 'pluginVersion', exported.pluginVersion));
    out.push(line('  导出时间:', exported.exportedAt));
    out.push(line('  Nanoka 缓存:', displayPath(dbPath), `固定版本 ${db.version}，语言 ${db.lang}`));
    for (const row of db.versions()) out.push(line('   ', row.version, row.lang, row.kind, row.level, `${row.rows} 行`));
    out.push(
      line(
        '  公开武器快照:',
        `版本 ${version}，语言 ${lang}，就绪 ${weapons.byId.size} 把`,
        `（${Object.entries(weaponOriginCounts)
          .map(([origin, count]) => `${origin} ${count}`)
          .join('；')}）`,
      ),
    );
    out.push(line('  角色:', `${characters.length} 名；有声骸 ${withEchoes.length} 名，无声骸 ${withoutEchoes.length} 名`));
    out.push('');
    out.push('## 2. 映射依据：skillBreakList → Nanoka skill_trees（当前基准）');
    for (const item of MAPPING) out.push(`  ${item}`);
    out.push(`  状态分布: ${JSON.stringify(nodeStateCounts)}`);
    out.push('');
    out.push('## 3. 重建假设（含证据等级与历史口径）');
    for (const assumption of ASSUMPTIONS) out.push(`  ${assumption}`);
    out.push(`  ${VARIANT_RULE}`);
    out.push('');
    out.push('## 4. 逐角色结果');
    const tableRows = [['角色', '等级', '突破', '声骸', '技能树', '武器被动', '行', '精确', '容差内', '超出', '最大残差', '归因']];
    for (const result of results) {
      const worst = result.rows
        .filter((row) => row.numeric === 'beyond')
        .sort((left, right) => Math.abs(right.residual) - Math.abs(left.residual))[0];
      const largest = [...result.rows]
        .filter((row) => row.numeric !== 'unmodeled')
        .sort((left, right) => Math.abs(right.residual) - Math.abs(left.residual))[0];
      tableRows.push([
        String(result.character.id),
        String(result.character.level),
        String(result.character.breach),
        String((result.character.echoes?.items ?? []).length),
        result.breakList.state,
        result.primary.weaponPassive.status ?? result.primary.weaponPassive.mode,
        String(result.summary.rows),
        String(result.summary.exact),
        String(result.summary.within),
        String(result.summary.beyond),
        largest ? `${largest.name} ${format(largest.residual, largest.unit)}` : '—',
        worst?.cause?.code ?? (worst ? '未解释' : '—'),
      ]);
    }
    out.push(table(tableRows));
    out.push('');
    out.push('## 5. 覆盖率与误差分布（接受区间为模型值，不是准确率）');
    out.push(
      line(
        '  数值覆盖（skillBreakList + 结构化武器）:',
        coverage(totals.exact + totals.within, totals.rows),
        '在区间内；精确',
        coverage(totals.exact, totals.rows),
        '；超出区间',
        coverage(totals.beyond, totals.rows),
      ),
    );
    out.push(
      line(
        '  严格覆盖（只算无假设、无未知来源的行）:',
        `${totals.strict.rows} 行`,
        coverage(totals.strict.exact + totals.strict.within, totals.strict.rows),
        '在区间内；精确',
        coverage(totals.strict.exact, totals.strict.rows),
        '；超出',
        String(totals.strict.beyond),
      ),
    );
    for (const [group, list] of [
      ['有声骸', withEchoes],
      ['无声骸', withoutEchoes],
    ]) {
      const sum = list.reduce(
        (total, result) => ({
          rows: total.rows + result.summary.rows,
          exact: total.exact + result.summary.exact,
          within: total.within + result.summary.within,
          beyond: total.beyond + result.summary.beyond,
          strict: total.strict + result.summary.strict.rows,
        }),
        { rows: 0, exact: 0, within: 0, beyond: 0, strict: 0 },
      );
      out.push(
        line(
          '  ',
          group,
          `${list.length} 名`,
          coverage(sum.exact + sum.within, sum.rows),
          '在区间内；精确',
          coverage(sum.exact, sum.rows),
          '；超出',
          String(sum.beyond),
          '；严格行',
          String(sum.strict),
        ),
      );
    }
    out.push('  按节点状态分组（同一批行，只是分组方式不同）:');
    for (const state of Object.keys(nodeStateCounts).sort()) {
      const list = results.filter((result) => result.breakList.state === state);
      const sum = list.reduce(
        (total, result) => ({
          rows: total.rows + result.summary.rows,
          exact: total.exact + result.summary.exact,
          within: total.within + result.summary.within,
          beyond: total.beyond + result.summary.beyond,
        }),
        { rows: 0, exact: 0, within: 0, beyond: 0 },
      );
      out.push(
        line(
          '   ',
          state.padEnd(16),
          `${list.length} 名`,
          `${sum.rows} 行`,
          coverage(sum.exact + sum.within, sum.rows),
          '在区间内；精确',
          String(sum.exact),
          '；超出',
          String(sum.beyond),
        ),
      );
    }
    out.push('  残差分布（计数，单位分列）:');
    for (const [unit, edges] of Object.entries(BUCKET_EDGES)) {
      const labels = edges.map((edge, index) => (index === 0 ? '=0' : `≤${edge}`)).join(' / ');
      out.push(`    ${unit.padEnd(9)} ${labels} / 其余 -> ${(buckets[unit] ?? []).join(' / ')}`);
    }
    out.push('  单位统计（含严格行）:');
    for (const [unit, bucket] of Object.entries(units)) {
      out.push(
        line(
          '   ',
          unit.padEnd(9),
          `${bucket.rows} 行`,
          `精确 ${bucket.exact}`,
          `区间内 ${bucket.within}`,
          `超出 ${bucket.beyond}`,
          `严格 ${bucket.strict}`,
          `|残差| 中位数 ${bucket.median.toFixed(2)}`,
          `最大 ${bucket.max.toFixed(2)}`,
        ),
      );
    }
    out.push('');
    out.push('## 6. 按属性汇总（从逐行结果生成，合计已校验）');
    const statRows = [['属性', '单位', '行', '精确', '区间内', '超出', '最大残差']];
    for (const entry of statTable) {
      statRows.push([
        entry.name,
        entry.unit,
        String(entry.rows),
        String(entry.exact),
        String(entry.within),
        String(entry.beyond),
        format(entry.maxAbs, entry.unit),
      ]);
    }
    for (const [unit, bucket] of Object.entries(units)) {
      statRows.push([
        `合计(${unit})`,
        unit,
        String(bucket.rows),
        String(bucket.exact),
        String(bucket.within),
        String(bucket.beyond),
        format(bucket.max, unit),
      ]);
    }
    statRows.push([
      '合计(全部)',
      '—',
      String(totals.rows),
      String(totals.exact),
      String(totals.within),
      String(totals.beyond),
      '—',
    ]);
    out.push(table(statRows));
    out.push('  校验: 各属性行数之和 = 合计行数；各单位合计 = 单位统计；脚本在打印前已断言，不成立则报错退出。');
    out.push('');
    out.push('## 7. 变体矩阵（同一批行，逐个改变一个口径）');
    for (const [name, variant] of Object.entries(variants)) {
      out.push(
        line(
          '  ',
          name.padEnd(20),
          `${variant.rows} 行`,
          `精确 ${variant.exact} (${percent(variant.exact, variant.rows)})`,
          `区间内 ${variant.within}`,
          `超出 ${variant.beyond}`,
        ),
      );
    }
    out.push('  变体之间只差一个口径，用来量化口径影响；它们不构成对游戏规则的证据。');
    out.push('');
    out.push('## 8. 原始精度与显示截断');
    out.push(
      line(
        '  白值差（Nanoka 原始 vs 导出显示）:',
        `${precision.whiteChanges.length} 名角色的武器`,
        precision.whiteChanges.length === 0
          ? ''
          : `（${precision.whiteChanges
              .map((item) => `${item.roleId}/${item.weaponId}: ${item.shown} → ${item.raw}`)
              .join('；')}）`,
      ),
    );
    out.push(
      line(
        '  预测值随精度口径变化的行:',
        `${precision.rows.length} 行`,
        '（下面只列百分比行，绝对值行的变化由白值差决定）',
      ),
    );
    const percentChanges = precision.rows.filter((row) => row.unit === 'percent');
    for (const row of percentChanges.slice(0, 12)) {
      out.push(
        line(
          '   ',
          `${row.roleId} ${row.name}`,
          `原始 ${row.rawPredicted.toFixed(4)} (残差 ${format(row.rawResidual, row.unit)}, ${row.rawStatus})`,
          `显示 ${row.shownPredicted.toFixed(1)} (残差 ${format(row.shownResidual, row.unit)}, ${row.shownStatus})`,
          `面板 ${row.panel}`,
        ),
      );
    }
    out.push('  说明: 面板百分比按 1 位小数截断；导出字符串的武器副属性同样截断，因此“显示口径”下这些行是 0 残差、');
    out.push('  “原始口径”下残差为正值并落在显示步长内。两个口径都报告，截断模型与四舍五入模型的差异见变体 displayRound。');
    out.push(
      line(
        '  截断证据（百分比行，不依赖输入误差项）:',
        `${truncation.insideOneStep}/${truncation.rows} 行的残差落在 [0, 0.1)`,
        `；负残差 ${truncation.negative} 行`,
        `；最大 ${format(truncation.max, 'percent')}`,
      ),
    );
    out.push(
      line(
        '  只在截断模型下成立的行:',
        truncation.truncationOnly.length === 0
          ? '无'
          : truncation.truncationOnly
              .map(
                (row) =>
                  `${row.roleId} ${row.name} 面板 ${row.panel} 原始 ${row.predicted} (${format(row.residual, row.unit)}，区间 ${formatInterval(row.interval)})`,
              )
              .join('；'),
      ),
    );
    out.push('  这类行是“面板截断而不是四舍五入”的最干净证据：它没有声骸来源，残差完全来自原始值与面板显示。');
    out.push('');
    out.push('## 9. 阶段一样本复核（同一脚本、同一批输入）');
    for (const result of stageOne) {
      const wanted = ['atk', 'critRate', 'critDmg', 'energyRegen', `elementDmg:${result.descriptor.element}`];
      const cells = wanted
        .map((stat) => result.rows.find((row) => row.stat === stat))
        .filter(Boolean)
        .map((row) => `${row.name} ${row.predicted.toFixed(2)}/${row.panel} (${format(row.residual, row.unit)})`);
      out.push(
        line(
          '  ',
          String(result.character.id),
          `攻击 ${result.primary.values.atkBase.white}×(1+${result.primary.values.atkBase.percent.toFixed(2)}%)+${result.primary.values.atkBase.flat}`,
          cells.join(' | '),
        ),
      );
      out.push(...describeSources(result.primary, result.descriptor).split('\n').map((text) => `  ${text.trim()}`));
    }
    out.push('');
    out.push('## 10. 假设与未知的传播');
    out.push(
      line(
        '    假设来源:',
        `共 ${assumptionRows.assumed.any} 行`,
        `；属性节点 ${assumptionRows.assumed.node}`,
        `；武器文本回退 ${assumptionRows.assumed.weaponText}`,
        `；被动全为条件型 ${assumptionRows.assumed.weaponConditional}`,
        `；其他 ${assumptionRows.assumed.other}`,
        `（占 ${totals.rows} 行的 ${percent(assumptionRows.assumed.any, totals.rows)}）`,
      ),
    );
    out.push(
      line(
        '    未知来源:',
        `共 ${assumptionRows.unknown.any} 行`,
        `；武器被动资料缺失 ${assumptionRows.unknown.weaponPassive}`,
        '；技能树位置未知',
        String(assumptionRows.unknown.breakList),
        '；角色表/机制数值缺口',
        String(assumptionRows.unknown.characterSheet),
        `；其他 ${assumptionRows.unknown.other}`,
        `（占 ${percent(assumptionRows.unknown.any, totals.rows)}）`,
      ),
    );
    out.push(
      line(
        '    无任何假设/未知（严格行）:',
        `${totals.strict.rows} 行（${percent(totals.strict.rows, totals.rows)}）`,
        `其中精确 ${totals.strict.exact}、区间内 ${totals.strict.within}、超出 ${totals.strict.beyond}`,
      ),
    );
    out.push('  缺口标记（按来源合并，括号内为受影响的属性行，* 表示所有行）:');
    if (flagged.length === 0) out.push('    无');
    for (const result of flagged) {
      const grouped = new Map();
      for (const gap of result.primary.gaps) {
        const key = `${gap.origin}/${gap.certainty ?? 'unknown'}: ${gap.reason}`;
        const stats = grouped.get(key) ?? new Set();
        stats.add(gap.stat ?? '*');
        grouped.set(key, stats);
      }
      out.push(
        line(
          '   ',
          String(result.character.id),
          [...grouped].map(([key, stats]) => `${key} [${[...stats].join(',')}]`).join('; '),
        ),
      );
    }
    out.push('');
    out.push('## 11. 数据缺口与旁证');
    const completeness = {
      sheet: results.filter((result) => result.input.nanoka.base !== undefined).length,
      weapon: results.filter((result) => result.input.weaponDetail?.attack !== undefined).length,
      panel: results.filter((result) => (result.character.attributes ?? []).length > 0).length,
      weakness: results.filter(
        (result) =>
          result.input.nanoka.weakness.breakRatio !== undefined && result.input.nanoka.weakness.mastery !== undefined,
      ).length,
    };
    out.push(
      line(
        '  输入完整性:',
        `角色表 ${completeness.sheet}/${characters.length}`,
        `；结构化武器 ${completeness.weapon}/${characters.length}`,
        `；面板行 ${completeness.panel}/${characters.length}`,
        `；stats_weakness ${completeness.weakness}/${characters.length}`,
      ),
    );
    out.push(line('  套装件数档判定:', JSON.stringify(tierCount), `共 ${tierDecisions.length} 档`));
    out.push(line('  武器被动状态分布:', JSON.stringify(passiveStatusCounts)));
    out.push(
      line(
        '  A3 `valid` 不是过滤器:',
        `${facts.invalidEchoStats} 条声骸词条 valid=false；`,
        `只计 valid=true 时 ${facts.echoVariant.rows} 行中区间内 ${facts.echoVariant.exact + facts.echoVariant.within}、超出 ${facts.echoVariant.beyond}`,
        `（全量计入时超出 ${totals.beyond} 行）`,
      ),
    );
    out.push(
      line(
        '  A4 5 件套:',
        `${facts.fivePiece.reached} 个可达 5 件的套装档中纯属性档 ${facts.fivePiece.static} 个`,
      ),
    );
    out.push(
      line(
        '  A5 武器被动双路径:',
        `${facts.weaponCross.length} 把武器同时有 Nanoka 结构化参数与本地化文本`,
        facts.weaponCross.length === 0
          ? ''
          : `（${facts.weaponCross
              .map(
                (item) =>
                  `${item.roleId}: 参数[${item.fromParam.join(',') || '无'}] vs 文本[${item.fromText.join(',') || '无'}] ${item.agree ? '一致' : '不一致'}`,
              )
              .join('；')}）`,
      ),
    );
    out.push(
      line(
        '  A6 共鸣链:',
        `${facts.chains.length} 份共鸣链文本以无条件属性分句开头`,
        facts.chains.length === 0
          ? ''
          : `（${facts.chains
              .map(
                (chain) =>
                  `${chain.roleId}#${chain.order}${chain.unlocked ? '' : '(未解锁)'}: ${chain.clauses
                    .map((clause) => `${clause.key}${clause.amount}`)
                    .join(',')}`,
              )
              .join('; ')}）`,
      ),
    );
    const chainChecks = facts.chains
      .filter((chain) => chain.unlocked)
      .map((chain) => {
        const result = results.find((item) => item.character.id === chain.roleId);
        const clause = chain.clauses[0];
        const row = result?.rows.find((item) => item.stat === clause.key);
        if (!row) return `${chain.roleId}#${chain.order}: 面板没有对应行，样本内未计入 ${clause.key}`;
        return `${chain.roleId}#${chain.order}: 面板 ${row.panel}，主变体残差 ${format(row.residual, row.unit)}`;
      });
    if (chainChecks.length > 0) out.push(`    已解锁分句的面板核对: ${chainChecks.join('；')}`);
    out.push(
      line(
        '  A7 固有技能:',
        `${facts.inherent.length} 份固有技能文本以无条件属性分句开头`,
        `；本批 ${results.filter((result) => result.breakList.state === 'complete').length} 名角色的固有技能随技能树解锁`,
      ),
    );
    out.push('');
    out.push('## 12. 未解残差与归因');
    if (unresolved.length === 0) out.push('  无');
    for (const { result, row } of unresolved) {
      out.push(
        line(
          '  ',
          String(result.character.id),
          row.name,
          `重建 ${row.predicted}`,
          `面板 ${row.panel}`,
          format(row.residual, row.unit),
          `区间 ${formatInterval(row.interval)}`,
          row.cause ? `${row.cause.code}: ${row.cause.detail}` : '未解释',
        ),
      );
    }
    out.push('');
    out.push('## 13. 复现命令');
    out.push('  node tools/combat-panel/prepare-weapon-data.mjs      # 一次性公开数据准备（联网，写在隔离缓存）');
    out.push('  node tools/combat-panel/run-experiment.mjs           # 离线全量复算');
    out.push('  node tools/combat-panel/run-experiment.mjs --json    # 同一批数字，机器可读');
    out.push('  node tools/combat-panel/run-experiment.mjs --explain 1102');
    out.push('  node --test tools/combat-panel/');

    return { document, text: `${out.join('\n')}\n`, results };
  } finally {
    db.close();
  }
}

/** Per-character source breakdown, used by `--explain`. */
export function explain({
  exportPath = DEFAULT_EXPORT,
  dbPath = defaultDatabasePath(),
  weaponCache = cacheDirFor(DEFAULT_CACHE_ROOT, DEFAULT_VERSION, DEFAULT_LANG),
  version = DEFAULT_VERSION,
  lang = DEFAULT_LANG,
  roleId,
} = {}) {
  const exported = JSON.parse(readFileSync(exportPath, 'utf8'));
  const characters = exported.data?.roles?.[0]?.roster?.characters ?? [];
  const character = characters.find((row) => row.id === roleId);
  if (!character) throw new Error(`role ${roleId} is not in the export`);
  const weapons = readPreparedWeapons(weaponCache);
  const db = openNanoka(dbPath, { version, lang });
  try {
    const result = runCharacter(character, db, weapons);
    const rows = [
      ['属性', '重建', '面板', '残差', '接受区间', '状态', '归因'],
      ...result.rows
        .filter((row) => row.numeric !== 'unmodeled')
        .map((row) => [
          row.name,
          row.predicted.toFixed(3),
          String(row.panel),
          format(row.residual, row.unit),
          formatInterval(row.interval),
          row.numeric,
          row.cause?.code ?? '',
        ]),
    ];
    const header = [
      `角色 ${result.character.id} 等级 ${result.character.level} 突破 ${result.character.breach} 元素 ${result.descriptor.element}`,
      `主口径: skillBreakList 位置码 ${JSON.stringify(result.character.skillBreakList ?? null)}`,
      VARIANT_RULE,
      describeSources(result.primary, result.descriptor),
      '面板比对:',
      table(rows),
    ];
    return `${header.join('\n')}\n`;
  } finally {
    db.close();
  }
}

function parseArgs(argv) {
  const options = {
    exportPath: DEFAULT_EXPORT,
    dbPath: defaultDatabasePath(),
    weaponCache: cacheDirFor(DEFAULT_CACHE_ROOT, DEFAULT_VERSION, DEFAULT_LANG),
    version: DEFAULT_VERSION,
    lang: DEFAULT_LANG,
    json: false,
    explain: undefined,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--json') options.json = true;
    else if (argument === '--export') options.exportPath = resolve(argv[(index += 1)]);
    else if (argument === '--db') options.dbPath = resolve(argv[(index += 1)]);
    else if (argument === '--weapons') options.weaponCache = resolve(argv[(index += 1)]);
    else if (argument === '--version') options.version = argv[(index += 1)];
    else if (argument === '--lang') options.lang = argv[(index += 1)];
    else if (argument === '--explain') options.explain = Number(argv[(index += 1)]);
    else if (argument === '--help' || argument === '-h') options.help = true;
    else throw new Error(`unknown argument: ${argument}`);
  }
  return options;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(
      [
        'node tools/combat-panel/run-experiment.mjs [--export <file>] [--db <wuwa.sqlite>]',
        '  [--weapons <dir>] [--version 3.8] [--lang zh] [--explain <roleId>] [--json]',
        '',
      ].join('\n'),
    );
    return;
  }
  if (options.explain !== undefined) {
    process.stdout.write(explain({ ...options, roleId: options.explain }));
    return;
  }
  const report = runExperiment(options);
  process.stdout.write(options.json ? `${JSON.stringify(report.document, null, 2)}\n` : report.text);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
