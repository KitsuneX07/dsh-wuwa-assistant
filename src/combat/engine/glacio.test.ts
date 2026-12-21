import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanhua } from '../characters/1_0/散华/index.ts';
import { mortefi } from '../characters/1_0/莫特斐/index.ts';
import { verina } from '../characters/1_0/维里奈/index.ts';
import { startBattle } from './battle.ts';
import { GLACIO_BITE, GLACIO_CHAFE, FROSTBIND, type CharacterModel, type BattleEvent } from './model.ts';
import { settleDamage } from './settlement.ts';
import { startTeam } from './team.ts';

const dodge = { type: 'input', input: 'dodge' } as const;
const basic = { type: 'input', input: 'basicAttack' } as const;
const apply = (stacks: number) => ({ negativeStatus: { name: GLACIO_CHAFE, stacks } }) as const;
const model: CharacterModel = {
  ...sanhua,
  onCast: a => (a.input === 'dodge' ? { ...apply(4), frostbind: 'consume' } : {}),
  onPartyStatusApplied: event => (event.converted ? { states: [{ name: 'seen' }] } : undefined),
  glacioBite: (origin, s) => ({
    amplification: s.active && s.states.has('seen') ? 0.3 : 0,
    extraRate: s.active && (origin === sanhua.id || s.sequence === 6) ? 1.02 : undefined,
    finalMultiplier: s.sequence === 6 ? 1.25 : undefined,
  }),
  delayedAttack: [
    { state: 'clear', tick: () => ({ hits: [], effect: { frostbind: 'remove' } }) },
    { state: 'convert', tick: () => ({ hits: [], effect: { erosion: { convert: true } } }) },
    { state: 'add', tick: () => ({ hits: [], effect: apply(1) }) },
  ],
};
const options = { character: model.id, level: 90 };
const panel = {
  level: 90,
  attack: 100,
  critRate: 1,
  critDamage: 3,
  defenseIgnore: 0.5,
  enemy: { id: 'enemy', level: 100, glacioResistance: 0.2 },
  skillLevels: {},
};
const damage = (events: BattleEvent[]) => events.filter(e => e.type === 'glacioChafeDamage');
const tick = (state: string) => ({ type: 'periodicTick', state }) as const;

test('前台每次附加先结算自身霜冻，后台扣层后逐次追加，跨越半秒才可再次响应', () => {
  const seen: [number, boolean][] = [];
  const observer: CharacterModel = {
    ...mortefi,
    resources: { ...mortefi.resources, film: 4 },
    initialResources: () => ({ film: 4 }),
    onPartyStatusApplied(e) {
      seen.push([e.origin, e.originActive]);
      return;
    },
    onActiveAllyGlacio(_, s) {
      if (!s.resources.film.value || s.cooldowns.has('film')) return;
      return {
        source: 'film',
        stacks: 2,
        costs: [{ resource: 'film', amount: 1 }],
        cooldowns: [{ group: 'film', seconds: 0.5, hitTiming: true }],
      };
    },
  };
  const active: CharacterModel = {
    ...model,
    actions: model.actions.map(a => (a.id === '普攻第一段' && a.damageType ? { ...a, hits: [11, 11, 11] } : a)),
    hitEnergy: { 11: 0 },
    onHit: () => apply(1),
  };
  const t = startTeam(
    [{ ...options, sequence: 6 }, { character: observer.id, level: 80 }, { character: verina.id }],
    id => ({
      model: id === active.id ? active : id === observer.id ? observer : verina,
    }),
  );
  assert.ok(t.act({ ...basic, hitOffsetsMs: [0, 499, 500] }).ok);
  const all = t.trace.flatMap(step =>
    damage(step.events).map(e => {
      assert.equal(step.character, e.source);
      return e;
    }),
  );
  assert.deepEqual(
    all.filter(e => !e.extraRate).map(e => [e.level, e.stacks, e.offsetMs]),
    [
      [90, 1, 0],
      [80, 2, 0],
      [80, 3, 0],
      [90, 4, 499],
      [90, 5, 500],
      [80, 6, 500],
      [80, 7, 500],
    ],
  );
  assert.equal(all.filter(e => e.source === active.id && e.extraRate).length, 7);
  assert.deepEqual(
    seen.map(([id, front]) => [id === active.id, front]),
    [true, false, false, true, true, false, false].map(flag => [flag, flag]),
  );
  assert.equal(t.observe(observer.id).resources.film.value, 2);
  assert.deepEqual(
    t.trace.flatMap(s => s.events).flatMap(e => (e.type === 'cooldown' && e.group === 'film' ? [e.active] : [])),
    [true, false, true],
  );
  assert.ok(t.ready(observer.id, 'film').ok);
  assert.ok(t.swap(verina.id, 'normal').ok);
  assert.ok(t.tick(active.id, 'add').ok);
  assert.equal(t.observe(observer.id).resources.film.value, 2);
});

test('霜渐击败归属在击败时读取前后台窗口，过期后仍清理目标且不触发直接击败收益', () => {
  const owner: CharacterModel = {
    ...model,
    onCast: () => ({ states: [{ name: 'lens', seconds: 30 }] }),
    creditGlacioDefeat: s => s.states.has('lens'),
    onDefeat: () => ({ states: [{ name: 'solo' }] }),
  };
  const ally: CharacterModel = { ...mortefi, onDefeat: () => ({ gains: [{ resource: 'resonance', amount: 1 }] }) };
  const defeat = { type: 'defeat', cause: 'glacioChafe' } as const;
  const solo = startBattle(owner, options);
  assert.ok(solo.run([dodge, defeat]).ok);
  assert.ok(solo.observe().states.includes('solo'));
  const t = startTeam([options, { character: ally.id }, { character: verina.id }], id => ({
    model: id === owner.id ? owner : id === ally.id ? ally : verina,
  }));
  assert.ok(t.act(dodge).ok);
  assert.ok(t.swap(ally.id, 'normal').ok);
  const initial = t.observe(ally.id).resources.resonance.value;
  for (const enabled of [true, false]) {
    if (!enabled) assert.ok(t.expire(owner.id, 'lens').ok);
    assert.ok(t.tick(owner.id, 'add').ok);
    const r = t.act(defeat);
    assert.ok(r.ok);
    assert.equal(r.events.find(e => e.type === 'defeat')?.creditedTo, enabled ? ally.id : undefined);
    assert.equal(t.observe(ally.id).resources.resonance.value, initial + 1);
    assert.equal(t.observe(ally.id).targetStacks, undefined);
  }
});

test('霜冻逐次附加和快照，满层仍结算，单次消耗十层后霜结，冰冻期间允许再附加', () => {
  const b = startBattle(model, { ...options, targetStacks: { [GLACIO_BITE]: 8 } });
  const result = b.run([dodge]);
  assert.ok(result.ok);
  const events = result.events[0];
  assert.deepEqual(
    events.filter(e => e.type === 'statusApplied').map(e => [e.status, e.convertedTo, e.after]),
    [9, 10, 10, 10].map(n => [GLACIO_CHAFE, GLACIO_BITE, n]),
  );
  assert.equal(events.filter(e => e.type === 'frostbind').length, 1);
  assert.deepEqual(result.state.debuffs, [FROSTBIND]);
  const hits = damage(events);
  assert.equal(hits.length, 8);
  const output = settleDamage(model.id, {}, [hits], panel, 'glacio');
  assert.deepEqual(output.unresolved, []);
  for (const [i, hit] of output.additional.entries()) {
    assert.ok('damage' in hit && hit.damage);
    assert.equal(hit.damage.critRate, 0);
    assert.equal(hit.damage.effectiveDefense, 1592);
    assert.equal(hit.damage.amplificationMultiplier, i < 2 ? 1 : 1.3);
    assert.equal(hit.damage.base, 3674 * (i % 2 ? 1.02 : 2.0377));
  }
  assert.ok(b.run([tick('add')]).ok);
  for (const name of [GLACIO_CHAFE, GLACIO_BITE, FROSTBIND]) assert.ok(b.observe().debuffs.includes(name));
  assert.ok(b.run([tick('clear')]).ok);
  assert.ok(!b.observe().debuffs.includes(FROSTBIND));
  assert.equal(b.observe().targetStacks?.[GLACIO_BITE].stacks, 1);
  assert.ok(b.run([tick('convert')]).ok);
  assert.equal(b.observe().erosion?.stacks, 1);
  assert.ok(!b.observe().debuffs.includes(GLACIO_CHAFE));
  assert.ok(!b.observe().debuffs.includes(GLACIO_BITE));
});

test('上限增至十三层仅改变基础段，扣层保留余数，击败清除霜结与霜冻', () => {
  const owner: CharacterModel = {
    ...model,
    onCast: a =>
      a.input === 'basicAttack'
        ? {
            partyHitWindow: { source: 'window', seconds: 20, statusLimit: { source: 'cap', seconds: 15, stacks: 3 } },
          }
        : {},
    onHit: (_, __, i) => (i === 0 ? { ...apply(4), frostbind: 'consume' } : {}),
  };
  const b = startBattle(owner, { ...options, targetStacks: { [GLACIO_BITE]: 8 } });
  const result = b.run([basic]);
  assert.ok(result.ok);
  assert.equal(result.state.targetStacks?.[GLACIO_BITE].stacks, 2);
  assert.ok(result.state.debuffs.includes(FROSTBIND));
  const hits = damage(result.events[0]);
  assert.equal(hits.length, 8);
  assert.ok(hits.every(hit => hit.limit === 13));
  const output = settleDamage(
    model.id,
    {},
    [hits.slice(2, 4)],
    {
      ...panel,
      defenseReduction: 0.12,
      enemy: { ...panel.enemy, level: 90, glacioResistance: 0.1 },
    },
    'glacio',
  );
  // The published example rounds the reduced enemy DEF to 1330. The simulator keeps 1330.56.
  assert.deepEqual(
    output.additional.map(hit => Math.round(hit.expected)),
    [9341, 2338],
  );
  assert.ok(b.run([{ type: 'defeat' }]).ok);
  assert.ok(!b.observe().debuffs.includes(FROSTBIND));
  assert.ok(!b.observe().targetStacks);
});

test('队友附加归施加者，六链追加归转换者，前台装备按当次附加生效，后台仍转换并保留最终乘区', () => {
  const ally: CharacterModel = { ...mortefi, delayedAttack: model.delayedAttack };
  const equipment = {
    weapon: {
      source: 'weapon',
      id: 1,
      rank: 1,
      version: '1',
      dataVersion: '1',
      trigger: ['applyNegativeStatus'],
      appliedStatus: GLACIO_CHAFE,
      stat: 'glacioChafeAmplification',
      field: 'active',
      value: 0.2,
      seconds: 6,
    },
  } as const;
  const t = startTeam(
    [{ ...options, sequence: 6, equipment }, { character: ally.id, level: 80 }, { character: verina.id }],
    id => ({ model: id === model.id ? model : id === ally.id ? ally : verina }),
  );
  assert.ok(t.tick(model.id, 'add').ok);
  const start = t.trace.length;
  assert.ok(t.tick(ally.id, 'add').ok);
  const pair = t.trace.slice(start).flatMap(step => damage(step.events).map(hit => [step.character, hit] as const));
  assert.equal(pair.length, 2);
  for (const [index, [owner, hit]] of pair.entries()) {
    assert.equal(owner, index === 0 ? ally.id : model.id);
    assert.equal(hit.source, owner);
    assert.equal(hit.origin, ally.id);
    assert.equal(hit.level, index === 0 ? 80 : 90);
    const output = settleDamage(hit.source, {}, [[hit]], panel, 'glacio');
    const first = output.additional[0];
    assert.ok('damage' in first && first.damage);
    assert.equal(first.damage.amplificationMultiplier, 1.5);
    assert.equal(first.damage.independentMultiplier, 1.25);
  }
  assert.ok(t.swap(ally.id, 'normal').ok);
  const step = t.tick(ally.id, 'add');
  assert.ok(step.ok);
  const hits = damage(step.events);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].bite, true);
  assert.equal(hits[0].finalMultiplier, 1.25);
  assert.ok(!hits[0].modifiers.some(m => m.stat === 'glacioChafeAmplification'));
});

test('队友同次施加两层，第一层解锁的追加和最终倍率仅作用于第二层', () => {
  const owner: CharacterModel = {
    ...model,
    glacioBite: (_, s) => (s.states.has('seen') ? { extraRate: 1.02, finalMultiplier: 1.25 } : {}),
  };
  const ally: CharacterModel = { ...mortefi, onCast: () => apply(2) };
  const t = startTeam([{ character: ally.id }, options, { character: verina.id }], id => ({
    model: id === owner.id ? owner : id === ally.id ? ally : verina,
  }));
  const result = t.act(basic);
  assert.ok(result.ok);
  assert.deepEqual(
    damage(result.events).map(h => [h.stacks, h.source, h.extraRate, h.finalMultiplier]),
    [
      [1, ally.id, undefined, undefined],
      [2, ally.id, undefined, 1.25],
      [2, owner.id, 1.02, 1.25],
    ],
  );
});

test('前台同名霜渐加深取最高，独立来源相加，装备三项修正共用一次触发', () => {
  const item = {
    source: 'weapon',
    id: 1,
    version: '1',
    dataVersion: '1',
    effects: [
      {
        key: 'status',
        trigger: ['applyNegativeStatus'],
        appliedStatus: GLACIO_CHAFE,
        window: true,
        interval: 0.1,
        seconds: 6,
        stat: 'glacioAmplification',
        value: 0.28,
      },
      {
        key: 'ignore',
        passive: true,
        requiresWindow: 'status',
        appliesTo: 'liberation',
        stat: 'defenseIgnore',
        value: 0.1,
      },
      {
        key: 'chafe',
        passive: true,
        requiresWindow: 'status',
        activeOnly: true,
        stat: 'glacioChafeAmplification',
        value: 0.2,
      },
    ],
  } as const;
  const b = startBattle(model, {
    ...options,
    equipment: {
      weapon: { ...item, rank: 1 },
      sonata: {
        source: item.source,
        id: 2,
        version: '1',
        dataVersion: '1',
        pieces: 5,
        passive: true,
        stat: 'glacioChafeAmplification',
        value: 0.15,
      },
    },
  });
  const r = b.run([dodge, basic, { type: 'input', input: 'liberation' }]);
  assert.ok(r.ok);
  assert.equal(r.events[0].filter(e => e.type === 'cooldown' && e.group === 'status').length, 1);
  const values = (events: BattleEvent[]) => damage(events)[0].modifiers.map(m => m.value);
  assert.deepEqual(values(r.events[0]), [0.2]);
  assert.deepEqual(
    damage(r.events[0])[2].modifiers.map(m => m.value),
    [0.3, 0.2],
  );
  const stats = (events: BattleEvent[]) =>
    events
      .find(e => e.type === 'hit')
      ?.modifiers.filter(m => m.source === item.source)
      .map(m => m.stat);
  assert.deepEqual(stats(r.events[1]), ['glacioAmplification']);
  assert.deepEqual(stats(r.events[2]), ['glacioAmplification', 'defenseIgnore']);
  assert.ok(b.assumeStateExpired('status').ok);
  const after = b.run([tick('add')]);
  assert.ok(after.ok);
  assert.deepEqual(values(after.events[0]), [0.3, 0.15]);
  assert.ok(b.assumeCooldownReady('status').ok);
  const refreshed = b.run([tick('add')]);
  assert.ok(refreshed.ok);
  assert.deepEqual(values(refreshed.events[0]), [0.3, 0.2]);
});

test('开战清除原霜渐，布尔条件不提供层数，普通霜渐按当前层数结算', () => {
  const b = startBattle(model, { ...options, targetStacks: { [GLACIO_CHAFE]: 9 } });
  assert.equal(b.observe().targetStacks, undefined);
  assert.ok(b.run([{ type: 'targetState', state: GLACIO_BITE, active: true }, dodge]).ok);
  assert.equal(b.observe().targetStacks?.[GLACIO_BITE].stacks, 4);
  assert.ok(!b.observe().debuffs.includes(FROSTBIND));
  assert.ok(b.run([{ type: 'stateExpired', state: GLACIO_CHAFE }]).ok);
  assert.deepEqual(b.observe().debuffs, []);
  const normal = { ...model, glacioBite: undefined };
  assert.throws(() => startBattle(normal, { ...options, targetStacks: { [GLACIO_BITE]: 1 } }), /invalid_target_stacks/);
  const result = startBattle(normal, options).run([dodge]);
  assert.ok(result.ok);
  const hits = damage(result.events[0]);
  assert.deepEqual(
    hits.map(h => h.stacks),
    [1, 2, 3, 4],
  );
  assert.ok(hits.every(h => !h.bite));
  assert.equal(settleDamage(model.id, {}, [hits], panel, 'glacio').additional.length, 4);
  assert.equal(
    settleDamage(model.id, {}, [[{ ...hits[0], level: 87 }]], panel, 'glacio').unresolved[0].reason,
    'missing_glacio_chafe_level',
  );
});
