import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { createBattle, createTeam, prepareTemplate, settleCharacterDamage } from '../../../index.ts';
import { startBattle } from '../../../engine/battle.ts';
import { startTeam } from '../../../engine/team.ts';
import type { BattleEvent, Command, Input } from '../../../engine/model.ts';
import { lynae } from '../琳奈/index.ts';
import { verina } from '../../1_0/维里奈/index.ts';
import { mornye } from './index.ts';
import { 宙算仪轨 } from '../../../weapons/长刃/宙算仪轨/index.ts';
import { 星构寻辉之环 } from '../../../sonatas/星构寻辉之环/index.ts';
import { 炉芯机骸 } from '../../../echoes/炉芯机骸/index.ts';

const input = (input: Input): Command => ({ type: 'input', input });
const execute = (action: string): Command => ({ type: 'execute', action });
const expire = (state: string): Command => ({ type: 'stateExpired', state });
const tick = (state: string): Command => ({ type: 'periodicTick', state });
const basic = input('basicAttack'),
  heavy = input('heavyAttack'),
  skill = input('resonanceSkill'),
  liberation = input('liberation');
const intro = input('intro'),
  jump = input('jump'),
  dodge = input('dodge');
const taken = { type: 'damageTaken', reaction: 'interrupted' } as const;
const tune = { type: 'tuneBreak' } as const;
const full = { type: 'tuneProgress', amount: 100 } as const;
const hitIds = (events: readonly BattleEvent[]) => events.filter(e => e.type === 'hit').map(e => e.damageId);
const close = (a: number | undefined, b: number) =>
  assert.ok(a !== undefined && Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const plain = (sequence = 0) => startBattle(mornye, { character: 1209, sequence });
const field = '谐振场';
const strong = '强谐振场';
const wide = '广域观测模式';
const kinetic = '相对动能';
const mass = '静质量能';
const escapes = '广域观测脱离剩余次数';

test('地面三段施放蓄满、位势转换两击再展开五击谐振场、长按空战三段加阵列后反演', () => {
  const b = plain();
  const reject = b.observe();
  assert.equal(b.run([execute('重击·位势转换')]).ok, false);
  assert.deepEqual(b.observe(), reject);
  const cold = b.run([basic, basic, basic]);
  assert.ok(cold.ok);
  assert.deepEqual(cold.events.map(hitIds), [
    [120900101, 120900102, 120900102],
    [120900201, 120900202, ...Array(4).fill(120900203)],
    [120900301, ...Array(6).fill(120900302)],
  ]);
  assert.equal(b.observe().resources[mass].value, 100);
  assert.equal(b.observe().resources[mass].confidence, 'estimated');
  const up = b.run([heavy]);
  assert.ok(up.ok);
  assert.deepEqual(hitIds(up.events[0]), [120900501, 120900507, ...Array(5).fill(120900502)]);
  assert.ok(b.observe().states.includes(wide));
  assert.equal(b.observe().resources[mass].value, 0);
  assert.equal(b.observe().resources[mass].confidence, 'confirmed');
  close(b.observe().tuneProgressEfficiency, 1.5);
  const blocked = b.observe();
  assert.equal(b.run([execute('重击·反演')]).ok, false);
  assert.deepEqual(b.observe(), blocked);
  const air = b.run([skill, heavy, heavy, heavy]);
  assert.ok(air.ok);
  assert.deepEqual(
    air.events.map(hitIds).map(h => h.length),
    [4, 4, 4, 6],
  );
  assert.equal(b.observe().resources[kinetic].value, 100);
  const invert = b.run([heavy]);
  assert.ok(invert.ok);
  assert.deepEqual(hitIds(invert.events[0]), [120900602]);
  assert.ok(b.observe().debuffs.includes('观测标记'));
  assert.ok(!b.observe().debuffs.includes('干涉标记'));
  assert.equal(b.observe().resources[kinetic].value, 0);
  assert.equal(b.observe().resources[kinetic].confidence, 'confirmed');
  assert.ok(b.observe().states.includes(wide));
});
test('格挡受击自动反击、冷却减少、未受击普攻二段与切出清除', () => {
  const b = plain();
  assert.ok(b.run([skill]).ok);
  assert.equal(b.observe().resources[mass].value, 0);
  const rejected = b.observe();
  assert.equal(b.run([execute('最优求解')]).ok, false);
  assert.deepEqual(b.observe(), rejected);
  const r = b.run([taken]);
  assert.ok(r.ok);
  assert.deepEqual(hitIds(r.events[0]), [120902202]);
  assert.ok(r.events[0].some(e => e.type === 'cooldownReduction' && e.group === '期望误差' && e.seconds === 2));
  assert.equal(b.observe().resources[mass].value, 100);
  const noHit = plain();
  assert.ok(noHit.run([skill, expire('期望误差·格挡')]).ok);
  assert.equal(noHit.observe().inputs.basicAttack, '普攻第二段');
  assert.ok(noHit.run([basic]).ok);
  assert.equal(noHit.observe().resources[mass].value, 40);
  const switched = plain();
  assert.ok(switched.run([skill, input('swapOut'), input('swapIn')]).ok);
  assert.equal(switched.observe().inputs.basicAttack, '普攻第一段');
  assert.equal(switched.run([taken]).ok, true);
  assert.equal(switched.observe().resources[mass].value, 0);
});
test('变奏直接开场，提前取消位势转换令解放无法升级，正常升级不叠领域且场地跨切人', () => {
  const early = startBattle(mornye, { character: 1209, resources: { [mass]: 100 } });
  assert.ok(early.run([execute('重击·位势转换·广域展开前取消'), liberation]).ok);
  assert.equal(early.observe().resources[mass].value, 100);
  assert.ok(!early.observe().states.includes(wide));
  assert.ok(!early.observe().states.includes(strong));
  const b = startBattle(mornye, { character: 1209, active: false, energyRegen: 2.6, sequence: 2 });
  const entry = b.run([intro]);
  assert.ok(entry.ok);
  assert.deepEqual(hitIds(entry.events[0]), [120940001, ...Array(5).fill(120900502)]);
  close(b.observe().tuneProgressEfficiency, 1.7);
  const r = b.run([liberation]);
  assert.ok(r.ok);
  const hit = r.events[0].find(e => e.type === 'hit');
  assert.ok(hit);
  close(hit.modifiers.find(m => m.stat === 'critRate')?.value, 0.8);
  close(hit.modifiers.find(m => m.stat === 'critDamage')?.value, 1.6);
  assert.ok(b.observe().states.includes(strong));
  assert.ok(!b.observe().states.includes(field));
  assert.equal(b.run([tick('谐振场·治疗')]).ok, false);
  assert.ok(b.run([input('swapOut')]).ok);
  assert.ok(!b.observe().states.includes(wide));
  assert.ok(b.run([tick('强谐振场·治疗')]).ok);
  assert.ok(b.run([expire(strong)]).ok);
  assert.equal(b.run([tick('强谐振场·治疗')]).ok, false);
  close(b.observe().tuneProgressEfficiency, 1);
});
test('空中受击脱离三次，成功闪避派生、耗尽拒绝、自然落地和重进复位', () => {
  const b = startBattle(mornye, { character: 1209, states: [wide] });
  assert.equal(b.run([dodge]).ok, true);
  assert.equal(b.observe().resources[escapes].value, 3);
  for (let i = 0; i < 3; i++) {
    assert.ok(b.run([taken]).ok);
    const before = b.observe();
    assert.equal(b.run([{ type: 'dodgeSuccess' }]).ok, false);
    assert.deepEqual(b.observe(), before);
    const escaped = b.run([dodge]);
    assert.ok(escaped.ok);
    assert.equal(escaped.events[0].filter(e => e.type === 'dodgeSuccess').length, 1);
    assert.equal(b.observe().resources[escapes].value, 2 - i);
    assert.equal(b.observe().inputs.basicAttack, '闪避反击·广域观测模式');
    assert.ok(b.run([basic]).ok);
    assert.equal(b.observe().inputs.basicAttack, '普攻·广域观测模式第三段');
  }
  assert.ok(b.run([taken]).ok);
  const before = b.observe();
  assert.equal(b.run([dodge]).ok, false);
  assert.deepEqual(b.observe(), before);
  assert.ok(b.run([expire('广域观测·受击')]).ok);
  assert.ok(!b.observe().states.includes(wide));
  assert.ok(b.run([basic, basic, basic, heavy]).ok);
  assert.equal(b.observe().resources[escapes].value, 3);
});
test('显式耐力0跳跃退出，正值或未给定先缓降，派生及拒绝', () => {
  for (const stamina of [undefined, 0, 30]) {
    const b = startBattle(mornye, { character: 1209, states: [wide], stamina, resources: { [kinetic]: 30 } });
    if (stamina !== 0) {
      const before = b.observe();
      assert.equal(b.run([execute('广域观测·跳跃退出')]).ok, false);
      assert.deepEqual(b.observe(), before);
    }
    assert.ok(b.run([jump]).ok);
    if (stamina !== 0) {
      assert.ok(b.observe().states.includes('广域观测·缓慢降落'));
      assert.equal(b.run([skill]).ok, false);
      assert.ok(b.run([dodge]).ok);
    }
    assert.ok(!b.observe().states.includes(wide));
    assert.equal(b.observe().resources[kinetic].value, 0);
  }
  const b = startBattle(mornye, { character: 1209, states: [wide], stamina: 30 });
  assert.ok(b.run([jump, basic]).ok);
  assert.equal(b.observe().inputs.basicAttack, '普攻第三段');
  const regular = plain();
  assert.ok(regular.run([jump, basic, basic]).ok);
  assert.equal(regular.observe().inputs.basicAttack, '普攻第四段');
});
test('三链阵列在施放时满动能，独立25秒冷却，二链以下仅逐击', () => {
  for (const sequence of [2, 3]) {
    const b = startBattle(mornye, { character: 1209, sequence, states: [wide] });
    const r = b.run([skill]);
    assert.ok(r.ok);
    assert.equal(b.observe().resources[kinetic].value, sequence === 3 ? 100 : 60);
    assert.equal(b.observe().cooldowns.includes('递归的蓝图'), sequence === 3);
    if (sequence === 3) {
      assert.ok(b.run([heavy, { type: 'cooldownReady', group: '分布式阵列' }, skill]).ok);
      assert.equal(b.observe().resources[kinetic].value, 60);
      assert.ok(
        b.run([{ type: 'cooldownReady', group: '递归的蓝图' }, { type: 'cooldownReady', group: '分布式阵列' }, skill])
          .ok,
      );
      assert.equal(b.observe().resources[kinetic].value, 100);
    }
  }
});
test('四五六链解放倍率、六链具名固定非战斗回复与治疗分别推进', () => {
  for (const sequence of [4, 5, 6]) {
    const b = startBattle(mornye, { character: 1209, sequence, resources: { [mass]: 100 }, energyRegen: 3 });
    assert.ok(b.run([heavy]).ok);
    const r = b.run([liberation]);
    assert.ok(r.ok);
    assert.deepEqual(hitIds(r.events[0]), [sequence >= 5 ? 120920003 : 120920002]);
    const h = r.events[0].find(e => e.type === 'hit');
    assert.ok(h);
    assert.equal(
      h.modifiers.some(m => m.stat === 'damageBonus' && m.value === 4),
      sequence === 6,
    );
    const recharge = tick('莫宁·非战斗回能');
    assert.equal(b.run([recharge]).ok, false);
    if (sequence !== 6) {
      assert.equal(b.run([execute('脱离战斗')]).ok, false);
      continue;
    }
    assert.ok(b.run([execute('脱离战斗')]).ok);
    assert.equal(b.run([recharge]).ok, false);
    assert.ok(b.run([expire('莫宁非战斗满4秒')]).ok);
    const before = b.observe().periodicHealing;
    const recovered = b.run([recharge]);
    assert.ok(recovered.ok);
    assert.ok(
      recovered.events[0].some(
        e => e.type === 'resource' && e.kind === 'fixed' && e.amount === 17.5 && e.source === 'fixed:直到群星的尽头',
      ),
    );
    assert.deepEqual(b.observe().periodicHealing, before);
    for (let i = 0; i < 10; i++) assert.ok(b.run([recharge]).ok);
    assert.equal(b.observe().resources.resonance.value, 175);
    assert.ok(b.run([execute('进入战斗')]).ok);
    assert.equal(b.run([recharge]).ok, false);
  }
});
test('两种干涉由队友附加，莫宁后台粒子射流按自身链数和标记实时效率，视域跨目标', () => {
  for (const mode of ['震谐', '集谐']) {
    for (const sequence of [0, 4, 5]) {
      const t = startTeam(
        [
          { character: 1209, sequence, energyRegen: 2.6, states: [wide], resources: { [kinetic]: 100 } },
          { character: 1509, resonanceMode: mode, sequence: 0, states: ['绮彩巡游'], resources: { 流光: 120 } },
          { character: 1503 },
        ],
        id => ({ model: id === 1209 ? mornye : id === 1509 ? lynae : verina }),
      );
      assert.ok(t.act(heavy).ok);
      assert.ok(t.observe(1209).debuffs.includes('观测标记'));
      assert.equal(t.observe(1209).debuffs.includes('干涉标记'), sequence >= 1);
      assert.ok(t.swap(1509, 'normal').ok);
      assert.ok(t.act(jump).ok);
      assert.ok(t.act(full).ok);
      assert.ok(t.act(tune).ok);
      assert.ok(t.observe(1509).debuffs.includes('干涉标记'));
      const response = t.trace.flatMap(s => s.events.filter(e => e.type === 'tuneRuptureDamage' && e.source === 1209));
      assert.equal(response.length, mode === '震谐' ? 1 : 0);
      if (response[0]?.type === 'tuneRuptureDamage')
        assert.equal(response[0].damageId, sequence >= 5 ? 120999006 : 120999005);
      const hit = t.act(basic);
      assert.ok(hit.ok);
      close(
        hit.events.find(e => e.type === 'hit')?.modifiers.find(m => m.source === '干涉标记' && m.stat === 'damageBonus')
          ?.value,
        0.4,
      );
      assert.equal(t.observe(1209).tuning?.strainLimit, 3);
      assert.ok(t.act({ type: 'defeat' }).ok);
      assert.ok(t.observe(1209).states.includes('视域'));
      assert.ok(!t.observe(1209).debuffs.includes('观测标记'));
      assert.ok(t.act(basic).ok);
      assert.ok(t.observe(1209).debuffs.includes('观测标记'));
      assert.ok(t.expire(1209, '视域').ok);
    }
  }
});
test('一二链无干涉条件也获得标记增伤、暴伤，仅标记持续期间生效；拒绝固定模态', () => {
  assert.throws(() => startBattle(mornye, { character: 1209, resonanceMode: '震谐' }), /invalid_resonance_mode/);
  for (const sequence of [0, 1, 2]) {
    const b = startBattle(mornye, {
      character: 1209,
      sequence,
      energyRegen: 2.6,
      states: [wide],
      resources: { [kinetic]: 100 },
    });
    assert.ok(b.run([heavy]).ok);
    const h = b.run([basic]);
    assert.ok(h.ok);
    const m = h.events[0].find(e => e.type === 'hit')?.modifiers.filter(m => m.source === '干涉标记');
    assert.equal(m?.length, sequence);
    if (sequence >= 1) {
      close(m?.find(m => m.stat === 'damageBonus')?.value, 0.4);
      if (sequence === 2) close(m?.find(m => m.stat === 'critDamage')?.value, 0.32);
      assert.ok(b.run([expire('干涉标记')]).ok);
      const after = b.run([basic]);
      assert.ok(after.ok);
      assert.ok(!after.events[0].find(e => e.type === 'hit')?.modifiers.some(m => m.source === '干涉标记'));
      assert.ok(b.observe().debuffs.includes('观测标记'));
    }
  }
});
test('装备治疗实时偏谐效率，后台刷新，延奏全队加深，首位效率只叠一次', () => {
  for (let rank = 1; rank <= 5; rank++) close(宙算仪轨(rank).onHeal.value, [0.2, 0.25, 0.3, 0.35, 0.4][rank - 1]);
  assert.equal(星构寻辉之环(4), undefined);
  assert.equal(炉芯机骸(1).multiplier, 1.95);
  assert.equal(炉芯机骸(5).multiplier, 3.51);
  const t = createTeam([{ character: 1209, resources: { [mass]: 100 } }, { character: 1509 }, { character: 1503 }]);
  const b = t.act(skill);
  assert.ok(b.ok);
  const boost = () => t.observe(1209).buffs.find(x => x.source === '星构寻辉之环')?.value;
  close(boost(), 0.2);
  assert.ok(t.act(heavy).ok);
  close(boost(), 0.25);
  assert.ok(t.swap(1503, 'intro').ok);
  close(t.observe(1503).tuneProgressEfficiency, 1.5);
  assert.ok(t.tick(1209, '谐振场·治疗').ok);
  close(boost(), 0.25);
  const h = t.act(basic);
  assert.ok(h.ok);
  assert.ok(
    h.events
      .find(e => e.type === 'hit')
      ?.modifiers.some(m => m.source === '递归' && m.stat === 'amplification' && m.value === 0.25),
  );
  assert.ok(t.expire(1209, '谐振场').ok);
  close(t.observe(1503).tuneProgressEfficiency, 1);
  const template = prepareTemplate(1209);
  assert.ok(template);
  const single = createBattle({ character: 1209 });
  const hit = single.run([basic]);
  assert.ok(hit.ok);
  const energy = hit.events[0].find(e => e.type === 'resource' && e.kind === 'hit');
  assert.ok(energy?.type === 'resource');
  close(energy.efficiency, template.panel.stats.共鸣效率 / 100 + 0.2);
});
test('wuwa_combat 默认模板、词条、伤害回放及拒绝和估测目录', async () => {
  const tool = combatTool(toolText('zh'));
  const initial = await tool.execute({ character: 1209 });
  assert.ok(initial.ok);
  assert.equal(initial.build?.source, 'template');
  assert.deepEqual(
    initial.build?.slots?.map(s => s.cost),
    [4, 3, 3, 1, 1],
  );
  assert.equal(initial.build?.panel.stats.暴击伤害, 275);
  assert.equal(initial.build?.panel.stats.共鸣效率, 177);
  assert.equal(initial.build?.panel.stats.共鸣解放伤害加成, 17.2);
  assert.deepEqual(initial.build?.panel.leadBonuses, [{ stat: '共鸣效率', value: 10 }]);
  assert.equal(initial.build?.panel.excluded.length, 0);
  assert.ok(initial.catalog?.some(x => x.resource === mass));
  const r = await tool.execute({
    character: 1209,
    steps: [basic, basic, basic, heavy, liberation, skill, heavy, heavy, heavy, heavy, execute('炉芯机骸')],
  });
  assert.ok(r.ok);
  assert.equal(r.damage?.unresolved.length, 0);
  close(r.damage?.totalExpected ?? undefined, 58348.61986542085);
  const ultimate = r.damage?.hits.find(h => h.event.action === '临界协议');
  assert.ok(ultimate);
  close(ultimate.input.critRate, 0.94);
  close(ultimate.input.critDamage, 3.92);
  close(ultimate.damage.expected, 24298.330548273207);
  assert.ok(r.damage?.hits.some(e => e.event.damageId === 120900502));
  assert.ok(r.trace.some(s => s.action === '重击·反演'));
  const blocked = await tool.execute({ character: 1209, steps: [execute('重击·反演')] });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.state.resources[kinetic].value, 0);
  assert.equal(blocked.damage?.totalExpected, 0);
  await assert.rejects(() => tool.execute({ character: 1209, resonanceMode: '集谐' }));
});

test('有界性证明按全队共用次数，后台移除治疗刷新装备，普通受击不推断，冷却与自然到期独立', () => {
  const t = createTeam([
    { character: 1209 },
    { character: 1509, hp: { current: 10000, max: 10000 } },
    { character: 1503 },
  ]);
  const proof = '有界性证明';
  const remaining = '有界性证明剩余次数';
  const cap = { type: 'damageTaken', protection: 'damageCap' } as const;
  const lethal = { type: 'damageTaken', protection: 'lethal' } as const;
  const before = t.observe(1209);
  assert.equal(t.act(cap).ok, false);
  assert.deepEqual(t.observe(1209), before);
  assert.ok(t.act(skill).ok);
  assert.ok(t.observe(1209).states.includes(proof));
  assert.equal(t.observe(1209).resources[remaining].value, 3);
  assert.ok(t.swap(1509, 'normal').ok);
  assert.ok(t.act({ type: 'damageTaken', remainingHp: 6000 }).ok);
  assert.equal(t.observe(1209).resources[remaining].value, 3);
  assert.ok(t.act(cap).ok);
  assert.equal(t.observe(1209).resources[remaining].value, 2);
  assert.ok(t.swap(1503, 'normal').ok);
  assert.ok(t.act(cap).ok);
  assert.equal(t.observe(1209).resources[remaining].value, 1);
  assert.ok(t.expire(1209, '星构寻辉之环').ok);
  assert.ok(t.expire(1209, '宙算仪轨').ok);
  assert.ok(t.act(cap).ok);
  assert.equal(t.observe(1209).resources[remaining].value, 0);
  assert.ok(!t.observe(1209).states.includes(proof));
  const heal = t.trace.flatMap(s => s.events).find(e => e.type === 'healing' && e.source === proof);
  assert.ok(heal?.type === 'healing');
  assert.equal(heal.recipient, 1503);
  close(t.observe(1209).buffs.find(b => b.source === '星构寻辉之环')?.value, 0.2);
  assert.equal(t.act(lethal).ok, false);
  assert.ok(t.swap(1209, 'normal').ok);
  assert.ok(t.ready(1209, '期望误差').ok);
  assert.ok(t.act(skill).ok);
  assert.ok(!t.observe(1209).states.includes(proof));
  assert.ok(t.ready(1209, '有界').ok && t.ready(1209, '期望误差').ok);
  assert.ok(t.act(skill).ok);
  assert.ok(t.act(lethal).ok);
  assert.equal(t.observe(1209).resources[remaining].value, 0);
  const b = startBattle(mornye, { character: 1209, passives: ['有界'] });
  assert.ok(b.run([skill]).ok);
  const expired = b.run([expire(proof)]);
  assert.ok(expired.ok);
  assert.ok(!expired.events[0].some(e => e.type === 'healing'));
  assert.equal(b.observe().resources[remaining].value, 0);
  const noPassive = startBattle(mornye, { character: 1209 });
  assert.ok(noPassive.run([skill]).ok);
  assert.equal(noPassive.run([lethal]).ok, false);
});

test('wuwa_combat 有界明确触发、冷却与拒绝', async () => {
  const tool = combatTool(toolText('zh'));
  const cap = { type: 'damageTaken', protection: 'damageCap' } as const;
  const r = await tool.execute({ character: 1209, steps: [skill, cap, cap, cap] });
  assert.ok(r.ok);
  assert.equal(r.state.resources.有界性证明剩余次数.value, 0);
  assert.ok(r.trace.flatMap(t => t.effects ?? []).some(e => e.type === 'healing' && e.source === '有界性证明'));
  const reject = await tool.execute({ character: 1209, steps: [cap] });
  assert.equal(reject.ok, false);
  assert.equal(reject.state.resources.有界性证明剩余次数.value, 0);
});

test('尤诺周期耐力回复只在莫宁退出广域观测后重新入账', () => {
  const t = createTeam([{ character: 1410 }, { character: 1209, stamina: 30 }, { character: 1503 }]);
  assert.ok(t.act(execute('重击·至臻的完满')).ok);
  assert.ok(t.swap(1209, 'intro').ok);
  assert.ok(t.observe(1209).states.includes(wide));
  const blocked = t.tick(1410, '满月领域·周期治疗');
  assert.ok(blocked.ok);
  assert.equal(t.observe(1209).stamina, 30);
  assert.ok(t.act(jump).ok && t.act(dodge).ok);
  assert.ok(t.tick(1410, '满月领域·周期治疗').ok);
  assert.equal(t.observe(1209).stamina, 50);
});

test('莫宁前台四五链震谐响应按各自倍率表结算，集谐最终伤害按响应者增幅', () => {
  for (const sequence of [4, 5]) {
    const b = startBattle(mornye, { character: 1209, sequence, targetStates: ['震谐·偏移'] });
    const r = b.run([full, tune]);
    assert.ok(r.ok);
    const damage = settleCharacterDamage(1209, r.events);
    const response = damage.additional.find(e => e.event.type === 'tuneRuptureDamage');
    assert.ok(response);
    const ratio = sequence === 5 ? 7.7536 : 2.9822;
    close(response.expected, (10027 * ratio * 1.1 * 0.9 * 190) / 389);
  }
  const b = startBattle(mornye, { character: 1209, tuneBoost: 50, targetStates: ['集谐·偏移'] });
  assert.ok(b.run([tune]).ok);
  const r = b.run([basic]);
  assert.ok(r.ok);
  const hit = settleCharacterDamage(1209, r.events).hits[0];
  close(hit.damage.independentMultiplier, 1.06);
});
