import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, settleCharacterDamage, type BattleEvent, type Input } from '../../../index.ts';
import { prepareCombatant } from '../../../builds/combatant.ts';
import { templateCharacter, battleTarget } from '../../../builds/templates.ts';
import { 梦魇无冠者 } from '../../../echoes/梦魇·无冠者/index.ts';
import { 隐世回光 } from '../../../sonatas/隐世回光/index.ts';
import { 海的呢喃 } from '../../../weapons/音感仪/海的呢喃/index.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { rates, hitEnergy } from './data.ts';

const character = 1607;
const input = (input: Input) => ({ type: 'input' as const, input });
const execute = (action: string) => ({ type: 'execute' as const, action });
const expired = (state: string) => ({ type: 'stateExpired' as const, state });
const ready = (group: string) => ({ type: 'cooldownReady' as const, group });
const basic = input('basicAttack');
const heavy = input('heavyAttack');
const skill = input('resonanceSkill');
const burst = input('liberation');
const echo = execute('梦魇·无冠者');
const tick = { type: 'periodicTick', state: '织梦水母' } as const;
const hits = (events: readonly BattleEvent[]) => events.filter(e => e.type === 'hit');
const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
const modifier = (
  event: { modifiers: readonly { source: string; stat: string; value: number }[] },
  source: string,
  stat: string,
) => event.modifiers.find(m => m.source === source && m.stat === stat)?.value;

test('公开工具 ID 查询精一模板、逐槽、首位去重及默认回放逐击数据', async () => {
  const tool = combatTool(toolText('zh'));
  const q = await tool.execute({ character });
  const b = q.build;
  assert.equal(b?.source, 'template');
  assert.equal(b.sequence, 0);
  assert.deepEqual(b.passives, ['「药」', '「毒」']);
  assert.deepEqual(b.weapon, { id: 21050056, level: 90, breach: 6, rank: 1 });
  assert.deepEqual(
    b.slots?.map(s => [s.cost, ...s.mainStats.map(x => x.value)]),
    [
      [4, '22%', '150'],
      [3, '30%', '100'],
      [3, '30%', '100'],
      [1, '18%', '2280'],
      [1, '18%', '2280'],
    ],
  );
  const crit = [
    ['暴击', '8.1%'],
    ['暴击伤害', '16.2%'],
  ];
  assert.deepEqual(
    b.slots?.map(s => s.subStats.map(x => [x.name, x.value])),
    [
      crit,
      [...crit, ['普攻伤害加成', '8.6%']],
      [...crit, ['普攻伤害加成', '8.6%']],
      [...crit, ['攻击', '8.6%']],
      [...crit, ['攻击', '8.6%']],
    ],
  );
  assert.ok(b.slots?.every(s => s.level === 25 && s.quality === 5 && s.sonata?.id === 6));
  assert.equal(b.equipment.echo?.id, 6000090);
  assert.equal(b.setup.attack, 1944);
  assert.equal(b.setup.critRate, 0.755);
  assert.equal(b.setup.critDamage, 3.03);
  assert.equal(b.setup.havocBonus, 0.7);
  assert.equal(b.setup.typeBonus?.basic, 0.172);
  assert.deepEqual(b.panel.leadBonuses, [
    { stat: '湮灭伤害加成', value: 12 },
    { stat: '普攻伤害加成', value: 12 },
  ]);
  assert.deepEqual(b.panel.excluded, []);
  assert.equal(q.state.resources.迷离.value, 0);
  const steps = [basic, skill, burst, heavy, skill, basic, basic, basic, skill, echo, tick];
  const r = await tool.execute({ character, steps, compareEcho: { slot: 2, mainStat: '攻击' } });
  assert.ok(r.ok);
  assert.equal(r.damage?.unresolved.length, 0);
  assert.equal(r.damage?.hits.length, 22);
  near(r.damage?.totalExpected ?? 0, 219214.2166778891);
  assert.deepEqual(
    r.trace.map(t => t.action),
    [
      '普攻第一段',
      '翩跹',
      '陷溺',
      '浮潜幻海',
      '斑驳幻梦',
      '蛰幻第一段',
      '蛰幻第二段',
      '蛰幻第三段',
      '感知汲取',
      '梦魇·无冠者',
      '织梦水母',
    ],
  );
  assert.deepEqual(r.trace[7].damageIds, [1607013001, 1607013008, 1607013008, 1607013008]);
  assert.equal(r.state.resources.迷离.value, 1);
  assert.equal(r.state.resources.颤栗.value, 0);
  assert.ok(r.comparison?.total);
  for (const h of r.damage?.hits ?? []) {
    const e = h.event;
    if (e.type !== 'hit' || e.damageId === undefined) continue;
    assert.equal(h.input.multiplier, rates[e.node][e.damageId][9] / 10000);
    assert.ok(e.damageId in hitEnergy);
    assert.equal(e.modifiers.filter(m => m.source === '梦魇·无冠者' && m.stat === 'havocBonus').length, 1);
  }
  const invalid = await tool.execute({ character, steps: [execute('感知汲取')] });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.state.resources.迷离.value, 0);
  assert.equal(invalid.damage?.hits.length, 0);
});

test('常态、变奏、闪反与回路消耗，蜃境耗尽、自然到期、独立冷却和保留连段', () => {
  const b = createBattle({ character, sequence: 0, active: false, stamina: 100 });
  const r = b.run([input('intro'), basic, skill, heavy, basic, skill, basic, basic]);
  assert.ok(r.ok);
  assert.deepEqual(
    r.events.map(es => es.find(e => e.type === 'cast')?.action),
    ['点水', '普攻第三段', '翩跹', '浮潜幻海', '蛰幻第一段', '斑驳幻梦', '蛰幻第二段', '蛰幻第三段'],
  );
  assert.equal(b.observe().resources.迷离.value, 0);
  assert.equal(b.observe().resources.颤栗.value, 3);
  assert.ok(!b.observe().states.includes('蜃境状态'));
  assert.equal(r.events.flat().filter(e => e.type === 'healing').length, 3);
  assert.equal(b.observe().stamina, 85);
  const before = b.observe();
  assert.equal(b.run([execute('感知汲取')]).ok, false);
  assert.deepEqual(b.observe(), before);
  assert.ok(b.run([input('land'), ready('翩跹'), skill, heavy, skill]).ok);
  assert.equal(b.observe().resources.颤栗.value, 0);
  assert.ok(b.observe().cooldowns.includes('感知汲取'));
  assert.equal(b.observe().inputs.resonanceSkill, '斑驳幻梦');
  assert.equal(b.run([skill]).ok, false); // independently blocked E2
  const separate = createBattle({
    character,
    sequence: 0,
    resources: { 迷离: 5, 颤栗: 3 },
    states: ['蜃境状态'],
    cooldowns: ['感知汲取'],
  });
  assert.equal(separate.observe().inputs.resonanceSkill, '斑驳幻梦');
  assert.ok(separate.run([skill, basic, input('swapOut'), input('swapIn')]).ok);
  assert.equal(separate.observe().inputs.basicAttack, '蛰幻第二段');
  assert.ok(separate.run([expired('蜃境状态')]).ok);
  assert.equal(separate.observe().resources.颤栗.value, 3);
  assert.equal(separate.observe().resources.迷离.value, 4);
  assert.equal(separate.observe().inputs.resonanceSkill, '翩跹');
});

test('空中短按、闪反派生、蜃境重击不刷新与逐浪协同归属', () => {
  const normal = createBattle({ character, sequence: 0, stamina: 100 });
  assert.ok(normal.run([heavy, basic, { type: 'dodgeSuccess' }, basic, basic]).ok);
  assert.equal(normal.observe().resources.迷离.value, 1);
  assert.equal(normal.observe().stamina, 50);
  const b = createBattle({ character, sequence: 0, resources: { 迷离: 5 }, stamina: 100 });
  assert.ok(b.run([heavy, basic]).ok);
  const same = b.run([heavy]);
  assert.ok(same.ok);
  assert.ok(!same.events[0].some(e => e.type === 'state' && e.state === '蜃境状态' && e.active));
  assert.ok(b.run([{ type: 'dodgeSuccess' }, basic]).ok);
  assert.equal(b.observe().inputs.basicAttack, '蛰幻第二段');
  const plunge = b.run([input('jump')]);
  assert.ok(plunge.ok);
  assert.deepEqual(
    hits(plunge.events[0]).map(e => e.damageId),
    [1607102101, 1607102102],
  );
  assert.equal(b.observe().stamina, 65);
  assert.ok(b.run([input('swapOut')]).ok);
  const intro = b.run([input('intro')]);
  assert.ok(intro.ok);
  assert.deepEqual(
    hits(intro.events[0]).map(e => [e.damageId, !!e.coordinated]),
    [
      [1607401015, false],
      [1607401011, true],
      [1607401012, true],
      [1607401013, true],
    ],
  );
  assert.equal(b.observe().inputs.basicAttack, '蛰幻第一段');
});

test('迷梦本人直伤触发、触发当击不提前增益、队友清除和显式到期', () => {
  const b = createBattle({ character, sequence: 0, resources: { 迷离: 5 }, states: ['蜃境状态'] });
  const r = b.run([skill, basic, basic]);
  assert.ok(r.ok);
  assert.deepEqual(
    hits(r.events[0]).map(e => e.damageId),
    [1607210011],
  );
  assert.deepEqual(
    hits(r.events[1]).map(e => e.damageId),
    [1607011001, 1607210002, 1607011002, 1607011003],
  );
  assert.ok(!hits(r.events[2]).some(e => e.action === '惊醒'));
  const t = createTeam([
    { character, sequence: 0, resources: { 迷离: 4 }, states: ['蜃境状态'] },
    { character: 1304, sequence: 0 },
    { character: 1503, sequence: 0 },
  ]);
  assert.ok(t.act(skill).ok);
  assert.ok(t.swap(1304, 'normal').ok);
  assert.ok(!t.observe(character).debuffs.includes('迷梦'));
  assert.ok(t.act(basic).ok);
  assert.ok(!t.trace.flatMap(s => hits(s.events)).some(e => e.action === '惊醒'));
  const expiry = createBattle({ character, sequence: 0, resources: { 迷离: 2 }, states: ['蜃境状态'] });
  assert.ok(expiry.run([skill, expired('迷梦'), basic]).ok);
  assert.ok(!expiry.observe().debuffs.includes('迷梦'));
});

test('一至六链倍率、迷梦保护、六链四击及协同韶光', () => {
  for (const sequence of [0, 1, 2, 3, 4, 5, 6]) {
    const b = createBattle({ character, sequence, resources: { 迷离: 1 } });
    const e = b.run([skill]);
    assert.ok(e.ok);
    assert.equal(b.observe().resources.迷离.value, sequence >= 1 ? 3 : 2);
    assert.deepEqual(
      hits(e.events[0]).map(h => h.damageId),
      sequence >= 1 ? [1607201011, 1607201022] : [1607201001, 1607201002],
    );
    const r = b.run([burst]);
    assert.ok(r.ok);
    assert.equal(hits(r.events[0])[0].damageId, sequence >= 3 ? 1607301031 : 1607301001);
    assert.equal(b.observe().states.includes('蜃境状态'), sequence >= 3);
    assert.equal(b.observe().debuffs.includes('迷梦'), sequence >= 2);
    assert.equal(b.observe().resources.织梦水母次数.max, sequence >= 5 ? 26 : 21);
    assert.equal(
      modifier(hits(r.events[0])[0], '下坠、下坠……坠入更深的幻梦', 'defenseIgnore'),
      sequence === 6 ? 0.3 : undefined,
    );
  }
  for (const sequence of [0, 6]) {
    const b = createBattle({ character, sequence, resources: { 迷离: 5 }, states: ['蜃境状态'] });
    const r = b.run([basic, basic, basic]);
    assert.ok(r.ok);
    const third = hits(r.events[2]);
    assert.deepEqual(
      third.map(e => !!e.coordinated),
      [false, true, true, true],
    );
    assert.ok(third.every(e => (e.rateScale ?? 1) === (sequence === 6 ? 1.8 : 1)));
    const d = settleCharacterDamage(character, [third]);
    assert.ok(d.hits.every(e => Math.abs(e.input.multiplier - 0.6462 * (sequence === 6 ? 1.8 : 1)) < 1e-8));
  }
  const six = createBattle({ character, sequence: 6, resources: { 迷离: 5, 颤栗: 3 }, states: ['蜃境状态'] });
  const r = six.run([burst, basic, skill]);
  assert.ok(r.ok);
  assert.ok(!hits(r.events[1]).some(e => e.action === '惊醒'));
  assert.ok(hits(r.events[2]).some(e => e.action === '惊醒' && e.damageId === 1607210012));
  assert.ok(six.observe().debuffs.includes('迷梦保护'));
  const awake = six.run([expired('迷梦保护'), basic]);
  assert.ok(awake.ok);
  assert.ok(hits(awake.events[1]).some(e => e.action === '惊醒'));
  assert.ok(!six.observe().debuffs.includes('迷梦'));
  const t = createTeam([
    { character, sequence: 6, resources: { 迷离: 5 }, states: ['蜃境状态'] },
    { character: 1304, sequence: 0 },
    { character: 1503, sequence: 0 },
  ]);
  for (let i = 0; i < 3; i++) assert.ok(t.act(basic).ok);
  const credits = t.trace.flatMap(s => s.events).filter(e => e.type === 'resource' && e.resource === '韶光');
  assert.ok(credits.some(e => e.type === 'resource' && e.amount === 2 && e.origin === character));
  assert.equal(t.observe(1304).resources.韶光.value, 3);
});

test('弥漫队伍直伤续窗、协同不自触发、逐跳计数、封顶和到期', () => {
  for (const sequence of [0, 5]) {
    const cap = sequence === 5 ? 26 : 21;
    const b = createBattle({
      character,
      sequence,
      resources: { 织梦水母次数: cap - 1, 织梦水母待召: 2 },
      states: ['弥漫', '织梦水母·召唤窗口'],
    });
    const r = b.run([tick]);
    assert.ok(r.ok);
    assert.equal(hits(r.events[0])[0].damageId, 1607301005);
    assert.ok(hits(r.events[0])[0].coordinated);
    assert.equal(b.observe().resources.织梦水母次数.value, cap);
    assert.equal(b.observe().resources.织梦水母待召.value, 0);
    assert.equal(b.observe().states.includes('弥漫'), false);
    assert.equal(b.run([tick]).ok, false);
  }
  const t = createTeam([
    { character, sequence: 0 },
    { character: 1304, sequence: 0 },
    { character: 1503, sequence: 0 },
  ]);
  assert.equal(t.tick(character, '织梦水母').ok, false);
  assert.ok(t.act(burst).ok);
  assert.ok(t.swap(1304, 'normal').ok);
  for (let i = 0; i < 3; i++) {
    const tickResult = t.tick(character, '织梦水母');
    assert.ok(tickResult.ok);
    assert.ok(hits(tickResult.events).every(e => e.source === character && e.coordinated));
    assert.equal(t.tick(character, '织梦水母').ok, false);
    assert.ok(t.ready(character, '织梦水母·召唤间隔').ok);
  }
  assert.equal(t.tick(character, '织梦水母').ok, false);
  assert.ok(t.ready(character, '织梦水母·触发间隔').ok);
  assert.ok(t.act(basic).ok);
  assert.ok(t.observe(character).states.includes('织梦水母·召唤窗口'));
  assert.ok(t.expire(character, '弥漫').ok);
  assert.equal(t.tick(character, '织梦水母').ok, false);
});

test('毒、海的呢喃五档、技能等效声骸、独立次数及离场冷却', () => {
  const c = templateCharacter(character);
  assert.ok(c?.weapon);
  for (let rank = 1; rank <= 5; rank++) {
    const prepared = prepareCombatant({ ...c, weapon: { ...c.weapon, resonanceLevel: rank } }, battleTarget(character));
    assert.deepEqual(prepared.panel.excluded, []);
    assert.equal(
      prepared.panel.contributions.filter(x => x.source === 'weapon_passive' && x.stat === '攻击')[0].value,
      9 + 3 * rank,
    );
    const b = createBattle({
      character,
      sequence: 0,
      passives: ['「毒」'],
      equipment: { weapon: 海的呢喃(rank), echo: 梦魇无冠者(5) },
    });
    const first = b.run([burst]);
    assert.ok(first.ok);
    assert.equal(modifier(hits(first.events[0])[0], '「毒」', 'havocBonus'), 0.06);
    assert.equal(modifier(hits(first.events[0])[0], '海的呢喃', 'basicBonus'), undefined);
    assert.ok(b.run([heavy, basic, skill]).ok);
    assert.equal(b.observe().equipment?.charges, 3);
    const same = b.run([ready('斑驳幻梦'), skill]);
    assert.ok(same.ok);
    assert.equal(b.observe().equipment?.stacks.柔软的梦, 1);
    assert.equal(modifier(hits(same.events[1])[0], '「毒」', 'havocBonus'), 0.12);
    const two = b.run([echo, basic]);
    assert.ok(two.ok);
    assert.equal(b.observe().equipment?.charges, 2);
    assert.equal(b.observe().equipment?.stacks.柔软的梦, 2);
    const h = hits(two.events[1])[0];
    near(modifier(h, '海的呢喃', 'basicBonus') ?? 0, 0.3 + rank * 0.1);
    near(modifier(h, '海的呢喃', 'havocResistance') ?? 0, -(0.09 + rank * 0.03));
    const d = settleCharacterDamage(character, [[h]], prepared.setup);
    const without = settleCharacterDamage(
      character,
      [[{ ...h, modifiers: h.modifiers.filter(m => m.source !== '海的呢喃') }]],
      prepared.setup,
    );
    assert.ok(d.totalExpected !== null && without.totalExpected !== null);
    assert.ok(d.totalExpected > without.totalExpected);
    assert.ok(b.run([echo]).ok);
    assert.equal(b.observe().equipment?.stacks.柔软的梦, 2);
    assert.ok(b.run([input('swapOut'), input('swapIn'), basic]).ok);
    assert.equal(b.observe().equipment?.stacks.柔软的梦, undefined);
    assert.ok(b.observe().equipment?.cooldowns?.includes('柔软的梦'));
  }
  const noPassive = createBattle({ character, sequence: 0 });
  const none = noPassive.run([burst]);
  assert.ok(none.ok);
  assert.equal(modifier(hits(none.events[0])[0], '「毒」', 'havocBonus'), undefined);
});

test('感知汲取自身冷却、六链解放不刷新蜃境、迷梦与水母互不消费', () => {
  for (const sequence of [0, 1]) {
    const b = createBattle({ character, sequence, states: ['蜃境状态'], resources: { 迷离: 1, 颤栗: 3 } });
    const r = b.run([skill]);
    assert.ok(r.ok);
    assert.deepEqual(
      hits(r.events[0]).map(h => h.damageId),
      sequence ? [1607014021, 1607014022] : [1607014001, 1607014002],
    );
    assert.equal(b.observe().resources.迷离.value, sequence ? 2 : 1);
    assert.equal(b.observe().resources.颤栗.value, 0);
    assert.equal(r.events[0].filter(e => e.type === 'healing').length, 1);
  }
  const six = createBattle({ character, sequence: 6, states: ['蜃境状态'], resources: { 迷离: 1 } });
  const r = six.run([burst]);
  assert.ok(r.ok);
  assert.ok(!r.events[0].some(e => e.type === 'state' && e.state === '蜃境状态' && e.active));
  const t = six.run([tick]);
  assert.ok(t.ok);
  assert.ok(six.observe().debuffs.includes('迷梦保护'));
  assert.ok(six.observe().debuffs.includes('迷梦'));
  assert.ok(!hits(t.events[0]).some(e => e.action === '惊醒'));
  assert.ok(six.run([expired('下坠、下坠……坠入更深的幻梦'), ready('织梦水母·召唤间隔'), tick]).ok);
  const b = createBattle({
    character,
    sequence: 0,
    resources: { 迷离: 2 },
    states: ['蜃境状态'],
    equipment: { echo: 梦魇无冠者(5) },
  });
  const echoResult = b.run([skill, echo]);
  assert.ok(echoResult.ok);
  assert.ok(hits(echoResult.events[1]).some(e => e.action === '惊醒'));
});

test('武器窗口和叠层独立到期，离场清空后须显式完成旧冷却', () => {
  const b = createBattle({
    character,
    sequence: 0,
    active: false,
    equipment: { weapon: 海的呢喃(1), echo: 梦魇无冠者(5) },
  });
  assert.ok(b.run([input('intro'), echo, burst]).ok);
  assert.equal(b.observe().equipment?.stacks.柔软的梦, 2);
  const full = b.run([echo]);
  assert.ok(full.ok);
  assert.ok(!full.events[0].some(e => e.type === 'buff' && e.source === '海的呢喃'));
  assert.ok(b.run([expired('柔软的梦·前置'), expired('柔软的梦'), input('swapOut'), input('swapIn'), basic, echo]).ok);
  assert.equal(b.observe().equipment?.stacks.柔软的梦, undefined);
  assert.ok(b.run([ready('柔软的梦'), ready('梦魇·无冠者'), echo]).ok);
  assert.equal(b.observe().equipment?.stacks.柔软的梦, 1);
});

test('延奏的湮灭及技能加深分别作用于下一位登场角色，切出提前结束', () => {
  const t = createTeam([
    { character, sequence: 0 },
    { character: 1604, sequence: 0 },
    { character: 1503, sequence: 0 },
  ]);
  assert.ok(t.swap(1604, 'intro').ok);
  const a = t.act(skill);
  assert.ok(a.ok);
  const h = hits(a.events)[0];
  assert.equal(modifier(h, '柔软触手', 'havocAmplification'), 0.2);
  assert.equal(modifier(h, '柔软触手', 'amplification'), 0.25);
  const p = t.act(basic);
  assert.ok(p.ok);
  assert.equal(modifier(hits(p.events)[0], '柔软触手', 'havocAmplification'), 0.2);
  assert.equal(modifier(hits(p.events)[0], '柔软触手', 'amplification'), undefined);
  assert.ok(t.swap(1503, 'normal').ok);
  assert.ok(t.swap(1604, 'normal').ok);
  const after = t.act(basic);
  assert.ok(after.ok);
  assert.equal(modifier(hits(after.events)[0], '柔软触手', 'havocAmplification'), undefined);
});

test('治疗事件可触发隐世回光，常态普攻和斑驳幻梦不触发', () => {
  const equipment = { sonata: 隐世回光(5) };
  const normal = createBattle({ character, sequence: 0, equipment });
  assert.ok(normal.run([basic, skill, heavy, skill]).ok);
  assert.ok(!normal.observe().buffs.some(b => b.source === '隐世回光'));
  const enhanced = createBattle({
    character,
    sequence: 0,
    equipment,
    resources: { 迷离: 3, 颤栗: 3 },
    states: ['蜃境状态'],
  });
  const perception = enhanced.run([skill]);
  assert.ok(perception.ok);
  assert.ok(perception.events[0].some(e => e.type === 'healing' && e.target === 'team'));
  assert.equal(modifier(hits(perception.events[0])[0], '隐世回光', 'attackPercent'), 0.15);
  assert.ok(enhanced.run([expired('隐世回光')]).ok);
  const first = enhanced.run([basic]);
  assert.ok(first.ok);
  assert.equal(modifier(hits(first.events[0])[0], '隐世回光', 'attackPercent'), undefined);
  const last = hits(first.events[0]).at(-1);
  assert.ok(last);
  assert.equal(modifier(last, '隐世回光', 'attackPercent'), 0.15);
});
