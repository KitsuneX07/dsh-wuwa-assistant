import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import type { Grant } from '../src/host/grant.ts';
import { saveSnapshot } from '../src/host/snapshot.ts';
import type { NanokaLookup } from '../src/host/combat/nanoka-read.ts';
import { personalFingerprint } from '../src/host/combat/assemble.ts';
import { combatDirectory, parseRecord, readRecord, withRoleLock } from '../src/host/combat/record-store.ts';
import { createCombatService, roleKeyFor } from '../src/host/combat/service.ts';
import { settle } from '../src/host/combat/index.ts';
import { deserializeSnapshot, serializeSnapshot } from '../src/host/combat/snapshot.ts';
import type { CombatRole, CreatePlanInput, PlanOutline, PlanPreview } from '../src/host/combat/service.ts';
import type { CombatComparison, CompactHit, GrowthReport } from '../src/shared/combat/service.ts';
import { combatTool, guestKey } from '../src/host/tools/combat.ts';
import { templates } from '../src/host/combat/templates.ts';
import { createEditor } from '../src/host/combat/editor.ts';
import { deriveMechanismFlow } from '../src/host/combat/derive.ts';
import type { CombatDraft, EditorState, Library } from '../src/shared/combat/editor.ts';
import { toolText } from '../src/host/tools/common.ts';
import type { Character } from '../src/shared/protocol.ts';
import type { PlanHit } from '../src/shared/combat/contracts.ts';

const text = toolText('zh');

function character(attack = '2000'): Character {
  return {
    id: 1205,
    name: '长离',
    level: 90,
    breach: 0,
    starLevel: 5,
    element: { id: 2, name: '热熔' },
    weaponType: { id: 1, name: '迅刀' },
    chainUnlocked: 0,
    skillBreakList: [],
    skills: [{ type: '共鸣技能', name: '斩', level: 1 }],
    chains: [],
    attributes: [
      { name: '攻击', value: attack },
      { name: '暴击', value: '50%' },
      { name: '暴击伤害', value: '200%' },
      { name: '防御', value: '1000' },
      { name: '生命', value: '10000' },
    ],
    echoes: { cost: 0, items: [] },
    weapon: {
      id: 21000001,
      name: '测试刃',
      typeId: 1,
      starLevel: 5,
      level: 90,
      breach: 0,
      resonanceLevel: 1,
      mainStats: [{ name: '攻击', value: '400' }],
    },
  };
}

const team = [1205, 1102, 1301];
function teamRows(first: Character, updatedAt: number) {
  return team.map((id, i) => {
    const name = ['长离', '散华', '卡卡罗'][i];
    return { id, name, character: i === 0 ? first : { ...character(), id, name }, updatedAt };
  });
}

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

function hit(percent: number): PlanHit {
  return {
    id: 'cycle-skill',
    ownerId: 1205,
    skill: { type: '共鸣技能', name: '斩' },
    formula: 'direct',
    element: 2,
    damageType: 4,
    baseStat: 'atk',
    multiplier: { kind: 'manual', percent },
    hits: 1,
    canCrit: true,
    source: { kind: 'manual', note: 'test' },
  };
}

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

test('skill-level trial shifts frozen rate indices and keeps the baseline unchanged', () => {
  const { home, role, service } = harness({ rate: [10000, 20000, 30000] });
  const created = service.create(role, {
    id: 'levels',
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', damageId: '9001', skillType: '共鸣技能', skillName: '斩', hits: 1, canCrit: false }],
  });
  assert.equal(created.ok, true, created.ok ? '' : created.issues.map(item => item.detail).join('; '));
  const before = service.calculate(role, 'levels');
  assert.equal(before.ok, true);
  if (!before.ok) return;
  const trial = service.trial(role, 'levels', {
    character: 1205,
    skillLevels: [{ type: '共鸣技能', level: 3 }],
  });
  assert.equal(trial.ok, true, trial.ok ? '' : trial.issues.map(item => item.detail).join('; '));
  if (!trial.ok) return;
  assert.equal(trial.value.comparison.comparable, true);
  assert.ok(trial.value.comparison.gain !== null);
  const ratio = trial.value.comparison.alternative.expected / trial.value.comparison.baseline.expected;
  assert.ok(Math.abs(ratio - 3) < 0.01, String(ratio));
  const after = service.calculate(role, 'levels');
  assert.equal(after.ok, true);
  if (after.ok) assert.equal(after.value.expected, before.value.expected);
  const invalid = service.trial(role, 'levels', {
    character: 1205,
    skillLevels: [{ type: '共鸣技能', level: 4 }],
  });
  assert.equal(invalid.ok, false);
  rmSync(home, { recursive: true, force: true });
});

test('comparison lists applied buff coverage changes between plans', () => {
  const { home, role, service } = harness();
  const baseInput = {
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', multiplierPercent: 100, element: 2, damageType: 4, hits: 1, canCrit: false }],
  };
  assert.equal(service.create(role, { ...baseInput, id: 'plain' }).ok, true);
  assert.equal(
    service.create(role, {
      ...baseInput,
      id: 'buffed',
      effects: [
        {
          id: 'test-buff',
          kind: 'damageBonus',
          unit: 'percent',
          value: 20,
          scope: { kind: 'global' },
          source: { kind: 'manual' },
        },
      ],
    }).ok,
    true,
  );
  const compared = service.compare(role, 'plain', 'buffed');
  assert.equal(compared.ok, true, compared.ok ? '' : compared.issues.map(item => item.detail).join('; '));
  if (!compared.ok) return;
  assert.equal(compared.value.comparable, true);
  assert.ok(
    compared.value.checks.coverage.changes.some(
      line => line.includes('applied:effect:') && line.includes('test-buff') && line.includes('damageBonus:20'),
    ),
  );
  assert.ok(
    compared.value.differences.some(
      item => item.kind === 'coverage' && item.detail.includes('applied:effect:') && item.detail.includes('test-buff'),
    ),
  );
  rmSync(home, { recursive: true, force: true });
});

test('saved plans with different teams compare in the same window and list character changes', () => {
  const { home, role, service } = harness();
  const extraRow = {
    id: 1400,
    name: '测试四',
    character: { ...character(), id: 1400, name: '测试四' },
    updatedAt: 1,
  };
  const four = { ...role, rows: [...role.rows, extraRow] };
  const hits = [{ id: 'skill', multiplierPercent: 100, element: 2, damageType: 4, hits: 1, canCrit: false }];
  assert.equal(service.create(four, { id: 'team-a', characters: team, personalIds: team, hits }).ok, true);
  assert.equal(
    service.create(four, {
      id: 'team-b',
      characters: [1205, 1102, 1400],
      personalIds: [1205, 1102, 1400],
      hits,
    }).ok,
    true,
  );
  const compared = service.compare(four, 'team-a', 'team-b');
  assert.equal(compared.ok, true, compared.ok ? '' : compared.issues.map(item => item.detail).join('; '));
  if (!compared.ok) return;
  assert.equal(compared.value.comparable, true);
  assert.equal(compared.value.conclusion, 'same-window-gain');
  assert.ok(compared.value.differences.some(item => item.kind === 'character' && item.detail.includes('卡卡罗')));
  assert.ok(compared.value.differences.some(item => item.kind === 'character' && item.detail.includes('测试四')));
  rmSync(home, { recursive: true, force: true });
});

test('stat-change trials compare final attribute gains without writing the plan', () => {
  const { home, role, service } = harness();
  const baseInput = {
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', multiplierPercent: 100, element: 2, damageType: 4, hits: 1, canCrit: false }],
  };
  assert.equal(service.create(role, { ...baseInput, id: 'stat-base' }).ok, true);
  const trialed = service.trial(role, 'stat-base', {
    character: 1205,
    statChanges: [
      { stat: 'skillDmg', amount: 20 },
      { stat: 'elementDmg:热熔', amount: 10 },
    ],
  });
  assert.equal(trialed.ok, true, trialed.ok ? '' : trialed.issues.map(item => item.detail).join('; '));
  if (!trialed.ok) return;
  assert.equal(trialed.value.comparison.comparable, true);
  assert.ok(trialed.value.comparison.gain !== null && trialed.value.comparison.gain.expected > 0);
  const mixed = service.trial(role, 'stat-base', {
    character: 1205,
    statChanges: [
      { stat: 'atkFlat', amount: -100 },
      { stat: 'skillDmg', amount: 20 },
      { stat: 'elementDmg:热熔', amount: 10 },
    ],
  });
  assert.ok(mixed.ok);
  assert.ok(Math.abs(mixed.value.summary.expected / trialed.value.summary.expected - 0.95) < 0.001);
  for (const amount of [-2001, Number.NaN, Infinity]) {
    const rejected = service.trial(role, 'stat-base', { character: 1205, statChanges: [{ stat: 'atkFlat', amount }] });
    assert.ok(!rejected.ok);
    assert.equal(rejected.issues[0].path, 'trial.statChanges[0].amount');
  }
  const invalid = service.trial(role, 'stat-base', {
    character: 1205,
    statChanges: [{ stat: 'atkPct', amount: 10 }],
  });
  assert.equal(invalid.ok, false);
  if (invalid.ok) return;
  assert.equal(invalid.code, 'invalid');
  assert.match(invalid.issues[0].path, /trial\.statChanges\[0\]\.stat/);
  const negative = service.trial(role, 'stat-base', {
    character: 1205,
    statChanges: [{ stat: 'critRate', amount: -1000 }],
  });
  assert.equal(negative.ok, false);
  if (negative.ok) return;
  assert.match(negative.issues[0].path, /trial\.statChanges\[0\]\.amount/);
  const member = role.rows[0].character;
  assert.ok(member);
  member.attributes = member.attributes.filter(row => row.name !== '攻击');
  assert.ok(service.create(role, { ...baseInput, id: 'missing-atk' }).ok);
  const missing = service.trial(role, 'missing-atk', {
    character: 1205,
    statChanges: [{ stat: 'atkFlat', amount: 100 }],
  });
  assert.ok(!missing.ok);
  assert.equal(missing.code, 'missing-input');
  const reopened = service.editor(role, { action: 'open', id: 'stat-base' });
  assert.equal(reopened.ok, true);
  if (!reopened.ok) return;
  assert.equal(reopened.value.revision, 1);
  rmSync(home, { recursive: true, force: true });
});

test('17.3 growth recomputes packages and leave-one-out gains, keeping independent trials on the same basis', t => {
  const { home, role, service } = harness();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const id = 'packages';
  const saved = service.create(role, {
    id,
    characters: team,
    personalIds: team,
    hits: [{ id: 'slash', damageId: '9001', skillType: '共鸣技能', skillName: '斩', canCrit: false }],
  });
  assert.ok(saved.ok);
  const file = join(combatDirectory(home), role.roleKey, `${id}.json`);
  const bytes = readFileSync(file, 'utf8');
  const attack = { trial: { character: '长离', statChanges: [{ stat: 'atkFlat', amount: 200 }] } };
  const skill = { trial: { character: 1205, skillLevels: [{ type: '共鸣技能', level: 2 }] } };
  const bonus = { trial: { character: 1205, statChanges: [{ stat: 'skillDmg', amount: 20 }] } };
  const all = service.growth(role, id, {
    variants: [attack, skill, bonus, { combine: [2, 1] }, { combine: [1, 2, 3] }, attack],
  });
  assert.ok(all.ok);
  const [a, b, c, pair, triple] = all.value.variants;
  assert.deepEqual(
    all.value.variants.map(r => r.rank),
    [3, 1, 2, 2, 1, 3],
  );
  assert.equal(a.assessment.status, 'conditional');
  assert.ok(pair.combination && triple.combination);
  assert.ok((pair.combination.interaction ?? 0) > 0);
  assert.equal(pair.combination.interaction, (pair.delta ?? 0) - ((a.delta ?? 0) + (b.delta ?? 0)));
  assert.equal(pair.combination.marginal[0].delta, pair.alternative - b.alternative);
  assert.equal(pair.combination.marginal[1].delta, pair.alternative - a.alternative);
  assert.equal(triple.combination.marginal[2].without, pair.alternative);
  assert.equal(triple.combination.marginal[2].delta, triple.alternative - pair.alternative);
  assert.ok((triple.combination.marginal[2].delta ?? 0) > (c.delta ?? 0));
  const weapon = {
    trial: { character: 1205, weapon: { id: 21000002, attack: 800, passive: { status: 'no-effect' as const } } },
  };
  const equipment = service.growth(role, id, { variants: [attack, weapon, { combine: [1, 2] }] });
  assert.ok(equipment.ok, JSON.stringify(equipment).slice(0, 400));
  assert.deepEqual(equipment.value.rebuiltCharacterIds, [1205]);
  assert.ok(
    equipment.value.variants.every(r => r.basis === 'rebuild' && r.baseline === equipment.value.baseline.expected),
  );
  const direct = service.trial(role, id, { ...weapon.trial, statChanges: attack.trial.statChanges });
  assert.ok(direct.ok);
  assert.equal(equipment.value.variants[2].alternative, direct.value.comparison.alternative.expected);
  const max = service.growth(role, id, { variants: Array.from({ length: 16 }, () => attack) });
  assert.ok(max.ok && max.value.variants.every(r => r.rank === 1 && r.delta === a.delta));
  assert.equal(service.growth(role, id, { variants: Array.from({ length: 17 }, () => attack) }).ok, false);
  assert.equal(service.growth(role, id, { variants: [] }).ok, false);
  for (const variants of [
    [attack, { combine: [1, 1] }],
    [attack, { combine: [1, 3] }, skill],
    [attack, skill, { combine: [1, 2] }, { combine: [1, 3] }],
    [skill, skill, { combine: [1, 2] }],
    [weapon, weapon, { combine: [1, 2] }],
  ]) {
    assert.equal(service.growth(role, id, { variants }).ok, false);
  }
  assert.equal(readFileSync(file, 'utf8'), bytes);
});

test('17.4 unknown chains, unmatched skills and stale personal builds stay out of rankings', t => {
  const { home, role, service } = harness();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const id = 'trust';
  assert.ok(
    service.create(role, {
      id,
      characters: team,
      personalIds: team,
      hits: [{ id: 'manual', multiplierPercent: 100, skillType: '共鸣技能', element: 2, damageType: 4 }],
    }).ok,
  );
  const attack = { trial: { character: 1205, statChanges: [{ stat: 'atkFlat', amount: 100 }] } };
  const result = service.growth(role, id, {
    variants: [
      attack,
      { trial: { character: 1205, chains: 6 } },
      { trial: { character: 1205, skillLevels: [{ type: '共鸣技能', level: 3 }] } },
      { combine: [1, 2] },
    ],
  });
  assert.ok(result.ok);
  const [, chain, manual, pair] = result.value.variants;
  assert.deepEqual(
    result.value.variants.map(row => row.rank),
    [1, null, null, null],
  );
  assert.equal(chain.assessment.status, 'insufficient-evidence');
  assert.equal(result.value.variants[0].eligibleCount, 1);
  assert.equal(result.value.variants[0].assessment.advice, 'sole-eligible-no-priority');
  assert.equal(result.value.variants[0].rankAppliesTo, 'forward-only');
  assert.equal(chain.rankAppliesTo, null);
  assert.equal(pair.eligibleCount, 0);
  assert.equal(pair.assessment.advice, 'report-only');
  assert.ok(chain.assessment.gaps.includes('unverified-chain:1205:6'));
  assert.ok(manual.assessment.gaps.some(s => s.startsWith('no-rate-lv:1205')));
  assert.ok((pair.delta ?? 0) > 0 && !pair.assessment.rankable);
  role.rows = teamRows(character('2400'), 2);
  const stale = service.growth(role, id, { variants: [attack] });
  assert.ok(stale.ok && stale.value.personalStale);
  assert.equal(stale.value.variants[0].rank, null);
  assert.ok(stale.value.variants[0].assessment.gaps.includes('personal-build-stale'));
});

test('growth compares multiple temporary variants against the saved baseline', () => {
  const { home, role, service } = harness({ rate: [10000, 20000, 30000] });
  const created = service.create(role, {
    id: 'growth',
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', damageId: '9001', skillType: '共鸣技能', skillName: '斩', hits: 1, canCrit: false }],
  });
  assert.equal(created.ok, true, created.ok ? '' : created.issues.map(item => item.detail).join('; '));
  const before = service.calculate(role, 'growth');
  assert.equal(before.ok, true);
  if (!before.ok) return;
  const growth = service.growth(role, 'growth', {
    variants: [
      { label: 'Lv3', trial: { character: 1205, skillLevels: [{ type: '共鸣技能', level: 3 }] } },
      { label: 'Lv1', trial: { character: 1205, skillLevels: [{ type: '共鸣技能', level: 1 }] } },
    ],
  });
  assert.equal(growth.ok, true, growth.ok ? '' : growth.issues.map(item => item.detail).join('; '));
  if (!growth.ok) return;
  assert.equal(growth.value.planId, 'growth');
  assert.equal(growth.value.baseline.expected, before.value.expected);
  assert.equal(growth.value.characters.find(item => item.characterId === 1205)?.source, 'personal');
  assert.equal(growth.value.variants.length, 2);
  const lv3 = growth.value.variants.find(item => item.label === 'Lv3');
  const lv1 = growth.value.variants.find(item => item.label === 'Lv1');
  assert.ok(lv3);
  assert.ok(lv1);
  assert.equal(lv3.comparable, true);
  assert.equal(lv3.conclusion, 'same-rotation-gain');
  assert.deepEqual(lv3.gain?.entries[0].changes, [{ field: 'multiplierPercent', before: 100, after: 300 }]);
  assert.equal(lv3.gain?.characters.find(c => c.id === '1205')?.expected, lv3.delta);
  assert.deepEqual(lv3.gain?.entries[0].levelChange, {
    direction: 'upgrade',
    lower: { level: 1, multiplierPercent: 100 },
    higher: { level: 3, multiplierPercent: 300 },
  });
  assert.deepEqual(lv1.gain?.entries, []);
  assert.ok((lv3.delta ?? 0) > 0);
  assert.ok(Math.abs((lv3.percent ?? 0) - 200) < 1);
  assert.equal(lv1.delta, 0);
  const after = service.calculate(role, 'growth');
  assert.equal(after.ok, true);
  if (after.ok) assert.equal(after.value.expected, before.value.expected);
  const invalid = service.growth(role, 'growth', {
    variants: [{ trial: { character: 1205, skillLevels: [{ type: '共鸣技能', level: 4 }] } }],
  });
  assert.equal(invalid.ok, false);
  rmSync(home, { recursive: true, force: true });
});

test('state ledger is exposed by service state and editor views', () => {
  const { home, role, service } = harness();
  const created = service.create(role, {
    id: 'state-check',
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', multiplierPercent: 100, element: 2, damageType: 4, hits: 1, canCrit: true }],
    edits: [
      {
        op: 'set-state-model',
        state: {
          initialResources: [{ characterId: 1205, resources: { energy: 100 } }],
          limits: [{ resource: 'energy', max: 160 }],
        },
      },
    ],
  });
  assert.equal(created.ok, true, created.ok ? '' : created.issues.map(item => item.detail).join('; '));
  const state = service.state(role, 'state-check');
  assert.equal(state.ok, true, state.ok ? '' : state.issues.map(item => item.detail).join('; '));
  if (!state.ok) return;
  assert.equal(state.value.report.ok, true);
  assert.equal(state.value.timeline.ok, true);
  assert.ok(Array.isArray(state.value.profiles));
  assert.ok(Array.isArray(state.value.stepStateSuggestions.suggestions));
  assert.ok(Array.isArray(state.value.stepStateSuggestions.warnings));
  assert.equal(typeof state.value.suggestedState.ok, 'boolean');
  const owner = state.value.report.characters.find(item => item.characterId === 1205);
  assert.equal(owner?.resources.find(item => item.resource === 'energy')?.value, 100);
  const opened = service.editor(role, { action: 'open', id: 'state-check' });
  assert.equal(opened.ok, true);
  if (opened.ok) {
    assert.equal(opened.value.state?.ok, true);
    assert.equal(opened.value.timeline?.ok, true);
    assert.equal(typeof opened.value.suggestedState?.ok, 'boolean');
    assert.ok(Array.isArray(opened.value.stepStateSuggestions?.suggestions));
  }
  rmSync(home, { recursive: true, force: true });
});

test('state suggestions evaluate loop gaps and persist through set-step-state edits', () => {
  const { home, role, service } = harness();
  const created = service.create(role, {
    id: 'loop-check',
    characters: team,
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
        canCrit: false,
      },
    ],
    edits: [
      {
        op: 'set-state-model',
        state: {
          initialResources: [{ characterId: 1205, resources: { energy: 100, concerto: 0 } }],
          limits: [
            { resource: 'energy', max: 160 },
            { resource: 'concerto', max: 100 },
          ],
        },
      },
    ],
  });
  assert.equal(created.ok, true, created.ok ? '' : created.issues.map(item => item.detail).join('; '));
  const state = service.state(role, 'loop-check');
  assert.equal(state.ok, true, state.ok ? '' : state.issues.map(item => item.detail).join('; '));
  if (!state.ok) return;
  assert.ok(state.value.profiles.some(profile => profile.characterId === 1205 && profile.rows.length >= 2));
  assert.ok(state.value.stepStateSuggestions.suggestions.length > 0);
  assert.equal(state.value.report.ok, true);
  assert.equal(state.value.suggestedState.ok, true);
  const first = state.value.stepStateSuggestions.suggestions[0];
  assert.ok(first);
  const batch = service.batch(role, 'loop-check', 1, [
    { op: 'set-step-state', roundId: first.roundId, stepId: first.stepId, state: first.state },
  ]);
  assert.equal(batch.ok, true, batch.ok ? '' : batch.issues.map(item => item.detail).join('; '));
  const after = service.state(role, 'loop-check');
  assert.equal(after.ok, true);
  if (!after.ok) return;
  assert.equal(after.value.revision, 2);
  const resources = after.value.report.characters.find(item => item.characterId === 1205)?.resources;
  assert.equal(resources?.find(item => item.resource === 'concerto')?.value, 10);
  assert.ok(
    after.value.report.characters.find(item => item.characterId === 1205)?.cooldowns.some(item => item.key === '斩'),
  );
  assert.ok(after.value.stepStateSuggestions.suggestions.length <= state.value.stepStateSuggestions.suggestions.length);
  rmSync(home, { recursive: true, force: true });
});

test('state tool compacts diagnostics and filters suggestions by query', async () => {
  const { home, lookup } = harness();
  const tool = combatTool(
    {
      async readRecord() {
        return undefined;
      },
      async modifyRecord() {
        throw new Error('unexpected write');
      },
      async deleteRecord() {
        throw new Error('unexpected delete');
      },
    },
    text,
    { home, nanoka: lookup },
  );
  const exec = { signal: new AbortController().signal };
  const created = await tool.execute(
    {
      action: 'create',
      planId: 'compact-state',
      characters: team,
      hits: [
        {
          id: 'skill',
          skillType: '共鸣技能',
          skillName: '斩',
          multiplierPercent: 100,
          element: 2,
          damageType: 4,
          hits: 1,
          canCrit: false,
        },
      ],
      edits: [
        {
          op: 'set-state-model',
          state: {
            initialResources: [{ characterId: 1205, resources: { energy: 100, concerto: 0 } }],
            limits: [
              { resource: 'energy', max: 160 },
              { resource: 'concerto', max: 100 },
            ],
          },
        },
      ],
    },
    exec,
  );
  assert.equal(created.ok, true, JSON.stringify(created).slice(0, 400));
  const state = await tool.execute({ action: 'state', planId: 'compact-state' }, exec);
  assert.equal(state.ok, true, JSON.stringify(state).slice(0, 400));
  const detail = state.detail as {
    report: { issueCount: number; issues: unknown[] };
    profiles: { rows: unknown[] }[];
    stepStateSuggestions: { suggestions: { roundId: string; matchedRows: unknown[] }[] };
  };
  assert.ok(detail.stepStateSuggestions.suggestions.length > 0);
  assert.equal(typeof detail.stepStateSuggestions.suggestions[0]?.matchedRows[0], 'string');
  assert.ok(detail.report.issueCount >= detail.report.issues.length);
  assert.ok(detail.report.issues.length <= 16);
  const filtered = await tool.execute(
    { action: 'state', planId: 'compact-state', query: { roundId: 'round-1' } },
    exec,
  );
  assert.equal(filtered.ok, true);
  const filteredDetail = filtered.detail as typeof detail;
  assert.ok(filteredDetail.stepStateSuggestions.suggestions.every(suggestion => suggestion.roundId === 'round-1'));
  rmSync(home, { recursive: true, force: true });
});

function harness(options?: { rate?: number[] }) {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-combat-'));
  const lookup: NanokaLookup = {
    character(id) {
      if (id !== 1205) return undefined;
      return {
        version: '3.8',
        lang: 'zh',
        data: {
          id: 1205,
          stats: { '0': { '90': { life: 10000, atk: 300, def: 400 } } },
          skill_trees: {
            '2': {
              skill: {
                type: '共鸣技能',
                name: '斩',
                level: {
                  '17': { name: '斩冷却时间', param: [Array.from({ length: 20 }, () => '20')] },
                  '18': { name: '回复协奏能量', param: [Array.from({ length: 20 }, () => '10')] },
                },
                damage: {
                  '9001': { element: 2, type: 4, related_property: '攻击', rate_lv: options?.rate ?? [10000, 20000] },
                  '9002': { element: 2, type: 1, related_property: '攻击', rate_lv: [5000] },
                },
              },
            },
          },
        },
      };
    },
    weapon(id) {
      if (id !== 21000001) return undefined;
      return { version: '3.8', lang: 'zh', data: { id, stats: { '0': { '90': [{ name: '攻击', value: 400 }] } } } };
    },
    sonata(id) {
      if (id !== 19) return undefined;
      return {
        version: '3.8',
        lang: 'zh',
        data: {
          id: 19,
          set: {
            '2': { desc: '暴击提升10%', param: ['10%'] },
            '3': { desc: '共鸣能量为0时，暴击提升20%', param: ['20%'] },
          },
        },
      };
    },
  };
  const role: CombatRole = {
    roleKey: roleKeyFor(['tests', 'a', '1']),
    roleName: '玩家',
    rows: teamRows(character(), 1),
    rosterAt: new Date(1).toISOString(),
  };
  const service = createCombatService({ home, nanoka: lookup, now: () => new Date('2026-06-01T00:00:00.000Z') });
  return { home, lookup, role, service };
}

test('19 personal exchanges debit the donor, preserve original builds and reject double spending', t => {
  const { home, role, lookup } = harness();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const candidates = [21020011, 21020012];
  for (const [i, row] of role.rows.entries()) {
    const c = row.character;
    assert.ok(c?.weapon);
    c.weaponType.id = i === 2 ? 1 : 2;
    c.weapon.id = candidates[i] ?? 21010011;
    c.weapon.typeId = c.weaponType.id;
    c.attributes = [
      { name: '攻击', value: String(710 + i * 110) },
      { name: '生命', value: '10000' },
      { name: '防御', value: '400' },
      { name: '暴击', value: '5%' },
      { name: '暴击伤害', value: '160%' },
      { name: '共鸣效率', value: '100%' },
    ];
    c.echoes = {
      cost: 1,
      items: [
        {
          id: 60002055,
          slot: 3,
          cost: 1,
          name: '金庭候',
          quality: 5,
          level: 25,
          sonata: { id: 34, name: '合鸣', pieces: 1 },
          mainStats: [{ name: '攻击', value: String(10 + i * 10) }],
          subStats: [],
        },
      ],
    };
  }
  const service = createCombatService({
    home,
    nanoka: {
      ...lookup,
      character(id) {
        return {
          version: '3.8',
          lang: 'zh',
          data: { id, stats: { '0': { '90': { life: 10000, atk: 300, def: 400 } } } },
        };
      },
      weapon(id) {
        return {
          version: '3.8',
          lang: 'zh',
          data: {
            id,
            effect: '暴击伤害提升10%',
            stats: { '0': { '90': [{ name: '攻击', value: id === 21020011 ? 400 : id === 21020012 ? 500 : 600 }] } },
          },
        };
      },
    },
  });
  const id = 'personal-exchange';
  const hits = team.slice(0, 2).map((ownerId, i) => ({
    id: `hit-${i}`,
    ownerId,
    skillType: '常态攻击',
    multiplierPercent: 100,
    element: 2,
    damageType: 1,
    hits: 1,
    canCrit: false,
  }));
  const saved = service.create(role, {
    id,
    characters: team,
    personalIds: team,
    rotation: { cycle: { durationSeconds: 30, repeat: 1, hits } },
  });
  assert.ok(saved.ok, JSON.stringify(saved.notices));
  const file = join(combatDirectory(home), role.roleKey, `${id}.json`);
  const bytes = readFileSync(file, 'utf8');
  const inspect = service.inspect(role, { planId: id });
  assert.ok(inspect.ok);
  assert.deepEqual(
    inspect.value.members.map(c => c.audit.status),
    ['matched', 'matched', 'matched'],
  );
  const character = 1205;
  const exchange = {
    character,
    echoSwaps: [{ slot: 3, from: { characterId: 1102, slot: 3 } }],
    cost: { unit: '材料', amount: 2 },
  };
  const weapon = { character, weaponFrom: 1102, cost: { unit: '材料', amount: 3 } };
  const result = service.growth(role, id, { variants: [{ trial: exchange }, { trial: weapon }, { combine: [1, 2] }] });
  assert.ok(result.ok, JSON.stringify(result.notices));
  assert.deepEqual(result.value.rebuiltCharacterIds, [1205, 1102]);
  const [echo, gear, both] = result.value.variants;
  assert.equal(echo.assessment.equipment?.availability, 'equipped');
  assert.deepEqual(both.assessment.equipment?.cost, { unit: '材料', amount: 5 });
  assert.deepEqual(
    gear.assessment.equipment?.loadouts.map(x => x.weaponId),
    candidates.slice().reverse(),
  );
  assert.ok(echo.gain && both.gain);
  assert.ok(echo.gain.characters.some(r => r.id === '1102' && r.expected < 0));
  assert.ok(echo.gain.characters.some(r => r.id === '1205' && r.expected > 0));
  assert.ok(Math.abs(both.gain.expected) < 0.001);
  assert.deepEqual(JSON.parse(JSON.stringify(result.value)), result.value);
  const trial = service.trial(role, id, exchange);
  assert.ok(trial.ok);
  assert.deepEqual(trial.value.comparison.gain, echo.gain);
  const mixed = service.growth(role, id, {
    variants: [{ trial: exchange }, { trial: { ...weapon, cost: { unit: '金币', amount: 10 } } }, { combine: [1, 2] }],
  });
  assert.ok(mixed.ok && mixed.value.variants[2].assessment.equipment?.cost === null);
  for (const bad of [
    { character, weaponFrom: 1301 },
    { ...exchange, cost: { unit: '材料', amount: -1 } },
    { ...exchange, echoes: [] },
    { ...weapon, weapon: null },
  ])
    assert.equal(service.trial(role, id, bad).ok, false);
  assert.equal(
    service.growth(role, id, { variants: [{ trial: exchange }, { trial: exchange }, { combine: [1, 2] }] }).ok,
    false,
  );
  assert.equal(readFileSync(file, 'utf8'), bytes);
  role.rows[0].updatedAt = 2;
  const stale = service.trial(role, id, exchange);
  assert.ok(
    stale.ok && !stale.value.assessment.rankable && stale.value.assessment.equipment?.availability === 'unverified',
  );
});

test('19 slot changes remove old lead and set effects and keep separate slots composable', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-slots-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const run = guestCombat(home, flowNanoka);
  const planId = 'slot-test';
  const saved = await run({ action: 'create', planId, characters: [1211, 1413, 1209], rotation: blindRotation() });
  assert.ok(saved.ok, JSON.stringify(saved.notices));
  const character = 1413;
  const echo = { id: 6000217, cost: 4, setId: 35, contributions: [{ stat: 'atkFlat', amount: 150, unit: 'points' }] };
  const trial = { character, echoSwaps: [{ slot: 0, echo }] };
  const response = await run({ action: 'trial', planId, trial });
  assert.ok(response.ok, JSON.stringify(response.notices));
  const gain = (response.comparison as CombatComparison).gain;
  assert.ok(gain && gain.coverage.alternative !== 'same-as-baseline');
  assert.ok(gain.coverage.baseline.entries[1].applied.some(x => x.includes('echo.6000221')));
  assert.ok(
    gain.coverage.alternative.entries.every(row =>
      row.applied.every(x => !x.includes('echo.6000221') && !x.includes('sonata.34.piece5')),
    ),
  );
  const slot = (slot: number) => ({
    trial: { character, echoSwaps: [{ slot, changes: [{ stat: 'atkFlat', amount: 50 }] }] },
  });
  const result = await run({ action: 'growth', planId, variants: [slot(3), slot(4), { combine: [1, 2] }] });
  assert.ok(result.ok, JSON.stringify(result.notices));
  const row = (result.detail as GrowthReport).variants[2];
  assert.equal(row.delta?.toFixed(2), '528.89');
  assert.equal(row.assessment.equipment?.availability, 'hypothetical');
  assert.equal(row.assessment.equipment?.cost, null);
  for (const item of [
    { ...echo, cost: 1 },
    { ...echo, setId: 1 },
    { ...echo, id: 123 },
  ])
    assert.equal(
      (await run({ action: 'trial', planId, trial: { character, echoSwaps: [{ slot: 0, echo: item }] } })).ok,
      false,
    );
});

test('same window with different hit counts reports the window gain and the cast difference', () => {
  const { home, role, service } = harness();
  const once = service.create(role, {
    id: 'once',
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', multiplierPercent: 100, element: 2, damageType: 4, hits: 1, canCrit: true }],
  });
  const twice = service.create(role, {
    id: 'twice',
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', multiplierPercent: 100, element: 2, damageType: 4, hits: 2, canCrit: true }],
  });
  assert.equal(once.ok && twice.ok, true);
  const compared = service.compare(role, 'once', 'twice');
  assert.equal(compared.ok, true);
  if (!compared.ok || !once.ok || !twice.ok) return;
  const left = service.calculate(role, 'once');
  const right = service.calculate(role, 'twice');
  assert.equal(left.ok && right.ok, true);
  if (!left.ok || !right.ok) return;
  assert.equal(left.value.windowSeconds, 120);
  assert.equal(right.value.dps, (left.value.dps ?? 0) * 2);
  assert.equal(compared.value.conclusion, 'same-window-gain');
  assert.equal(compared.value.reason, 'rotation-differs');
  assert.equal(compared.value.gain?.dps, (right.value.dps ?? 0) - (left.value.dps ?? 0));
  assert.ok(compared.value.differences.some(item => item.kind === 'hit' && item.detail.includes('hits=')));
  assert.ok(compared.value.differences.some(item => item.kind === 'round'));
  assert.ok(once.value.assumptions.some(item => item.id === 'default-enemy'));
  rmSync(home, { recursive: true, force: true });
});

test('a different enemy or a different window does not get a gain', () => {
  const { home, role, service } = harness();
  service.create(role, {
    id: 'base',
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', multiplierPercent: 100, element: 2, damageType: 4, hits: 1, canCrit: true }],
  });
  service.saveAs(role, 'base', 'enemy');
  service.saveAs(role, 'base', 'shorter');
  const enemy = service.batch(role, 'enemy', 1, [
    {
      op: 'set-enemy',
      enemy: { id: 'boss', level: 90, resistance: { 热熔: 10 } },
    },
  ]);
  assert.equal(enemy.ok, true, enemy.ok ? '' : enemy.issues.map(item => item.detail).join('; '));
  const updated = service.read(role, 'enemy');
  assert.ok(updated.ok && !updated.value.assumptions.some(item => item.id === 'default-enemy'));
  const byEnemy = service.compare(role, 'base', 'enemy');
  assert.equal(byEnemy.ok && byEnemy.value.conclusion, 'not-comparable');
  assert.equal(byEnemy.ok && byEnemy.value.reason, 'enemy-differs');
  assert.equal(byEnemy.ok && byEnemy.value.assessment.status, 'not-comparable');
  assert.equal(byEnemy.ok && byEnemy.value.gain, null);
  service.batch(role, 'shorter', 1, [{ op: 'set-timing', windowSeconds: 90, windowSource: 'stated' }]);
  const byWindow = service.compare(role, 'base', 'shorter');
  assert.equal(byWindow.ok && byWindow.value.conclusion, 'not-comparable');
  assert.equal(byWindow.ok && byWindow.value.reason, 'duration-differs');
  assert.equal(byWindow.ok && byWindow.value.gain, null);
  rmSync(home, { recursive: true, force: true });
});

test('confirmed refresh keeps the rotation and undo restores the old fingerprint', () => {
  const { home, lookup, role, service } = harness();
  const created = service.create(role, {
    id: 'skill',
    characters: team,
    personalIds: team,
    enemy: { id: 'enemy', level: 90, resistance: { 热熔: 10 } },
    hits: [{ id: 'skill', damageId: '9001', skillType: '共鸣技能', skillName: '斩', hits: 1, canCrit: true }],
  });
  assert.equal(created.ok, true, created.ok ? '' : created.issues.map(item => item.detail).join('; '));
  const labeled = service.batch(role, 'skill', 1, [
    { op: 'round', roundId: 'round-2', label: '自定义' },
    { op: 'set-conditions', conditions: ['站场'] },
  ]);
  assert.equal(labeled.ok, true, labeled.ok ? '' : labeled.issues.map(item => item.detail).join('; '));
  const before = service.calculate(role, 'skill');
  assert.equal(before.ok, true);
  if (!before.ok) return;
  const next = character();
  next.skills = [{ type: '共鸣技能', name: '斩', level: 2 }];
  role.rows = teamRows(next, 2);
  const stale = service.refresh(role, 'skill', before.value.revision, false);
  assert.equal(stale.ok, true);
  if (stale.ok) assert.equal(stale.value.personalStale, true);
  const confirmed = service.refresh(role, 'skill', before.value.revision, true);
  assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(item => item.detail).join('; '));
  const refreshed = service.calculate(role, 'skill');
  assert.equal(refreshed.ok, true);
  if (!refreshed.ok || !confirmed.ok) return;
  assert.equal(refreshed.value.personalStale, false);
  const editor = service.editor(role, { action: 'open', id: 'skill' });
  assert.ok(editor.ok);
  assert.deepEqual(editor.value.snapshot.enemies, [{ id: 'enemy', level: 90, resistance: { 热熔: 10 } }]);
  assert.ok(refreshed.value.expected > before.value.expected);
  const outline = service.read(role, 'skill');
  assert.equal(outline.ok && outline.value.rounds[1]?.steps.some(step => step.hits.length > 0), true);
  if (outline.ok) assert.ok(outline.value.rounds[1]?.steps.length);
  const undone = service.undo(role, 'skill', refreshed.value.revision);
  assert.equal(undone.ok, true);
  if (!undone.ok) return;
  assert.equal(undone.value.expected, before.value.expected);
  assert.equal(undone.value.personalStale, true);
  const file = parseRecord(readFileSync(join(combatDirectory(home), role.roleKey, 'skill.json'), 'utf8'));
  assert.equal(file.personalFingerprint === personalFingerprint(role.rows, team), false);
  assert.ok(file.history.some(item => item.baseline.plan?.rounds[1]?.label === '自定义'));
  assert.equal(file.baseline.conditions.includes('站场'), true);
  const reopened = createCombatService({ home, nanoka: lookup }).calculate(role, 'skill');
  assert.equal(reopened.ok && reopened.value.personalStale, true);
  assert.equal(reopened.ok && reopened.value.expected, before.value.expected);
  rmSync(home, { recursive: true, force: true });
});

test('illegal batch input is rejected with a path and does not change the plan', () => {
  const { home, role, service } = harness();
  service.create(role, {
    id: 'batch',
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', multiplierPercent: 100, element: 2, damageType: 4, hits: 1, canCrit: true }],
  });
  const bogus = service.batch(role, 'batch', 1, [{ op: 'bogus' }]);
  assert.equal(bogus.ok, false);
  if (!bogus.ok) {
    assert.equal(bogus.code, 'invalid');
    assert.equal(bogus.issues[0]?.path, 'edits[0].op');
  }
  const nested = service.batch(role, 'batch', 1, [{ op: 'round', roundId: 'round-1', steps: 'nope' }]);
  assert.equal(nested.ok, false);
  if (!nested.ok) assert.equal(nested.issues[0]?.path, 'edits[0].steps');
  const half = service.batch(role, 'batch', 1, [
    { op: 'set-parameter', mechanism: '不存在', parameter: '层数', value: 1 },
    { op: 'set-timing', windowSeconds: 10, windowSource: 'stated' },
  ]);
  assert.equal(half.ok, false);
  const still = service.calculate(role, 'batch');
  assert.equal(still.ok && still.value.revision, 1);
  assert.equal(still.ok && still.value.windowSeconds, 120);
  const bare = service.trial(role, 'batch', { character: 1205, weapon: { id: 1 } });
  assert.equal(bare.ok, false);
  if (!bare.ok)
    assert.equal(
      bare.issues.some(item => item.path === 'trial.weapon.attack'),
      true,
    );
  rmSync(home, { recursive: true, force: true });
});

test('inspect previews all candidate branches and uses saved stats and skill levels after roster changes', t => {
  const { home, role, service } = harness();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const preview = service.inspect(role, { characters: [1413, 1211, 1209], character: '清宵' });
  assert.ok(preview.ok);
  assert.deepEqual(JSON.parse(JSON.stringify(preview)), preview);
  const member = preview.value.members[0];
  assert.equal(member.ownerId, 1413);
  assert.equal(preview.value.excluded['1413011013'], 'multiplier-placeholder');
  const rates = Object.assign({}, ...member.candidates.map(group => group.percentByDamageId));
  assert.equal(rates['1413010010'], 30.13);
  assert.equal(rates['1413011013'], undefined);
  assert.ok(
    member.candidates.some(
      group => group.skill.type === '共鸣解放' && group.percentByDamageId['1413014003'] === 1336.01,
    ),
  );
  const listed = service.list(role);
  assert.ok(listed.ok);
  assert.deepEqual(listed.value, []);
  const input = { characters: team, personalIds: [1205] };
  assert.ok(service.create(role, { ...input, id: 'frozen', hits: [{ id: 'a', damageId: '9001' }] }).ok);
  const changed = character('3000');
  changed.skills[0].level = 2;
  role.rows = teamRows(changed, 2);
  const filter = { character: 1205, skill: '斩' };
  const frozen = service.inspect(role, { ...filter, planId: 'frozen' });
  const current = service.inspect(role, { ...filter, ...input });
  assert.ok(frozen.ok && current.ok);
  assert.deepEqual(JSON.parse(JSON.stringify(current)), current);
  assert.deepEqual(JSON.parse(JSON.stringify(frozen)), frozen);
  assert.equal(frozen.value.personalStale, true);
  assert.equal(frozen.value.members[0].stats.atk, 2000);
  assert.equal(current.value.members[0].stats.atk, 3000);
  assert.equal(frozen.value.members[0].candidates.find(g => g.damageType === 4)?.percentByDamageId['9001'], 100);
  assert.equal(current.value.members[0].candidates.find(g => g.damageType === 4)?.percentByDamageId['9001'], 200);
});

test('local counts preserve ordered steps, prior overrides, the shared template and other rounds', t => {
  const { home, role, service } = harness();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const id = 'ordered';
  const hits = ['入场', '输出', '输出', '入场'].map((step, i) => ({ step, id: `h${i}`, damageId: '9001', hits: 1 }));
  const created = service.create(role, { id, characters: team, personalIds: [1205], hits });
  assert.ok(created.ok);
  const cycle = created.value.rounds[1];
  assert.deepEqual(
    cycle.steps.map(s => s.label),
    ['入场', '输出', '入场'],
  );
  const patch = { roundId: 'round-3', hitCounts: { 'cycle-h1': 2 } };
  const trial = service.trial(role, id, { character: 1205, round: patch });
  assert.ok(trial.ok);
  assert.deepEqual(
    trial.value.summary.rounds.map(r => r.hits),
    [4, 4, 5, 4],
  );
  for (const hitCounts of [{ missing: 2 }, { 'cycle-h2': 0 }, { 'cycle-h2': 1.5 }, {}]) {
    const bad = service.batch(role, id, 1, [
      { op: 'round', ...patch },
      { op: 'round', roundId: patch.roundId, hitCounts },
    ]);
    assert.ok(!bad.ok);
    assert.match(bad.issues[0].path, /hitCounts/);
  }
  const changed = service.batch(role, id, 1, [
    { op: 'round', ...patch },
    { op: 'round', roundId: patch.roundId, hitCounts: { 'cycle-h2': 3 } },
  ]);
  assert.ok(changed.ok);
  assert.deepEqual(
    changed.value.rounds.map(r => r.hits),
    [4, 4, 7, 4],
  );
  const read = service.read(role, id);
  assert.ok(read.ok);
  assert.deepEqual(read.value.rounds[1], cycle);
  assert.equal(read.value.rounds[2].templateId, cycle.templateId);
  assert.deepEqual(
    read.value.rounds[2].steps[1].hits.map(h => h.hits),
    [2, 3],
  );
  const undo = service.undo(role, id, 2);
  assert.ok(undo.ok);
  assert.deepEqual(
    undo.value.rounds.map(r => r.hits),
    [4, 4, 4, 4],
  );
});

test('unsupported owner scopes fail before saving and characterIds filters only the intended member', t => {
  const { home, role, service } = harness();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const input = {
    id: 'scoped',
    characters: team,
    hits: team.map(ownerId => ({
      id: String(ownerId),
      ownerId,
      multiplierPercent: 100,
      element: 2,
      damageType: 4,
    })),
  };
  const effect = { id: 'crit', kind: 'critRateBonus', unit: 'percent', value: 80, source: { kind: 'manual' } } as const;
  for (const scope of [{ kind: 'character', id: 1205 }, { kind: 'hits' }]) {
    const bad = service.create(role, { ...input, effects: [{ ...effect, scope: scope as never }] });
    assert.ok(!bad.ok);
    assert.match(bad.issues[0].path, /effects\[0\]\.scope\./);
  }
  const saved = service.create(role, {
    ...input,
    effects: [{ ...effect, scope: { kind: 'global' }, characterIds: [1205] }],
  });
  assert.ok(saved.ok);
  const opened = service.editor(role, { action: 'open', id: input.id });
  assert.ok(opened.ok);
  const affected = opened.value.report.entries.filter(e =>
    e.effects.some(f => f.applied && f.kind === 'critRateBonus'),
  );
  assert.deepEqual(
    affected.map(e => e.ownerId),
    [1205, 1205, 1205, 1205],
  );
});

test('a skipped template hit exposes the reason in lossless JSON for the Agent', t => {
  const { home, service } = harness();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const guest = { roleKey: guestKey, roleName: '', rows: [] };
  const plan = {
    id: 'placeholder',
    characters: [1211, 1413, 1209],
    hits: [{ id: 'hit', damageId: '1413011013', hits: 1 }],
  };
  const missingOwner = service.create(guest, plan);
  assert.ok(!missingOwner.ok);
  assert.match(missingOwner.issues[0].detail, /ownerId 1211/);
  const saved = service.create(guest, { ...plan, hits: [{ ...plan.hits[0], ownerId: 1413 }] });
  assert.ok(saved.ok);
  const result = service.detail(guest, plan.id, 'round-1::open-hit');
  assert.ok(result.ok);
  assert.equal(result.value.status, 'skipped');
  assert.equal(result.value.baseValue, null);
  assert.equal(result.value.multiplierPercent, null);
  assert.ok((result.value.issues as { code: string }[]).some(issue => issue.code === 'multiplier-placeholder'));
  assert.deepEqual(JSON.parse(JSON.stringify(result.value)), result.value);
});

test('omitted hits stay uncounted and a same-version sonata tier is frozen', () => {
  const { home, role, service, lookup } = harness();
  const missing = service.create(role, { id: 'empty', characters: team, personalIds: team });
  assert.equal(missing.ok, false);
  if (!missing.ok) {
    assert.match(missing.issues.map(item => item.detail).join(' '), /alternate branches/);
    assert.match(missing.notices.join(' '), /9001/);
    assert.match(missing.notices.join(' '), /9002/);
  }
  assert.equal(
    readdirSync(join(combatDirectory(home), role.roleKey), { withFileTypes: true }).some(item =>
      item.name.endsWith('.json'),
    ),
    false,
  );
  const equipped = character();
  equipped.echoes = {
    cost: 4,
    items: [1, 2, 3].map(slot => ({
      id: slot,
      name: '声骸',
      cost: 1,
      quality: 5,
      level: 25,
      sonata: { id: 19, name: '无归的谬误', pieces: 3 },
      mainStats: [{ name: '攻击', value: '100' }],
      subStats: [],
    })),
  };
  role.rows = teamRows(equipped, 1);
  const created = service.create(role, {
    id: 'set',
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', multiplierPercent: 100, element: 2, damageType: 4, hits: 1, canCrit: true }],
  });
  assert.equal(created.ok, true, created.ok ? '' : created.notices.join('; '));
  const file = parseRecord(readFileSync(join(combatDirectory(home), role.roleKey, 'set.json'), 'utf8'));
  const tiers = file.baseline.characters[0]?.rebuild?.sonataTiers.map(item => item.pieces) ?? [];
  assert.deepEqual(tiers, [2, 3]);
  const mixed = createCombatService({
    home,
    nanoka: {
      ...lookup,
      weapon() {
        return {
          version: '3.9',
          lang: 'zh',
          data: { id: 21000001, stats: { '0': { '90': [{ name: '攻击', value: 400 }] } } },
        };
      },
    },
    now: () => new Date('2026-06-01T00:00:00.000Z'),
  });
  const rejected = mixed.create(role, {
    id: 'mixed',
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', multiplierPercent: 100, element: 2, damageType: 4, hits: 1, canCrit: true }],
  });
  assert.equal(rejected.ok, true);
  if (rejected.ok) assert.match(rejected.notices.join(' '), /weapon 21000001/);
  const mixedFile = parseRecord(readFileSync(join(combatDirectory(home), role.roleKey, 'mixed.json'), 'utf8'));
  assert.equal(mixedFile.baseline.characters[0]?.rebuild, undefined);
  rmSync(home, { recursive: true, force: true });
});

test('a parsed weapon passive can report a fixed-rotation gain', () => {
  const { home, role, lookup } = harness();
  const plans = createCombatService({
    home,
    nanoka: {
      ...lookup,
      weapon(id) {
        if (id !== 21000001) return undefined;
        return {
          version: '3.8',
          lang: 'zh',
          data: {
            id,
            stats: { '0': { '90': [{ name: '攻击', value: 400 }] } },
            effect: '攻击提升12%',
          },
        };
      },
    },
    now: () => new Date('2026-06-01T00:00:00.000Z'),
  });
  const created = plans.create(role, {
    id: 'weapon',
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', multiplierPercent: 100, element: 2, damageType: 4, hits: 1, canCrit: true }],
  });
  assert.equal(created.ok, true, created.ok ? '' : created.notices.join('; '));
  for (const contributions of [undefined, []]) {
    const incomplete = plans.trial(role, 'weapon', {
      character: 1205,
      weapon: { id: 21000002, attack: 800, passive: { status: 'applied', contributions } },
    });
    assert.ok(!incomplete.ok);
    assert.equal(incomplete.code, 'missing-input');
    assert.equal(incomplete.issues[0].path, 'trial.weapon.passive.contributions');
  }
  for (const [stat, unit, field] of [
    ['atkPercent', 'percent', 'stat'],
    ['basicDamageBonus', 'percent', 'stat'],
    ['atkPct', 'points', 'unit'],
  ] as const) {
    const invalid = plans.trial(role, 'weapon', {
      character: 1205,
      weapon: {
        id: 21000002,
        attack: 800,
        passive: { status: 'applied', contributions: [{ stat, unit, amount: 12 }] },
      },
    });
    assert.ok(!invalid.ok);
    assert.equal(invalid.issues[0].path, `trial.weapon.passive.contributions[0].${field}`);
  }
  const trial = plans.trial(role, 'weapon', {
    character: 1205,
    weapon: {
      id: 21000002,
      attack: 800,
      passive: { status: 'applied', contributions: [{ stat: 'atkPct', amount: 12, unit: 'percent' }] },
    },
  });
  assert.equal(trial.ok, true, trial.ok ? '' : trial.issues.map(item => item.detail).join('; '));
  if (!trial.ok) return;
  assert.equal(trial.value.comparison.conclusion, 'same-rotation-gain');
  assert.ok((trial.value.comparison.gain?.expected ?? 0) > 0);
  assert.deepEqual(trial.value.comparison.differences, []);
  const saved = plans.calculate(role, 'weapon');
  assert.equal(saved.ok && saved.value.revision, 1);
  rmSync(home, { recursive: true, force: true });
});

test('a full 105-second saved plan can trial a weapon without changing the baseline, revision or files', () => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-trial-full-'));
  try {
    const role: CombatRole = {
      roleKey: roleKeyFor(['tests', 'trial-full']),
      roleName: '玩家',
      rows: [],
      rosterAt: new Date(1_000).toISOString(),
    };
    const service = createCombatService({ home, now: () => new Date('2026-06-01T00:00:00.000Z') });
    const team = [1413, 1211, 1209];
    const created = service.create(role, {
      id: 'full105',
      characters: team,
      rotation: {
        opener: {
          durationSeconds: 30,
          hits: [{ id: 'skill', ownerId: 1413, damageId: '1413060010', hits: 2 }],
        },
        cycle: {
          durationSeconds: 25,
          repeat: 3,
          hits: [
            { id: 'skill', ownerId: 1413, damageId: '1413060010', hits: 1 },
            { id: 'tianjun', ownerId: 1413, damageId: '14130100030', hits: 1 },
          ],
        },
      },
    });
    assert.equal(created.ok, true, created.ok ? '' : created.issues.map(item => item.detail).join('; '));
    if (!created.ok) return;
    assert.equal(created.value.windowSeconds, 105);
    assert.deepEqual(
      created.value.rounds.map(round => round.durationSeconds),
      [30, 25, 25, 25],
    );
    assert.equal(created.value.revision, 1);

    const directory = combatDirectory(home);
    const file = join(directory, role.roleKey, 'full105.json');
    const bytesBefore = readFileSync(file, 'utf8');
    const baseline = service.calculate(role, 'full105');
    assert.equal(baseline.ok, true);
    if (!baseline.ok) return;
    assert.ok(baseline.value.expected > 0);
    assert.equal(baseline.value.windowSeconds, 105);
    const readBefore = service.read(role, 'full105');
    if (!readBefore.ok) throw new Error('read failed');
    const recordBefore = readRecord(directory, role.roleKey, 'full105');
    if (!recordBefore) throw new Error('missing record');
    const restored = deserializeSnapshot(serializeSnapshot(recordBefore.baseline));
    if (!restored.ok) throw new Error('snapshot failed to restore');
    assert.equal(settle(restored.snapshot).totals.expected, baseline.value.expected);

    const secondary = [{ stat: 'critRate', amount: 24.3, unit: 'percent' as const }];
    const applied = service.trial(role, 'full105', {
      character: 1413,
      weapon: {
        id: 21000002,
        attack: 800,
        secondary,
        passive: { status: 'applied', contributions: [{ stat: 'atkPct', amount: 12, unit: 'percent' }] },
      },
    });
    assert.equal(applied.ok, true, applied.ok ? '' : applied.issues.map(item => item.detail).join('; '));
    if (!applied.ok) return;
    assert.equal(applied.value.comparison.conclusion, 'same-rotation-gain');
    assert.equal(applied.value.comparison.baseline.expected, baseline.value.expected);
    assert.notEqual(applied.value.comparison.alternative.expected, baseline.value.expected);
    assert.ok(applied.value.comparison.gain);
    assert.equal(
      applied.value.comparison.gain?.expected,
      applied.value.comparison.alternative.expected - baseline.value.expected,
    );
    assert.ok(applied.notices.some(notice => /weapon passive counted as static contributions/.test(notice)));
    assert.equal(applied.value.summary.revision, 1);
    assert.equal(JSON.parse(bytesBefore).baseline.plan.rounds.length, 4);

    const noEffect = service.trial(role, 'full105', {
      character: 1413,
      weapon: { id: 21000002, attack: 800, secondary, passive: { status: 'no-effect' } },
    });
    assert.equal(noEffect.ok, true, noEffect.ok ? '' : noEffect.issues.map(item => item.detail).join('; '));
    if (!noEffect.ok) return;
    assert.ok(noEffect.notices.some(notice => /no static effect/.test(notice)));
    assert.ok(!noEffect.value.assessment.gaps.some(gap => gap.includes('weapon:passive:no-effect')));
    const conditional = service.trial(role, 'full105', {
      character: 1413,
      weapon: { id: 21000002, attack: 800, secondary, passive: { status: 'conditional-only' } },
    });
    assert.equal(conditional.ok, true, conditional.ok ? '' : conditional.issues.map(item => item.detail).join('; '));
    if (!conditional.ok) return;
    assert.ok(conditional.notices.some(notice => /conditional-only.*excluded/.test(notice)));
    assert.ok(
      !conditional.value.assessment.rankable && conditional.value.assessment.reasons.includes('conditional-equipment'),
    );
    assert.equal(conditional.value.comparison.alternative.expected, noEffect.value.comparison.alternative.expected);
    assert.ok(applied.value.comparison.alternative.expected > noEffect.value.comparison.alternative.expected);

    const rejected = service.trial(role, 'full105', {
      character: 1413,
      weapon: {
        id: 21000002,
        attack: 800,
        secondary,
        passive: {
          status: 'conditional-only',
          contributions: [{ stat: 'atkPct', amount: 12, unit: 'percent' }],
        },
      },
    });
    assert.equal(rejected.ok, false);
    if (!rejected.ok) {
      assert.equal(rejected.code, 'invalid');
      assert.equal(rejected.issues[0]?.path, 'trial.weapon.passive.contributions');
    }

    const opened = service.editor(role, { action: 'open', id: 'full105' });
    assert.equal(opened.ok, true);
    if (opened.ok) {
      const plan = opened.value.snapshot.plan;
      assert.ok(plan);
      const draft: CombatDraft = {
        id: opened.value.id ?? 'full105',
        revision: opened.value.revision ?? 1,
        name: opened.value.name,
        team,
        personalIds: [],
        plan: structuredClone(plan),
        edits: [],
        trials: [
          {
            character: 1413,
            weapon: {
              id: 21000002,
              attack: 800,
              secondary,
              passive: { status: 'applied', contributions: [{ stat: 'atkPct', amount: 12, unit: 'percent' }] },
            },
          },
        ],
      };
      const preview = service.editor(role, { action: 'preview', draft });
      assert.equal(preview.ok, true, preview.ok ? '' : preview.issues.map(item => item.detail).join('; '));
      if (preview.ok) {
        assert.notEqual(preview.value.report.totals.expected, baseline.value.expected);
        assert.equal(preview.value.revision, 1);
      }
      const afterDiscard = service.editor(role, { action: 'open', id: 'full105' });
      assert.equal(afterDiscard.ok, true);
      if (afterDiscard.ok) {
        assert.equal(afterDiscard.value.report.totals.expected, baseline.value.expected);
        assert.equal(afterDiscard.value.revision, 1);
      }
    }

    assert.equal(readFileSync(file, 'utf8'), bytesBefore);
    assert.deepEqual(readdirSync(join(directory, role.roleKey)), ['full105.json']);
    const readAfter = service.read(role, 'full105');
    assert.deepEqual(readAfter, readBefore);
    const savedAfter = service.calculate(role, 'full105');
    assert.equal(savedAfter.ok && savedAfter.value.expected, baseline.value.expected);
    assert.equal(savedAfter.ok && savedAfter.value.revision, 1);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('offline templates cover every catalog member with legal slots and matching max skill levels', () => {
  const service = createCombatService();
  const role = { roleKey: guestKey, roleName: '', rows: [] };
  const ids = [...templates.keys()];
  for (let i = 0; i < ids.length; i += 3) {
    const group = [ids[i], ids[(i + 1) % ids.length], ids[(i + 2) % ids.length]];
    const prepared = service.editor(role, { action: 'prepare', team: group });
    assert.ok(prepared.ok, JSON.stringify(prepared.ok ? null : prepared.issues));
    assert.equal(prepared.value.snapshot.provenance.personal, null);
    for (const c of prepared.value.snapshot.characters) {
      assert.equal(c.level, 90);
      assert.equal(c.chains, 0);
      assert.equal(c.rebuild?.nodes.length, 8);
      assert.ok(c.template && c.rebuild?.weapon?.attack, c.name);
      assert.equal(
        c.template.slots.reduce((sum, s) => sum + s.cost, 0),
        12,
      );
      assert.equal(c.rebuild.echoes[0].id, c.template.slots[0].id);
      for (const tier of c.rebuild.sonataTiers) {
        assert.ok(c.template.slots.filter(s => s.setId === tier.setId).length >= tier.pieces);
        for (const part of tier.contributions)
          if (part.stat.startsWith('elementDmg:')) assert.equal(part.stat, `elementDmg:${c.element}`);
      }
      if (c.id === 1507) assert.ok(c.rebuild.echoes[0].contributions.some(s => s.stat === 'heavyDmg' && s.amount > 0));
      assert.equal(new Set(c.rebuild.echoes.map(e => e.id)).size, 5);
      const rolls = c.rebuild.echoes.flatMap(e => e.contributions.filter(p => p.origin.endsWith(':sub')));
      assert.equal(rolls.length, 14);
      for (const sub of c.template.substats)
        assert.equal(rolls.filter(r => r.stat === sub.stat && r.amount === sub.value).length, sub.count);
      assert.ok(
        prepared.value.options?.some(
          h => h.ownerId === c.id && h.multiplier.kind === 'rate_lv' && h.multiplier.index === 9,
        ),
        c.name,
      );
      assert.ok(c.build.stats.atk > 0 && Number.isFinite(c.build.stats.hp));
      if (c.id === 1512)
        assert.ok(c.rebuild.weapon.passive.contributions.some(p => p.stat === 'hpPct' && p.amount === 12));
      if (c.id === 1409)
        assert.equal(
          c.rebuild.echoes[0].contributions.filter(p => p.stat === 'elementDmg:气动').reduce((n, p) => n + p.amount, 0),
          20,
        );
    }
  }
});

test('guest and underlevelled accounts default to identical builds; switch, refresh and undo affect only selected members', async t => {
  const { home, role } = harness();
  const priorHome = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  t.after(() => {
    if (priorHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = priorHome;
    rmSync(home, { recursive: true, force: true });
  });
  const guest = { roleKey: guestKey, roleName: '', rows: [] };
  const service = createCombatService({ home });
  role.rows = teamRows({ ...character(), level: 30 }, 1).slice(0, 1);
  const input = {
    id: 'mix',
    characters: team,
    hits: [{ id: 'skill', ownerId: 1205, damageId: '1205005001', hits: 1 }],
  };
  const signedOut = combatTool(
    {
      async readRecord() {
        return undefined;
      },
      async modifyRecord() {
        throw Error('write');
      },
      async deleteRecord() {
        throw Error('delete');
      },
    },
    text,
    { home },
  );
  const exec = { signal: new AbortController().signal };
  const { id, ...args } = input;
  assert.ok((await signedOut.execute({ action: 'create', ...args, planId: id }, exec)).ok);
  assert.equal(service.read(role, 'mix').ok, false);
  assert.ok(service.create(role, input).ok);
  const open = (r: CombatRole) => {
    const v = createCombatService({ home }).editor(r, { action: 'open', id: 'mix' });
    assert.ok(v.ok);
    return v.value;
  };
  const initial = open(guest);
  assert.ok(initial.report.totals.expected > 0);
  const inspected = await signedOut.execute({ action: 'inspect', planId: id, query: { character: '长离' } }, exec);
  assert.ok(inspected.ok);
  const detail = inspected.detail as { members: { stats: Record<string, number> }[] };
  assert.deepEqual(
    detail.members.map(member => member.stats),
    [initial.snapshot.characters[0].build.stats],
  );
  assert.deepEqual(open(role).snapshot.characters, initial.snapshot.characters);
  assert.equal(open(role).report.totals.expected, initial.report.totals.expected);
  assert.equal(service.sources(role, 'mix', 1, [1102]).ok, false);
  assert.ok(service.sources(role, 'mix', 1, [1205]).ok);
  const mixed = open(role);
  assert.equal(mixed.snapshot.characters[0].level, 30);
  assert.ok(mixed.report.totals.expected < initial.report.totals.expected);
  assert.deepEqual(mixed.snapshot.characters.slice(1), initial.snapshot.characters.slice(1));
  role.rows = teamRows(character('3500'), 2);
  assert.ok(service.refresh(role, 'mix', 2, true).ok);
  assert.equal(open(role).snapshot.characters[0].build.stats.atk, 3500);
  assert.deepEqual(open(role).snapshot.characters.slice(1), initial.snapshot.characters.slice(1));
  assert.ok(service.undo(role, 'mix', 3).ok);
  assert.equal(open(role).report.totals.expected, mixed.report.totals.expected);
  assert.ok(service.sources(role, 'mix', 4, []).ok);
  assert.equal(open(role).report.totals.expected, initial.report.totals.expected);
  assert.ok(service.undo(role, 'mix', 5).ok);
  assert.equal(open(role).snapshot.characters[0].level, 30);
  assert.ok(service.sources(role, 'mix', 6, [1205, 1102]).ok);
  const kept = open(role);
  assert.equal(kept.snapshot.characters[0].level, 30);
  assert.equal(kept.stale, true);
  assert.ok(service.refresh(role, 'mix', 7, true).ok);
  assert.equal(open(role).stale, false);
  assert.equal(open(guest).revision, 1);
  const updated = await signedOut.execute(
    { action: 'round', planId: id, revision: 1, round: { roundId: 'round-1', hitCounts: { 'open-skill': 2 } } },
    exec,
  );
  assert.ok(updated.ok);
  assert.equal(open(guest).report.totals.hits, 5);
});

test('Web and Agent share three-member plans, trial offers and revision protection', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-editor-'));
  const original = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  const controller = new AbortController();
  const { signal } = controller;
  t.after(() => {
    controller.abort();
    if (original === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = original;
    rmSync(home, { recursive: true, force: true });
  });
  const role = { id: 'a/1', serverId: 'a', roleId: '1', roleName: 'test' };
  const grant: Grant = { token: 'test', deviceId: 'test', roles: [role], selected: role.id, account: { id: 'test' } };
  const rows = teamRows(character(), 1000);
  saveSnapshot(
    grant,
    role,
    {
      roster: rows.map(({ id, name }) => ({ id, name, error: { code: 'not-loaded' as const } })),
      order: team,
      characters: rows.map(row => row.character),
      failures: [],
    },
    1000,
  );
  const credentials = {
    async readRecord() {
      return { kind: 'grant' as const, payload: grant };
    },
    async modifyRecord() {
      throw Error('mutation');
    },
    async deleteRecord() {
      throw Error('mutation');
    },
  };
  const editor = createEditor(credentials, signal);
  const tool = combatTool(credentials, text, { home });
  async function library() {
    const result = await editor({ action: 'library' }, signal);
    assert.ok(result.ok);
    return result.value as Library;
  }
  const { roleKey } = await library();
  const call = async (payload: Record<string, unknown>) => {
    const v = await editor({ roleKey, ...payload }, signal);
    assert.ok(v.ok, JSON.stringify(v.ok ? [] : v.issues));
    return v.value as EditorState;
  };
  for (const members of [[1205], [1205, 1102], [1205, 1102, 1205], [...team, 1102]])
    assert.equal((await editor({ roleKey, action: 'prepare', team: members }, signal)).ok, false);
  await assert.rejects(tool.execute({ action: 'create', characters: [1205, 1102] }, { signal }));
  const coefficientPlan = await tool.execute(
    {
      action: 'create',
      planId: 'coefficients',
      characters: team,
      personalIds: team,
      hits: [
        { id: 'break', formula: 'tune' },
        { id: 'status', status: { name: 'electro', layers: 2, burstLayers: 1 } },
        { id: 'extra', formula: 'tune', tuneKind: 'additional', element: 2, multiplierPercent: 109.35 },
      ],
      effects: [
        {
          id: 'unison',
          kind: 'unisonBoonLayer',
          unit: 'layers',
          value: 2,
          scope: { kind: 'global' },
          source: { kind: 'manual' },
          damageTypes: ['tune'],
        },
      ],
    },
    { signal },
  );
  assert.ok(coefficientPlan.ok);
  const coefficients = await call({ action: 'open', id: 'coefficients' });
  const [execution, status, extra] = coefficients.report.entries;
  assert.equal(execution.tuneKind, 'execution');
  assert.equal(extra.tuneKind, 'additional');
  assert.equal(extra.zones?.unison, 1.06);
  assert.equal(execution.element, 'physical');
  assert.equal(execution.baseValue, 10027.001);
  assert.equal(execution.multiplierPercent, 1600);
  assert.equal(execution.zones?.unison, 1.06);
  assert.equal(status.element, '导电');
  assert.equal(status.multiplierPercent, 140.65);
  assert.equal(status.zones?.unison, 1);
  assert.equal(status.perHit?.crit, null);
  const invalid = await tool.execute(
    {
      action: 'create',
      planId: 'out-of-range',
      characters: team,
      personalIds: team,
      hits: [{ id: 'status', status: { name: 'aero', layers: 13 } }],
    },
    { signal },
  );
  assert.equal(invalid.ok, false);
  const blank = await call({ action: 'prepare', team });
  const plan = blank.snapshot.plan;
  assert.ok(plan);
  assert.equal(plan.team.length, 3);
  assert.equal(plan.timing.windowSeconds, 120);
  const [enemy] = blank.snapshot.enemies;
  assert.equal(enemy.level, 100);
  assert.deepEqual(enemy.resistance, { 冷凝: 20, 热熔: 20, 导电: 20, 气动: 20, 衍射: 20, 湮灭: 20, physical: 20 });
  plan.templates[0].steps = [{ kind: 'combo', id: 'cast', hits: [hit(100)] }];
  const draft: CombatDraft = { team, plan, name: 'sample', edits: [], trials: [] };
  const saved = await call({ action: 'save', draft });
  const planId = saved.id;
  assert.ok(planId);
  const base = saved.report.totals.expected;
  assert.ok(base > 0);
  const agent = await tool.execute({ action: 'calculate', planId }, { signal });
  assert.ok(agent.summary && typeof agent.summary === 'object' && 'expected' in agent.summary);
  assert.equal(agent.summary.expected, base);
  const trial = await tool.execute({ action: 'trial', planId, trial: { character: 1205, chains: 3 } }, { signal });
  assert.ok(trial.ok);
  const offer = (await library()).trial;
  assert.equal(offer?.id, planId);
  const local = { ...draft, id: planId, revision: 1, trials: [{ character: 1205, chains: 3 }] };
  const preview = await call({ action: 'preview', draft: local });
  assert.equal(preview.snapshot.characters[0].chains, 3);
  assert.equal((await call({ action: 'open', id: planId })).snapshot.characters[0].chains, 0);
  const webDraft = structuredClone({ ...draft, id: planId, revision: 1 });
  const third = webDraft.plan.rounds[2];
  delete third.templateId;
  third.steps = [{ kind: 'combo', id: 'cast', hits: [hit(200)] }];
  const web = await call({ action: 'preview', draft: webDraft });
  const edited = await tool.execute(
    {
      action: 'round',
      planId,
      revision: 1,
      round: { roundId: 'round-3', steps: third.steps },
    },
    { signal },
  );
  assert.ok(edited.ok);
  const conflict = await editor({ roleKey, action: 'save', draft: local }, signal);
  assert.equal(!conflict.ok && conflict.code, 'stale-revision');
  const latest = await call({ action: 'open', id: planId });
  assert.equal(latest.report.totals.expected, web.report.totals.expected);
  assert.equal(latest.report.turns[1].summary.expected, base / 2);
  assert.ok(latest.report.turns[2].summary.expected > base / 2);
  const restored = await call({ action: 'undo', id: planId, revision: 2 });
  assert.equal(restored.report.totals.expected, base);
  const copy = await call({ action: 'copy', draft: { ...local, revision: 3 } });
  assert.notEqual(copy.id, planId);
  assert.equal(copy.snapshot.characters[0].chains, 3);
  assert.equal((await call({ action: 'open', id: planId })).revision, 3);
});
test('a role lock keeps two writers from committing the same revision', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wuwa-lock-'));
  const key = roleKeyFor(['lock']);
  const worker = new Worker(
    `import { withRoleLock } from ${JSON.stringify(new URL('../src/host/combat/record-store.ts', import.meta.url).href)};
     import { parentPort, workerData } from 'node:worker_threads';
     withRoleLock(workerData.dir, workerData.key, () => {
       parentPort.postMessage('held');
       const start = Date.now();
       while (Date.now() - start < 250) {}
     });
     parentPort.postMessage('done');`,
    { eval: true, execArgv: ['--experimental-strip-types'], workerData: { dir, key } },
  );
  const held = new Promise((resolve, reject) => {
    worker.once('message', resolve);
    worker.once('error', reject);
  });
  assert.equal(await held, 'held');
  const started = Date.now();
  withRoleLock(dir, key, () => undefined);
  assert.ok(Date.now() - started >= 150);
  await new Promise((resolve, reject) => {
    worker.on('exit', resolve);
    worker.on('error', reject);
  });
  rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------------------------
// Stage 13: compact ordered moves/actions -> derived verified instances (13.1 / 13.2)

const REAL_FLOW_FIXTURE = JSON.parse(
  readFileSync(new URL('./combat-moves-real-3.8-zh.json', import.meta.url), 'utf8'),
) as {
  Qingxiao: { id: number; name: string; version: string; lang: string; data: unknown };
  Daniya: { id: number; name: string; version: string; lang: string; data: unknown };
};
const CHAIN_FLOW_FIXTURE = JSON.parse(
  readFileSync(new URL('./combat-flow-moves-3.8-zh.json', import.meta.url), 'utf8'),
) as {
  Zhezhi: { id: number; name: string; version: string; lang: string; data: unknown };
  Lingyang: { id: number; name: string; version: string; lang: string; data: unknown };
};
const flowNanoka: NanokaLookup = {
  character(id) {
    if (id === 1413) return REAL_FLOW_FIXTURE.Qingxiao;
    if (id === 1211) return REAL_FLOW_FIXTURE.Daniya;
    if (id === 1105) return CHAIN_FLOW_FIXTURE.Zhezhi;
    if (id === 1104) return CHAIN_FLOW_FIXTURE.Lingyang;
    return undefined;
  },
  weapon() {
    return undefined;
  },
  sonata() {
    return undefined;
  },
};

function flowRole(name: string): CombatRole {
  return { roleKey: roleKeyFor(['flow', name]), roleName: '玩家', rows: [] };
}

function applied(effect: { applied: boolean; rule?: { definitionId: string }; value: number }, definitionId: string) {
  return effect.applied && effect.rule?.definitionId === definitionId;
}

function entryEffects(report: ReturnType<typeof settle>, entryId: string, definitionId: string) {
  const entry = report.entries.find(item => item.entryId === entryId);
  return entry?.effects.filter(effect => applied(effect, definitionId)) ?? [];
}

function mainFlowHits(offset: Partial<CompactHit> = {}): CompactHit[] {
  return [
    { id: 'daniya-outro', ownerId: 1211, action: 'outro', mode: '共鸣模态·集谐', step: 'daniya-outro' },
    { id: 'qingxiao-intro', ownerId: 1413, action: 'intro', step: 'qingxiao-intro' },
    { id: 'hit1', ownerId: 1413, move: '普攻·弦剑第一段伤害', step: 'hit1' },
    {
      id: 'offset',
      ownerId: 1413,
      action: 'apply',
      effect: '集谐·偏移',
      basis: '清宵技能为敌人附加集谐·偏移',
      step: 'offset',
      ...offset,
    },
    { id: 'hit2', ownerId: 1413, move: '普攻·弦剑第二段伤害', step: 'hit2' },
    { id: 'moning-intro', ownerId: 1209, action: 'intro', step: 'moning-intro' },
    { id: 'qingxiao-reintro', ownerId: 1413, action: 'intro', step: 'qingxiao-reintro' },
    { id: 'hit3', ownerId: 1413, move: '普攻·弦剑第三段伤害', step: 'hit3' },
  ];
}

function blindRotation() {
  const hits: CompactHit[] = [
    { id: 'outro', ownerId: 1211, action: 'outro', mode: '共鸣模态·集谐' },
    { id: 'intro', ownerId: 1413, action: 'intro' },
    { id: 'first', ownerId: 1413, move: '普攻·弦剑第一段伤害', displayHits: true },
    { id: 'offset', ownerId: 1413, action: 'apply', effect: '集谐·偏移', basis: '清宵技能为敌人附加集谐·偏移' },
    { id: 'second', ownerId: 1413, move: '普攻·弦剑第二段伤害', displayHits: true },
    { id: 'leave', ownerId: 1209, action: 'switch' },
    { id: 'return', ownerId: 1413, action: 'switch' },
    { id: 'last', ownerId: 1413, move: '普攻·弦剑第一段伤害', displayHits: true },
  ];
  return { cycle: { durationSeconds: 30, repeat: 1, hits } };
}

function guestCombat(home: string, lookup?: NanokaLookup) {
  const tool = combatTool(
    {
      async readRecord() {
        return undefined;
      },
      async modifyRecord() {
        throw Error('unexpected credential write');
      },
      async deleteRecord() {
        throw Error('unexpected credential deletion');
      },
    },
    text,
    { home, nanoka: lookup },
  );
  const exec = { signal: new AbortController().signal };
  return (args: Record<string, unknown>) => tool.execute(args, exec);
}

test('14.1 the 30s blind rotation saves once, retains both switches and replays six hits offline', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-blind-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const run = guestCombat(home, flowNanoka);
  const planId = 'blind';
  const input = { planId, characters: [1211, 1413, 1209], rotation: blindRotation() };
  await assert.rejects(run({ action: 'validate', rotation: input.rotation }), /characters/);
  await assert.rejects(run({ action: 'create', rotation: input.rotation }), /characters/);
  const preview = await run({ action: 'validate', ...input });
  assert.ok(preview.ok, JSON.stringify(preview.notices));
  assert.deepEqual((await run({ action: 'list' })).plans, []);
  const summary = preview.summary as PlanPreview['summary'];
  assert.equal(summary.windowSeconds, 30);
  assert.equal(summary.hits, 6);
  assert.equal(summary.skipped, 0);
  assert.equal(summary.expected.toFixed(2), '11722.41');
  assert.ok((await run({ action: 'create', ...input })).ok);

  // A new tool without the move cache must replay the persisted snapshot on its own.
  const offline = guestCombat(home);
  const saved = (await offline({ action: 'list' })).plans as PlanOutline[];
  assert.deepEqual(
    saved.map(plan => [plan.id, plan.revision]),
    [[planId, 1]],
  );
  const file = join(combatDirectory(home), guestKey, `${planId}.json`);
  const before = readFileSync(file, 'utf8');
  const trial = { character: 1413, statChanges: [{ stat: 'atkFlat', amount: 100 }] };
  const result = await offline({ action: 'trial', planId, trial });
  assert.ok(result.ok, JSON.stringify(result.notices));
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
  const comparison = result.comparison as CombatComparison;
  assert.equal(comparison.conclusion, 'same-rotation-gain');
  assert.equal(comparison.baseline.expected.toFixed(2), '11722.41');
  assert.equal(comparison.alternative.expected.toFixed(2), '12251.30');
  assert.equal(comparison.gain?.expected.toFixed(2), '528.89');
  assert.equal(comparison.gain?.coverage.alternative, 'same-as-baseline');
  assert.deepEqual(
    comparison.gain?.coverage.baseline.entries.map(e => [
      e.hits,
      e.applied.some(id => id.includes('daniya.outro')),
      e.applied.filter(id => id.includes('weapon.21020106')).length,
    ]),
    [
      [2, true, 0],
      [2, true, 1],
      [2, false, 1],
    ],
  );
  const down = await offline({
    action: 'trial',
    planId,
    trial: { character: 1413, skillLevels: [{ type: '常态攻击', level: 9 }] },
  });
  assert.ok(down.ok);
  const gain = (down.comparison as CombatComparison).gain;
  assert.ok(gain);
  assert.equal(gain.forward.percent?.toFixed(2), '-7.01');
  assert.equal(gain.reverse.percent?.toFixed(2), '7.54');
  assert.equal(gain.reverse.from.toFixed(2), '10900.96');
  assert.deepEqual(gain.entries[0].levelChange, {
    direction: 'downgrade',
    lower: { level: 9, multiplierPercent: 28.02 },
    higher: { level: 10, multiplierPercent: 30.13 },
  });
  assert.deepEqual(comparison.gain?.entries[0].changes, [{ field: 'atk', before: 2221, after: 2321 }]);
  const growth = await offline({ action: 'growth', planId, variants: [{ trial }] });
  assert.ok(growth.ok);
  assert.equal((growth.detail as GrowthReport).variants[0].percent?.toFixed(2), '4.51');
  assert.deepEqual((growth.detail as GrowthReport).variants[0].gain, comparison.gain);
  assert.deepEqual(JSON.parse(JSON.stringify(growth)), growth);
  const combined = await offline({
    action: 'growth',
    planId,
    variants: [
      { trial },
      { trial: { character: 1413, statChanges: [{ stat: 'critDmg', amount: 10 }] } },
      { combine: [1, 2] },
    ],
  });
  assert.ok(combined.ok);
  assert.deepEqual(JSON.parse(JSON.stringify(combined)), combined);
  const [flat, crit, packageRow] = (combined.detail as GrowthReport).variants;
  assert.deepEqual([flat.rankGroup, flat.eligibleCount, flat.assessment.advice], ['single', 2, 'conditional-ranking']);
  assert.deepEqual([packageRow.rankGroup, packageRow.eligibleCount], ['combination', 1]);
  assert.equal(packageRow.combination?.marginal[1].without, flat.alternative);
  assert.ok(packageRow.alternative > Math.max(flat.alternative, crit.alternative));
  assert.ok('assessment' in result);
  assert.deepEqual(result.assessment, flat.assessment);
  assert.equal(readFileSync(file, 'utf8'), before);
  const plan = (await offline({ action: 'read', planId })).plan as PlanOutline;
  assert.equal(plan.revision, 1);
  const full = (await offline({ action: 'read', planId, query: { roundId: 'round-1' } })).plan as PlanOutline;
  const compact = plan.team[1].template as { leadEcho?: { id: number }; buildDetailsOmitted?: boolean };
  assert.ok(compact.buildDetailsOmitted);
  assert.equal(compact.leadEcho?.id, 6000221);
  assert.equal(full.team[1].template?.slots.length, 5);
  assert.equal(full.team[1].template?.slots[0].id, compact.leadEcho?.id);
  const actions = plan.rounds[0].steps.flatMap(step => step.actions ?? []);
  assert.deepEqual(
    actions.map(a => [a.id, a.action, a.characterId]),
    [
      ['outro', 'outro', 1211],
      ['intro', 'intro', 1413],
      ['first', 'skill', 1413],
      ['offset', 'apply', 1413],
      ['second', 'skill', 1413],
      ['leave', 'switch', 1209],
      ['return', 'switch', 1413],
      ['last', 'skill', 1413],
    ],
  );
  assert.equal(actions[0].mode, '共鸣模态·集谐');
  assert.equal(actions[3].effect, '集谐·偏移');
  assert.equal(actions[3].basis, '清宵技能为敌人附加集谐·偏移');
  assert.equal(actions[7].moveId, actions[2].moveId);
  assert.ok(plan.mechanisms.every(m => m.origin === 'derived' && m.condition.status === 'assumed'));
  const replay = (await offline({ action: 'calculate', planId })).summary as PlanPreview['summary'];
  assert.equal(replay.expected, summary.expected);
  const rows = [];
  for (const hit of plan.rounds[0].steps.flatMap(step => step.hits)) {
    const entryId = `round-1::${hit.id}`;
    const { detail } = await offline({ action: 'detail', planId, entryId });
    const entry = detail as {
      hits: number;
      total: { expected: number };
      effects: { id: string; value: number; applied: boolean }[];
    };
    const applied = entry.effects.filter(e => e.applied);
    rows.push([
      entry.hits,
      entry.total.expected.toFixed(2),
      applied.filter(e => e.id.includes('daniya.outro.all-damage')).map(e => e.value),
      applied.filter(e => e.id.includes('weapon.21020106.offset-stack-bonus')).map(e => e.value),
    ]);
  }
  assert.deepEqual(rows, [
    [2, '2767.42', [15], []],
    [2, '5666.74', [40], [11.2]],
    [2, '3288.25', [], [11.2]],
  ]);
});

test('14.2 validate explains the actual per-action bonuses and their frozen evidence before saving', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-explain-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const run = guestCombat(home, flowNanoka);
  const rotation = blindRotation();
  const input = { action: 'validate', characters: [1211, 1413, 1209], rotation };
  const result = await run(input);
  assert.ok(result.ok, JSON.stringify(result.notices));
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result, 'DSH requires lossless JSON for preview sources');
  const detail = result.detail as PlanPreview['detail'];
  const daniya = 'daniya.outro.all-damage:1211';
  const weapon = 'weapon.21020106.offset-stack-bonus:1413';
  const set = 'sonata.34.piece5:1413';
  const echo = 'echo.6000221.offset:1413';
  const offset = [
    [weapon, 'damageBonus', 11.2],
    [set, 'critDamageBonus', 20],
    [set, 'damageBonus', 30],
    [echo, 'damageBonus', 10],
  ];
  assert.deepEqual(
    detail.entries.map(row => [row.actionId, row.ownerId, row.hits, row.expected?.toFixed(2)]),
    [
      ['first', 1413, 2, '2767.42'],
      ['second', 1413, 2, '5666.74'],
      ['last', 1413, 2, '3288.25'],
    ],
  );
  assert.deepEqual(
    detail.entries.map(row => row.applied.map(e => [e.instanceId, e.kind, e.value]).sort()),
    [[[daniya, 'damageAmplify', 15]], [[daniya, 'damageAmplify', 40], ...offset].sort(), offset.sort()],
  );
  assert.ok(detail.entries.every(row => row.applied.every(e => e.unit === 'percent')));
  assert.equal(detail.sources[daniya].coverageMode, 'ideal-flow');
  assert.equal(detail.sources[daniya].expiresOnTargetSwitch, true);
  assert.equal(detail.sources[daniya].ref, 'character/1211');
  assert.ok(detail.sources[daniya].refs.includes('skill_trees.8'));
  assert.match(detail.sources[daniya].quote, /集谐·偏移/);
  assert.equal(detail.sources[weapon].ref, 'weapon/21020106');
  assert.equal(detail.sources[weapon].version, '3.8');
  assert.deepEqual((await run({ action: 'list' })).plans, []);

  delete rotation.cycle.hits[0].mode;
  const missing = await run(input);
  const partial = missing.detail as PlanPreview['detail'];
  assert.ok(partial.entries.every(row => row.applied.every(e => e.instanceId !== daniya)));
  assert.ok((missing.summary as PlanPreview['summary']).gaps.some(gap => gap.detail.includes('缺少模态')));
});

test('14.2 validate keeps skipped hits distinct from zero damage and explains the missing input', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-skipped-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const result = await guestCombat(
    home,
    flowNanoka,
  )({
    action: 'validate',
    characters: [1211, 1413, 1209],
    enemy: {
      id: 'enemy',
      level: 100,
      resistance: { 冷凝: 20, 热熔: 20, 导电: 20, 气动: 20, 衍射: 20, 湮灭: 20, physical: 20 },
    },
    rotation: { cycle: { durationSeconds: 30, repeat: 1, hits: [{ id: 'tune', ownerId: 1413, formula: 'tune' }] } },
  });
  assert.ok(result.ok, JSON.stringify(result.notices));
  const [entry] = (result.detail as PlanPreview['detail']).entries;
  assert.equal(entry.status, 'skipped');
  assert.equal(entry.expected, null);
  assert.deepEqual(entry.applied, []);
  assert.ok(entry.issues?.some(issue => issue.code === 'missing-input' && issue.path.endsWith('.tuneCoefficient')));
});

test('14.2 validate marks truncated entries without shrinking totals or confusing repeated round IDs', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-long-preview-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const rotation = blindRotation();
  rotation.cycle.repeat = 16;
  const result = await guestCombat(home, flowNanoka)({ action: 'validate', characters: [1211, 1413, 1209], rotation });
  assert.ok(result.ok, JSON.stringify(result.notices));
  const detail = result.detail as PlanPreview['detail'];
  assert.equal((result.summary as PlanPreview['summary']).hits, 96);
  assert.equal(detail.entryCount, 48);
  assert.ok(detail.entriesTruncated && detail.entriesTruncated > 0);
  assert.equal(detail.entries.length + detail.entriesTruncated, 48);
  assert.equal(detail.entries[3].entryId, 'round-2::cycle-first');
  assert.deepEqual(detail.entries[3].applied, detail.entries[0].applied);
});

test('13.1/13.2 template team validates and creates compact ordered flow with auto-derived rules', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-flow-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const service = createCombatService({ home, nanoka: flowNanoka });
  const role = flowRole('main');
  const input: CreatePlanInput = {
    id: 'flow-main',
    characters: [1211, 1413, 1209],
    rotation: { cycle: { durationSeconds: 30, repeat: 1, hits: mainFlowHits() } },
  };
  const validated = service.validate(role, input);
  assert.equal(validated.ok, true, validated.ok ? '' : JSON.stringify(validated.issues));
  if (!validated.ok) return;
  const listed = service.list(role);
  assert.equal(listed.ok && listed.value.length, 0, 'validate must not write a plan');
  const derivedIds = validated.value.plan.mechanisms.map(item => item.id).sort();
  assert.deepEqual(derivedIds, [
    'daniya.outro.all-damage:1211',
    'echo.6000221.offset:1413',
    'sonata.34.piece5:1413',
    'weapon.21020106.offset-stack-bonus:1413',
  ]);
  assert.ok(
    validated.value.plan.mechanisms.every(
      item => item.condition.status === 'assumed' && item.condition.basis === 'agent' && item.active,
    ),
  );
  assert.ok(validated.value.plan.assumptions.some(item => item.id === 'auto-mechanism:daniya.outro.all-damage:1211'));
  assert.ok(validated.notices.some(item => item.includes('自动推定')));

  const created = service.create(role, input);
  assert.equal(created.ok, true, created.ok ? '' : JSON.stringify(created.issues));
  if (!created.ok) return;
  const record = readRecord(combatDirectory(home), role.roleKey, 'flow-main');
  assert.ok(record);
  if (!record) return;
  const report = settle(record.baseline);
  const daniya = 'daniya.outro.all-damage';
  assert.deepEqual(
    entryEffects(report, 'round-1::cycle-hit1', daniya).map(effect => effect.value),
    [15],
  );
  assert.deepEqual(
    entryEffects(report, 'round-1::cycle-hit2', daniya).map(effect => effect.value),
    [40],
  );
  assert.deepEqual(entryEffects(report, 'round-1::cycle-hit3', daniya), []);
  assert.deepEqual(
    entryEffects(report, 'round-1::cycle-hit2', 'sonata.34.piece5')
      .map(effect => [effect.kind, effect.value])
      .sort(),
    [
      ['critDamageBonus', 20],
      ['damageBonus', 30],
    ],
  );
  assert.deepEqual(
    entryEffects(report, 'round-1::cycle-hit2', 'echo.6000221.offset').map(effect => [effect.kind, effect.value]),
    [['damageBonus', 10]],
  );
  assert.deepEqual(entryEffects(report, 'round-1::cycle-hit1', 'sonata.34.piece5'), []);
  assert.deepEqual(entryEffects(report, 'round-1::cycle-hit1', 'echo.6000221.offset'), []);
  assert.deepEqual(entryEffects(report, 'round-1::cycle-hit1', 'weapon.21020106.offset-stack-bonus'), []);
  assert.deepEqual(
    entryEffects(report, 'round-1::cycle-hit2', 'weapon.21020106.offset-stack-bonus').map(effect => [
      effect.kind,
      effect.value,
    ]),
    [['damageBonus', 11.2]],
  );
  assert.deepEqual(
    entryEffects(report, 'round-1::cycle-hit3', 'weapon.21020106.offset-stack-bonus').map(effect => effect.value),
    [11.2],
  );
  assert.ok(entryEffects(report, 'round-1::cycle-hit3', 'sonata.34.piece5').length > 0);
  assert.ok(entryEffects(report, 'round-1::cycle-hit3', 'echo.6000221.offset').length > 0);
  const restored = deserializeSnapshot(serializeSnapshot(record.baseline));
  assert.equal(restored.ok, true);
  if (restored.ok) assert.deepEqual(settle(restored.snapshot).totals, report.totals);

  // Unknown mode must not trigger; the hint names the missing declaration.
  const noMode = service.create(role, {
    id: 'flow-no-mode',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: mainFlowHits().map(item =>
          item.id === 'daniya-outro'
            ? { id: 'daniya-outro', ownerId: 1211, action: 'outro', step: 'daniya-outro' }
            : item,
        ),
      },
    },
  });
  assert.equal(noMode.ok, true);
  if (noMode.ok) {
    const recordNoMode = readRecord(combatDirectory(home), role.roleKey, 'flow-no-mode');
    assert.ok(recordNoMode);
    if (recordNoMode) {
      const reportNoMode = settle(recordNoMode.baseline);
      assert.deepEqual(entryEffects(reportNoMode, 'round-1::cycle-hit1', daniya), []);
      assert.deepEqual(entryEffects(reportNoMode, 'round-1::cycle-hit2', daniya), []);
      const modeMechanisms = recordNoMode.baseline.mechanisms?.instances ?? [];
      assert.equal(
        modeMechanisms.some(item => item.definitionId === 'daniya.outro.all-damage' && item.enabled !== false),
        false,
      );
      assert.equal(
        recordNoMode.baseline.plan?.assumptions.some(item => item.text.includes('自动推定：达妮娅在共鸣模态·集谐下')),
        false,
      );
      const gap = recordNoMode.baseline.plan?.assumptions.find(item => item.id.includes('daniya.outro.all-damage'));
      assert.ok(gap?.text.includes('缺少模态声明') && gap.text.includes('共鸣模态·集谐'), JSON.stringify(gap));
      assert.ok(noMode.notices.some(item => item.includes('缺少模态声明')));
      assert.equal(
        noMode.notices.some(item => item.includes('自动推定 未竟的谎言')),
        false,
      );
    }
  }

  // Wrong mode (聚爆) must not trigger the 集谐 outro or 聚爆 set rules.
  const wrongMode = service.create(role, {
    id: 'flow-wrong-mode',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: mainFlowHits().map(item =>
          item.id === 'daniya-outro'
            ? { id: 'daniya-outro', ownerId: 1211, action: 'outro', mode: '共鸣模态·聚爆', step: 'daniya-outro' }
            : item,
        ),
      },
    },
  });
  assert.equal(wrongMode.ok, true);
  if (wrongMode.ok) {
    const recordWrong = readRecord(combatDirectory(home), role.roleKey, 'flow-wrong-mode');
    assert.ok(recordWrong);
    if (recordWrong) {
      const reportWrong = settle(recordWrong.baseline);
      assert.deepEqual(entryEffects(reportWrong, 'round-1::cycle-hit1', daniya), []);
      assert.deepEqual(entryEffects(reportWrong, 'round-1::cycle-hit2', daniya), []);
      const wrongMechanisms = recordWrong.baseline.mechanisms?.instances ?? [];
      assert.equal(
        wrongMechanisms.some(item => item.definitionId === 'daniya.outro.all-damage'),
        false,
      );
      const gap = recordWrong.baseline.plan?.assumptions.find(item => item.id.includes('daniya.outro.all-damage'));
      assert.ok(gap?.text.includes('不适用') && gap.text.includes('共鸣模态·聚爆'), JSON.stringify(gap));
      assert.equal(
        wrongMode.notices.some(item => item.includes('自动推定 未竟的谎言')),
        false,
      );
      const mechanismIds = wrongMechanisms.map(item => item.definitionId);
      assert.equal(mechanismIds.includes('sonata.28.piece5.self'), false);
      assert.equal(mechanismIds.includes('weapon.21050076.liberation-bonus'), false);
    }
  }

  // An apply without a source basis is rejected instead of guessing the source.
  const missingBasis = service.validate(role, {
    id: 'flow-missing-basis',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: mainFlowHits().map(item => {
          if (item.id !== 'offset') return item;
          const { basis: _basis, ...rest } = item;
          return rest;
        }),
      },
    },
  });
  assert.equal(missingBasis.ok, false);
  if (!missingBasis.ok) assert.ok(missingBasis.issues.some(item => item.path.endsWith('.basis')));

  // An offset declared by another character is not reassigned to Qingxiao.
  const wrongActor = service.create(role, {
    id: 'flow-wrong-actor',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: mainFlowHits({ ownerId: 1209, basis: '莫宁声明附加集谐·偏移' }),
      },
    },
  });
  assert.equal(wrongActor.ok, true);
  if (wrongActor.ok) {
    const recordActor = readRecord(combatDirectory(home), role.roleKey, 'flow-wrong-actor');
    assert.ok(recordActor);
    if (recordActor) {
      const reportActor = settle(recordActor.baseline);
      assert.deepEqual(
        entryEffects(reportActor, 'round-1::cycle-hit2', daniya).map(effect => effect.value),
        [15],
      );
      const mechanismIds = recordActor.baseline.mechanisms?.instances.map(item => item.definitionId) ?? [];
      assert.equal(mechanismIds.includes('sonata.34.piece5'), false);
      assert.equal(mechanismIds.includes('echo.6000221.offset'), false);
    }
  }

  // A background hit owner never becomes the front character without an explicit switch.
  const noSwitch = service.create(role, {
    id: 'flow-no-switch',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [
          { id: 'daniya-outro', ownerId: 1211, action: 'outro', mode: '共鸣模态·集谐', step: 'outro' },
          { id: 'background-hit', ownerId: 1413, move: '普攻·弦剑第一段伤害', step: 'hit' },
        ],
      },
    },
  });
  assert.equal(noSwitch.ok, true);
  if (noSwitch.ok) {
    const recordNoSwitch = readRecord(combatDirectory(home), role.roleKey, 'flow-no-switch');
    assert.ok(recordNoSwitch);
    if (recordNoSwitch) {
      const reportNoSwitch = settle(recordNoSwitch.baseline);
      assert.deepEqual(entryEffects(reportNoSwitch, 'round-1::cycle-hit', daniya), []);
      assert.ok(reportNoSwitch.issues.some(item => item.detail.includes('没有后续切换')));
    }
  }

  // Compare exposes the coverage difference; trials stay temporary.
  const compared = service.compare(role, 'flow-main', 'flow-no-mode');
  assert.equal(compared.ok, true);
  if (compared.ok) {
    assert.ok(compared.value.differences.length > 0);
    assert.notEqual(compared.value.baseline.expected, compared.value.alternative.expected);
  }
  const trial = service.trial(role, 'flow-main', { character: 1413, echoes: [] });
  assert.equal(trial.ok, true);
  if (trial.ok) assert.ok(trial.value.comparison.alternative.expected < trial.value.comparison.baseline.expected);
  const still = service.calculate(role, 'flow-main');
  assert.equal(
    still.ok && still.value.expected,
    created.value.mechanisms.length > 0 ? (record.baseline.plan ? settle(record.baseline).totals.expected : 0) : 0,
  );
});

test('13.2 representative equipment rules trigger only on the matching wearer, effect and hit scope', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-flow-equip-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const service = createCombatService({ home, nanoka: flowNanoka });
  const role = flowRole('equip');

  const daniyaInput: CreatePlanInput = {
    id: 'flow-daniya-offset',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [
          {
            id: 'offset',
            ownerId: 1211,
            action: 'apply',
            effect: '集谐·偏移',
            basis: '达妮娅武器触发依据',
            step: 'offset',
          },
          { id: 'basic', ownerId: 1211, damageId: '1211000001', hits: 1, step: 'basic' },
          { id: 'lib', ownerId: 1211, damageId: '1211009001', hits: 1, step: 'lib' },
        ],
      },
    },
  };
  const createdDaniya = service.create(role, daniyaInput);
  assert.equal(createdDaniya.ok, true, createdDaniya.ok ? '' : JSON.stringify(createdDaniya.issues));
  if (!createdDaniya.ok) return;
  const daniyaRecord = readRecord(combatDirectory(home), role.roleKey, 'flow-daniya-offset');
  assert.ok(daniyaRecord);
  if (!daniyaRecord) return;
  const daniyaReport = settle(daniyaRecord.baseline);
  assert.deepEqual(
    entryEffects(daniyaReport, 'round-1::cycle-lib', 'weapon.21050076.liberation-bonus').map(effect => effect.value),
    [36],
  );
  assert.deepEqual(entryEffects(daniyaReport, 'round-1::cycle-basic', 'weapon.21050076.liberation-bonus'), []);
  const daniyaOps = daniyaRecord.baseline.mechanisms?.instances.map(item => item.definitionId) ?? [];
  assert.ok(daniyaOps.includes('weapon.21050076.liberation-bonus'));
  assert.equal(daniyaOps.includes('sonata.34.piece5'), false);
  assert.equal(daniyaOps.includes('echo.6000221.offset'), false);
  assert.equal(daniyaOps.includes('sonata.28.piece5.self'), false);

  const burstInput: CreatePlanInput = {
    id: 'flow-daniya-burst',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [
          { id: 'before', ownerId: 1211, damageId: '1211000001', hits: 1, step: 'before' },
          {
            id: 'burst',
            ownerId: 1211,
            action: 'apply',
            effect: '聚爆效应',
            basis: '达妮娅技能附加聚爆效应',
            step: 'burst',
          },
          { id: 'after', ownerId: 1211, damageId: '1211000001', hits: 1, step: 'after' },
        ],
      },
    },
  };
  const createdBurst = service.create(role, burstInput);
  assert.equal(createdBurst.ok, true);
  if (createdBurst.ok) {
    const recordBurst = readRecord(combatDirectory(home), role.roleKey, 'flow-daniya-burst');
    assert.ok(recordBurst);
    if (recordBurst) {
      const reportBurst = settle(recordBurst.baseline);
      assert.deepEqual(entryEffects(reportBurst, 'round-1::cycle-before', 'sonata.28.piece5.self'), []);
      assert.deepEqual(
        entryEffects(reportBurst, 'round-1::cycle-after', 'sonata.28.piece5.self').map(effect => effect.value),
        [10],
      );
      const ids = recordBurst.baseline.mechanisms?.instances.map(item => item.definitionId) ?? [];
      assert.ok(ids.includes('sonata.28.piece5.self'));
      assert.ok(ids.includes('weapon.21050076.liberation-bonus'));
      assert.equal(ids.includes('sonata.34.piece5'), false);
      assert.equal(ids.includes('echo.6000221.offset'), false);
    }
  }

  // Without Qingxiao's set/lead echo on the team, the same offset declaration creates no equipment rules.
  const wrongTeam = service.create(role, {
    id: 'flow-wrong-team',
    characters: [1211, 1105, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [
          {
            id: 'offset',
            ownerId: 1211,
            action: 'apply',
            effect: '集谐·偏移',
            basis: '达妮娅附加集谐·偏移',
            step: 'offset',
          },
          { id: 'hit', ownerId: 1211, damageId: '1211000001', hits: 1, step: 'hit' },
        ],
      },
    },
  });
  assert.equal(wrongTeam.ok, true);
  if (wrongTeam.ok) {
    const ids = wrongTeam.value.mechanisms.map(item => item.definitionId);
    assert.equal(ids.includes('sonata.34.piece5'), false);
    assert.equal(ids.includes('echo.6000221.offset'), false);
  }
});

test('13.2 Zhezhi chain 3 stacks per cast entry and Lingyang chain 6 consumes the next basic step', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-flow-chain-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const service = createCombatService({ home, nanoka: flowNanoka });
  const role = flowRole('chain');

  const zhezhiInput: CreatePlanInput = {
    id: 'flow-zhezhi',
    characters: [1105, 1104, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: ['c1', 'c2', 'c3', 'c4'].map(id => ({
          id,
          ownerId: 1105,
          move: '短按技能伤害',
          step: id,
        })),
      },
    },
  };
  const zhezhi = service.create(role, zhezhiInput);
  assert.equal(zhezhi.ok, true, zhezhi.ok ? '' : JSON.stringify(zhezhi.issues));
  if (!zhezhi.ok) return;
  assert.equal(zhezhi.value.mechanisms.length, 0, 'zero-chain template does not count chain 3');
  const zhezhiRecord = readRecord(combatDirectory(home), role.roleKey, 'flow-zhezhi');
  assert.ok(zhezhiRecord);
  if (!zhezhiRecord) return;
  const zhezhiSnapshot = structuredClone(zhezhiRecord.baseline);
  const zhezhiCharacter = zhezhiSnapshot.characters.find(item => item.id === 1105);
  assert.ok(zhezhiCharacter);
  if (!zhezhiCharacter) return;
  zhezhiCharacter.chains = 3;
  const zhezhiDerived = deriveMechanismFlow(zhezhiSnapshot).snapshot;
  const zhezhiReport = settle(zhezhiDerived);
  assert.deepEqual(
    ['c1', 'c2', 'c3', 'c4'].map(id =>
      entryEffects(zhezhiReport, `round-1::cycle-${id}`, 'character.1105.chain3.atkPct').map(effect => effect.value),
    ),
    [[15], [30], [45], [45]],
  );

  const underChained = structuredClone(zhezhiDerived);
  const underCharacter = underChained.characters.find(item => item.id === 1105);
  assert.ok(underCharacter);
  if (underCharacter) {
    underCharacter.chains = 2;
    const derivedUnder = deriveMechanismFlow(underChained);
    assert.equal(
      derivedUnder.snapshot.mechanisms?.instances.some(item => item.definitionId === 'character.1105.chain3.atkPct'),
      false,
    );
    assert.ok(derivedUnder.notices.some(item => item.includes('需要共鸣链 3')));
    const underReport = settle(derivedUnder.snapshot);
    assert.deepEqual(entryEffects(underReport, 'round-1::cycle-c1', 'character.1105.chain3.atkPct'), []);
  }

  const zhezhiTrial = service.trial(role, 'flow-zhezhi', { character: 1105, chains: 3 });
  assert.equal(zhezhiTrial.ok, true);
  if (zhezhiTrial.ok) {
    assert.ok(zhezhiTrial.value.comparison.alternative.expected > zhezhiTrial.value.comparison.baseline.expected);
    assert.ok(zhezhiTrial.value.assessment.assumptions.some(item => item.includes('计入 4 个范围内条目')));
    assert.ok(!zhezhiTrial.value.assessment.gaps.some(item => item.includes('计入 4 个范围内条目')));
  }
  // Flat attack must survive both a weapon rebuild and the chain's per-hit attack recalculation.
  const weapon = { id: 21000002, attack: 800, passive: { status: 'no-effect' as const } };
  const combined = service.trial(role, 'flow-zhezhi', {
    character: 1105,
    chains: 3,
    weapon,
    statChanges: [{ stat: 'atkFlat', amount: 100 }],
  });
  const equipped = service.trial(role, 'flow-zhezhi', {
    character: 1105,
    chains: 3,
    weapon: { ...weapon, secondary: [{ stat: 'atkFlat', amount: 100, unit: 'points' }] },
  });
  assert.ok(combined.ok && equipped.ok);
  assert.ok(combined.value.summary.expected > 0);
  assert.equal(combined.value.summary.expected, equipped.value.summary.expected);
  const zhezhiBaseline = service.calculate(role, 'flow-zhezhi');
  assert.equal(zhezhiBaseline.ok, true);
  if (zhezhiBaseline.ok) {
    assert.equal(zhezhiBaseline.value.expected, settle(zhezhiRecord.baseline).totals.expected);
  }

  const lingyangInput: CreatePlanInput = {
    id: 'flow-lingyang',
    characters: [1105, 1104, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [
          { id: 'mode', ownerId: 1104, action: 'mode', mode: '行狮', step: 'mode' },
          { id: 'cast', ownerId: 1104, move: '飞身式·翻山越涧伤害', step: 'cast' },
          { id: 'not-basic', ownerId: 1104, move: '冲掌·势式相承伤害', step: 'not-basic' },
          { id: 'basic1', ownerId: 1104, damageId: '1104001001', hits: 1, step: 'basic1' },
          { id: 'basic2', ownerId: 1104, damageId: '1104001001', hits: 1, step: 'basic2' },
          { id: 'cast2', ownerId: 1104, move: '飞身式·翻山越涧伤害', step: 'cast2' },
          { id: 'basic3', ownerId: 1104, damageId: '1104001001', hits: 1, step: 'basic3' },
        ],
      },
    },
  };
  const lingyang = service.create(role, lingyangInput);
  assert.equal(lingyang.ok, true, lingyang.ok ? '' : JSON.stringify(lingyang.issues));
  if (!lingyang.ok) return;
  const lingyangRecord = readRecord(combatDirectory(home), role.roleKey, 'flow-lingyang');
  assert.ok(lingyangRecord);
  if (!lingyangRecord) return;
  const lingyangSnapshot = structuredClone(lingyangRecord.baseline);
  const lingyangCharacter = lingyangSnapshot.characters.find(item => item.id === 1104);
  assert.ok(lingyangCharacter);
  if (!lingyangCharacter) return;
  lingyangCharacter.chains = 6;
  const lingyangDerived = deriveMechanismFlow(lingyangSnapshot).snapshot;
  const lingyangReport = settle(lingyangDerived);
  const lingyangRule = 'character.1104.chain6.basic';
  for (const id of ['cast', 'not-basic', 'basic2']) {
    assert.deepEqual(entryEffects(lingyangReport, `round-1::cycle-${id}`, lingyangRule), [], id);
  }
  assert.deepEqual(
    entryEffects(lingyangReport, 'round-1::cycle-basic1', lingyangRule).map(effect => [effect.kind, effect.value]),
    [['damageBonus', 100]],
  );
  assert.deepEqual(
    entryEffects(lingyangReport, 'round-1::cycle-basic3', lingyangRule).map(effect => [effect.kind, effect.value]),
    [['damageBonus', 100]],
  );

  const lingyangNoModeInput: CreatePlanInput = {
    id: 'flow-lingyang-no-mode',
    characters: [1105, 1104, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [
          { id: 'cast', ownerId: 1104, move: '飞身式·翻山越涧伤害', step: 'cast' },
          { id: 'basic1', ownerId: 1104, damageId: '1104001001', hits: 1, step: 'basic1' },
        ],
      },
    },
  };
  const noMode = service.create(role, lingyangNoModeInput);
  assert.equal(noMode.ok, true);
  if (noMode.ok) {
    const noModeRecord = readRecord(combatDirectory(home), role.roleKey, 'flow-lingyang-no-mode');
    assert.ok(noModeRecord);
    if (noModeRecord) {
      const noModeSnapshot = structuredClone(noModeRecord.baseline);
      const noModeCharacter = noModeSnapshot.characters.find(item => item.id === 1104);
      assert.ok(noModeCharacter);
      if (noModeCharacter) {
        noModeCharacter.chains = 6;
        const derived = deriveMechanismFlow(noModeSnapshot);
        assert.equal(
          derived.snapshot.mechanisms?.instances.some(
            item => item.definitionId === lingyangRule && item.enabled !== false,
          ),
          false,
        );
        assert.equal(
          derived.snapshot.plan?.assumptions.some(item => item.text.includes('自动推定：凌阳在行狮状态下')),
          false,
        );
        assert.ok(
          derived.snapshot.plan?.assumptions.some(
            item => item.id.includes(lingyangRule) && item.text.includes('缺少模态声明') && item.text.includes('行狮'),
          ),
        );
        const noModeReport = settle(derived.snapshot);
        assert.deepEqual(entryEffects(noModeReport, 'round-1::cycle-basic1', lingyangRule), []);
      }
    }
  }
});

test('13.2 ordered flow works across repeated template rounds and resets at round boundaries', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-flow-rounds-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const service = createCombatService({ home, nanoka: flowNanoka });
  const role = flowRole('rounds');
  const repeated = service.create(role, {
    id: 'flow-repeated',
    characters: [1211, 1413, 1209],
    rotation: { cycle: { durationSeconds: 30, repeat: 2, hits: mainFlowHits() } },
  });
  assert.equal(repeated.ok, true, repeated.ok ? '' : JSON.stringify(repeated.issues));
  if (!repeated.ok) return;
  const record = readRecord(combatDirectory(home), role.roleKey, 'flow-repeated');
  assert.ok(record);
  if (!record) return;
  const report = settle(record.baseline);
  const daniya = 'daniya.outro.all-damage';
  for (const round of ['round-1', 'round-2']) {
    assert.deepEqual(
      entryEffects(report, `${round}::cycle-hit1`, daniya).map(effect => effect.value),
      [15],
      round,
    );
    assert.deepEqual(
      entryEffects(report, `${round}::cycle-hit2`, daniya).map(effect => effect.value),
      [40],
      round,
    );
    assert.deepEqual(entryEffects(report, `${round}::cycle-hit3`, daniya), []);
  }
  const restored = deserializeSnapshot(serializeSnapshot(record.baseline));
  assert.equal(restored.ok, true);
  if (restored.ok) assert.deepEqual(settle(restored.snapshot).totals, report.totals);

  const openerOnly = service.create(role, {
    id: 'flow-opener-only',
    characters: [1211, 1413, 1209],
    rotation: {
      opener: {
        durationSeconds: 30,
        hits: [
          { id: 'daniya-outro', ownerId: 1211, action: 'outro', mode: '共鸣模态·集谐', step: 'outro' },
          { id: 'qingxiao-intro', ownerId: 1413, action: 'intro', step: 'intro' },
          { id: 'open-hit', ownerId: 1413, move: '普攻·弦剑第一段伤害', step: 'open-hit' },
        ],
      },
      cycle: {
        durationSeconds: 20,
        repeat: 2,
        hits: [{ id: 'cycle-hit', ownerId: 1413, move: '普攻·弦剑第二段伤害', step: 'cycle-hit' }],
      },
    },
  });
  assert.equal(openerOnly.ok, true, openerOnly.ok ? '' : JSON.stringify(openerOnly.issues));
  if (openerOnly.ok) {
    const openerRecord = readRecord(combatDirectory(home), role.roleKey, 'flow-opener-only');
    assert.ok(openerRecord);
    if (openerRecord) {
      const openerReport = settle(openerRecord.baseline);
      assert.deepEqual(
        entryEffects(openerReport, 'round-1::open-open-hit', daniya).map(effect => effect.value),
        [15],
      );
      assert.deepEqual(entryEffects(openerReport, 'round-2::cycle-hit', daniya), []);
      assert.deepEqual(entryEffects(openerReport, 'round-3::cycle-hit', daniya), []);
    }
  }
});

test('13.2 explicit removals, disabling and equipment trials keep derived rules from leaking or duplicating', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-flow-reconcile-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const service = createCombatService({ home, nanoka: flowNanoka });
  const role = flowRole('reconcile');
  const input: CreatePlanInput = {
    id: 'flow-reconcile',
    characters: [1211, 1413, 1209],
    rotation: { cycle: { durationSeconds: 30, repeat: 1, hits: mainFlowHits() } },
  };
  const created = service.create(role, input);
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const createdCalc = service.calculate(role, 'flow-reconcile');
  assert.equal(createdCalc.ok, true);
  const original = createdCalc.ok ? createdCalc.value.expected : 0;

  const removed = service.batch(role, 'flow-reconcile', 1, [
    { op: 'remove-mechanism', instanceId: 'sonata.34.piece5:1413' },
  ]);
  assert.equal(removed.ok, true);
  if (!removed.ok) return;
  assert.ok(removed.value.expected < original);
  const afterRemove = service.batch(role, 'flow-reconcile', removed.value.revision, [
    { op: 'set-timing', windowSeconds: 45, windowSource: 'stated' },
  ]);
  assert.equal(afterRemove.ok, true);
  const readAfterRemove = service.read(role, 'flow-reconcile');
  assert.equal(readAfterRemove.ok, true);
  if (readAfterRemove.ok) {
    assert.equal(
      readAfterRemove.value.mechanisms.some(item => item.id === 'sonata.34.piece5:1413'),
      false,
      'removed derived rule must not be resurrected by a later edit',
    );
  }
  const removedRecord = readRecord(combatDirectory(home), role.roleKey, 'flow-reconcile');
  assert.ok(removedRecord);
  if (removedRecord) {
    assert.ok(removedRecord.baseline.mechanisms?.suppressions?.some(item => item.definitionId === 'sonata.34.piece5'));
    const report = settle(removedRecord.baseline);
    assert.deepEqual(entryEffects(report, 'round-1::cycle-hit2', 'sonata.34.piece5'), []);
    assert.ok(entryEffects(report, 'round-1::cycle-hit2', 'echo.6000221.offset').length > 0);
  }

  let revision = afterRemove.ok ? afterRemove.value.revision : 2;
  const disabled = service.batch(role, 'flow-reconcile', revision, [
    { op: 'set-enabled', instanceId: 'daniya.outro.all-damage:1211', enabled: false },
  ]);
  assert.equal(disabled.ok, true);
  if (disabled.ok) revision = disabled.value.revision;
  const afterDisableRead = service.read(role, 'flow-reconcile');
  assert.equal(afterDisableRead.ok, true);
  if (afterDisableRead.ok) {
    assert.equal(
      afterDisableRead.value.mechanisms.find(item => item.id === 'daniya.outro.all-damage:1211')?.enabled,
      false,
    );
  }
  const disableRecord = readRecord(combatDirectory(home), role.roleKey, 'flow-reconcile');
  assert.ok(disableRecord);
  if (disableRecord) {
    const report = settle(disableRecord.baseline);
    assert.deepEqual(entryEffects(report, 'round-1::cycle-hit1', 'daniya.outro.all-damage'), []);
    assert.deepEqual(entryEffects(report, 'round-1::cycle-hit2', 'daniya.outro.all-damage'), []);
  }
  const unrelatedEdit = service.batch(role, 'flow-reconcile', revision, [
    { op: 'set-timing', windowSeconds: 60, windowSource: 'stated' },
  ]);
  assert.equal(unrelatedEdit.ok, true);
  if (unrelatedEdit.ok) revision = unrelatedEdit.value.revision;
  const stillDisabled = service.read(role, 'flow-reconcile');
  assert.equal(
    stillDisabled.ok &&
      stillDisabled.value.mechanisms.find(item => item.id === 'daniya.outro.all-damage:1211')?.enabled,
    false,
  );
  const reenabled = service.batch(role, 'flow-reconcile', revision, [
    { op: 'set-enabled', instanceId: 'daniya.outro.all-damage:1211', enabled: true },
  ]);
  assert.equal(reenabled.ok, true);
  const reenabledRecord = readRecord(combatDirectory(home), role.roleKey, 'flow-reconcile');
  assert.ok(reenabledRecord);
  if (reenabledRecord) {
    const report = settle(reenabledRecord.baseline);
    assert.deepEqual(
      entryEffects(report, 'round-1::cycle-hit1', 'daniya.outro.all-damage').map(effect => effect.value),
      [15],
    );
    assert.deepEqual(
      entryEffects(report, 'round-1::cycle-hit2', 'daniya.outro.all-damage').map(effect => effect.value),
      [40],
    );
  }

  // Equipment trial uses the derived snapshot for the temporary loadout and never writes the plan.
  const createdEquip = service.create(role, {
    ...input,
    id: 'flow-equip-trial',
    rotation: { cycle: { durationSeconds: 30, repeat: 1, hits: mainFlowHits() } },
  });
  assert.equal(createdEquip.ok, true);
  if (!createdEquip.ok) return;
  const beforeTrial = service.calculate(role, 'flow-equip-trial');
  assert.equal(beforeTrial.ok, true);
  const trial = service.trial(role, 'flow-equip-trial', { character: 1413, echoes: [] });
  assert.equal(trial.ok, true);
  if (trial.ok) {
    assert.ok(trial.value.comparison.alternative.expected < trial.value.comparison.baseline.expected);
  }
  const afterTrial = service.calculate(role, 'flow-equip-trial');
  assert.equal(
    afterTrial.ok && beforeTrial.ok && afterTrial.value.expected,
    beforeTrial.ok ? beforeTrial.value.expected : 0,
  );
  const savedEquip = readRecord(combatDirectory(home), role.roleKey, 'flow-equip-trial');
  assert.ok(savedEquip);
  if (savedEquip) {
    const ids = savedEquip.baseline.mechanisms?.instances.map(item => item.definitionId) ?? [];
    assert.ok(ids.includes('sonata.34.piece5'));
    assert.ok(ids.includes('echo.6000221.offset'));
  }
});

test('13.1 wuwa_combat validate/create and moves expose the compact action contract', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-flow-tool-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const roleSession = { id: 'flow-server/role', serverId: 'flow-server', roleId: 'role', roleName: '玩家' };
  const grant: Grant = {
    token: 'secret',
    deviceId: 'flow-device',
    roles: [roleSession],
    selected: roleSession.id,
    account: { id: 'flow-agent' },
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
  const tool = combatTool(credentials, text, { home, nanoka: flowNanoka });
  const signal = { signal: new AbortController().signal };
  const rotation = { cycle: { durationSeconds: 30, repeat: 1, hits: mainFlowHits() } };
  const validated = await tool.execute(
    {
      action: 'validate',
      planId: 'flow-tool',
      characters: [1211, 1413, 1209],
      personalIds: [],
      rotation,
    },
    signal,
  );
  assert.equal(validated.ok, true, JSON.stringify(validated).slice(0, 800));
  const preview = validated.plan as { mechanisms?: { id: string; origin?: string; condition: { status: string } }[] };
  assert.deepEqual(preview.mechanisms?.map(item => item.id).sort(), [
    'daniya.outro.all-damage:1211',
    'echo.6000221.offset:1413',
    'sonata.34.piece5:1413',
    'weapon.21020106.offset-stack-bonus:1413',
  ]);
  assert.ok(preview.mechanisms?.every(item => item.origin === 'derived' && item.condition.status === 'assumed'));
  assert.ok((validated.notices as string[]).some(item => item.includes('自动推定')));
  const listedBefore = await tool.execute({ action: 'list' }, signal);
  assert.equal((listedBefore.plans as unknown[]).length, 0);

  const created = await tool.execute(
    {
      action: 'create',
      planId: 'flow-tool',
      characters: [1211, 1413, 1209],
      personalIds: [],
      rotation,
    },
    signal,
  );
  assert.equal(created.ok, true, JSON.stringify(created).slice(0, 800));
  const createdPlan = created.plan as { mechanisms?: { origin?: string }[] };
  assert.ok(createdPlan.mechanisms?.every(item => item.origin === 'derived'));
  const calculated = await tool.execute({ action: 'calculate', planId: 'flow-tool' }, signal);
  assert.equal(calculated.ok, true, JSON.stringify(calculated).slice(0, 600));
  assert.ok((calculated.summary as { expected: number }).expected > 0);

  const moves = await tool.execute({ action: 'moves', query: { character: 1104 } }, signal);
  assert.equal(moves.ok, true, JSON.stringify(moves).slice(0, 600));
  const detail = moves.detail as { actions?: { type: string; action?: string; damageRows: number }[] };
  assert.ok(detail.actions?.some(item => item.type === '变奏技能' && item.action === 'intro'));
  assert.ok(detail.actions?.some(item => item.type === '共鸣回路' && item.damageRows > 0));
});

test('13.1 one multi-segment move entry triggers its rule once while repeated entries stay separate', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-flow-multiseg-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const base = CHAIN_FLOW_FIXTURE.Zhezhi as {
    data: {
      skill_trees: Record<
        string,
        { skill: { level?: Record<string, unknown>; damage?: Record<string, { rate_lv?: number[] }> } }
      >;
    };
  };
  const detail = structuredClone(base.data);
  const node2 = detail.skill_trees['2'];
  const curve = node2?.skill.damage?.['110510101']?.rate_lv;
  assert.ok(node2 && curve);
  if (!node2 || !curve) return;
  node2.skill.level = {
    ...(node2.skill.level ?? {}),
    '9': {
      name: '多段测试伤害',
      param: [curve.map(value => `${(value / 100).toFixed(2)}%+${(value / 100).toFixed(2)}%`)],
    },
  };
  const lookup: NanokaLookup = {
    ...flowNanoka,
    character(id) {
      if (id === 1105) return { ...CHAIN_FLOW_FIXTURE.Zhezhi, data: detail };
      return flowNanoka.character(id);
    },
  };
  const service = createCombatService({ home, nanoka: lookup });
  const role = flowRole('multiseg');
  const created = service.create(role, {
    id: 'flow-multi',
    characters: [1105, 1104, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [{ id: 'multi', ownerId: 1105, move: 'move:1105:2:9', step: 'multi' }],
      },
    },
  });
  assert.equal(created.ok, true, created.ok ? '' : JSON.stringify(created.issues));
  if (!created.ok) return;
  const record = readRecord(combatDirectory(home), role.roleKey, 'flow-multi');
  assert.ok(record);
  if (!record) return;
  const snapshot = structuredClone(record.baseline);
  const zhezhi = snapshot.characters.find(item => item.id === 1105);
  assert.ok(zhezhi);
  if (!zhezhi) return;
  zhezhi.chains = 3;
  const report = settle(deriveMechanismFlow(snapshot).snapshot);
  const values = report.entries
    .filter(entry => entry.entryId.startsWith('round-1::cycle-multi-s'))
    .map(entry =>
      entry.effects.filter(effect => applied(effect, 'character.1105.chain3.atkPct')).map(effect => effect.value),
    );
  assert.deepEqual(values, [[15], [15]], 'one entry with two segments is one cast, not two stacks');
});

test('13.1 same-step hit/apply ordering and mixed manual hits stay ordered without loss or duplication', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-flow-order-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const service = createCombatService({ home, nanoka: flowNanoka });
  const role = flowRole('order');
  const created = service.create(role, {
    id: 'flow-same-step',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [
          { id: 'outro', ownerId: 1211, action: 'outro', mode: '共鸣模态·集谐', step: 'outro' },
          { id: 'intro', ownerId: 1413, action: 'intro', step: 'intro' },
          { id: 'hit1', ownerId: 1413, move: '普攻·弦剑第一段伤害', step: 'middle' },
          {
            id: 'raw',
            ownerId: 1413,
            multiplierPercent: 100,
            element: 4,
            damageType: 4,
            hits: 1,
            step: 'middle',
          },
          {
            id: 'offset',
            ownerId: 1413,
            action: 'apply',
            effect: '集谐·偏移',
            basis: '清宵在中间步骤附加集谐·偏移',
            step: 'middle',
          },
          { id: 'hit2', ownerId: 1413, move: '普攻·弦剑第二段伤害', step: 'middle' },
          { id: 'moning', ownerId: 1209, action: 'intro', step: 'moning' },
          { id: 'reintro', ownerId: 1413, action: 'intro', step: 'reintro' },
          { id: 'hit3', ownerId: 1413, move: '普攻·弦剑第三段伤害', step: 'hit3' },
        ],
      },
    },
  });
  assert.equal(created.ok, true, created.ok ? '' : JSON.stringify(created.issues));
  if (!created.ok) return;
  const record = readRecord(combatDirectory(home), role.roleKey, 'flow-same-step');
  assert.ok(record);
  if (!record) return;
  const report = settle(record.baseline);
  const daniya = 'daniya.outro.all-damage';
  const values = (entryId: string) => entryEffects(report, entryId, daniya).map(effect => effect.value);
  assert.deepEqual(values('round-1::cycle-hit1'), [15]);
  assert.deepEqual(values('round-1::cycle-raw'), [15]);
  assert.deepEqual(values('round-1::cycle-hit2'), [40]);
  assert.deepEqual(values('round-1::cycle-hit3'), []);
  assert.equal(entryEffects(report, 'round-1::cycle-raw', 'sonata.34.piece5').length, 0);
  for (const id of ['hit1', 'raw', 'hit2', 'hit3']) {
    assert.equal(report.entries.filter(entry => entry.entryId === `round-1::cycle-${id}`).length, 1, id);
  }
  assert.equal(report.entries.length, 4, 'no duplicated or lost hits in the mixed step');
});

test('13.1 two casts sharing one step stay separate while one multi-segment cast triggers once', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-flow-same-step-casts-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const service = createCombatService({ home, nanoka: flowNanoka });
  const role = flowRole('same-step-casts');
  const created = service.create(role, {
    id: 'flow-two-casts',
    characters: [1105, 1104, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [
          { id: 'c1', ownerId: 1105, move: '短按技能伤害', step: 'casts' },
          { id: 'c2', ownerId: 1105, move: '短按技能伤害', step: 'casts' },
        ],
      },
    },
  });
  assert.equal(created.ok, true, created.ok ? '' : JSON.stringify(created.issues));
  if (!created.ok) return;
  const record = readRecord(combatDirectory(home), role.roleKey, 'flow-two-casts');
  assert.ok(record);
  if (!record) return;
  const snapshot = structuredClone(record.baseline);
  const zhezhi = snapshot.characters.find(item => item.id === 1105);
  assert.ok(zhezhi);
  if (!zhezhi) return;
  zhezhi.chains = 3;
  const report = settle(deriveMechanismFlow(snapshot).snapshot);
  const values = (id: string) =>
    entryEffects(report, `round-1::cycle-${id}`, 'character.1105.chain3.atkPct').map(effect => effect.value);
  assert.deepEqual(values('c1'), [15]);
  assert.deepEqual(values('c2'), [30]);
});

test('13.1 repeated same mode keeps coverage while a real mode change expires it', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-flow-mode-repeat-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const service = createCombatService({ home, nanoka: flowNanoka });
  const role = flowRole('mode-repeat');
  const created = service.create(role, {
    id: 'flow-mode-repeat',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [
          { id: 'outro', ownerId: 1211, action: 'outro', mode: '集谐', step: 'outro' },
          { id: 'intro', ownerId: 1413, action: 'intro', step: 'intro' },
          { id: 'hit1', ownerId: 1413, move: '普攻·弦剑第一段伤害', step: 'hit1' },
          { id: 'same-mode', ownerId: 1211, action: 'mode', mode: '共鸣模态·集谐', step: 'same-mode' },
          { id: 'hit2', ownerId: 1413, move: '普攻·弦剑第二段伤害', step: 'hit2' },
          { id: 'real-change', ownerId: 1211, action: 'mode', mode: '共鸣模态·聚爆', step: 'real-change' },
          { id: 'hit3', ownerId: 1413, move: '普攻·弦剑第三段伤害', step: 'hit3' },
        ],
      },
    },
  });
  assert.equal(created.ok, true, created.ok ? '' : JSON.stringify(created.issues));
  if (!created.ok) return;
  const record = readRecord(combatDirectory(home), role.roleKey, 'flow-mode-repeat');
  assert.ok(record);
  if (!record) return;
  const report = settle(record.baseline);
  const daniya = 'daniya.outro.all-damage';
  assert.deepEqual(
    entryEffects(report, 'round-1::cycle-hit1', daniya).map(effect => effect.value),
    [15],
  );
  assert.deepEqual(
    entryEffects(report, 'round-1::cycle-hit2', daniya).map(effect => effect.value),
    [15],
  );
  assert.deepEqual(entryEffects(report, 'round-1::cycle-hit3', daniya), []);

  const previousMode = service.create(role, {
    id: 'flow-mode-before-outro',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [
          { id: 'declare', ownerId: 1211, action: 'mode', mode: '共鸣模态·集谐', step: 'declare' },
          { id: 'outro', ownerId: 1211, action: 'outro', step: 'outro' },
          { id: 'intro', ownerId: 1413, action: 'intro', step: 'intro' },
          { id: 'hit', ownerId: 1413, move: '普攻·弦剑第一段伤害', step: 'hit' },
        ],
      },
    },
  });
  assert.equal(previousMode.ok, true, previousMode.ok ? '' : JSON.stringify(previousMode.issues));
  if (previousMode.ok) {
    const previousRecord = readRecord(combatDirectory(home), role.roleKey, 'flow-mode-before-outro');
    assert.ok(previousRecord);
    if (previousRecord) {
      const report = settle(previousRecord.baseline);
      assert.deepEqual(
        entryEffects(report, 'round-1::cycle-hit', daniya).map(effect => effect.value),
        [15],
      );
      assert.ok(
        previousRecord.baseline.mechanisms?.instances.some(
          item => item.definitionId === daniya && item.origin === 'derived' && item.enabled !== false,
        ),
      );
    }
  }
});

test('13.1 explicit manual steps and stale traces neither trigger nor crash, and invalid actions are structured errors', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-flow-stale-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const service = createCombatService({ home, nanoka: flowNanoka });
  const role = flowRole('stale');
  const input: CreatePlanInput = {
    id: 'flow-stale',
    characters: [1211, 1413, 1209],
    rotation: { cycle: { durationSeconds: 30, repeat: 1, hits: mainFlowHits() } },
  };
  const created = service.create(role, input);
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const daniya = 'daniya.outro.all-damage';

  // Replacing the round with a fresh hand-written step must drop derived instances and stale events.
  const manualHit: PlanHit = {
    id: 'manual',
    ownerId: 1413,
    skill: { type: '常态攻击', name: '化弦为剑' },
    formula: 'direct',
    element: 4,
    damageType: 0,
    baseStat: 'atk',
    multiplier: { kind: 'manual', percent: 100 },
    hits: 1,
    canCrit: false,
    source: { kind: 'manual', note: 'manual replacement test' },
  };
  const replaced = service.batch(role, 'flow-stale', 1, [
    {
      op: 'round',
      roundId: 'round-1',
      steps: [{ id: 'manual', kind: 'combo', hits: [manualHit] }],
    },
  ]);
  assert.equal(replaced.ok, true, replaced.ok ? '' : JSON.stringify(replaced.issues));
  if (replaced.ok) {
    const replacedRecord = readRecord(combatDirectory(home), role.roleKey, 'flow-stale');
    assert.ok(replacedRecord);
    if (replacedRecord) {
      const derivedIds = replacedRecord.baseline.mechanisms?.instances.filter(item => item.origin === 'derived') ?? [];
      assert.deepEqual(derivedIds, []);
      const report = settle(replacedRecord.baseline);
      assert.equal(report.entries.length, 1);
      assert.deepEqual(entryEffects(report, 'round-1::manual', daniya), []);
    }
  }

  // An invalid action in an edited step is rejected with a located error, not swallowed by fallback.
  const invalid = service.batch(role, 'flow-stale', replaced.ok ? replaced.value.revision : 2, [
    {
      op: 'set-step-state',
      roundId: 'round-1',
      stepId: 'manual',
      state: {
        actions: [{ id: 'bad', action: 'bogus', characterId: 1413 }],
      } as never,
    },
  ]);
  assert.equal(invalid.ok, false);
  if (!invalid.ok) {
    assert.equal(invalid.code, 'invalid');
    assert.ok(
      invalid.issues.some(item => item.path.includes('.actions[0].action')),
      JSON.stringify(invalid.issues),
    );
  }
  const still = service.read(role, 'flow-stale');
  assert.equal(still.ok, true);
  if (still.ok && replaced.ok) assert.equal(still.value.revision, replaced.value.revision);

  // A stale trace hitIds override is skipped by evaluation; remaining hits settle without its trigger.
  const staleInput: CreatePlanInput = {
    ...input,
    id: 'flow-stale-trace',
  };
  const second = service.create(role, staleInput);
  assert.equal(second.ok, true);
  if (!second.ok) return;
  const stale = service.batch(role, 'flow-stale-trace', 1, [
    {
      op: 'set-step-state',
      roundId: 'round-1',
      stepId: 'cycle-cast-4',
      state: {
        actions: [
          {
            id: 'stale',
            action: 'apply',
            characterId: 1413,
            effect: '集谐·偏移',
            basis: '已过期来源',
            hitIds: ['removed-hit'],
          },
        ],
      } as never,
    },
  ]);
  assert.equal(stale.ok, true, stale.ok ? '' : JSON.stringify(stale.issues));
  if (stale.ok) {
    const staleRecord = readRecord(combatDirectory(home), role.roleKey, 'flow-stale-trace');
    assert.ok(staleRecord);
    if (staleRecord) {
      const report = settle(staleRecord.baseline);
      assert.deepEqual(
        entryEffects(report, 'round-1::cycle-hit1', daniya).map(effect => effect.value),
        [15],
      );
      assert.deepEqual(
        entryEffects(report, 'round-1::cycle-hit2', daniya).map(effect => effect.value),
        [15],
      );
      assert.deepEqual(entryEffects(report, 'round-1::cycle-hit2', 'sonata.34.piece5'), []);
    }
  }
});

test('13.1 compact entry ids are unique per part, including actions and expanded segments, and step actions reject duplicates', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-flow-ids-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const service = createCombatService({ home, nanoka: flowNanoka });
  const role = flowRole('ids');

  const duplicateHitAction = service.validate(role, {
    id: 'dup-hit-action',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [
          { id: 'first', ownerId: 1413, move: '普攻·弦剑第一段伤害', step: 'same' },
          {
            id: 'first',
            ownerId: 1413,
            action: 'apply',
            effect: '集谐·偏移',
            basis: '同名动作与命中冲突',
            step: 'same',
          },
        ],
      },
    },
  });
  assert.equal(duplicateHitAction.ok, false);
  if (!duplicateHitAction.ok) {
    assert.ok(
      duplicateHitAction.issues.some(item => item.code === 'duplicate-id' && item.path.includes('hits.first.id')),
      JSON.stringify(duplicateHitAction.issues),
    );
  }
  const duplicateAction = service.create(role, {
    id: 'dup-action',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [
          { id: 'same', ownerId: 1211, action: 'mode', mode: '共鸣模态·集谐', step: 's' },
          { id: 'same', ownerId: 1211, action: 'mode', mode: '共鸣模态·聚爆', step: 's' },
        ],
      },
    },
  });
  assert.equal(duplicateAction.ok, false);
  if (!duplicateAction.ok) {
    assert.ok(
      duplicateAction.issues.some(item => item.code === 'duplicate-id' && item.path.includes('hits.same.id')),
      JSON.stringify(duplicateAction.issues),
    );
  }

  const expandedConflict = service.validate(role, {
    id: 'dup-expanded',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [
          { id: 'first', ownerId: 1413, move: '普攻·弦剑第四段伤害', step: 'a' },
          {
            id: 'first-s1',
            ownerId: 1413,
            action: 'apply',
            effect: '集谐·偏移',
            basis: '展开段与动作同名冲突',
            step: 'b',
          },
        ],
      },
    },
  });
  assert.equal(expandedConflict.ok, false);
  if (!expandedConflict.ok) {
    assert.ok(
      expandedConflict.issues.some(
        item =>
          item.code === 'duplicate-id' && item.path.includes('hits.first-s1.id') && item.detail.includes('expanded'),
      ),
      JSON.stringify(expandedConflict.issues),
    );
  }

  const expandedDamageConflict = service.validate(role, {
    id: 'dup-expanded-damage',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [
          { id: 'first', ownerId: 1413, move: '普攻·弦剑第四段伤害', step: 'a' },
          { id: 'first-s2', ownerId: 1413, move: '普攻·弦剑第一段伤害', step: 'b' },
        ],
      },
    },
  });
  assert.equal(expandedDamageConflict.ok, false);
  if (!expandedDamageConflict.ok) {
    assert.ok(
      expandedDamageConflict.issues.some(
        item => item.code === 'duplicate-id' && item.path.includes('hits.first-s2.id'),
      ),
      JSON.stringify(expandedDamageConflict.issues),
    );
  }

  const acrossParts = service.create(role, {
    id: 'reuse-across-parts',
    characters: [1211, 1413, 1209],
    rotation: {
      opener: {
        durationSeconds: 30,
        hits: [
          { id: 'same', ownerId: 1211, action: 'outro', mode: '共鸣模态·集谐', step: 'outro' },
          { id: 'intro', ownerId: 1413, action: 'intro', step: 'intro' },
        ],
      },
      cycle: {
        durationSeconds: 20,
        repeat: 2,
        hits: [{ id: 'same', ownerId: 1413, move: '普攻·弦剑第一段伤害', step: 'same-hit' }],
      },
    },
  });
  assert.equal(acrossParts.ok, true, acrossParts.ok ? '' : JSON.stringify(acrossParts.issues));
  if (acrossParts.ok) {
    const record = readRecord(combatDirectory(home), role.roleKey, 'reuse-across-parts');
    assert.ok(record);
    if (record) {
      const report = settle(record.baseline);
      assert.ok(report.entries.some(entry => entry.entryId === 'round-2::cycle-same'));
      assert.ok(report.entries.some(entry => entry.entryId === 'round-3::cycle-same'));
    }
  }

  const created = service.create(role, {
    id: 'manual-action-dup',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [{ id: 'hit', ownerId: 1413, move: '普攻·弦剑第一段伤害', step: 'hit' }],
      },
    },
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const duplicateActions = service.batch(role, 'manual-action-dup', 1, [
    {
      op: 'set-step-state',
      roundId: 'round-1',
      stepId: 'cycle-cast',
      state: {
        actions: [
          { id: 'dup', action: 'mode', characterId: 1211, mode: '共鸣模态·集谐' },
          { id: 'dup', action: 'mode', characterId: 1211, mode: '共鸣模态·聚爆' },
        ],
      } as never,
    },
  ]);
  assert.equal(duplicateActions.ok, false);
  if (!duplicateActions.ok) {
    assert.equal(duplicateActions.code, 'invalid');
    assert.ok(
      duplicateActions.issues.some(item => item.code === 'duplicate-id' && item.path.includes('.actions[1].id')),
      JSON.stringify(duplicateActions.issues),
    );
  }
  const unchanged = service.read(role, 'manual-action-dup');
  assert.equal(unchanged.ok && unchanged.value.revision, 1);
});

test('13.2 Yunlang stacks only on its wearer explicit offset trigger and caps at five without default full stacks', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-flow-yunlang-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const service = createCombatService({ home, nanoka: flowNanoka });
  const role = flowRole('yunlang');
  const hits: CompactHit[] = [{ id: 'pre', ownerId: 1413, move: '普攻·弦剑第一段伤害', step: 'pre' }];
  for (let index = 1; index <= 6; index++) {
    hits.push(
      {
        id: `apply${index}`,
        ownerId: 1413,
        action: 'apply',
        effect: '集谐·偏移',
        basis: `清宵第 ${index} 次明确附加集谐·偏移`,
        step: `apply${index}`,
      },
      { id: `hit${index}`, ownerId: 1413, move: '普攻·弦剑第一段伤害', step: `hit${index}` },
    );
  }
  const created = service.create(role, {
    id: 'flow-yunlang',
    characters: [1211, 1413, 1209],
    rotation: { cycle: { durationSeconds: 30, repeat: 1, hits } },
  });
  assert.equal(created.ok, true, created.ok ? '' : JSON.stringify(created.issues));
  if (!created.ok) return;
  const record = readRecord(combatDirectory(home), role.roleKey, 'flow-yunlang');
  assert.ok(record);
  if (!record) return;
  const weaponId = 'weapon.21020106.offset-stack-bonus';
  const instance = record.baseline.mechanisms?.instances.find(item => item.definitionId === weaponId);
  assert.ok(instance, 'the equipped Yunlang must be auto-derived once');
  assert.equal(instance?.parameters.stacks, 0, 'derived rule starts from zero stacks, not the manual default five');
  const definition = record.baseline.mechanisms?.definitions.find(item => item.id === weaponId);
  assert.ok(definition?.assumptions.some(text => text.includes('0.5 秒') && text.includes('理想间隔')));
  assert.equal(
    record.baseline.mechanisms?.instances.some(
      item => item.definitionId === 'weapon.21020106.max-stack-defense-ignore',
    ),
    false,
  );
  const report = settle(record.baseline);
  const values = (id: string) =>
    entryEffects(report, `round-1::cycle-${id}`, weaponId).map(effect => Number(effect.value.toFixed(4)));
  assert.deepEqual(values('pre'), []);
  assert.deepEqual(['hit1', 'hit2', 'hit3', 'hit4', 'hit5', 'hit6'].map(values), [
    [11.2],
    [22.4],
    [33.6],
    [44.8],
    [56],
    [56],
  ]);

  const wrongActor = service.create(role, {
    id: 'flow-yunlang-wrong-actor',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [
          { id: 'intro', ownerId: 1413, action: 'intro', step: 'intro' },
          {
            id: 'apply-other',
            ownerId: 1209,
            action: 'apply',
            effect: '集谐·偏移',
            basis: '莫宁声明附加集谐·偏移',
            step: 'apply',
          },
          { id: 'hit', ownerId: 1413, move: '普攻·弦剑第一段伤害', step: 'hit' },
        ],
      },
    },
  });
  assert.equal(wrongActor.ok, true);
  if (wrongActor.ok) {
    assert.equal(
      wrongActor.value.mechanisms.some(item => item.definitionId === weaponId),
      false,
      'another character applying offset must not trigger Qingxiao weapon stacks',
    );
  }

  const disabled = service.batch(role, 'flow-yunlang', 1, [
    { op: 'set-enabled', instanceId: `${weaponId}:1413`, enabled: false },
  ]);
  assert.equal(disabled.ok, true);
  if (disabled.ok) {
    const disabledRecord = readRecord(combatDirectory(home), role.roleKey, 'flow-yunlang');
    assert.ok(disabledRecord);
    if (disabledRecord) {
      const disabledReport = settle(disabledRecord.baseline);
      assert.deepEqual(entryEffects(disabledReport, 'round-1::cycle-hit1', weaponId), []);
    }
  }
});
