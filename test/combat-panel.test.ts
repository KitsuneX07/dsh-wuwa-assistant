import { characterTool } from '../src/host/tools/characters.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { combatTool } from '../src/host/tools/combat.ts';
import { toolText } from '../src/host/tools/common.ts';
import { envelope } from '../src/host/development/format.ts';
import { writeState, importData, type DevelopmentState } from '../src/host/development/store.ts';
import { 千古洑流, createBattle, settleHavocRoverDamage } from '../src/combat/index.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Character } from '../src/shared/protocol.ts';
import { preparePanel } from '../src/host/combat/panel.ts';

const rover: Character = {
  id: 1604,
  name: '漂泊者',
  level: 90,
  breach: 6,
  starLevel: 5,
  element: { id: 6, name: '湮灭' },
  weaponType: { id: 2, name: '迅刀' },
  chainUnlocked: 1,
  chains: [],
  skillBreakList: [],
  skills: [
    { type: '共鸣回路', name: '永夜开明', level: 10 },
    { type: '共鸣技能', name: '行刃', level: 8 },
  ],
  attributes: [
    { name: '攻击', value: '999' },
    { name: '暴击', value: '29.3%' },
    { name: '共鸣效率', value: '112.8%' },
  ],
  weapon: {
    id: 21020015,
    name: '千古洑流',
    level: 90,
    breach: 6,
    resonanceLevel: 1,
    typeId: 2,
    starLevel: 5,
    mainStats: [{ name: '攻击', value: '587' }],
  },
  echoes: { cost: 0, items: [] },
};

test('满级不推断属性节点，角色与武器基础攻击分别向下取整，精炼只计常驻部分', () => {
  const panel = preparePanel(rover);
  assert.deepEqual(panel.gaps, []);
  assert.equal(panel.stats.攻击, 999);
  assert.equal(panel.stats.暴击, 29.3);
  assert.equal(panel.stats.共鸣效率, 112.8);
  assert.equal(panel.comparison.find(row => row.stat === '攻击')?.difference, 0);
  assert.equal(
    preparePanel({ ...rover, weapon: rover.weapon && { ...rover.weapon, resonanceLevel: 5 } }).stats.共鸣效率,
    125.6,
  );
});

const allNodes = ['2-1', '2-2', '2-3', '2-4', '2-5', '3-1', '3-2', '3-3', '3-4', '3-5'];
test('秧秧先分别截断角色和武器白值，共鸣效率截断到一位小数', () => {
  const { stats } = preparePanel({
    ...rover,
    id: 1402,
    level: 40,
    breach: 1,
    attributes: [],
    weapon: rover.weapon && { ...rover.weapon, id: 21020024, level: 80, breach: 5 },
  });
  assert.deepEqual([stats.生命, stats.攻击, stats.防御, stats.共鸣效率], [4041, 396, 437, 147.3]);
});

test('相里要先合计技能树攻击加成，再将最终攻击向下取整', () => {
  const { stats } = preparePanel({
    ...rover,
    id: 1305,
    skillBreakList: allNodes,
    attributes: [],
    weapon: rover.weapon && { ...rover.weapon, id: 21040016 },
  });
  assert.deepEqual([stats.生命, stats.攻击, stats.防御, stats.暴击, stats.暴击伤害], [10625, 1133, 1222, 29.3, 166]);
});

const echo = {
  id: 1,
  name: 'sample',
  quality: 5,
  cost: 3,
  level: 25,
  sonata: { id: 6, name: '沉日劫明', pieces: 2 },
  mainStats: [{ name: '湮灭伤害加成', value: '30%' }],
  subStats: [
    { name: '攻击', value: '100' },
    { name: '攻击', value: '8%', valid: false },
  ],
};
test('属性节点、两件套和声骸各计一次，固定攻击不受百分比放大', () => {
  const build = { ...rover, skillBreakList: allNodes, echoes: { cost: 6, items: [echo, { ...echo, id: 2 }] } };
  const panel = preparePanel(build);
  assert.equal(panel.stats.攻击, 1478);
  assert.equal(panel.stats.湮灭伤害加成, 82);
  assert.equal(panel.comparison[0].difference, 479);
  assert.equal(panel.gaps.length, 0);
  assert.ok(preparePanel({ ...build, skillBreakList: undefined }).gaps.includes('unknown_nodes'));
  assert.ok(preparePanel({ ...build, skillBreakList: ['2-1'] }).gaps.includes('unknown_nodes'));
});

test('暴击合计 29.3 + 7.5 + 6.3 不因浮点误差少算 0.1 个百分点', () => {
  const items = ['7.5%', '6.3%'].map(value => ({ ...echo, subStats: [{ name: '暴击', value }] }));
  assert.equal(preparePanel({ ...rover, echoes: { cost: 6, items } }).stats.暴击, 43.1);
});

test('零能量触发的暴击单列在战斗效果中，不写入库街区静态面板', () => {
  const items = [1, 2, 3].map(id => ({ ...echo, id, sonata: { id: 19, name: '失序彼岸之梦', pieces: 3 } }));
  const stats = preparePanel({ ...rover, id: 1608, echoes: { items, cost: 9 } });
  const none = preparePanel({ ...rover, id: 1608 });
  assert.equal(stats.stats.暴击, none.stats.暴击);
  assert.ok(stats.excluded.includes('sonata:19:3'));
});

function localCharacter(c: Character) {
  const state: DevelopmentState = { enabled: true, local: false };
  importData(
    state,
    envelope(
      [
        {
          id: 'test',
          name: 'test',
          roster: { characters: [c], failures: [], order: [c.id], updatedAt: { [c.id]: 1000 }, fetchedAt: 1000 },
        },
      ],
      'test',
    ),
    'fixture.json',
  );
  writeState(state);
}

test('已保存练度按 ID 匹配形态，独立复算暗主灭音和破命，不接受链数覆盖', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-combat-'));
  const old = process.env.DSH_PROFILE_DIR;
  process.env.DSH_PROFILE_DIR = home;
  t.after(() => {
    if (old === undefined) delete process.env.DSH_PROFILE_DIR;
    else process.env.DSH_PROFILE_DIR = old;
    rmSync(home, { recursive: true, force: true });
  });
  const tool = combatTool(toolText('zh'));
  const steps = [
    { type: 'execute', action: '灭音' },
    { type: 'execute', action: '破命' },
  ] as const;
  const args = { character: 1604, resources: { 暗流: 100 }, steps, saved: { enemyLevel: 90, havocResistance: 0.1 } };
  localCharacter({ ...rover, id: 1408, element: { id: 4, name: '气动' } });
  await assert.rejects(tool.execute(args), /1604/);
  localCharacter({ ...rover, skillBreakList: allNodes, attributes: [{ name: '攻击', value: '1118' }] });
  await assert.rejects(tool.execute({ ...args, sequence: 5 }), /参数/);
  const result = await tool.execute(args);
  assert.ok(result.damage);
  assert.equal(result.damage.hits.length, 7);
  assert.equal(result.damage.hits[1].input.multiplier, 2.7635);
  const manual = createBattle({
    character: 1604,
    sequence: 1,
    equipment: { weapon: 千古洑流(1) },
    passives: ['变格', '拢音'],
    resources: { 暗流: 100 },
  }).run(steps);
  const expected = settleHavocRoverDamage(manual.events, {
    level: 90,
    attack: 1118,
    baseAttack: 999,
    critRate: 0.293,
    critDamage: 1.5,
    havocBonus: 0.12,
    skillLevels: { 7: 10, 2: 8 },
    enemy: { id: 'enemy', level: 90, havocResistance: 0.1 },
  });
  assert.ok(result.damage.totalExpected && expected.totalExpected);
  for (const [index, hit] of result.damage.hits.entries()) {
    const reference = expected.hits[index];
    assert.deepEqual(hit.event, reference.event);
    assert.ok(Math.abs(hit.damage.expected - reference.damage.expected) < 1e-8);
  }
  assert.ok(Math.abs(result.damage.totalExpected - expected.totalExpected) < 1e-8);
  const lead = { ...echo, id: 6000090, name: '梦魇·无冠者', slot: 0 };
  localCharacter({ ...rover, echoes: { cost: 4, items: [lead] } });
  const equipped = await tool.execute(args);
  assert.ok(equipped.build);
  assert.equal(equipped.build.panel.stats.湮灭伤害加成, 30);
  assert.equal(equipped.build.setup.havocBonus, 0.3);
  assert.equal(equipped.build.setup.typeBonus?.basic, 0);
  assert.equal(equipped.damage?.hits[0].input.bonus, 0.42);
  assert.equal(equipped.damage?.hits[1].input.attribute, 1237.94);
  assert.equal(equipped.build.equipment.echo?.level, 5);
  assert.ok(equipped.notices.some(n => n.includes('默认')));
  const items = [
    lead,
    ...[1, 2, 3, 4].map(slot => ({
      ...echo,
      id: slot,
      slot,
      mainStats: [{ name: '防御', value: '10' }],
      subStats: [],
    })),
  ];
  assert.ok(rover.weapon);
  const full = { ...rover, weapon: { ...rover.weapon, resonanceLevel: 5 }, echoes: { cost: 12, items } };
  localCharacter(full);
  const active = { type: 'execute', action: '梦魇·无冠者' };
  const run = await tool.execute({ ...args, saved: { ...args.saved, echoSkillLevel: 1 }, steps: [...steps, active] });
  assert.ok(run.ok && run.build && run.damage);
  assert.equal(run.build.panel.stats.共鸣效率, 125.6);
  assert.deepEqual(run.build.panel.excluded, []);
  const last = run.damage.hits.at(-1);
  assert.ok(last);
  assert.equal(last.input.multiplier, 1.47);
  assert.equal(last.input.attribute, 1297.88);
  assert.ok(Math.abs((last.input.bonus ?? 0) - 0.595) < 1e-8);
  assert.deepEqual(run.trace.at(-1)?.damageIds, [28002201]);
  localCharacter({
    ...full,
    echoes: { cost: 11, items: items.slice(0, 4).map((item, i) => ({ ...item, slot: i < 2 ? 1 - i : i })) },
  });
  const swapped = await tool.execute({ ...args, steps: [...steps, active] });
  assert.equal(swapped.ok, false);
  assert.equal(swapped.build?.equipment.echo, undefined);
  assert.equal(swapped.build?.equipment.sonata, undefined);
  assert.equal(swapped.damage?.hits[0].input.bonus, 0.4);
  assert.equal(equipped.build.setup.typeBonus?.resonanceSkill, 0);
  localCharacter({ ...rover, skillBreakList: ['2-1'] });
  await assert.rejects(tool.execute(args), /unknown_nodes/);
});

test('wuwa_characters 可按需核对未适配战斗的角色面板，不要求凭据', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-panel-'));
  const old = process.env.DSH_PROFILE_DIR;
  process.env.DSH_PROFILE_DIR = home;
  t.after(() => {
    if (old === undefined) delete process.env.DSH_PROFILE_DIR;
    else process.env.DSH_PROFILE_DIR = old;
    rmSync(home, { recursive: true, force: true });
  });
  localCharacter({ ...rover, id: 1408, element: { id: 4, name: '气动' } });
  const fail = async () => {
    throw new Error('unexpected credential access');
  };
  const tool = characterTool({ readRecord: fail, modifyRecord: fail, deleteRecord: fail }, toolText('zh'));
  const result = await tool.execute(
    { operation: 'detail', characters: [1408], include: ['panel'] },
    { signal: new AbortController().signal },
  );
  const row = result.characters[0];
  assert.ok('panel' in row && row.panel);
  assert.equal(row.panel.stats.攻击, 1024);
  assert.equal(row.panel.comparison[0].difference, 25);
});

test('缺失的突破、套装和无法解析的属性必须明确标出', () => {
  const broken = preparePanel({
    ...rover,
    breach: undefined,
    weapon: undefined,
    echoes: {
      cost: 3,
      items: [
        {
          ...echo,
          slot: 0,
          sonata: { ...echo.sonata, id: 9999 },
          mainStats: [],
          subStats: [{ name: '暴击', value: '6.9' }],
        },
      ],
    },
  });
  for (const gap of ['character_base', 'weapon_base', 'unknown_sonata', 'missing_main_stat', 'invalid_echo_stat'])
    assert.ok(broken.gaps.includes(gap), gap);
});

test('面板保留声骸固定值和百分比的合计明细，跨件取整只做一次', () => {
  const items = [1, 3].map(slot => ({
    ...echo,
    slot,
    subStats: [
      { name: '攻击', value: '100', valid: false },
      { name: '攻击', value: '8.6%' },
    ],
  }));
  const panel = preparePanel({ ...rover, echoes: { items, cost: 6 } });
  assert.deepEqual(panel.breakdown.攻击, { base: 999, percent: 17.2, flat: 200 });
  assert.equal(panel.stats.攻击, 1370);
  assert.equal(panel.stats.湮灭伤害加成, 70);
});

function comparisonFixture(t: import('node:test').TestContext, items: Character['echoes']['items']) {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-compare-'));
  const old = process.env.DSH_PROFILE_DIR;
  process.env.DSH_PROFILE_DIR = home;
  t.after(() => {
    if (old === undefined) delete process.env.DSH_PROFILE_DIR;
    else process.env.DSH_PROFILE_DIR = old;
    rmSync(home, { recursive: true, force: true });
  });
  localCharacter({ ...rover, echoes: { items, cost: items.reduce((n, e) => n + e.cost, 0) } });
  return combatTool(toolText('zh'));
}
const compareArgs = {
  character: 1604,
  resources: { 暗流: 100 },
  saved: { enemyLevel: 90, havocResistance: 0.1 },
  steps: [
    { type: 'execute', action: '灭音' },
    { type: 'execute', action: '破命' },
  ],
};

test('按原槽位替换 COST 3 主词条，保留固定攻击、副词条、套装和原存档，逐击比较破命', async t => {
  const tool = comparisonFixture(t, [
    { ...echo, slot: 3 },
    { ...echo, id: 2, slot: 1 },
  ]);
  const result = await tool.execute({ ...compareArgs, compareEcho: { slot: 4, mainStat: '攻击' } });
  const cmp = result.comparison;
  assert.ok(cmp?.total && result.damage);
  assert.equal(result.build?.panel.stats.攻击, 1358);
  assert.equal(cmp.panel.攻击.after, 1658);
  assert.equal(cmp.panel.湮灭伤害加成.delta, -30);
  assert.equal(cmp.steps.length, 2);
  const skill = cmp.steps[1];
  assert.equal(skill.action, '破命');
  assert.equal(skill.hits.length, 6);
  assert.equal(skill.hits[0].afterAttribute, 1717.94);
  assert.ok(Math.abs(skill.hits[0].afterBonus - 0.7) < 1e-9);
  assert.equal(cmp.total.before, result.damage.totalExpected);
  assert.ok(Math.abs(cmp.total.after - 11690.430070715029) < 1e-8);
  assert.ok(Math.abs(skill.expected.before - 8691.74875285884) < 1e-8);
  for (const [index, hit] of skill.hits.entries()) {
    assert.ok(Math.abs(hit.expected.after - (index < 2 ? 4174.912152278323 : 150.31798775165305)) < 1e-8);
  }
  assert.ok(Math.abs(cmp.total.delta - cmp.steps.reduce((s, x) => s + x.expected.delta, 0)) < 1e-8);
  assert.ok(Math.abs(skill.expected.after - skill.hits.reduce((s, x) => s + x.expected.after, 0)) < 1e-8);
  assert.equal((await tool.execute(compareArgs)).build?.panel.stats.攻击, 1358);
});

test('只改一件套装，失去湮灭两件并获得攻击两件，未实现项单列', async t => {
  const tool = comparisonFixture(t, [
    { ...echo, slot: 0 },
    { ...echo, id: 2, slot: 1 },
    { ...echo, id: 3, slot: 2, sonata: { id: 9, name: '不绝余音', pieces: 1 } },
  ]);
  const { comparison: c } = await tool.execute({ ...compareArgs, compareEcho: { slot: 2, sonataId: 9 } });
  assert.ok(c?.total);
  assert.equal(c.panel.湮灭伤害加成.delta, -10);
  assert.equal(c.panel.攻击.delta, 100);
  assert.deepEqual(c.sets.after, { '6': 1, '9': 2 });
  assert.deepEqual(c.excluded.after, ['echo_active']);
  assert.equal(c.swap.after.mainStat.value, '30%');
  for (const compareEcho of [{ slot: 2 }, { slot: 5, mainStat: '攻击' }, { slot: 2, sonataId: 9999 }]) {
    await assert.rejects(tool.execute({ ...compareArgs, compareEcho }));
  }
  await assert.rejects(tool.execute({ character: 1604, compareEcho: { slot: 2, mainStat: '攻击' } }));
});

test('五件变四件后沉日劫明到期指令失效，不拿成功前缀与完整整段比较', async t => {
  const items = [0, 1, 2, 3, 4].map(slot => ({ ...echo, id: slot + 1, slot, cost: [4, 3, 3, 1, 1][slot] }));
  const tool = comparisonFixture(t, items);
  const steps = [compareArgs.steps[0], { type: 'stateExpired', state: '沉日劫明' }, compareArgs.steps[1]];
  const result = await tool.execute({ ...compareArgs, steps, compareEcho: { slot: 2, sonataId: 9 } });
  assert.ok(result.ok && result.comparison);
  assert.equal(result.comparison.failure?.step, 2);
  assert.equal(result.comparison.failure?.reason.type, 'inactive_state');
  assert.equal(result.comparison.total, null);
  assert.deepEqual(result.comparison.steps, []);
  const reverse = await tool.execute({
    ...compareArgs,
    steps: [...steps, compareArgs.steps[1]],
    compareEcho: { slot: 2, mainStat: '攻击' },
  });
  assert.equal(reverse.ok, false);
  assert.equal(reverse.comparison?.total, null);
});

test('缺技能等级时保留面板与未结算命中，只有换装输入时不把零伤害当作对比', async t => {
  const tool = comparisonFixture(t, [{ ...echo, slot: 1 }]);
  const args = { ...compareArgs, compareEcho: { slot: 2, mainStat: '攻击' } };
  const missing = await tool.execute({ ...args, steps: [{ type: 'input', input: 'basicAttack' }] });
  assert.equal(missing.comparison?.unresolved[0].reason, 'missing_skill_level');
  assert.equal(missing.comparison?.total, null);
  const panel = await tool.execute({ ...args, steps: [] });
  assert.equal(panel.comparison?.panel.攻击.delta, 300);
  assert.equal(panel.comparison?.total, null);
});

const verinaFixture: Character = {
  ...rover,
  id: 1503,
  name: '维里奈',
  element: { id: 5, name: '衍射' },
  skillBreakList: allNodes,
  weapon: rover.weapon && { ...rover.weapon, name: '奇幻变奏', id: 21050024, resonanceLevel: 3 },
  skills: [
    ...rover.skills,
    { type: '共鸣解放', name: '草木生长', level: 1 },
    { type: '常态攻击', name: '育苗', level: 1 },
  ],
};
const verinaArgs = {
  character: 1503,
  saved: { enemyLevel: 90, spectroResistance: 0.1 },
  resources: { resonance: 175 },
};
test('已保存维里奈用衍射抗性结算解放，治疗按施放时攻击与治疗加成，协同单列', async t => {
  const tool = comparisonFixture(t, []);
  localCharacter(verinaFixture);
  const result = await tool.execute({
    ...verinaArgs,
    hp: { current: 800, max: 1000 },
    steps: [
      { type: 'input', input: 'liberation' },
      { type: 'input', input: 'basicAttack' },
    ],
  });
  assert.ok(result.ok && result.build && result.damage);
  const panel = result.build.panel;
  const attack = panel.stats.攻击 + panel.baseAttack * 0.2;
  const heal = result.trace[0].effects.find(e => e.type === 'healing');
  assert.ok(heal?.amount);
  assert.ok(Math.abs(heal.amount - (500 + 0.1133 * attack) * 1.12) < 1e-8);
  assert.equal(result.state.hp?.current, 1000);
  assert.equal(result.damage.hits[0].input.attribute, attack);
  assert.equal(result.damage.hits[0].input.resistance, 0.1);
  assert.equal(result.damage.hits[2].input.multiplier, 0.05);
  await assert.rejects(tool.execute({ ...verinaArgs, saved: compareArgs.saved }));
});

test('奇幻变奏的条件效果不再建模，面板保留未计入项。隐世回光满血治疗也触发，当前治疗不追溯', async t => {
  const tool = comparisonFixture(t, []);
  const items = [0, 1, 2, 3, 4].map(slot => ({
    ...echo,
    id: slot + 1,
    slot,
    cost: [4, 3, 3, 1, 1][slot],
    sonata: { id: 7, name: '隐世回光', pieces: 5 },
  }));
  localCharacter({ ...verinaFixture, echoes: { cost: 12, items } });
  const skill = { type: 'input', input: 'resonanceSkill' };
  const ready = { type: 'cooldownReady', group: 'resonanceSkill' };
  const result = await tool.execute({
    ...verinaArgs,
    hp: { current: 1000, max: 1000 },
    steps: [skill, ready, skill, ready, skill, { type: 'input', input: 'liberation' }],
  });
  assert.ok(result.ok && result.build && result.damage);
  assert.equal(
    result.trace.some(step => 'concerto' in step.resources),
    false,
  );
  await assert.rejects(tool.execute({ ...verinaArgs, cooldowns: ['奇幻变奏'] }));
  const panel = result.build.panel;
  assert.deepEqual(panel.excluded, ['weapon_conditional', 'echo_active']);
  const heal = result.trace.at(-1)?.effects.find(e => e.type === 'healing');
  assert.equal(heal?.restored, 0);
  assert.ok(
    heal?.amount && Math.abs(heal.amount - (500 + 0.1133 * (panel.stats.攻击 + panel.baseAttack * 0.2)) * 1.22) < 1e-7,
  );
  assert.ok(
    Math.abs((result.damage.hits.at(-1)?.input.attribute ?? 0) - panel.stats.攻击 - panel.baseAttack * 0.35) < 1e-8,
  );
});

test('无归的谬误按生命上限结算，短按后全队攻击提升，长按显式指定持续攻击次数', async t => {
  const tool = comparisonFixture(t, []);
  const lead = {
    ...echo,
    slot: 0,
    id: 60000605,
    name: '无归的谬误',
    cost: 4,
    sonata: { id: 7, name: '隐世回光', pieces: 1 },
  };
  localCharacter({ ...verinaFixture, echoes: { cost: 4, items: [lead] } });
  const cast = { type: 'execute', action: '无归的谬误' };
  const result = await tool.execute({ ...verinaArgs, steps: [cast, { type: 'input', input: 'basicAttack' }, cast] });
  assert.ok(result.build && result.damage);
  assert.equal(result.ok, false);
  assert.equal(result.damage.hits[0].input.attribute, result.build.panel.stats.生命);
  assert.equal(result.damage.hits[0].input.multiplier, 0.1585);
  assert.equal(
    result.damage.hits[1].input.attribute,
    result.build.panel.stats.攻击 + result.build.panel.baseAttack * 0.1,
  );
  assert.deepEqual(result.build.panel.excluded, ['weapon_conditional']);
  const held = await tool.execute({ ...verinaArgs, steps: [{ ...cast, holdHits: 2 }] });
  assert.ok(held.ok);
  assert.deepEqual(
    held.damage?.hits.map(h => h.input.multiplier),
    [0.1585, 0.0158, 0.0158, 0.1982],
  );
});

test('已保存散华按冷凝结算，五链到期冰绽可追溯。无常凶鹭使用湮灭抗性，长按只计喷火', async t => {
  const tool = comparisonFixture(t, []);
  const items = [0, 1, 2, 3, 4].map(slot => ({
    ...echo,
    slot,
    id: slot ? slot : 60000525,
    name: slot ? '副声骸' : '无常凶鹭',
    cost: [4, 3, 3, 1, 1][slot],
    sonata: { id: 8, name: '轻云出月', pieces: 5 },
  }));
  localCharacter({
    ...rover,
    id: 1102,
    name: '散华',
    chainUnlocked: 6,
    skillBreakList: allNodes,
    element: { id: 1, name: '冷凝' },
    echoes: { cost: 12, items },
  });
  const saved = { enemyLevel: 90, glacioResistance: 0.1, havocResistance: 0.3 };
  const cast = { type: 'execute', action: '无常凶鹭' };
  const steps = [{ type: 'input', input: 'resonanceSkill' }, { type: 'stateExpired', state: '冰棱' }, cast];
  const r = await tool.execute({ character: 1102, saved, steps });
  assert.ok(r.ok && r.build && r.damage);
  assert.deepEqual(r.build.passives, ['凝冰', '瀑雪']);
  assert.deepEqual(r.trace[1].damageIds, [1102020003]);
  assert.deepEqual(
    r.damage.hits.map(h => h.input.resistance),
    [0.1, 0.1, 0.3],
  );
  assert.equal(r.damage.hits[2].input.multiplier, 3.1056);
  assert.equal(r.state.resources.resonance.value, 31.85);
  assert.deepEqual(r.build.panel.excluded, ['sonata:8:5']);
  const held = await tool.execute({ character: 1102, saved, steps: [{ ...cast, holdHits: 2 }] });
  assert.deepEqual(
    held.damage?.hits.map(h => h.input.multiplier),
    [0.5572, 0.5572],
  );
  assert.equal(held.state.resources.resonance.value, 11.74);
  const missing = await tool.execute({ character: 1102, saved: { enemyLevel: 90, glacioResistance: 0.1 }, steps });
  assert.equal(missing.damage?.totalExpected, null);
  assert.equal(missing.damage?.unresolved[0].reason, 'missing_resistance');
  await assert.rejects(tool.execute({ character: 1102, saved: compareArgs.saved }));
});
