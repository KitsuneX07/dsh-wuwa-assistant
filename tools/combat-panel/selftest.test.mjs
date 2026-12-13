// Automated checks for the static-panel reconstruction experiment.
//
//   node --test tools/combat-panel/
//
// The fixture tests are hermetic: they read only the checked-in fixtures, never the export, the
// public weapon cache or the wuwa_db cache. The last two tests run the real batch and the data
// preparation reader, and are skipped when those inputs are absent. Every expected number below is
// written out as an explicit formula so a reader can re-derive it.

import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { compareCharacter, inputError, residualBuckets, rowInterval, summarizeRows } from './lib/compare.mjs';
import { DEFAULT_CACHE_ROOT, DEFAULT_EXPORT, assertConsistent, buildStatTable, countAssumptionRows, runExperiment } from './run-experiment.mjs';
import { defaultDatabasePath } from './lib/nanoka.mjs';
import { BREAK_POSITIONS, reconstructPanel, resolveBreakList, sonataTierBonus } from './lib/reconstruct.mjs';
import { effectClauses, readPreparedWeapons, resolveWeaponPassive, statsInClauses, weaponFromDetail } from './lib/weapons.mjs';
import {
  canonicalStat,
  contributionKey,
  fillPlaceholders,
  parseDisplay,
  parseNanokaElement,
  parseTextPercent,
  staticClausesFromText,
  stripMarkup,
} from './lib/units.mjs';
import { DEFAULT_LANG, DEFAULT_VERSION, cacheDirFor, equipmentFromExport, weaponUrl } from './prepare-weapon-data.mjs';

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));

function close(actual, expected, epsilon = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= epsilon, `expected ${actual} to be within ${epsilon} of ${expected}`);
}

function build(input, options = {}) {
  return reconstructPanel({
    character: input.character,
    nanoka: input.nanoka,
    weapon: input.weapon,
    weaponDetail: input.weaponDetail,
    echoes: input.echoes,
    sonataTiers: input.sonataTiers,
    options,
  });
}

/** A fixture with a different skillBreakList, without mutating the checked-in file. */
function withBreakList(input, codes) {
  return { ...input, character: { ...input.character, skillBreakList: codes } };
}

const COMPLETE_CODES = [...BREAK_POSITIONS];

test('display values keep their unit', () => {
  assert.deepEqual(parseDisplay('587'), { amount: 587, percent: false });
  assert.deepEqual(parseDisplay('24.3%'), { amount: 24.3, percent: true });
  assert.deepEqual(parseDisplay(' 8.6% '), { amount: 8.6, percent: true });
  assert.throws(() => parseDisplay(''), TypeError);
  assert.throws(() => parseDisplay(587), TypeError);
});

test('Nanoka element units are read from the flags, not from the number', () => {
  // 0.081 is a ratio, 4860 is ten-thousandths, 587.5 is plain.
  assert.deepEqual(parseNanokaElement({ name: '攻击', value: 0.081, is_ratio: true, is_percent: false }), {
    amount: 8.1,
    percent: true,
  });
  assert.deepEqual(parseNanokaElement({ name: '暴击', value: 4860, is_ratio: false, is_percent: true }), {
    amount: 48.6,
    percent: true,
  });
  assert.deepEqual(parseNanokaElement({ name: '攻击', value: 587.5, is_ratio: false, is_percent: false }), {
    amount: 587.5,
    percent: false,
  });
  assert.equal(parseTextPercent('12%'), 12);
  assert.equal(parseTextPercent('12'), undefined);
});

test('markup stripping keeps the parameter slot numbers intact', () => {
  // Collapsing {1} to {0} before reading a slot would always pick slot 0.
  assert.equal(stripMarkup('攻击提升{1}，<color=Highlight>持续</color>{2}秒'), '攻击提升{1}，持续{2}秒');
  assert.equal(stripMarkup('生命提升{0}。'), '生命提升{0}。');
  // plainText is the display-text reading and still normalizes placeholders.
  assert.equal(fillPlaceholders('攻击提升{1}。', ['12%', '24%']), '攻击提升24%。');
});

test('stat names from every source map to the same keys', () => {
  const cases = [
    ['攻击', 'atk'],
    ['暴击', 'critRate'],
    ['暴击率', 'critRate'],
    ['暴击伤害', 'critDmg'],
    ['暴击伤害加成', 'critDmg'],
    ['共鸣效率', 'energyRegen'],
    ['治疗效果加成', 'healingBonus'],
    ['治疗效果', 'healingBonus'],
    ['谐度破坏增幅', 'breakBonus'],
    ['偏谐值累积效率', 'offTuneRate'],
    ['普攻伤害加成', 'basicDmg'],
    ['共鸣技能伤害', 'skillDmg'],
    ['共鸣解放伤害加成', 'liberationDmg'],
    ['冷凝伤害加成', 'elementDmg:冷凝'],
    ['冷凝伤害', 'elementDmg:冷凝'],
    ['湮灭属性伤害', 'elementDmg:湮灭'],
    ['全属性伤害加成', 'allDmg'],
    ['全属性', 'allDmg'],
  ];
  for (const [name, key] of cases) assert.equal(canonicalStat(name), key, name);
  assert.equal(canonicalStat('偏谐值'), undefined);
  // Percent and absolute parts of the same stat must not collapse into one bucket.
  assert.equal(contributionKey('攻击', false), 'atkFlat');
  assert.equal(contributionKey('攻击', true), 'atkPct');
  assert.equal(contributionKey('治疗不吃这个', true), undefined);
});

test('only the leading condition-free clauses count as always-on', () => {
  // Sample A weapon: the first clause is unconditional, the second starts with 施放.
  assert.deepEqual(staticClausesFromText('共鸣效率提升25.6%。施放共鸣技能时，攻击提升12%，可叠加2层，持续10秒。'), [
    { key: 'energyRegen', amount: 25.6 },
  ]);
  // A clause that names a skill is conditional even without a trigger word.
  assert.deepEqual(staticClausesFromText('共鸣解放光合标记的治疗效果加成提升12%。'), []);
  // Two plain clauses in a row both count.
  assert.deepEqual(staticClausesFromText('攻击提升12%。暴击伤害提升30%。'), [
    { key: 'atkPct', amount: 12 },
    { key: 'critDmg', amount: 30 },
  ]);
  // Stacking wording stops the scan.
  assert.deepEqual(staticClausesFromText('攻击提升12%，可叠加2层，持续10秒。'), []);
  // Placeholders are filled from Nanoka parameters before reading.
  assert.equal(fillPlaceholders('攻击提升{0}。', ['12%']), '攻击提升12%。');
});

test('sonata tiers are static only when the clause is a plain stat increase', () => {
  assert.deepEqual(sonataTierBonus('冷凝伤害提升10%', ['10%']), { key: 'elementDmg:冷凝', amount: 10 });
  assert.deepEqual(sonataTierBonus('共鸣效率提升{0}', ['10%']), { key: 'energyRegen', amount: 10 });
  assert.equal(sonataTierBonus('使用共鸣技能时，热熔伤害提升30%，持续15秒', ['30%']), undefined);
  assert.equal(sonataTierBonus('角色共鸣能量为{0}时，自身暴击率提升{1}', ['0', '20%']), undefined);
  assert.equal(sonataTierBonus('角色为敌人添加【骇破·偏移】时，自身普攻伤害加成和重击伤害加成提升{1}', ['15%', '35%']), undefined);
});

test('skillBreakList states are read without inventing a slot-to-node table', () => {
  assert.deepEqual(resolveBreakList(undefined).state, 'unrecorded');
  assert.equal(resolveBreakList(undefined).attributeNodes, 'unknown');
  assert.deepEqual(resolveBreakList([]), { state: 'none', codes: [], attributeNodes: 'none' });
  const complete = resolveBreakList(COMPLETE_CODES);
  assert.equal(complete.state, 'complete');
  assert.equal(complete.attributeNodes, 'all');
  // A strict subset knows only how many positions are unlocked, never which ones.
  const partial = resolveBreakList(['2-1', '2-2']);
  assert.equal(partial.state, 'partial');
  assert.equal(partial.attributeNodes, 'unknown');
  assert.deepEqual(partial.bounds, { minAttributeNodes: 0, maxAttributeNodes: 2 });
  const wider = resolveBreakList(['2-1', '2-2', '2-3', '2-4', '3-1', '3-2', '3-3']);
  assert.deepEqual(wider.bounds, { minAttributeNodes: 5, maxAttributeNodes: 7 });
  // A code outside the observed set cannot be placed at all.
  const unknown = resolveBreakList(['2-1', '9-9']);
  assert.equal(unknown.state, 'unknown-codes');
  assert.deepEqual(unknown.unknownCodes, ['9-9']);
  assert.equal(unknown.attributeNodes, 'unknown');
  // Duplicates do not inflate the position count.
  assert.equal(resolveBreakList(['2-1', '2-1']).state, 'partial');
});

test('a complete break list counts the attribute nodes as stated data', () => {
  const input = withBreakList(fixture('sample-a'), COMPLETE_CODES);
  const auto = build(input);
  const forced = build(input, { nodeActivation: 'all' });
  // Same arithmetic as the explicit hypothesis…
  assert.deepEqual(auto.values, forced.values);
  // …but the confidence differs: the list is data, the override is a hypothesis.
  for (const source of auto.sources.filter((item) => item.origin.startsWith('node:'))) {
    assert.equal(source.confidence, 'stated', `${source.origin} comes from skillBreakList`);
  }
  for (const source of forced.sources.filter((item) => item.origin.startsWith('node:'))) {
    assert.equal(source.confidence, 'assumed', `${source.origin} comes from an override`);
  }
  assert.equal(auto.attributeNodes.state, 'all');
});

test('a partial break list stays unknown instead of guessing which nodes it holds', () => {
  const input = withBreakList(fixture('sample-a'), ['2-1', '2-2']);
  const partial = build(input);
  // No node value is added, so the arithmetic matches the "no nodes" run exactly…
  assert.deepEqual(partial.values, build(input, { nodeActivation: 'none' }).values);
  assert.equal(partial.sources.filter((source) => source.origin.startsWith('node:')).length, 0);
  // …and the missing information travels as an unknown gap with the possible node count.
  const gap = partial.gaps.find((item) => item.origin === 'skill:break-list');
  assert.ok(gap, 'the partial list must be reported as a gap');
  assert.equal(gap.certainty, 'unknown');
  assert.match(gap.reason, /0–2/);
  const rows = compareCharacter({ character: input.character, panel: input.panel, primary: partial });
  assert.ok(rows.some((row) => row.flags.includes('unknown-source')));
  // An unrecorded field and an unplaceable code take the same conservative path.
  for (const list of [undefined, ['9-9']]) {
    const reconstruction = build(withBreakList(fixture('sample-a'), list));
    assert.equal(reconstruction.attributeNodes.state, 'unknown');
    assert.ok(reconstruction.gaps.some((item) => item.origin === 'skill:break-list'));
  }
});

test('weapon passives are resolved into four distinct readings', () => {
  // Always-on leading clause, value from the refinement column: stated data.
  const applied = resolveWeaponPassive({ effect: '攻击提升{0}。施放共鸣技能时，重击伤害提升{1}。', param: [['12%', '15%'], ['20%', '25%']] }, 2);
  assert.equal(applied.status, 'applied');
  assert.deepEqual(applied.clauses.map((clause) => [clause.key, clause.amount]), [['atkPct', 15]]);
  // A triggered passive contributes no static value; that is assumption A1, not a data gap.
  const conditional = resolveWeaponPassive({ effect: '造成治疗时，自身共鸣技能伤害提升{0}，持续{1}秒。', param: [['26%'], ['6']] }, 1);
  assert.equal(conditional.status, 'conditional-only');
  assert.deepEqual(conditional.affectedStats, ['skillDmg']);
  // Wording that names no panel stat reaches no row at all.
  const unrelated = resolveWeaponPassive({ effect: '施放共鸣技能时，回复{0}点协奏能量，每{1}秒可触发{2}次。', param: [['16'], ['20'], ['1']] }, 1);
  assert.equal(unrelated.status, 'conditional-only');
  assert.deepEqual(unrelated.affectedStats, []);
  // A bonus this tool cannot model stays unknown instead of being read as zero.
  const unparseable = resolveWeaponPassive({ effect: '攻击提升{0}点。', param: [['12']] }, 1);
  assert.equal(unparseable.status, 'unparseable');
  assert.deepEqual(unparseable.affectedStats, ['atk']);
  assert.equal(resolveWeaponPassive({}, 1).status, 'no-effect');
  assert.equal(resolveWeaponPassive(undefined, 1).status, 'no-effect');
  // Clause splitting keeps sentence order and drops empty tails.
  assert.deepEqual(effectClauses('攻击提升{0}。造成伤害时，攻击提升{1}。'), [
    '攻击提升{0}',
    '造成伤害时，攻击提升{1}',
  ]);
  // Compound wording ("攻击和防御提升") reaches both rows; defence-ignore wording reaches none.
  assert.deepEqual(statsInClauses(['每层使攻击和防御提升{1}']), ['atk', 'def']);
  assert.deepEqual(statsInClauses(['自身造成伤害无视目标{1}防御']), []);
  assert.deepEqual(statsInClauses(['全属性伤害加成提升{0}']).filter((stat) => stat === 'allDmg'), ['allDmg']);
});

test('a weapon snapshot is valued from its own stats, not from the display string', () => {
  const prepared = weaponFromDetail(
    {
      id: 21020015,
      stats: {
        6: {
          90: [
            { name: '攻击', value: 587.5, is_ratio: false, is_percent: false },
            { name: '暴击', value: 2430, is_ratio: false, is_percent: true },
          ],
        },
      },
      effect: '共鸣效率提升{0}。施放共鸣技能时，攻击提升{1}，可叠加{2}层，持续{3}秒。',
      param: [['12.8%', '16%', '19.2%', '22.4%', '25.6%'], ['6%'], ['2'], ['10']],
    },
    { level: 90, breach: 6, resonanceLevel: 5 },
  );
  assert.equal(prepared.attack, 587.5);
  assert.deepEqual(prepared.secondary.map((part) => [part.name, part.amount, part.percent]), [['暴击', 24.3, true]]);
  assert.equal(prepared.passive.status, 'applied');
  assert.deepEqual(prepared.passive.clauses.map((clause) => [clause.key, clause.amount]), [['energyRegen', 25.6]]);
  // A level/ascension the snapshot does not hold is reported as missing, never as zero.
  assert.equal(weaponFromDetail({ stats: {} }, { level: 1, breach: 0, resonanceLevel: 1 }), undefined);
});

test('sample A (four-star sword, five-piece set) rebuilds the published composition', () => {
  const input = fixture('sample-a');
  const { values } = build(input, { nodeActivation: 'all' });
  // Attack: (base 275 + weapon 587) x (1 + (nodes 12 + echoes 51)%) + flat 490 = 1895.06 -> 1895.
  close(values.atkBase.white, 862);
  close(values.atkBase.percent, 63);
  close(values.atkBase.flat, 490);
  assert.equal(values.atk, 1895);
  // Crit 5 + weapon 24.3 + echo main 22 + subs 7.5+7.5+9.3+8.1+6.3 = 90.0.
  close(values.critRate, 90);
  // Crit damage 150 + subs 15+15+12.6+13.8+19.8 = 226.2.
  close(values.critDmg, 226.2);
  // Energy regen 100 + weapon passive 25.6 + subs 10+10.8+10.8 + two-piece 10 = 167.2.
  close(values.energyRegen, 167.2);
  // Element bonus: nodes 12 + echo mains 30+30 = 72.
  close(values.elementDmg, 72);
  // Life: 10062.5 x 1.086 + (390+2280+2280) = 15877.875 -> 15877.
  assert.equal(values.hp, 15877);
  // Defence: 941.1094 x 1.246 = 1172.62 -> 1172.
  assert.equal(values.def, 1172);
});

test('sample B (five-star broadblade, five-piece set) rebuilds the published composition', () => {
  const input = fixture('sample-b');
  const { values } = build(input, { nodeActivation: 'all' });
  // Attack: (462.5 + 587) x (1 + (nodes 12 + weapon passive 12 + echoes 99.1)%) + flat 440 = 2781.43 -> 2781.
  close(values.atkBase.white, 1049.5);
  close(values.atkBase.percent, 123.1);
  assert.equal(values.atk, 2781);
  close(values.critRate, 70.7);
  close(values.critDmg, 278.4);
  close(values.energyRegen, 127.6);
  // Element bonus: echo main 30 + two-piece 10 = 40; the five-piece 30 is conditional and absent.
  close(values.elementDmg, 40);
  assert.equal(values.hp, 15417);
});

test('the flooring rule is applied once, to the final absolute value', () => {
  const input = fixture('sample-a');
  const floored = build(input, { nodeActivation: 'all', rounding: 'floor-total' }).values.atk;
  const exact = build(input, { nodeActivation: 'all', rounding: 'float' }).values.atk;
  assert.equal(floored, 1895);
  close(exact, 1895.06, 1e-6);
  const perSource = build(input, { nodeActivation: 'all', rounding: 'floor-per-source' }).values.atk;
  // Per-source flooring: 862 + (15+15+36+36 for the four nodes) + (55+155+155+74 for the echoes) + 490 = 1893,
  // one below the panel; flooring only the total gives 1895, one above. The panel itself is 1894.
  assert.equal(perSource, 1893);
});

test('comparison reports residuals in the unit of the row', () => {
  const input = fixture('sample-a');
  const primary = build(input, { nodeActivation: 'all' });
  const none = build(input, { nodeActivation: 'none' });
  const rows = compareCharacter({
    character: input.character,
    panel: input.panel,
    primary,
    bracket: { none, all: primary, primaryIncludesNodes: true },
  });
  const atk = rows.find((row) => row.stat === 'atk');
  assert.equal(atk.unit, 'absolute');
  assert.equal(atk.panel, 1894);
  assert.equal(atk.predicted, 1895);
  close(atk.residual, 1);
  assert.equal(atk.numeric, 'within');
  const crit = rows.find((row) => row.stat === 'critRate');
  assert.equal(crit.unit, 'percent');
  assert.equal(crit.numeric, 'exact');
  const element = rows.find((row) => row.stat === 'elementDmg:冷凝');
  assert.equal(element.unit, 'percent');
  assert.equal(element.numeric, 'exact');
  assert.ok(rows.every((row) => Number.isFinite(row.residual)));
  // The interval is derived from the display precision of the inputs that came from display strings.
  assert.ok(inputError(primary, 'atk') > 0, 'echo display strings must contribute an error term');
  assert.deepEqual(rowInterval(primary, 'critRate', 'truncate'), {
    unit: 'percent',
    lower: -0.35,
    upper: 0.45,
    model: 'truncate',
  });
});

test('the panel is read as truncating, and the alternative reading is measured too', () => {
  // A percentage row whose raw value is one display step above the panel: truncation accepts it,
  // rounding rejects it. Both readings are kept so the choice is reported, not assumed.
  const input = fixture('synthetic-nodes');
  const primary = build(input, { nodeActivation: 'none' });
  const panel = [
    { name: '共鸣效率', value: '200.0%' },
    { name: '暴击', value: '5.0%' },
  ];
  const below = compareCharacter({ character: input.character, panel, primary });
  const er = below.find((row) => row.stat === 'energyRegen');
  // Base 100 against a panel of 200: the panel is above the reconstruction, so the row is outside
  // under any reading and must not be softened by the truncation model.
  close(er.residual, -100);
  assert.equal(er.numeric, 'beyond');
  // Now the same row one display step above the panel: truncation accepts it, rounding does not.
  const custom = { ...primary, values: { ...primary.values, energyRegen: 200.06 } };
  const truncateRows = compareCharacter({ character: input.character, panel, primary: custom });
  const truncateEr = truncateRows.find((row) => row.stat === 'energyRegen');
  close(truncateEr.residual, 0.06, 1e-9);
  assert.deepEqual(truncateEr.interval, { unit: 'percent', lower: 0, upper: 0.1, model: 'truncate' });
  assert.equal(truncateEr.numeric, 'within');
  assert.equal(truncateEr.alternates.round, 'beyond');
});

test('a panel that matches "nodes off" is attributed, not guessed', () => {
  const input = fixture('synthetic-nodes');
  const none = build(input, { nodeActivation: 'none' });
  const all = build(input, { nodeActivation: 'all' });
  // White 100 + 200 = 300; weapon passive 10% -> 330 with no nodes, 22% -> 366 with all four nodes.
  assert.equal(none.values.atk, 330);
  assert.equal(all.values.atk, 366);
  // Weakness rows come from Nanoka: 10000 ten-thousandths = 100%, mastery 10 = 10 points.
  close(none.values.offTuneRate, 100);
  close(none.values.breakBonus, 10);
  const rows = compareCharacter({
    character: input.character,
    panel: input.panel,
    primary: all,
    bracket: { none, all, primaryIncludesNodes: true },
  });
  const atk = rows.find((row) => row.stat === 'atk');
  assert.equal(atk.predicted, 366);
  assert.equal(atk.numeric, 'beyond');
  assert.equal(atk.cause.code, 'attribute-nodes-inactive');
  close(atk.cause.amount, 36);
  // The break bonus is a point value, not a percentage.
  const bonus = rows.find((row) => row.stat === 'breakBonus');
  assert.equal(bonus.unit, 'points');
  assert.equal(bonus.numeric, 'exact');
});

test('an unknown weapon passive is flagged, never treated as zero', () => {
  const input = withBreakList(fixture('synthetic-open-passive'), COMPLETE_CODES);
  const reconstruction = build(input);
  assert.deepEqual(
    reconstruction.gaps.map((gap) => gap.origin),
    ['weapon:passive'],
  );
  assert.equal(reconstruction.gaps[0].certainty, 'unknown');
  // The value is only what the known sources explain: (100 + 200) x 1.0 = 300.
  assert.equal(reconstruction.values.atk, 300);
  const rows = compareCharacter({ character: input.character, panel: input.panel, primary: reconstruction });
  const atk = rows.find((row) => row.stat === 'atk');
  assert.equal(atk.numeric, 'beyond');
  assert.ok(atk.flags.includes('unknown-source'));
  // Turning the passive off explicitly must not change the number, only keep the gap.
  const off = build(input, { weaponPassive: 'none' });
  assert.equal(off.values.atk, 300);
  assert.ok(off.gaps.some((gap) => gap.origin === 'weapon:passive'));
  assert.equal(off.gaps.find((gap) => gap.origin === 'weapon:passive').certainty, 'assumption');
  assert.equal(summarizeRows(rows).unknownSource, rows.length);
});

test('a missing character sheet stays a gap and is not filled with zeros silently', () => {
  const input = withBreakList(fixture('synthetic-missing-base'), COMPLETE_CODES);
  const reconstruction = build(input);
  // One gap per stat that actually depends on the missing sheet, so the flag stays precise.
  const gapStats = reconstruction.gaps
    .filter((gap) => gap.certainty === 'unknown')
    .map((gap) => gap.stat)
    .sort();
  assert.deepEqual(gapStats, ['atk', 'breakBonus', 'def', 'hp', 'offTuneRate']);
  // Only the weapon attack and its passive are known: (0 + 200) x 1.1 = 220.
  assert.equal(reconstruction.values.atk, 220);
  const rows = compareCharacter({ character: input.character, panel: input.panel, primary: reconstruction });
  for (const row of rows.filter((item) => ['atk', 'hp', 'def'].includes(item.stat))) {
    assert.ok(row.flags.includes('unknown-source'), `${row.name} must stay flagged as unknown`);
  }
  // Crit has a fixed base, so it is not an unknown row: the flag must not spill over.
  const crit = rows.find((row) => row.stat === 'critRate');
  assert.ok(!crit.flags.includes('unknown-source'));
  assert.equal(crit.numeric, 'exact');
});

test('node contributions from an override are assumptions and reach only the affected rows', () => {
  const input = fixture('sample-a');
  const active = build(input, { nodeActivation: 'all' });
  for (const source of active.sources.filter((item) => item.origin.startsWith('node:'))) {
    assert.equal(source.confidence, 'assumed', `${source.origin} must not be claimed as stated data`);
  }
  const rows = compareCharacter({
    character: input.character,
    panel: input.panel,
    primary: build(input, { nodeActivation: 'all' }),
  });
  const atk = rows.find((row) => row.stat === 'atk');
  assert.ok(atk.assumedOrigins.includes('node:10'));
  assert.equal(atk.flags.includes('assumed-source'), true);
  // Nodes add attack and element bonus only: rows they do not touch stay stated (ER comes from the
  // weapon text, so it is assumed for a different reason).
  const counts = countAssumptionRows(rows);
  assert.ok(counts.assumed.node >= 2, 'attack and element rows must both be reported as node-dependent');
  const inactive = compareCharacter({
    character: input.character,
    panel: input.panel,
    primary: build(input, { nodeActivation: 'none' }),
  });
  const inactiveAtk = inactive.find((row) => row.stat === 'atk');
  assert.equal(inactiveAtk.flags.includes('assumed-source'), false);
  assert.deepEqual(inactiveAtk.assumedOrigins, []);
});

test('per-attribute table reproduces every total, per unit', () => {
  const rows = [];
  for (const name of ['sample-a', 'sample-b', 'synthetic-nodes', 'synthetic-open-passive']) {
    const input = withBreakList(fixture(name), COMPLETE_CODES);
    const primary = build(input);
    rows.push(...compareCharacter({ character: input.character, panel: input.panel, primary }));
  }
  const summary = summarizeRows(rows);
  const table = buildStatTable(rows);
  const units = {};
  for (const row of rows) {
    if (row.numeric === 'unmodeled') continue;
    const bucket = (units[row.unit] ??= { rows: 0, exact: 0, within: 0, beyond: 0 });
    bucket.rows += 1;
    bucket[row.numeric] += 1;
  }
  // The same assertion the report runs before printing: sums must tie to the per-attribute table.
  assert.doesNotThrow(() => assertConsistent({ totals: summary, statTable: table, units }));
  assert.equal(table.reduce((total, entry) => total + entry.rows, 0), summary.rows);
  assert.equal(table.reduce((total, entry) => total + entry.exact, 0), summary.exact);
  for (const [unit, bucket] of Object.entries(units)) {
    const subset = table.filter((entry) => entry.unit === unit);
    assert.equal(subset.reduce((total, entry) => total + entry.rows, 0), bucket.rows, unit);
  }
  // A deliberately wrong table must be rejected, otherwise the assertion proves nothing.
  const broken = [{ ...table[0], rows: table[0].rows + 1 }, ...table.slice(1)];
  assert.throws(() => assertConsistent({ totals: summary, statTable: broken, units }));
});

test('reconstruction is deterministic and does not mutate its inputs', () => {
  const input = withBreakList(fixture('sample-b'), COMPLETE_CODES);
  const snapshot = JSON.stringify(input);
  const first = build(input);
  const second = build(input);
  assert.equal(JSON.stringify(input), snapshot);
  assert.deepEqual(first.values, second.values);
  assert.deepEqual(first.sources, second.sources);
});

test('aggregates keep percentage points and absolute units apart', () => {
  const rows = [];
  for (const name of ['sample-a', 'sample-b', 'synthetic-nodes']) {
    const input = withBreakList(fixture(name), COMPLETE_CODES);
    const primary = build(input);
    rows.push(...compareCharacter({ character: input.character, panel: input.panel, primary }));
  }
  const summary = summarizeRows(rows);
  assert.equal(summary.rows, summary.exact + summary.within + summary.beyond + summary.unmodeled);
  assert.ok(summary.byUnit.percent.rows > 0 && summary.byUnit.absolute.rows > 0);
  assert.equal(summary.byUnit.percent.rows + summary.byUnit.absolute.rows, summary.rows - summary.byUnit.points.rows);
  const buckets = residualBuckets(rows);
  assert.equal(buckets.percent.length, 5);
  assert.equal(buckets.absolute.length, 5);
  assert.equal(buckets.percent.reduce((left, right) => left + right, 0), summary.byUnit.percent.rows);
});

test('fixtures carry no account, URL or roster data', () => {
  const files = readdirSync(new URL('./fixtures/', import.meta.url)).filter((name) => name.endsWith('.json'));
  assert.ok(files.length >= 4, 'expected the fixture set to be present');
  assert.ok(files.length <= 6, 'fixtures must stay a minimal sample, not a roster dump');
  for (const name of files) {
    const text = readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /https?:\/\//, `${name} must not contain URLs`);
    assert.doesNotMatch(text, /iconUrl|portraitUrl|roleData|getRoleDetail|token|cookie|uid|account/i, name);
    assert.doesNotMatch(text, /"(roster|order|roles|selectedRole)"/, `${name} must not contain a roster`);
    const data = JSON.parse(text);
    assert.ok(Array.isArray(data.panel) && data.panel.length > 0, `${name} needs a panel to validate against`);
  }
});

test('the public data preparation is pinned, deduplicated and read-only towards the DSH cache', () => {
  const equipment = equipmentFromExport(DEFAULT_EXPORT);
  // 39 characters share 35 distinct weapons; the list is deduplicated and sorted.
  assert.equal(equipment.length, 35);
  assert.deepEqual([...equipment].map((entry) => entry.id).sort((a, b) => a - b), equipment.map((entry) => entry.id));
  assert.ok(equipment.every((entry) => entry.uses.length >= 1));
  // Every URL carries the pinned version and language, so a newer release cannot leak in.
  assert.equal(weaponUrl('3.8', 'zh', 21020015), 'https://static.nanoka.cc/ww/3.8/zh/weapon/21020015.json');
  assert.notEqual(weaponUrl('3.8', 'zh', 1), weaponUrl('4.0.3', 'zh', 1));
  assert.notEqual(weaponUrl('3.8', 'zh', 1), weaponUrl('3.8', 'en', 1));
  assert.equal(DEFAULT_VERSION, '3.8');
  assert.equal(DEFAULT_LANG, 'zh');
  // The isolated cache path lives under its own subtree, never inside the wuwa_db directory.
  const dir = cacheDirFor(DEFAULT_CACHE_ROOT, DEFAULT_VERSION, DEFAULT_LANG);
  assert.match(dir.replace(/\\/g, '/'), /cache\/combat-panel\/public\/3\.8\/zh$/);
  assert.doesNotMatch(dir.replace(/\\/g, '/'), /wuwa-db/);
});

// The batch numbers are pinned to the prepared public cache, so the batch test needs all three inputs;
// without the cache the run falls back to the export's display strings and the numbers move.
const publicCacheDir = cacheDirFor(DEFAULT_CACHE_ROOT, DEFAULT_VERSION, DEFAULT_LANG);
const inputsPresent =
  existsSync(DEFAULT_EXPORT) && existsSync(defaultDatabasePath()) && readPreparedWeapons(publicCacheDir).byId.size > 0;

test('full batch run (skipped without the export, the wuwa_db cache and the public weapon cache)', { skip: !inputsPresent }, () => {
  const report = runExperiment();
  const document = report.document;
  assert.equal(document.characters.length, 39);
  const { totals, variants, units, statTable, nodeStates, passiveStatus, truncation } = document;
  assert.equal(totals.rows, 396);
  assert.equal(totals.exact + totals.within + totals.beyond, totals.rows);
  // The published summaries are the per-attribute table, and must tie out per unit.
  assert.doesNotThrow(() => assertConsistent({ totals, statTable, units }));
  assert.equal(statTable.reduce((total, entry) => total + entry.rows, 0), 396);
  assert.equal(statTable.reduce((total, entry) => total + entry.exact, 0), 331);
  assert.equal(statTable.reduce((total, entry) => total + entry.within, 0), 65);
  assert.equal(statTable.filter((entry) => entry.unit === 'absolute').reduce((total, entry) => total + entry.rows, 0), 117);
  assert.equal(statTable.filter((entry) => entry.unit === 'percent').reduce((total, entry) => total + entry.rows, 0), 274);
  assert.equal(statTable.filter((entry) => entry.unit === 'points').reduce((total, entry) => total + entry.rows, 0), 5);
  assert.equal(totals.unmodeled, 0);
  assert.equal(totals.beyond, 0);
  // Node activation now comes from the export, so the distribution is the data, not a rule.
  assert.deepEqual(nodeStates, { complete: 26, none: 13 });
  assert.deepEqual(passiveStatus, { applied: 25, 'conditional-only': 14 });
  // 1408 unlocked nothing: that is the row pair the old breach rule could not explain.
  const wanderer = document.characters.find((character) => character.roleId === 1408);
  assert.equal(wanderer.breakList.state, 'none');
  assert.equal(wanderer.roleId, 1408);
  assert.ok(
    document.characters.every((character) => character.rows.every((row) => row.numeric !== 'beyond')),
    'no row may fall outside its interval on the current basis',
  );
  // Percent rows carry the truncation evidence without any input-error allowance.
  assert.equal(truncation.rows, 274);
  assert.equal(truncation.insideOneStep, 274);
  assert.equal(truncation.negative, 0);
  assert.ok(truncation.max < 0.1);
  // Exactly one row needs the truncation reading rather than ordinary rounding.
  assert.equal(truncation.truncationOnly.length, 1);
  assert.equal(truncation.truncationOnly[0].name, '共鸣效率');
  // Assumptions are now counted per origin; nodes and weapon text no longer appear.
  assert.equal(document.assumptionRows.assumed.node, 0);
  assert.equal(document.assumptionRows.assumed.weaponText, 0);
  assert.ok(document.assumptionRows.assumed.weaponConditional > 0);
  assert.equal(document.assumptionRows.unknown.any, 0);
  assert.equal(totals.strict.rows, 390);
  assert.equal(totals.strict.beyond, 0);
  // Variants measure the assumptions instead of asserting them.
  assert.ok(variants.echoValidOnly.beyond > totals.beyond, 'ignoring valid=false echo stats must be worse');
  assert.ok(variants.passiveNone.beyond > totals.beyond, 'dropping the weapon passive must lose rows');
  assert.ok(variants.breachRule.beyond > totals.beyond, 'the historical breach rule cannot explain 1408');
  assert.equal(variants.breachRule.beyond, 2);
  assert.ok(variants.nodesNone.beyond > variants.nodesAll.beyond, 'forcing nodes off must lose more rows than forcing them on');
  assert.ok(variants.roundingFloat.beyond > totals.beyond);
  assert.ok(variants.displayRound.beyond > totals.beyond);
  // Evidence counters behind A4 and A6.
  assert.equal(document.evidence.fivePiece.static, 0);
  assert.ok(document.evidence.chains.some((chain) => chain.roleId === 1211 && chain.order === 1 && chain.unlocked));
  assert.ok(document.evidence.invalidEchoStats > 300);
  // Stage-1 samples are re-checked inside the same run.
  const sampleA = document.characters.find((character) => character.roleId === 1102);
  const sampleB = document.characters.find((character) => character.roleId === 1205);
  assert.equal(sampleA.rows.find((row) => row.stat === 'atk').panel, 1894);
  assert.equal(sampleB.rows.find((row) => row.stat === 'atk').panel, 2779);
  // The raw basis and the export-display basis are both reported.
  assert.ok(document.precision.whiteChanges.length > 0);
  assert.ok(document.precision.rows.length > 0);
  // Neither the machine-readable nor the human report may leak paths or roster structure.
  for (const text of [JSON.stringify(document), report.text]) {
    assert.doesNotMatch(text, /https?:\/\//);
    assert.doesNotMatch(text, /"roster"/);
    assert.doesNotMatch(text, /[A-Za-z]:\\/);
    assert.doesNotMatch(text, /\/Users\/|\/home\//);
  }
});

test('the prepared public cache is read by id and keeps its manifest (skipped when absent)', () => {
  const cache = readPreparedWeapons(publicCacheDir);
  if ((cache.manifest?.ids?.length ?? 0) === 0) return;
  assert.equal(cache.manifest.version, DEFAULT_VERSION);
  assert.equal(cache.manifest.lang, DEFAULT_LANG);
  assert.equal(cache.byId.size, cache.manifest.ids.length);
  for (const [id, detail] of cache.byId) {
    assert.equal(Number(detail.id), id);
    assert.ok(detail.stats && detail.effect !== undefined);
  }
});
