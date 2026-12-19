import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, 源能机锋 } from '../../../index.ts';

test('源能机锋按精炼在集谐·干涉目标受伤后提升解放伤害，当击不追溯且刷新', () => {
  for (const [rank, value] of [
    [1, 0.24],
    [2, 0.27],
    [3, 0.3],
    [4, 0.33],
    [5, 0.36],
  ] as const) {
    const battle = createBattle({
      character: 1302,
      equipment: { weapon: 源能机锋(rank) },
      targetStates: ['集谐·干涉'],
    });
    const result = battle.input('liberation');
    assert.ok(result.ok);
    const hits = result.events.filter(e => e.type === 'hit');
    assert.equal(hits.length, 7);
    assert.ok(!hits[0].modifiers.some(m => m.source === '源能机锋'));
    for (const hit of hits.slice(1))
      assert.deepEqual(
        hit.modifiers.filter(m => m.source === '源能机锋'),
        [{ source: '源能机锋', stat: 'liberationBonus', value }],
      );
    assert.equal(battle.observe().equipment?.stacks.源能机锋, 1);
    assert.ok(battle.assumeStateExpired('源能机锋').ok);

    const marked = battle.input('basicAttack');
    assert.ok(marked.ok);
    assert.equal(battle.observe().equipment?.stacks.源能机锋, 1);
  }
});

test('集谐·干涉需显式提供或移除，移除后造成伤害不再触发', () => {
  const battle = createBattle({ character: 1604, equipment: { weapon: 源能机锋(1) } });
  assert.equal(battle.input('basicAttack').ok, true);
  assert.equal(battle.observe().equipment?.stacks.源能机锋, undefined);
  assert.ok(battle.assumeTargetState('集谐·干涉', true).ok);
  assert.deepEqual(battle.observe().debuffs, ['集谐·干涉']);
  assert.ok(battle.input('basicAttack').ok);
  assert.equal(battle.observe().equipment?.stacks.源能机锋, 1);
  assert.ok(battle.assumeStateExpired('源能机锋').ok);
  assert.ok(battle.assumeTargetState('集谐·干涉', false).ok);
  assert.deepEqual(battle.observe().debuffs, []);
  assert.ok(battle.input('basicAttack').ok);
  assert.equal(battle.observe().equipment?.stacks.源能机锋, undefined);
  assert.throws(() => 源能机锋(0));
  assert.throws(() => 源能机锋(1.5));
});
