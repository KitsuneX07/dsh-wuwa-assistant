import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, 浩境粼光 } from '../../../index.ts';

test('浩境粼光按精炼和共鸣技能施放叠三层，触发当次施放不消耗层数上限外的层', () => {
  for (const [rank, value] of [
    [1, 0.07],
    [2, 0.0875],
    [3, 0.105],
    [4, 0.1225],
    [5, 0.14],
  ] as const) {
    const battle = createBattle({ character: 1604, equipment: { weapon: 浩境粼光(rank) } });
    for (const expected of [1, 2, 3, 3]) {
      const cast = battle.input('resonanceSkill');
      assert.ok(cast.ok);
      assert.equal(battle.observe().equipment?.stacks.浩境粼光, expected);
      assert.ok(battle.assumeCooldownReady('resonanceSkill').ok);
    }
    const liberation = battle.input('liberation');
    assert.ok(liberation.ok);
    const hits = liberation.events.filter(e => e.type === 'hit');
    for (const hit of hits)
      assert.deepEqual(
        hit.modifiers.filter(m => m.source === '浩境粼光'),
        [{ source: '浩境粼光', stat: 'liberationBonus', value: value * 3 }],
      );
    assert.ok(battle.assumeStateExpired('浩境粼光').ok);
    assert.ok(battle.assumeCooldownReady('liberation').ok);
    const expired = battle.input('liberation');
    assert.ok(expired.ok);
    assert.ok(
      !expired.events.filter(e => e.type === 'hit').some(hit => hit.modifiers.some(m => m.source === '浩境粼光')),
    );
  }
  assert.throws(() => 浩境粼光(0));
});
