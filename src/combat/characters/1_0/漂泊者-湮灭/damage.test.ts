import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  千古洑流,
  梦魇无冠者,
  沉日劫明,
  createBattle,
  createTeam,
  settleCharacterDamage,
  settleHavocRoverDamage,
} from '../../../index.ts';

const setup = {
  level: 90,
  attack: 2000,
  critRate: 0.6,
  critDamage: 2.2,
  skillLevels: { 7: 1 },
  enemy: { id: 'boss', level: 90, havocResistance: 0.1 },
};

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≠ ${expected}`);
}

function combo(sequence: number) {
  const battle = createBattle({
    character: 1604,
    target: 'boss',
    sequence,
    passives: ['变格'],
    resources: { 暗流: 100 },
  });
  const result = battle.run([
    { type: 'execute', action: '灭音' },
    { type: 'execute', action: '破命' },
  ]);
  assert.ok(result.ok);
  return result.events;
}

test('破命从回路节点取倍率，按共鸣技能吃一链。重复 ID 逐击结算后保留期望小数', () => {
  for (const sequence of [0, 1]) {
    const result = settleHavocRoverDamage(combo(sequence), setup);
    assert.deepEqual(result.unresolved, []);
    const [first, ...hits] = result.hits;
    near(first.damage.expected, 1781.0168865435355);
    assert.equal(first.damage.bonusMultiplier, 1);
    assert.deepEqual(
      hits.map(h => h.input.multiplier),
      [1.39, 1.39, 0.05, 0.05, 0.05, 0.05],
    );
    assert.ok(hits.every(h => h.step === 2 && h.damage.bonusMultiplier === (sequence ? 1.5 : 1.2)));
    near(hits[0].damage.expected, sequence ? 3236.096042216359 : 2588.876833773087);
    near(
      hits.reduce((sum, h) => sum + h.damage.expected, 0),
      sequence ? 6937.817414248021 : 5550.253931398417,
    );
    assert.ok(result.totalExpected !== null);
    near(result.totalExpected, sequence ? 8718.834300791557 : 7331.270817941953);
  }
});

test('灭音命中后才施加四链、变格和六链，固定面板与当次修正相加且可重放', () => {
  const events = combo(6);
  const enhanced = {
    ...setup,
    skillLevels: { 2: 1, 7: 10 },
    havocBonus: 0.3,
    typeBonus: { resonanceSkill: 0.1, heavy: 0.05 },
  };
  const result = settleHavocRoverDamage(events, enhanced);
  const [before, after] = result.hits;
  assert.equal(before.input.resistance, 0.1);
  assert.equal(before.damage.critRate, 0.6);
  near(before.damage.bonusMultiplier, 1.35);
  assert.equal(after.input.multiplier, 2.7635);
  assert.equal(after.input.resistance, 0);
  assert.equal(after.damage.critRate, 0.85);
  near(after.damage.bonusMultiplier, 1.9);
  assert.deepEqual(settleHavocRoverDamage(events, enhanced), result);
});

test('唤声使用三次文本倍率，五链只取当段五次结算之和的一半', () => {
  const result = createBattle({
    character: 1604,
    target: 'boss',
    sequence: 5,
    states: ['暗涌'],
    resources: { 暗流: 100 },
  }).run([
    ...Array.from({ length: 5 }, () => ({ type: 'input', input: 'basicAttack' }) as const),
    { type: 'execute', action: '唤声' },
  ]);
  assert.ok(result.ok);
  const report = settleHavocRoverDamage(result.events, { ...setup, typeBonus: { basic: 0.5 } });
  assert.equal(report.hits.length, 15);
  assert.ok(report.hits.slice(-3).every(h => h.step === 6 && h.input.multiplier === 1.433));
  near(report.hits[14].damage.expected, 2224.1369920844327);
  assert.equal(report.additional.length, 1);
  assert.equal(report.additional[0].step, 5);
  near(report.additional[0].expected, 1336.111883905013);
  assert.deepEqual(report.unresolved, []);
  assert.ok(report.totalExpected !== null);
  near(report.totalExpected - report.hits.reduce((sum, h) => sum + h.damage.expected, 0), 1336.111883905013);

  const incomplete = result.events.map(step =>
    step.filter(event => event.type !== 'hit' || event.damageId !== 1604004010),
  );
  const partial = settleHavocRoverDamage(incomplete, setup);
  assert.equal(partial.additional.length, 0);
  assert.equal(partial.unresolved[0].reason, 'incomplete_base_hits');
  assert.equal(partial.totalExpected, null);
  assert.ok(partial.subtotalExpected > 0);
});

test('缺技能等级、缺倍率及错误目标时指出具体步骤，保留能结算的命中', () => {
  const events = combo(1);
  const hit = events[1].find(e => e.type === 'hit' && e.damageId !== undefined);
  assert.ok(hit);
  const report = settleHavocRoverDamage([...events, [{ ...hit, damageId: 42 }], [{ ...hit, target: 'other' }]], setup);
  assert.deepEqual(
    report.unresolved.map(issue => [issue.step, issue.reason]),
    [
      [3, 'missing_rate'],
      [4, 'target_mismatch'],
    ],
  );
  assert.equal(report.hits.length, 7);
  assert.equal(report.totalExpected, null);
  const missing = settleHavocRoverDamage(events, { ...setup, skillLevels: { 2: 1 } });
  assert.equal(missing.unresolved.length, 7);
  assert.equal(missing.unresolved[0].reason, 'missing_skill_level');
  assert.equal(missing.totalExpected, null);
});

test('固定的加深、减防、无视防御和独立系数逐击生效，乘区可追溯', () => {
  const events = combo(0);
  const settings = {
    ...setup,
    enemy: { ...setup.enemy, level: 100 },
    amplification: 0.25,
    defenseReduction: 0.12,
    defenseIgnore: 0.26,
    independentMultipliers: [1.1, 1.2],
  };
  const { hits } = settleHavocRoverDamage(events, settings);
  for (const hit of hits) {
    near(hit.damage.effectiveDefense, 1036.7104);
    near(hit.damage.amplificationMultiplier, 1.25);
    near(hit.damage.independentMultiplier, 1.32);
  }
  near(hits[1].damage.nonCrit, 2945.1983298538626);
});

test('三套强化普攻攻略回放，44 击全部结算，非法后缀不产生伤害', () => {
  const battle = createBattle({
    character: 1604,
    equipment: {},
    target: 'boss',
    resources: { 暗流: 100, resonance: 125 },
  });
  const chain = ['闪避', '强化普攻第一段', '强化普攻第二段', '强化普攻第三段', '强化普攻第四段', '强化普攻第五段'];
  const result = battle.run(
    ['灭音', ...chain, '破命', ...chain, ...chain, '临渊死寂', '临渊死寂'].map(action => ({ type: 'execute', action })),
  );
  assert.equal(result.ok, false);
  const options = { ...setup, skillLevels: { 7: 1, 3: 1 } };
  const report = settleHavocRoverDamage(result.events, options);
  assert.equal(report.hits.length, 44);
  assert.ok(report.totalExpected !== null);
  near(report.totalExpected, 36008.35883905013);
  const saved = battle.record();
  const replay = createBattle(saved.initial).run(saved.steps);
  assert.deepEqual(settleHavocRoverDamage(replay.events, options), report);
});

test('行刃和破命各叠一次，增攻仅乘基础攻击，失败的破命不触发', () => {
  const equipment = { weapon: 千古洑流(1), sonata: 沉日劫明(5), echo: 梦魇无冠者(5) };
  for (const sequence of [0, 2]) {
    const battle = createBattle({ character: 1604, target: 'boss', resources: { 暗流: 60 }, sequence, equipment });
    const result = battle.run(['行刃', '灭音', '破命', '强化普攻第一段'].map(action => ({ type: 'execute', action })));
    assert.equal(result.ok, sequence === 2);
    assert.equal(result.state.equipment?.stacks.千古洑流, sequence === 2 ? 2 : 1);
    const settled = settleHavocRoverDamage(result.events, { ...setup, baseAttack: 999, skillLevels: { 2: 8, 7: 10 } });
    assert.ok(settled.totalExpected);
    for (const { step, input } of settled.hits) {
      near(input.attribute, step < 3 ? 2059.94 : 2119.88);
      near(input.bonus ?? 0, (sequence ? [0.42, 0.195, 0.495, 0.39] : [0.12, 0.195])[step - 1]);
    }
  }
});

test('队友在强化普攻第五段中途协同时，万物寂听仍只引用本段五击', () => {
  const t = createTeam([
    { character: 1604, states: ['暗涌'], resources: { 暗流: 100 } },
    { character: 1204, states: ['浮翼狂想'] },
    { character: 1503 },
  ]);
  const attack = { type: 'input', input: 'basicAttack' } as const;
  for (let i = 0; i < 4; i++) assert.ok(t.act(attack).ok);
  assert.ok(t.ready(1204, '加强音').ok);
  const last = t.act({ ...attack, hitOffsetsMs: [0, 150, 300, 450, 600] });
  assert.ok(last.ok);
  const steps = t.trace.filter(s => s.character === 1604).map(s => s.events);
  const report = settleCharacterDamage(1604, steps);
  assert.deepEqual(report.unresolved, []);
  assert.equal(report.additional.length, 1);
  near(report.additional[0].expected, report.hits.slice(-5).reduce((sum, h) => sum + h.damage.expected, 0) / 2);
});
