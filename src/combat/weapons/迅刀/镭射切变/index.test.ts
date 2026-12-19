import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, 镭射切变 } from '../../../index.ts';

test('镭射切变按精炼在集谐·干涉目标受伤后提升技能伤害，逐击生效并显式到期', () => {
  for (const [rank, value] of [
    [1, 0.24],
    [2, 0.27],
    [3, 0.3],
    [4, 0.33],
    [5, 0.36],
  ] as const) {
    const battle = createBattle({
      character: 1604,
      equipment: { weapon: 镭射切变(rank) },
      targetStates: ['集谐·干涉'],
    });
    const cast = battle.input('resonanceSkill');
    assert.ok(cast.ok);
    const hits = cast.events.filter(e => e.type === 'hit');
    assert.equal(hits.length, 2);
    assert.ok(!hits[0].modifiers.some(m => m.source === '镭射切变'));
    assert.deepEqual(
      hits[1].modifiers.filter(m => m.source === '镭射切变'),
      [{ source: '镭射切变', stat: 'resonanceSkillBonus', value }],
    );
    assert.ok(battle.assumeStateExpired('镭射切变').ok);
    assert.ok(battle.assumeCooldownReady('resonanceSkill').ok);
    const after = battle.input('resonanceSkill');
    assert.ok(after.ok);
    const afterHits = after.events.filter(e => e.type === 'hit');
    assert.ok(!afterHits[0].modifiers.some(m => m.source === '镭射切变'));
    assert.ok(afterHits[1].modifiers.some(m => m.source === '镭射切变'));
  }
  const unmarked = createBattle({ character: 1604, equipment: { weapon: 镭射切变(1) } });
  assert.ok(unmarked.input('resonanceSkill').ok);
  assert.equal(unmarked.observe().equipment?.stacks.镭射切变, undefined);
  assert.throws(() => 镭射切变(6));
});
