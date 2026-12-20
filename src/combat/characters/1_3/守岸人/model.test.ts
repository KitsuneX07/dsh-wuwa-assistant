import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createBattle,
  createTeam,
  prepareTemplate,
  settleCharacterDamage,
  type BattleEvent,
  type Command,
} from '../../../index.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { 星序协响 } from '../../../weapons/音感仪/星序协响/index.ts';
import { hitEnergy, rates } from './data.ts';

const id = 1505;
const input = (input: Extract<Command, { type: 'input' }>['input']) => ({ type: 'input' as const, input });
const execute = (action: string) => ({ type: 'execute' as const, action });
const expire = (state: string) => ({ type: 'stateExpired' as const, state });
const tick = (state: string) => ({ type: 'periodicTick' as const, state });
const partyIntro = { type: 'partyIntro' } as const;
const basic = input('basicAttack');
const skill = input('resonanceSkill');
const burst = input('liberation');
const heavy = input('heavyAttack');
const hits = (events: readonly BattleEvent[]) => events.filter(e => e.type === 'hit');
const tool = combatTool(toolText('zh'));

test('默认模板、声骸首位效果及公开工具完整结算', async () => {
  const start = await tool.execute({ character: id });
  assert.equal(start.build?.source, 'template');
  assert.equal(start.state.sequence, 0);
  assert.equal(start.build?.weapon?.id, 21050036);
  assert.equal(start.build?.weapon?.rank, 1);
  assert.equal(start.build?.equipment.echo?.id, 6000060);
  assert.equal(start.build?.equipment.sonata?.pieces, 5);
  assert.deepEqual(
    start.build?.slots?.map(s => [s.cost, ...s.mainStats.map(m => m.value)]),
    [
      [4, '26%', '150'],
      [3, '32%', '100'],
      [3, '32%', '100'],
      [1, '22.8%', '2280'],
      [1, '22.8%', '2280'],
    ],
  );
  assert.ok(start.build?.slots?.every(s => s.sonata?.id === 7));
  assert.equal(start.build?.panel.stats.共鸣效率, 259.4);
  assert.equal(start.build?.panel.stats.生命, 35778);
  assert.equal(start.build?.panel.stats.暴击, 45.5);
  assert.equal(start.build?.panel.stats.暴击伤害, 231);
  assert.equal(start.build?.setup.typeBonus?.liberation ?? 0, 0);
  assert.deepEqual(start.build?.panel.leadBonuses, []);
  assert.deepEqual(start.build?.setup.skillLevels, { 1: 10, 2: 10, 3: 10, 6: 10, 7: 10 });

  const result = await tool.execute({
    character: id,
    steps: [
      skill,
      basic,
      basic,
      basic,
      basic,
      heavy,
      burst,
      execute('无归的谬误'),
      execute('双联合相'),
      partyIntro,
      partyIntro,
      input('intro'),
    ],
  });
  assert.ok(result.ok);
  assert.equal(result.damage?.unresolved.length, 0);
  assert.equal(result.trace[1].action, '普攻第二段');
  const insight = result.damage?.hits.filter(h => h.event.action === '洞悉') ?? [];
  assert.equal(insight.length, 3);
  for (const h of insight) {
    assert.equal(h.damage.critRate, 1);
    assert.equal(h.input.attribute, 35778);
    assert.equal(h.input.multiplier, 0.1964);
    assert.equal(h.input.critDamage, 2.31);
    assert.equal(h.input.amplification, 0.15);
  }
  assert.equal(result.state.states.length, 0);
  assert.equal(result.state.buffs.filter(b => b.source === '无归的谬误' && b.stat === 'energyRegen').length, 1);
});

test('常态普攻、坍缩核逐枚到期、封顶催生和强化重击', () => {
  const b = createBattle({ character: id, sequence: 0 });
  assert.ok(b.run([basic, basic, basic]).ok);
  assert.equal(b.observe().resources.实论数据.value, 4);
  assert.equal(b.observe().resources.坍缩核.value, 4);
  const expired = b.run([expire('坍缩核')]);
  assert.ok(expired.ok);
  assert.equal(hits(expired.events.flat())[0].damageId, 1505009980);
  assert.equal(b.observe().resources.坍缩核.value, 3);
  assert.ok(b.run([basic]).ok);
  assert.equal(b.observe().inputs.heavyAttack, '演绎');
  assert.ok(b.run([basic]).ok);
  const overflow = b.run([basic]);
  assert.equal(hits(overflow.events.flat()).filter(e => e.action === '耀星·蝶').length, 2);
  assert.equal(b.observe().resources.坍缩核.value, 5);
  const enhanced = b.run([heavy]);
  assert.ok(enhanced.ok);
  assert.deepEqual(
    hits(enhanced.events.flat()).map(h => h.damageId),
    [...Array(5).fill(1505211001), ...Array(5).fill(1505009980)],
  );
  assert.equal(b.observe().resources.实论数据.value, 0);
  assert.equal(b.observe().resources.坍缩核.value, 0);
  const before = b.observe();
  assert.ok(!b.execute('演绎').ok);
  assert.ok(!b.run([expire('坍缩核')]).ok);
  assert.deepEqual(b.observe(), before);
});

test('解限形态每段积蓄、退出转换、满回路下落与失败动作', () => {
  const b = createBattle({ character: id, sequence: 0, stamina: 100, resources: { 实论数据: 4, 坍缩核: 4 } });
  assert.ok(b.run([heavy]).ok);
  assert.equal(b.observe().resources.演算数据.value, 1);
  assert.equal(b.observe().inputs.basicAttack, '解除解限状态');
  const rejected = b.observe();
  assert.ok(!b.execute('衍变').ok);
  assert.deepEqual(b.observe(), rejected);
  const result = b.run([skill]);
  assert.ok(result.ok);
  assert.equal(hits(result.events.flat())[0].damageId, 1505201001);
  assert.equal(b.observe().resources.实论数据.value, 5);
  assert.equal(b.observe().resources.演算数据.value, 0);
  assert.equal(b.observe().resources.坍缩核.value, 5);
  const plunge = b.execute('衍变');
  assert.ok(plunge.ok);
  assert.equal(hits(plunge.events).length, 6);
  assert.equal(b.observe().inputs.basicAttack, '普攻第二段');
  assert.equal(b.observe().stamina, 45);

  const long = createBattle({ character: id, sequence: 0, stamina: 50 });
  assert.ok(long.run([heavy, heavy]).ok);
  assert.equal(long.observe().resources.演算数据.value, 2);
  const before = long.observe();
  assert.ok(!long.run([heavy]).ok);
  assert.deepEqual(long.observe(), before);
  assert.ok(long.run([expire('解限状态')]).ok);
  assert.equal(long.observe().resources.实论数据.value, 2);
  assert.equal(long.observe().inputs.basicAttack, '空中攻击');
  assert.ok(!long.run([basic]).ok); // 耐力不足仍拒绝下落
});

test('一链星域维持、二链攻击、六链洞悉固定暴击与倍率、自然到期和重置', () => {
  for (const sequence of [0, 1, 2, 6]) {
    const b = createBattle({ character: id, sequence, passives: ['自我引力'] });
    assert.ok(b.run([burst]).ok);
    assert.equal(
      b.observe().buffs.some(x => x.stat === 'attackPercent'),
      sequence >= 2,
    );
    const before = b.observe();
    assert.ok(!b.run([partyIntro]).ok);
    assert.deepEqual(b.observe(), before);
    assert.ok(b.run([input('swapOut'), partyIntro, partyIntro]).ok);
    const result = b.input('intro');
    assert.ok(result.ok);
    assert.equal(result.action, '洞悉');
    assert.ok(hits(result.events).every(h => h.critical && h.attribute === 'maxHp'));
    assert.ok(hits(result.events).every(h => h.damageId === (sequence === 6 ? 1505505011 : 1505505001)));
    const damage = settleCharacterDamage(id, [result.events]);
    assert.ok(damage.hits.every(h => h.damage.critRate === 1));
    assert.equal(damage.hits[0].input.multiplier, rates[6][sequence === 6 ? 1505505011 : 1505505001][9] / 10000);
    assert.equal(b.observe().states.includes('浅析星域'), sequence >= 1);
    if (sequence >= 1) {
      assert.ok(b.run([input('swapOut')]).ok);
      assert.equal(b.observe().inputs.intro, '启迪');
      assert.ok(!b.execute('洞悉').ok);
      assert.ok(b.run([expire('浅析星域')]).ok);
      assert.equal(b.observe().states.length, 0);
      assert.ok(!b.observe().buffs.some(x => ['浅析星域', '深潜星域', '解限星域', '自我引力'].includes(x.source)));
      assert.ok(!b.run([tick('星域治疗')]).ok);
    }
  }
});

test('三人队普通切入不升级、变奏升级、共鸣效率取样及漂泊者额外回能', () => {
  const b = createTeam([
    { character: id, sequence: 0, passives: ['自我引力'], energyRegen: 2.3, equipment: prepareTemplate(id)?.equipment },
    { character: 1102, sequence: 0, energyRegen: 1 },
    { character: 1604, sequence: 0, energyRegen: 1 },
  ]);
  assert.ok(b.act(burst).ok);
  assert.ok(b.swap(1102, 'normal').ok);
  assert.ok(!b.observe(id).states.includes('深潜星域'));
  assert.ok(b.swap(id, 'normal').ok);
  assert.ok(b.act(execute('无归的谬误')).ok);
  assert.ok(b.swap(1102, 'intro').ok);
  assert.equal(b.observe(id).buffs.find(x => x.stat === 'critRate')?.value, 0.125);
  assert.ok(b.swap(1604, 'intro').ok);
  assert.equal(b.observe(id).buffs.find(x => x.stat === 'critDamage')?.value, 0.25);
  assert.ok(b.expire(id, '无归的谬误').ok);
  assert.equal(b.observe(id).buffs.find(x => x.stat === 'critDamage')?.value, 0.25);
  assert.ok(b.tick(id, '星域治疗').ok);
  const from = b.trace.length;
  assert.ok(b.act(basic).ok);
  const trace = b.traceSince(from);
  const roverHit = trace.find(s => s.character === 1604)?.events.find(e => e.type === 'hit');
  assert.ok(roverHit?.type === 'hit');
  assert.ok(roverHit.modifiers.some(m => m.stat === 'critRate' && m.value === 0.125));
  assert.ok(roverHit.modifiers.some(m => m.stat === 'critDamage' && m.value === 0.25));
  assert.ok(roverHit.modifiers.some(m => m.stat === 'amplification' && m.value === 0.15));
  assert.ok(trace.some(s => s.character === 1604 && s.events.some(e => e.type === 'resource' && e.efficiency === 1.1)));
  assert.ok(trace.some(s => s.character === 1102 && s.events.some(e => e.type === 'resource' && e.efficiency === 1)));
  assert.ok(b.swap(id, 'intro').ok);
  assert.ok(!b.observe(id).states.includes('浅析星域'));
  assert.ok(!b.tick(id, '星域治疗').ok);
});

test('星域低效率与无固有技能对照、技能治疗触发专武并验证同名互斥', () => {
  const b = createTeam([
    { character: id, sequence: 0, energyRegen: 1.5, equipment: { weapon: 星序协响(1) } },
    { character: 1103, sequence: 0, equipment: { weapon: 星序协响(5) } },
    { character: 1604, sequence: 0 },
  ]);
  assert.ok(b.act(basic).ok);
  assert.ok(!b.observe(id).buffs.some(x => x.source === '星序协响'));
  assert.ok(b.act(skill).ok);
  assert.equal(b.observe(id).buffs.find(x => x.source === '星序协响')?.value, 0.14);
  assert.ok(b.act(burst).ok);
  assert.ok(b.swap(1103, 'intro').ok);
  assert.ok(Math.abs((b.observe(id).buffs.find(x => x.stat === 'critRate')?.value ?? 0) - 0.075) < 1e-10);
  assert.ok(b.act(skill).ok);
  assert.equal(b.observe(1103).buffs.find(x => x.source === '星序协响')?.value, 0.28);
  assert.ok(b.swap(1604, 'intro').ok);
  const start = b.trace.length;
  assert.ok(b.act(basic).ok);
  const events = b.traceSince(start).flatMap(s => s.events);
  const hit = hits(events).find(e => e.source === 1604);
  assert.deepEqual(
    hit?.modifiers.filter(m => m.source === '星序协响').map(m => m.value),
    [0.28],
  );
  assert.ok(Math.abs((b.observe(id).buffs.find(x => x.stat === 'critDamage')?.value ?? 0) - 0.15) < 1e-10);
  assert.ok(b.expire(1103, '星序协响').ok);
  const after = b.trace.length;
  assert.ok(b.act(basic).ok);
  assert.deepEqual(
    hits(b.traceSince(after).flatMap(s => s.events))
      .find(e => e.source === 1604)
      ?.modifiers.filter(m => m.source === '星序协响')
      .map(m => m.value),
    [0.14],
  );
  for (const rank of [1, 2, 3, 4, 5])
    assert.equal(星序协响(rank).onSkillHeal?.value, [0.14, 0.175, 0.21, 0.245, 0.28][rank - 1]);
  assert.throws(() => 星序协响(0));
});

test('伤害引用与回能可结算，洞悉六链、闪避反击及空中技能独立验证', () => {
  const b = createBattle({ character: id, sequence: 0, stamina: 100 });
  assert.ok(b.assumeDodgeSuccess().ok);
  const attack = b.run([basic, input('jump'), basic, skill]);
  assert.ok(attack.ok);
  assert.equal(hits(attack.events[0]).length, 2);
  assert.equal(hits(attack.events[2]).length, 1);
  for (const hit of hits(attack.events.flat())) {
    assert.ok(hit.damageId !== undefined && rates[hit.node]?.[hit.damageId]);
    assert.ok(Object.hasOwn(hitEnergy, hit.damageId));
  }
  assert.equal(settleCharacterDamage(id, attack.events).unresolved.length, 0);
});

test('守岸人未满格时空中切入只下落一次，四格补满仍是确定值', () => {
  for (const initial of [0, 4]) {
    const t = createTeam([
      { character: 1603 },
      { character: id, resources: { 实论数据: initial } },
      { character: 1102 },
    ]);
    const entry = t.swap(id, 'normal', '空中切入');
    assert.ok(entry.ok);
    assert.deepEqual(
      hits(entry.events).map(e => e.damageId),
      [1505202001],
    );
    const state = t.observe(id);
    assert.equal(state.inputs.basicAttack, '普攻第二段');
    assert.deepEqual(state.resources.实论数据, { value: initial + 1, max: 5, confidence: 'confirmed' });
    assert.deepEqual(state.resources.坍缩核, { value: 1, max: 5, confidence: 'confirmed' });
    assert.deepEqual(state.received, []);
  }
});

test('满格空中切入暂保留五格，后续三次普攻不足以独立保证演绎，清空后恢复确定值', async () => {
  const start = { character: id, active: false, resources: { 实论数据: 5, 坍缩核: 4 } };
  const entry = execute('空中切入');
  const battle = createBattle(start);
  const result = battle.run([entry]);
  assert.ok(result.ok);
  assert.deepEqual(
    hits(result.events.flat()).map(e => e.damageId),
    [1505202001],
  );
  for (const name of ['实论数据', '坍缩核'])
    assert.deepEqual(result.state.resources[name], { value: 5, max: 5, confidence: 'estimated' });
  const combo = battle.run([basic, basic, basic]);
  assert.ok(combo.ok);
  assert.equal(combo.state.inputs.heavyAttack, '演绎');
  assert.equal(combo.state.estimatedInputs.heavyAttack, '实论数据');
  const spent = battle.run([heavy]);
  assert.ok(spent.ok);
  for (const name of ['实论数据', '坍缩核'])
    assert.deepEqual(spent.state.resources[name], { value: 0, max: 5, confidence: 'confirmed' });
  const toolResult = await tool.execute({ ...start, steps: [entry, basic, basic, basic, heavy] });
  assert.ok(toolResult.ok);
  assert.equal(toolResult.trace[4].estimatedResource, '实论数据');
  const estimate = toolResult.estimates.find(e => e.action === '空中切入');
  assert.match(estimate?.basis ?? '', /衍变/);
  assert.deepEqual(estimate?.uses, [{ step: 1, amount: 1 }]);
  const partial = await tool.execute({ ...start, resources: { 实论数据: 4 }, steps: [entry] });
  assert.deepEqual(partial.estimates, []);
});

test('守岸人闪避反击后接普攻第三段', () => {
  const battle = createBattle({ character: id, sequence: 0 });
  assert.ok(battle.assumeDodgeSuccess().ok);
  assert.ok(battle.run([basic]).ok);
  assert.equal(battle.observe().inputs.basicAttack, '普攻第三段');
  assert.ok(battle.run([basic, basic]).ok);
  assert.equal(battle.observe().resources.实论数据.value, 4);
});

test('工具暴露普通切入估测，确定的回复封顶后恢复可信度', async () => {
  const start = await tool.execute({ character: id, sequence: 0, active: false });
  assert.ok(start.catalog?.some(e => e.action === '切入' && e.method === 'shorekeeper_swap'));
  const partial = await tool.execute({ character: id, sequence: 0, active: false, steps: [input('swapIn')] });
  assert.equal(partial.state.resources.实论数据.confidence, 'estimated');
  assert.ok(partial.estimates.some(e => e.action === '切入' && e.uses[0].step === 1));
  const full = await tool.execute({
    character: id,
    sequence: 0,
    active: false,
    steps: [input('swapIn'), basic, basic, basic, basic],
  });
  assert.equal(full.state.resources.实论数据.value, 5);
  assert.equal(full.state.resources.实论数据.confidence, 'confirmed');
  assert.ok(full.estimates.some(e => e.action === '切入'));
});

test('星域升级取当时共鸣效率并锁定，星域到期、空中声骸与后台核转化', () => {
  const b = createBattle({ character: id, sequence: 0, energyRegen: 2.3, equipment: prepareTemplate(id)?.equipment });
  assert.ok(
    b.run([basic, input('jump'), execute('无归的谬误'), input('land'), burst, input('swapOut'), partyIntro]).ok,
  );
  assert.ok(Math.abs((b.observe().buffs.find(e => e.stat === 'critRate')?.value ?? 0) - 0.12) < 1e-10);
  const core = b.run([expire('坍缩核')]);
  assert.ok(core.ok);
  assert.equal(hits(core.events.flat())[0].source, id);
  assert.ok(b.run([expire('无归的谬误'), partyIntro]).ok);
  assert.ok(Math.abs((b.observe().buffs.find(e => e.stat === 'critRate')?.value ?? 0) - 0.115) < 1e-10);
  assert.ok(Math.abs((b.observe().buffs.find(e => e.stat === 'critDamage')?.value ?? 0) - 0.23) < 1e-10);
  const before = b.observe();
  assert.ok(!b.run([expire('解限星域')]).ok);
  assert.deepEqual(b.observe(), before);
  assert.ok(b.run([expire('浅析星域')]).ok);
  assert.equal(b.observe().inputs.intro, '启迪');
  assert.ok(!b.run([partyIntro]).ok);
});

test('四链治疗事件加成与一链星域时长对照', () => {
  const build = prepareTemplate(id);
  assert.ok(build);
  for (const sequence of [0, 1, 4]) {
    const b = createBattle({ ...build, sequence, character: id, hp: { current: 1, max: build.panel.stats.生命 } });
    const result = b.run([skill, burst]);
    assert.ok(result.ok);
    const heal = result.events[0].find(e => e.type === 'healing');
    assert.ok(heal?.type === 'healing');
    assert.equal(heal.bonus, sequence >= 4 ? 0.7 : 0);
    assert.equal(b.observe().periodicHealing?.[0].remaining, sequence >= 1 ? 13 : 9);
    const field = result.events[1].find(e => e.type === 'state' && e.state === '浅析星域');
    assert.ok(field?.type === 'state');
    assert.equal(field.seconds, sequence >= 1 ? 40 : 30);
  }
});
