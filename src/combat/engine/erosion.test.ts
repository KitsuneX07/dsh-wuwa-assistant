import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanhua } from '../characters/1_0/散华/index.ts';
import { mortefi } from '../characters/1_0/莫特斐/index.ts';
import { verina } from '../characters/1_0/维里奈/index.ts';
import { startBattle } from './battle.ts';
import { EROSION, FRAZZLE, targetConditionMet, type CharacterModel } from './model.ts';
import { settleDamage } from './settlement.ts';
import { startTeam } from './team.ts';

const model: CharacterModel = {
  ...sanhua,
  onHit: action => (action.input === 'resonanceSkill' ? { erosion: { convert: true } } : {}),
  onCast(action) {
    if (action.handover)
      return {
        partyHitWindow: { source: 'party', seconds: 30, erosionLimit: { source: 'limit', seconds: 10, stacks: 3 } },
      };
    if (action.input === 'dodge')
      return {
        targetModifiers: [
          { source: 'wind', stat: 'erosionAmplification', value: 1, nextIntervalMultiplier: 0.5, seconds: 15 },
          { source: 'wind', stat: 'aeroResistance', value: -0.1, seconds: 15 },
          { source: 'light', stat: 'frazzleAmplification', value: 1, seconds: 15 },
        ],
      };
    return {};
  },
};
const tick = { type: 'periodicTick', state: EROSION } as const;

test('前后台附加风蚀触发装备增益，队友只取全队部分，重复刷新，跳伤不触发', () => {
  const owner: CharacterModel = {
    ...sanhua,
    onHit: (a, _, index) => (a.input === 'heavyAttack' && !index ? { erosion: { stacks: 1 } } : {}),
    delayedAttack: {
      state: 'pulse',
      tick: () => ({
        hits: [{ source: 'field', node: 3, damageType: 'liberation', attackMultiplier: 1 }],
        effect: { erosion: { stacks: 1 } },
      }),
    },
  };
  const sonata = {
    id: 1,
    version: '1',
    dataVersion: '1',
    source: 'set',
    pieces: 5,
    trigger: ['applyErosion'],
    onTriggerBuffs: [
      { source: 'set', stat: 'aeroBonus', scope: 'team', value: 0.15, seconds: 20, uniqueTeam: true },
      { source: 'set-self', stat: 'aeroBonus', scope: 'self', value: 0.15, seconds: 20, untilState: 'set' },
    ],
  } as const;
  const team = startTeam(
    [{ character: owner.id, equipment: { sonata } }, { character: mortefi.id }, { character: verina.id }],
    id => ({ model: id === owner.id ? owner : id === mortefi.id ? mortefi : verina, element: 'aero' }),
  );
  const bonus = (hit: { modifiers: readonly { stat: string; value: number }[] }) =>
    hit.modifiers.reduce((total, m) => total + (m.stat === 'aeroBonus' ? m.value : 0), 0);
  const basic = { type: 'input', input: 'basicAttack' } as const;
  assert.ok(team.act(basic).ok);
  assert.deepEqual(team.observe(owner.id).buffs, []);
  const attack = team.act({ type: 'input', input: 'heavyAttack' });
  assert.ok(attack.ok);
  assert.deepEqual(attack.events.filter(e => e.type === 'hit').map(bonus), [0, 0.3, 0.3, 0.3, 0.3]);
  assert.ok(team.swap(mortefi.id, 'normal').ok);
  const ally = team.act(basic);
  assert.ok(ally.ok);
  assert.equal(ally.events.filter(e => e.type === 'hit').map(bonus)[0], 0.15);
  const pulse = team.tick(owner.id, 'pulse');
  assert.ok(pulse.ok);
  assert.deepEqual(pulse.events.filter(e => e.type === 'hit').map(bonus), [0.3]);
  assert.deepEqual(
    pulse.events.filter(e => e.type === 'buff').map(e => [e.refresh, e.seconds]),
    [
      [true, 20],
      [true, 20],
    ],
  );
  assert.ok(team.expire(owner.id, 'set').ok);
  assert.deepEqual(team.observe(owner.id).buffs, []);
  assert.ok(team.act(tick).ok);
  const plain = team.act(basic);
  assert.ok(plain.ok);
  assert.equal(plain.events.filter(e => e.type === 'hit').map(bonus)[0], 0);
  const fresh = team.tick(owner.id, 'pulse');
  assert.ok(fresh.ok);
  assert.deepEqual(fresh.events.filter(e => e.type === 'hit').map(bonus), [0]);
  const boosted = team.act(basic);
  assert.ok(boosted.ok);
  assert.equal(boosted.events.filter(e => e.type === 'hit').map(bonus)[0], 0.15);
});

const equipment = {
  weapon: {
    id: 1,
    source: 'weapon',
    version: '1',
    dataVersion: '1',
    rank: 1,
    effects: [
      { key: 'wearer', trigger: ['applyErosion'], stat: 'aeroBonus', value: 0.24, seconds: 10 },
      {
        key: 'shred',
        onDamage: true,
        targetState: EROSION,
        onHitTargetModifiers: [{ source: 'shred', stat: 'aeroResistance', value: -0.1, seconds: 20 }],
      },
    ],
  },
} as const;

test('首击附加风蚀，次击触发减抗，第三击生效，刷新同源且独立于武器增益', () => {
  const wearer: CharacterModel = {
    ...sanhua,
    onHit: (a, _, index) => (a.input === 'heavyAttack' && !index ? { erosion: { stacks: 1 } } : {}),
  };
  const b = startBattle(wearer, { character: wearer.id, equipment });
  const bare = b.input('basicAttack');
  assert.ok(bare.ok);
  assert.ok(!bare.events.some(e => e.type === 'debuff'));
  const attack = b.input('heavyAttack');
  assert.ok(attack.ok);
  const hits = attack.events.filter(e => e.type === 'hit');
  assert.deepEqual(
    hits.map(h => h.modifiers.filter(m => m.stat === 'aeroResistance').map(m => m.value)),
    [[], [], [-0.1], [-0.1], [-0.1]],
  );
  assert.deepEqual(
    hits.map(h => h.modifiers.some(m => m.stat === 'aeroBonus')),
    [false, true, true, true, true],
  );
  const debuffs = attack.events.filter(e => e.type === 'debuff').filter(e => e.source === 'shred');
  assert.deepEqual(
    debuffs.map(e => [e.refresh, e.seconds]),
    [
      [false, 20],
      [true, 20],
      [true, 20],
      [true, 20],
    ],
  );
  assert.deepEqual(b.observe().equipment?.stacks, { wearer: 1 });
  assert.ok(b.assumeStateExpired('wearer').ok);
  assert.ok(b.assumeStateExpired(EROSION).ok);
  const after = b.input('basicAttack');
  assert.ok(after.ok);
  assert.ok(after.events.find(e => e.type === 'hit')?.modifiers.some(m => m.source === 'shred'));
  assert.ok(!after.events.some(e => e.type === 'debuff'));
  assert.ok(b.assumeStateExpired('shred').ok);
  assert.equal(b.assumeStateExpired('shred').ok, false);
});

test('后台武器命中施加的减抗由队友和风蚀跳伤共享，跳伤不刷新，可由队友声明到期', () => {
  const wearer: CharacterModel = {
    ...sanhua,
    onCast: a => (a.input === 'dodge' ? { states: [{ name: 'field' }] } : {}),
    periodicDamage: [
      {
        state: 'field',
        count: 2,
        hit: () => ({ source: 'field', node: 3, damageType: 'liberation', attackMultiplier: 1 }),
      },
    ],
  };
  const team = startTeam(
    [
      { character: wearer.id, equipment },
      { character: mortefi.id, level: 90, targetStacks: { [EROSION]: 1 } },
      { character: verina.id },
    ],
    id => ({ model: id === wearer.id ? wearer : id === mortefi.id ? mortefi : verina, element: 'aero' }),
  );
  assert.ok(team.act({ type: 'input', input: 'dodge' }).ok);
  assert.ok(team.swap(mortefi.id, 'normal').ok);
  const background = team.tick(wearer.id, 'field');
  assert.ok(background.ok);
  assert.ok(background.events.some(e => e.type === 'debuff' && e.source === 'shred' && !e.refresh));
  for (const active of [true, false]) {
    const next = team.act({ type: 'input', input: 'basicAttack' });
    assert.ok(next.ok);
    assert.equal(
      next.events.find(e => e.type === 'hit')?.modifiers.some(m => m.source === 'shred'),
      active,
    );
    const damage = team.act(tick);
    assert.ok(damage.ok);
    assert.equal(
      damage.events.find(e => e.type === 'erosionDamage')?.modifiers.some(m => m.source === 'shred'),
      active,
    );
    assert.ok(!damage.events.some(e => e.type === 'debuff'));
    if (active) assert.ok(team.expire(verina.id, 'shred').ok);
  }
  assert.equal(team.observe(mortefi.id).erosion?.stacks, 1);
});

test('异常初始层数校验，布尔条件不能凭空转换，五种异常全部移除后风蚀封顶', () => {
  for (const targetStacks of [{ [EROSION]: 4 }, { [FRAZZLE]: 0 }, { 电磁效应: 1.5 }, { 虚湮效应: -1 }])
    assert.throws(() => startBattle(model, { character: model.id, targetStacks }), /invalid_target_stacks/);
  const bare = startBattle(model, { character: model.id, targetStates: [FRAZZLE, EROSION] });
  assert.ok(bare.input('resonanceSkill').ok);
  assert.equal(bare.run([tick]).ok, false);
  assert.equal(bare.observe().erosion, undefined);
  const initial = { [FRAZZLE]: 2, 虚湮效应: 2, 聚爆效应: 1, 霜渐效应: 1, 电磁效应: 1 };
  const b = startBattle(model, { character: model.id, targetStacks: initial });
  const hit = b.input('resonanceSkill');
  assert.ok(hit.ok);
  assert.deepEqual(hit.events.find(e => e.type === 'conversion')?.removed, initial);
  assert.deepEqual(b.observe().debuffs, [EROSION]);
  assert.ok(targetConditionMet('异常效应', new Set(b.observe().debuffs)));
  assert.deepEqual(b.observe().erosion, { stacks: 3, limit: 3, source: model.id });
  assert.equal(b.run([{ type: 'periodicTick', state: FRAZZLE }]).ok, false);
  assert.ok(b.assumeStateExpired(EROSION).ok);
  const before = b.record();
  assert.equal(b.run([tick]).ok, false);
  assert.deepEqual(b.record(), before);
});

test('队友命中先扩容再叠加，同源刷新，窗口和上限分别到期，风蚀伤害归属施加者', () => {
  const other: CharacterModel = {
    ...mortefi,
    onHit: (action, _, index) => (action.input === 'intro' && !index ? { erosion: { stacks: 4 } } : {}),
  };
  const lookup = (id: number) => ({
    model: id === model.id ? model : id === other.id ? other : verina,
    element: 'aero' as const,
  });
  const members = [
    { character: model.id, level: 90 },
    { character: other.id, level: 80 },
    { character: verina.id, targetStacks: { [FRAZZLE]: 2 } },
  ];
  assert.throws(
    () => startTeam([...members.slice(1), { character: model.id, targetStacks: { [FRAZZLE]: 1 } }], lookup),
    /invalid_target_stacks/,
  );
  const team = startTeam(members, lookup);
  assert.ok(team.act({ type: 'input', input: 'resonanceSkill' }).ok);
  assert.deepEqual(team.observe(other.id).erosion, { stacks: 2, source: model.id, limit: 3 });
  assert.ok(team.swap(other.id, 'intro').ok);
  assert.deepEqual(team.observe(verina.id).erosion, { stacks: 6, source: other.id, limit: 6 });
  const next = team.act({ type: 'input', input: 'basicAttack' });
  assert.ok(next.ok);
  assert.ok(next.events.some(e => e.type === 'debuff' && e.source === 'limit' && e.refresh));
  assert.equal(team.observe(model.id).erosionLimit, 6);
  assert.ok(team.expire(other.id, 'party').ok);
  assert.ok(team.swap(verina.id, 'normal').ok);
  const result = team.act(tick);
  assert.ok(result.ok);
  assert.equal(team.trace.at(-1)?.character, other.id);
  assert.equal(result.events.find(e => e.type === 'erosionDamage')?.level, 80);
  assert.equal(team.observe(other.id).erosion?.stacks, 6);
  const drop = team.expire(model.id, 'limit');
  assert.ok(drop.ok);
  assert.deepEqual(
    drop.events.find(e => e.type === 'debuff'),
    {
      type: 'debuff',
      source: EROSION,
      target: 'enemy',
      refresh: true,
      seconds: 15,
    },
  );
  assert.ok(!drop.events.some(e => e.type === 'erosionDamage' || e.type === 'equipment'));
  for (let i = 0; i < 5; i++) {
    const next = team.act(tick);
    assert.ok(next.ok);
    const damage = next.events.find(e => e.type === 'erosionDamage');
    assert.equal(damage?.stacks, 3);
    assert.equal(damage?.source, other.id);
    assert.equal(damage?.nextIntervalSeconds, 3);
  }
  assert.ok(team.act({ type: 'input', input: 'basicAttack' }).ok);
  assert.deepEqual(team.observe(other.id).erosion, { stacks: 3, source: other.id, limit: 3 });
  assert.ok(team.expire(model.id, EROSION).ok);
  assert.equal(team.act(tick).ok, false);
});

test('扩容到期未削减风蚀时不刷新持续时间', () => {
  const team = startTeam(
    [{ character: model.id, targetStacks: { [EROSION]: 3 } }, { character: mortefi.id }, { character: verina.id }],
    id => ({ model: id === model.id ? model : id === mortefi.id ? mortefi : verina }),
  );
  assert.ok(team.swap(mortefi.id, 'intro').ok);
  assert.equal(team.observe(model.id).erosionLimit, 6);
  const expired = team.expire(mortefi.id, 'limit');
  assert.ok(expired.ok);
  assert.deepEqual(expired.events, [{ type: 'state', state: 'limit', active: false }]);
  assert.deepEqual(team.observe(model.id).erosion, { source: model.id, stacks: 3, limit: 3 });
});

test('风蚀按自身层数、专属加深、气动抗性独立结算，不扣层，未知等级不外推', () => {
  const panel = {
    level: 90,
    attack: 9999,
    aeroBonus: 1,
    amplification: 1,
    critRate: 1,
    critDamage: 3,
    skillLevels: {},
    enemy: { id: 'enemy', level: 100, aeroResistance: 0.1, spectroResistance: 0.1 },
  };
  for (const stacks of [1, 2, 3]) {
    const b = startBattle(model, { character: model.id, targetStacks: { [EROSION]: stacks, [FRAZZLE]: 2 } });
    const result = b.run([tick, { type: 'input', input: 'dodge' }, tick, { type: 'periodicTick', state: FRAZZLE }]);
    assert.ok(result.ok);
    const damage = settleDamage(model.id, {}, result.events, panel, 'glacio');
    const [plain, boosted, light] = damage.additional;
    const base = ([1656, 4140, 8280][stacks - 1] * 190) / 389;
    assert.ok(Math.abs(plain.expected - base * 0.9) < 1e-8);
    assert.ok(Math.abs(boosted.expected - base * 2) < 1e-8);
    assert.ok(Math.abs(light.expected - ((2000 * 190) / 389) * 0.9 * 2) < 1e-8);
    assert.equal(result.events[2].find(e => e.type === 'erosionDamage')?.nextIntervalSeconds, 1.5);
    assert.equal(result.state.erosion?.stacks, stacks);
    assert.equal(result.state.frazzle?.stacks, 1);
    const missing = settleDamage(model.id, {}, [result.events[0]], { ...panel, level: 79 }, 'aero');
    assert.equal(missing.unresolved[0].reason, 'missing_erosion_level');
  }
});
