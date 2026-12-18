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
import { createSnapshot } from '../src/host/combat/snapshot.ts';
import { settle, withCombatPlan } from '../src/host/combat/index.ts';
import { templateCharacter, templates } from '../src/host/combat/templates.ts';
import { MECHANISM_CATALOG } from '../src/host/combat/mechanism-catalog.ts';
import { evaluateMechanismTimeline } from '../src/shared/combat/timeline.ts';
import { compareSettlements } from '../src/host/combat/compare.ts';
import { draft } from './combat-fixtures.ts';
import { hit, step, planSnapshot, expectedOf } from './combat-plan-fixtures.ts';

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
