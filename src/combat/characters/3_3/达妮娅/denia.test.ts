import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { prepareCombatant } from '../../../builds/combatant.ts';
import { templateCharacter } from '../../../builds/templates.ts';
import type { BattleEvent, Command, Input } from '../../../engine/model.ts';
import { createBattle, createTeam, prepareTemplate, 赝作的矮星, 斑驳粉饰之沫, 共鸣回响达妮娅 } from '../../../index.ts';

const input = (input: Input): Command => ({ type: 'input', input });
const execute = (action: string): Command => ({ type: 'execute', action });
const expire = (state: string): Command => ({ type: 'stateExpired', state });
const tick = (state: string): Command => ({ type: 'periodicTick', state });
const ready = (group: string): Command => ({ type: 'cooldownReady', group });
const basic = input('basicAttack');
const heavy = input('heavyAttack');
const skill = input('resonanceSkill');
const ult = input('liberation');
const intro = input('intro');
const entry = execute('进入战斗');
const exit = execute('脱离战斗');
const shell = { character: 1211, sequence: 0, passives: ['伪物弥留', '蚀刻繁彩'], level: 90 };
const phantom = ['幻灭之形'];
const hits = (events: BattleEvent[]) => events.filter(e => e.type === 'hit');
const casts = (events: BattleEvent[]) => events.find(e => e.type === 'cast')?.action;
const burst = (events: BattleEvent[]) => events.filter(e => e.type === 'fusionBurstDamage');
function run(b: ReturnType<typeof createBattle>, steps: Command[]) {
  const result = b.run(steps);
  assert.ok(result.ok, JSON.stringify(result));
  return result.events;
}

test('固定聚爆与集谐模态，进入战斗保底，冷却内重入仍独立处理一链', () => {
  const t = createTeam([{ character: 1102 }, shell, { character: 1203 }]);
  assert.ok(t.act({ type: 'combatState', inCombat: true }).ok);
  assert.equal(t.observe(1211).resources.黯核.value, 2);
  assert.equal(t.observe(1211).resources.虚质粒子.value, 20);
  assert.ok(t.observe(1211).cooldowns.includes('伪物弥留'));
  assert.equal(t.act({ type: 'combatState', inCombat: true }).ok, false);
  assert.ok(t.act({ type: 'combatState', inCombat: false }).ok);
  assert.ok(t.act({ type: 'combatState', inCombat: true }).ok);
  assert.equal(t.observe(1211).resonanceMode, '聚爆');
  assert.ok(t.ready(1211, '伪物弥留').ok);
  assert.equal(t.act({ type: 'combatState', inCombat: true }).ok, false);
  assert.ok(t.swap(1211, 'normal').ok);
  assert.equal(t.act(execute('集谐')).ok, false);
  assert.equal(t.act(execute('共鸣模态·集谐')).ok, false);
  assert.throws(() => createBattle({ ...shell, resonanceMode: '幻灭之形' }), /invalid_resonance_mode/);
  assert.throws(() => createTeam([shell, { ...shell, resonanceMode: '集谐' }, { character: 1203 }]), /invalid_team/);

  const b = createBattle({ ...shell, sequence: 1, resonanceMode: '集谐', resources: { 黯核: 3, 虚质粒子: 10 } });
  run(b, [entry]);
  assert.equal(b.observe().resources.黯核.value, 3);
  assert.equal(b.observe().resources.虚质粒子.value, 20);
  assert.ok(b.observe().states.includes('熵变强化·布景之形'));
  assert.equal(b.observe().tuneBoost, 20);
  run(b, [exit, expire('熵变强化·布景之形'), entry]);
  assert.ok(b.observe().states.includes('熵变强化·布景之形'));
  assert.equal(b.observe().resources.虚质粒子.value, 20);
  assert.equal(b.run([entry]).ok, false);
  const full = createBattle({ ...shell, resources: { 黯核: 3, 虚质粒子: 80 } });
  run(full, [entry]);
  assert.ok(!full.observe().cooldowns.includes('伪物弥留'));
  assert.equal(full.observe().resources.虚质粒子.value, 80);
  const locked = createBattle({ ...shell, sequence: 3, passives: [], states: phantom });
  run(locked, [entry]);
  assert.equal(locked.observe().resources.黯核.value, 0);
  assert.ok(locked.observe().states.includes('熵变强化·幻灭之形'));
  const c3 = createBattle({ ...shell, sequence: 3, states: phantom });
  run(c3, [entry]);
  assert.equal(c3.observe().resources.黯核.value, 5);
  assert.equal(c3.observe().resources.虚质粒子.value, 100);
  assert.throws(() => createBattle({ ...shell, resources: { 黯核: 4 } }), /invalid_resource/);
});

test('普攻连段、变奏与闪反衔接、空中动作耐力、冷启动完整轴', () => {
  const b = createBattle({ ...shell, active: false, stamina: 100 });
  const first = run(b, [intro, basic, heavy]);
  assert.deepEqual(first.map(casts), ['久疏问候！', '普攻·布景之形第4段', '重击·布景之形']);
  assert.equal(b.observe().stamina, 80);
  run(b, [{ type: 'dodgeSuccess' }, basic]);
  assert.equal(b.observe().inputs.basicAttack, '普攻·布景之形第4段');
  run(b, [input('jump'), { type: 'dodgeSuccess' }]);
  assert.equal(b.observe().inputs.basicAttack, '空中攻击·布景之形');
  run(b, [basic]);
  assert.equal(b.observe().stamina, 50);
  assert.ok(!b.observe().states.includes('达妮娅空中'));
  run(b, [ult, input('jump'), ...Array(4).fill(basic)]);
  assert.equal(b.observe().stamina, 30);
  run(b, [{ type: 'dodgeSuccess' }, basic]);
  assert.equal(b.observe().inputs.basicAttack, '空中攻击·幻灭之形第4段');
  run(b, [heavy]);
  assert.equal(b.observe().stamina, 0);
  const before = b.observe();
  assert.equal(b.run([heavy]).ok, false);
  assert.deepEqual(b.observe(), before);

  const c = createBattle(shell);
  run(c, [entry, basic, basic, basic, basic, skill, ult]);
  assert.equal(c.observe().resources.虚质粒子.value, 100);
  assert.equal(c.observe().resources.虚质粒子.confidence, 'estimated');
  assert.deepEqual(
    c.observe().states.filter(s => s.startsWith('熵变强化')),
    ['熵变强化·幻灭之形'],
  );
  assert.equal(c.run([ult]).ok, false);
  assert.equal(c.observe().inputs.resonanceSkill, '放逐·幻灭之形第1段');
  const result = run(c, [skill, basic]);
  assert.deepEqual(result.map(casts), ['放逐·幻灭之形第1段', '放逐·幻灭之形第2段']);
  assert.equal(hits(result[1])[0].damageId, 12111052120);
  assert.equal(c.observe().resources.黯核.value, 0);
  assert.equal(c.observe().resources.共形能量.value, 40);
  assert.equal(c.run([skill]).ok, false);
  run(c, [ready('轻唤·幻灭之形/放逐·幻灭之形')]);
  assert.equal(c.observe().inputs.resonanceSkill, '轻唤·幻灭之形');
  run(c, [basic, basic, basic, basic, ult]);
  assert.equal(c.observe().resources.共形能量.value, 0);
  assert.equal(c.observe().resources.共形能量.confidence, 'confirmed');
  assert.equal(c.observe().resources.虚质粒子.value, 0);
  assert.equal(c.observe().resources.虚质粒子.confidence, 'confirmed');
  assert.deepEqual(
    c.observe().states.filter(s => s.startsWith('熵变强化')),
    ['熵变强化·布景之形'],
  );
  assert.equal(c.observe().inputs.basicAttack, '普攻·布景之形第1段');
});

test('粒子逐击强化而非整招固定，资源倍增与估测保留、技能替换和拒绝', () => {
  const b = createBattle({
    ...shell,
    states: [...phantom, '普攻·幻灭之形第2段待用'],
    resources: { 虚质粒子: 1 },
  });
  const events = run(b, [basic])[0];
  assert.deepEqual(
    hits(events).map(e => [e.damageId, e.damageType]),
    [[1211102005, 'liberation'], ...Array(4).fill([1211102002, 'basic'])],
  );
  assert.equal(b.observe().resources.共形能量.value, 14);
  assert.equal(b.observe().resources.虚质粒子.value, 0);
  assert.ok(b.record().estimates.some(e => e.trigger === 'hitCost' && e.resource === '虚质粒子'));
  assert.ok(b.record().estimates.some(e => e.resource === '共形能量'));
  const none = createBattle({ ...shell, states: [...phantom, '普攻·幻灭之形第2段待用'] });
  assert.ok(hits(run(none, [basic])[0]).every(e => e.damageType === 'basic'));
  assert.equal(none.observe().resources.共形能量.value, 9);
  const r = createBattle({ ...shell, states: phantom, resources: { 黯核: 1, 共形能量: 99 } });
  const before = r.observe();
  assert.equal(r.run([ult]).ok, false);
  assert.equal(r.run([execute('轻唤·幻灭之形')]).ok, false);
  assert.equal(r.run([execute('放逐·幻灭之形第2段')]).ok, false);
  assert.deepEqual(r.observe(), before);
  run(r, [skill, expire('放逐·幻灭之形第2段待用')]);
  assert.equal(r.run([skill]).ok, false);
  run(r, [ready('轻唤·幻灭之形/放逐·幻灭之形'), skill, skill]);
  assert.equal(r.observe().resources.共形能量.value, 100);
  assert.equal(r.observe().resources.共形能量.confidence, 'confirmed');
});

test('熵变状态互斥、前后台周期、蚀域独立每跳、到期和重复拒绝', () => {
  const t = createTeam([shell, { character: 1203 }, { character: 1102 }]);
  assert.ok(t.act(ult).ok);
  assert.ok(t.swap(1203, 'normal').ok);
  const recover = t.tick(1211, '熵变强化·黯核回复');
  assert.ok(recover.ok);
  assert.equal(t.observe(1211).resources.黯核.value, 1);
  assert.equal(t.tick(1211, '熵变强化·虚质粒子回复').ok, false);
  assert.ok(t.expire(1211, '熵变强化·幻灭之形').ok);
  assert.equal(t.tick(1211, '熵变强化·黯核回复').ok, false);

  const field = createTeam([
    { ...shell, states: phantom, resources: { 共形能量: 100 } },
    { character: 1203 },
    { character: 1102 },
  ]);
  assert.ok(field.act(ult).ok);
  assert.deepEqual(field.observe(1211).periodicDamage, [{ state: '蚀域', remaining: 8, interval: 4 }]);
  assert.ok(field.swap(1203, 'intro').ok);
  assert.ok(field.tick(1211, '熵变强化·虚质粒子回复').ok);
  assert.equal(field.observe(1211).resources.虚质粒子.value, 1);
  for (let i = 0; i < 8; i++) {
    const result = field.tick(1211, '蚀域');
    assert.ok(result.ok);
    assert.deepEqual(
      hits(result.events).map(e => [e.source, e.damageId, e.damageType]),
      [[1211, 1211990011, 'liberation']],
    );
    assert.equal(result.events.filter(e => e.type === 'statusApplied' && e.status === '聚爆效应').length, 1);
    assert.ok(hits(result.events)[0].modifiers.some(m => m.source === '蚀刻繁彩' && m.value === 0.3));
  }
  assert.equal(field.tick(1211, '蚀域').ok, false);
  assert.equal(field.act({ type: 'defeat', cause: 'fusionBurst' }).ok, true);
  const defeat = field.trace
    .flatMap(s => s.events)
    .filter(e => e.type === 'defeat')
    .at(-1);
  assert.ok(defeat?.type === 'defeat' && defeat.creditedTo === 1203);
  assert.ok(field.expire(1211, '熵变强化·布景之形').ok);
  assert.equal(field.tick(1211, '熵变强化·虚质粒子回复').ok, false);
});

test('集谐队友真实附加、300秒间隔、熵变增幅随受益者效率、延奏升级与切出', () => {
  const t = createTeam([
    { character: 1209 },
    { ...shell, resonanceMode: '集谐', sequence: 2 },
    { character: 1509, resonanceMode: '集谐', tuneProgressEfficiency: 1.5 },
  ]);
  assert.ok(t.swap(1509, 'intro').ok);
  assert.equal(t.observe(1211).tuning?.progress, 100);
  assert.ok(t.observe(1211).cooldowns.includes('达妮娅偏谐累积间隔'));
  assert.ok(t.observe(1509).buffs.some(b => b.source === '坠入此世一片潮水' && b.value === 20));
  assert.ok(t.swap(1211, 'normal').ok);
  assert.ok(t.act(ult).ok);
  assert.equal(t.observe(1509).tuneBoost, 80);
  assert.ok(t.swap(1509, 'intro').ok);
  assert.equal(t.observe(1509).received.find(b => b.source === '未竟的谎言')?.value, 0.4);
  assert.ok(
    t.trace
      .flatMap(s => s.events)
      .some(
        e =>
          e.type === 'hit' && e.source === 1509 && e.modifiers.some(m => m.source === '未竟的谎言' && m.value === 0.15),
      ),
  );
  assert.ok(t.swap(1209, 'normal').ok);
  assert.ok(!t.observe(1509).received.some(b => b.source === '未竟的谎言'));
  assert.ok(t.act({ type: 'defeat' }).ok);
  assert.ok(!t.observe(1211).cooldowns.includes('达妮娅偏谐累积间隔'));

  const zero = createTeam([
    { character: 1209 },
    { ...shell, resonanceMode: '集谐' },
    { character: 1509, resonanceMode: '集谐' },
  ]);
  assert.ok(zero.swap(1509, 'intro').ok);
  assert.equal(zero.observe(1211).tuning?.progress, 50);
  assert.ok(zero.swap(1211, 'intro').ok);
  assert.equal(zero.observe(1211).tuning?.progress, 50);
  assert.ok(zero.ready(1211, '达妮娅偏谐累积间隔').ok);
  assert.ok(zero.act(ult).ok);
  assert.equal(zero.observe(1211).tuning?.progress, 100);
  const fixed = createTeam([
    { ...shell, resonanceMode: '聚爆' },
    { character: 1509, resonanceMode: '集谐' },
    { character: 1209 },
  ]);
  assert.ok(fixed.swap(1509, 'intro').ok);
  assert.equal(fixed.observe(1211).tuning?.progress, undefined);
  const fusionTuning = fixed.observe(1211).tuning;
  assert.ok(fusionTuning);
  assert.equal(fusionTuning.strainLimit + 1, zero.observe(1211).tuning?.strainLimit);
});

test('三至六链：黯核倍率、双形态熵变、聚爆追加次数和集谐上限', () => {
  const third = createBattle({ ...shell, sequence: 3 });
  run(third, [entry]);
  const e = run(third, [skill])[0];
  assert.deepEqual(
    hits(e).map(h => h.damageId),
    [1211006113, 1211006113, 1211006113, 1211006123],
  );
  assert.ok(hits(e).every(h => h.damageType === 'liberation'));
  assert.equal(third.observe().resources.黯核.value, 0);
  assert.deepEqual(
    third.observe().periodicResources?.find(r => r.state === '熵变强化·黯核回复'),
    { state: '熵变强化·黯核回复', interval: 6 },
  );
  run(third, [tick('熵变强化·黯核回复')]);
  assert.equal(third.observe().resources.黯核.value, 1);

  const second = createBattle({ ...shell, sequence: 2, states: phantom, resources: { 黯核: 3 } });
  const pair = run(second, [skill, skill]);
  assert.deepEqual(
    hits(pair[0]).map(e => e.damageId),
    [12111051012, 12111051012, 12111051012],
  );
  assert.equal(hits(pair[1])[0].damageId, 12111052132);
  const six = createBattle({ ...shell, sequence: 6, states: phantom, resources: { 共形能量: 100 } });
  const finisher = run(six, [ult])[0];
  assert.ok(hits(finisher).every(h => h.damageId === 12111080123));
  assert.deepEqual(six.observe().periodicDamage, [{ state: '蚀域', remaining: 10, interval: 3 }]);
  const pulses = run(six, [tick('蚀域'), tick('蚀域')]);
  assert.equal(burst(pulses[0]).find(e => e.rateMultiplier === 3)?.stacks, 10);
  assert.ok(!burst(pulses[1]).some(e => e.rateMultiplier === 3));
  assert.ok(hits(pulses[0])[0].modifiers.some(m => m.stat === 'attackPercent' && m.value === 0.6));
  assert.ok(hits(pulses[1])[0].modifiers.some(m => m.source === '简并虚质' && m.value === -0.01));
  run(six, [{ type: 'defeat', cause: 'fusionBurst' }]);
  assert.equal(burst(run(six, [tick('蚀域')])[0]).filter(e => e.rateMultiplier === 3).length, 1);

  const tuning = createBattle({ ...shell, sequence: 6, resonanceMode: '集谐' });
  run(tuning, [ult, { type: 'tuneBreak' }]);
  assert.equal(tuning.observe().tuning?.strainStacks, 2);
  assert.ok(tuning.observe().cooldowns.includes('达妮娅六链集谐间隔'));
  const ordinary = createBattle({ ...shell, sequence: 5 });
  const first = hits(run(ordinary, [ult])[0])[0];
  assert.ok(first.modifiers.some(m => m.source === '若能以谎言缝补心脏' && m.value === 1));
  assert.ok(first.modifiers.some(m => m.stat === 'critDamage' && m.value === 0.3));
});

test('放逐与普通攻击脱手，技能档位按施放保留，命中仍归达妮娅', () => {
  const t = createTeam([
    { ...shell, sequence: 3, states: phantom, resources: { 黯核: 5, 虚质粒子: 100 } },
    { character: 1203 },
    { character: 1102 },
  ]);
  const first = t.act(execute('放逐·幻灭之形第1段·0击后脱手'));
  assert.ok(first.ok);
  assert.equal(hits(first.events).length, 0);
  assert.ok(t.swap(1203, 'normal').ok);
  const firstTail = t.tick(1211, '放逐·幻灭之形第1段·0击后脱手·待命');
  assert.ok(firstTail.ok);
  assert.equal(hits(firstTail.events).length, 3);
  assert.ok(t.swap(1211, 'normal').ok);
  assert.equal(t.observe(1211).inputs.basicAttack, '放逐·幻灭之形第2段');
  const second = t.act(execute('放逐·幻灭之形第2段·0击后脱手'));
  assert.ok(second.ok);
  assert.equal(t.observe(1211).resources.黯核.value, 0);
  assert.equal(t.observe(1211).resources.共形能量.value, 40);
  assert.ok(t.swap(1203, 'normal').ok);
  const secondTail = t.tick(1211, '放逐·幻灭之形第2段·0击后脱手·待命·5枚黯核');
  assert.ok(secondTail.ok);
  assert.deepEqual(
    hits(secondTail.events).map(h => [h.source, h.damageId]),
    [[1211, 12111052152]],
  );
  assert.equal(t.tick(1211, '放逐·幻灭之形第2段·0击后脱手·待命·5枚黯核').ok, false);

  const b = createBattle({ ...shell, sequence: 3, resources: { 黯核: 5 } });
  const bubble = run(b, [execute('拟态泡泡·布景之形·1击后脱手')])[0];
  assert.equal(hits(bubble)[0].damageId, 1211006113);
  assert.equal(b.observe().resources.黯核.value, 0);
  const tail = run(b, [tick('拟态泡泡·布景之形·1击后脱手·待命·强化')])[0];
  assert.deepEqual(
    hits(tail).map(h => h.damageId),
    [1211006113, 1211006113, 1211006123],
  );
});

test('默认装备面板、各档武器、两种模态的实际装备触发及公开工具回放', async () => {
  const template = templateCharacter(1211);
  assert.ok(template?.weapon);
  for (let rank = 1; rank <= 5; rank++) {
    const p = prepareCombatant(
      { ...template, weapon: { ...template.weapon, resonanceLevel: rank } },
      { enemyLevel: 100, fusionResistance: 0.1 },
    );
    assert.equal(p.panel.contributions.find(c => c.source === 'weapon_passive')?.value, 12 + 3 * (rank - 1));
    assert.equal(赝作的矮星(rank).value, [0.36, 0.45, 0.54, 0.63, 0.72][rank - 1]);
    assert.equal(赝作的矮星(rank).atMaxStatusBuff.value, [0.24, 0.3, 0.36, 0.42, 0.48][rank - 1]);
    assert.deepEqual(p.panel.excluded, []);
  }
  assert.equal(斑驳粉饰之沫(4), undefined);
  assert.equal(斑驳粉饰之沫(5)?.pieces, 5);
  assert.equal(共鸣回响达妮娅(5).multiplier, 2.736);
  const tool = combatTool(toolText('zh'));
  const initial = await tool.execute({ character: 1211 });
  assert.equal(initial.build?.source, 'template');
  assert.deepEqual(initial.build?.panel.sets, { 28: 5 });
  assert.deepEqual(initial.build?.panel.leadBonuses, []);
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
  for (const slot of [2, 3]) {
    assert.deepEqual(contributions(slot), [
      ['热熔伤害加成', 30],
      ['攻击', 100],
      ['暴击', 8.1],
      ['暴击伤害', 16.2],
      ['共鸣解放伤害加成', 8.6],
    ]);
  }
  for (const slot of [4, 5]) {
    assert.deepEqual(contributions(slot), [
      ['攻击', 18],
      ['生命', 2280],
      ['暴击', 8.1],
      ['暴击伤害', 16.2],
      ['攻击', 8.6],
    ]);
  }
  assert.equal(initial.build?.panel.stats.热熔伤害加成, 70);
  assert.equal(initial.build?.panel.stats.共鸣解放伤害加成, 17.2);
  assert.equal(initial.build?.panel.stats.共鸣效率, 100);
  assert.ok(initial.catalog?.some(e => e.resource === '共形能量'));
  const steps = [
    entry,
    basic,
    basic,
    basic,
    basic,
    skill,
    ult,
    skill,
    skill,
    basic,
    basic,
    basic,
    basic,
    ult,
    ...Array<Command>(8).fill(tick('蚀域')),
  ];
  for (const mode of ['聚爆', '集谐']) {
    const result = await tool.execute({ character: 1211, resonanceMode: mode, steps });
    assert.ok(result.ok);
    assert.deepEqual(result.damage?.unresolved, []);
    assert.ok(result.estimates.length > 0);
    assert.ok(result.trace.some(t => t.modifiers?.some(m => m.source === '赝作的矮星' && m.value === 0.36)));
    assert.equal(result.state.resonanceMode, mode);
    assert.ok(
      Math.abs((result.damage?.totalExpected ?? 0) - (mode === '聚爆' ? 273882.16913507663 : 215028.1563980823)) < 1e-6,
    );
  }
  const mixed = await tool.execute({
    character: 1211,
    states: ['幻灭之形', '普攻·幻灭之形第2段待用'],
    resources: { 虚质粒子: 1 },
    steps: [basic],
  });
  assert.ok(mixed.ok);
  assert.equal(mixed.trace[0].hits?.length, 5);
  const failure = await tool.execute({
    character: 1211,
    states: phantom,
    resources: { 虚质粒子: 1 },
    steps: [basic, ult],
  });
  assert.equal(failure.ok, false);
  assert.equal(failure.failure?.estimatedResource, '共形能量');
  assert.equal(failure.state.resources.共形能量.confidence, 'estimated');
  const rejectedMode = await tool.execute({ character: 1211, steps: [execute('共鸣模态·集谐')] });
  assert.equal(rejectedMode.ok, false);
  await assert.rejects(tool.execute({ character: 1211, resonanceMode: '幻灭之形' }));
  const compare = await tool.execute({ character: 1211, compareEcho: { slot: 2, mainStat: '攻击' }, steps: [basic] });
  assert.ok(compare.ok);
  const echo = await tool.execute({ character: 1211, steps: [execute('共鸣回响·达妮娅')] });
  assert.equal(echo.damage?.hits.length, 1);
  assert.ok(prepareTemplate(1211));
});

test('聚爆延奏目标加深与默认套装、声骸交接窗口的独立生命周期', () => {
  const t = createTeam([{ character: 1211 }, { character: 1203 }, { character: 1102 }]);
  assert.ok(t.act(ult).ok);
  assert.ok(t.act(execute('共鸣回响·达妮娅')).ok);
  assert.ok(t.swap(1203, 'normal').ok);
  assert.ok(!t.observe(1203).received.some(b => b.source.includes('斑驳粉饰之沫')));
  assert.ok(t.swap(1211, 'normal').ok);
  assert.ok(t.swap(1203, 'intro').ok);
  assert.equal(t.observe(1203).received.find(b => b.source === '斑驳粉饰之沫·延奏')?.value, 0.25);
  assert.equal(t.observe(1203).received.find(b => b.source === '共鸣回响·达妮娅')?.value, 0.12);
  assert.ok(t.observe(1203).debuffs.includes('未竟的谎言'));
  assert.ok(t.swap(1211, 'normal').ok);
  assert.ok(t.swap(1102, 'intro').ok);
  assert.equal(t.observe(1102).received.find(b => b.source === '斑驳粉饰之沫·延奏')?.value, 0.25);
  assert.ok(t.expire(1211, '斑驳粉饰之沫').ok);
  assert.ok(t.swap(1211, 'normal').ok);
  assert.ok(t.expire(1211, '共鸣回响·达妮娅').ok);
  assert.ok(t.swap(1203, 'intro').ok);
  // Prior handover grants keep their own duration.
  assert.equal(t.observe(1203).received.find(b => b.source === '斑驳粉饰之沫·延奏')?.value, 0.25);
  assert.ok(t.expire(1203, '斑驳粉饰之沫·延奏').ok);
  assert.ok(!t.observe(1203).received.some(b => b.source === '斑驳粉饰之沫·延奏'));

  const c2 = createTeam([
    { character: 1102 },
    { ...shell, sequence: 2, targetStacks: { 聚爆效应: 9 } },
    { character: 1210, resonanceMode: '聚爆' },
  ]);
  assert.ok(c2.swap(1210, 'intro').ok);
  assert.ok(c2.observe(1210).buffs.some(b => b.source === '坠入此世一片潮水' && b.value === 0.5));
  assert.ok(c2.observe(1211).buffs.some(b => b.source === '简并虚质' && b.value === -0.01));
});

test('队友施加集谐偏移的专武奖励窗口，干涉刷新以及六链队友处决', () => {
  const t = createTeam([
    { character: 1211, resonanceMode: '集谐' },
    { character: 1509, resonanceMode: '集谐' },
    { character: 1203 },
  ]);
  assert.ok(t.act(ult).ok);
  assert.ok(t.swap(1509, 'intro').ok);
  assert.ok(t.observe(1509).buffs.some(b => b.source === '赝作的矮星·攻击' && b.value === 0.24));
  assert.ok(t.expire(1211, '赝作的矮星').ok);
  assert.ok(t.expire(1509, '赝作的矮星·攻击').ok);
  assert.ok(t.swap(1203, 'normal').ok);
  assert.ok(t.swap(1509, 'intro').ok);
  assert.ok(!t.observe(1509).buffs.some(b => b.source === '赝作的矮星·攻击'));

  const chain = createTeam([
    { character: 1203 },
    { ...shell, resonanceMode: '集谐', sequence: 6 },
    { character: 1509, resonanceMode: '集谐' },
  ]);
  assert.ok(chain.swap(1509, 'intro').ok);
  assert.equal(chain.observe(1211).tuning?.progress, 100);
  assert.ok(chain.act({ type: 'tuneBreak' }).ok);
  assert.equal(chain.observe(1211).tuning?.strainStacks, 2);
  assert.ok(chain.observe(1211).cooldowns.includes('达妮娅六链集谐间隔'));
  assert.ok(chain.swap(1211, 'intro').ok);
  assert.ok(
    chain.trace
      .flatMap(s => s.events)
      .some(e => e.type === 'debuff' && e.source === '集谐·干涉' && e.refresh && e.seconds === 30),
  );
});

test('三链满黯核普攻第4段与六链二段解放重置蚀域次数', () => {
  const c3 = createBattle({ ...shell, sequence: 3, states: ['普攻·布景之形第4段待用'], resources: { 黯核: 5 } });
  const boosted = hits(run(c3, [basic])[0])[0];
  assert.equal(boosted.damageId, 1211004012);
  assert.equal(boosted.damageType, 'liberation');
  assert.equal(c3.observe().resources.黯核.value, 0);
  const notFull = createBattle({ ...shell, sequence: 3, states: ['普攻·布景之形第4段待用'], resources: { 黯核: 4 } });
  assert.equal(hits(run(notFull, [basic])[0])[0].damageId, 1211004011);
  assert.equal(notFull.observe().resources.黯核.value, 4);

  const six = createBattle({ ...shell, sequence: 6, states: phantom, resources: { 共形能量: 100 } });
  run(six, [ult, tick('蚀域')]);
  assert.ok(six.observe().states.includes('蚀域·六链聚爆已触发'));
  run(six, [entry, ult, skill, skill, basic, basic, basic, basic]);
  assert.equal(six.observe().resources.共形能量.value, 100);
  run(six, [ready('帷幕终景·幻灭之形'), ready('蚀域·六链聚爆重置间隔'), ult]);
  assert.ok(!six.observe().states.includes('蚀域·六链聚爆已触发'));
  assert.deepEqual(six.observe().periodicDamage, [{ state: '蚀域', remaining: 10, interval: 3 }]);
  assert.ok(burst(run(six, [tick('蚀域')])[0]).some(e => e.rateMultiplier === 3));
});
