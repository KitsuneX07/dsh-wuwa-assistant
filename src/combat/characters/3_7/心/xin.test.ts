import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, prepareTemplate, 共鸣回响天演溯心, 玉阙玄华, 衔梦照世之心 } from '../../../index.ts';
import { startBattle } from '../../../engine/battle.ts';
import type { BattleEvent, BattleOptions, Command, Input } from '../../../engine/model.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { xin } from './index.ts';
import { rates, hitEnergy } from './data.ts';

const input = (input: Input): Command => ({ type: 'input', input });
const execute = (action: string): Command => ({ type: 'execute', action });
const tick = (state: string): Command => ({ type: 'periodicTick', state });
const expire = (state: string): Command => ({ type: 'stateExpired', state });
const ready = (group: string): Command => ({ type: 'cooldownReady', group });
const enter = { type: 'combatState', inCombat: true } as const;
const leave = { type: 'combatState', inCombat: false } as const;
const basic = input('basicAttack');
const heavy = input('heavyAttack');
const skill = input('resonanceSkill');
const ult = input('liberation');
const intro = input('intro');
const hits = (events: BattleEvent[]) => events.filter(e => e.type === 'hit');
const flare = (events: BattleEvent[]) => events.filter(e => e.type === 'electroFlareDamage');
const casts = (events: BattleEvent[]) => events.flatMap(e => (e.type === 'cast' ? [e.action] : []));
const model = (options: Partial<BattleOptions> = {}) =>
  startBattle(xin, { character: 1311, level: 90, passives: xin.passives, ...options }, undefined, 'electro');
function run(b: ReturnType<typeof startBattle>, ...steps: Command[]) {
  const r = b.run(steps);
  assert.ok(r.ok, JSON.stringify(r));
  return r.events.flat();
}
function resource(b: ReturnType<typeof startBattle>, name: string) {
  return b.observe().resources[name].value;
}
function mod(hit: ReturnType<typeof hits>[number], source: string, stat: string) {
  return hit.modifiers.find(m => m.source === source && m.stat === stat)?.value;
}
const transform = [enter, intro, basic, heavy, ult];
const sequenceGold = [basic, skill, skill, basic, basic, basic, basic, heavy, ult];

test('固定模态拒绝切换，双心资源从逐击到解放，变奏和回路派生独立', () => {
  const electro = model({ resonanceMode: '电磁', active: false });
  assert.throws(() => model({ resonanceMode: '照世相' }), /invalid_resonance_mode/);
  assert.throws(() => model({ resonanceMode: '电磁', states: ['同奏'] }), /invalid_state/);
  assert.throws(() => model({ resonanceMode: '同奏', resources: { 霆心域: 1 } }), /invalid_state/);
  assert.equal(electro.run([execute('共鸣模态·同奏')]).ok, false);
  const red = run(electro, ...transform);
  assert.deepEqual(casts(red), ['变奏技能·应世相·电磁', '普攻·应世相第四段', '重击·应世相·镇红尘', '转相']);
  assert.equal(resource(electro, '应世心'), 0);
  assert.ok(electro.observe().states.includes('照世相'));
  assert.equal(electro.observe().resonanceMode, '电磁');
  assert.equal(resource(electro, '敕令'), 21);
  const beforeLock = run(electro, basic);
  assert.equal(hits(beforeLock).length, 3);
  assert.equal(resource(electro, '照世心'), 30);
  const opened = run(electro, skill);
  assert.equal(hits(opened).filter(h => h.action === '活字心锁').length, 2);
  assert.equal(resource(electro, '照世心'), 300);
  assert.ok(!electro.observe().states.includes('活字心锁·额外照世心待用'));
  run(electro, skill);
  assert.ok(electro.observe().states.includes('统御众机'));
  assert.equal(electro.run([execute('重击·照世相·镇寰宇')]).ok, false);
  const enhanced = run(electro, basic, basic, basic, basic);
  assert.equal(hits(enhanced).length, 19);
  assert.equal(resource(electro, '照世心'), 0);
  assert.equal(resource(electro, '万阙连衡电磁剩余次数'), 0);
  assert.equal(enhanced.filter(e => e.type === 'statusApplied' && e.status === '电磁效应').length, 5);
  assert.ok(electro.observe().actions.万阙垂天);
  run(electro, heavy, ult);
  assert.ok(!electro.observe().states.includes('照世相'));
  assert.ok(!electro.observe().states.includes('心相心生'));
  assert.ok(electro.observe().states.includes('敕令'));
  assert.equal(electro.observe().resonanceMode, '电磁');
  assert.equal(electro.observe().resources.照世心.confidence, 'confirmed');

  const unison = model({ active: false });
  run(unison, enter, intro, basic, basic, heavy, ult);
  assert.equal(unison.observe().resonanceMode, '同奏');
  assert.ok(unison.observe().states.includes('同奏'));
  assert.equal(unison.run([input('swapOut')]).ok, false);
  run(unison, expire('同奏'), input('swapOut'), intro);
  assert.equal(resource(unison, '照世心'), 300);
  assert.ok(unison.observe().states.includes('统御众机'));
  run(unison, expire('统御众机'));
  assert.equal(resource(unison, '照世心'), 0);
  assert.equal(unison.observe().actions.重击·照世相·临寰宇?.type, 'replaced');
});

test('实队今汐同奏预检、响应、溯意消费、灯同辉与装备受益归属', () => {
  const t = createTeam([{ character: 1304, states: ['游龙廻光', '空中'] }, { character: 1311 }, { character: 1505 }]);
  assert.ok(t.act(enter).ok);
  assert.ok(t.act(skill).ok);
  assert.ok(t.observe(1311).states.includes('灯同辉·1304'));
  const before = t.trace.length;
  assert.equal(t.swap(1311, 'normal').ok, false);
  assert.equal(t.trace.length, before);
  assert.ok(t.swap(1311, 'intro').ok);
  const enhanced = t.trace
    .flatMap(step => step.events)
    .filter(e => e.type === 'hit' && e.action === '变奏技能·应世相·诸相同奏');
  assert.equal(enhanced.length, 6);
  assert.ok(enhanced.every(e => e.type === 'hit' && e.damageType === 'resonanceSkill'));
  assert.equal(t.observe(1311).unisonStacks, 2);
  assert.equal(t.observe(1304).unisonStacks, undefined);
  assert.equal(t.observe(1505).unisonStacks, undefined);
  assert.ok(t.observe(1311).states.includes('溯意'));
  assert.equal(t.observe(1311).equipment?.stacks.百巧琢锋, 1);
  assert.equal(t.observe(1311).equipment?.stacks.衔梦照世之心, 1);
  assert.equal(t.observe(1311).equipment?.stacks.天演溯心·追加导电, 1);
  for (const a of [basic, basic, heavy, ult]) assert.ok(t.act(a).ok);
  assert.ok(t.observe(1311).states.includes('同奏'));
  assert.equal(t.swap(1304, 'normal').ok, false);
  assert.ok(t.swap(1304, 'intro').ok);
  const jinhsiEntry = t.trace
    .flatMap(step => step.events)
    .filter(e => e.type === 'hit' && e.source === 1304)
    .at(-1);
  assert.ok(jinhsiEntry?.type === 'hit');
  assert.equal(mod(jinhsiEntry, '身作千灯', 'amplification'), 0.2);
  assert.equal(mod(jinhsiEntry, '同奏增益', 'independentMultiplier'), undefined);
  assert.ok(t.swap(1505, 'normal').ok);
  const shore = t.act(basic);
  assert.ok(shore.ok);
  assert.ok(hits(shore.events).every(h => mod(h, '身作千灯', 'amplification') === undefined));
  assert.ok(t.swap(1311, 'intro').ok);
  assert.ok(!t.observe(1311).states.includes('溯意'));
  assert.ok(t.observe(1311).states.includes('统御众机'));
  assert.equal(t.observe(1311).resources.照世心.value, 300);
  assert.ok(t.trace.flatMap(step => casts(step.events)).includes('变奏技能·照世相·诸相同奏'));
  const responseCount = t.trace
    .flatMap(step => step.events)
    .filter(e => e.type === 'unison' && e.action === 'responded').length;
  assert.equal(responseCount, 1);
  assert.equal(t.observe(1311).unisonStacks, 2);
  assert.ok(t.swap(1505, 'normal').ok);
  assert.ok(t.swap(1311, 'intro').ok);
  assert.equal(t.trace.flatMap(step => casts(step.events)).at(-1), '变奏技能·照世相');
  assert.ok(t.expire(1311, '信步拾清欢').ok);
  assert.equal(t.observe(1311).unisonStacks, 1);

  const other = createTeam([
    { character: 1304, states: ['游龙廻光', '空中'] },
    { character: 1311, resonanceMode: '电磁' },
    { character: 1505 },
  ]);
  assert.ok(other.act(skill).ok);
  assert.ok(other.swap(1311, 'intro').ok);
  assert.equal(other.trace.flatMap(step => casts(step.events)).at(-1), '变奏技能·应世相·电磁');
  assert.equal(other.observe(1311).unisonStacks, undefined);
  assert.ok(!other.observe(1311).states.includes('溯意'));
});

test('雷主加层、保层、扩容、疾霆先补后附加、两名来源及延奏联动', () => {
  // Same 12/13 starting point as the 21:16–21:48 video segment.
  const team = createTeam([
    { character: 1110, sequence: 2, passives: [] },
    { character: 1309, resources: { 电涌: 120 } },
    { character: 1311, resonanceMode: '电磁' },
  ]);
  const view = () => team.observe(1311);
  assert.ok(team.act(enter).ok);
  assert.ok(team.act(ult).ok);
  assert.ok(team.swap(1309, 'normal').ok);
  assert.ok(team.act(skill).ok);
  assert.equal(view().resources.霆霓.value, 10);
  assert.equal(view().targetStacks?.电磁效应.stacks, 10);
  const natural = team.tick(1309, '电磁效应');
  assert.ok(natural.ok);
  assert.equal(flare(natural.events)[0].nextIntervalSeconds, 5);
  assert.equal(view().targetStacks?.电磁效应.stacks, 10);
  assert.ok(team.swap(1311, 'intro').ok);
  assert.equal(view().statusLimits?.电磁效应, 13);
  assert.equal(view().targetStacks?.电磁效应.stacks, 11);
  assert.ok(team.act(basic).ok);
  assert.ok(team.act(heavy).ok);
  assert.equal(view().targetStacks?.电磁效应.stacks, 12);
  assert.equal(view().resources.霆心域.value, 0);
  assert.ok(team.act(ult).ok);
  assert.equal(view().targetStacks?.电磁效应.stacks, 13);
  assert.equal(view().resources.霆心域.value, 5);
  assert.equal(view().targetStacks?.电磁爆发, undefined);
  const bonus = view().buffs.filter(b => b.source.startsWith('循流引兴替·') && b.stat === 'electroBonus');
  assert.equal(
    bonus.reduce((sum, b) => sum + b.value, 0),
    0.5,
  );
  assert.ok(team.act(basic).ok);
  const consume = team.act(skill);
  assert.ok(consume.ok);
  assert.equal(flare(consume.events)[0].rateMultiplier, 1.75);
  assert.equal(view().resources.霆心域.value, 0);
  assert.equal(view().targetStacks?.电磁效应.stacks, 13);
  assert.ok(team.swap(1309, 'intro').ok);
  const rover = team.act(basic);
  assert.ok(rover.ok);
  assert.ok(hits(rover.events).every(h => mod(h, '身作千灯', 'electroAmplification') === 0.2));
  assert.ok(hits(rover.events).every(h => mod(h, '循流引兴替·不啻惊雷', 'electroBonus') === 0.2));
  assert.ok(team.swap(1110, 'normal').ok);
  const other = team.act(basic);
  assert.ok(other.ok);
  assert.ok(hits(other.events).every(h => mod(h, '循流引兴替·不啻惊雷', 'electroBonus') === undefined));

  const noPassive = model({ resonanceMode: '电磁', passives: [], states: ['转相待用'], targetStacks: { 电磁效应: 8 } });
  run(noPassive, ult);
  assert.equal(resource(noPassive, '霆心域'), 3);
  const capped = model({
    resonanceMode: '电磁',
    resources: { 霆心域: 99 },
    states: ['转相待用'],
    targetStacks: { 电磁效应: 10 },
  });
  run(capped, ult);
  assert.equal(resource(capped, '霆心域'), 100);
  assert.equal(capped.observe().targetStacks?.电磁爆发, undefined);
});

test('霆心域红金E末击、切后台清空不结算、三链尾击和六链固定双暴', () => {
  for (const sequence of [0, 1, 6]) {
    const b = model({ sequence, resonanceMode: '电磁', resources: { 霆心域: 19 }, targetStacks: { 电磁效应: 10 } });
    run(b, enter);
    const charge = resource(b, '霆心域');
    const events = run(b, skill);
    const damage = flare(events);
    assert.equal(damage.length, 1);
    assert.equal(damage[0].source, 1311);
    assert.equal(damage[0].rateMultiplier, (sequence >= 1 ? 0.42 : 0.35) * charge);
    assert.equal(resource(b, '霆心域'), 0);
    assert.equal(b.observe().targetStacks?.电磁效应.stacks, 10);
    assert.deepEqual(damage[0].fixedCrit, sequence === 6 ? { critRate: 0.8, critDamage: 2.3 } : undefined);
    if (sequence === 6) assert.equal(mod(hits(events)[0], '不教朝月负今人', 'defenseIgnore'), 0.2);
  }
  const gold = model({
    resonanceMode: '电磁',
    states: ['照世相'],
    resources: { 霆心域: 29 },
    targetStacks: { 电磁效应: 10 },
  });
  const front = run(gold, execute('共鸣技能·照世相·前段'));
  assert.equal(flare(front).length, 0);
  assert.equal(resource(gold, '霆心域'), 29);
  const finish = run(gold, tick('共鸣技能·照世相·尾击待命'));
  assert.equal(flare(finish)[0].rateMultiplier, 0.35 * 29);
  assert.equal(resource(gold, '霆心域'), 0);
  assert.equal(gold.run([tick('共鸣技能·照世相·尾击待命')]).ok, false);
  const off = model({ resonanceMode: '电磁', resources: { 霆心域: 30 }, targetStacks: { 电磁效应: 10 } });
  run(off, execute('共鸣技能·应世相·前段'), input('swapOut'));
  const remaining = run(off, tick('共鸣技能·应世相·尾击待命'));
  assert.equal(hits(remaining).length, 1);
  assert.equal(flare(remaining).length, 0);
  assert.equal(resource(off, '霆心域'), 0);
  assert.equal(resource(off, '应世心'), 9);
  const three = model({
    sequence: 3,
    resonanceMode: '电磁',
    states: ['照世相', '万阙垂天待用'],
    targetStacks: { 电磁效应: 10 },
  });
  const end = run(three, ult);
  assert.equal(hits(end).at(-1)?.damageId, 13112401061);
  assert.equal(flare(end)[0].rateMultiplier, 15);
  assert.equal(flare(end)[0].immediate, true);
});

test('后台敕令显式节拍、前台电磁刷新与飞阙自身排除', () => {
  const t = createTeam([
    { character: 1311, resonanceMode: '电磁', states: ['转相待用'] },
    { character: 1309, resources: { 电涌: 120 } },
    { character: 1505 },
  ]);
  assert.ok(t.act(enter).ok);
  assert.ok(t.act(ult).ok);
  const view = () => t.observe(1311);
  assert.equal(view().resources.敕令.value, 21);
  assert.equal(t.tick(1311, '飞阙待命').ok, false);
  assert.ok(t.act(basic).ok);
  assert.ok(t.tick(1311, '飞阙待命').ok);
  assert.equal(view().resources.飞阙待命次数.value, 2);
  assert.ok(t.swap(1309, 'normal').ok);
  assert.ok(t.act(skill).ok);
  assert.equal(view().resources.飞阙待命次数.value, 3);
  assert.ok(t.tick(1311, '飞阙待命').ok);
  assert.equal(view().resources.飞阙待命次数.value, 2);
  assert.ok(t.tick(1309, '电磁效应').ok);
  assert.equal(view().resources.飞阙待命次数.value, 3);
  assert.ok(t.swap(1505, 'normal').ok);
  assert.ok(t.tick(1311, '飞阙待命').ok);
  const count = view().resources.飞阙待命次数.value;
  assert.ok(t.tick(1309, '电磁效应').ok);
  assert.equal(view().resources.飞阙待命次数.value, count);
  assert.ok(t.tick(1311, '飞阙待命').ok);
  assert.ok(t.tick(1311, '飞阙待命').ok);
  assert.equal(t.tick(1311, '飞阙待命').ok, false);
  const flight = t.trace.flatMap(step => step.events).filter(e => e.type === 'hit' && e.action === '飞阙');
  assert.ok(
    flight.length > 0 &&
      flight.every(e => e.type === 'hit' && e.source === 1311 && e.coordinated && e.damageId === 1311240404),
  );
  assert.equal(view().resources.敕令.value, 21 - flight.length);
  assert.ok(t.expire(1311, '敕令').ok);
  assert.equal(view().resources.敕令.value, 0);
  assert.equal(t.tick(1311, '飞阙待命').ok, false);
});

test('普通派生、空中闲中御按命中数、形态借相、共鸣链冷却与伤害ID', () => {
  const b = model({ sequence: 2, stamina: 100, resonanceMode: '电磁' });
  run(b, enter);
  assert.equal(resource(b, '应世心'), 100);
  const red = run(b, heavy);
  assert.equal(hits(red).at(-1)?.damageId, 13111202131);
  run(b, ult);
  assert.equal(b.observe().inputs.liberation, '借相·应世·地面');
  run(b, ult);
  assert.equal(b.observe().inputs.basicAttack, '普攻·应世相第三段');
  run(b, ready('借相'), ult);
  assert.ok(b.observe().states.includes('心照世相空中'));
  run(b, skill);
  assert.ok(!b.observe().states.includes('心照世相空中'));
  run(b, leave, ready('一念初醒问此身'), enter);
  assert.ok(!b.observe().cooldowns.includes('了尘愿'));
  const hold = model({ stamina: 100 });
  run(hold, input('jump'));
  const repeated = run(hold, { type: 'execute', action: '重击·应世相·闲中御', holdHits: 3 });
  assert.equal(hits(repeated).length, 3);
  assert.equal(resource(hold, '应世心'), 6);
  run(hold, tick('闲中御持续'), basic);
  assert.equal(hold.observe().stamina, 60);
  assert.equal(hold.observe().inputs.basicAttack, '普攻·应世相第二段');
  assert.equal(hold.run([{ type: 'execute', action: '重击·应世相·闲中御', holdHits: 26 }]).ok, false);
  for (const action of xin.actions)
    if (action.damageType)
      for (const id of action.hits) {
        assert.equal((rates as Record<number, Record<number, number[]>>)[action.node]?.[id]?.length, 20, action.id);
        assert.ok(id in hitEnergy, action.id);
      }
});

test('公开工具默认模板逐槽贡献、全伤/首位去重、两模态完整回放、拒绝和估测目录', async () => {
  const tool = combatTool(toolText('zh'));
  const start = await tool.execute({ character: 1311 });
  assert.ok(start.ok);
  assert.equal(start.build?.source, 'template');
  assert.equal(start.state.resonanceMode, '同奏');
  assert.ok(start.catalog?.length);
  assert.equal(start.build?.weapon?.id, 21050116);
  const panel = start.build?.panel;
  assert.ok(panel);
  assert.equal(panel.sets[36], 5);
  assert.deepEqual(panel.leadBonuses, [{ stat: '导电伤害加成', value: 10 }]);
  assert.equal(panel.stats.导电伤害加成, 82);
  assert.equal(panel.stats.共鸣技能伤害加成, 17.2);
  assert.equal(panel.stats.暴击, 77.8);
  assert.equal(panel.stats.暴击伤害, 275);
  const slots = [1, 2, 3, 4, 5].map(i =>
    panel.contributions.filter(c => c.source === `echo:${i}`).map(c => [c.stat, c.value]),
  );
  assert.deepEqual(slots[0], [
    ['暴击伤害', 44],
    ['攻击', 150],
    ['暴击', 8.1],
    ['暴击伤害', 16.2],
  ]);
  for (const i of [1, 2])
    assert.deepEqual(slots[i], [
      ['导电伤害加成', 30],
      ['攻击', 100],
      ['暴击', 8.1],
      ['暴击伤害', 16.2],
      ['共鸣技能伤害加成', 8.6],
    ]);
  for (const i of [3, 4])
    assert.deepEqual(slots[i], [
      ['攻击', 18],
      ['生命', 2280],
      ['暴击', 8.1],
      ['暴击伤害', 16.2],
      ['攻击', 8.6],
    ]);
  const electro = await tool.execute({
    character: 1311,
    resonanceMode: '电磁',
    active: false,
    steps: [...transform, ...sequenceGold, skill, tick('电磁效应'), execute('共鸣回响·天演溯心'), tick('飞阙待命')],
  });
  assert.ok(electro.ok);
  assert.ok(electro.damage?.totalExpected && electro.damage.totalExpected > 0);
  assert.deepEqual(electro.damage?.unresolved, []);
  const abnormal = electro.damage?.additional?.filter(h => h.event.type === 'electroFlareDamage') ?? [];
  assert.equal(abnormal.length, 2);
  assert.ok(abnormal.every(h => h.expected > 0));
  assert.ok(abnormal.some(h => h.event.type === 'electroFlareDamage' && h.event.immediate && h.event.source === 1311));
  assert.ok(
    abnormal.every(
      h =>
        h.event.type === 'electroFlareDamage' &&
        h.event.modifiers.some(m => m.stat === 'electroFlareAmplification' && m.value === 0.3),
    ),
  );
  assert.ok(electro.estimates.length > 0);
  assert.equal(electro.state.resources.照世心.value, 0);
  const same = await tool.execute({
    character: 1311,
    active: false,
    steps: [enter, intro, basic, basic, heavy, ult, execute('身作千灯'), intro, basic, basic, basic, basic, heavy, ult],
  });
  assert.ok(same.ok);
  assert.ok(same.damage?.totalExpected && same.damage.totalExpected > 0);
  assert.deepEqual(same.damage?.unresolved, []);
  const blocked = await tool.execute({ character: 1311, steps: [ult] });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.damage?.totalExpected, 0);
  assert.equal(blocked.state.resources.应世心.value, 0);
  await assert.rejects(() => tool.execute({ character: 1311, resonanceMode: '照世相' }));
  const noSwap = await tool.execute({ character: 1311, steps: [execute('共鸣模态·电磁')] });
  assert.equal(noSwap.ok, false);
  assert.equal(noSwap.state.resonanceMode, '同奏');
  const changed = await tool.execute({ character: 1311, compareEcho: { slot: 2, mainStat: '攻击' }, steps: [skill] });
  assert.ok(changed.ok);
});

test('配装精炼、首位变体、套装档位和条件去重', () => {
  for (let rank = 1; rank <= 5; rank++) {
    const weapon = 玉阙玄华(rank);
    assert.equal(weapon.effects?.[0].stats?.[0].value, [0.36, 0.45, 0.54, 0.63, 0.72][rank - 1]);
    assert.equal(weapon.effects?.[1].value, [0.3, 0.375, 0.45, 0.525, 0.6][rank - 1]);
  }
  assert.equal(衔梦照世之心(4), undefined);
  assert.equal(衔梦照世之心(5)?.pieces, 5);
  const lead = 共鸣回响天演溯心(5, 1311),
    other = 共鸣回响天演溯心(5, 1304);
  assert.equal(lead.additionalHits.length, 5);
  assert.equal(other.additionalHits.length, 4);
  assert.equal(lead.additionalHits.at(-1)?.multiplier, 2.3256);
  assert.equal(other.additionalHits.at(-1)?.multiplier, 1.6416);
  const p = prepareTemplate(1311);
  assert.equal(p?.equipment.echo?.id, 6000225);
  const b = createBattle({ character: 1311, active: false, resonanceMode: '电磁' });
  run(b, enter, intro);
  const strike = hits(run(b, basic))[0];
  assert.equal(mod(strike, '衔梦照世之心', 'critRate'), 0.15);
  assert.equal(mod(strike, '共鸣回响·天演溯心', 'electroBonus'), 0.1);
  assert.equal(
    strike.modifiers
      .filter(m => m.source === '共鸣回响·天演溯心' && m.stat === 'electroBonus')
      .reduce((sum, m) => sum + m.value, 0),
    0.2,
  );
  const enhanced = hits(run(b, heavy))[0];
  assert.equal(mod(enhanced, '玉阙玄华', 'amplification'), 0.36);
  assert.equal(mod(enhanced, '玉阙玄华', 'electroResistance'), -0.1);
  run(b, expire('百巧琢锋'), expire('衔梦照世之心'), expire('天演溯心·追加导电'));
  const after = hits(run(b, skill))[0];
  assert.equal(mod(after, '玉阙玄华', 'amplification'), undefined);
  assert.equal(mod(after, '衔梦照世之心', 'critRate'), undefined);
  assert.equal(after.modifiers.filter(m => m.source === '共鸣回响·天演溯心').length, 1);
});

test('同奏链一/三/四/六的独立来源、伤害倍率与未响应队友', () => {
  const t = createTeam([
    { character: 1304, states: ['游龙廻光', '空中'] },
    { character: 1311, sequence: 6, passives: xin.passives },
    { character: 1505 },
  ]);
  assert.ok(t.act(enter).ok);
  assert.ok(!t.observe(1311).buffs.some(b => b.source === '浮灯照水藏微愿'));
  assert.ok(t.act(skill).ok);
  assert.ok(t.observe(1311).buffs.some(b => b.source === '浮灯照水藏微愿'));
  assert.ok(t.swap(1311, 'intro').ok);
  const after = t.observe(1311);
  assert.equal(after.unisonStacks, 3);
  assert.equal(t.observe(1304).unisonStacks, undefined);
  assert.equal(t.observe(1505).unisonStacks, undefined);
  const first = t.trace.flatMap(step => hits(step.events)).find(h => h.action === '变奏技能·应世相·诸相同奏');
  assert.ok(first);
  assert.equal(first.rateScale, 1.15);
  assert.equal(mod(first, '浮灯照水藏微愿', 'damageBonus'), 0.2);
  for (const a of [basic, basic, heavy, ult]) assert.ok(t.act(a).ok);
  assert.ok(t.swap(1304, 'intro').ok);
  assert.ok(t.swap(1311, 'intro').ok);
  const second = t.trace.flatMap(step => hits(step.events)).find(h => h.action === '变奏技能·照世相·诸相同奏');
  assert.ok(second);
  assert.equal(second.rateScale, 1.45);
  assert.equal(mod(second, '不教朝月负今人', 'vulnerability'), 0.4);
  for (const a of [basic, basic, basic, basic, heavy]) assert.ok(t.act(a).ok);
  const end = t.act(ult);
  assert.ok(end.ok);
  assert.equal(hits(end.events).at(-1)?.damageId, 13112401061);
  assert.equal(mod(hits(end.events)[0], '溪山深处留归梦', 'critDamage'), 0.2 + 0.15 * 3);
  assert.ok(t.expire(1311, '不教朝月负今人').ok);
  assert.equal(t.observe(1311).unisonStacks, 2);
});

test('疾霆期间转火及后续穗穗扩容、离战恢复衰减', () => {
  const t = createTeam([
    { character: 1309, sequence: 2, passives: ['解明', '归枢'], resources: { 电涌: 120 }, level: 90 },
    { character: 1311, resonanceMode: '电磁', resources: { 应世心: 100 } },
    { character: 1110, sequence: 2, passives: [] },
  ]);
  const view = () => t.observe(1311);
  assert.ok(t.act(enter).ok);
  assert.ok(t.act(skill).ok);
  assert.ok(t.swap(1311, 'intro').ok);
  assert.ok(t.act(heavy).ok);
  assert.ok(t.act(ult).ok);
  assert.ok(view().debuffs.includes('疾霆'));
  assert.equal(view().targetStacks?.电磁效应.stacks, 10);
  assert.ok(t.swap(1110, 'normal').ok);
  assert.ok(t.act(ult).ok);
  assert.ok(t.swap(1309, 'normal').ok);
  assert.ok(t.act(ult).ok);
  assert.equal(view().targetStacks?.电磁效应.stacks, 13);
  assert.equal(view().targetStacks?.电磁爆发, undefined);
  assert.ok(t.act({ type: 'defeat' }).ok);
  assert.ok(view().debuffs.includes('疾霆'));
  const nextStacks = view().targetStacks?.电磁效应.stacks;
  assert.ok(nextStacks && nextStacks >= 10);
  assert.ok(t.expire(1311, '心相心生').ok);
  assert.equal(view().resources.霆霓.value, 0);
  assert.ok(!view().debuffs.includes('疾霆'));
  assert.ok(t.act(leave).ok);
  assert.ok(t.tick(1309, '电磁效应').ok);
  assert.equal(view().targetStacks?.电磁效应.stacks, Math.floor(nextStacks / 2));
});
