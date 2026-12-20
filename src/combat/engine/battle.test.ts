import { test } from 'node:test';
import assert from 'node:assert/strict';
import { 无归的谬误 } from '../echoes/无归的谬误/index.ts';
import { createBattle, settleCharacterDamage, 无常凶鹭, 相位涟漪, type BattleEvent } from '../index.ts';

type Change = Extract<BattleEvent, { type: 'resource' }>;
const changes = (events: readonly BattleEvent[], kind: string) =>
  events.filter((event): event is Change => event.type === 'resource' && event.kind === kind);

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

test('后台声明谐度破坏失败且不写入回放', () => {
  const battle = createBattle({ character: 1604, active: false, equipment: { weapon: 相位涟漪(1) } });
  const before = battle.observe();
  const result = battle.run([{ type: 'tuneBreak' }]);
  assert.equal(result.ok, false);
  assert.deepEqual(result.reason, { type: 'off_field' });
  assert.deepEqual(result.state, before);
  assert.deepEqual(battle.record().steps, []);
});
