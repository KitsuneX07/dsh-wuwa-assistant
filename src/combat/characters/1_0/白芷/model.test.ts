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

const character = 1103;
const input = (input: Input) => ({ type: 'input' as const, input });
const action = (action: string) => ({ type: 'execute' as const, action });
const tick = (state: string) => ({ type: 'periodicTick' as const, state });
const pickup = { type: 'pickup' as const, state: '天籁' };
const basic = input('basicAttack');
const skill = input('resonanceSkill');
const liberation = input('liberation');
const ids = (events: BattleEvent[]) => events.flatMap(e => (e.type === 'hit' ? [e.damageId] : []));
const healing = (events: BattleEvent[]) => events.filter(e => e.type === 'healing');
const fixed = (events: BattleEvent[]) => events.filter(e => e.type === 'resource' && e.kind === 'fixed');
const template = prepareTemplate(character);
assert.ok(template);
const { maxHp, baseHp } = template.setup;
assert.ok(maxHp !== undefined && baseHp !== undefined);

test('实战四段普攻各回一点念意，三段七击，开局召唤和普通切入不回念意', () => {
  const b = createBattle({ character, sequence: 0 });
  const r = b.run([basic, basic, basic, basic, basic, basic]);
  assert.ok(r.ok);
  assert.deepEqual(r.events.map(ids), [
    [],
    [1103100101],
    [1103100201],
    Array(7).fill(1103100301),
    [1103100401],
    [1103100101],
  ]);
  assert.equal(r.state.resources.念意.value, 4);
  assert.equal(r.events[3].filter(e => e.type === 'resource' && e.resource === '念意').length, 1);
  const overflow = r.events[5].find(e => e.type === 'resource' && e.resource === '念意');
  assert.ok(overflow?.type === 'resource');
  assert.equal(overflow.overflow, 1);
  assert.equal(b.observe().resources.resonance.value, 5.9);

  const entry = createBattle({ character, sequence: 0, active: false });
  const swapped = entry.run([input('swapIn'), basic]);
  assert.ok(swapped.ok);
  assert.deepEqual(swapped.events.map(ids), [[11030100503], [1103100101]]);
  assert.equal(swapped.state.resources.念意.value, 1);

  const summon = createBattle({ character, sequence: 0, resources: { 念意: 2 } });
  const first = summon.run([skill]);
  assert.ok(first.ok);
  assert.deepEqual(first.state.cooldowns, []);
  assert.equal(first.state.resources.念意.value, 2);
  assert.equal(first.state.inputs.resonanceSkill, '应急预案');
  assert.ok(summon.run([skill]).ok);
});

test('闪避反击和空中攻击估测可查询，封顶及清空恢复确定值，失败动作无副作用', () => {
  const b = createBattle({ character, sequence: 0, states: ['忧昙'], stamina: 30 });
  const r = b.run([{ type: 'dodgeSuccess' }, basic, input('jump'), basic]);
  assert.ok(r.ok);
  assert.deepEqual(r.events.map(ids), [[], [1103100501], [], [1103120001]]);
  assert.equal(r.state.resources.念意.confidence, 'estimated');
  assert.equal(r.state.estimatedInputs.resonanceSkill, '念意');
  assert.equal(r.estimates.length, 2);
  assert.equal(r.state.stamina, 0);
  const before = b.observe();
  assert.equal(b.run([{ type: 'execute', action: '重击', holdHits: 2 }]).ok, false);
  assert.deepEqual(b.observe(), before);
  assert.ok(b.run([skill]).ok);
  assert.equal(b.observe().resources.念意.confidence, 'confirmed');
  assert.equal(b.record().estimates.length, 2);
  const capped = createBattle({ character, sequence: 0, states: ['忧昙'] });
  assert.ok(capped.run([{ type: 'dodgeSuccess' }, basic, basic, basic, basic, basic]).ok);
  assert.equal(capped.observe().resources.念意.confidence, 'confirmed');
  assert.equal(capped.observe().resources.念意.value, 4);
  const uncertain = createBattle({ character, sequence: 1, states: ['忧昙'] });
  const spent = uncertain.run([{ type: 'dodgeSuccess' }, basic, skill]);
  assert.ok(spent.ok);
  const credit = spent.events[2].find(e => e.type === 'resource' && e.kind === 'fixed');
  assert.ok(credit?.type === 'resource');
  assert.equal(credit.confidence, 'estimated');
  assert.equal(spent.state.resources.resonance.confidence, 'estimated');
  assert.equal(spent.state.resources.念意.confidence, 'confirmed');
  assert.ok(uncertain.run([liberation]).ok);
  assert.equal(uncertain.observe().resources.resonance.confidence, 'confirmed');
});

test('战技念意结算、一链固定回复、二链满念意条件与逐跳治疗刷新', () => {
  for (const [sequence, gauge, expectedFixed, boosted] of [
    [0, 4, 0, false],
    [1, 4, 10, false],
    [2, 3, 7.5, false],
    [2, 4, 10, true],
  ] as const) {
    const b = createBattle({
      character,
      sequence,
      states: ['忧昙'],
      resources: { 念意: gauge },
      healingStats: template.healingStats,
    });
    const r = b.run([skill]);
    assert.ok(r.ok);
    assert.equal(r.state.resources.念意.value, 0);
    assert.equal(r.state.resources.resonance.value, 7 + expectedFixed);
    assert.equal(fixed(r.events[0]).length, expectedFixed ? 1 : 0);
    assert.equal(
      r.state.buffs.some(b => b.source === '沉默的冰原'),
      boosted,
    );
    const h = healing(r.events[0])[0];
    assert.equal(h.amount, (1144 + maxHp * 0.0576) * (1 + template.healingStats.healingBonus + (boosted ? 0.15 : 0)));
    assert.equal(r.state.periodicHealing?.[0].remaining, gauge);
    const ticks = b.run(Array.from({ length: gauge }, () => tick('念意治疗')));
    assert.ok(ticks.ok);
    assert.equal(ticks.events.flatMap(healing).length, gauge);
    assert.equal(b.run([tick('念意治疗')]).ok, false);
  }
  const refresher = createBattle({ character, sequence: 0, states: ['忧昙'], resources: { 念意: 4 } });
  assert.ok(refresher.run([skill, tick('念意治疗'), basic, input('heavyAttack')]).ok);
  assert.equal(refresher.observe().periodicHealing?.[0].remaining, 1);
  const empty = createBattle({ character, sequence: 6, states: ['忧昙'] });
  assert.ok(empty.run([skill]).ok);
  assert.equal(empty.observe().periodicHealing, undefined);
  assert.equal(empty.observe().buffs.length, 0);
});

test('持续重击只在施放时清空念意，逐击回复共鸣并触发固有技能', () => {
  const b = createBattle({
    character,
    sequence: 0,
    passives: ['激策回馈'],
    states: ['忧昙'],
    stamina: 37.5,
    resources: { 念意: 4 },
    healingStats: template.healingStats,
  });
  const failed = b.run([{ type: 'execute', action: '重击', holdHits: 4 }]);
  assert.ok(!failed.ok);
  assert.equal(b.observe().resources.念意.value, 4);
  assert.equal(b.observe().stamina, 37.5);
  const r = b.run([{ type: 'execute', action: '重击', holdHits: 3 }]);
  assert.ok(r.ok);
  assert.deepEqual(ids(r.events[0]), Array(3).fill(1103110001));
  assert.equal(r.state.stamina, 0);
  assert.equal(r.state.resources.resonance.value, 11.8);
  assert.equal(r.state.resources.念意.value, 0);
  assert.equal(fixed(r.events[0]).length, 1);
  assert.equal(healing(r.events[0]).length, 3);
  assert.equal(r.state.periodicHealing?.[0].remaining, 4);
  const disabled = createBattle({ character, sequence: 0, states: ['忧昙'] });
  const n = disabled.run([input('heavyAttack')]);
  assert.ok(n.ok);
  assert.equal(healing(n.events[0]).length, 0);
  assert.equal(n.state.periodicHealing, undefined);
});

test('三链变奏提高生命上限，四链后台频隙回响六次，额外生命倍率及治疗倍率', () => {
  for (const sequence of [0, 3, 4]) {
    const b = createBattle({ character, sequence, active: false, healingStats: template.healingStats });
    const intro = b.run([input('intro')]);
    assert.ok(intro.ok);
    const hp: number = maxHp + (sequence >= 3 ? baseHp * 0.12 : 0);
    assert.equal(healing(intro.events[0])[0].amount, (150 + hp * 0.0075) * 1.48);
    const r = b.run([
      liberation,
      input('swapOut'),
      ...Array.from({ length: sequence >= 4 ? 6 : 4 }, () => tick('频隙回响')),
    ]);
    assert.ok(r.ok);
    assert.equal(ids(r.events[0]).length, 0);
    assert.equal(r.events.slice(2).flatMap(ids).length, sequence >= 4 ? 6 : 4);
    const damage = settleCharacterDamage(character, r.events, template.setup);
    assert.deepEqual(damage.unresolved, []);
    assert.equal(damage.hits[0].input.attribute, hp);
    assert.equal(damage.hits[0].input.multiplier, 0.0407 + (sequence >= 4 ? 0.012 : 0));
    const heal = healing(r.events[2])[0];
    assert.ok(heal.amount !== undefined);
    assert.ok(Math.abs(heal.amount - (694 + hp * 0.0282) * 1.48 * (sequence >= 4 ? 1.2 : 1)) < 1e-9);
    assert.equal(b.run([tick('频隙回响')]).ok, false);
    assert.ok(b.assumeStateExpired('频隙回响').ok);
  }
});

test('天籁拾取归实际拾取者，六链冷凝加成全队，延奏逐跳分别授予前台角色', () => {
  const hp = { current: 1000, max: 20000 };
  const t = createTeam([
    { character, hp, states: ['忧昙'] },
    { character: 1102, hp },
    { character: 1604, hp },
  ]);
  assert.ok(t.act(skill).ok);
  assert.ok((t.observe(1102).hp?.current ?? 0) > hp.current);
  assert.ok((t.observe(1604).hp?.current ?? 0) > hp.current);
  assert.ok(t.observe(character).states.includes('天籁'));
  assert.ok(t.swap(1102, 'intro').ok);
  assert.ok(t.act(pickup).ok);
  assert.equal(t.act(pickup).ok, false);
  assert.ok(t.observe(1102).received.some(b => b.source === '天籁'));
  assert.ok(t.observe(character).buffs.some(b => b.source === '闻道者的觉悟'));
  assert.ok(!t.observe(1604).received.some(b => b.source === '天籁'));
  assert.ok(!t.observe(1102).received.some(b => b.source === '命源输送'));
  const cold = t.act(basic);
  assert.ok(cold.ok);
  const coldHit = cold.events.find(event => event.type === 'hit');
  assert.ok(coldHit?.type === 'hit');
  assert.ok(coldHit.modifiers.some(m => m.source === '天籁' && m.value === 0.15));
  assert.ok(coldHit.modifiers.some(m => m.source === '闻道者的觉悟' && m.value === 0.12));
  assert.ok(t.tick(character, '命源输送治疗').ok);
  assert.ok(t.observe(1102).received.some(b => b.source === '命源输送'));
  assert.ok(t.swap(1604, 'normal').ok);
  assert.ok(!t.observe(1604).received.some(b => b.source === '命源输送'));
  assert.ok(t.tick(character, '命源输送治疗').ok);
  assert.ok(t.observe(1604).received.some(b => b.source === '命源输送'));
  assert.ok(t.observe(1102).received.some(b => b.source === '命源输送'));
  assert.ok(t.expire(1102, '命源输送').ok);
  assert.ok(!t.observe(1102).received.some(b => b.source === '命源输送'));
  assert.ok(t.observe(1604).received.some(b => b.source === '命源输送'));
  assert.ok(t.act({ type: 'allyDefeated', character: 1102 }).ok);
  assert.equal(t.observe(1102).hp?.current, hp.max);
  assert.equal(t.act({ type: 'allyDefeated', character: 1102 }).ok, false);
  assert.ok(t.ready(character, '被回应的祈愿').ok);
  assert.equal(t.act({ type: 'allyDefeated', character }).ok, false);
  assert.ok(t.act({ type: 'allyDefeated', character: 1604 }).ok);
  assert.equal(t.observe(1604).hp?.current, hp.max);

  const low = createTeam([
    { character, sequence: 4, passives: ['泛音区间'], states: ['忧昙'] },
    { character: 1102 },
    { character: 1604 },
  ]);
  assert.ok(low.act(skill).ok);
  assert.ok(low.act(pickup).ok);
  assert.ok(!low.observe(character).buffs.some(b => b.stat === 'glacioBonus'));
  assert.equal(low.act({ type: 'allyDefeated', character: 1102 }).ok, false);
});

test('wuwa_combat 默认六链模板，词条、装备和两种属性逐击结算', async () => {
  const tool = combatTool(toolText('zh'));
  const initial = await tool.execute({ character });
  assert.equal(initial.build?.source, 'template');
  assert.equal(initial.state.sequence, 6);
  assert.deepEqual(initial.build?.weapon, { id: 21050024, level: 90, breach: 6, rank: 1 });
  assert.deepEqual(initial.build?.passives, ['泛音区间', '激策回馈']);
  assert.deepEqual(
    initial.build?.slots?.map(e => [e.cost, ...e.mainStats.map(s => s.value), ...e.subStats.map(s => s.value)]),
    [
      [4, '26%', '150', '8.1%', '16.2%'],
      [3, '30%', '100', '8.1%', '16.2%', '8.6%'],
      [3, '30%', '100', '8.1%', '16.2%', '8.6%'],
      [1, '18%', '2280', '8.1%', '16.2%', '8.6%'],
      [1, '18%', '2280', '8.1%', '16.2%', '8.6%'],
    ],
  );
  assert.deepEqual(initial.build?.panel.leadBonuses, []);
  assert.deepEqual(
    initial.catalog?.map(e => e.action),
    ['空中攻击', '闪避反击'],
  );
  assert.deepEqual(
    { ...initial.build?.panel.stats },
    {
      攻击: 1191,
      生命: 18909,
      防御: 1002,
      谐度破坏增幅: 0,
      偏谐值累积效率: 100,
      治疗效果加成: 48,
      暴击: 45.5,
      暴击伤害: 231,
      共鸣效率: 151.8,
      冷凝伤害加成: 60,
      普攻伤害加成: 17.2,
    },
  );
  const replay = await tool.execute({
    character,
    enemy: { glacioResistance: 0.2, spectroResistance: 0.3 },
    steps: [
      basic,
      basic,
      basic,
      basic,
      basic,
      skill,
      pickup,
      liberation,
      tick('频隙回响'),
      tick('念意治疗'),
      action('无归的谬误'),
    ],
  });
  assert.ok(replay.ok && replay.damage);
  assert.deepEqual(replay.damage.unresolved, []);
  assert.equal(replay.trace.find(t => t.type === 'pickup')?.action, '天籁');
  assert.equal(replay.trace.find(t => t.action === '应急预案')?.change?.after.value, 0);
  const skillHit = replay.damage.hits.find(h => h.event.action === '应急预案');
  assert.ok(skillHit);
  assert.equal(skillHit.input.attribute, 18909);
  assert.equal(skillHit.input.resistance, 0.2);
  assert.equal(skillHit.input.multiplier, 0.1594);
  assert.equal(skillHit.input.bonus, 0.75);
  const echo = replay.damage.hits.at(-1);
  assert.ok(echo);
  assert.equal(echo.input.attribute, 18909);
  assert.equal(echo.input.resistance, 0.3);
  assert.equal(echo.input.bonus, 0);
  assert.equal(replay.state.buffs.filter(b => b.source === '无归的谬误').length, 2);
  assert.ok((replay.damage.totalExpected ?? 0) > 0);
});
