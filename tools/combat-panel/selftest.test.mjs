import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compareCharacter } from './lib/compare.mjs';
import { defaultDatabasePath } from './lib/nanoka.mjs';
import {
  canonicalStat,
  contributionKey,
  fillPlaceholders,
  parseDisplay,
  parseNanokaElement,
  parseTextPercent,
  staticClausesFromText,
  stripMarkup,
} from '../../src/shared/combat/units.ts';
import {
  DEFAULT_EXPORT, DEFAULT_LANG, DEFAULT_VERSION, cacheDirFor, defaultCacheRoot,
  equipmentFromExport, readPreparedWeapons, weaponUrl,
} from './prepare-weapon-data.mjs';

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

test('the panel is read as truncating, and the alternative reading is measured too', () => {
  // A percentage row whose raw value is one display step above the panel: truncation accepts it,
  // rounding rejects it. Both readings are kept so the choice is reported, not assumed.
  const primary = { values: { energyRegen: 100, critRate: 5 }, sources: [], gaps: [] };
  const panel = [
    { name: '共鸣效率', value: '200.0%' },
    { name: '暴击', value: '5.0%' },
  ];
  const character = { element: '冷凝' };
  const below = compareCharacter({ character, panel, primary });
  const er = below.find((row) => row.stat === 'energyRegen');
  // Base 100 against a panel of 200: the panel is above the reconstruction, so the row is outside
  // under any reading and must not be softened by the truncation model.
  assert.equal(er.residual, -100);
  assert.equal(er.numeric, 'beyond');
  // Now the same row one display step above the panel: truncation accepts it, rounding does not.
  const custom = { ...primary, values: { ...primary.values, energyRegen: 200.06 } };
  const truncateRows = compareCharacter({ character, panel, primary: custom });
  const truncateEr = truncateRows.find((row) => row.stat === 'energyRegen');
  assert.ok(Math.abs(truncateEr.residual - 0.06) < 1e-9);
  assert.deepEqual(truncateEr.interval, { unit: 'percent', lower: 0, upper: 0.1, model: 'truncate' });
  assert.equal(truncateEr.numeric, 'within');
  assert.equal(truncateEr.alternates.round, 'beyond');
});

test('fixtures carry no account, URL or roster data', () => {
  const files = readdirSync(new URL('./fixtures/', import.meta.url)).filter((name) => name.endsWith('.json'));
  assert.deepEqual(files.sort(), ['sample-a.json', 'sample-b.json']);
  for (const name of files) {
    const text = readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /https?:\/\//, `${name} must not contain URLs`);
    assert.doesNotMatch(text, /iconUrl|portraitUrl|roleData|getRoleDetail|token|cookie|uid|account/i, name);
    assert.doesNotMatch(text, /"(roster|order|roles|selectedRole)"/, `${name} must not contain a roster`);
    const data = JSON.parse(text);
    assert.ok(Array.isArray(data.panel) && data.panel.length > 0, `${name} needs a panel to validate against`);
  }
});

test('the development export deduplicates weapon ids', { skip: !existsSync(DEFAULT_EXPORT) }, () => {
  const equipment = equipmentFromExport(DEFAULT_EXPORT);
  // 39 characters share 35 distinct weapons; the list is deduplicated and sorted.
  assert.equal(equipment.length, 35);
  assert.deepEqual([...equipment].map((entry) => entry.id).sort((a, b) => a - b), equipment.map((entry) => entry.id));
  assert.ok(equipment.every((entry) => entry.uses.length >= 1));
});

test('the public data preparation pins the version and isolates its cache', () => {
  // Every URL carries the pinned version and language, so a newer release cannot leak in.
  assert.equal(weaponUrl('3.8', 'zh', 21020015), 'https://static.nanoka.cc/ww/3.8/zh/weapon/21020015.json');
  assert.notEqual(weaponUrl('3.8', 'zh', 1), weaponUrl('4.0.3', 'zh', 1));
  assert.notEqual(weaponUrl('3.8', 'zh', 1), weaponUrl('3.8', 'en', 1));
  assert.equal(DEFAULT_VERSION, '3.8');
  assert.equal(DEFAULT_LANG, 'zh');
  // The isolated cache path lives under its own subtree, never inside the wuwa_db directory.
  const dir = cacheDirFor(defaultCacheRoot(), DEFAULT_VERSION, DEFAULT_LANG);
  assert.match(dir.replace(/\\/g, '/'), /cache\/combat-panel\/public\/3\.8\/zh$/);
  assert.doesNotMatch(dir.replace(/\\/g, '/'), /wuwa-db/);
});

const cache = readPreparedWeapons(cacheDirFor(defaultCacheRoot(), DEFAULT_VERSION, DEFAULT_LANG));
test('the prepared public cache is read by id and keeps its manifest', { skip: !cache.manifest }, () => {
  assert.equal(cache.manifest.version, DEFAULT_VERSION);
  assert.equal(cache.manifest.lang, DEFAULT_LANG);
  assert.equal(cache.byId.size, cache.manifest.ids.length);
  for (const [id, detail] of cache.byId) {
    assert.equal(Number(detail.id), id);
    assert.ok(detail.stats && detail.effect !== undefined);
  }
});

const canVerify = existsSync(DEFAULT_EXPORT) && existsSync(defaultDatabasePath()) && cache.byId.size > 0;
test('the kernel reproduces the 39-character panel benchmark', { skip: !canVerify }, () => {
  const script = fileURLToPath(new URL('./verify-kernel.mjs', import.meta.url));
  const { summary } = JSON.parse(execFileSync(process.execPath, [script, '--json'], { encoding: 'utf8' }));
  assert.deepEqual([summary.characters, summary.rows, summary.exact, summary.within], [39, 396, 331, 65]);
});
