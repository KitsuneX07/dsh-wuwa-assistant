import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createBattle,
  createTeam,
  prepareTemplate,
  readLedger,
  settleCharacterDamage,
  type BattleEvent,
  type Input,
} from '../../../index.ts';
import { prepareCombatant } from '../../../builds/combatant.ts';
import { battleTarget, templateCharacter } from '../../../builds/templates.ts';
import { 不屈命定之冠 } from '../../../weapons/迅刀/不屈命定之冠/index.ts';
import { 愿戴荣光之旅 } from '../../../sonatas/愿戴荣光之旅/index.ts';
import { 共鸣回响芙露德莉斯 } from '../../../echoes/共鸣回响·芙露德莉斯/index.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { rates, hitEnergy } from './data.ts';

const character = 1409;
const input = (input: Input) => ({ type: 'input' as const, input });
const execute = (action: string) => ({ type: 'execute' as const, action });
const tick = (state: string) => ({ type: 'periodicTick' as const, state });
const expire = (state: string) => ({ type: 'stateExpired' as const, state });
const ready = (group: string) => ({ type: 'cooldownReady' as const, group });
const basic = input('basicAttack');
const heavy = input('heavyAttack');
const skill = input('resonanceSkill');
const burst = input('liberation');
const jump = input('jump');
const normals = (count: number) => Array(count).fill(basic) as (typeof basic)[];
const swords = [...normals(4), skill, heavy, basic];
const conviction = [...normals(5), skill, basic, basic, skill];
const axis = [...swords, burst, ...conviction, burst];
const direct = (sequence = 0, stacks = 0) =>
  createBattle({
    character,
    sequence,
    level: 90,
    targetStacks: stacks ? { 风蚀效应: stacks } : {},
    passives: ['以心织就颂愿', '以风刻痕留蚀'],
  });
const hits = (events: readonly BattleEvent[]) => events.filter(e => e.type === 'hit');
const instant = (events: readonly BattleEvent[]) =>
  events.filter(e => e.type === 'erosionDamage').filter(e => e.immediate);
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const mod = (
  event: { modifiers: readonly { source: string; stat: string; value: number }[] },
  source: string,
  stat: string,
) => event.modifiers.find(m => m.source === source && m.stat === stat)?.value;
const weaponWindow = '不屈命定之冠·无视防御';
const weaponSource = '不屈命定之冠';
const passive = '以风刻痕留蚀';
const s1 = '因命运戴上冠冕';
const s4 = '为拯救舍弃其身';
const s6 = '尽一线挣扎自由';
const r1 = '听骑士从心祈愿';
const r2 = '看潮怒风哮之刃';
const e1 = '此剑为潮浪之意';
const e2 = '凭风斩浪破敌';
const outro = '听风潮为你祝颂';
const pending = (id: string) => `${id}·待命中`;
const start = (id: string) => execute(`${id}·起手`);

test('角色ID公开默认44111精一专武、逐击生命倍率、估测及完整回放', async () => {
  const tool = combatTool(toolText('zh'));
  const queried = await tool.execute({ character });
  const b = queried.build;
  assert.ok(b);
  assert.equal(b.source, 'template');
  assert.equal(b.sequence, 0);
  assert.deepEqual(b.weapon, { id: 21020056, level: 90, breach: 6, rank: 1 });
  assert.deepEqual(b.passives, ['以心织就颂愿', '以风刻痕留蚀']);
  assert.deepEqual(b.panel.excluded, []);
  assert.deepEqual(b.panel.gaps, []);
  assert.deepEqual(
    b.slots?.map(slot => [slot.cost, ...slot.mainStats.map(stat => stat.value)]),
    [
      [4, '22%', '150'],
      [4, '44%', '150'],
      [1, '18%', '2280'],
      [1, '18%', '2280'],
      [1, '18%', '2280'],
    ],
  );
  const dual = [
    ['暴击', '8.1%'],
    ['暴击伤害', '16.2%'],
  ];
  assert.deepEqual(
    b.slots?.map(slot => slot.subStats.map(stat => [stat.name, stat.value])),
    [dual, dual, ...Array(3).fill([...dual, ['生命', '8.6%']])],
  );
  assert.ok(b.slots?.every(slot => slot.level === 25 && slot.quality === 5 && slot.sonata?.id === 17));
  assert.equal(b.setup.maxHp, 47691);
  near(b.setup.critRate, 0.755);
  near(b.setup.critDamage, 2.75);
  near(b.setup.aeroBonus ?? 0, 0.1);
  assert.deepEqual(b.panel.leadBonuses, [
    { stat: '气动伤害加成', value: 10 },
    { stat: '气动伤害加成', value: 10 },
  ]);
  assert.equal(b.equipment.echo?.id, 6000106);
  assert.ok(
    queried.catalog?.some(item => item.action === '普攻·芙露德莉斯第三段' && item.hitIndex === 3 && item.amount === 5),
  );
  const r = await tool.execute({ character, steps: axis, hp: { current: 47691, max: 47691 } });
  assert.ok(r.ok);
  assert.deepEqual(r.damage?.unresolved, []);
  assert.equal(r.damage?.hits.length, 62);
  assert.equal(r.damage?.additional.length, 3);
  near(r.damage?.totalExpected ?? 0, 419289.8031565198);
  assert.equal(r.state.resources.决意.value, 0);
  assert.equal(r.state.resources.决意.confidence, 'confirmed');
  assert.equal(r.state.erosion, undefined);
  assert.equal(r.state.hp?.current, 47691);
  for (const h of r.damage?.hits ?? []) {
    const e = h.event;
    assert.ok(e.type === 'hit' && e.damageId !== undefined);
    assert.equal(e.attribute, 'maxHp');
    near(h.input.attribute, 47691);
    near(h.input.multiplier, rates[e.node][e.damageId][9] / 10000);
    near(mod(e, '共鸣回响·芙露德莉斯', 'aeroBonus') ?? 0, 0.2);
    assert.ok(e.damageId in hitEnergy);
  }
  assert.ok(r.estimates.every(e => e.hitIndex !== undefined && e.basis.includes('hitIndex')));
  assert.ok(r.trace.some(step => step.ledger.some(e => e.resource === '决意' && e.hitIndex === 3)));
  const finisher = r.trace.at(-1);
  assert.equal(finisher?.action, r2);
  assert.equal(finisher?.ledger.find(e => e.resource === '决意')?.nominal, 120);
  assert.deepEqual(finisher?.damageIds, Array(7).fill(140900002));
  const again = await tool.execute({ character, steps: axis });
  near(again.damage?.totalExpected ?? 0, r.damage?.totalExpected ?? 0);
  assert.equal(again.state.hp, undefined);
});

test('三类剑影、重复刷新、过期、收剑数、闪反与普通/空中切入', () => {
  const b = direct();
  assert.ok(b.run([...normals(4), skill, heavy, heavy]).ok);
  assert.equal(b.observe().states.filter(s => s.endsWith('剑之影')).length, 3);
  assert.equal(b.observe().erosion?.stacks, 3);
  const plunge = b.run([basic]);
  assert.ok(plunge.ok);
  assert.deepEqual(
    hits(plunge.events.flat()).map(h => h.damageId),
    [140902130, 140902130, 140902130],
  );
  assert.ok(hits(plunge.events.flat()).every(h => h.countsAsErosion && h.damageType === 'basic'));
  for (const name of ['人权之心', '神权之意', '异权之力']) assert.ok(b.observe().states.includes(name));
  assert.ok(!b.observe().states.some(s => s.endsWith('剑之影')));
  assert.equal(b.observe().inputs.basicAttack, '普攻·卡提希娅第二段');
  for (const [steps, expected] of [
    [[jump, basic], [140902101]],
    [[heavy, jump, basic], [140902110]],
    [
      [heavy, skill, basic],
      [140902120, 140902120, 140902122],
    ],
    [[...normals(4), heavy, expire('神权剑之影'), jump, basic], [140902110]],
  ] as const) {
    const r = direct().run(steps);
    assert.ok(r.ok);
    assert.deepEqual(
      hits(r.events.at(-1) ?? []).map(e => e.damageId),
      expected,
    );
  }
  const counter = direct();
  assert.ok(counter.run([{ type: 'dodgeSuccess' }, basic]).ok);
  assert.equal(counter.observe().inputs.basicAttack, '普攻·卡提希娅第四段');
  const entry = direct();
  assert.ok(entry.run([input('swapOut'), input('swapIn')]).ok);
  assert.equal(entry.observe().inputs.basicAttack, '普攻·卡提希娅第三段');
  assert.ok(entry.run([input('swapOut'), execute('空中切入·卡提希娅')]).ok);
  assert.equal(entry.observe().inputs.basicAttack, '普攻·卡提希娅第二段');
  const intro = direct();
  assert.ok(intro.run([input('swapOut'), input('intro')]).ok);
  assert.equal(intro.observe().erosion?.stacks, 2);
  assert.ok(intro.observe().states.includes('异权剑之影'));
  assert.equal(intro.observe().inputs.basicAttack, '普攻·卡提希娅第二段');
});

test('显化与大形态独立，化身暂停并恢复神权，决意保留和过期重开', () => {
  const b = direct();
  assert.ok(b.run([...swords, burst, basic]).ok);
  const first = b.run([tick('风蚀效应')]);
  assert.ok(first.ok);
  const wind = first.events.flat().find(e => e.type === 'erosionDamage');
  assert.ok(wind?.type === 'erosionDamage');
  assert.equal(wind.nextIntervalSeconds, 1.5);
  assert.equal(mod(wind, '神权之意', 'erosionAmplification'), 0.5);
  const transformed = b.run([burst]);
  assert.ok(transformed.ok);
  assert.equal(transformed.events[0].find(e => e.type === 'cast')?.castInput, 'basicAttack');
  assert.ok(b.observe().states.includes('显化·暂停'));
  assert.ok(!b.observe().states.includes('芙露德莉斯'));
  assert.equal(b.observe().resources.决意.value, 4);
  const state = b.observe();
  assert.equal(b.run([burst]).ok, false);
  assert.deepEqual(b.observe(), state);
  assert.equal(b.run([expire('显化')]).ok, false);
  const paused = b.run([tick('风蚀效应')]);
  assert.ok(paused.ok);
  const pausedWind = paused.events.flat().find(e => e.type === 'erosionDamage');
  assert.ok(pausedWind?.type === 'erosionDamage');
  assert.equal(mod(pausedWind, '神权之意', 'erosionAmplification'), undefined);
  assert.ok(b.run([ready('化身'), burst]).ok);
  assert.equal(b.observe().resources.决意.value, 18);
  assert.ok(b.observe().states.includes('芙露德莉斯'));
  const resumed = b.run([tick('风蚀效应')]);
  assert.ok(resumed.ok);
  assert.ok(
    resumed.events.flat().some(e => e.type === 'erosionDamage' && mod(e, '神权之意', 'erosionAmplification') === 0.5),
  );
  assert.ok(b.run([expire('显化'), basic]).ok);
  assert.ok(b.observe().states.includes('芙露德莉斯'));
  assert.ok(!b.observe().states.includes('神权之意'));
  assert.equal(b.observe().resources.决意.value, 32);
  assert.ok(b.run([ready('化身'), burst]).ok);
  assert.equal(b.observe().resources.决意.value, 0);
  assert.equal(b.observe().inputs.liberation, r1);
  assert.equal(b.run([burst]).ok, false);
  assert.ok(b.run([ready(r1), burst]).ok);
  assert.ok(b.observe().states.includes('显化'));
  const airborne = direct();
  assert.ok(airborne.run([jump, burst, burst]).ok);
  assert.equal(airborne.observe().inputs.basicAttack, '普攻·卡提希娅第二段');
  assert.ok(airborne.run([jump, ready('化身'), burst]).ok);
  assert.equal(airborne.observe().resources.决意.value, 6);
  assert.equal(airborne.observe().inputs.basicAttack, '空中攻击·芙露德莉斯第二段');
});

test('大卡重击派生、空连、闪反、技能窗口与三种风蚀引爆', () => {
  const b = direct(0, 3);
  assert.ok(b.run([burst, heavy, basic, basic]).ok);
  assert.equal(b.observe().resources.决意.value, 40);
  assert.equal(b.observe().inputs.basicAttack, '空中攻击·芙露德莉斯第一段');
  const a = b.run([basic, basic]);
  assert.ok(a.ok);
  assert.equal(b.observe().resources.决意.value, 61);
  assert.equal(instant(a.events.flat())[0]?.stacks, 3);
  assert.equal(b.observe().erosion?.stacks, 2);
  assert.ok(b.run([heavy]).ok);
  assert.equal(b.observe().inputs.basicAttack, '普攻·芙露德莉斯第三段');
  assert.ok(b.run([{ type: 'dodgeSuccess' }, basic]).ok);
  assert.equal(b.observe().inputs.basicAttack, '普攻·芙露德莉斯第四段');
  const e = b.run([skill, basic, execute('凭风斩浪破敌·空中取消')]);
  assert.ok(e.ok);
  assert.equal(instant(e.events.flat())[0]?.stacks, 2);
  assert.equal(b.observe().erosion?.stacks, 1);
  assert.equal(b.observe().inputs.basicAttack, '空中攻击·芙露德莉斯第一段');
  assert.ok(b.observe().cooldowns.includes(e1));
  assert.equal(b.run([skill]).ok, false);
  assert.ok(b.run([ready(e1), skill, expire('凭风斩浪破敌可用')]).ok);
  assert.ok(b.observe().cooldowns.includes(e1));
  const noWind = direct();
  assert.ok(noWind.run([burst, ...normals(5)]).ok);
  assert.equal(noWind.observe().erosion, undefined);
  const returner = direct();
  assert.ok(returner.run([burst, skill, input('swapOut'), input('swapIn')]).ok);
  assert.ok(returner.observe().states.includes('芙露德莉斯'));
  assert.ok(returner.observe().cooldowns.includes(e1));
  assert.equal(returner.observe().inputs.basicAttack, '普攻·芙露德莉斯第四段');
});

test('取消尾击按原ID、回能和估测，不重复触发，化小不即时扣风蚀', () => {
  const b = direct(1, 3);
  assert.ok(b.run([burst, ...normals(4), start('普攻·芙露德莉斯第五段'), burst]).ok);
  const tail = b.run([tick(pending('普攻·芙露德莉斯第五段'))]);
  assert.ok(tail.ok);
  assert.deepEqual(
    hits(tail.events.flat()).map(e => e.damageId),
    [140920541],
  );
  assert.equal(instant(tail.events.flat()).length, 0);
  assert.equal(b.observe().erosion?.stacks, 3);
  assert.equal(b.observe().resources.决意.value, 62);
  assert.ok(b.observe().states.includes(`${s1}·60`));
  assert.ok(
    tail.events.flat().some(e => e.type === 'resource' && e.resource === '决意' && e.hitIndex === 1 && e.amount === 16),
  );
  assert.ok(tail.estimates.some(e => e.action === '普攻·芙露德莉斯第五段' && e.hitIndex === 1));
  const before = b.observe();
  assert.equal(b.run([tick(pending('普攻·芙露德莉斯第五段'))]).ok, false);
  assert.deepEqual(b.observe(), before);
  const other = direct(1, 3);
  assert.ok(
    other.run([
      burst,
      ...normals(3),
      start('普攻·芙露德莉斯第四段'),
      tick(pending('普攻·芙露德莉斯第四段')),
      start('普攻·芙露德莉斯第五段'),
      input('swapOut'),
    ]).ok,
  );
  const off = other.run([tick(pending('普攻·芙露德莉斯第五段'))]);
  assert.ok(off.ok);
  assert.equal(instant(off.events.flat())[0]?.stacks, 3);
  assert.equal(other.observe().erosion?.stacks, 2);
  const skillTail = direct(0, 3);
  assert.ok(skillTail.run([burst, skill, start(e2), burst]).ok);
  const residual = skillTail.run([tick(pending(e2))]);
  assert.ok(residual.ok);
  assert.equal(hits(residual.events.flat()).length, 3);
  assert.equal(instant(residual.events.flat()).length, 0);
  assert.equal(skillTail.observe().resources.决意.value, 40);
  const small = direct(2);
  assert.ok(small.run([...normals(3), start('普攻·卡提希娅第四段'), start('此剑以人之名')]).ok);
  assert.ok(small.observe().states.includes('神权剑之影'));
  assert.ok(small.observe().states.includes('人权剑之影'));
  assert.equal(small.observe().erosion, undefined);
  assert.ok(small.run([burst]).ok);
  const a4 = small.run([tick(pending('普攻·卡提希娅第四段'))]);
  assert.ok(a4.ok);
  assert.deepEqual(
    hits(a4.events.flat()).map(e => e.damageId),
    [1409004011, 1409004011, 1409004011, 1409004021],
  );
  assert.equal(small.observe().erosion?.stacks, 4);
  const eTail = small.run([tick(pending('此剑以人之名'))]);
  assert.ok(eTail.ok);
  assert.deepEqual(
    hits(eTail.events.flat()).map(e => e.damageId),
    [140901101, 140901101, 140901101, 140901110],
  );
  assert.equal(small.observe().erosion?.stacks, 6);
});

test('一链独立暴伤阈值与终结顺序、集意击败继承及冷却', () => {
  const b = direct(1, 3);
  const early = b.run([burst, ...normals(3)]);
  assert.ok(early.ok);
  assert.equal(b.observe().resources.决意.value, 32);
  assert.ok(b.observe().states.includes(`${s1}·30`));
  assert.ok(hits(early.events.at(-1) ?? []).every(h => mod(h, `${s1}·30`, 'critDamage') === undefined));
  const first = b.run([basic]);
  assert.ok(first.ok);
  assert.equal(mod(hits(first.events.flat())[0], `${s1}·30`, 'critDamage'), 0.25);
  assert.ok(b.run([basic, expire(`${s1}·30`), skill, basic, basic, skill]).ok);
  assert.ok(!b.observe().states.includes(`${s1}·30`));
  assert.equal(b.observe().resources.决意.value, 120);
  const final = b.run([burst]);
  assert.ok(final.ok);
  assert.ok(
    hits(final.events.flat()).every(h => [60, 90, 120].every(n => mod(h, `${s1}·${n}`, 'critDamage') === 0.25)),
  );
  assert.ok(!b.observe().states.some(name => name.startsWith(s1)));
  assert.equal(b.run([{ type: 'defeat' }]).ok, false);
  const defeat = direct(1, 3);
  assert.ok(defeat.run([{ type: 'defeat' }]).ok);
  assert.equal(defeat.observe().resources.集意.value, 3);
  assert.equal(defeat.observe().erosion, undefined);
  assert.ok(defeat.run([basic]).ok);
  assert.equal(defeat.observe().erosion?.stacks, 3);
  assert.equal(defeat.observe().resources.集意.value, 0);
  assert.ok(defeat.observe().cooldowns.includes('集意'));
  assert.ok(defeat.run([{ type: 'defeat' }]).ok);
  assert.equal(defeat.observe().resources.集意.value, 0);
  assert.equal(defeat.observe().erosion, undefined);
  const expired = direct(1, 2);
  assert.ok(expired.run([{ type: 'defeat' }, expire('集意'), basic]).ok);
  assert.equal(expired.observe().erosion, undefined);
});

test('二链小卡倍率、收剑减冷却和初次解放附加与瞬结，三链净增风蚀及双倍终结', () => {
  const s2 = direct(2);
  const collected = s2.run(swords);
  assert.ok(collected.ok);
  assert.deepEqual(
    hits(collected.events.at(-1) ?? []).map(e => e.damageId),
    Array(3).fill(1409021301),
  );
  assert.ok(
    collected.events.flat().some(e => e.type === 'cooldownReduction' && e.group === '此剑以人之名' && e.seconds === 3),
  );
  const transformed = s2.run([burst, basic, basic]);
  assert.ok(transformed.ok);
  assert.equal(s2.observe().erosion?.limit, 6);
  assert.equal(s2.observe().erosion?.stacks, 6);
  assert.equal(instant(transformed.events.flat()).length, 1);
  assert.equal(instant(transformed.events.flat())[0]?.stacks, 6);
  near(mod(hits(transformed.events.at(-1) ?? [])[0], passive, 'damageBonus') ?? 0, 0.6);
  const s3 = direct(3);
  const r = s3.run([burst, ...conviction, burst]);
  assert.ok(r.ok);
  assert.deepEqual(
    instant(r.events.flat()).map(e => e.stacks),
    [3, 3, 4, 5],
  );
  assert.equal(s3.observe().erosion, undefined);
  assert.deepEqual(
    hits(r.events.at(-1) ?? []).map(e => e.damageId),
    Array(7).fill(1409000021),
  );
  assert.ok(hits(r.events.at(-1) ?? []).every(h => mod(h, r2, 'amplification') === 1));
  const heavyOnly = direct(3);
  const heavyResult = heavyOnly.run([burst, heavy, basic]);
  assert.ok(heavyResult.ok);
  assert.equal(instant(heavyResult.events.flat()).length, 1);
  assert.equal(heavyOnly.observe().erosion?.stacks, 5);
});

test('五链生命边界与终结固定回复，六链填满保留与窗口溢出', () => {
  for (const [sequence, hp, after] of [
    [0, 100, 50],
    [0, 40, 40],
    [5, 100, 75],
    [5, 75, 50],
    [5, 60, 50],
    [5, 40, 40],
  ]) {
    const b = createBattle({ character, sequence, hp: { current: hp, max: 100 } });
    assert.ok(b.run([burst]).ok);
    assert.equal(b.observe().hp?.current, after);
    const r = b.run([...conviction, burst]);
    assert.ok(r.ok);
    assert.equal(b.observe().hp?.current, Math.min(100, after + 50));
    assert.ok(!r.events.flat().some(e => e.type === 'heal'));
  }
  const b = direct(6);
  const before = b.run([burst, ...conviction]);
  assert.ok(before.ok);
  const finisher = b.run([burst]);
  assert.ok(finisher.ok);
  assert.equal(b.observe().erosion?.stacks, 6);
  assert.equal(instant(finisher.events.flat()).length, 0);
  assert.ok(
    hits(finisher.events.flat()).every(
      h => mod(h, s6, 'independentMultiplier') === 1.4 && mod(h, r2, 'amplification') === 1,
    ),
  );
  const overflow = b.run([skill]);
  assert.ok(overflow.ok);
  assert.equal(instant(overflow.events.flat())[0]?.stacks, 6);
  assert.equal(b.observe().erosion?.stacks, 6);
  assert.ok(b.run([expire(s6), ready('此剑以人之名')]).ok);
  const after = b.run([skill]);
  assert.ok(after.ok);
  assert.equal(instant(after.events.flat()).length, 0);
});

test('专武五档与实际层数、套装命中后生效和首位去重', () => {
  for (let rank = 1; rank <= 5; rank++) {
    const c = templateCharacter(character);
    assert.ok(c?.weapon);
    c.weapon.resonanceLevel = rank;
    const prepared = prepareCombatant(c, battleTarget(character));
    near(
      prepared.panel.contributions.find(x => x.source === 'weapon_passive' && x.stat === '生命')?.value ?? 0,
      12 + 3 * (rank - 1),
    );
    const b = createBattle({
      character,
      sequence: 0,
      equipment: { weapon: 不屈命定之冠(rank) },
      targetStacks: { 风蚀效应: 1 },
    });
    const noWindow = b.run([heavy]);
    assert.ok(noWindow.ok);
    assert.ok(hits(noWindow.events.flat()).every(h => mod(h, weaponSource, 'amplification') === undefined));
    const armed = b.run([basic]);
    assert.ok(armed.ok);
    near(mod(hits(armed.events.flat())[0], weaponSource, 'defenseIgnore') ?? 0, 0.08 + 0.02 * (rank - 1));
    near(mod(hits(armed.events.flat())[0], weaponSource, 'amplification') ?? 0, 0.2 + 0.05 * (rank - 1));
    assert.ok(b.run([expire(weaponWindow)]).ok);
    const unarmed = b.run([heavy]);
    assert.ok(unarmed.ok);
    assert.ok(hits(unarmed.events.flat()).every(h => mod(h, weaponSource, 'amplification') === undefined));
  }
  const bool = createBattle({ character, targetStates: ['风蚀效应'] });
  const starting = bool.run([basic]);
  assert.ok(starting.ok);
  assert.equal(mod(hits(starting.events.flat())[0], weaponSource, 'amplification'), undefined);
  assert.equal(mod(hits(starting.events.flat())[0], passive, 'damageBonus'), undefined);
  assert.equal(愿戴荣光之旅(4), undefined);
  for (const pieces of [4, 5]) {
    const b = createBattle({
      character,
      sequence: 0,
      equipment: { sonata: 愿戴荣光之旅(pieces) },
      targetStacks: { 风蚀效应: 1 },
    });
    const r = b.run([heavy]);
    assert.ok(r.ok);
    const h = hits(r.events.flat());
    assert.equal(mod(h[0], '愿戴荣光之旅', 'critRate'), undefined);
    assert.equal(mod(h[1], '愿戴荣光之旅', 'critRate'), pieces === 5 ? 0.1 : undefined);
    assert.equal(mod(h[1], '愿戴荣光之旅', 'aeroBonus'), pieces === 5 ? 0.3 : undefined);
    if (pieces === 5) assert.ok(b.run([expire('愿戴荣光之旅')]).ok);
  }
  for (let level = 1; level <= 5; level++) near(共鸣回响芙露德莉斯(level, character).lead[0].value, 0.2);
  const b = createBattle({ character });
  const echo = b.run([execute('共鸣回响·芙露德莉斯')]);
  assert.ok(echo.ok);
  const damage = settleCharacterDamage(character, echo.events);
  assert.equal(damage.hits.length, 9);
  assert.ok(damage.hits.every(h => h.input.attribute === 1024));
  const c = templateCharacter(character);
  assert.ok(c);
  c.echoes.items[0].slot = 1;
  c.echoes.items[1].slot = 0;
  const swapped = prepareCombatant(c, battleTarget(character));
  assert.equal(swapped.equipment.echo, undefined);
  assert.deepEqual(swapped.panel.leadBonuses, []);
  assert.equal(swapped.setup.maxHp, prepareTemplate(character)?.setup.maxHp);
});

test('风主夏空卡提希娅三人实战交互、引爆归属和队伍风蚀上限', () => {
  const team = createTeam([
    { character: 1408 },
    { character: 1407 },
    { character, sequence: 2, passives: ['以心织就颂愿', passive] },
  ]);
  assert.ok(team.act(burst).ok);
  assert.equal(team.observe(1408).resources.弦风息.value, 25);
  assert.ok(readLedger(team.trace).some(e => e.character === 1408 && e.origin === character && e.amount === 25));
  assert.ok(team.swap(1407, 'intro').ok);
  assert.ok(team.act(burst).ok);
  assert.ok(team.swap(character, 'intro').ok);
  assert.equal(team.observe(character).erosion?.limit, 6);
  assert.ok(team.act(burst).ok);
  assert.equal(team.observe(character).erosion?.limit, 9);
  assert.ok(team.act(basic).ok);
  assert.equal(team.observe(character).erosion?.stacks, 6);
  for (let k = 0; k < 3; k++) assert.ok(team.tick(1407, '交响诗·主音').ok);
  assert.equal(team.observe(character).erosion?.stacks, 9);
  assert.equal(team.observe(character).erosion?.source, 1407);
  for (let k = 0; k < 4; k++) assert.ok(team.act(basic).ok);
  const detonation = team.trace.flatMap(s => s.events).find(e => e.type === 'erosionDamage' && e.source === 1407);
  assert.ok(detonation?.type === 'erosionDamage');
  assert.equal(detonation.origin, character);
  assert.equal(detonation.stacks, 9);
  assert.equal(team.observe(character).erosion?.stacks, 8);
  assert.equal(mod(detonation, '和声引风', 'erosionAmplification'), 1);
  const noPassive = createTeam([{ character: 1406 }, { character: 1407 }, { character, sequence: 0, passives: [] }]);
  assert.ok(noPassive.act(burst).ok);
  assert.equal(noPassive.observe(1406).resources.弦风息.value, 0);
});

test('延奏只给登场队友，四链队友实际附加与赞妮转化仍触发，过期清除', () => {
  const party = createTeam([
    { character, sequence: 4, targetStacks: { 风蚀效应: 1 } },
    { character: 1407 },
    { character: 1408 },
  ]);
  assert.ok(!party.observe(character).buffs.some(b => b.source === s4));
  const summer = party.swap(1407, 'intro');
  assert.ok(summer.ok);
  assert.ok(party.observe(character).buffs.some(b => b.source === s4));
  const h = hits(summer.events.flat())[0];
  assert.equal(mod(h, outro, 'aeroAmplification'), 0.175);
  const rover = party.swap(1408, 'normal');
  assert.ok(rover.ok);
  const roverHit = hits(rover.events.flat()).at(-1);
  assert.ok(roverHit);
  assert.equal(mod(roverHit, outro, 'aeroAmplification'), 0.175);
  const returned = party.swap(character, 'normal');
  assert.ok(returned.ok);
  const returnedHit = hits(returned.events.flat()).at(-1);
  assert.ok(returnedHit);
  assert.equal(mod(returnedHit, outro, 'aeroAmplification'), undefined);
  assert.ok(party.expire(character, s4).ok);
  assert.ok(!party.observe(character).buffs.some(b => b.source === s4));
  const converted = createTeam([{ character: 1407 }, { character: 1507 }, { character, sequence: 4 }]);
  assert.ok(converted.act(burst).ok);
  assert.ok(converted.act(execute('交响诗·主音·黄色')).ok);
  assert.equal(converted.observe(1507).ember?.stacks, 1);
  assert.equal(converted.observe(character).frazzle, undefined);
  assert.ok(converted.observe(character).buffs.some(b => b.source === s4));
});

test('队伍后台取消尾击与六链满层窗口对队友生效', () => {
  const team = createTeam([{ character: 1407 }, { character }, { character: 1406 }]);
  assert.ok(team.act(burst).ok);
  assert.ok(team.swap(character, 'normal').ok);
  assert.ok(team.act(burst).ok);
  assert.ok(team.act(basic).ok);
  const tailState = pending('普攻·芙露德莉斯第四段');
  // 普通切入为小卡2，R1重置连段；大卡A1–3后启动A4。
  assert.ok(team.act(basic).ok);
  assert.ok(team.act(basic).ok);
  assert.ok(team.act(start('普攻·芙露德莉斯第四段')).ok);
  assert.ok(team.swap(1406, 'normal').ok);
  const tail = team.tick(character, tailState);
  assert.ok(tail.ok);
  assert.equal(hits(tail.events).length, 5);
  assert.equal(team.observe(character).resources.决意.value, 42);
  assert.ok(team.act(burst).ok);
  assert.equal(team.observe(1406).resources.弦风息.value, 25);

  const capped = createTeam([{ character: 1407 }, { character, sequence: 6 }, { character: 1408 }]);
  assert.ok(capped.act(burst).ok);
  assert.ok(capped.swap(character, 'intro').ok);
  assert.ok(capped.act(burst).ok);
  for (const action of conviction) assert.ok(capped.act(action).ok);
  assert.ok(capped.act(burst).ok);
  assert.equal(capped.observe(character).erosion?.stacks, 6);
  const count = capped.trace.length;
  assert.ok(capped.tick(1407, '交响诗·主音').ok);
  const immediate = instant(capped.trace.slice(count).flatMap(entry => entry.events));
  assert.equal(immediate[0]?.stacks, 6);
  assert.equal(immediate[0]?.origin, 1407);
  assert.equal(capped.observe(character).erosion?.stacks, 6);
  assert.ok(capped.expire(character, s6).ok);
  const expired = capped.trace.length;
  assert.ok(capped.tick(1407, '交响诗·主音').ok);
  assert.equal(instant(capped.trace.slice(expired).flatMap(entry => entry.events)).length, 0);
});

test('六链满层A5双结算与终结的独立乘区，化大后小卡尾击仍是小卡来源', () => {
  const prepared = prepareTemplate(character);
  assert.ok(prepared);
  const b = createBattle({
    character,
    sequence: 6,
    level: 90,
    targetStacks: { 风蚀效应: 3 },
    equipment: prepared.equipment,
    passives: prepared.passives,
  });
  const full = b.run([burst, ...normals(4)]);
  assert.ok(full.ok);
  assert.equal(b.observe().erosion?.stacks, 6);
  const fifth = b.run([basic]);
  assert.ok(fifth.ok);
  assert.deepEqual(
    instant(fifth.events.flat()).map(e => e.stacks),
    [6, 6],
  );
  assert.equal(b.observe().erosion?.stacks, 6);
  assert.ok(instant(fifth.events.flat()).every(e => mod(e, s6, 'independentMultiplier') === undefined));
  assert.ok(b.run([skill, basic, basic, skill]).ok);
  const finisher = b.run([burst]);
  assert.ok(finisher.ok);
  const settled = settleCharacterDamage(character, finisher.events, prepared.setup);
  assert.deepEqual(settled.unresolved, []);
  assert.equal(settled.hits.length, 7);
  for (const h of settled.hits) {
    near(h.damage.amplificationMultiplier, 2.2);
    near(h.damage.independentMultiplier, 1.4);
    assert.equal(mod(h.event, r2, 'amplification'), 1);
  }
  const smallTail = direct(6);
  assert.ok(smallTail.run([...normals(3), start('普攻·卡提希娅第四段'), burst, ...normals(3)]).ok);
  const tail = smallTail.run([tick(pending('普攻·卡提希娅第四段'))]);
  assert.ok(tail.ok);
  assert.ok(
    hits(tail.events.flat()).every(
      h =>
        h.node === 1 &&
        mod(h, s6, 'independentMultiplier') === undefined &&
        mod(h, `${s1}·30`, 'critDamage') === undefined,
    ),
  );
});
