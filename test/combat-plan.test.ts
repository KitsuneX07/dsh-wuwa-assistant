import assert from 'node:assert/strict';
import { test } from 'node:test';
import type {
  CombatPlan,
  CombatSnapshot,
  MechanismDefinition,
  MechanismInstance,
  PlanHit,
  PlanStep,
} from '../src/shared/combat/contracts.ts';
import { COMBAT_PLAN_SCHEMA, COMBAT_PLAN_VERSION } from '../src/shared/combat/contracts.ts';
import { replacePlanRound, standardFourRoundPlan } from '../src/shared/combat/plan.ts';
import { createSnapshot, deserializeSnapshot, serializeSnapshot } from '../src/host/combat/snapshot.ts';
import { settle, withCombatPlan } from '../src/host/combat/index.ts';
import { templateCharacter, templates } from '../src/host/combat/templates.ts';
import { MECHANISM_CATALOG } from '../src/host/combat/mechanism-catalog.ts';
import { evaluateMechanismTimeline } from '../src/shared/combat/timeline.ts';
import { compareSettlements } from '../src/host/combat/compare.ts';
import { draft, exampleCharacter } from './combat-fixtures.ts';

const EXPECTED = 4776.2;

function hit(id: string, partial: Partial<PlanHit> = {}): PlanHit {
  return {
    id,
    ownerId: 1001,
    skill: { type: '共鸣技能', name: 'synthetic skill' },
    formula: 'direct',
    element: 1,
    damageType: 4,
    baseStat: 'atk',
    multiplier: { kind: 'manual', percent: 181 },
    hits: 1,
    canCrit: true,
    source: { kind: 'manual', note: 'plan test' },
    ...partial,
  };
}

function step(id: string, hits: PlanHit[], partial: Partial<PlanStep> = {}): PlanStep {
  return { id, kind: 'combo', hits, ...partial };
}

function planSnapshot(plan: CombatPlan, characters = [exampleCharacter(), exampleCharacter(1002)]) {
  const created = createSnapshot({ ...draft({ characters }), plan });
  assert.equal(created.ok, true, created.ok ? '' : created.issues.map(item => item.detail).join('; '));
  if (!created.ok || !created.snapshot.plan) throw new Error('plan snapshot was not created');
  return created.snapshot;
}

function expectedOf(snapshot: CombatSnapshot, entryId: string): number {
  const result = settle(snapshot).entries.find(item => item.entryId === entryId);
  assert.equal(result?.status, 'computed', result?.issues.map(item => item.detail).join('; '));
  return result?.total?.expected ?? Number.NaN;
}

function near(actual: number, expected: number, label: string): void {
  assert.ok(Math.abs(actual - expected) < 1e-6, `${label}: ${actual} != ${expected}`);
}

test('summary entry and ordered steps settle to the same damage when the hits match', () => {
  const shared = {
    schema: COMBAT_PLAN_SCHEMA,
    version: COMBAT_PLAN_VERSION,
    team: [{ id: 'slot-1', characterId: 1001 }],
    stageConditions: [{ id: 'boss', text: '等级 90' }],
    assumptions: [{ id: 'resist', text: '抗性保持 10%' }],
    timing: { windowSeconds: 30, windowSource: 'measured' as const },
    templates: [],
    rounds: [{ id: 'round-1', role: 'custom' as const, durationSeconds: 30, durationSource: 'measured' as const }],
    effects: [
      {
        id: 'second-only',
        kind: 'damageBonus' as const,
        value: 40,
        unit: 'percent' as const,
        scope: { kind: 'hits' as const, hitIds: ['second'] },
        source: { kind: 'manual' as const, note: 'plan test' },
      },
    ],
  };
  const summary = planSnapshot({
    ...shared,
    id: 'summary',
    mode: 'summary',
    summary: [
      { roundId: 'round-1', hit: hit('first') },
      { roundId: 'round-1', hit: hit('second') },
    ],
  } as CombatPlan);
  const steps = planSnapshot({
    ...shared,
    id: 'steps',
    mode: 'steps',
    rounds: [{ ...shared.rounds[0], steps: [step('combo', [hit('first'), hit('second')])] }],
    effects: [
      {
        ...shared.effects[0],
        scope: { kind: 'hits', hitIds: ['second'] },
      },
    ],
  } as CombatPlan);
  // The steps-mode effect is stored on the round so its hit ids resolve without a template.
  const stepsOnRound = planSnapshot({
    ...shared,
    id: 'steps-round',
    mode: 'steps',
    effects: [],
    rounds: [
      {
        ...shared.rounds[0],
        steps: [step('combo', [hit('first'), hit('second')])],
        effects: shared.effects,
      },
    ],
  } as CombatPlan);
  const summaryReport = settle(summary);
  const stepsReport = settle(stepsOnRound);
  assert.equal(expectedOf(summary, 'round-1::first'), EXPECTED);
  assert.equal(expectedOf(stepsOnRound, 'round-1::first'), EXPECTED);
  assert.ok(expectedOf(summary, 'round-1::second') > EXPECTED);
  assert.equal(expectedOf(summary, 'round-1::second'), expectedOf(stepsOnRound, 'round-1::second'));
  near(summaryReport.totals.expected, stepsReport.totals.expected, 'summary/steps');
  assert.equal(summaryReport.rotation?.dpsReason, undefined);
  assert.equal(steps.plan?.mode, 'steps');
});

test('Daniya outro follows ordered events without seconds, upgrades on offset and expires when Qingxiao leaves', () => {
  const hitFor = (id: string): PlanHit => hit(id, { ownerId: 1413, element: 5, damageType: 4 });
  const eventStep = (id: string, events: object[], hits: PlanHit[] = []): PlanStep => ({
    id,
    kind: 'event',
    hits,
    state: { events } as unknown as PlanStep['state'],
  });
  const qingxiaoTemplate = templates.get(1413);
  const daniyaTemplate = templates.get(1211);
  const moningTemplate = templates.get(1209);
  assert.ok(qingxiaoTemplate && daniyaTemplate && moningTemplate);
  if (!qingxiaoTemplate || !daniyaTemplate || !moningTemplate) return;
  const qingxiao = templateCharacter(qingxiaoTemplate);
  const daniya = templateCharacter(daniyaTemplate);
  const moning = templateCharacter(moningTemplate);
  const plan = {
    id: 'ideal-outro',
    schema: COMBAT_PLAN_SCHEMA,
    version: COMBAT_PLAN_VERSION,
    mode: 'steps',
    team: [
      { id: 'qingxiao', characterId: 1413 },
      { id: 'daniya', characterId: 1211 },
      { id: 'moning', characterId: 1209 },
    ],
    stageConditions: [],
    assumptions: [],
    timing: {},
    templates: [],
    rounds: [
      {
        id: 'round-1',
        role: 'opener',
        steps: [
          eventStep('outro', [
            { kind: 'mode-change', characterId: 1211, mode: '共鸣模态·集谐' },
            { kind: 'cast', characterId: 1211, trigger: 'daniya:outro' },
          ]),
          eventStep('enter-qingxiao', [{ kind: 'switch', characterId: 1413 }], [hitFor('base-15')]),
          eventStep('offset-hit', [], [hitFor('offset-hit')]),
          eventStep('apply-offset', [{ kind: 'apply', characterId: 1413, effect: '集谐·偏移' }]),
          eventStep('enhanced-hit', [], [hitFor('enhanced-40')]),
          eventStep('daniya-mode-change', [{ kind: 'mode-change', characterId: 1211, mode: '共鸣模态·衍射' }]),
          eventStep('after-mode-change', [], [hitFor('after-mode-change')]),
          eventStep('return-to-harmony', [{ kind: 'mode-change', characterId: 1211, mode: '共鸣模态·集谐' }]),
          eventStep('outro-retrigger', [{ kind: 'cast', characterId: 1211, trigger: 'daniya:outro' }]),
          eventStep('reenter-qingxiao', [{ kind: 'switch', characterId: 1413 }]),
          eventStep('after-retrigger', [], [hitFor('after-retrigger')]),
        ],
      },
      {
        id: 'round-2',
        role: 'cycle',
        steps: [
          eventStep('leave-qingxiao', [{ kind: 'switch', characterId: 1209 }]),
          eventStep('moning-hit', [], [hit('moning-hit', { ownerId: 1209, element: 2 })]),
          eventStep('return-qingxiao', [{ kind: 'switch', characterId: 1413 }], [hitFor('return-unbuffed')]),
        ],
      },
    ],
    effects: [],
  } satisfies CombatPlan;
  const created = createSnapshot({ ...draft({ characters: [qingxiao, daniya, moning] }), plan });
  assert.equal(created.ok, true, created.ok ? '' : created.issues.map(item => item.detail).join('; '));
  if (!created.ok) return;
  const definition = MECHANISM_CATALOG.find(item => item.id === 'daniya.outro.all-damage');
  assert.ok(definition);
  if (!definition) return;
  const instanceOf = (snapshot: CombatSnapshot): MechanismInstance => {
    const instance = snapshot.mechanisms?.instances[0];
    if (!instance) throw new Error('missing Daniya mechanism instance');
    return instance;
  };
  const definitionOf = (snapshot: CombatSnapshot): MechanismDefinition => {
    const stored = snapshot.mechanisms?.definitions[0];
    if (!stored) throw new Error('missing Daniya mechanism definition');
    return stored;
  };
  created.snapshot.mechanisms = {
    schema: 'dsh-wuwa-combat-mechanisms',
    version: 1,
    definitions: [definition],
    instances: [
      {
        id: 'daniya-outro',
        definitionId: definition.id,
        definitionVersion: definition.version,
        characterId: 1211,
        targetCharacterIds: [1413],
        parameters: { enhanced: 0 },
        verification: 'verified',
        enabled: true,
        coverageMode: 'ideal-flow',
        source: definition.source,
        assumptions: [],
      },
    ],
  };

  const baseSnapshot = structuredClone(created.snapshot);
  instanceOf(baseSnapshot).enabled = false;
  const base = settle(baseSnapshot);
  const report = settle(created.snapshot);
  const ratio = (id: string, result = report) => {
    const before = base.entries.find(
      item => item.entryId === `round-${id === 'moning-hit' || id === 'return-unbuffed' ? '2' : '1'}::${id}`,
    )?.perHit?.expected;
    const after = result.entries.find(
      item => item.entryId === `${id === 'moning-hit' || id === 'return-unbuffed' ? 'round-2' : 'round-1'}::${id}`,
    )?.perHit?.expected;
    return (after ?? 0) / (before ?? 1);
  };
  assert.ok(Math.abs(ratio('base-15') - 1.15) < 0.01, String(ratio('base-15')));
  assert.ok(Math.abs(ratio('enhanced-40') - 1.4) < 0.01, String(ratio('enhanced-40')));
  assert.ok(Math.abs(ratio('after-mode-change') - 1) < 1e-9, String(ratio('after-mode-change')));
  assert.ok(Math.abs(ratio('after-retrigger') - 1.15) < 0.01, String(ratio('after-retrigger')));
  assert.ok(Math.abs(ratio('return-unbuffed') - 1) < 1e-9, String(ratio('return-unbuffed')));
  assert.ok(Math.abs(ratio('moning-hit') - 1) < 1e-9, String(ratio('moning-hit')));
  assert.equal(
    report.issues.some(item => item.code === 'mechanism-target'),
    false,
  );
  assert.ok(report.issues.some(item => item.detail.includes('计入 4 个范围内条目')));

  const selected = structuredClone(created.snapshot);
  instanceOf(selected).selectedEntryIds = ['round-1::base-15'];
  const selectedReport = settle(selected);
  assert.ok(Math.abs(ratio('base-15', selectedReport) - 1.15) < 0.01);
  assert.ok(Math.abs(ratio('enhanced-40', selectedReport) - 1) < 1e-9);

  const noSelectedEntries = structuredClone(created.snapshot);
  instanceOf(noSelectedEntries).selectedEntryIds = [];
  const noSelectedEntriesReport = settle(noSelectedEntries);
  assert.ok(Math.abs(ratio('base-15', noSelectedEntriesReport) - 1) < 1e-9);

  const trialSelectionReport = settle(created.snapshot, {
    overrides: new Map([['daniya-outro', { selectedEntryIds: ['round-1::enhanced-40'] }]]),
  });
  assert.ok(Math.abs(ratio('base-15', trialSelectionReport) - 1) < 1e-9);
  assert.ok(Math.abs(ratio('enhanced-40', trialSelectionReport) - 1.4) < 0.01);

  const emptyIntersection = structuredClone(created.snapshot);
  instanceOf(emptyIntersection).selectedEntryIds = ['round-1::base-15'];
  const firstRound = emptyIntersection.plan?.rounds[0];
  if (!firstRound) throw new Error('missing first round');
  firstRound.mechanismOverrides = [{ instanceId: 'daniya-outro', hitIds: ['enhanced-40'] }];
  const emptyIntersectionReport = settle(emptyIntersection);
  assert.ok(Math.abs(ratio('base-15', emptyIntersectionReport) - 1) < 1e-9);
  assert.ok(Math.abs(ratio('enhanced-40', emptyIntersectionReport) - 1) < 1e-9);
  assert.equal(
    emptyIntersectionReport.issues.some(item => item.detail.includes('计入 1 个')),
    false,
  );

  const disabled = structuredClone(created.snapshot);
  instanceOf(disabled).enabled = false;
  assert.ok(Math.abs(ratio('base-15', settle(disabled)) - 1) < 1e-9);

  const wrongTarget = structuredClone(created.snapshot);
  instanceOf(wrongTarget).targetCharacterIds = [1209];
  const wrongTargetReport = settle(wrongTarget);
  assert.ok(Math.abs(ratio('base-15', wrongTargetReport) - 1) < 1e-9);
  assert.equal(
    wrongTargetReport.issues.some(item => item.code === 'mechanism-target'),
    false,
  );

  const missingPrerequisite = structuredClone(created.snapshot);
  definitionOf(missingPrerequisite).requiresConditions = ['daniya:outro', 'daniya:mode-ready'];
  const prerequisiteReport = settle(missingPrerequisite);
  assert.ok(Math.abs(ratio('base-15', prerequisiteReport) - 1) < 1e-9);
  assert.ok(prerequisiteReport.issues.some(item => item.detail.includes('缺少前提状态 daniya:mode-ready')));
  assert.equal(
    prerequisiteReport.issues.some(
      item => item.path === 'mechanisms.instances.daniya-outro.events' && /计入 \d+ 个/.test(item.detail),
    ),
    false,
  );
  const prerequisiteTimeline = evaluateMechanismTimeline(
    plan,
    missingPrerequisite.mechanisms,
    missingPrerequisite.entries,
    missingPrerequisite.conditions,
    missingPrerequisite.characters,
  );
  assert.deepEqual(prerequisiteTimeline.entries.find(item => item.instanceId === 'daniya-outro')?.coveredEntryIds, []);
  assert.equal(
    prerequisiteTimeline.issues.some(item => /计入 \d+ 个/.test(item.detail)),
    false,
  );

  const missingEquipment = structuredClone(created.snapshot);
  definitionOf(missingEquipment).equipment = { kind: 'weapon', id: 999999 };
  const equipmentReport = settle(missingEquipment);
  assert.ok(Math.abs(ratio('base-15', equipmentReport) - 1) < 1e-9);
  assert.ok(
    equipmentReport.issues.some(
      item => item.path === 'mechanisms.instances.daniya-outro.events' && item.detail.includes('装备条件'),
    ),
  );
  const equipmentTimeline = evaluateMechanismTimeline(
    plan,
    missingEquipment.mechanisms,
    missingEquipment.entries,
    missingEquipment.conditions,
    missingEquipment.characters,
  );
  assert.deepEqual(equipmentTimeline.entries.find(item => item.instanceId === 'daniya-outro')?.coveredEntryIds, []);
  assert.equal(
    equipmentTimeline.issues.some(item => /计入 \d+ 个/.test(item.detail)),
    false,
  );

  const wrongOwner = structuredClone(created.snapshot);
  const wrongOwnerRound = wrongOwner.plan?.rounds[0];
  if (!wrongOwnerRound) throw new Error('missing wrong-owner round');
  const wrongOwnerSteps = wrongOwnerRound.steps ?? [];
  const wrongOwnerStep = wrongOwnerSteps.find(item => item.id === 'outro');
  if (!wrongOwnerStep) throw new Error('missing Daniya outro step');
  const wrongOwnerEvent = wrongOwnerStep?.state?.events?.find(item => item.kind === 'cast');
  if (wrongOwnerEvent?.kind !== 'cast') throw new Error('missing Daniya outro event');
  wrongOwnerEvent.characterId = 1413;
  const wrongOwnerEnterStep = wrongOwnerSteps[1];
  if (!wrongOwnerEnterStep) throw new Error('missing Qingxiao switch step');
  wrongOwnerRound.steps = [wrongOwnerStep, wrongOwnerEnterStep];
  const wrongOwnerReport = settle(wrongOwner);
  assert.ok(Math.abs(ratio('base-15', wrongOwnerReport) - 1) < 1e-9);
  assert.equal(
    wrongOwnerReport.issues.some(
      item => item.path === 'mechanisms.instances.daniya-outro.events' && /计入 \d+ 个/.test(item.detail),
    ),
    false,
  );

  const wrongMode = structuredClone(created.snapshot);
  const wrongModeRound = wrongMode.plan?.rounds[0];
  if (!wrongModeRound) throw new Error('missing wrong-mode round');
  const wrongModeSteps = wrongModeRound.steps ?? [];
  const wrongModeStep = wrongModeSteps.find(item => item.id === 'outro');
  if (!wrongModeStep?.state) throw new Error('missing Daniya outro state');
  wrongModeStep.state.events = [
    { kind: 'mode-change', characterId: 1211, mode: '共鸣模态·衍射' },
    { kind: 'cast', characterId: 1211, trigger: 'daniya:outro' },
  ];
  const wrongModeEnterStep = wrongModeSteps[1];
  if (!wrongModeEnterStep) throw new Error('missing Qingxiao switch step');
  wrongModeRound.steps = [wrongModeStep, wrongModeEnterStep];
  const wrongModeReport = settle(wrongMode);
  assert.ok(Math.abs(ratio('base-15', wrongModeReport) - 1) < 1e-9);
  assert.ok(wrongModeReport.issues.some(item => item.detail.includes('要求 共鸣模态·集谐')));

  assert.equal(
    wrongModeReport.issues.some(
      item => item.path === 'mechanisms.instances.daniya-outro.events' && /计入 \d+ 个/.test(item.detail),
    ),
    false,
  );

  const selfTransfer = structuredClone(created.snapshot);
  delete instanceOf(selfTransfer).targetCharacterIds;
  const firstSteps = selfTransfer.plan?.rounds[0]?.steps;
  if (!firstSteps?.[1]?.state || !firstSteps[1].hits[0]) throw new Error('missing next character step');
  firstSteps[1].state.events = [{ kind: 'switch', characterId: 1211 }];
  firstSteps[1].hits[0].ownerId = 1211;
  const selfEntry = settle(selfTransfer).entries.find(entry => entry.entryId === 'round-1::base-15');
  assert.ok(selfEntry);
  assert.equal(
    selfEntry.effects.some(effect => effect.applied && effect.rule?.definitionId === definition.id),
    false,
  );
  const candidate = structuredClone(created.snapshot);
  definitionOf(candidate).verification = 'candidate';
  instanceOf(candidate).verification = 'candidate';
  const candidateReport = settle(candidate);
  assert.ok(Math.abs(ratio('base-15', candidateReport) - 1) < 1e-9);

  const timeline = evaluateMechanismTimeline(
    plan,
    created.snapshot.mechanisms,
    created.snapshot.entries,
    created.snapshot.conditions,
    created.snapshot.characters,
  );
  const timelineEntry = timeline.entries.find(item => item.definitionId === definition.id);
  assert.ok(timelineEntry);
  assert.deepEqual(timelineEntry?.coveredEntryIds, [
    'round-1::base-15',
    'round-1::offset-hit',
    'round-1::enhanced-40',
    'round-1::after-retrigger',
  ]);
  assert.equal(timelineEntry?.windows[0]?.startSeconds, undefined);
  assert.ok(timeline.issues.some(item => item.detail.includes('计入 4 个范围内条目')));

  const compareSnapshot = structuredClone(created.snapshot);
  definitionOf(compareSnapshot).requiresConditions = ['daniya:outro', 'daniya:mode-ready'];
  compareSnapshot.conditions.push('daniya:mode-ready');
  const compareReport = settle(compareSnapshot);
  const compared = compareSettlements(
    { snapshot: baseSnapshot, report: base },
    { snapshot: compareSnapshot, report: compareReport },
    'saved',
  );
  assert.ok(
    compared.checks.coverage.changes.some(
      detail => detail.includes('timeline:daniya-outro:daniya:outro:') && detail.includes('round-1::enter-qingxiao'),
    ),
    compared.checks.coverage.changes.join('\n'),
  );

  const roundSelected = structuredClone(created.snapshot);
  const selectedRound = roundSelected.plan?.rounds[0];
  if (!selectedRound || !roundSelected.plan || !roundSelected.mechanisms)
    throw new Error('missing round selection data');
  selectedRound.mechanismOverrides = [{ instanceId: 'daniya-outro', hitIds: ['enhanced-40'] }];
  const selectedTimeline = evaluateMechanismTimeline(
    roundSelected.plan,
    roundSelected.mechanisms,
    roundSelected.entries,
    roundSelected.conditions,
    roundSelected.characters,
  );
  assert.deepEqual(selectedTimeline.entries.find(item => item.definitionId === definition.id)?.coveredEntryIds, [
    'round-1::enhanced-40',
  ]);
  assert.ok(selectedTimeline.issues.some(item => item.detail.includes('计入 1 个范围内条目')));

  const manuallyConfirmed = structuredClone(created.snapshot);
  const manualPlan = manuallyConfirmed.plan;
  if (!manualPlan) throw new Error('missing manual plan');
  const manualRound = manualPlan.rounds[0];
  if (!manualRound) throw new Error('missing manual round');
  manualPlan.rounds = [{ ...manualRound, steps: [step('manual-hit', [hitFor('manual-confirmed')])] }];
  instanceOf(manuallyConfirmed).targetCharacterIds = [1413];
  instanceOf(manuallyConfirmed).selectedEntryIds = ['round-1::manual-confirmed'];
  instanceOf(manuallyConfirmed).condition = {
    status: 'confirmed',
    basis: 'player',
    statement: '玩家确认本轮受益角色和命中覆盖',
  };
  const manualResult = withCombatPlan(manuallyConfirmed, manualPlan);
  assert.equal(manualResult.ok, true, manualResult.ok ? '' : manualResult.issues.map(item => item.detail).join('; '));
  if (!manualResult.ok) return;
  const manualSnapshot = manualResult.snapshot;
  const manualBaseline = structuredClone(manualSnapshot);
  instanceOf(manualBaseline).enabled = false;
  assert.ok(
    Math.abs(
      expectedOf(manualSnapshot, 'round-1::manual-confirmed') /
        expectedOf(manualBaseline, 'round-1::manual-confirmed') -
        1.15,
    ) < 0.01,
  );
  const manualTimeline = evaluateMechanismTimeline(
    manualSnapshot.plan as CombatPlan,
    manualSnapshot.mechanisms,
    manualSnapshot.entries,
    manualSnapshot.conditions,
    manualSnapshot.characters,
  );
  assert.deepEqual(manualTimeline.entries.find(item => item.instanceId === 'daniya-outro')?.coveredEntryIds, [
    'round-1::manual-confirmed',
  ]);
});

test('Zhezhi chain 3 stacks from repeated casts to its evidence-backed limit and resets at a round boundary', () => {
  const characterTemplate = templates.get(1105);
  assert.ok(characterTemplate);
  if (!characterTemplate) return;
  const zhezhi = templateCharacter(characterTemplate);
  zhezhi.chains = 3;
  const definition = MECHANISM_CATALOG.find(item => item.id === 'character.1105.chain3.atkPct');
  assert.ok(definition);
  if (!definition) return;
  const trigger = definition.timing?.trigger ?? definition.requiresConditions?.[0];
  assert.ok(trigger);
  if (!trigger) return;
  const castStep = (id: string, outputId: string): PlanStep => ({
    id,
    kind: 'event',
    hits: [hit(outputId, { ownerId: 1105 })],
    state: { events: [{ kind: 'cast', characterId: 1105, trigger }] },
  });
  const plan = {
    id: 'zhezhi-chain3-events',
    schema: COMBAT_PLAN_SCHEMA,
    version: COMBAT_PLAN_VERSION,
    mode: 'steps',
    team: [{ id: 'zhezhi', characterId: 1105 }],
    stageConditions: [],
    assumptions: [],
    timing: {},
    templates: [],
    rounds: [
      {
        id: 'round-1',
        role: 'opener',
        steps: [
          castStep('cast-1', 'stack-1'),
          castStep('cast-2', 'stack-2'),
          castStep('cast-3', 'stack-3'),
          castStep('cast-4', 'stack-cap'),
        ],
      },
      { id: 'round-2', role: 'cycle', steps: [step('without-refresh', [hit('round-reset', { ownerId: 1105 })])] },
    ],
    effects: [],
  } satisfies CombatPlan;
  const snapshot = planSnapshot(plan, [zhezhi]);
  snapshot.mechanisms = {
    schema: 'dsh-wuwa-combat-mechanisms',
    version: 1,
    definitions: [definition],
    instances: [
      {
        id: 'zhezhi-chain3',
        definitionId: definition.id,
        definitionVersion: definition.version,
        characterId: 1105,
        parameters: { stacks: 0 },
        verification: 'verified',
        enabled: true,
        coverageMode: 'ideal-flow',
        source: definition.source,
        assumptions: [],
      },
    ],
  };
  const report = settle(snapshot);
  const boost = (entryId: string) =>
    report.entries
      .find(entry => entry.entryId === entryId)
      ?.effects.find(effect => effect.rule?.definitionId === definition.id && effect.applied)?.value;
  assert.deepEqual(
    ['stack-1', 'stack-2', 'stack-3', 'stack-cap'].map(id => boost(`round-1::${id}`)),
    [15, 30, 45, 45],
  );
  assert.equal(boost('round-2::round-reset'), undefined);

  const insufficientChain = structuredClone(snapshot);
  const underchained = insufficientChain.characters.find(item => item.id === 1105);
  if (!underchained) throw new Error('missing Zhezhi character');
  underchained.chains = 2;
  const rejectedReport = settle(insufficientChain);
  assert.equal(
    rejectedReport.entries
      .find(entry => entry.entryId === 'round-1::stack-1')
      ?.effects.some(effect => effect.rule?.definitionId === definition.id && effect.applied),
    false,
  );
  assert.ok(
    rejectedReport.issues.some(
      item => item.path === 'mechanisms.instances.zhezhi-chain3.events' && item.detail.includes('需要共鸣链 3'),
    ),
  );
  assert.equal(
    rejectedReport.issues.some(
      item => item.path === 'mechanisms.instances.zhezhi-chain3.events' && /计入 \d+ 个/.test(item.detail),
    ),
    false,
  );
  const rejectedTimeline = evaluateMechanismTimeline(
    plan,
    insufficientChain.mechanisms,
    insufficientChain.entries,
    insufficientChain.conditions,
    insufficientChain.characters,
  );
  assert.deepEqual(rejectedTimeline.entries.find(item => item.instanceId === 'zhezhi-chain3')?.coveredEntryIds, []);
  assert.equal(
    rejectedTimeline.issues.some(item => /计入 \d+ 个/.test(item.detail)),
    false,
  );
});

test('Lingyang chain 6 consumes its next eligible basic attack once', () => {
  const characterTemplate = templates.get(1104);
  assert.ok(characterTemplate);
  if (!characterTemplate) return;
  const lingyang = templateCharacter(characterTemplate);
  lingyang.chains = 6;
  const definition = MECHANISM_CATALOG.find(item => item.id === 'character.1104.chain6.basic');
  assert.ok(definition);
  if (!definition) return;
  const trigger = definition.timing?.trigger ?? definition.requiresConditions?.[0];
  assert.ok(trigger);
  if (!trigger) return;
  const plan = {
    id: 'lingyang-chain6-events',
    schema: COMBAT_PLAN_SCHEMA,
    version: COMBAT_PLAN_VERSION,
    mode: 'steps',
    team: [{ id: 'lingyang', characterId: 1104 }],
    stageConditions: [],
    assumptions: [],
    timing: {},
    templates: [],
    rounds: [
      {
        id: 'round-1',
        role: 'opener',
        steps: [
          {
            id: 'cast',
            kind: 'event',
            hits: [hit('resonance', { ownerId: 1104 })],
            state: {
              events: [
                { kind: 'mode-change', characterId: 1104, mode: '行狮' },
                { kind: 'cast', characterId: 1104, trigger },
              ],
            },
          },
          step('not-basic', [hit('skill-after-cast', { ownerId: 1104 })]),
          step('first-basic', [hit('first-basic', { ownerId: 1104, damageType: 0, skill: { type: '普攻' } })]),
          step('second-basic', [hit('second-basic', { ownerId: 1104, damageType: 0, skill: { type: '普攻' } })]),
        ],
      },
    ],
    effects: [],
  } satisfies CombatPlan;
  const snapshot = planSnapshot(plan, [lingyang]);
  snapshot.mechanisms = {
    schema: 'dsh-wuwa-combat-mechanisms',
    version: 1,
    definitions: [definition],
    instances: [
      {
        id: 'lingyang-chain6',
        definitionId: definition.id,
        definitionVersion: definition.version,
        characterId: 1104,
        parameters: {},
        verification: 'verified',
        enabled: true,
        coverageMode: 'ideal-flow',
        source: definition.source,
        assumptions: [],
      },
    ],
  };
  const report = settle(snapshot);
  const amplified = (entryId: string) =>
    report.entries
      .find(entry => entry.entryId === entryId)
      ?.effects.some(effect => effect.rule?.definitionId === definition.id && effect.applied) ?? false;
  assert.equal(amplified('round-1::resonance'), false);
  assert.equal(amplified('round-1::skill-after-cast'), false);
  assert.equal(amplified('round-1::first-basic'), true);
  assert.equal(amplified('round-1::second-basic'), false);

  const noMode = structuredClone(snapshot);
  noMode.plan?.rounds[0]?.steps?.[0]?.state?.events?.shift();
  const result = settle(noMode);
  assert.equal(
    result.entries.some(item =>
      item.effects.some(effect => effect.applied && effect.rule?.definitionId === definition.id),
    ),
    false,
  );
  assert.ok(result.issues.some(item => item.detail.includes('行狮')));
});

test('one step can give different hits different buffs, including a character and damage-type filter', () => {
  const plan = planSnapshot({
    id: 'filters',
    schema: COMBAT_PLAN_SCHEMA,
    version: COMBAT_PLAN_VERSION,
    mode: 'steps',
    team: [
      { id: 'slot-1', characterId: 1001 },
      { id: 'slot-2', characterId: 1002 },
    ],
    stageConditions: [],
    assumptions: [],
    timing: { windowSeconds: 30, windowSource: 'stated' },
    templates: [
      {
        id: 'cycle',
        steps: [
          step('opening', [hit('skill'), hit('basic', { damageType: 0, skill: { type: '普攻', name: 'basic' } })]),
          step('ally', [hit('ally', { ownerId: 1002 })]),
          step('later', [hit('later')]),
        ],
        effects: [
          {
            id: 'early-skill',
            kind: 'damageBonus',
            value: 40,
            unit: 'percent',
            scope: { kind: 'step-interval', fromStepId: 'opening', toStepId: 'ally' },
            characterIds: [1001],
            damageTypes: ['skill'],
            source: { kind: 'manual', note: 'plan test' },
          },
        ],
      },
    ],
    rounds: [
      {
        id: 'round-1',
        role: 'cycle',
        templateId: 'cycle',
        durationSeconds: 30,
        durationSource: 'stated',
      },
    ],
    effects: [],
  });
  const report = settle(plan);
  const zone = (id: string) => report.entries.find(item => item.entryId === id)?.zones?.damageBonus;
  assert.equal(zone('round-1::skill'), 2.1);
  assert.equal(zone('round-1::basic'), 1.7);
  assert.equal(zone('round-1::ally'), 1.7);
  assert.equal(zone('round-1::later'), 1.7);
});

test('a 120-second four-round preset isolates a round edit from the other round and the template', () => {
  const cycleHit = hit('cycle');
  const template = { id: 'cycle', label: '循环', steps: [step('cast', [cycleHit], { kind: 'combo' })] };
  const opener = [step('enter', [hit('enter')], { kind: 'combo' }), step('mark', [], { kind: 'note', note: '入场' })];
  const plan = standardFourRoundPlan({
    team: [{ id: 'slot-1', characterId: 1001 }],
    opener,
    cycle: template,
    finisher: [step('end', [hit('end')])],
    assumptions: [{ id: 'manual-time', text: '窗口和每轮时长都由玩家给定' }],
  });
  const snapshot = planSnapshot(plan, [exampleCharacter()]);
  const before = settle(snapshot);
  assert.equal(before.rotation?.windowSeconds, 120);
  assert.equal(before.turns.length, 4);
  for (const id of ['round-1::enter', 'round-2::cycle', 'round-3::cycle', 'round-4::end']) {
    assert.equal(expectedOf(snapshot, id), EXPECTED);
  }
  near(before.rotation?.dps ?? Number.NaN, (EXPECTED * 4) / 120, 'global dps');
  near(before.rotation?.rounds[1]?.dps ?? Number.NaN, EXPECTED / 30, 'round dps');
  assert.equal(before.rotation?.steps.find(item => item.templateStepId === 'mark')?.entryIds.length, 0);
  assert.equal(before.reconciliation.matches, true);

  const round3 = structuredClone(snapshot.plan?.rounds[2]);
  if (!round3) throw new Error('missing round 3');
  round3.overrides = [{ stepId: 'cast', hits: [hit('cycle', { multiplier: { kind: 'manual', percent: 50 } })] }];
  const edited = withCombatPlan(snapshot, replacePlanRound(snapshot.plan as CombatPlan, 'round-3', round3));
  assert.equal(edited.ok, true, edited.ok ? '' : edited.issues.map(item => item.detail).join('; '));
  if (!edited.ok || !edited.snapshot.plan) throw new Error('edit failed');
  assert.deepEqual(snapshot.plan?.templates, plan.templates);
  assert.deepEqual(edited.snapshot.plan.templates, plan.templates);
  assert.equal(expectedOf(edited.snapshot, 'round-2::cycle'), EXPECTED);
  assert.notEqual(expectedOf(edited.snapshot, 'round-3::cycle'), EXPECTED);
  assert.equal(edited.snapshot.plan.templates[0]?.steps[0]?.hits[0]?.multiplier.kind, 'manual');

  const text = serializeSnapshot(edited.snapshot);
  const restored = deserializeSnapshot(text);
  assert.equal(restored.ok, true, restored.ok ? '' : restored.issues.map(item => item.detail).join('; '));
  if (!restored.ok) throw new Error('offline snapshot rejected');
  const offline = settle(restored.snapshot);
  const online = settle(edited.snapshot);
  assert.equal(offline.entries.find(item => item.entryId === 'round-2::cycle')?.total?.expected, EXPECTED);
  near(offline.totals.expected, online.totals.expected, 'offline');
  assert.equal(offline.rotation?.dps, online.rotation?.dps);
});

test('17.2 capped detail preserves character totals, crit inputs and a zero baseline', () => {
  const plan = standardFourRoundPlan({
    team: [{ id: 'slot-1', characterId: 1001 }],
    opener: [step('open', [hit('open')])],
    cycle: {
      id: 'cycle',
      steps: [
        step(
          'cast',
          Array.from({ length: 12 }, (_, i) => hit(`hit-${i}`)),
        ),
      ],
    },
    finisher: [step('end', [hit('end')])],
  });
  const snapshot = planSnapshot(plan, [exampleCharacter()]);
  const baseline = structuredClone(snapshot);
  baseline.characters[0].build.stats.critRate = 0;
  const alternative = structuredClone(snapshot);
  alternative.characters[0].build.stats.critRate = 100;
  const gain = compareSettlements(
    { snapshot: baseline, report: settle(baseline) },
    { snapshot: alternative, report: settle(alternative) },
    'saved',
  ).gain;
  assert.ok(gain);
  assert.equal(gain.entriesTruncated, 2);
  assert.equal(gain.coverage.baseline.omitted, 2);
  assert.notEqual(gain.coverage.alternative, 'same-as-baseline');
  assert.deepEqual(gain.entries[0].changes, [{ field: 'crit-rate', before: 0, after: 100 }]);
  near(gain.characters[0].expected, 26 * gain.entries[0].delta, 'all hits counted');
  const empty = structuredClone(plan);
  for (const step of [...empty.templates[0].steps, ...empty.rounds.flatMap(r => r.steps ?? [])]) {
    for (const row of step.hits) row.multiplier = { kind: 'manual', percent: 0 };
  }
  const zero = planSnapshot(empty, [exampleCharacter()]);
  const fromZero = compareSettlements(
    { snapshot: zero, report: settle(zero) },
    { snapshot, report: settle(snapshot) },
    'saved',
  ).gain;
  assert.ok(fromZero);
  assert.equal(fromZero.percent, null);
  assert.equal(fromZero.forward.percent, null);
  assert.equal(fromZero.reverse.percent, -100);
  assert.equal(fromZero.characters[0].percent, null);
});

test('17.2 window attribution excludes overflow and accounts for removed entries in both directions', () => {
  const plan = standardFourRoundPlan({
    team: [{ id: 'slot-1', characterId: 1001 }],
    opener: [step('enter', [hit('enter')])],
    cycle: { id: 'cycle', steps: [step('cast', [hit('cycle')])] },
    finisher: [step('end', [hit('end')])],
  });
  plan.timing = { windowSeconds: 60, windowSource: 'stated' };
  function side() {
    const snapshot = planSnapshot(structuredClone(plan), [exampleCharacter()]);
    return { snapshot, report: settle(snapshot) };
  }
  const before = side();
  plan.templates[0].steps[0].hits.push(hit('extra'));
  const after = side();
  const added = compareSettlements(before, after, 'saved');
  assert.equal(added.conclusion, 'same-window-gain');
  assert.ok(added.gain);
  near(added.gain.expected, 2 * EXPECTED, 'full rotation');
  near(added.gain.windowExpected ?? NaN, EXPECTED, 'window');
  near(added.gain.characters[0].expected, EXPECTED, 'owner');
  near(added.gain.percent ?? NaN, 50, 'window percent');
  const removed = compareSettlements(after, before, 'saved').gain;
  assert.ok(removed);
  assert.deepEqual(
    removed.entries.map(e => [e.kind, e.turnId]),
    [['removed', 'round-2']],
  );
  near(removed.entries[0].delta, -EXPECTED, 'removed hit');
  assert.deepEqual(removed.forward, added.gain.reverse);
  near(removed.forward.percent ?? NaN, -100 / 3, 'reverse uses the larger window as denominator');
  assert.equal(removed.coverage.baseline.entries.length, 3);
  assert.ok(removed.coverage.alternative !== 'same-as-baseline');
  assert.equal(removed.coverage.alternative.entries.length, 2);
  near(
    removed.rounds.reduce((sum, r) => sum + r.expected, 0),
    -EXPECTED,
    'rounds',
  );
});

test('window exact end, overflow, an unresolved boundary, and an unknown duration do not invent DPS', () => {
  const template = { id: 'cycle', steps: [step('cast', [hit('cycle')])] };
  const base = standardFourRoundPlan({
    team: [{ id: 'slot-1', characterId: 1001 }],
    opener: [step('enter', [hit('enter')])],
    cycle: template,
    finisher: [step('end', [hit('end')])],
  });
  const exact = settle(planSnapshot(base, [exampleCharacter()]));
  near(exact.rotation?.included?.expected ?? Number.NaN, EXPECTED * 4, 'exact included');
  near(exact.rotation?.dps ?? Number.NaN, (EXPECTED * 4) / 120, 'exact dps');
  assert.equal(exact.rotation?.excluded.expected, 0);

  const overflow = structuredClone(base);
  overflow.timing = { windowSeconds: 60, windowSource: 'stated' };
  const cut = settle(planSnapshot(overflow, [exampleCharacter()]));
  near(cut.rotation?.included?.expected ?? Number.NaN, EXPECTED * 2, 'cut included');
  near(cut.rotation?.excluded.expected ?? Number.NaN, EXPECTED * 2, 'cut excluded');
  near(cut.rotation?.dps ?? Number.NaN, (EXPECTED * 2) / 60, 'cut dps');
  near(cut.totals.expected, EXPECTED * 4, 'cut total still has the whole rotation');
  for (const round of cut.rotation?.rounds ?? []) near(round.dps ?? Number.NaN, EXPECTED / 30, `${round.id} dps`);

  const boundary = structuredClone(base);
  boundary.timing = { windowSeconds: 100, windowSource: 'measured' };
  const open = settle(planSnapshot(boundary, [exampleCharacter()]));
  assert.equal(open.rotation?.dps, null);
  assert.equal(open.rotation?.dpsReason, 'window-boundary');
  assert.ok(open.issues.some(item => item.code === 'plan-window' && item.detail.includes('收尾')));
  near(open.rotation?.unresolved.expected ?? Number.NaN, EXPECTED, 'boundary damage');
  near(open.rotation?.rounds.find(round => round.id === 'round-4')?.dps ?? Number.NaN, EXPECTED / 30, 'straddle round');

  const closed = structuredClone(boundary);
  const finisher = closed.rounds[3];
  if (!finisher) throw new Error('missing finisher');
  finisher.steps = [step('keep', [hit('keep')], { inWindow: true }), step('drop', [hit('drop')], { inWindow: false })];
  const decided = settle(planSnapshot(closed, [exampleCharacter()]));
  assert.equal(decided.rotation?.dpsReason, undefined);
  assert.equal(
    decided.issues.some(item => item.code === 'plan-window'),
    false,
  );
  near(decided.rotation?.included?.expected ?? Number.NaN, EXPECTED * 4, 'three full rounds plus the kept hit');
  near(decided.rotation?.excluded.expected ?? Number.NaN, EXPECTED, 'dropped finisher hit');
  assert.notEqual(decided.rotation?.dps, null);

  const untimed = structuredClone(base);
  untimed.timing = {};
  const unknown = settle(planSnapshot(untimed, [exampleCharacter()]));
  assert.equal(unknown.rotation?.dps, null);
  assert.equal(unknown.rotation?.included, null);
  assert.equal(unknown.rotation?.dpsReason, 'duration-unknown');
  near(unknown.rotation?.damage.expected ?? Number.NaN, EXPECTED * 4, 'damage without a window');
  assert.ok(unknown.issues.some(item => item.code === 'plan-duration'));
  for (const round of unknown.rotation?.rounds ?? []) {
    near(round.dps ?? Number.NaN, EXPECTED / 30, `${round.id} keeps its own duration`);
  }
});

test('background damage stays on the trigger step and is counted only in its settlement round', () => {
  const template = { id: 'cycle', steps: [step('cast', [hit('cycle')])] };
  const plan = standardFourRoundPlan({
    team: [{ id: 'slot-1', characterId: 1001 }],
    opener: [step('enter', [hit('enter')])],
    cycle: template,
    finisher: [step('end', [hit('end')])],
  });
  const round2 = plan.rounds[1];
  if (!round2) throw new Error('missing round 2');
  round2.extraSteps = [
    step('echo', [hit('echo', { formula: 'triggered', settleRoundId: 'round-4', triggeredBy: { hitId: 'cycle' } })], {
      kind: 'event',
    }),
  ];
  const snapshot = planSnapshot(plan, [exampleCharacter()]);
  const report = settle(snapshot);
  const echo = report.entries.filter(item => item.entryId === 'round-2::echo');
  assert.equal(echo.length, 1);
  assert.equal(echo[0]?.turnId, 'round-4');
  assert.equal(echo[0]?.total?.expected, EXPECTED);
  const authored = report.rotation?.steps.find(item => item.id === 'round-2::echo');
  const cast = report.rotation?.steps.find(item => item.id === 'round-2::cast');
  assert.equal(echo[0]?.triggeredBy?.entryId, 'round-2::cycle');
  assert.deepEqual(authored?.backgroundEntryIds, ['round-2::echo']);
  assert.deepEqual(authored?.settledEntryIds, []);
  assert.deepEqual(cast?.settledEntryIds, ['round-2::cycle']);
  assert.deepEqual(cast?.triggeredEntryIds, ['round-2::echo']);
  near(cast?.triggered.expected ?? Number.NaN, EXPECTED, 'trigger step subtotal');
  near(report.turns.find(turn => turn.key === 'round-2')?.summary.expected ?? Number.NaN, EXPECTED, 'round 2');
  near(report.turns.find(turn => turn.key === 'round-4')?.summary.expected ?? Number.NaN, EXPECTED * 2, 'round 4');
  assert.equal(report.reconciliation.matches, true);
  assert.equal(report.rotation?.hits.filter(item => item.background).length, 1);
});

test('round mechanism overrides stay on that round and missing plan references are rejected', () => {
  const definition: MechanismDefinition = {
    id: 'test.skill-bonus',
    version: '1.0.0',
    name: '技能加深',
    aliases: ['技能加成'],
    kind: 'inherent-skill',
    characterIds: [1001],
    characterNames: ['synthetic-1001'],
    scope: { skillTypes: ['共鸣技能'] },
    parameters: [
      {
        id: 'stacks',
        name: '层数',
        aliases: ['层'],
        unit: 'count',
        min: 0,
        max: 10,
        integer: true,
        default: 1,
        source: 'player',
        description: '每层 10% 伤害加成',
      },
    ],
    operations: [
      {
        id: 'bonus',
        kind: 'damageEffect',
        effectKind: 'damageBonus',
        amount: { formula: 'perStack', perStack: 10, parameter: 'stacks' },
      },
    ],
    family: 'test.skill-bonus',
    source: { kind: 'manual', note: 'plan test' },
    evidence: { quote: '测试用每层技能伤害加成。', refs: ['manual'], version: '3.8', lang: 'zh' },
    assumptions: [],
    verification: 'verified',
    review: { reviewer: 'test', reviewedAt: '2026-12-13T00:00:00.000Z' },
  };
  const instance: MechanismInstance = {
    id: 'skill-bonus',
    definitionId: definition.id,
    definitionVersion: definition.version,
    characterId: 1001,
    selectedEntryIds: ['cycle-a'],
    parameters: { stacks: 1 },
    verification: 'verified',
    enabled: true,
    source: { kind: 'manual', note: 'plan test' },
    assumptions: [],
  };
  const template = {
    id: 'cycle',
    steps: [step('cast', [hit('cycle-a'), hit('cycle-b')])],
  };
  const plan = standardFourRoundPlan({
    team: [{ id: 'slot-1', characterId: 1001 }],
    opener: [step('enter', [hit('enter')])],
    cycle: template,
    finisher: [step('end', [hit('end')])],
  });
  const round3 = plan.rounds[2];
  if (!round3) throw new Error('missing round 3');
  round3.mechanismOverrides = [{ instanceId: 'skill-bonus', parameters: { stacks: 4 }, hitIds: ['cycle-b'] }];
  const created = createSnapshot({
    ...draft({ characters: [exampleCharacter()] }),
    mechanisms: {
      schema: 'dsh-wuwa-combat-mechanisms',
      version: 1,
      definitions: [definition],
      instances: [instance],
    },
    plan,
  });
  assert.equal(created.ok, true, created.ok ? '' : created.issues.map(item => item.detail).join('; '));
  if (!created.ok) throw new Error('mechanism plan rejected');
  const report = settle(created.snapshot);
  const zone = (id: string) => report.entries.find(item => item.entryId === id)?.zones?.damageBonus;
  assert.equal(zone('round-2::cycle-a'), 1.8);
  assert.equal(zone('round-2::cycle-b'), 1.7);
  assert.equal(zone('round-3::cycle-a'), 1.7);
  assert.equal(zone('round-3::cycle-b'), 2.1);
  assert.equal(zone('round-1::enter'), 1.7);
  assert.deepEqual(created.snapshot.mechanisms?.instances[0]?.selectedEntryIds, ['cycle-a']);

  const missing = standardFourRoundPlan({
    team: [{ id: 'slot-1', characterId: 1001 }],
    opener: [step('enter', [hit('enter')])],
    cycle: template,
    finisher: [step('end', [hit('end')])],
  });
  const round2 = missing.rounds[1];
  const round4 = missing.rounds[3];
  if (!round2 || !round4) throw new Error('missing round');
  round2.templateId = 'missing-template';
  round4.effects = [
    {
      id: 'ghost',
      kind: 'damageBonus',
      value: 40,
      unit: 'percent',
      scope: { kind: 'hits', hitIds: ['missing-hit'] },
      source: { kind: 'manual', note: 'plan test' },
    },
  ];
  const broken = planSnapshot(missing, [exampleCharacter()]);
  const brokenReport = settle(broken);
  assert.ok(brokenReport.issues.some(item => item.code === 'unknown-reference' && item.path.includes('templateId')));
  assert.ok(brokenReport.issues.some(item => item.code === 'unknown-reference' && item.path.includes('hitIds')));
  assert.equal(
    brokenReport.entries.some(item => item.entryId === 'round-2::cycle-a'),
    false,
  );
  assert.equal(expectedOf(broken, 'round-1::enter'), EXPECTED);
  assert.equal(brokenReport.entries.find(item => item.entryId === 'round-3::cycle-a')?.zones?.damageBonus, 1.7);
});

test('a template and the same steps written independently on each round settle the same hits', () => {
  const sharedHit = (id: string) => hit(id);
  const bonus = {
    id: 'only-b',
    kind: 'damageBonus' as const,
    value: 40,
    unit: 'percent' as const,
    scope: { kind: 'hits' as const, hitIds: ['b'] },
    source: { kind: 'manual' as const, note: 'plan test' },
  };
  const cycle = {
    id: 'cycle',
    steps: [step('cast', [sharedHit('a'), sharedHit('b')])],
    effects: [bonus],
  };
  const templated = standardFourRoundPlan({
    team: [{ id: 'slot-1', characterId: 1001 }],
    opener: [step('enter', [hit('enter')])],
    cycle,
    finisher: [step('end', [hit('end')])],
  });
  const independent = structuredClone(templated);
  independent.templates = [];
  for (const round of independent.rounds) {
    if (round.templateId !== 'cycle') continue;
    round.steps = structuredClone(cycle.steps);
    round.effects = structuredClone(cycle.effects);
    delete round.templateId;
  }
  const fromTemplate = settle(planSnapshot(templated, [exampleCharacter()]));
  const fromRounds = settle(planSnapshot(independent, [exampleCharacter()]));
  near(fromTemplate.totals.expected, fromRounds.totals.expected, 'template/independent');
  for (const id of ['round-2::a', 'round-2::b', 'round-3::a', 'round-3::b']) {
    const left = fromTemplate.entries.find(item => item.entryId === id)?.total?.expected;
    const right = fromRounds.entries.find(item => item.entryId === id)?.total?.expected;
    assert.equal(left, right, id);
  }
  assert.equal(fromTemplate.entries.find(item => item.entryId === 'round-2::a')?.zones?.damageBonus, 1.7);
  assert.equal(fromTemplate.entries.find(item => item.entryId === 'round-2::b')?.zones?.damageBonus, 2.1);
});

test('background damage can take a mechanism override from the round that settles it', () => {
  const definition: MechanismDefinition = {
    id: 'test.skill-bonus',
    version: '1.0.0',
    name: '技能加深',
    aliases: [],
    kind: 'inherent-skill',
    characterIds: [1001],
    characterNames: ['synthetic-1001'],
    scope: { skillTypes: ['共鸣技能'] },
    parameters: [
      {
        id: 'stacks',
        name: '层数',
        unit: 'count',
        min: 0,
        max: 10,
        integer: true,
        default: 1,
        source: 'player',
        description: '每层 10% 伤害加成',
      },
    ],
    operations: [
      {
        id: 'bonus',
        kind: 'damageEffect',
        effectKind: 'damageBonus',
        amount: { formula: 'perStack', perStack: 10, parameter: 'stacks' },
      },
    ],
    family: 'test.skill-bonus',
    source: { kind: 'manual', note: 'plan test' },
    evidence: { quote: '测试用每层技能伤害加成。', refs: ['manual'], version: '3.8', lang: 'zh' },
    assumptions: [],
    verification: 'verified',
    review: { reviewer: 'test', reviewedAt: '2026-12-13T00:00:00.000Z' },
  };
  const instance: MechanismInstance = {
    id: 'skill-bonus',
    definitionId: definition.id,
    definitionVersion: definition.version,
    characterId: 1001,
    selectedEntryIds: ['echo'],
    parameters: { stacks: 1 },
    verification: 'verified',
    enabled: true,
    source: { kind: 'manual', note: 'plan test' },
    assumptions: [],
  };
  const plan = standardFourRoundPlan({
    team: [{ id: 'slot-1', characterId: 1001 }],
    opener: [step('enter', [hit('enter')])],
    cycle: { id: 'cycle', steps: [step('cast', [hit('cycle')])] },
    finisher: [step('end', [hit('end')])],
  });
  const round2 = plan.rounds[1];
  const round4 = plan.rounds[3];
  if (!round2 || !round4) throw new Error('missing round');
  round2.extraSteps = [
    step('echo', [hit('echo', { formula: 'triggered', settleRoundId: 'round-4', triggeredBy: { hitId: 'cycle' } })], {
      kind: 'event',
    }),
  ];
  round4.mechanismOverrides = [{ instanceId: 'skill-bonus', parameters: { stacks: 4 }, hitIds: ['echo'] }];
  const created = createSnapshot({
    ...draft({ characters: [exampleCharacter()] }),
    mechanisms: { schema: 'dsh-wuwa-combat-mechanisms', version: 1, definitions: [definition], instances: [instance] },
    plan,
  });
  assert.equal(created.ok, true, created.ok ? '' : created.issues.map(item => item.detail).join('; '));
  if (!created.ok) throw new Error('cross-round mechanism plan rejected');
  const report = settle(created.snapshot);
  const zone = (id: string) => report.entries.find(item => item.entryId === id)?.zones?.damageBonus;
  assert.equal(zone('round-2::echo'), 2.1);
  assert.equal(zone('round-4::end'), 1.7);
  assert.equal(zone('round-2::cycle'), 1.7);
  assert.equal(
    report.issues.some(item => item.code === 'unknown-reference' && item.path.includes('hitIds')),
    false,
  );
  assert.equal(report.entries.filter(item => item.entryId === 'round-2::echo').length, 1);
});

test('null plan rounds, hits and effects are rejected with a path before expansion', () => {
  const fresh = (): CombatPlan =>
    standardFourRoundPlan({
      team: [{ id: 'slot-1', characterId: 1001 }],
      opener: [step('enter', [hit('enter')])],
      cycle: { id: 'cycle', steps: [step('cast', [hit('cycle')])] },
      finisher: [step('end', [hit('end')])],
    });
  const cases: { path: string; edit: (plan: CombatPlan) => void }[] = [
    { path: 'plan.rounds[0]', edit: plan => ((plan.rounds as unknown[])[0] = null) },
    {
      path: 'plan.templates[0].steps[0].hits[0]',
      edit: plan => ((plan.templates[0]?.steps[0]?.hits as unknown[])[0] = null),
    },
    { path: 'plan.effects[0]', edit: plan => ((plan as { effects: unknown[] }).effects = [null]) },
  ];
  for (const item of cases) {
    const plan = fresh();
    item.edit(plan);
    const created = createSnapshot({ ...draft({ characters: [exampleCharacter()] }), plan });
    assert.equal(created.ok, false, item.path);
    assert.ok(
      created.issues.some(issue => issue.path === item.path && issue.severity === 'error'),
      item.path,
    );

    const valid = planSnapshot(fresh(), [exampleCharacter()]);
    item.edit(valid.plan as CombatPlan);
    const text = JSON.stringify(valid);
    const restored = deserializeSnapshot(text);
    assert.equal(restored.ok, false, item.path);
    assert.ok(
      restored.issues.some(issue => issue.path === item.path),
      `${item.path} deserialize`,
    );
    const report = settle(JSON.parse(text) as CombatSnapshot);
    assert.equal(report.blocked, true, item.path);
    assert.ok(
      report.issues.some(issue => issue.path === item.path && issue.severity === 'error'),
      `${item.path} settle`,
    );
    assert.equal(
      report.issues.some(issue => issue.path === 'snapshot'),
      false,
      item.path,
    );
  }
});

test('schema 2 snapshots still settle without a rotation, and a schema 3 kernel older than 0.3.0 is rejected', () => {
  const legacy = createSnapshot(draft({ entries: [] }));
  assert.equal(legacy.ok, true);
  if (!legacy.ok) throw new Error('legacy snapshot rejected');
  assert.equal(legacy.snapshot.schemaVersion, 2);
  assert.equal(settle(legacy.snapshot).rotation, undefined);

  const plan = planSnapshot(
    standardFourRoundPlan({
      team: [{ id: 'slot-1', characterId: 1001 }],
      opener: [step('enter', [hit('enter')])],
      cycle: { id: 'cycle', steps: [step('cast', [hit('cycle')])] },
      finisher: [step('end', [hit('end')])],
    }),
    [exampleCharacter()],
  );
  assert.equal(plan.schemaVersion, 3);
  const stale = structuredClone(plan);
  stale.kernel.version = '0.2.0';
  const blocked = settle(stale);
  assert.equal(blocked.blocked, true);
  assert.ok(blocked.issues.some(item => item.code === 'kernel-version'));
  assert.equal(blocked.totals.expected, 0);
});
