import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateDirectDamage, createBattle, settleCharacterDamage, 玻色星仪, 无归的谬误 } from '../../index.ts';

test('玻色星仪的攻击加成不加入无归的谬误生命上限计伤', () => {
  const battle = createBattle({
    character: 1604,
    equipment: { weapon: 玻色星仪(1), echo: 无归的谬误(5) },
  });
  assert.ok(battle.run([{ type: 'tuneBreak' }]).ok);
  const cast = battle.execute('无归的谬误');
  assert.ok(cast.ok);
  const echoHit = cast.events.find(e => e.type === 'echoHit');
  assert.ok(echoHit);
  assert.equal(echoHit.attribute, 'maxHp');
  assert.equal(echoHit.element, 'spectro');
  assert.ok(echoHit.modifiers.some(m => m.source === '玻色星仪' && m.stat === 'attackPercent' && m.value === 0.12));
  const setup = {
    level: 90,
    attack: 1000,
    baseAttack: 800,
    critRate: 0,
    critDamage: 1.5,
    maxHp: 12000,
    skillLevels: {},
    enemy: { id: 'enemy', level: 100, havocResistance: 0.4, spectroResistance: 0.1 },
  };
  const damage = settleCharacterDamage(1604, [cast.events], setup);
  assert.deepEqual(damage.unresolved, []);
  assert.equal(damage.hits.length, 1);
  assert.equal(damage.hits[0].input.attribute, 12000);
  assert.equal(damage.hits[0].input.multiplier, 0.1585);
  const expected = calculateDirectDamage({
    level: 90,
    attribute: 12000,
    multiplier: 0.1585,
    critRate: 0,
    critDamage: 1.5,
    enemyLevel: 100,
    resistance: 0.1,
  });
  assert.ok(Math.abs(damage.hits[0].damage.expected - expected.expected) < 1e-10);
  assert.ok(Math.abs((damage.totalExpected ?? 0) - expected.expected) < 1e-10);
});
