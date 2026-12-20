import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createBattle,
  createTeam,
  readLedger,
  settleCharacterDamage,
  type BattleEvent,
  type BattleOptions,
  type Input,
} from '../../../index.ts';
import { prepareCombatant } from '../../../builds/combatant.ts';
import { templateCharacter, battleTarget } from '../../../builds/templates.ts';
import { 焰痕 } from '../../../weapons/长刃/焰痕/index.ts';
import { 奔狼燎原之焰 } from '../../../sonatas/奔狼燎原之焰/index.ts';
import { 荣耀狮像 } from '../../../echoes/荣耀狮像/index.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { rates, hitEnergy } from './data.ts';

const character = 1207;
const input = (input: Input) => ({ type: 'input' as const, input });
const execute = (action: string) => ({ type: 'execute' as const, action });
const tick = (state: string) => ({ type: 'periodicTick' as const, state });
const ready = (group: string) => ({ type: 'cooldownReady' as const, group });
const expire = (state: string) => ({ type: 'stateExpired' as const, state });
const start = (action: string) => execute(`${action}·起手`);
const pending = (action: string) => `${action}·待命中`;
const basic = input('basicAttack'),
  heavy = input('heavyAttack'),
  skill = input('resonanceSkill'),
  burst = input('liberation');
const jump = input('jump'),
  dodge = input('dodge'),
  land = input('land');
const normals = (n: number) => Array<typeof basic>(n).fill(basic);
const cycle = [burst, basic, ...normals(4), skill];
const echo = execute('荣耀狮像');
const e1 = '围猎',
  e2 = '凶噬',
  e3 = '破敌',
  e4 = '狼舞的决意',
  extreme = '狼舞的决意·极';
const hunt = '追猎',
  glory = '荣光',
  assist = '此刻，让火焰延燃赛场';
const outro = '搭档啊，与我并肩',
  strongIntro = '你无法逃离！';
const passives = ['记住我的名字', '胜利为我呼嚎'];
const b = (sequence = 0, options: Partial<BattleOptions> = {}) =>
  createBattle({ character, sequence, passives, ...options });
const hits = (events: readonly BattleEvent[]) => events.filter(e => e.type === 'hit');
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const mod = (
  e: { modifiers: readonly { source: string; stat: string; value: number }[] },
  source: string,
  stat: string,
) => e.modifiers.find(m => m.source === source && m.stat === stat)?.value;

test('公开单ID默认配装、目标级别、逐击与赛点估测目录、换装重放', async () => {
  const tool = combatTool(toolText('zh'));
  const queried = await tool.execute({ character });
  const build = queried.build;
  assert.ok(build);
  assert.equal(build.source, 'template');
  assert.equal(build.sequence, 0);
  assert.deepEqual(build.passives, passives);
  assert.deepEqual(build.weapon, { id: 21010036, level: 90, breach: 6, rank: 1 });
  assert.deepEqual(
    build.slots?.map(slot => [slot.cost, ...slot.mainStats.map(stat => stat.value)]),
    [
      [4, '22%', '150'],
      [3, '30%', '100'],
      [3, '30%', '100'],
      [1, '18%', '2280'],
      [1, '18%', '2280'],
    ],
  );
  const dual = [
    ['暴击', '8.1%'],
    ['暴击伤害', '16.2%'],
  ];
  assert.deepEqual(
    build.slots?.map(slot => slot.subStats.map(stat => [stat.name, stat.value])),
    [
      dual,
      [...dual, ['共鸣解放伤害加成', '8.6%']],
      [...dual, ['共鸣解放伤害加成', '8.6%']],
      [...dual, ['攻击', '8.6%']],
      [...dual, ['攻击', '8.6%']],
    ],
  );
  assert.ok(build.slots?.every(slot => slot.level === 25 && slot.quality === 5 && slot.sonata?.id === 18));
  assert.deepEqual(build.panel.gaps, []);
  assert.deepEqual(build.panel.excluded, []);
  assert.deepEqual(build.panel.leadBonuses, [
    { stat: '热熔伤害加成', value: 12 },
    { stat: '共鸣解放伤害加成', value: 12 },
  ]);
  assert.equal(build.setup.attack, 2075);
  near(build.setup.critRate, 0.755);
  near(build.setup.critDamage, 2.796);
  near(build.setup.fusionBonus ?? 0, 0.7);
  near(build.setup.typeBonus?.liberation ?? 0, 0.172);
  const catalogs = queried.catalog?.filter(e => e.action === '空中攻击第一段' && e.hitIndex === 0);
  assert.deepEqual(
    catalogs?.map(e => [e.state, e.amount]),
    [
      [undefined, 5.5],
      ['赛点沸腾', 33],
    ],
  );
  const steps = [skill, skill, burst, basic, echo, ...normals(4), skill, tick('荣光之戟')];
  const result = await tool.execute({ character, steps, compareEcho: { slot: 2, mainStat: '攻击' } });
  assert.ok(result.ok);
  assert.deepEqual(result.damage?.unresolved, []);
  assert.equal(result.damage?.hits.length, 26);
  near(result.damage?.totalExpected ?? 0, 193539.05532914665);
  assert.ok(result.comparison?.total);
  assert.equal(result.state.resources.狼焰.value, 0);
  assert.equal(result.state.resources.狼焰.max, 100);
  assert.equal(result.state.resources.狼焰.confidence, 'confirmed');
  assert.equal(result.state.resources.狼魂.value, 0);
  for (const h of result.damage?.hits ?? []) {
    if (h.event.type !== 'hit') continue;
    const event = h.event;
    assert.ok(event.damageId !== undefined && event.damageId in hitEnergy);
    near(h.input.multiplier, rates[event.node][event.damageId][9] / 10000);
    near(mod(event, '荣耀狮像', 'fusionBonus') ?? 0, 0.12);
    if (event.damageType === 'liberation') near(mod(event, '荣耀狮像', 'liberationBonus') ?? 0, 0.12);
  }
  assert.ok(
    result.trace.some(step => step.ledger.some(e => e.resource === '狼焰' && e.beforeMax === 100 && e.afterMax === 50)),
  );
  assert.ok(
    result.estimates.every(e => e.state === '赛点沸腾' && e.hitIndex !== undefined && e.basis.includes('hitIndex')),
  );
  assert.equal(result.trace.at(-1)?.action, '荣光之戟');
  const common = await tool.execute({ character, targetRank: 'common', steps: [burst] });
  const boss = await tool.execute({ character, targetRank: 'calamity', steps: [burst] });
  const elite = await tool.execute({ character, targetRank: 'elite', steps: [burst] });
  assert.ok(common.ok && boss.ok && elite.ok);
  near(common.damage?.totalExpected ?? 0, elite.damage?.totalExpected ?? 0);
  assert.ok((boss.damage?.totalExpected ?? 0) > (common.damage?.totalExpected ?? 0));
  const hit = boss.damage?.hits[0].event;
  assert.ok(hit);
  assert.equal(mod(hit, hunt, 'fusionBonus'), 0.1);
  assert.equal(mod(hit, glory, 'fusionResistance'), -0.03);
  await assert.rejects(tool.execute({ character, targetRank: 'invalid' }));
});

test('地面连段、白光派生、空连保留、长围猎、空中切入及冲刺星灭', () => {
  const standard = b();
  assert.ok(standard.run(normals(3)).ok);
  assert.equal(standard.observe().inputs.basicAttack, '普攻第四段');
  assert.ok(standard.run([execute('空中攻击第一段·白光衔接'), land, jump, basic]).ok);
  assert.equal(standard.observe().inputs.basicAttack, '空中攻击第三段');
  assert.ok(standard.run([basic, dodge, basic, basic]).ok);
  assert.equal(standard.observe().inputs.basicAttack, '普攻第二段');
  const a = b();
  assert.equal(a.run([execute('空中攻击第一段·白光衔接')]).ok, false);
  assert.ok(a.run([execute('围猎·长按'), basic, heavy, basic]).ok);
  assert.equal(a.observe().inputs.basicAttack, '普攻第二段');
  const cuts = b();
  assert.ok(cuts.run([input('swapOut'), input('swapIn')]).ok);
  assert.equal(cuts.observe().inputs.basicAttack, '普攻第三段');
  assert.ok(cuts.run([input('swapOut'), execute('空中切入')]).ok);
  assert.equal(cuts.observe().inputs.basicAttack, '空中攻击第二段');
  assert.ok(cuts.run([input('swapOut'), input('intro')]).ok);
  assert.ok(
    cuts.observe().inputs.basicAttack === '空中攻击第三段' || cuts.observe().inputs.basicAttack === '空中攻击·焰袭',
  );
  const sprint = b();
  assert.ok(sprint.run([{ type: 'sprint' }, skill, basic]).ok);
  assert.equal(sprint.observe().inputs.basicAttack, '普攻第二段');
  assert.ok(sprint.run([{ type: 'dodgeSuccess' }, basic]).ok);
  assert.equal(sprint.observe().inputs.basicAttack, '普攻第二段');
  const no = b(0, { passives: [] });
  assert.equal(no.run([{ type: 'sprint' }]).ok, false);
  assert.equal(no.observe().inputs.basicAttack, '普攻第一段');
});

test('狼焰与狼魂共享100回路上限，消耗、10秒刷新返还和满资源派生', () => {
  const a = b(0, { resources: { 狼焰: 100 } });
  assert.ok(a.run([heavy]).ok);
  assert.deepEqual(
    [a.observe().resources.狼焰.max, a.observe().resources.狼焰.value, a.observe().resources.狼魂.value],
    [50, 50, 1],
  );
  assert.equal(a.observe().inputs.basicAttack, '重击·锐爪');
  assert.ok(a.run([basic]).ok);
  assert.deepEqual(
    [a.observe().resources.狼焰.max, a.observe().resources.狼焰.value, a.observe().resources.狼魂.value],
    [0, 0, 2],
  );
  const over = a.run([basic]);
  assert.ok(over.ok);
  assert.equal(a.observe().resources.狼焰.value, 0);
  assert.equal(a.observe().inputs.resonanceSkill, e4);
  assert.ok(a.run([expire('狼魂持续')]).ok);
  assert.deepEqual(
    [a.observe().resources.狼焰.max, a.observe().resources.狼焰.value, a.observe().resources.狼魂.value],
    [100, 100, 0],
  );
  const returned = b(0, { resources: { 狼焰: 70 } });
  assert.ok(returned.run([heavy]).ok);
  assert.equal(returned.observe().resources.狼焰.value, 20);
  assert.ok(returned.run([expire('狼魂持续')]).ok);
  assert.equal(returned.observe().resources.狼焰.value, 70);
  const low = b();
  assert.equal(low.run([execute('重击·狼咬')]).ok, false);
  assert.ok(low.run([heavy]).ok);
  assert.equal(low.observe().resources.狼魂.value, 0);
  const natural = b(0, { resources: { 狼焰: 100 } });
  assert.ok(natural.run([heavy, basic, skill]).ok);
  assert.equal(natural.observe().resources.狼焰.max, 100);
  assert.equal(natural.observe().resources.狼焰.value, 0);
  assert.ok(!natural.observe().states.includes('狼魂持续'));
});

test('围猎标记及凶噬倍率、独立到期、击败重置真实冷却', () => {
  const a = b();
  assert.ok(a.run([skill]).ok);
  assert.equal(a.observe().inputs.resonanceSkill, e2);
  const hit = a.run([skill]);
  assert.ok(hit.ok);
  assert.equal(hits(hit.events.flat())[0].damageId, 120760211);
  assert.ok(a.observe().cooldowns.includes(e1));
  const killed = a.run([{ type: 'defeat' }]);
  assert.ok(killed.ok);
  assert.ok(
    killed.events.flat().some(e => e.type === 'cooldown' && e.group === e1 && !e.active && e.source === 'defeat'),
  );
  assert.ok(!a.observe().states.includes('围猎·标记'));
  assert.equal(a.observe().inputs.resonanceSkill, e1);
  assert.ok(a.run([skill, { type: 'defeat' }, skill]).ok);
  assert.equal(a.observe().inputs.resonanceSkill, e2);
  assert.ok(a.run([expire('围猎·标记'), skill]).ok);
  const expired = b();
  assert.ok(expired.run([skill, expire('围猎·标记')]).ok);
  assert.equal(expired.run([{ type: 'defeat' }]).ok, false);
  const normal = expired.run([skill]);
  assert.ok(normal.ok);
  assert.equal(hits(normal.events.flat())[0].damageId, 120760201);
  const locked = b(0, { passives: [] });
  assert.ok(locked.run([skill, skill, { type: 'defeat' }]).ok);
  assert.ok(locked.observe().cooldowns.includes(e1));
  assert.ok(!locked.observe().states.includes('围猎·标记'));
  const window = b();
  assert.ok(window.run([skill, expire('凶噬可用')]).ok);
  assert.equal(window.run([skill]).ok, false);
  assert.ok(window.run([ready(e1), skill, input('swapOut')]).ok);
  assert.ok(window.observe().cooldowns.includes(e1));
});

test('R后破敌五秒窗口、赛点倍率与过期、普通与极狼舞互斥', () => {
  const plain = b();
  const normal = plain.run([jump, basic, basic]);
  assert.ok(normal.ok);
  near(plain.observe().resources.狼焰.value, 17);
  const a = b(0, { resources: { 狼焰: 100 } });
  assert.ok(a.run([heavy, burst]).ok);
  assert.equal(a.observe().resources.狼魂.value, 0);
  assert.equal(a.observe().resources.狼焰.value, 100);
  assert.equal(a.observe().inputs.basicAttack, e3);
  assert.equal(a.observe().inputs.resonanceSkill, e3);
  const special = a.run([basic, basic, basic]);
  assert.ok(special.ok);
  assert.equal(a.observe().resources.狼焰.value, 100);
  assert.ok(special.estimates.some(e => e.action === '空中攻击第一段' && e.state === '赛点沸腾' && e.amount === 33));
  assert.equal(a.run([skill]).ok, false);
  assert.ok(a.run([basic, basic]).ok);
  assert.equal(a.observe().inputs.resonanceSkill, extreme);
  const final = a.run([skill]);
  assert.ok(final.ok);
  assert.equal(hits(final.events.flat())[0].damageId, 120751301);
  assert.ok(!a.observe().states.includes('赛点沸腾'));
  const noE3 = b();
  assert.ok(noE3.run([burst, expire('破敌可用')]).ok);
  assert.equal(noE3.observe().inputs.resonanceSkill, e1);
  assert.equal(noE3.run([execute(e3)]).ok, false);
  const time = b();
  assert.ok(time.run([burst, skill, basic, basic, basic, basic, expire('赛点沸腾')]).ok);
  assert.equal(time.observe().inputs.resonanceSkill, e4);
});

test('取消后的尾击回放使用当前赛点、原击序及估测，重复tick失败无副作用', () => {
  const a = b();
  assert.ok(a.run([burst, basic, basic, start('空中攻击第二段'), expire('赛点沸腾')]).ok);
  const residual = a.run([tick(pending('空中攻击第二段'))]);
  assert.ok(residual.ok);
  assert.deepEqual(
    hits(residual.events.flat()).map(h => h.damageId),
    [120740201, ...Array(4).fill(120740202)],
  );
  assert.ok(residual.estimates.some(e => e.action === '空中攻击第二段' && e.state === undefined && e.hitIndex === 4));
  near(a.observe().resources.狼焰.value, 44.5);
  const before = a.observe();
  assert.equal(a.run([tick(pending('空中攻击第二段'))]).ok, false);
  assert.deepEqual(a.observe(), before);
  const air = b(0, { resources: { 狼焰: 100 } });
  assert.ok(air.run([jump, basic, basic, start('空中攻击·焰袭'), dodge, basic, basic]).ok);
  const tail = air.run([tick(pending('空中攻击·焰袭'))]);
  assert.ok(tail.ok);
  assert.equal(hits(tail.events.flat()).length, 2);
  assert.equal(air.observe().resources.狼魂.value, 1);
  const landed = b(0, { resources: { 狼焰: 100 } });
  assert.ok(landed.run([jump, basic, basic, start('空中攻击·焰袭'), tick(pending('空中攻击·焰袭'))]).ok);
  assert.equal(landed.observe().inputs.basicAttack, '重击·锐爪');
  assert.ok(landed.run([basic]).ok);
  const c = b(4);
  assert.ok(c.run([burst, basic, ...normals(4), start(extreme), input('swapOut')]).ok);
  const delayed = c.run([tick(pending(extreme))]);
  assert.ok(delayed.ok);
  assert.deepEqual(
    hits(delayed.events.flat()).map(e => e.damageId),
    [120751311, ...Array(4).fill(120751312), 120751313],
  );
});

test('追猎强化、荣光与脱离分别结束，强化变奏不享已清除Buff，六链保留且仅一次', () => {
  for (const seq of [0, 3, 5, 6]) {
    const a = b(seq);
    assert.ok(a.run([burst, input('swapOut'), { type: 'partyIntro' }]).ok);
    assert.equal(a.observe().resources.追猎强化.value, 1);
    const h = a.observe().buffs.find(x => x.source === hunt && x.stat === 'attackPercent');
    near(h?.value ?? 0, 0.12);
    assert.ok(a.run([{ type: 'partyIntro' }]).ok);
    assert.equal(a.run([{ type: 'partyIntro' }]).ok, false);
    assert.equal(a.observe().resources.追猎强化.value, 2);
    assert.equal(a.observe().inputs.intro, strongIntro);
    const returned = a.run([input('intro')]);
    assert.ok(returned.ok);
    const hit = hits(returned.events.flat())[0];
    assert.equal(hit.damageId, seq >= 3 ? 120780111 : 120780101);
    assert.equal(mod(hit, hunt, 'attackPercent'), seq === 6 ? 0.18 : undefined);
    assert.equal(mod(hit, glory, 'fusionResistance'), seq === 6 ? -0.15 : undefined);
    assert.equal(mod(hit, '胜利让掌声喝彩', 'liberationBonus'), seq >= 5 ? 0.15 : undefined);
    assert.equal(mod(hit, '致那最闪耀的焰星', 'defenseIgnore'), seq === 6 ? 0.3 : undefined);
    assert.equal(a.observe().states.includes(hunt), seq === 6);
    assert.equal(a.observe().states.includes(glory), seq === 6);
    assert.ok(a.observe().states.includes('自动脱离受击'));
    if (seq === 6) {
      assert.ok(a.run([input('swapOut')]).ok);
      assert.equal(a.run([{ type: 'partyIntro' }]).ok, false);
      assert.equal(a.observe().inputs.intro, '你在看哪里？');
    }
  }
  const a = b();
  assert.ok(a.run([burst, expire(glory), input('swapOut'), { type: 'partyIntro' }, expire(hunt)]).ok);
  assert.equal(a.observe().resources.追猎强化.value, 0);
  assert.equal(a.observe().inputs.intro, '你在看哪里？');
  assert.ok(a.observe().states.includes('自动脱离受击'));
});

test('热熔队伍实际人数、目标级别、普通与三链追猎及荣光，对队友按属性结算', () => {
  for (const [sequence, ally, rank, bonus, resistance] of [
    [0, 1205, 'overlord', 0.2, -0.15],
    [0, 1102, 'overlord', 0.1, -0.06],
    [0, 1205, 'common', undefined, -0.15],
    [3, 1102, 'calamity', 0.2, -0.15],
  ] as const) {
    const team = createTeam([
      { character, sequence, passives, targetRank: rank },
      { character: 1206 },
      { character: ally },
    ]);
    assert.ok(team.act(burst).ok);
    const entry = team.swap(1206, 'intro');
    assert.ok(entry.ok);
    const h = hits(entry.events.flat())[0];
    assert.equal(mod(h, hunt, 'fusionBonus'), bonus);
    near(mod(h, glory, 'fusionResistance') ?? 0, resistance);
    near(mod(h, hunt, 'attackPercent') ?? 0, 0.12);
    near(mod(h, outro, 'fusionAmplification') ?? 0, 0.2);
    assert.ok(team.swap(ally, 'intro').ok);
    const returned = team.swap(character, 'intro');
    assert.ok(returned.ok);
    assert.equal(hits(returned.events.flat())[0].damageId, sequence >= 3 ? 120780111 : 120780101);
    assert.ok(!team.observe(character).states.includes(hunt));
  }
  assert.throws(
    () =>
      createTeam([{ character, targetRank: 'common' }, { character: 1206, targetRank: 'elite' }, { character: 1205 }]),
    /invalid_target_rank/,
  );
  const no = b(0, { passives: [] });
  const result = no.run([burst]);
  assert.ok(result.ok);
  assert.equal(mod(hits(result.events.flat())[0], glory, 'fusionResistance'), undefined);
});

test('狼舞切出后队友解放一次协助，普通技能不触发，命中归属及热熔延奏普攻加深', () => {
  const team = createTeam([{ character }, { character: 1206 }, { character: 1205 }]);
  for (const step of cycle) assert.ok(team.act(step).ok);
  assert.ok(team.swap(1206, 'intro').ok);
  assert.ok(team.act(basic).ok);
  assert.ok(!team.trace.flatMap(step => step.events).some(e => e.type === 'hit' && e.action === assist));
  const before = team.trace.length;
  assert.ok(team.act(burst).ok);
  const steps = team.trace.slice(before);
  const h = hits(steps.flatMap(s => s.events)).filter(e => e.action === assist);
  assert.equal(h.length, 2);
  assert.ok(h.every(e => e.source === character && e.damageType === 'resonanceSkill' && !e.coordinated));
  assert.deepEqual(
    h.map(e => e.damageId),
    [120790202, 120790203],
  );
  const castStep = steps.findIndex(s => s.events.some(e => e.type === 'cast'));
  const assistStep = steps.findIndex(s => s.events.some(e => e.type === 'hit' && e.source === character));
  const brantHit = steps.findIndex(s => s.events.some(e => e.type === 'hit' && e.source === 1206));
  assert.ok(castStep < assistStep && assistStep < brantHit);
  const buffed = team.act(basic);
  assert.ok(buffed.ok);
  const hit = hits(buffed.events)[0];
  assert.equal(mod(hit, outro, 'fusionAmplification'), 0.2);
  assert.equal(mod(hit, outro, 'amplification'), 0.25);
  assert.equal(mod(hit, '焰痕·热熔', 'fusionBonus'), 0.24);
  assert.equal(mod(hit, '奔狼燎原之焰', 'fusionBonus'), 0.15);
  assert.ok(team.swap(1205, 'intro').ok);
  const next = team.act(burst);
  assert.ok(next.ok);
  assert.ok(!next.events.some(e => e.type === 'hit' && e.action === assist));
  const expired = createTeam([{ character }, { character: 1206 }, { character: 1205 }]);
  for (const step of cycle) assert.ok(expired.act(step).ok);
  assert.ok(expired.swap(1206, 'normal').ok);
  assert.ok(expired.expire(character, '狼舞·滞场').ok);
  assert.ok(expired.act(burst).ok);
  assert.ok(!expired.trace.flatMap(step => step.events).some(e => e.type === 'hit' && e.action === assist));
});

test('自动脱离三次、地面成功闪避、空中无闪反、队伍共享及一链免疫', () => {
  const a = b();
  assert.ok(a.run([burst, { type: 'damageTaken' }]).ok);
  assert.equal(a.observe().resources.自动脱离剩余次数.value, 2);
  assert.equal(a.observe().inputs.basicAttack, e3);
  assert.ok(a.run([expire('破敌可用'), { type: 'damageTaken' }]).ok);
  assert.equal(a.observe().inputs.basicAttack, '闪避反击');
  assert.ok(a.run([jump, { type: 'damageTaken' }]).ok);
  assert.equal(a.observe().resources.自动脱离剩余次数.value, 0);
  assert.equal(a.observe().inputs.basicAttack, '空中攻击第一段');
  assert.equal(a.run([{ type: 'damageTaken' }]).ok, false);
  const team = createTeam([{ character }, { character: 1205 }, { character: 1206 }]);
  assert.ok(team.act(burst).ok);
  assert.ok(team.swap(1205, 'normal').ok);
  const hit = team.act({ type: 'damageTaken' });
  assert.ok(hit.ok);
  assert.ok(hit.events.some(e => e.type === 'dodgeSuccess'));
  assert.equal(team.observe(character).resources.自动脱离剩余次数.value, 2);
  assert.ok(team.expire(character, '自动脱离受击').ok);
  assert.equal(team.observe(character).resources.自动脱离剩余次数.value, 0);
  for (const sequence of [0, 1]) {
    const a = b(sequence);
    assert.ok(a.run(cycle).ok);
    assert.ok(a.run([{ type: 'damageTaken' }]).ok);
    assert.equal(a.observe().states.includes('狼舞·滞场'), sequence === 1);
  }
});

test('一二四六链的自增益、团队叠层、极倍率、无视防御及凶噬回能间隔', () => {
  for (const sequence of [0, 1, 2, 4, 6]) {
    const a = b(sequence);
    const first = a.run([burst]);
    assert.ok(first.ok);
    assert.equal(mod(hits(first.events.flat())[0], '看那无名之人', 'critRate'), sequence >= 1 ? 0.2 : undefined);
    assert.equal(
      mod(hits(first.events.flat())[0], '致那最闪耀的焰星', 'defenseIgnore'),
      sequence >= 6 ? 0.3 : undefined,
    );
    assert.ok(a.run([basic, ...normals(4)]).ok);
    const final = a.run([skill]);
    assert.ok(final.ok);
    const h = hits(final.events.flat())[0];
    assert.equal(h.damageId, sequence >= 4 ? 120751311 : 120751301);
    assert.equal(mod(h, '所处皆为猎场', 'fusionBonus'), sequence >= 2 ? 0.4 : undefined);
  }
  const six = b(6);
  assert.ok(six.run([skill, skill]).ok);
  assert.equal(six.observe().resources.狼焰.value, 100);
  assert.ok(six.observe().cooldowns.includes('致那最闪耀的焰星'));
  assert.ok(six.run([heavy, basic, skill]).ok);
  assert.equal(six.observe().inputs.resonanceSkill, e1);
  assert.ok(six.run([ready(e1), skill, skill]).ok);
  assert.equal(six.observe().resources.狼焰.value, 30);
  assert.ok(six.run([ready(e1), ready('致那最闪耀的焰星'), skill, skill]).ok);
  assert.equal(six.observe().resources.狼焰.value, 100);
});

test('焰痕五档、重击命中延长一次、队伍热熔增益和到期，套装及声骸', () => {
  for (let rank = 1; rank <= 5; rank++) {
    const template = templateCharacter(character);
    assert.ok(template?.weapon);
    template.weapon.resonanceLevel = rank;
    const prepared = prepareCombatant(template, battleTarget(character));
    near(
      prepared.panel.contributions.find(x => x.source === 'weapon_passive' && x.stat === '攻击')?.value ?? 0,
      12 + 3 * (rank - 1),
    );
    const a = b(0, { equipment: { weapon: 焰痕(rank) } });
    assert.ok(a.run([heavy]).ok);
    assert.equal(a.observe().buffs.length, 0);
    const armed = a.run([burst, heavy]);
    assert.ok(armed.ok);
    const expected = 0.24 + 0.06 * (rank - 1);
    const first = hits(armed.events[0])[0];
    near(mod(first, '焰痕', 'liberationBonus') ?? 0, expected);
    const extend = armed.events.flat().filter(e => e.type === 'equipment' && e.extensionSeconds !== undefined);
    assert.equal(extend.length, 1);
    assert.ok(extend[0].type === 'equipment');
    assert.equal(extend[0].seconds, 10);
    near(a.observe().buffs.find(x => x.source === '焰痕·热熔')?.value ?? 0, expected);
    const noExtend = a.run([heavy]);
    assert.ok(noExtend.ok);
    assert.ok(!noExtend.events.flat().some(e => e.type === 'equipment' && e.extensionSeconds !== undefined));
    assert.ok(a.run([expire('焰痕·共鸣解放'), expire('焰痕·热熔')]).ok);
    const no = a.run([heavy]);
    assert.ok(no.ok);
    assert.ok(!a.observe().buffs.some(x => x.source === '焰痕·热熔'));
  }
  assert.equal(奔狼燎原之焰(4), undefined);
  for (const pieces of [4, 5]) {
    const a = b(0, { equipment: { sonata: 奔狼燎原之焰(pieces) } });
    const hit = a.run([burst]);
    assert.ok(hit.ok);
    assert.equal(mod(hits(hit.events.flat())[0], '奔狼燎原之焰', 'fusionBonus'), pieces === 5 ? 0.15 : undefined);
    assert.equal(mod(hits(hit.events.flat())[0], '奔狼燎原之焰', 'liberationBonus'), pieces === 5 ? 0.2 : undefined);
    if (pieces === 5) {
      assert.ok(a.run([expire('奔狼燎原之焰')]).ok);
      assert.ok(!a.observe().buffs.some(buff => buff.source === '奔狼燎原之焰'));
    }
  }
  for (let level = 1; level <= 5; level++) {
    const e = 荣耀狮像(level);
    near(e.multiplier, [0.456, 0.5472, 0.6384, 0.7296, 0.8208][level - 1]);
    near(e.castPeriodic.tickHit.multiplier, [1.064, 1.2768, 1.4896, 1.7024, 1.9152][level - 1]);
  }
  const c = templateCharacter(character);
  assert.ok(c);
  c.echoes.items[0].slot = 1;
  c.echoes.items[1].slot = 0;
  const changed = prepareCombatant(c, battleTarget(character));
  assert.equal(changed.equipment.echo, undefined);
  assert.deepEqual(changed.panel.leadBonuses, []);
  const team = createTeam([{ character }, { character: 1206 }, { character: 1205 }]);
  assert.ok(team.act(echo).ok);
  assert.equal(team.observe(character).equipment?.charges, 0);
  assert.ok(team.swap(1206, 'normal').ok);
  const delayed = team.tick(character, '荣光之戟');
  assert.ok(delayed.ok);
  assert.ok(delayed.events.some(e => e.type === 'echoHit' && e.damageId === 28002802 && e.source === character));
  assert.equal(team.observe(character).equipment?.charges, 0);
  assert.equal(team.tick(character, '荣光之戟').ok, false);
  assert.ok(
    readLedger(team.trace).some(e => e.character === character && e.source === 'echo:荣耀狮像' && e.base === 2.66),
  );
});

test('热熔无视抗性不改变非热熔结算，声骸后击按届时增益且不重施', () => {
  const team = createTeam([{ character }, { character: 1102 }, { character: 1206 }]);
  assert.ok(team.act(burst).ok);
  const cold = team.swap(1102, 'intro');
  assert.ok(cold.ok);
  const damage = settleCharacterDamage(1102, [cold.events]);
  assert.deepEqual(damage.unresolved, []);
  assert.ok(damage.hits.every(h => h.input.resistance === 0.1));
  const e = createBattle({ character });
  assert.ok(e.run([echo, burst]).ok);
  const delayed = e.run([tick('荣光之戟')]);
  assert.ok(delayed.ok);
  const hit = delayed.events.flat().find(e => e.type === 'echoHit');
  assert.ok(hit?.type === 'echoHit');
  assert.equal(mod(hit, hunt, 'fusionBonus'), 0.1);
  assert.equal(mod(hit, glory, 'fusionResistance'), -0.03);
  assert.ok(!delayed.events.flat().some(e => e.type === 'cast'));
});

test('队友按解放键化身普攻不触发协助，真正解放才触发', () => {
  const team = createTeam([{ character: 1409 }, { character }, { character: 1206 }]);
  assert.ok(team.act(burst).ok);
  assert.ok(team.swap(character, 'normal').ok);
  for (const step of cycle) assert.ok(team.act(step).ok);
  assert.ok(team.swap(1409, 'normal').ok);
  const before = team.trace.length;
  assert.ok(team.act(burst).ok);
  assert.ok(!hits(team.trace.slice(before).flatMap(step => step.events)).some(e => e.action === assist));
  assert.ok(team.observe(character).states.includes('狼舞·滞场'));
  assert.ok(team.swap(1206, 'normal').ok);
  const trigger = team.trace.length;
  assert.ok(team.act(burst).ok);
  assert.equal(hits(team.trace.slice(trigger).flatMap(step => step.events)).filter(e => e.action === assist).length, 2);
});

test('指定视频单人二轮手法，未使用赛点时正常E与白光空连积满再施放普通狼舞', () => {
  const a = b();
  const second = [
    execute('围猎·长按'),
    ...normals(3),
    dodge,
    basic,
    basic,
    skill,
    basic,
    basic,
    execute('空中攻击第一段·白光衔接'),
    basic,
    basic,
    basic,
    skill,
  ];
  const result = a.run([...cycle, ...second]);
  assert.ok(result.ok);
  const casts = result.events
    .flat()
    .filter(e => e.type === 'cast')
    .map(e => e.action);
  assert.equal(casts[6], extreme);
  assert.equal(casts.at(-1), e4);
  assert.equal(a.observe().resources.狼焰.value, 0);
  assert.equal(a.observe().resources.狼魂.value, 0);
  assert.ok(result.estimates.some(e => e.action === '空中攻击第二段' && e.state === undefined));
  assert.ok(result.estimates.some(e => e.action === '空中攻击第二段' && e.state === '赛点沸腾'));
});
