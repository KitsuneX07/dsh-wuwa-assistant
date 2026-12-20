import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTeam, settleCharacterDamage, 无常凶鹭, 轻云出月 } from '../index.ts';
const rover = { character: 1604, equipment: {} };
const verina = { character: 1503, equipment: {} };
const sanhua = { character: 1102, equipment: {} };
const modifiersOf = (t: ReturnType<typeof createTeam>, id: number) =>
  t.trace
    .filter(step => step.character === id)
    .at(-1)
    ?.events.find(e => e.type === 'hit')
    ?.modifiers.map(m => m.source)
    .sort();

test('显式指定普通切入：不触发延奏、入场与交接增益', () => {
  const t = createTeam([{ character: 1102, equipment: { echo: 无常凶鹭(5), sonata: 轻云出月(5) } }, rover, verina]);
  t.act({ type: 'execute', action: '无常凶鹭' });
  assert.ok(t.swap(1604, 'normal').ok);
  assert.equal(t.observe(1604).resources.暗流.value, 0);
  assert.deepEqual(t.observe(1604).received, []);
  const events = t.trace.flatMap(s => s.events);
  assert.equal(
    events.some(e => e.type === 'outroHit'),
    false,
  );
  assert.equal(
    events.some(e => e.type === 'cast' && e.action === '化刹'),
    false,
  );
  t.act({ type: 'input', input: 'basicAttack' });
  assert.deepEqual(modifiersOf(t, 1604), []);
});

test('显式指定变奏：延奏、入场与装备增益自动关联', () => {
  const t = createTeam([rover, sanhua, verina]);
  assert.ok(t.swap(1102, 'intro').ok);
  const events = t.trace.flatMap(s => s.events);
  assert.equal(events.filter(e => e.type === 'outroHit').length, 3);
  assert.ok(events.some(e => e.type === 'cast' && e.action === '凛刺'));
  assert.equal(t.observe(1102).resources.透视.value, 1);
  assert.equal(
    t.trace.some(s => Object.hasOwn(s, 'deficit')),
    false,
  );
});

test('交接方式只由轴决定，与任何状态无关', () => {
  const t = createTeam([sanhua, rover, verina]);
  assert.ok(t.swap(1604, 'normal').ok);
  assert.equal(t.observe(1604).resources.暗流.value, 0);
  assert.ok(t.swap(1102, 'normal').ok);
  t.act({ type: 'input', input: 'resonanceSkill' });
  assert.ok(t.swap(1604, 'intro').ok);
  assert.equal(t.observe(1604).resources.暗流.value, 30);
  assert.equal(t.swap(1604, 'normal').ok, false);
});

test('凛絜仅加深普攻，轻云与凶鹭加成在变奏前交接，普通切换不交接', () => {
  const t = createTeam([{ character: 1102 }, rover, verina]);
  t.act({ type: 'execute', action: '无常凶鹭' });
  t.swap(1604, 'intro');
  assert.deepEqual(modifiersOf(t, 1604), ['轻云出月', '无常凶鹭'].sort());
  t.act({ type: 'input', input: 'basicAttack' });
  assert.deepEqual(modifiersOf(t, 1604), ['轻云出月', '无常凶鹭', '凛絜'].sort());
  t.swap(1503, 'normal');
  t.swap(1604, 'normal');
  t.act({ type: 'input', input: 'basicAttack' });
  assert.ok(!modifiersOf(t, 1604)?.includes('凛絜'));
});

test('增益交接失效：声骸未就绪时凶鹭不交接，套装交接仍生效', () => {
  const t = createTeam([{ character: 1102, equipment: { echo: 无常凶鹭(5), sonata: 轻云出月(5) } }, rover, verina]);
  assert.ok(t.swap(1604, 'intro').ok);
  t.act({ type: 'input', input: 'basicAttack' });
  assert.deepEqual(modifiersOf(t, 1604), ['凛絜', '轻云出月'].sort());
});

test('三人零能开大：解放照常施放，实际扣到零并记录标称消耗', () => {
  const t = createTeam([rover, sanhua, verina]);
  assert.equal(t.observe(1604).actions.临渊死寂, null);
  const result = t.act({ type: 'input', input: 'liberation' });
  assert.ok(result.ok);
  const spent = result.events.find(e => e.type === 'resource' && e.kind === 'cost');
  assert.equal(spent?.type === 'resource' ? spent.nominal : undefined, 125);
  assert.equal(spent?.type === 'resource' ? spent.amount : undefined, 0);
  assert.equal(t.observe(1604).resources.resonance.value, 0);
  assert.equal(
    t.trace.some(s => Object.hasOwn(s, 'deficit')),
    false,
  );
});

test('实际消耗与标称值分别记录，不补满也不出现负能量', () => {
  const t = createTeam([{ ...rover, resources: { resonance: 40 } }, sanhua, verina]);
  const result = t.act({ type: 'input', input: 'liberation' });
  assert.ok(result.ok);
  const spent = result.events.find(e => e.type === 'resource' && e.kind === 'cost');
  assert.equal(spent?.type === 'resource' ? spent.nominal : undefined, 125);
  assert.equal(spent?.type === 'resource' ? spent.amount : undefined, -40);
  const gauges = t.trace.flatMap(s => s.events).filter(e => e.type === 'resource' && e.resource === 'resonance');
  assert.ok(gauges.every(e => e.type === 'resource' && e.after.value >= 0 && e.after.value <= e.after.max));
  assert.equal(t.observe(1604).resources.resonance.value, 0);
});

test('满能时前后台与固定回复都可取数：原始量、效率、溢出分别记录', () => {
  const t = createTeam([
    { ...rover, energyRegen: 1.3, resources: { resonance: 125 } },
    { character: 1102, energyRegen: 1.2 },
    { character: 1503, energyRegen: 2.2 },
  ]);
  const result = t.act({ type: 'input', input: 'resonanceSkill' });
  assert.ok(result.ok);
  const front = result.events.filter(e => e.type === 'resource' && e.kind === 'hit');
  assert.equal(front.length, 2);
  for (const event of front) {
    assert.equal(event.type === 'resource' ? event.base : undefined, 6);
    assert.equal(event.type === 'resource' ? event.efficiency : undefined, 1.3);
    assert.equal(event.type === 'resource' ? event.amount : undefined, 7.8);
    assert.equal(event.type === 'resource' ? event.overflow : undefined, 7.8);
  }
  const back = t.trace
    .filter(s => s.character !== 1604)
    .flatMap(s => s.events)
    .filter(e => e.type === 'resource' && e.kind === 'hit');
  assert.deepEqual(
    back.map(e => (e.type === 'resource' ? [e.base, e.efficiency, e.origin] : [])),
    [
      [3, 1.2, 1604],
      [3, 2.2, 1604],
      [3, 1.2, 1604],
      [3, 2.2, 1604],
    ],
  );
  assert.equal(t.observe(1604).resources.resonance.value, 125);
});

test('固定回复不乘效率，来源可追溯', () => {
  const t = createTeam([
    {
      character: 1102,
      sequence: 4,
      energyRegen: 1.2,
      equipment: { echo: 无常凶鹭(5) },
      resources: { resonance: 100 },
    },
    rover,
    verina,
  ]);
  const liberation = t.act({ type: 'input', input: 'liberation' });
  assert.ok(liberation.ok);
  const fixed = liberation.events.find(e => e.type === 'resource' && e.kind === 'fixed');
  assert.equal(fixed?.type === 'resource' ? fixed.source : undefined, 'fixed:焦瞑冻土');
  assert.equal(fixed?.type === 'resource' ? fixed.base : undefined, 10);
  assert.equal(fixed?.type === 'resource' ? fixed.efficiency : undefined, undefined);
  const echo = t.act({ type: 'execute', action: '无常凶鹭' });
  assert.ok(echo.ok);
  const first = echo.events.find(e => e.type === 'resource' && e.kind === 'fixed');
  assert.equal(first?.type === 'resource' ? first.source : undefined, 'fixed:无常凶鹭');
});

test('解放冷却仍然生效，零共鸣也能在冷却结束后再放', () => {
  const t = createTeam([rover, sanhua, verina]);
  assert.ok(t.act({ type: 'input', input: 'liberation' }).ok);
  const again = t.act({ type: 'input', input: 'liberation' });
  assert.equal(again.ok, false);
  assert.deepEqual(again.reason, { type: 'cooldown', group: 'liberation' });
  assert.ok(t.ready(1604, 'liberation').ok);
  assert.ok(t.act({ type: 'input', input: 'liberation' }).ok);
});

test('专属回路、耐力与冷却仍按原规则阻断', () => {
  const stamina = createTeam([{ character: 1102, sequence: 0, stamina: 10 }, rover, verina]);
  const blocked = stamina.act({ type: 'execute', action: '重击·爆裂' });
  assert.equal(blocked.ok, false);
  assert.deepEqual(blocked.reason, { type: 'insufficient_resource', resource: 'stamina', current: 10, required: 25 });
  const circuit = createTeam([{ ...rover, resources: { 暗流: 30 } }, sanhua, verina]);
  const surge = circuit.act({ type: 'execute', action: '灭音' });
  assert.equal(surge.ok, false);
  assert.deepEqual(surge.reason, { type: 'insufficient_resource', resource: '暗流', current: 30, required: 100 });
  const cooldown = createTeam([{ character: 1102 }, rover, verina]);
  assert.ok(cooldown.act({ type: 'input', input: 'resonanceSkill' }).ok);
  const again = cooldown.act({ type: 'input', input: 'resonanceSkill' });
  assert.equal(again.ok, false);
  assert.equal(again.reason?.type, 'cooldown');
});

test('强制越级的非法输入被拒绝且无副作用，状态、连段与成本检查照常', () => {
  const t = createTeam([1604, 1102, 1503].map(character => ({ character })));
  const snapshot = () =>
    JSON.stringify({ trace: t.trace, active: t.active, party: [1604, 1102, 1503].map(id => t.observe(id)) });
  const before = snapshot();
  const forced = t.act({ type: 'execute', action: '强化普攻第五段' });
  assert.equal(forced.ok, false);
  assert.deepEqual(forced.reason, { type: 'replaced', by: '普攻第一段' });
  // 旧参数即使被强行传入也不能绕过校验。
  const smuggled = t.act({ type: 'execute', action: '强化普攻第五段', explicit: true } as never);
  assert.equal(smuggled.ok, false);
  assert.deepEqual(smuggled.reason, { type: 'replaced', by: '普攻第一段' });
  const exit = t.act({ type: 'execute', action: '切出' });
  assert.equal(exit.ok, false);
  assert.equal(exit.reason?.type, 'use_swap');
  assert.equal(snapshot(), before);
  // 声明了 explicitVariant 的延奏仍按普通校验执行，由轴通过 swap 指定。
  assert.ok(t.swap(1102, 'intro').ok);
  assert.equal(t.trace.flatMap(s => s.events).filter(e => e.type === 'outroHit').length, 3);
  assert.equal(t.active, 1102);
});

test('交接方式必须是 normal 或 intro，未知或缺失的 mode 在运行时被拒绝且无副作用', () => {
  const t = createTeam([sanhua, rover, verina]);
  const snapshot = () =>
    JSON.stringify({ trace: t.trace, active: t.active, party: [1102, 1604, 1503].map(id => t.observe(id)) });
  const before = snapshot();
  for (const mode of ['oops', '', 'Intro', 0, null, undefined]) {
    const result = t.swap(1604, mode as never);
    assert.equal(result.ok, false);
    assert.deepEqual(result.reason, { type: 'invalid_mode', mode });
  }
  const missing = (t.swap as unknown as (to: number) => { ok: boolean; reason: unknown })(1604);
  assert.equal(missing.ok, false);
  assert.deepEqual(missing.reason, { type: 'invalid_mode', mode: undefined });
  assert.equal(snapshot(), before);
  assert.ok(t.swap(1604, 'normal').ok);
  assert.equal(t.active, 1604);
});

test('队伍入口不再接受严格或诊断选项，也没有差额路径', () => {
  const members = [sanhua, rover, verina];
  const withOptions = createTeam as unknown as (m: unknown, o: unknown) => unknown;
  assert.throws(() => withOptions(members, { strict: true }), /unsupported_options/);
  assert.throws(() => withOptions(members, {}), /unsupported_options/);
  const t = createTeam(members);
  assert.ok(t.act({ type: 'input', input: 'resonanceSkill' }).ok);
  assert.equal(
    t.trace.some(s => Object.hasOwn(s, 'deficit')),
    false,
  );
  assert.equal('assumeAvailable' in t, false);
  assert.equal('concerto' in t.observe(1102).resources, false);
});

test('基础回能按各人效率，后台折半，固定回复不分享，前台溢出仍回能', () => {
  const t = createTeam([
    { character: 1102, energyRegen: 1.2, equipment: { echo: 无常凶鹭(5) } },
    { ...rover, energyRegen: 1.3 },
    { ...verina, energyRegen: 2.2 },
  ]);
  t.act({ type: 'input', input: 'resonanceSkill' });
  assert.equal(t.observe(1102).resources.resonance.value, 12);
  assert.equal(t.observe(1604).resources.resonance.value, 6.5);
  assert.equal(t.observe(1503).resources.resonance.value, 11);
  t.act({ type: 'execute', action: '无常凶鹭' });
  assert.equal(t.observe(1102).resources.resonance.value, 27.82);
  assert.equal(t.observe(1604).resources.resonance.value, 9.6525);
});

test('维里奈后台光合标记归属本人，队伍增益可到期', () => {
  const t = createTeam([
    { ...verina, passives: ['自然的献礼'], resources: { resonance: 175 } },
    rover,
    { character: 1102 },
  ]);
  t.act({ type: 'input', input: 'liberation' });
  t.swap(1604, 'normal');
  t.act({ type: 'input', input: 'basicAttack' });
  const hit = t.trace.flatMap(s => s.events).filter(e => e.type === 'hit');
  assert.equal(hit.at(-1)?.action, '光合标记');
  assert.equal(hit.at(-1)?.source, 1503);
  assert.equal(hit.at(-2)?.modifiers[0].source, '自然的献礼');
  t.expire(1503, '自然的献礼');
  t.act({ type: 'input', input: 'basicAttack' });
  assert.deepEqual(
    t.trace
      .flatMap(s => s.events)
      .filter(e => e.type === 'hit')
      .at(-1)?.modifiers,
    [],
  );
});

test('只指定角色时每位成员独立使用开发者模板', () => {
  const team = createTeam([{ character: 1604 }, { character: 1102 }, { character: 1503 }]);
  assert.equal(team.observe(1604).sequence, 6);
  assert.equal(team.observe(1102).sequence, 6);
  assert.equal(team.observe(1503).sequence, 2);
  assert.ok(team.act({ type: 'execute', action: '梦魇·无冠者' }).ok);
  assert.ok(Math.abs(team.observe(1604).resources.resonance.value - 4.13976) < 1e-10);
});

test('零共鸣按轴解放，改变共鸣效率只影响回能记录，逐击伤害不变', () => {
  function replay(energyRegen?: number) {
    const team = createTeam([{ character: 1604, energyRegen, resources: { resonance: 0 } }, sanhua, verina]);
    assert.ok(team.act({ type: 'input', input: 'liberation' }).ok);
    assert.ok(team.act({ type: 'input', input: 'basicAttack' }).ok);
    const damage = settleCharacterDamage(
      1604,
      team.trace.map(step => step.events),
    );
    assert.ok(damage.hits.length >= 2);
    return { damage, energy: team.observe(1604).resources.resonance.value };
  }
  const template = replay();
  const base = replay(1);
  const high = replay(2);
  assert.ok(base.energy < template.energy && template.energy < high.energy);
  assert.deepEqual(template.damage, base.damage);
  assert.deepEqual(high.damage, base.damage);
});

test('共享敌方目标条件在初始化、指令与到期入口一致，失败无副作用且不能注入角色专属减益', () => {
  const team = createTeam([
    { character: 1302, equipment: {}, targetStates: ['集谐·干涉'] },
    { character: 1604, equipment: {} },
    { character: 1102, equipment: {} },
  ]);
  for (const id of [1302, 1604, 1102]) assert.deepEqual(team.observe(id).debuffs, ['集谐·干涉']);

  assert.ok(team.expire(1604, '集谐·干涉').ok);
  for (const id of [1302, 1604, 1102]) assert.deepEqual(team.observe(id).debuffs, []);
  const traceBefore = team.trace.length;
  const snapshot = [1302, 1604, 1102].map(id => team.observe(id).debuffs);
  const missing = team.act({ type: 'targetState', state: '集谐·干涉', active: false });
  assert.equal(missing.ok, false);
  assert.deepEqual(missing.reason, { type: 'inactive_state' });
  assert.equal(team.trace.length, traceBefore);
  assert.deepEqual(
    [1302, 1604, 1102].map(id => team.observe(id).debuffs),
    snapshot,
  );

  const injected = team.act({ type: 'targetState', state: '缚罪标记', active: true });
  assert.equal(injected.ok, false);
  assert.deepEqual(injected.reason, { type: 'unknown_target_state', state: '缚罪标记' });
  assert.equal(team.trace.length, traceBefore);
  for (const id of [1302, 1604, 1102]) assert.deepEqual(team.observe(id).debuffs, []);

  assert.ok(team.act({ type: 'targetState', state: '集谐·干涉', active: true }).ok);
  for (const id of [1302, 1604, 1102]) assert.deepEqual(team.observe(id).debuffs, ['集谐·干涉']);
  const expiredActive = team.expire(1302, '集谐·干涉');
  assert.ok(expiredActive.ok);
  for (const id of [1302, 1604, 1102]) assert.deepEqual(team.observe(id).debuffs, []);
  const injectedRemoval = team.act({ type: 'targetState', state: '缚罪标记', active: false });
  assert.equal(injectedRemoval.ok, false);
  assert.equal(injectedRemoval.ok ? undefined : injectedRemoval.reason.type, 'unknown_target_state');

  assert.throws(
    () => createTeam([{ character: 1302, equipment: {}, targetStates: ['缚罪标记'] }, rover, verina]),
    /invalid_target_state/,
  );
});

test('普通切入能指定显式变体，也能指定当前已选中的入场招式', () => {
  const t = createTeam([{ character: 1603 }, sanhua, verina]);
  assert.ok(t.act({ type: 'input', input: 'heavyAttack' }).ok);
  assert.ok(t.swap(1102, 'normal', '空中切入').ok);
  assert.equal(t.observe(1603).inputs.swapIn, '空中切入');
  const entry = t.swap(1603, 'normal', '空中切入');
  assert.ok(entry.ok);
  assert.deepEqual(
    entry.events.filter(e => e.type === 'cast').map(e => e.action),
    ['空中切入'],
  );
  assert.deepEqual(t.observe(1603).received, []);
});

test('指定入场仍校验交接类别、角色派生与耐力，拒绝时不切出、不写入回放', () => {
  const t = createTeam([rover, { ...sanhua, stamina: 29 }, { character: 1603 }]);
  const before = [1604, 1102, 1603].map(t.observe);
  for (const result of [
    t.swap(1102, 'intro', '空中切入'),
    t.swap(1102, 'normal', '凛刺'),
    t.swap(1102, 'normal', '重击·爆裂'),
    t.swap(1102, 'normal', '不存在'),
  ]) {
    assert.ok(!result.ok);
    assert.equal(result.reason.type, 'unsupported_swap');
  }
  const grounded = t.swap(1603, 'normal', '空中切入');
  assert.ok(!grounded.ok);
  assert.deepEqual(grounded.reason, { type: 'replaced', by: '切入' });
  const tired = t.swap(1102, 'normal', '空中切入');
  assert.ok(!tired.ok);
  assert.deepEqual(tired.reason, { type: 'insufficient_resource', resource: 'stamina', current: 29, required: 30 });
  assert.equal(t.active, 1604);
  assert.deepEqual([1604, 1102, 1603].map(t.observe), before);
  assert.equal(t.trace.length, 0);
});
