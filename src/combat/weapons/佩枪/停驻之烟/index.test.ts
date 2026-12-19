import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTeam, 停驻之烟 } from '../../../index.ts';

test('停驻之烟在延奏交接后把攻击加成授予入场角色，不计给其他队员且可到期', () => {
  for (const [rank, value] of [
    [1, 0.1],
    [2, 0.125],
    [3, 0.15],
    [4, 0.175],
    [5, 0.2],
  ] as const) {
    const team = createTeam([
      { character: 1604, equipment: { weapon: 停驻之烟(rank) } },
      { character: 1102, equipment: {} },
      { character: 1503, equipment: {} },
    ]);
    assert.ok(team.swap(1102, 'intro').ok);
    assert.deepEqual(team.observe(1604).received, []);
    const received = team.observe(1102).received.find(e => e.source === '停驻之烟');
    assert.equal(received?.stat, 'attackPercent');
    assert.equal(received?.value, value);
    assert.equal(received?.seconds, 14);
    const cast = team.act({ type: 'input', input: 'basicAttack' });
    assert.ok(cast.ok);
    const hit = cast.events.find(e => e.type === 'hit');
    assert.ok(hit);
    assert.deepEqual(
      hit.modifiers.filter(m => m.source === '停驻之烟').map(({ source, stat, value }) => ({ source, stat, value })),
      [{ source: '停驻之烟', stat: 'attackPercent', value }],
    );
    assert.ok(team.expire(1102, '停驻之烟').ok);
    const expired = team.act({ type: 'input', input: 'basicAttack' });
    assert.ok(expired.ok);
    assert.ok(!expired.events.filter(e => e.type === 'hit').some(h => h.modifiers.some(m => m.source === '停驻之烟')));
  }

  const normal = createTeam([
    { character: 1604, equipment: { weapon: 停驻之烟(1) } },
    { character: 1102, equipment: {} },
    { character: 1503, equipment: {} },
  ]);
  assert.ok(normal.swap(1102, 'normal').ok);
  assert.deepEqual(normal.observe(1102).received, []);
  assert.deepEqual(normal.observe(1102).equipment?.stacks, {});
});
