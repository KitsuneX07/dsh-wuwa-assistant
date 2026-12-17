import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFromPanel } from '../src/host/combat/build.ts';
import { auditPanel } from '../src/host/combat/panel-audit.ts';
import type { CombatCharacter, RebuildInput, StatContribution } from '../src/shared/combat/contracts.ts';
import type { PanelAudit } from '../src/shared/combat/service.ts';
import type { PanelRow } from '../src/host/combat/build.ts';

function stat(
  key: StatContribution['stat'],
  amount: number,
  unit: 'percent' | 'points',
  resolution?: number,
): StatContribution {
  return {
    stat: key,
    amount,
    unit,
    origin: 'test',
    confidence: 'stated',
    ...(resolution === undefined ? {} : { resolution }),
  };
}

const baseAttributes: PanelRow[] = [
  { name: '生命', value: '1100' },
  { name: '攻击', value: '395' },
  { name: '防御', value: '100' },
  { name: '暴击', value: '15.0%' },
  { name: '暴击伤害', value: '170.0%' },
  { name: '共鸣效率', value: '100.0%' },
  { name: '偏谐值累积效率', value: '5.0%' },
  { name: '谐度破坏增幅', value: '10' },
  { name: '全属性伤害加成', value: '5.0%' },
  { name: '冷凝伤害加成', value: '35.0%' },
];

function panelAttributes(overrides: Record<string, string | null> = {}): PanelRow[] {
  return baseAttributes.flatMap(row => {
    const value = overrides[row.name];
    if (value === null) return [];
    return [value === undefined ? row : { ...row, value }];
  });
}

function testRebuild(patch: Partial<RebuildInput> = {}): RebuildInput {
  const rebuild: RebuildInput = {
    base: { hp: 1000, atk: 200, def: 100 },
    weakness: { offTuneRate: 5, breakBonus: 10 },
    element: '冷凝',
    nodes: [stat('atkPct', 10, 'percent')],
    nodeState: 'complete',
    weapon: {
      id: 1,
      attack: 100,
      secondary: [],
      passive: { status: 'applied', contributions: [], affectedStats: [] },
    },
    echoes: [
      {
        id: 1,
        slot: 0,
        contributions: [
          stat('critRate', 10, 'percent', 0.05),
          stat('critDmg', 20, 'percent', 0.05),
          stat('atkFlat', 50, 'points', 0.5),
          stat('atkPct', 5, 'percent', 0.05),
          stat('hpPct', 10, 'percent', 0.05),
          stat('elementDmg:冷凝', 30, 'percent', 0.05),
          stat('allDmg', 5, 'percent', 0.05),
        ],
      },
    ],
    sonataTiers: [],
  };
  return { ...rebuild, ...patch };
}

function character(attributes: PanelRow[], rebuild?: RebuildInput): CombatCharacter {
  const build = buildFromPanel({ id: 1001, level: 90, element: '冷凝', attributes });
  const result: CombatCharacter = {
    id: 1001,
    name: 'synthetic',
    level: 90,
    element: '冷凝',
    build,
  };
  if (rebuild !== undefined) result.rebuild = rebuild;
  return result;
}

function rowFor(result: PanelAudit, statKey: string) {
  const row = result.rows.find(item => item.stat === statKey);
  assert.ok(row, `expected row for ${statKey}`);
  return row;
}

test('matches a personal panel against the rebuild with display precision tolerances', () => {
  const result = auditPanel(character(panelAttributes(), testRebuild()));
  assert.equal(result.characterId, 1001);
  assert.equal(result.status, 'matched');
  assert.deepEqual(result.issues, []);
  assert.equal(result.rows.length, 10);

  const atk = rowFor(result, 'atk');
  assert.deepEqual([atk.panel, atk.rebuilt, atk.delta], [395, 395, 0]);
  // Echo atkPct 0.05pp on a white value of 300 contributes 0.15, plus atkFlat 0.5.
  assert.deepEqual([atk.min, atk.max], [-1.65, 1.65]);

  const hp = rowFor(result, 'hp');
  assert.deepEqual([hp.panel, hp.rebuilt, hp.delta, hp.min, hp.max], [1100, 1100, 0, -1.5, 1.5]);

  const critRate = rowFor(result, 'critRate');
  assert.deepEqual(
    [critRate.panel, critRate.rebuilt, critRate.delta, critRate.min, critRate.max],
    [15, 15, 0, -0.05, 0.15],
  );

  const element = rowFor(result, 'elementDmg:冷凝');
  assert.deepEqual([element.panel, element.rebuilt, element.delta, element.min, element.max], [35, 35, 0, -0.1, 0.2]);

  const breakBonus = rowFor(result, 'breakBonus');
  assert.deepEqual([breakBonus.min, breakBonus.max], [0, 1]);

  // Unshown optional damage rows and the other five element rows are not invented as audit rows.
  assert.equal(
    result.rows.some(row => row.stat === 'basicDmg'),
    false,
  );
  assert.equal(
    result.rows.some(row => row.stat === 'elementDmg:热熔'),
    false,
  );
});

test('does not judge unshown zero-value damage rows or unrelated rebuild gaps', () => {
  const rebuild = testRebuild({
    echoes: [
      {
        id: 1,
        slot: 0,
        contributions: [
          stat('critRate', 10, 'percent', 0.05),
          stat('critDmg', 20, 'percent', 0.05),
          stat('atkFlat', 50, 'points', 0.5),
          stat('atkPct', 5, 'percent', 0.05),
          stat('hpPct', 10, 'percent', 0.05),
          stat('basicDmg', 0, 'percent', 0.05),
          stat('heavyDmg', 0, 'percent', 0.05),
          stat('skillDmg', 0, 'percent', 0.05),
        ],
      },
    ],
    weapon: {
      id: 1,
      attack: 100,
      secondary: [],
      passive: {
        status: 'conditional-only',
        contributions: [],
        affectedStats: ['skillDmg'],
        reason: 'triggered clause',
      },
    },
  });
  const attributes = panelAttributes({ 全属性伤害加成: null, 冷凝伤害加成: null });
  const result = auditPanel(character(attributes, rebuild));
  assert.equal(result.status, 'matched');
  assert.deepEqual(result.issues, []);
  assert.equal(result.rows.length, 8);
  for (const absent of ['basicDmg', 'heavyDmg', 'skillDmg', 'allDmg', 'elementDmg:冷凝']) {
    assert.equal(
      result.rows.some(row => row.stat === absent),
      false,
      absent,
    );
  }
});

test('accepts rounded values only inside the asymmetric percent and symmetric absolute intervals', () => {
  const upperEdge = auditPanel(character(panelAttributes({ 暴击: '14.85%' }), testRebuild()));
  assert.equal(upperEdge.status, 'matched');
  assert.equal(rowFor(upperEdge, 'critRate').delta, 0.15);

  const pastUpper = auditPanel(character(panelAttributes({ 暴击: '14.84%' }), testRebuild()));
  assert.equal(pastUpper.status, 'mismatch');
  assert.equal(rowFor(pastUpper, 'critRate').delta, 0.16);
  assert.ok(pastUpper.issues.some(issue => issue.includes('critRate') && issue.includes('beyond tolerance')));

  const lowerEdge = auditPanel(character(panelAttributes({ 暴击: '15.05%' }), testRebuild()));
  assert.equal(lowerEdge.status, 'matched');
  assert.equal(rowFor(lowerEdge, 'critRate').delta, -0.05);

  const pastLower = auditPanel(character(panelAttributes({ 暴击: '15.06%' }), testRebuild()));
  assert.equal(pastLower.status, 'mismatch');
  assert.equal(rowFor(pastLower, 'critRate').delta, -0.06);

  // A row with no display-precision inputs has a (1 + 0) point allowance.
  const defEdge = auditPanel(character(panelAttributes({ 防御: '99' }), testRebuild()));
  assert.equal(defEdge.status, 'matched');
  assert.deepEqual([rowFor(defEdge, 'def').delta, rowFor(defEdge, 'def').min, rowFor(defEdge, 'def').max], [1, -1, 1]);

  const defPast = auditPanel(character(panelAttributes({ 防御: '98' }), testRebuild()));
  assert.equal(defPast.status, 'mismatch');
  assert.equal(rowFor(defPast, 'def').delta, 2);
});

test('reports a delta beyond tolerance with both values and the accepted interval', () => {
  const result = auditPanel(character(panelAttributes({ 攻击: '392' }), testRebuild()));
  assert.equal(result.status, 'mismatch');
  const atk = rowFor(result, 'atk');
  assert.deepEqual([atk.panel, atk.rebuilt, atk.delta, atk.min, atk.max], [392, 395, 3, -1.65, 1.65]);
  const issue = result.issues.find(item => item.includes('atk'));
  assert.ok(issue?.includes('beyond tolerance'));
  assert.ok(issue?.includes('delta 3'));
  assert.ok(issue?.includes('[-1.65, 1.65]'));
});

test('flags missing key basic panel rows without inventing a numeric panel value', () => {
  const result = auditPanel(character(panelAttributes({ 生命: null }), testRebuild()));
  assert.equal(result.status, 'mismatch');
  assert.ok(result.issues.includes('missing panel basic row: hp'));
  const hp = rowFor(result, 'hp');
  assert.deepEqual(hp, { stat: 'hp', panel: null, rebuilt: 1100, delta: null, min: -1.5, max: 1.5 });

  const noCrit = auditPanel(character(panelAttributes({ 暴击: null }), testRebuild()));
  assert.equal(noCrit.status, 'mismatch');
  assert.ok(noCrit.issues.includes('missing panel basic row: critRate'));
  assert.equal(rowFor(noCrit, 'critRate').panel, null);
  assert.equal(rowFor(noCrit, 'critRate').rebuilt, 15);
});

test('flags a displayed panel row that the rebuild cannot provide', () => {
  const result = auditPanel(character(panelAttributes(), testRebuild({ weakness: undefined })));
  assert.equal(result.status, 'mismatch');
  const offTune = rowFor(result, 'offTuneRate');
  assert.deepEqual([offTune.panel, offTune.rebuilt, offTune.delta], [5, null, null]);
  assert.ok(result.issues.some(issue => issue.includes('missing rebuilt value') && issue.includes('offTuneRate')));

  const noWeapon = auditPanel(character(panelAttributes(), testRebuild({ weapon: null })));
  assert.equal(noWeapon.status, 'mismatch');
  const atk = rowFor(noWeapon, 'atk');
  assert.deepEqual([atk.panel, atk.rebuilt, atk.delta], [395, null, null]);
  assert.ok(noWeapon.issues.some(issue => issue.includes('missing rebuilt value') && issue.includes('atk')));
});

test('marks old template builds as template and characters without a rebuild as unavailable', () => {
  const withTemplate = character(panelAttributes(), testRebuild());
  withTemplate.template = {
    version: '1',
    gameVersion: '3.8',
    skillLevel: 10,
    weaponName: 'synthetic',
    weaponLevel: 90,
    resonanceLevel: 1,
    sets: [],
    slots: [],
    substats: [],
  };
  const template = auditPanel(withTemplate);
  assert.equal(template.status, 'template');
  assert.deepEqual(template.rows, []);
  assert.ok(template.issues.length > 0);

  const noRebuild = auditPanel(character(panelAttributes()));
  assert.equal(noRebuild.status, 'unavailable');
  assert.deepEqual(noRebuild.rows, []);
  assert.ok(noRebuild.issues.length > 0);

  const rebuiltBaseline = character(panelAttributes(), testRebuild());
  rebuiltBaseline.build = { ...rebuiltBaseline.build, mode: 'rebuild' };
  const noPanel = auditPanel(rebuiltBaseline);
  assert.equal(noPanel.status, 'unavailable');
  assert.deepEqual(noPanel.rows, []);
  assert.ok(noPanel.issues.some(issue => issue.includes('not') || issue.includes('unavailable')));
});
