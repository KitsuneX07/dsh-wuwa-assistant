import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Grant } from '../src/host/grant.ts';
import type { NanokaLookup } from '../src/host/combat/nanoka-read.ts';
import { combatDirectory, readRecord } from '../src/host/combat/record-store.ts';
import { createCombatService } from '../src/host/combat/service.ts';
import { settle } from '../src/host/combat/index.ts';
import type { CreatePlanInput } from '../src/host/combat/service.ts';
import { combatTool } from '../src/host/tools/combat.ts';
import { deriveMechanismFlow } from '../src/host/combat/derive.ts';
import type { PlanHit } from '../src/shared/combat/contracts.ts';
import { text } from './combat-service-fixtures.ts';
import {
  CHAIN_FLOW_FIXTURE,
  flowNanoka,
  flowRole,
  applied,
  entryEffects,
  mainFlowHits,
} from './combat-flow-fixtures.ts';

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
