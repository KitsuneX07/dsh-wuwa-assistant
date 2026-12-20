import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, prepareTemplate, settleCharacterDamage, type Input } from '../../../index.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { 裁春 } from '../../../weapons/迅刀/裁春/index.ts';
import { 千古洑流 } from '../../../weapons/迅刀/千古洑流/index.ts';
import { rates, hitEnergy } from './data.ts';

const character = 1603;
const input = (input: Input) => ({ type: 'input' as const, input });
const execute = (action: string, holdHits?: number) => ({ type: 'execute' as const, action, holdHits });
const ready = (group: string) => ({ type: 'cooldownReady' as const, group });
const expiry = (state: string) => ({ type: 'stateExpired' as const, state });
const basic = input('basicAttack');
const heavy = input('heavyAttack');
const skill = input('resonanceSkill');
const burst = input('liberation');
const intro = input('intro');
const flower = execute('一日花');
const tool = combatTool(toolText('zh'));

test('公开工具默认模板、双形态全命中和一日花回放', async () => {
  const q = await tool.execute({ character });
  assert.equal(q.build?.source, 'template');
  assert.equal(q.build?.weapon?.id, 21020026);
  assert.equal(q.build?.weapon?.rank, 1);
  assert.equal(q.build?.equipment.echo?.id, 6000090);
  assert.deepEqual(
    q.build?.slots?.map(slot => [slot.cost, ...slot.mainStats.map(stat => stat.value)]),
    [
      [4, '44%', '150'],
      [3, '30%', '100'],
      [3, '30%', '100'],
      [1, '18%', '2280'],
      [1, '18%', '2280'],
    ],
  );
  assert.ok(q.build?.slots?.every(slot => slot.sonata?.id === 6));
  assert.deepEqual(
    q.build?.slots?.map(slot => slot.subStats.map(stat => [stat.name, stat.value])),
    [
      [
        ['暴击', '8.1%'],
        ['暴击伤害', '16.2%'],
      ],
      [
        ['暴击', '8.1%'],
        ['暴击伤害', '16.2%'],
        ['普攻伤害加成', '8.6%'],
      ],
      [
        ['暴击', '8.1%'],
        ['暴击伤害', '16.2%'],
        ['普攻伤害加成', '8.6%'],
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
  assert.equal(q.build?.setup.attack, 2187);
  assert.equal(q.build?.setup.critRate, 0.698);
  assert.equal(q.build?.setup.critDamage, 2.91);
  assert.equal(q.build?.setup.havocBonus, 0.7);
  assert.equal(q.build?.setup.typeBonus?.basic, 0.172);
  assert.equal(q.build?.panel.stats.共鸣效率, 100);
  assert.deepEqual(q.build?.panel.leadBonuses, [
    { stat: '湮灭伤害加成', value: 12 },
    { stat: '普攻伤害加成', value: 12 },
  ]);
  assert.deepEqual(q.build?.panel.excluded, []);
  assert.deepEqual(q.state.passives, ['温床', '侵占']);
  assert.ok(q.catalog?.some(item => item.trigger === 'hitCost' && item.resource === '红椿·蕊'));
  const r = await tool.execute({
    character,
    active: false,
    steps: [
      intro,
      skill,
      basic,
      basic,
      basic,
      heavy,
      basic,
      burst,
      flower,
      input('jump'),
      ready('resonanceSkill'),
      skill,
      basic,
      basic,
      basic,
      heavy,
      basic,
      execute('缠绕'),
    ],
  });
  assert.ok(r.ok);
  assert.deepEqual(
    r.trace.slice(0, 9).map(step => step.action),
    ['八千春秋', '红椿盛绽', '蔓舞第一段', '蔓舞第二段', '蔓舞第三段', '烬华蔓舞', '蔓舞第四段', '芳华绽烬', '一日花'],
  );
  assert.equal(r.trace[5].damageIds.length, 19);
  assert.equal(r.trace[8].resources.红椿·蕊, 100);
  assert.equal(r.trace[8].resources.酣梦层数, 10);
  assert.equal(r.damage?.unresolved.length, 0);
  assert.equal(r.state.active, false);
  assert.ok(!r.state.states.includes('含苞状态'));
  assert.equal(r.state.resources.红椿·蕾.value, 0);
  assert.ok(r.estimates.some(item => item.action === '烬华蔓舞'));
  const hits = r.damage?.hits ?? [];
  assert.equal(hits.filter(hit => hit.event.type === 'outroHit').length, 2);
  const first = hits.find(hit => hit.event.type === 'hit' && hit.event.action === '红椿盛绽');
  assert.ok(first);
  assert.equal(first.event.type, 'hit');
  assert.equal(first.input.multiplier, rates[2][1603010001][9] / 10000);
  assert.equal(
    first.event.modifiers.filter(modifier => modifier.source === '梦魇·无冠者' && modifier.value === 0.12).length,
    2,
  );
  const empowered = hits.find(hit => hit.event.type === 'hit' && hit.event.action === '旋舞');
  assert.ok(empowered);
  assert.equal(empowered.input.multiplier, (rates[2][1603012001][9] / 10000) * 2);
});

test('白椿普攻、重击派生、红椿长按与短按互斥，失败无副作用', () => {
  const battle = createBattle({ character, sequence: 0, passives: [], stamina: 100 });
  const r = battle.run([basic, basic, basic, execute('普攻第四段', 12), basic, heavy, heavy, basic]);
  assert.ok(r.ok);
  assert.deepEqual(
    r.events.map(events => events.find(e => e.type === 'cast')?.action),
    ['普攻第一段', '普攻第二段', '普攻第三段', '普攻第四段', '普攻第五段', '修枝', '普攻第四段·长按', '普攻第五段'],
  );
  assert.equal(r.events[3].filter(e => e.type === 'hit').length, 12);
  const pruning = r.events[5].find(e => e.type === 'hit');
  assert.ok(pruning?.type === 'hit' && pruning.damageType === 'heavy');
  const red = createBattle({ character, sequence: 0, passives: ['温床'] });
  assert.ok(red.run([skill, basic, basic, basic]).ok);
  const before = red.observe();
  assert.equal(red.run([execute('烬华蔓舞', 20)]).ok, false);
  assert.deepEqual(red.observe(), before);
  assert.equal(red.run([skill]).ok, false);
  assert.deepEqual(red.observe(), before);
  const held = red.run([execute('烬华蔓舞', 7)]);
  assert.ok(held.ok);
  assert.equal(held.events[0].filter(e => e.type === 'hit').length, 7);
  assert.equal(red.observe().inputs.basicAttack, '蔓舞第四段');
  assert.ok(red.run([input('jump')]).ok);
  assert.ok(!red.observe().states.includes('盛绽状态'));
});

test('逐击蕊消耗、基础回能、层数与耗尽的倍率边界', () => {
  const normal = createBattle({ character, sequence: 0, passives: [], resources: { 红椿·蕊: 12 } });
  const r = normal.run([basic, basic, basic]);
  assert.ok(r.ok);
  assert.equal(r.state.resources.红椿·蕊.value, 0);
  assert.equal(r.state.resources.红椿·蕾.value, 1);
  assert.equal(r.state.resources.红椿·蕾进度.value, 2);
  assert.equal(r.state.resources.红椿·蕾.confidence, 'estimated');
  const r1 = r.events[0].find(e => e.type === 'resource' && e.kind === 'hit');
  assert.ok(r1?.type === 'resource');
  assert.equal(r1.base, (hitEnergy[1603001001] * 1.5) / 100);
  const r3 = r.events[2].filter(e => e.type === 'resource' && e.kind === 'hit');
  assert.ok(
    r3.every(e => e.type === 'resource' && e.base === hitEnergy[1603003001] / 100 && e.confidence === 'estimated'),
  );
  const start = createBattle({
    character,
    sequence: 0,
    passives: [],
    states: ['含苞状态'],
    resources: { 红椿·蕊: 3, 酣梦层数: 10 },
  });
  const hit = start.run([basic, basic]);
  assert.ok(hit.ok);
  assert.equal(hit.events[0].filter(e => e.type === 'resource' && e.kind === 'hit').length, 0);
  assert.equal(hit.events[0].find(e => e.type === 'hit')?.rateScale, 2);
  assert.ok(!hit.state.states.includes('含苞状态'));
  assert.equal(hit.state.resources.酣梦层数.value, 0);
  assert.ok(hit.events[1].some(e => e.type === 'resource' && e.kind === 'hit'));
  assert.equal(hit.events[1].find(e => e.type === 'hit')?.rateScale, 1);
  assert.ok(normal.run([flower]).ok);
  assert.equal(normal.observe().resources.红椿·蕊.confidence, 'confirmed');
  assert.equal(normal.observe().resources.红椿·蕾.confidence, 'confirmed');
  assert.equal(normal.observe().resources.酣梦层数.confidence, 'estimated');
  assert.ok(normal.run([expiry('含苞状态')]).ok);
  assert.equal(normal.observe().resources.酣梦层数.value, 0);
});

test('一日花不触发战技装备，裁春消耗生效，普通切出清除含苞但保留延奏强化', () => {
  const battle = createBattle({ character });
  const initial = battle.run([flower]);
  assert.ok(initial.ok);
  const hit = initial.events[0].find(e => e.type === 'hit');
  assert.ok(hit?.modifiers.some(m => m.source === '裁春' && m.stat === 'basicBonus' && m.value === 0.4));
  const after = battle.run([input('swapOut'), input('swapIn'), execute('缠绕')]);
  assert.ok(after.ok);
  assert.equal(after.state.equipment?.stacks.裁春·消耗, undefined);
  assert.ok(!after.state.states.includes('含苞状态'));
  assert.ok(!after.state.states.includes('缠绕强化'));
  assert.equal(after.events[2].filter(e => e.type === 'outroHit').length, 2);
  const bare = createBattle({ character, equipment: { weapon: 千古洑流(1) } });
  assert.ok(bare.run([flower]).ok);
  assert.equal(bare.observe().equipment?.stacks.千古洑流, undefined);
  const team = createTeam([{ character }, { character: 1204, sequence: 1, states: ['浮翼狂想'] }, { character: 1503 }]);
  assert.ok(team.act(flower).ok);
  const coordinated = team.trace.flatMap(step => step.events).filter(e => e.type === 'hit' && e.coordinated);
  // Only the basic hit triggers Mortefi, not his S1 skill-cast double hit.
  assert.equal(coordinated.length, 1);
  assert.ok(team.ready(1204, '加强音').ok);
  const start = team.trace.length;
  assert.ok(team.act(skill).ok);
  assert.ok(
    team
      .traceSince(start)
      .flatMap(step => step.events)
      .filter(e => e.type === 'hit' && e.coordinated).length >= 2,
  );
});

test('共鸣链1–6：变奏、解放、含苞、队伍普攻和永生花窗口', () => {
  for (const sequence of [0, 1, 2, 3, 4, 5, 6]) {
    const battle = createBattle({ character, sequence, active: false, passives: [] });
    const r = battle.run([intro, burst, flower]);
    assert.ok(r.ok);
    assert.equal(r.events[0].find(e => e.type === 'hit')?.damageId, sequence >= 5 ? 1603600901 : 1603600001);
    assert.equal(r.events[1].find(e => e.type === 'hit')?.damageId, sequence >= 3 ? 1603300901 : 1603300001);
    assert.equal(r.events[2].find(e => e.type === 'hit')?.damageId, sequence >= 2 ? 1603014901 : 1603014001);
    assert.equal(
      r.state.buffs.some(b => b.stat === 'critDamage'),
      sequence >= 1,
    );
    assert.equal(
      r.state.buffs.some(b => b.scope === 'team'),
      sequence >= 4,
    );
    const before = battle.observe();
    const eternal = battle.run([execute('永生花')]);
    assert.equal(eternal.ok, sequence === 6);
    if (sequence !== 6) assert.deepEqual(battle.observe(), before);
    else {
      const result = battle.run([skill]);
      assert.ok(result.ok);
      const hit = result.events[0].find(e => e.type === 'hit');
      assert.equal(hit?.rateScale, 3.5);
      assert.ok(hit?.modifiers.some(m => m.stat === 'attackPercent' && m.value === 0.58));
      assert.equal(battle.run([execute('永生花')]).ok, false);
    }
  }
  const late = createBattle({ character, sequence: 6, passives: [] });
  assert.ok(late.run([flower, expiry('永生花可用')]).ok);
  assert.equal(late.run([execute('永生花')]).ok, false);
  const ordinary = createBattle({ character, sequence: 0, equipment: {} });
  const r = ordinary.run([execute('缠绕')]);
  assert.ok(r.ok);
  const result = settleCharacterDamage(character, r.events, prepareTemplate(character)?.setup);
  assert.equal(result.hits.length, 1);
});

test('裁春逐击间隔与精炼数值，红椿·蕊回能估测传播到队友', () => {
  for (const rank of [1, 2, 3, 4, 5]) {
    const battle = createBattle({ character, equipment: { weapon: 裁春(rank) } });
    const amount = [0.1, 0.125, 0.15, 0.175, 0.2][rank - 1];
    const r = battle.run([basic, basic, ready('裁春·普攻'), basic, ready('裁春·普攻'), basic, flower]);
    assert.ok(r.ok);
    assert.equal(r.state.equipment?.stacks.裁春·普攻, 3);
    const first = r.events[0].find(e => e.type === 'hit');
    assert.ok(!first?.modifiers.some(m => m.source === '裁春'));
    const hit = r.events[6].find(e => e.type === 'hit');
    assert.ok(hit?.modifiers.some(m => m.source === '裁春' && m.value === amount * 4));
    assert.ok(hit?.modifiers.some(m => m.source === '裁春' && m.value === amount * 3));
    assert.ok(battle.assumeStateExpired('裁春·消耗').ok);
    assert.equal(battle.observe().equipment?.stacks.裁春·消耗, undefined);
  }
  const team = createTeam([{ character, resources: { 红椿·蕊: 100 } }, { character: 1102 }, { character: 1503 }]);
  assert.ok(team.act(basic).ok);
  assert.ok(team.act(basic).ok);
  assert.equal(team.observe(1102).resources.resonance.confidence, 'estimated');
  assert.equal(team.observe(1503).resources.resonance.confidence, 'estimated');
});
