import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle as startReplay, type BattleOptions } from '../../../index.ts';
// Isolate the character kit from the default weapon, Echo and sequence.
const createBattle = (options: BattleOptions) => startReplay({ equipment: {}, ...options });

test('行刃在施放时获得一次暗流，两次命中分别引用共鸣技能倍率', () => {
  const battle = createBattle({ character: 1604, target: 'enemy' });
  const result = battle.input('resonanceSkill');
  assert.ok(result.ok);
  assert.equal(result.action, '行刃');
  const state = battle.observe();
  assert.deepEqual(state.resources.暗流, { value: 40, max: 100, confidence: 'confirmed' });
  assert.deepEqual(state.cooldowns, ['resonanceSkill']);
  assert.deepEqual(
    result.events.filter(event => event.type !== 'resource' || event.resource === '暗流').map(event => event.type),
    ['cast', 'cooldown', 'resource', 'hit', 'hit'],
  );
  const hits = result.events.filter(event => event.type === 'hit');
  assert.deepEqual(
    hits.map(hit => hit.damageId),
    [1604005001, 1604005002],
  );
  assert.equal(hits[0].source, 1604);
  assert.equal(hits[0].target, 'enemy');
  assert.equal(hits[0].node, 2);
  assert.equal(hits[0].damageType, 'resonanceSkill');
});

test('暗流 59 加行刃仍差 1 点，指定灭音失败，长按仍为普通重击', () => {
  const battle = createBattle({ character: 1604, resources: { 暗流: 59 } });
  assert.ok(battle.execute('行刃').ok);
  const before = battle.observe();
  assert.equal(before.resources.暗流.value, 99);
  assert.equal(before.inputs.heavyAttack, '重击');
  const reason = { type: 'insufficient_resource', resource: '暗流', current: 99, required: 100 };
  assert.deepEqual(before.actions.灭音, reason);
  assert.deepEqual(battle.execute('灭音'), { ok: false, reason });
  assert.deepEqual(battle.observe(), before);
  assert.ok(battle.input('heavyAttack').ok);
});

test('暗流满时仍为常态，灭音替换技能，仅二链及以上重置共用冷却', () => {
  for (const sequence of [0, 1, 2, 6]) {
    const battle = createBattle({ character: 1604, sequence, resources: { 暗流: 60 } });
    assert.ok(battle.input('resonanceSkill').ok);
    assert.equal(battle.observe().inputs.heavyAttack, '灭音');
    assert.deepEqual(battle.observe().states, []);
    assert.equal(battle.observe().inputs.resonanceSkill, '行刃');
    const cast = battle.input('heavyAttack');
    assert.ok(cast.ok);
    const surge = battle.observe();
    assert.deepEqual(surge.states, ['暗涌']);
    assert.equal(surge.inputs.resonanceSkill, '破命');
    assert.equal(surge.inputs.heavyAttack, '强化重击');
    assert.equal(battle.execute('灭音').ok, false);
    assert.equal(battle.execute('行刃').ok, false);
    if (sequence < 2) {
      assert.deepEqual(surge.actions.破命, { type: 'cooldown', group: 'resonanceSkill' });
      assert.equal(battle.input('resonanceSkill').ok, false);
      assert.deepEqual(battle.observe(), surge);
    } else {
      assert.deepEqual(surge.cooldowns, []);
      assert.ok(battle.execute('破命').ok);
    }
  }
});

test('破命施放确定回复 40 点，封顶 100，共鸣回路倍率仍算技能伤害', () => {
  for (const start of [25, 85]) {
    const battle = createBattle({ character: 1604, states: ['暗涌'], resources: { 暗流: start }, sequence: 1 });
    const result = battle.execute('破命');
    assert.ok(result.ok);
    assert.equal(battle.observe().resources.暗流.value, start === 25 ? 65 : 100);
    const hits = result.events.filter(event => event.type === 'hit');
    assert.deepEqual(
      hits.map(hit => hit.damageId),
      [1604004011, 1604004012, 1604005010, 1604005010, 1604005010, 1604005010],
    );
    assert.equal(hits[0].node, 7);
    assert.equal(hits[0].damageType, 'resonanceSkill');
    assert.deepEqual(hits[0].modifiers, [{ source: '弦外知机', stat: 'resonanceSkillBonus', value: 0.3 }]);
    const before = battle.observe();
    assert.equal(battle.execute('破命').ok, false);
    assert.deepEqual(battle.observe(), before);
  }
});

test('拒绝矛盾或越界的起点，允许常态满条和暗涌冷却中', () => {
  for (const value of [-1, 101, NaN, Infinity]) {
    assert.throws(() => createBattle({ character: 1604, resources: { 暗流: value } }), RangeError);
  }
  for (const options of [
    { sequence: 2.5 },
    { sequence: 7 },
    { states: ['暗涌'] },
    { states: ['未知'] },
    { resources: { 暗流量: 1 } },
    { cooldowns: ['行刃'] },
  ]) {
    assert.throws(() => createBattle({ character: 1604, ...options }), RangeError);
  }
  const battle = createBattle({
    character: 1604,
    sequence: 2,
    states: ['暗涌'],
    resources: { 暗流: 100 },
    cooldowns: ['resonanceSkill'],
  });
  assert.equal(battle.observe().actions.破命?.type, 'cooldown');
});

test('显式声明暗涌到期才退回常态，退出保留冷却，自动重置不计作假设', () => {
  const battle = createBattle({ character: 1604, sequence: 2, resources: { 暗流: 60 } });
  battle.execute('行刃');
  battle.execute('灭音');
  battle.execute('破命');
  assert.deepEqual(battle.observe().states, ['暗涌']);
  assert.deepEqual(battle.record().assumptions, []);
  assert.ok(battle.assumeStateExpired('暗涌').ok);
  assert.deepEqual(battle.observe().states, []);
  assert.equal(battle.observe().resources.暗流.value, 0);
  assert.equal(battle.observe().actions.行刃?.type, 'cooldown');
  assert.equal(battle.assumeStateExpired('暗涌').ok, false);
  assert.equal(battle.assumeCooldownReady('行刃').ok, false);
  assert.ok(battle.assumeCooldownReady('resonanceSkill').ok);
  assert.equal(battle.observe().actions.行刃, null);
  assert.deepEqual(battle.record().assumptions, [
    { step: 4, type: 'stateExpired', state: '暗涌' },
    { step: 5, type: 'cooldownReady', group: 'resonanceSkill' },
  ]);
});

test('普通重击衔接四五段，强化重击衔接鸣刃再到三四五段，命中数独立于输入数', () => {
  const normal = createBattle({ character: 1604 });
  const surge = createBattle({ character: 1604, resources: { 暗流: 100 } });
  surge.input('heavyAttack');
  for (const battle of [normal, surge]) {
    assert.ok(battle.input('heavyAttack').ok);
    const chain =
      battle === normal ? ['普攻第四段', '普攻第五段'] : ['鸣刃', '强化普攻第三段', '强化普攻第四段', '强化普攻第五段'];
    for (const name of chain) {
      const result = battle.input('basicAttack');
      assert.ok(result.ok);
      assert.equal(result.action, name);
      const hits = result.events.filter(event => event.type === 'hit');
      if (name === '鸣刃') {
        assert.equal(hits.length, 5);
        assert.ok(hits.every(hit => hit.damageType === 'heavy'));
      }
      if (name === '强化普攻第五段') {
        assert.deepEqual(
          hits.map(hit => hit.damageId),
          [1604003012, 1604003012, 1604003012, 1604003012, 1604004010],
        );
      }
    }
    assert.equal(battle.observe().inputs.basicAttack, battle === normal ? '普攻第一段' : '强化普攻第一段');
  }
});

test('常态五段按 5、5、5、7、8 估测，可在执行前查询依据，命中后保留估测标识', () => {
  const battle = createBattle({ character: 1604, resources: { 暗流: 70 } });
  const catalog = battle.estimateCatalog();
  assert.deepEqual(
    catalog.map(({ action, amount }) => [action, amount]),
    [
      ['普攻第一段', 5],
      ['普攻第二段', 5],
      ['普攻第三段', 5],
      ['普攻第四段', 7],
      ['普攻第五段', 8],
      ['重击', 13],
      ['空中攻击', 5],
      ['闪避反击', 13],
    ],
  );
  assert.ok(catalog.every(entry => entry.confidence === 'estimated' && entry.resource === '暗流'));
  assert.match(catalog[0].source, /BV1SE4m1R7QM/);
  assert.equal(battle.execute('普攻第五段').ok, false);
  for (const expected of [75, 80, 85, 92, 100]) {
    const result = battle.input('basicAttack');
    assert.ok(result.ok);
    const event = result.events.filter(event => event.type === 'resource').find(event => event.resource === '暗流');
    assert.equal(event?.confidence, 'estimated');
    assert.equal(event?.after.value, expected);
    assert.equal(battle.observe().resources.暗流.confidence, 'estimated');
  }
  assert.equal(battle.observe().inputs.heavyAttack, '灭音');
  assert.ok(battle.execute('灭音').ok);
});

test('批量操作停在非法步骤，保存的成功前缀可独立回放', () => {
  const initial = { character: 1604, resources: { 暗流: 20 } };
  const battle = createBattle(initial);
  initial.resources.暗流 = 0;
  const run = battle.run([
    { type: 'input', input: 'resonanceSkill' },
    { type: 'cooldownReady', group: 'resonanceSkill' },
    { type: 'execute', action: '行刃' },
    { type: 'input', input: 'heavyAttack' },
    { type: 'execute', action: '破命' },
    { type: 'stateExpired', state: '暗涌' },
  ]);
  assert.ok(!run.ok);
  assert.equal(run.step, 5);
  assert.equal(run.reason.type, 'cooldown');
  assert.deepEqual(run.state, battle.observe());
  assert.deepEqual(run.state.states, ['暗涌']);
  const saved = battle.record();
  assert.equal(saved.steps.length, 4);
  assert.equal(saved.dataVersion, '3.8');
  const replay = createBattle(saved.initial);
  const result = replay.run(saved.steps);
  assert.ok(result.ok);
  assert.deepEqual(result.events, run.events);
  assert.deepEqual(replay.observe(), battle.observe());
  assert.deepEqual(replay.record(), saved);
  saved.steps.splice(0);
  run.state.resources.暗流.value = 0;
  assert.equal(battle.record().steps.length, 4);
  assert.equal(battle.observe().resources.暗流.value, 100);
});

test('显式提供耐力时，普通和强化重击均消耗 25 点，耐力不足时不改变连段', () => {
  for (const states of [[], ['暗涌']]) {
    const battle = createBattle({ character: 1604, states, resources: { 暗流: 25 }, stamina: 49 });
    assert.ok(battle.input('heavyAttack').ok);
    const before = battle.observe();
    assert.equal(before.stamina, 24);
    assert.deepEqual(battle.input('heavyAttack'), {
      ok: false,
      reason: {
        type: 'insufficient_resource',
        resource: 'stamina',
        current: 24,
        required: 25,
      },
    });
    assert.deepEqual(battle.observe(), before);
  }
});

test('一链技能加成只作用于技能，不作用于灭音', () => {
  const battle = createBattle({ character: 1604, sequence: 6, resources: { 暗流: 60 } });
  assert.deepEqual(battle.observe().unmodeledSequences, []);
  const skill = battle.execute('行刃');
  assert.ok(skill.ok);
  assert.equal(skill.events.find(event => event.type === 'hit')?.modifiers[0].source, '弦外知机');
  const attack = battle.execute('灭音');
  assert.ok(attack.ok);
  assert.equal(
    attack.events.find(event => event.type === 'hit')?.modifiers.some(m => m.source === '弦外知机'),
    false,
  );
  assert.deepEqual(
    attack.events.find(event => event.type === 'cooldown'),
    {
      type: 'cooldown',
      group: 'resonanceSkill',
      active: false,
      source: '晦明如朔',
    },
  );
});

test('模型估测按全命中计入，汇总同一动作的使用步骤，与运行时假设分开', () => {
  const battle = createBattle({ character: 1604 });
  const result = battle.run([
    { type: 'input', input: 'heavyAttack' },
    { type: 'input', input: 'basicAttack' },
    { type: 'input', input: 'basicAttack' },
    { type: 'input', input: 'basicAttack' },
    { type: 'input', input: 'basicAttack' },
    { type: 'input', input: 'heavyAttack' },
    { type: 'execute', action: '行刃' },
    { type: 'cooldownReady', group: 'resonanceSkill' },
  ]);
  assert.ok(result.ok);
  assert.ok(Math.abs(result.state.resources.暗流.value - (13 + 7 + 8 + 5 + 5 + 13 + 40)) < 1e-10);
  assert.equal(result.state.resources.暗流.confidence, 'estimated');
  assert.deepEqual(
    result.estimates.map(entry => entry.action),
    ['重击', '普攻第四段', '普攻第五段', '普攻第一段', '普攻第二段'],
  );
  const [heavy, fourth] = result.estimates;
  assert.equal(heavy.confidence, 'estimated');
  assert.deepEqual(heavy.uses, [
    { step: 1, amount: 13 },
    { step: 6, amount: 13 },
  ]);
  assert.equal(fourth.amount, 7);
  assert.equal(fourth.fullHits, 3);
  assert.deepEqual(fourth.uses, [{ step: 2, amount: 7 }]);
  const record = battle.record();
  assert.deepEqual(record.assumptions, [{ step: 8, type: 'cooldownReady', group: 'resonanceSkill' }]);
  assert.deepEqual(record.estimates, result.estimates);
  assert.deepEqual(createBattle(record.initial).run(record.steps), result);
  record.estimates[0].uses.length = 0;
  assert.deepEqual(battle.record().estimates, result.estimates);
});

test('估测影响长按选招和指定招式的拒绝原因，明确满条后解除依赖，仍保留历史', () => {
  const battle = createBattle({ character: 1604, resources: { 暗流: 60 } });
  assert.deepEqual(battle.observe().estimatedInputs, {});
  const run = battle.run([
    { type: 'input', input: 'basicAttack' },
    { type: 'execute', action: '灭音' },
  ]);
  assert.ok(!run.ok);
  assert.equal(run.step, 2);
  assert.equal(run.reason.type, 'insufficient_resource');
  assert.equal(run.estimatedResource, '暗流');
  assert.deepEqual(run.state.estimatedInputs, { heavyAttack: '暗流' });
  assert.equal(run.estimates.length, 1);
  assert.equal(battle.record().steps.length, 1);
  battle.execute('行刃');
  assert.deepEqual(battle.observe().resources.暗流, { value: 100, max: 100, confidence: 'confirmed' });
  assert.deepEqual(battle.observe().estimatedInputs, {});
  assert.equal(battle.record().estimates.length, 1);
  const edge = createBattle({ character: 1604, resources: { 暗流: 95 } });
  edge.input('basicAttack');
  const switchForm = edge.input('heavyAttack');
  assert.ok(switchForm.ok);
  assert.equal(switchForm.action, '灭音');
  assert.equal(switchForm.estimatedResource, '暗流');
  assert.equal(switchForm.events.find(event => event.type === 'cast')?.estimatedResource, '暗流');
  assert.deepEqual(edge.observe().estimatedInputs, {});
  edge.assumeStateExpired('暗涌');
  assert.deepEqual(edge.observe().resources.暗流, { value: 0, max: 100, confidence: 'confirmed' });
});

test('耐力不足和形态不符的拒绝原因不归到暗流估测', () => {
  const battle = createBattle({ character: 1604, stamina: 0 });
  battle.input('basicAttack');
  for (const action of ['重击', '强化重击']) {
    const result = battle.execute(action);
    assert.ok(!result.ok);
    assert.ok(!('estimatedResource' in result));
  }
});

test('估测满条进入暗涌后再次请求灭音，由形态决定拒绝', () => {
  const battle = createBattle({ character: 1604, resources: { 暗流: 95 } });
  battle.input('basicAttack');
  battle.input('heavyAttack');
  assert.deepEqual(battle.execute('灭音'), { ok: false, reason: { type: 'replaced', by: '强化重击' } });
});

test('临渊死寂标称消耗125，实际扣到零，施放后独立冷却，暗涌保留', () => {
  const battle = createBattle({ character: 1604, resources: { resonance: 125, 暗流: 50 }, states: ['暗涌'] });
  const result = battle.input('liberation');
  assert.ok(result.ok);
  assert.equal(result.action, '临渊死寂');
  const hit = result.events.find(event => event.type === 'hit');
  assert.equal(hit?.damageId, 1604007004);
  assert.equal(hit?.node, 3);
  assert.equal(hit?.damageType, 'liberation');
  const spent = result.events.find(event => event.type === 'resource' && event.kind === 'cost');
  assert.equal(spent?.type === 'resource' ? spent.nominal : undefined, 125);
  assert.equal(spent?.type === 'resource' ? spent.amount : undefined, -125);
  assert.equal(battle.observe().resources.resonance.value, 0);
  assert.deepEqual(battle.observe().states, ['暗涌']);
  assert.equal(battle.observe().actions.临渊死寂?.type, 'cooldown');
  battle.assumeCooldownReady('liberation');
  // 冷却结束后零共鸣也能再放：消耗为零，标称值照常记录。
  const again = battle.execute('临渊死寂');
  assert.ok(again.ok);
  const second = again.events.find(event => event.type === 'resource' && event.kind === 'cost');
  assert.equal(second?.type === 'resource' ? second.nominal : undefined, 125);
  assert.equal(second?.type === 'resource' ? second.amount : undefined, 0);
  assert.equal(battle.observe().resources.resonance.value, 0);
});

test('起跳或成功闪避后短按普攻解析为对应招式，一次后恢复；暗涌中换为强化版本', () => {
  for (const dark of [false, true]) {
    const b = createBattle({ character: 1604, states: dark ? ['暗涌'] : [], resources: { 暗流: 20 }, stamina: 30 });
    assert.equal(b.execute('闪避反击').ok, false);
    assert.ok(b.input('jump').ok);
    const plunge = b.input('basicAttack');
    assert.ok(plunge.ok);
    assert.equal(plunge.action, dark ? '强化空中攻击' : '空中攻击');
    assert.equal(plunge.events.find(e => e.type === 'hit')?.damageId, dark ? 1604006002 : 1604006001);
    assert.equal(b.observe().stamina, 0);
    assert.equal(b.observe().resources.暗流.value, dark ? 20 : 25);
    assert.ok(b.assumeDodgeSuccess().ok);
    const counter = b.input('basicAttack');
    assert.ok(counter.ok);
    assert.equal(counter.action, dark ? '强化闪避反击' : '闪避反击');
    assert.equal(b.observe().resources.暗流.value, dark ? 20 : 38);
    assert.equal(b.observe().inputs.basicAttack, dark ? '强化普攻第一段' : '普攻第一段');
    assert.deepEqual(b.record().assumptions, [{ type: 'dodgeSuccess', step: 3 }]);
  }
});

test('行刃两击累计12共鸣，解放支出与普攻逐击收益可追溯', () => {
  const b = createBattle({ character: 1604, resources: { resonance: 113 } });
  const e = b.execute('行刃');
  assert.ok(e.ok);
  assert.equal(b.observe().resources.resonance.value, 125);
  const ult = b.execute('临渊死寂');
  assert.ok(ult.ok);
  assert.equal(b.observe().resources.resonance.value, 0);
  const basics = createBattle({ character: 1604 });
  basics.input('basicAttack');
  basics.input('basicAttack');
  assert.equal(basics.observe().resources.resonance.value, 1.8);
});

test('固有技能独立解锁，拢音每个冷却窗口只回一次共鸣，声明恢复后再触发', () => {
  const battle = createBattle({ character: 1604, resources: { 暗流: 100 }, passives: ['变格', '拢音'] });
  battle.execute('灭音');
  const first = battle.input('basicAttack');
  assert.ok(first.ok);
  assert.deepEqual(first.events.find(e => e.type === 'hit')?.modifiers, [
    { source: '变格', stat: 'havocBonus', value: 0.2 },
  ]);
  assert.equal(battle.observe().resources.resonance.value, 3.12);
  battle.input('basicAttack');
  assert.equal(battle.observe().resources.resonance.value, 3.82);
  assert.ok(battle.assumeCooldownReady('拢音').ok);
  battle.input('basicAttack');
  assert.equal(battle.observe().resources.resonance.value, 5.98);
  battle.assumeStateExpired('暗涌');
  const normal = battle.input('basicAttack');
  assert.ok(normal.ok);
  assert.deepEqual(normal.events.find(e => e.type === 'hit')?.modifiers, []);
  assert.throws(() => createBattle({ character: 1604, passives: ['无效'] }), RangeError);
});

test('强化第五段多次命中只治疗一次，五链额外伤害引用整段命中，六链仅在暗涌生效', () => {
  for (const sequence of [2, 3, 5, 6]) {
    const battle = createBattle({
      character: 1604,
      sequence,
      resources: { 暗流: 100 },
      hp: { current: 600, max: 1000 },
    });
    battle.execute('灭音');
    for (let i = 0; i < 4; i++) battle.input('basicAttack');
    const result = battle.input('basicAttack');
    assert.ok(result.ok);
    const hits = result.events.filter(e => e.type === 'hit');
    assert.equal(hits.length, 5);
    assert.equal(battle.observe().hp?.current, sequence >= 3 ? 640 : 600);
    assert.equal(result.events.filter(e => e.type === 'heal').length, sequence >= 3 ? 1 : 0);
    const bonus = result.events.filter(e => e.type === 'additionalDamage');
    assert.equal(bonus.length, sequence >= 5 ? 1 : 0);
    if (sequence >= 5) {
      assert.equal(bonus[0].ratio, 0.5);
      assert.deepEqual(bonus[0].damageIds, [1604003012, 1604003012, 1604003012, 1604003012, 1604004010]);
    }
    assert.equal(
      hits[0].modifiers.some(m => m.stat === 'critRate' && m.value === 0.25),
      sequence === 6,
    );
  }
});

test('灭音先命中，后进暗涌并施加四链减抗。解放享受已有减抗并刷新，失效不打断连段', () => {
  const battle = createBattle({
    character: 1604,
    sequence: 6,
    passives: ['变格'],
    resources: { 暗流: 100, resonance: 125 },
    target: '敌人',
  });
  const heavy = battle.execute('灭音');
  assert.ok(heavy.ok);
  assert.deepEqual(heavy.events.find(e => e.type === 'hit')?.modifiers, []);
  assert.ok(heavy.events.findIndex(e => e.type === 'hit') < heavy.events.findIndex(e => e.type === 'state'));
  const ult = battle.execute('临渊死寂');
  assert.ok(ult.ok);
  const mods = ult.events.find(e => e.type === 'hit')?.modifiers;
  assert.deepEqual(
    mods?.map(m => m.value),
    [0.2, 0.25, -0.1],
  );
  assert.deepEqual(
    ult.events.find(e => e.type === 'debuff'),
    { type: 'debuff', source: '尘声湮灭', target: '敌人', refresh: true },
  );
  battle.input('basicAttack');
  assert.ok(battle.assumeStateExpired('尘声湮灭').ok);
  const second = battle.input('basicAttack');
  assert.ok(second.ok);
  assert.equal(second.action, '强化普攻第二段');
  assert.deepEqual(
    second.events.find(e => e.type === 'hit')?.modifiers.map(m => m.value),
    [0.2, 0.25],
  );
});

test('常态离场保留暗流和冷却，前台不可重复变奏，后台不可攻击，普通切入无变奏收益', () => {
  const b = createBattle({ character: 1604 });
  assert.equal(b.execute('化刹').ok, false);
  b.execute('行刃');
  assert.ok(b.input('swapOut').ok);
  assert.equal(b.observe().active, false);
  assert.equal(b.observe().resources.暗流.value, 40);
  assert.equal(b.input('basicAttack').ok, false);
  assert.equal(b.assumeDodgeSuccess().ok, false);
  b.assumeCooldownReady('resonanceSkill');
  const intro = b.input('intro');
  assert.ok(intro.ok);
  assert.equal(intro.events.find(e => e.type === 'hit')?.damageId, 1604009003);
  assert.deepEqual(b.observe().resources.暗流, { value: 70, max: 100, confidence: 'confirmed' });
  assert.ok(b.input('swapOut').ok);
  assert.ok(b.input('swapIn').ok);
  assert.equal(b.observe().resources.暗流.value, 70);
  assert.equal(b.input('swapIn').ok, false);
});

test('显式指定唤声生成三次独立文本倍率，暗涌可在后台保留、补充或声明到期', () => {
  const b = createBattle({ character: 1604, resources: { 暗流: 35 }, states: ['暗涌'], target: 'boss' });
  const result = b.execute('唤声');
  assert.ok(result.ok);
  assert.equal(result.action, '唤声');
  const ticks = result.events.filter(e => e.type === 'outroHit');
  assert.deepEqual(
    ticks.map(e => e.attackMultiplier),
    [1.433, 1.433, 1.433],
  );
  assert.ok(ticks.every(e => e.target === 'boss' && e.node === 8 && e.rateSource === 'description'));
  assert.deepEqual(b.observe().states, ['暗涌']);
  assert.ok(b.input('intro').ok);
  assert.equal(b.observe().resources.暗流.value, 65);
  assert.equal(b.observe().inputs.resonanceSkill, '破命');
  assert.ok(b.input('swapOut').ok);
  assert.ok(b.assumeStateExpired('暗涌').ok);
  assert.ok(b.input('swapIn').ok);
  assert.equal(b.observe().resources.暗流.value, 0);
  assert.equal(b.observe().inputs.resonanceSkill, '行刃');
});

test('视频 07:52–08:06 满暗流、三套强化普攻穿插破命和闪避，解放后显式退出', () => {
  const b = createBattle({ character: 1604, resources: { 暗流: 100, resonance: 125 } });
  const chain = ['闪避', '强化普攻第一段', '强化普攻第二段', '强化普攻第三段', '强化普攻第四段', '强化普攻第五段'];
  const result = b.run(
    ['灭音', ...chain, '破命', ...chain, ...chain, '临渊死寂'].map(action => ({ type: 'execute', action })),
  );
  assert.ok(result.ok);
  const hits = result.events.flat().filter(event => event.type === 'hit');
  assert.equal(hits.length, 44);
  assert.equal(hits.at(-1)?.damageType, 'liberation');
  assert.deepEqual(result.state.states, ['暗涌']);
  assert.ok(b.assumeStateExpired('暗涌').ok);
  assert.deepEqual(b.observe().cooldowns, ['resonanceSkill', 'liberation']);
  const record = b.record();
  const replay = createBattle(record.initial);
  assert.ok(replay.run(record.steps).ok);
  assert.deepEqual(replay.observe(), b.observe());
});

test('共鸣能量的非整百分位起点不能被提前舍入到满条，解放不再检查是否足够，冷却组需要对应技能', () => {
  const b = createBattle({ character: 1604, resources: { resonance: 124.399 } });
  b.input('basicAttack');
  assert.equal(b.observe().resources.resonance.value, 124.999);
  const liberation = b.input('liberation');
  assert.ok(liberation.ok);
  const spent = liberation.events.find(event => event.type === 'resource' && event.kind === 'cost');
  assert.equal(spent?.type === 'resource' ? spent.nominal : undefined, 125);
  assert.equal(spent?.type === 'resource' ? spent.amount : undefined, -124.999);
  assert.equal(b.observe().resources.resonance.value, 0);
  assert.throws(() => createBattle({ character: 1604, passives: ['变格'], cooldowns: ['变格'] }), RangeError);
  assert.throws(() => createBattle({ character: 1604, hp: { current: 1001, max: 1000 } }), RangeError);
});

test('后台不能选择重击，切回后才显示长按操作的暗流估测依赖', () => {
  const battle = createBattle({ character: 1604 });
  battle.input('basicAttack');
  battle.input('swapOut');
  assert.deepEqual(battle.observe().estimatedInputs, {});
  battle.input('swapIn');
  assert.deepEqual(battle.observe().estimatedInputs, { heavyAttack: '暗流' });
});
