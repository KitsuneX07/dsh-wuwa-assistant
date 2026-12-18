import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFromRebuild, characterFromBuild } from '../src/host/combat/build.ts';
import { mergeResults } from '../src/host/combat/report.ts';
import { createSnapshot, deserializeSnapshot, replaceLoadout } from '../src/host/combat/snapshot.ts';
import { settle } from '../src/host/combat/index.ts';
import type {
  CombatEffect,
  CombatSnapshot,
  DamageEntry,
  RebuildInput,
  StatContribution,
} from '../src/shared/combat/contracts.ts';
import { draft, effect, entry, rebuildInput } from './combat-fixtures.ts';

function snapshotOf(options: Parameters<typeof draft>[0] = {}): CombatSnapshot {
  const created = createSnapshot(draft(options));
  assert.equal(created.ok, true, created.ok ? '' : created.issues.map(item => item.detail).join('; '));
  if (!created.ok) throw new Error('unreachable');
  return created.snapshot;
}

function validEntry(id = 'valid'): DamageEntry {
  return entry({ id, ownerId: 1001, damageType: 4, multiplier: { kind: 'manual', percent: 100 } });
}

function resultFor(report: ReturnType<typeof settle>, id: string) {
  return report.entries.find(item => item.entryId === id);
}

// --- Entry-level rejection -------------------------------------------------

test('an unknown formula is skipped with its path while valid siblings still settle', () => {
  const snapshot = snapshotOf({ entries: [validEntry(), { ...validEntry('future'), formula: 'future' as never }] });
  const report = settle(snapshot);
  assert.equal(report.blocked, false);
  assert.equal(resultFor(report, 'valid')?.status, 'computed');
  assert.equal(resultFor(report, 'future')?.status, 'skipped');
  assert.ok(resultFor(report, 'future')?.issues.some(item => item.code === 'unknown-formula'));
  assert.equal(report.totals.computed, 1);
  assert.equal(report.totals.expected, resultFor(report, 'valid')?.total?.expected);
});

test('missing formula, missing canCrit, unknown multiplier kind, wrong unit and unsourced entries do not count', () => {
  const cases: {
    name: string;
    entry: DamageEntry;
    effects?: CombatEffect[];
    code: string;
  }[] = [
    {
      name: 'missing-formula',
      entry: Object.assign({}, validEntry('target'), { formula: undefined as never }),
      code: 'unknown-formula',
    },
    {
      name: 'missing-canCrit',
      entry: Object.assign({}, validEntry('target'), { canCrit: undefined as never }),
      code: 'missing-field',
    },
    {
      name: 'unknown-multiplier',
      entry: { ...validEntry('target'), multiplier: { kind: 'future', percent: 100 } as never },
      code: 'invalid-multiplier',
    },
    {
      name: 'wrong-unit',
      entry: validEntry('target'),
      effects: [
        {
          ...effect({ id: 'point-bonus', kind: 'damageBonus', value: 40 }),
          unit: 'points' as never,
          scope: { kind: 'entry', entryId: 'target' },
        },
      ],
      code: 'unit-anomaly',
    },
    {
      name: 'unsourced',
      entry: { ...validEntry('target'), source: { kind: 'future' } as never },
      code: 'invalid-source',
    },
    {
      name: 'unknown-trigger',
      entry: { ...validEntry('target'), triggeredBy: { entryId: 'missing' } },
      code: 'unknown-reference',
    },
  ];

  for (const item of cases) {
    const snapshot = snapshotOf({ entries: [validEntry(), item.entry], effects: item.effects ?? [] });
    const report = settle(snapshot);
    assert.equal(resultFor(report, 'valid')?.status, 'computed', item.name);
    assert.equal(resultFor(report, 'target')?.status, 'skipped', item.name);
    assert.ok(
      resultFor(report, 'target')?.issues.some(issue => issue.code === item.code),
      item.name,
    );
    assert.equal(report.totals.computed, 1, item.name);
    assert.equal(report.totals.expected, resultFor(report, 'valid')?.total?.expected, item.name);
  }
});

// --- Blocked snapshots -----------------------------------------------------

test('incompatible kernel, schema or ruleset blocks settlement instead of using current formulas', () => {
  const base = snapshotOf({ entries: [validEntry()] });
  const cases: { edit: (copy: CombatSnapshot) => void; code: string }[] = [
    { edit: copy => (copy.kernel.version = '99.0.0'), code: 'kernel-version' },
    { edit: copy => (copy.schemaVersion = 99), code: 'schema' },
    { edit: copy => (copy.ruleset.version = '99'), code: 'ruleset-version' },
  ];
  for (const item of cases) {
    const snapshot = structuredClone(base);
    item.edit(snapshot);
    const report = settle(snapshot);
    assert.equal(report.blocked, true, item.code);
    assert.equal(report.completeness, 'partial', item.code);
    assert.equal(report.entries.length, 0, item.code);
    assert.equal(report.totals.expected, 0, item.code);
    assert.equal(report.totals.computed, 0, item.code);
    assert.ok(
      report.issues.some(issue => issue.code === item.code && issue.severity === 'error'),
      item.code,
    );
    assert.deepEqual(report.reconciliation.skippedEntries, ['valid'], item.code);
  }
});

test('a malformed snapshot passed straight to settle never throws and reports blocking paths', () => {
  const base = snapshotOf({ entries: [validEntry()], effects: [effect({ id: 'e', kind: 'damageBonus', value: 10 })] });
  const malformed: unknown[] = [];
  const nullEntry = structuredClone(base) as unknown as { entries: unknown[] };
  nullEntry.entries[0] = null;
  malformed.push(nullEntry);
  const missingSkill = structuredClone(base) as unknown as { entries: { skill?: unknown }[] };
  delete missingSkill.entries[0]?.skill;
  malformed.push(missingSkill);
  const missingMultiplier = structuredClone(base) as unknown as { entries: { multiplier?: unknown }[] };
  delete missingMultiplier.entries[0]?.multiplier;
  malformed.push(missingMultiplier);
  const missingBuild = structuredClone(base) as unknown as { characters: { build?: unknown }[] };
  delete missingBuild.characters[0]?.build;
  malformed.push(missingBuild);
  const missingScope = structuredClone(base) as unknown as { effects: { scope?: unknown }[] };
  delete missingScope.effects[0]?.scope;
  malformed.push(missingScope);

  for (const broken of malformed) {
    let report: ReturnType<typeof settle> | undefined;
    assert.doesNotThrow(() => {
      report = settle(broken as CombatSnapshot);
    });
    assert.equal(report?.blocked, true);
    assert.ok((report?.issues.length ?? 0) > 0);
  }
});

// --- Deserialization boundary ---------------------------------------------

test('deserialization rejects null members and missing nested containers with paths', () => {
  const base = snapshotOf({
    entries: [validEntry()],
    effects: [effect({ id: 'bonus', kind: 'damageBonus', value: 10 })],
  });
  const cases: { name: string; edit: (copy: Record<string, unknown>) => void; path: string }[] = [
    {
      name: 'null-entry',
      edit: copy => ((copy.entries as unknown[])[0] = null),
      path: 'entries[0]',
    },
    {
      name: 'primitive-entry',
      edit: copy => ((copy.entries as unknown[])[0] = 'entry'),
      path: 'entries[0]',
    },
    {
      name: 'missing-skill',
      edit: copy => delete ((copy.entries as Record<string, unknown>[])[0] as Record<string, unknown>).skill,
      path: 'entries[0].skill',
    },
    {
      name: 'missing-multiplier',
      edit: copy => delete ((copy.entries as Record<string, unknown>[])[0] as Record<string, unknown>).multiplier,
      path: 'entries[0].multiplier',
    },
    {
      name: 'missing-build',
      edit: copy => delete ((copy.characters as Record<string, unknown>[])[0] as Record<string, unknown>).build,
      path: 'characters[0].build',
    },
    {
      name: 'missing-kernel',
      edit: copy => delete copy.kernel,
      path: 'kernel',
    },
    {
      name: 'missing-ruleset',
      edit: copy => delete copy.ruleset,
      path: 'ruleset',
    },
    {
      name: 'missing-scope',
      edit: copy => delete ((copy.effects as Record<string, unknown>[])[0] as Record<string, unknown>).scope,
      path: 'effects[0].scope',
    },
  ];

  for (const item of cases) {
    const copy = structuredClone(base) as unknown as Record<string, unknown>;
    item.edit(copy);
    const result = deserializeSnapshot(JSON.stringify(copy));
    assert.equal(result.ok, false, item.name);
    assert.ok(
      result.issues.some(issue => issue.path === item.path || issue.path.startsWith(`${item.path}`)),
      `${item.name}: ${result.issues.map(issue => issue.path).join(', ')}`,
    );
  }
});

// --- Skill grouping and merge isolation ------------------------------------

test('skills group by stable id, then by name; the result keeps the id and merges stay isolated', () => {
  const distinctIds = snapshotOf({
    entries: [
      entry({
        id: 'a',
        ownerId: 1001,
        damageType: 4,
        skill: { type: '共鸣技能', id: '1001', name: 'shared name' },
      }),
      entry({
        id: 'b',
        ownerId: 1001,
        damageType: 4,
        skill: { type: '共鸣技能', id: '1002', name: 'shared name' },
      }),
    ],
  });
  const distinctReport = settle(distinctIds);
  assert.equal(distinctReport.skills.length, 2);
  assert.equal(resultFor(distinctReport, 'a')?.skill.id, '1001');
  assert.equal(resultFor(distinctReport, 'b')?.skill.id, '1002');
  assert.equal(mergeResults(distinctReport.entries).length, 0);

  const distinctNames = snapshotOf({
    entries: [
      entry({ id: 'a', ownerId: 1001, damageType: 4, skill: { type: '共鸣技能', name: 'one' } }),
      entry({ id: 'b', ownerId: 1001, damageType: 4, skill: { type: '共鸣技能', name: 'two' } }),
    ],
  });
  const namesReport = settle(distinctNames);
  assert.equal(namesReport.skills.length, 2);
  assert.equal(resultFor(namesReport, 'a')?.skill.name, 'one');
  assert.equal(resultFor(namesReport, 'b')?.skill.name, 'two');

  const sameId = snapshotOf({
    entries: [
      entry({ id: 'a', ownerId: 1001, damageType: 4, skill: { type: '共鸣技能', id: '1001', name: 'one' } }),
      entry({ id: 'b', ownerId: 1001, damageType: 4, skill: { type: '共鸣技能', id: '1001', name: 'two' } }),
    ],
  });
  const sameReport = settle(sameId);
  assert.equal(sameReport.skills.length, 1);
  assert.equal(mergeResults(sameReport.entries).length, 1);
  assert.deepEqual(mergeResults(sameReport.entries)[0]?.entryIds, ['a', 'b']);
});

// --- Trace units -----------------------------------------------------------

test('trace zones are labelled as coefficients, not percentages', () => {
  const report = settle(snapshotOf({ entries: [validEntry()] }));
  const trace = resultFor(report, 'valid')?.trace ?? [];
  const byStep = new Map(trace.map(step => [step.step, step]));
  for (const step of ['damage-bonus', 'amplify', 'vulnerability', 'resistance', 'defense']) {
    assert.equal(byStep.get(step)?.unit, 'coefficient', step);
  }
  for (const step of ['multiplier', 'crit-rate', 'crit-damage']) {
    assert.equal(byStep.get(step)?.unit, 'percent', step);
  }
  for (const step of ['base', 'raw-per-hit', 'non-crit', 'crit', 'expected-per-hit']) {
    assert.equal(byStep.get(step)?.unit, 'points', step);
  }
  assert.equal(byStep.get('damage-bonus')?.value, 1.7);
});

// --- Re-equip set and reference isolation ---------------------------------

function characterWithSonata() {
  const tier: RebuildInput['sonataTiers'][number] = {
    setId: 8,
    pieces: 2,
    decision: 'static',
    contributions: [
      { stat: 'elementDmg:冷凝', amount: 10, unit: 'percent', origin: 'sonata:8:2', confidence: 'stated' },
    ],
  };
  const rebuild = rebuildInput({ sonataTiers: [tier] });
  return {
    rebuild,
    character: characterFromBuild(
      { id: 2001, name: 'synthetic', level: 90, element: '冷凝' },
      buildFromRebuild(rebuild),
      rebuild,
    ),
  };
}

function reEquipSnapshot(): CombatSnapshot {
  const { character } = characterWithSonata();
  return snapshotOf({
    characters: [character],
    entries: [entry({ id: 'hit', ownerId: 2001, damageType: 4, multiplier: { kind: 'manual', percent: 100 } })],
  });
}

test('removing every echo clears the old sonata tiers; replacing echoes requires new tiers', () => {
  const snapshot = reEquipSnapshot();
  assert.equal(snapshot.characters[0]?.build.stats['elementDmg:冷凝'], 20);

  const emptied = replaceLoadout(snapshot, 2001, { echoes: [] });
  assert.equal(emptied.ok, true);
  if (!emptied.ok) throw new Error('unreachable');
  assert.deepEqual(emptied.snapshot.characters[0]?.rebuild?.sonataTiers, []);
  assert.equal(emptied.snapshot.characters[0]?.build.stats['elementDmg:冷凝'], 10);
  assert.equal(snapshot.characters[0]?.build.stats['elementDmg:冷凝'], 20);

  const replacement: RebuildInput['echoes'] = [
    {
      id: 390000002,
      slot: 0,
      contributions: [{ stat: 'critRate', amount: 10, unit: 'percent', origin: 'echo:0', confidence: 'stated' }],
    },
  ];
  const rejected = replaceLoadout(snapshot, 2001, { echoes: replacement });
  assert.equal(rejected.ok, false);
  assert.ok(
    rejected.issues.some(
      issue => issue.code === 'missing-input' && issue.path === 'characters.2001.rebuild.sonataTiers',
    ),
  );

  const newTier: RebuildInput['sonataTiers'][number] = {
    setId: 9,
    pieces: 2,
    decision: 'static',
    contributions: [
      { stat: 'elementDmg:冷凝', amount: 5, unit: 'percent', origin: 'sonata:9:2', confidence: 'stated' },
    ],
  };
  const accepted = replaceLoadout(snapshot, 2001, { echoes: replacement, sonataTiers: [newTier] });
  assert.equal(accepted.ok, true);
  if (!accepted.ok) throw new Error('unreachable');
  assert.deepEqual(
    accepted.snapshot.characters[0]?.rebuild?.sonataTiers.map(tier => tier.setId),
    [9],
  );
  assert.equal(accepted.snapshot.characters[0]?.build.stats['elementDmg:冷凝'], 15);
});

test('a weapon-only swap keeps echoes and tiers, and caller mutations cannot reach the result', () => {
  const snapshot = reEquipSnapshot();
  const weaponOnly = replaceLoadout(snapshot, 2001, {
    weapon: { ...(rebuildInput().weapon as NonNullable<RebuildInput['weapon']>), attack: 600 },
  });
  assert.equal(weaponOnly.ok, true);
  if (!weaponOnly.ok) throw new Error('unreachable');
  assert.equal(weaponOnly.snapshot.characters[0]?.rebuild?.echoes.length, 1);
  assert.equal(weaponOnly.snapshot.characters[0]?.rebuild?.sonataTiers.length, 1);
  assert.equal(weaponOnly.snapshot.characters[0]?.build.stats['elementDmg:冷凝'], 20);

  const contribution: StatContribution = {
    stat: 'critRate',
    amount: 10,
    unit: 'percent',
    origin: 'echo:0',
    confidence: 'stated',
  };
  const equipment = {
    weapon: { ...(rebuildInput().weapon as NonNullable<RebuildInput['weapon']>), attack: 700 },
    echoes: [{ id: 390000003, slot: 0, contributions: [contribution] }],
    sonataTiers: [
      {
        setId: 10,
        pieces: 2,
        decision: 'static' as const,
        contributions: [
          {
            stat: 'elementDmg:冷凝' as const,
            amount: 5,
            unit: 'percent' as const,
            origin: 'sonata:10:2',
            confidence: 'stated' as const,
          },
        ],
      },
    ],
  };
  const isolated = replaceLoadout(snapshot, 2001, equipment);
  assert.equal(isolated.ok, true);
  if (!isolated.ok) throw new Error('unreachable');
  const frozen = JSON.stringify(isolated.snapshot);

  equipment.weapon.attack = 1;
  contribution.amount = 999;
  const firstTierContribution = equipment.sonataTiers[0]?.contributions[0];
  if (firstTierContribution) firstTierContribution.amount = 999;
  assert.equal(JSON.stringify(isolated.snapshot), frozen);

  assert.equal(snapshot.characters[0]?.build.stats['elementDmg:冷凝'], 20);
  assert.equal(snapshot.characters[0]?.rebuild?.sonataTiers[0]?.setId, 8);
});
