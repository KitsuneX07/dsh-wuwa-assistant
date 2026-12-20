import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBattle, createTeam, settleCharacterDamage, type Input } from '../../src/combat/index.ts';
import { battleTarget, templateCharacter } from '../../src/combat/builds/templates.ts';
import { prepareCombatant } from '../../src/combat/builds/combatant.ts';
import { combatTool } from '../../src/host/tools/combat.ts';
import { toolText } from '../../src/host/tools/common.ts';
import { saveSnapshot } from '../../src/host/snapshot.ts';
import type { Grant } from '../../src/host/grant.ts';
import { rates, hitEnergy } from '../../src/combat/characters/1_2/相里要/data.ts';
import { 诸方玄枢 } from '../../src/combat/weapons/臂铠/诸方玄枢/index.ts';
const id = 1305;
const input = (input: Input) => ({ type: 'input' as const, input });
const basic = input('basicAttack'),
  skill = input('resonanceSkill'),
  burst = input('liberation'),
  heavy = input('heavyAttack');
const execute = (action: string) => ({ type: 'execute' as const, action });
const ready = (group: string) => ({ type: 'cooldownReady' as const, group });
const expire = (state: string) => ({ type: 'stateExpired' as const, state });
const axis = [
  skill,
  heavy,
  burst,
  skill,
  basic,
  skill,
  basic,
  basic,
  basic,
  skill,
  ready('一相万殊'),
  skill,
  basic,
  skill,
];
const tool = combatTool(toolText('zh'));
test('公开工具 43311 模板、三次万方法则和换装', async () => {
  const result = await tool.execute({ character: id, steps: axis, compareEcho: { slot: 2, mainStat: '攻击' } });
  assert.ok(result.ok);
  assert.equal(result.build?.source, 'template');
  assert.equal(result.build?.weapon?.id, 21040016);
  assert.deepEqual(
    result.build?.slots?.map(s => [s.cost, ...s.mainStats.map(m => m.value)]),
    [
      [4, '44%', '150'],
      [3, '30%', '100'],
      [3, '30%', '100'],
      [1, '18%', '2280'],
      [1, '18%', '2280'],
    ],
  );
  assert.deepEqual(result.build?.setup.skillLevels, { 1: 10, 2: 10, 3: 10, 6: 10, 7: 10 });
  assert.deepEqual(result.build?.panel.leadBonuses, [
    { stat: '导电伤害加成', value: 12 },
    { stat: '共鸣解放伤害加成', value: 12 },
  ]);
  assert.ok(result.build?.slots?.every(s => s.sonata?.id === 3));
  assert.equal(result.state.resources.幻方.value, 0);
  assert.equal(result.state.resources.演算效能.value, 55);
  assert.equal(result.state.resources.超算效能.value, 0);
  assert.ok(!result.state.states.includes('洞见'));
  assert.equal(result.damage?.unresolved.length, 0);
  assert.equal(result.damage?.hits.filter(h => h.event.action === '万方法则').length, 15);
  assert.ok(result.comparison?.ok);
});
test('公开工具可指定演算效能和洞见起点，最后一枚幻方耗尽后退出洞见', async () => {
  const normal = await tool.execute({ character: id, resources: { 演算效能: 100 }, steps: [skill] });
  assert.equal(normal.trace[0].action, '应刃');
  const start = {
    character: id,
    passives: ['睿知', '潜心'],
    states: ['洞见'],
    cooldowns: ['一相万殊'],
    resources: { 超算效能: 5, 幻方: 1 },
  };
  const end = await tool.execute({ ...start, steps: [skill] });
  assert.equal(end.trace[0].action, '万方法则');
  assert.equal(end.state.resources.幻方.value, 0);
  assert.ok(!end.state.states.includes('洞见'));
  await assert.rejects(tool.execute({ ...start, states: [] }));
});

test('常态估测、替换、独立冷却及拒绝无副作用', () => {
  const b = createBattle({ character: id, sequence: 0, resources: { 演算效能: 60 }, stamina: 29 });
  assert.ok(b.run([skill]).ok);
  assert.equal(b.observe().inputs.resonanceSkill, '应刃');
  assert.equal(b.observe().resources.演算效能.confidence, 'estimated');
  const before = b.observe();
  assert.ok(!b.run([execute('基本推衍')]).ok);
  assert.deepEqual(b.observe(), before);
  assert.ok(b.run([skill]).ok);
  assert.equal(b.observe().resources.演算效能.value, 0);
  assert.equal(b.observe().resources.演算效能.confidence, 'confirmed');
  assert.equal(b.observe().inputs.basicAttack, '解裂重构');
  const airborne = b.observe();
  assert.ok(!b.run([basic]).ok);
  assert.deepEqual(b.observe(), airborne);
  assert.ok(b.run([input('land')]).ok);
  assert.equal(b.observe().inputs.basicAttack, '普攻第一段');
});
test('洞见回放按击数、来源和回能校核，强化重击替换为普攻', () => {
  const b = createBattle({ character: id });
  const r = b.run(axis);
  assert.ok(r.ok);
  const damage = settleCharacterDamage(id, r.events);
  for (const h of damage.hits) {
    if (h.event.type !== 'hit' || h.event.damageId === undefined) continue;
    const table = rates[h.event.node as keyof typeof rates] as Record<number, readonly number[]>;
    assert.equal(h.input.multiplier, table[h.event.damageId][9] / 10000);
  }
  assert.deepEqual(
    r.events[13].filter(e => e.type === 'hit').map(e => e.damageId),
    [1305053001, 1305053001, 1305053001, 1305053001, 1305053002],
  );
  assert.ok(
    Math.abs(
      r.events[13].reduce((n, e) => n + (e.type === 'resource' && e.kind === 'hit' ? (e.base ?? 0) : 0), 0) -
        (4 * hitEnergy[1305053001] + hitEnergy[1305053002]) / 100,
    ) < 1e-9,
  );
  const other = createBattle({ character: id, sequence: 0 });
  assert.ok(other.run([burst, heavy, heavy, heavy]).ok);
  assert.equal(other.observe().resources.超算效能.value, 5);
  assert.ok(other.run([skill]).ok);
  assert.equal(other.observe().resources.幻方.value, 2);
  assert.ok(other.run([expire('洞见')]).ok);
  assert.equal(other.observe().resources.幻方.value, 0);
  assert.equal(other.observe().inputs.resonanceSkill, '基本推衍');
});
test('武器精炼、延长三次，雷套独立到期及声骸命中', () => {
  for (let rank = 1; rank <= 5; rank++) assert.equal(诸方玄枢(rank).value, [0.48, 0.6, 0.72, 0.84, 0.96][rank - 1]);
  const b = createBattle({ character: id });
  const r = b.run(axis);
  assert.ok(r.ok);
  assert.deepEqual(
    r.events.flat().flatMap(e => (e.type === 'equipment' && e.source === '诸方玄枢' ? [e.seconds] : [])),
    [8, 13, 18, 23],
  );
  assert.ok(b.run([expire('彻空冥雷:1')]).ok);
  assert.equal(b.observe().equipment?.stacks.彻空冥雷, 1);
  assert.ok(!b.run([expire('彻空冥雷:1')]).ok);
  assert.ok(b.run([expire('诸方玄枢')]).ok);
  const echo = b.run([execute('梦魇·云闪之鳞')]);
  assert.ok(echo.ok);
  const hit = echo.events[0].find(e => e.type === 'echoHit');
  assert.equal(hit?.damageId, 28002001);
  assert.equal(hit?.attackMultiplier, 4.05);
  assert.ok(!hit?.modifiers.some(m => m.stat === 'liberationBonus'));
  assert.equal(hit?.modifiers.filter(m => m.source === '梦魇·云闪之鳞' && m.stat === 'electroBonus').length, 1);
});
test('吟霖交接、洞见切换保留、链式下一位普攻及冷却与次数', () => {
  const t = createTeam([{ character: 1302 }, { character: id }, { character: 1503 }]);
  assert.ok(t.swap(id, 'intro').ok);
  assert.ok(t.act(burst).ok);
  assert.ok(t.act(skill).ok);
  assert.ok(t.act(basic).ok);
  assert.ok(t.act(skill).ok);
  let hits = settleCharacterDamage(
    id,
    t.trace.filter(s => s.character === id).map(s => s.events),
  ).hits;
  assert.ok(
    hits
      .filter(h => h.event.type === 'hit' && h.event.damageType === 'liberation')
      .every(h => Math.abs((h.input.amplification ?? 0) - 0.45) < 1e-9),
  );
  assert.ok(
    hits
      .filter(h => h.event.type === 'hit' && h.event.damageType === 'resonanceSkill')
      .every(h => h.input.amplification === 0.2),
  );
  assert.ok(t.swap(1503, 'normal').ok);
  assert.ok(t.swap(id, 'normal').ok);
  assert.ok(t.observe(id).states.includes('洞见'));
  assert.equal(t.observe(id).resources.幻方.value, 2);
  assert.equal(t.observe(id).resources.超算效能.value, 2);
  assert.deepEqual(t.observe(id).received, []);
  assert.ok(t.swap(1503, 'intro').ok);
  const outroHits = () => t.trace.flatMap(s => s.events).filter(e => e.type === 'outroHit' && e.source === id);
  assert.equal(outroHits().length, 0);
  assert.ok(t.act(input('land')).ok);
  assert.ok(t.act(heavy).ok);
  assert.equal(outroHits().length, 0);
  assert.ok(t.act(basic).ok);
  assert.equal(outroHits().length, 1);
  assert.ok(t.act(basic).ok);
  assert.equal(outroHits().length, 1);
  assert.ok(t.ready(id, '链式').ok);
  assert.ok(t.act(basic).ok);
  assert.equal(outroHits().length, 2);
  assert.ok(t.swap(1302, 'normal').ok);
  assert.ok(t.act(basic).ok);
  assert.equal(outroHits().length, 2);
  assert.ok(t.swap(1503, 'normal').ok);
  assert.ok(t.ready(id, '链式').ok);
  assert.ok(t.act(basic).ok);
  assert.equal(outroHits().length, 3);
  assert.equal(t.observe(1503).coordinatedOutro, undefined);
  assert.ok(outroHits().every(e => e.type === 'outroHit' && e.attackMultiplier === 2.3763));
  hits = settleCharacterDamage(
    id,
    t.trace.filter(s => s.character === id).map(s => s.events),
  ).hits;
  assert.equal(hits.filter(h => h.event.type === 'outroHit').length, 3);
});
test('保存练度读取角色、武器精炼及技能等级', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-xy-'));
  const previous = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  t.after(() => {
    if (previous === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previous;
    rmSync(home, { recursive: true, force: true });
  });
  const role = { id: 'a/1', serverId: 'a', roleId: '1', roleName: '测试' };
  const grant: Grant = {
    token: 'fixture',
    deviceId: 'fixture',
    roles: [role],
    selected: role.id,
    account: { id: 'fixture' },
  };
  const savedTool = combatTool(toolText('zh'), {
    async readRecord() {
      return { kind: 'grant', payload: grant };
    },
    async modifyRecord() {
      throw new Error('unexpected write');
    },
    async deleteRecord() {
      throw new Error('unexpected delete');
    },
  });
  await assert.rejects(savedTool.execute({ character: id, saved: {} }), /缺少相里要/);
  const character = templateCharacter(id);
  assert.ok(character?.weapon);
  character.chainUnlocked = 5;
  character.weapon.resonanceLevel = 3;
  character.skills = character.skills.map(entry => ({ ...entry, level: 4 }));
  saveSnapshot(
    grant,
    role,
    {
      roster: [{ id, name: character.name, error: { code: 'not-loaded' } }],
      order: [id],
      characters: [character],
      failures: [],
    },
    1234,
  );
  const r = await savedTool.execute({ character: id, saved: { electroResistance: 0.2 }, steps: [burst] });
  assert.ok(r.ok);
  assert.equal(r.build?.source, 'saved');
  assert.equal(r.build?.weapon?.rank, 3);
  assert.equal(r.damage?.hits[0].skillLevel, 4);
  assert.equal(r.damage?.hits[0].event.damageId, 1305061011);
});

test('一相万殊派生切换保留，洞见到期后不可继续万方法则', () => {
  const t = createTeam([{ character: id }, { character: 1302 }, { character: 1503 }]);
  assert.ok(t.act(burst).ok);
  assert.ok(t.act(skill).ok);
  assert.equal(t.observe(id).resources.超算效能.value, 2);
  assert.ok(t.swap(1302, 'normal').ok);
  assert.ok(t.observe(id).states.includes('解裂重构'));
  assert.ok(t.swap(id, 'normal').ok);
  assert.equal(t.observe(id).resources.超算效能.value, 5);
  assert.equal(t.observe(id).inputs.resonanceSkill, '万方法则');
  assert.ok(t.expire(id, '洞见').ok);
  assert.equal(t.observe(id).resources.幻方.value, 0);
  assert.ok(!t.act(execute('万方法则')).ok);
});

test('链式逐击间隔、显式到期和普通切换无延奏', () => {
  const t = createTeam([{ character: id }, { character: 1302 }, { character: 1503 }]);
  assert.ok(t.swap(1302, 'intro').ok);
  const count = () => t.trace.flatMap(s => s.events).filter(e => e.type === 'outroHit' && e.source === id).length;
  assert.ok(t.act({ ...basic, hitOffsetsMs: [0] }).ok);
  assert.equal(count(), 1);
  assert.ok(t.act({ ...basic, hitOffsetsMs: [0], coordinatedGapMs: 1999 }).ok);
  assert.equal(count(), 1);
  assert.ok(t.act({ ...basic, hitOffsetsMs: [0, 0], coordinatedGapMs: 1 }).ok);
  assert.equal(count(), 2);
  assert.ok(t.expire(1302, '链式').ok);
  assert.ok(t.act(basic).ok);
  assert.equal(count(), 2);
  const normal = createTeam([{ character: id }, { character: 1302 }, { character: 1503 }]);
  assert.ok(normal.swap(1302, 'normal').ok);
  assert.ok(normal.act(basic).ok);
  assert.ok(!normal.trace.flatMap(s => s.events).some(e => e.type === 'outroHit' && e.source === id));
});

test('共鸣链逐档增加伤害和次数，六链幻方额外倍率', () => {
  const get = (sequence: number) => createBattle({ character: id, sequence }).run([burst, skill, basic, skill]);
  for (let sequence = 0; sequence <= 6; sequence++) {
    const r = get(sequence);
    assert.ok(r.ok);
    const events = r.events[3];
    const hits = events.filter(e => e.type === 'hit');
    assert.equal(hits.length, sequence === 0 ? 5 : 11);
    assert.equal(hits[4].damageId, sequence === 6 ? 1305053021 : 1305053002);
    assert.equal(hits[5]?.damageId, sequence === 6 ? 1305053201 : sequence > 0 ? 1305053101 : undefined);
    assert.equal(
      hits[0].modifiers.some(m => m.source === '邃古的遗墟'),
      sequence >= 3,
    );
    assert.equal(
      hits[0].modifiers.some(m => m.source === '前人的行迹'),
      sequence >= 2,
    );
    assert.equal(
      hits[0].modifiers.some(m => m.source === '再塑的躯骸'),
      sequence >= 4,
    );
  }
});

test('常态演算阈值分歧对照，武器条件与套装档位', () => {
  const low = createBattle({ character: id, sequence: 0, resources: { 演算效能: 58 } });
  const high = createBattle({ character: id, sequence: 0, resources: { 演算效能: 60 } });
  assert.ok(low.run([skill]).ok);
  assert.ok(high.run([skill]).ok);
  assert.equal(low.observe().inputs.resonanceSkill, '基本推衍');
  assert.equal(high.observe().inputs.resonanceSkill, '应刃');
  assert.equal(low.observe().resources.演算效能.confidence, 'estimated');
  const b = createBattle({ character: id });
  const early = b.run([skill]);
  assert.ok(early.ok);
  assert.ok(!early.events.flat().some(e => e.type === 'equipment' && e.source === '诸方玄枢'));
  assert.equal(b.observe().equipment?.stacks.彻空冥雷, 1);
  const r = b.run([heavy, burst, expire('诸方玄枢'), skill, basic, skill]);
  assert.ok(r.ok);
  const hit = r.events[5].find(e => e.type === 'hit');
  assert.ok(!hit?.modifiers.some(m => m.source === '诸方玄枢'));
  assert.equal(hit?.modifiers.find(m => m.source === '彻空冥雷')?.value, 0.3);
  const swap = templateCharacter(id);
  assert.ok(swap);
  swap.echoes.items[2].sonata = { id: 8, name: '轻云出月', pieces: 1 };
  const prepared = prepareCombatant(swap, battleTarget(id));
  assert.equal(prepared.equipment.sonata, undefined);
  assert.equal(prepared.setup.electroBonus, 0.82);
});
