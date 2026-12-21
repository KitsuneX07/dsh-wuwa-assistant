import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, prepareTemplate, 千傀重楼, 天之苍苍, 羽落空尘之歌 } from '../../../index.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import {
  NEGATIVE_STATUSES,
  type BattleEvent,
  type CharacterModel,
  type Command,
  type Input,
} from '../../../engine/model.ts';
import { templateCharacter } from '../../../builds/templates.ts';
import { prepareCombatant } from '../../../builds/combatant.ts';
import { startTeam } from '../../../engine/team.ts';
import { sanhua } from '../../1_0/散华/index.ts';
import { verina } from '../../1_0/维里奈/index.ts';
import { xuanling } from './index.ts';
import { rates, hitEnergy } from './data.ts';

const input = (input: Input): Command => ({ type: 'input', input });
const execute = (action: string): Command => ({ type: 'execute', action });
const expire = (state: string): Command => ({ type: 'stateExpired', state });
const ready = (group: string): Command => ({ type: 'cooldownReady', group });
const basic = input('basicAttack');
const skill = input('resonanceSkill');
const heavy = input('heavyAttack');
const ult = input('liberation');
const dodge = input('dodge');
const success = { type: 'dodgeSuccess' } as const;
const passives = ['恒守之誓', '一生一器'];
const shell = { character: 1610, sequence: 0, passives };
const hits = (events: BattleEvent[]) => events.filter(e => e.type === 'hit');
const casts = (events: BattleEvent[]) => events.filter(e => e.type === 'cast').map(e => e.action);
const stacks = (b: ReturnType<typeof createBattle>, resource: string) => b.observe().resources[resource].value;
function run(b: ReturnType<typeof createBattle>, ...steps: Command[]) {
  const result = b.run(steps);
  assert.ok(result.ok, JSON.stringify(result));
  return result.events.flat();
}
function rejected(b: ReturnType<typeof createBattle>, step: Command) {
  const before = b.observe();
  assert.equal(b.run([step]).ok, false);
  assert.deepEqual(b.observe(), before);
}
const modifier = (hit: ReturnType<typeof hits>[number], source: string) =>
  hit.modifiers.find(m => m.source === source)?.value;
const shadow = '玄翎之影·止如槁木';

test('苍羽切换起手与连段切换不同，流响逐击消耗、效率和成功闪避，拒绝错误阶段', () => {
  const b = createBattle(shell);
  rejected(b, success);
  rejected(b, execute('重击·苍剑式'));
  const held = createBattle(shell);
  assert.deepEqual(casts(run(held, heavy)), ['普攻·苍剑式第1段']);
  rejected(b, execute('剑式流转·羽'));
  assert.deepEqual(casts(run(b, skill)), ['剑式切换·羽·起手']);
  assert.equal(stacks(b, '流响'), 85);
  assert.deepEqual(casts(run(b, basic)), ['普攻·羽剑式第2段']);
  assert.equal(stacks(b, '流响'), 65);
  assert.deepEqual(casts(run(b, skill)), ['剑式切换·苍']);
  run(b, success);
  assert.equal(stacks(b, '流响'), 15);
  rejected(b, success);
  assert.deepEqual(casts(run(b, basic)), ['普攻·苍剑式第3段']);
  assert.equal(stacks(b, '流响'), 0);
  assert.deepEqual(casts(run(b, skill)), ['剑式流转·羽']);
  assert.equal(stacks(b, '流响'), 100);
  assert.equal(b.observe().resources.流响.confidence, 'confirmed');
  assert.equal(stacks(b, '苍翎'), 1);
  assert.deepEqual(casts(run(b, basic)), ['普攻·羽剑式第4段']);
  run(b, dodge, success);
  assert.deepEqual(casts(run(b, basic)), ['闪避反击·羽剑式']);
  assert.deepEqual(casts(run(b, basic)), ['普攻·羽剑式第3段']);
  const e = createBattle({ ...shell, states: ['剑式普攻第2段待用'], resources: { 流响: 5 }, energyRegen: 1.1 });
  const events = run(e, basic);
  const energy = events.filter(
    (x): x is Extract<BattleEvent, { type: 'resource' }> => x.type === 'resource' && x.kind === 'hit',
  );
  assert.deepEqual(
    energy.map(x => x.efficiency),
    [1.3, 1.1, 1.1],
  );
  assert.equal(stacks(e, '流响'), 0);
  assert.ok(events.some(x => x.type === 'resource' && x.resource === '流响' && x.confidence === 'estimated'));
  const t = createTeam([
    { ...shell, states: ['剑式普攻第2段待用'], resources: { 流响: 5 }, energyRegen: 1 },
    { character: 1503, sequence: 0, passives: [], energyRegen: 1 },
    { character: 1508, sequence: 0, passives: [], energyRegen: 1 },
  ]);
  assert.ok(t.act(basic).ok);
  const shared = t.trace
    .flatMap(s => s.events)
    .filter((e): e is Extract<BattleEvent, { type: 'resource' }> => e.type === 'resource' && e.kind === 'hit');
  assert.ok(shared.some(e => e.efficiency === 1.2));
  assert.ok(shared.filter(e => e.efficiency === 1).length >= 6);
});

test('流转显式中断必须够清空流响，固定幻身只结算一次，未完成普攻不附加虚湮或遗漏已出伤', () => {
  const b = createBattle({ ...shell, states: ['剑式普攻第4段待用'], resources: { 流响: 5 } });
  rejected(b, execute('普攻·苍剑式第4段·第0击后流转'));
  const first = run(b, execute('普攻·苍剑式第4段·第1击后流转'));
  assert.deepEqual(
    hits(first).map(h => h.damageId),
    [1610004010],
  );
  assert.ok(!first.some(e => e.type === 'statusApplied'));
  rejected(b, basic);
  rejected(b, input('swapOut'));
  const flow = run(b, skill);
  const fixed = hits(flow).filter(e => e.action === '声之幻身');
  assert.equal(fixed.length, 1);
  assert.ok('fixedDamage' in fixed[0] && fixed[0].fixedDamage === 523);
  assert.equal(fixed[0].damageType, 'basic');
  assert.deepEqual(fixed[0].modifiers, []);
  assert.ok(!flow.some(e => e.type === 'statusApplied'));
  const full = createBattle({ ...shell, states: ['剑式普攻第4段待用'], resources: { 流响: 5 } });
  assert.equal(hits(run(full, basic)).length, 3);
  assert.equal(full.observe().targetStacks?.虚湮效应.stacks, 1);
  assert.ok(!hits(run(full, skill)).some(e => e.action === '声之幻身'));
});

test('解放清空流响、补虚湮、苍翎，苍重与羽重的前台暴伤窗口和三段空地连段', () => {
  const b = createBattle({ ...shell, resources: { 苍翎: 1 }, targetStacks: { 虚湮效应: 1 } });
  const r = run(b, ult);
  assert.equal(stacks(b, '流响'), 0);
  assert.equal(stacks(b, '苍翎'), 2);
  assert.equal(b.observe().targetStacks?.虚湮效应.stacks, 3);
  assert.equal(modifier(hits(r)[0], '恒守之誓'), 0.1);
  const f = run(b, skill);
  assert.equal(hits(f).filter(e => e.action === '玄翎之影').length, 1);
  assert.equal(b.observe().targetStacks?.虚湮效应.stacks, 2);
  const h = run(b, heavy);
  assert.deepEqual(casts(h), ['重击·羽剑式', '空中攻击·释羽风落']);
  assert.equal(stacks(b, '苍翎'), 0);
  assert.ok(hits(h).every(e => modifier(e, '流岚') === 1.6 && modifier(e, '羽誓') === 0.25));
  assert.ok(b.observe().states.includes('聆风祀声'));
  const h1 = run(b, basic);
  assert.deepEqual(casts(h1), ['普攻·湮象风华第1段']);
  run(b, input('land'), dodge, success);
  assert.deepEqual(casts(run(b, basic)), ['闪避反击·湮象风华第2段']);
  assert.deepEqual(casts(run(b, basic)), ['普攻·湮象风华第3段']);
  assert.ok(!b.observe().states.includes('流岚'));
  assert.ok(!b.observe().states.includes('聆风祀声'));
  const direct = createBattle({ ...shell, states: ['羽剑式', '玄翎空中'], resources: { 苍翎: 2 } });
  const plunge = run(direct, heavy);
  assert.ok(hits(plunge).every(e => !modifier(e, '流岚')));
  const c = createBattle({ ...shell, resources: { 苍翎: 2, 羽誓: 2 }, states: ['羽誓'] });
  assert.ok(hits(run(c, heavy)).every(e => modifier(e, '绝息') === 1.6 && modifier(e, '羽誓') === 0.5));
  assert.ok(!c.observe().states.includes('绝息'));
  run(c, expire('羽誓'));
  assert.equal(stacks(c, '羽誓'), 0);
  const low = createBattle({ ...shell, states: ['羽剑式'], resources: { 苍翎: 2 }, stamina: 29 });
  rejected(low, heavy);
});

test('三链虚湮阶梯与真实千咲的上限叠加、风息相依和羽誓按附加事件计数，消耗无奖励', () => {
  const t = createTeam([{ character: 1508 }, { ...shell, sequence: 3, resources: { 流响: 0 } }, { character: 1503 }]);
  assert.ok(t.act(skill).ok);
  assert.ok(t.swap(1610, 'intro').ok);
  assert.equal(t.observe(1610).statusLimits?.虚湮效应, 9);
  assert.equal(t.observe(1610).statusLimits?.风蚀效应, 6);
  assert.ok(t.act(ult).ok);
  assert.equal(t.observe(1610).targetStacks?.虚湮效应.stacks, 9);
  const before = t.observe(1610).resources.风息相依.value;
  assert.ok(t.act(skill).ok);
  assert.equal(t.observe(1610).targetStacks?.虚湮效应.stacks, 8);
  assert.equal(t.observe(1610).resources.风息相依.value, before);
  const h = t.trace
    .flatMap(s => s.events)
    .reverse()
    .find(e => e.type === 'hit' && e.source === 1610);
  assert.ok(h?.type === 'hit');
  assert.ok(Math.abs((modifier(h, '恒守之誓') ?? 0) - 0.66) < 1e-10);
  for (let i = before; i < 6; i++) {
    assert.ok(t.ready(1508, '虚无绞痕·附加间隔').ok);
    assert.ok(t.ready(1610, '风息相依·获得间隔').ok);
    assert.ok(t.ready(1610, '羽誓·获得间隔').ok);
    assert.ok(t.act(basic).ok);
  }
  assert.equal(t.observe(1610).resources.风息相依.value, 0);
  assert.equal(t.observe(1610).resources.羽誓.value, 6);
  assert.ok(t.observe(1610).states.includes('风我同频'));
  assert.ok(t.expire(1610, '追念暨云陵·虚湮上限').ok);
  assert.equal(t.observe(1610).targetStacks?.虚湮效应.stacks, 6);
  assert.ok(t.expire(1508, '拖曳终焉之弦·上限').ok);
  assert.equal(t.observe(1610).targetStacks?.虚湮效应.stacks, 3);
  const full = createBattle({ ...shell, states: ['风我同频'], resources: { 流响: 0 }, targetStacks: { 虚湮效应: 3 } });
  run(full, skill);
  assert.equal(full.observe().targetStacks?.虚湮效应.stacks, 3);
  assert.equal(stacks(full, '风息相依'), 0);
  assert.ok(!full.observe().states.includes('风我同频'));
});

test('延奏只奖励真实虚湮附加者、保留后台施加、到期清除及普通切出不触发', () => {
  const t = createTeam([{ ...shell }, { character: 1508 }, { character: 1503 }]);
  assert.ok(t.swap(1508, 'intro').ok);
  assert.ok(t.act(skill).ok);
  const application = t.act(basic);
  assert.ok(application.ok);
  assert.ok(hits(application.events).some(h => modifier(h, '移宫换羽·1508') === 0.2));
  assert.ok(t.observe(1610).buffs.some(b => b.source === '移宫换羽·1508' && b.value === 0.2));
  assert.ok(t.swap(1503, 'normal').ok);
  assert.ok(t.ready(1508, '虚无绞痕·附加间隔').ok);
  assert.ok(t.act(basic).ok);
  assert.ok(t.observe(1610).buffs.some(b => b.source === '移宫换羽·1508'));
  assert.ok(!t.observe(1610).buffs.some(b => b.source === '移宫换羽·1503'));
  assert.ok(t.expire(1610, '移宫换羽').ok);
  assert.ok(!t.observe(1610).buffs.some(b => b.source.startsWith('移宫换羽')));
  const normal = createTeam([{ ...shell }, { character: 1508 }, { character: 1503 }]);
  assert.ok(normal.swap(1508, 'normal').ok);
  assert.ok(!normal.observe(1610).states.includes('移宫换羽'));
});

test('一二四链追加、离战四秒一次性奖励与重击取得冷却重置，起点恢复四链队伍增益', () => {
  const b = createBattle({ ...shell, sequence: 4, resources: { 流响: 0, 苍翎: 1 } });
  assert.ok(hits(run(b, skill)).some(e => e.action === '玄翎之影·抗坠'));
  assert.ok(b.observe().states.includes('一纸信笺遥眷'));
  const h = hits(run(b, heavy));
  assert.ok(h.every(e => modifier(e, '戛剑棹歌而远') === 1));
  run(b, { type: 'combatState', inCombat: false });
  assert.equal(stacks(b, '苍翎'), 0);
  run(b, expire('玄翎离战等待'));
  assert.equal(stacks(b, '苍翎'), 2);
  assert.ok(!b.observe().cooldowns.includes('流岚'));
  rejected(b, { type: 'combatState', inCombat: false });
  run(b, { type: 'combatState', inCombat: true });
  run(b, basic, basic, basic);
  assert.ok(hits(run(b, basic)).some(e => e.action === '玄翎之影·贯珠'));
  assert.ok(!hits(run(b, basic)).some(e => e.action === '玄翎之影·贯珠'));
  const initial = createTeam([
    { ...shell, sequence: 4, states: ['一纸信笺遥眷'] },
    { character: 1508 },
    { character: 1503 },
  ]);
  assert.ok(initial.observe(1610).buffs.some(b => b.source === '一纸信笺遥眷' && b.value === 0.2));
  const ally = initial.swap(1508, 'intro');
  assert.ok(ally.ok && hits(ally.events).some(h => modifier(h, '一纸信笺遥眷') === 0.2));
  assert.ok(initial.expire(1610, '一纸信笺遥眷').ok);
  assert.ok(!initial.observe(1610).buffs.some(b => b.source === '一纸信笺遥眷'));
});

test('六链真实后台千咲的附加触发必暴，五次封顶、前台门槛、到期清空及重开次数', () => {
  const t = createTeam([{ character: 1508 }, { ...shell, sequence: 6, resources: { 流响: 0 } }, { character: 1503 }]);
  assert.ok(t.act(skill).ok);
  assert.ok(t.swap(1610, 'intro').ok);
  assert.ok(t.act(skill).ok);
  for (let i = 0; i < 5; i++) {
    if (i) assert.ok(t.ready(1610, '止如槁木·召唤间隔').ok);
    assert.ok(t.ready(1508, '虚无绞痕·附加间隔').ok);
    assert.ok(t.act(basic).ok);
  }
  const birds = () => t.trace.flatMap(s => hits(s.events)).filter(e => e.action === shadow);
  assert.equal(birds().length, 5);
  assert.ok(birds().every(e => e.source === 1610 && e.critical && e.damageType === 'heavy' && !e.coordinated));
  assert.equal(t.observe(1610).resources.止如槁木召唤次数.value, 0);
  assert.ok(!t.observe(1610).states.includes('止如槁木'));
  assert.ok(t.ready(1508, '虚无绞痕·附加间隔').ok);
  assert.ok(t.act(basic).ok);
  assert.equal(birds().length, 5);
  const off = createTeam([
    { character: 1508 },
    { ...shell, sequence: 6, states: ['止如槁木'], resources: { 止如槁木召唤次数: 2 } },
    { character: 1503 },
  ]);
  assert.ok(off.act(skill).ok);
  assert.ok(off.act(basic).ok);
  assert.equal(off.observe(1610).resources.止如槁木召唤次数.value, 2);
  assert.ok(off.expire(1610, '止如槁木').ok);
  assert.equal(off.observe(1610).resources.止如槁木召唤次数.value, 0);
  const reset = createBattle({
    ...shell,
    sequence: 6,
    resources: { 流响: 0, 止如槁木召唤次数: 3 },
    states: ['止如槁木'],
  });
  run(reset, expire('止如槁木'), skill);
  assert.ok(reset.observe().states.includes('止如槁木'));
  assert.equal(stacks(reset, '止如槁木召唤次数'), 0);
});

test('六种真实附加事件均可触发六链，布尔条件与初始层数不触发', () => {
  for (const status of NEGATIVE_STATUSES) {
    const source: CharacterModel = {
      ...sanhua,
      onTargetEvent(event, s) {
        if (event.type !== 'hit' || s.cooldowns.has('apply')) return;
        return {
          ...(status === '光噪效应'
            ? { frazzle: { stacks: 1 } }
            : status === '风蚀效应'
              ? { erosion: { stacks: 1 } }
              : { negativeStatus: { name: status, stacks: 1 } }),
          cooldowns: [{ group: 'apply', seconds: 1 }],
        };
      },
      passiveCooldowns: [...sanhua.passiveCooldowns, 'apply'],
    };
    const t = startTeam(
      [{ ...shell, sequence: 6, states: ['止如槁木'] }, { character: source.id }, { character: verina.id }],
      id => ({ model: id === xuanling.id ? xuanling : id === source.id ? source : verina }),
    );
    assert.ok(t.act({ type: 'targetState', state: status, active: true }).ok);
    assert.equal(t.observe(1610).resources.止如槁木召唤次数.value, 0);
    assert.ok(t.act(basic).ok);
    assert.equal(t.observe(1610).resources.止如槁木召唤次数.value, 1, status);
    assert.ok(t.trace.flatMap(s => hits(s.events)).some(e => e.action === shadow && e.critical));
  }
});

test('装备等级、套装两个分支与真实后台声骸触发，公开工具默认面板逐槽与伤害回放', async () => {
  const rank = [1, 2, 3, 4, 5];
  assert.deepEqual(
    rank.map(i => 天之苍苍(i).effects[0].value),
    [0.36, 0.45, 0.54, 0.63, 0.72],
  );
  assert.deepEqual(
    rank.map(i => 天之苍苍(i).effects[1].value),
    [0.12, 0.15, 0.18, 0.21, 0.24],
  );
  assert.throws(() => 天之苍苍(6));
  for (const i of rank) {
    const character = templateCharacter(1610);
    assert.ok(character?.weapon);
    character.weapon.resonanceLevel = i;
    const prepared = prepareCombatant(character, { enemyLevel: 100, havocResistance: 0.1, echoSkillLevel: i });
    assert.equal(prepared.equipment.weapon?.rank, i);
    assert.equal(prepared.equipment.echo?.level, i);
    assert.equal(prepared.panel.excluded.includes('weapon_conditional'), false);
    const permanent = prepared.panel.contributions.filter(c => c.source === 'weapon_passive');
    assert.equal(permanent.length, 6);
    assert.ok(permanent.every(c => c.value === 12 + (i - 1) * 3));
  }
  assert.equal(羽落空尘之歌(4), undefined);
  assert.deepEqual(
    rank.map(i => 千傀重楼(i).multiplier),
    [0.608, 0.7296, 0.8512, 0.9728, 1.0944],
  );
  assert.deepEqual(
    rank.map(i => 千傀重楼(i).activeDamageHit.multiplier),
    [0.228, 0.2736, 0.3192, 0.3648, 0.4104],
  );
  assert.throws(() => 千傀重楼(0));
  assert.ok(rank.every(i => 千傀重楼(i).energy === 152 && 千傀重楼(i).activeDamageHit.energy === 57));
  const t = createTeam([
    { character: 1508, sequence: 0, passives: [], equipment: { echo: 千傀重楼(5) } },
    { ...shell },
    { character: 1503 },
  ]);
  assert.ok(t.act(execute('千傀重楼')).ok);
  assert.ok(t.act(skill).ok);
  assert.ok(t.swap(1610, 'normal').ok);
  assert.equal(t.observe(1508).activeDamageHit?.remaining, 3);
  assert.ok(
    t.trace.flatMap(s => s.events).some(e => e.type === 'echoHit' && e.source === 1508 && e.damageId === 28004301),
  );
  const glacio = createTeam([
    {
      character: 1108,
      sequence: 0,
      passives: ['细雪', '无常世'],
      energyRegen: 1.8,
      equipment: { sonata: 羽落空尘之歌(5) },
    },
    { ...shell },
    { character: 1503 },
  ]);
  assert.ok(glacio.swap(1610, 'normal').ok);
  assert.ok(glacio.swap(1108, 'intro').ok);
  assert.ok(glacio.observe(1108).buffs.some(b => b.source === '重明之羽' && Math.abs(b.value - 0.18) < 1e-10));
  const beneficiary = glacio.swap(1610, 'intro');
  assert.ok(
    beneficiary.ok && hits(beneficiary.events).some(h => Math.abs((modifier(h, '重明之羽') ?? 0) - 0.18) < 1e-10),
  );
  const capGlacio = createBattle({
    character: 1108,
    sequence: 0,
    passives: ['细雪', '无常世'],
    energyRegen: 3,
    equipment: { sonata: 羽落空尘之歌(5) },
    active: false,
  });
  run(capGlacio, input('intro'));
  assert.ok(capGlacio.observe().buffs.some(b => b.source === '重明之羽' && b.value === 0.25));
  const tool = combatTool(toolText('zh'));
  const start = await tool.execute({ character: 1610 });
  assert.equal(start.build?.source, 'template');
  assert.deepEqual(start.build?.panel.leadBonuses, [
    { stat: '湮灭伤害加成', value: 12 },
    { stat: '重击伤害加成', value: 12 },
  ]);
  const slots = (slot: number) =>
    start.build?.panel.contributions.filter(c => c.source === `echo:${slot}`).map(c => [c.stat, c.value]);
  assert.deepEqual(slots(1), [
    ['暴击伤害', 44],
    ['攻击', 150],
    ['暴击', 8.1],
    ['暴击伤害', 16.2],
  ]);
  for (const slot of [2, 3])
    assert.deepEqual(slots(slot), [
      ['湮灭伤害加成', 30],
      ['攻击', 100],
      ['暴击', 8.1],
      ['暴击伤害', 16.2],
      ['重击伤害加成', 8.6],
    ]);
  for (const slot of [4, 5])
    assert.deepEqual(slots(slot), [
      ['攻击', 18],
      ['生命', 2280],
      ['暴击', 8.1],
      ['暴击伤害', 16.2],
      ['攻击', 8.6],
    ]);
  const replay = await tool.execute({
    character: 1610,
    resources: { 苍翎: 1 },
    steps: [execute('千傀重楼'), ult, skill, heavy, basic, basic, basic],
  });
  assert.ok(replay.ok);
  assert.deepEqual(replay.damage?.unresolved, []);
  assert.ok(Math.abs((replay.damage?.totalExpected ?? 0) - 331801.2136529926) < 1e-6);
  const fail = await tool.execute({ character: 1610, steps: [execute('重击·苍剑式')] });
  assert.equal(fail.ok, false);
  await assert.rejects(() => tool.execute({ character: 1610, resonanceMode: '羽剑式' }));
  assert.equal((await tool.execute({ character: 1610, steps: [execute('切换模态·羽剑式')] })).ok, false);
  const partial = await tool.execute({
    character: 1610,
    resources: { 流响: 5 },
    states: ['剑式普攻第4段待用'],
    steps: [execute('普攻·苍剑式第4段·第1击后流转'), skill],
  });
  assert.ok(partial.ok);
  assert.deepEqual(partial.damage?.unresolved, []);
  assert.ok((start.catalog?.length ?? 0) > 0 && partial.estimates.length > 0);
  const compare = await tool.execute({ character: 1610, compareEcho: { slot: 2, mainStat: '攻击' }, steps: [basic] });
  assert.ok(compare.ok);
  const build = prepareTemplate(1610);
  assert.ok(build);
  assert.deepEqual(build.panel.gaps, []);
  for (const action of xuanling.actions) {
    if (!action.damageType) continue;
    for (const id of action.hits) {
      assert.ok(id in hitEnergy);
      assert.ok(id in rates[String(action.node) as keyof typeof rates]);
    }
  }
});

test('流岚与聆风独立到期，飞鸟获取冷却与窗口独立、提前刷新保留已召唤次数', () => {
  const feather = createBattle({
    ...shell,
    states: ['羽剑式', '聆风祀声', '流岚', '湮象风华第2段待用'],
    resources: { 苍翎: 2 },
    cooldowns: ['流岚'],
  });
  run(feather, expire('聆风祀声'));
  assert.ok(feather.observe().states.includes('流岚'));
  assert.ok(!feather.observe().states.includes('湮象风华第2段待用'));
  run(feather, expire('流岚'));
  const h = run(feather, heavy);
  assert.ok(hits(h).every(e => !modifier(e, '流岚')));
  const six = createBattle({
    ...shell,
    sequence: 6,
    states: ['止如槁木'],
    resources: { 流响: 0, 止如槁木召唤次数: 3 },
  });
  run(six, skill);
  assert.equal(stacks(six, '止如槁木召唤次数'), 3);
  run(six, expire('止如槁木'));
  assert.equal(stacks(six, '止如槁木召唤次数'), 0);
});

test('实际武器和虚湮五件仅在附加后生效，首位不重复，四剑余量、间隔、到期及新回放隔离', () => {
  const b = createBattle({ character: 1610, resources: { 苍翎: 1 } });
  const opening = run(b, execute('千傀重楼'), basic);
  assert.equal(opening.filter(e => e.type === 'echoHit').length, 1);
  assert.ok(hits(opening).every(e => !e.modifiers.some(m => m.source === '天之苍苍' || m.source === '羽落空尘之歌')));
  const applied = run(b, ult);
  assert.equal(applied.filter(e => e.type === 'echoHit' && e.damageId === 28004301).length, 1);
  assert.equal(b.observe().activeDamageHit?.remaining, 3);
  const flow = hits(run(b, skill));
  assert.ok(
    flow.every(e =>
      e.modifiers.some(m => m.source === '天之苍苍' && m.stat === 'heavyAmplification' && m.value === 0.36),
    ),
  );
  assert.ok(
    flow.every(e => e.modifiers.some(m => m.source === '天之苍苍' && m.stat === 'defenseIgnore' && m.value === 0.12)),
  );
  assert.ok(
    flow.every(e => e.modifiers.some(m => m.source === '羽落空尘之歌' && m.stat === 'heavyBonus' && m.value === 0.35)),
  );
  assert.ok(flow.every(e => e.modifiers.filter(m => m.source === '千傀重楼' && m.stat === 'heavyBonus').length === 1));
  run(b, heavy);
  assert.equal(b.observe().activeDamageHit?.remaining, 3);
  run(b, basic, basic, basic, ready('千忆剑声'), ready('裁羽寂万音'), ult);
  assert.equal(b.observe().activeDamageHit?.remaining, 2);
  run(b, expire('千忆剑声'), expire('千仞无枝'), expire('玄翎之羽'));
  const next = hits(run(b, skill));
  assert.ok(next.every(e => !e.modifiers.some(m => m.source === '天之苍苍' || m.source === '羽落空尘之歌')));
  assert.equal(b.observe().activeDamageHit, undefined);
  const fresh = createBattle({ character: 1610 });
  assert.equal(fresh.observe().activeDamageHit, undefined);
  assert.ok(!fresh.observe().equipment?.stacks.玄翎之羽);
  const mixed = createBattle({ ...shell, equipment: { sonata: 羽落空尘之歌(4) } });
  run(mixed, ult, skill);
  assert.ok(!mixed.observe().equipment?.stacks.玄翎之羽);
});
