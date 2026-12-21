import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanhua } from '../characters/1_0/散华/index.ts';
import { mortefi } from '../characters/1_0/莫特斐/index.ts';
import { verina } from '../characters/1_0/维里奈/index.ts';
import { jinhsi } from '../characters/1_1/今汐/index.ts';
import { 无常凶鹭 } from '../echoes/无常凶鹭/index.ts';
import { startBattle } from './battle.ts';
import type { CharacterModel } from './model.ts';
import { settleDamage } from './settlement.ts';
import { startTeam } from './team.ts';

const party = [{ character: mortefi.id }, { character: sanhua.id }, { character: verina.id }];
const basic = { type: 'input', input: 'basicAttack' } as const;
const liberation = { type: 'input', input: 'liberation' } as const;

test('动作、逐击和独立追击取各自属性结算，今汐按实际属性积累韶光', () => {
  const owner: CharacterModel = {
    ...sanhua,
    actions: [
      {
        id: 'mixed',
        input: 'basicAttack',
        node: 1,
        damageType: 'basic',
        hits: [11, 11],
        element: 'spectro',
        hitElements: { 1: 'havoc' },
      },
    ],
    hitEnergy: { 11: 0 },
    resolve: s => ({ ...sanhua.resolve(s), basicAttack: 'mixed' }),
    modifiers: () => [
      { source: 'resist', stat: 'havocResistance', value: -0.1 },
      { source: 'amp', stat: 'aeroAmplification', value: 0.3 },
    ],
    onComplete: () => [
      { source: 'air', node: 1, damageType: 'basic', element: 'aero', attackMultiplier: 1 },
      { source: 'default', node: 1, damageType: 'basic', attackMultiplier: 1 },
    ],
  };
  const team = startTeam([{ character: owner.id }, { character: jinhsi.id }, party[2]], id =>
    id === owner.id
      ? { model: owner, element: 'electro' }
      : { model: id === jinhsi.id ? jinhsi : verina, element: 'spectro' },
  );
  const result = team.act(basic);
  assert.ok(result.ok);
  assert.equal(team.observe(jinhsi.id).resources.韶光.value, 4);
  const setup = {
    level: 90,
    attack: 100,
    critRate: 0,
    critDamage: 1.5,
    skillLevels: { 1: 1 },
    spectroBonus: 0.11,
    havocBonus: 0.22,
    aeroBonus: 0.33,
    electroBonus: 0.44,
    enemy: {
      id: 'enemy',
      level: 90,
      spectroResistance: 0.1,
      havocResistance: 0.2,
      aeroResistance: 0.3,
      electroResistance: 0.4,
    },
  };
  const rates = { 1: { 11: [10000] } };
  const damage = settleDamage(owner.id, rates, [result.events], setup, 'electro');
  assert.deepEqual(damage.unresolved, []);
  assert.deepEqual(
    damage.hits.map(({ input }) => [input.bonus, input.resistance, input.amplification ?? 0]),
    [
      [0.11, 0.1, 0],
      [0.22, 0.1, 0],
      [0.33, 0.3, 0.3],
      [0.44, 0.4, 0],
    ],
  );
  const missing = settleDamage(
    owner.id,
    rates,
    [result.events],
    { ...setup, enemy: { ...setup.enemy, havocResistance: undefined } },
    'electro',
  );
  assert.equal(missing.hits.length, 3);
  assert.deepEqual(
    missing.unresolved.map(item => item.reason),
    ['missing_resistance'],
  );
  assert.equal(missing.totalExpected, null);
});

test('普攻加成提升汇总面板、装备和队友来源，保留属性、通用加成和其他类型原值', () => {
  const owner: CharacterModel = {
    ...sanhua,
    modifiers: () => [
      { source: 'chain', stat: 'basicBonusIncrease', value: 0.4 },
      { source: 'all', stat: 'damageBonus', value: 0.05 },
    ],
    onComplete: () => [
      { source: 'follow', node: 1, damageType: 'basic', attackMultiplier: 1 },
      { source: 'other', node: 1, damageType: 'heavy', attackMultiplier: 1 },
    ],
  };
  const ally: CharacterModel = {
    ...mortefi,
    onCast: a =>
      a.swap === 'out'
        ? { buffs: [{ source: 'team', stat: 'basicBonus', value: 0.12, scope: 'team', seconds: 10 }] }
        : {},
  };
  const weapon = {
    source: 'gear',
    version: '1',
    dataVersion: '1',
    id: 1,
    rank: 1,
    passive: true,
    stat: 'basicBonus',
    value: 0.08,
  } as const;
  const team = startTeam([party[0], { ...party[1], equipment: { weapon } }, party[2]], id => ({
    model: id === owner.id ? owner : id === ally.id ? ally : verina,
  }));
  const step = team.swap(owner.id, 'normal');
  assert.ok(step.ok);
  const result = settleDamage(
    owner.id,
    { 1: { 1102002001: [10000] } },
    [step.events],
    {
      level: 90,
      attack: 100,
      critRate: 0,
      critDamage: 1.5,
      skillLevels: { 1: 1 },
      glacioBonus: 0.3,
      typeBonus: { basic: 0.1, heavy: 0.2 },
      enemy: { id: 'enemy', level: 90, glacioResistance: 0 },
    },
    'glacio',
  );
  assert.deepEqual(result.unresolved, []);
  assert.deepEqual(
    result.hits.map(h => Number(h.input.bonus?.toFixed(6))),
    [0.77, 0.77, 0.55],
  );
});

test('同一步普攻后独立施放声骸再自动收招，每段只结算一次，禁止循环、换人和第三段派生', () => {
  const caster: CharacterModel = {
    ...sanhua,
    actions: [
      { id: 'burst', input: 'basicAttack', node: 3, damageType: 'basic', hits: [11, 11] },
      {
        id: 'photo',
        input: 'resonanceSkill',
        node: 7,
        damageType: 'echo',
        hits: [12],
        echoCast: true,
        cost: { resource: '透视', amount: 1 },
      },
      { id: 'end', input: 'liberation', node: 3, damageType: 'echo', hits: [13] },
      { id: 'other', input: 'heavyAttack', node: 1, damageType: 'heavy', hits: [14] },
      { id: 'exit', input: 'swapOut', swap: 'out', hits: [] },
    ],
    hitEnergy: { 11: 100, 12: 200, 13: 300, 14: 400 },
    initialResources: () => ({ 透视: 1 }),
    resolve: s => ({
      ...sanhua.resolve(s),
      basicAttack: 'burst',
      resonanceSkill: 'photo',
      liberation: 'end',
      heavyAttack: 'other',
      swapOut: 'exit',
    }),
    actionAfterFinish: (a, s) =>
      a.id === 'burst' ? 'photo' : a.id === 'photo' && !s.resources.透视.value ? 'end' : undefined,
  };
  const observer: CharacterModel = {
    ...mortefi,
    onAllyCast: c =>
      c.echoCast ? { hits: [{ source: 'reaction', node: 3, damageType: 'echo', attackMultiplier: 1 }] } : undefined,
  };
  for (const timed of [false, true]) {
    const step = { ...basic, ...(timed && { hitOffsetsMs: [0, 100] }) };
    const solo = startBattle(caster, party[1]);
    const result = solo.run([step]);
    assert.ok(result.ok);
    assert.deepEqual(solo.record().steps, [step]);
    assert.equal(result.state.resources.resonance.value, 7);
    assert.equal(result.state.resources.透视.value, 0);
    const team = startTeam([party[1], party[0], party[2]], id => ({
      model: id === caster.id ? caster : id === observer.id ? observer : verina,
    }));
    const r = team.act(step);
    assert.ok(r.ok);
    const events = team.trace.flatMap(s => s.events);
    assert.deepEqual(
      events.filter(e => e.type === 'cast' || e.type === 'hit').map(e => e.action),
      ['burst', 'burst', 'burst', 'photo', 'reaction', 'photo', 'end', 'end'],
    );
    assert.deepEqual(
      events.flatMap(e => (e.type === 'cast' && e.echoCast ? [e.action] : [])),
      ['photo'],
    );
    assert.deepEqual(
      team.trace.filter(s => s.character === caster.id).flatMap(s => s.events),
      r.events,
    );
    assert.equal(team.observe(verina.id).resources.resonance.value, 3.5);
  }
  for (const last of ['burst', 'exit', 'other']) {
    const invalid: CharacterModel = {
      ...caster,
      actionAfterFinish: (a, s) => (a.id === 'end' ? last : caster.actionAfterFinish?.(a, s)),
    };
    assert.throws(() => startBattle(invalid, party[1]).run([basic]), /invalid_finish_action/);
  }
  for (const first of ['burst', 'exit', 'unknown']) {
    assert.throws(
      () => startBattle({ ...caster, actionAfterFinish: () => first }, party[1]).run([basic]),
      /invalid_finish_action/,
    );
  }
});

test('时停内单发过载封顶，在回能和命中后自动收招一次，仅收招触发队友', () => {
  const owner: CharacterModel = {
    ...sanhua,
    timeStopState: 'field',
    actions: [
      { id: 'open', input: 'liberation', hits: [], enter: 'field' },
      {
        id: 'shot',
        input: 'basicAttack',
        continuation: true,
        node: 3,
        damageType: 'basic',
        hits: [11],
        gainPerHit: { resource: '透视', amount: 1 },
      },
      { id: 'finish', input: 'heavyAttack', node: 3, damageType: 'basic', hits: [12] },
    ],
    resolve: s => ({ ...sanhua.resolve(s), liberation: 'open', basicAttack: 'shot', heavyAttack: 'finish' }),
    onCast: a => (a.id === 'finish' ? { removeStates: ['field'] } : {}),
    hitEnergy: { 11: 100, 12: 200 },
    actionAfterFinish: (a, s) => (a.id === 'shot' && s.resources.透视.value === 2 ? 'finish' : undefined),
  };
  const ally: CharacterModel = {
    ...mortefi,
    coordinatedAttack: t =>
      t.type === 'hit'
        ? {
            group: 'follow',
            cooldown: 1,
            hits: [{ source: 'follow', node: 1, damageType: 'basic', attackMultiplier: 1, coordinated: true }],
          }
        : undefined,
  };
  const steps = [liberation, basic, basic];
  const solo = startBattle(owner, party[1]);
  const result = solo.run(steps);
  assert.ok(result.ok);
  assert.deepEqual(solo.record().steps, steps);
  assert.equal(result.state.resources.resonance.value, 4);
  assert.deepEqual(
    result.events[2].filter(e => e.type === 'cast' || e.type === 'hit').map(e => e.action),
    ['shot', 'shot', 'finish', 'finish'],
  );
  for (const timed of [false, true]) {
    const team = startTeam([party[1], party[0], party[2]], id => ({
      model: id === owner.id ? owner : id === ally.id ? ally : verina,
    }));
    assert.ok(team.act(liberation).ok);
    assert.ok(team.act(basic).ok);
    assert.ok(team.observe(owner.id).states.includes('field'));
    const end = team.act({ ...basic, ...(timed && { hitOffsetsMs: [100] }) });
    assert.ok(end.ok);
    assert.ok(!team.observe(owner.id).states.includes('field'));
    assert.deepEqual(
      team.trace
        .flatMap(s => s.events)
        .filter(e => e.type === 'hit')
        .map(e => e.action),
      ['shot', 'shot', 'finish', 'follow'],
    );
  }
});

test('队友刷新后台周期时可从首跳重算，覆盖时不补旧周期，普通刷新保持进度', () => {
  const owner: CharacterModel = {
    ...sanhua,
    periodicDamage: [
      { state: 'tower', count: 3, interval: 1, hit: () => ({ source: 'tower', node: 8, outroMultiplier: 1 }) },
    ],
    onAllyCast: cast => ({ states: [{ name: 'tower', seconds: 3, resetTicks: cast.castInput === 'basicAttack' }] }),
  };
  const team = startTeam(party, id => ({ model: id === owner.id ? owner : id === mortefi.id ? mortefi : verina }));
  const remaining = () => team.observe(owner.id).periodicDamage?.[0].remaining;
  assert.ok(team.act(basic).ok);
  assert.ok(team.tick(owner.id, 'tower').ok);
  assert.equal(remaining(), 2);
  assert.ok(team.act(liberation).ok);
  assert.equal(remaining(), 2);
  assert.ok(team.act(basic).ok);
  assert.equal(remaining(), 3);
  assert.ok(team.tick(owner.id, 'tower').ok);
  assert.ok(team.expire(owner.id, 'tower').ok);
  assert.equal(team.trace.flatMap(s => s.events).filter(e => e.type === 'outroHit').length, 4);
});

test('周期扣费耗尽耐力时自动收招，单人和队伍都只记一次，理想轴仍按输入松手', () => {
  const owner: CharacterModel = {
    ...sanhua,
    actions: [
      { id: 'guard', input: 'heavyAttack', hits: [], staminaCost: 20, enter: 'held' },
      { id: 'step', input: 'dodge', hits: [], staminaCost: 20 },
      {
        id: 'release',
        input: 'basicAttack',
        node: 1,
        damageType: 'basic',
        hits: [11],
        consumeState: 'held',
        hitGains: { 0: { resource: '透视', amount: 1, estimate: { method: 'gauge_reading', source: 'test' } } },
      },
      { id: 'second', input: 'basicAttack', node: 1, damageType: 'basic', hits: [12] },
    ],
    hitEnergy: { 11: 200, 12: 100 },
    resolve: s => ({
      ...sanhua.resolve(s),
      heavyAttack: 'guard',
      dodge: 'step',
      basicAttack: s.previous === 'release' ? 'second' : 'release',
    }),
    actionAfterFinish: (a, s) =>
      (a.id === 'step' || a.id === 'guard') && s.stamina === 0 && s.states.has('held') ? 'release' : undefined,
    periodicResources: [
      { state: 'held', interval: 1, staminaCost: 30, enabled: s => s.states.has('held'), onExhaustion: 'release' },
    ],
  };
  const guard = { type: 'input', input: 'heavyAttack' } as const;
  const tick = { type: 'periodicTick', state: 'held' } as const;
  for (const stamina of [45, 50]) {
    const options = { character: owner.id, stamina };
    const solo = startBattle(owner, options);
    const result = solo.run([guard, tick]);
    assert.ok(result.ok);
    assert.deepEqual(solo.record().steps, [guard, tick]);
    assert.deepEqual(result.estimates[0].uses, [{ step: 2, amount: 1 }]);
    assert.equal(result.state.stamina, 0);
    assert.equal(result.state.inputs.basicAttack, 'second');
    assert.equal(result.state.resources.resonance.value, 2);
    assert.ok(!result.state.states.includes('held'));
    assert.ok(!solo.run([tick]).ok);
    const team = startTeam([options, party[0], party[2]], id => ({
      model: id === owner.id ? owner : id === mortefi.id ? mortefi : verina,
    }));
    assert.ok(team.act(guard).ok);
    const end = team.act(tick);
    assert.ok(end.ok);
    assert.deepEqual(
      end.events.filter(e => e.type === 'cast').map(e => e.action),
      ['release'],
    );
    assert.deepEqual(
      team.trace.filter(s => s.character === owner.id).flatMap(s => s.events),
      result.events.flat(),
    );
    assert.equal(team.observe(verina.id).resources.resonance.value, 1);
    assert.equal(team.observe(owner.id).inputs.basicAttack, 'second');
  }
  for (const stamina of [undefined, 51]) {
    const solo = startBattle(owner, { character: owner.id, stamina });
    assert.ok(solo.input('heavyAttack').ok);
    assert.equal(solo.run([tick]).ok, stamina !== undefined);
    assert.ok(solo.observe().states.includes('held'));
    assert.ok(solo.input('basicAttack').ok);
    assert.equal(solo.observe().inputs.basicAttack, 'second');
  }
  for (const stamina of [20, 40]) {
    const solo = startBattle(owner, { character: owner.id, stamina });
    assert.ok(solo.input('heavyAttack').ok);
    if (stamina === 40) assert.ok(solo.input('dodge').ok);
    assert.equal(solo.observe().inputs.basicAttack, 'second');
  }
});

test('持续攻击耗尽耐力后按收招状态自动派生，单步记录并保留队伍逐击顺序', () => {
  const owner: CharacterModel = {
    ...sanhua,
    actions: [
      {
        id: 'channel',
        input: 'heavyAttack',
        node: 1,
        damageType: 'heavy',
        hits: [11],
        hold: { min: 1, max: 8, damageId: 11, finisherHits: 0, onExhaustion: 'basicAttack' },
        staminaCost: 5,
        staminaPerExtraHit: 5,
      },
      {
        id: 'land',
        input: 'basicAttack',
        node: 1,
        damageType: 'heavy',
        hits: [12],
        staminaCost: 30,
        staminaCostAllowExhaustion: true,
        hitGains: { 0: { resource: '透视', amount: 1, estimate: { method: 'gauge_reading', source: 'test' } } },
      },
    ],
    hitEnergy: { 11: 100, 12: 200 },
    resolve: s => ({
      ...sanhua.resolve(s),
      heavyAttack: 'channel',
      basicAttack: s.states.has('held') ? 'land' : 'other',
    }),
    onFinish: action => (action.id === 'channel' ? { states: [{ name: 'held' }] } : { removeStates: ['held'] }),
  };
  const command = { type: 'execute', action: 'channel', holdHits: 4 } as const;
  const options = { character: owner.id, stamina: 20 };
  const solo = startBattle(owner, options);
  assert.equal(solo.run([{ ...command, holdHits: 5 }]).ok, false);
  assert.equal(solo.observe().stamina, 20);
  const result = solo.run([command]);
  assert.ok(result.ok);
  assert.deepEqual(
    result.events[0].filter(e => e.type === 'cast').map(e => e.action),
    ['channel', 'land'],
  );
  assert.deepEqual(solo.record().steps, [command]);
  assert.deepEqual(result.estimates[0].uses, [{ step: 1, amount: 1 }]);
  assert.equal(result.state.stamina, 0);
  assert.equal(result.state.resources.resonance.value, 6);
  assert.ok(!result.state.states.includes('held'));
  for (const stamina of [undefined, 21]) {
    const partial = startBattle(owner, { ...options, stamina });
    assert.ok(partial.run([command]).ok);
    assert.ok(partial.observe().states.includes('held'));
    assert.ok(partial.input('basicAttack').ok);
    assert.equal(partial.observe().stamina, stamina === undefined ? undefined : 0);
  }
  for (const timed of [true, false]) {
    const team = startTeam([options, party[0], party[2]], id => ({
      model: id === owner.id ? owner : id === mortefi.id ? mortefi : verina,
    }));
    const step = team.act({ ...command, ...(timed && { hitOffsetsMs: [0, 250, 500, 750] }) });
    assert.ok(step.ok);
    const events = team.trace.filter(s => s.character === owner.id).flatMap(s => s.events);
    assert.deepEqual(events, step.events);
    assert.deepEqual(
      events.filter(e => e.type === 'hit').map(e => e.damageId),
      [11, 11, 11, 11, 12],
    );
    assert.equal(team.observe(verina.id).resources.resonance.value, 3);
  }
});

test('固定直伤保留伤害类型、命中反应与协同攻击，独立于角色面板、技能等级和目标减免', () => {
  const caster: CharacterModel = {
    ...sanhua,
    actions: sanhua.actions.map(action =>
      action.input === 'dodge'
        ? { id: '闪避', input: 'dodge', node: 7, damageType: 'basic', hits: [], fixedDamage: 666, staminaCost: 20 }
        : action,
    ),
    onHit: action => (action.id === '闪避' ? { states: [{ name: 'marked' }] } : {}),
    modifiers: () => [{ source: 'damage', stat: 'amplification', value: 1 }],
  };
  const team = startTeam(
    [
      party[0],
      {
        ...party[1],
        stamina: 20,
        equipment: {
          weapon: {
            id: 1,
            rank: 1,
            source: 'test',
            version: '1',
            dataVersion: '1',
            hitTypes: ['basic'],
            stat: 'basicBonus',
            value: 1,
          },
        },
      },
      party[2],
    ],
    id => (id === caster.id ? { model: caster, element: 'fusion' } : { model: id === mortefi.id ? mortefi : verina }),
  );
  assert.ok(team.act(liberation).ok);
  assert.ok(team.swap(caster.id, 'intro').ok);
  const start = team.trace.length;
  assert.equal(team.act({ type: 'input', input: 'dodge', hitOffsetsMs: [] }).ok, false);
  const result = team.act({ type: 'input', input: 'dodge', hitOffsetsMs: [80] });
  assert.ok(result.ok);
  const hit = result.events.find(e => e.type === 'hit');
  assert.ok(hit && 'fixedDamage' in hit);
  assert.equal(hit.rateSource, 'fixed');
  assert.equal(hit.damageId, undefined);
  assert.equal(hit.element, 'fusion');
  assert.equal(hit.damageType, 'basic');
  assert.equal(hit.node, 7);
  assert.equal(hit.offsetMs, 80);
  assert.deepEqual(hit.modifiers, []);
  assert.ok(!result.events.some(e => e.type === 'resource' && e.kind === 'hit'));
  const state = team.observe(caster.id);
  assert.equal(state.stamina, 0);
  assert.ok(state.states.includes('marked'));
  assert.equal(state.equipment?.stacks.test, 1);
  assert.ok(
    team
      .traceSince(start)
      .some(step => step.character === mortefi.id && step.events.some(e => e.type === 'hit' && e.coordinated)),
  );
  const setup = {
    attack: 3300,
    level: 90,
    critRate: 1,
    critDamage: 3,
    fusionBonus: 1,
    typeBonus: { basic: 2 },
    amplification: 2,
    independentMultipliers: [2],
    skillLevels: {},
    enemy: { id: 'enemy', level: 120, fusionResistance: 0.9 },
  };
  const value = settleDamage(caster.id, {}, [result.events], setup, 'fusion');
  assert.deepEqual(value.unresolved, []);
  assert.equal(value.hits.length, 1);
  assert.equal(value.hits[0].damage.critRate, 0);
  assert.equal(value.hits[0].damage.nonCrit, 666);
  assert.equal(value.totalExpected, 666);
  assert.equal(settleDamage(mortefi.id, {}, [result.events], setup, 'fusion').totalExpected, null);
});

test('暴击溢出按命中时面板、角色、装备与队伍总和分档转换，必暴不额外贡献暴击', () => {
  const owner: CharacterModel = {
    ...sanhua,
    actions: sanhua.actions.map(a => (a.input === 'swapIn' ? { ...a, critical: true } : a)),
    modifiers: () => [
      { source: 'first', stat: 'critRateOverflow', threshold: 1, value: 2, cap: 1 },
      { source: 'second', stat: 'critRateOverflow', threshold: 1.5, value: 2, cap: 0.5 },
      { source: 'owner', stat: 'critRate', value: 0.4 },
    ],
  };
  const ally: CharacterModel = {
    ...mortefi,
    onCast: a =>
      a.swap === 'out'
        ? {
            buffs: [{ source: 'team', stat: 'critRate', value: 0.1, scope: 'team', seconds: 10 }],
          }
        : {},
  };
  const team = startTeam(
    [
      party[0],
      {
        ...party[1],
        equipment: {
          weapon: {
            source: 'gear',
            version: '1',
            dataVersion: '1',
            id: 1,
            rank: 1,
            passive: true,
            stat: 'critRate',
            value: 0.1,
          },
        },
      },
      party[2],
    ],
    id => ({ model: id === owner.id ? owner : id === ally.id ? ally : verina }),
  );
  const hit = team.swap(owner.id, 'normal');
  assert.ok(hit.ok);
  for (const [critRate, expected] of [
    [0.3, 1.5],
    [0.4, 1.5],
    [0.8, 2.3],
    [0.9, 2.5],
    [1, 2.7],
    [1.5, 3],
  ]) {
    const result = settleDamage(
      owner.id,
      { 1: { 1102002001: [10000] } },
      [hit.events],
      {
        level: 90,
        attack: 100,
        critRate,
        critDamage: 1.5,
        skillLevels: { 1: 1 },
        enemy: { id: 'enemy', level: 90, glacioResistance: 0 },
      },
      'glacio',
    );
    assert.equal(result.hits[0].damage.critRate, 1);
    assert.ok(Math.abs(result.hits[0].input.critDamage - expected) < 1e-9);
  }
});

test('开场资源上限同时读取战前模态与已解锁固有技能，显式起点与默认起点共用上限', () => {
  const owner: CharacterModel = {
    ...mortefi,
    passives: ['expand'],
    resonanceModes: ['first', 'second'],
    resources: { ...mortefi.resources, gauge: 4 },
    resourceMax(name, _sequence, _states, mode, passives) {
      if (name !== 'gauge') return;
      if (mode === 'second') return passives.has('expand') ? 4 : 1;
      return passives.has('expand') ? 10 : 4;
    },
  };
  for (const [resonanceMode, base, expanded] of [
    [undefined, 4, 10],
    ['second', 1, 4],
  ] as const) {
    const options = { character: owner.id, resonanceMode };
    const resources = { gauge: expanded };
    assert.equal(startBattle(owner, options).observe().resources.gauge.max, base);
    assert.throws(() => startBattle(owner, { ...options, resources }), /invalid_resource/);
    assert.throws(() => startBattle({ ...owner, initialResources: () => resources }, options), /invalid_resource/);
    const team = startTeam([party[1], { ...options, passives: ['expand'], resources }, party[2]], id => ({
      model: id === owner.id ? owner : id === sanhua.id ? sanhua : verina,
    }));
    assert.equal(team.observe(owner.id).resources.gauge.max, expanded);
    assert.equal(team.observe(owner.id).resources.gauge.value, expanded);
  }
});

test('已验证的开场状态恢复前台与全队增益，首击立即生效且不产生施放或交接', () => {
  const owner: CharacterModel = {
    ...mortefi,
    resources: { ...mortefi.resources, zoom: 4 },
    validInitialState: s => s.states.has('zoom') === s.resources.zoom.value > 0,
    initialBuffs: s => [
      ...(s.states.has('zoom')
        ? [
            {
              source: 'zoom',
              stat: 'echoCritDamage',
              value: s.resources.zoom.value * 0.1,
              scope: 'active',
              untilState: 'zoom',
            } as const,
          ]
        : []),
      ...(s.sequence >= 2 && s.states.has('recall')
        ? [{ source: 'chain', stat: 'echoBonus', value: 0.4, scope: 'team', untilState: 'recall' } as const]
        : []),
    ],
  };
  const options = { character: owner.id, sequence: 2, states: ['zoom', 'recall'], resources: { zoom: 4 } };
  assert.throws(() => startBattle(owner, { ...options, states: [] }), /invalid_state/);
  const solo = startBattle(owner, options);
  const replay = startBattle(owner, solo.record().initial);
  assert.equal(solo.record().steps.length, 0);
  assert.equal(solo.record().openingEvents?.length, 2);
  assert.deepEqual(replay.observe().buffs, solo.observe().buffs);
  const team = startTeam([{ ...party[1], equipment: { echo: 无常凶鹭(5) } }, options, party[2]], id => ({
    model: id === owner.id ? owner : id === sanhua.id ? sanhua : verina,
  }));
  assert.deepEqual(
    team.trace.map(s => [s.character, s.events.map(e => e.type)]),
    [[owner.id, ['buff', 'buff']]],
  );
  const first = team.act({ type: 'execute', action: '无常凶鹭' });
  assert.ok(first.ok);
  const hit = first.events.find(e => e.type === 'echoHit');
  assert.ok(hit?.modifiers.some(m => m.stat === 'echoCritDamage' && m.value === 0.4));
  assert.ok(hit?.modifiers.some(m => m.source === 'chain' && m.value === 0.4));
  assert.ok(team.expire(owner.id, 'zoom').ok);
  assert.deepEqual(
    team.observe(owner.id).buffs.map(b => b.source),
    ['chain'],
  );
  assert.ok(team.expire(owner.id, 'recall').ok);
  assert.deepEqual(team.observe(owner.id).buffs, []);
});

test('固有技能的开场资源在后台同样生效，显式起点优先且仍校验上限', () => {
  const owner: CharacterModel = {
    ...mortefi,
    passives: ['opening'],
    resources: { ...mortefi.resources, gauge: 24 },
    initialResources: ({ passives }) => (passives.has('opening') ? { gauge: 10 } : undefined),
  };
  const initial = { character: owner.id, passives: ['opening'] };
  const solo = startBattle(owner, initial);
  assert.equal(solo.observe().resources.gauge.value, 10);
  assert.deepEqual(solo.record().initial.resources, { gauge: 10 });
  const team = startTeam([party[1], initial, party[2]], id => ({
    model: id === owner.id ? owner : id === sanhua.id ? sanhua : verina,
  }));
  assert.equal(team.observe(owner.id).resources.gauge.value, 10);
  assert.ok(team.swap(owner.id, 'normal').ok);
  assert.equal(team.observe(owner.id).resources.gauge.value, 10);
  assert.equal(startBattle(owner, party[0]).observe().resources.gauge.value, 0);
  assert.equal(startBattle(owner, { ...initial, resources: { gauge: 0 } }).observe().resources.gauge.value, 0);
  assert.throws(() => startBattle({ ...owner, initialResources: () => ({ gauge: 25 }) }, initial), /invalid_resource/);
});

test('角色声骸伤害按技能节点取倍率，与装备声骸共享加成与加深，普通命中不受益', () => {
  const owner: CharacterModel = {
    ...sanhua,
    actions: sanhua.actions.map(a => (a.id === '普攻第一段' ? { ...a, node: 3, damageType: 'echo', hits: [11] } : a)),
    onCast: a =>
      a.id === '普攻第一段'
        ? {
            buffs: [
              { source: 'bonus', stat: 'echoBonus', value: 0.25, scope: 'self', seconds: 10 },
              { source: 'zoom', stat: 'echoCritDamage', value: 0.1, scope: 'active', seconds: 10 },
            ],
          }
        : {},
    modifiers: a => (a.damageType === 'echo' ? [{ source: 'amp', stat: 'echoAmplification', value: 0.8 }] : []),
  };
  const battle = startBattle(owner, { character: owner.id, equipment: { echo: 无常凶鹭(5) } });
  const first = battle.input('basicAttack');
  const next = battle.input('basicAttack');
  const echo = battle.execute('无常凶鹭');
  assert.ok(first.ok && next.ok && echo.ok);
  assert.ok(!first.events.some(e => e.type === 'cast' && e.echoCast));
  const result = settleDamage(
    owner.id,
    { 3: { 11: [10000, 12500] }, 1: { 1102002001: [10000] } },
    [first.events, next.events, echo.events],
    {
      level: 90,
      attack: 100,
      critRate: 0,
      critDamage: 1.5,
      skillLevels: { 1: 1, 3: 2 },
      enemy: { id: 'enemy', level: 90, glacioResistance: 0, havocResistance: 0 },
    },
    'glacio',
  );
  assert.deepEqual(result.unresolved, []);
  assert.deepEqual(
    result.hits.map(h => h.input.critDamage),
    [1.6, 1.5, 1.6],
  );
  assert.deepEqual(
    result.hits.map(({ skillLevel, input }) => [skillLevel, input.multiplier, input.bonus, input.amplification ?? 0]),
    [
      [2, 1.25, 0.25, 0.8],
      [1, 1, 0, 0],
      [5, 3.1056, 0.25, 0.8],
    ],
  );
});

test('队友施放声骸按来源与名称识别，后台角色在首击前结算，拒绝施放不触发', () => {
  const owner: CharacterModel = {
    ...mortefi,
    onAllyCast({ origin, action, echoCast }, s) {
      if (!echoCast || s.active) return;
      const name = `${echoCast}:${action}`;
      if (s.states.has(name)) return;
      return {
        states: [{ name }],
        hits: [{ source: `${origin}:${name}`, node: 3, damageType: 'echo', damageId: 11 }],
      };
    },
  };
  const caster: CharacterModel = {
    ...sanhua,
    actions: sanhua.actions.map(a => (a.input === 'resonanceSkill' ? { ...a, echoCast: true } : a)),
  };
  const team = startTeam([party[0], ...party.slice(1).map(m => ({ ...m, equipment: { echo: 无常凶鹭(5) } }))], id => ({
    model: id === owner.id ? owner : id === caster.id ? caster : verina,
  }));
  assert.ok(team.swap(caster.id, 'normal').ok);
  const echo = { type: 'execute', action: '无常凶鹭' } as const;
  const before = team.observe(owner.id);
  assert.equal(team.act({ ...echo, holdHits: 0 }).ok, false);
  assert.deepEqual(team.observe(owner.id), before);
  const start = team.trace.length;
  assert.ok(team.act(echo).ok);
  assert.deepEqual(
    team.trace
      .slice(start)
      .flatMap(step =>
        step.events.flatMap(e =>
          e.type === 'cast' || e.type === 'hit' || e.type === 'echoHit' ? [[step.character, e.type, e.action]] : [],
        ),
      ),
    [
      [caster.id, 'cast', echo.action],
      [owner.id, 'hit', `${caster.id}:equipment:无常凶鹭`],
      [caster.id, 'echoHit', echo.action],
    ],
  );
  assert.ok(team.act({ type: 'input', input: 'resonanceSkill' }).ok);
  assert.ok(team.swap(verina.id, 'normal').ok);
  assert.ok(team.act(echo).ok);
  const hits = team.trace
    .flatMap(step => step.events)
    .filter(e => e.type === 'hit' && e.source === owner.id && e.damageType === 'echo');
  assert.deepEqual(
    hits.map(e => e.type === 'hit' && e.action),
    [`${caster.id}:equipment:无常凶鹭`, `${caster.id}:character:朔雪永冻`],
  );
});

test('队伍从实际配置读取属性，共享目标级别，热熔抗性只影响对应伤害', () => {
  const owner: CharacterModel = {
    ...mortefi,
    onCast: (_, s) => ({
      buffs: [
        {
          source: s.targetRank,
          seconds: 35,
          stat: 'fusionResistance',
          scope: 'team',
          value: -0.03 * s.partyElements.filter(e => e === 'fusion').length,
        },
      ],
    }),
  };
  const lookup = (id: number) => ({
    model: id === owner.id ? owner : id === sanhua.id ? sanhua : verina,
    element: id === verina.id ? ('spectro' as const) : ('fusion' as const),
  });
  const solo = startBattle(owner, party[0], undefined, 'fusion');
  assert.ok(solo.input('dodge').ok);
  assert.equal(solo.observe().buffs[0].source, 'overlord');
  assert.equal(solo.observe().buffs[0].value, -0.03);
  const team = startTeam([party[0], party[1], { ...party[2], targetRank: 'elite' }], lookup);
  assert.ok(team.act({ type: 'input', input: 'dodge' }).ok);
  assert.ok(team.swap(sanhua.id, 'normal').ok);
  const result = team.act(basic);
  assert.ok(result.ok);
  const hit = result.events.find(e => e.type === 'hit');
  assert.ok(hit?.damageId);
  assert.ok(hit.modifiers.some(m => m.source === 'elite' && m.value === -0.06));
  const setup = {
    level: 90,
    attack: 100,
    critRate: 0,
    critDamage: 1.5,
    skillLevels: { 1: 1 },
    enemy: { id: 'enemy', level: 90, fusionResistance: 0.1, glacioResistance: 0.1 },
  };
  for (const element of ['fusion', 'glacio'] as const) {
    const damage = settleDamage(sanhua.id, { 1: { [hit.damageId]: [10000] } }, [[hit]], setup, element);
    assert.ok(Math.abs(damage.hits[0].input.resistance - (element === 'fusion' ? 0.04 : 0.1)) < 1e-8);
  }
  assert.throws(
    () => startTeam([{ ...party[0], targetRank: 'elite' }, { ...party[1], targetRank: 'common' }, party[2]], lookup),
    /invalid_target_rank/,
  );
});

test('真正施放解放才触发后台协助，先于首击，按观察者记账且仅一次', () => {
  const owner: CharacterModel = {
    ...mortefi,
    validInitialState: () => true,
    onAllyCast: ({ castInput }, s) =>
      castInput === 'liberation' && !s.active && s.states.has('assist')
        ? {
            removeStates: ['assist'],
            hits: [1, 2].map(() => ({ source: 'follow', damageType: 'resonanceSkill', node: 7, attackMultiplier: 1 })),
          }
        : undefined,
  };
  const caster: CharacterModel = {
    ...sanhua,
    actions: sanhua.actions.map(a => (a.input === 'dodge' ? { ...a, castInput: 'liberation', preparation: true } : a)),
  };
  const team = startTeam([{ ...party[0], states: ['assist'] }, party[1], party[2]], id => ({
    model: id === owner.id ? owner : id === caster.id ? caster : verina,
  }));
  assert.ok(team.swap(caster.id, 'normal').ok);
  assert.ok(team.act({ type: 'input', input: 'dodge' }).ok);
  assert.ok(team.observe(owner.id).states.includes('assist'));
  const start = team.trace.length;
  assert.ok(team.act(liberation).ok);
  const events = team.trace
    .slice(start)
    .flatMap(step =>
      step.events.flatMap(e => (e.type === 'cast' || e.type === 'hit' ? [[step.character, e.type, e.action]] : [])),
    );
  assert.deepEqual(events, [
    [caster.id, 'cast', '焦瞑冻土'],
    [owner.id, 'hit', 'follow'],
    [owner.id, 'hit', 'follow'],
    [caster.id, 'hit', '焦瞑冻土'],
  ]);
  assert.ok(team.ready(caster.id, 'liberation').ok);
  assert.ok(team.act(liberation).ok);
  assert.equal(
    team.trace.flatMap(step => step.events).filter(e => e.type === 'hit' && e.action === 'follow').length,
    2,
  );
});

test('冲刺独立触发角色效果，受击脱离次数为全队共用，空中消耗但不触发闪避', () => {
  const owner: CharacterModel = {
    ...mortefi,
    validInitialState: () => true,
    onSprint: s => (s.active ? { states: [{ name: 'dash' }] } : undefined),
    onHitEscape(s) {
      const charge = ['one', 'two', 'three'].find(name => s.states.has(name));
      if (charge) return { removeStates: [charge] };
    },
  };
  const team = startTeam([{ ...party[0], states: ['one', 'two', 'three'] }, party[1], party[2]], id => ({
    model: id === owner.id ? owner : id === sanhua.id ? sanhua : verina,
  }));
  assert.ok(team.act({ type: 'sprint' }).ok);
  assert.ok(team.observe(owner.id).states.includes('dash'));
  const hit = { type: 'damageTaken' } as const;
  const own = team.act(hit);
  assert.ok(own.ok && own.events.some(e => e.type === 'dodgeSuccess'));
  assert.ok(team.swap(sanhua.id, 'normal').ok);
  assert.ok(team.act({ type: 'input', input: 'jump' }).ok);
  const air = team.act(hit);
  assert.ok(air.ok && !air.events.some(e => e.type === 'dodgeSuccess'));
  assert.ok(team.act({ type: 'input', input: 'land' }).ok);
  const ground = team.act(hit);
  assert.ok(ground.ok && ground.events.some(e => e.type === 'dodgeSuccess'));
  assert.equal(team.observe(sanhua.id).inputs.basicAttack, '闪避反击');
  assert.deepEqual(team.observe(owner.id).states, ['dash']);
  assert.equal(team.act(hit).ok, false);
});
