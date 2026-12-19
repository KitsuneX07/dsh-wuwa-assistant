import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, 漪澜浮录 } from '../../../index.ts';

test('漪澜浮录按精炼在普攻伤害后叠五层普攻加成，触发间隔与到期独立', () => {
  for (const [rank, value] of [
    [1, 0.032],
    [2, 0.04],
    [3, 0.048],
    [4, 0.056],
    [5, 0.064],
  ] as const) {
    const battle = createBattle({ character: 1604, equipment: { weapon: 漪澜浮录(rank) } });
    battle.input('basicAttack');
    assert.equal(battle.observe().equipment?.stacks.漪澜浮录, 1);
    assert.ok(battle.observe().cooldowns.includes('漪澜浮录'));
    for (const expected of [2, 3, 4, 5, 5]) {
      assert.ok(battle.assumeCooldownReady('漪澜浮录').ok);
      const cast = battle.input('basicAttack');
      assert.ok(cast.ok);
      assert.equal(battle.observe().equipment?.stacks.漪澜浮录, expected);
    }
    // 触发后的下一击在冷却内仍吃到已叠满的加成，层数不再增加。
    assert.ok(battle.assumeStateExpired('漪澜浮录').ok);
    assert.ok(battle.assumeCooldownReady('漪澜浮录').ok);
    const perHit = battle.input('basicAttack');
    assert.ok(perHit.ok);
    const hits = perHit.events.filter(e => e.type === 'hit');
    assert.ok(hits.length > 1);
    assert.ok(!hits[0].modifiers.some(m => m.source === '漪澜浮录'));
    assert.deepEqual(
      hits[1].modifiers.filter(m => m.source === '漪澜浮录'),
      [{ source: '漪澜浮录', stat: 'basicBonus', value }],
    );
    assert.equal(battle.observe().equipment?.stacks.漪澜浮录, 1);
  }
});

test('漪澜浮录冷却内不叠层，显式到期不清冷却，重新触发从一层开始', () => {
  const battle = createBattle({ character: 1604, equipment: { weapon: 漪澜浮录(1) } });
  battle.input('basicAttack');
  assert.equal(battle.observe().equipment?.stacks.漪澜浮录, 1);
  const cooling = battle.input('basicAttack');
  assert.ok(cooling.ok);
  assert.equal(battle.observe().equipment?.stacks.漪澜浮录, 1);
  for (const hit of cooling.events.filter(e => e.type === 'hit'))
    assert.deepEqual(
      hit.modifiers.filter(m => m.source === '漪澜浮录'),
      [{ source: '漪澜浮录', stat: 'basicBonus', value: 0.032 }],
    );
  assert.ok(battle.assumeStateExpired('漪澜浮录').ok);
  assert.ok(battle.observe().cooldowns.includes('漪澜浮录'));
  const blocked = battle.input('basicAttack');
  assert.ok(blocked.ok);
  assert.equal(battle.observe().equipment?.stacks.漪澜浮录, undefined);
  assert.ok(
    !blocked.events.filter(e => e.type === 'hit').some(hit => hit.modifiers.some(m => m.source === '漪澜浮录')),
  );
  assert.ok(battle.assumeCooldownReady('漪澜浮录').ok);
  battle.input('basicAttack');
  assert.equal(battle.observe().equipment?.stacks.漪澜浮录, 1);
  assert.throws(() => 漪澜浮录(0));
});

test('漪澜浮录初始冷却只保存一份，一次 ready 后再次 ready 不再成功', () => {
  const battle = createBattle({
    character: 1604,
    equipment: { weapon: 漪澜浮录(1) },
    cooldowns: ['漪澜浮录'],
  });
  assert.deepEqual(battle.observe().cooldowns, ['漪澜浮录']);
  const hit = battle.input('basicAttack');
  assert.ok(hit.ok);
  assert.equal(battle.observe().equipment?.stacks.漪澜浮录, undefined);
  assert.deepEqual(battle.observe().cooldowns, ['漪澜浮录']);
  assert.ok(battle.assumeCooldownReady('漪澜浮录').ok);
  assert.deepEqual(battle.observe().cooldowns, []);
  const second = battle.assumeCooldownReady('漪澜浮录');
  assert.equal(second.ok, false);
  assert.deepEqual(second.reason, { type: 'not_on_cooldown' });
  assert.ok(battle.input('basicAttack').ok);
  assert.equal(battle.observe().equipment?.stacks.漪澜浮录, 1);
  assert.ok(battle.observe().cooldowns.includes('漪澜浮录'));
});

test('漪澜浮录初始冷却依装备校验，其他武器不接受该冷却组', () => {
  assert.throws(
    () => createBattle({ character: 1604, equipment: { weapon: 漪澜浮录(1) }, cooldowns: ['脉冲协臂'] }),
    /unknown_cooldown/,
  );
  assert.throws(
    () => createBattle({ character: 1604, equipment: { weapon: undefined }, cooldowns: ['漪澜浮录'] }),
    /unknown_cooldown/,
  );
});
