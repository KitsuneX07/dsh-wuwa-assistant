import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle } from '../../../index.ts';
import { 千古洑流 } from './index.ts';

test('千古洑流按精炼和施放次数增攻，满层刷新，显式到期', () => {
  for (const [rank, one] of [
    [1, 0.06],
    [2, 0.075],
    [3, 0.09],
    [4, 0.105],
    [5, 0.12],
  ]) {
    const battle = createBattle({ character: 1604, equipment: { weapon: 千古洑流(rank) } });
    for (const value of [one, one * 2, one * 2]) {
      const cast = battle.input('resonanceSkill');
      assert.ok(cast.ok);
      const hits = cast.events.filter(e => e.type === 'hit');
      assert.ok(hits.length > 1);
      for (const hit of hits) assert.deepEqual(hit.modifiers, [{ source: '千古洑流', stat: 'attackPercent', value }]);
      assert.ok(battle.assumeCooldownReady('resonanceSkill').ok);
    }
    assert.ok(battle.assumeStateExpired('千古洑流').ok);
    const basic = battle.input('basicAttack');
    assert.ok(basic.ok);
    assert.deepEqual(basic.events.find(e => e.type === 'hit')?.modifiers, []);
  }
  assert.throws(() => 千古洑流(0));
});
