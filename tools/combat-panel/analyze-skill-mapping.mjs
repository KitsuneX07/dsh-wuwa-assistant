// Read-only feasibility analysis: can the 65 template characters' Nanoka skill data be turned into
// named combat moves (招式) with per-segment multiplier curves?
//
// Input: the pinned Nanoka 3.8 zh character detail for every id in
// `src/host/combat/templates.generated.json`. The local `wuwa_db` cache is read first; an id that
// is missing from the cache is fetched once from the pinned upstream file and kept in memory.
// Nothing is written: no cache row, no template, no config, no locale.
//
//   node tools/combat-panel/analyze-skill-mapping.mjs                     human-readable report
//   node tools/combat-panel/analyze-skill-mapping.mjs --json              full analysis as JSON
//   node tools/combat-panel/analyze-skill-mapping.mjs --character 1211    row-by-row detail
//   node tools/combat-panel/analyze-skill-mapping.mjs --no-fetch          cache only, no network
//
// The units, matching rules and their boundaries are defined in RULES below; every count in the
// report follows from them and nothing else.

import { readFile } from 'node:fs/promises';
import { defaultDatabasePath, openNanoka } from './lib/nanoka.mjs';

const VERSION = '3.8';
const LANG = 'zh';
/** `rate_lv` and the percent display are ten-thousandths; one display step is 1 unit. */
const DISPLAY_HALF_STEP = 0.55;
/** Below this many overlapping level columns a curve match is possible but not trustworthy. */
const MIN_COMPARABLE_LEVELS = 10;

const RULES = [
  '招式行 (row)   = skill_trees[*].skill.level[L] 中名称含“伤害”且不是数值类目（冷却/消耗/回复/持续时间/耐力/层数…）的条目；一行 = 面板上一条可见的招式或分段。',
  '分段 (term)    = 一行倍率显示中由“+”连接的一个百分数项，如 15.18%*2 或 8.76%*3+26.28% 中的 8.76%*3 与 26.28%；term 是唯一存在逐等级倍率曲线的最小单位。',
  '显示次数        = “*N”中的 N，只按显示次数统计，不当作战中命中数（多段/召唤/条件段都会偏离）。',
  '伤害条目 (entry) = skill.damage[id]，携带 element / type / related_property / rate_lv；rate_lv 为万分之一个百分点（2450 = 24.50%）。',
  '可比等级        = min(该行 param 列数, 该条目 rate_lv 长度)；比较必须覆盖全部可比列（不是只看 10 级），列数不足时记为证据不足。',
  '曲线相等        = 全部可比列差值 ≤ 0.55 个万分点（显示按 0.01% 取整，半阶 0.5，留 0.05 余量）。',
  '候选范围        = 同一 skill_trees 节点内的非占位条目（element ≠ 0，曲线非全 0）；跨节点同倍率不算本行命中。',
  '唯一匹配        = 该 term 在同一节点恰好命中 1 个条目。',
  '多候选同属性    = 命中 ≥2 个条目，但它们的 (element, type, related_property) 集合只有 1 种：结算数值/类型相同，可互换使用，但 ID 归属不唯一。',
  '多候选异属性    = 命中 ≥2 个条目且属性集合 >1 种：曲线无法定 ID，必须靠招式名/形态/机制判定（人工核对）。',
  '无匹配          = 同节点没有任何条目的曲线与该 term 相等：招式显示有倍率，但缺 element/type/related_property（人工核对，且需要机制或人工补属性）。',
  '证据不足        = 有候选但可比等级 < 10 列（多为 rate_lv 只有 1 个值的条目），单点相等可能是巧合，单独标记。',
  '孤儿条目        = 本节点内没有任何招式行的 term 与它曲线相等的条目；按成因分为 占位 / 该节点无展示行 / 曲线过短 / 同比缩放(常数 k≠1) / 固定偏移(常数 d) / 无法对应。',
  '形态与模态      = 布景/幻灭、解伞/拢伞这类攻击形态在数据中只体现为行名与重复条目，没有结构化字段；skill_branches 只存“共鸣模态”（效应体系）标签，不是攻击形态（已验证：5 个角色均只有“共鸣模态·XX”）。',
  '重叠说明        = 招式行是 term 的父集（一行可含多个 term，multiTermRows 属重叠）；孤儿条目按条目计，与 term 计数不同单位，不可相加成一个“缺失数”。',
];

const args = process.argv.slice(2);
const jsonOut = args.includes('--json');
const noFetch = args.includes('--no-fetch');
const characterIndex = args.indexOf('--character');
const detailId = characterIndex === -1 ? undefined : Number(args[characterIndex + 1]);

const nonDamageName = /(伤害减免|伤害加成|伤害提升|抗性)/;
/** Damage types a skill node may legitimately settle as; used only as a secondary disambiguation. */
const EXPECTED_TYPES_BY_SKILL = {
  常态攻击: [0, 1],
  重击: [1],
  共鸣技能: [4],
  共鸣解放: [2],
  变奏技能: [3],
  延奏技能: [7],
  共鸣回路: [0, 1, 2, 4, 5],
  固有技能: [],
  谐度破坏: [],
};

function isDamageRow(name) {
  const text = String(name ?? '');
  if (!text.includes('伤害')) return false;
  if (nonDamageName.test(text)) return false;
  return !/(冷却|消耗|回复|持续时间|耐力|层数|次数|上限|间隔|时长)/.test(text);
}

/** `"8.76%*3+26.28%"` -> `[{ pct: 8.76, count: 3 }, { pct: 26.28, count: 1 }]`; undefined if not a percent display. */
function parsePercentTerms(expression) {
  if (typeof expression !== 'string') return undefined;
  const terms = [];
  for (const part of expression.split('+')) {
    const match = /^(\d+(?:\.\d+)?)%(?:\*(\d+))?$/.exec(part.trim());
    if (!match) return undefined;
    const pct = Number(match[1]);
    if (!Number.isFinite(pct)) return undefined;
    terms.push({ pct, count: match[2] === undefined ? 1 : Number(match[2]) });
  }
  return terms.length > 0 ? terms : undefined;
}

/** One row's `param[0]` -> one curve per term index, in ten-thousandth display units. */
function rowTermCurves(param) {
  if (!Array.isArray(param)) return undefined;
  const columns = param.map(parsePercentTerms);
  if (columns.length === 0 || columns.some(terms => terms === undefined)) return undefined;
  const width = columns[0].length;
  if (columns.some(terms => terms.length !== width)) return undefined;
  return Array.from({ length: width }, (_, index) => columns.map(terms => Math.round(terms[index].pct * 100)));
}

function sameCurve(left, right) {
  const length = Math.min(left.length, right.length);
  if (length === 0) return false;
  for (let index = 0; index < length; index++) if (Math.abs(left[index] - right[index]) > DISPLAY_HALF_STEP) return false;
  return true;
}

/** Constant ratio `right = left * k`: tolerance grows with k because display rounding is amplified. */
function constantRatio(left, right) {
  const length = Math.min(left.length, right.length);
  if (length === 0 || left[0] === 0) return undefined;
  const k = right[0] / left[0];
  if (!Number.isFinite(k) || k <= 0) return undefined;
  const tolerance = DISPLAY_HALF_STEP * (1 + k);
  for (let index = 0; index < length; index++) if (Math.abs(left[index] * k - right[index]) > tolerance) return undefined;
  return k;
}

/** Constant offset `right = left + d`. */
function constantOffset(left, right) {
  const length = Math.min(left.length, right.length);
  if (length === 0) return undefined;
  const offset = right[0] - left[0];
  for (let index = 0; index < length; index++) if (Math.abs(left[index] + offset - right[index]) > DISPLAY_HALF_STEP) return undefined;
  return offset;
}

// ---------------------------------------------------------------------------------------------
// Source: template ids, then cache, then pinned upstream for a cache miss only.

const templates = JSON.parse(await readFile(new URL('../../src/host/combat/templates.generated.json', import.meta.url), 'utf8'));
const wanted = templates.characters.map(character => ({ id: character.id, name: character.name }));
const databaseFile = defaultDatabasePath();
const db = openNanoka(databaseFile, { version: VERSION, lang: LANG });
const cacheRows = db.versions().filter(row => row.version === VERSION && row.lang === LANG);
const coverage = db.coverage();
const details = new Map();
const sources = [];
for (const { id } of wanted) {
  const cached = db.character(id);
  if (cached) {
    sources.push({ id, from: 'cache', fetchedAt: db.characterFetchedAt(id) });
    details.set(id, cached);
    continue;
  }
  if (noFetch) {
    sources.push({ id, from: 'missing' });
    continue;
  }
  const url = `https://static.nanoka.cc/ww/${VERSION}/${LANG}/character/${id}.json`;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    details.set(id, await response.json());
    sources.push({ id, from: 'fetch', url });
  } catch (error) {
    sources.push({ id, from: `fetch-failed:${error.message}` });
  }
}
db.close();

// ---------------------------------------------------------------------------------------------
// Analysis

const analysed = [];
for (const { id, name } of wanted) {
  const detail = details.get(id);
  const record = {
    id,
    name,
    missing: !detail,
    branches: Object.keys(detail?.skill_branches ?? {}).length,
    nodes: 0,
    rows: [],
    metaRows: 0,
    terms: [],
    entries: [],
  };
  analysed.push(record);
  if (!detail) continue;
  for (const [nodeKey, node] of Object.entries(detail.skill_trees ?? {})) {
    const skill = node?.skill;
    if (!skill) continue;
    if (Object.keys(skill.level ?? {}).length > 0) record.nodes++;
    const nodeEntries = Object.entries(skill.damage ?? {}).map(([entryId, entry]) => ({
      id: entryId,
      character: id,
      characterName: name,
      nodeKey,
      skill: skill.name,
      skillType: skill.type,
      element: Number(entry.element),
      damageType: Number(entry.type),
      relatedProperty: entry.related_property,
      curve: Array.isArray(entry.rate_lv) ? entry.rate_lv.map(Number) : [],
    }));
    const nodeTerms = [];
    for (const [levelKey, level] of Object.entries(skill.level ?? {})) {
      const rowName = String(level.name ?? '');
      const base = { character: id, characterName: name, nodeKey, levelKey, row: rowName, skill: skill.name, skillType: skill.type };
      if (!isDamageRow(rowName)) {
        record.metaRows++;
        record.rows.push({ ...base, kind: 'meta' });
        continue;
      }
      const curves = rowTermCurves(level.param?.[0]);
      if (!curves) {
        record.rows.push({ ...base, kind: 'unparseable', display: level.param?.[0]?.[0] });
        continue;
      }
      record.rows.push({ ...base, kind: 'damage', columns: level.param[0].length, display: level.param[0][0] });
      const parsed = level.param[0].map(value => parsePercentTerms(value));
      curves.forEach((curve, index) => {
        const candidates = nodeEntries.filter(entry => entry.element !== 0 && entry.curve.length > 0 && sameCurve(curve, entry.curve));
        const attributes = [...new Set(candidates.map(entry => `${entry.element}|${entry.damageType}|${entry.relatedProperty}`))];
        const comparableLevels = candidates.length === 0 ? 0 : Math.min(...candidates.map(entry => Math.min(curve.length, entry.curve.length)));
        const term = {
          ...base,
          index,
          curve,
          comparableLevels,
          displayCount: parsed[0][index].count,
          countsPerLevel: parsed.map(terms => terms[index].count),
          candidates: candidates.map(entry => entry.id),
          attributes,
          status: candidates.length === 0 ? 'zero' : candidates.length === 1 ? 'unique' : attributes.length === 1 ? 'duplicate' : 'ambiguous',
        };
        const expectedTypes = EXPECTED_TYPES_BY_SKILL[skill.type] ?? [];
        term.typeFilteredCandidates = candidates.filter(entry => expectedTypes.includes(entry.damageType)).map(entry => entry.id);
        term.maxResidual = candidates.length === 0 ? 0 : Math.max(...candidates.map(entry => {
          const length = Math.min(curve.length, entry.curve.length);
          let residual = 0;
          for (let column = 0; column < length; column++) residual = Math.max(residual, Math.abs(curve[column] - entry.curve[column]));
          return residual;
        }));
        term.lowEvidence = term.status !== 'zero' && term.comparableLevels < MIN_COMPARABLE_LEVELS;
        nodeTerms.push(term);
        record.terms.push(term);
      });
    }
    for (const entry of nodeEntries) {
      entry.reachable = nodeTerms.some(term => entry.element !== 0 && sameCurve(term.curve, entry.curve));
      if (entry.reachable) continue;
      if (entry.element === 0 || entry.curve.length === 0 || entry.curve.every(value => value === 0)) entry.orphanKind = 'placeholder';
      else if (nodeTerms.length === 0) entry.orphanKind = 'noRows';
      else if (entry.curve.length < MIN_COMPARABLE_LEVELS) entry.orphanKind = 'shortCurve';
      else {
        const scale = nodeTerms.map(term => constantRatio(term.curve, entry.curve)).find(k => k !== undefined && Math.abs(k - 1) > 1e-9);
        const offset = nodeTerms.map(term => constantOffset(term.curve, entry.curve)).find(d => d !== undefined && Math.abs(d) > DISPLAY_HALF_STEP);
        if (scale !== undefined) { entry.orphanKind = 'scaled'; entry.scale = scale; }
        else if (offset !== undefined) { entry.orphanKind = 'offset'; entry.offset = offset; }
        else entry.orphanKind = 'unmapped';
      }
      entry.prefixLinked = nodeEntries.some(other => other !== entry && (other.id.startsWith(entry.id) || entry.id.startsWith(other.id)));
      record.entries.push(entry);
    }
    for (const entry of nodeEntries) if (entry.reachable) record.entries.push(entry);
  }
}

// ---------------------------------------------------------------------------------------------
// Aggregation

const allTerms = analysed.flatMap(record => record.terms);
const allEntries = analysed.flatMap(record => record.entries);
const allRows = analysed.flatMap(record => record.rows);
const damageRows = allRows.filter(row => row.kind !== 'meta');
const orphans = allEntries.filter(entry => entry.orphanKind);

const statusCounts = { unique: 0, duplicate: 0, ambiguous: 0, zero: 0 };
for (const term of allTerms) statusCounts[term.status]++;
const orphanCounts = { placeholder: 0, noRows: 0, shortCurve: 0, scaled: 0, offset: 0, unmapped: 0 };
for (const entry of orphans) orphanCounts[entry.orphanKind]++;

const rowKey = row => `${row.character}/${row.nodeKey}/${row.levelKey}`;
const termsByRow = new Map();
for (const term of allTerms) {
  const key = rowKey(term);
  if (!termsByRow.has(key)) termsByRow.set(key, []);
  termsByRow.get(key).push(term);
}
const rowStatus = { resolved: 0, duplicateOnly: 0, needsReview: 0, unparseable: 0 };
for (const row of damageRows) {
  if (row.kind === 'unparseable') { rowStatus.unparseable++; continue; }
  const rowTerms = termsByRow.get(rowKey(row)) ?? [];
  if (rowTerms.some(term => term.status === 'zero' || term.status === 'ambiguous' || term.lowEvidence)) rowStatus.needsReview++;
  else if (rowTerms.some(term => term.status === 'duplicate')) rowStatus.duplicateOnly++;
  else rowStatus.resolved++;
}
const candidateHistogram = { 0: 0, 1: 0, 2: 0, '3-5': 0, '6+': 0 };
for (const term of allTerms) {
  const size = term.candidates.length;
  candidateHistogram[size === 0 ? 0 : size === 1 ? 1 : size === 2 ? 2 : size <= 5 ? '3-5' : '6+'] += 1;
}
const columnHistogram = {};
for (const row of damageRows) if (row.kind === 'damage') columnHistogram[row.columns] = (columnHistogram[row.columns] ?? 0) + 1;
const rateLengthHistogram = {};
for (const entry of allEntries) rateLengthHistogram[entry.curve.length] = (rateLengthHistogram[entry.curve.length] ?? 0) + 1;
const multiTermRows = [...termsByRow.values()].filter(list => list.length > 1).length;
const rowsPerEntry = new Map();
for (const term of allTerms) {
  for (const candidate of term.candidates) {
    if (!rowsPerEntry.has(candidate)) rowsPerEntry.set(candidate, new Set());
    rowsPerEntry.get(candidate).add(rowKey(term));
  }
}
const sharedEntries = [...rowsPerEntry.values()].filter(set => set.size > 1).length;
const maxRowsPerEntry = Math.max(0, ...[...rowsPerEntry.values()].map(set => set.size));
const repeatedTermRows = [...termsByRow.values()].filter(list => new Set(list.map(term => term.curve.join())).size < list.length).length;
const multiHitRows = new Set(allTerms.filter(term => term.countsPerLevel.some(count => count > 1)).map(rowKey)).size;

const report = {
  source: {
    database: databaseFile,
    version: VERSION,
    lang: LANG,
    characters: wanted.length,
    cacheHits: sources.filter(source => source.from === 'cache').length,
    fetched: sources.filter(source => source.from === 'fetch').length,
    unavailable: sources.filter(source => source.from.startsWith('fetch-failed') || source.from === 'missing').map(source => source.id),
    cacheRows,
    coverage: coverage.slice(0, 2),
    fetchedAtRange: [sources.map(source => source.fetchedAt).filter(Boolean).sort()[0], sources.map(source => source.fetchedAt).filter(Boolean).sort().at(-1)],
  },
  rules: RULES,
  totals: {
    nodesWithRows: analysed.reduce((sum, record) => sum + record.nodes, 0),
    levelRows: allRows.length,
    damageRows: damageRows.filter(row => row.kind === 'damage').length,
    metaRows: allRows.filter(row => row.kind === 'meta').length,
    unparseableRows: rowStatus.unparseable,
    columnHistogram,
    rateLengthHistogram,
    candidateHistogram,
    terms: allTerms.length,
    entries: allEntries.length,
    ...statusCounts,
    lowEvidenceTerms: allTerms.filter(term => term.lowEvidence).length,
    maxMatchedResidual: allTerms.filter(term => term.candidates.length > 0).reduce((max, term) => Math.max(max, term.maxResidual), 0),
    rowsBySkillType: damageRows.reduce((accumulator, row) => ({ ...accumulator, [row.skillType]: (accumulator[row.skillType] ?? 0) + 1 }), {}),
    ambiguousResolvedBySkillType: allTerms.filter(term => term.status === 'ambiguous' && term.typeFilteredCandidates.length === 1).length,
    rowsResolved: rowStatus.resolved,
    rowsDuplicateOnly: rowStatus.duplicateOnly,
    rowsNeedsReview: rowStatus.needsReview,
    multiTermRows,
    sharedEntries,
    maxRowsPerEntry,
    repeatedTermRows,
    multiHitRows,
    orphans: orphans.length,
    orphanCounts,
    nonAttackEntries: allEntries.filter(entry => entry.element !== 0 && entry.relatedProperty !== '攻击').length,
    branchCharacters: analysed.filter(record => record.branches > 0).map(record => ({ id: record.id, name: record.name, branches: record.branches })),
    prefixLinkedOrphans: orphans.filter(entry => entry.prefixLinked).length,
    prefixLinkedByKind: orphans.reduce((accumulator, entry) => ({ ...accumulator, [entry.orphanKind]: (accumulator[entry.orphanKind] ?? 0) + (entry.prefixLinked ? 1 : 0) }), {}),
    scaleHistogram: orphans.filter(entry => entry.orphanKind === 'scaled').reduce((accumulator, entry) => {
      const key = entry.scale.toFixed(2);
      accumulator[key] = (accumulator[key] ?? 0) + 1;
      return accumulator;
    }, {}),
  },
  examples: {
    daniyaNormal: allTerms.filter(term => term.character === 1211 && term.nodeKey === '1' && isDamageRow(term.row)),
    daniyaSkill: allTerms.filter(term => term.character === 1211 && term.nodeKey === '2'),
    daniyaLiberation: allTerms.filter(term => term.character === 1211 && term.nodeKey === '3'),
    qingxiaoLiberation: allTerms.filter(term => term.character === 1413 && term.nodeKey === '3'),
    ambiguous: allTerms.filter(term => term.status === 'ambiguous'),
    zero: allTerms.filter(term => term.status === 'zero'),
    lowEvidence: allTerms.filter(term => term.lowEvidence),
    scaled: orphans.filter(entry => entry.orphanKind === 'scaled').slice(0, 12).map(entry => ({ ...entry, curve: entry.curve.slice(0, 3) })),
    offset: orphans.filter(entry => entry.orphanKind === 'offset').slice(0, 12).map(entry => ({ ...entry, curve: entry.curve.slice(0, 3) })),
    unmappedSamples: orphans.filter(entry => entry.orphanKind === 'unmapped').slice(0, 12).map(entry => ({ id: entry.id, characterName: entry.characterName, skill: entry.skill, element: entry.element, damageType: entry.damageType, curve: entry.curve.slice(0, 3) })),
  },
  characters: analysed.map(record => ({
    id: record.id,
    name: record.name,
    missing: record.missing,
    branches: record.branches,
    nodes: record.nodes,
    rows: record.rows.filter(row => row.kind === 'damage').length,
    unparseableRows: record.rows.filter(row => row.kind === 'unparseable').length,
    metaRows: record.metaRows,
    terms: record.terms.length,
    entries: record.entries.length,
    unique: record.terms.filter(term => term.status === 'unique').length,
    duplicate: record.terms.filter(term => term.status === 'duplicate').length,
    ambiguous: record.terms.filter(term => term.status === 'ambiguous').length,
    zero: record.terms.filter(term => term.status === 'zero').length,
    lowEvidence: record.terms.filter(term => term.lowEvidence).length,
    orphans: record.entries.filter(entry => entry.orphanKind).length,
    orphanKinds: record.entries.filter(entry => entry.orphanKind).reduce((accumulator, entry) => ({ ...accumulator, [entry.orphanKind]: (accumulator[entry.orphanKind] ?? 0) + 1 }), {}),
  })),
};

if (jsonOut) {
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

// ---------------------------------------------------------------------------------------------
// Report

const pct = (part, total) => (total === 0 ? '0.0' : ((part / total) * 100).toFixed(1));
const line = (label, value) => `  ${label.padEnd(26, ' ')} ${value}`;
/** Terminal width of a string: CJK and full-width punctuation count as two columns. */
const width = text => [...String(text)].reduce((sum, character) => sum + (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/.test(character) ? 2 : 1), 0);
const pad = (text, columns) => `${text}${' '.repeat(Math.max(0, columns - width(text)))}`;
const termLine = term => `    ${term.characterName} ${term.skill} / ${term.row} #${term.index}  ${(term.curve[0] / 100).toFixed(2)}%${term.displayCount > 1 ? `*${term.displayCount}` : ''}  候选=${term.candidates.length ? term.candidates.join(',') : '∅'}  属性=${term.attributes.join(' ') || '—'}  可比列=${term.comparableLevels}`;

if (detailId !== undefined) {
  const record = analysed.find(item => item.id === detailId);
  if (!record) {
    console.error(`character ${detailId} is not in templates.generated.json`);
    process.exit(1);
  }
  console.log(`\n${record.id} ${record.name}  branches=${record.branches}`);
  for (const row of record.rows) {
    if (row.kind === 'meta') {
      console.log(`  [meta] ${row.levelKey} ${row.row}`);
      continue;
    }
    const rowTerms = record.terms.filter(term => term.nodeKey === row.nodeKey && term.levelKey === row.levelKey);
    console.log(`\n  ${row.skill} / ${row.row}  (${row.kind}, cols=${row.columns ?? '?'}, display=${row.display ?? '—'})`);
    for (const term of rowTerms) console.log(termLine(term));
    if (row.kind === 'unparseable') console.log('    ! 非百分数显示，无法解析为分段');
  }
  const orphanEntries = record.entries.filter(entry => entry.orphanKind);
  if (orphanEntries.length > 0) {
    console.log(`\n  孤儿条目 ${orphanEntries.length}:`);
    for (const entry of orphanEntries) console.log(`    ${entry.id} [${entry.element}|${entry.damageType}|${entry.relatedProperty}] ${entry.skill} kind=${entry.orphanKind}${entry.scale ? ` k=${entry.scale.toFixed(3)}` : ''}${entry.offset ? ` d=${entry.offset}` : ''} curve=${JSON.stringify(entry.curve.slice(0, 3))}`);
  }
  process.exit(0);
}

const totals = report.totals;
console.log(`\n=== 招式映射可行性分析 (Nanoka ${VERSION} ${LANG}) ===\n`);
console.log('数据来源');
for (const rule of [line('模板角色数', report.source.characters), line('缓存命中', report.source.cacheHits), line('上游获取', report.source.fetched), line('不可用', report.source.unavailable.length ? report.source.unavailable.join(',') : '无'), line('缓存版本/lang', `${VERSION}/${LANG}`), line('缓存抓取时间', report.source.fetchedAtRange.join(' … '))]) console.log(rule);
console.log(`  缓存行: ${report.source.cacheRows.map(row => `${row.kind}:${row.rows}`).join(' ')}\n`);

console.log('统计单位与判定规则');
for (const [index, rule] of RULES.entries()) console.log(`  ${String(index + 1).padStart(2, ' ')}. ${rule}`);
console.log();

console.log('总量');
console.log(line('有等级行的节点', totals.nodesWithRows));
console.log(line('等级行 level', totals.levelRows));
console.log(line('招式行 (伤害)', `${totals.damageRows + totals.unparseableRows}  (可解析 ${totals.damageRows} / 不可解析 ${totals.unparseableRows})`));
console.log(line('非伤害行', totals.metaRows));
console.log(line('分段 term', totals.terms));
console.log(line('伤害条目 entry', totals.entries));
console.log();

console.log('正向：分段 term → 伤害条目');
console.log(line('唯一匹配 unique', `${totals.unique}  (${pct(totals.unique, totals.terms)}%)`));
console.log(line('多候选同属性', `${totals.duplicate}  (${pct(totals.duplicate, totals.terms)}%)`));
console.log(line('多候选异属性', `${totals.ambiguous}  (${pct(totals.ambiguous, totals.terms)}%)  ← 需人工核对`));
console.log(line('无匹配 zero', `${totals.zero}  (${pct(totals.zero, totals.terms)}%)  ← 需人工核对 + 机制/补属性`));
console.log(line('证据不足(可比<10列)', `${totals.lowEvidenceTerms}  (单点相等，不计入唯一匹配)`));
console.log(line('合计', `${totals.unique + totals.duplicate + totals.ambiguous + totals.zero} (= terms)`));
console.log(line('匹配残差上限', `${totals.maxMatchedResidual} 个万分点 (容差 ${DISPLAY_HALF_STEP}，残差 0 说明是精确相等而非容差命中)`));
console.log();
console.log('请求口径');
console.log(line('1 可提取伤害招式', `${totals.damageRows + totals.unparseableRows} 行（可解析 ${totals.damageRows}）/ ${totals.terms} 段`));
console.log(line('2 唯一匹配', `${totals.unique} 段  (${pct(totals.unique, totals.terms)}%)`));
console.log(line('3 多候选同属性', `${totals.duplicate} 段  (${pct(totals.duplicate, totals.terms)}%)`));
console.log(line('4 须人工核对', `${totals.ambiguous} 异属性 + ${totals.zero} 无匹配 = ${totals.ambiguous + totals.zero} 段；另 ${totals.unparseableRows} 行不可解析`));
console.log(line('4 二次规则可消解', `技能类型一致性只能再定 ${totals.ambiguousResolvedBySkillType} / ${totals.ambiguous} 个异属性段`));
console.log(line('5 须特殊机制支持', `${totals.orphans} 孤儿条目；另 ${totals.multiTermRows} 多分段行需逐段合成，${totals.branchCharacters.length} 个角色带共鸣模态标签`));
console.log();
console.log('招式行级汇总');
console.log(line('全部 term 可定', totals.rowsResolved));
console.log(line('仅多候选同属性', totals.rowsDuplicateOnly));
console.log(line('含需核对 term', totals.rowsNeedsReview));
console.log(line('不可解析行', totals.unparseableRows));
console.log(line('多分段行(≥2 term)', `${totals.multiTermRows}  (需逐段合成)`));
console.log(line('重复同倍率行', `${totals.repeatedTermRows}  (需判定是否独立命中)`));
console.log(line('一个条目服务多行', `${totals.sharedEntries} 个条目（最多 ${totals.maxRowsPerEntry} 行，倍率相同无法区分行归属）`));
console.log(line('含 *N 行', `${totals.multiHitRows}  (显示次数≠实战命中)`));
console.log(line('行级合计', `${totals.rowsResolved + totals.rowsDuplicateOnly + totals.rowsNeedsReview + totals.unparseableRows} (= 招式行)`));
console.log();
console.log('分布（佐证口径）');
console.log(line('term 候选数', Object.entries(totals.candidateHistogram).map(([size, value]) => `${size}个:${value}`).join('  ')));
console.log(line('行 param 列数', Object.entries(totals.columnHistogram).sort((a, b) => b[0] - a[0]).map(([size, value]) => `${size}列:${value}`).join('  ')));
console.log(line('行按技能类型', Object.entries(totals.rowsBySkillType).sort((a, b) => b[1] - a[1]).map(([type, value]) => `${type}:${value}`).join('  ')));
console.log(line('条目 rate_lv 长度', Object.entries(totals.rateLengthHistogram).sort((a, b) => b[0] - a[0]).map(([size, value]) => `${size}值:${value}`).join('  ')));
console.log();
console.log('反向：伤害条目覆盖');
console.log(line('条目总数', totals.entries));
console.log(line('可被招式行命名', `${totals.entries - totals.orphans}  (${pct(totals.entries - totals.orphans, totals.entries)}%)`));
console.log(line('孤儿条目', `${totals.orphans}  (${pct(totals.orphans, totals.entries)}%)  ← 需特殊机制支持`));
for (const [kind, label] of [['placeholder', '占位/element0/全0'], ['noRows', '节点无展示行'], ['shortCurve', '曲线过短(<10值)'], ['scaled', '同比缩放 k≠1'], ['offset', '固定偏移 d'], ['unmapped', '无法对应']]) console.log(line(`  ${label}`, orphanCounts[kind]));
console.log(line('非攻击缩放条目', totals.nonAttackEntries));
console.log(line('孤儿带 ID 前缀关系', `${totals.prefixLinkedOrphans} / ${totals.orphans}  (ID 前缀不可作为归属依据)`));
console.log(line('缩放比例 k 分布', Object.entries(totals.scaleHistogram).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, value]) => `${k}×:${value}`).join('  ')));
console.log(line('含模态分支角色', totals.branchCharacters.map(record => record.name).join(' ') || '无'));
console.log();
console.log();

const showTerms = (title, list, limit = 12) => {
  if (list.length === 0) return;
  console.log(`${title} (${list.length})`);
  for (const term of list.slice(0, limit)) console.log(termLine(term));
  if (list.length > limit) console.log(`    … 其余 ${list.length - limit} 条见 --json`);
  console.log();
};
showTerms('需人工核对：多候选异属性', report.examples.ambiguous);
showTerms('需人工核对：无匹配', report.examples.zero);
showTerms('证据不足：可比列 < 10', report.examples.lowEvidence, 8);

const showOrphans = (title, list) => {
  if (list.length === 0) return;
  console.log(`${title} (${list.length})`);
  for (const entry of list) console.log(`    ${entry.characterName} ${entry.skill} ${entry.id} [${entry.element}|${entry.damageType}|${entry.relatedProperty}] ${entry.scale !== undefined ? `k=${entry.scale.toFixed(3)}` : `d=${entry.offset}`} ${JSON.stringify(entry.curve)}`);
  console.log();
};
showOrphans('孤儿条目：同比缩放 (机制层数/倍率档)', report.examples.scaled);
showOrphans('孤儿条目：固定偏移 (基数+倍率复合)', report.examples.offset);
console.log('孤儿条目：无法对应（示例）');
for (const entry of report.examples.unmappedSamples) console.log(`    ${entry.characterName} ${entry.skill} ${entry.id} [${entry.element}|${entry.damageType}] ${JSON.stringify(entry.curve)}`);
console.log();

console.log('实例');
for (const [title, list] of [['达妮娅 常态攻击（布景/幻灭双形态）', report.examples.daniyaNormal], ['达妮娅 共鸣技能', report.examples.daniyaSkill], ['达妮娅 共鸣解放', report.examples.daniyaLiberation], ['清宵 共鸣解放', report.examples.qingxiaoLiberation]]) {
  console.log(`  ${title}`);
  for (const term of list) console.log(termLine(term));
}
console.log();

const reviewPerCharacter = report.characters.map(character => character.ambiguous + character.zero + character.lowEvidence + character.unparseableRows);
const sorted = (values) => [...values].sort((left, right) => left - right);
const median = (values) => sorted(values)[Math.floor(values.length / 2)];
const mean = (values) => (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1);
const rowCounts = report.characters.map(character => character.rows);
const termCounts = report.characters.map(character => character.terms);
const entryCounts = report.characters.map(character => character.entries);
const orphanCountsPerCharacter = report.characters.map(character => character.orphans);
console.log('逐角色维护成本（实测）');
console.log(line('招式行/角色', `均值 ${mean(rowCounts)}  中位数 ${median(rowCounts)}  最大 ${Math.max(...rowCounts)}`));
console.log(line('分段/角色', `均值 ${mean(termCounts)}  中位数 ${median(termCounts)}  最大 ${Math.max(...termCounts)}`));
console.log(line('伤害条目/角色', `均值 ${mean(entryCounts)}  中位数 ${median(entryCounts)}  最大 ${Math.max(...entryCounts)}`));
console.log(line('孤儿条目/角色', `均值 ${mean(orphanCountsPerCharacter)}  中位数 ${median(orphanCountsPerCharacter)}  最大 ${Math.max(...orphanCountsPerCharacter)}`));
console.log(line('需核对项/角色', `均值 ${mean(reviewPerCharacter)}  合计 ${reviewPerCharacter.reduce((sum, value) => sum + value, 0)}`));
console.log(line('完全可自动定角色', report.characters.filter(character => character.branches === 0 && character.ambiguous === 0 && character.zero === 0 && character.unparseableRows === 0 && character.orphans === 0).map(character => character.name).join(' ') || '无'));
console.log(line('机制工作最重角色', sorted(report.characters.map(character => character.orphans)).slice(-1)[0] === 0 ? '无' : report.characters.filter(character => character.orphans === Math.max(...orphanCountsPerCharacter)).map(character => `${character.name}(${character.orphans}/${character.entries})`).join(' ')));
console.log();

console.log('逐角色');
console.log('  id    名称              行  段  条目 唯一 同属性 异属性 无匹配 证据不足 孤儿 分支');
for (const character of report.characters) {
  console.log(`  ${String(character.id).padEnd(5)} ${pad(character.name, 20)} ${String(character.rows).padStart(3)} ${String(character.terms).padStart(3)} ${String(character.entries).padStart(4)} ${String(character.unique).padStart(4)} ${String(character.duplicate).padStart(5)} ${String(character.ambiguous).padStart(6)} ${String(character.zero).padStart(6)} ${String(character.lowEvidence).padStart(7)} ${String(character.orphans).padStart(4)} ${String(character.branches).padStart(4)}`);
}
console.log();
