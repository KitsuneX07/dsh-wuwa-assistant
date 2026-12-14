// Fixed-panel formula comparison. Both engines get the same base stats, ratio, enemy and zone values;
// only the formula chain differs. AFYG runs its own computeAll on a synthetic one-entry project.
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { build as esbuild } from 'esbuild';
import { characterFromBuild } from '../../src/host/combat/build.ts';
import { buildFromManual } from '../../src/host/combat/build.ts';
import { settle } from '../../src/host/combat/index.ts';
import { createSnapshot } from '../../src/host/combat/snapshot.ts';
import { BOSS_TUNE_COEFFICIENT } from '../../src/shared/combat/contracts.ts';
import { ELEMENTS } from '../../src/shared/combat/units.ts';

const root = resolve('slop/wuwa-afyg-tool');

async function load() {
  const src = join(root, 'src');
  const built = await esbuild({
    stdin: { contents: "export { computeAllViaCore } from '$lib/calc/compute-facade'", loader: 'ts', resolveDir: src },
    tsconfigRaw: {},
    alias: {
      $lib: join(src, 'lib'),
      '$coconut-core': join(src, 'coconut-core'),
      '$coconut-config': join(src, 'coconut-config'),
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
  });
  return (await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`))
    .computeAllViaCore;
}
const computeAll = await load();

const ATK = 2000;
const cases = [
  { id: 'base', ratio: 100 },
  { id: 'bonus50', bonus: 50 },
  { id: 'deepen25', deepen: 25 },
  { id: 'crit50_200', critRate: 45, critDmg: 50 },
  { id: 'crit100_100', critRate: 95, critDmg: -50 },
  { id: 'res0', resist: 0 },
  { id: 'res-20', resist: -20 },
  { id: 'res80', resist: 80 },
  { id: 'res100', resist: 100 },
  { id: 'defDown20', defDown: 20 },
  { id: 'defPen30', defPen: 30 },
  { id: 'resDown20', resDown: 20 },
  { id: 'resPen10', resPen: 10 },
  { id: 'final10', finalDmg: 10 },
  { id: 'special20', specialFinal1: 20 },
  { id: 'bonus+deepen', bonus: 20, deepen: 20 },
  { id: 'hits3', hits: 3 },
];

const zone = (id, value) => ({ zoneId: id, value });

function theirs(test) {
  const resist = test.resist ?? 20;
  const zones = [];
  if (test.bonus) zones.push(zone('bonusDmg', test.bonus));
  if (test.deepen) zones.push(zone('deepenDmg', test.deepen));
  if (test.critRate) zones.push(zone('critRate', test.critRate));
  if (test.critDmg) zones.push(zone('critDmg', test.critDmg));
  if (test.defDown) zones.push(zone('defDown', test.defDown));
  if (test.defPen) zones.push(zone('defPen', test.defPen));
  if (test.resDown) zones.push(zone('resDown', test.resDown));
  if (test.resPen) zones.push(zone('resPen', test.resPen));
  if (test.finalDmg) zones.push(zone('finalDmg', test.finalDmg));
  if (test.specialFinal1) zones.push(zone('specialFinal1', test.specialFinal1));
  const entry = {
    id: `t-${test.id}`,
    character: 'T',
    skillType: '共鸣解放',
    hitName: 'test',
    displayName: 'test',
    formula: 'direct',
    ratioValue: test.ratio ?? 100,
    ratioUnit: '%',
    damageBaseType: '攻击',
    damageElement: '导电',
    sourceTimelineBlockId: 't',
    hits: test.hits ?? 1,
  };
  const row = computeAll({
    entries: [entry],
    buffs: zones.length ? [{ id: 'b-test', name: 'test', scope: 'all', zones, rules: [], global: true }] : [],
    bindings: zones.length ? { [entry.id]: ['b-test'] } : {},
    config: {
      characters: [{ echoes: [] }],
      enemy: {
        type: 'BOSS',
        level: 100,
        defense: 792 + 8 * 100,
        resistances: Object.fromEntries(ELEMENTS.map(name => [name, resist])),
        dmgReduction: 0,
      },
    },
    team: [{ character: 'T', weapon: null, triggerSets: [], echoes: [], chain: 0, refinement: 0 }],
    charInfo: {
      T: {
        lv90BaseStats: { atk: ATK, hp: 10000, def: 1000, tuneBreakBoost: 0 },
        skills: [],
        statNodes: [],
        inherentSkills: [],
        chains: [],
        element: '导电',
      },
    },
    weaponInfo: {},
    profile: { chains: [0, 0, 0], refinements: [0, 0, 0] },
  })[0];
  return row;
}

function ours(test) {
  const resist = test.resist ?? 20;
  const build = buildFromManual({
    stats: {
      atk: ATK,
      critRate: 5 + (test.critRate ?? 0),
      critDmg: 150 + (test.critDmg ?? 0),
      hp: 10000,
      def: 1000,
    },
  });
  const character = characterFromBuild({ id: 1311, name: 'T', level: 90, element: '导电' }, build);
  const effects = [];
  const add = (kind, value) => {
    if (!value) return;
    effects.push({
      id: `e-${kind}`,
      kind,
      value,
      unit: 'percent',
      scope: { kind: 'global' },
      source: { kind: 'manual', note: 'formula probe', version: '3.8', lang: 'zh' },
    });
  };
  add('damageBonus', test.bonus);
  add('damageAmplify', test.deepen);
  add('damageReduction', 0);
  add('defenseReduction', test.defDown);
  add('ignoreDefense', test.defPen);
  add('resistanceReduction', test.resDown);
  add('resistancePenetration', test.resPen);
  add('finalMultiplier', test.finalDmg);
  add('specialBonus', test.specialFinal1);
  const built = createSnapshot({
    provenance: { gameData: { kind: 'nanoka', version: '3.8', lang: 'zh' } },
    characters: [character],
    enemies: [
      {
        id: 'enemy',
        label: 'probe',
        tuneCoefficient: BOSS_TUNE_COEFFICIENT,
        level: 100,
        resistance: Object.fromEntries([...ELEMENTS, 'physical'].map(name => [name, resist])),
      },
    ],
    turns: [],
    conditions: [],
    effects,
    entries: [
      {
        id: 't',
        ownerId: 1311,
        turnId: 'round',
        skill: { type: '共鸣解放', name: 'test' },
        formula: 'direct',
        element: 3,
        damageType: 2,
        baseStat: 'atk',
        multiplier: { kind: 'manual', percent: test.ratio ?? 100 },
        hits: test.hits ?? 1,
        canCrit: true,
        source: { kind: 'manual', note: 'formula probe', version: '3.8', lang: 'zh' },
      },
    ],
  });
  assert.ok(built.ok, JSON.stringify(built.issues));
  const report = settle(built.snapshot);
  assert.ok(!report.blocked, JSON.stringify(report.issues));
  return report.entries[0];
}

const rows = [];
for (const test of cases) {
  const mine = ours(test);
  const other = theirs(test);
  rows.push({
    case: test.id,
    mineNonCrit: mine.perHit.nonCrit,
    theirsNonCrit: other.nonCritPerHit,
    mineCrit: mine.perHit.crit,
    theirsCrit: other.critPerHit,
    mineExpected: mine.perHit.expected,
    theirsExpected: other.expectedPerHit,
    delta: Number((mine.perHit.expected - other.expectedPerHit).toFixed(4)),
    ratio: Number((mine.perHit.expected / other.expectedPerHit).toFixed(5)),
  });
}
const off = rows.filter(row => Math.abs(row.ratio - 1) > 0.0005);
console.log(
  JSON.stringify(
    {
      cases: rows.length,
      offByOver005Percent: off.map(row => row.case),
      rows,
    },
    null,
    1,
  ),
);
