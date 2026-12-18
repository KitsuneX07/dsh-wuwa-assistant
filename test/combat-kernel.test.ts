import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFromManual, buildFromPanel, buildFromRebuild, characterFromBuild } from '../src/host/combat/build.ts';
import { mergeResults } from '../src/host/combat/report.ts';
import { createSnapshot, deserializeSnapshot, serializeSnapshot } from '../src/host/combat/snapshot.ts';
import { settle } from '../src/host/combat/index.ts';
import type { CombatEffect, DamageEntry } from '../src/shared/combat/contracts.ts';
import { draft, effect, enemyWith, entry, exampleCharacter, rebuildInput, sanhuaCharacter } from './combat-fixtures.ts';

function settleDraft(options: Parameters<typeof draft>[0]) {
  const created = createSnapshot(draft(options));
  assert.equal(created.ok, true, created.ok ? '' : created.issues.map(item => item.detail).join('; '));
  if (!created.ok) throw new Error('unreachable');
  return { snapshot: created.snapshot, report: settle(created.snapshot) };
}

function only(report: ReturnType<typeof settle>) {
  assert.equal(report.entries.length, 1);
  return report.entries[0] as ReturnType<typeof settle>['entries'][number];
}

// --- Fixed examples A-D -----------------------------------------------------

test('example A: direct damage rounds per hit and weights the expectation', () => {
  const { report } = settleDraft({
    entries: [entry({ id: 'A', ownerId: 1001, damageType: 4, multiplier: { kind: 'manual', percent: 181 } })],
  });
  const result = only(report);
  assert.equal(result.status, 'computed');
  assert.equal(result.zones?.damageBonus, 1.7);
  assert.equal(result.perHit?.nonCrit, 2777);
  assert.equal(result.perHit?.crit, 6109);
  assert.ok(Math.abs((result.perHit?.expected ?? 0) - 4776.2) < 1e-9);
  assert.equal(result.total?.nonCrit, 2777);
  assert.equal(result.total?.expected, 4776.2);
  assert.equal(report.completeness, 'complete');
});

test('example B: triggered damage uses its own basic label, not the liberating skill', () => {
  const { report } = settleDraft({
    entries: [
      entry({
        id: 'B',
        ownerId: 1001,
        damageType: 0,
        formula: 'triggered',
        triggeredBy: { event: 'resonance liberation summon' },
        skill: { type: '共鸣解放', name: 'synthetic summon' },
        multiplier: { kind: 'manual', percent: 32.8 },
      }),
    ],
  });
  const result = only(report);
  assert.equal(result.status, 'computed');
  assert.equal(result.formula, 'triggered');
  assert.equal(result.damageType, 'basic');
  assert.equal(result.zones?.damageBonus, 1.7);
  assert.equal(result.perHit?.nonCrit, 503);
  assert.equal(result.perHit?.crit, 1107);
  assert.ok(Math.abs((result.perHit?.expected ?? 0) - 865.4) < 1e-9);
});

function sanhuaEntries(): DamageEntry[] {
  return [
    entry({
      id: 'shared-1',
      ownerId: 1102,
      damageType: 1,
      multiplier: { kind: 'manual', percent: 93.7 },
      hits: 2,
      canCrit: false,
      skill: { type: '共鸣回路', name: '无明心音' },
    }),
    entry({
      id: 'ice-burst',
      ownerId: 1102,
      damageType: 4,
      multiplier: { kind: 'manual', percent: 70 },
      canCrit: false,
      skill: { type: '共鸣回路', name: '无明心音' },
    }),
    entry({
      id: 'ice-shard',
      ownerId: 1102,
      damageType: 4,
      multiplier: { kind: 'manual', percent: 40 },
      canCrit: false,
      skill: { type: '共鸣回路', name: '无明心音' },
    }),
    entry({
      id: 'ice-thorn',
      ownerId: 1102,
      damageType: 4,
      multiplier: { kind: 'manual', percent: 30 },
      canCrit: false,
      skill: { type: '共鸣回路', name: '无明心音' },
    }),
  ];
}

function sanhuaReport(effects: CombatEffect[] = []) {
  return settleDraft({ characters: [sanhuaCharacter()], entries: sanhuaEntries(), effects }).report;
}

test('example C: the same operation settles to 4136, 4812 or 4642 by entry type', () => {
  assert.equal(sanhuaReport().totals.nonCrit, 4136);
  const heavy = sanhuaReport([effect({ id: 'heavy+40', kind: 'damageBonus', value: 40, damageType: ['heavy'] })]);
  assert.equal(heavy.totals.nonCrit, 4812);
  const skill = sanhuaReport([effect({ id: 'skill+40', kind: 'damageBonus', value: 40, damageType: ['skill'] })]);
  assert.equal(skill.totals.nonCrit, 4642);
  // Applying either bonus to the whole operation would give 5318; the type filter is what prevents it.
  const wrong = sanhuaReport([effect({ id: 'all+40', kind: 'damageBonus', value: 40 })]);
  assert.equal(wrong.totals.nonCrit, 5318);
});

test('example D: life and defence base values use the same formula', () => {
  const life = settleDraft({
    entries: [
      entry({
        id: 'D-hp',
        ownerId: 1001,
        damageType: 4,
        baseStat: 'hp',
        multiplier: { kind: 'manual', percent: 8.02 },
        canCrit: false,
      }),
    ],
  }).report;
  assert.equal(only(life).perHit?.nonCrit, 1230);

  const defence = settleDraft({
    characters: [exampleCharacter(1002, { def: 2000 })],
    entries: [
      entry({
        id: 'D-def',
        ownerId: 1002,
        damageType: 4,
        baseStat: 'def',
        multiplier: { kind: 'manual', percent: 262.73 },
        canCrit: false,
      }),
    ],
  }).report;
  assert.equal(only(defence).perHit?.nonCrit, 4030);
});

// --- Resistance and defence boundaries -------------------------------------

test('resistance uses the linear, high and negative branches at their boundaries', () => {
  const atZero = settleDraft({
    enemies: [enemyWith({ 冷凝: 0 })],
    entries: [entry({ id: 'r0', ownerId: 1001, damageType: 4 })],
  }).report;
  assert.equal(only(atZero).zones?.resistance, 1);

  const atEighty = settleDraft({
    enemies: [enemyWith({ 冷凝: 80 })],
    entries: [entry({ id: 'r80', ownerId: 1001, damageType: 4 })],
  }).report;
  assert.ok(Math.abs((only(atEighty).zones?.resistance ?? 0) - 0.2) < 1e-12);

  for (const resistance of [81, 100]) {
    const report = settleDraft({
      enemies: [enemyWith({ 冷凝: resistance })],
      entries: [entry({ id: 'out', ownerId: 1001, damageType: 4 })],
    }).report;
    assert.ok(Math.abs((only(report).zones?.resistance ?? 0) - 1 / (5 * (resistance / 100 + 0.2))) < 1e-12);
  }

  const negative = settleDraft({
    enemies: [enemyWith({ 冷凝: 0 })],
    effects: [effect({ id: 'shred', kind: 'resistanceReduction', value: 5 })],
    entries: [entry({ id: 'neg', ownerId: 1001, damageType: 4 })],
  }).report;
  assert.equal(only(negative).zones?.resistance, 1.025);
});

test('two defense reductions stack additively before penetration', () => {
  const base = 1520 / (1520 + 1512);
  const reduced = settleDraft({
    effects: [effect({ id: 'defdown', kind: 'defenseReduction', value: 20 })],
    entries: [entry({ id: 'one', ownerId: 1001, damageType: 4 })],
  }).report;
  const expected = 1520 / (1520 + 1512 * 0.8);
  assert.ok(Math.abs((only(reduced).zones?.defense ?? 0) - expected) < 1e-12);
  assert.ok(Math.abs((only(reduced).zones?.defense ?? 0) - base) > 1e-6);

  const two = settleDraft({
    effects: [
      effect({ id: 'defdown-a', kind: 'defenseReduction', value: 10 }),
      effect({ id: 'defdown-b', kind: 'defenseReduction', value: 10 }),
    ],
    entries: [entry({ id: 'two', ownerId: 1001, damageType: 4 })],
  }).report;
  assert.equal(only(two).zones?.defense, only(reduced).zones?.defense);
});

test('executions reject general amplification but keep dedicated tune effects and ruleset 1 replay', () => {
  const tune = { ownerId: 1001, formula: 'tune' as const, damageType: 12, canCrit: false };
  const { snapshot, report } = settleDraft({
    enemies: [{ ...enemyWith({ physical: 20, 冷凝: 20 }), tuneCoefficient: 10027.001 }],
    entries: [
      entry({ ...tune, id: 'execution', element: 0 }),
      entry({ ...tune, id: 'response' }),
      entry({ ...tune, id: 'additional', tuneKind: 'additional' }),
      entry({ id: 'direct', ownerId: 1001, damageType: 4 }),
    ],
    effects: [
      effect({ id: 'general', kind: 'damageAmplify', value: 25 }),
      effect({ id: 'selected', kind: 'damageAmplify', value: 15, scope: { kind: 'entry', entryId: 'execution' } }),
      effect({ id: 'dedicated', kind: 'damageAmplify', value: 10, damageType: ['tune'] }),
      effect({ id: 'boost', kind: 'tuneBreakBoost', unit: 'points', value: 50 }),
    ],
  });
  const [execution, response, additional, direct] = report.entries;
  assert.deepEqual(
    report.entries.map(hit => hit.tuneKind),
    ['execution', 'response', 'additional', undefined],
  );
  assert.deepEqual(
    report.entries.map(hit => hit.zones?.amplify),
    [1.1, 1.1, 1.1, 1.25],
  );
  assert.equal(execution.zones?.tuneBreak, 1.5);
  assert.deepEqual(
    execution.effects.filter(e => e.applied).map(e => e.effectId),
    ['dedicated', 'boost'],
  );
  assert.match(execution.effects[0].reason, /execution excludes/);
  assert.notEqual(response.mergeKey, additional.mergeKey);
  assert.equal(direct.effects.find(e => e.effectId === 'dedicated')?.applied, false);
  const legacy = deserializeSnapshot(
    serializeSnapshot({ ...snapshot, ruleset: { ...snapshot.ruleset, version: '1' } }),
  );
  assert.ok(legacy.ok);
  assert.equal(settle(legacy.snapshot).entries[0].zones?.amplify, 1.5);
  const prior = deserializeSnapshot(serializeSnapshot({ ...snapshot, ruleset: { ...snapshot.ruleset, version: '2' } }));
  assert.ok(prior.ok);
  assert.deepEqual(
    settle(prior.snapshot).entries.map(hit => hit.zones?.amplify),
    [1.1, 1.35, 1.35, 1.25],
  );
  for (const hit of [execution, response, direct]) {
    const invalid = structuredClone(snapshot);
    const target = invalid.entries.find(e => e.id === hit.entryId);
    assert.ok(target);
    target.tuneKind = hit === execution ? 'response' : 'execution';
    const parsed = deserializeSnapshot(serializeSnapshot(invalid));
    assert.ok(parsed.ok);
    assert.ok(parsed.issues.some(issue => issue.code === 'invalid-value' && issue.path.endsWith('.tuneKind')));
    const replay = settle(parsed.snapshot);
    assert.deepEqual(
      replay.entries.filter(row => row.status === 'skipped').map(row => row.entryId),
      [hit.entryId],
    );
    assert.deepEqual(replay.entries[2].total, additional.total);
  }
});

test('effect damage uses dedicated deepen and enemy defense reduction without general defense ignore', () => {
  const ownerId = 1001;
  const { snapshot, report } = settleDraft({
    enemies: [enemyWith({ 冷凝: 20, 气动: 20 }, 100)],
    entries: [
      entry({ id: 'frost', ownerId, damageType: 4, formula: 'effect', canCrit: false }),
      entry({ id: 'erosion', ownerId, damageType: 4, formula: 'effect', element: 4, canCrit: false }),
      entry({ id: 'direct', ownerId, damageType: 4, canCrit: false }),
    ],
    effects: [
      effect({ id: 'general', kind: 'damageAmplify', value: 15 }),
      effect({ id: 'frost', kind: 'damageAmplify', value: 60, damageType: ['effect'], element: ['冷凝'] }),
      effect({ id: 'reduce', kind: 'defenseReduction', value: 12 }),
      effect({ id: 'ignore', kind: 'ignoreDefense', value: 26 }),
      effect({ id: 'boost', kind: 'tuneBreakBoost', unit: 'points', value: 40 }),
      effect({ id: 'res', kind: 'resistanceReduction', value: 10 }),
      effect({ id: 'final', kind: 'finalMultiplier', value: 20 }),
    ],
  });
  assert.deepEqual(
    report.entries.map(hit => hit.zones?.amplify),
    [1.6, 1, 1.15],
  );
  const [frost, erosion, direct] = report.entries;
  const defense = 1520 / (1520 + 1592 * 0.88);
  assert.equal(frost.zones?.defense, defense);
  assert.equal(erosion.zones?.defense, defense);
  assert.equal(direct.zones?.defense, 1520 / (1520 + 1592 * 0.88 * 0.74));
  assert.deepEqual(
    frost.effects.filter(e => e.applied).map(e => e.effectId),
    ['frost', 'reduce', 'res', 'final'],
  );
  assert.equal(frost.zones?.tuneBreak, 1);
  assert.equal(frost.perHit?.nonCrit, Math.round(3674 * 1.6 * defense * 0.9 * 1.2));
  assert.equal(frost.perHit?.crit, null);
  assert.equal(erosion.effects.find(e => e.effectId === 'frost')?.applied, false);
  const specialized = structuredClone(snapshot);
  specialized.effects.push(effect({ id: 'effect-ignore', kind: 'ignoreDefense', value: 10, damageType: ['effect'] }));
  assert.equal(settle(specialized).entries[0].zones?.defense, 1520 / (1520 + 1592 * 0.88 * 0.9));
  const restored = deserializeSnapshot(serializeSnapshot(snapshot));
  assert.ok(restored.ok);
  assert.deepEqual(settle(restored.snapshot).entries, report.entries);
  const previous = settle({ ...snapshot, ruleset: { ...snapshot.ruleset, version: '2' } });
  assert.equal(previous.entries[0].zones?.amplify, 1.75);
  assert.equal(previous.entries[0].zones?.defense, direct.zones?.defense);
  assert.equal(previous.entries[0].zones?.tuneBreak, 1.4);
});

// Captured from AFYG CoconutCore cda06c0 with panel crit disabled to isolate the multiplier chain.
test('AFYG ordinary, status and tune damage match the reference zones and pre-crit products', () => {
  const common = { ownerId: 1001, damageType: 4, canCrit: false };
  const { snapshot } = settleDraft({
    enemies: [{ ...enemyWith({ 冷凝: 20 }, 100), dmgReduction: 20, tuneCoefficient: 10027.001 }],
    entries: [
      entry({ ...common, id: 'direct' }),
      entry({ ...common, id: 'status', formula: 'effect', multiplier: { kind: 'manual', percent: 54.39 } }),
      entry({ ...common, id: 'response', formula: 'tune', multiplier: { kind: 'manual', percent: 1600 } }),
    ],
    effects: [
      ...Object.entries({
        damageAmplify: 15,
        vulnerability: 12,
        damageReductionPenetration: -5,
        resistancePenetration: 10,
        resistanceReduction: 30,
        defenseReduction: 20,
        ignoreDefense: 30,
        finalMultiplier: 10,
        specialBonus: 20,
        specialMultiplier: 50,
      }).map(([kind, value]) => effect({ kind, id: kind, value })),
      effect({ id: 'boost', kind: 'tuneBreakBoost', unit: 'points', value: 50 }),
      effect({ id: 'strain', kind: 'tuneStrainLayer', unit: 'layers', value: 2 }),
      effect({ id: 'unison', kind: 'unisonBoonLayer', unit: 'layers', value: 3 }),
    ],
  });
  const report = settle({ ...snapshot, ruleset: { ...snapshot.ruleset, version: '2' } });
  assert.deepEqual(
    report.entries.map(r => r.perHit?.nonCrit),
    [6356, 5603, 449891],
  );
  const expected = [6356.288598630574, 5602.881450028185, 449890.67389240494];
  for (const [i, r] of report.entries.entries()) {
    assert.ok(r.zones && r.perHit);
    assert.ok(Math.abs(r.perHit.raw - expected[i]) < 1e-8);
    for (const [key, value] of Object.entries({
      damageBonus: i ? 1 : 1.7,
      amplify: 1.15,
      vulnerability: 0.97,
      resistance: 1.1,
      defense: 0.630307855626327,
      tuneStrain: 1.12,
      tuneBreak: i ? 1.5 : 1,
      unison: 1.09,
      finalMultiplier: 1.1,
      specialMultiplier: 1.8,
    }))
      assert.ok(Math.abs(r.zones[key as keyof typeof r.zones] - value) < 1e-12, key);
  }
});

test('coefficient hits use independent crit and skip bonus even when the owner has crit and element stats', () => {
  const common = { ownerId: 1001, damageType: 4, formula: 'effect' as const };
  const { report } = settleDraft({
    entries: [entry({ ...common, id: 'one' }), entry({ ...common, id: 'two', canCrit: false })],
    effects: [
      effect({ id: 'rate', kind: 'critRateBonus', value: 100 }),
      effect({ id: 'crit', kind: 'critDamageBonus', value: 100 }),
      effect({ id: 'bonus', kind: 'damageBonus', value: 50 }),
      effect({ id: 's1', kind: 'specialMultiplier', value: 10 }),
      effect({ id: 's2', kind: 'specialMultiplier', value: 20 }),
    ],
  });
  const [one, two] = report.entries;
  assert.equal(one.zones?.specialMultiplier, 1.32);
  assert.equal(one.zones?.damageBonus, 1);
  assert.equal(one.effects.find(e => e.effectId === 'bonus')?.applied, false);
  assert.equal(one.perHit?.expected, Math.round(((3674 * 0.9 * 1520) / 3032) * 1.32 * 2));
  assert.equal(two.perHit?.expected, one.perHit?.nonCrit);
});

test('legacy unsupported inputs remain partial and new snapshots require explicit custom tune coefficients', () => {
  const { snapshot } = settleDraft({
    enemies: [enemyWith({ 冷凝: 100 })],
    entries: [entry({ id: 'high', ownerId: 1001, damageType: 4 })],
  });
  snapshot.kernel.version = '0.3.0';
  assert.ok(only(settle(snapshot)).issues.some(i => i.code === 'resistance-out-of-range'));
  const missing = settleDraft({
    entries: [entry({ id: 'tune', ownerId: 1001, formula: 'tune', damageType: 4 })],
  }).report;
  assert.ok(only(missing).issues.some(i => i.path.endsWith('.tuneCoefficient')));
});

// --- Crit and rounding ------------------------------------------------------

test('crit rate is clamped to 0..100 and the expectation is not rounded again', () => {
  const capped = settleDraft({
    characters: [exampleCharacter(1001, { critRate: 120 })],
    entries: [entry({ id: 'cap', ownerId: 1001, damageType: 4, multiplier: { kind: 'manual', percent: 181 } })],
  }).report;
  assert.equal(only(capped).perHit?.expected, only(capped).perHit?.crit);

  const floored = settleDraft({
    characters: [exampleCharacter(1001, { critRate: -20 })],
    entries: [entry({ id: 'floor', ownerId: 1001, damageType: 4, multiplier: { kind: 'manual', percent: 181 } })],
  }).report;
  assert.equal(only(floored).perHit?.expected, only(floored).perHit?.nonCrit);

  const weighted = settleDraft({
    entries: [entry({ id: 'w', ownerId: 1001, damageType: 4, multiplier: { kind: 'manual', percent: 181 } })],
  }).report;
  assert.equal(only(weighted).perHit?.expected, 0.4 * 2777 + 0.6 * 6109);
  assert.equal(Number.isInteger(only(weighted).perHit?.expected), false);
});

test('fractional white attack survives until the total is floored for each entry', () => {
  const build = buildFromRebuild(
    rebuildInput({
      base: { hp: 10000, atk: 462.5, def: 500 },
      nodes: [
        { stat: 'atkPct', amount: 94.4, unit: 'percent', origin: 'test', confidence: 'stated' },
        { stat: 'atkFlat', amount: 350, unit: 'points', origin: 'test', confidence: 'stated' },
      ],
    }),
  );
  const { report } = settleDraft({
    characters: [characterFromBuild({ id: 1001, level: 90, element: '冷凝' }, build)],
    entries: ['plain', 'buffed'].map(id => entry({ id, ownerId: 1001, damageType: 4 })),
    effects: [effect({ id: 'atk', kind: 'atkPercent', value: 5.5, scope: { kind: 'entry', entryId: 'buffed' } })],
  });
  // 962.5 × 1.944 + 350 = 2221.1. The next 52.9375 points cross the 2274 boundary.
  assert.deepEqual(
    report.entries.map(hit => hit.baseValue),
    [2221, 2274],
  );
});

test('multi-hit damage weights rounded outcomes before multiplying by the hit count', () => {
  const { report } = settleDraft({
    characters: [
      characterFromBuild(
        { id: 1003, level: 90, element: '冷凝' },
        buildFromManual({ stats: { atk: 298, critRate: 60, critDmg: 220 } }),
      ),
    ],
    enemies: [enemyWith({ 冷凝: 0 }, 91)],
    entries: [
      entry({ id: 'ten-hits', ownerId: 1003, damageType: 4, multiplier: { kind: 'manual', percent: 1 }, hits: 10 }),
    ],
  });
  // Equal defence terms give 298 × 1% × 0.5 = 1.49, or 3.278 on a crit.
  const hit = only(report);
  assert.ok(Math.abs((hit.perHit?.raw ?? 0) - 1.49) < 1e-9);
  assert.equal(hit.total?.nonCrit, 10);
  assert.equal(hit.total?.crit, 30);
  assert.ok(Math.abs(report.totals.expected - 22) < 1e-9);
});

// --- Unknown and missing input ---------------------------------------------

test('unknown damage types 12 and 14 never settle', () => {
  for (const damageType of [12, 14]) {
    const report = settleDraft({
      entries: [entry({ id: `type-${damageType}`, ownerId: 1001, damageType })],
    }).report;
    assert.equal(only(report).status, 'skipped');
    assert.ok(only(report).issues.some(item => item.code === 'unknown-damage-type'));
    assert.equal(report.totals.expected, 0);
  }
});

test('echo placeholder multipliers are rejected instead of read as zero', () => {
  const echoParam = settleDraft({
    entries: [
      entry({
        id: 'echo-param',
        ownerId: 1001,
        damageType: 5,
        multiplier: { kind: 'echo_param', paramText: '20.00%+40' },
      }),
    ],
  }).report;
  assert.ok(only(echoParam).issues.some(item => item.code === 'multiplier-placeholder'));

  const zeroRate = settleDraft({
    entries: [
      entry({
        id: 'echo-zero',
        ownerId: 1001,
        damageType: 5,
        multiplier: { kind: 'rate_lv', values: [0, 0], index: 0 },
      }),
    ],
  }).report;
  assert.ok(only(zeroRate).issues.some(item => item.code === 'multiplier-placeholder'));
});

test('missing enemy resistance or base stat is a located missing input', () => {
  const noResistance = settleDraft({
    enemies: [enemyWith({ 热熔: 10 })],
    entries: [entry({ id: 'no-res', ownerId: 1001, damageType: 4 })],
  }).report;
  assert.equal(only(noResistance).status, 'skipped');
  assert.ok(only(noResistance).issues.some(item => item.code === 'missing-input'));

  const noAtk = characterFromBuild(
    { id: 1004, level: 90, element: '冷凝' },
    buildFromManual({ stats: { hp: 20000, critRate: 0, critDmg: 150 } }),
  );
  const report = settleDraft({
    characters: [noAtk],
    entries: [entry({ id: 'no-atk', ownerId: 1004, damageType: 4 })],
  }).report;
  assert.equal(only(report).status, 'skipped');
  assert.ok(only(report).issues.some(item => item.code === 'missing-input'));
});

test('unsupported effect kinds that reach an entry stop it instead of being ignored', () => {
  for (const kind of ['flatDamage', 'effectDamage']) {
    const report = settleDraft({
      effects: [effect({ id: `unsupported-${kind}`, kind, value: 10 })],
      entries: [entry({ id: 'unsupported-entry', ownerId: 1001, damageType: 4 })],
    }).report;
    assert.equal(only(report).status, 'skipped', kind);
    assert.ok(
      only(report).issues.some(item => item.code === 'unsupported-effect'),
      kind,
    );
  }
});

test('an undeclared condition skips the entry with a located reason', () => {
  const skipped = settleDraft({
    entries: [entry({ id: 'cond', ownerId: 1001, damageType: 4, requires: ['stance:burst'] })],
  }).report;
  assert.ok(only(skipped).issues.some(item => item.code === 'condition-unmet'));
  assert.equal(only(skipped).status, 'skipped');

  const declared = settleDraft({
    conditions: ['stance:burst'],
    entries: [entry({ id: 'cond', ownerId: 1001, damageType: 4, requires: ['stance:burst'] })],
  }).report;
  assert.equal(only(declared).status, 'computed');
});

// --- Matching, merging and isolation ---------------------------------------

test('only settlement-identical entries merge; different conditions stay separate', () => {
  const two = settleDraft({
    entries: [
      entry({ id: 'm1', ownerId: 1001, damageType: 4, multiplier: { kind: 'manual', percent: 100 } }),
      entry({ id: 'm2', ownerId: 1001, damageType: 4, multiplier: { kind: 'manual', percent: 100 } }),
    ],
  }).report;
  const merges = mergeResults(two.entries);
  assert.equal(merges.length, 1);
  assert.deepEqual(merges[0]?.entryIds, ['m1', 'm2']);
  assert.equal(merges[0]?.hits, 2);

  const buffed = settleDraft({
    effects: [effect({ id: 'm2-buff', kind: 'damageBonus', value: 40, scope: { kind: 'entry', entryId: 'm2' } })],
    entries: [
      entry({ id: 'm1', ownerId: 1001, damageType: 4, multiplier: { kind: 'manual', percent: 100 } }),
      entry({ id: 'm2', ownerId: 1001, damageType: 4, multiplier: { kind: 'manual', percent: 100 } }),
    ],
  }).report;
  assert.equal(mergeResults(buffed.entries).length, 0);

  const differentType = settleDraft({
    entries: [
      entry({ id: 'm1', ownerId: 1001, damageType: 4, multiplier: { kind: 'manual', percent: 100 } }),
      entry({ id: 'm2', ownerId: 1001, damageType: 1, multiplier: { kind: 'manual', percent: 100 } }),
    ],
  }).report;
  assert.equal(mergeResults(differentType.entries).length, 0);
});

test('effects report applied and not-applied reasons per entry', () => {
  const { report } = settleDraft({
    effects: [
      effect({ id: 'skill-bonus', kind: 'damageBonus', value: 40, damageType: ['skill'] }),
      effect({ id: 'heavy-bonus', kind: 'damageBonus', value: 40, damageType: ['heavy'] }),
      effect({ id: 'needs-stance', kind: 'damageBonus', value: 10, requires: ['stance:burst'] }),
    ],
    entries: [entry({ id: 'one', ownerId: 1001, damageType: 4 })],
  });
  const result = only(report);
  const byId = new Map(result.effects.map(item => [item.effectId, item]));
  assert.equal(byId.get('skill-bonus')?.applied, true);
  assert.equal(byId.get('heavy-bonus')?.applied, false);
  assert.match(byId.get('heavy-bonus')?.reason ?? '', /damage-type filter/);
  assert.equal(byId.get('needs-stance')?.applied, false);
  assert.match(byId.get('needs-stance')?.reason ?? '', /condition not declared/);
  assert.equal(result.zones?.damageBonus, 2.1);
});

// --- Aggregation and trace --------------------------------------------------

test('turn, character, skill and damage-type rollups reconcile to the global total', () => {
  const second = exampleCharacter(1002, { 'elementDmg:冷凝': 0, skillDmg: 0, basicDmg: 0 });
  const { report } = settleDraft({
    characters: [exampleCharacter(), second],
    turns: [
      { id: 'turn-1', label: 'round 1' },
      { id: 'turn-2', label: 'round 2' },
    ],
    entries: [
      entry({
        id: 't1-a',
        ownerId: 1001,
        turnId: 'turn-1',
        damageType: 4,
        multiplier: { kind: 'manual', percent: 100 },
      }),
      entry({
        id: 't1-b',
        ownerId: 1001,
        turnId: 'turn-1',
        damageType: 0,
        multiplier: { kind: 'manual', percent: 50 },
      }),
      entry({
        id: 't2-a',
        ownerId: 1002,
        turnId: 'turn-2',
        damageType: 4,
        multiplier: { kind: 'manual', percent: 200 },
      }),
    ],
  });
  assert.equal(report.turns.length, 2);
  assert.equal(report.characters.length, 2);
  assert.equal(report.skills.length, 2);
  assert.equal(report.damageTypes.length, 2);
  const turnSum = report.turns.reduce((sum, turn) => sum + turn.summary.expected, 0);
  assert.equal(report.reconciliation.matches, true);
  assert.equal(report.reconciliation.globalExpected, report.totals.expected);
  assert.ok(Math.abs(report.reconciliation.turnSumExpected - turnSum) < 1e-9);
  assert.equal(report.reconciliation.skippedEntries.length, 0);
  assert.equal(report.totals.entries, 3);
});

test('the per-entry trace shows every zone and the rounding steps', () => {
  const { report } = settleDraft({
    entries: [entry({ id: 'trace', ownerId: 1001, damageType: 4, multiplier: { kind: 'manual', percent: 181 } })],
  });
  const steps = only(report).trace.map(step => step.step);
  for (const step of [
    'multiplier',
    'base',
    'damage-bonus',
    'amplify',
    'vulnerability',
    'resistance',
    'defense',
    'raw-per-hit',
    'non-crit',
    'crit',
    'expected-per-hit',
  ]) {
    assert.ok(steps.includes(step), `missing trace step ${step}`);
  }
});

test('a panel row with a percentage where points are required is not settled silently', () => {
  const build = buildFromPanel({
    id: 1005,
    level: 90,
    element: '冷凝',
    attributes: [
      { name: '攻击', value: '24.3%' },
      { name: '暴击', value: '5.0%' },
      { name: '暴击伤害', value: '150.0%' },
      { name: '未收录词条', value: '100' },
    ],
  });
  assert.equal(build.stats.atk, undefined);
  assert.ok(build.gaps.some(gap => gap.reason.includes('percentage')));
  assert.ok(build.gaps.some(gap => gap.reason.includes('no modelled stat')));
});

// --- Per-entry panel -------------------------------------------------------

test('entry-scoped stat effects re-derive the panel for matching hits only', () => {
  const build = buildFromRebuild(rebuildInput());
  const character = characterFromBuild({ id: 1102, level: 90, element: '冷凝' }, build);
  const plain = entry({ id: 'plain', ownerId: 1102, damageType: 4, multiplier: { kind: 'manual', percent: 100 } });
  const buffed = entry({ id: 'buffed', ownerId: 1102, damageType: 4, multiplier: { kind: 'manual', percent: 100 } });
  const { report } = settleDraft({
    characters: [character],
    entries: [plain, buffed],
    effects: [
      effect({ id: 'pct', kind: 'atkPercent', value: 50, scope: { kind: 'entry', entryId: 'buffed' } }),
      effect({ id: 'flat', kind: 'atkFlat', value: 200, unit: 'points', scope: { kind: 'entry', entryId: 'buffed' } }),
    ],
  });
  const byId = new Map(report.entries.map(item => [item.entryId, item]));
  const base = character.build.bases?.atk;
  if (!base) throw new Error('test build must keep the attack components');
  const scaled = Math.floor(base.white * (1 + (base.percent + 50) / 100) + base.flat + 200);
  assert.equal(byId.get('plain')?.baseValue, character.build.stats.atk);
  assert.equal(byId.get('buffed')?.baseValue, scaled);
  const plainHit = byId.get('plain')?.perHit;
  const buffedHit = byId.get('buffed')?.perHit;
  if (!plainHit || !buffedHit) throw new Error('both entries must produce a per-hit value');
  assert.notEqual(plainHit.nonCrit, buffedHit.nonCrit);
});
