import { characterTool } from '../src/host/tools/characters.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { combatTool } from '../src/host/tools/combat.ts';
import { toolText } from '../src/host/tools/common.ts';
import { envelope } from '../src/host/development/format.ts';
import { writeState, importData, type DevelopmentState } from '../src/host/development/store.ts';
import { createBattle, settleHavocRoverDamage } from '../src/combat/index.ts';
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
    passives: ['变格', '拢音'],
    resources: { 暗流: 100 },
  }).run(steps);
  const expected = settleHavocRoverDamage(manual.events, {
    level: 90,
    attack: 1118,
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
  assert.equal(equipped.build.setup.havocBonus, 0.42);
  assert.equal(equipped.build.setup.typeBonus?.basic, 0.12);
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
