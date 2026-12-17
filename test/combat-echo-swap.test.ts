// Boundary tests for explicit echo swaps and contribution deltas.
//
// Evidence notes:
// - Cost rules: an echo costs 1/3/4 and a loadout totals at most 12
//   (`src/host/tools/score.ts` enum [1, 3, 4]; `test/wuwa-tools.test.ts` rejects cost 2;
//   `templates.generated.json` slots total 12).
// - Sonata counting: every equipped echo counts, including duplicate echo kinds, and each set
//   counts independently (`src/client/effects/sonata-bonuses.ts` and the first test there).
//   Set thresholds can be 1, 2, 3 or 5 (`dev-docs/combat/combat-data-and-formulas.md` §2.4).
// - Catalogue: `sonataCatalog` is the frozen full-tier list. Missing tiers/sets are rejected,
//   never fabricated; conditional tiers stay conditional with their stored empty contributions.
// - Contributions: `equipmentStatUnit` decides points vs percent; changes are deltas on the
//   current slot's contribution fields and must never drive an amount below zero.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type {
  EchoBuildInput,
  RebuildInput,
  SonataTierBuildInput,
  StatContribution,
} from '../src/shared/combat/contracts.ts';
import type { EchoSwap } from '../src/shared/combat/service.ts';
import { swapEchoes } from '../src/host/combat/echo-swap.ts';

function contribution(
  stat: StatContribution['stat'],
  amount: number,
  unit: 'points' | 'percent' = 'percent',
  origin = 'echo:test',
): StatContribution {
  return { stat, amount, unit, origin, confidence: 'stated' };
}

function echo(
  id: number,
  slot: number,
  cost: number,
  setId: number,
  contributions: StatContribution[] = [contribution('atkPct', 10)],
): EchoBuildInput {
  return { id, slot, cost, setId, contributions };
}

function staticTier(
  setId: number,
  pieces: number,
  stat: StatContribution['stat'] = 'atkPct',
  amount = 10,
): SonataTierBuildInput {
  return {
    setId,
    pieces,
    decision: 'static',
    contributions: [contribution(stat, amount, 'percent', `sonata:${setId}:${pieces}`)],
  };
}

function conditionalTier(setId: number, pieces: number): SonataTierBuildInput {
  return {
    setId,
    pieces,
    decision: 'conditional',
    contributions: [],
    desc: 'triggered effect',
  };
}

// Full five-slot loadout with costs 4+3+3+1+1 = 12. Sets: 8 x2, 9 x2, 1 x1.
// Catalogue carries every tier (including inactive 5-piece rows) for sets 8, 9 and 1.
const fullCatalog: SonataTierBuildInput[] = [
  staticTier(8, 2, 'energyRegen', 10),
  conditionalTier(8, 5),
  staticTier(9, 2, 'atkPct', 10),
  conditionalTier(9, 5),
  staticTier(1, 1, 'elementDmg:冷凝', 10),
  staticTier(1, 2, 'elementDmg:冷凝', 10),
  conditionalTier(1, 5),
];

function fullRebuild(overrides: Partial<RebuildInput> = {}): RebuildInput {
  return {
    base: { hp: 10000, atk: 1000, def: 500 },
    element: '冷凝',
    nodeState: 'complete',
    nodes: [contribution('atkPct', 20, 'percent', 'node:test')],
    weapon: null,
    echoes: [
      echo(801, 0, 4, 8, [contribution('critRate', 22), contribution('critDmg', 10)]),
      echo(802, 1, 3, 8, [contribution('energyRegen', 30)]),
      echo(901, 2, 3, 9, [contribution('critRate', 30)]),
      echo(902, 3, 1, 9, [contribution('atkFlat', 150, 'points')]),
      echo(101, 4, 1, 1, [contribution('hpFlat', 2280, 'points')]),
    ],
    sonataTiers: [],
    sonataCatalog: fullCatalog,
    weakness: { offTuneRate: 100, breakBonus: 0 },
    ...overrides,
  };
}

interface SwapOk {
  echoes: EchoBuildInput[];
  sonataTiers: SonataTierBuildInput[];
}

function isOk(result: ReturnType<typeof swapEchoes>): result is SwapOk {
  return 'echoes' in result;
}

function expectOk(result: ReturnType<typeof swapEchoes>): SwapOk {
  if ('error' in result) assert.fail(`expected success, got ${result.error}`);
  return result;
}

function expectError(result: ReturnType<typeof swapEchoes>, pattern: RegExp) {
  assert.equal(isOk(result), false, 'expected an error result');
  assert.match((result as { error: string }).error, pattern);
}

test('replaces the echo in the target slot and preserves slot, order, other gear and raw data', () => {
  const rebuild = fullRebuild();
  const before = JSON.stringify(rebuild);
  const swap: EchoSwap = {
    slot: 1,
    echo: {
      id: 555,
      cost: 3,
      setId: 9,
      contributions: [
        { stat: 'atkPct', amount: 18, unit: 'percent' },
        { stat: 'atkFlat', amount: 150, unit: 'points' },
      ],
    },
  };
  const result = expectOk(swapEchoes(rebuild, [swap]));
  assert.equal(result.echoes.length, 5);
  assert.deepEqual(
    result.echoes.map(item => item.slot),
    [0, 1, 2, 3, 4],
  );
  assert.equal(result.echoes[1]?.id, 555);
  assert.equal(result.echoes[1]?.slot, 1);
  assert.equal(result.echoes[1]?.cost, 3);
  assert.equal(result.echoes[1]?.setId, 9);
  assert.deepEqual(result.echoes[1]?.contributions, [
    { stat: 'atkPct', amount: 18, unit: 'percent', origin: 'echo:1', confidence: 'stated' },
    { stat: 'atkFlat', amount: 150, unit: 'points', origin: 'echo:1', confidence: 'stated' },
  ]);
  // Other slots keep their exact original data.
  for (const slot of [0, 2, 3, 4]) {
    assert.deepEqual(result.echoes[slot], rebuild.echoes[slot]);
  }
  // Sonata re-counts with set 9 now at 3 pieces; set 8 drops to one piece and loses its 2-piece tier.
  assert.deepEqual(
    result.sonataTiers.map(tier => [tier.setId, tier.pieces, tier.decision]),
    [
      [9, 2, 'static'],
      [1, 1, 'static'],
    ],
  );
  // Catalog order is preserved and inactive 5-piece rows are not emitted.
  assert.equal(
    result.sonataTiers.some(tier => tier.pieces === 5),
    false,
  );
  // Inputs are untouched.
  assert.equal(JSON.stringify(rebuild), before);
  // Extra old-slot origin is not retained; the new origin identifies the target slot.
  assert.equal(
    result.echoes[1]?.contributions.every(part => part.origin === 'echo:1'),
    true,
  );
});

test('explicit echo contributions allow an empty array (from-equipment mapping may be unenhanced)', () => {
  const rebuild = fullRebuild();
  const result = expectOk(swapEchoes(rebuild, [{ slot: 2, echo: { id: 777, cost: 3, setId: 9, contributions: [] } }]));
  assert.deepEqual(result.echoes[2]?.contributions, []);
  assert.equal(result.echoes[2]?.id, 777);
});

test('changes increment existing contribution fields, add missing ones with equipmentStatUnit, and reject underflow', () => {
  const rebuild = fullRebuild();
  const before = JSON.stringify(rebuild);
  const swaps: EchoSwap[] = [
    {
      slot: 0,
      changes: [
        { stat: 'critRate', amount: -2 },
        { stat: 'critRate', amount: 3 },
        { stat: 'atkFlat', amount: 50 },
      ],
    },
  ];
  const result = expectOk(swapEchoes(rebuild, swaps));
  const slot0 = result.echoes[0];
  assert.equal(slot0?.contributions.length, 3);
  assert.deepEqual(slot0?.contributions[0], {
    stat: 'critRate',
    amount: 23,
    unit: 'percent',
    origin: 'echo:test',
    confidence: 'stated',
  });
  assert.deepEqual(slot0?.contributions[1], {
    stat: 'critDmg',
    amount: 10,
    unit: 'percent',
    origin: 'echo:test',
    confidence: 'stated',
  });
  // points stat gets points unit from equipmentStatUnit and a fresh non-lead origin.
  assert.deepEqual(slot0?.contributions[2], {
    stat: 'atkFlat',
    amount: 50,
    unit: 'points',
    origin: 'trial:echo:0:atkFlat',
    confidence: 'stated',
  });
  assert.equal(JSON.stringify(rebuild), before);

  // A change that would make an existing amount negative is rejected.
  expectError(swapEchoes(rebuild, [{ slot: 0, changes: [{ stat: 'critRate', amount: -22.1 }] }]), /negative/);
  // A negative delta for a stat that is not on the echo would create a negative line; reject.
  expectError(swapEchoes(rebuild, [{ slot: 0, changes: [{ stat: 'hpPct', amount: -1 }] }]), /negative/);
  // Unit mismatch is caught against equipmentStatUnit.
  const wrongUnit = {
    slot: 0,
    changes: [{ stat: 'critRate', amount: 1 }],
  } as EchoSwap;
  const badRebuild = fullRebuild();
  badRebuild.echoes[0].contributions[0].unit = 'points';
  expectError(swapEchoes(badRebuild, [wrongUnit]), /unit/);
  // Unsupported stat, non-finite amount and empty changes are rejected.
  expectError(swapEchoes(rebuild, [{ slot: 0, changes: [{ stat: 'nope', amount: 1 }] }]), /equipment stat/);
  expectError(swapEchoes(rebuild, [{ slot: 0, changes: [{ stat: 'critRate', amount: Number.NaN }] }]), /finite/);
  expectError(swapEchoes(rebuild, [{ slot: 0, changes: [] }]), /non-empty/);
});

test('changes reject a missing target slot and use expectations from the current echo only', () => {
  const rebuild = fullRebuild({ echoes: [echo(801, 0, 4, 8)] });
  expectError(swapEchoes(rebuild, [{ slot: 1, changes: [{ stat: 'critRate', amount: 1 }] }]), /no echo in slot 1/);
});

test('slot validation rejects duplicates, out-of-range, mismatched candidate slots and conflicting existing slots', () => {
  const rebuild = fullRebuild();
  expectError(
    swapEchoes(rebuild, [
      { slot: 1, changes: [{ stat: 'critRate', amount: 1 }] },
      { slot: 1, changes: [{ stat: 'critRate', amount: 2 }] },
    ]),
    /duplicate slot 1|duplicates slot 1/,
  );
  expectError(swapEchoes(rebuild, [{ slot: 5, changes: [{ stat: 'critRate', amount: 1 }] }]), /slot/);
  expectError(swapEchoes(rebuild, [{ slot: -1, changes: [{ stat: 'critRate', amount: 1 }] }]), /slot/);
  expectError(swapEchoes(rebuild, [{ slot: 1.5, changes: [{ stat: 'critRate', amount: 1 }] }]), /slot/);
  expectError(
    swapEchoes(rebuild, [{ slot: 0, echo: { id: 1, slot: 2, cost: 1, setId: 1, contributions: [] } }]),
    /conflicts with target slot/,
  );
  const duplicateExisting = fullRebuild();
  duplicateExisting.echoes[1].slot = 0;
  expectError(
    swapEchoes(duplicateExisting, [{ slot: 2, changes: [{ stat: 'critRate', amount: 1 }] }]),
    /conflicting echoes/,
  );
  // An empty slot can receive an explicit echo; total remains <= 5.
  const sparse = fullRebuild({ echoes: [echo(801, 0, 4, 8)] });
  const added = expectOk(
    swapEchoes(sparse, [
      { slot: 1, echo: { id: 909, cost: 3, setId: 9, contributions: [contribution('critRate', 10)] } },
    ]),
  );
  assert.deepEqual(
    added.echoes.map(item => item.slot),
    [0, 1],
  );
  assert.equal(
    added.sonataTiers.some(tier => tier.setId === 9 && tier.pieces === 2),
    false,
    'only one set-9 echo',
  );
});

test('cost cap is 12 including unchanged slots; invalid or missing cost metadata is rejected', () => {
  const rebuild = fullRebuild();
  // Replacing cost 4 with cost 4 keeps the exact 12 total valid.
  expectOk(swapEchoes(rebuild, [{ slot: 0, echo: { id: 999, cost: 4, setId: 8, contributions: [] } }]));
  // Replacing cost 1 (slot 3) with cost 3 totals 14.
  expectError(
    swapEchoes(rebuild, [{ slot: 3, echo: { id: 999, cost: 3, setId: 9, contributions: [] } }]),
    /exceeds the cap 12/,
  );
  // Illegal costs and missing metadata are rejected.
  for (const cost of [0, 2, 5, -1, 1.5]) {
    expectError(swapEchoes(rebuild, [{ slot: 0, echo: { id: 999, cost, setId: 8, contributions: [] } }]), /cost/);
  }
  const noCost = { id: 999, cost: 4, setId: 8, contributions: [] };
  Reflect.deleteProperty(noCost, 'cost');
  expectError(swapEchoes(rebuild, [{ slot: 0, echo: noCost }]), /cost/);
  const noSet = { id: 999, cost: 4, setId: 8, contributions: [] };
  Reflect.deleteProperty(noSet, 'setId');
  expectError(swapEchoes(rebuild, [{ slot: 0, echo: noSet }]), /setId/);
  const missingExistingCost = fullRebuild();
  Reflect.deleteProperty(missingExistingCost.echoes[4], 'cost');
  expectError(
    swapEchoes(missingExistingCost, [{ slot: 0, changes: [{ stat: 'critRate', amount: 1 }] }]),
    /cost metadata/,
  );
  const missingExistingSet = fullRebuild();
  Reflect.deleteProperty(missingExistingSet.echoes[4], 'setId');
  expectError(
    swapEchoes(missingExistingSet, [{ slot: 0, changes: [{ stat: 'critRate', amount: 1 }] }]),
    /setId metadata/,
  );
});

test('empty input, mutual exclusion and unresolved from are rejected', () => {
  const rebuild = fullRebuild();
  expectError(swapEchoes(rebuild, []), /non-empty/);
  expectError(swapEchoes(rebuild, [{ slot: 0 }]), /exactly one/);
  expectError(swapEchoes(rebuild, [{ slot: 0, from: { characterId: 1, slot: 1 } }]), /from must be resolved/);
  expectError(
    swapEchoes(rebuild, [
      {
        slot: 0,
        from: { characterId: 1, slot: 1 },
        echo: { id: 1, cost: 1, setId: 1, contributions: [] },
      } as EchoSwap,
    ]),
    /exactly one/,
  );
  expectError(
    swapEchoes(rebuild, [
      {
        slot: 0,
        echo: { id: 1, cost: 1, setId: 1, contributions: [] },
        changes: [{ stat: 'critRate', amount: 1 }],
      } as EchoSwap,
    ]),
    /exactly one/,
  );
});

test('explicit echo validates id, slot, stat units and finite non-negative values', () => {
  const rebuild = fullRebuild();
  const base = {
    id: 1,
    cost: 1,
    setId: 1,
    contributions: [] as { stat: string; amount: number; unit: 'points' | 'percent' }[],
  };
  expectError(
    swapEchoes(rebuild, [
      { slot: 0, echo: { ...base, contributions: [{ stat: 'critRate', amount: 10, unit: 'points' }] } },
    ]),
    /unit/,
  );
  expectError(
    swapEchoes(rebuild, [
      { slot: 0, echo: { ...base, contributions: [{ stat: 'unknown', amount: 10, unit: 'percent' }] } },
    ]),
    /equipment stat/,
  );
  expectError(
    swapEchoes(rebuild, [
      { slot: 0, echo: { ...base, contributions: [{ stat: 'critRate', amount: -1, unit: 'percent' }] } },
    ]),
    /negative/,
  );
  expectError(
    swapEchoes(rebuild, [
      {
        slot: 0,
        echo: { ...base, contributions: [{ stat: 'critRate', amount: Number.POSITIVE_INFINITY, unit: 'percent' }] },
      },
    ]),
    /finite/,
  );
  expectError(swapEchoes(rebuild, [{ slot: 0, echo: { ...base, id: 0 } }]), /id/);
  const noContributions = { ...base };
  Reflect.set(noContributions, 'contributions', undefined);
  expectError(swapEchoes(rebuild, [{ slot: 0, echo: noContributions }]), /contributions/);
});

test('sonata recompute counts every echo per set including duplicate echo kinds and all reached tiers', () => {
  // Five 3-piece set echoes? Use 3 set-9 + 2 set-8 => costs 4+1+1+3+3 = 12.
  const catalog: SonataTierBuildInput[] = [
    staticTier(9, 2, 'atkPct', 10),
    staticTier(9, 3, 'critRate', 5),
    conditionalTier(9, 5),
    staticTier(8, 2, 'energyRegen', 10),
    conditionalTier(8, 5),
  ];
  const rebuild = fullRebuild({
    sonataCatalog: catalog,
    echoes: [
      echo(901, 0, 4, 9),
      echo(901, 1, 1, 9), // duplicate echo kind still counts per project convention
      echo(901, 2, 1, 9),
      echo(801, 3, 3, 8),
      echo(802, 4, 3, 8),
    ],
  });
  const result = expectOk(swapEchoes(rebuild, [{ slot: 4, changes: [{ stat: 'atkPct', amount: 1 }] }]));
  assert.deepEqual(
    result.sonataTiers.map(tier => [tier.setId, tier.pieces, tier.decision]),
    [
      [9, 2, 'static'],
      [9, 3, 'static'],
      [8, 2, 'static'],
    ],
  );
  assert.equal(result.sonataTiers[1]?.contributions[0]?.stat, 'critRate');

  // Five pieces of set 8: both the static 2-piece and conditional 5-piece tiers are output;
  // the conditional tier stays empty (no fabricated static contribution).
  const five = fullRebuild({
    echoes: [echo(801, 0, 4, 8), echo(802, 1, 3, 8), echo(803, 2, 3, 8), echo(804, 3, 1, 8), echo(805, 4, 1, 8)],
  });
  const fiveResult = expectOk(swapEchoes(five, [{ slot: 4, changes: [{ stat: 'hpFlat', amount: 1 }] }]));
  assert.deepEqual(
    fiveResult.sonataTiers.map(tier => [tier.setId, tier.pieces, tier.decision]),
    [
      [8, 2, 'static'],
      [8, 5, 'conditional'],
    ],
  );
  assert.deepEqual(fiveResult.sonataTiers[1]?.contributions, []);
  assert.equal(fiveResult.sonataTiers[1]?.desc, 'triggered effect');
  assert.equal(
    fullCatalog.some(tier => tier.pieces === 99),
    false,
  );
});

test('missing catalogue or missing set evidence returns an error instead of fabricating tiers', () => {
  const noCatalog = fullRebuild();
  delete noCatalog.sonataCatalog;
  expectError(swapEchoes(noCatalog, [{ slot: 0, changes: [{ stat: 'critRate', amount: 1 }] }]), /sonataCatalog/);
  const incomplete = fullRebuild({
    sonataCatalog: fullCatalog.filter(tier => tier.setId !== 1),
  });
  expectError(
    swapEchoes(incomplete, [{ slot: 0, changes: [{ stat: 'critRate', amount: 1 }] }]),
    /no tier evidence for equipped set 1/,
  );
  // Duplicate catalogue rows and malformed evidence are rejected.
  const duplicated = fullRebuild({ sonataCatalog: [...fullCatalog, staticTier(8, 2)] });
  expectError(
    swapEchoes(duplicated, [{ slot: 0, changes: [{ stat: 'critRate', amount: 1 }] }]),
    /duplicates sonata tier/,
  );
  const badContribution = fullRebuild({
    sonataCatalog: [
      ...fullCatalog,
      {
        setId: 8,
        pieces: 3,
        decision: 'static',
        contributions: [{ stat: 'critRate', amount: 5, unit: 'points', origin: 'x', confidence: 'stated' }],
      },
    ],
  });
  expectError(swapEchoes(badContribution, [{ slot: 0, changes: [{ stat: 'critRate', amount: 1 }] }]), /unit/);
});

test('a returned result is isolated from later caller mutations of swaps', () => {
  const rebuild = fullRebuild();
  const candidateContributions = [{ stat: 'atkPct', amount: 18, unit: 'percent' as const }];
  const swaps: EchoSwap[] = [{ slot: 1, echo: { id: 555, cost: 3, setId: 9, contributions: candidateContributions } }];
  const result = expectOk(swapEchoes(rebuild, swaps));
  const frozen = JSON.stringify(result);
  candidateContributions[0].amount = 999;
  assert.equal(JSON.stringify(result), frozen);
});
