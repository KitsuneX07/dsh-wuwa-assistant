import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Grant } from '../src/host/grant.ts';
import { saveSnapshot } from '../src/host/snapshot.ts';
import type { NanokaLookup } from '../src/host/combat/nanoka-read.ts';
import { createCombatService, roleKeyFor } from '../src/host/combat/service.ts';
import type { CombatRole } from '../src/host/combat/service.ts';
import { combatTool } from '../src/host/tools/combat.ts';
import type { PlanHit } from '../src/shared/combat/contracts.ts';
import { text, character, team, teamRows, hit } from './combat-service-fixtures.ts';

const nanoka: NanokaLookup = {
  character(id) {
    if (id !== 1205) return undefined;
    return {
      version: '3.8',
      lang: 'zh',
      fetchedAt: '2026-01-01T00:00:00.000Z',
      data: {
        id: 1205,
        stats: { '0': { '90': { life: 10000, atk: 300, def: 400 } } },
        skill: { damage: [{ id: '9001', element: 2, type: 4, related_property: '攻击', rate_lv: [10000] }] },
      },
    };
  },
  weapon(id) {
    if (id !== 21000001) return undefined;
    return {
      version: '3.8',
      lang: 'zh',
      data: {
        id: 21000001,
        stats: { '0': { '90': [{ name: '攻击', value: 400 }] } },
        effect: '',
      },
    };
  },
  sonata() {
    return undefined;
  },
};

test('agent flow creates, edits one round, trials, undoes and rereads without touching the roster', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-combat-'));
  const original = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  t.after(() => {
    if (original === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = original;
    rmSync(home, { recursive: true, force: true });
  });
  const role = { id: 'a/1', serverId: 'a', roleId: '1', roleName: '玩家' };
  const grant: Grant = { token: 'secret', deviceId: 'device', roles: [role], selected: role.id, account: { id: 'me' } };
  saveSnapshot(grant, role, { roster: [], order: [1205], characters: [character()], failures: [] }, 1_000);
  const cacheBefore = readdirSync(join(home, 'cache', 'wuwa-characters')).map(name =>
    readFileSync(join(home, 'cache', 'wuwa-characters', name), 'utf8'),
  );
  const combatRole: CombatRole = {
    roleKey: roleKeyFor(['me', 'a', '1']),
    roleName: '玩家',
    rows: teamRows(character(), 1_000),
    rosterAt: new Date(1_000).toISOString(),
  };
  const service = createCombatService({ home, nanoka, now: () => new Date('2026-06-01T00:00:00.000Z') });
  const created = service.create(combatRole, {
    id: 'rotation',
    name: '四轮',
    characters: ['长离', 1102, 1301],
    personalIds: team,
    hits: [
      {
        id: 'skill',
        skillType: '共鸣技能',
        skillName: '斩',
        multiplierPercent: 100,
        element: 2,
        damageType: 4,
        hits: 1,
        canCrit: true,
      },
    ],
  });
  assert.equal(created.ok, true, created.ok ? '' : created.issues.map(item => item.detail).join('; '));
  if (!created.ok) return;
  assert.equal(created.value.revision, 1);
  assert.equal(created.value.rounds.length, 4);
  assert.equal(created.value.windowSeconds, 120);

  const first = service.calculate(combatRole, 'rotation');
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.value.rounds.length, 4);
  assert.ok(first.value.expected > 0);
  assert.equal(first.value.dps, first.value.expected / 120);
  const roundDamage = first.value.rounds[0]?.expected ?? 0;
  assert.ok(first.value.rounds.every(item => item.expected === roundDamage));

  const edited = service.round(combatRole, 'rotation', 1, 'round-3', {
    steps: [{ id: 'cast', kind: 'combo', hits: [hit(400)] }],
  });
  assert.equal(edited.ok, true, edited.ok ? '' : edited.issues.map(item => item.detail).join('; '));
  if (!edited.ok) return;
  assert.equal(edited.value.revision, 2);
  assert.ok((edited.value.rounds[2]?.expected ?? 0) > roundDamage);
  assert.equal(edited.value.rounds[0]?.expected, roundDamage);
  assert.equal(edited.value.rounds[1]?.expected, roundDamage);
  assert.equal(edited.value.rounds[3]?.expected, roundDamage);

  const stale = service.round(combatRole, 'rotation', 1, 'round-3', {
    steps: [{ id: 'cast', kind: 'combo', hits: [hit(100)] }],
  });
  assert.equal(stale.ok, false);
  if (!stale.ok) assert.equal(stale.code, 'stale-revision');

  const trial = service.trial(combatRole, 'rotation', {
    character: '长离',
    weapon: { id: 21000002, attack: 800, passive: { status: 'no-effect' } },
  });
  assert.equal(trial.ok, true, trial.ok ? '' : trial.issues.map(item => item.detail).join('; '));
  if (!trial.ok) return;
  assert.equal(trial.value.comparison.conclusion, 'not-comparable');
  assert.equal(trial.value.comparison.reason, 'incomplete-settlement');
  assert.equal(trial.value.comparison.gain, null);
  assert.equal(trial.value.assessment.advice, 'exclude');
  const flat = service.trial(combatRole, 'rotation', {
    character: '长离',
    statChanges: [{ stat: 'atkFlat', amount: 100 }],
  });
  assert.ok(flat.ok);
  assert.ok(Math.abs(flat.value.summary.expected / edited.value.expected - 1.05) < 0.001);
  assert.equal(combatRole.rows[0].character?.attributes[0].value, '2000');
  const afterTrial = service.calculate(combatRole, 'rotation');
  assert.equal(afterTrial.ok && afterTrial.value.revision, 2);
  assert.equal(afterTrial.ok && afterTrial.value.expected, edited.value.expected);
  assert.deepEqual(
    readdirSync(join(home, 'cache', 'wuwa-characters')).map(name =>
      readFileSync(join(home, 'cache', 'wuwa-characters', name), 'utf8'),
    ),
    cacheBefore,
  );

  const undone = service.undo(combatRole, 'rotation', 2);
  assert.equal(undone.ok, true);
  if (!undone.ok) return;
  assert.equal(undone.value.expected, first.value.expected);
  const secondUndo = service.undo(combatRole, 'rotation', undone.value.revision);
  assert.equal(secondUndo.ok, false);
  if (!secondUndo.ok) assert.equal(secondUndo.code, 'no-undo');

  const reopened = createCombatService({ home, nanoka }).calculate(combatRole, 'rotation');
  assert.equal(reopened.ok && reopened.value.expected, first.value.expected);
  assert.equal(reopened.ok && reopened.value.revision, undone.value.revision);

  const detail = service.detail(combatRole, 'rotation', 'round-2::cycle-skill');
  assert.equal(detail.ok, true);
  if (detail.ok) {
    const zones = detail.value.zones as { damageBonus?: number } | null;
    assert.ok(zones && typeof zones.damageBonus === 'number');
  }

  const rejected = service.batch(combatRole, 'rotation', undone.value.revision, [
    { op: 'set-parameter', mechanism: '不存在', parameter: '层数', value: 1 },
    { op: 'set-timing', windowSeconds: 10, windowSource: 'stated' },
  ]);
  assert.equal(rejected.ok, false);
  const unchanged = service.calculate(combatRole, 'rotation');
  assert.equal(unchanged.ok && unchanged.value.revision, undone.value.revision);
  assert.equal(unchanged.ok && unchanged.value.windowSeconds, 120);

  const batched = service.batch(combatRole, 'rotation', undone.value.revision, [
    { op: 'set-timing', windowSeconds: 90, windowSource: 'stated' },
    { op: 'round', roundId: 'round-4', durationSeconds: 15, durationSource: 'measured' },
  ]);
  assert.equal(batched.ok, true);
  if (!batched.ok) return;
  assert.equal(batched.value.windowSeconds, 90);
  const batchUndo = service.undo(combatRole, 'rotation', batched.value.revision);
  assert.equal(batchUndo.ok && batchUndo.value.windowSeconds, 120);
  assert.equal(batchUndo.ok && batchUndo.value.rounds[3]?.dps, roundDamage / 30);

  combatRole.rows = teamRows(character('3000'), 2_000);
  const staleData = service.refresh(combatRole, 'rotation', 1, false);
  assert.equal(staleData.ok, true);
  if (staleData.ok) assert.match(staleData.notices.join(' '), /changed|过期|confirm|updated/i);
  const still = service.calculate(combatRole, 'rotation');
  assert.equal(still.ok && still.value.expected, first.value.expected);
  assert.equal(still.ok && still.value.personalStale, true);
  const current = still.ok ? still.value.revision : 0;
  const confirmed = service.refresh(combatRole, 'rotation', current, true);
  assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(item => item.detail).join('; '));
  const refreshed = service.calculate(combatRole, 'rotation');
  assert.equal(refreshed.ok && refreshed.value.personalStale, false);
  assert.ok(refreshed.ok && refreshed.value.expected > first.value.expected);

  const copy = service.saveAs(combatRole, 'rotation', 'rotation-copy');
  assert.equal(copy.ok && copy.value.revision, 1);
  const other = service.create(combatRole, {
    id: 'other',
    characters: team,
    personalIds: team,
    hits: [
      { id: 'skill', skillType: '共鸣技能', multiplierPercent: 100, element: 2, damageType: 4, hits: 3, canCrit: true },
    ],
  });
  assert.equal(other.ok, true);
  const compared = service.compare(combatRole, 'rotation', 'other');
  assert.equal(compared.ok, true);
  if (compared.ok) {
    assert.equal(compared.value.conclusion, 'same-window-gain');
    assert.equal(compared.value.comparable, true);
    assert.ok(compared.value.gain);
    assert.ok(compared.value.differences.some(item => item.kind === 'hit'));
  }

  const rules = service.rules(combatRole, { character: '散华' });
  assert.equal(rules.ok, true);
  if (rules.ok) assert.ok(Array.isArray(rules.value.rules as unknown[]));
  const transfer = service.rules(combatRole, { mechanism: 'echo.6000189.next' });
  if (!transfer.ok) throw Error(JSON.stringify(transfer.issues));
  const [echo] = transfer.value.rules as Record<string, unknown>[];
  assert.equal(echo.nextCharacter, true);
  assert.deepEqual(echo.requiresConditions, ['echo.6000189.next']);
  assert.deepEqual(echo.timing, { durationSeconds: 15 });

  const candidate = service.candidate(
    combatRole,
    'rotation',
    refreshed.ok ? refreshed.value.revision : 0,
    {
      declaration: {
        id: 'test.bonus',
        version: '1.0.0',
        name: '测试加伤',
        kind: 'inherent-skill',
        characterIds: [1205],
        scope: { characterIds: [1205], skillTypes: ['共鸣技能'] },
        operations: [
          { id: 'bonus', kind: 'damageEffect', effectKind: 'damageBonus', amount: { formula: 'constant', value: 10 } },
        ],
        family: 'test-bonus',
      },
      nanoka: { version: '3.8', lang: 'zh', ref: 'inherent.1', quote: '共鸣技能伤害加成10%', damageIds: ['9001'] },
    },
    1205,
  );
  assert.equal(candidate.ok, true, candidate.ok ? '' : candidate.issues.map(item => item.detail).join('; '));
  if (!candidate.ok || !refreshed.ok) return;
  assert.equal(candidate.value.expected, refreshed.value.expected);
  const reviewed = service.review(combatRole, 'rotation', candidate.value.revision, 'test.bonus:1205', {
    reviewer: 'tester',
    accept: true,
  });
  assert.equal(reviewed.ok, true, reviewed.ok ? '' : reviewed.issues.map(item => item.detail).join('; '));
  if (!reviewed.ok) return;
  // Reviewing a rule definition does not confirm the plan's trigger/coverage condition.
  assert.equal(reviewed.value.expected, candidate.value.expected);
  const confirmedCondition = service.batch(combatRole, 'rotation', reviewed.value.revision, [
    {
      op: 'set-condition',
      instanceId: 'test.bonus:1205',
      status: 'confirmed',
      basis: 'player',
      statement: '玩家确认：此共鸣技能享受该测试加伤',
    },
  ]);
  assert.equal(
    confirmedCondition.ok,
    true,
    confirmedCondition.ok ? '' : confirmedCondition.issues.map(item => item.detail).join('; '),
  );
  if (!confirmedCondition.ok) return;
  assert.ok(confirmedCondition.value.expected > candidate.value.expected);

  const credentials = {
    async readRecord() {
      return { kind: 'grant' as const, payload: grant };
    },
    async modifyRecord() {
      throw new Error('unexpected write');
    },
    async deleteRecord() {
      throw new Error('unexpected delete');
    },
  };
  const tool = combatTool(credentials, text, { home, nanoka });
  const signal = { signal: new AbortController().signal };
  await assert.rejects(tool.execute({ action: 'list', extra: true }, signal), /参数/);
  const listed = await tool.execute({ action: 'list' }, signal);
  assert.equal(listed.ok, true);
  const plans = listed.plans as { id: string }[];
  assert.ok(plans.some(item => item.id === 'rotation'));
  const calculated = await tool.execute({ action: 'calculate', planId: 'rotation-copy' }, signal);
  assert.equal(calculated.ok, true);
  assert.equal((calculated.summary as { revision: number }).revision, 1);
  assert.deepEqual(
    readdirSync(join(home, 'cache', 'wuwa-characters')).map(name =>
      readFileSync(join(home, 'cache', 'wuwa-characters', name), 'utf8'),
    ),
    cacheBefore,
  );
});

test('wuwa_combat creates, edits and trials an event-covered Daniya rotation', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-event-agent-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const roleSession = { id: 'server/role', serverId: 'server', roleId: 'role', roleName: '玩家' };
  const grant: Grant = {
    token: 'secret',
    deviceId: 'device',
    roles: [roleSession],
    selected: roleSession.id,
    account: { id: 'agent-events' },
  };
  const role: CombatRole = {
    roleKey: roleKeyFor(['agent-events', 'server', 'role']),
    roleName: roleSession.roleName,
    rows: [],
  };
  const credentials = {
    async readRecord() {
      return { kind: 'grant' as const, payload: grant };
    },
    async modifyRecord() {
      throw new Error('unexpected write');
    },
    async deleteRecord() {
      throw new Error('unexpected delete');
    },
  };
  const tool = combatTool(credentials, text, { home });
  const signal = { signal: new AbortController().signal };
  const created = await tool.execute(
    {
      action: 'create',
      planId: 'daniya-events',
      characters: [1413, 1211, 1209],
      personalIds: [],
      hits: [
        {
          id: 'base',
          ownerId: 1413,
          multiplierPercent: 100,
          element: 4,
          damageType: 4,
          hits: 1,
          canCrit: false,
        },
      ],
      edits: [{ op: 'add-mechanism', definitionId: 'daniya.outro.all-damage', characterId: 1211 }],
    },
    signal,
  );
  assert.equal(created.ok, true, JSON.stringify(created).slice(0, 600));

  const entry = (id: string, ownerId = 1413): PlanHit => ({
    id,
    ownerId,
    skill: { type: '共鸣技能', name: '测试技能' },
    formula: 'direct',
    element: ownerId === 1413 ? 4 : 2,
    damageType: 4,
    baseStat: 'atk',
    multiplier: { kind: 'manual', percent: 100 },
    hits: 1,
    canCrit: false,
    source: { kind: 'manual', note: 'wuwa_combat event test' },
  });
  const step = (id: string, hits: PlanHit[] = [], events: object[] = []) => ({
    id,
    kind: 'event',
    hits,
    state: events.length > 0 ? { events } : undefined,
  });
  const editedFirst = await tool.execute(
    {
      action: 'round',
      planId: 'daniya-events',
      revision: 1,
      round: {
        roundId: 'round-1',
        steps: [
          step(
            'outro',
            [],
            [
              { kind: 'mode-change', characterId: 1211, mode: '共鸣模态·集谐' },
              { kind: 'cast', characterId: 1211, trigger: 'daniya:outro' },
            ],
          ),
          step('enter-qingxiao', [entry('before-offset')], [{ kind: 'switch', characterId: 1413 }]),
          step('apply-offset', [], [{ kind: 'apply', characterId: 1413, effect: '集谐·偏移' }]),
          step('enhanced', [entry('after-offset')]),
          step('second-outro', [], [{ kind: 'cast', characterId: 1211, trigger: 'daniya:outro' }]),
          step('enter-moning', [entry('moning-empowered', 1209)], [{ kind: 'switch', characterId: 1209 }]),
          step('daniya-mode-change', [], [{ kind: 'mode-change', characterId: 1211, mode: '共鸣模态·衍射' }]),
          step('expired', [entry('after-mode-change')]),
        ],
      },
    },
    signal,
  );
  assert.equal(editedFirst.ok, true, JSON.stringify(editedFirst).slice(0, 600));
  const editedSecond = await tool.execute(
    {
      action: 'round',
      planId: 'daniya-events',
      revision: 2,
      round: {
        roundId: 'round-2',
        steps: [
          step('leave-qingxiao', [entry('moning-hit', 1209)], [{ kind: 'switch', characterId: 1209 }]),
          step('return-qingxiao', [entry('return-unbuffed')], [{ kind: 'switch', characterId: 1413 }]),
        ],
      },
    },
    signal,
  );
  assert.equal(editedSecond.ok, true, JSON.stringify(editedSecond).slice(0, 600));

  const service = createCombatService({ home });
  const state = service.state(role, 'daniya-events');
  assert.equal(state.ok, true, state.ok ? '' : state.issues.map(item => item.detail).join('; '));
  if (state.ok) {
    const timeline = state.value.timeline.entries.find(item => item.definitionId === 'daniya.outro.all-damage');
    assert.deepEqual(timeline?.coveredEntryIds, [
      'round-1::before-offset',
      'round-1::after-offset',
      'round-1::moning-empowered',
    ]);
  }
  const opened = service.editor(role, { action: 'open', id: 'daniya-events' });
  assert.equal(opened.ok, true, opened.ok ? '' : opened.issues.map(item => item.detail).join('; '));
  if (opened.ok) {
    const instanceId = 'daniya.outro.all-damage:1211';
    assert.equal(opened.value.mechanisms?.find(item => item.id === instanceId)?.active, true);
    assert.equal(
      opened.value.pending?.some(
        item => item.instanceId === instanceId && item.gaps.some(gap => gap.kind === 'selection'),
      ),
      false,
    );
  }
  const calculation = service.calculate(role, 'daniya-events');
  assert.equal(calculation.ok, true);
  if (calculation.ok) {
    assert.equal(calculation.value.blocked, false);
    assert.equal(calculation.value.completeness, 'estimated');
    assert.equal(
      calculation.value.issues.some(item => item.code === 'mechanism-target'),
      false,
    );
  }
  const detail = (id: string) => {
    const result = service.detail(role, 'daniya-events', id);
    assert.equal(result.ok, true, result.ok ? '' : result.issues.map(item => item.detail).join('; '));
    if (!result.ok) throw new Error('event entry detail was not available');
    return result.value as {
      perHit?: { expected?: number };
      parameters?: {
        mechanisms: { active: boolean; parameters: { parameterId: string; current: number }[] }[];
      };
    };
  };
  const baseline = detail('round-1::before-offset').perHit?.expected ?? 0;
  const enhanced = detail('round-1::after-offset').perHit?.expected ?? 0;
  const moningEnhanced = detail('round-1::moning-empowered').perHit?.expected ?? 0;
  const moningBaseline = detail('round-2::moning-hit').perHit?.expected ?? 0;
  const expired = detail('round-1::after-mode-change').perHit?.expected ?? 0;
  const returned = detail('round-2::return-unbuffed').perHit?.expected ?? 0;
  assert.ok(Math.abs(baseline / expired - 1.15) < 0.01);
  assert.ok(Math.abs(enhanced / expired - 1.4) < 0.01);
  assert.ok(Math.abs(moningEnhanced / moningBaseline - 1.15) < 0.01);
  assert.ok(Math.abs(returned / expired - 1) < 1e-9);
  const enhancedDetail = detail('round-1::after-offset');
  assert.equal(enhancedDetail.parameters?.mechanisms[0]?.active, true);
  assert.equal(
    enhancedDetail.parameters?.mechanisms[0]?.parameters.find(item => item.parameterId === 'enhanced')?.current,
    1,
  );
  assert.equal(detail('round-1::after-mode-change').parameters?.mechanisms[0]?.active, false);

  const trial = await tool.execute(
    {
      action: 'trial',
      planId: 'daniya-events',
      trial: { character: 1413, statChanges: [{ stat: 'elementDmg:气动', amount: 10 }] },
    },
    signal,
  );
  assert.equal(trial.ok, true, JSON.stringify(trial).slice(0, 600));
  const comparison = trial.comparison as { comparable: boolean; gain?: { expected?: number } | null };
  assert.equal(comparison.comparable, true);
  assert.ok((comparison.gain?.expected ?? 0) > 0);
  const samePlan = await tool.execute({ action: 'compare', planId: 'daniya-events', compare: 'daniya-events' }, signal);
  assert.equal(samePlan.ok, true, JSON.stringify(samePlan).slice(0, 600));
  const sameComparison = samePlan.comparison as {
    comparable: boolean;
    checks: { coverage: { match: boolean } };
  };
  assert.equal(sameComparison.comparable, true);
  assert.equal(sameComparison.checks.coverage.match, true);
  const replay = createCombatService({ home }).calculate(role, 'daniya-events');
  assert.equal(replay.ok, true);
  if (replay.ok && calculation.ok) assert.ok(Math.abs(replay.value.expected - calculation.value.expected) < 1e-9);

  const manualPlan = await tool.execute(
    {
      action: 'create',
      planId: 'daniya-manual',
      characters: [1413, 1211, 1209],
      personalIds: [],
      hits: [
        {
          id: 'manual-hit',
          ownerId: 1413,
          multiplierPercent: 100,
          element: 4,
          damageType: 4,
          hits: 1,
          canCrit: false,
        },
      ],
      edits: [
        { op: 'add-mechanism', definitionId: 'daniya.outro.all-damage', characterId: 1211 },
        {
          op: 'set-targets',
          instanceId: 'daniya.outro.all-damage:1211',
          targetCharacterIds: [1413],
        },
      ],
    },
    signal,
  );
  assert.equal(manualPlan.ok, true, JSON.stringify(manualPlan).slice(0, 600));
  const assumed = await tool.execute(
    {
      action: 'trial',
      planId: 'daniya-manual',
      trial: {
        assume: [
          {
            mechanism: 'daniya.outro.all-damage',
            character: 1211,
            statement: '在没有事件步骤的旧方案中显式试算延奏覆盖',
          },
        ],
      },
    },
    signal,
  );
  assert.equal(assumed.ok, true, JSON.stringify(assumed).slice(0, 600));
  const assumedComparison = assumed.comparison as { comparable: boolean; gain?: { expected?: number } | null };
  assert.equal(assumedComparison.comparable, true);
  assert.ok((assumedComparison.gain?.expected ?? 0) > 0);
  const manualAfterTrial = service.editor(role, { action: 'open', id: 'daniya-manual' });
  assert.equal(manualAfterTrial.ok, true);
  if (manualAfterTrial.ok)
    assert.equal(
      manualAfterTrial.value.mechanisms?.find(item => item.id === 'daniya.outro.all-damage:1211')?.condition.status,
      'unknown',
    );
});
