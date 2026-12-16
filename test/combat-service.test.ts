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
import type { CombatRole } from '../src/host/combat/service.ts';
import { combatTool, guestKey } from '../src/host/tools/combat.ts';
import { templates } from '../src/host/combat/templates.ts';
import { createEditor } from '../src/host/combat/editor.ts';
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
          step('outro', [], [{ kind: 'cast', characterId: 1211, trigger: 'daniya:outro' }]),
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
  assert.ok(
    trialed.notices.some(notice => notice.includes('stat-change trial adds declared final-stat percentage deltas')),
  );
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
  const reopened = service.editor(role, { action: 'open', id: 'stat-base' });
  assert.equal(reopened.ok, true);
  if (!reopened.ok) return;
  assert.equal(reopened.value.revision, 1);
  rmSync(home, { recursive: true, force: true });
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
    const conditional = service.trial(role, 'full105', {
      character: 1413,
      weapon: { id: 21000002, attack: 800, secondary, passive: { status: 'conditional-only' } },
    });
    assert.equal(conditional.ok, true, conditional.ok ? '' : conditional.issues.map(item => item.detail).join('; '));
    if (!conditional.ok) return;
    assert.ok(conditional.notices.some(notice => /conditional-only.*excluded/.test(notice)));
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
  const [execution, status] = coefficients.report.entries;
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
