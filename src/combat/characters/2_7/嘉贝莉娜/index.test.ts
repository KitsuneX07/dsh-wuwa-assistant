import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createBattle,
  createTeam,
  prepareTemplate,
  settleCharacterDamage,
  type BattleEvent,
  type BattleOptions,
  type Input,
  type Command,
} from '../../../index.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { 光影双生 } from '../../../weapons/佩枪/光影双生/index.ts';
import { 焚羽猎魔之影 } from '../../../sonatas/焚羽猎魔之影/index.ts';
import { 蚀脊龙 } from '../../../echoes/蚀脊龙/index.ts';
import { 梦魇赫卡忒 } from '../../../echoes/梦魇·赫卡忒/index.ts';
import { rates, hitEnergy } from './data.ts';

const character = 1208;
const passives = ['誓猎', '食罪'];
const input = (input: Input) => ({ type: 'input' as const, input });
const execute = (action: string) => ({ type: 'execute' as const, action });
const expired = (state: string) => ({ type: 'stateExpired' as const, state });
const ready = (group: string) => ({ type: 'cooldownReady' as const, group });
const basic = input('basicAttack');
const heavy = input('heavyAttack');
const skill = input('resonanceSkill');
const burst = input('liberation');
const dodge = input('dodge');
const echo = execute('蚀脊龙');
const tail = '炽天猎杀第五段·爆炸待命中';
const build = (options: Partial<BattleOptions> = {}) => createBattle({ character, sequence: 0, passives, ...options });
const hits = (events: readonly BattleEvent[]) => events.filter(e => e.type === 'hit');
const mod = (
  event: { modifiers: readonly { source: string; stat: string; value: number }[] },
  source: string,
  stat: string,
) => event.modifiers.find(m => m.source === source && m.stat === stat)?.value;
const run = (b: ReturnType<typeof build>, steps: readonly Command[]) => {
  const result = b.run(steps);
  assert.ok(result.ok, JSON.stringify(result));
  return result.events;
};
const near = (actual: number | undefined, expected: number) =>
  assert.ok(actual !== undefined && Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

test('公开工具默认模板34311、槽位、常驻数值、固定热熔普攻与声骸伤害窗口', async () => {
  const tool = combatTool(toolText('zh'));
  const r = await tool.execute({ character, steps: [basic, dodge, basic, echo, basic] });
  assert.ok(r.ok && r.build && r.damage);
  assert.equal(r.build.source, 'template');
  assert.equal(r.build.weapon?.id, 21030036);
  assert.equal(r.build.weapon?.rank, 1);
  assert.equal(r.build.sequence, 0);
  assert.deepEqual(r.build.passives, passives);
  assert.deepEqual(
    r.build.slots?.map(s => [s.cost, s.sonata?.id, ...s.mainStats.map(m => m.value)]),
    [
      [3, 22, '30%', '100'],
      [4, 18, '22%', '150'],
      [3, 18, '30%', '100'],
      [1, 22, '18%', '2280'],
      [1, 22, '18%', '2280'],
    ],
  );
  assert.deepEqual(
    r.build.slots?.map(s => s.subStats.map(m => [m.name, m.value])),
    [
      [
        ['暴击', '8.1%'],
        ['暴击伤害', '16.2%'],
        ['重击伤害加成', '8.6%'],
      ],
      [
        ['暴击', '8.1%'],
        ['暴击伤害', '16.2%'],
      ],
      [
        ['暴击', '8.1%'],
        ['暴击伤害', '16.2%'],
        ['重击伤害加成', '8.6%'],
      ],
      [
        ['暴击', '8.1%'],
        ['暴击伤害', '16.2%'],
        ['攻击', '8.6%'],
      ],
      [
        ['暴击', '8.1%'],
        ['暴击伤害', '16.2%'],
        ['攻击', '8.6%'],
      ],
    ],
  );
  assert.equal(r.build.panel.stats.攻击, 2208);
  assert.equal(r.build.panel.stats.暴击, 67.5);
  assert.equal(r.build.panel.stats.暴击伤害, 295.6);
  assert.equal(r.build.panel.stats.热熔伤害加成, 70);
  assert.equal(r.build.panel.stats.重击伤害加成, 17.2);
  assert.equal(r.build.equipment.echo?.id, 6000120);
  assert.equal(r.build.equipment.sonata?.id, 22);
  assert.deepEqual(r.build.panel.excluded, []);
  assert.deepEqual(r.damage.unresolved, []);
  const slide = r.damage.hits[1];
  assert.equal(slide.event.type, 'hit');
  assert.equal(slide.event.damageType, 'basic');
  assert.ok('rateSource' in slide.event && slide.event.rateSource === 'fixed');
  assert.equal(slide.event.element, 'fusion');
  assert.equal(slide.damage.expected, 666);
  assert.equal(slide.event.damageId, undefined);
  const first = r.damage.hits[0];
  near(first.input.bonus, 0.992);
  const echoHit = r.damage.hits.find(h => h.event.type === 'echoHit');
  assert.ok(echoHit);
  near(echoHit.input.bonus, 1.02);
  near(mod(echoHit.event, '光影双生', 'amplification'), 0.24);
  const after = r.damage.hits.at(-1);
  assert.ok(after);
  near(mod(after.event, '光影双生', 'defenseIgnore'), 0.08);
  near(mod(after.event, '焚羽猎魔之影', 'fusionBonus'), 0.16);
  assert.equal(r.state.resources.余火.value, 8);
  const reject = await tool.execute({ character, steps: [execute('共鸣技能·恶翼扬升')] });
  assert.equal(reject.ok, false);
  assert.deepEqual(reject.state.resources.罪火, { value: 0, max: 100, confidence: 'confirmed' });
  assert.equal(reject.damage?.hits.length, 0);
});

test('阈限逐击回复、重击连段、变奏接续、死运既定分类、地狱穿行不连续', () => {
  const b = build({ stamina: 100 });
  const events = run(b, [basic, dodge, basic, basic, basic, heavy, heavy, heavy]);
  assert.deepEqual(
    events.map(e => hits(e).map(h => h.damageType)),
    [
      ['heavy'],
      ['basic'],
      ['heavy', 'heavy', 'heavy'],
      ['heavy', 'heavy', 'heavy', 'heavy'],
      ['echo'],
      ['heavy', 'heavy'],
      ['heavy', 'heavy'],
      ['echo', 'echo', 'echo', 'echo'],
    ],
  );
  assert.equal(b.observe().resources.罪火.value, 100);
  assert.equal(b.observe().resources.罪火.confidence, 'estimated');
  assert.equal(b.observe().resources.死运既定.value, 3);
  assert.equal(b.observe().stamina, 70);
  assert.ok(b.observe().cooldowns.includes('死运既定·普攻'));
  const e = run(b, [ready('死运既定·普攻'), basic]);
  assert.equal(b.observe().resources.死运既定.value, 4);
  assert.equal(hits(e[1])[0].action, '普攻第三段');
  run(b, [expired('死运既定')]);
  assert.equal(b.observe().resources.死运既定.value, 0);
  const other = build();
  run(other, [basic, dodge]);
  const before = other.observe();
  assert.equal(other.execute('地狱穿行').ok, false);
  assert.deepEqual(other.observe(), before);
  const intro = build({ active: false });
  run(intro, [input('intro'), basic]);
  assert.equal(intro.observe().resources.罪火.value, 29);
  const h = build({ active: false });
  assert.equal(h.run([input('intro'), heavy]).ok, true);
  assert.equal(h.observe().resources.罪火.value, 24);
});

test('恶魔位格逐击后扣、倍率及归零退魔、初始资源校验、尾击', () => {
  const b = build({ resources: { 罪火: 100, 余火: 40 } });
  const events = run(b, [skill, burst, basic, basic, basic, basic, basic, basic, basic]);
  assert.equal(hits(events[0]).length, 2);
  assert.equal(hits(events[1]).length, 12);
  assert.deepEqual(
    events.slice(2).map(e => hits(e)[0].action),
    [
      '普攻·炽天猎杀第二段',
      '普攻·炽天猎杀第三段',
      '普攻·炽天猎杀第四段',
      '普攻·炽天猎杀第五段',
      '普攻·炽天猎杀第三段',
      '普攻·炽天猎杀第四段',
      '普攻·炽天猎杀第五段',
    ],
  );
  assert.equal(b.observe().resources.净炼火.value, 0);
  assert.equal(b.observe().resources.余火.value, 0);
  assert.ok(!b.observe().states.includes('恶魔位格'));
  assert.equal(hits(events[2])[0].rateScale, 1.85);
  near(mod(hits(events[2])[0], '余火', 'independentMultiplier'), 1.6);
  assert.equal(mod(hits(events[events.length - 1])[1], '余火', 'independentMultiplier'), undefined);
  assert.equal(hits(events[events.length - 1])[1].rateScale, undefined);
  const critical = build({ states: ['恶魔位格', '普攻接续第5段'], resources: { 净炼火: 10, 余火: 16 } });
  const [strike] = run(critical, [execute('普攻·炽天猎杀第五段·起手')]);
  const cost = strike.find(e => e.type === 'resource' && e.resource === '净炼火');
  assert.ok(cost?.type === 'resource');
  assert.equal(cost.hitIndex, 0);
  assert.equal(cost.confidence, 'estimated');
  assert.equal(cost.amount, -10);
  assert.equal(critical.observe().resources.余火.value, 0);
  const [explosion] = run(critical, [{ type: 'periodicTick', state: tail }]);
  assert.equal(hits(explosion)[0].damageId, 12080049970);
  assert.equal(mod(hits(explosion)[0], '余火', 'independentMultiplier'), undefined);
  assert.equal(critical.run([{ type: 'periodicTick', state: tail }]).ok, false);
  assert.throws(() => build({ resources: { 净炼火: 10 } }), /invalid_state/);
  const n = build({ resources: { 罪火: 100, 余火: 32 } });
  run(n, [skill, expired('恶魔位格')]);
  assert.equal(n.observe().resources.净炼火.value, 0);
  assert.equal(n.observe().resources.余火.value, 0);
});

test('空中扫射逐击、落地接续及受到打断后的拒绝，1链免疫', () => {
  const b = build({ stamina: 100 });
  const [, sweep] = run(b, [input('jump'), { ...execute('空中攻击·枪弹暴雨·扫射'), holdHits: 4 }]);
  assert.equal(hits(sweep).length, 4);
  assert.equal(b.observe().resources.罪火.value, 16);
  assert.equal(b.observe().stamina, 80);
  run(b, [{ type: 'damageTaken' }]);
  const before = b.observe();
  assert.equal(b.input('heavyAttack').ok, false);
  assert.deepEqual(before, b.observe());
  const [plunge, next] = run(b, [basic, basic]);
  assert.equal(hits(plunge)[0].damageId, 1208008003);
  assert.equal(hits(next)[0].action, '普攻第三段');
  const s1 = build({ sequence: 1, states: ['恶魔位格', '空中'], resources: { 净炼火: 100 }, stamina: 100 });
  run(s1, [heavy, { type: 'damageTaken' }, heavy]);
  near(s1.observe().resources.净炼火.value, 100 - (2 * 25) / 6);
});

test('本人和队友同名余火去重、不同名、退魔重置、四链同名也刷新', () => {
  for (const first of [1208, 1604]) {
    const members = [
      { character: 1208, sequence: 4, passives, resources: { 罪火: 100 }, equipment: { echo: 蚀脊龙(5) } },
      { character: 1604, sequence: 0, equipment: { echo: 蚀脊龙(5) } },
      { character: 1607, sequence: 0, equipment: { echo: 梦魇赫卡忒(5) } },
    ];
    const t = createTeam(first === 1208 ? members : [members[1], members[0], members[2]]);
    assert.ok(t.act(echo).ok);
    assert.equal(t.observe(character).resources.余火.value, 8);
    assert.ok(t.expire(character, '四链·承负无薪孤惧苦火').ok);
    assert.ok(t.swap(first === 1208 ? 1604 : 1208, 'normal').ok);
    assert.ok(t.act(echo).ok);
    assert.equal(t.observe(character).resources.余火.value, 8);
    assert.ok(t.observe(character).buffs.some(b => b.source === '四链·承负无薪孤惧苦火'));
    assert.ok(t.swap(1607, 'normal').ok);
    const allyHit = t.act(basic);
    assert.ok(allyHit.ok);
    near(mod(hits(allyHit.events)[0], '四链·承负无薪孤惧苦火', 'damageBonus'), 0.2);
    const second = t.act(execute('梦魇·赫卡忒'));
    assert.ok(second.ok);
    assert.equal(t.observe(character).resources.余火.value, 16);
    assert.ok(t.swap(character, 'normal').ok);
    assert.ok(t.act(skill).ok);
    assert.ok(t.ready(character, '蚀脊龙').ok);
    assert.ok(t.act(echo).ok);
    assert.equal(t.observe(character).resources.余火.value, 16);
    assert.ok(t.expire(character, '恶魔位格').ok);
    assert.equal(t.observe(character).resources.余火.value, 0);
    assert.ok(t.ready(character, '蚀脊龙').ok);
    assert.ok(t.act(echo).ok);
    assert.equal(t.observe(character).resources.余火.value, 8);
  }
});

test('弗洛洛实际施放谱曲终末提供余火，嘉贝纯声骸伤害不触发赫卡忒，实际声骸才触发', () => {
  const notes = ['管乐', '彩乐', '弦乐', '管乐', '彩乐', '弦乐'].map((n, i) => `乐声${i + 1}·${n}`);
  const t = createTeam([
    { character: 1608, sequence: 0, states: notes, passives: ['变音符', '八重奏'] },
    { character, sequence: 0, passives, equipment: { echo: 蚀脊龙(5) }, resources: { 罪火: 100 } },
    { character: 1503, sequence: 0 },
  ]);
  assert.ok(t.act(heavy).ok);
  assert.equal(t.observe(character).resources.余火.value, 8);
  assert.ok(t.act(burst).ok);
  assert.ok(t.swap(character, 'normal').ok);
  assert.ok(t.act(skill).ok);
  assert.ok(t.act(burst).ok);
  assert.equal(t.observe(1608).resources.赫卡忒声骸触发次数.value, 0);
  assert.ok(t.act(echo).ok);
  assert.equal(t.observe(1608).resources.赫卡忒声骸触发次数.value, 1);
  assert.equal(t.observe(character).resources.余火.value, 8);
});

test('六链倍率、攻强、暴伤和加深，解放与技能倍率；退魔后余火修正移除', () => {
  const b = build({ sequence: 6, resources: { 罪火: 100, 余火: 40 } });
  const [entry, lib, enh] = run(b, [skill, burst, basic]);
  assert.equal(hits(entry)[0].rateScale, 2.5);
  assert.equal(mod(hits(entry)[0], '内燃烧', 'attackPercent'), 0.9);
  near(hits(lib)[0].rateScale, 2.3);
  near(hits(enh)[0].rateScale, 1.85 * 1.6);
  near(mod(hits(enh)[0], '一链', 'critDamage'), 0.8);
  near(mod(hits(enh)[0], '六链', 'fusionAmplification'), 0.35);
  assert.ok(b.observe().states.includes('永恒位格'));
  run(b, [expired('恶魔位格')]);
  assert.ok(!b.observe().states.includes('永恒位格'));
  const prepared = prepareTemplate(character);
  assert.ok(prepared);
  const damage = settleCharacterDamage(character, [entry, lib, enh], prepared.setup);
  assert.deepEqual(damage.unresolved, []);
  for (const h of damage.hits) {
    assert.ok(h.event.type === 'hit' && h.event.damageId);
    near(
      h.input.multiplier,
      ((rates as Record<number, Record<number, readonly number[]>>)[h.event.node][h.event.damageId][9] / 10000) *
        (h.event.rateScale ?? 1),
    );
    assert.ok((hitEnergy as Record<number, number>)[h.event.damageId] >= 0);
  }
});

test('装备两窗独立到期与五档精炼、同类逐击只享一次加深', () => {
  for (let rank = 1; rank <= 5; rank++) {
    const b = build({ equipment: { weapon: 光影双生(rank), sonata: 焚羽猎魔之影(3), echo: 蚀脊龙(5) } });
    const [first, cast, after] = run(b, [basic, echo, basic]);
    assert.equal(mod(hits(first)[0], '光影双生', 'amplification'), undefined);
    const echoHit = cast.find(e => e.type === 'echoHit');
    assert.ok(echoHit);
    near(mod(echoHit, '光影双生', 'amplification'), 0.24 + (rank - 1) * 0.06);
    near(mod(hits(after)[0], '光影双生', 'defenseIgnore'), 0.08 + (rank - 1) * 0.02);
    run(b, [expired('光影双生·声骸加深'), expired('焚羽猎魔之影·声骸暴击')]);
    const [next] = run(b, [basic]);
    assert.equal(mod(hits(next)[0], '光影双生', 'defenseIgnore'), undefined);
    assert.equal(mod(hits(next)[0], '焚羽猎魔之影', 'fusionBonus'), undefined);
    near(mod(hits(next)[0], '光影双生', 'amplification'), 0.24 + (rank - 1) * 0.06);
  }
});

test('队伍切人后A5爆炸按命中时资源结算且延奏逐击均有伤害', () => {
  const t = createTeam([
    { character, sequence: 0, passives, states: ['恶魔位格', '普攻接续第5段'], resources: { 净炼火: 20, 余火: 24 } },
    { character: 1604, sequence: 0 },
    { character: 1503, sequence: 0 },
  ]);
  assert.ok(t.act(execute('普攻·炽天猎杀第五段·起手')).ok);
  assert.equal(t.observe(character).resources.净炼火.value, 10);
  assert.ok(t.swap(1604, 'intro').ok);
  const tailResult = t.tick(character, tail);
  assert.ok(tailResult.ok);
  const last = hits(tailResult.events)[0];
  assert.equal(last.damageId, 12080049970);
  near(mod(last, '余火', 'independentMultiplier'), 1.36);
  assert.equal(t.observe(character).resources.净炼火.value, 0);
  assert.equal(t.observe(character).resources.余火.value, 0);
  assert.deepEqual(
    t.trace.flatMap(s => s.events).flatMap(e => (e.type === 'outroHit' && e.source === character ? [e.damageId] : [])),
    [1208007003, 1208007003, 1208007003, 1208007004],
  );
});

test('长离升空后显式空中切入，普通地面切入和变奏切入独立，非法交接无副作用', () => {
  const team = () =>
    createTeam([
      { character: 1205, sequence: 0 },
      { character, sequence: 0, passives, stamina: 100 },
      { character: 1503, sequence: 0 },
    ]);
  const airborne = team();
  assert.ok(airborne.act(execute('心眼·劫（空中闪避取消）')).ok);
  assert.ok(airborne.swap(character, 'normal', '空中切入').ok);
  assert.equal(airborne.observe(character).inputs.heavyAttack, '空中攻击·枪弹暴雨·扫射');
  assert.ok(airborne.act({ ...execute('空中攻击·枪弹暴雨·扫射'), holdHits: 4 }).ok);
  assert.equal(airborne.observe(character).resources.罪火.value, 16);
  assert.equal(airborne.observe(character).stamina, 80);
  const grounded = team();
  assert.ok(grounded.act(input('jump')).ok);
  assert.ok(grounded.swap(character, 'normal').ok);
  assert.equal(grounded.observe(character).inputs.heavyAttack, '重击·燧发杀戮第一段');
  const intro = team();
  const before = intro.trace;
  const state = intro.observe(character);
  assert.equal(intro.swap(character, 'intro', '空中切入').ok, false);
  assert.deepEqual(intro.trace, before);
  assert.deepEqual(intro.observe(character), state);
  assert.ok(intro.swap(character, 'intro').ok);
  assert.equal(intro.observe(character).inputs.heavyAttack, '重击·燧发杀戮第二段');
  assert.ok(!intro.observe(character).states.includes('空中'));
});

test('公开工具可设罪火、净炼火、初始形态、固有与冷却，查询估测和拒绝', async () => {
  const tool = combatTool(toolText('zh'));
  const start = await tool.execute({ character });
  assert.ok(
    start.catalog?.some(e => e.action === '普攻·炽天猎杀第五段' && e.trigger === 'hitCost' && e.hitIndex === 1),
  );
  const r = await tool.execute({ character, resources: { 罪火: 100, 余火: 16 }, steps: [skill, burst, basic] });
  assert.ok(r.ok && r.damage);
  assert.equal(r.state.resources.净炼火.value, 90);
  assert.equal(r.state.resources.净炼火.confidence, 'estimated');
  assert.ok(r.estimates.some(e => e.trigger === 'hitCost' && e.hitIndex === 2 && e.uses[0].amount === 4));
  assert.deepEqual(r.damage.unresolved, []);
  const seeded = await tool.execute({
    character,
    states: ['恶魔位格', '普攻接续第5段'],
    resources: { 净炼火: 10, 余火: 16 },
    steps: [basic],
  });
  assert.ok(seeded.ok);
  assert.equal(seeded.state.resources.净炼火.value, 0);
  assert.equal(seeded.state.resources.余火.value, 0);
  assert.equal(seeded.damage?.hits.length, 2);
  assert.ok(!seeded.state.states.includes('恶魔位格'));
  const rejected = await tool.execute({
    character,
    sequence: 0,
    passives,
    resources: { 罪火: 99 },
    cooldowns: ['共鸣技能·迫近'],
    steps: [skill],
  });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.state.resources.罪火.value, 99);
  assert.equal(rejected.failure?.reason.type, 'cooldown');
  const compare = await tool.execute({
    character,
    steps: [basic, echo, basic],
    compareEcho: { slot: 1, mainStat: '攻击' },
  });
  assert.ok(compare.ok && compare.comparison?.ok);
});

test('扫射耗尽耐力自动下落，主动松开扣剩余耐力，超预算击数不执行', async () => {
  const sweep = { ...execute('空中攻击·枪弹暴雨·扫射'), holdHits: 4 };
  const b = build({ states: ['空中'], stamina: 20 });
  const [events] = run(b, [sweep]);
  assert.deepEqual(
    hits(events).map(h => h.damageId),
    [1208008001, 1208008001, 1208008001, 1208008001, 1208008003],
  );
  assert.equal(b.observe().stamina, 0);
  assert.equal(b.observe().resources.罪火.value, 28);
  assert.equal(b.observe().inputs.basicAttack, '普攻第三段');
  const release = build({ states: ['空中'], stamina: 23 });
  run(release, [sweep, basic]);
  assert.equal(release.observe().stamina, 0);
  assert.equal(release.observe().inputs.basicAttack, '普攻第三段');
  const reject = build({ states: ['空中'], stamina: 19 });
  const before = reject.observe();
  assert.equal(reject.run([sweep]).ok, false);
  assert.deepEqual(reject.observe(), before);
  assert.equal(reject.run([basic]).ok, false);
  const enhanced = build({ states: ['空中', '恶魔位格'], resources: { 净炼火: 5, 余火: 16 }, stamina: 20 });
  const [retired] = run(enhanced, [{ ...execute('空中攻击·火狱暴雨·扫射'), holdHits: 4 }]);
  assert.equal(hits(retired).at(-1)?.damageId, 1208008003);
  assert.equal(enhanced.observe().resources.余火.value, 0);
  assert.equal(enhanced.observe().resources.罪火.value, 12);
  const team = createTeam([
    { character, sequence: 0, passives, states: ['空中'], stamina: 20 },
    { character: 1604, sequence: 0 },
    { character: 1503, sequence: 0 },
  ]);
  assert.ok(team.act(sweep).ok);
  assert.equal(team.observe(character).stamina, 0);
  assert.equal(team.observe(character).inputs.basicAttack, '普攻第三段');
  const tool = combatTool(toolText('zh'));
  const replay = await tool.execute({ character, states: ['空中'], stamina: 20, steps: [sweep] });
  assert.ok(replay.ok);
  assert.equal(replay.damage?.hits.length, 5);
  assert.equal(replay.state.resources.罪火.value, 28);
  assert.equal(replay.state.inputs.basicAttack, '普攻第三段');
});

test('死运按招式而非伤害类别分类，迫近和掠袭共享间隔；提前取消后滑步保留连段', () => {
  const b = build({ resources: { 罪火: 90 } });
  run(b, [skill, input('land'), skill, ready('共鸣技能·迫近'), skill]);
  assert.equal(b.observe().resources.死运既定.value, 2);
  run(b, [input('land'), ready('共鸣技能·迫近'), ready('死运既定·共鸣技能·迫近'), skill]);
  assert.equal(b.observe().resources.死运既定.value, 3);
  const c = build({ states: ['恶魔位格', '普攻接续第3段'], resources: { 净炼火: 100, 余火: 24 } });
  const [cut, slide, a4] = run(c, [execute('普攻·炽天猎杀第三段·前1击取消'), dodge, basic]);
  assert.equal(hits(cut).length, 1);
  assert.equal(hits(slide)[0].damageType, 'basic');
  assert.equal(hits(a4)[0].action, '普攻·炽天猎杀第四段');
  assert.equal(c.observe().resources.净炼火.value, 85);
  assert.equal(c.observe().resources.死运既定.value, 2);
});

test('逐档共鸣链独立变化、零链与未解锁固有技能对照', () => {
  for (let sequence = 0; sequence <= 6; sequence++) {
    const b = build({ sequence, resources: { 罪火: 100, 余火: 40 }, equipment: { echo: 蚀脊龙(5) } });
    const [entry, lib, a2] = run(b, [skill, burst, basic, echo]);
    const enhanced = hits(a2)[0];
    assert.equal(mod(hits(entry)[0], '内燃烧', 'attackPercent'), sequence >= 2 ? 0.9 : 0.2);
    assert.equal(hits(entry)[0].rateScale, sequence >= 5 ? 2.5 : undefined);
    assert.equal(hits(lib)[0].rateScale, sequence >= 3 ? 2.3 : undefined);
    near(enhanced.rateScale, sequence >= 6 ? 1.85 * 1.6 : 1.85);
    assert.equal(mod(enhanced, '一链', 'critDamage'), sequence >= 1 ? 0.8 : undefined);
    if (sequence >= 6) near(mod(enhanced, '六链', 'fusionAmplification'), 0.35);
    else assert.equal(mod(enhanced, '六链', 'fusionAmplification'), undefined);
    assert.equal(
      b.observe().buffs.some(effect => effect.source === '四链·承负无薪孤惧苦火'),
      sequence >= 4,
    );
  }
  const noPassives = build({ passives: [], stamina: 40 });
  run(noPassives, [heavy, heavy, heavy]);
  assert.equal(noPassives.observe().resources.死运既定.value, 0);
  assert.equal(noPassives.observe().stamina, 10);
  const withPassives = build({ stamina: 40 });
  run(withPassives, [heavy, heavy, heavy]);
  assert.equal(withPassives.observe().resources.死运既定.value, 1);
  assert.equal(withPassives.observe().stamina, 20);
});

test('公开工具从冷启动满罪火到位格输出、正常退魔与拒绝', async () => {
  const tool = combatTool(toolText('zh'));
  const steps = [
    echo,
    basic,
    heavy,
    heavy,
    heavy,
    skill,
    basic,
    basic,
    basic,
    skill,
    burst,
    basic,
    basic,
    basic,
    basic,
    basic,
    basic,
    basic,
    execute('驱猎逐烬'),
  ];
  const r = await tool.execute({ character, steps });
  assert.ok(r.ok && r.damage && r.build, JSON.stringify(r.failure));
  assert.equal(r.build.source, 'template');
  assert.deepEqual(r.damage.unresolved, []);
  assert.ok((r.damage.totalExpected ?? 0) > 0);
  assert.equal(r.state.resources.净炼火.value, 0);
  assert.equal(r.state.resources.余火.value, 0);
  assert.equal(r.state.active, false);
  assert.ok(r.damage.hits.some(h => h.event.type === 'outroHit'));
  assert.ok(r.estimates.some(e => e.resource === '罪火'));
  assert.ok(r.estimates.some(e => e.resource === '净炼火'));
});

test('纯声骸伤害不触发余火和四链，声骸记录禁止单独到期，套装件数边界', async () => {
  const b = build({ sequence: 4, equipment: { echo: 蚀脊龙(5) } });
  run(b, [basic, basic, basic, basic, burst]);
  assert.equal(b.observe().resources.余火.value, 0);
  assert.ok(!b.observe().buffs.some(buff => buff.source === '四链·承负无薪孤惧苦火'));
  run(b, [echo]);
  const before = b.observe();
  assert.equal(b.run([expired('余火已响应·蚀脊龙')]).ok, false);
  assert.deepEqual(b.observe(), before);
  assert.throws(() => build({ states: ['余火已响应·蚀脊龙'] }), /invalid_state/);
  const seeded = build({ states: ['余火已响应·蚀脊龙'], resources: { 余火: 8 }, equipment: { echo: 蚀脊龙(5) } });
  run(seeded, [echo]);
  assert.equal(seeded.observe().resources.余火.value, 8);
  assert.equal(焚羽猎魔之影(2), undefined);
  assert.ok(焚羽猎魔之影(3));
  const tool = combatTool(toolText('zh'));
  const result = await tool.execute({ character, steps: [basic, echo, basic], compareEcho: { slot: 1, sonataId: 18 } });
  assert.ok(result.ok && result.comparison?.ok);
  assert.ok((result.comparison.total?.delta ?? 0) < 0);
});
