import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanhua } from '../characters/1_0/散华/index.ts';
import { mortefi } from '../characters/1_0/莫特斐/index.ts';
import { verina } from '../characters/1_0/维里奈/index.ts';
import { startBattle } from './battle.ts';
import { EMBER, FRAZZLE, targetConditionMet, type CharacterModel } from './model.ts';
import { settleDamage } from './settlement.ts';
import { readLedger, startTeam } from './team.ts';

const panel = {
  attack: 100,
  level: 90,
  critRate: 0,
  critDamage: 1.5,
  skillLevels: {},
  enemy: { id: 'enemy', level: 90, spectroResistance: 0.1 },
};
const converter: CharacterModel = {
  ...sanhua,
  transfer: undefined,
  resources: { ...sanhua.resources, gauge: 100 },
  frazzleConversion: { resource: 'gauge', perStack: 5 },
  resourceMax: (name, _, states) => (name === 'gauge' && states.has('form') ? 150 : undefined),
  validInitialState: () => true,
  onCast(action) {
    if (action.input === 'liberation')
      return { resourceMax: { resource: 'gauge', max: 150 }, gains: [{ resource: 'gauge', amount: 50 }] };
    if (action.input === 'jump') return { resourceMax: { resource: 'gauge', max: 100 } };
    if (action.input === 'dodge') return { ember: { stacks: 1 } };
    if (action.input === 'resonanceSkill') return { frazzle: { stacks: 10 } };
    return {};
  },
  onFinish(action) {
    if (action.handover)
      return {
        ember: { clear: true },
        buffs: [
          {
            source: 'ally',
            scope: 'allies',
            stat: 'spectroAmplification',
            value: 0.2,
            targetState: EMBER,
            seconds: 20,
          },
        ],
      };
    return {};
  },
  adjustAction(action, state) {
    if (action.handover)
      return {
        ...action,
        countsAsFrazzle: true,
        outro: { node: 8, count: 1, attackMultiplier: 1.5 * (1 + state.emberStacks * 0.1) },
      };
    return action;
  },
};
const applier: CharacterModel = {
  ...mortefi,
  onCast: action =>
    action.input === 'dodge'
      ? { targetModifiers: [{ source: 'amp', stat: 'frazzleAmplification', value: 1, seconds: 30 }] }
      : {},
  onHit: (action, _, index) =>
    action.input === 'basicAttack' && !index
      ? { frazzle: { stacks: 2, preventDecay: { source: 'protect', seconds: 9 } } }
      : {},
};
const lookup = (id: number) => ({
  model: id === converter.id ? converter : id === applier.id ? applier : verina,
  element: 'spectro' as const,
});
const equipment = {
  sonata: {
    id: 1,
    version: '1',
    dataVersion: '1',
    pieces: 5,
    source: 'set',
    effects: [
      { trigger: ['applyEmber'], key: 'crit', stat: 'critRate', value: 0.2, seconds: 15 },
      {
        onDamage: true,
        key: 'bonus',
        minFrazzleStacks: 10,
        includeEmbers: true,
        stat: 'spectroBonus',
        value: 0.15,
        seconds: 15,
      },
      { onDamage: true, key: 'excluded', targetState: FRAZZLE, stat: 'damageBonus', value: 1, seconds: 15 },
    ],
  },
} as const;
const basic = { type: 'input', input: 'basicAttack' } as const;

test('初始余烬只建立目标层数，首次攻击检查阈值，延奏按原层数结算后清空', () => {
  for (const emberStacks of [0, 9, 10, 60]) {
    const b = startBattle(converter, { character: converter.id, emberStacks, equipment });
    const initial = b.observe();
    assert.equal(initial.ember?.stacks ?? 0, emberStacks);
    assert.equal(initial.debuffs.includes(EMBER), emberStacks > 0);
    assert.equal(initial.resources.gauge.value, 0);
    assert.deepEqual(initial.equipment?.stacks, {});
    assert.equal(b.record().initial.emberStacks, emberStacks);
    const result = b.execute('凛絜');
    assert.ok(result.ok);
    assert.equal(result.events.find(e => e.type === 'outroHit')?.attackMultiplier, 1.5 * (1 + emberStacks * 0.1));
    assert.equal(
      result.events.some(e => e.type === 'frazzleDamage'),
      false,
    );
    assert.equal(b.observe().equipment?.stacks.bonus, emberStacks >= 10 ? 1 : undefined);
    assert.equal(b.observe().equipment?.stacks.crit, undefined);
    assert.equal(b.observe().ember, undefined);
  }
});

test('初始余烬由一名队员声明，零层也不可重复，拒绝越界和非整数', () => {
  for (const emberStacks of [-1, 61, 0.5, Number.NaN, Infinity]) {
    assert.throws(() => startBattle(converter, { character: converter.id, emberStacks }), /invalid_ember_stacks/);
  }
  const members = [{ character: applier.id }, { character: converter.id, emberStacks: 10 }, { character: verina.id }];
  const team = startTeam(members, lookup);
  assert.deepEqual(team.trace, []);
  assert.deepEqual(team.observe(applier.id).ember, { source: converter.id, stacks: 10 });
  assert.ok(team.expire(verina.id, EMBER).ok);
  assert.equal(team.observe(converter.id).ember?.stacks, 9);
  for (const emberStacks of [0, 1]) {
    assert.throws(
      () => startTeam([{ character: applier.id, emberStacks }, ...members.slice(1)], lookup),
      /invalid_ember_stacks/,
    );
  }
});

test('光噪直伤保留原类别，目标加深与直伤专属加深相加，瞬结仅用目标加深', () => {
  const dual: CharacterModel = {
    ...converter,
    actions: converter.actions.map(a => (a.input === 'resonanceSkill' ? { ...a, countsAsFrazzle: true } : a)),
    onCast(action, state) {
      if (action.input === 'dodge')
        return {
          buffs: [{ source: 'direct', stat: 'frazzleAmplification', value: 0.5, scope: 'self', seconds: 20 }],
          targetModifiers: [{ source: 'amp', stat: 'frazzleAmplification', value: 1, seconds: 30 }],
        };
      return converter.onCast?.(action, state) ?? {};
    },
    onFinish(action, state) {
      if (action.input === 'resonanceSkill')
        return {
          hits: [{ source: 'follow', node: 7, damageType: 'heavy', countsAsFrazzle: true, attackMultiplier: 1 }],
        };
      return converter.onFinish?.(action, state) ?? {};
    },
  };
  const b = startBattle(dual, { character: dual.id });
  const r = b.run([
    { type: 'input', input: 'dodge' },
    basic,
    { type: 'input', input: 'resonanceSkill' },
    { type: 'execute', action: '凛絜' },
  ]);
  assert.ok(r.ok);
  const rates: Record<number, Record<number, number[]>> = {};
  for (const e of r.events.flat()) {
    if (e.type !== 'hit' || !e.damageId) continue;
    rates[e.node] ??= {};
    rates[e.node][e.damageId] = [10000];
  }
  const damage = settleDamage(
    dual.id,
    rates,
    r.events,
    { ...panel, skillLevels: { 1: 1, 2: 1 }, typeBonus: { heavy: 0.25, resonanceSkill: 0.35 } },
    'spectro',
  );
  assert.deepEqual(damage.unresolved, []);
  assert.equal(damage.hits[0].input.amplification, undefined);
  assert.equal(
    damage.hits.find(h => h.event.type === 'hit' && h.event.damageType === 'resonanceSkill')?.input.bonus,
    0.35,
  );
  assert.equal(damage.hits.find(h => h.event.action === 'follow')?.input.bonus, 0.25);
  assert.equal(damage.hits.at(-1)?.event.type, 'outroHit');
  for (const h of damage.hits) {
    if (h.event.type === 'echoHit' || !h.event.countsAsFrazzle) continue;
    assert.equal(h.input.amplification, 1.5);
  }
  assert.ok(Math.abs(damage.additional[0].expected - (((208 * 10 + 896 * 55) * 2 * 190) / 379) * 0.9) < 1e-8);
});

test('队友施加光噪后一次瞬结递减总和，使用后台转化者等级，保留触发者与溢出记录', () => {
  const team = startTeam(
    [
      { character: applier.id, level: 80 },
      { character: converter.id, level: 90, equipment, resources: { gauge: 95 } },
      { character: verina.id },
    ],
    lookup,
  );
  assert.ok(team.act({ type: 'input', input: 'dodge' }).ok);
  assert.ok(team.act(basic).ok);
  const owner = team.trace.find(s => s.events.some(e => e.type === 'frazzleDamage'));
  assert.equal(owner?.character, converter.id);
  assert.ok(owner);
  const instant = owner.events.find(e => e.type === 'frazzleDamage');
  assert.ok(instant?.immediate);
  assert.equal(instant.origin, applier.id);
  assert.equal(instant.level, 90);
  assert.equal(instant.nextIntervalSeconds, undefined);
  const result = settleDamage(converter.id, {}, [owner.events], panel, 'spectro');
  assert.equal(result.additional.length, 1);
  assert.ok(Math.abs((result.totalExpected ?? 0) - (((2000 + 1104) * 2 * 190) / 379) * 0.9) < 1e-8);
  const credit = readLedger(team.trace).find(e => e.resource === 'gauge');
  assert.equal(credit?.character, converter.id);
  assert.equal(credit?.origin, applier.id);
  assert.equal(credit?.amount, 10);
  assert.equal(credit?.overflow, 5);
  const state = team.observe(converter.id);
  assert.equal(state.equipment?.stacks.crit, 1);
  assert.equal(state.ember?.stacks, 2);
  assert.equal(state.frazzle, undefined);
  assert.equal(targetConditionMet('异常效应', new Set(state.debuffs)), false);
  assert.equal(team.act({ type: 'periodicTick', state: FRAZZLE }).ok, false);
  assert.ok(team.expire(verina.id, EMBER).ok);
  assert.equal(team.observe(applier.id).ember?.stacks, 1);
  assert.ok(team.expire(applier.id, EMBER).ok);
  assert.equal(team.observe(converter.id).ember, undefined);
  assert.equal(team.expire(converter.id, EMBER).ok, false);
});

test('直接附加余烬不产生转化资源，单人转化与十层判定独立，最多六十层', () => {
  const b = startBattle(converter, { character: converter.id, equipment });
  const direct = b.input('dodge');
  assert.ok(direct.ok);
  assert.equal(direct.events.find(e => e.type === 'ember')?.seconds, 6);
  assert.equal(b.observe().resources.gauge.value, 0);
  assert.equal(b.observe().equipment?.stacks.crit, 1);
  assert.ok(b.input('resonanceSkill').ok);
  assert.equal(b.observe().resources.gauge.value, 50);
  assert.equal(b.observe().ember?.stacks, 11);
  assert.equal(b.observe().equipment?.stacks.bonus, 1);
  assert.equal(b.observe().equipment?.stacks.excluded, undefined);
  for (let i = 0; i < 50; ++i) assert.ok(b.input('dodge').ok);
  assert.equal(b.observe().ember?.stacks, 60);
  assert.equal(b.observe().resources.gauge.value, 50);
});

test('资源先扩容再增加，缩容截断并记录上下限，允许从已扩容形态开始', () => {
  const b = startBattle(converter, { character: converter.id, resources: { gauge: 100 } });
  const r = b.run([
    { type: 'input', input: 'liberation' },
    { type: 'input', input: 'jump' },
  ]);
  assert.ok(r.ok);
  const entries = readLedger(r.events.map(events => ({ character: converter.id, events }))).filter(
    e => e.resource === 'gauge',
  );
  assert.deepEqual(
    entries.map(e => [e.beforeMax, e.afterMax, e.amount, e.after]),
    [
      [100, 150, 0, 100],
      [undefined, undefined, 50, 150],
      [150, 100, -50, 100],
    ],
  );
  const options = { character: converter.id, resources: { gauge: 150 } };
  assert.throws(() => startBattle(converter, options), /invalid_resource/);
  assert.equal(startBattle(converter, { ...options, states: ['form'] }).observe().resources.gauge.max, 150);
});

test('延奏读取清空前层数，队友衍射加深只在重新附加余烬后生效，排除来源本人', () => {
  const team = startTeam([{ character: converter.id }, { character: applier.id }, { character: verina.id }], lookup);
  assert.ok(team.act({ type: 'input', input: 'dodge' }).ok);
  assert.ok(team.swap(applier.id, 'intro').ok);
  const outro = team.trace.flatMap(s => s.events).find(e => e.type === 'outroHit');
  assert.ok(outro?.countsAsFrazzle);
  assert.equal(outro.attackMultiplier, 1.5 * 1.1);
  assert.equal(team.observe(applier.id).ember, undefined);
  const first = team.act(basic);
  assert.ok(first.ok);
  assert.ok(!first.events.find(e => e.type === 'hit')?.modifiers.some(m => m.source === 'ally'));
  const next = team.act(basic);
  assert.ok(next.ok);
  const hit = next.events.find(e => e.type === 'hit');
  assert.ok(hit?.damageId);
  for (const element of ['spectro', 'fusion'] as const) {
    const result = settleDamage(
      applier.id,
      { [hit.node]: { [hit.damageId]: [10000] } },
      [[hit]],
      { ...panel, skillLevels: { [hit.node]: 1 }, enemy: { ...panel.enemy, fusionResistance: 0 } },
      element,
    );
    assert.equal(result.hits[0].input.amplification ?? 0, element === 'spectro' ? 0.2 : 0);
  }
  assert.ok(team.swap(converter.id, 'normal').ok);
  const own = team.act(basic);
  assert.ok(own.ok);
  assert.ok(!own.events.find(e => e.type === 'hit')?.modifiers.some(m => m.source === 'ally'));
  assert.ok(team.expire(converter.id, 'ally').ok);
});
