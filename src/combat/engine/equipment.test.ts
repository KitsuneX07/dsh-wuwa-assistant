import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanhua } from '../characters/1_0/散华/index.ts';
import { mortefi } from '../characters/1_0/莫特斐/index.ts';
import { verina } from '../characters/1_0/维里奈/index.ts';
import { 无常凶鹭 } from '../echoes/无常凶鹭/index.ts';
import { settleCharacterDamage } from '../index.ts';
import { startBattle } from './battle.ts';
import { startEquipment } from './equipment.ts';
import type { BattleEvent, CharacterModel } from './model.ts';
import { settleDamage } from './settlement.ts';
import { startTeam } from './team.ts';

test('叠层装备可单独声明未满持续时间，满层后改用满层时限', () => {
  const gear = startEquipment({
    weapon: {
      id: 1,
      source: 'weapon',
      rank: 1,
      version: '1',
      dataVersion: '1',
      trigger: ['applyTuneShift'],
      interval: 0.5,
      max: 5,
      seconds: 2,
      fullStackSeconds: 30,
      stat: 'aeroBonus',
      value: 0.112,
      atMax: [{ stat: 'aeroDefenseIgnore', value: 0.1 }],
    },
  });
  const apply = () => {
    const events: BattleEvent[] = [];
    gear.cast('applyTuneShift', events, { tuneShift: '集谐·偏移' });
    return events.find(e => e.type === 'equipment');
  };
  assert.equal(apply()?.seconds, 2);
  assert.equal(apply(), undefined);
  assert.ok(gear.expire('weapon'));
  assert.equal(apply(), undefined);
  for (let count = 1; count <= 5; count++) {
    assert.ok(gear.ready('weapon'));
    const event = apply();
    assert.equal(event?.stacks, count);
    assert.equal(event?.seconds, count === 5 ? 30 : 2);
    assert.equal(
      gear.modifiers().some(m => m.stat === 'aeroDefenseIgnore'),
      count === 5,
    );
  }
  assert.ok(gear.ready('weapon'));
  assert.equal(apply(), undefined);
  assert.ok(gear.expire('weapon'));
  assert.deepEqual(gear.modifiers(), []);
});

const pairedWeapon = {
  id: 1,
  source: 'weapon',
  rank: 1,
  version: '1',
  dataVersion: '1',
  effects: [
    {
      key: 'peak',
      pairedStackKey: 'reserve',
      trigger: ['intro', 'shield'],
      activeOnly: true,
      interval: 0.5,
      intervalTrigger: 'shield',
      max: 6,
      seconds: 7,
      clearOnExit: true,
      stat: 'critDamage',
      value: 0.04,
      atMax: [{ stat: 'critRate', value: 0.12, appliesTo: 'heavy' }],
    },
    {
      key: 'spent',
      trigger: ['heavyAttack'],
      consumeStacksFrom: 'reserve',
      max: 2,
      seconds: 2,
      appliesTo: 'heavy',
      stat: 'defenseIgnore',
      value: 0.15,
    },
  ],
} as const;

test('共用获盾间隔的双层数在变奏登场同时获盾时均为两层，重击施放前消层，当击生效', () => {
  const model: CharacterModel = {
    ...sanhua,
    onCast: a => (a.input === 'intro' ? { shields: [{ source: 'entry', seconds: 5 }] } : {}),
  };
  const b = startBattle(model, { character: model.id, active: false, equipment: { weapon: pairedWeapon } });
  assert.ok(b.input('intro').ok);
  assert.deepEqual(b.observe().equipment?.stacks, { peak: 2, reserve: 2 });
  assert.deepEqual(b.observe().equipment?.cooldowns, ['peak']);
  const hit = b.input('heavyAttack');
  assert.ok(hit.ok);
  assert.deepEqual(b.observe().equipment?.stacks, { peak: 2, spent: 2 });
  assert.equal(hit.events.find(e => e.type === 'hit')?.modifiers.find(m => m.stat === 'defenseIgnore')?.value, 0.3);
  assert.ok(b.input('swapOut').ok);
  assert.deepEqual(b.observe().equipment?.stacks, { spent: 2 });
  assert.ok(b.assumeStateExpired('spent').ok);
});

test('双层数只有指定触发受间隔限制，满层暴击限定类别，实际消耗覆盖独立窗口', () => {
  let active = false;
  const gear = startEquipment({ weapon: pairedWeapon }, { isActive: () => active });
  gear.cast('shield', []);
  assert.deepEqual(gear.observe().stacks, {});
  active = true;
  gear.cast('shield', []);
  gear.cast('shield', []);
  gear.cast('intro', []);
  assert.deepEqual(gear.observe().stacks, { peak: 2, reserve: 2 });
  for (let i = 0; i < 4; i++) {
    assert.ok(gear.ready('peak'));
    gear.cast('shield', []);
  }
  assert.deepEqual(gear.observe().stacks, { peak: 6, reserve: 6 });
  assert.deepEqual(
    gear.modifiers('heavy').map(m => m.value),
    [0.24, 0.12],
  );
  assert.deepEqual(
    gear.modifiers('basic').map(m => m.value),
    [0.24],
  );
  assert.deepEqual(
    gear.modifiers().map(m => m.value),
    [0.24],
  );
  gear.hit('heavy', []);
  assert.equal(gear.observe().stacks.reserve, 6);
  for (const remaining of [4, 2, 0]) {
    const events: BattleEvent[] = [];
    gear.cast('heavyAttack', events);
    assert.equal(gear.observe().stacks.reserve ?? 0, remaining);
    assert.equal(gear.observe().stacks.spent, 2);
    assert.ok(events.some(e => e.type === 'equipment' && e.key === 'spent' && e.seconds === 2));
    assert.ok(!events.some(e => e.type === 'equipment' && e.key === 'reserve' && e.seconds !== undefined));
  }
  const empty: BattleEvent[] = [];
  gear.cast('heavyAttack', empty);
  assert.deepEqual(empty, []);
  assert.equal(gear.observe().stacks.spent, 2);
  assert.equal(gear.expire('reserve'), false);
  assert.ok(gear.ready('peak'));
  gear.cast('shield', []);
  gear.cast('heavyAttack', []);
  assert.deepEqual(
    gear.modifiers('heavy').map(m => m.value),
    [0.24, 0.12, 0.15],
  );
  assert.deepEqual(
    gear.modifiers('basic').map(m => m.value),
    [0.24],
  );
  gear.cast('intro', []);
  assert.ok(gear.expire('reserve'));
  assert.deepEqual(gear.observe().stacks, { spent: 1 });
  assert.ok(gear.expire('spent'));
  gear.cast('intro', []);
  gear.exit([]);
  assert.deepEqual(gear.observe().stacks, {});
});

const timedShieldSet = {
  id: 1,
  source: 'timed',
  version: '1',
  dataVersion: '1',
  pieces: 5,
  trigger: ['shield'],
  interval: 0.5,
  hitTiming: true,
  max: 6,
  seconds: 5,
  stat: 'critRate',
  value: 0.05,
} as const;

test('装备获盾间隔仅按选择启用，命中前推进，手动就绪取消旧计时，层数不自动过期', () => {
  const model: CharacterModel = {
    ...sanhua,
    onDamage: () => ({ shields: [{ source: 'guard', seconds: 5 }] }),
  };
  const b = startBattle(model, { character: model.id, equipment: { weapon: pairedWeapon, sonata: timedShieldSet } });
  const result = b.run([{ type: 'input', input: 'heavyAttack', hitOffsetsMs: [0, 499, 500, 999, 1000] }]);
  assert.ok(result.ok);
  const events = result.events[0];
  assert.deepEqual(
    events.flatMap(e =>
      e.type === 'cooldown' && !e.active && e.source === 'hitTiming' ? [[e.group, e.offsetMs]] : [],
    ),
    [
      ['timed', 500],
      ['timed', 1000],
    ],
  );
  assert.deepEqual(
    events.flatMap(e => (e.type === 'hit' ? [e.modifiers.find(m => m.source === 'timed')?.value] : [])),
    [undefined, 0.05, 0.05, 0.1, 0.1],
  );
  assert.deepEqual(b.observe().equipment?.stacks, { peak: 1, reserve: 1, timed: 3 });
  assert.ok(b.assumeCooldownReady('timed').ok);
  const next = b.run([{ type: 'input', input: 'heavyAttack', hitOffsetsMs: [0, 0, 0, 0, 0], coordinatedGapMs: 6000 }]);
  assert.ok(next.ok);
  assert.ok(!next.events[0].some(e => e.type === 'cooldown' && !e.active));
  assert.equal(b.observe().equipment?.stacks.timed, 4);
});

test('后台装备计时共享全队命中间距，时停保留施放前间隔，不重复推进同帧', () => {
  const model: CharacterModel = {
    ...sanhua,
    actions: sanhua.actions.map(a => (a.damageType && a.id === '重击' ? { ...a, freezeTimers: true as const } : a)),
    onCast: () => ({ shields: [{ source: 'guard', target: 'team', seconds: 5 }] }),
    onDamage: () => ({ shields: [{ source: 'guard', target: 'team', seconds: 5 }] }),
  };
  const team = startTeam(
    [
      { character: model.id },
      { character: mortefi.id, equipment: { sonata: timedShieldSet } },
      { character: verina.id },
    ],
    id => ({ model: id === model.id ? model : id === mortefi.id ? mortefi : verina }),
  );
  const stacks = () => team.observe(mortefi.id).equipment?.stacks.timed;
  const frozen = { type: 'input', input: 'heavyAttack', hitOffsetsMs: [0, 500, 1000, 1500, 2000] } as const;
  assert.ok(team.act(frozen).ok);
  assert.equal(stacks(), 1);
  assert.ok(team.act({ ...frozen, coordinatedGapMs: 499 }).ok);
  assert.equal(stacks(), 1);
  const cast = team.act({ type: 'input', input: 'basicAttack', hitOffsetsMs: [0], coordinatedGapMs: 1 });
  assert.ok(cast.ok);
  assert.equal(stacks(), 2);
  assert.ok(team.act({ ...frozen, coordinatedGapMs: 499 }).ok);
  assert.equal(stacks(), 2);
  assert.ok(team.act({ ...frozen, coordinatedGapMs: 1 }).ok);
  assert.equal(stacks(), 3);
  assert.ok(team.ready(mortefi.id, 'timed').ok);
  // A pre-cast gap must not clear the interval opened by the cast itself.
  assert.ok(team.act({ type: 'input', input: 'basicAttack', hitOffsetsMs: [0], coordinatedGapMs: 500 }).ok);
  assert.equal(stacks(), 4);
});

test('装备按实际协奏消耗判定，互斥窗口无需预先存在，跨队员移除并保留独立加成', () => {
  const equipment = {
    weapon: {
      id: 1,
      source: 'weapon',
      rank: 1,
      version: '1',
      dataVersion: '1',
      effects: [
        { key: 'solo', trigger: ['gainUnison'], stat: 'electroBonus', value: 0.3, seconds: 30 },
        {
          key: 'group',
          trigger: ['gainUnison'],
          window: true,
          seconds: 30,
          closeWindow: { key: 'personal', scope: 'self' },
        },
        {
          key: 'personal',
          trigger: ['concertoConsumed'],
          concertoBelow: 100,
          window: true,
          seconds: 14,
          clearOnExit: true,
          stat: 'electroBonus',
          value: 0.4,
          closeWindow: { key: 'group', scope: 'team' },
        },
      ],
      windowBuff: { windows: ['group'], source: 'group', stat: 'electroBonus', value: 0.24 },
    },
  } as const;
  const gear = startEquipment(equipment);
  gear.cast('concertoConsumed', []);
  gear.cast('concertoConsumed', [], { concerto: 100 });
  assert.deepEqual(gear.observe().stacks, {});
  gear.cast('concertoConsumed', [], { concerto: 20 });
  assert.deepEqual(gear.observe().windows, ['personal']);
  gear.cast('gainUnison', []);
  assert.deepEqual(gear.observe().windows, ['group']);
  assert.deepEqual(gear.observe().stacks, { solo: 1 });
  gear.cast('concertoConsumed', [], { concerto: 100 });
  assert.equal(gear.windowBuffs().length, 1);
  gear.cast('concertoConsumed', [], { concerto: 99 });
  assert.deepEqual(gear.observe().stacks, { solo: 1, personal: 1 });
  assert.deepEqual(gear.windowBuffs(), []);
  gear.exit([]);
  assert.deepEqual(gear.observe().stacks, { solo: 1 });
  const attacker: CharacterModel = {
    ...sanhua,
    actions: sanhua.actions.map(a => (a.input === 'basicAttack' ? { ...a, consumesConcerto: 20 } : a)),
  };
  const giver: CharacterModel = {
    ...mortefi,
    onCast: a => (a.input === 'dodge' ? { states: [{ name: '同奏' }] } : {}),
  };
  const t = startTeam(
    [{ character: giver.id, equipment }, { character: attacker.id, equipment }, { character: verina.id }],
    id => ({ model: id === attacker.id ? attacker : id === giver.id ? giver : verina }),
  );
  assert.ok(t.act({ type: 'input', input: 'dodge' }).ok);
  assert.ok(t.swap(attacker.id, 'intro').ok);
  assert.deepEqual(t.observe(giver.id).equipment?.windows, ['group']);
  const result = t.act({ type: 'input', input: 'basicAttack' });
  assert.ok(result.ok);
  assert.deepEqual(
    result.events
      .find(e => e.type === 'hit')
      ?.modifiers.filter(m => m.stat === 'electroBonus')
      .map(m => m.value),
    [0.4],
  );
  assert.equal(t.observe(giver.id).equipment?.windows, undefined);
  assert.deepEqual(t.observe(giver.id).equipment?.stacks, { solo: 1 });
});

const pairedWindows = (value: number) =>
  ({
    id: 1,
    source: 'paired',
    rank: 1,
    version: '1',
    dataVersion: '1',
    effects: [
      { key: 'ice', trigger: ['applyNegativeStatus'], appliedStatus: '霜渐效应', window: true, seconds: 6 },
      { key: 'water', trigger: ['heal'], window: true, seconds: 6 },
    ],
    windowBuff: {
      source: 'together',
      stat: 'attackPercent',
      value,
      windows: ['ice', 'water'],
      refreshOnHandover: true,
    },
  }) as const;

test('治疗与异常双窗实时取交集，周期预告不触发，满血治疗和入场治疗均触发', () => {
  const model: CharacterModel = {
    ...sanhua,
    onCast: a =>
      a.input === 'dodge'
        ? {
            heals: [
              { source: 'schedule', target: 'active', interval: 2 },
              { source: 'future', target: 'next' },
            ],
            periodicHealing: [
              { state: 'pulse', interval: 2, count: 1, heal: { source: 'tick', target: 'active', maxHpRatio: 0.1 } },
            ],
          }
        : {},
    delayedAttack: [
      { state: 'snow', tick: () => ({ hits: [], effect: { negativeStatus: { name: '霜渐效应', stacks: 1 } } }) },
      {
        state: 'entry',
        tick: () => ({ hits: [], effect: { entryHealing: { heal: { source: 'entry', maxHpRatio: 0.1 } } } }),
      },
    ],
  };
  const b = startBattle(model, {
    character: model.id,
    hp: { current: 100, max: 100 },
    equipment: { weapon: pairedWindows(0.2) },
  });
  assert.ok(b.input('dodge').ok);
  assert.equal(b.observe().equipment?.windows, undefined);
  const tick = (state: string) => b.run([{ type: 'periodicTick', state }]);
  const pulse = tick('pulse');
  assert.ok(pulse.ok);
  assert.equal(pulse.events[0].find(e => e.type === 'healing')?.restored, 0);
  assert.deepEqual(b.observe().equipment?.windows, ['water']);
  assert.ok(!b.observe().buffs.some(x => x.source === 'together'));
  assert.ok(tick('snow').ok);
  const attack = b.input('basicAttack');
  assert.ok(attack.ok);
  assert.equal(attack.events.find(e => e.type === 'hit')?.modifiers.find(m => m.source === 'together')?.value, 0.2);
  assert.ok(b.assumeStateExpired('water').ok);
  assert.ok(!b.observe().buffs.some(x => x.source === 'together'));
  assert.ok(tick('entry').ok);
  assert.ok(b.observe().buffs.some(x => x.source === 'together'));
  assert.ok(b.assumeStateExpired('ice').ok);
  assert.ok(!b.observe().buffs.some(x => x.source === 'together'));
});

test('前台分别取得的资格跨过期和普通切出保留，延奏刷新一次，后台仍可开窗，同名只取最高', () => {
  const equip = (character: number, value: number) => ({ character, equipment: { weapon: pairedWindows(value) } });
  const ticks: CharacterModel['delayedAttack'] = [
    { state: 'snow', tick: () => ({ hits: [], effect: { negativeStatus: { name: '霜渐效应', stacks: 1 } } }) },
    { state: 'heal', tick: () => ({ hits: [], effect: { heals: [{ source: 'heal', target: 'team', ratio: 0.1 }] } }) },
  ];
  const team = startTeam([equip(sanhua.id, 0.2), equip(mortefi.id, 0.3), { character: verina.id }], id => ({
    model:
      id === sanhua.id
        ? { ...sanhua, delayedAttack: ticks }
        : id === mortefi.id
          ? { ...mortefi, delayedAttack: ticks }
          : verina,
  }));
  const a = sanhua.id,
    b = mortefi.id;
  assert.ok(team.tick(a, 'snow').ok);
  assert.ok(team.expire(a, 'ice').ok);
  assert.ok(team.tick(a, 'heal').ok);
  assert.ok(team.expire(a, 'water').ok);
  assert.ok(team.swap(b, 'normal').ok);
  assert.deepEqual(team.observe(a).equipment?.handoverWindows, ['ice', 'water']);
  assert.ok(team.swap(a, 'normal').ok);
  assert.ok(team.swap(verina.id, 'intro').ok);
  assert.deepEqual(team.observe(a).equipment?.windows, ['ice', 'water']);
  assert.equal(team.observe(a).equipment?.handoverWindows, undefined);
  const hits = (events: BattleEvent[]) =>
    events
      .find(e => e.type === 'hit')
      ?.modifiers.filter(m => m.source === 'together')
      .map(m => m.value);
  const attack = () => {
    const result = team.act({ type: 'input', input: 'basicAttack' });
    assert.ok(result.ok);
    return hits(result.events);
  };
  assert.deepEqual(attack(), [0.2]);
  assert.ok(team.tick(b, 'heal').ok);
  assert.ok(team.tick(b, 'snow').ok);
  assert.equal(team.observe(b).equipment?.handoverWindows, undefined);
  assert.deepEqual(attack(), [0.3]);
  assert.ok(team.expire(b, 'water').ok);
  assert.deepEqual(attack(), [0.2]);
  assert.ok(team.expire(a, 'ice').ok);
  assert.deepEqual(attack(), []);
  assert.ok(team.swap(a, 'normal').ok);
  assert.ok(team.swap(b, 'intro').ok);
  assert.deepEqual(team.observe(a).equipment?.windows, ['water']);
});

test('装备者附加指定异常时锁定实时共鸣效率，队友共享攻击加成，再次触发时刷新并封顶', () => {
  const sonata = {
    source: 'set',
    pieces: 5,
    version: '1',
    dataVersion: '1',
    id: 1,
    trigger: ['applyNegativeStatus'],
    appliedStatus: '霜渐效应',
    onTriggerBuffs: [
      {
        source: 'feather',
        scope: 'team',
        stat: 'attackPercent',
        value: 0.1,
        scaleByEnergyRegen: { cap: 0.25 },
        seconds: 10,
      },
    ],
  } as const;
  const caster: CharacterModel = {
    ...sanhua,
    delayedAttack: {
      state: 'ice',
      tick: () => ({ hits: [], effect: { negativeStatus: { name: '霜渐效应', stacks: 1 } } }),
    },
  };
  const ally: CharacterModel = {
    ...mortefi,
    onCast: a =>
      a.input === 'dodge'
        ? { buffs: [{ source: 'energy', scope: 'team', stat: 'energyRegen', value: 1, seconds: 10 }] }
        : {},
    onHit: () => ({ negativeStatus: { name: '霜渐效应', stacks: 1 } }),
  };
  const team = startTeam(
    [
      { character: ally.id },
      { character: caster.id, energyRegen: 1.8, equipment: { sonata } },
      { character: verina.id },
    ],
    id => ({
      model: id === caster.id ? caster : id === ally.id ? ally : verina,
    }),
  );
  const attack = () => {
    const step = team.act({ type: 'input', input: 'basicAttack' });
    assert.ok(step.ok);
    return step.events.find(e => e.type === 'hit')?.modifiers.find(m => m.source === 'feather')?.value;
  };
  assert.equal(attack(), undefined);
  assert.ok(!team.observe(caster.id).buffs.length);
  assert.ok(team.tick(caster.id, 'ice').ok);
  assert.ok(team.act({ type: 'input', input: 'dodge' }).ok);
  assert.equal(attack(), 1.8 * 0.1);
  assert.ok(team.tick(caster.id, 'ice').ok);
  assert.ok(team.expire(ally.id, 'energy').ok);
  assert.equal(attack(), 0.25);
  assert.ok(team.expire(caster.id, 'feather').ok);
  assert.equal(attack(), undefined);
});

test('限次声骸只由自身真实附加触发，跨切人按装备者回能，先扣次数与间隔，重召和到期清理', () => {
  const echo = {
    source: 'tower',
    version: '1',
    id: 1,
    dataVersion: '1',
    element: 'havoc',
    level: 5,
    charges: 1,
    max: 1,
    recharge: 20,
    lead: [],
    damageId: 28004303,
    multiplier: 1.0944,
    energy: 152,
    activeDamageHit: {
      state: 'sword',
      count: 4,
      seconds: 15,
      interval: 1,
      appliedStatus: '虚湮效应',
      damageId: 28004301,
      multiplier: 0.4104,
      energy: 57,
    },
  } as const;
  const apply = { negativeStatus: { name: '虚湮效应', stacks: 1 } } as const;
  const wearer: CharacterModel = {
    ...sanhua,
    delayedAttack: { state: 'add', tick: () => ({ hits: [], effect: apply }) },
    onDamage: type => (type === 'echo' ? apply : {}),
  };
  const ally: CharacterModel = { ...mortefi, onHit: () => apply };
  const team = startTeam(
    [{ character: wearer.id, energyRegen: 2, equipment: { echo } }, { character: ally.id }, { character: verina.id }],
    id => ({
      model: id === wearer.id ? wearer : id === ally.id ? ally : verina,
    }),
  );
  const cast = { type: 'execute', action: 'tower' } as const;
  const remaining = () => team.observe(wearer.id).activeDamageHit?.remaining;
  assert.ok(team.act(cast).ok);
  assert.ok(team.act({ type: 'input', input: 'basicAttack' }).ok);
  assert.ok(team.act({ type: 'targetState', state: '虚湮效应', active: true }).ok);
  assert.ok(team.swap(ally.id, 'normal').ok);
  assert.ok(team.act({ type: 'input', input: 'basicAttack' }).ok);
  assert.equal(remaining(), 4);
  for (let i = 0; i < 4; i++) {
    if (i) assert.ok(team.ready(wearer.id, 'sword').ok);
    const step = team.tick(wearer.id, 'add');
    assert.ok(step.ok);
    const hits = step.events.filter(e => e.type === 'echoHit');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].source, wearer.id);
    assert.equal(hits[0].damageId, 28004301);
    assert.equal(hits[0].action, 'sword');
    assert.equal(hits[0].attackMultiplier, 0.4104);
    assert.ok(step.events.some(e => e.type === 'resource' && e.base === 0.57 && e.amount === 1.14));
    assert.equal(remaining(), i === 3 ? undefined : 3 - i);
    const blocked = team.tick(wearer.id, 'add');
    assert.ok(blocked.ok && !blocked.events.some(e => e.type === 'echoHit'));
  }
  assert.ok(team.swap(wearer.id, 'normal').ok);
  for (let i = 0; i < 2; i++) {
    assert.ok(team.ready(wearer.id, 'tower').ok);
    assert.ok(team.act(cast).ok);
    assert.equal(remaining(), 4);
    assert.ok(team.tick(wearer.id, 'add').ok);
    assert.equal(remaining(), 3);
  }
  assert.ok(team.expire(wearer.id, 'sword').ok);
  assert.equal(remaining(), undefined);
  assert.ok(!team.observe(wearer.id).cooldowns.includes('sword'));
});

test('满层施放奖励在施放前锁定，仅作用于匹配类别的本次主命中', () => {
  const model: CharacterModel = {
    ...sanhua,
    actions: [
      { id: 'basic', input: 'basicAttack', node: 1, damageType: 'basic', hits: [1] },
      { id: 'ultimate', input: 'liberation', node: 3, damageType: 'basic', hits: [1, 1, 1] },
      { id: 'alias', input: 'resonanceSkill', castInput: 'liberation', node: 3, damageType: 'basic', hits: [1] },
      { id: 'other', input: 'heavyAttack', castInput: 'liberation', node: 3, damageType: 'liberation', hits: [1] },
    ],
    resolve: s => ({
      ...sanhua.resolve(s),
      basicAttack: 'basic',
      liberation: 'ultimate',
      resonanceSkill: 'alias',
      heavyAttack: 'other',
    }),
    hitEnergy: { 1: 0 },
    onFinish: a =>
      a.id === 'ultimate' ? { hits: [{ source: 'follow', damageType: 'basic', node: 1, damageId: 1 }] } : {},
  };
  const equipment = {
    sonata: {
      id: 26,
      source: 'set',
      version: '1',
      dataVersion: '1',
      pieces: 5,
      hitTypes: ['basic'],
      stat: 'spectroBonus',
      value: 0.1,
      max: 3,
      seconds: 5,
      atMaxOnCast: { input: 'liberation', stat: 'basicBonus', value: 0.4 },
    },
  } as const;
  const b = startBattle(model, { character: model.id, equipment });
  const bonuses = (name: string) => {
    const result = b.execute(name);
    assert.ok(result.ok);
    return result.events
      .filter(e => e.type === 'hit')
      .map(e => e.modifiers.find(m => m.source === 'set' && m.stat === 'basicBonus')?.value ?? 0);
  };
  assert.deepEqual(bonuses('basic'), [0]);
  assert.deepEqual(bonuses('basic'), [0]);
  assert.deepEqual(bonuses('ultimate'), [0, 0, 0, 0]);
  assert.deepEqual(bonuses('basic'), [0]);
  assert.deepEqual(bonuses('ultimate'), [0.4, 0.4, 0.4, 0]);
  assert.deepEqual(bonuses('basic'), [0]);
  assert.deepEqual(bonuses('other'), [0]);
  assert.deepEqual(bonuses('alias'), [0.4]);
  assert.ok(b.assumeStateExpired('set').ok);
  assert.deepEqual(bonuses('ultimate'), [0, 0, 0, 0]);
});

test('固有技能从开战起影响后台共享回能，未解锁时不生效，与首位和面板加算', () => {
  const model: CharacterModel = {
    ...sanhua,
    passives: ['蓝图'],
    passiveEnergyRegen: { passive: '蓝图', value: 0.1 },
    modifiers: (_, state) => [{ source: 'efficiency', stat: 'critRate', value: ((state.energyRegen ?? 1) - 1) / 2 }],
  };
  for (const passives of [[], ['蓝图']]) {
    const result = startBattle(model, { character: model.id, passives }).input('resonanceSkill');
    assert.ok(result.ok);
    const expected = passives.length ? 1.1 : 1;
    assert.ok(result.events.some(e => e.type === 'resource' && e.kind === 'hit' && e.efficiency === expected));
    const crit = result.events.find(e => e.type === 'hit')?.modifiers.find(m => m.source === 'efficiency');
    assert.ok(crit && Math.abs(crit.value - (passives.length ? 0.05 : 0)) < 1e-9);
    const equipment = { echo: { ...无常凶鹭(5), lead: [{ stat: 'energyRegen', value: 0.1 }] } } as const;
    const team = startTeam(
      [
        { character: mortefi.id },
        { character: model.id, energyRegen: 1.2, equipment, passives },
        { character: verina.id },
      ],
      id => ({ model: id === model.id ? model : id === mortefi.id ? mortefi : verina }),
    );
    assert.ok(team.act({ type: 'input', input: 'basicAttack' }).ok);
    const gains = team.trace
      .filter(step => step.character === model.id)
      .flatMap(step => step.events.flatMap(e => (e.type === 'resource' && e.kind === 'hit' ? [e.efficiency] : [])));
    assert.ok(gains.length && gains.every(value => value && Math.abs(value - (passives.length ? 1.4 : 1.3)) < 1e-9));
  }
});

test('首位声骸常驻共鸣效率只计入装备者回能一次，逐击伤害不携带效率', () => {
  const equipment = { echo: { ...无常凶鹭(5), lead: [{ stat: 'energyRegen', value: 0.1 }] } } as const;
  const team = startTeam(
    [{ character: sanhua.id, equipment, energyRegen: 1.2 }, { character: mortefi.id }, { character: verina.id }],
    id => ({ model: id === sanhua.id ? sanhua : id === mortefi.id ? mortefi : verina }),
  );
  const result = team.act({ type: 'input', input: 'resonanceSkill' });
  assert.ok(result.ok);
  const hit = result.events.find(e => e.type === 'hit');
  assert.ok(hit && !hit.modifiers.some(m => m.stat === 'energyRegen'));
  for (const [character, rate] of [
    [sanhua.id, 1.3],
    [mortefi.id, 1],
    [verina.id, 1],
  ]) {
    const gains = team.trace
      .filter(step => step.character === character)
      .flatMap(step => step.events.flatMap(e => (e.type === 'resource' && e.kind === 'hit' ? [e.efficiency] : [])));
    assert.ok(gains.length);
    assert.ok(gains.every(value => value === rate));
  }
});

test('变奏登场召唤声骸独立结算异属性伤害，零充能也生效且不触发声骸施放', () => {
  const echo = {
    ...无常凶鹭(5),
    element: 'electro' as const,
    source: 'summon',
    charges: 0,
    introHit: { damageId: 123, multiplier: 4.05, energy: 0 },
  };
  const equipment = {
    echo,
    weapon: {
      id: 1,
      version: '1',
      dataVersion: '1',
      rank: 1,
      source: 'weapon',
      effects: [
        { key: 'cast', trigger: ['echoCast'], stat: 'attackPercent', value: 0.1 },
        { key: 'hit', hitTypes: ['echo'], stat: 'attackPercent', value: 0.1 },
      ],
    },
  } as const;
  const team = startTeam(
    [{ character: mortefi.id }, { character: sanhua.id, equipment }, { character: verina.id }],
    id => ({
      model: id === sanhua.id ? sanhua : id === mortefi.id ? mortefi : verina,
    }),
  );
  assert.ok(team.swap(sanhua.id, 'normal').ok);
  assert.equal(team.swap(sanhua.id, 'intro').ok, false);
  assert.ok(!team.trace.flatMap(step => step.events).some(e => e.type === 'echoHit'));
  assert.ok(team.swap(verina.id, 'normal').ok);
  const intro = team.swap(sanhua.id, 'intro');
  assert.ok(intro.ok);
  assert.deepEqual(
    intro.events.filter(e => e.type === 'hit' || e.type === 'echoHit').map(e => e.type),
    ['hit', 'echoHit'],
  );
  assert.ok(!intro.events.some(e => e.type === 'cast' && e.echoCast));
  const gear = team.observe(sanhua.id).equipment;
  assert.equal(gear?.charges, 0);
  assert.deepEqual(gear?.stacks, { hit: 1 });
  const result = settleCharacterDamage(sanhua.id, [intro.events], {
    level: 90,
    attack: 100,
    baseAttack: 80,
    critRate: 0,
    critDamage: 1.5,
    skillLevels: { 6: 10 },
    electroBonus: 0.25,
    glacioBonus: 0.5,
    enemy: { id: 'enemy', level: 90, glacioResistance: 0, electroResistance: 0.3 },
  });
  assert.deepEqual(result.unresolved, []);
  const summon = result.hits[1];
  assert.equal(summon.event.source, sanhua.id);
  assert.equal(summon.event.damageId, 123);
  assert.equal(summon.skillLevel, 5);
  assert.equal(summon.input.multiplier, 4.05);
  assert.equal(summon.input.bonus, 0.25);
  assert.equal(summon.input.resistance, 0.3);
});

const shieldGear = {
  weapon: {
    id: 1,
    version: '1',
    dataVersion: '1',
    rank: 1,
    source: 'weapon',
    trigger: ['shield'],
    interval: 0.5,
    seconds: 7,
    max: 5,
    appliesTo: 'heavy',
    stat: 'defenseIgnore',
    value: 0.072,
  },
  sonata: {
    id: 2,
    version: '1',
    dataVersion: '1',
    pieces: 3,
    source: 'set',
    trigger: ['shield'],
    interval: 0.5,
    seconds: 4,
    max: 5,
    stat: 'attackPercent',
    value: 0.06,
  },
} as const;

test('变奏视作满层不写入真实层数，获盾叠层与窗口各自到期', () => {
  const gear = startEquipment({
    weapon: {
      id: 1,
      source: 'weapon',
      rank: 1,
      version: '1',
      dataVersion: '1',
      effects: [
        { key: 'peak', trigger: ['intro'], window: true, seconds: 3 },
        {
          key: 'guard',
          trigger: ['shield'],
          stat: 'defenseIgnore',
          value: 0.072,
          appliesTo: 'liberation',
          max: 5,
          interval: 0.5,
          seconds: 7,
          fullStacksWhile: 'peak',
        },
      ],
    },
  });
  const values = () => gear.modifiers('liberation').map(m => m.value);
  gear.cast('intro', []);
  assert.deepEqual(gear.observe().stacks, {});
  assert.deepEqual(values(), [0.36]);
  assert.deepEqual(gear.modifiers('heavy'), []);
  gear.cast('shield', []);
  gear.cast('shield', []);
  assert.equal(gear.observe().stacks.guard, 1);
  assert.deepEqual(values(), [0.36]);
  assert.ok(gear.expire('peak'));
  assert.deepEqual(values(), [0.072]);
  assert.ok(gear.ready('guard'));
  gear.cast('shield', []);
  assert.deepEqual(values(), [0.144]);
  gear.cast('intro', []);
  assert.ok(gear.expire('guard'));
  assert.deepEqual(values(), [0.36]);
  assert.ok(gear.expire('peak'));
  assert.deepEqual(values(), []);
});

test('伤害后获盾从下次命中受益，盾与装备间隔独立，无视防御限重击', () => {
  const model: CharacterModel = {
    ...sanhua,
    cooldownGroups: ['guard'],
    onDamage: (_, s) =>
      s.cooldowns.has('guard')
        ? {}
        : {
            shields: [{ source: 'guard', seconds: 5 }],
            cooldowns: [{ group: 'guard', seconds: 0.5 }],
          },
  };
  const b = startBattle(model, { character: model.id, equipment: shieldGear });
  const opening = b.input('basicAttack');
  assert.ok(opening.ok);
  assert.deepEqual(opening.events.find(e => e.type === 'hit')?.modifiers, []);
  const next = b.input('basicAttack');
  assert.ok(next.ok);
  assert.deepEqual(
    next.events.find(e => e.type === 'hit')?.modifiers.map(m => m.source),
    ['set'],
  );
  assert.ok(!next.events.some(e => e.type === 'shield'));
  assert.ok(b.assumeCooldownReady('guard').ok);
  assert.ok(b.assumeCooldownReady('weapon').ok);
  const heavy = b.input('heavyAttack');
  assert.ok(heavy.ok);
  const hits = heavy.events.filter(e => e.type === 'hit');
  assert.deepEqual(
    hits[0].modifiers.map(m => m.value),
    [0.072, 0.06],
  );
  assert.deepEqual(
    hits[1].modifiers.map(m => m.value),
    [0.144, 0.06],
  );
  assert.equal(heavy.events.filter(e => e.type === 'shield').length, 1);
});

test('队伍施放奖励的护盾在变奏首击前只触发获盾者装备，普通切入不触发', () => {
  const giver: CharacterModel = {
    ...sanhua,
    onPartyCast: cast => (cast.castInput === 'intro' ? { source: 'field', shieldSeconds: 10 } : undefined),
  };
  const team = startTeam(
    [giver, mortefi, verina].map(m => ({ character: m.id, equipment: shieldGear })),
    id => ({
      model: id === giver.id ? giver : id === mortefi.id ? mortefi : verina,
    }),
  );
  assert.ok(team.swap(verina.id, 'normal').ok);
  assert.ok(!team.trace.flatMap(s => s.events).some(e => e.type === 'shield'));
  for (const recipient of [mortefi.id, giver.id]) {
    const intro = team.swap(recipient, 'intro');
    assert.ok(intro.ok);
    const shield = intro.events.find(e => e.type === 'shield');
    assert.equal(shield?.origin, giver.id);
    assert.equal(shield?.recipient, recipient);
    assert.ok(intro.events.find(e => e.type === 'hit')?.modifiers.some(m => m.source === 'set'));
    if (recipient !== giver.id) assert.deepEqual(team.observe(giver.id).equipment?.stacks, {});
  }
});

const blessing = {
  source: 'blessing',
  scope: 'self',
  stat: 'amplification',
  value: 0.04,
  maxStacks: 10,
  maxStackBonus: 0.4,
  untilSwap: true,
  seconds: 10,
} as const;
const fieldOwner: CharacterModel = {
  ...mortefi,
  onCast(action) {
    if (action.input !== 'liberation') return {};
    return {
      states: [{ name: 'field', seconds: 30 }],
      shields: [{ source: 'party guard', target: 'team', seconds: 30, ratio: 1.6 }],
      buffs: [{ ...blessing, stacks: 5 }],
      periodicHealing: [
        {
          state: 'pulse',
          untilState: 'field',
          count: 6,
          interval: 5,
          heal: { source: 'pulse', target: 'active', ratio: 0.1 },
          activeStaminaGain: 20,
        },
      ],
    };
  },
  onPartyShield(shield, state) {
    if (state.states.has('field') && shield.recipientState.active)
      return { buff: blessing, cooldown: { group: 'interval', seconds: 0.5 } };
  },
};
const fieldOptions = {
  character: fieldOwner.id,
  stamina: 30,
  healingStats: { attack: 100, baseAttack: 100, healingBonus: 0, skillLevels: {} },
};
const openField = { type: 'input', input: 'liberation' } as const;

const shieldObserver: CharacterModel = {
  ...sanhua,
  resources: { ...sanhua.resources, gauge: 50 },
  cooldownGroups: ['self', 'ally'],
  validInitialState: () => true,
  onCast: () => ({
    shields: [
      { source: 'first', seconds: 5, attribute: 'maxHp', ratio: 0.016, flat: 700 },
      { source: 'extra', seconds: 5, attribute: 'maxHp', ratio: 0.008, flat: 350 },
    ],
  }),
  onShieldReceived(shield, s) {
    const self = shield.recipient === sanhua.id;
    const group = self ? 'self' : 'ally';
    const bonus = !self && s.states.has('once');
    const ready = !s.cooldowns.has(group);
    if (!ready && !bonus) return;
    return {
      gains: [{ resource: 'gauge', amount: (ready ? (self ? 1 : 2) : 0) + (bonus ? 15 : 0) }],
      cooldowns: ready ? [{ group, seconds: 0.5 }] : [],
      removeStates: bonus ? ['once'] : [],
    };
  },
};

test('生命转化逐击读取面板、装备、自身与队友增益，不递归调用角色修正', () => {
  const owner: CharacterModel = {
    ...sanhua,
    modifiers: (_, s) =>
      s.maxHp === undefined ? [] : [{ source: 'conversion', stat: 'attackFlat', value: s.maxHp * 0.036 }],
    onCast: () => ({ shields: [{ source: 'guard', attribute: 'maxHp', ratio: 0.5, seconds: 5 }] }),
    onHit: () => ({ buffs: [{ source: 'own', scope: 'self', stat: 'hpPercent', value: 0.1, seconds: 5 }] }),
  };
  const ally: CharacterModel = {
    ...mortefi,
    initialBuffs: () => [{ source: 'team', scope: 'team', stat: 'hpPercent', value: 0.2, seconds: 10 }],
  };
  const team = startTeam(
    [
      {
        character: owner.id,
        hp: { current: 100, max: 1000 },
        healingStats: { ...fieldOptions.healingStats, maxHp: 45000, baseHp: 10000 },
        equipment: {
          weapon: {
            id: 1,
            rank: 1,
            source: 'gear',
            version: '1',
            dataVersion: '1',
            passive: true,
            stat: 'hpPercent',
            value: 0.3,
          },
        },
      },
      { character: ally.id },
      { character: verina.id },
    ],
    id => ({ model: id === owner.id ? owner : id === ally.id ? ally : verina }),
  );
  const attack = team.act({ type: 'execute', action: '重击' });
  assert.ok(attack.ok);
  assert.equal(attack.events.find(e => e.type === 'shield')?.amount, 25000);
  const values = (events: BattleEvent[]) =>
    events.filter(e => e.type === 'hit').map(e => e.modifiers.find(m => m.source === 'conversion')?.value);
  assert.deepEqual(values(attack.events).slice(0, 2), [50000 * 0.036, 51000 * 0.036]);
  assert.ok(team.expire(ally.id, 'team').ok);
  const next = team.act({ type: 'input', input: 'basicAttack' });
  assert.ok(next.ok);
  assert.equal(values(next.events)[0], 49000 * 0.036);
  for (const hp of [undefined, { current: 100, max: 30000 }]) {
    const b = startBattle(owner, { character: owner.id, hp });
    const result = b.input('basicAttack');
    assert.ok(result.ok);
    assert.equal(values(result.events)[0], hp ? hp.max * 0.036 : undefined);
  }
});

test('共鸣链免死盾按生命上限计算并触发获盾收益，免死冷却独立', () => {
  const owner: CharacterModel = {
    ...shieldObserver,
    deathProtection: { source: 'guard', sequence: 5, attribute: 'maxHp', ratio: 0.5, seconds: 15, cooldown: 600 },
  };
  const battle = (sequence: number) =>
    startBattle(owner, { character: owner.id, hp: { current: 100, max: 40000 }, sequence });
  const lethal = { type: 'lethalHit', remainingHp: 1 } as const;
  assert.equal(battle(4).run([lethal]).ok, false);
  const b = battle(5);
  const result = b.run([lethal]);
  assert.ok(result.ok);
  assert.equal(result.events[0].find(e => e.type === 'shield')?.amount, 20000);
  assert.equal(b.observe().resources.gauge.value, 1);
  assert.ok(b.assumeStateExpired('guard').ok);
  assert.equal(b.run([lethal]).ok, false);
  assert.ok(b.assumeCooldownReady('guard').ok);
  assert.ok(b.run([lethal]).ok);
});

test('本人获盾按实时生命上限加固定值，重复获盾受自身间隔约束', () => {
  const b = startBattle(shieldObserver, {
    character: shieldObserver.id,
    states: ['once'],
    healingStats: { ...fieldOptions.healingStats, maxHp: 20000, baseHp: 10000 },
    equipment: {
      weapon: {
        id: 1,
        rank: 1,
        version: '1',
        dataVersion: '1',
        source: 'hp',
        passive: true,
        stat: 'hpPercent',
        value: 0.5,
      },
    },
  });
  const result = b.input('basicAttack');
  assert.ok(result.ok);
  assert.deepEqual(
    result.events.filter(e => e.type === 'shield').map(e => [e.attribute, e.amount]),
    [
      ['maxHp', 1100],
      ['maxHp', 550],
    ],
  );
  assert.equal(b.observe().resources.gauge.value, 1);
  assert.ok(b.observe().states.includes('once'));
  assert.ok(b.assumeCooldownReady('self').ok);
  assert.ok(b.input('basicAttack').ok);
  assert.equal(b.observe().resources.gauge.value, 2);
});

test('后台按实际受盾者结算自身与队友两组间隔，额外一次性奖励独立，受盾者增益保留', () => {
  for (const blocked of [false, true]) {
    const team = startTeam(
      [
        fieldOptions,
        {
          character: shieldObserver.id,
          resources: { gauge: 25 },
          states: ['once'],
          cooldowns: blocked ? ['ally'] : [],
        },
        { character: verina.id },
      ],
      id => ({ model: id === fieldOwner.id ? fieldOwner : id === shieldObserver.id ? shieldObserver : verina }),
    );
    assert.ok(team.act(openField).ok);
    const observed = team.observe(shieldObserver.id);
    assert.equal(observed.resources.gauge.value, blocked ? 41 : 43);
    assert.ok(!observed.states.includes('once'));
    assert.ok(observed.cooldowns.includes('self') && observed.cooldowns.includes('ally'));
    assert.equal(team.observe(fieldOwner.id).buffs[0].stacks, 6);
    const order = team.trace.flatMap(step =>
      step.events.flatMap(e => {
        if (e.type === 'shield') return [e.recipient];
        if (e.type !== 'resource' || e.resource !== 'gauge') return [];
        assert.equal(step.character, shieldObserver.id);
        return [e.after.value];
      }),
    );
    assert.deepEqual(order, [fieldOwner.id, blocked ? 40 : 42, shieldObserver.id, blocked ? 41 : 43, verina.id]);
  }
});

test('具名固定回能与治疗独立计次，后台不共享、不乘效率，耗尽或领域结束后拒绝', () => {
  const owner: CharacterModel = {
    ...fieldOwner,
    onCast(action, state) {
      if (action.input !== 'liberation') return {};
      return {
        ...fieldOwner.onCast?.(action, state),
        periodicResonance: [
          { state: 'energy', source: 'passive', untilState: 'field', count: 2, interval: 1, resonance: 1 },
        ],
      };
    },
  };
  const team = startTeam(
    [{ ...fieldOptions, energyRegen: 2 }, { character: sanhua.id }, { character: verina.id }],
    id => ({ model: id === owner.id ? owner : id === sanhua.id ? sanhua : verina }),
  );
  assert.ok(team.act(openField).ok);
  assert.ok(team.tick(owner.id, 'pulse').ok);
  assert.deepEqual(team.observe(owner.id).periodicResonance, [{ state: 'energy', remaining: 2, interval: 1 }]);
  assert.ok(team.tick(owner.id, 'energy').ok);
  assert.ok(team.swap(sanhua.id, 'normal').ok);
  const before = team.observe(sanhua.id).resources.resonance.value;
  const pulse = team.tick(owner.id, 'energy');
  assert.ok(pulse.ok);
  const gain = pulse.events.find(e => e.type === 'resource');
  assert.equal(gain?.kind, 'fixed');
  assert.equal(gain?.source, 'fixed:passive');
  assert.equal(gain?.amount, 1);
  assert.equal(team.observe(sanhua.id).resources.resonance.value, before);
  assert.equal(team.observe(owner.id).periodicHealing?.[0].remaining, 5);
  assert.equal(team.tick(owner.id, 'energy').ok, false);
  assert.ok(team.swap(owner.id, 'normal').ok);
  assert.ok(team.ready(owner.id, 'liberation').ok);
  assert.ok(team.act(openField).ok);
  assert.ok(team.expire(owner.id, 'field').ok);
  assert.equal(team.tick(owner.id, 'energy').ok, false);
  assert.equal(team.tick(owner.id, 'pulse').ok, false);
});

test('全队各自获盾且只有登场者叠层，后台治疗与耐力跟随登场者，领域到期停止回复', () => {
  const team = startTeam(
    [
      fieldOptions,
      { character: sanhua.id, equipment: shieldGear, stamina: 0, hp: { current: 50, max: 100 } },
      { character: verina.id },
    ],
    id => ({ model: id === fieldOwner.id ? fieldOwner : id === sanhua.id ? sanhua : verina }),
  );
  assert.ok(team.act(openField).ok);
  assert.deepEqual(
    team.trace.flatMap(step =>
      step.events.flatMap(e => (e.type === 'shield' ? [[step.character, e.recipient, e.origin, e.amount]] : [])),
    ),
    [fieldOwner, sanhua, verina].map(m => [m.id, m.id, fieldOwner.id, 160]),
  );
  assert.equal(team.observe(fieldOwner.id).buffs[0].stacks, 6);
  assert.equal(team.observe(sanhua.id).equipment?.stacks.weapon, 1);
  assert.deepEqual(team.observe(sanhua.id).buffs, []);
  assert.ok(team.swap(sanhua.id, 'normal').ok);
  assert.deepEqual(team.observe(fieldOwner.id).buffs, []);
  assert.ok(team.tick(fieldOwner.id, 'pulse').ok);
  assert.equal(team.observe(sanhua.id).hp?.current, 60);
  assert.equal(team.observe(sanhua.id).stamina, 20);
  assert.equal(team.observe(fieldOwner.id).stamina, 30);
  assert.ok(
    team.trace.some(
      step => step.character === sanhua.id && step.events.some(e => e.type === 'stamina' && e.after === 20),
    ),
  );
  assert.ok(team.swap(verina.id, 'normal').ok);
  assert.ok(team.tick(fieldOwner.id, 'pulse').ok);
  assert.equal(team.observe(sanhua.id).stamina, 20);
  assert.equal(team.observe(verina.id).stamina, undefined);
  assert.ok(team.expire(fieldOwner.id, 'field').ok);
  assert.equal(team.tick(fieldOwner.id, 'pulse').ok, false);
  const solo = startBattle(fieldOwner, fieldOptions);
  assert.ok(solo.run([openField, { type: 'periodicTick', state: 'pulse' }]).ok);
  assert.equal(solo.observe().stamina, 50);
  assert.equal(solo.observe().buffs[0].stacks, 6);
});

test('变奏获盾在首击前生效，命中获盾从下一击生效，间隔、刷新、满层与离场按受益人处理', () => {
  const receiver: CharacterModel = {
    ...sanhua,
    onDamage: () => ({ shields: [{ source: 'guard', seconds: 5 }] }),
  };
  const giver: CharacterModel = {
    ...verina,
    onPartyCast: cast => (cast.castInput === 'intro' ? { source: 'entry', shieldSeconds: 10 } : undefined),
  };
  const team = startTeam([fieldOptions, { character: receiver.id }, { character: giver.id }], id => ({
    model: id === fieldOwner.id ? fieldOwner : id === receiver.id ? receiver : giver,
  }));
  assert.ok(team.act(openField).ok);
  const intro = team.swap(receiver.id, 'intro');
  assert.ok(intro.ok);
  assert.ok(intro.events.some(e => e.type === 'shield' && e.origin === giver.id && e.recipient === receiver.id));
  assert.ok(intro.events.find(e => e.type === 'hit')?.modifiers.some(m => m.source === 'blessing' && m.value === 0.04));
  assert.equal(team.observe(receiver.id).buffs[0].stacks, 1);
  for (let i = 2; i <= 11; ++i) {
    assert.ok(team.ready(receiver.id, 'interval').ok);
    const attack = team.act({ type: 'input', input: 'heavyAttack', hitOffsetsMs: [0, 100, 200, 300, 400] });
    assert.ok(attack.ok);
    const hits = attack.events.filter(e => e.type === 'hit');
    const values = hits.map(e => e.modifiers.find(m => m.source === 'blessing')?.value);
    const expected = i >= 10 ? 0.8 : i * 0.04;
    assert.deepEqual(values, [i > 10 ? 0.8 : (i - 1) * 0.04, expected, expected, expected, expected]);
    assert.equal(attack.events.filter(e => e.type === 'buff' && e.refresh).length, 1);
  }
  assert.ok(team.expire(receiver.id, 'blessing').ok);
  assert.deepEqual(team.observe(receiver.id).buffs, []);
  assert.ok(team.ready(receiver.id, 'interval').ok);
  assert.ok(team.act({ type: 'input', input: 'basicAttack' }).ok);
  assert.equal(team.observe(receiver.id).buffs[0].value, 0.04);
  assert.ok(team.swap(giver.id, 'intro').ok);
  assert.deepEqual(team.observe(receiver.id).buffs, []);
  assert.equal(team.observe(giver.id).buffs[0].value, 0.04);
});

test('零共鸣条件逐击读取装备者的当前值，命中回能只改变后续命中', () => {
  const sonata = {
    id: 19,
    version: '1',
    dataVersion: '3.8',
    source: 'set',
    pieces: 3,
    passive: true,
    zeroResonance: true,
    stats: [
      { stat: 'critRate', value: 0.2 },
      { stat: 'echoBonus', value: 0.35 },
    ],
  } as const;
  function replay(cap: number, resonance: number) {
    const model: CharacterModel = {
      ...sanhua,
      resources: { ...sanhua.resources, resonance: cap },
    };
    const battle = startBattle(model, {
      character: model.id,
      resources: { resonance },
      equipment: { sonata, echo: 无常凶鹭(5) },
    });
    const result = battle.run([
      { type: 'execute', action: '无常凶鹭', holdHits: 2 },
      { type: 'input', input: 'basicAttack' },
    ]);
    assert.ok(result.ok);
    return result.events
      .flat()
      .flatMap(e =>
        e.type === 'echoHit' || e.type === 'hit' ? [e.modifiers.filter(m => m.source === 'set').map(m => m.stat)] : [],
      );
  }
  const both = ['critRate', 'echoBonus'];
  assert.deepEqual(replay(100, 0), [both, [], []]);
  assert.deepEqual(replay(100, 1), [[], [], []]);
  assert.deepEqual(replay(0, 0), [both, both, ['critRate']]);
});

test('延奏可在同一装备窗口内重复交接，不消费或刷新自身增益，双方单独到期', () => {
  const owner: CharacterModel = {
    ...sanhua,
    onCast: a => (a.input === 'dodge' ? { negativeStatus: { name: '聚爆效应', stacks: 1 } } : {}),
  };
  const sonata = {
    id: 28,
    source: 'foam',
    version: '1',
    dataVersion: '3.8',
    pieces: 5,
    trigger: ['applyNegativeStatus'],
    appliedStatus: '聚爆效应',
    stat: 'fusionBonus',
    value: 0.1,
    window: true,
    seconds: 15,
    transferOnHandover: { source: 'gift', stat: 'fusionBonus', value: 0.25, seconds: 15, preserveWindow: true },
  } as const;
  const t = startTeam(
    [{ character: owner.id, equipment: { sonata } }, { character: mortefi.id }, { character: verina.id }],
    id => ({ model: id === owner.id ? owner : id === mortefi.id ? mortefi : verina }),
  );
  const gift = (id: number) => t.observe(id).received.find(m => m.source === 'gift');
  assert.ok(t.swap(mortefi.id, 'intro').ok);
  assert.equal(gift(mortefi.id), undefined);
  assert.ok(t.swap(owner.id, 'normal').ok);
  assert.ok(t.act({ type: 'input', input: 'dodge' }).ok);
  assert.ok(t.swap(verina.id, 'normal').ok);
  assert.equal(gift(verina.id), undefined);
  assert.ok(t.swap(owner.id, 'normal').ok);
  for (const id of [mortefi.id, verina.id]) {
    const start = t.trace.length;
    const intro = t.swap(id, 'intro');
    assert.ok(intro.ok);
    assert.deepEqual(gift(id), { source: 'gift', stat: 'fusionBonus', value: 0.25, seconds: 15 });
    assert.ok(intro.events.some(e => e.type === 'hit' && e.modifiers.some(m => m.source === 'gift')));
    assert.ok(
      !t
        .traceSince(start)
        .flatMap(step => step.events)
        .some(e => e.type === 'equipment' && e.source === 'foam'),
    );
    assert.deepEqual(t.observe(owner.id).equipment?.windows, ['foam']);
    assert.equal(t.observe(owner.id).equipment?.stacks.foam, 1);
    const back = t.swap(owner.id, 'intro');
    assert.ok(back.ok);
    assert.ok(back.events.some(e => e.type === 'hit' && e.modifiers.some(m => m.source === 'foam' && m.value === 0.1)));
  }
  assert.ok(t.expire(owner.id, 'foam').ok);
  assert.equal(gift(mortefi.id)?.value, 0.25);
  assert.ok(t.expire(mortefi.id, 'gift').ok);
  assert.ok(t.swap(mortefi.id, 'intro').ok);
  assert.equal(gift(mortefi.id), undefined);
  assert.equal(gift(verina.id)?.value, 0.25);
});

const sharedWindow = {
  sonata: {
    id: 30,
    source: 'set',
    version: '1',
    dataVersion: '1',
    pieces: 5,
    effects: [
      {
        key: 'snow',
        trigger: ['applyNegativeStatus'],
        appliedStatus: '霜渐效应',
        window: true,
        seconds: 15,
        interval: 25,
        transferOnHandover: { source: 'gift', stat: 'glacioBonus', value: 0.25, seconds: 15 },
      },
      {
        key: 'crit',
        hitTypes: ['liberation'],
        consumeWindow: 'snow',
        stat: 'critRate',
        value: 0.25,
        seconds: 6,
        extend: { damageType: 'liberation', seconds: 4, max: 6, interval: { group: 'extend', seconds: 0.5 } },
      },
    ],
  },
} as const;
const opener: CharacterModel = {
  ...sanhua,
  actions: sanhua.actions.map(a => {
    if (!a.damageType) return a;
    if (a.input === 'intro') return { ...a, damageType: 'liberation' };
    if (a.id === '重击') return { ...a, damageType: 'liberation', hits: Array(9).fill(1102010001) };
    return a;
  }),
  onHit: a => (a.input === 'intro' ? { negativeStatus: { name: '霜渐效应', stacks: 1 } } : {}),
};

test('命中后附加开启共享窗口，触发暴击当击不延长，后续按独立间隔延长六次', () => {
  const b = startBattle(opener, { character: opener.id, active: false, equipment: sharedWindow });
  assert.ok(b.input('intro').ok);
  assert.deepEqual(b.observe().equipment?.windows, ['snow']);
  assert.deepEqual(b.observe().equipment?.stacks, {});
  const result = b.run([
    { type: 'input', input: 'heavyAttack', hitOffsetsMs: [0, 50, 549, 550, 1050, 1550, 2050, 2550, 3050] },
  ]);
  assert.ok(result.ok);
  const events = result.events[0];
  assert.deepEqual(
    events.filter(e => e.type === 'hit').map(e => e.modifiers.some(m => m.stat === 'critRate')),
    [false, true, true, true, true, true, true, true, true],
  );
  assert.deepEqual(
    events.flatMap(e => (e.type === 'equipment' && e.key === 'crit' ? [[e.offsetMs, e.seconds]] : [])),
    [
      [0, 6],
      [50, 10],
      [550, 14],
      [1050, 18],
      [1550, 22],
      [2050, 26],
      [2550, 30],
    ],
  );
  assert.deepEqual(b.observe().equipment?.cooldowns, ['snow']);
  assert.equal(b.assumeStateExpired('snow').ok, false);
  assert.ok(b.assumeStateExpired('crit').ok);
  assert.ok(b.assumeCooldownReady('snow').ok);
  assert.equal(b.assumeCooldownReady('extend').ok, false);
});

test('装备共享窗口仅可由解放命中或真实延奏消费一次，切出保留，过期失效', () => {
  for (const mode of ['outro', 'hit', 'expire', 'swap']) {
    const t = startTeam(
      [{ character: mortefi.id }, { character: opener.id, equipment: sharedWindow }, { character: verina.id }],
      id => ({ model: id === opener.id ? opener : id === mortefi.id ? mortefi : verina }),
    );
    assert.ok(t.swap(opener.id, 'intro').ok);
    if (mode === 'hit') assert.ok(t.act({ type: 'input', input: 'liberation' }).ok);
    if (mode === 'expire') assert.ok(t.expire(opener.id, 'snow').ok);
    if (mode === 'swap') {
      assert.ok(t.swap(verina.id, 'normal').ok);
      assert.deepEqual(t.observe(opener.id).equipment?.windows, ['snow']);
      assert.ok(t.swap(opener.id, 'normal').ok);
    }
    const intro = t.swap(mortefi.id, 'intro');
    assert.ok(intro.ok);
    const granted = mode === 'outro' || mode === 'swap';
    assert.equal(
      t.observe(mortefi.id).received.some(m => m.source === 'gift'),
      granted,
    );
    assert.equal(
      intro.events.some(e => e.type === 'hit' && e.modifiers.some(m => m.source === 'gift')),
      granted,
    );
    assert.equal(t.observe(opener.id).equipment?.windows, undefined);
    assert.ok(t.observe(opener.id).equipment?.cooldowns?.includes('snow'));
    assert.ok(t.swap(opener.id, 'normal').ok);
    if (granted) {
      assert.ok(t.act({ type: 'input', input: 'liberation' }).ok);
      assert.deepEqual(t.observe(opener.id).equipment?.stacks, {});
    }
  }
});

test('延长冷却可显式解除，重新获取窗口后重置延长次数，触发失败保留窗口', () => {
  const gear = startEquipment(sharedWindow);
  const events: BattleEvent[] = [];
  gear.applyStatus('霜渐效应', events);
  gear.hit('basic', events);
  assert.deepEqual(gear.observe().windows, ['snow']);
  for (let round = 0; round < 2; round++) {
    gear.hit('liberation', events);
    gear.hit('liberation', events);
    gear.hit('liberation', events);
    assert.ok(gear.ready('extend'));
    gear.hit('liberation', events);
    assert.ok(gear.ready('extend'));
    assert.ok(gear.ready('snow'));
    gear.applyStatus('霜渐效应', events);
  }
  assert.deepEqual(
    events.flatMap(e => (e.type === 'equipment' ? [e.seconds] : [])),
    [6, 10, 14, 6, 10, 14],
  );
});

test('按伤害类别延长窗口，只有成功延长才给全队增益，重开后恢复次数', () => {
  const b = startBattle(sanhua, {
    character: sanhua.id,
    equipment: {
      weapon: {
        id: 1,
        version: '1',
        dataVersion: '1',
        rank: 1,
        source: 'weapon',
        effects: [
          {
            trigger: ['basicAttack'],
            seconds: 6,
            stat: 'liberationBonus',
            value: 0.24,
            extend: { damageType: 'heavy', seconds: 4, max: 1 },
            onExtendBuffs: [
              { source: 'team', stat: 'fusionBonus', value: 0.24, seconds: 30, scope: 'team', uniqueTeam: true },
            ],
          },
        ],
      },
    },
  });
  function heavy(extended: boolean) {
    const result = b.input('heavyAttack');
    assert.ok(result.ok);
    assert.deepEqual(
      result.events.flatMap(e =>
        e.type === 'equipment' && e.extensionSeconds ? [[e.seconds, e.extensionSeconds]] : [],
      ),
      extended ? [[10, 4]] : [],
    );
    assert.equal(result.events.filter(e => e.type === 'buff' && e.source === 'team').length, extended ? 1 : 0);
    if (extended)
      assert.deepEqual(
        result.events.filter(e => e.type === 'hit').map(e => e.modifiers.some(m => m.source === 'team')),
        [false, true, true, true, true],
      );
  }
  heavy(false);
  assert.ok(b.input('basicAttack').ok);
  heavy(true);
  assert.ok(b.assumeStateExpired('team').ok);
  heavy(false);
  assert.ok(b.input('basicAttack').ok);
  heavy(true);
  assert.ok(b.assumeStateExpired('weapon').ok);
  heavy(false);
});

test('两种伤害互相增幅，双窗口条件逐击判断，任一到期仅撤销依赖它的效果', () => {
  const requiresWindow = ['heavy', 'echo'] as const;
  const gear = startEquipment({
    weapon: {
      id: 1,
      source: 'weapon',
      version: '1',
      dataVersion: '1',
      rank: 1,
      effects: [
        {
          key: 'heavy',
          window: true,
          hitTypes: ['echo'],
          appliesTo: 'heavy',
          stat: 'amplification',
          value: 0.24,
          seconds: 6,
        },
        {
          key: 'echo',
          window: true,
          hitTypes: ['heavy'],
          appliesTo: 'echo',
          stat: 'amplification',
          value: 0.24,
          seconds: 6,
        },
        { key: 'both', passive: true, requiresWindow, stat: 'defenseIgnore', value: 0.08 },
        { key: 'proc', trigger: ['dodge'], requiresWindow, stat: 'attackPercent', value: 0.1 },
      ],
    },
  });
  const attack = (type: 'heavy' | 'echo') => {
    const active = gear.modifiers(type).map(m => m.stat);
    gear.hit(type, []);
    return active;
  };
  assert.deepEqual(attack('heavy'), []);
  gear.cast('dodge', []);
  assert.equal(gear.observe().stacks.proc, undefined);
  assert.deepEqual(attack('echo'), ['amplification']);
  assert.deepEqual(attack('heavy'), ['amplification', 'defenseIgnore']);
  assert.deepEqual(
    gear.modifiers('basic').map(m => m.stat),
    ['defenseIgnore'],
  );
  assert.ok(gear.expire('heavy'));
  assert.deepEqual(gear.observe().windows, ['echo']);
  assert.deepEqual(attack('echo'), ['amplification']);
  gear.cast('dodge', []);
  assert.equal(gear.observe().stacks.proc, 1);
  assert.ok(gear.expire('proc'));
  assert.ok(gear.expire('echo'));
  assert.deepEqual(gear.observe().windows, ['heavy']);
  assert.deepEqual(attack('heavy'), ['amplification']);
  assert.deepEqual(attack('echo'), ['amplification', 'defenseIgnore']);
});

test('装备窗口内逐击读取实际风蚀层数，加深与无视防御分别判断', () => {
  const model: CharacterModel = {
    ...sanhua,
    onHit(a, _, index) {
      if (a.input !== 'heavyAttack') return {};
      if (index === 0) return { erosion: { stacks: 1 } };
      if (index === 1) return { erosion: { clear: true } };
      return {};
    },
  };
  const b = startBattle(model, {
    character: model.id,
    targetStates: ['风蚀效应'],
    equipment: {
      weapon: {
        id: 1,
        version: '1',
        dataVersion: '1',
        source: 'weapon',
        rank: 1,
        effects: [
          { key: 'window', trigger: ['basicAttack'], window: true, seconds: 15, stat: 'defenseIgnore', value: 0.08 },
          {
            key: 'conditional',
            passive: true,
            requiresWindow: 'window',
            minErosionStacks: 1,
            stat: 'amplification',
            value: 0.2,
          },
        ],
      },
    },
  });
  const start = b.input('basicAttack');
  assert.ok(start.ok);
  assert.deepEqual(
    start.events.find(e => e.type === 'hit')?.modifiers.map(m => m.stat),
    ['defenseIgnore'],
  );
  const during = b.input('heavyAttack');
  assert.ok(during.ok);
  assert.deepEqual(
    during.events.filter(e => e.type === 'hit').map(h => h.modifiers.map(m => m.stat)),
    [['defenseIgnore'], ['defenseIgnore', 'amplification'], ['defenseIgnore'], ['defenseIgnore'], ['defenseIgnore']],
  );
  assert.ok(b.assumeStateExpired('window').ok);
  const after = b.input('heavyAttack');
  assert.ok(after.ok);
  assert.ok(after.events.filter(e => e.type === 'hit').every(h => h.modifiers.length === 0));
});

test('角色击败事件先读取层数，再与装备触发一并记账，无可用效果时拒绝', () => {
  const model: CharacterModel = {
    ...sanhua,
    onDefeat: s =>
      s.erosionStacks
        ? {
            erosion: { clear: true },
            states: [{ name: 'stored', seconds: 10 }],
            gains: [{ resource: '透视', amount: s.erosionStacks }],
          }
        : undefined,
  };
  const options = { character: model.id, targetStacks: { 风蚀效应: 2 } };
  const b = startBattle(model, options);
  const first = b.assumeDefeat();
  assert.ok(first.ok);
  assert.equal(b.observe().resources.透视.value, 2);
  assert.equal(b.observe().erosion, undefined);
  assert.deepEqual(b.observe().states, ['stored']);
  const before = b.record();
  assert.equal(b.assumeDefeat().ok, false);
  assert.deepEqual(b.record(), before);
  const both = startBattle(model, {
    ...options,
    equipment: {
      weapon: {
        id: 1,
        version: '1',
        dataVersion: '1',
        source: 'weapon',
        rank: 1,
        defeatStacks: 1,
        stat: 'attackPercent',
        value: 0.1,
      },
    },
  });
  assert.ok(both.assumeDefeat().ok);
  assert.equal(both.observe().equipment?.stacks.weapon, 1);
  assert.equal(both.observe().resources.透视.value, 2);
  assert.equal(startBattle(model, { ...options, active: false }).assumeDefeat().ok, false);
});

test('施放时按生命上限限血和固定回复，逐击检查血线，不产生受击或治疗事件', () => {
  const model: CharacterModel = {
    ...sanhua,
    onCast: a => (a.input === 'basicAttack' ? { hpChange: { capRatio: 0.5 } } : { hpChange: { restoreRatio: 0.5 } }),
  };
  for (const current of [undefined, 250, 500, 750, 1000]) {
    const b = startBattle(model, {
      character: model.id,
      hp: current === undefined ? undefined : { current, max: 1000 },
      healingStats: { attack: 100, baseAttack: 100, healingBonus: 1, skillLevels: {} },
      equipment: {
        weapon: {
          id: 1,
          version: '1',
          dataVersion: '1',
          source: 'weapon',
          rank: 1,
          passive: true,
          hpAbove: 0.5,
          stat: 'critRate',
          value: 0.2,
          onHeal: { scope: 'team', source: 'heal', stat: 'attackPercent', value: 0.15, seconds: 20 },
        },
      },
    });
    const down = b.input('basicAttack');
    assert.ok(down.ok);
    assert.equal(b.observe().hp?.current, current === undefined ? undefined : Math.min(current, 500));
    assert.equal(
      down.events.some(e => e.type === 'hpChange'),
      current !== undefined && current > 500,
    );
    assert.deepEqual(down.events.find(e => e.type === 'hit')?.modifiers, []);
    const up = b.input('resonanceSkill');
    assert.ok(up.ok);
    assert.equal(b.observe().hp?.current, current === undefined ? undefined : Math.min(1000, current + 500));
    assert.equal(
      up.events.find(e => e.type === 'hit')?.modifiers.some(m => m.source === 'weapon'),
      current !== undefined,
    );
    assert.ok(
      ![...down.events, ...up.events].some(e => e.type === 'damageTaken' || e.type === 'healing' || e.type === 'buff'),
    );
  }
});

test('可单独排除闪反触发普攻装备，保留其他普攻和反击效果，已生效增益不被清除', () => {
  const b = startBattle(sanhua, {
    character: sanhua.id,
    equipment: {
      weapon: {
        id: 1,
        version: '1',
        dataVersion: '1',
        rank: 1,
        source: 'weapon',
        effects: [
          {
            key: 'plain',
            trigger: ['basicAttack'],
            excludeCounter: true,
            stat: 'defenseIgnore',
            value: 0.08,
            seconds: 6,
          },
          { key: 'normal', trigger: ['basicAttack'], stat: 'critDamage', value: 0.1, seconds: 6 },
          { key: 'counter', onCounter: true, stat: 'attackPercent', value: 0.2, seconds: 6 },
        ],
      },
    },
  });
  for (const dodge of [true, false, true]) {
    if (dodge) assert.ok(b.assumeDodgeSuccess().ok);
    const r = b.input('basicAttack');
    assert.ok(r.ok);
    assert.deepEqual(
      r.events.filter(e => e.type === 'equipment').map(e => e.key),
      dodge ? ['normal', 'counter'] : ['plain', 'normal'],
    );
  }
  assert.equal(b.observe().equipment?.stacks.plain, 1);
});

const guard = {
  ...无常凶鹭(5),
  source: 'guard',
  element: 'glacio',
  attribute: 'defense',
  lead: [
    { stat: 'defPercent', value: 0.2 },
    { stat: 'attackPercent', value: 0.5 },
  ],
  buffs: [{ source: 'shield', scope: 'active', stat: 'damageBonus', value: 0.1, seconds: 15, hitsRemaining: 3 }],
} as const;

test('防御声骸按实际属性与抗性结算，次数和自然到期不影响声骸冷却', () => {
  const b = startBattle(mortefi, { character: mortefi.id, equipment: { echo: guard } });
  const cast = b.execute('guard');
  assert.ok(cast.ok);
  const panel = {
    level: 90,
    attack: 1000,
    defense: 500,
    baseDefense: 400,
    critRate: 0,
    critDamage: 1.5,
    fusionBonus: 1,
    glacioBonus: 0.2,
    skillLevels: {},
    enemy: { id: 'enemy', level: 90, fusionResistance: 0.3, glacioResistance: 0.1 },
  };
  const damage = settleDamage(mortefi.id, {}, [cast.events], panel, 'fusion');
  assert.equal(damage.hits[0].input.attribute, 580);
  const fixed = startBattle({ ...mortefi, fixedDefense: 0 }, { character: mortefi.id, equipment: { echo: guard } });
  const zero = fixed.execute('guard');
  assert.ok(zero.ok);
  const fixedDamage = settleDamage(mortefi.id, {}, [zero.events], panel, 'fusion');
  assert.equal(fixedDamage.hits[0].input.attribute, 0);
  assert.equal(fixedDamage.hits[0].damage.expected, 0);
  assert.equal(damage.hits[0].input.resistance, 0.1);
  assert.equal(damage.hits[0].input.bonus, 0.2);
  assert.ok(b.assumeDamageTaken().ok);
  assert.equal(b.observe().buffs[0].hitsRemaining, 2);
  assert.ok(b.assumeCooldownReady('guard').ok);
  assert.ok(b.execute('guard').ok);
  assert.equal(b.observe().buffs[0].hitsRemaining, 3);
  assert.ok(b.assumeStateExpired('shield').ok);
  assert.equal(b.assumeDamageTaken().ok, false);
  assert.equal(b.execute('guard').ok, false);
});

test('前台护盾跨切换累计受击，第三次受击只改变后续命中', () => {
  const receiver: CharacterModel = {
    ...sanhua,
    actions: sanhua.actions.map(a => (a.id === '重击' ? { ...a, incomingHit: true } : a)),
  };
  const team = startTeam(
    [{ character: mortefi.id, equipment: { echo: guard } }, { character: receiver.id }, { character: verina.id }],
    id => ({ model: id === mortefi.id ? mortefi : id === receiver.id ? receiver : verina }),
  );
  assert.ok(team.act({ type: 'execute', action: 'guard' }).ok);
  assert.ok(team.act({ type: 'damageTaken' }).ok);
  assert.ok(team.swap(verina.id, 'normal').ok);
  assert.ok(team.act({ type: 'damageTaken' }).ok);
  assert.ok(team.swap(receiver.id, 'normal').ok);
  assert.equal(team.observe(mortefi.id).buffs[0].hitsRemaining, 1);
  const attack = team.act({ type: 'input', input: 'heavyAttack' });
  assert.ok(attack.ok);
  const hits = attack.events.filter(e => e.type === 'hit');
  assert.deepEqual(
    hits.map(hit => hit.modifiers.some(m => m.source === 'shield')),
    [true, false, false, false, false],
  );
  assert.deepEqual(team.observe(mortefi.id).buffs, []);
  const spent = team.trace.flatMap(step => step.events).filter(e => e.type === 'buffHit');
  assert.deepEqual(
    spent.map(e => e.remaining),
    [2, 1, 0],
  );
  assert.equal(team.act({ type: 'damageTaken' }).ok, false);
});

const model: CharacterModel = {
  ...sanhua,
  actions: sanhua.actions.map(action =>
    action.input === 'resonanceSkill' || action.input === 'liberation' ? { ...action, echoCast: true } : action,
  ),
};

function battle(cooldowns: string[] = []) {
  return startBattle(model, {
    character: model.id,
    cooldowns,
    equipment: {
      echo: 无常凶鹭(5),
      weapon: {
        id: 1,
        source: 'weapon',
        rank: 1,
        version: '1',
        dataVersion: '1',
        effects: [
          { key: 'window', trigger: ['intro', 'basicAttack'], window: true, seconds: 10, clearOnExit: true },
          {
            key: 'buff',
            trigger: ['echoCast'],
            requiresWindow: 'window',
            distinctCasts: true,
            interval: 10,
            seconds: 10,
            max: 2,
            clearOnExit: true,
            stats: [{ stat: 'basicBonus', value: 0.4, perStack: false }],
            atMax: [{ stat: 'havocResistance', value: -0.12 }],
          },
        ],
      },
    },
  });
}

test('同名声骸仅满层可刷新全队增益，到期同时清空施放记录', () => {
  const b = startBattle(model, {
    character: model.id,
    equipment: {
      echo: 无常凶鹭(5),
      sonata: {
        id: 1,
        source: 'set',
        pieces: 3,
        version: '1',
        dataVersion: '1',
        effects: [
          {
            key: 'team',
            trigger: ['echoCast'],
            distinctCasts: 'refreshAtMax',
            max: 2,
            seconds: 30,
            onTriggerBuffs: [
              { source: 'team', scope: 'team', stat: 'echoBonus', value: 0.04, maxStacks: 2, seconds: 30 },
            ],
          },
        ],
      },
    },
  });
  function castSkill() {
    const result = b.input('resonanceSkill');
    assert.ok(result.ok);
    assert.ok(b.assumeCooldownReady('resonanceSkill').ok);
    return result.events;
  }
  assert.ok(castSkill().some(e => e.type === 'buff' && e.source === 'team'));
  assert.ok(!castSkill().some(e => e.type === 'buff' && e.source === 'team'));
  assert.ok(b.input('liberation').ok);
  const full = b.observe().equipment?.castSources;
  assert.deepEqual(full?.team, ['朔雪永冻', '焦瞑冻土']);
  const repeat = castSkill();
  const other = b.execute('无常凶鹭');
  assert.ok(other.ok);
  for (const events of [repeat, other.events]) {
    assert.ok(events.some(e => e.type === 'equipment' && e.key === 'team' && e.seconds === 30 && e.stacks === 2));
    assert.ok(
      events.some(e => e.type === 'buff' && e.source === 'team' && e.refresh && e.seconds === 30 && e.value === 0.08),
    );
    assert.deepEqual(b.observe().equipment?.castSources, full);
  }
  assert.ok(b.assumeStateExpired('team').ok);
  assert.equal(b.observe().equipment?.castSources, undefined);
  assert.equal(
    b.observe().buffs.some(e => e.source === 'team'),
    false,
  );
  assert.ok(castSkill().some(e => e.type === 'buff' && e.source === 'team' && e.value === 0.04));
  assert.equal(b.observe().equipment?.stacks.team, 1);
});

test('施放窗口独立到期，同名不叠层，满层后不再刷新', () => {
  const b = battle();
  assert.ok(b.input('liberation').ok);
  assert.deepEqual(b.observe().equipment?.stacks, {});
  assert.ok(b.input('basicAttack').ok);
  assert.ok(b.input('resonanceSkill').ok);
  const first = b.observe().equipment;
  assert.deepEqual(first?.castSources?.buff, ['朔雪永冻']);
  assert.deepEqual(first?.cooldowns, ['buff']);
  assert.ok(b.assumeCooldownReady('resonanceSkill').ok);
  const repeat = b.input('resonanceSkill');
  assert.ok(repeat.ok);
  assert.ok(!repeat.events.some(e => e.type === 'equipment' && e.key === 'buff'));
  assert.ok(b.assumeStateExpired('window').ok);
  assert.ok(b.assumeCooldownReady('liberation').ok);
  assert.ok(b.input('liberation').ok);
  assert.equal(b.observe().equipment?.stacks.buff, 1);
  const basic = b.input('basicAttack');
  assert.ok(basic.ok);
  assert.ok(basic.events.find(e => e.type === 'hit')?.modifiers.some(m => m.stat === 'basicBonus' && m.value === 0.4));
  const echo = b.execute('无常凶鹭');
  assert.ok(echo.ok);
  assert.ok(
    echo.events.find(e => e.type === 'echoHit')?.modifiers.some(m => m.stat === 'havocResistance' && m.value === -0.12),
  );
  assert.deepEqual(b.observe().equipment?.castSources?.buff, ['朔雪永冻', '无常凶鹭']);
  assert.deepEqual(first?.castSources?.buff, ['朔雪永冻']);
  assert.ok(b.assumeCooldownReady('buff').ok);
  assert.ok(b.assumeCooldownReady('liberation').ok);
  const full = b.input('liberation');
  assert.ok(full.ok);
  assert.ok(!full.events.some(e => e.type === 'equipment' && e.key === 'buff'));
  assert.equal(b.observe().equipment?.cooldowns, undefined);
  const next = b.input('basicAttack');
  assert.ok(next.ok);
  assert.equal(next.events.find(e => e.type === 'hit')?.modifiers.find(m => m.stat === 'basicBonus')?.value, 0.4);
  assert.ok(b.assumeStateExpired('buff').ok);
  assert.equal(b.observe().equipment?.castSources, undefined);
  assert.ok(b.assumeCooldownReady('resonanceSkill').ok);
  assert.ok(b.input('resonanceSkill').ok);
  assert.equal(b.observe().equipment?.stacks.buff, 1);
});

test('切出清除窗口和施放记录，首次叠层冷却独立于切换与到期', () => {
  for (const initial of [false, true]) {
    const b = battle(initial ? ['buff'] : []);
    if (!initial) {
      assert.ok(b.input('basicAttack').ok);
      assert.ok(b.input('resonanceSkill').ok);
    }
    assert.ok(b.input('swapOut').ok);
    assert.equal(b.observe().equipment?.windows, undefined);
    assert.equal(b.observe().equipment?.castSources, undefined);
    assert.ok(b.input('intro').ok);
    assert.deepEqual(b.observe().equipment?.windows, ['window']);
    assert.ok(b.input('liberation').ok);
    assert.equal(b.observe().equipment?.stacks.buff, undefined);
    assert.ok(b.assumeCooldownReady('buff').ok);
    assert.equal(b.assumeCooldownReady('buff').ok, false);
    assert.ok(b.execute('无常凶鹭').ok);
    assert.equal(b.observe().equipment?.stacks.buff, 1);
    assert.ok(b.assumeStateExpired('buff').ok);
    assert.deepEqual(b.observe().equipment?.cooldowns, ['buff']);
  }
});
