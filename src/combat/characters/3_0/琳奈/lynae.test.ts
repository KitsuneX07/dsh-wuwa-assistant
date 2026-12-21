import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, prepareTemplate } from '../../../index.ts';
import { templateCharacter } from '../../../builds/templates.ts';
import type { Command } from '../../../engine/model.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { 溢彩荧辉 } from '../../../weapons/佩枪/溢彩荧辉/index.ts';
import { 逆光跃彩之约 } from '../../../sonatas/逆光跃彩之约/index.ts';
import { 海维夏 } from '../../../echoes/海维夏/index.ts';

const input = (input: Extract<Command, { type: 'input' }>['input']): Command => ({ type: 'input', input });
const execute = (action: string): Command => ({ type: 'execute', action });
const tick = (state: string): Command => ({ type: 'periodicTick', state });
const expire = (state: string): Command => ({ type: 'stateExpired', state });
const basic = input('basicAttack'),
  heavy = input('heavyAttack'),
  skill = input('resonanceSkill'),
  jump = input('jump'),
  intro = input('intro');
const full = { type: 'tuneProgress', amount: 100 } as const;
const tune = { type: 'tuneBreak' } as const;

test('取样逐段回路、变奏启动、灵感碰撞的八次转换及提前松手', () => {
  const b = createBattle({ character: 1509, active: false });
  assert.ok(b.run([intro, skill]).ok);
  assert.equal(b.observe().resources.溢彩.value, 120);
  const r = b.run([heavy, jump, jump, jump, basic]);
  assert.ok(r.ok);
  assert.deepEqual(
    r.events.map(e => e.filter(e => e.type === 'hit').length),
    [2, 3, 6, 8, 1],
  );
  assert.equal(b.observe().resources.本色.value, 0);
  assert.ok(b.observe().states.includes('绮彩巡游'));
  assert.equal(b.observe().inputs.basicAttack, '绮彩巡游·普攻第2段');
  for (const [count, damageId] of [
    [0, 15090230010],
    [3, 15090230010],
    [4, 15090230011],
    [7, 15090230011],
    [8, 15090230012],
  ]) {
    const x = createBattle({ character: 1509, resources: { 溢彩: 120 } });
    const action = count === 8 ? heavy : execute(`普攻·灵感碰撞·${count < 4 ? 1 : 2}级·转换${count}次松手`);
    const r = x.run([action]);
    assert.ok(r.ok);
    assert.deepEqual(
      r.events[0].filter(e => e.type === 'hit').map(e => e.damageId),
      [damageId, damageId],
    );
    assert.equal(x.observe().resources.流光.value, count * 15);
    assert.equal(x.observe().resources.溢彩.value, 0);
  }
  const cold = createBattle({ character: 1509, resources: { 溢彩: 100 } });
  const before = cold.observe();
  assert.equal(cold.run([execute('普攻·灵感碰撞·3级')]).ok, false);
  assert.deepEqual(cold.observe(), before);
  assert.ok(cold.run([skill, heavy]).ok);
});

test('流光按显式周期增长、衰减，三次折跃、落地、空中重击与冷却分流', () => {
  const b = createBattle({ character: 1509, resources: { 溢彩: 120 } });
  assert.ok(b.run([execute('普攻·灵感碰撞·1级·转换2次松手')]).ok);
  assert.equal(b.run([execute('普攻·幻光折跃·第1段')]).ok, false);
  assert.ok(b.run([execute('开始轮滑'), tick('流光回复'), execute('停止轮滑')]).ok);
  assert.equal(b.observe().resources.流光.value, 54);
  assert.ok(b.run([jump, heavy]).ok);
  assert.equal(b.run([heavy]).ok, false);
  assert.ok(b.run([input('land'), basic]).ok);
  assert.ok(b.run([tick('流光回复')]).ok);
  assert.ok(b.run([expire('流光回复窗口'), tick('流光衰减')]).ok);
  assert.equal(b.run([tick('流光回复')]).ok, false);
  const second = createBattle({
    character: 1509,
    states: ['绮彩巡游'],
    resources: { 流光: 120 },
    cooldowns: ['普攻·视觉冲击'],
  });
  const rejected = second.run([execute('普攻·视觉冲击')]);
  assert.equal(rejected.ok, false);
  assert.ok(second.run([jump, jump, jump, skill]).ok);
  assert.equal(second.observe().tuneBoost, 10);
  assert.ok(!second.observe().states.includes('颜料'));
});

test('视觉冲击、虹彩飞溅、颜料保留模态和武器施放去重，队友处决响应', () => {
  const t = createTeam([
    { character: 1509, states: ['绮彩巡游'], resources: { 流光: 120 } },
    { character: 1204 },
    { character: 1503 },
  ]);
  const first = t.act(jump);
  assert.ok(first.ok);
  assert.equal(t.observe(1509).buffs.find(b => b.source === '溢彩荧辉·全队')?.stacks, 1);
  assert.ok(t.act(jump).ok && t.act(jump).ok && t.act(basic).ok);
  assert.equal(t.observe(1509).buffs.find(b => b.source === '溢彩荧辉·全队')?.stacks, 3);
  assert.equal(t.observe(1204).tuneBoost, 40);
  assert.equal(t.act(execute('切换共鸣模态·集谐')).ok, false);
  assert.equal(t.observe(1509).resonanceMode, '震谐');
  assert.ok(t.swap(1204, 'normal').ok);
  assert.ok(t.act({ type: 'tuneProgress', amount: 80 }).ok);
  assert.equal(t.act(tune).ok, false);
  assert.ok(t.act({ type: 'tuneProgress', amount: 20 }).ok);
  assert.ok(t.act(tune).ok);
  const response = t.trace.flatMap(s => s.events).find(e => e.type === 'tuneRuptureDamage');
  assert.ok(response && response.damageId === 1509056001);
  assert.ok(t.tick(1509, '颜料').ok);
  assert.ok(t.observe(1204).debuffs.includes('震谐·偏移'));
  assert.ok(t.tick(1509, '颜料').ok);
  assert.equal(t.tick(1509, '颜料').ok, false);
  assert.ok(t.expire(1509, '颜料').ok);
  assert.equal(t.observe(1509).resonanceMode, '震谐');
  assert.equal(t.tick(1509, '颜料').ok, false);
  const strain = createBattle({
    character: 1509,
    resonanceMode: '集谐',
    states: ['绮彩巡游'],
    resources: { 流光: 120 },
  });
  assert.ok(strain.run([jump, full, tune, basic]).ok);
  assert.equal(strain.observe().tuning?.strainStacks, 1);
});

test('地面连射按轴松手、三链预调色和六链空重刷新及倍率变体', () => {
  const b = createBattle({ character: 1509, sequence: 6, states: ['绮彩巡游'], resources: { 流光: 360 } });
  assert.ok(b.run([tick('流光衰减'), tick('预调色增加'), skill]).ok);
  assert.equal(b.observe().resources.预调色.value, 0);
  assert.ok(b.run([{ type: 'execute', action: '绮彩巡游·地面重击', holdHits: 3 }, execute('绮彩巡游·跃动集束')]).ok);
  assert.equal(b.observe().resources.心之彩.value, 1);
  const first = b.run([jump, heavy]);
  assert.ok(first.ok);
  assert.equal(first.events[0].filter(e => e.type === 'hit')[0].damageId, 15090240011);
  assert.equal(b.run([heavy]).ok, false);
  assert.ok(b.run([jump, heavy]).ok);
  assert.equal(b.observe().resources.心之彩.value, 3);
  assert.ok(b.run([tick('流光回复'), tick('流光回复'), jump]).ok);
  const finish = b.run([basic]);
  assert.ok(finish.ok);
  const hit = finish.events[0].find(e => e.type === 'hit');
  assert.equal(hit?.damageId, 15090270021);
  assert.equal(hit?.modifiers.find(m => m.source === '以「我」为名的真彩')?.value, 1.9);
  assert.equal(b.observe().resources.心之彩.value, 0);
  const ult = b.run([input('liberation'), basic]);
  assert.ok(ult.ok);
  assert.equal(ult.events[0].filter(e => e.type === 'hit')[0].damageId, 15090050011);
  assert.equal(ult.events[1].filter(e => e.type === 'hit').length, 22);
});

test('延奏的全伤害与解放加深、逆光按受益者增幅、海维夏窗口、切换失效', () => {
  const t = createTeam([
    { character: 1509, states: ['绮彩巡游'], resources: { 流光: 120 } },
    { character: 1204 },
    { character: 1503 },
  ]);
  assert.ok(t.act(jump).ok && t.act(jump).ok && t.act(jump).ok && t.act(basic).ok);
  assert.ok(t.act(input('liberation')).ok);
  const echo = t.act(execute('海维夏'));
  assert.ok(echo.ok);
  assert.equal(echo.events.filter(e => e.type === 'echoHit').length, 10);
  assert.ok(t.swap(1204, 'intro').ok);
  assert.ok(!t.observe(1509).states.includes('绮彩巡游'));
  const r = t.act(input('liberation'));
  assert.ok(r.ok);
  const hit = r.events.find(e => e.type === 'hit');
  // Mortefi's Liberation itself has no direct damage; his subsequent hit receives general transfer and attack.
  const next = t.act(basic);
  assert.ok(next.ok);
  const m = next.events.find(e => e.type === 'hit')?.modifiers;
  assert.equal(m?.find(x => x.source === '有空一起兜风！')?.value, 0.15);
  assert.equal(m?.find(x => x.source === '逆光跃彩之约')?.value, 0.27);
  assert.equal(m?.find(x => x.source === '海维夏')?.value, 0.1);
  assert.equal(hit?.modifiers.find(x => x.source === '有空一起兜风！·解放')?.value, hit ? 0.25 : undefined);
  assert.ok(t.swap(1503, 'normal').ok);
  assert.ok(t.swap(1204, 'normal').ok);
  const after = t.act(basic);
  assert.ok(after.ok);
  assert.ok(!after.events.find(e => e.type === 'hit')?.modifiers.some(x => x.source === '逆光跃彩之约'));
  const s = createTeam([
    { character: 1509, sequence: 6, states: ['绮彩巡游'], resources: { 流光: 360 } },
    { character: 1204 },
    { character: 1503 },
  ]);
  assert.ok(s.swap(1204, 'intro').ok);
  assert.ok(s.observe(1509).states.includes('绮彩巡游'));
  assert.ok(s.swap(1509, 'intro').ok);
  assert.equal(s.observe(1509).resources.流光.value, 360);
});

test('一链非战斗蓄满、后台蓄力交接及六链变奏固定120、三链阈值仍为120', () => {
  const b = createBattle({ character: 1509, sequence: 1, passives: ['永不褪色！'], states: ['非战斗状态'] });
  assert.ok(b.run([tick('溢彩·非战斗回复'), heavy]).ok);
  assert.ok(b.run([execute('进入战斗'), jump, jump, jump, basic]).ok);
  assert.equal(b.observe().resources.颜料剩余次数.value, 5);
  const a = createTeam([{ character: 1509, resources: { 溢彩: 120 } }, { character: 1204 }, { character: 1503 }]);
  assert.ok(a.act(execute('普攻·灵感碰撞·蓄力起手')).ok);
  assert.ok(a.swap(1204, 'normal').ok);
  assert.ok(a.observe(1509).states.includes('绮彩巡游'));
  assert.ok(a.trace.flatMap(x => x.events).some(e => e.type === 'hit' && e.damageId === 15090230012));
  const s = createBattle({ character: 1509, sequence: 6, active: false, states: ['绮彩巡游'], resources: { 流光: 0 } });
  assert.ok(s.run([intro, tick('预调色增加')]).ok);
  assert.equal(s.observe().resources.流光.value, 120);
  assert.equal(s.observe().resources.预调色.value, 1);
  assert.ok(s.run([jump]).ok);
  assert.equal(s.observe().resources.流光.value, 0);
  assert.equal(s.run([tick('预调色增加')]).ok, false);
  assert.ok(s.run([tick('预调色衰减')]).ok);
});

test('二链全伤害双重交接与解放伤害限定', () => {
  const t = createTeam([{ character: 1509, sequence: 2 }, { character: 1304 }, { character: 1503 }]);
  const first = t.act(basic);
  assert.ok(first.ok);
  assert.equal(
    first.events.find(e => e.type === 'hit')?.modifiers.find(m => m.source === '驶向光彩交绘的彼方')?.value,
    0.25,
  );
  assert.ok(t.swap(1304, 'intro').ok);
  const r = t.act(input('liberation'));
  assert.ok(r.ok);
  const m = r.events.find(e => e.type === 'hit')?.modifiers;
  assert.equal(m?.find(x => x.source === '有空一起兜风！')?.value, 0.15);
  assert.equal(m?.find(x => x.source === '有空一起兜风！·解放')?.value, 0.25);
  assert.equal(m?.find(x => x.source === '驶向光彩交绘的彼方')?.value, 0.25);
});

test('专武触发前后、满层刷新、自然到期和攻击链数系数', () => {
  const b = createBattle({ character: 1509, states: ['绮彩巡游'], resources: { 流光: 120 } });
  const r = b.run([jump]);
  assert.ok(r.ok);
  const hits = r.events[0].filter(e => e.type === 'hit');
  assert.equal(
    hits[0].modifiers.some(m => m.source === '溢彩荧辉·全队'),
    false,
  );
  assert.equal(hits[1].modifiers.find(m => m.source === '溢彩荧辉·全队')?.value, 0.08);
  assert.equal(hits[1].modifiers.find(m => m.source === '溢彩荧辉' && m.stat === 'basicBonus')?.value, 0.36);
  assert.ok(b.run([jump, jump, basic]).ok);
  assert.equal(b.observe().buffs.find(x => x.source === '溢彩荧辉·全队')?.value, 0.24);
  assert.ok(b.run([expire('溢彩荧辉·全队'), expire('溢彩荧辉')]).ok);
  const x = b.run([basic]);
  assert.ok(x.ok);
  const h = x.events[0].find(e => e.type === 'hit');
  assert.ok(!h?.modifiers.some(m => m.source.startsWith('溢彩荧辉')));
  const s = createBattle({ character: 1509, sequence: 4, states: ['绮彩巡游'], resources: { 流光: 120, 预调色: 8 } });
  const skillResult = s.run([skill]);
  assert.ok(skillResult.ok);
  const m = skillResult.events[0].find(e => e.type === 'hit')?.modifiers;
  assert.equal(m?.find(x => x.source === '灰影随风呼啸而去')?.value, 0.2);
  assert.equal(m?.find(x => x.source === '为一瞬的绚烂')?.value, 4.4);
  assert.equal(s.observe().resources.预调色.value, 0);
});

test('公开工具默认模板、各槽位与逐击伤害回放及拒绝', async () => {
  const tool = combatTool(toolText('zh'));
  const initial = await tool.execute({ character: 1509 });
  assert.equal(initial.build?.source, 'template');
  const b = prepareTemplate(1509);
  assert.ok(b);
  assert.deepEqual(b.panel.sets, { 24: 5 });
  assert.equal(b.panel.stats.攻击, 2054);
  assert.equal(b.panel.stats.暴击, 77.8);
  assert.equal(b.panel.stats.暴击伤害, 275);
  assert.equal(b.panel.stats.衍射伤害加成, 70);
  assert.equal(b.panel.stats.普攻伤害加成, 17.2);
  assert.equal(b.panel.leadBonuses.length, 0);
  assert.deepEqual(
    templateCharacter(1509)?.echoes.items.map(e => e.cost),
    [4, 3, 3, 1, 1],
  );
  const contributions = (slot: number) =>
    b.panel.contributions.filter(c => c.source === `echo:${slot}`).map(c => [c.stat, c.value, c.unit]);
  assert.deepEqual(contributions(1), [
    ['暴击伤害', 44, 'percent'],
    ['攻击', 150, 'flat'],
    ['暴击', 8.1, 'percent'],
    ['暴击伤害', 16.2, 'percent'],
  ]);
  for (const slot of [2, 3])
    assert.deepEqual(contributions(slot), [
      ['衍射伤害加成', 30, 'percent'],
      ['攻击', 100, 'flat'],
      ['暴击', 8.1, 'percent'],
      ['暴击伤害', 16.2, 'percent'],
      ['普攻伤害加成', 8.6, 'percent'],
    ]);
  for (const slot of [4, 5])
    assert.deepEqual(contributions(slot), [
      ['攻击', 18, 'percent'],
      ['生命', 2280, 'flat'],
      ['暴击', 8.1, 'percent'],
      ['暴击伤害', 16.2, 'percent'],
      ['攻击', 8.6, 'percent'],
    ]);
  assert.deepEqual(
    b.panel.contributions.filter(c => c.source === 'weapon_passive'),
    [{ source: 'weapon_passive', stat: '攻击', value: 12, unit: 'percent' }],
  );
  assert.deepEqual(b.panel.excluded, []);
  const r = await tool.execute({
    character: 1509,
    active: false,
    steps: [intro, skill, heavy, jump, jump, jump, basic, input('liberation'), basic],
  });
  assert.ok(r.ok);
  assert.ok(Math.abs((r.damage?.totalExpected ?? 0) - 196200.75039687107) < 1e-6);
  assert.ok(initial.catalog?.some(e => e.action === '琳奈式创想' && e.trigger === 'hit'));
  assert.ok(r.estimates.some(e => e.action === '琳奈式创想'));
  const strainReplay = await tool.execute({
    character: 1509,
    resonanceMode: '集谐',
    active: false,
    steps: [intro, skill, heavy, jump, jump, jump, basic, full, tune, tick('颜料'), input('liberation'), basic],
  });
  assert.ok(strainReplay.ok);
  assert.equal(strainReplay.state.resonanceMode, '集谐');
  assert.equal(strainReplay.state.tuning?.strainStacks, 1);
  assert.ok(strainReplay.state.debuffs.includes('集谐·偏移'));
  assert.equal(
    strainReplay.damage?.additional?.some(e => e.event.type === 'tuneRuptureDamage'),
    false,
  );
  const modeRejected = await tool.execute({
    character: 1509,
    resonanceMode: '集谐',
    steps: [execute('切换共鸣模态·震谐')],
  });
  assert.equal(modeRejected.ok, false);
  assert.equal(modeRejected.state.resonanceMode, '集谐');
  assert.throws(() =>
    createTeam([
      { character: 1509, resonanceMode: '震谐' },
      { character: 1509, resonanceMode: '集谐' },
      { character: 1503 },
    ]),
  );
  const tuned = await tool.execute({
    character: 1509,
    resonanceMode: '震谐',
    active: false,
    steps: [intro, skill, heavy, jump, jump, jump, basic, full, tune, tick('颜料'), input('liberation'), basic],
  });
  assert.ok(tuned.ok);
  assert.equal(tuned.state.resonanceMode, '震谐');
  assert.ok(tuned.state.debuffs.includes('震谐·偏移'));
  const rupture = tuned.damage?.additional?.find(e => e.event.type === 'tuneRuptureDamage');
  assert.ok(rupture && rupture.expected > 0);
  const notFull = await tool.execute({
    character: 1509,
    states: ['绮彩巡游'],
    resources: { 流光: 120 },
    steps: [jump, { type: 'tuneProgress', amount: 50 }, tune],
  });
  assert.equal(notFull.ok, false);
  assert.equal(notFull.state.tuning?.progress, 50);
  const rejection = await tool.execute({ character: 1509, steps: [execute('普攻·灵感碰撞·3级')] });
  assert.equal(rejection.ok, false);
  assert.equal(rejection.failure?.reason.type, 'insufficient_resource');
  assert.equal(rejection.state.resources.溢彩.value, 0);
  for (let rank = 1; rank <= 5; rank++) {
    const weapon = 溢彩荧辉(rank);
    assert.equal(weapon.effects[0].value, [0.36, 0.45, 0.54, 0.63, 0.72][rank - 1]);
    assert.equal(weapon.effects[1].onTriggerBuffs?.[0].value, [0.08, 0.1, 0.12, 0.14, 0.16][rank - 1]);
  }
  assert.equal(逆光跃彩之约(4), undefined);
  assert.equal(海维夏(5).additionalHits.length, 9);
});
