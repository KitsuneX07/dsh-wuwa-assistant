import { test } from 'node:test';
import assert from 'node:assert/strict';
import { 鸣钟之龟 } from '../echoes/鸣钟之龟/index.ts';
import { 无归的谬误 } from '../echoes/无归的谬误/index.ts';
import { createBattle, settleCharacterDamage, 无常凶鹭, 相位涟漪, type BattleEvent } from '../index.ts';
import { startBattle } from './battle.ts';
import type { Equipment } from './equipment.ts';
import type { CharacterModel } from './model.ts';
import { settleDamage } from './settlement.ts';

type Change = Extract<BattleEvent, { type: 'resource' }>;
const changes = (events: readonly BattleEvent[], kind: string) =>
  events.filter((event): event is Change => event.type === 'resource' && event.kind === kind);

test('逐击读取扣费前资源，替换当击类别、倍率编号和回能，不改后续招式', () => {
  const measured = { resource: 'meter', amount: 3, estimate: { method: 'gauge_reading', source: 'review' } } as const;
  const model: CharacterModel = {
    ...reactionModel,
    resources: { gauge: 5, meter: 100, resonance: 100 },
    hitEnergy: { 11: 100, 12: 200, 15: 300, 16: 400 },
    actions: [
      {
        id: 'attack',
        input: 'basicAttack',
        node: 1,
        damageType: 'basic',
        hits: [11, 12, 12],
        hitCosts: {
          0: { resource: 'gauge', amount: 2 },
          1: { resource: 'gauge', amount: 2 },
          2: { resource: 'gauge', amount: 2 },
        },
        hitGains: { 0: measured, 1: measured, 2: measured },
      },
    ],
    adjustHit: (a, s, i) =>
      s.resources.gauge.value
        ? {
            damageType: 'liberation',
            damageId: a.hits[i] + 4,
            gainScale: { resource: 'meter', multiplier: 2 },
          }
        : undefined,
    modifiers: a => [{ source: 'category', stat: 'damageBonus', value: a.damageType === 'liberation' ? 0.5 : 0 }],
    onHit: (a, _, i) => ({ states: [{ name: String(a.hits[i]) }] }),
  };
  const b = startBattle(model, { character: 1, resources: { gauge: 1 } });
  const result = b.run([{ type: 'input', input: 'basicAttack', hitOffsetsMs: [0, 50, 100] }]);
  assert.ok(result.ok);
  const hits = result.events[0].filter(e => e.type === 'hit');
  assert.deepEqual(
    hits.map(h => [h.damageId, h.damageType, h.offsetMs, h.modifiers[0].value]),
    [
      [15, 'liberation', 0, 0.5],
      [12, 'basic', 50, 0],
      [12, 'basic', 100, 0],
    ],
  );
  assert.equal(result.state.resources.meter.value, 12);
  assert.equal(result.state.resources.resonance.value, 7);
  assert.deepEqual(result.state.states, ['15', '12']);
  assert.deepEqual(
    b.record().estimates.map(e => e.uses[0].amount),
    [6, 3, 3],
  );
  assert.deepEqual(model.actions[0].hits, [11, 12, 12]);
});

const reactionModel: CharacterModel = {
  id: 1,
  version: '1',
  dataVersion: '1',
  passives: [],
  passiveCooldowns: [],
  modeledSequences: [],
  hitEnergy: {},
  resources: { gauge: 5 },
  validInitialState: () => true,
  actions: [
    { id: 'skill', input: 'resonanceSkill', hits: [], cooldown: 'skill', cooldownSeconds: 4 },
    { id: 'attack', input: 'basicAttack', hits: [] },
  ],
  resolve: () => ({
    basicAttack: 'attack',
    resonanceSkill: 'skill',
    heavyAttack: '',
    liberation: '',
    dodge: '',
    jump: '',
    swapIn: '',
    swapOut: '',
    intro: '',
  }),
  clearStatesOnDodgeSuccess: ['air'],
  onDodgeSuccess: ({ states }) => (states.has('air') ? undefined : { gains: [{ resource: 'gauge', amount: 3 }] }),
  onCast: action => (action.id === 'attack' ? { cooldownReductions: [{ group: 'skill', seconds: 2 }] } : {}),
};

test('声骸伤害开启属性限定无视防御，按每击属性与通用无视防御相加', () => {
  const model: CharacterModel = {
    ...reactionModel,
    actions: [
      { id: 'skill', input: 'resonanceSkill', node: 1, damageType: 'echo', hits: [1] },
      { id: 'attack', input: 'basicAttack', node: 1, damageType: 'basic', hits: [1] },
    ],
    hitEnergy: { 1: 0 },
    resources: { resonance: 100 },
    onCast: a => (a.id === 'attack' ? { erosion: { stacks: 1 } } : {}),
    modifiers: () => [{ source: 'base', stat: 'defenseIgnore', value: 0.05 }],
  };
  const equipment: Equipment = {
    weapon: {
      id: 1,
      version: '1',
      dataVersion: '1',
      source: 'weapon',
      rank: 1,
      hitTypes: ['echo'],
      stat: 'aeroDefenseIgnore',
      value: 0.1,
      seconds: 6,
    },
    echo: 鸣钟之龟(5),
  };
  const b = startBattle(model, { character: 1, equipment });
  const result = b.run([
    { type: 'execute', action: 'skill' },
    { type: 'execute', action: '鸣钟之龟' },
    { type: 'execute', action: 'attack' },
    { type: 'periodicTick', state: '风蚀效应' },
    { type: 'stateExpired', state: 'weapon' },
    { type: 'execute', action: 'attack' },
  ]);
  assert.ok(result.ok);
  const setup = {
    level: 90,
    attack: 100,
    defense: 100,
    critRate: 0,
    critDamage: 1.5,
    defenseIgnore: 0.2,
    enemy: { id: 'enemy', level: 100, glacioResistance: 0, aeroResistance: 0 },
    skillLevels: { 1: 1 },
  };
  const settle = (element: 'glacio' | 'aero', defenseIgnore = 0.2) =>
    settleDamage(1, { 1: { 1: [10000] } }, result.events, { ...setup, defenseIgnore }, element);
  const damage = settle('aero');
  assert.deepEqual(damage.unresolved, []);
  assert.deepEqual(
    damage.hits.map(h => h.input.defenseIgnore),
    [0.25, 0.25, 0.35, 0.25],
  );
  assert.deepEqual(
    settle('glacio').hits.map(h => h.input.defenseIgnore),
    [0.25, 0.25, 0.25, 0.25],
  );
  assert.equal(settle('aero', 0.9).hits[2].input.defenseIgnore, 1);
  const tick = damage.additional[0];
  assert.ok('damage' in tick && tick.damage);
  assert.equal(tick.damage.effectiveDefense, 1592 * (1 - 0.2));
});

test('显式击飞与打断须角色支持，普通受击不派生，被动脱离优先', () => {
  const model: CharacterModel = {
    ...reactionModel,
    onHitReaction(reaction, s) {
      if (reaction === 'knockup') return { states: [{ name: 'air' }] };
      if (s.states.has('air')) return { states: [{ name: 'retry' }] };
    },
    onHitEscape: s => (s.states.has('escape') ? { removeStates: ['escape'] } : undefined),
  };
  const options = { character: 1, hp: { current: 100, max: 100 } };
  const b = startBattle(model, options);
  const knockup = { type: 'damageTaken', reaction: 'knockup' } as const;
  const interrupt = { type: 'damageTaken', reaction: 'interrupted', remainingHp: 60 } as const;
  assert.equal(startBattle(reactionModel, options).run([knockup]).ok, false);
  assert.equal(b.run([interrupt]).ok, false);
  assert.equal(b.observe().hp?.current, 100);
  assert.ok(b.run([{ type: 'damageTaken', remainingHp: 80 }]).ok);
  assert.deepEqual(b.observe().states, []);
  const result = b.run([knockup, interrupt]);
  assert.ok(result.ok);
  assert.deepEqual(result.state.states, ['air', 'retry']);
  assert.deepEqual(result.events[0][0], knockup);
  assert.equal(result.state.hp?.current, 60);
  const escaped = startBattle(model, { ...options, states: ['escape'] }).run([knockup]);
  assert.ok(escaped.ok && escaped.events[0].some(e => e.type === 'dodgeSuccess'));
  assert.deepEqual(escaped.state.states, []);
});

test('空中受击后主动脱离才支付次数并产生一次闪避成功，显式假设不能代替脱离', () => {
  const model: CharacterModel = {
    ...reactionModel,
    airborne: () => true,
    resources: { ...reactionModel.resources, escapes: 3 },
    actions: [
      ...reactionModel.actions,
      { id: 'dodge', input: 'dodge', hits: [] },
      {
        id: 'escape',
        input: 'dodge',
        hits: [],
        consumeState: 'stunned',
        cost: { resource: 'escapes', amount: 1 },
        dodgeSuccess: true,
      },
      { id: 'counter', input: 'basicAttack', hits: [] },
    ],
    resolve: s => ({
      ...reactionModel.resolve(s),
      dodge: s.states.has('stunned') ? 'escape' : 'dodge',
      basicAttack: s.previous === 'dodgeSuccess' ? 'counter' : 'attack',
    }),
    onHitReaction: () => ({ states: [{ name: 'stunned' }] }),
    canAssumeDodgeSuccess: s => !s.states.has('stunned'),
    onDodgeSuccess: s => (s.states.has('stunned') ? undefined : { gains: [{ resource: 'gauge', amount: 1 }] }),
  };
  const b = startBattle(model, { character: 1, resources: { escapes: 3 } });
  assert.ok(b.input('dodge').ok);
  assert.equal(b.observe().resources.gauge.value, 0);
  assert.equal(b.execute('escape').ok, false);
  for (let left = 3; left >= 0; left--) {
    const hit = b.run([{ type: 'damageTaken', reaction: left % 2 ? 'interrupted' : 'knockup' }]);
    assert.ok(hit.ok && !hit.events[0].some(e => e.type === 'dodgeSuccess'));
    const before = b.observe();
    const record = b.record();
    assert.equal(before.resources.escapes.value, left);
    assert.deepEqual(before.states, ['stunned']);
    assert.equal(b.assumeDodgeSuccess().ok, false);
    const attempt = b.input('dodge');
    if (!left) {
      assert.ok(!attempt.ok && attempt.reason.type === 'insufficient_resource');
      assert.deepEqual(b.observe(), before);
      assert.deepEqual(b.record(), record);
      break;
    }
    assert.ok(attempt.ok);
    assert.equal(attempt.events.filter(e => e.type === 'dodgeSuccess').length, 1);
    assert.equal(b.observe().resources.gauge.value, 4 - left);
    assert.equal(b.observe().resources.escapes.value, left - 1);
    assert.ok(b.execute('counter').ok);
    assert.equal(b.execute('counter').ok, false);
  }
});

test('固定与动态派生标记均不可单独到期，所属状态结束时仍可一并清除', () => {
  const model: CharacterModel = {
    ...reactionModel,
    derivedStates: ['fixed'],
    isDerivedState: name => name.startsWith('used:'),
    onExpiryEffect: (name, s) =>
      name === 'window'
        ? { removeStates: ['fixed', ...[...s.states].filter(key => key.startsWith('used:'))] }
        : undefined,
  };
  const b = startBattle(model, { character: model.id, states: ['window', 'fixed', 'used:A', 'used:B', 'unused:A'] });
  const before = b.observe();
  const replay = b.record();
  for (const name of ['used:A', 'used:B', 'fixed']) {
    assert.deepEqual(b.assumeStateExpired(name), { ok: false, reason: { type: 'not_applicable' } });
    assert.deepEqual(b.observe(), before);
    assert.deepEqual(b.record(), replay);
  }
  assert.ok(b.assumeStateExpired('window').ok);
  assert.deepEqual(b.observe().states, ['unused:A']);
  assert.ok(b.assumeStateExpired('unused:A').ok);
});

test('击败重置先结束二段资格，再清除新开或时长未知的冷却，空闲组不重复记账', () => {
  const model: CharacterModel = {
    ...reactionModel,
    stateEndCooldowns: { pending: { group: 'skill', seconds: 12 } },
    onDefeat: s =>
      s.states.has('mark') ? { removeStates: ['mark', 'pending'], cooldownResets: ['skill'] } : undefined,
  };
  for (const phase of ['pending', 'cooling', 'ready']) {
    const b = startBattle(model, {
      character: model.id,
      states: phase === 'pending' ? ['mark', 'pending'] : ['mark'],
      cooldowns: phase === 'cooling' ? ['skill'] : [],
    });
    const result = b.assumeDefeat();
    assert.ok(result.ok);
    assert.deepEqual(
      result.events.filter(e => e.type === 'cooldown').map(e => [e.group, e.active, e.source]),
      phase === 'pending'
        ? [
            ['skill', true, 'pending'],
            ['skill', false, 'defeat'],
          ]
        : phase === 'cooling'
          ? [['skill', false, 'defeat']]
          : [],
    );
    assert.deepEqual(b.observe().states, []);
    assert.ok(b.input('resonanceSkill').ok);
    assert.equal(b.assumeDefeat().ok, false);
    assert.ok(b.observe().cooldowns.includes('skill'));
  }
});

test('解放键施放普攻，按击序记估测与实际步骤，跨阈值的增益从下一击生效', () => {
  const amounts = [3, 4, 3, 4];
  const hitGains = Object.fromEntries(
    amounts.map((amount, index) => [
      index,
      {
        resource: 'gauge',
        amount,
        estimate: { source: 'table', method: 'gauge_reading' as const },
      },
    ]),
  );
  const model: CharacterModel = {
    ...reactionModel,
    resources: { gauge: 120, resonance: 100 },
    hitEnergy: { 11: 0 },
    resolve: s => ({ ...reactionModel.resolve(s), liberation: 'shift', basicAttack: '' }),
    actions: [
      {
        id: 'shift',
        input: 'liberation',
        castInput: 'basicAttack',
        node: 1,
        damageType: 'basic',
        hits: [11, 11, 11, 11],
        hitGains,
      },
    ],
    onHit: (_, s) =>
      s.resources.gauge.value >= 30 && !s.states.has('crossed')
        ? {
            states: [{ name: 'crossed' }],
            buffs: [{ source: 'first', stat: 'critDamage', scope: 'self', value: 0.25, seconds: 15 }],
          }
        : {},
  };
  const b = startBattle(model, {
    character: 1,
    resources: { gauge: 28 },
    equipment: {
      weapon: {
        id: 1,
        version: '1',
        dataVersion: '1',
        source: 'weapon',
        rank: 1,
        effects: [
          { key: 'basic', trigger: ['basicAttack'], stat: 'defenseIgnore', value: 0.08, seconds: 15 },
          { key: 'liberation', trigger: ['liberation'], stat: 'damageBonus', value: 0.2, seconds: 10 },
        ],
      },
    },
  });
  assert.equal(b.input('basicAttack').ok, false);
  assert.deepEqual(
    b.estimateCatalog().map(e => [e.hitIndex, e.amount, e.fullHits]),
    amounts.map((n, i) => [i, n, 4]),
  );
  const r = b.input('liberation');
  assert.ok(r.ok);
  assert.equal(r.events.find(e => e.type === 'cast')?.castInput, 'basicAttack');
  assert.deepEqual(b.observe().equipment?.stacks, { basic: 1 });
  assert.deepEqual(
    r.events.filter(e => e.type === 'hit').map(e => e.modifiers.some(m => m.source === 'first')),
    [false, true, true, true],
  );
  assert.deepEqual(
    changes(r.events, 'gain').map(e => [e.hitIndex, e.after.value, e.confidence]),
    [31, 35, 38, 42].map((n, i) => [i, n, 'estimated']),
  );
  assert.ok(b.input('liberation').ok);
  const record = b.record();
  assert.deepEqual(
    record.estimates.map(e => [e.hitIndex, e.uses]),
    amounts.map((amount, i) => [
      i,
      [
        { step: 1, amount },
        { step: 2, amount },
      ],
    ]),
  );
  assert.equal(b.observe().resources.gauge.value, 56);
  assert.deepEqual(record.steps, [
    { type: 'input', input: 'liberation' },
    { type: 'input', input: 'liberation' },
  ]);
});

test('估测选招按当前按键映射标注，别名共享提示，显式变体不影响默认输入', () => {
  const model: CharacterModel = {
    ...reactionModel,
    resolve: state => ({ ...reactionModel.resolve(state), jump: 'skill' }),
    actions: [
      {
        id: 'attack',
        input: 'basicAttack',
        hits: [],
        gain: { resource: 'gauge', amount: 2, estimate: { source: 'test', method: 'gauge_reading' } },
      },
      { id: 'skill', input: 'resonanceSkill', hits: [], selectionResource: 'gauge', cooldown: 'skill' },
      { id: 'variant', input: 'basicAttack', hits: [], selectionResource: 'gauge', explicitVariant: true },
    ],
  };
  const battle = startBattle(model, { character: model.id });
  assert.deepEqual(battle.observe().estimatedInputs, {});
  assert.ok(battle.input('basicAttack').ok);
  assert.deepEqual(battle.observe().estimatedInputs, { resonanceSkill: 'gauge', jump: 'gauge' });
  const variant = battle.execute('variant');
  assert.ok(variant.ok && variant.estimatedResource === 'gauge');
  const alias = battle.input('jump');
  assert.ok(alias.ok && alias.estimatedResource === 'gauge');
  assert.deepEqual(battle.observe().estimatedInputs, {});
});

test('同一击多项资源按声明顺序入账，条件估测、封顶和选招依据彼此独立', () => {
  const measured = (resource: string, amount: number) => ({
    resource,
    amount,
    estimate: { source: resource, method: 'gauge_reading' as const },
  });
  const model: CharacterModel = {
    ...reactionModel,
    resources: { first: 5, second: 10, resonance: 100 },
    hitEnergy: { 11: 0 },
    actions: [
      {
        id: 'attack',
        input: 'basicAttack',
        node: 1,
        damageType: 'basic',
        hits: [11, 11],
        hitGains: {
          0: [measured('first', 2), measured('second', 3)],
          1: measured('second', 1),
        },
        hitGainsWhile: { state: 'boost', gains: { 1: [measured('second', 4), { resource: 'first', amount: 5 }] } },
      },
      {
        id: 'skill',
        input: 'resonanceSkill',
        hits: [],
        selectionResource: 'second',
        cost: { resource: 'second', amount: 8 },
      },
    ],
    onHit: (_, s, i) =>
      i === 0 && s.resources.first.value === 2 && s.resources.second.value === 3 ? { states: [{ name: 'boost' }] } : {},
  };
  const b = startBattle(model, { character: model.id });
  assert.deepEqual(
    b.estimateCatalog().map(e => [e.hitIndex, e.resource, e.amount, e.state]),
    [
      [0, 'first', 2, undefined],
      [0, 'second', 3, undefined],
      [1, 'second', 1, undefined],
      [1, 'second', 4, 'boost'],
    ],
  );
  const result = b.input('basicAttack');
  assert.ok(result.ok);
  assert.deepEqual(
    changes(result.events, 'gain').map(e => [e.hitIndex, e.resource, e.after.value, e.after.confidence]),
    [
      [0, 'first', 2, 'estimated'],
      [0, 'second', 3, 'estimated'],
      [1, 'second', 7, 'estimated'],
      [1, 'first', 5, 'confirmed'],
    ],
  );
  const refused = b.input('resonanceSkill');
  assert.ok(!refused.ok && refused.estimatedResource === 'second');
  assert.deepEqual(
    b.record().estimates.map(e => [e.hitIndex, e.resource, e.state, e.uses]),
    [
      [0, 'first', undefined, [{ step: 1, amount: 2 }]],
      [0, 'second', undefined, [{ step: 1, amount: 3 }]],
      [1, 'second', 'boost', [{ step: 1, amount: 4 }]],
    ],
  );
});

test('逐击回复在命中时选择条件估测，延迟尾击保留条件和击序，未指定的击序回退', () => {
  const measured = (amount: number) => ({
    resource: 'gauge',
    amount,
    estimate: { source: 'gauge', method: 'gauge_reading' as const },
  });
  const model: CharacterModel = {
    ...reactionModel,
    resources: { gauge: 100, resonance: 100 },
    hitEnergy: { 11: 0 },
    actions: [
      {
        id: 'attack',
        input: 'basicAttack',
        node: 1,
        damageType: 'basic',
        hits: [11, 11, 11],
        hitGains: { 0: measured(2), 1: measured(3), 2: measured(4) },
        hitGainsWhile: { state: 'boost', gains: { 0: measured(12), 1: measured(18) } },
      },
    ],
    onHit: (_, __, i) => (i === 0 ? { states: [{ name: 'boost' }] } : {}),
    delayedAttack: { state: 'tail', tick: () => ({ action: 'attack', fromHit: 1, effect: {} }) },
  };
  const b = startBattle(model, { character: 1 });
  assert.deepEqual(
    b.estimateCatalog().map(e => [e.state, e.hitIndex, e.amount]),
    [
      [undefined, 0, 2],
      [undefined, 1, 3],
      [undefined, 2, 4],
      ['boost', 0, 12],
      ['boost', 1, 18],
    ],
  );
  const tick = { type: 'periodicTick', state: 'tail' } as const;
  const result = b.run([{ type: 'input', input: 'basicAttack' }, tick, { type: 'stateExpired', state: 'boost' }, tick]);
  assert.ok(result.ok);
  assert.equal(result.state.resources.gauge.value, 53);
  assert.deepEqual(
    b.record().estimates.map(e => [e.state, e.hitIndex, e.uses.map(u => [u.step, u.amount])]),
    [
      [undefined, 0, [[1, 2]]],
      [
        'boost',
        1,
        [
          [1, 18],
          [2, 18],
        ],
      ],
      [
        undefined,
        2,
        [
          [1, 4],
          [2, 4],
          [4, 4],
        ],
      ],
      [undefined, 1, [[4, 3]]],
    ],
  );
});

test('逐击后扣按本击前的资源加成，估测保留命中序号、实际支出和延迟尾击步骤', () => {
  const after = (amount: number) => ({
    resource: 'gauge',
    amount,
    timing: 'after' as const,
    requiresState: 'form',
    estimate: { source: 'table', method: 'gauge_reading' as const },
  });
  const model: CharacterModel = {
    ...reactionModel,
    resources: { gauge: 100, resonance: 100 },
    hitEnergy: { 11: 0 },
    actions: [
      {
        id: 'attack',
        input: 'basicAttack',
        node: 7,
        damageType: 'echo',
        hits: [11, 11, 11],
        hitCosts: { 0: after(3), 1: after(17), 2: after(5) },
        costPerHit: { resource: 'gauge', amount: 1 },
      },
    ],
    modifiers: (_, s) => [{ source: 'before', stat: 'echoBonus', value: s.resources.gauge.value }],
    onHit: (_, s, i, paid) => (paid ? { states: [{ name: `${i}:${paid}:${s.resources.gauge.value}` }] } : {}),
    delayedAttack: { state: 'tail', tick: () => ({ action: 'attack', fromHit: 1, effect: {} }) },
  };
  const options = { character: model.id, states: ['form'], resources: { gauge: 10 } };
  const b = startBattle(model, options);
  assert.deepEqual(
    b.estimateCatalog().map(e => [e.trigger, e.hitIndex, e.amount, e.fullHits, e.state]),
    [
      ['hitCost', 0, 3, 3, 'form'],
      ['hitCost', 1, 17, 3, 'form'],
      ['hitCost', 2, 5, 3, 'form'],
    ],
  );
  const result = b.run([{ type: 'input', input: 'basicAttack', hitOffsetsMs: [0, 50, 300] }]);
  assert.ok(result.ok);
  assert.deepEqual(
    result.events[0].filter(e => e.type === 'hit').map(e => e.modifiers[0].value),
    [10, 7, 0],
  );
  assert.deepEqual(
    changes(result.events[0], 'cost').map(e => [e.hitIndex, e.amount, e.nominal, e.confidence, e.offsetMs]),
    [
      [0, -3, 3, 'estimated', 0],
      [1, -7, 17, 'estimated', 50],
    ],
  );
  assert.deepEqual(result.state.states, ['form', '0:3:7', '1:7:0']);
  assert.equal(result.state.resources.gauge.confidence, 'estimated');
  assert.deepEqual(
    result.estimates.map(e => [e.hitIndex, e.uses]),
    [
      [0, [{ step: 1, amount: 3 }]],
      [1, [{ step: 1, amount: 7 }]],
    ],
  );
  const tail = startBattle(model, { ...options, active: false });
  const resumed = tail.run([{ type: 'periodicTick', state: 'tail' }]);
  assert.ok(resumed.ok);
  assert.deepEqual(
    resumed.estimates.map(e => [e.hitIndex, e.uses]),
    [[1, [{ step: 1, amount: 10 }]]],
  );
  const inactive = startBattle(model, { ...options, states: [] });
  assert.ok(inactive.input('basicAttack').ok);
  assert.equal(inactive.observe().resources.gauge.value, 10);
  assert.deepEqual(inactive.record().estimates, []);
});

test('逐击消耗默认前扣，倍率使用实付量，未指定的击序沿用逐击固定消耗', () => {
  const model: CharacterModel = {
    ...reactionModel,
    resources: { gauge: 100, resonance: 100 },
    hitEnergy: { 11: 0 },
    actions: [
      {
        id: 'attack',
        input: 'basicAttack',
        node: 7,
        damageType: 'heavy',
        hits: [11, 11],
        costPerHit: { resource: 'gauge', amount: 1 },
        hitCosts: { 1: { resource: 'gauge', amount: 10, rateBonusPerPoint: [0.25] } },
      },
    ],
    modifiers: (_, s) => [{ source: 'before', stat: 'heavyBonus', value: s.resources.gauge.value }],
  };
  const result = startBattle(model, { character: model.id, resources: { gauge: 5 } }).input('basicAttack');
  assert.ok(result.ok);
  const hits = result.events.filter(e => e.type === 'hit');
  assert.deepEqual(
    hits.map(e => e.modifiers[0].value),
    [5, 0],
  );
  assert.deepEqual(hits[1].rateBonusByLevel, [1]);
  assert.deepEqual(
    changes(result.events, 'cost').map(e => [e.hitIndex, e.amount, e.confidence]),
    [
      [undefined, -1, 'confirmed'],
      [1, -4, 'confirmed'],
    ],
  );
});

test('后台尾击复用原招式的击序、倍率、回能和逐击触发，既不重施也不重复收招', () => {
  const model: CharacterModel = {
    ...reactionModel,
    resources: { gauge: 120, resonance: 100 },
    hitEnergy: { 11: 100, 12: 200, 13: 300 },
    actions: [
      {
        id: 'attack',
        input: 'basicAttack',
        node: 7,
        attribute: 'maxHp',
        damageType: 'basic',
        hits: [11, 12, 13],
        hitGains: {
          1: { resource: 'gauge', amount: 16, estimate: { source: 'table', method: 'gauge_reading' } },
          2: { resource: 'gauge', amount: 2 },
        },
      },
    ],
    delayedAttack: {
      state: 'tail',
      tick: s =>
        s.states.has('tail') ? { action: 'attack', fromHit: 1, effect: { removeStates: ['tail'] } } : undefined,
    },
    onCast: () => assert.fail('cast'),
    onFinish: () => assert.fail('finish'),
    onFirstHit: () => assert.fail('first hit'),
    onHit(a, s, index) {
      assert.equal(a.id, 'attack');
      assert.equal(s.active, false);
      assert.equal(s.resources.gauge.value, index === 1 ? 30 : 32);
      return index === 1
        ? { buffs: [{ source: 'threshold', stat: 'critDamage', value: 0.25, scope: 'self', seconds: 15 }] }
        : {};
    },
  };
  const b = startBattle(model, { character: 1, active: false, states: ['tail'], resources: { gauge: 14 } });
  const tick = { type: 'periodicTick', state: 'tail' } as const;
  const result = b.run([tick]);
  assert.ok(result.ok);
  const events = result.events[0];
  assert.ok(!events.some(e => e.type === 'cast'));
  assert.deepEqual(
    events
      .filter(e => e.type === 'hit')
      .map(e => [e.action, e.damageId, e.attribute, e.modifiers.some(m => m.source === 'threshold')]),
    [
      ['attack', 12, 'maxHp', false],
      ['attack', 13, 'maxHp', true],
    ],
  );
  assert.deepEqual(
    changes(events, 'gain').map(e => e.hitIndex),
    [1, 2],
  );
  assert.equal(b.observe().resources.resonance.value, 5);
  assert.deepEqual(
    b.record().estimates.map(e => [e.action, e.hitIndex, e.fullHits, e.uses]),
    [['attack', 1, 3, [{ step: 1, amount: 16 }]]],
  );
  assert.equal(b.run([tick]).ok, false);
});

test('取消后从首击继续的招式与普通施放采用相同的共鸣链倍率和击序', () => {
  const model: CharacterModel = {
    ...reactionModel,
    modeledSequences: [1, 2],
    hitEnergy: { 11: 100, 12: 200, 21: 150, 22: 250 },
    resources: { gauge: 5, resonance: 100 },
    actions: [{ id: 'attack', input: 'basicAttack', node: 1, damageType: 'basic', hits: [11, 12] }],
    adjustAction: (a, s) => (a.damageType && s.sequence >= 2 ? { ...a, hits: [21, 22] } : a),
    onHit: (a, _, i) => (i === a.hits.length - 1 ? { erosion: { stacks: 1 } } : {}),
    delayedAttack: { state: 'tail', tick: () => ({ action: 'attack', fromHit: 0, effect: {} }) },
  };
  for (const sequence of [0, 2]) {
    const direct = startBattle(model, { character: 1, sequence }).input('basicAttack');
    const tail = startBattle(model, { character: 1, sequence, active: false }).run([
      { type: 'periodicTick', state: 'tail' },
    ]);
    assert.ok(direct.ok && tail.ok);
    const hits = (events: BattleEvent[]) => events.filter(e => e.type === 'hit').map(e => e.damageId);
    assert.deepEqual(hits(tail.events[0]), hits(direct.events));
    assert.deepEqual(hits(tail.events[0]), sequence === 2 ? [21, 22] : [11, 12]);
    assert.equal(tail.state.resources.resonance.value, sequence === 2 ? 4 : 3);
    assert.equal(tail.state.erosion?.stacks, 1);
  }
});

test('多个延迟攻击按名称独立结算，越序、取消和重复指令不影响其余后台攻击', () => {
  const model: CharacterModel = {
    ...reactionModel,
    delayedAttack: ['one', 'two', 'note'].map(name => ({
      state: name,
      tick(s) {
        if (!s.states.has(name)) return;
        const hit = { source: name, node: 1, damageType: 'basic', attackMultiplier: 1 } as const;
        return {
          hits: name === 'two' ? [hit, hit] : [hit],
          effect: {
            removeStates: name === 'two' ? [name, 'note'] : [name],
            erosion: { stacks: 1 },
            states: [{ name: 'playing' }],
            buffs: [{ source: 'solo', scope: 'team', stat: 'aeroBonus', value: 0.24, untilState: 'playing' }],
          },
        };
      },
    })),
  };
  const b = startBattle(model, { character: 1, active: false, states: ['one', 'two', 'note'] });
  const tick = (state: string) => ({ type: 'periodicTick', state }) as const;
  const first = b.run([tick('two')]);
  assert.ok(first.ok);
  assert.deepEqual(
    first.events[0].filter(e => e.type === 'hit').map(e => e.action),
    ['two', 'two'],
  );
  assert.equal(first.state.erosion?.stacks, 1);
  assert.equal(first.state.buffs.length, 1);
  assert.equal(first.state.buffs[0].seconds, undefined);
  const before = b.record();
  for (const command of [tick('two'), tick('note'), tick('missing'), { type: 'periodicTick' } as const]) {
    assert.equal(b.run([command]).ok, false);
    assert.deepEqual(b.record(), before);
    assert.deepEqual(b.observe(), first.state);
  }
  const last = b.run([tick('one')]);
  assert.ok(last.ok);
  assert.equal(last.state.erosion?.stacks, 2);
  assert.equal(last.events[0].find(e => e.type === 'hit')?.modifiers.find(m => m.source === 'solo')?.value, 0.24);
  assert.equal(last.events[0].find(e => e.type === 'buff')?.refresh, true);
  assert.equal(last.state.buffs.length, 1);
  assert.ok(b.assumeStateExpired('playing').ok);
  assert.deepEqual(b.observe().buffs, []);
});

test('按条件开放的具名固定回能独立于治疗，封顶后再判断是否停止', () => {
  const model: CharacterModel = {
    ...reactionModel,
    resources: { resonance: 175 },
    onCast: () => ({
      periodicHealing: [
        { state: 'field', interval: 3, count: 8, heal: { source: 'field', target: 'active', ratio: 0.2 } },
      ],
    }),
    periodicResources: [
      {
        state: 'outOfCombat',
        source: 'chain6',
        interval: 0.2,
        resonance: 17.5,
        enabled: s => s.sequence === 6 && !s.states.has('waiting') && !s.states.has('full'),
        afterTick: s => (s.resources.resonance.value === 175 ? { states: [{ name: 'full' }] } : undefined),
      },
    ],
  };
  const tick = { type: 'periodicTick', state: 'outOfCombat' } as const;
  const b = startBattle(model, {
    character: model.id,
    sequence: 6,
    energyRegen: 2,
    resources: { resonance: 150 },
    states: ['waiting'],
  });
  assert.ok(b.input('resonanceSkill').ok);
  assert.equal(b.run([tick]).ok, false);
  assert.ok(b.assumeStateExpired('waiting').ok);
  assert.deepEqual(b.observe().periodicResources, [{ state: 'outOfCombat', interval: 0.2 }]);
  const result = b.run([tick, { type: 'periodicTick' }, tick]);
  assert.ok(result.ok);
  assert.deepEqual(
    result.events.map(step => step.map(e => e.type)),
    [
      ['periodicTick', 'resource'],
      ['periodicTick', 'healing'],
      ['periodicTick', 'resource', 'state'],
    ],
  );
  assert.deepEqual(
    changes(result.events.flat(), 'fixed').map(e => [e.source, e.amount, e.after.value, e.overflow]),
    [
      ['fixed:chain6', 17.5, 167.5, 0],
      ['fixed:chain6', 17.5, 175, 10],
    ],
  );
  assert.equal(result.state.periodicHealing?.[0].remaining, 7);
  assert.deepEqual(result.state.periodicResources, []);
  assert.deepEqual(result.estimates, []);
  assert.equal(b.run([tick]).ok, false);
});

test('具名周期资源依次显式推进，暂停和中断拒绝，记录估测与实际扣减', () => {
  const estimate = { method: 'periodic_rate', source: 'test' } as const;
  const model: CharacterModel = {
    ...reactionModel,
    resources: { gauge: 100, heat: 100 },
    periodicResources: [
      {
        state: 'regen',
        interval: 1,
        gain: { resource: 'gauge', amount: 10, estimate },
        enabled: s => !s.states.has('paused') && s.resources.gauge.value < 100,
      },
      {
        state: 'decay',
        interval: 0.5,
        cost: { resource: 'heat', amount: 20, estimate },
        enabled: s => s.states.has('cooling'),
        afterTick: s =>
          s.resources.heat.value === 0 ? { removeStates: ['cooling'], states: [{ name: 'empty' }] } : undefined,
      },
    ],
  };
  const options = { character: 1, active: false, states: ['paused', 'cooling'], resources: { gauge: 85, heat: 25 } };
  const b = startBattle(model, options);
  const tick = (state: string) => ({ type: 'periodicTick', state }) as const;
  assert.deepEqual(b.observe().periodicResources, [{ state: 'decay', interval: 0.5 }]);
  const before = b.record();
  for (const command of [tick('regen'), tick('missing'), { type: 'periodicTick' } as const]) {
    assert.equal(b.run([command]).ok, false);
    assert.deepEqual(b.record(), before);
  }
  const result = b.run([
    { type: 'stateExpired', state: 'paused' },
    tick('regen'),
    tick('decay'),
    tick('regen'),
    tick('decay'),
  ]);
  assert.ok(result.ok);
  assert.equal(result.state.resources.heat.value, 0);
  assert.equal(result.state.resources.gauge.value, 100);
  assert.deepEqual(result.state.states, ['empty']);
  assert.deepEqual(result.state.periodicResources, []);
  assert.deepEqual(
    result.estimates.map(e => [e.action, e.trigger, e.interval, e.uses.map(u => [u.step, u.amount])]),
    [
      [
        'regen',
        'periodicGain',
        1,
        [
          [2, 10],
          [4, 10],
        ],
      ],
      [
        'decay',
        'periodicCost',
        0.5,
        [
          [3, 20],
          [5, 5],
        ],
      ],
    ],
  );
  assert.ok(
    result.events
      .flat()
      .filter(e => e.type === 'resource')
      .every(e => e.confidence === 'estimated'),
  );
  assert.equal(b.run([tick('decay')]).ok, false);
  const interrupted = startBattle(model, options);
  assert.ok(interrupted.run([tick('decay'), { type: 'stateExpired', state: 'cooling' }]).ok);
  assert.equal(interrupted.run([tick('decay')]).ok, false);
  assert.equal(interrupted.observe().resources.heat.value, 5);
});

test('无自然时限的增益随状态被移除或消耗，独立计时增益继续生效', () => {
  const model: CharacterModel = {
    ...reactionModel,
    actions: reactionModel.actions.map(a => (a.id === 'attack' ? { ...a, consumeState: 'playing' } : a)),
    onCast: a =>
      a.id === 'skill'
        ? {
            states: [{ name: 'playing' }],
            buffs: [
              { source: 'solo', scope: 'team', stat: 'aeroBonus', value: 0.24, untilState: 'playing' },
              { source: 'timed', scope: 'team', stat: 'aeroBonus', value: 0.15, seconds: 20 },
            ],
          }
        : {},
    onDodgeSuccess: () => ({ removeStates: ['playing'] }),
  };
  for (const consume of [true, false]) {
    const b = startBattle(model, { character: 1 });
    assert.ok(b.input('resonanceSkill').ok);
    assert.equal(b.observe().buffs.length, 2);
    assert.ok((consume ? b.input('basicAttack') : b.assumeDodgeSuccess()).ok);
    assert.deepEqual(
      b.observe().buffs.map(b => b.source),
      ['timed'],
    );
  }
});

test('同一伤害 ID 按击序付费，实付逐级加倍率，余额不足仍打完，切出后重新读取形态', () => {
  const cost = { resource: 'gauge', amount: 5, requiresState: 'form', rateBonusPerPoint: [0.05, 0.1] };
  const model: CharacterModel = {
    ...reactionModel,
    resources: { gauge: 150, used: 150, resonance: 100 },
    hitEnergy: { 11: 0 },
    actions: [
      {
        id: 'attack',
        input: 'basicAttack',
        node: 1,
        damageType: 'heavy',
        hits: [11, 11, 11, 11],
        hitRateBonus: { 11: [0.1, 0.2] },
        hitCosts: { 0: cost, 2: cost, 3: { ...cost, amount: 10 } },
      },
      { id: 'exit', input: 'swapOut', swap: 'out', hits: [] },
    ],
    resolve: s => ({ ...reactionModel.resolve(s), swapOut: 'exit' }),
    actionOnExit: () => 'attack',
    onCast: (a, s) => (a.swap === 'out' && s.states.has('end') ? { removeStates: ['form'] } : {}),
    hitRateScale: () => ({ multiplier: 2, confidence: 'confirmed' }),
    onHit(_a, s, _i, paid) {
      if (paid === undefined) return {};
      const gains = [{ resource: 'used', amount: paid }];
      if (s.sequence === 6 && s.resources.gauge.value < 70 && !s.states.has('refilled'))
        return { gains: [...gains, { resource: 'gauge', amount: 70 }], states: [{ name: 'refilled' }] };
      return { gains };
    },
  };
  for (const sequence of [0, 6]) {
    for (const input of ['basicAttack', 'swapOut'] as const) {
      const b = startBattle(model, { character: 1, states: ['form'], resources: { gauge: 7 }, sequence });
      const result = b.input(input);
      assert.ok(result.ok);
      const costs = changes(result.events, 'cost');
      assert.deepEqual(
        costs.map(e => e.nominal),
        [5, 5, 10],
      );
      assert.deepEqual(
        costs.map(e => e.amount),
        sequence ? [-5, -5, -10] : [-5, -2, 0],
      );
      if (input === 'swapOut')
        assert.ok(result.events.indexOf(costs[0]) > result.events.findIndex(e => e.type === 'swap'));
      assert.equal(b.observe().resources.used.value, sequence ? 20 : 7);
      assert.equal(b.observe().resources.gauge.value, sequence ? 57 : 0);
      for (const level of [1, 2]) {
        const damage = settleDamage(
          1,
          { 1: { 11: [10000, 10000] } },
          [result.events],
          {
            level: 90,
            attack: 100,
            critRate: 0,
            critDamage: 1.5,
            skillLevels: { 1: level },
            enemy: { id: 'enemy', level: 90, spectroResistance: 0 },
          },
          'spectro',
        );
        assert.equal(damage.hits.length, 4);
        const amounts = sequence ? [5, 0, 5, 10] : [5, 0, 2, 0];
        for (const [i, h] of damage.hits.entries())
          assert.ok(Math.abs(h.input.multiplier - 2 * (1 + level * 0.1 + amounts[i] * level * 0.05)) < 1e-10);
      }
    }
  }
  const b = startBattle(model, { character: 1, states: ['form', 'end'], resources: { gauge: 7 } });
  const r = b.input('swapOut');
  assert.ok(r.ok);
  assert.equal(changes(r.events, 'cost').length, 0);
  assert.equal(r.events.filter(e => e.type === 'hit').length, 4);
  assert.equal(b.observe().resources.gauge.value, 7);
});

test('协同追加逐击按技能等级先加再乘，保留伤害 ID、回能及队伍触发', () => {
  const scale = { multiplier: 1.8, confidence: 'confirmed' } as const;
  const model: CharacterModel = {
    ...reactionModel,
    resources: { resonance: 100 },
    actions: [{ id: 'attack', input: 'basicAttack', node: 1, damageType: 'basic', hits: [11] }],
    hitEnergy: { 11: 50, 12: 80 },
    hitRateScale: () => scale,
    followUps: () => {
      const hit = {
        source: 'extra',
        node: 1,
        damageType: 'basic',
        damageId: 12,
        hitEnergy: true,
        coordinated: true,
      } as const;
      return [{ ...hit, rateScale: scale }, { ...hit, rateBonus: 0.1, rateScale: scale }, hit];
    },
  };
  const flags: boolean[] = [];
  const battle = startBattle(
    model,
    { character: 1 },
    {
      efficiency: 1,
      share() {},
      timedEvents() {},
      partyDamage: hit => flags.push(hit.coordinated),
    },
    'glacio',
  );
  const result = battle.input('basicAttack');
  assert.ok(result.ok);
  assert.deepEqual(flags, [false, true, true, true]);
  const hits = result.events.filter(e => e.type === 'hit');
  assert.deepEqual(
    hits.map(h => h.damageId),
    [11, 12, 12, 12],
  );
  assert.deepEqual(
    hits.map(h => h.rateScaleConfidence),
    ['confirmed', 'confirmed', 'confirmed', undefined],
  );
  assert.deepEqual(
    changes(result.events, 'hit').map(e => e.base),
    [0.5, 0.8, 0.8, 0.8],
  );
  const rates = { 1: { 11: [2500, 5000], 12: [3000, 6000] } };
  for (const level of [1, 2]) {
    const panel = {
      attack: 1000,
      level: 90,
      critRate: 0,
      critDamage: 1.5,
      skillLevels: { 1: level },
      enemy: { id: 'enemy', level: 90, glacioResistance: 0 },
    };
    const damage = settleDamage(1, rates, [result.events], panel, 'glacio');
    const rate = rates[1][12][level - 1] / 10000;
    assert.deepEqual(
      damage.hits.map(h => h.input.multiplier),
      [0.25 * level * 1.8, rate * 1.8, (rate + 0.1) * 1.8, rate],
    );
  }
});

test('成功闪避先清除状态再立即入账，后台拒绝且无副作用', () => {
  const battle = startBattle(reactionModel, { character: 1, states: ['air'], resources: { gauge: 4 } });
  const result = battle.assumeDodgeSuccess();
  assert.ok(result.ok);
  assert.deepEqual(
    result.events.map(e => e.type),
    ['dodgeSuccess', 'state', 'resource'],
  );
  const [credit] = changes(result.events, 'gain');
  assert.equal(credit.source, 'gain:dodgeSuccess');
  assert.equal(credit.overflow, 2);
  assert.equal(battle.observe().resources.gauge.value, 5);
  const inactive = startBattle(reactionModel, { character: 1, active: false });
  const before = inactive.observe();
  assert.equal(inactive.assumeDodgeSuccess().ok, false);
  assert.deepEqual(inactive.observe(), before);
  assert.deepEqual(inactive.record().steps, []);
});

test('选招只在显式耐力耗尽时改变，禁止回复状态结束后可恢复', () => {
  const model: CharacterModel = {
    ...reactionModel,
    actions: [
      ...reactionModel.actions,
      { id: 'glide', input: 'jump', hits: [], staminaCost: 1 },
      { id: 'exit', input: 'jump', hits: [], consumeState: 'flight' },
    ],
    staminaRecoveryBlockedBy: 'flight',
    resolve: s => ({ ...reactionModel.resolve(s), jump: s.stamina === 0 ? 'exit' : 'glide' }),
    onCast: a => (a.input === 'basicAttack' ? { staminaGain: 5 } : {}),
  };
  const options = { character: model.id, states: ['flight'] };
  const unlimited = startBattle(model, options);
  assert.ok(unlimited.execute('glide').ok);
  assert.equal(unlimited.observe().stamina, undefined);
  assert.equal(unlimited.execute('exit').ok, false);
  for (const stamina of [0, 1]) {
    const b = startBattle(model, { ...options, stamina });
    if (stamina) assert.ok(b.execute('glide').ok);
    const gain = b.input('basicAttack');
    assert.ok(gain.ok && !gain.events.some(e => e.type === 'stamina'));
    assert.equal(b.observe().stamina, 0);
    const jump = b.input('jump');
    assert.ok(jump.ok && jump.action === 'exit');
    assert.ok(b.input('basicAttack').ok);
    assert.equal(b.observe().stamina, 5);
    assert.ok(b.execute('glide').ok);
  }
});

test('具名周期耗耐只扣前台显式预算，扣至零后由角色结束悬空', () => {
  const model: CharacterModel = {
    ...reactionModel,
    actions: reactionModel.actions.map(a => (a.id === 'attack' ? { ...a, staminaCost: 30 } : a)),
    periodicResources: [
      {
        state: 'hoverCost',
        interval: 1,
        staminaCost: 5,
        enabled: s => s.states.has('hover'),
        afterTick: s => (s.stamina === 0 ? { removeStates: ['hover'] } : undefined),
      },
    ],
  };
  const tick = { type: 'periodicTick', state: 'hoverCost' } as const;
  const options = { character: model.id, states: ['hover'], stamina: 30 };
  const b = startBattle(model, options);
  assert.deepEqual(b.observe().periodicResources, [{ state: 'hoverCost', interval: 1 }]);
  assert.equal(b.run([{ type: 'periodicTick' }]).ok, false);
  const result = b.run([tick]);
  assert.ok(result.ok);
  assert.deepEqual(result.events[0], [tick, { type: 'stamina', before: 30, after: 25 }]);
  assert.equal(result.state.stamina, 25);
  const attack = b.execute('attack');
  assert.ok(!attack.ok);
  assert.deepEqual(attack.reason, { type: 'insufficient_resource', resource: 'stamina', current: 25, required: 30 });
  const low = startBattle(model, { ...options, stamina: 3 });
  assert.ok(low.run([tick]).ok);
  assert.equal(low.observe().stamina, 0);
  assert.deepEqual(low.observe().states, []);
  for (const override of [{ stamina: undefined }, { stamina: 0 }, { active: false }, { states: [] }]) {
    const blocked = startBattle(model, { ...options, ...override });
    assert.deepEqual(blocked.observe().periodicResources, []);
    const before = blocked.record();
    assert.equal(blocked.run([tick]).ok, false);
    assert.deepEqual(blocked.record(), before);
  }
});

test('回复全部耐力按初始预算或显式上限，省略预算不产生耐力事件', () => {
  const model: CharacterModel = {
    ...reactionModel,
    actions: reactionModel.actions.map(a => (a.id === 'skill' ? { ...a, staminaCost: 25 } : a)),
    onCast: a => (a.id === 'attack' ? { fillStamina: true } : {}),
  };
  for (const staminaMax of [undefined, 180]) {
    const b = startBattle(model, { character: 1, stamina: 100, staminaMax });
    assert.ok(b.execute('skill').ok);
    const refill = b.execute('attack');
    assert.ok(refill.ok);
    assert.deepEqual(
      refill.events.find(e => e.type === 'stamina'),
      { type: 'stamina', before: 75, after: staminaMax ?? 100 },
    );
    assert.equal(b.observe().stamina, staminaMax ?? 100);
  }
  const b = startBattle(model, { character: 1 });
  const full = b.execute('attack');
  assert.ok(full.ok && !full.events.some(e => e.type === 'stamina'));
  assert.equal(b.observe().stamina, undefined);
  assert.throws(() => startBattle(model, { character: 1, stamina: 101, staminaMax: 100 }), /invalid_stamina/);
  const partial = startBattle(
    { ...model, onCast: () => ({ staminaGain: 20 }) },
    { character: 1, stamina: 95, staminaMax: 100 },
  );
  assert.ok(partial.execute('attack').ok);
  assert.equal(partial.observe().stamina, 100);
});

test('允许耗尽耐力的准备段只扣剩余量，后续正式出招仍校验耐力', () => {
  const model: CharacterModel = {
    ...reactionModel,
    actions: [
      {
        id: 'skill',
        input: 'resonanceSkill',
        hits: [],
        preparation: true,
        staminaCost: 15,
        staminaCostAllowExhaustion: true,
        gain: { resource: 'gauge', amount: 1 },
      },
      { id: 'attack', input: 'basicAttack', hits: [], staminaCost: 10 },
    ],
  };
  const battle = startBattle(model, { character: 1, stamina: 20 });
  for (const remaining of [5, 0, 0]) {
    assert.ok(battle.execute('skill').ok);
    assert.equal(battle.observe().stamina, remaining);
  }
  const before = battle.observe();
  assert.equal(before.resources.gauge.value, 3);
  assert.equal(battle.execute('attack').ok, false);
  assert.deepEqual(battle.observe(), before);
});

test('冷却缩减只作用于当前一轮，累计覆盖已知时长才自动解除', () => {
  const battle = startBattle(reactionModel, { character: 1 });
  const attack = () => battle.run([{ type: 'input', input: 'basicAttack' }]).events[0].slice(1);
  const reduction = { type: 'cooldownReduction', group: 'skill', seconds: 2, source: 'attack' };
  assert.deepEqual(attack(), []);
  for (let cycle = 0; cycle < 2; cycle++) {
    assert.ok(battle.execute('skill').ok);
    assert.deepEqual(attack(), [reduction]);
    assert.equal(battle.execute('skill').ok, false);
    assert.deepEqual(attack(), [reduction, { type: 'cooldown', group: 'skill', active: false, source: 'attack' }]);
  }
  assert.deepEqual(battle.record().assumptions, []);
});

test('初始冷却没有已知剩余时间，缩减保留来源，显式就绪后重新计算', () => {
  const battle = startBattle(reactionModel, { character: 1, cooldowns: ['skill'] });
  const result = battle.run([
    { type: 'execute', action: 'attack' },
    { type: 'execute', action: 'attack' },
  ]);
  assert.ok(result.ok);
  assert.equal(result.events.flat().filter(e => e.type === 'cooldownReduction').length, 2);
  assert.deepEqual(battle.blocked('skill'), { type: 'cooldown', group: 'skill' });
  assert.ok(battle.assumeCooldownReady('skill').ok);
  assert.ok(battle.execute('skill').ok);
  assert.ok(battle.execute('attack').ok);
  assert.deepEqual(battle.observe().cooldowns, ['skill']);
});

test('声骸蓄力只计有效施放，满层恢复一次充能，强化首击切换倍率、回能和落点', () => {
  const echo: NonNullable<Equipment['echo']> = {
    id: 2,
    version: '1',
    dataVersion: '1',
    source: 'echo',
    level: 5,
    lead: [],
    max: 1,
    charges: 1,
    recharge: 20,
    damageId: 11,
    multiplier: 2,
    energy: 100,
    endsAirborne: true,
    empowerment: {
      key: 'power',
      trigger: 'resonanceSkill',
      max: 2,
      hit: { damageId: 12, multiplier: 3, energy: 200, endsAirborne: false },
    },
  };
  const create = () =>
    startBattle(
      {
        ...reactionModel,
        resources: { resonance: 100 },
        onEchoFinish: airborne => (airborne ? { states: [{ name: 'air' }] } : { removeStates: ['air'] }),
      },
      { character: 1, equipment: { echo } },
    );
  const battle = create();
  const normal = battle.execute('echo');
  assert.ok(normal.ok);
  assert.deepEqual(battle.observe().states, ['air']);
  assert.equal(battle.observe().equipment?.charges, 0);
  assert.ok(battle.execute('skill').ok);
  assert.equal(battle.execute('skill').ok, false);
  assert.equal(battle.execute('echo').ok, false);
  assert.deepEqual(battle.observe().equipment?.stacks, { power: 1 });
  assert.ok(battle.assumeCooldownReady('skill').ok);
  const full = battle.execute('skill');
  assert.ok(full.ok);
  assert.deepEqual(
    full.events.find(e => e.type === 'cooldown' && e.group === 'echo'),
    { type: 'cooldown', group: 'echo', active: false, source: 'power' },
  );
  assert.equal(battle.observe().equipment?.charges, 1);
  assert.deepEqual(battle.observe().equipment?.stacks, { power: 2 });
  const dive = battle.execute('echo');
  assert.ok(dive.ok);
  assert.deepEqual(
    [...normal.events, ...dive.events].filter(e => e.type === 'echoHit').map(e => [e.damageId, e.attackMultiplier]),
    [
      [11, 2],
      [12, 3],
    ],
  );
  assert.equal(battle.observe().resources.resonance.value, 3);
  assert.deepEqual(battle.observe().states, []);
  assert.deepEqual(battle.observe().equipment, { charges: 0, stacks: {} });
  const fresh = create();
  assert.deepEqual(fresh.observe().equipment, { charges: 1, stacks: {} });
  assert.ok(fresh.execute('skill').ok);
  assert.ok(fresh.execute('echo').ok);
  assert.ok(fresh.assumeCooldownReady('echo').ok);
  assert.deepEqual(fresh.observe().equipment?.stacks, { power: 1 });
});

test('两个动作共用两次充能，连续重置两次只恢复实际缺失次数', () => {
  const model: CharacterModel = {
    ...reactionModel,
    resources: { gauge: 2 },
    actions: [
      { id: 'skill', input: 'resonanceSkill', hits: [], cost: { resource: 'gauge', amount: 1 } },
      { id: 'attack', input: 'basicAttack', hits: [], cost: { resource: 'gauge', amount: 1 } },
      { id: 'reset', input: 'dodge', hits: [] },
    ],
    resolve: s => ({ ...reactionModel.resolve(s), dodge: 'reset' }),
    recharges: { gauge: { group: 'restore', seconds: 5 } },
    onCast: a => (a.id === 'reset' ? { cooldownResets: ['restore', 'restore'] } : {}),
  };
  for (const count of [1, 2]) {
    const b = startBattle(model, { character: model.id });
    assert.ok(b.execute('skill').ok);
    if (count === 2) {
      assert.ok(b.execute('attack').ok);
      assert.equal(b.execute('skill').ok, false);
    }
    const result = b.execute('reset');
    assert.ok(result.ok);
    assert.equal(changes(result.events, 'gain').length, count);
    assert.equal(b.observe().resources.gauge.value, 2);
    assert.deepEqual(b.observe().cooldowns, []);
  }
});

test('按链数解析每次充能间隔，首次消耗与连续充能保持一致', () => {
  const model: CharacterModel = {
    ...reactionModel,
    resources: { gauge: 2 },
    resourceMax: (_, sequence) => (sequence >= 5 ? 3 : 2),
    actions: [{ id: 'attack', input: 'basicAttack', hits: [], cost: { resource: 'gauge', amount: 1 } }],
    recharges: { gauge: { group: 'restore', seconds: sequence => (sequence >= 5 ? 6 : 8) } },
  };
  for (const sequence of [4, 5]) {
    const b = startBattle(model, { character: 1, sequence });
    const count = sequence >= 5 ? 3 : 2;
    const seconds = sequence >= 5 ? 6 : 8;
    const result = b.run([
      ...Array.from({ length: count }, () => ({ type: 'input', input: 'basicAttack' }) as const),
      { type: 'cooldownReady', group: 'restore', count },
    ]);
    assert.ok(result.ok);
    assert.deepEqual(
      result.events.flat().flatMap(e => (e.type === 'cooldown' && e.active ? [e.seconds] : [])),
      Array(count).fill(seconds),
    );
    assert.equal(result.state.resources.gauge.value, count);
    assert.deepEqual(result.state.cooldowns, []);
  }
});

test('资源按声明的恢复量逐次入账，超出补满次数时整批拒绝，最后一跳保留溢出', () => {
  const model: CharacterModel = {
    ...reactionModel,
    resources: { gauge: 12 },
    actions: [{ id: 'attack', input: 'basicAttack', hits: [], cost: { resource: 'gauge', amount: 12 } }],
    recharges: { gauge: { group: 'restore', amount: 5, seconds: 1 } },
  };
  const battle = startBattle(model, { character: 1 });
  assert.equal(battle.observe().resources.gauge.value, 12);
  assert.ok(battle.execute('attack').ok);
  const before = battle.observe();
  for (const count of [0, -1, 1.5, 4]) {
    assert.equal(battle.assumeCooldownReady('restore', count).ok, false);
    assert.deepEqual(battle.observe(), before);
  }
  const first = battle.assumeCooldownReady('restore', 2);
  assert.ok(first.ok);
  assert.deepEqual(
    changes(first.events, 'gain').map(e => e.after.value),
    [5, 10],
  );
  assert.deepEqual(battle.observe().cooldowns, ['restore']);
  assert.deepEqual(battle.record().assumptions, [{ type: 'cooldownReady', group: 'restore', count: 2, step: 2 }]);
  const last = battle.assumeCooldownReady('restore');
  assert.ok(last.ok);
  assert.equal(changes(last.events, 'gain')[0].overflow, 3);
  assert.deepEqual(battle.observe().cooldowns, []);
  assert.equal(battle.assumeCooldownReady('restore').ok, false);
  const ordinary = startBattle(reactionModel, { character: 1, cooldowns: ['skill'] });
  assert.equal(ordinary.assumeCooldownReady('skill', 2).ok, false);
  assert.deepEqual(ordinary.observe().cooldowns, ['skill']);
});

test('单人接口：零共鸣照常解放，可用性查询不再报共鸣不足', () => {
  const b = createBattle({ character: 1604 });
  assert.equal(b.observe().actions.临渊死寂, null);
  const result = b.input('liberation');
  assert.ok(result.ok);
  const [spent] = changes(result.events, 'cost');
  assert.deepEqual(
    { kind: spent.kind, source: spent.source, nominal: spent.nominal },
    { kind: 'cost', source: 'cost:临渊死寂', nominal: 125 },
  );
  assert.equal(spent.amount, 0);
  assert.equal(b.observe().resources.resonance.value, 0);
});

test('单人接口：实际消耗与标称值分别记录，资源不为负也不补满', () => {
  const b = createBattle({ character: 1604, resources: { resonance: 40 } });
  const result = b.input('liberation');
  assert.ok(result.ok);
  const [spent] = changes(result.events, 'cost');
  assert.equal(spent.nominal, 125);
  assert.equal(spent.amount, -40);
  assert.equal(spent.before.value, 40);
  assert.equal(spent.after.value, 0);
  assert.equal(b.observe().resources.resonance.value, 0);
});

test('单人接口：解放冷却仍然生效，冷却结束后零共鸣也能再放', () => {
  const b = createBattle({ character: 1604, resources: { resonance: 125 } });
  assert.ok(b.input('liberation').ok);
  const again = b.input('liberation');
  assert.equal(again.ok, false);
  assert.deepEqual(again.reason, { type: 'cooldown', group: 'liberation' });
  assert.ok(b.assumeCooldownReady('liberation').ok);
  assert.ok(b.input('liberation').ok);
  assert.equal(b.observe().resources.resonance.value, 0);
});

test('单人接口：满能溢出仍记录原始量、入账量与溢出量', () => {
  const b = createBattle({ character: 1604, resources: { resonance: 125 } });
  const result = b.input('basicAttack');
  assert.ok(result.ok);
  const [hit] = changes(result.events, 'hit');
  assert.equal(hit.source, 'hit:1604001001');
  assert.equal(hit.base, 0.6);
  assert.equal(hit.efficiency, 1.128);
  assert.equal(hit.amount, 0.6768);
  assert.equal(hit.overflow, 0.6768);
  assert.equal(b.observe().resources.resonance.value, 125);
});

test('单人命中按当时的效率回能，声骸首击不吃命中后增益，到期恢复面板效率', () => {
  const b = createBattle({ character: 1604, energyRegen: 1.2, equipment: { echo: 无归的谬误(5) } });
  const result = b.run([
    { type: 'execute', action: '无归的谬误' },
    { type: 'input', input: 'basicAttack' },
    { type: 'stateExpired', state: '无归的谬误' },
    { type: 'input', input: 'basicAttack' },
  ]);
  assert.ok(result.ok);
  assert.deepEqual(
    result.events.map(events => changes(events, 'hit')[0]?.efficiency),
    [1.2, 1.3, undefined, 1.2],
  );
  for (const hit of changes(result.events.flat(), 'hit')) {
    assert.ok(hit.base && hit.efficiency && Math.abs(hit.amount - hit.base * hit.efficiency) < 1e-10);
  }
});

test('单人接口：固定回复不乘效率，来源可追溯', () => {
  const b = createBattle({ character: 1102, energyRegen: 2, equipment: { echo: 无常凶鹭(5) } });
  const result = b.execute('无常凶鹭');
  assert.ok(result.ok);
  const [fixed] = changes(result.events, 'fixed');
  const [hit] = changes(result.events, 'hit');
  assert.equal(hit.amount, 9.7);
  assert.equal(hit.efficiency, 2);
  assert.equal(fixed.source, 'fixed:无常凶鹭');
  assert.equal(fixed.base, 10);
  assert.equal(fixed.amount, 10);
  assert.equal(fixed.efficiency, undefined);
});

test('单人接口：切出恒为普通切出，延奏必须按名称显式指定', () => {
  const b = createBattle({ character: 1604 });
  assert.equal(b.observe().inputs.swapOut, '切出');
  const plain = b.input('swapOut');
  assert.ok(plain.ok);
  assert.equal(plain.action, '切出');
  assert.equal(
    plain.events.some(e => e.type === 'outroHit'),
    false,
  );
  const back = createBattle({ character: 1604 });
  const outro = back.execute('唤声');
  assert.ok(outro.ok);
  assert.equal(outro.events.filter(e => e.type === 'outroHit').length, 3);
  assert.equal(back.observe().active, false);
});

test('单人接口：未显式指定时仍拒绝被替换的招式', () => {
  const b = createBattle({ character: 1604, resources: { 暗流: 100 } });
  const result = b.execute('重击');
  assert.equal(result.ok, false);
  assert.deepEqual(result.reason, { type: 'replaced', by: '灭音' });
});

test('单人接口：强制越级与旧 explicit 参数都不能绕过校验，且无副作用', () => {
  const b = createBattle({ character: 1604 });
  const before = JSON.stringify(b.observe());
  const forced = b.run([{ type: 'execute', action: '强化普攻第五段' }]);
  assert.equal(forced.ok, false);
  assert.deepEqual(forced.reason, { type: 'replaced', by: '普攻第一段' });
  const smuggled = b.run([{ type: 'execute', action: '强化普攻第五段', explicit: true } as never]);
  assert.equal(smuggled.ok, false);
  assert.deepEqual(smuggled.reason, { type: 'replaced', by: '普攻第一段' });
  assert.equal(JSON.stringify(b.observe()), before);
});

test('单人接口：专属回路不足仍然阻断', () => {
  const b = createBattle({ character: 1604, resources: { 暗流: 30 } });
  const result = b.execute('灭音');
  assert.equal(result.ok, false);
  assert.deepEqual(result.reason, { type: 'insufficient_resource', resource: '暗流', current: 30, required: 100 });
});

test('单人接口：不再接受协奏资源，输入格式校验保留', () => {
  assert.throws(() => createBattle({ character: 1604, resources: { concerto: 40 } }), /invalid_resource/);
  assert.throws(() => createBattle({ character: 1604, resources: { resonance: -1 } }), /invalid_resource/);
  assert.throws(() => createBattle({ character: 1604, resources: { resonance: 126 } }), /invalid_resource/);
  assert.equal('concerto' in createBattle({ character: 1604 }).observe().resources, false);
});

test('暗主单人默认模板可直接结算，显式手动配装保留独立行为', () => {
  const battle = createBattle({ character: 1604 });
  const result = battle.run([{ type: 'input', input: 'liberation' }]);
  assert.equal(result.state.sequence, 6);
  assert.equal(settleCharacterDamage(1604, result.events).hits[0].input.attribute, 2000);
  assert.equal(createBattle({ character: 1604, equipment: {} }).observe().sequence, 0);
});

test('声明谐度破坏保留五名角色的连招和空中状态，仅记录假设与装备触发', () => {
  for (const character of [1102, 1302, 1404, 1503, 1604]) {
    for (const input of ['basicAttack', 'jump'] as const) {
      const battle = createBattle({ character, equipment: { weapon: 相位涟漪(1) } });
      assert.ok(battle.input(input).ok);
      const before = battle.observe();
      assert.ok(!('tuneBreak' in before.inputs));
      for (const name of ['谐度破坏', '谐度破坏技', 'tuneBreak']) {
        assert.ok(!(name in before.actions));
        assert.deepEqual(battle.blocked(name), { type: 'unknown_action' });
        assert.equal(battle.execute(name).ok, false);
      }
      const result = battle.run([{ type: 'tuneBreak' }]);
      assert.ok(result.ok);
      assert.deepEqual(result.events, [
        [
          { type: 'tuneBreak', source: character },
          { type: 'equipment', source: '相位涟漪', stacks: 1, seconds: 14 },
        ],
      ]);
      assert.deepEqual(result.state, { ...before, equipment: { stacks: { 相位涟漪: 1 } } });
      assert.deepEqual(battle.record().assumptions, [{ type: 'tuneBreak', step: 2 }]);
    }
  }
});

test('显式谐度破坏仅调用前台角色的状态变化', () => {
  const model: CharacterModel = {
    ...reactionModel,
    onTuneBreak: () => ({ removeStates: ['ground'], states: [{ name: 'air' }] }),
  };
  for (const active of [true, false]) {
    const b = startBattle(model, { character: 1, active, states: ['ground'] });
    const result = b.run([{ type: 'tuneBreak' }]);
    assert.equal(result.ok, active);
    assert.deepEqual(result.state.states, [active ? 'air' : 'ground']);
  }
});

test('后台声明谐度破坏失败且不写入回放', () => {
  const battle = createBattle({ character: 1604, active: false, equipment: { weapon: 相位涟漪(1) } });
  const before = battle.observe();
  const result = battle.run([{ type: 'tuneBreak' }]);
  assert.equal(result.ok, false);
  assert.deepEqual(result.reason, { type: 'off_field' });
  assert.deepEqual(result.state, before);
  assert.deepEqual(battle.record().steps, []);
});
