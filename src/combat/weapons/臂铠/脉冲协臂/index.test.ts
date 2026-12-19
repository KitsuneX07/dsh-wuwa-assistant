import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, 脉冲协臂 } from '../../../index.ts';

test('脉冲协臂在集谐·干涉目标受伤后叠普攻加成，0.5 秒触发间隔与叠层独立控制', () => {
  for (const [rank, value] of [
    [1, 0.06],
    [2, 0.067],
    [3, 0.075],
    [4, 0.082],
    [5, 0.09],
  ] as const) {
    const battle = createBattle({
      character: 1604,
      equipment: { weapon: 脉冲协臂(rank) },
      targetStates: ['集谐·干涉'],
    });
    const first = battle.input('basicAttack');
    assert.ok(first.ok);
    assert.ok(
      !first.events.filter(e => e.type === 'hit').some(hit => hit.modifiers.some(m => m.source === '脉冲协臂')),
    );
    assert.equal(battle.observe().equipment?.stacks.脉冲协臂, 1);
    assert.ok(battle.observe().cooldowns.includes('脉冲协臂'));
    assert.ok(battle.observe().equipment?.cooldowns?.includes('脉冲协臂'));
    const blocked = battle.input('basicAttack');
    assert.ok(blocked.ok);
    const blockedHits = blocked.events.filter(e => e.type === 'hit');
    assert.equal(blockedHits.length, 2);
    for (const hit of blockedHits)
      assert.deepEqual(
        hit.modifiers.filter(m => m.source === '脉冲协臂'),
        [{ source: '脉冲协臂', stat: 'basicBonus', value }],
      );
    assert.equal(battle.observe().equipment?.stacks.脉冲协臂, 1);
    for (const expected of [2, 3, 4, 4]) {
      assert.ok(battle.assumeCooldownReady('脉冲协臂').ok);
      const cast = battle.input('basicAttack');
      assert.ok(cast.ok);
      assert.equal(battle.observe().equipment?.stacks.脉冲协臂, expected);
    }
  }
});

test('脉冲协臂逐击时序、显式到期不取消耗冷却、无目标状态不触发', () => {
  const battle = createBattle({
    character: 1604,
    equipment: { weapon: 脉冲协臂(1) },
    targetStates: ['集谐·干涉'],
  });
  battle.input('basicAttack');
  assert.ok(battle.assumeStateExpired('脉冲协臂').ok);
  assert.ok(battle.assumeCooldownReady('脉冲协臂').ok);
  const next = battle.input('basicAttack');
  assert.ok(next.ok);
  const hits = next.events.filter(e => e.type === 'hit');
  assert.equal(hits.length, 2);
  assert.ok(!hits[0].modifiers.some(m => m.source === '脉冲协臂'));
  assert.deepEqual(
    hits[1].modifiers.filter(m => m.source === '脉冲协臂'),
    [{ source: '脉冲协臂', stat: 'basicBonus', value: 0.06 }],
  );

  const independent = createBattle({
    character: 1604,
    equipment: { weapon: 脉冲协臂(1) },
    targetStates: ['集谐·干涉'],
  });
  independent.input('basicAttack');
  assert.ok(independent.assumeStateExpired('脉冲协臂').ok);
  assert.ok(independent.observe().cooldowns.includes('脉冲协臂'));
  const stillCooling = independent.input('basicAttack');
  assert.ok(stillCooling.ok);
  assert.ok(
    !stillCooling.events.filter(e => e.type === 'hit').some(hit => hit.modifiers.some(m => m.source === '脉冲协臂')),
  );
  assert.equal(independent.observe().equipment?.stacks.脉冲协臂, undefined);

  const unmarked = createBattle({ character: 1604, equipment: { weapon: 脉冲协臂(1) } });
  assert.ok(unmarked.input('basicAttack').ok);
  assert.equal(unmarked.observe().equipment?.stacks.脉冲协臂, undefined);
  assert.ok(!unmarked.observe().cooldowns.includes('脉冲协臂'));
  assert.throws(() => 脉冲协臂(0));
});

test('脉冲协臂初始冷却只保存一份并阻断首次触发', () => {
  const battle = createBattle({
    character: 1604,
    equipment: { weapon: 脉冲协臂(1) },
    cooldowns: ['脉冲协臂'],
    targetStates: ['集谐·干涉'],
  });
  assert.deepEqual(battle.observe().cooldowns, ['脉冲协臂']);
  assert.ok(battle.input('basicAttack').ok);
  assert.equal(battle.observe().equipment?.stacks.脉冲协臂, undefined);
  assert.deepEqual(battle.observe().cooldowns, ['脉冲协臂']);
  assert.ok(battle.assumeCooldownReady('脉冲协臂').ok);
  assert.deepEqual(battle.observe().cooldowns, []);
  assert.equal(battle.assumeCooldownReady('脉冲协臂').ok, false);
});
