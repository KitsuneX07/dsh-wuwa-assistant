import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createBattle,
  createTeam,
  prepareTemplate,
  settleCharacterDamage,
  安魂,
  解形煞,
  茜染怀想之花,
} from '../../../index.ts';
import { startBattle } from '../../../engine/battle.ts';
import type { BattleEvent, BattleOptions, Command, Input } from '../../../engine/model.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { lily } from './index.ts';

const input = (input: Input): Command => ({ type: 'input', input });
const execute = (action: string, holdHits?: number): Command => ({
  type: 'execute',
  action,
  ...(holdHits !== undefined && { holdHits }),
});
const expire = (state: string): Command => ({ type: 'stateExpired', state });
const ready = (group: string): Command => ({ type: 'cooldownReady', group });
const tick = (state: string): Command => ({ type: 'periodicTick', state });
const basic = input('basicAttack');
const heavy = input('heavyAttack');
const skill = input('resonanceSkill');
const ult = input('liberation');
const intro = input('intro');
const start = '重击·编织的梦之童话';
const finish = '重击·梦之童话的落幕';
const nightmare = '重击·编织的梦之魇影';
const endNightmare = '重击·梦之魇影的终结';
const sleep = '梦乡';
const cradle = '摇篮的安魂语';
const outro = '熏香绽放';
const model = (options: Partial<BattleOptions> = {}) =>
  startBattle(lily, { character: 1512, passives: lily.passives, ...options }, undefined, 'spectro');
const hits = (events: BattleEvent[]) => events.filter(e => e.type === 'hit' || e.type === 'echoHit');
const heals = (events: BattleEvent[]) =>
  events.filter((e): e is Extract<BattleEvent, { type: 'healing' }> => e.type === 'healing' && !e.interval);
function run(b: ReturnType<typeof model>, ...steps: Command[]) {
  const r = b.run(steps);
  assert.ok(r.ok, JSON.stringify(r));
  return r.events.flat();
}
function mod(hit: ReturnType<typeof hits>[number], source: string, stat: string) {
  return hit.modifiers.find(m => m.source === source && m.stat === stat)?.value;
}
const almost = (actual: number | undefined, expected: number) =>
  assert.ok(actual !== undefined && Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

test('普攻逐击、长按普攻接续、战技换色及完整编织收尾', () => {
  const b = model();
  const first = run(b, heavy, basic, heavy);
  assert.deepEqual(
    hits(first).map(e => e.damageId),
    [151240011, 151240021, 151240022, 151240022, 151240022, 151240032],
  );
  assert.equal(b.observe().resources.绮梦香息.value, 210);
  run(b, skill);
  assert.equal(b.observe().resources.绮梦香息.value, 300);
  assert.equal(b.observe().inputs.heavyAttack, nightmare);
  assert.equal(b.run([skill]).ok, false);
  const weave = run(b, heavy);
  assert.equal(hits(weave).length, 24);
  assert.equal(hits(weave)[23].action, endNightmare);
  assert.equal(hits(weave)[23].attribute, 'maxHp');
  assert.equal(heals(weave).length, 2);
  assert.equal(heals(weave)[0].bonus, 4);
  assert.deepEqual(b.observe().resources.梦铃的祷声, { value: 0, max: 300, confidence: 'confirmed' });
  assert.ok(b.observe().states.includes('香尘'));
  run(b, ready('resonanceSkill'), skill);
  assert.equal(b.observe().resources.绮梦香息.value, 130);
  assert.equal(b.run([execute(nightmare)]).ok, false);
  const normal = model();
  run(normal, basic, basic, basic, basic);
  assert.equal(normal.observe().resources.绮梦香息.value, 300);
  assert.equal(hits(run(normal, heavy)).length, 21);
  assert.equal(normal.observe().resources.绮梦香息.value, 0);
  const aerial = model({ stamina: 20 });
  run(aerial, input('jump'));
  assert.equal(aerial.run([basic]).ok, false);
  assert.equal(aerial.observe().stamina, 20);
  run(aerial, input('land'), { type: 'dodgeSuccess' }, basic);
  assert.equal(aerial.observe().inputs.basicAttack, '普攻第四段');
});

test('编织部分命中、提前收尾门槛、切出返还及祈梦冷却', () => {
  const b = model({ resources: { 绮梦香息: 300 } });
  run(b, execute(start, 5));
  assert.equal(b.observe().resources.梦铃的祷声.value, 75);
  const before = b.record();
  assert.equal(b.run([execute(finish)]).ok, false);
  assert.deepEqual(b.record(), before);
  assert.equal(b.run([ult]).ok, false);
  const exit = run(b, input('swapOut'));
  assert.equal(hits(exit).length, 0);
  assert.equal(b.observe().resources.绮梦香息.value, 75);
  assert.equal(b.observe().resources.绮梦香息.confidence, 'estimated');
  assert.equal(b.observe().resources.梦铃的祷声.value, 0);
  run(b, input('swapIn'));
  assert.equal(b.observe().inputs.heavyAttack, '普攻第一段');

  const fast = model({ states: ['幽梦芳香'], resources: { 绮梦香息: 300 } });
  run(fast, execute(start, 13));
  assert.equal(fast.observe().resources.梦铃的祷声.value, 295);
  run(fast, execute(`${start}·持续`));
  assert.equal(fast.observe().inputs.basicAttack, finish);
  assert.equal(hits(run(fast, basic)).length, 1);
  assert.equal(fast.run([execute(finish)]).ok, false);
});

test('效率转双暴只影响永绽和两种收尾，三链固定回复和六链倍率', () => {
  for (const efficiency of [1, 1.9, 2.3, 2.6, 3]) {
    const b = model({ energyRegen: efficiency, resources: { 绮梦香息: 300 } });
    const h = hits(run(b, heavy));
    assert.equal(mod(h[0], '共鸣效率转化', 'critRate'), undefined);
    const last = h.at(-1);
    assert.ok(last);
    almost(mod(last, '共鸣效率转化', 'critRate'), Math.min(0.8, (efficiency - 1) * 0.5));
    almost(mod(last, '共鸣效率转化', 'critDamage'), Math.min(1.6, efficiency - 1));
    run(b, ult, input('swapOut'));
    const entry = hits(run(b, intro));
    assert.deepEqual(
      entry.map(e => e.damageId),
      [151280022],
    );
    almost(mod(entry[0], '共鸣效率转化', 'critDamage'), Math.min(1.6, efficiency - 1));
    assert.equal(b.observe().inputs.basicAttack, '普攻第三段');
    assert.equal(b.observe().resources.绮梦香息.value, 130);
    assert.ok(!b.observe().states.includes(sleep));
    assert.ok(!b.observe().states.includes(cradle));
  }
  const b = model({ sequence: 6, energyRegen: 2.6, resources: { 绮梦香息: 130 } });
  run(b, { type: 'combatState', inCombat: true });
  assert.equal(b.observe().resources.绮梦香息.value, 300);
  const channel = run(b, execute(start, 14));
  assert.equal(b.observe().resources.梦铃的祷声.value, 300);
  const end = run(b, basic);
  const finisher = hits(end)[0];
  assert.equal(finisher.type, 'hit');
  assert.equal(finisher.rateScale, 2);
  assert.ok(end.some(e => e.type === 'resource' && e.kind === 'fixed' && e.amount === 10));
  assert.equal(heals(channel).length, 2);
  run(b, ult, input('swapOut'));
  const entry = hits(run(b, intro))[0];
  assert.equal(entry.type, 'hit');
  assert.equal(entry.rateScale, 8);
  assert.equal(b.observe().resources.绮梦香息.value, 300);
  run(b, { type: 'combatState', inCombat: false }, { type: 'combatState', inCombat: true });
  assert.ok(b.observe().cooldowns.includes('三链·入战'));
});

test('梦乡治疗与梦缚，安魂语独立消失，普通切出和提前结束', () => {
  const b = model({ sequence: 4, energyRegen: 2.6 });
  const cast = run(b, ult);
  assert.equal(heals(cast)[0].bonus, 0.3);
  assert.equal(heals(cast)[0].damageType, 'liberation');
  assert.ok(b.observe().states.includes(sleep));
  assert.equal(hits(run(b, execute('梦缚持续伤害')))[0].damageId, 151270020);
  assert.equal(b.run([basic]).ok, false);
  run(b, input('swapOut'));
  assert.ok(b.observe().states.includes(sleep));
  assert.equal(heals(run(b, tick('梦乡治疗'))).length, 1);
  assert.equal(b.run([execute('梦缚持续伤害')]).ok, false);
  run(b, expire(cradle));
  assert.ok(b.observe().states.includes(sleep));
  run(b, input('swapIn'), ult);
  assert.ok(!b.observe().states.includes(sleep));
  assert.equal(b.run([tick('梦乡治疗')]).ok, false);
  assert.equal(b.run([ult]).ok, false);
});

function openTeam(second: number, sequence?: number) {
  const t = createTeam([
    {
      character: 1512,
      resources: { 绮梦香息: 300 },
      ...(sequence !== undefined && { sequence, passives: lily.passives, energyRegen: 2.6 }),
    },
    { character: 1312 },
    { character: second },
  ]);
  assert.ok(t.act(heavy).ok);
  assert.ok(t.act(ult).ok);
  assert.ok(t.swap(1312, 'intro').ok);
  return t;
}
function teamHit(t: ReturnType<typeof openTeam>, command: Command) {
  const i = t.trace.length;
  assert.ok(t.act(command).ok, JSON.stringify(command));
  const hit = hits(t.traceSince(i).flatMap(s => s.events)).find(e => e.source === t.active);
  assert.ok(hit);
  return hit;
}

test('锁暝与心交接：梦芳逐次叠加、斑白眠梦随受益人和实时层数、装备同奏分发', () => {
  const t = openTeam(1311);
  const first = teamHit(t, basic);
  assert.equal(mod(first, '梦芳', 'attackPercent'), 0.07);
  assert.equal(mod(first, '斑白眠梦', 'attackPercent'), undefined);
  assert.equal(mod(first, '安魂·同奏·1312', 'attackPercent'), undefined);
  assert.equal(mod(first, '茜染怀想之花', 'attackPercent'), 0.1);
  assert.equal(mod(first, outro, 'amplification'), 0.25);
  assert.ok(t.act(ult).ok);
  const lock = teamHit(t, basic);
  almost(mod(lock, '斑白眠梦', 'attackPercent') ?? 0, 0.07 * (t.observe(1312).unisonStacks ?? 0));
  assert.equal(mod(lock, '安魂·同奏·1312', 'attackPercent'), 0.16);
  assert.equal(mod(lock, '茜染怀想之花·同奏·1312', 'attackPercent'), 0.15);
  assert.equal(mod(lock, '安魂·同奏·1311', 'attackPercent'), undefined);
  assert.ok(t.swap(1311, 'intro').ok);
  const heart = teamHit(t, basic);
  almost(mod(heart, '斑白眠梦', 'attackPercent'), 0.07 * (t.observe(1311).unisonStacks ?? 0));
  assert.equal(mod(heart, '梦芳', 'attackPercent'), 0.14);
  assert.equal(mod(heart, '安魂·同奏·1311', 'attackPercent'), 0.16);
  assert.equal(mod(heart, '茜染怀想之花·同奏·1311', 'attackPercent'), 0.15);
  assert.equal(mod(heart, '斑白眠梦', 'echoCritRate'), undefined);
  const echo = teamHit(t, execute('共鸣回响·天演溯心'));
  assert.equal(mod(echo, '斑白眠梦', 'echoCritRate'), 0.1);
  assert.equal(mod(echo, '斑白眠梦', 'echoCritDamage'), 0.2);
  assert.equal(mod(echo, '落梦归魂', 'echoBonus'), 0.24);
  assert.ok(t.act(basic).ok);
  assert.ok(t.act(heavy).ok);
  assert.ok(t.act(ult).ok);
  assert.ok(t.swap(1312, 'intro').ok);
  const rebound = teamHit(t, basic);
  almost(mod(rebound, '梦芳', 'attackPercent'), 0.21);
  almost(mod(rebound, '斑白眠梦', 'attackPercent'), 0.07 * (t.observe(1312).unisonStacks ?? 0));
  assert.ok(t.swap(1311, 'intro').ok);
  assert.equal(t.observe(1512).resources.梦芳.value, 4);
  const four = teamHit(t, basic);
  almost(mod(four, '梦芳', 'attackPercent'), 0.28);
  for (const name of t.observe(1311).unisonSources ?? []) assert.ok(t.expire(1311, name).ok);
  const zero = teamHit(t, basic);
  assert.equal(mod(zero, '斑白眠梦', 'attackPercent'), undefined);
  assert.equal(mod(zero, '梦芳', 'attackPercent'), 0.28);
  assert.ok(t.expire(1512, cradle).ok);
  assert.equal(mod(teamHit(t, basic), '梦芳', 'attackPercent'), undefined);
  assert.ok(t.observe(1512).states.includes(sleep));
  const pulse = t.tick(1512, '梦乡治疗');
  assert.ok(pulse.ok);
  assert.equal(heals(pulse.events)[0].recipient, 1311);
  assert.ok(t.expire(1512, '斑白眠梦').ok);
  assert.ok(t.swap(1512, 'intro').ok);
  assert.ok(!t.observe(1512).states.includes(sleep));
  assert.equal(t.tick(1512, '梦乡治疗').ok, false);
});

test('真实心声骸伤害结算逐层读取前台同奏，三个独立窗口到期', () => {
  const t = openTeam(1311);
  assert.ok(t.act(ult).ok);
  assert.ok(t.swap(1311, 'intro').ok);
  const prepared = prepareTemplate(1311);
  assert.ok(prepared);
  const echoName = '共鸣回响·天演溯心';
  const first = teamHit(t, execute(echoName));
  const before = settleCharacterDamage(1311, [[first]], prepared.setup).hits[0];
  const sources = t.observe(1311).unisonSources ?? [];
  assert.ok(sources.length >= 2);
  assert.ok(t.expire(1311, sources[0]).ok);
  assert.ok(t.ready(1311, echoName).ok);
  const afterOne = settleCharacterDamage(1311, [[teamHit(t, execute(echoName))]], prepared.setup).hits[0];
  assert.ok(prepared.setup.baseAttack !== undefined);
  almost(before.input.attribute - afterOne.input.attribute, prepared.setup.baseAttack * 0.07);
  assert.ok(before.damage.expected > afterOne.damage.expected);
  for (const source of sources.slice(1)) assert.ok(t.expire(1311, source).ok);
  assert.ok(t.ready(1311, echoName).ok);
  const withoutStacks = settleCharacterDamage(1311, [[teamHit(t, execute(echoName))]], prepared.setup).hits[0];
  assert.ok(t.expire(1512, '斑白眠梦').ok);
  assert.ok(t.ready(1311, echoName).ok);
  const withoutDream = settleCharacterDamage(1311, [[teamHit(t, execute(echoName))]], prepared.setup).hits[0];
  almost(withoutStacks.input.attribute, withoutDream.input.attribute);
  almost(withoutStacks.input.critRate - withoutDream.input.critRate, 0.1);
  almost(withoutStacks.input.critDamage - withoutDream.input.critDamage, 0.2);
  assert.ok(t.expire(1512, '落梦归魂').ok);
  assert.ok(t.ready(1311, echoName).ok);
  const withoutWeapon = teamHit(t, execute(echoName));
  assert.equal(mod(withoutWeapon, '落梦归魂', 'echoBonus'), undefined);
  assert.equal(mod(withoutWeapon, '安魂·同奏·1311', 'attackPercent'), undefined);
  assert.equal(mod(withoutWeapon, '茜染怀想之花·同奏·1311', 'attackPercent'), 0.15);
  assert.ok(t.expire(1512, '茜染怀想之花').ok);
  const withoutSet = teamHit(t, basic);
  assert.equal(mod(withoutSet, '茜染怀想之花·同奏·1311', 'attackPercent'), undefined);
  assert.equal(mod(withoutSet, '茜染怀想之花', 'attackPercent'), undefined);
});

test('斑白眠梦效率门槛和上限、香尘过期及独立20秒冷却', () => {
  for (const efficiency of [1.9, 2.25, 2.6, 3]) {
    const b = model({ energyRegen: efficiency, resources: { 绮梦香息: 300 } });
    run(b, heavy, ult, execute(outro));
    const buffs = b.observe().buffs.filter(b => b.source === '斑白眠梦');
    const attack = buffs.find(b => b.stat === 'attackPercent');
    const crit = buffs.find(b => b.stat === 'echoCritRate');
    const damage = buffs.find(b => b.stat === 'echoCritDamage');
    almost(attack?.recipientUnison?.perStack, Math.min(0.07, (efficiency - 1.9) * 0.1));
    almost(crit?.value, Math.min(0.1, (efficiency - 1.9) / 7));
    almost(damage?.value, Math.min(0.2, ((efficiency - 1.9) * 2) / 7));
    run(b, expire('斑白眠梦'), intro, skill, basic, basic, heavy, execute(outro));
    assert.ok(!b.observe().buffs.some(b => b.source === '斑白眠梦'));
  }
  const expired = model({ energyRegen: 2.6, resources: { 绮梦香息: 300 } });
  run(expired, heavy, expire('香尘'), execute(outro));
  assert.ok(!expired.observe().buffs.some(b => b.source === '斑白眠梦'));
});

test('非响应的散华仍有声骸双暴、梦芳与延奏，普通切换不叠层', () => {
  const t = openTeam(1102);
  assert.ok(t.act(ult).ok);
  assert.ok(t.swap(1102, 'intro').ok);
  const h = teamHit(t, basic);
  assert.equal(mod(h, '梦芳', 'attackPercent'), 0.14);
  assert.equal(mod(h, '斑白眠梦', 'attackPercent'), undefined);
  assert.equal(mod(h, '安魂·同奏·1102', 'attackPercent'), undefined);
  assert.equal(mod(h, '茜染怀想之花·同奏·1102', 'attackPercent'), undefined);
  assert.equal(mod(h, '斑白眠梦', 'echoCritDamage'), undefined);
  const echo = teamHit(t, execute('无常凶鹭'));
  assert.equal(mod(echo, '斑白眠梦', 'echoCritRate'), 0.1);
  assert.equal(mod(echo, '斑白眠梦', 'echoCritDamage'), 0.2);
  assert.ok(t.swap(1312, 'normal').ok);
  assert.equal(t.observe(1512).resources.梦芳.value, 2);
  assert.ok(t.swap(1512, 'normal').ok);
  assert.equal(t.observe(1512).resources.梦芳.value, 0);
  assert.ok(!t.observe(1512).states.includes(cradle));
});

test('一链加倍，二链全队双暴，四层封顶，未开解放和无香尘不触发', () => {
  const t = openTeam(1102, 2);
  assert.equal(t.observe(1512).resources.梦芳.value, 2);
  assert.ok(t.swap(1102, 'intro').ok);
  const h = teamHit(t, basic);
  almost(mod(h, '梦芳', 'attackPercent'), 0.28);
  almost(mod(h, '梦芳', 'critRate'), 0.08);
  almost(mod(h, '梦芳', 'critDamage'), 0.24);
  assert.ok(t.swap(1312, 'intro').ok);
  assert.equal(t.observe(1512).resources.梦芳.value, 4);
  const without = createTeam([{ character: 1512 }, { character: 1312 }, { character: 1102 }]);
  assert.ok(without.swap(1312, 'intro').ok);
  const early = teamHit(without, basic);
  assert.equal(mod(early, '梦芳', 'attackPercent'), undefined);
  assert.equal(mod(early, '斑白眠梦', 'echoCritRate'), undefined);
  assert.equal(mod(early, outro, 'amplification'), 0.25);
});

test('解放和花束治疗只触发套装，重击治疗同时触发安魂', () => {
  const t = createTeam([
    { character: 1512, resources: { 绮梦香息: 300 } },
    { character: 1312, hp: { current: 10000, max: 10000 } },
    { character: 1102 },
  ]);
  assert.ok(t.act(heavy).ok);
  assert.ok(t.expire(1512, '落梦归魂').ok);
  assert.ok(t.expire(1512, '茜染怀想之花').ok);
  assert.ok(t.swap(1312, 'normal').ok);
  const i = t.trace.length;
  assert.ok(t.act({ type: 'damageTaken', remainingHp: 4900 }).ok);
  assert.ok(
    t
      .traceSince(i)
      .flatMap(s => s.events)
      .some(e => e.type === 'healing' && e.source === '花束的祝福·治疗' && e.recipient === 1312),
  );
  assert.ok(!t.observe(1512).states.includes('花束的祝福'));
  assert.ok(t.observe(1512).buffs.some(b => b.source === '茜染怀想之花'));
  assert.ok(!t.observe(1512).buffs.some(b => b.source === '落梦归魂'));
  assert.ok(t.ready(1512, '花束的祝福·治疗').ok);
  const j = t.trace.length;
  assert.ok(t.act({ type: 'damageTaken', remainingHp: 4000 }).ok);
  assert.ok(
    !t
      .traceSince(j)
      .flatMap(s => s.events)
      .some(e => e.type === 'healing' && e.source === '花束的祝福·治疗'),
  );
  const b = createBattle({ character: 1512 });
  run(b, ult, tick('梦乡治疗'));
  assert.ok(b.observe().buffs.some(b => b.source === '茜染怀想之花'));
  assert.ok(!b.observe().buffs.some(b => b.source === '落梦归魂'));
});

test('配装档位、首位去重及公开工具倍率伤害、触发、估测和拒绝', async () => {
  for (let rank = 1; rank <= 5; rank++) {
    const effect = 安魂(rank).effects?.[0];
    assert.ok(effect);
    assert.equal(effect.onPartyUnison?.value, [0.16, 0.2, 0.24, 0.28, 0.32][rank - 1]);
    assert.equal(effect.onTriggerBuffs?.[0].value, [0.24, 0.3, 0.36, 0.42, 0.48][rank - 1]);
    assert.equal(解形煞(rank).multiplier, [1.52, 1.824, 2.128, 2.432, 2.736][rank - 1]);
  }
  assert.equal(茜染怀想之花(4), undefined);
  assert.equal(茜染怀想之花(5)?.windowBuff?.value, 0.1);
  const template = prepareTemplate(1512);
  assert.ok(template);
  assert.deepEqual(template.passives, lily.passives);
  const tool = combatTool(toolText('zh'));
  const initial = await tool.execute({ character: 1512 });
  assert.ok(initial.ok);
  assert.equal(initial.build?.source, 'template');
  assert.ok(initial.build);
  const panel = initial.build.panel;
  assert.equal(panel.sets[38], 5);
  assert.equal(panel.stats.共鸣效率, 268.6);
  assert.deepEqual(panel.leadBonuses, [{ stat: '共鸣效率', value: 10 }]);
  assert.deepEqual(
    panel.contributions.filter(c => c.source === 'weapon_passive').map(c => [c.stat, c.value]),
    [['生命', 12]],
  );
  assert.equal(panel.stats.治疗效果加成, 22);

  const slots = [1, 2, 3, 4, 5].map(i =>
    panel.contributions.filter(c => c.source === `echo:${i}`).map(c => [c.stat, c.value]),
  );
  assert.deepEqual(slots[0], [
    ['共鸣效率', 32],
    ['攻击', 100],
    ['暴击', 8.1],
    ['暴击伤害', 16.2],
  ]);
  assert.deepEqual(slots[1], slots[0]);
  for (const slot of slots.slice(2))
    assert.deepEqual(slot, [
      ['生命', 22.8],
      ['生命', 2280],
      ['暴击', 8.1],
      ['暴击伤害', 16.2],
      ['生命', 8.6],
      ['共鸣效率', 9.2],
    ]);
  assert.ok(initial.catalog?.some(e => e.resource === '梦铃的祷声'));
  const result = await tool.execute({
    character: 1512,
    resources: { 绮梦香息: 300 },
    steps: [heavy, execute('解形煞')],
  });
  assert.ok(result.ok);
  assert.equal(result.damage?.unresolved.length, 0);
  assert.equal(result.damage?.hits.length, 22);
  const firstEnergy = result.trace.flatMap(step => step.ledger).find(e => e.kind === 'hit');
  // The raw hit ledger, not the capped critical conversion, proves the lead ER is included exactly once.
  assert.ok(typeof firstEnergy?.efficiency === 'number');
  almost(firstEnergy.efficiency, 2.786);

  assert.ok(result.damage);
  const end = result.damage.hits[20];
  assert.equal(end.input.multiplier, 0.3579);
  almost(end.input.critRate, 1.255);
  almost(end.input.critDamage, 3.91);
  almost(end.damage.expected, 26639.312211555272);
  const echo = result.damage.hits[21];
  assert.equal(echo.input.multiplier, 2.736);
  assert.equal(echo.input.bonus, 0.24);
  assert.ok(result.estimates.length);
  const failure = await tool.execute({
    character: 1512,
    resources: { 绮梦香息: 300 },
    steps: [execute(start, 5), execute(finish)],
  });
  assert.equal(failure.ok, false);
  assert.equal(failure.state.resources.梦铃的祷声.value, 75);
  const sleepFailure = await tool.execute({ character: 1512, steps: [ult, execute('解形煞')] });
  assert.equal(sleepFailure.ok, false);
  assert.ok(sleepFailure.state.states.includes(sleep));
  const handover = await tool.execute({
    character: 1512,
    resources: { 绮梦香息: 300 },
    steps: [heavy, ult, execute(outro), { type: 'partyIntro' }, tick('梦乡治疗'), intro],
  });
  assert.ok(handover.ok);
  assert.ok(handover.trace.some(step => step.resources.梦芳 === 1));
  assert.equal(handover.state.resources.梦芳.value, 0);
  assert.ok(!handover.state.states.includes('梦乡'));
  assert.ok(handover.damage?.hits.some(h => h.event.damageId === 151280022));
  await assert.rejects(() => tool.execute({ character: 1512, resonanceMode: '同奏' }));
  const cooldown = await tool.execute({
    character: 1512,
    cooldowns: ['祈梦之愿'],
    resources: { 绮梦香息: 300 },
    steps: [heavy],
  });
  assert.ok(cooldown.ok);
  assert.ok(cooldown.trace.flatMap(s => s.effects).some(e => e.type === 'healing' && e.bonus === 0));
  const normal = createBattle({ character: 1512 });
  const events = run(normal, basic, execute('解形煞'));
  assert.equal(settleCharacterDamage(1512, [events]).unresolved.length, 0);
});
