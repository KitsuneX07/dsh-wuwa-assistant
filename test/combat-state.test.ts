import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  COMBAT_PLAN_SCHEMA,
  COMBAT_PLAN_VERSION,
  MECHANISM_SCHEMA,
  MECHANISM_SCHEMA_VERSION,
  type CombatPlan,
  type MechanismPlan,
  type PlanHit,
  type PlanStep,
} from '../src/shared/combat/contracts.ts';
import { inspectCombatPlan } from '../src/shared/combat/plan.ts';
import { applyStepStateSuggestions, evaluatePlanState, setPlanStepState } from '../src/shared/combat/state.ts';
import { evaluateMechanismTimeline } from '../src/shared/combat/timeline.ts';
import { MECHANISM_CATALOG } from '../src/host/combat/mechanism-catalog.ts';
import { parsePlanEdits } from '../src/host/combat/service.ts';
import { extractSkillStateProfile, suggestStepStates } from '../src/host/combat/skill-state.ts';

function plan(rounds: CombatPlan['rounds'], state?: CombatPlan['state']): CombatPlan {
  return {
    id: 'state-test',
    schema: COMBAT_PLAN_SCHEMA,
    version: COMBAT_PLAN_VERSION,
    mode: 'steps',
    team: [
      { id: 'qingxiao', characterId: 1413 },
      { id: 'moning', characterId: 1209 },
    ],
    stageConditions: [],
    assumptions: [],
    timing: { windowSeconds: 40, windowSource: 'stated' },
    templates: [],
    rounds,
    effects: [],
    ...(state === undefined ? {} : { state }),
  };
}

function step(id: string, state: PlanStep['state'], hits: PlanStep['hits'] = []): PlanStep {
  return { id, kind: 'event', hits, ...(state === undefined ? {} : { state }) };
}

function planHit(id: string, ownerId: number): PlanHit {
  return {
    id,
    ownerId,
    skill: { type: '共鸣技能', name: '测试技能' },
    formula: 'direct',
    element: 2,
    damageType: 4,
    baseStat: 'atk',
    multiplier: { kind: 'manual', percent: 100 },
    hits: 1,
    canCrit: false,
    source: { kind: 'manual', note: 'test' },
  };
}

test('state ledger tracks declared resources, caps, cooldowns, team gains and next-round readiness', () => {
  const input = plan(
    [
      {
        id: 'round-1',
        role: 'opener',
        durationSeconds: 20,
        durationSource: 'stated',
        steps: [
          step('skill', {
            characterId: 1413,
            atSeconds: 0,
            cooldowns: [{ key: 'skill', seconds: 15 }],
            gain: { energy: 50, concerto: 30 },
            teamGain: { energy: 10 },
          }),
        ],
      },
      {
        id: 'round-2',
        role: 'cycle',
        durationSeconds: 20,
        durationSource: 'stated',
        steps: [
          step('burst', {
            characterId: 1413,
            atSeconds: 5,
            cooldowns: [{ key: 'skill', seconds: 15 }],
            spend: { energy: 160 },
            gain: { energy: 20, concerto: 50 },
          }),
        ],
      },
    ],
    {
      initialResources: [
        { characterId: 1413, resources: { energy: 100, concerto: 30 } },
        { characterId: 1209, resources: { energy: 80, concerto: 10 } },
      ],
      limits: [
        { resource: 'energy', max: 160 },
        { resource: 'concerto', max: 100 },
      ],
      assumptions: ['仅声明已确认资源状态'],
    },
  );
  assert.deepEqual(inspectCombatPlan(input), []);
  const report = evaluatePlanState(input);
  assert.equal(report.ok, true);
  assert.deepEqual(
    report.rounds.map(item => [item.roundId, item.startSeconds, item.endSeconds]),
    [
      ['round-1', 0, 20],
      ['round-2', 20, 40],
    ],
  );
  assert.equal(report.endSeconds, 40);
  const qingxiao = report.characters.find(item => item.characterId === 1413);
  const moning = report.characters.find(item => item.characterId === 1209);
  assert.ok(qingxiao);
  assert.ok(moning);
  const resource = (character: typeof qingxiao, name: string) =>
    character.resources.find(item => item.resource === name);
  assert.equal(resource(qingxiao, 'energy')?.value, 20);
  assert.equal(resource(qingxiao, 'concerto')?.value, 100);
  assert.equal(resource(moning, 'energy')?.value, 90);
  assert.equal(resource(moning, 'concerto')?.value, 10);
  assert.equal(qingxiao.cooldowns.find(item => item.key === 'skill')?.readyAt, 40);
  assert.equal(qingxiao.cooldowns.find(item => item.key === 'skill')?.remainingSeconds, 0);
  assert.ok(report.issues.some(item => item.code === 'state-assumption' && item.severity === 'assumption'));
  assert.ok(
    report.issues.some(
      item => item.code === 'state-resource' && item.severity === 'info' && item.path.endsWith('.concerto'),
    ),
  );
});

test('state ledger reports insufficient resources, unknown initial values, cooldown conflicts and missing timing', () => {
  const input = plan(
    [
      {
        id: 'round-1',
        role: 'opener',
        durationSeconds: 20,
        durationSource: 'stated',
        steps: [
          step('s1', {
            characterId: 1413,
            atSeconds: 0,
            spend: { energy: 80 },
            gain: { concerto: 10 },
            cooldowns: [{ key: 'skill', seconds: 15 }],
          }),
          step('s2', {
            characterId: 1413,
            atSeconds: 5,
            cooldowns: [{ key: 'skill', seconds: 15 }],
          }),
          step('s3', {
            characterId: 1413,
            atSeconds: 8,
            spend: { concerto: 30 },
          }),
          step('s4', {
            characterId: 1413,
            cooldowns: [{ key: 'skill', seconds: 5 }],
          }),
        ],
      },
      {
        id: 'round-2',
        role: 'cycle',
        steps: [],
      },
    ],
    {
      initialResources: [{ characterId: 1413, resources: { energy: 50 } }],
      limits: [{ resource: 'energy', max: 100 }],
    },
  );
  const report = evaluatePlanState(input);
  assert.equal(report.ok, false);
  const byCode = (code: string, severity?: string) =>
    report.issues.filter(item => item.code === code && (severity === undefined || item.severity === severity));
  assert.ok(byCode('state-resource', 'error').some(item => item.detail.includes('不足：需要 80，当前 50')));
  assert.ok(byCode('state-resource', 'error').some(item => item.detail.includes('不足：需要 30，当前 10')));
  assert.ok(byCode('state-resource', 'assumption').some(item => item.detail.includes('未声明资源 concerto 的初始值')));
  assert.ok(byCode('state-cooldown', 'error').some(item => item.detail.includes('尚未就绪：剩余 10.00 秒')));
  assert.ok(byCode('state-timing', 'assumption').some(item => item.detail.includes('无法验证角色 1413 的冷却 skill')));
  assert.equal(report.rounds[1]?.startSeconds, 20);
  assert.equal(report.rounds[1]?.endSeconds, undefined);
  assert.equal(report.endSeconds, undefined);
  const qingxiao = report.characters.find(item => item.characterId === 1413);
  assert.equal(qingxiao?.resources.find(item => item.resource === 'energy')?.value, 50);
  assert.equal(qingxiao?.resources.find(item => item.resource === 'concerto')?.value, 10);
  assert.ok(qingxiao?.cooldowns.some(item => item.key === 'skill' && item.readyAt === undefined));
});

test('plan validation rejects malformed state declarations with precise paths', () => {
  const input = plan(
    [
      {
        id: 'round-1',
        role: 'opener',
        steps: [
          {
            id: 'bad',
            kind: 'event',
            hits: [],
            state: {
              atSeconds: -1,
              characterId: '1413',
              spend: { energy: -2 },
              cooldowns: [{ key: '', seconds: 0 }],
              triggers: [1],
              assumptions: [1],
            } as unknown as NonNullable<PlanStep['state']>,
          },
        ],
      },
    ],
    {
      initialResources: [{ characterId: '1413', resources: { energy: -1 } }],
      limits: [{ resource: '', max: -1 }],
      assumptions: [2],
    } as unknown as CombatPlan['state'],
  );
  const issues = inspectCombatPlan(input);
  const paths = issues.map(item => item.path);
  assert.ok(paths.includes('plan.rounds[0].steps[0].state.atSeconds'));
  assert.ok(paths.includes('plan.rounds[0].steps[0].state.spend.energy'));
  assert.ok(paths.includes('plan.rounds[0].steps[0].state.cooldowns[0].key'));
  assert.ok(paths.includes('plan.rounds[0].steps[0].state.cooldowns[0].seconds'));
  assert.ok(paths.includes('plan.rounds[0].steps[0].state.triggers'));
  assert.ok(paths.includes('plan.state.initialResources[0].characterId'));
  assert.ok(paths.includes('plan.state.initialResources[0].resources.energy'));
  assert.ok(paths.includes('plan.state.limits[0].resource'));
  assert.ok(paths.includes('plan.state.limits[0].max'));
});

test('mechanism timeline computes trigger windows from step triggers and declared durations', () => {
  const definition = MECHANISM_CATALOG.find(item => item.id === 'sonata.2.piece5');
  assert.ok(definition);
  assert.equal(definition.timing?.durationSeconds, 15);
  const mechanisms: MechanismPlan = {
    schema: MECHANISM_SCHEMA,
    version: MECHANISM_SCHEMA_VERSION,
    definitions: [definition],
    instances: [
      {
        id: `${definition.id}:1413`,
        definitionId: definition.id,
        definitionVersion: definition.version,
        characterId: 1413,
        parameters: {},
        verification: 'verified',
        enabled: true,
        source: definition.source,
        assumptions: [],
        condition: { status: 'confirmed', basis: 'player' },
      },
    ],
  };
  const input = plan([
    {
      id: 'round-1',
      role: 'opener',
      durationSeconds: 20,
      durationSource: 'stated',
      steps: [
        step('cast', { characterId: 1413, atSeconds: 0, triggers: ['sonata:2:skill-cast'] }, [planHit('h1', 1413)]),
        step('inside', { atSeconds: 10 }, [planHit('h2', 1413)]),
        step('outside', { atSeconds: 16 }, [planHit('h3', 1413)]),
      ],
    },
    {
      id: 'round-2',
      role: 'cycle',
      durationSeconds: 20,
      durationSource: 'stated',
      steps: [step('next-round', { atSeconds: 0 }, [planHit('h4', 1413)])],
    },
  ]);
  assert.deepEqual(inspectCombatPlan(input), []);
  const report = evaluateMechanismTimeline(input, mechanisms);
  assert.equal(report.ok, true);
  assert.deepEqual(
    report.rounds.map(item => [item.roundId, item.startSeconds, item.endSeconds]),
    [
      ['round-1', 0, 20],
      ['round-2', 20, 40],
    ],
  );
  const entry = report.entries.find(item => item.definitionId === definition.id);
  assert.ok(entry);
  assert.equal(entry.trigger, 'sonata:2:skill-cast');
  assert.equal(entry.windows.length, 1);
  assert.deepEqual([entry.windows[0]?.startSeconds, entry.windows[0]?.endSeconds], [0, 15]);
  assert.deepEqual(
    entry.coveredSteps.map(item => `${item.roundId}.${item.stepId}`),
    ['round-1.cast', 'round-1.inside'],
  );
  assert.deepEqual(
    entry.coveredSteps.map(item => item.hitIds),
    [['h1'], ['h2']],
  );

  const missingTrigger = plan([
    {
      id: 'round-1',
      role: 'opener',
      durationSeconds: 20,
      durationSource: 'stated',
      steps: [step('untimed', { characterId: 1413, atSeconds: 0 }, [planHit('h1', 1413)])],
    },
  ]);
  const missingReport = evaluateMechanismTimeline(missingTrigger, mechanisms);
  assert.equal(missingReport.ok, true);
  assert.ok(missingReport.issues.some(item => item.code === 'state-timing' && item.detail.includes('未声明该触发器')));

  const untimedTrigger = plan([
    {
      id: 'round-1',
      role: 'opener',
      durationSeconds: 20,
      durationSource: 'stated',
      steps: [step('cast', { characterId: 1413, triggers: ['sonata:2:skill-cast'] }, [planHit('h1', 1413)])],
    },
  ]);
  const untimedReport = evaluateMechanismTimeline(untimedTrigger, mechanisms);
  assert.ok(untimedReport.issues.some(item => item.code === 'state-timing' && item.detail.includes('缺少可计算时间')));
});

test('ordered events require a team member and unique hits belonging to that actor and step', () => {
  const input = plan([
    {
      id: 'round-1',
      role: 'opener',
      steps: [
        step(
          'events',
          {
            events: [
              { kind: 'switch', characterId: 9999 },
              { kind: 'hit', characterId: 1413, hitIds: ['missing-hit'] },
              { kind: 'hit', characterId: 1209, hitIds: ['declared-hit'] },
              { kind: 'hit', characterId: 1413, hitIds: ['declared-hit'] },
              { kind: 'hit', characterId: 1413, hitIds: ['declared-hit'] },
            ],
          },
          [planHit('declared-hit', 1413)],
        ),
      ],
    },
  ]);
  const issues = inspectCombatPlan(input);
  assert.ok(issues.some(item => item.path.endsWith('events[0].characterId') && item.code === 'unknown-reference'));
  assert.ok(issues.some(item => item.path.endsWith('events[1].hitIds[0]') && item.code === 'unknown-reference'));
  assert.ok(issues.some(item => item.path.endsWith('events[2].hitIds[0]') && item.code === 'invalid-value'));
  assert.ok(issues.some(item => item.path.endsWith('events[4].hitIds[0]') && item.code === 'invalid-value'));

  const cycle = plan([
    {
      id: 'cycle-1',
      role: 'cycle',
      templateId: 'cycle',
      overrides: [
        { stepId: 'events', state: { events: [{ kind: 'hit', characterId: 1209, hitIds: ['declared-hit'] }] } },
      ],
    },
  ]);
  cycle.templates = [
    { id: 'cycle', label: '循环', steps: [step('events', undefined, [planHit('declared-hit', 1413)])] },
  ];
  assert.ok(inspectCombatPlan(cycle).some(item => item.path.endsWith('overrides[0].state.events[0].hitIds[0]')));
});

test('skill state extraction reads cooldown, energy cost and concerto rows at the requested level', () => {
  const data = {
    id: 1413,
    skill_trees: {
      '2': {
        skill: {
          name: '浮声一刹',
          type: '共鸣技能',
          level: {
            '17': {
              name: '浮声一刹·行罚冷却时间',
              param: [Array.from({ length: 20 }, () => '20')],
              format: '{0}秒',
            },
          },
        },
      },
      '3': {
        skill: {
          name: '天光云影沧澜兴',
          type: '共鸣解放',
          level: {
            '19': { name: '冷却时间', param: [Array.from({ length: 20 }, () => '25')], format: '{0}秒' },
            '20': { name: '消耗共鸣能量', param: [Array.from({ length: 20 }, () => '125')], format: null },
            '21': { name: '回复协奏能量', param: [Array.from({ length: 20 }, () => '20')], format: null },
          },
        },
      },
    },
  };
  const profile = extractSkillStateProfile(data, 10);
  assert.equal(profile.characterId, 1413);
  assert.equal(profile.skillLevel, 10);
  assert.deepEqual(
    profile.rows.map(row => [row.skillKey, row.metric, row.label, row.value, row.unit]),
    [
      ['2', 'cooldown', '浮声一刹·行罚', 20, 'seconds'],
      ['3', 'cooldown', '天光云影沧澜兴', 25, 'seconds'],
      ['3', 'energyCost', '天光云影沧澜兴', 125, 'points'],
      ['3', 'concertoGain', '天光云影沧澜兴', 20, 'points'],
    ],
  );
  assert.equal(profile.rows[0]?.path, 'skill_trees.2.skill.level.17.param[0][9]');
});

test('step state suggestions map skill hits to cooldowns and resources without overriding explicit values', () => {
  const profile = extractSkillStateProfile(
    {
      id: 1413,
      skill_trees: {
        '2': {
          skill: {
            name: '浮声一刹',
            type: '共鸣技能',
            level: {
              '17': {
                name: '浮声一刹·行罚冷却时间',
                param: [Array.from({ length: 20 }, () => '20')],
              },
            },
          },
        },
        '3': {
          skill: {
            name: '天光云影沧澜兴',
            type: '共鸣解放',
            level: {
              '19': { name: '冷却时间', param: [Array.from({ length: 20 }, () => '25')] },
              '20': { name: '消耗共鸣能量', param: [Array.from({ length: 20 }, () => '125')] },
              '21': { name: '回复协奏能量', param: [Array.from({ length: 20 }, () => '20')] },
            },
          },
        },
      },
    },
    10,
  );
  const skillHit = planHit('skill', 1413);
  skillHit.skill = { type: '共鸣技能', name: '浮声一刹·行罚' };
  const burstHit = planHit('burst', 1413);
  burstHit.skill = { type: '共鸣解放', name: '天光云影沧澜兴' };
  const input = plan([
    {
      id: 'round-1',
      role: 'opener',
      durationSeconds: 20,
      durationSource: 'stated',
      steps: [
        step('skill', undefined, [skillHit]),
        step('burst', { characterId: 1413, atSeconds: 2, spend: { energy: 999 } }, [burstHit]),
      ],
    },
  ]);
  const report = suggestStepStates(input, [{ characterId: 1413, rows: profile.rows }]);
  assert.deepEqual(report.warnings, []);
  assert.equal(report.suggestions.length, 2);
  const skillSuggestion = report.suggestions.find(item => item.stepId === 'skill');
  assert.deepEqual(skillSuggestion?.state, {
    characterId: 1413,
    cooldowns: [{ key: '浮声一刹·行罚', seconds: 20 }],
  });
  const burstSuggestion = report.suggestions.find(item => item.stepId === 'burst');
  assert.deepEqual(burstSuggestion?.state, {
    characterId: 1413,
    atSeconds: 2,
    spend: { energy: 999 },
    gain: { concerto: 20 },
    cooldowns: [{ key: '天光云影沧澜兴', seconds: 25 }],
  });

  const ambiguousHit = planHit('amb', 1413);
  ambiguousHit.skill = { type: '共鸣技能', name: '泡沫蜜饵' };
  const ambiguousPlan = plan([
    {
      id: 'round-1',
      role: 'opener',
      steps: [step('amb', { characterId: 1413 }, [ambiguousHit])],
    },
  ]);
  const baseRow = profile.rows[0];
  assert.ok(baseRow);
  const ambiguous = suggestStepStates(ambiguousPlan, [
    {
      characterId: 1413,
      rows: [
        { ...baseRow, skillKey: '2', rowKey: '1', label: '拟态泡泡·布景之形' },
        { ...baseRow, skillKey: '2', rowKey: '2', label: '轻唤·幻灭之形' },
      ],
    },
  ]);
  assert.equal(ambiguous.suggestions.length, 0);
  assert.ok(ambiguous.warnings.some(item => item.includes('无法唯一匹配')));
});

test('step state suggestions apply as template overrides and expose cross-round gaps without changing the source plan', () => {
  const skillHit = planHit('skill', 1413);
  skillHit.skill = { type: '共鸣技能', name: '测试技能' };
  const burstHit = planHit('burst', 1413);
  burstHit.skill = { type: '共鸣解放', name: '解放测试' };
  const templateStep = step('skill', undefined, [skillHit]);
  const burstStep = step('burst', { characterId: 1413, atSeconds: 2 }, [burstHit]);
  const input: CombatPlan = {
    ...plan(
      [
        { id: 'round-1', role: 'opener', templateId: 'cycle', durationSeconds: 20, durationSource: 'stated' },
        { id: 'round-2', role: 'cycle', templateId: 'cycle', durationSeconds: 20, durationSource: 'stated' },
      ],
      {
        initialResources: [{ characterId: 1413, resources: { energy: 100, concerto: 10 } }],
        limits: [
          { resource: 'energy', max: 160 },
          { resource: 'concerto', max: 100 },
        ],
      },
    ),
    templates: [{ id: 'cycle', label: '循环', steps: [templateStep, burstStep] }],
  };
  const row = (
    skillKey: string,
    skillName: string,
    skillType: string,
    metric: 'cooldown' | 'energyCost' | 'concertoGain',
    value: number,
    subkey: string,
  ) => ({
    skillKey,
    skillName,
    skillType,
    metric,
    label: skillName,
    value,
    unit: metric === 'cooldown' ? ('seconds' as const) : ('points' as const),
    rowKey: subkey,
    levelIndex: 9,
    path: `skill_trees.${skillKey}.skill.level.${subkey}`,
  });
  const profiles = [
    {
      characterId: 1413,
      rows: [
        row('2', '测试技能', '共鸣技能', 'cooldown', 20, '17'),
        row('3', '解放测试', '共鸣解放', 'cooldown', 25, '19'),
        row('3', '解放测试', '共鸣解放', 'energyCost', 80, '20'),
        row('3', '解放测试', '共鸣解放', 'concertoGain', 20, '21'),
      ],
    },
  ];
  const suggestions = suggestStepStates(input, profiles);
  assert.equal(suggestions.suggestions.length, 4);
  assert.deepEqual(inspectCombatPlan(input), []);
  assert.equal(evaluatePlanState(input).ok, true);

  const suggested = applyStepStateSuggestions(input, suggestions.suggestions);
  assert.deepEqual(inspectCombatPlan(suggested), []);
  assert.equal(input.templates[0]?.steps[0]?.state, undefined);
  assert.equal(
    suggested.rounds.every(round => round.overrides?.some(item => item.state !== undefined)),
    true,
  );
  const suggestedReport = evaluatePlanState(suggested);
  assert.equal(suggestedReport.ok, false);
  assert.ok(
    suggestedReport.issues.some(item => item.path.includes('round-2') && item.detail.includes('不足：需要 80')),
  );
  assert.ok(suggestedReport.issues.some(item => item.path.includes('round-2') && item.detail.includes('剩余 5.00 秒')));

  const cleared = setPlanStepState(suggested, 'round-1', 'burst', null);
  assert.equal(cleared.ok, true);
  if (cleared.ok) {
    const state = cleared.plan.rounds[0]?.overrides?.find(item => item.stepId === 'burst')?.state;
    assert.ok(state === undefined);
    assert.equal(cleared.plan.rounds[1]?.overrides?.find(item => item.stepId === 'burst')?.state?.characterId, 1413);
  }
  const invalid = structuredClone(input);
  invalid.rounds[0] = {
    ...invalid.rounds[0],
    overrides: [{ stepId: 'skill', state: { cooldowns: [{ key: '', seconds: 0 }] } as never }],
  };
  assert.ok(inspectCombatPlan(invalid).some(item => item.path.endsWith('.overrides[0].state.cooldowns[0].key')));
});

test('plan edit parser accepts state model replacement and step state declarations', () => {
  const parsed = parsePlanEdits([
    {
      op: 'set-state-model',
      state: {
        initialResources: [{ characterId: 1413, resources: { energy: 100 } }],
        limits: [{ resource: 'energy', max: 160 }],
      },
    },
    {
      op: 'round',
      roundId: 'round-1',
      steps: [
        {
          id: 's1',
          kind: 'event',
          hits: [],
          state: { characterId: 1413, atSeconds: 0, gain: { energy: 10 } },
        },
      ],
    },
    { op: 'set-state-model', state: null },
    {
      op: 'set-step-state',
      roundId: 'round-1',
      stepId: 's1',
      state: { characterId: 1413, atSeconds: 0, gain: { energy: 10 } },
    },
    { op: 'set-step-state', roundId: 'round-1', stepId: 's1', state: null },
  ]);
  assert.equal(parsed.ok, true, parsed.ok ? '' : parsed.issues.map(item => item.detail).join('; '));
});
