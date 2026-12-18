import assert from 'node:assert/strict';
import { test } from 'node:test';
import sampleA from '../tools/combat-panel/fixtures/sample-a.json' with { type: 'json' };
import sampleB from '../tools/combat-panel/fixtures/sample-b.json' with { type: 'json' };
import {
  echoInputsFromCharacter,
  nanokaAttributeNodes,
  resolveWeaponPassive,
  sonataTierInputs,
  weaponInputFromNanoka,
} from '../src/host/combat/adapters.ts';
import {
  buildFromManual,
  buildFromPanel,
  buildFromRebuild,
  characterFromBuild,
  resolveBreakList,
} from '../src/host/combat/build.ts';
import {
  createSnapshot,
  deserializeSnapshot,
  patchCharacterStats,
  replaceLoadout,
  serializeSnapshot,
} from '../src/host/combat/snapshot.ts';
import { settle } from '../src/host/combat/index.ts';
import type { RebuildInput, StatContribution } from '../src/shared/combat/contracts.ts';
import { readDisplayValue } from '../src/shared/combat/units.ts';
import { PERSONAL, draft, effect, entry, rebuildInput } from './combat-fixtures.ts';

function created(options: Parameters<typeof draft>[0]) {
  const result = createSnapshot(draft(options));
  assert.equal(result.ok, true, result.ok ? '' : result.issues.map(item => item.detail).join('; '));
  if (!result.ok) throw new Error('unreachable');
  return result;
}

function fixtureNodes(input: { attributeNodes: { name: string; param: string }[] }): StatContribution[] {
  const mapped = nanokaAttributeNodes({
    skill_trees: Object.fromEntries(
      input.attributeNodes.map((node, index) => [
        String(index),
        { node_type: 4, skill: { name: `${node.name}`, param: [node.param] } },
      ]),
    ),
  });
  assert.deepEqual(mapped.issues, []);
  return mapped.value ?? [];
}

test('9.7 戍关长刃的常驻普攻和重击共享同一谐振数值，缺阶不能取相邻列', () => {
  const detail = { effect: '普攻和重击伤害加成提升{0}。', param: [['12%', '15%', '18%', '21%', '24%']] };
  const stats = resolveWeaponPassive(detail, 5).contributions;
  assert.deepEqual(
    stats.map(s => [s.stat, s.amount]),
    [
      ['basicDmg', 24],
      ['heavyDmg', 24],
    ],
  );
  assert.equal(resolveWeaponPassive(detail, undefined).status, 'unparseable');
  detail.param[0].pop();
  assert.equal(resolveWeaponPassive(detail, 5).status, 'unparseable');
});

function fixtureRebuild(
  fixture: typeof sampleA | typeof sampleB,
  element: '冷凝' | '热熔',
  weapon: { id: number; level: number; breach: number; resonanceLevel: number },
): RebuildInput {
  const weaponResult = weaponInputFromNanoka(
    {
      id: weapon.id,
      stats: {
        [String(weapon.breach)]: {
          [String(weapon.level)]: [
            { name: '攻击', value: element === '冷凝' ? 587 : 587 },
            {
              name: element === '冷凝' ? '暴击' : '暴击伤害',
              value: element === '冷凝' ? 0.243 : 0.486,
              is_ratio: true,
            },
          ],
        },
      },
      effect:
        element === '冷凝'
          ? '共鸣效率提升25.6%。施放共鸣技能时，攻击提升12%。'
          : '攻击提升12%。造成伤害时获得1层【灼羽】。',
    },
    { level: weapon.level, breach: weapon.breach, resonanceLevel: weapon.resonanceLevel },
  );
  assert.deepEqual(weaponResult.issues, []);
  const echoes = echoInputsFromCharacter(
    fixture.echoes.map(echo => ({
      id: echo.slot,
      slot: echo.slot,
      mainStats: echo.mainStats,
      subStats: echo.subStats,
    })),
  );
  assert.deepEqual(echoes.issues, []);
  const tiers = sonataTierInputs(
    fixture.sonataTiers,
    new Map(Object.keys(fixture.sonataTiers).map(setId => [Number(setId), 5])),
  );
  assert.deepEqual(tiers.issues, []);
  const weakness = (fixture as { nanoka?: { weakness?: { breakRatio?: number; mastery?: number } } }).nanoka?.weakness;
  return {
    base: fixture.nanoka.base,
    element,
    nodeState: 'complete',
    nodes: fixtureNodes(fixture.nanoka),
    weakness: {
      offTuneRate: (weakness?.breakRatio ?? 0) / 100,
      breakBonus: weakness?.mastery ?? 0,
    },
    weapon: weaponResult.value ?? null,
    echoes: echoes.value ?? [],
    sonataTiers: tiers.value ?? [],
  };
}

// --- Self-contained snapshots ----------------------------------------------

test('a serialized snapshot settles offline to exactly the same numbers', () => {
  const { snapshot } = created({
    effects: [effect({ id: 'skill+40', kind: 'damageBonus', value: 40, damageType: ['skill'] })],
    entries: [
      entry({ id: 'e1', ownerId: 1001, damageType: 4, multiplier: { kind: 'manual', percent: 181 } }),
      entry({ id: 'e2', ownerId: 1001, damageType: 1, multiplier: { kind: 'manual', percent: 50 } }),
    ],
  });
  const online = settle(snapshot);
  const text = serializeSnapshot(snapshot);
  const restored = deserializeSnapshot(text);
  assert.equal(restored.ok, true, restored.ok ? '' : restored.issues.map(item => item.detail).join('; '));
  if (!restored.ok) throw new Error('unreachable');
  const offline = settle(restored.snapshot);
  assert.deepEqual(offline.totals, online.totals);
  assert.deepEqual(offline.turns, online.turns);
  assert.equal(offline.completeness, online.completeness);
  assert.equal(offline.reconciliation.matches, true);
});

test('incompatible schema, kernel or ruleset versions are rejected with a location', () => {
  const { snapshot } = created({});
  const cases: { edit: (copy: typeof snapshot) => void; path: string; code: string }[] = [
    { edit: copy => (copy.schemaVersion = 4), path: 'schemaVersion', code: 'schema' },
    { edit: copy => (copy.kernel.version = '1.0.0'), path: 'kernel.version', code: 'kernel-version' },
    { edit: copy => (copy.kernel.id = 'other-kernel'), path: 'kernel.id', code: 'kernel-version' },
    { edit: copy => (copy.ruleset.version = '99'), path: 'ruleset.version', code: 'ruleset-version' },
    {
      edit: copy => (copy.provenance.gameData.version = ''),
      path: 'provenance.gameData.version',
      code: 'missing-field',
    },
  ];
  for (const item of cases) {
    const copy = structuredClone(snapshot);
    item.edit(copy);
    const result = deserializeSnapshot(JSON.stringify(copy));
    assert.equal(result.ok, false);
    assert.ok(
      result.issues.some(issue => issue.path === item.path && issue.code === item.code),
      item.path,
    );
  }
});

test('game-data version and personal capture time stay in separate fields', () => {
  const { snapshot, issues } = created({ personal: { ...PERSONAL } });
  assert.deepEqual(issues, []);
  const report = settle(snapshot);
  assert.equal(report.versions.gameData.version, '3.8');
  assert.equal(report.versions.gameData.lang, 'zh');
  assert.equal(report.versions.personal?.capturedAt, PERSONAL.fetchedAt);
  assert.notEqual(report.versions.gameData.version, report.versions.personal?.capturedAt);

  const conflation = createSnapshot({
    ...draft({}),
    provenance: {
      gameData: { kind: 'nanoka', version: '3.8', lang: 'zh' },
      personal: { kind: 'kurobbs', version: '3.8' },
    },
  });
  assert.equal(conflation.ok, false);
  assert.ok(conflation.issues.some(issue => issue.path === 'provenance.personal.version'));
});

test('a frozen rate table keeps old results stable when the upstream multiplier changes', () => {
  const rateValues = [18100, 20000];
  const { snapshot } = created({
    entries: [
      entry({
        id: 'frozen',
        ownerId: 1001,
        damageType: 4,
        multiplier: { kind: 'rate_lv', values: rateValues, index: 0, damageId: '1102020011' },
      }),
    ],
  });
  const before = settle(snapshot).totals.expected;
  rateValues[0] = 99999;
  rateValues.push(12345);
  const after = settle(snapshot).totals.expected;
  assert.equal(after, before);
  assert.equal(settle(snapshot).entries[0]?.multiplierPercent, 181);

  const restored = deserializeSnapshot(serializeSnapshot(snapshot));
  assert.equal(restored.ok, true);
  if (!restored.ok) throw new Error('unreachable');
  assert.equal(settle(restored.snapshot).totals.expected, before);
});

test('a malformed snapshot body is rejected before it can reach the kernel', () => {
  const { snapshot } = created({});
  const broken = { ...structuredClone(snapshot), entries: 'not-an-array' };
  const result = deserializeSnapshot(JSON.stringify(broken));
  assert.equal(result.ok, false);
  assert.ok(result.issues.some(issue => issue.path === 'entries'));
  assert.equal(deserializeSnapshot('{').ok, false);
});

test('settling an incompatible kernel version blocks settlement', () => {
  const { snapshot } = created({ entries: [entry({ id: 'one', ownerId: 1001, damageType: 4 })] });
  const incompatible = structuredClone(snapshot);
  incompatible.kernel.version = '1.0.0';
  const report = settle(incompatible);
  assert.equal(report.blocked, true);
  assert.equal(report.completeness, 'partial');
  assert.equal(report.totals.expected, 0);
  assert.ok(report.issues.some(issue => issue.code === 'kernel-version'));
});

// --- Immutable edits and re-equipping --------------------------------------

test('temporary stat changes and equipment swaps do not mutate the base snapshot', () => {
  const character = characterFromBuild(
    { id: 2001, name: 'synthetic', level: 90, element: '冷凝' },
    buildFromRebuild(rebuildInput()),
    rebuildInput(),
  );
  const base = created({ characters: [character], entries: [entry({ id: 'atk-hit', ownerId: 2001, damageType: 4 })] });
  const baseText = serializeSnapshot(base.snapshot);
  const baseExpected = settle(base.snapshot).totals.expected;
  assert.equal(base.snapshot.characters[0]?.build.stats.atk, 1800);

  const patched = patchCharacterStats(base.snapshot, 2001, { atk: 3000 });
  assert.equal(patched.ok, true);
  if (!patched.ok) throw new Error('unreachable');
  assert.equal(patched.snapshot.characters[0]?.build.stats.atk, 3000);
  assert.equal(base.snapshot.characters[0]?.build.stats.atk, 1800);
  assert.equal(settle(base.snapshot).totals.expected, baseExpected);
  assert.notEqual(settle(patched.snapshot).totals.expected, baseExpected);

  const swapped = replaceLoadout(base.snapshot, 2001, {
    weapon: { ...(rebuildInput().weapon as NonNullable<RebuildInput['weapon']>), attack: 600 },
  });
  assert.equal(swapped.ok, true);
  if (!swapped.ok) throw new Error('unreachable');
  assert.equal(swapped.snapshot.characters[0]?.build.stats.atk, Math.floor((1000 + 600) * 1.2));
  assert.equal(base.snapshot.characters[0]?.build.stats.atk, 1800);
  assert.equal(serializeSnapshot(base.snapshot), baseText);
});

test('re-equipping a panel-only character is refused with a path', () => {
  const base = created({});
  const result = replaceLoadout(base.snapshot, 1001, { weapon: null });
  assert.equal(result.ok, false);
  assert.ok(result.issues.some(issue => issue.path === 'characters.1001.rebuild'));
});

// --- Panel versus rebuild ---------------------------------------------------

test('panel mode copies the panel and rebuild mode reconstructs from base plus equipment', () => {
  const panel = buildFromPanel({
    id: sampleA.character.id,
    level: sampleA.character.level,
    element: '冷凝',
    attributes: sampleA.panel,
  });
  assert.equal(panel.mode, 'panel');
  assert.equal(panel.stats.atk, 1894);
  assert.equal(panel.stats.critRate, 90);
  assert.equal(panel.stats.critDmg, 226.2);
  assert.equal(panel.stats.energyRegen, 167.2);
  assert.equal(panel.stats['elementDmg:冷凝'], 72);
  assert.ok(
    panel.contributions.every(part => part.origin.startsWith('panel:')),
    'panel mode must not add equipment',
  );
  assert.equal(panel.limits.precision, 'display');

  const rebuild = buildFromRebuild(fixtureRebuild(sampleA, '冷凝', sampleA.weapon));
  assert.equal(rebuild.mode, 'rebuild');
  assert.equal(rebuild.stats.atk, 1895);
  assert.equal(rebuild.stats.hp, 15877);
  assert.equal(rebuild.stats.def, 1172);
  assert.ok(Math.abs((rebuild.stats.critRate ?? 0) - 90) < 1e-9);
  assert.equal(rebuild.stats.critDmg, 226.2);
  assert.equal(rebuild.stats.energyRegen, 167.2);
  assert.equal(rebuild.stats['elementDmg:冷凝'], 72);
  assert.ok(
    rebuild.contributions.every(part => !part.origin.startsWith('panel:')),
    'rebuild must not read the panel',
  );

  const panelB = buildFromPanel({
    id: sampleB.character.id,
    level: sampleB.character.level,
    element: '热熔',
    attributes: sampleB.panel,
  });
  assert.equal(panelB.stats.atk, 2779);
  const rebuildB = buildFromRebuild(fixtureRebuild(sampleB, '热熔', sampleB.weapon));
  assert.equal(rebuildB.stats.atk, 2781);
  assert.equal(rebuildB.stats.hp, 15417);
  assert.equal(rebuildB.stats.def, 1240);
  assert.equal(rebuildB.stats['elementDmg:热熔'], 40);
});

test('a partial or unrecorded skill tree never counts as complete', () => {
  const full = rebuildInput();
  const partial = buildFromRebuild({
    ...full,
    nodeState: 'partial',
    nodeBounds: { min: 0, max: 2 },
  });
  assert.equal(partial.stats.atk, 1500);
  assert.ok(partial.gaps.some(gap => gap.certainty === 'unknown' && gap.bounds?.max === 2));

  const unrecorded = buildFromRebuild({ ...full, nodeState: 'unrecorded' });
  assert.equal(unrecorded.stats.atk, 1500);
  assert.ok(unrecorded.gaps.some(gap => gap.origin === 'skill:break-list'));

  assert.equal(resolveBreakList(undefined).state, 'unrecorded');
  assert.deepEqual(resolveBreakList([]), { state: 'none', active: [] });
  const resolvePartial = resolveBreakList(['2-1', '2-2', 'bogus']);
  assert.equal(resolvePartial.state, 'unknown-codes');
});

test('conditional passives and display precision are reported as estimates, not exact', () => {
  const conditional = buildFromRebuild({
    ...rebuildInput(),
    weapon: {
      ...(rebuildInput().weapon as NonNullable<RebuildInput['weapon']>),
      passive: {
        status: 'conditional-only',
        contributions: [],
        affectedStats: ['atk'],
        reason: 'all clauses are triggered',
      },
    },
  });
  assert.ok(conditional.gaps.some(gap => gap.certainty === 'assumption' && gap.stat === 'atk'));

  const character = characterFromBuild({ id: 3001, level: 90, element: '冷凝' }, conditional, rebuildInput());
  const { snapshot } = created({
    characters: [character],
    entries: [entry({ id: 'conditional', ownerId: 3001, damageType: 4 })],
  });
  const settled = settle(snapshot);
  assert.equal(settled.completeness, 'estimated');
  assert.ok(settled.issues.some(issue => issue.code === 'build-gap' && issue.severity === 'assumption'));

  const display = buildFromRebuild(rebuildInput());
  assert.equal(display.limits.precision, 'display');
});

test('panel and manual break-bonus rows stay point values', () => {
  const panel = buildFromPanel({
    id: 1006,
    level: 90,
    element: '冷凝',
    attributes: [
      { name: '攻击', value: '1000' },
      { name: '谐度破坏增幅', value: '5' },
      { name: '暴击', value: '5.0%' },
    ],
  });
  assert.equal(panel.stats.breakBonus, 5);
  assert.ok(panel.contributions.some(part => part.stat === 'breakBonus' && part.unit === 'points'));

  const manual = buildFromManual({ stats: { breakBonus: 5, allDmg: 12 } });
  assert.equal(manual.stats.breakBonus, 5);
  assert.equal(manual.stats['elementDmg:冷凝'], 12);
  assert.equal(manual.stats['elementDmg:湮灭'], 12);
});

// --- New ids, unknown upstream shapes and units ----------------------------

test('new character, weapon, echo and damage ids need no character-specific code', () => {
  const weapon = weaponInputFromNanoka(
    {
      id: 21999999,
      stats: {
        '6': {
          '90': [
            { name: '攻击', value: 600 },
            { name: '暴击', value: 0.3, is_ratio: true },
          ],
        },
      },
      effect: '攻击提升15%。',
    },
    { level: 90, breach: 6, resonanceLevel: 1 },
  );
  assert.deepEqual(weapon.issues, []);
  const echoes = echoInputsFromCharacter([
    {
      id: 390099999,
      slot: 0,
      mainStats: [{ name: '冷凝伤害加成', value: '30.0%' }],
      subStats: [{ name: '暴击', value: '10.0%' }],
    },
  ]);
  assert.deepEqual(echoes.issues, []);
  const build = buildFromRebuild({
    base: { hp: 12000, atk: 400, def: 600 },
    element: '冷凝',
    nodeState: 'none',
    nodes: [],
    weapon: weapon.value ?? null,
    echoes: echoes.value ?? [],
    sonataTiers: [],
    weakness: { offTuneRate: 100, breakBonus: 0 },
  });
  assert.equal(build.stats.atk, Math.floor((400 + 600) * 1.15));
  assert.ok(Math.abs((build.stats.critRate ?? 0) - 45) < 1e-9);

  const character = characterFromBuild({ id: 99001, name: 'new-resonator', level: 90, element: '冷凝' }, build);
  const { snapshot } = created({
    characters: [character],
    entries: [
      entry({
        id: 'new-damage-990001',
        ownerId: 99001,
        damageType: 5,
        multiplier: { kind: 'rate_lv', values: [0, 1234], index: 1, damageId: '990001' },
        canCrit: true,
      }),
    ],
  });
  const settled = settle(snapshot);
  assert.equal(settled.entries[0]?.status, 'computed');
  assert.equal(settled.entries[0]?.multiplierPercent, 12.34);
});

test('unknown attribute-node and weapon/echo stat names become located issues', () => {
  const nodes = nanokaAttributeNodes({
    skill_trees: { '1': { node_type: 4, skill: { name: '未知属性提升', param: ['5%'] } } },
  });
  assert.ok(nodes.issues.some(item => item.code === 'unknown-stat'));

  const weapon = weaponInputFromNanoka(
    {
      id: 1,
      stats: {
        '6': {
          '90': [
            { name: '攻击', value: 100 },
            { name: '未知词条', value: 5 },
          ],
        },
      },
    },
    { level: 90, breach: 6, resonanceLevel: 1 },
  );
  assert.ok(weapon.issues.some(item => item.code === 'unknown-stat'));

  const echoes = echoInputsFromCharacter([{ id: 1, mainStats: [{ name: '未知词条', value: '5%' }], subStats: [] }]);
  assert.ok(echoes.issues.some(item => item.code === 'unknown-stat'));
});

test('upstream unit anomalies are reported, not coerced', () => {
  const malformed = readDisplayValue('12%%');
  assert.equal(malformed.ok, false);
  const percent = readDisplayValue('24.3%');
  assert.deepEqual(percent, {
    ok: true,
    value: { amount: 24.3, unit: 'percent', resolution: 0.05 },
  });

  const weapon = weaponInputFromNanoka(
    {
      id: 1,
      stats: { '6': { '90': [{ name: '攻击', value: 'not a number' }] } },
    },
    { level: 90, breach: 6, resonanceLevel: 1 },
  );
  assert.ok(weapon.issues.some(item => item.code === 'unit-anomaly'));
  assert.equal(weapon.value?.attack, undefined);

  const ratio = weaponInputFromNanoka(
    {
      id: 2,
      stats: {
        '6': {
          '90': [
            { name: '攻击', value: 100 },
            { name: '暴击', value: 0.081, is_ratio: true },
          ],
        },
      },
    },
    { level: 90, breach: 6, resonanceLevel: 1 },
  );
  const crit = ratio.value?.secondary.find(part => part.stat === 'critRate');
  assert.equal(crit?.amount, 8.1);
  assert.equal(crit?.unit, 'percent');
});

test('a manual stat outside the modelled vocabulary is a gap, not a silent stat', () => {
  const build = buildFromManual({ stats: { atk: 1000, critRate: 5, mystery: 42 } });
  assert.equal(build.stats.mystery, undefined);
  assert.ok(build.gaps.some(gap => gap.reason.includes('not modelled')));
});
