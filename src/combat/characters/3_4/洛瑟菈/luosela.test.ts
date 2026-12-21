import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, prepareTemplate, 存帧 } from '../../../index.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import type { BattleEvent, Command, Input } from '../../../engine/model.ts';
import { hitEnergy, rates } from './data.ts';

const input = (input: Input): Command => ({ type: 'input', input });
const execute = (action: string): Command => ({ type: 'execute', action });
const expire = (state: string): Command => ({ type: 'stateExpired', state });
const ready = (group: string): Command => ({ type: 'cooldownReady', group });
const basic = input('basicAttack');
const skill = input('resonanceSkill');
const ult = input('liberation');
const intro = input('intro');
const focus = execute('幻象定帧·展开聚焦环');
const perfect = execute('追光');
const long = execute('普攻·溯念留形第3段·持续');
const release = execute('普攻·溯念留形第3段·松手');
const passives = ['慢镜头', '铭记'];
const filled = { 印象: 150, 照片: 3 };
const shell = { character: 1109, sequence: 0, passives, level: 90 };
const casts = (events: BattleEvent[]) => events.filter(e => e.type === 'cast');
const hits = (events: BattleEvent[]) => events.filter(e => e.type === 'hit');
const chafe = (events: BattleEvent[]) => events.filter(e => e.type === 'glacioChafeDamage');
const stateValue = (b: ReturnType<typeof createBattle>, name: string) => b.observe().resources[name].value;
function run(b: ReturnType<typeof createBattle>, steps: Command[]) {
  const r = b.run(steps);
  assert.ok(r.ok, JSON.stringify(r));
  return r.events;
}

test('印象每50点冲洗一张，零共鸣上限，模态与固有上限固定，非法起点与切模态拒绝', () => {
  const b = createBattle({ ...shell, active: false });
  assert.equal(b.observe().resonanceMode, '霜渐');
  assert.deepEqual(b.observe().resonanceModes, ['霜渐', '声骸']);
  assert.equal(b.observe().resources.resonance.max, 0);
  assert.equal(b.observe().resources.胶卷.max, 10);
  assert.equal(b.observe().resources.变焦.max, 0);
  run(b, [intro, skill]);
  assert.equal(stateValue(b, '印象'), 125);
  assert.equal(stateValue(b, '照片'), 2);
  const before = b.observe();
  assert.equal(b.run([ult]).ok, false);
  assert.equal(b.run([execute('切换模态·声骸')]).ok, false);
  assert.deepEqual(b.observe(), before);
  run(b, [basic, basic]);
  assert.equal(stateValue(b, '印象'), 150);
  assert.equal(stateValue(b, '照片'), 3);
  assert.equal(stateValue(b, 'resonance'), 0);
  run(b, [ult]);
  assert.equal(stateValue(b, '胶卷'), 4);
  assert.equal(b.run([ult]).ok, false);
  assert.equal(b.run([skill]).ok, false);
  for (const mode of ['声骸', '霜渐']) {
    const resource = mode === '霜渐' ? '胶卷' : '变焦';
    for (const unlocked of [true, false]) {
      const options = { ...shell, resonanceMode: mode, passives: unlocked ? passives : [], resources: filled };
      const c = createBattle(options);
      const max = mode === '霜渐' ? (unlocked ? 10 : 4) : unlocked ? 4 : 1;
      assert.equal(c.observe().resources[resource].max, max);
      assert.throws(
        () => createBattle({ ...options, resources: { ...filled, [resource]: max + 1 } }),
        /invalid_resource/,
      );
      run(c, [ult, basic, basic, long, long, long]);
      assert.equal(stateValue(c, resource), max);
      assert.equal(stateValue(c, '照片'), 0);
      assert.equal(c.observe().resonanceMode, mode);
      run(c, [expire(resource)]);
      assert.equal(stateValue(c, resource), 0);
    }
  }
  assert.throws(() => createBattle({ ...shell, resonanceMode: '其他' }), /invalid_resonance_mode/);
  assert.throws(() => createBattle({ ...shell, resources: { 照片: 3, 印象: 100 } }), /invalid_state/);
  assert.throws(() => createBattle({ ...shell, resources: { resonance: 1 } }), /invalid_resource/);
  const capped = createBattle({ ...shell, resources: { 印象: 125, 照片: 2 } });
  const step = run(capped, [focus, perfect])[1];
  assert.equal(stateValue(capped, '印象'), 150);
  assert.equal(stateValue(capped, '照片'), 3);
  assert.ok(step.some(e => e.type === 'resource' && e.resource === '印象' && e.overflow === 25));
});

test('聚焦环普通和完美分支，追光被提前切断前后印象与命中分开，短按技能返还8秒', () => {
  const b = createBattle(shell);
  const initial = b.observe();
  assert.equal(b.run([perfect]).ok, false);
  assert.deepEqual(b.observe(), initial);
  const a = run(b, [skill])[0];
  assert.deepEqual(
    hits(a).map(h => h.damageId),
    [110900401, 110900401, 110900401, 110900402],
  );
  assert.ok(a.some(e => e.type === 'cooldownReduction' && e.group === '幻象定帧' && e.seconds === 8));
  assert.equal(stateValue(b, '印象'), 25);
  run(b, [basic, execute('普攻第3段·展开聚焦环'), basic]);
  assert.equal(stateValue(b, '照片'), 1);
  run(b, [basic, basic, execute('普攻第3段·展开聚焦环'), execute('普攻第3段·可圈可点')]);
  assert.equal(stateValue(b, '印象'), 100);
  assert.equal(stateValue(b, '照片'), 2);
  run(b, [ready('幻象定帧'), focus]);
  assert.equal(b.run([ult]).ok, false);
  const p = run(b, [perfect])[0];
  assert.deepEqual(
    hits(p).map(h => h.damageId),
    [110900403, 110900404, 110900405, 110900406],
  );
  assert.equal(chafe(p).length, 1);
  assert.equal(stateValue(b, '照片'), 3);
  assert.ok(b.observe().debuffs.includes('慢镜头'));
  const c = createBattle(shell);
  run(c, [focus]);
  const early = run(c, [execute('追光·第1击后脱手'), input('swapOut'), input('swapIn')]);
  assert.equal(hits(early[0]).length, 1);
  assert.equal(stateValue(c, '印象'), 0);
  assert.equal(chafe(early[0]).length, 0);
  const d = createBattle(shell);
  const after = run(d, [focus, execute('追光·拍照后脱手')])[1];
  assert.equal(hits(after).length, 3);
  assert.equal(stateValue(d, '印象'), 50);
  assert.equal(chafe(after).length, 1);
  assert.equal(d.run([basic]).ok, false);
  run(d, [input('swapOut')]);
  const e = createBattle(shell);
  run(e, [focus, skill]);
  assert.equal(stateValue(e, '印象'), 25);
  const f = createBattle(shell);
  run(f, [input('jump'), basic]);
  assert.equal(f.observe().inputs.basicAttack, '普攻第2段');
  const g = createBattle(shell);
  run(g, [{ type: 'dodgeSuccess' }, basic]);
  assert.equal(g.observe().inputs.basicAttack, '普攻第3段·乏善可陈');
});

test('追忆短按只消耗一张、长按独立遗忘、松手自动断舍离，禁止跳步且普通切人保留追忆', () => {
  const b = createBattle({ ...shell, resources: filled });
  const opening = run(b, [ult, basic, basic]);
  assert.equal(hits(opening[0])[0].damageId, 1109010011);
  const before = b.observe();
  assert.equal(b.run([execute('遗忘·第1张')]).ok, false);
  assert.equal(b.run([execute('断舍离')]).ok, false);
  assert.deepEqual(b.observe(), before);
  const short = run(b, [basic])[0];
  assert.deepEqual(
    casts(short).map(e => e.action),
    ['普攻·溯念留形第3段', '遗忘·第1张', '断舍离'],
  );
  assert.equal(hits(short).length, 13);
  assert.equal(stateValue(b, '照片'), 2);
  assert.equal(stateValue(b, '印象'), 100);
  assert.equal(stateValue(b, '胶卷'), 6);
  assert.ok(!b.observe().states.includes('追忆状态'));
  assert.equal(b.run([long]).ok, false);
  const c = createBattle({ ...shell, resources: filled });
  run(c, [ult, basic, basic, long, input('swapOut'), input('swapIn')]);
  assert.equal(c.observe().inputs.basicAttack, '普攻·溯念留形第3段');
  assert.equal(stateValue(c, '照片'), 2);
  const end = run(c, [release])[0];
  assert.deepEqual(
    casts(end).map(e => e.action),
    ['普攻·溯念留形第3段·松手', '断舍离'],
  );
  assert.equal(stateValue(c, '照片'), 2);
  const d = createBattle({ ...shell, resources: filled });
  run(d, [ult, basic, input('swapOut'), intro]);
  assert.equal(d.observe().inputs.basicAttack, '普攻·溯念留形第3段');
  assert.equal(stateValue(d, '照片'), 3);
  const all = run(d, [long, long, long]);
  assert.deepEqual(
    all.flatMap(casts).map(e => e.action),
    [
      '普攻·溯念留形第3段·持续',
      '遗忘·第1张',
      '普攻·溯念留形第3段·持续',
      '遗忘·第2张',
      '普攻·溯念留形第3段·持续',
      '遗忘·第3张',
      '断舍离',
    ],
  );
  assert.equal(stateValue(d, '胶卷'), 10);
});

test('声骸模态仅遗忘为不同名真实施放，西格莉卡识别三张，变焦只加前台声骸暴伤', () => {
  const t = createTeam([
    { ...shell, resonanceMode: '声骸', resources: filled },
    { character: 1412 },
    { character: 1505 },
  ]);
  for (const command of [ult, basic, basic, long, long, long]) assert.ok(t.act(command).ok);
  const own = t.trace.filter(s => s.character === 1109).flatMap(s => s.events);
  assert.deepEqual(
    casts(own)
      .filter(e => e.echoCast)
      .map(e => e.action),
    ['遗忘·第1张', '遗忘·第2张', '遗忘·第3张'],
  );
  assert.equal(t.observe(1412).resources.日灵能量.value, 30);
  const normal = hits(own).filter(h => h.damageType === 'basic');
  assert.ok(normal.length > 0 && normal.every(h => !h.modifiers.some(m => m.stat === 'echoCritDamage')));
  assert.equal(
    hits(own)
      .find(h => h.action === '历历在目')
      ?.modifiers.find(m => m.stat === 'echoCritDamage')?.value,
    0.1,
  );
  const forget = hits(own).filter(h => h.action.startsWith('遗忘'));
  assert.deepEqual(
    forget.map(h => h.modifiers.find(m => m.stat === 'echoCritDamage')?.value),
    [2 * 0.1, 3 * 0.1, 4 * 0.1],
  );
  assert.ok(t.swap(1412, 'intro').ok);
  assert.ok(t.act(execute('无铭探索者')).ok);
  const ally = t.trace
    .filter(s => s.character === 1412)
    .flatMap(s => s.events)
    .filter(e => e.type === 'echoHit')
    .at(-1);
  assert.ok(ally?.modifiers.some(m => m.stat === 'echoCritDamage' && m.value === 0.4));
  assert.ok(ally?.modifiers.some(m => m.stat === 'echoAmplification' && m.value === 0.5));
  assert.ok(t.expire(1109, '变焦').ok);
  assert.equal(t.observe(1109).resources.变焦.value, 0);
  assert.ok(t.swap(1505, 'normal').ok);
  assert.ok(t.swap(1412, 'normal').ok);
  assert.ok(!t.observe(1412).buffs.some(b => b.source === '蒙太奇'));
});

test('与真实绯雪组队，前台附加才消耗胶卷，逐次霜冻结算及0.5秒冷却，外挂重复附加不递归', () => {
  const t = createTeam([{ ...shell, resources: filled }, { character: 1108 }, { character: 1505 }]);
  assert.ok(t.act(ult).ok);
  assert.ok(t.swap(1108, 'intro').ok);
  const initial = t.trace.flatMap(s => chafe(s.events));
  assert.deepEqual(
    initial.map(e => [e.origin, e.source, e.stacks, e.bite]),
    [
      [1108, 1108, 1, true],
      [1109, 1109, 2, true],
      [1109, 1109, 3, true],
    ],
  );
  assert.equal(t.observe(1109).resources.胶卷.value, 3);
  assert.ok(t.observe(1109).cooldowns.includes('胶卷'));
  const before = t.trace.length;
  assert.ok(t.act(basic).ok);
  assert.equal(t.observe(1109).resources.胶卷.value, 3);
  assert.ok(
    t.trace
      .slice(before)
      .flatMap(s => chafe(s.events))
      .every(h => h.origin === 1108),
  );
  assert.ok(t.ready(1109, '胶卷').ok);
  assert.ok(t.act(input('heavyAttack')).ok);
  assert.equal(t.observe(1109).resources.胶卷.value, 2);
  assert.ok(t.act(ult).ok);
  assert.equal(t.observe(1109).resources.胶卷.value, 2);
  const recent = t.trace.slice(before).flatMap(s => chafe(s.events));
  assert.equal(recent.filter(h => h.origin === 1109).length, 2);
  assert.ok(recent.filter(h => h.origin === 1109).every(h => h.bite));
  assert.ok(t.expire(1109, '胶卷').ok);
  assert.equal(t.observe(1109).resources.胶卷.value, 0);
  const echoTeam = createTeam([
    { ...shell, resonanceMode: '声骸', resources: filled },
    { character: 1108 },
    { character: 1505 },
  ]);
  assert.ok(echoTeam.act(ult).ok && echoTeam.swap(1108, 'intro').ok);
  assert.equal(echoTeam.trace.flatMap(s => chafe(s.events)).length, 1);
  for (const gap of [499, 500]) {
    const timed = createTeam([{ ...shell, resources: filled }, { character: 1108 }, { character: 1505 }]);
    assert.ok(timed.act(ult).ok && timed.swap(1108, 'intro').ok);
    const step = timed.act({
      type: 'input',
      input: 'basicAttack',
      hitOffsetsMs: [0, 0, 0, 0, 0, 0],
      coordinatedGapMs: gap,
    });
    assert.ok(step.ok);
    assert.equal(timed.observe(1109).resources.胶卷.value, gap === 499 ? 3 : 2);
  }
  const detached = createTeam([{ ...shell, resources: filled }, { character: 1108 }, { character: 1505 }]);
  assert.ok(detached.act(ult).ok && detached.swap(1108, 'intro').ok);
  assert.ok(detached.act(execute('普攻·常世身第3段·5击后脱手')).ok);
  assert.ok(detached.swap(1505, 'normal').ok);
  assert.ok(detached.ready(1109, '胶卷').ok);
  const background = detached.tick(1108, '普攻·常世身第3段·5击后脱手·待命');
  assert.ok(background.ok);
  assert.equal(detached.observe(1109).resources.胶卷.value, 3);
  assert.equal(chafe(background.events).length, 1);
});

test('慢镜头、延奏与二链霜渐加深跨切人，击败归属随窗口到期', () => {
  const t = createTeam([{ ...shell, sequence: 2, resources: filled }, { character: 1108 }, { character: 1505 }]);
  for (const c of [focus, perfect, ult]) assert.ok(t.act(c).ok);
  assert.ok(t.swap(1108, 'intro').ok);
  const pair = t.trace.flatMap(s => chafe(s.events)).slice(-3);
  assert.ok(pair.every(e => e.modifiers.some(m => m.source === '蒙太奇' && m.value === 0.6)));
  assert.ok(pair.every(e => e.modifiers.some(m => m.source === '慢镜头' && m.value === -0.08)));
  assert.ok(pair.every(e => e.modifiers.some(m => m.source === '酣睡的月光' && m.value === 0.8)));
  const defeat = { type: 'defeat', cause: 'glacioChafe' } as const;
  const first = t.act(defeat);
  assert.ok(first.ok);
  assert.equal(first.events.find(e => e.type === 'defeat')?.creditedTo, 1108);
  assert.ok(t.expire(1109, '慢镜头').ok);
  const second = t.act(defeat);
  assert.ok(second.ok);
  assert.equal(second.events.find(e => e.type === 'defeat')?.creditedTo, undefined);
});

test('一至六链逐击收益，怀恋离战与收招两种顺序均只回复一次', () => {
  for (const mode of ['霜渐', '声骸']) {
    const b = createBattle({ ...shell, resonanceMode: mode, sequence: 6, resources: filled });
    const p = run(b, [focus, perfect])[1];
    assert.ok(hits(p).every(e => e.modifiers.some(m => m.stat === 'critRate' && m.value === 0.2)));
    run(b, [ult, basic, basic]);
    assert.ok(b.run([{ type: 'defeat' }]).ok);
    assert.ok(b.observe().states.includes('怀恋'));
    run(b, [{ type: 'combatState', inCombat: false }, long, long]);
    const last = run(b, [long])[0];
    assert.equal(
      hits(last).find(e => e.action === '遗忘·第3张')?.damageId,
      mode === '声骸' ? 11090100225 : 11090100215,
    );
    const end = hits(last).filter(e => e.action === '断舍离');
    assert.equal(end[0].damageId, mode === '声骸' ? 11090140123 : 11090140113);
    assert.ok(end.every(e => e.modifiers.some(m => m.stat === 'independentMultiplier' && m.value === 7)));
    assert.ok(end.every(e => e.modifiers.some(m => m.source === '过去悄然沉默' && Math.abs(m.value - 0.3) < 1e-8)));
    assert.equal(stateValue(b, '照片'), 3);
    assert.equal(stateValue(b, '铭记层数'), 0);
    assert.ok(!b.observe().states.includes('怀恋'));
  }
  const c = createBattle({ ...shell, sequence: 6, resources: filled });
  run(c, [ult, basic, basic, { type: 'defeat' }, basic]);
  assert.equal(stateValue(c, '照片'), 2);
  assert.ok(c.observe().states.includes('怀恋'));
  run(c, [{ type: 'combatState', inCombat: false }]);
  assert.equal(stateValue(c, '照片'), 3);
  assert.ok(!c.observe().states.includes('怀恋'));
  const d = createBattle({ ...shell, sequence: 5, resources: filled });
  run(d, [ult, basic, basic, basic, { type: 'combatState', inCombat: false }]);
  assert.equal(stateValue(d, '照片'), 2);
  assert.ok(!d.observe().states.includes('怀恋'));
});

test('公开工具默认模板、逐槽词条、伤害、拒绝和首位效果去重，专武触发核对', async () => {
  const tool = combatTool(toolText('zh'));
  const start = await tool.execute({ character: 1109 });
  assert.equal(start.build?.source, 'template');
  assert.equal(start.state.resources.resonance.max, 0);
  assert.equal(start.state.resources.胶卷.max, 10);
  assert.deepEqual(start.build?.panel.sets, { 30: 5 });
  assert.deepEqual(start.build?.panel.excluded, []);
  assert.deepEqual(
    start.build?.panel.contributions.filter(c => c.source === 'weapon_passive').map(c => [c.stat, c.value]),
    [['攻击', 12]],
  );

  assert.deepEqual(
    start.build?.slots?.map(s => s.cost),
    [4, 3, 3, 1, 1],
  );
  const contributions = (slot: number) =>
    start.build?.panel.contributions.filter(c => c.source === `echo:${slot}`).map(c => [c.stat, c.value]);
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
  assert.deepEqual(start.build?.panel.leadBonuses, [
    { stat: '冷凝伤害加成', value: 12 },
    { stat: '共鸣解放伤害加成', value: 12 },
  ]);
  const r = await tool.execute({
    character: 1109,
    active: false,
    steps: [intro, focus, perfect, ult, basic, basic, long, long, long],
  });
  assert.ok(r.ok);
  assert.deepEqual(r.damage?.unresolved, []);
  assert.ok(Math.abs((r.damage?.totalExpected ?? 0) - 274093.2072839121) < 1e-6);
  const echo = await tool.execute({
    character: 1109,
    resonanceMode: '声骸',
    active: false,
    steps: [intro, focus, perfect, ult, basic, basic, long, long, long],
  });
  assert.ok(echo.ok);
  assert.deepEqual(echo.damage?.unresolved, []);
  assert.ok(Math.abs((echo.damage?.totalExpected ?? 0) - 253552.03124565922) < 1e-6);
  const rejected = await tool.execute({ character: 1109, steps: [ult] });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.state.resources.照片.value, 0);
  await assert.rejects(() => tool.execute({ character: 1109, resonanceMode: '其他' }));
  const sixth = await tool.execute({
    character: 1109,
    sequence: 6,
    passives,
    resources: filled,
    steps: [ult, basic, basic, { type: 'defeat' }, basic, { type: 'combatState', inCombat: false }],
  });
  assert.ok(sixth.ok);
  assert.equal(sixth.state.resources.照片.value, 3);
  assert.ok(!sixth.state.states.includes('怀恋'));
  const startingZoom = await tool.execute({
    character: 1109,
    resonanceMode: '声骸',
    resources: { 印象: 100, 照片: 2, 变焦: 4 },
    states: ['变焦', '追忆状态', '溯念留形持续'],
    steps: [execute('共鸣回响·鸣式·虚造神型')],
  });
  assert.ok(startingZoom.ok);
  assert.ok(startingZoom.damage?.hits.every(h => Math.abs(h.input.critDamage - 3.15) < 1e-8));
  await assert.rejects(() => tool.execute({ character: 1109, resonanceMode: '声骸', resources: { 变焦: 4 } }));

  const switchMode = await tool.execute({ character: 1109, steps: [execute('切换模态·声骸')] });
  assert.equal(switchMode.ok, false);
  const lead = await tool.execute({ character: 1109, steps: [execute('共鸣回响·鸣式·虚造神型')] });
  assert.equal(lead.damage?.hits.length, 6);
  const compare = await tool.execute({ character: 1109, compareEcho: { slot: 2, mainStat: '攻击' }, steps: [basic] });
  assert.ok(compare.ok);
  const build = prepareTemplate(1109);
  assert.ok(build);
  const b = createBattle({ character: 1109, active: false });
  const e = run(b, [intro, focus, perfect]);
  assert.ok(!hits(e[0])[0].modifiers.some(m => m.source === '存帧'));
  assert.ok(hits(e[1])[0].modifiers.some(m => m.source === '存帧' && m.value === 0.3));
  assert.ok(hits(e[1])[0].modifiers.some(m => m.source === '存帧·光殉' && m.value === 0.24));
  for (const ev of e.flatMap(hits)) {
    assert.ok(ev.damageId && ev.damageId in hitEnergy);
    assert.ok(ev.damageId in rates[ev.node as unknown as keyof typeof rates]);
  }
  assert.deepEqual(
    [1, 2, 3, 4, 5].map(rank => 存帧(rank).value),
    [0.3, 0.375, 0.45, 0.525, 0.6],
  );
  assert.throws(() => 存帧(6), /weapon_rank/);
});

test('显式追忆与变焦起点恢复可确定增益，后台四变焦首击生效，到期清理，拒绝不一致资源状态', () => {
  const zoom = {
    ...shell,
    sequence: 2,
    resonanceMode: '声骸',
    resources: { 印象: 100, 照片: 2, 变焦: 4 },
    states: ['追忆状态', '变焦', '溯念留形持续'],
  };
  const t = createTeam([{ character: 1412 }, zoom, { character: 1505 }]);
  assert.ok(t.act(execute('无铭探索者')).ok);
  const lead = t.trace.flatMap(s => s.events).find(e => e.type === 'echoHit');
  assert.ok(lead?.modifiers.some(m => m.stat === 'echoCritDamage' && m.value === 0.4));
  assert.ok(lead?.modifiers.some(m => m.source === '酣睡的月光' && m.value === 0.4));
  assert.ok(!lead?.modifiers.some(m => m.source === '既视感' || m.source === '慢镜头'));
  assert.ok(t.expire(1109, '变焦').ok);
  assert.equal(t.observe(1109).resources.变焦.value, 0);
  assert.ok(!t.observe(1109).buffs.some(b => b.source === '变焦'));
  assert.ok(t.ready(1412, '无铭探索者').ok);
  assert.ok(t.act(execute('无铭探索者')).ok);
  const after = t.trace
    .flatMap(s => s.events)
    .filter(e => e.type === 'echoHit')
    .at(-1);
  assert.ok(!after?.modifiers.some(m => m.stat === 'echoCritDamage'));
  assert.ok(after?.modifiers.some(m => m.source === '酣睡的月光'));
  const glacio = {
    ...shell,
    sequence: 2,
    resources: { 印象: 100, 照片: 2, 胶卷: 6 },
    states: ['追忆状态', '胶卷', '溯念留形持续'],
  };
  const h = createTeam([{ character: 1505 }, glacio, { character: 1108 }]);
  assert.ok(h.swap(1108, 'intro').ok);
  assert.ok(
    h.trace
      .flatMap(s => chafe(s.events))
      .every(e => e.modifiers.some(m => m.source === '酣睡的月光' && m.value === 0.8)),
  );
  for (const invalid of [
    { ...zoom, states: ['追忆状态', '溯念留形持续'] },
    { ...zoom, states: ['变焦', '溯念留形持续'] },
    { ...zoom, states: ['变焦', '追忆状态', '普攻第2段待用', '普攻第3段待用'] },
    { ...zoom, states: ['变焦', '追忆状态', '胶卷'] },
    { ...glacio, states: ['追忆状态', '溯念留形持续'] },
    { ...glacio, resources: { 印象: 125, 照片: 2, 胶卷: 6 } },
    { ...glacio, sequence: 6, resources: { 印象: 100, 照片: 2, 胶卷: 6, 铭记层数: 2 } },
  ])
    assert.throws(() => createBattle(invalid), /invalid_state/);
});
