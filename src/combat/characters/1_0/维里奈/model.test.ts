import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, type Input } from '../../../index.ts';

const inputs = (...keys: Input[]) => keys.map(input => ({ type: 'input' as const, input }));
test('08:04 普通切入接四五段，技能解放后两次强化空攻接普通第三段，显式指定盛放', () => {
  const b = createBattle({ character: 1503, sequence: 0, active: false, resources: { resonance: 175 } });
  const r = b.run(
    inputs(
      'swapIn',
      'basicAttack',
      'basicAttack',
      'resonanceSkill',
      'liberation',
      'jump',
      'basicAttack',
      'basicAttack',
      'basicAttack',
    ),
  );
  assert.ok(r.ok);
  assert.deepEqual(
    r.events
      .flat()
      .filter(e => e.type === 'cast')
      .map(e => e.action),
    [
      '切入',
      '普攻第四段',
      '普攻第五段',
      '扩繁试验',
      '草木生长',
      '起跳',
      '空中攻击·星星花绽放第一段',
      '空中攻击·星星花绽放第二段',
      '空中攻击第三段',
    ],
  );
  assert.deepEqual(
    r.events
      .flat()
      .filter(e => e.type === 'resource' && e.resource === '光合能量')
      .map(e => e.type === 'resource' && e.after.value),
    [1, 2, 1, 0],
  );
  assert.equal(r.state.resources.resonance.value, 4.63);
  assert.equal(r.state.inputs.swapOut, '切出');
  const outro = b.execute('盛放');
  assert.ok(outro.ok);
  assert.ok(b.observe().buffs.some(x => x.source === '盛放'));
  assert.equal(b.observe().active, false);
});

test('变奏可接强化空攻，空中禁止技能，落地后二链扩繁试验与重击衔接', () => {
  const b = createBattle({ character: 1503, sequence: 2, active: false });
  const r = b.run(inputs('intro', 'basicAttack', 'resonanceSkill'));
  assert.ok(!r.ok);
  assert.equal(r.reason.type, 'airborne');
  assert.equal(r.state.resources.光合能量.value, 0);
  const ground = b.run([{ type: 'execute', action: '落地' }, ...inputs('resonanceSkill')]);
  assert.ok(ground.ok);
  assert.equal(ground.state.resources.光合能量.value, 2);
  const combo = b.run(inputs('heavyAttack', 'basicAttack'));
  assert.ok(combo.ok);
  assert.equal(combo.state.resources.光合能量.value, 0);
  assert.equal(combo.state.inputs.heavyAttack, '空中重击');
});

test('解放命中挂标记，后续多击只协同一次，显式冷却和到期控制再次触发', () => {
  const b = createBattle({ character: 1503, resources: { resonance: 175 }, passives: ['自然的献礼'] });
  const r = b.run(inputs('liberation', 'resonanceSkill', 'basicAttack'));
  assert.ok(r.ok);
  assert.ok(r.state.debuffs.includes('光合标记'));
  assert.deepEqual(
    r.events.map(step => step.filter(e => e.type === 'hit' && e.damageId === 1503031013).length),
    [0, 1, 0],
  );
  assert.equal(r.events.flat().filter(e => e.type === 'healing').length, 2);
  assert.ok(b.assumeCooldownReady('光合标记').ok);
  assert.equal(
    b
      .run(inputs('basicAttack'))
      .events.flat()
      .filter(e => e.type === 'healing').length,
    1,
  );
  assert.ok(b.assumeStateExpired('光合标记').ok);
  assert.equal(
    b
      .run(inputs('basicAttack'))
      .events.flat()
      .filter(e => e.type === 'healing').length,
    0,
  );
});

test('盛放记录下位治疗、一链持续治疗和全队增益，显式到期不清除其他增益', () => {
  const b = createBattle({
    character: 1503,
    sequence: 4,
    passives: ['自然的献礼'],
    healingStats: { attack: 1000, baseAttack: 500, healingBonus: 0, skillLevels: {} },
  });
  const r = b.run([{ type: 'execute', action: '盛放' }]);
  assert.ok(r.ok);
  assert.deepEqual(
    r.state.buffs.map(x => x.value),
    [0.2, 0.15, 0.15],
  );
  assert.deepEqual(
    r.events
      .flat()
      .filter(e => e.type === 'healing')
      .map(e => [e.target, e.interval, e.amount]),
    [
      ['next', 1, 209],
      ['active', 5, 220],
    ],
  );
  assert.ok(b.assumeStateExpired('自然的献礼').ok);
  assert.equal(b.observe().buffs.length, 2);
});

test('六链每个强化招式另触发一次，第三段三击独立于标记；低血量时五链对当次治疗加成', () => {
  const b = createBattle({
    character: 1503,
    sequence: 6,
    resources: { resonance: 175, 光合能量: 3 },
    hp: { current: 10, max: 1000 },
    healingStats: { attack: 1000, baseAttack: 500, healingBonus: 0, skillLevels: { 3: 1, 7: 1 } },
  });
  const r = b.run(inputs('liberation', 'jump', 'basicAttack', 'basicAttack', 'basicAttack'));
  assert.ok(r.ok);
  const heal = r.events[0].find(e => e.type === 'healing');
  assert.ok(heal?.amount && Math.abs(heal.amount - 735.96) < 1e-8);
  assert.deepEqual(
    r.events.map(step => step.filter(e => e.type === 'hit').length),
    [1, 0, 3, 2, 4],
  );
  assert.equal(r.events[4].filter(e => e.type === 'healing').length, 2);
  assert.equal(r.events[4].find(e => e.type === 'hit')?.modifiers.find(m => m.source === '丰收的喜悦')?.value, 0.2);
});

test('生命的恩惠按显式致死事件触发一次，护盾到期与被动冷却分开', () => {
  const b = createBattle({
    character: 1503,
    passives: ['生命的恩惠'],
    hp: { current: 500, max: 1000 },
    healingStats: { attack: 1000, baseAttack: 500, healingBonus: 0, skillLevels: {} },
  });
  const hit = { type: 'lethalHit', remainingHp: 1 } as const;
  const r = b.run([hit, { type: 'stateExpired', state: '生命的恩惠' }, hit]);
  assert.ok(!r.ok);
  assert.equal(r.step, 3);
  assert.equal(r.events[0].find(e => e.type === 'shield')?.amount, 1200);
  assert.equal(r.state.hp?.current, 1);
  assert.ok(b.assumeCooldownReady('生命的恩惠').ok);
  assert.ok(b.run([hit]).ok);
});

test('光合四层封顶，三击只消耗一层，缺耐力拒绝时保留资源，普通切出无盛放', () => {
  const b = createBattle({ character: 1503, sequence: 2, resources: { 光合能量: 3 }, stamina: 15 });
  const r = b.run(inputs('resonanceSkill', 'jump', 'basicAttack', 'basicAttack', 'basicAttack', 'heavyAttack'));
  assert.ok(!r.ok);
  assert.equal(r.reason.type, 'insufficient_resource');
  assert.equal(r.state.resources.光合能量.value, 1);
  assert.equal(r.events[4].filter(e => e.type === 'hit').length, 3);
  const swap = b.run(inputs('swapOut'));
  assert.ok(swap.ok);
  assert.equal(
    swap.events.flat().some(e => e.type === 'healing' || e.type === 'buff'),
    false,
  );
});

test('光合标记在多段首击后响应，协同不触发自身', () => {
  const r = createBattle({ character: 1503, sequence: 0, resources: { resonance: 175 } }).run(
    inputs('liberation', 'resonanceSkill'),
  );
  assert.deepEqual(
    r.events[1].filter(e => e.type === 'hit').map(h => h.action),
    ['扩繁试验', '光合标记', '扩繁试验', '扩繁试验', '扩繁试验'],
  );
});

test('计时重击再次触发光合标记，六链仍只在首击追加一次', () => {
  const b = createBattle({ character: 1503, sequence: 6, resources: { 光合能量: 1 } });
  const result = b.run([...inputs('liberation'), { type: 'input', input: 'heavyAttack', hitOffsetsMs: [0, 1000] }]);
  assert.ok(result.ok);
  assert.deepEqual(
    result.events[1].filter(e => e.type === 'hit').map(e => [e.action, e.offsetMs]),
    [
      ['重击·星星花绽放', 0],
      ['光合标记', 0],
      ['丰收的喜悦', 0],
      ['重击·星星花绽放', 1000],
      ['光合标记', 1000],
    ],
  );
  assert.equal(result.state.resources.光合能量.value, 0);
  assert.equal(result.events[1].filter(e => e.type === 'healing' && e.source === '光合标记').length, 2);
});
