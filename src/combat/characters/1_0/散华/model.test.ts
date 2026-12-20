import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, settleCharacterDamage, type Input } from '../../../index.ts';
const inputs = (...keys: Input[]) => keys.map(input => ({ type: 'input' as const, input }));

test('散华普通切入只命中一次，地面接第三段，空中下落后接第一段', () => {
  for (const [entry, damageId, next, stamina] of [
    [undefined, 1102002001, '普攻第三段', 30],
    ['空中切入', 1102007001, '普攻第一段', 0],
  ] as const) {
    const t = createTeam([{ character: 1603 }, { character: 1102, stamina: 30 }, { character: 1505 }]);
    const result = t.swap(1102, 'normal', entry);
    assert.ok(result.ok);
    assert.deepEqual(
      result.events.filter(e => e.type === 'hit').map(e => e.damageId),
      [damageId],
    );
    assert.equal(t.observe(1102).inputs.basicAttack, next);
    assert.equal(t.observe(1102).stamina, stamina);
    assert.deepEqual(settleCharacterDamage(1102, [result.events]).unresolved, []);
  }
});

test('普攻五段按九次命中计能，第五段施放给透视，普通重击保留透视', () => {
  const b = createBattle({ character: 1102, sequence: 0, stamina: 25 });
  const r = b.run(inputs('basicAttack', 'basicAttack', 'basicAttack', 'basicAttack', 'basicAttack'));
  assert.ok(r.ok);
  assert.equal(r.events.flat().filter(e => e.type === 'hit').length, 9);
  assert.equal(r.state.resources.透视.value, 1);
  assert.equal(r.state.resources.resonance.value, 9.33);
  const heavy = b.execute('重击');
  assert.ok(heavy.ok);
  assert.equal(heavy.events.filter(e => e.type === 'hit').length, 5);
  assert.equal(b.observe().resources.透视.value, 1);
  assert.equal(b.observe().stamina, 0);
});
const burst = { type: 'execute', action: '重击·爆裂' } as const;
test('变奏 ER 爆裂消耗透视并逐个引爆，零透视也可成功松手', () => {
  const b = createBattle({ character: 1102, sequence: 0, active: false, resources: { resonance: 100 }, stamina: 50 });
  const r = b.run([...inputs('intro', 'resonanceSkill', 'liberation'), burst, burst]);
  assert.ok(r.ok);
  assert.deepEqual(
    r.events[3].filter(e => e.type === 'hit').map(e => e.damageId),
    [1102011001, 1102011001, 1102040003, 1102020003, 1102030010],
  );
  assert.equal(r.events[4].filter(e => e.type === 'hit').length, 2);
  assert.deepEqual(r.state.states, []);
  assert.equal(r.state.resources.透视.value, 0);
  assert.equal(r.state.resources.resonance.value, 25.36);
});

test('六链变奏 ER，四链只强化下一次爆裂，冰绽按技能伤害，攻击叠层在引爆后生效', () => {
  const b = createBattle({
    character: 1102,
    active: false,
    sequence: 6,
    passives: ['凝冰'],
    resources: { resonance: 100 },
    stamina: 30,
    targetHpRatio: 0.69,
  });
  const r = b.run([...inputs('intro', 'resonanceSkill', 'liberation'), burst, burst]);
  assert.ok(r.ok);
  const damage = settleCharacterDamage(1102, r.events, {
    level: 90,
    attack: 1500,
    baseAttack: 1000,
    critRate: 0.5,
    critDamage: 2,
    glacioBonus: 0.1,
    skillLevels: { 2: 1, 3: 1, 6: 1, 7: 1 },
    enemy: { id: 'enemy', level: 90, glacioResistance: 0.2 },
  });
  assert.deepEqual(
    damage.hits.map(h => Number(h.input.bonus?.toFixed(2))),
    [0.45, 0.65, 0.45, 1.65, 1.65, 0.65, 0.65, 0.65, 0.45, 0.45],
  );
  assert.deepEqual(
    damage.hits.slice(3).map(h => h.input.critDamage),
    [2, 2, 3, 3, 3, 2, 2],
  );
  assert.equal(damage.hits.at(-1)?.input.attribute, 1700);
  assert.equal(r.state.resources.resonance.value, 35.36);
  assert.equal(r.state.stamina, 0);
});
test('五链到期引爆仅一次，失败爆裂不消耗透视，一层透视独立过期', () => {
  const b = createBattle({ character: 1102, sequence: 5, stamina: 14, resources: { 透视: 1 } });
  b.input('resonanceSkill');
  assert.equal(b.execute(burst.action).ok, false);
  assert.equal(b.observe().resources.透视.value, 2);
  assert.ok(b.assumeStateExpired('透视').ok);
  assert.equal(b.observe().resources.透视.value, 1);
  const expiry = b.assumeStateExpired('冰棱');
  assert.ok(expiry.ok);
  assert.equal(expiry.events.find(e => e.type === 'hit')?.damageId, 1102020003);
  assert.equal(b.assumeStateExpired('冰棱').ok, false);
});
test('第五段暴击与瀑雪分别生效，70%血线不触发三链，四链以下造物到期不爆炸', () => {
  const b = createBattle({ character: 1102, sequence: 3, passives: ['瀑雪'], targetHpRatio: 0.7 });
  const r = b.run([
    ...inputs('basicAttack', 'basicAttack', 'basicAttack', 'basicAttack', 'basicAttack', 'resonanceSkill'),
    burst,
  ]);
  assert.ok(r.ok);
  const hits = r.events.flat().filter(e => e.type === 'hit');
  assert.deepEqual(
    hits.at(-1)?.modifiers.map(m => m.source),
    ['瀑雪', '孤身孑然'],
  );
  assert.deepEqual(
    hits.at(-2)?.modifiers.map(m => m.source),
    ['孤身孑然'],
  );
  assert.ok(b.assumeStateExpired('孤身孑然').ok);
  assert.ok(b.assumeStateExpired('瀑雪').ok);
  const next = b.run([
    { type: 'cooldownReady', group: 'resonanceSkill' },
    ...inputs('resonanceSkill'),
    { type: 'stateExpired', state: '冰棱' },
    burst,
  ]);
  assert.ok(next.ok);
  assert.equal(
    next.events[2].some(e => e.type === 'hit'),
    false,
  );
  assert.deepEqual(next.events[3].find(e => e.type === 'hit')?.modifiers, []);
});

test('视频 06:43 和 07:26 两种破冰顺序都清空造物，冲刺结束再施放战技则保留冰棱', () => {
  const start = () => createBattle({ character: 1102, sequence: 0, resources: { resonance: 100 } });
  const first = start().run([...inputs('resonanceSkill', 'liberation'), burst]);
  const during = start().run([
    ...inputs('liberation'),
    { type: 'execute', action: '重击·爆裂（冲刺中）' },
    ...inputs('resonanceSkill'),
  ]);
  const late = start().run([...inputs('liberation'), burst, ...inputs('resonanceSkill')]);
  assert.ok(first.ok && during.ok && late.ok);
  assert.deepEqual(first.state.states, []);
  assert.deepEqual(
    during.events[2].filter(e => e.type === 'hit').map(e => e.damageId),
    [1102020011, 1102030010, 1102020003],
  );
  assert.deepEqual(during.state.states, []);
  assert.equal(during.state.resources.透视.value, 1);
  assert.deepEqual(late.state.states, ['冰棱']);
});
test('冲刺途中战技冷却不吞掉冰绽，显式结束冲刺只结算已有冰造物', () => {
  const b = createBattle({ character: 1102, sequence: 0 });
  const r = b.run([
    ...inputs('resonanceSkill'),
    { type: 'execute', action: '重击·爆裂（冲刺中）' },
    ...inputs('resonanceSkill'),
  ]);
  assert.ok(!r.ok);
  assert.equal(r.reason.type, 'cooldown');
  assert.ok(b.observe().states.includes('爆裂冲刺'));
  assert.equal(b.input('basicAttack').ok, false);
  const end = b.assumeStateExpired('爆裂冲刺');
  assert.ok(end.ok);
  assert.deepEqual(
    end.events.filter(e => e.type === 'hit').map(e => e.damageId),
    [1102020003],
  );
  assert.deepEqual(b.observe().states, []);
});
