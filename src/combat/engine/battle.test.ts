import { test } from 'node:test';
import assert from 'node:assert/strict';
import { 无归的谬误 } from '../echoes/无归的谬误/index.ts';
import { createBattle, settleCharacterDamage, 无常凶鹭, 相位涟漪, type BattleEvent } from '../index.ts';
import { startBattle } from './battle.ts';
import type { Equipment } from './equipment.ts';
import type { CharacterModel } from './model.ts';

type Change = Extract<BattleEvent, { type: 'resource' }>;
const changes = (events: readonly BattleEvent[], kind: string) =>
  events.filter((event): event is Change => event.type === 'resource' && event.kind === kind);

const reactionModel: CharacterModel = {
  id: 1,
  version: '1',
  dataVersion: '1',
  passives: [],
  passiveCooldowns: [],
  modeledSequences: [],
  hitEnergy: {},
  resources: { gauge: 5 },
  validInitialState: () => true,
  actions: [
    { id: 'skill', input: 'resonanceSkill', hits: [], cooldown: 'skill', cooldownSeconds: 4 },
    { id: 'attack', input: 'basicAttack', hits: [] },
  ],
  resolve: () => ({
    basicAttack: 'attack',
    resonanceSkill: 'skill',
    heavyAttack: '',
    liberation: '',
    dodge: '',
    jump: '',
    swapIn: '',
    swapOut: '',
    intro: '',
  }),
  clearStatesOnDodgeSuccess: ['air'],
  onDodgeSuccess: ({ states }) => (states.has('air') ? undefined : { gains: [{ resource: 'gauge', amount: 3 }] }),
  onCast: action => (action.id === 'attack' ? { cooldownReductions: [{ group: 'skill', seconds: 2 }] } : {}),
};

test('成功闪避先清除状态再立即入账，后台拒绝且无副作用', () => {
  const battle = startBattle(reactionModel, { character: 1, states: ['air'], resources: { gauge: 4 } });
  const result = battle.assumeDodgeSuccess();
  assert.ok(result.ok);
  assert.deepEqual(
    result.events.map(e => e.type),
    ['dodgeSuccess', 'state', 'resource'],
  );
  const [credit] = changes(result.events, 'gain');
  assert.equal(credit.source, 'gain:dodgeSuccess');
  assert.equal(credit.overflow, 2);
  assert.equal(battle.observe().resources.gauge.value, 5);
  const inactive = startBattle(reactionModel, { character: 1, active: false });
  const before = inactive.observe();
  assert.equal(inactive.assumeDodgeSuccess().ok, false);
  assert.deepEqual(inactive.observe(), before);
  assert.deepEqual(inactive.record().steps, []);
});

test('允许耗尽耐力的准备段只扣剩余量，后续正式出招仍校验耐力', () => {
  const model: CharacterModel = {
    ...reactionModel,
    actions: [
      {
        id: 'skill',
        input: 'resonanceSkill',
        hits: [],
        preparation: true,
        staminaCost: 15,
        staminaCostAllowExhaustion: true,
        gain: { resource: 'gauge', amount: 1 },
      },
      { id: 'attack', input: 'basicAttack', hits: [], staminaCost: 10 },
    ],
  };
  const battle = startBattle(model, { character: 1, stamina: 20 });
  for (const remaining of [5, 0, 0]) {
    assert.ok(battle.execute('skill').ok);
    assert.equal(battle.observe().stamina, remaining);
  }
  const before = battle.observe();
  assert.equal(before.resources.gauge.value, 3);
  assert.equal(battle.execute('attack').ok, false);
  assert.deepEqual(battle.observe(), before);
});

test('冷却缩减只作用于当前一轮，累计覆盖已知时长才自动解除', () => {
  const battle = startBattle(reactionModel, { character: 1 });
  const attack = () => battle.run([{ type: 'input', input: 'basicAttack' }]).events[0].slice(1);
  const reduction = { type: 'cooldownReduction', group: 'skill', seconds: 2, source: 'attack' };
  assert.deepEqual(attack(), []);
  for (let cycle = 0; cycle < 2; cycle++) {
    assert.ok(battle.execute('skill').ok);
    assert.deepEqual(attack(), [reduction]);
    assert.equal(battle.execute('skill').ok, false);
    assert.deepEqual(attack(), [reduction, { type: 'cooldown', group: 'skill', active: false, source: 'attack' }]);
  }
  assert.deepEqual(battle.record().assumptions, []);
});

test('初始冷却没有已知剩余时间，缩减保留来源，显式就绪后重新计算', () => {
  const battle = startBattle(reactionModel, { character: 1, cooldowns: ['skill'] });
  const result = battle.run([
    { type: 'execute', action: 'attack' },
    { type: 'execute', action: 'attack' },
  ]);
  assert.ok(result.ok);
  assert.equal(result.events.flat().filter(e => e.type === 'cooldownReduction').length, 2);
  assert.deepEqual(battle.blocked('skill'), { type: 'cooldown', group: 'skill' });
  assert.ok(battle.assumeCooldownReady('skill').ok);
  assert.ok(battle.execute('skill').ok);
  assert.ok(battle.execute('attack').ok);
  assert.deepEqual(battle.observe().cooldowns, ['skill']);
});

test('声骸蓄力只计有效施放，满层恢复一次充能，强化首击切换倍率、回能和落点', () => {
  const echo: NonNullable<Equipment['echo']> = {
    id: 2,
    version: '1',
    dataVersion: '1',
    source: 'echo',
    level: 5,
    lead: [],
    max: 1,
    charges: 1,
    recharge: 20,
    damageId: 11,
    multiplier: 2,
    energy: 100,
    endsAirborne: true,
    empowerment: {
      key: 'power',
      trigger: 'resonanceSkill',
      max: 2,
      hit: { damageId: 12, multiplier: 3, energy: 200, endsAirborne: false },
    },
  };
  const create = () =>
    startBattle(
      {
        ...reactionModel,
        resources: { resonance: 100 },
        onEchoFinish: airborne => (airborne ? { states: [{ name: 'air' }] } : { removeStates: ['air'] }),
      },
      { character: 1, equipment: { echo } },
    );
  const battle = create();
  const normal = battle.execute('echo');
  assert.ok(normal.ok);
  assert.deepEqual(battle.observe().states, ['air']);
  assert.equal(battle.observe().equipment?.charges, 0);
  assert.ok(battle.execute('skill').ok);
  assert.equal(battle.execute('skill').ok, false);
  assert.equal(battle.execute('echo').ok, false);
  assert.deepEqual(battle.observe().equipment?.stacks, { power: 1 });
  assert.ok(battle.assumeCooldownReady('skill').ok);
  const full = battle.execute('skill');
  assert.ok(full.ok);
  assert.deepEqual(
    full.events.find(e => e.type === 'cooldown' && e.group === 'echo'),
    { type: 'cooldown', group: 'echo', active: false, source: 'power' },
  );
  assert.equal(battle.observe().equipment?.charges, 1);
  assert.deepEqual(battle.observe().equipment?.stacks, { power: 2 });
  const dive = battle.execute('echo');
  assert.ok(dive.ok);
  assert.deepEqual(
    [...normal.events, ...dive.events].filter(e => e.type === 'echoHit').map(e => [e.damageId, e.attackMultiplier]),
    [
      [11, 2],
      [12, 3],
    ],
  );
  assert.equal(battle.observe().resources.resonance.value, 3);
  assert.deepEqual(battle.observe().states, []);
  assert.deepEqual(battle.observe().equipment, { charges: 0, stacks: {} });
  const fresh = create();
  assert.deepEqual(fresh.observe().equipment, { charges: 1, stacks: {} });
  assert.ok(fresh.execute('skill').ok);
  assert.ok(fresh.execute('echo').ok);
  assert.ok(fresh.assumeCooldownReady('echo').ok);
  assert.deepEqual(fresh.observe().equipment?.stacks, { power: 1 });
});

test('资源按声明的恢复量逐次入账，超出补满次数时整批拒绝，最后一跳保留溢出', () => {
  const model: CharacterModel = {
    ...reactionModel,
    resources: { gauge: 12 },
    actions: [{ id: 'attack', input: 'basicAttack', hits: [], cost: { resource: 'gauge', amount: 12 } }],
    recharges: { gauge: { group: 'restore', amount: 5, seconds: 1 } },
  };
  const battle = startBattle(model, { character: 1 });
  assert.equal(battle.observe().resources.gauge.value, 12);
  assert.ok(battle.execute('attack').ok);
  const before = battle.observe();
  for (const count of [0, -1, 1.5, 4]) {
    assert.equal(battle.assumeCooldownReady('restore', count).ok, false);
    assert.deepEqual(battle.observe(), before);
  }
  const first = battle.assumeCooldownReady('restore', 2);
  assert.ok(first.ok);
  assert.deepEqual(
    changes(first.events, 'gain').map(e => e.after.value),
    [5, 10],
  );
  assert.deepEqual(battle.observe().cooldowns, ['restore']);
  assert.deepEqual(battle.record().assumptions, [{ type: 'cooldownReady', group: 'restore', count: 2, step: 2 }]);
  const last = battle.assumeCooldownReady('restore');
  assert.ok(last.ok);
  assert.equal(changes(last.events, 'gain')[0].overflow, 3);
  assert.deepEqual(battle.observe().cooldowns, []);
  assert.equal(battle.assumeCooldownReady('restore').ok, false);
  const ordinary = startBattle(reactionModel, { character: 1, cooldowns: ['skill'] });
  assert.equal(ordinary.assumeCooldownReady('skill', 2).ok, false);
  assert.deepEqual(ordinary.observe().cooldowns, ['skill']);
});

test('单人接口：零共鸣照常解放，可用性查询不再报共鸣不足', () => {
  const b = createBattle({ character: 1604 });
  assert.equal(b.observe().actions.临渊死寂, null);
  const result = b.input('liberation');
  assert.ok(result.ok);
  const [spent] = changes(result.events, 'cost');
  assert.deepEqual(
    { kind: spent.kind, source: spent.source, nominal: spent.nominal },
    { kind: 'cost', source: 'cost:临渊死寂', nominal: 125 },
  );
  assert.equal(spent.amount, 0);
  assert.equal(b.observe().resources.resonance.value, 0);
});

test('单人接口：实际消耗与标称值分别记录，资源不为负也不补满', () => {
  const b = createBattle({ character: 1604, resources: { resonance: 40 } });
  const result = b.input('liberation');
  assert.ok(result.ok);
  const [spent] = changes(result.events, 'cost');
  assert.equal(spent.nominal, 125);
  assert.equal(spent.amount, -40);
  assert.equal(spent.before.value, 40);
  assert.equal(spent.after.value, 0);
  assert.equal(b.observe().resources.resonance.value, 0);
});

test('单人接口：解放冷却仍然生效，冷却结束后零共鸣也能再放', () => {
  const b = createBattle({ character: 1604, resources: { resonance: 125 } });
  assert.ok(b.input('liberation').ok);
  const again = b.input('liberation');
  assert.equal(again.ok, false);
  assert.deepEqual(again.reason, { type: 'cooldown', group: 'liberation' });
  assert.ok(b.assumeCooldownReady('liberation').ok);
  assert.ok(b.input('liberation').ok);
  assert.equal(b.observe().resources.resonance.value, 0);
});

test('单人接口：满能溢出仍记录原始量、入账量与溢出量', () => {
  const b = createBattle({ character: 1604, resources: { resonance: 125 } });
  const result = b.input('basicAttack');
  assert.ok(result.ok);
  const [hit] = changes(result.events, 'hit');
  assert.equal(hit.source, 'hit:1604001001');
  assert.equal(hit.base, 0.6);
  assert.equal(hit.efficiency, 1.128);
  assert.equal(hit.amount, 0.6768);
  assert.equal(hit.overflow, 0.6768);
  assert.equal(b.observe().resources.resonance.value, 125);
});

test('单人命中按当时的效率回能，声骸首击不吃命中后增益，到期恢复面板效率', () => {
  const b = createBattle({ character: 1604, energyRegen: 1.2, equipment: { echo: 无归的谬误(5) } });
  const result = b.run([
    { type: 'execute', action: '无归的谬误' },
    { type: 'input', input: 'basicAttack' },
    { type: 'stateExpired', state: '无归的谬误' },
    { type: 'input', input: 'basicAttack' },
  ]);
  assert.ok(result.ok);
  assert.deepEqual(
    result.events.map(events => changes(events, 'hit')[0]?.efficiency),
    [1.2, 1.3, undefined, 1.2],
  );
  for (const hit of changes(result.events.flat(), 'hit')) {
    assert.ok(hit.base && hit.efficiency && Math.abs(hit.amount - hit.base * hit.efficiency) < 1e-10);
  }
});

test('单人接口：固定回复不乘效率，来源可追溯', () => {
  const b = createBattle({ character: 1102, energyRegen: 2, equipment: { echo: 无常凶鹭(5) } });
  const result = b.execute('无常凶鹭');
  assert.ok(result.ok);
  const [fixed] = changes(result.events, 'fixed');
  const [hit] = changes(result.events, 'hit');
  assert.equal(hit.amount, 9.7);
  assert.equal(hit.efficiency, 2);
  assert.equal(fixed.source, 'fixed:无常凶鹭');
  assert.equal(fixed.base, 10);
  assert.equal(fixed.amount, 10);
  assert.equal(fixed.efficiency, undefined);
});

test('单人接口：切出恒为普通切出，延奏必须按名称显式指定', () => {
  const b = createBattle({ character: 1604 });
  assert.equal(b.observe().inputs.swapOut, '切出');
  const plain = b.input('swapOut');
  assert.ok(plain.ok);
  assert.equal(plain.action, '切出');
  assert.equal(
    plain.events.some(e => e.type === 'outroHit'),
    false,
  );
  const back = createBattle({ character: 1604 });
  const outro = back.execute('唤声');
  assert.ok(outro.ok);
  assert.equal(outro.events.filter(e => e.type === 'outroHit').length, 3);
  assert.equal(back.observe().active, false);
});

test('单人接口：未显式指定时仍拒绝被替换的招式', () => {
  const b = createBattle({ character: 1604, resources: { 暗流: 100 } });
  const result = b.execute('重击');
  assert.equal(result.ok, false);
  assert.deepEqual(result.reason, { type: 'replaced', by: '灭音' });
});

test('单人接口：强制越级与旧 explicit 参数都不能绕过校验，且无副作用', () => {
  const b = createBattle({ character: 1604 });
  const before = JSON.stringify(b.observe());
  const forced = b.run([{ type: 'execute', action: '强化普攻第五段' }]);
  assert.equal(forced.ok, false);
  assert.deepEqual(forced.reason, { type: 'replaced', by: '普攻第一段' });
  const smuggled = b.run([{ type: 'execute', action: '强化普攻第五段', explicit: true } as never]);
  assert.equal(smuggled.ok, false);
  assert.deepEqual(smuggled.reason, { type: 'replaced', by: '普攻第一段' });
  assert.equal(JSON.stringify(b.observe()), before);
});

test('单人接口：专属回路不足仍然阻断', () => {
  const b = createBattle({ character: 1604, resources: { 暗流: 30 } });
  const result = b.execute('灭音');
  assert.equal(result.ok, false);
  assert.deepEqual(result.reason, { type: 'insufficient_resource', resource: '暗流', current: 30, required: 100 });
});

test('单人接口：不再接受协奏资源，输入格式校验保留', () => {
  assert.throws(() => createBattle({ character: 1604, resources: { concerto: 40 } }), /invalid_resource/);
  assert.throws(() => createBattle({ character: 1604, resources: { resonance: -1 } }), /invalid_resource/);
  assert.throws(() => createBattle({ character: 1604, resources: { resonance: 126 } }), /invalid_resource/);
  assert.equal('concerto' in createBattle({ character: 1604 }).observe().resources, false);
});

test('暗主单人默认模板可直接结算，显式手动配装保留独立行为', () => {
  const battle = createBattle({ character: 1604 });
  const result = battle.run([{ type: 'input', input: 'liberation' }]);
  assert.equal(result.state.sequence, 6);
  assert.equal(settleCharacterDamage(1604, result.events).hits[0].input.attribute, 2000);
  assert.equal(createBattle({ character: 1604, equipment: {} }).observe().sequence, 0);
});

test('声明谐度破坏保留五名角色的连招和空中状态，仅记录假设与装备触发', () => {
  for (const character of [1102, 1302, 1404, 1503, 1604]) {
    for (const input of ['basicAttack', 'jump'] as const) {
      const battle = createBattle({ character, equipment: { weapon: 相位涟漪(1) } });
      assert.ok(battle.input(input).ok);
      const before = battle.observe();
      assert.ok(!('tuneBreak' in before.inputs));
      for (const name of ['谐度破坏', '谐度破坏技', 'tuneBreak']) {
        assert.ok(!(name in before.actions));
        assert.deepEqual(battle.blocked(name), { type: 'unknown_action' });
        assert.equal(battle.execute(name).ok, false);
      }
      const result = battle.run([{ type: 'tuneBreak' }]);
      assert.ok(result.ok);
      assert.deepEqual(result.events, [
        [
          { type: 'tuneBreak', source: character },
          { type: 'equipment', source: '相位涟漪', stacks: 1, seconds: 14 },
        ],
      ]);
      assert.deepEqual(result.state, { ...before, equipment: { stacks: { 相位涟漪: 1 } } });
      assert.deepEqual(battle.record().assumptions, [{ type: 'tuneBreak', step: 2 }]);
    }
  }
});

test('显式谐度破坏仅调用前台角色的状态变化', () => {
  const model: CharacterModel = {
    ...reactionModel,
    onTuneBreak: () => ({ removeStates: ['ground'], states: [{ name: 'air' }] }),
  };
  for (const active of [true, false]) {
    const b = startBattle(model, { character: 1, active, states: ['ground'] });
    const result = b.run([{ type: 'tuneBreak' }]);
    assert.equal(result.ok, active);
    assert.deepEqual(result.state.states, [active ? 'air' : 'ground']);
  }
});

test('后台声明谐度破坏失败且不写入回放', () => {
  const battle = createBattle({ character: 1604, active: false, equipment: { weapon: 相位涟漪(1) } });
  const before = battle.observe();
  const result = battle.run([{ type: 'tuneBreak' }]);
  assert.equal(result.ok, false);
  assert.deepEqual(result.reason, { type: 'off_field' });
  assert.deepEqual(result.state, before);
  assert.deepEqual(battle.record().steps, []);
});
