import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, 玻色星仪 } from '../../../index.ts';

test('玻色星仪在任意队员施放谐度破坏技后同时提升自身攻击与普攻伤害', () => {
  for (const [rank, value] of [
    [1, 0.12],
    [2, 0.135],
    [3, 0.15],
    [4, 0.165],
    [5, 0.18],
  ] as const) {
    const team = createTeam([
      { character: 1102, equipment: {} },
      { character: 1604, equipment: { weapon: 玻色星仪(rank) } },
      { character: 1503, equipment: {} },
    ]);
    assert.ok(team.act({ type: 'tuneBreak' }).ok);
    assert.equal(team.observe(1604).equipment?.stacks.玻色星仪, 1);
    assert.ok(team.swap(1604, 'intro').ok);
    const cast = team.act({ type: 'input', input: 'basicAttack' });
    assert.ok(cast.ok);
    const hit = cast.events.find(e => e.type === 'hit');
    assert.ok(hit);
    assert.deepEqual(
      hit.modifiers.filter(m => m.source === '玻色星仪'),
      [
        { source: '玻色星仪', stat: 'attackPercent', value },
        { source: '玻色星仪', stat: 'basicBonus', value },
      ],
    );
    assert.ok(team.expire(1604, '玻色星仪').ok);
    const expired = team.act({ type: 'input', input: 'basicAttack' });
    assert.ok(expired.ok);
    assert.ok(!expired.events.filter(e => e.type === 'hit').some(h => h.modifiers.some(m => m.source === '玻色星仪')));
  }

  const single = createBattle({ character: 1604, equipment: { weapon: 玻色星仪(1) } });
  assert.ok(single.run([{ type: 'tuneBreak' }]).ok);
  assert.equal(single.observe().equipment?.stacks.玻色星仪, 1);
  assert.ok(single.assumeStateExpired('玻色星仪').ok);
  assert.equal(single.observe().equipment?.stacks.玻色星仪, undefined);
  assert.throws(() => 玻色星仪(6));
});
