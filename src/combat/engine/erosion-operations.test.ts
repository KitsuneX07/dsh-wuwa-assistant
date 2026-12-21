import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanhua } from '../characters/1_0/散华/index.ts';
import { mortefi } from '../characters/1_0/莫特斐/index.ts';
import { verina } from '../characters/1_0/维里奈/index.ts';
import { startBattle } from './battle.ts';
import { EROSION, FRAZZLE, type CharacterModel, type StatusApplication } from './model.ts';
import { settleDamage } from './settlement.ts';
import { readLedger, startTeam } from './team.ts';

const basic = { type: 'input', input: 'basicAttack' } as const;
const dodge = { type: 'input', input: 'dodge' } as const;
const detonate = { resolve: true, consume: 1 } as const;
const starter = { character: sanhua.id, level: 90, targetStacks: { [EROSION]: 3 } };
const panel = {
  level: 90,
  attack: 100,
  critRate: 0,
  critDamage: 1.5,
  skillLevels: { 1: 1 },
  enemy: { id: 'enemy', level: 90, aeroResistance: 0.1 },
};

test('聚爆或集谐偏移开启同一个装备窗口，首次即奖励施加者，其他异常与震谐不触发', () => {
  const weapon = {
    id: 1,
    rank: 1,
    source: 'weapon',
    version: '1',
    dataVersion: '1',
    trigger: ['applyNegativeStatus', 'applyTuneShift'],
    appliedStatus: '聚爆效应',
    appliedTuneShift: '集谐·偏移',
    stat: 'liberationBonus',
    value: 0.36,
    seconds: 5,
    atMaxStatusBuff: { source: 'reward', stat: 'attackPercent', value: 0.24, seconds: 15 },
  } as const;
  const delayedAttack: CharacterModel['delayedAttack'] = [
    { state: 'strain', tick: () => ({ hits: [], effect: { tuneShift: '集谐·偏移' } }) },
    { state: 'rupture', tick: () => ({ hits: [], effect: { tuneShift: '震谐·偏移' } }) },
    { state: 'fusion', tick: () => ({ hits: [], effect: { negativeStatus: { name: '聚爆效应', stacks: 1 } } }) },
    { state: 'other', tick: () => ({ hits: [], effect: { negativeStatus: { name: '虚湮效应', stacks: 1 } } }) },
  ];
  for (const initial of ['strain', 'fusion']) {
    const t = startTeam(
      [{ character: sanhua.id, equipment: { weapon } }, { character: mortefi.id }, { character: verina.id }],
      id => ({ model: { ...(id === sanhua.id ? sanhua : id === mortefi.id ? mortefi : verina), delayedAttack } }),
    );
    const reward = (id: number) => t.observe(id).buffs.find(b => b.source === 'reward');
    assert.ok(t.tick(sanhua.id, 'rupture').ok);
    assert.ok(t.tick(sanhua.id, 'other').ok);
    assert.equal(reward(sanhua.id), undefined);
    assert.ok(t.tick(mortefi.id, 'strain').ok);
    assert.equal(reward(mortefi.id), undefined);
    const first = t.tick(sanhua.id, initial);
    assert.ok(first.ok);
    assert.deepEqual(
      first.events.filter(e => e.type === 'equipment' || e.type === 'buff').map(e => e.type),
      ['equipment', 'buff'],
    );
    assert.equal(reward(sanhua.id)?.value, 0.24);
    assert.ok(t.tick(mortefi.id, 'rupture').ok);
    assert.ok(t.tick(mortefi.id, 'other').ok);
    assert.equal(reward(mortefi.id), undefined);
    assert.ok(t.tick(mortefi.id, initial === 'strain' ? 'fusion' : 'strain').ok);
    assert.equal(reward(mortefi.id)?.seconds, 15);
    assert.ok(t.expire(sanhua.id, 'weapon').ok);
    assert.ok(t.tick(verina.id, 'strain').ok);
    assert.equal(reward(verina.id), undefined);
    assert.equal(reward(mortefi.id)?.value, 0.24);
  }
});

test('装备只按实际异常附加叠层，满层当次和后台队友后续附加都奖励施加者', () => {
  const model: CharacterModel = {
    ...sanhua,
    onCast: a => (a.input === 'dodge' ? { frazzle: { stacks: 2 }, erosion: { stacks: 1 } } : {}),
    delayedAttack: [
      {
        state: 'apply',
        tick: () => ({ hits: [], effect: { negativeStatus: { name: '虚湮效应', stacks: 1 } } }),
      },
    ],
  };
  const ally: CharacterModel = { ...mortefi, delayedAttack: model.delayedAttack };
  const equipment = {
    weapon: {
      id: 1,
      rank: 1,
      source: 'weapon',
      version: '1',
      dataVersion: '1',
      trigger: ['intro', 'applyNegativeStatus', 'applyFrazzle'],
      stat: 'liberationBonus',
      value: 0.08,
      seconds: 15,
      max: 3,
      atMaxStatusBuff: { source: 'reward', stat: 'damageBonus', value: 0.24, seconds: 15 },
    },
    sonata: {
      id: 2,
      pieces: 3,
      source: 'sonata',
      version: '1',
      dataVersion: '1',
      trigger: ['applyNegativeStatus'],
      appliedStatus: '虚湮效应',
      stat: 'attackPercent',
      value: 0.2,
      seconds: 5,
    },
  } as const;
  const team = startTeam([{ ...starter, equipment }, { character: ally.id }, { character: verina.id }], id => ({
    model: id === model.id ? model : id === ally.id ? ally : verina,
  }));
  const reward = (id: number) => team.observe(id).buffs.filter(b => b.source === 'reward');
  assert.ok(team.act({ type: 'targetState', state: '虚湮效应', active: true }).ok);
  assert.ok(team.act({ type: 'periodicTick', state: EROSION }).ok);
  assert.deepEqual(team.observe(model.id).equipment?.stacks, {});
  assert.ok(team.act(dodge).ok);
  assert.deepEqual(team.observe(model.id).equipment?.stacks, { weapon: 2 });
  assert.deepEqual(reward(model.id), []);
  assert.ok(team.tick(ally.id, 'apply').ok);
  assert.deepEqual(reward(ally.id), []);
  assert.ok(team.tick(model.id, 'apply').ok);
  assert.deepEqual(team.observe(model.id).equipment?.stacks, { weapon: 3, sonata: 1 });
  assert.deepEqual(
    reward(model.id).map(b => b.value),
    [0.24],
  );
  assert.ok(team.expire(model.id, 'sonata').ok);
  assert.ok(team.swap(verina.id, 'normal').ok);
  assert.ok(team.tick(ally.id, 'apply').ok);
  assert.ok(team.tick(ally.id, 'apply').ok);
  assert.deepEqual(
    reward(ally.id).map(b => b.value),
    [0.24],
  );
  assert.deepEqual(reward(verina.id), []);
  assert.deepEqual(team.observe(model.id).equipment?.stacks, { weapon: 3 });
  assert.ok(team.expire(model.id, 'weapon').ok);
  assert.equal(reward(ally.id).length, 1);
  assert.ok(team.expire(ally.id, 'reward').ok);
  assert.ok(team.tick(ally.id, 'apply').ok);
  assert.deepEqual(reward(ally.id), []);
});

test('多把满层武器只向实际施加者发放一次同名最高加成，变奏叠满本身不发放', () => {
  const weapon = (value: number) =>
    ({
      id: 1,
      rank: 1,
      source: 'weapon',
      version: '1',
      dataVersion: '1',
      trigger: ['intro'],
      stat: 'liberationBonus',
      value: 0.08,
      max: 1,
      seconds: 15,
      atMaxStatusBuff: { source: 'reward', stat: 'damageBonus', value, seconds: 15 },
    }) as const;
  const applier: CharacterModel = { ...sanhua, onCast: a => (a.input === 'dodge' ? { frazzle: { stacks: 1 } } : {}) };
  const team = startTeam(
    [
      { character: applier.id },
      { character: mortefi.id, equipment: { weapon: weapon(0.48) } },
      { character: verina.id, equipment: { weapon: weapon(0.24) } },
    ],
    id => ({ model: id === applier.id ? applier : id === mortefi.id ? mortefi : verina }),
  );
  assert.ok(team.swap(mortefi.id, 'intro').ok);
  assert.ok(team.swap(verina.id, 'intro').ok);
  assert.ok(!team.trace.flatMap(step => step.events).some(e => e.type === 'buff' && e.source === 'reward'));
  assert.ok(team.swap(applier.id, 'normal').ok);
  const result = team.act(dodge);
  assert.ok(result.ok);
  assert.deepEqual(
    result.events.flatMap(e => (e.type === 'buff' && e.source === 'reward' ? [e.value] : [])),
    [0.48],
  );
});

test('按顺序立即结算、扣层与再附加，空目标不跳，清空和不扣层结算互相独立', () => {
  const model: CharacterModel = {
    ...sanhua,
    onCast(a) {
      if (a.input === 'dodge')
        return { erosionLimit: { source: 'limit', stacks: 3 }, erosion: [detonate, { stacks: 2 }] };
      if (a.input === 'resonanceSkill') return { erosion: [{ stacks: 3 }, { resolve: true, consume: 0 }] };
      if (a.input === 'heavyAttack') return { erosion: { clear: true } };
      return { erosion: detonate };
    },
  };
  const b = startBattle(model, starter);
  const first = b.input('dodge');
  assert.ok(first.ok);
  assert.deepEqual(
    first.events.filter(e => e.type === 'erosion').map(e => [e.before, e.after]),
    [
      [3, 2],
      [2, 4],
    ],
  );
  const instant = first.events.find(e => e.type === 'erosionDamage');
  assert.ok(instant?.immediate);
  assert.equal(instant.stacks, 3);
  assert.equal(instant.nextIntervalSeconds, undefined);
  const second = b.input('resonanceSkill');
  assert.ok(second.ok);
  assert.equal(second.events.find(e => e.type === 'erosionDamage')?.stacks, 6);
  assert.equal(b.observe().erosion?.stacks, 6);
  const clear = b.input('heavyAttack');
  assert.ok(clear.ok);
  assert.equal(b.observe().erosion, undefined);
  assert.ok(!clear.events.some(e => e.type === 'erosionDamage'));
  const bare = b.input('basicAttack');
  assert.ok(bare.ok);
  assert.ok(!bare.events.some(e => e.type === 'erosionDamage'));
  const last = startBattle(model, { ...starter, targetStacks: { [EROSION]: 1 } });
  assert.ok(last.input('basicAttack').ok);
  assert.equal(last.observe().erosion, undefined);
});

test('跨角色引爆按原施加者等级归属，先记命中，再记瞬结及扣层', () => {
  const model: CharacterModel = {
    ...sanhua,
    onCast: () => ({ targetModifiers: [{ source: 'amp', stat: 'erosionAmplification', value: 0.5, seconds: 20 }] }),
    onHit: () => ({ erosion: detonate }),
  };
  const team = startTeam(
    [
      { character: model.id, level: 80 },
      { character: mortefi.id, level: 90, targetStacks: { [EROSION]: 3 } },
      { character: verina.id },
    ],
    id => ({ model: id === model.id ? model : id === mortefi.id ? mortefi : verina, element: 'aero' }),
  );
  assert.ok(team.act(basic).ok);
  const trace = team.trace;
  const i = trace.findIndex(s => s.events.some(e => e.type === 'erosionDamage'));
  assert.equal(trace[i].character, mortefi.id);
  assert.ok(trace[i - 1].events.some(e => e.type === 'hit'));
  assert.ok(trace[i + 1].events.some(e => e.type === 'erosion' && e.after === 2));
  const instant = trace[i].events.find(e => e.type === 'erosionDamage');
  assert.equal(instant?.origin, model.id);
  assert.equal(instant?.level, 90);
  assert.equal(instant?.source, mortefi.id);
  const result = settleDamage(mortefi.id, {}, [trace[i].events], panel, 'aero');
  assert.ok(Math.abs((result.totalExpected ?? 0) - ((8280 * 1.5 * 190) / 379) * 0.9) < 1e-8);
  assert.equal(team.observe(model.id).erosion?.source, mortefi.id);
});

test('风蚀恰好到顶不触发，溢出每次附加仅引爆一次，先扣再加可连续引爆两次', () => {
  const model: CharacterModel = {
    ...sanhua,
    onCast: a =>
      a.input === 'dodge'
        ? {
            erosionLimit: { source: 'limit', stacks: 3 },
            erosionAtCap: { source: 'window', seconds: 30 },
            erosion: { stacks: 3 },
          }
        : a.input === 'basicAttack'
          ? { erosion: [detonate, { stacks: 2 }] }
          : { erosion: { stacks: 4 } },
  };
  const b = startBattle(model, starter);
  for (const [input, expected] of [
    ['dodge', []],
    ['basicAttack', [6, 6]],
    ['heavyAttack', [6]],
  ] as const) {
    const result = b.input(input);
    assert.ok(result.ok);
    assert.deepEqual(
      result.events.filter(e => e.type === 'erosionDamage').map(e => e.stacks),
      expected,
    );
    assert.equal(b.observe().erosion?.stacks, 6);
  }
});

test('逐击独立系数与面板系数相乘，保留加深乘区，不作用于额外风蚀结算', () => {
  const model: CharacterModel = {
    ...sanhua,
    modifiers: () => [
      { source: 'amp', stat: 'amplification', value: 1 },
      { source: 'factor', stat: 'independentMultiplier', value: 1.4 },
    ],
    onHit: () => ({ erosion: detonate }),
  };
  const result = startBattle(model, starter).input('basicAttack');
  assert.ok(result.ok);
  const hit = result.events.find(e => e.type === 'hit');
  assert.ok(hit?.damageId);
  const setup = { ...panel, independentMultipliers: [1.1] };
  const settled = settleDamage(model.id, { 1: { [hit.damageId]: [10000] } }, [result.events], setup, 'aero');
  assert.deepEqual(setup.independentMultipliers, [1.1]);
  assert.deepEqual(settled.hits[0].input.independentMultipliers, [1.1, 1.4]);
  assert.equal(settled.hits[0].damage.amplificationMultiplier, 2);
  assert.ok(Math.abs(settled.hits[0].damage.expected - ((100 * 2 * 1.1 * 1.4 * 190) / 379) * 0.9) < 1e-8);
  assert.ok(Math.abs(settled.additional[0].expected - ((8280 * 190) / 379) * 0.9) < 1e-8);
});

test('两个来源扩容至九层，同源只刷新，满层窗口溢出时触发，后台也生效', () => {
  const model: CharacterModel = {
    ...sanhua,
    onCast: a =>
      a.input === 'dodge'
        ? {
            erosionLimit: { source: 'permanent', stacks: 3 },
            partyHitWindow: {
              source: 'party',
              seconds: 30,
              erosionLimit: { source: 'limited', stacks: 3, seconds: 10 },
            },
            erosionAtCap: { source: 'window', seconds: 30 },
          }
        : {},
    onHit: () => ({ erosion: { fill: true } }),
    delayedAttack: { state: 'pulse', tick: () => ({ hits: [], effect: { erosion: { stacks: 1 } } }) },
  };
  const other: CharacterModel = {
    ...mortefi,
    onHit: (a, _, i) => (a.input === 'basicAttack' && !i ? { erosion: { stacks: 2 } } : {}),
  };
  const team = startTeam([starter, { character: other.id }, { character: verina.id }], id => ({
    model: id === model.id ? model : id === other.id ? other : verina,
  }));
  assert.ok(team.act(dodge).ok);
  assert.ok(team.act(dodge).ok);
  assert.equal(team.observe(model.id).erosionLimit, 6);
  const fill = team.act(basic);
  assert.ok(fill.ok);
  assert.equal(team.observe(other.id).erosion?.stacks, 9);
  assert.ok(!fill.events.some(e => e.type === 'erosionDamage'));
  assert.ok(team.swap(other.id, 'normal').ok);
  const again = team.act(basic);
  assert.ok(again.ok);
  assert.deepEqual(
    again.events.filter(e => e.type === 'erosionDamage').map(e => e.stacks),
    [9],
  );
  const pulse = team.tick(model.id, 'pulse');
  assert.ok(pulse.ok);
  assert.equal(pulse.events.find(e => e.type === 'erosionDamage')?.stacks, 9);
  assert.equal(team.observe(other.id).erosion?.stacks, 9);
  assert.ok(team.expire(other.id, 'window').ok);
  const expired = team.tick(model.id, 'pulse');
  assert.ok(expired.ok);
  assert.ok(!expired.events.some(e => e.type === 'erosionDamage'));
  assert.ok(team.expire(other.id, 'limited').ok);
  assert.equal(team.observe(other.id).erosion?.stacks, 6);
  assert.ok(team.expire(other.id, 'permanent').ok);
  assert.equal(team.observe(other.id).erosion?.stacks, 3);
});

test('风蚀直伤标记保留普攻和追加的原分类，不影响普通直伤', () => {
  const model: CharacterModel = {
    ...sanhua,
    actions: sanhua.actions.map(a => (a.input === 'basicAttack' ? { ...a, countsAsErosion: true } : a)),
    onCast: () => ({ targetModifiers: [{ source: 'wind', stat: 'erosionAmplification', value: 1, seconds: 30 }] }),
    onHit: () => ({
      hits: [true, false].map(countsAsErosion => ({
        source: 'extra',
        node: 1,
        damageType: 'heavy',
        attackMultiplier: 1,
        countsAsErosion,
      })),
    }),
  };
  const attack = startBattle(model, starter).input('basicAttack');
  assert.ok(attack.ok);
  const first = attack.events.find(e => e.type === 'hit');
  assert.ok(first?.damageId);
  const damage = settleDamage(
    model.id,
    { 1: { [first.damageId]: [10000] } },
    [attack.events],
    { ...panel, typeBonus: { basic: 0.1, heavy: 0.2 } },
    'aero',
  );
  assert.deepEqual(
    damage.hits.map(h => [h.input.bonus, h.input.amplification]),
    [
      [0.1, 1],
      [0.2, 1],
      [0.2, undefined],
    ],
  );
});

test('施放奖励给施放者，六类真实异常通知队友，含转化前的光噪，不含初始化、布尔状态和跳伤', () => {
  const seen: StatusApplication[] = [];
  const observer: CharacterModel = {
    ...mortefi,
    onPartyCast: ({ origin, action }) =>
      origin === sanhua.id && action === '闪避'
        ? { source: 'reward', gain: { resource: '透视', amount: 1 } }
        : undefined,
    onPartyStatusApplied(event) {
      seen.push(event);
      return { buffs: [{ source: 'all', stat: 'damageBonus', scope: 'team', value: 0.2, seconds: 20 }] };
    },
  };
  const model: CharacterModel = {
    ...sanhua,
    onCast: a => (a.input === 'dodge' ? { frazzle: { stacks: 2 }, erosion: { stacks: 1 } } : {}),
    delayedAttack: (['虚湮效应', '聚爆效应', '霜渐效应', '电磁效应'] as const).map(name => ({
      state: `施加${name}`,
      tick: () => ({ hits: [], effect: { negativeStatus: { name, stacks: 1 } } }),
    })),
  };
  const converter: CharacterModel = { ...verina, frazzleConversion: { resource: 'resonance', perStack: 5 } };
  const team = startTeam([starter, { character: observer.id }, { character: converter.id }], id => ({
    model: id === model.id ? model : id === observer.id ? observer : converter,
  }));
  assert.ok(team.act({ type: 'targetState', state: FRAZZLE, active: true }).ok);
  assert.ok(team.act({ type: 'periodicTick', state: EROSION }).ok);
  assert.equal(seen.length, 0);
  assert.ok(team.act(dodge).ok);
  const credit = readLedger(team.trace).find(e => e.resource === '透视');
  assert.equal(credit?.origin, observer.id);
  assert.equal(credit?.character, model.id);
  assert.equal(credit?.after, 1);
  assert.equal(team.observe(observer.id).ember?.stacks, 2);
  assert.equal(seen[0]?.converted, true);
  for (const state of ['虚湮效应', '聚爆效应', '霜渐效应', '电磁效应'])
    assert.ok(team.tick(model.id, `施加${state}`).ok);
  assert.ok(team.tick(model.id, '电磁效应').ok);
  assert.deepEqual(
    seen.map(e => e.status),
    [FRAZZLE, EROSION, '虚湮效应', '聚爆效应', '霜渐效应', '电磁效应'],
  );
  const next = team.act(basic);
  assert.ok(next.ok);
  assert.equal(next.events.find(e => e.type === 'hit')?.modifiers.find(m => m.source === 'all')?.value, 0.2);
});
