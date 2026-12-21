import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { templateCharacter } from '../../../builds/templates.ts';
import { prepareCombatant } from '../../../builds/combatant.ts';
import { createBattle, createTeam, prepareTemplate, 碎骨, 共鸣回响梦魇亚当重锤 } from '../../../index.ts';
import type { BattleEvent, Command, Input } from '../../../engine/model.ts';

const input = (input: Input): Command => ({ type: 'input', input });
const execute = (action: string): Command => ({ type: 'execute', action });
const expire = (state: string): Command => ({ type: 'stateExpired', state });
const tick = (state: string): Command => ({ type: 'periodicTick', state });
const ready = (group: string): Command => ({ type: 'cooldownReady', group });
const basic = input('basicAttack');
const heavy = input('heavyAttack');
const skill = input('resonanceSkill');
const ult = input('liberation');
const dodge = input('dodge');
const tune = { type: 'tuneBreak' } as const;
const shell = { character: 1308, sequence: 0, passives: ['该你了！', '有破绽！'], level: 90 };
const lucy = { character: 1511, sequence: 0, passives: ['幽灵义体', '进程破解'], level: 90 };
const hits = (events: BattleEvent[]) => events.filter(e => e.type === 'hit');
const ids = (events: BattleEvent[]) => hits(events).map(e => e.damageId);
const cast = (events: BattleEvent[]) => events.filter(e => e.type === 'cast').map(e => e.action);
function run(b: ReturnType<typeof createBattle>, steps: Command[]) {
  const result = b.run(steps);
  assert.ok(result.ok, JSON.stringify(result));
  return result.events;
}
function refuse(b: ReturnType<typeof createBattle>, command: Command) {
  const before = b.observe();
  assert.equal(b.run([command]).ok, false);
  assert.deepEqual(b.observe(), before);
}

test('猎手与铁胆是战斗内模式，技能与变奏换枪，铁胆战术闪避保存普攻衔接', () => {
  assert.throws(() => createBattle({ ...shell, resonanceMode: '铁胆' }), /resonance_mode/);
  const b = createBattle(shell);
  assert.equal(b.observe().inputs.basicAttack, '普攻·猎手第1段');
  const [a1, a2, a3] = run(b, [basic, basic, basic]);
  assert.equal(hits(a1).length, 2);
  assert.equal(hits(a2).length, 5);
  assert.equal(hits(a3).length, 1);
  assert.equal(b.observe().resources.狂热.confidence, 'estimated');
  const [switching] = run(b, [skill]);
  assert.equal(ids(switching).length, 8);
  assert.ok(b.observe().states.includes('铁胆'));
  assert.ok(b.observe().states.includes('小孩子才做选择！'));
  assert.equal(b.observe().inputs.basicAttack, '普攻·铁胆第2段');
  run(b, [basic, dodge, basic]);
  assert.equal(b.observe().inputs.basicAttack, '普攻·铁胆第1段');
  refuse(b, skill);
  run(b, [ready('战术性调整'), skill]);
  assert.ok(!b.observe().states.includes('铁胆'));
  assert.equal(b.observe().inputs.basicAttack, '空中突袭！·猎手');
  run(b, [heavy]);
  assert.ok(!b.observe().states.includes('丽贝卡空中'));
  assert.ok(b.observe().states.includes('重击·猎手·免耐力待用'));
  const t = createTeam([{ ...shell, resources: { 手感火热: 0 } }, lucy, { character: 1503 }]);
  assert.ok(t.swap(1503, 'normal').ok);
  assert.ok(t.swap(1308, 'intro').ok);
  assert.ok(t.observe(1308).states.includes('铁胆'));
  assert.equal(t.observe(1308).resources.狂热.value, 0);
  assert.ok(t.swap(1503, 'normal').ok);
  const intro = t.swap(1308, 'intro');
  assert.ok(intro.ok);
  assert.equal(hits(intro.events).length, 6);
  assert.ok(!t.observe(1308).states.includes('铁胆'));
});

test('持枪重击、松手、满狂热强化、闪避和耐力分支', () => {
  const b = createBattle({ ...shell, resources: { 狂热: 110, 手感火热: 0 }, stamina: 100 });
  refuse(b, execute('重击·吃枪子吧！·猎手'));
  const [first] = run(b, [heavy]);
  assert.equal(ids(first).length, 2);
  assert.equal(b.observe().stamina, 80);
  const [release] = run(b, [execute('重击·吃枪子吧！·猎手')]);
  assert.deepEqual(ids(release), [1308114001, 1308114002]);
  assert.equal(b.observe().resources.狂热.value, 120);
  const [enhanced] = run(b, [heavy]);
  assert.equal(ids(enhanced).length, 5);
  assert.equal(b.observe().resources.狂热.value, 0);
  assert.equal(b.observe().resources.手感火热.value, 40);
  assert.ok(b.observe().debuffs.includes('骇破·偏移'));
  assert.equal(b.observe().resources.狂热.confidence, 'confirmed');
  const held = createBattle({ ...shell, resources: { 狂热: 116, 手感火热: 0 } });
  run(held, [heavy]);
  refuse(held, execute('重击·吃枪子吧！·猎手'));
  run(held, [heavy]);
  assert.equal(held.observe().resources.狂热.value, 120);
  run(held, [execute('重击·哒哒哒！·猎手')]);
  assert.equal(held.observe().resources.狂热.value, 0);
  const tact = createBattle({ ...shell, stamina: 100 });
  run(tact, [basic, execute('战术闪避·猎手·成功')]);
  assert.equal(tact.observe().stamina, 80);
  assert.equal(tact.observe().inputs.heavyAttack, '重击·猎手·免耐力');
  run(tact, [heavy, heavy]);
  assert.equal(tact.observe().stamina, 80);
  refuse(tact, tick('重击·猎手持续射击'));
  const air = createBattle({ ...shell, stamina: 100 });
  run(air, [input('jump'), basic]);
  assert.equal(air.observe().stamina, 70);
});

test('手感火热消耗与自然回复，三链变奏满手感，四链双枪属性增幅，六链额外伤害', () => {
  const b = createBattle({ ...shell, sequence: 6, resources: { 狂热: 120 } });
  run(b, [skill]);
  assert.equal(b.observe().resources.手感火热.value, 120);
  const [enhanced] = run(b, [heavy]);
  assert.ok(hits(enhanced).some(h => h.action === '也许……' && h.attackMultiplier === 9));
  const hit = hits(enhanced)[0];
  assert.ok(hit.modifiers.some(m => m.stat === 'critDamage' && m.value === 0.48));
  assert.ok(hit.modifiers.some(m => m.stat === 'defenseIgnore' && m.value === 0.24));
  assert.ok(hit.modifiers.some(m => m.stat === 'basicBonusIncrease' && m.value === 0.4));
  refuse(b, tick('手感火热'));
  run(b, Array<Command>(12).fill(tick('小孩子才做选择！')));
  assert.equal(b.observe().resources.手感火热.value, 0);
  assert.ok(!b.observe().states.includes('小孩子才做选择！'));
  run(b, [tick('手感火热')]);
  assert.equal(b.observe().resources.手感火热.value, 10);
  const t = createTeam([lucy, { ...shell, sequence: 3, resources: { 手感火热: 0 } }, { character: 1503 }]);
  assert.ok(t.swap(1308, 'intro').ok);
  assert.equal(t.observe(1308).resources.手感火热.value, 120);
  assert.equal(t.observe(1308).resources.狂热.value, 50);
  assert.ok(t.observe(1308).buffs.some(x => x.source === '哦，原来是你啊！' && x.stat === 'damageBonus'));
  assert.ok(t.swap(1511, 'normal').ok);
  assert.ok(t.act({ type: 'combatState', inCombat: false }).ok);
  assert.ok(t.expire(1308, '小孩子才做选择！').ok);
  assert.ok(t.tick(1308, '手感火热').ok);
  assert.equal(t.observe(1308).resources.手感火热.value, 20);
});

test('31型重机枪时停、分级逐发、封顶自动终结、主动与到期终结', () => {
  const b = createBattle(shell);
  run(b, [ult]);
  assert.ok(b.observe().states.includes('31型重机枪'));
  refuse(b, skill);
  refuse(b, tick('手感火热'));
  const [shot] = run(b, [basic]);
  assert.deepEqual(ids(shot), [13082010020]);
  assert.equal(b.observe().resources.过载.value, 2);
  run(b, [ult]);
  const [upgrade] = run(b, [basic]);
  assert.deepEqual(ids(upgrade), [13082020020]);
  assert.equal(b.observe().resources.过载.value, 6);
  run(b, [heavy]);
  refuse(b, ult);
  run(b, Array<Command>(13).fill(basic));
  assert.equal(b.observe().resources.过载.value, 84);
  const [last] = run(b, [basic]);
  assert.deepEqual(ids(last), [13082030020, 13083020010, 13083020020]);
  assert.deepEqual(cast(last), ['31型重机枪·二级射击', '共鸣解放·大烟花！']);
  assert.equal(b.observe().resources.过载.value, 0);
  assert.equal(b.observe().resources['31型重机枪·提速次数'].value, 0);
  assert.ok(!b.observe().states.includes('31型重机枪'));
  assert.ok(b.observe().debuffs.includes('骇破·偏移'));
  refuse(b, execute('共鸣解放·大烟花！'));
  for (const finisher of [execute('共鸣解放·大烟花！'), expire('31型重机枪')]) {
    const other = createBattle({ ...shell, sequence: 3 });
    run(other, [ult, basic]);
    const [land] = run(other, [finisher]);
    assert.deepEqual(ids(land), [13083020011, 13083020021]);
    assert.ok(!other.observe().states.includes('31型重机枪'));
  }
});

test('真实露西双向变奏、骇破处决、反制程序和网络后门，炮塔存在才强化', () => {
  const t = createTeam([lucy, shell, { character: 1503 }]);
  assert.ok(t.act(skill).ok);
  const entry = t.swap(1308, 'intro');
  assert.ok(entry.ok);
  assert.ok(t.observe(1511).states.includes('反制程序·已激活'));
  assert.ok(hits(entry.events).some(h => h.modifiers.some(m => m.source === '反制程序' && m.value === 0.2)));
  assert.ok(t.act(tune).ok);
  const hack = t.trace.flatMap(s => s.events).filter(e => e.type === 'tuneHackDamage');
  assert.equal(hack.filter(e => e.source === 1308).length, 1);
  assert.equal(hack.filter(e => e.source === 1511).length, 5);
  assert.ok(t.act({ type: 'defeat' }).ok);
  const boosted = t.act(basic);
  assert.ok(
    boosted.ok && hits(boosted.events).some(h => h.modifiers.some(m => m.source === '网络后门' && m.value === 0.1)),
  );
  assert.ok(t.swap(1511, 'intro').ok);
  assert.ok(!t.observe(1511).states.includes('反制程序'));
  assert.ok(t.observe(1308).states.includes('机枪塔·过载'));
  assert.ok(!t.observe(1308).states.includes('机枪塔'));
  assert.equal(t.observe(1308).resources.超限.value, 70);
  const turret = t.tick(1308, '机枪塔·过载');
  assert.ok(turret.ok);
  assert.ok(turret.events.some(e => e.type === 'outroHit' && e.attackMultiplier === 0.025 * 3.5 && e.source === 1308));
  assert.ok(t.swap(1308, 'normal').ok);
  assert.equal(t.observe(1308).resources.超限.value, 0);
  assert.ok(t.swap(1511, 'intro').ok);
  assert.equal(t.observe(1308).periodicDamage?.find(d => d.state === '机枪塔·过载')?.remaining, 20);
  assert.ok(t.expire(1308, '机枪塔·过载').ok);
  assert.equal(t.tick(1308, '机枪塔·过载').ok, false);
  const none = createTeam([shell, lucy, { character: 1503 }]);
  assert.ok(none.swap(1503, 'normal').ok);
  assert.ok(none.swap(1511, 'intro').ok);
  assert.ok(!none.observe(1308).states.includes('机枪塔·过载'));
});

test('非露西浪客羁绊逐0.2秒重击加深、炮塔逐跳和切出/到期清理', () => {
  const t = createTeam([shell, { character: 1102 }, lucy]);
  assert.ok(t.swap(1102, 'intro').ok);
  assert.equal(t.observe(1308).resources.超限.value, 0);
  const ticked = t.tick(1308, '机枪塔');
  assert.ok(ticked.ok && ticked.events.some(e => e.type === 'outroHit' && e.attackMultiplier === 0.025));
  assert.ok(t.tick(1308, '超限').ok);
  const normal = t.act(basic);
  assert.ok(normal.ok && hits(normal.events).every(h => h.modifiers.every(m => m.source !== '超限')));
  const charged = t.act(heavy);
  assert.ok(
    charged.ok && hits(charged.events).some(h => h.modifiers.some(m => m.source === '超限' && m.value === 0.005)),
  );
  for (let i = 1; i < 70; i++) assert.ok(t.tick(1308, '超限').ok);
  assert.equal(t.observe(1308).resources.超限.value, 70);
  assert.equal(t.tick(1308, '超限').ok, false);
  assert.equal(t.swap(1102, 'normal').ok, false);
  assert.equal(t.observe(1308).resources.超限.value, 70);
  assert.ok(t.swap(1511, 'normal').ok);
  assert.equal(t.observe(1308).resources.超限.value, 0);
  assert.ok(!t.observe(1308).states.includes('浪客羁绊'));
  assert.equal(t.tick(1308, '超限').ok, false);
  assert.ok(t.swap(1308, 'normal').ok);
  assert.ok(t.swap(1102, 'intro').ok);
  assert.ok(t.tick(1308, '超限').ok);
  assert.ok(t.expire(1308, '浪客羁绊').ok);
  assert.equal(t.observe(1308).resources.超限.value, 0);
});

test('默认配装、碎骨五档、重锤十六段与公开工具回放', async () => {
  const c = templateCharacter(1308);
  assert.ok(c?.weapon);
  for (let rank = 1; rank <= 5; rank++) {
    const p = prepareCombatant(
      { ...c, weapon: { ...c.weapon, resonanceLevel: rank } },
      { enemyLevel: 100, electroResistance: 0.1 },
    );
    assert.equal(p.panel.contributions.find(x => x.source === 'weapon_passive')?.value, 12 + 3 * (rank - 1));
    assert.equal(碎骨(rank).effects[0].value, [0.24, 0.3, 0.36, 0.42, 0.48][rank - 1]);
    assert.equal(碎骨(rank).effects[1].value, [0.12, 0.15, 0.18, 0.21, 0.24][rank - 1]);
  }
  assert.equal(共鸣回响梦魇亚当重锤(5, 1308).additionalHits?.length, 15);
  const template = prepareTemplate(1308);
  assert.ok(template);
  const tool = combatTool(toolText('zh'));
  const initial = await tool.execute({ character: 1308 });
  assert.equal(initial.build?.source, 'template');
  assert.deepEqual(initial.build?.panel.sets, { 3: 2, 9: 2, 32: 1 });
  assert.deepEqual(initial.build?.panel.leadBonuses, [{ stat: '暴击', value: 15 }]);
  assert.deepEqual(initial.build?.panel.excluded, []);
  const contributions = (slot: number) =>
    initial.build?.panel.contributions.filter(c => c.source === `echo:${slot}`).map(c => [c.stat, c.value]);
  assert.deepEqual(contributions(1), [
    ['暴击', 22],
    ['攻击', 150],
    ['暴击', 8.1],
    ['暴击伤害', 16.2],
  ]);
  for (const slot of [2, 3])
    assert.deepEqual(contributions(slot), [
      ['导电伤害加成', 30],
      ['攻击', 100],
      ['暴击', 8.1],
      ['暴击伤害', 16.2],
      ['普攻伤害加成', 8.6],
    ]);
  for (const slot of [4, 5])
    assert.deepEqual(contributions(slot), [
      ['攻击', 18],
      ['生命', 2280],
      ['暴击', 8.1],
      ['暴击伤害', 16.2],
      ['攻击', 8.6],
    ]);
  const result = await tool.execute({
    character: 1308,
    steps: [basic, skill, ult, basic, execute('共鸣解放·大烟花！'), tune, execute('共鸣回响·梦魇亚当·重锤')],
  });
  assert.ok(result.ok, JSON.stringify(result));
  assert.deepEqual(result.damage?.unresolved, []);
  assert.ok((result.damage?.totalExpected ?? 0) > 0);
  assert.equal(result.damage?.hits.filter(h => h.event.type === 'echoHit').length, 16);
  assert.equal(result.damage?.additional.filter(x => x.event.type === 'tuneHackDamage').length, 1);
  assert.ok(result.damage?.hits.some(h => h.event.modifiers.some(m => m.source === '碎骨' && m.stat === 'basicBonus')));
  assert.ok(result.estimates.length > 0);
  assert.equal(result.damage?.hits[0].input.critRate, 0.905);
  const bad = await tool.execute({ character: 1308, steps: [ult, skill] });
  assert.equal(bad.ok, false);
});

test('一链逐击率和街头直觉、五链仅自身附加骇破、六链脱战狂热', () => {
  const c1 = createBattle({ ...shell, sequence: 1, stamina: 100 });
  const [first] = run(c1, [basic]);
  assert.deepEqual(ids(first), [13081010011, 13081010021]);
  run(c1, [skill]);
  assert.equal(c1.observe().resources.街头直觉.value, 3);
  run(c1, [dodge]);
  assert.equal(c1.observe().stamina, 100);
  assert.equal(c1.observe().resources.街头直觉.value, 2);
  run(c1, [expire('街头直觉'), dodge]);
  assert.equal(c1.observe().stamina, 80);
  const t = createTeam([lucy, { ...shell, sequence: 6, resources: { 手感火热: 0 } }, { character: 1503 }]);
  assert.ok(t.act(skill).ok);
  assert.ok(!t.observe(1308).buffs.some(b => b.source === '边缘幻梦'));
  assert.ok(t.swap(1308, 'intro').ok);
  assert.ok(t.observe(1308).buffs.some(b => b.source === '边缘幻梦' && b.value === 0.2));
  assert.ok(t.expire(1308, '边缘幻梦').ok);
  assert.ok(!t.observe(1308).buffs.some(b => b.source === '边缘幻梦'));
  assert.ok(t.act({ type: 'combatState', inCombat: false }).ok);
  assert.ok(t.tick(1308, '也许……').ok);
  assert.equal(t.observe(1308).resources.狂热.value, 120);
  assert.equal(t.tick(1308, '也许……').ok, false);
});

test('普通切人续接连段，炮塔重复强化时重新计数，已结束的炮塔不复活', () => {
  const t = createTeam([shell, lucy, { character: 1503 }]);
  assert.ok(t.act(basic).ok);
  assert.ok(t.swap(1503, 'normal').ok);
  assert.ok(t.swap(1308, 'normal').ok);
  assert.equal(t.observe(1308).inputs.basicAttack, '普攻·猎手第2段');
  assert.ok(t.swap(1511, 'intro').ok);
  assert.ok(t.tick(1308, '机枪塔·过载').ok);
  assert.ok(t.tick(1308, '机枪塔·过载').ok);
  assert.equal(t.observe(1308).periodicDamage?.[0].remaining, 18);
  assert.ok(t.swap(1503, 'normal').ok);
  assert.ok(t.swap(1511, 'intro').ok);
  assert.equal(t.observe(1308).periodicDamage?.[0].remaining, 20);
  const end = t.expire(1308, '机枪塔·过载');
  assert.ok(end.ok && end.events.filter(e => e.type === 'outroHit').length === 20);
  assert.ok(t.swap(1503, 'normal').ok);
  assert.ok(t.swap(1511, 'intro').ok);
  assert.ok(!t.observe(1308).states.includes('机枪塔·过载'));
  assert.equal(t.tick(1308, '机枪塔·过载').ok, false);
});

test('碎骨变奏与偏移独立生效、全队增攻保留，公开工具估测可查询且拒绝有依据', async () => {
  const t = createTeam([{ character: 1511 }, { character: 1308 }, { character: 1503 }]);
  assert.ok(t.swap(1308, 'intro').ok);
  const normal = t.act(basic);
  assert.ok(normal.ok);
  const mods = hits(normal.events)[0].modifiers;
  assert.deepEqual(
    mods.filter(m => m.source === '碎骨' && m.stat === 'basicBonus').map(m => m.value),
    [0.24, 0.12],
  );
  assert.ok(mods.some(m => m.source === '碎梦亡鬼之魇' && m.stat === 'basicBonus' && m.value === 0.35));
  assert.ok(t.swap(1511, 'normal').ok);
  const next = t.act(basic);
  assert.ok(
    next.ok && hits(next.events).some(h => h.modifiers.some(m => m.source === '碎骨·全队' && m.value === 0.24)),
  );
  assert.ok(t.expire(1308, '碎骨·全队').ok);
  const expired = t.act(basic);
  assert.ok(expired.ok && hits(expired.events).every(h => h.modifiers.every(m => m.source !== '碎骨·全队')));
  const tool = combatTool(toolText('zh'));
  const initial = await tool.execute({ character: 1308 });
  assert.ok(initial.catalog?.some(e => e.resource === '狂热' && e.method === 'gauge_reading'));
  const failure = await tool.execute({ character: 1308, steps: [basic, execute('重击·哒哒哒！·猎手')] });
  assert.equal(failure.ok, false);
  assert.equal(failure.failure?.estimatedResource, '狂热');
  assert.ok(failure.estimates.some(e => e.resource === '狂热' && e.uses.length > 0));
});
