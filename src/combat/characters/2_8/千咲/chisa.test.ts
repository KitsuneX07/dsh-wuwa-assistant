import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, prepareTemplate } from '../../../index.ts';
import type { Command } from '../../../engine/model.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { 昙切 } from '../../../weapons/长刃/昙切/index.ts';
import { 命理崩毁之弦 } from '../../../sonatas/命理崩毁之弦/index.ts';
import { 共鸣回响鸣式利维亚坦 } from '../../../echoes/共鸣回响·鸣式·利维亚坦/index.ts';

const basic = { type: 'input', input: 'basicAttack' } as const;
const heavy = { type: 'input', input: 'heavyAttack' } as const;
const skill = { type: 'input', input: 'resonanceSkill' } as const;
const liberation = { type: 'input', input: 'liberation' } as const;
const lock = { type: 'lockTarget' } as const;
const execute = (action: string): Command => ({ type: 'execute', action });
const expired = (state: string): Command => ({ type: 'stateExpired', state });
const ready = (group: string): Command => ({ type: 'cooldownReady', group });
const tick = (state: string): Command => ({ type: 'periodicTick', state });
const passives = ['无解的命途', '终点在此处'];
const interval = '虚无绞痕·附加间隔';
const gauge = '锯环残响';

test('断命之铗分三次输入，追加不改资源总量，剪出治疗全队且可在后台结算', () => {
  const b = createBattle({ character: 1508, sequence: 0 });
  const result = b.run([skill, basic, basic, basic, basic, basic]);
  assert.ok(result.ok);
  const hits = result.events.map(events => events.filter(e => e.type === 'hit').map(e => e.damageId));
  assert.deepEqual(hits.slice(2, 5), [[1508006001], [1508006002], [1508006011, 1508006111]]);
  assert.equal(
    result.events[2].some(e => e.type === 'healing'),
    false,
  );
  assert.equal(
    result.events[3].some(e => e.type === 'healing'),
    false,
  );
  assert.ok(result.events[4].some(e => e.type === 'healing' && e.target === 'team'));
  assert.equal(b.observe().resources[gauge].value, 60);
  assert.equal(b.run([execute('断命之铗·剪出')]).ok, false);
  const unaccelerated = createBattle({ character: 1508, sequence: 0 });
  assert.ok(unaccelerated.run([skill, basic, basic, tick('断命之铗待剪出'), basic]).ok);
  assert.equal(unaccelerated.observe().resources[gauge].value, 60);
  const t = createTeam([{ character: 1508 }, { character: 1407 }, { character: 1503 }]);
  assert.ok(t.act(skill).ok);
  assert.ok(t.act(basic).ok);
  assert.ok(t.act(basic).ok);
  assert.ok(t.swap(1407, 'normal').ok);
  assert.ok(t.tick(1508, '断命之铗待剪出').ok);
  const healing = t.trace.flatMap(step => step.events).find(e => e.type === 'healing' && e.source === '断命之铗');
  assert.ok(healing?.type === 'healing' && healing.recipients?.length === 3);
  assert.ok(t.swap(1508, 'normal').ok);
  assert.equal(t.observe(1508).inputs.basicAttack, '撤弦');
});

test('电锯长短按分别逐击消耗，提前终结剩余资源不计入倍率，汇终与三链相加', () => {
  for (const sequence of [0, 3]) {
    const b = createBattle({ character: 1508, sequence, resources: { [gauge]: 60 } });
    assert.ok(b.run([liberation, skill]).ok);
    const first = b.run([heavy]);
    assert.ok(first.ok);
    assert.equal(first.events[0].filter(e => e.type === 'hit').length, 18);
    assert.equal(b.observe().resources[gauge].value, 50);
    const third = b.run([heavy]);
    assert.ok(third.ok);
    assert.equal(third.events[0].filter(e => e.type === 'hit').length, 14);
    assert.equal(b.observe().resources[gauge].value, 0);
    const finish = b.run([basic]);
    assert.ok(finish.ok);
    const hits = finish.events[0].filter(e => e.type === 'hit');
    assert.equal(hits.length, 2);
    assert.ok(Math.abs((hits[0].rateScale ?? 0) - (sequence === 3 ? 3.4 : 2.2)) < 1e-8);
    assert.equal(hits[0].rateBonusByLevel?.[9], 0.518);
    assert.equal(hits[1].rateBonusByLevel?.[9], 2.072);
    assert.equal(b.observe().resources[gauge].confidence, 'confirmed');
    assert.ok(!b.observe().states.includes('万缕·汇终'));
    assert.ok(finish.events[0].some(e => e.type === 'shield' && e.source === '锯环·终结'));
  }
  const short = createBattle({ character: 1508, sequence: 0, resources: { [gauge]: 100 } });
  assert.ok(short.run([skill, basic, basic]).ok);
  assert.ok(Math.abs(short.observe().resources[gauge].value - 50) < 1e-8);
  const finish = short.run([basic]);
  assert.ok(finish.ok);
  const last = finish.events[0].filter(e => e.type === 'hit');
  assert.ok(Math.abs((last[0].rateBonusByLevel?.[9] ?? 0) - 0.259) < 1e-8);
  assert.equal(short.observe().resources[gauge].value, 0);
  const low = createBattle({
    character: 1508,
    sequence: 0,
    resources: { [gauge]: 4 },
    states: ['电锯模式', '电锯热力', '锯环第二段待用'],
  });
  const drained = low.run([heavy]);
  assert.ok(drained.ok);
  assert.equal(drained.events[0].filter(e => e.type === 'hit').length, 2);
  assert.equal(low.observe().inputs.basicAttack, '锯环·终结');
});

test('本流回复与熄火资源按具名周期推进，五链减少掠行消耗，条件不足拒绝', () => {
  const b = createBattle({ character: 1508, sequence: 5 });
  assert.ok(b.run([heavy, { type: 'input', input: 'dodge' }]).ok);
  assert.equal(b.observe().resources.命弦·本流.value, 75);
  assert.equal(b.run([tick('命弦·本流回复')]).ok, false);
  assert.ok(b.run([expired('命弦·本流回复暂停'), tick('命弦·本流回复')]).ok);
  assert.equal(b.observe().resources.命弦·本流.value, 85);
  assert.ok(b.run([basic]).ok);
  const c = createBattle({ character: 1508, sequence: 0, resources: { [gauge]: 100 } });
  assert.ok(c.run([skill, expired('电锯热力'), tick('熄火·残响衰减')]).ok);
  assert.equal(c.observe().resources[gauge].value, 80);
  assert.ok(c.run([basic]).ok);
  assert.ok(!c.observe().states.includes('熄火状态'));
  assert.equal(c.run([tick('熄火·残响衰减')]).ok, false);
  const d = createBattle({ character: 1508, sequence: 0, resources: { 命弦·本流: 10 } });
  assert.ok(d.run([heavy]).ok);
  const invalid = d.run([execute('命弦·掠行')]);
  assert.ok(!invalid.ok && invalid.reason.type === 'insufficient_resource');
});

test('绞痕施加、首次直接伤害、间隔、独立减防和一链固定伤害', () => {
  const b = createBattle({ character: 1508, sequence: 0, passives });
  assert.ok(b.run([skill]).ok);
  assert.ok(b.observe().debuffs.includes('虚无绞痕'));
  assert.equal(b.observe().targetStacks?.虚湮效应, undefined);
  const first = b.run([basic]);
  assert.ok(first.ok);
  const hits = first.events[0].filter(e => e.type === 'hit');
  assert.ok(hits[0].modifiers.some(m => m.stat === 'defenseIgnore' && m.value === 0.18));
  assert.ok(hits[1].modifiers.some(m => m.stat === 'defenseReduction' && m.value === 0.02));
  assert.equal(b.observe().targetStacks?.虚湮效应.stacks, 1);
  assert.ok(b.run([ready(interval), basic]).ok);
  assert.equal(b.observe().targetStacks?.虚湮效应.stacks, 2);
  assert.ok(b.run([{ type: 'defeat' }]).ok);
  assert.ok(!b.observe().cooldowns.includes('resonanceSkill'));
  assert.ok(b.observe().states.includes('解弦视界'));
  assert.ok(!b.observe().debuffs.includes('虚无绞痕'));
  const fixed = createBattle({ character: 1508, sequence: 1, targetMaxHp: 100000, targetHpRatio: 0.7 });
  const r = fixed.run([lock, lock, expired('虚无绞痕'), lock, { type: 'defeat' }, lock]);
  assert.ok(r.ok);
  const damage = r.events.flat().filter(e => e.type === 'hit' && 'fixedDamage' in e);
  assert.deepEqual(
    damage.map(e => e.fixedDamage),
    [8200, 8200],
  );
  const four = createBattle({ character: 1508, sequence: 4 });
  const f = four.run([lock]);
  assert.ok(f.ok);
  assert.ok(f.events.flat().some(e => e.type === 'cooldown' && e.group === interval && e.seconds === 1));
  const six = createBattle({ character: 1508, sequence: 6 });
  const s = six.run([lock, liberation]);
  assert.ok(s.ok);
  const ult = s.events.flat().find(e => e.type === 'hit' && e.action === '即刻·归无');
  assert.ok(ult?.type === 'hit' && ult.modifiers.some(m => m.stat === 'independentMultiplier' && m.value === 1.4));
  assert.ok(ult?.type === 'hit' && ult.modifiers.some(m => m.stat === 'liberationBonus' && m.value === 1));
  assert.ok(ult?.type === 'hit' && ult.modifiers.some(m => m.stat === 'damageBonus' && m.value === 0.5));
});

test('延奏上限与实际异常施加者的线、视界传递以及声骸八次追加归属', () => {
  const t = createTeam([{ character: 1508 }, { character: 1407 }, { character: 1503 }]);
  assert.ok(t.act(skill).ok);
  assert.ok(t.act(basic).ok);
  assert.ok(t.act(execute('共鸣回响·鸣式·利维亚坦')).ok);
  assert.ok(t.swap(1407, 'intro').ok);
  assert.ok(t.observe(1407).states.includes('虚湮之线'));
  assert.equal(t.observe(1407).statusLimits?.虚湮效应, 6);
  assert.equal(t.observe(1407).statusLimits?.电磁爆发, 13);
  assert.equal(t.observe(1508).targetStacks?.虚湮效应.source, 1508);
  for (let i = 0; i < 7; i++) {
    assert.ok(t.ready(1508, '坍缩核心').ok);
    assert.ok(t.act(basic).ok);
  }
  const extra = t.trace.flatMap(step =>
    step.events.filter(e => e.type === 'echoHit' && e.action === '坍缩核心').map(e => ({ step, e })),
  );
  assert.equal(extra.length, 8);
  assert.ok(
    extra.every(({ step, e }) => step.character === 1508 && e.type === 'echoHit' && e.rateSource === 'description'),
  );
  assert.ok(!t.observe(1508).states.includes('坍缩核心'));
  assert.ok(t.act({ type: 'defeat' }).ok);
  assert.ok(t.observe(1508).states.includes('解弦视界'));
  assert.ok(t.act(basic).ok);
  assert.ok(t.observe(1508).debuffs.includes('虚无绞痕'));
  assert.ok(t.expire(1508, '拖曳终焉之弦').ok);
  // The party window expired independently of the target-side cap refreshed by the new hit.
  assert.equal(t.observe(1508).statusLimits?.电磁爆发, 13);
  assert.ok(t.expire(1508, '拖曳终焉之弦·上限').ok);
  assert.equal(t.observe(1508).statusLimits?.电磁爆发, undefined);
  assert.equal(t.act(lock).ok, false);
});

test('公开工具默认43311逐槽、首位去重、伤害与选招拒绝，估测及固定伤害可查', async () => {
  const tool = combatTool(toolText('zh'));
  const initial = await tool.execute({ character: 1508 });
  assert.equal(initial.build?.source, 'template');
  const build = prepareTemplate(1508);
  assert.ok(build);
  assert.deepEqual(build.panel.sets, { 6: 2, 23: 3 });
  assert.equal(build.panel.stats.攻击, 2010);
  assert.equal(build.panel.stats.暴击, 89.5);
  assert.equal(build.panel.stats.暴击伤害, 275);
  assert.equal(build.panel.stats.湮灭伤害加成, 70);
  assert.equal(build.panel.stats.共鸣解放伤害加成, 17.2);
  assert.deepEqual(build.panel.leadBonuses, [
    { stat: '湮灭伤害加成', value: 12 },
    { stat: '共鸣解放伤害加成', value: 12 },
  ]);
  assert.equal(build.panel.contributions.filter(c => c.source.startsWith('echo:')).length, 24);
  assert.ok(initial.catalog?.some(e => e.action === '熄火·残响衰减'));
  const r = await tool.execute({
    character: 1508,
    resources: { [gauge]: 60 },
    steps: [lock, liberation, skill, heavy, heavy, basic],
  });
  assert.equal(r.ok, true);
  assert.ok(Math.abs((r.damage?.totalExpected ?? 0) - 214966.30430549275) < 1e-6);
  const finisher = r.damage?.hits.find(h => h.event.action === '锯环·终结');
  assert.equal(finisher?.input.defenseIgnore, 0.18);
  assert.equal(
    finisher?.event.modifiers.filter(m => m.source === '共鸣回响·鸣式·利维亚坦' && m.stat === 'havocBonus').length,
    1,
  );
  assert.ok(r.estimates.some(e => e.trigger === 'hitCost'));
  const rejected = await tool.execute({ character: 1508, steps: [execute('齿轨轮回')] });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.failure?.reason.type, 'insufficient_resource');
  assert.equal(rejected.state.resources[gauge].value, 0);
  const fixed = await tool.execute({ character: 1508, sequence: 1, steps: [lock] });
  assert.ok(fixed.trace[0].hits?.some(e => e.type === 'hit' && 'fixedDamage' in e && e.assumedFullDamage));
  for (let rank = 1; rank <= 5; rank++) {
    const e = 昙切(rank).effects?.[0];
    assert.equal(e?.value, [0.08, 0.1, 0.12, 0.14, 0.16][rank - 1]);
    assert.equal(e?.atMaxStatusBuff?.value, [0.08, 0.1, 0.12, 0.14, 0.16][rank - 1] * 3);
  }
  assert.equal(命理崩毁之弦(2), undefined);
  assert.equal(命理崩毁之弦(3)?.pieces, 3);
  assert.equal(共鸣回响鸣式利维亚坦(1).multiplier, 0.728);
});

test('昙切与命理套由实际施加触发，满层奖励独立到期且交给施加者', () => {
  const t = createTeam([{ character: 1508 }, { character: 1407 }, { character: 1503 }]);
  assert.ok(t.act(lock).ok);
  const opening = t.act(basic);
  assert.ok(opening.ok);
  const hits = opening.events.filter(e => e.type === 'hit');
  assert.ok(!hits[0].modifiers.some(m => m.source === '命理崩毁之弦'));
  assert.ok(hits[1].modifiers.some(m => m.source === '命理崩毁之弦' && m.stat === 'attackPercent'));
  for (let i = 0; i < 2; i++) {
    assert.ok(t.ready(1508, interval).ok);
    assert.ok(t.act(basic).ok);
  }
  const own = t.observe(1508);
  assert.ok(own.buffs.some(b => b.source === '昙切·全属性' && b.value === 0.24));
  assert.ok(t.swap(1407, 'intro').ok);
  assert.ok(t.observe(1407).buffs.some(b => b.source === '昙切·全属性' && b.value === 0.24));
  assert.ok(t.expire(1508, '昙切·共鸣解放').ok);
  assert.ok(t.observe(1407).buffs.some(b => b.source === '昙切·全属性'));
  assert.ok(t.expire(1407, '昙切·全属性').ok);
  assert.ok(!t.observe(1407).buffs.some(b => b.source === '昙切·全属性'));
  assert.ok(t.expire(1508, '命理崩毁之弦').ok);
  assert.ok(!t.observe(1508).buffs.some(b => b.source === '命理崩毁之弦'));
});

test('二链队友的虚湮之线只给实际异常来源，离场仍可续线而标记须在场锁定', () => {
  const t = createTeam([{ character: 1508, sequence: 2, passives }, { character: 1407 }, { character: 1503 }]);
  assert.ok(t.act(skill).ok);
  assert.ok(t.swap(1407, 'intro').ok);
  assert.ok(t.observe(1407).buffs.some(b => b.source === '虚湮之线' && b.stat === 'damageBonus' && b.value === 0.5));
  assert.ok(!t.observe(1503).buffs.some(b => b.source === '虚湮之线'));
  const hit = t.act(basic);
  assert.ok(hit.ok);
  assert.ok(
    hit.events.some(
      e => e.type === 'hit' && e.modifiers.some(m => m.source === '虚湮之线' && m.stat === 'defenseIgnore'),
    ),
  );
  assert.ok(t.expire(1407, '虚湮之线').ok);
  const after = t.act(basic);
  assert.ok(after.ok);
  assert.ok(
    after.events.some(
      e => e.type === 'hit' && !e.modifiers.some(m => m.source === '虚湮之线' && m.stat === 'defenseIgnore'),
    ),
  );
  assert.equal(t.act(lock).ok, false);
});

test('终结起手交接后保留终结倍率和全队护盾，失败起手无副作用', () => {
  const t = createTeam([{ character: 1508, resources: { [gauge]: 100 } }, { character: 1407 }, { character: 1503 }]);
  assert.equal(t.act(execute('锯环·终结·起手')).ok, false);
  assert.ok(t.act(skill).ok);
  assert.ok(t.act(heavy).ok);
  assert.ok(t.act(heavy).ok);
  assert.ok(t.act(execute('锯环·终结·起手')).ok);
  assert.ok(t.swap(1407, 'intro').ok);
  const hits = t.trace.flatMap(step => step.events).filter(e => e.type === 'hit' && e.action === '锯环·终结');
  assert.equal(hits.length, 2);
  assert.ok(hits.every(e => e.type === 'hit' && e.source === 1508));
  assert.equal(t.observe(1508).resources[gauge].value, 0);
  assert.ok(!t.observe(1508).states.includes('电锯模式'));
});

test('齿轨轮回起手、长按部分击与电锯第三段长按起手按交接结算', () => {
  const t = createTeam([{ character: 1508, resources: { [gauge]: 100 } }, { character: 1407 }, { character: 1503 }]);
  assert.ok(t.act(execute('齿轨轮回·起手')).ok);
  assert.ok(t.swap(1407, 'normal').ok);
  assert.ok(t.observe(1508).states.includes('电锯模式'));
  assert.ok(t.swap(1508, 'normal').ok);
  assert.equal(t.observe(1508).inputs.basicAttack, '锯环·疾攻第二段');
  assert.ok(t.act(heavy).ok);
  assert.ok(t.act(execute('锯环·疾攻第三段·长按起手')).ok);
  assert.ok(t.swap(1407, 'normal').ok);
  assert.equal(t.observe(1508).resources[gauge].value, 0);
  assert.ok(t.swap(1508, 'normal').ok);
  assert.equal(t.observe(1508).inputs.basicAttack, '锯环·终结');
  const b = createBattle({ character: 1508, sequence: 0, resources: { [gauge]: 100 } });
  const startup = b.run([execute('齿轨轮回·长按5击后松手')]);
  assert.ok(startup.ok);
  assert.equal(startup.events[0].filter(e => e.type === 'hit').length, 13);
  assert.equal(b.observe().inputs.basicAttack, '锯环·疾攻第一段');
  const release = b.run([execute('锯环·疾攻第二段·长按10击后松手')]);
  assert.ok(release.ok);
  assert.equal(release.events[0].filter(e => e.type === 'hit').length, 13);
  assert.ok(Math.abs(b.observe().resources[gauge].value - 69) < 1e-8);
});

test('显式击飞使掠行可用、落地清除，普通受击不重试碎响且每次腾空仅一次', async () => {
  const knockup = { type: 'damageTaken', reaction: 'knockup' } as const;
  const interrupted = { type: 'damageTaken', reaction: 'interrupted' } as const;
  const dodge = { type: 'input', input: 'dodge' } as const;
  const land = { type: 'input', input: 'land' } as const;
  const b = createBattle({ character: 1508, sequence: 0, hp: { current: 100, max: 100 } });
  assert.ok(b.run([basic, knockup]).ok);
  assert.equal(b.observe().inputs.dodge, '命弦·掠行');
  assert.ok(b.run([dodge]).ok);
  assert.equal(b.observe().resources.命弦·本流.value, 50);
  assert.equal(b.observe().inputs.heavyAttack, '空中攻击');
  assert.ok(b.run([land]).ok);
  assert.equal(b.observe().inputs.dodge, '闪避');
  assert.equal(b.run([execute('命弦·掠行')]).ok, false);
  assert.ok(b.run([heavy, heavy]).ok);
  assert.ok(b.observe().states.includes('碎响切面已用'));
  assert.ok(b.run([{ type: 'damageTaken', remainingHp: 80 }]).ok);
  assert.equal(b.observe().inputs.heavyAttack, '垂落终焉');
  assert.ok(b.run([interrupted]).ok);
  assert.equal(b.observe().inputs.heavyAttack, '重击·碎响切面');
  assert.ok(b.run([heavy]).ok);
  assert.equal(b.run([interrupted]).ok, false);
  assert.equal(b.observe().inputs.heavyAttack, '垂落终焉');
  assert.ok(b.run([land, heavy, heavy, knockup]).ok);
  assert.equal(b.observe().inputs.heavyAttack, '重击·碎响切面');
  const tool = combatTool(toolText('zh'));
  const result = await tool.execute({ character: 1508, steps: [basic, knockup, dodge, land] });
  assert.ok(result.ok);
  assert.equal(result.state.resources.命弦·本流.value, 50);
  assert.ok(result.assumptions.some(a => a.type === 'damageTaken' && a.reaction === 'knockup'));
  const low = await tool.execute({
    character: 1508,
    resources: { 命弦·本流: 10 },
    steps: [basic, knockup, execute('命弦·掠行')],
  });
  assert.equal(low.ok, false);
  assert.equal(low.failure?.reason.type, 'insufficient_resource');
  assert.equal(low.state.resources.命弦·本流.value, 10);
});
