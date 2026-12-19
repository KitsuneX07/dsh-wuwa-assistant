import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import {
  createBattle,
  createTeam,
  prepareTemplate,
  settleCharacterDamage,
  type BattleEvent,
  type Input,
} from '../../../index.ts';
import { 赫卡忒 } from '../../../echoes/赫卡忒/index.ts';
import { rates, hitEnergy } from './data.ts';

const character = 1204;
const input = (key: Input) => ({ type: 'input' as const, input: key });
const basics = Array.from({ length: 4 }, () => input('basicAttack'));
const ready = (group: string) => ({ type: 'cooldownReady' as const, group });
const expire = (state: string) => ({ type: 'stateExpired' as const, state });
const hitIds = (events: BattleEvent[]) => events.filter(e => e.type === 'hit').map(e => e.damageId);
const marcato = (events: BattleEvent[]) =>
  events.filter((e): e is Extract<BattleEvent, { type: 'hit' }> => e.type === 'hit' && e.damageId === 1204020010);

test('攻略 1:49–2:12 的两种顺序，满怒替换技能，封顶与清空保留估测记录', () => {
  const before = createBattle({ character, sequence: 0, passives: ['密接和应'] });
  const first = before.run([...basics, input('resonanceSkill')]);
  assert.ok(first.ok);
  assert.equal(first.state.resources.怒气值.value, 90);
  assert.equal(first.state.inputs.resonanceSkill, '激昂变奏');
  assert.equal(before.blocked('激昂变奏')?.type, 'cooldown');
  assert.ok(before.input('basicAttack').ok);
  assert.deepEqual(before.observe().resources.怒气值, { max: 100, value: 100, confidence: 'estimated' });
  const invalid = before.execute('激昂变奏');
  assert.ok(!invalid.ok);
  assert.deepEqual(invalid.reason, { type: 'replaced', by: '怒火赋格' });
  assert.equal(before.observe().resources.怒气值.value, 100);

  const enhanced = before.input('resonanceSkill');
  assert.ok(enhanced.ok);
  assert.equal(enhanced.action, '怒火赋格');
  assert.equal(enhanced.estimatedResource, '怒气值');
  assert.ok(enhanced.events.some(e => e.type === 'hit' && e.modifiers.some(m => m.source === '密接和应')));
  assert.deepEqual(before.observe().resources.怒气值, { max: 100, value: 0, confidence: 'confirmed' });
  assert.ok(before.record().estimates.some(e => e.state === '怒气额外回复' && e.amount === 12));

  const after = createBattle({ character, sequence: 0 });
  const second = after.run([input('resonanceSkill'), ...basics]);
  assert.ok(second.ok);
  assert.equal(second.state.inputs.resonanceSkill, '怒火赋格');
  assert.ok(second.events[4].some(e => e.type === 'resource' && e.resource === '怒气值' && e.overflow === 54));

  const expired = createBattle({ character, sequence: 0, passives: ['密接和应'], resources: { 怒气值: 60 } });
  const noBonus = expired.run([
    input('resonanceSkill'),
    expire('密接和应'),
    expire('怒气额外回复'),
    input('resonanceSkill'),
    input('basicAttack'),
  ]);
  assert.ok(noBonus.ok);
  assert.equal(noBonus.state.resources.怒气值.value, 5);
  assert.ok(!noBonus.events[3].some(e => e.type === 'hit' && e.modifiers.some(m => m.source === '密接和应')));
});

test('普通切入、变奏和空中切入各自选招，耐力和浮空拒绝无副作用', () => {
  const b = createBattle({ character, sequence: 0, active: false, stamina: 5 });
  const trace = b.run([input('swapIn'), input('basicAttack'), input('swapOut'), input('intro')]);
  assert.ok(trace.ok);
  assert.deepEqual(trace.events.map(hitIds), [
    [1204004001, 1204004002, 1204004003, 1204004004, 1204004005],
    [1204001001],
    [],
    [1204010001],
  ]);
  assert.equal(trace.state.resources.怒气值.value, 90);
  assert.ok(b.input('swapOut').ok);
  const air = b.run([{ type: 'execute', action: '空中切入' }, input('basicAttack')]);
  assert.ok(air.ok);
  assert.deepEqual(air.events.map(hitIds), [[1204005001], [1204005002]]);
  const before = b.observe();
  assert.equal(b.input('resonanceSkill').ok, false);
  assert.equal(b.input('basicAttack').ok, false);
  assert.deepEqual(b.observe(), before);
  assert.ok(b.input('land').ok);
  assert.ok(b.assumeDodgeSuccess().ok);
  const ground = b.run([
    input('basicAttack'),
    input('basicAttack'),
    { type: 'execute', action: '瞄准射击' },
    input('heavyAttack'),
  ]);
  assert.ok(ground.ok);
  assert.deepEqual(ground.events.map(hitIds), [[1204003002], [1204001001], [1204008023], [1204008024]]);
});

test('浮翼狂想按伤害类型触发，单批冷却、逐发叠层、上限和到期', () => {
  const b = createBattle({ character, sequence: 0, passives: ['节奏自由'] });
  const trace = b.run([
    input('heavyAttack'),
    input('liberation'),
    input('heavyAttack'),
    input('basicAttack'),
    ready('加强音'),
    input('basicAttack'),
  ]);
  assert.ok(trace.ok);
  assert.deepEqual(
    trace.events.map(e => marcato(e).length),
    [0, 0, 2, 0, 0, 1],
  );
  assert.ok(trace.events[1].some(e => e.type === 'resource' && e.nominal === 125 && e.amount === -2.4));
  const zero = createBattle({ character, sequence: 0 }).input('liberation');
  assert.ok(zero.ok && zero.events.some(e => e.type === 'resource' && e.nominal === 125 && e.amount === 0));
  const values = (events: BattleEvent[]) =>
    marcato(events).map(e => e.modifiers.find(m => m.source === '节奏自由')?.value ?? 0);
  assert.deepEqual(values(trace.events[2]), [0, 0.015]);
  assert.deepEqual(values(trace.events[5]), [0.03]);
  for (let i = 0; i < 26; i++) {
    assert.ok(b.assumeCooldownReady('加强音').ok);
    assert.ok(b.input('heavyAttack').ok);
  }
  assert.equal(b.observe().buffs.find(e => e.source === '节奏自由')?.value, 0.75);
  assert.ok(b.assumeStateExpired('浮翼狂想').ok);
  assert.ok(b.assumeCooldownReady('加强音').ok);
  const after = b.input('basicAttack');
  assert.ok(after.ok);
  assert.equal(marcato(after.events).length, 0);
  assert.ok(!b.observe().buffs.some(e => e.source === '节奏自由'));
});

test('一至六链的触发、顺序、独立回能与负分支', () => {
  for (const sequence of [0, 1, 2, 3, 4, 5, 6]) {
    const b = createBattle({ character, sequence, passives: ['节奏自由'], equipment: { echo: 赫卡忒(5) } });
    const trace = b.run([
      input('resonanceSkill'),
      ready('resonanceSkill'),
      input('liberation'),
      input('resonanceSkill'),
      { type: 'execute', action: '赫卡忒', holdHits: 0 },
      ready('赫卡忒'),
      { type: 'execute', action: '赫卡忒', holdHits: 0 },
    ]);
    assert.ok(trace.ok);
    assert.equal(marcato(trace.events[0]).length, sequence >= 5 ? 4 : 0);
    assert.equal(marcato(trace.events[3]).length, sequence >= 5 ? 6 : sequence >= 1 ? 2 : 0);
    assert.equal(
      trace.events[2].filter(e => e.type === 'state').find(e => e.state === '浮翼狂想')?.seconds,
      sequence >= 4 ? 17 : 10,
    );
    assert.equal(
      trace.state.buffs.some(e => e.source === '盛怒的无言歌'),
      sequence >= 6,
    );
    const castShots = marcato(trace.events[3]);
    assert.ok(castShots.every(e => e.modifiers.some(m => m.source === '预热的宣叙调') === sequence >= 3));
    if (sequence >= 5) {
      assert.deepEqual(
        hitIds(trace.events[3]),
        [1204020010, 1204020010, 1204006010, 1204020010, 1204020010, 1204020010, 1204020010],
      );
      const penalty = castShots.map(e => e.modifiers.find(m => m.source === '葬送的四重奏')?.value);
      assert.deepEqual(penalty, [undefined, undefined, -0.5, -0.5, -0.5, -0.5]);
    }
    assert.equal(
      trace.events[4].some(e => e.type === 'resource' && e.kind === 'fixed' && e.amount === 10),
      sequence >= 2,
    );
    assert.ok(!trace.events[6].some(e => e.type === 'resource'));
    if (sequence >= 2) {
      assert.ok(b.assumeCooldownReady('赫卡忒').ok);
      assert.ok(b.assumeCooldownReady('虚伪的赞美诗').ok);
      const echo = b.execute('赫卡忒');
      assert.ok(echo.ok);
      assert.ok(echo.events.some(e => e.type === 'resource' && e.kind === 'fixed' && e.amount === 10));
    }
  }
});

test('三人队协同攻击归莫特斐，重击按伤害类型，延奏与武器仅随变奏交接', () => {
  const build = prepareTemplate(character);
  assert.ok(build);
  const t = createTeam([
    { character, sequence: 6, passives: build.passives, equipment: build.equipment },
    { character: 1404, sequence: 0 },
    { character: 1503, sequence: 0 },
  ]);
  assert.ok(t.act(input('liberation')).ok);
  assert.ok(t.swap(1404, 'intro').ok);
  assert.ok(t.observe(1404).received.some(e => e.source === '怒意移调'));
  assert.ok(t.observe(1404).received.some(e => e.source === '停驻之烟'));
  assert.ok(t.act(input('resonanceSkill')).ok);
  const shots = () => t.trace.filter(e => e.character === character).flatMap(e => marcato(e.events));
  assert.equal(shots().length, 2);
  assert.ok(t.ready(character, '加强音').ok);
  assert.ok(t.act(input('land')).ok);
  assert.ok(t.act(input('liberation')).ok);
  const lance = t.act({ ...input('basicAttack'), coordinatedCrit: true });
  assert.ok(lance.ok);
  assert.deepEqual(
    shots()
      .slice(2)
      .map(e => e.offsetMs),
    [0, 0, 367, 367, 767, 767],
  );
  const hits = lance.events.filter(e => e.type === 'hit');
  assert.deepEqual(
    hits.map(h => h.modifiers.some(m => m.source === '高天共奏之曲')),
    [false, true, true, true, true, true, true, true],
  );
  assert.deepEqual(
    t.trace.flatMap(s => s.events).filter(e => e.type === 'hit' && e.action === '破阵之枪第一段'),
    hits,
  );
  assert.ok(shots().every(e => e.source === character));
  const after = t.act(input('basicAttack'));
  assert.ok(after.ok);
  const settled = t.trace.filter(e => e.character === 1404).at(-1)?.events ?? [];
  assert.ok(
    settled.some(e => e.type === 'hit' && e.modifiers.some(m => m.source === '高天共奏之曲' && m.value === 0.2)),
  );
  assert.ok(settled.some(e => e.type === 'hit' && e.modifiers.some(m => m.source === '怒意移调' && m.value === 0.38)));
  assert.ok(t.swap(1503, 'normal').ok);
  assert.ok(!t.observe(1404).received.some(e => e.source === '怒意移调'));
  assert.ok(!t.observe(1503).received.some(e => e.source === '停驻之烟'));
  assert.ok(t.expire(character, '浮翼狂想').ok);
  assert.ok(t.ready(character, '加强音').ok);
  assert.ok(t.act(input('basicAttack')).ok);
  assert.deepEqual(
    shots()
      .slice(8)
      .map(e => e.offsetMs),
    [133, 133, 500, 500, 933, 933],
  );
  assert.equal(
    settleCharacterDamage(
      character,
      t.trace.filter(e => e.character === character).map(e => e.events),
    ).unresolved.length,
    0,
  );
});

test('wuwa_combat 默认模板、各槽贡献、源数据、估测与湮灭抗性', async () => {
  const tool = combatTool(toolText('zh'));
  const initial = await tool.execute({ character });
  const build = initial.build;
  assert.ok(build);
  assert.equal(build.source, 'template');
  assert.equal(build.sequence, 6);
  assert.equal(initial.state.sequence, 6);
  assert.deepEqual(
    build.slots?.map(s => [s.cost, ...s.mainStats.map(stat => [stat.name, stat.value])]),
    [
      [4, ['暴击伤害', '44%'], ['攻击', '150']],
      [3, ['热熔伤害加成', '30%'], ['攻击', '100']],
      [3, ['热熔伤害加成', '30%'], ['攻击', '100']],
      [1, ['攻击', '18%'], ['生命', '2280']],
      [1, ['攻击', '18%'], ['生命', '2280']],
    ],
  );
  assert.deepEqual(
    ['攻击', '暴击', '暴击伤害', '热熔伤害加成', '共鸣解放伤害加成', '共鸣效率'].map(stat => build.panel.stats[stat]),
    [1732, 69.8, 275, 72, 17.2, 122.8],
  );
  assert.deepEqual(build.panel.excluded, []);
  assert.ok(initial.catalog?.some(e => e.action === '普攻第四段' && e.amount === 60 && e.state === '怒气额外回复'));
  const result = await tool.execute({
    character,
    active: false,
    steps: [
      input('intro'),
      input('resonanceSkill'),
      input('resonanceSkill'),
      input('liberation'),
      input('heavyAttack'),
      { type: 'execute', action: '赫卡忒', holdHits: 2 },
    ],
  });
  assert.ok(result.ok);
  assert.equal(result.trace[2].estimatedResource, '怒气值');
  assert.ok(result.estimates.length >= 2);
  const damage = result.damage;
  assert.ok(damage);
  assert.equal(damage.unresolved.length, 0);
  assert.equal(damage.hits.length, 17);
  assert.equal(damage.hits.filter(h => h.event.damageId === 1204020010).length, 10);
  assert.ok(result.state.buffs.some(b => b.source === '盛怒的无言歌' && b.value === 0.2));
  assert.ok((damage.totalExpected ?? 0) > 0);
  for (const { event, input: stats, skillLevel } of damage.hits) {
    const bonusSources = event.modifiers.filter(m => ['高天共奏之曲', '赫卡忒'].includes(m.source));
    assert.equal(bonusSources.length, event.damageId === 1204020010 ? 2 : 0);
    if (event.type === 'hit' && event.damageId !== undefined) {
      const node = rates[event.node as keyof typeof rates] as Record<number, readonly number[]>;
      assert.equal(stats.multiplier, node[event.damageId][9] / 10000);
      assert.ok(Object.hasOwn(hitEnergy, event.damageId));
      assert.equal(skillLevel, 10);
    } else if (event.type === 'echoHit') {
      assert.equal(event.element, 'havoc');
      assert.equal(stats.multiplier, 0.4559);
      assert.equal(skillLevel, 5);
    }
  }
  const custom = await tool.execute({
    character,
    enemy: { fusionResistance: 0.25, havocResistance: 0.4 },
    steps: [input('basicAttack'), { type: 'execute', action: '赫卡忒' }],
  });
  assert.deepEqual(
    custom.damage?.hits.map(h => h.input.resistance),
    [0.25, 0.4, 0.4, 0.4],
  );
  await assert.rejects(tool.execute({ character, enemy: { electroResistance: 0.25 } }));
  const refused = await tool.execute({
    character,
    steps: [...basics, input('resonanceSkill'), { type: 'execute', action: '怒火赋格' }],
  });
  assert.equal(refused.ok, false);
  assert.equal(refused.failure?.estimatedResource, '怒气值');
});

test('计时重击按 350 毫秒分批，首击跨段继承余量，初始未知冷却须显式解除', () => {
  const t = createTeam([
    { character: 1404, states: ['破阵状态'] },
    { character, states: ['浮翼狂想'], cooldowns: ['加强音'] },
    { character: 1503 },
  ]);
  const times = () => marcato(t.trace.flatMap(s => s.events)).map(e => e.offsetMs);
  const attack = { ...input('basicAttack'), hitOffsetsMs: [0, 0, 349, 350, 699, 700, 700, 800] };
  assert.ok(t.act(attack).ok);
  assert.deepEqual(times(), []);
  assert.ok(t.ready(character, '加强音').ok);
  const before = t.trace;
  const state = t.observe(1404);
  for (const hitOffsetsMs of [[0], [0, 1, 2, 3, 4, 5, 6, 5], [-1, 0, 1, 2, 3, 4, 5, 6], [0, 0, 0, 0, 0, 0, 0, 1.5]]) {
    assert.deepEqual(t.act({ ...attack, hitOffsetsMs }), { ok: false, reason: { type: 'invalid_hit_timing' } });
    assert.deepEqual(t.trace, before);
    assert.deepEqual(t.observe(1404), state);
  }
  assert.ok(t.act(attack).ok);
  assert.deepEqual(times(), [0, 0, 350, 350, 700, 700]);
  assert.ok(t.act({ ...attack, coordinatedGapMs: 249, hitOffsetsMs: [0, 1, 1, 1, 1, 1, 1, 1] }).ok);
  assert.deepEqual(times().slice(6), [1, 1]);
  assert.ok(t.ready(character, '加强音').ok);
  assert.ok(t.act({ ...attack, hitOffsetsMs: Array(8).fill(0) }).ok);
  assert.deepEqual(times().slice(8), [0, 0]);
  assert.ok(t.expire(character, '浮翼狂想').ok);
  assert.ok(t.act(attack).ok);
  assert.equal(times().length, 10);
});

test('单人逐击时点可覆盖，五链只在技能首次命中追加，常规协同间隔独立', async () => {
  const tool = combatTool(toolText('zh'));
  const result = await tool.execute({
    character,
    states: ['浮翼狂想'],
    steps: [
      { ...input('resonanceSkill'), hitOffsetsMs: [350] },
      input('basicAttack'),
      { type: 'execute', action: '普攻第二段', hitOffsetsMs: [349, 350] },
    ],
  });
  assert.ok(result.ok);
  assert.deepEqual(
    marcato(result.trace[0].hits ?? []).map(e => e.offsetMs),
    [0, 0, 350, 350, 350, 350],
  );
  assert.deepEqual(
    marcato(result.trace[2].hits ?? []).map(e => e.offsetMs),
    [350],
  );
  assert.deepEqual(
    result.assumptions.map(a => a.type),
    ['hitTiming', 'hitTiming'],
  );
  assert.ok(result.state.cooldowns.includes('resonanceSkill'));
  assert.equal(result.damage?.unresolved.length, 0);
});
