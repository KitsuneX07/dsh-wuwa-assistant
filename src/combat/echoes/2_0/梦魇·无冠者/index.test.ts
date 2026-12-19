import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, settleHavocRoverDamage } from '../../../index.ts';
import { 梦魇无冠者 } from './index.ts';

test('梦魇·无冠者首击后强化，仅作用于自身，三次后需要恢复次数', () => {
  const echo = 梦魇无冠者(5);
  const battle = createBattle({ character: 1604, equipment: { echo } });
  const cast = { type: 'execute', action: echo.source } as const;
  const result = battle.run([cast, { type: 'input', input: 'basicAttack' }, cast, cast, cast]);
  assert.equal(result.ok, false);
  assert.equal(result.events.length, 4);
  const setup = {
    level: 90,
    attack: 1000,
    critRate: 0,
    critDamage: 1.5,
    skillLevels: { 1: 1 },
    enemy: { id: 'enemy', level: 90, havocResistance: 0 },
  };
  const damage = settleHavocRoverDamage(result.events, setup);
  assert.deepEqual(
    damage.hits.map(h => h.input.bonus),
    [0.12, 0.24, 0.32, 0.32],
  );
  assert.ok(Math.abs(damage.hits[0].input.multiplier - 2.646) < 1e-10);
  assert.equal(result.state.resources.resonance.value, 11.61);
  assert.ok(battle.assumeCooldownReady(echo.source).ok);
  assert.ok(battle.assumeStateExpired(echo.source).ok);
  const last = battle.run([cast, cast]);
  assert.equal(last.events.length, 1);
  assert.equal(settleHavocRoverDamage(last.events, setup).hits[0].input.bonus, 0.12);
});
