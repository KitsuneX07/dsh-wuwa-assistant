import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateDirectDamage } from '../index.ts';

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≠ ${expected}`);
}

// 一级破命首击，变格和一链。公式见 dev-docs/combat/direct-damage.md#乘区与精度。
const hit = {
  level: 90,
  attribute: 2000,
  multiplier: 1.39,
  bonus: 0.5,
  critRate: 0.6,
  critDamage: 2.2,
  enemyLevel: 90,
  resistance: 0.1,
};

test('单击按敌人等级和对应抗性结算，暴击和期望全程保留小数', () => {
  const damage = calculateDirectDamage(hit);
  assert.equal(damage.base, 2780);
  near(damage.defenseMultiplier, 0.5013192612);
  assert.equal(damage.resistanceMultiplier, 0.9);
  near(damage.nonCrit, 1881.4511873350923);
  near(damage.crit, 4139.1926121372035);
  near(damage.expected, 3236.096042216359);
  near(calculateDirectDamage({ ...hit, enemyLevel: 100 }).expected, 3152.905912596401);
  near(calculateDirectDamage({ ...hit, resistance: 0.4 }).expected, 2157.3973614775728);
});

test('90 对 100 级，减防和无视防御分开乘算，增伤与加深分区', () => {
  const base = { ...hit, enemyLevel: 100, bonus: 0 };
  const initial = calculateDirectDamage(base).nonCrit;
  const reduced = { ...base, defenseReduction: 0.12 };
  const ignored = { ...reduced, defenseIgnore: 0.26 };
  near(calculateDirectDamage(reduced).nonCrit / initial, 1.0654031551);
  near(calculateDirectDamage(ignored).nonCrit / initial, 1.217189088);
  near(calculateDirectDamage({ ...base, bonus: 0.4, amplification: 0.25 }).nonCrit / initial, 1.75);
});

test('有效抗性跨过零时折半，暴击率封顶后期望等于暴击', () => {
  const negative = calculateDirectDamage({ ...hit, resistance: -0.04, critRate: 1.1 });
  assert.equal(negative.resistanceMultiplier, 1.02);
  near(negative.nonCrit / calculateDirectDamage(hit).nonCrit, 1.1333333333);
  assert.equal(negative.critRate, 1);
  assert.equal(negative.expected, negative.crit);
  const noCrit = calculateDirectDamage({ ...hit, resistance: 0, critRate: 0 });
  assert.equal(noCrit.resistanceMultiplier, 1);
  assert.equal(noCrit.expected, noCrit.nonCrit);
});

test('无效面板、倍率、抗性和防御修正不能产生结算数值', () => {
  for (const change of [
    { level: 0 },
    { enemyLevel: 1.5 },
    { attribute: -1 },
    { multiplier: 0 },
    { critRate: Number.NaN },
    { critDamage: 0.5 },
    { resistance: Infinity },
    { bonus: Number.NaN },
    { amplification: -2 },
    { defenseReduction: 1.2 },
    { defenseIgnore: -0.1 },
    { independentMultipliers: [-0.5] },
  ])
    assert.throws(() => calculateDirectDamage({ ...hit, ...change }), RangeError);
});

test('有效抗性达到 80% 后使用高抗公式', () => {
  near(calculateDirectDamage({ ...hit, resistance: 0.8 }).resistanceMultiplier, 0.2);
  near(calculateDirectDamage({ ...hit, resistance: 0.9 }).resistanceMultiplier, 0.1818181818);
  near(calculateDirectDamage({ ...hit, resistance: 1.8 }).resistanceMultiplier, 0.1);
});
