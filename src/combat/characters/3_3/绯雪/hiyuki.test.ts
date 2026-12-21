import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, prepareTemplate, 灼霜, 雪落无声之愿, 共鸣回响鸣式虚造神型 } from '../../../index.ts';
import { startTeam } from '../../../engine/team.ts';
import { templateCharacter } from '../../../builds/templates.ts';
import { prepareCombatant } from '../../../builds/combatant.ts';
import { sanhua } from '../../1_0/散华/index.ts';
import { mortefi } from '../../1_0/莫特斐/index.ts';
import { hiyuki } from './index.ts';
import type { BattleEvent, CharacterModel, Command, Input } from '../../../engine/model.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';

const input = (input: Input): Command => ({ type: 'input', input });
const execute = (action: string): Command => ({ type: 'execute', action });
const expire = (state: string): Command => ({ type: 'stateExpired', state });
const ready = (group: string): Command => ({ type: 'cooldownReady', group });
const basic = input('basicAttack');
const heavy = input('heavyAttack');
const skill = input('resonanceSkill');
const ult = input('liberation');
const intro = input('intro');
const dodge = input('dodge');
const swapOut = input('swapOut');
const swapIn = input('swapIn');
const passives = ['细雪', '无常世'];
const shell = { character: 1108, sequence: 0, passives, level: 90 };
const hits = (events: BattleEvent[]) => events.filter(e => e.type === 'hit');
const bites = (events: BattleEvent[]) => events.filter(e => e.type === 'glacioChafeDamage');
const cast = (events: BattleEvent[]) => events.find(e => e.type === 'cast')?.action;
function run(b: ReturnType<typeof createBattle>, steps: Command[]) {
  const r = b.run(steps);
  assert.ok(r.ok, JSON.stringify(r));
  return r.events;
}
const warmup = [intro, basic, heavy, ult];
const burst = [...warmup, basic, basic, basic, basic, basic, skill, skill, dodge, basic, basic, basic, heavy];

test('常世身普攻、战技强化及入场，末箭扣除300心念并解锁见心，未就绪拒绝', () => {
  const b = createBattle({ ...shell, active: false, stamina: 100 });
  assert.equal(b.observe().resources.锻雪·归刃.value, 1);
  const events = run(b, warmup);
  assert.deepEqual(events.map(cast), ['霜锋', '普攻·常世身第3段', '重击·寒簇·常世身', '预求我身·见心']);
  assert.deepEqual(
    hits(events[2]).map(e => e.damageId),
    [11080050030, 11080050030, 11080050070],
  );
  const spend = events[2].findIndex(e => e.type === 'resource' && e.resource === '心念');
  assert.ok(spend > events[2].findIndex(e => e.type === 'hit' && e.damageId === 11080050030));
  assert.ok(spend < events[2].findIndex(e => e.type === 'hit' && e.damageId === 11080050070));
  assert.equal(bites(events[2]).length, 1);
  assert.equal(bites(events[3]).length, 4);
  assert.equal(b.observe().resources.寒意.value, 50);
  assert.equal(b.observe().resources.武霜·居合.value, 3);
  assert.ok(b.observe().states.includes('预求身'));
  assert.equal(b.run([expire('预求身')]).ok, false);
  const c = createBattle(shell);
  const before = c.observe();
  assert.equal(c.run([ult]).ok, false);
  assert.equal(c.run([execute('重击·寒簇·常世身')]).ok, false);
  assert.deepEqual(c.observe(), before);
  run(c, [skill, basic]);
  assert.equal(c.observe().resources.心念.value, 200);
  run(c, [basic, basic, basic]);
  assert.equal(c.observe().resources.心念.value, 300);
  const d = createBattle(shell);
  run(d, [skill, swapOut, swapIn, basic]);
  assert.equal(d.observe().resources.心念.value, 100);
  assert.throws(() => createBattle({ ...shell, resonanceMode: '预求身' }), /invalid_resonance_mode/);
});

test('寒意逐击、地空霜罚共用两次、居合连续消耗与枯霜时停', () => {
  const b = createBattle({ ...shell, active: false });
  run(b, warmup);
  const a = run(b, [basic, basic, basic, basic, basic]);
  assert.deepEqual(
    a.map(e => hits(e).length),
    [1, 2, 5, 5, 2],
  );
  assert.equal(b.observe().resources.寒意.value, 161);
  assert.equal(b.observe().resources.寒意.confidence, 'estimated');
  const e = run(b, [skill, skill]);
  assert.deepEqual(e.map(cast), ['霜罚·白玉切', '霜罚·落华']);
  assert.equal(b.observe().resources.寒意.value, 300);
  assert.equal(b.observe().resources.霜罚剩余次数.value, 0);
  const before = b.observe();
  assert.equal(b.run([skill]).ok, false);
  assert.deepEqual(b.observe(), before);
  run(b, [dodge, basic, basic, basic]);
  assert.equal(b.observe().resources.寒意.value, 0);
  assert.equal(b.observe().resources.寒意.confidence, 'confirmed');
  assert.equal(b.observe().resources.淬寒·枯霜.value, 3);
  const frozen = run(b, [
    { type: 'input', input: 'heavyAttack', hitOffsetsMs: [0, 100, 200, 300, 400, 500, 600, 700, 800] },
  ])[0];
  assert.equal(frozen.find(e => e.type === 'cast')?.freezeTimers, true);
  assert.equal(hits(frozen).length, 9);
  assert.equal(bites(frozen)[0].offsetMs, 800);
  assert.equal(b.observe().resources.锻雪·归刃.value, 2);
  assert.equal(b.observe().resources.淬寒·枯霜.value, 0);
  run(b, [ready('霜罚·白玉切/霜罚·落华')]);
  assert.equal(b.observe().resources.霜罚剩余次数.value, 1);
});

test('居合先附加再霜结，未强化也可消费已满霜冻，霜罚可移除', () => {
  const readyState = {
    ...shell,
    states: ['预求身', '居合架势'],
    resources: { 寒意: 200, 武霜·居合: 1 },
    targetStacks: { 霜冻效应: 9 },
  };
  const b = createBattle(readyState);
  const e = run(b, [basic])[0];
  assert.equal(bites(e).length, 3);
  assert.equal(e.filter(e => e.type === 'frostbind').length, 1);
  assert.ok(b.observe().debuffs.includes('霜结'));
  assert.equal(b.observe().targetStacks?.霜冻效应, undefined);
  const next = run(b, [basic])[0];
  assert.equal(bites(next).length, 0);
  assert.equal(b.observe().resources.淬寒·枯霜.value, 1);
  run(b, [skill]);
  assert.ok(!b.observe().debuffs.includes('霜结'));
  const c = createBattle({ ...readyState, resources: { 寒意: 100 }, targetStacks: { 霜冻效应: 10 } });
  assert.ok(run(c, [basic])[0].some(e => e.type === 'frostbind'));
  const d = createBattle({ ...readyState, targetStacks: { 霜冻效应: 6 } });
  assert.ok(!run(d, [basic])[0].some(e => e.type === 'frostbind'));
});

test('归刃点按不足3不消耗、满3全耗、蓄力1/2/3检查资源并使用对应倍率', () => {
  for (const count of [0, 1, 2, 3]) {
    const b = createBattle({ ...shell, states: ['预求身'], resources: { 锻雪·归刃: count, 寒意: 100 } });
    const e = run(b, [ult])[0];
    assert.equal(b.observe().resources.锻雪·归刃.value, count === 3 ? 0 : count);
    assert.deepEqual(
      hits(e).map(e => e.damageId),
      count === 3 ? [1108131301, 1108131302] : [1108131001, 1108131002],
    );
    assert.ok(!b.observe().states.includes('预求身'));
    assert.equal(b.observe().resources.寒意.value, 0);
  }
  for (const count of [1, 2, 3]) {
    const b = createBattle({ ...shell, states: ['预求身'], resources: { 锻雪·归刃: 3 } });
    const e = run(b, [execute(`预求我身·归刃·蓄力${count}点`)])[0];
    assert.equal(b.observe().resources.锻雪·归刃.value, 3 - count);
    assert.deepEqual(
      hits(e).map(e => e.damageId),
      [1108131001 + count * 100, 1108131002 + count * 100],
    );
    assert.equal(e.find(e => e.type === 'cast')?.freezeTimers, true);
  }
  const b = createBattle({ ...shell, states: ['预求身'], resources: { 锻雪·归刃: 1 } });
  const before = b.observe();
  assert.equal(b.run([execute('预求我身·归刃·蓄力2点')]).ok, false);
  assert.deepEqual(b.observe(), before);
});

test('沉息、见切派生、空中居合重置及处决接段，普通切出保留形态', () => {
  const b = createBattle({ ...shell, states: ['预求身'], resources: { 寒意: 40 }, stamina: 100 });
  run(b, [execute('重击·预求身·沉息'), { type: 'periodicTick', state: '沉息' }]);
  assert.equal(b.observe().stamina, 70);
  assert.equal(b.run([basic]).ok, false);
  run(b, [execute('重击·预求身·见切松手')]);
  assert.equal(b.observe().inputs.basicAttack, '普攻·预求身第4段');
  run(b, [basic, basic]);
  run(b, [skill, basic]);
  assert.equal(b.observe().inputs.basicAttack, '空中攻击·预求身第2段');
  run(b, [dodge, basic, basic]);
  assert.equal(b.observe().inputs.basicAttack, '空中攻击·预求身第1段');
  run(b, [{ type: 'tuneBreak' }]);
  assert.equal(b.observe().inputs.basicAttack, '普攻·预求身第3段');
  run(b, [basic, swapOut, swapIn]);
  assert.equal(b.observe().inputs.basicAttack, '普攻·预求身第4段');
  assert.ok(b.observe().states.includes('预求身'));
});

test('共鸣链替换倍率、非战斗恢复、三链编队雪锈、四链团队增益与六链暴伤', () => {
  const b = createBattle({
    ...shell,
    sequence: 6,
    active: false,
    states: ['雪锈编队满2秒'],
    resources: { 锻雪·归刃: 0, 霜罚额外寒意次数: 0 },
  });
  run(b, [expire('雪锈编队满2秒'), ...warmup]);
  assert.equal(b.observe().resources.雪锈.value, 2);
  assert.equal(b.observe().resources.武霜·居合.value, 3);
  const pre = run(b, [basic, basic]);
  assert.deepEqual(
    pre.map(e => hits(e)[0].damageId),
    [11081010011, 11081020011],
  );
  assert.deepEqual(
    pre.map(e => bites(e).length),
    [2, 2],
  );
  const skillHits = run(b, [skill, skill]);
  assert.equal(hits(skillHits[0])[0].damageId, 11081110011);
  assert.ok(hits(skillHits[0])[0].modifiers.some(m => m.source === '有如苇草浮沉' && m.value === 0.2));
  run(b, [dodge, basic, basic]);
  assert.equal(b.observe().resources.武霜·居合.value, 1);
  run(b, [execute('脱离战斗'), expire('绯雪非战斗满4秒')]);
  assert.equal(b.observe().resources.锻雪·归刃.value, 3);
  assert.equal(b.observe().resources.武霜·居合.value, 3);
  assert.equal(b.observe().resources.霜罚剩余次数.value, 2);
  assert.equal(b.observe().resources.霜罚额外寒意次数.value, 2);
  const ending = run(b, [ult])[0];
  assert.ok(hits(ending)[0].modifiers.some(m => m.source === '纵使前路永夜无终' && m.value === 5));
  assert.ok(hits(ending)[0].modifiers.some(m => m.source === '纵使前路永夜无终' && m.value === 0.4));
  const c = createBattle({ ...shell, resources: { 锻雪·归刃: 0 } });
  run(c, [execute('脱离战斗'), expire('绯雪非战斗满4秒')]);
  assert.equal(c.observe().resources.锻雪·归刃.value, 1);
  assert.equal(c.run([expire('绯雪非战斗满4秒')]).ok, false);
});

test('真实千咲的虚湮计雪锈，绯雪施加获得第二层，延奏只给其他队员且需霜渐条件', () => {
  const t = createTeam([{ character: 1508 }, { character: 1108 }, { character: 1107 }]);
  assert.ok(t.act({ type: 'lockTarget' }).ok);
  assert.ok(t.act(basic).ok);
  assert.equal(t.observe(1108).resources.雪锈.value, 1);
  assert.ok(t.swap(1108, 'intro').ok);
  assert.equal(t.observe(1108).resources.雪锈.value, 2);
  const damage = t.trace.filter(s => s.character === 1108).flatMap(s => bites(s.events));
  assert.equal(damage.length, 1);
  assert.equal(damage[0].limit, 13);
  assert.equal(damage[0].extraRate, undefined);
  const next = t.act(basic);
  assert.ok(next.ok);
  assert.equal(bites(next.events).length, 2);
  assert.equal(bites(next.events)[1].extraRate, 1.02);
  assert.ok(t.swap(1107, 'intro').ok);
  const hit = t.trace.filter(s => s.character === 1107).flatMap(s => hits(s.events));
  assert.ok(hit.some(e => e.modifiers.some(m => m.source === '挽雪照身' && m.value === 0.2)));
  assert.ok(hit.some(e => e.modifiers.some(m => m.source === '落雪' && m.value === 0.25)));
  assert.ok(t.swap(1108, 'normal').ok);
  assert.equal(t.observe(1108).resources.雪锈.value, 2);
});

test('三人来源去重及全队霜冻转换、后台关闭加深和追加，六链最终乘区仍有效', () => {
  const ally = (model: CharacterModel): CharacterModel => ({
    ...model,
    onCast: a =>
      a.input === 'basicAttack'
        ? { negativeStatus: { name: '霜渐效应', stacks: 2 }, states: [{ name: '霜渐追加' }] }
        : {},
    onHit: () => ({}),
    delayedAttack: {
      state: '霜渐追加',
      tick: s =>
        s.states.has('霜渐追加')
          ? { hits: [], effect: { negativeStatus: { name: '霜渐效应', stacks: 1 }, removeStates: ['霜渐追加'] } }
          : undefined,
    },
  });
  const a = ally(sanhua);
  const c = ally(mortefi);
  const t = startTeam(
    [
      { ...shell, sequence: 6 },
      { character: a.id, level: 80 },
      { character: c.id, level: 90 },
    ],
    id => ({ model: id === hiyuki.id ? hiyuki : id === a.id ? a : c }),
  );
  assert.ok(t.swap(a.id, 'normal').ok);
  assert.ok(t.act(basic).ok);
  assert.equal(t.observe(1108).resources.雪锈.value, 2);
  assert.ok(t.act(basic).ok);
  assert.equal(t.observe(1108).resources.雪锈.value, 2);
  assert.ok(t.swap(c.id, 'normal').ok);
  const e = t.act(basic);
  assert.ok(e.ok);
  assert.equal(t.observe(1108).resources.雪锈.value, 3);
  assert.equal(bites(e.events).length, 2);
  assert.ok(bites(e.events).every(e => e.bite && e.source === c.id && !e.extraRate));
  assert.equal(bites(e.events)[0].finalMultiplier, undefined);
  assert.equal(bites(e.events)[1].finalMultiplier, 1.25);
  assert.ok(t.swap(1108, 'intro').ok);
  const own = t.trace.filter(s => s.character === 1108).flatMap(s => bites(s.events));
  assert.equal(own.at(-1)?.extraRate, 1.02 * 5.88);
  const before = t.trace.length;
  assert.ok(t.tick(c.id, '霜渐追加').ok);
  const pair = t.trace.slice(before).flatMap(step => bites(step.events));
  assert.equal(pair.length, 2);
  assert.deepEqual(pair.map(e => e.source).sort(), [hiyuki.id, c.id].sort());
  assert.ok(
    pair.every(
      e =>
        e.origin === c.id &&
        e.finalMultiplier === 1.25 &&
        e.modifiers.some(m => m.stat === 'glacioChafeAmplification' && m.value === 0.6),
    ),
  );
  assert.equal(pair.find(e => e.source === hiyuki.id)?.extraRate, 1.02 * 5.88);
});

test('装备精炼逐档、套装门槛、首位声骸逐击及落雪互斥，公开工具模板与拒绝', async () => {
  const template = templateCharacter(1108);
  assert.ok(template?.weapon);
  for (let rank = 1; rank <= 5; rank++) {
    const prepared = prepareCombatant(
      { ...template, weapon: { ...template.weapon, resonanceLevel: rank } },
      { enemyLevel: 100, glacioResistance: 0.1 },
    );
    assert.equal(prepared.panel.contributions.find(c => c.source === 'weapon_passive')?.value, 12 + 3 * (rank - 1));
    assert.deepEqual(prepared.panel.excluded, []);
    const weapon = 灼霜(rank);
    assert.equal(weapon.effects[0].value, [0.28, 0.35, 0.42, 0.49, 0.56][rank - 1]);
    assert.equal(weapon.effects[1].value, [0.1, 0.125, 0.15, 0.175, 0.2][rank - 1]);
    assert.equal(weapon.effects[2].value, [0.2, 0.25, 0.3, 0.35, 0.4][rank - 1]);
  }
  assert.equal(雪落无声之愿(4), undefined);
  assert.equal(雪落无声之愿(5)?.pieces, 5);
  assert.equal(共鸣回响鸣式虚造神型(5).additionalHits.length, 5);
  const tool = combatTool(toolText('zh'));
  const initial = await tool.execute({ character: 1108 });
  assert.equal(initial.build?.source, 'template');
  assert.ok(initial.catalog?.some(estimate => estimate.resource === '寒意' && estimate.method === 'split_combo_total'));
  assert.deepEqual(initial.build?.panel.sets, { 30: 5 });
  assert.deepEqual(initial.build?.panel.excluded, []);
  assert.deepEqual(
    initial.build?.slots?.map(s => s.cost),
    [4, 3, 3, 1, 1],
  );
  const contributions = (slot: number) =>
    initial.build?.panel.contributions.filter(c => c.source === `echo:${slot}`).map(c => [c.stat, c.value]);
  assert.deepEqual(contributions(1), [
    ['暴击伤害', 44],
    ['攻击', 150],
    ['暴击', 8.1],
    ['暴击伤害', 16.2],
  ]);
  for (const slot of [2, 3])
    assert.deepEqual(contributions(slot), [
      ['冷凝伤害加成', 30],
      ['攻击', 100],
      ['暴击', 8.1],
      ['暴击伤害', 16.2],
      ['共鸣解放伤害加成', 8.6],
    ]);
  for (const slot of [4, 5])
    assert.deepEqual(contributions(slot), [
      ['攻击', 18],
      ['生命', 2280],
      ['暴击', 8.1],
      ['暴击伤害', 16.2],
      ['攻击', 8.6],
    ]);
  assert.equal(initial.build?.panel.stats.冷凝伤害加成, 70);
  assert.equal(initial.build?.panel.stats.共鸣解放伤害加成, 17.2);
  assert.equal(initial.build?.panel.stats.共鸣效率, 100);
  assert.deepEqual(initial.build?.panel.leadBonuses, [
    { stat: '冷凝伤害加成', value: 12 },
    { stat: '共鸣解放伤害加成', value: 12 },
  ]);
  const result = await tool.execute({
    character: 1108,
    active: false,
    steps: [...burst, execute('预求我身·归刃·蓄力2点')],
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.damage?.unresolved, []);
  assert.ok(Math.abs((result.damage?.totalExpected ?? 0) - 694511.1162094233) < 1e-6);
  assert.ok(result.estimates.length > 0);
  const failure = await tool.execute({ character: 1108, steps: [ult] });
  assert.equal(failure.ok, false);
  const echo = await tool.execute({ character: 1108, steps: [execute('共鸣回响·鸣式·虚造神型')] });
  assert.equal(echo.damage?.hits.length, 6);
  const compare = await tool.execute({ character: 1108, compareEcho: { slot: 2, mainStat: '攻击' }, steps: [basic] });
  assert.ok(compare.ok);
  const build = prepareTemplate(1108);
  assert.ok(build);
  const b = createBattle({ character: 1108, active: false });
  const e = run(b, [intro, basic, heavy]);
  assert.ok(!hits(e[0])[0].modifiers.some(m => m.source === '灼霜'));
  assert.ok(!bites(e[0])[0].modifiers.some(m => m.source === '霜冻效应'));
  assert.ok(bites(e[0])[0].modifiers.some(m => m.source === '灼霜' && m.value === 0.2));
  assert.ok(bites(e[1])[0].modifiers.some(m => m.source === '霜冻效应' && m.value === 0.3));
  assert.equal(result.damage?.additional[0].expected, 3949.1820333161954);
  assert.equal(result.damage?.additional[1].expected, 4936.477541645244);
  assert.ok(hits(e[2])[0].modifiers.some(m => m.stat === 'defenseIgnore' && m.value === 0.1));
  assert.ok(!hits(e[2])[0].modifiers.some(m => m.stat === 'critRate' && m.value === 0.25));
  assert.ok(hits(e[2])[1].modifiers.some(m => m.stat === 'critRate' && m.value === 0.25));
});

test('全队离战与入战传递后台恢复，提前进入战斗取消等待，重复声明拒绝', () => {
  const t = createTeam([
    { character: 1107 },
    {
      ...shell,
      sequence: 2,
      states: ['预求身'],
      resources: { 锻雪·归刃: 0, 武霜·居合: 0, 霜罚剩余次数: 0, 霜罚额外寒意次数: 0 },
    },
    { character: 1503 },
  ]);
  assert.ok(t.act({ type: 'combatState', inCombat: false }).ok);
  assert.ok(t.observe(1108).states.includes('绯雪非战斗满4秒'));
  assert.equal(t.act({ type: 'combatState', inCombat: false }).ok, false);
  assert.ok(t.act({ type: 'combatState', inCombat: true }).ok);
  assert.equal(t.act({ type: 'combatState', inCombat: true }).ok, false);
  assert.equal(t.expire(1108, '绯雪非战斗满4秒').ok, false);
  assert.equal(t.observe(1108).resources.锻雪·归刃.value, 0);
  assert.ok(t.act({ type: 'combatState', inCombat: false }).ok);
  assert.ok(t.expire(1108, '绯雪非战斗满4秒').ok);
  assert.equal(t.observe(1108).resources.锻雪·归刃.value, 3);
  assert.equal(t.observe(1108).resources.武霜·居合.value, 3);
  assert.equal(t.observe(1108).resources.霜罚剩余次数.value, 2);
  assert.equal(t.observe(1108).resources.霜罚额外寒意次数.value, 2);
  assert.equal(t.expire(1108, '绯雪非战斗满4秒').ok, false);
});

test('常世身与预求身三段脱手，已命中不重复，后台末击关闭前台雪锈加深', () => {
  const t = createTeam([shell, { character: 1107 }, { character: 1503 }]);
  assert.ok(t.act(skill).ok);
  const common = t.act(execute('普攻·常世身第3段·1击后脱手'));
  assert.ok(common.ok);
  assert.equal(hits(common.events).length, 1);
  assert.equal(bites(common.events).length, 0);
  assert.equal(t.observe(1108).resources.心念.value, 200);
  assert.ok(t.swap(1107, 'normal').ok);
  assert.ok(t.tick(1108, '普攻·常世身第3段·1击后脱手·待命').ok);
  const commonTail = t.trace.filter(step => step.character === 1108).at(-1)?.events ?? [];
  assert.equal(hits(commonTail).length, 5);
  assert.equal(bites(commonTail).length, 1);
  assert.equal(t.tick(1108, '普攻·常世身第3段·1击后脱手·待命').ok, false);
  assert.ok(t.swap(1108, 'intro').ok);
  assert.ok(t.act(heavy).ok);
  assert.ok(t.act(ult).ok);
  assert.ok(t.act(basic).ok);
  assert.ok(t.act(basic).ok);
  const enhanced = t.act(execute('普攻·预求身第3段·1击后脱手'));
  assert.ok(enhanced.ok);
  assert.equal(hits(enhanced.events).length, 1);
  assert.equal(bites(enhanced.events).length, 0);
  assert.ok(t.swap(1107, 'normal').ok);
  assert.ok(t.tick(1108, '普攻·预求身第3段·1击后脱手·待命').ok);
  const tail = t.trace.filter(step => step.character === 1108).at(-1)?.events ?? [];
  assert.equal(hits(tail).length, 4);
  assert.equal(bites(tail).length, 1);
  assert.ok(!bites(tail)[0].modifiers.some(m => m.stat === 'glacioChafeAmplification'));
  assert.equal(t.observe(1108).resources.寒意.value, 107);
  assert.ok(t.swap(1108, 'normal').ok);
  assert.equal(t.observe(1108).inputs.basicAttack, '普攻·预求身第4段');
});
