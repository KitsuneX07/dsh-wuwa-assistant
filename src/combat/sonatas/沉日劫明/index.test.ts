import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle } from '../../index.ts';
import { 沉日劫明 } from './index.ts';

test('沉日劫明按普攻和重击施放叠四层，触发当击生效，切换保留，技能不叠层', () => {
  for (const pieces of [4, 5]) {
    const battle = createBattle({ character: 1604, equipment: { sonata: 沉日劫明(pieces) } });
    const result = battle.run(
      ['普攻第一段', '普攻第二段', '行刃', '重击', '切出', '切入', '普攻第一段', '普攻第二段'].map(action => ({
        type: 'execute',
        action,
      })),
    );
    assert.ok(result.ok);
    for (const [i, step] of result.events.entries()) {
      const n = [1, 2, 2, 3, 3, 3, 4, 4][i];
      for (const hit of step.filter(e => e.type === 'hit'))
        assert.deepEqual(
          hit.modifiers,
          pieces === 5 ? [{ source: '沉日劫明', stat: 'havocBonus', value: n * 0.075 }] : [],
        );
    }
    assert.equal(battle.assumeStateExpired('沉日劫明').ok, pieces === 5);
  }
});

test('按普攻键暂计空中攻击和闪避反击，声明到期后重新起层', () => {
  const battle = createBattle({ character: 1604, equipment: { sonata: 沉日劫明(5) } });
  const result = battle.run([
    { type: 'input', input: 'jump' },
    { type: 'input', input: 'basicAttack' },
    { type: 'dodgeSuccess' },
    { type: 'input', input: 'basicAttack' },
    { type: 'stateExpired', state: '沉日劫明' },
    { type: 'input', input: 'heavyAttack' },
  ]);
  assert.ok(result.ok);
  assert.deepEqual(
    result.events
      .flat()
      .filter(e => e.type === 'equipment')
      .map(e => e.stacks),
    [1, 2, 1],
  );
});
