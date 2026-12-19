import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, 相位涟漪 } from '../../../index.ts';

test('相位涟漪在任意队员施放谐度破坏技后提升自身全属性伤害，前后台保留并可显式到期', () => {
  for (const [rank, value] of [
    [1, 0.2],
    [2, 0.225],
    [3, 0.25],
    [4, 0.275],
    [5, 0.3],
  ] as const) {
    const team = createTeam([
      { character: 1102, equipment: {} },
      { character: 1604, equipment: { weapon: 相位涟漪(rank) } },
      { character: 1503, equipment: {} },
    ]);
    const trigger = team.act({ type: 'tuneBreak' });
    assert.ok(trigger.ok);
    assert.ok(trigger.events.some(e => e.type === 'tuneBreak' && e.source === 1102));
    assert.deepEqual(
      team.trace.map(step => step.character),
      [1102, 1604],
    );
    assert.deepEqual(team.trace[1].events, [{ type: 'equipment', source: '相位涟漪', stacks: 1, seconds: 14 }]);
    assert.equal(team.observe(1604).equipment?.stacks.相位涟漪, 1);
    assert.ok(team.swap(1604, 'intro').ok);
    const cast = team.act({ type: 'input', input: 'basicAttack' });
    assert.ok(cast.ok);
    const hit = cast.events.find(e => e.type === 'hit');
    assert.ok(hit);
    assert.deepEqual(
      hit.modifiers.filter(m => m.source === '相位涟漪'),
      [{ source: '相位涟漪', stat: 'damageBonus', value }],
    );
    assert.ok(team.expire(1604, '相位涟漪').ok);
    const expired = team.act({ type: 'input', input: 'basicAttack' });
    assert.ok(expired.ok);
    assert.ok(!expired.events.filter(e => e.type === 'hit').some(h => h.modifiers.some(m => m.source === '相位涟漪')));
  }

  const single = createBattle({ character: 1604, equipment: { weapon: 相位涟漪(1) } });
  assert.ok(single.run([{ type: 'tuneBreak' }]).ok);
  assert.equal(single.observe().equipment?.stacks.相位涟漪, 1);
  const hit = single.input('basicAttack');
  assert.ok(hit.ok);
  assert.ok(
    hit.events
      .filter(e => e.type === 'hit')
      .some(h => h.modifiers.some(m => m.source === '相位涟漪' && m.value === 0.2)),
  );
  assert.ok(single.assumeStateExpired('相位涟漪').ok);
});
