import { test } from 'node:test';
import assert from 'node:assert/strict';
import { 无归的谬误 } from '../echoes/无归的谬误/index.ts';
import { createBattle, settleCharacterDamage, 无常凶鹭, 相位涟漪, type BattleEvent } from '../index.ts';
import { startBattle } from './battle.ts';
import type { Equipment } from './equipment.ts';
import type { CharacterModel } from './model.ts';
import { settleDamage } from './settlement.ts';

type Change = Extract<BattleEvent, { type: 'resource' }>;
const changes = (events: readonly BattleEvent[], kind: string) =>
  events.filter((event): event is Change => event.type === 'resource' && event.kind === kind);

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
