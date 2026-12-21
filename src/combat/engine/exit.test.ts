import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mortefi } from '../characters/1_0/莫特斐/index.ts';
import { sanhua } from '../characters/1_0/散华/index.ts';
import { verina } from '../characters/1_0/维里奈/index.ts';
import { startBattle } from './battle.ts';
import type { Equipment } from './equipment.ts';
import type { CharacterModel } from './model.ts';
import { settleDamage } from './settlement.ts';
import { startTeam } from './team.ts';

const caster: CharacterModel = {
  ...sanhua,
  actions: sanhua.actions.map(action => {
    if (action.input === 'basicAttack') return { ...action, enter: 'pending' };
    if (action.input === 'resonanceSkill')
      return {
        ...action,
        id: 'finish',
        consumeState: 'pending',
        cost: { resource: '透视', amount: 1 },
        gain: undefined,
      };
    return action;
  }),
  resolve: state => ({ ...sanhua.resolve(state), resonanceSkill: 'finish' }),
  actionOnExit: state => (state.states.has('pending') ? 'finish' : undefined),
  onCast(action) {
    if (action.input === 'dodge') return { heals: [{ source: 'direct', target: 'active', ratio: 0.1 }] };
    if (action.id !== 'finish') return {};
    return {
      periodicHealing: [
        {
          state: 'regen',
          count: 2,
          interval: 3,
          heal: { source: 'regen', target: 'active', ratio: 0.2 },
          lowHp: { source: 'rescue', threshold: 0.35, missingHpRatio: 0.1, cooldown: 10 },
        },
      ],
    };
  },
};
const item = { id: 1, version: '1', dataVersion: '1' };
const equipment: Equipment = {
  weapon: {
    ...item,
    source: 'weapon',
    rank: 1,
    onHeal: { source: 'healed', stat: 'resonanceSkillBonus', value: 0.1, scope: 'self', seconds: 6 },
    onActionCast: {
      characters: [caster.id],
      actions: ['finish'],
      buff: { source: 'wind', stat: 'aeroAmplification', value: 0.1, scope: 'active', seconds: 30 },
    },
  },
  sonata: {
    ...item,
    source: 'sonata',
    pieces: 5,
    onHeal: { source: 'set', stat: 'attackPercent', value: 0.15, scope: 'team', seconds: 30 },
  },
};
const options = {
  character: caster.id,
  resources: { 透视: 1 },
  equipment,
  hp: { current: 1000, max: 1000 },
  healingStats: { attack: 100, baseAttack: 100, healingBonus: 1, skillLevels: {} },
};

test('切出自动施放另记技能和台账，拒绝时不切出、不扣资源，满血治疗触发两件装备', () => {
  const b = startBattle(caster, options);
  assert.ok(b.input('dodge').ok);
  assert.equal(b.observe().hp?.current, 1000);
  assert.deepEqual(
    b.observe().buffs.map(buff => buff.source),
    ['healed', 'set'],
  );
  assert.ok(b.input('basicAttack').ok);
  const exit = b.input('swapOut');
  assert.ok(exit.ok);
  assert.deepEqual(
    exit.events.filter(e => e.type === 'cast').map(e => e.action),
    ['finish', '切出'],
  );
  const hit = exit.events.find(e => e.type === 'hit');
  assert.ok(hit?.modifiers.some(m => m.source === 'healed'));
  assert.ok(hit && !hit.modifiers.some(m => m.source === 'wind'));
  const swap = exit.events.findIndex(e => e.type === 'swap');
  assert.ok(swap > exit.events.findIndex(e => e.type === 'resource' && e.kind === 'cost'));
  assert.ok(exit.events.indexOf(hit) > swap);
  const manual = startBattle(caster, options).input('resonanceSkill');
  assert.ok(manual.ok);
  assert.ok(manual.events.find(e => e.type === 'hit')?.modifiers.some(m => m.source === 'wind'));
  assert.ok(exit.events.some(e => e.type === 'resource' && e.kind === 'cost' && e.resource === '透视'));
  assert.ok(exit.events.some(e => e.type === 'resource' && e.kind === 'hit'));
  assert.equal(b.observe().resources.透视.value, 0);
  assert.equal(b.record().steps.length, 3);
  const empty = startBattle(caster, { ...options, resources: { 透视: 0 } });
  assert.ok(empty.input('basicAttack').ok);
  const before = empty.observe();
  assert.equal(before.actions.切出?.type, 'insufficient_resource');
  assert.equal(empty.input('swapOut').ok, false);
  assert.deepEqual(empty.observe(), before);
  const other = startBattle({ ...caster, id: 2 }, { ...options, character: 2 });
  assert.ok(other.input('resonanceSkill').ok);
  assert.deepEqual(other.observe().buffs, []);
});

test('普通切出和延奏在交接前只施放一次，增益跟随前台并按实际伤害属性筛选', () => {
  for (const mode of ['normal', 'intro'] as const) {
    const team = startTeam([options, { character: mortefi.id }, { character: verina.id }], id => ({
      model: id === caster.id ? caster : id === mortefi.id ? mortefi : verina,
      element: 'aero',
    }));
    assert.ok(team.act({ type: 'input', input: 'basicAttack' }).ok);
    assert.ok(team.swap(mortefi.id, mode).ok);
    const trace = team.trace;
    const casts = trace.flatMap(step => step.events).filter(e => e.type === 'cast');
    assert.deepEqual(
      casts.slice(1, 3).map(e => e.action),
      ['finish', mode === 'intro' ? '凛絜' : '切出'],
    );
    assert.equal(team.observe(caster.id).resources.透视.value, 0);
    const entry = trace.findIndex(s => s.character === mortefi.id && s.events.some(e => e.type === 'swap' && e.active));
    const delayed = trace.filter(s => s.events.some(e => e.type === 'hit' && e.action === 'finish'));
    assert.equal(delayed.length, 1);
    assert.ok(entry >= 0 && trace.indexOf(delayed[0]) > entry);
    assert.equal(delayed[0].character, caster.id);
    assert.ok(delayed[0].events.some(e => e.type === 'resource' && e.kind === 'hit'));
    assert.ok(!delayed[0].events.some(e => e.type === 'hit' && e.modifiers.some(m => m.source === 'wind')));
    assert.ok(team.swap(verina.id, 'normal').ok);
    const hit = team.act({ type: 'input', input: 'basicAttack' });
    assert.ok(hit.ok);
    const first = hit.events.find(e => e.type === 'hit');
    assert.ok(first?.damageId);
    const rates = { [first.node]: { [first.damageId]: [10000] } };
    const panel = {
      level: 90,
      attack: 100,
      baseAttack: 100,
      critRate: 0,
      critDamage: 1.5,
      skillLevels: { [first.node]: 1 },
      enemy: { id: 'enemy', level: 90, aeroResistance: 0, spectroResistance: 0 },
    };
    for (const element of ['aero', 'spectro'] as const) {
      const damage = settleDamage(verina.id, rates, [[first]], panel, element);
      assert.equal(damage.hits[0].input.amplification ?? 0, element === 'aero' ? 0.1 : 0);
    }
  }
});

test('前台队友增益随切换转移，按命中时的异常判定，排除后台攻击和来源本人', () => {
  const owner: CharacterModel = {
    ...verina,
    onFinish: action =>
      action.handover
        ? {
            buffs: [
              {
                source: 'wind',
                stat: 'aeroAmplification',
                value: 0.175,
                scope: 'activeAllies',
                seconds: 20,
                targetState: '异常效应',
              },
            ],
          }
        : {},
  };
  const ally: CharacterModel = {
    ...caster,
    onHit: action => (action.input === 'basicAttack' ? { erosion: { stacks: 1 } } : {}),
  };
  const team = startTeam(
    [{ character: owner.id }, { character: ally.id, resources: { 透视: 1 } }, { character: mortefi.id }],
    id => ({ model: id === owner.id ? owner : id === ally.id ? ally : mortefi, element: 'aero' }),
  );
  function checkHit(expected: boolean) {
    const result = team.act({ type: 'input', input: 'basicAttack' });
    assert.ok(result.ok);
    const hit = result.events.find(e => e.type === 'hit');
    assert.ok(hit);
    assert.equal(
      hit.modifiers.some(m => m.source === 'wind'),
      expected,
    );
  }
  assert.ok(team.swap(ally.id, 'intro').ok);
  checkHit(false);
  checkHit(true);
  assert.ok(team.swap(mortefi.id, 'normal').ok);
  const delayed = team.trace.flatMap(step => step.events).find(e => e.type === 'hit' && e.action === 'finish');
  assert.ok(delayed?.type === 'hit' && !delayed.modifiers.some(m => m.source === 'wind'));
  checkHit(true);
  assert.ok(team.swap(owner.id, 'normal').ok);
  checkHit(false);
  assert.ok(team.swap(mortefi.id, 'normal').ok);
  checkHit(true);
  assert.ok(team.expire(owner.id, 'wind').ok);
  checkHit(false);
});

test('攻击倍率全队治疗按各自缺血量恢复，切入时以治疗后的生命判断急救', () => {
  const healer: CharacterModel = {
    ...caster,
    onHit: action =>
      action.input === 'liberation' ? { heals: [{ source: 'group', target: 'team', node: 3, rates: [[30, 10]] }] } : {},
  };
  const team = startTeam(
    [
      { ...options, healingStats: { ...options.healingStats, skillLevels: { 3: 1 } } },
      { character: mortefi.id, hp: { current: 300, max: 1000 } },
      { character: verina.id, hp: { current: 980, max: 1000 } },
    ],
    id => ({ model: id === healer.id ? healer : id === mortefi.id ? mortefi : verina, element: 'aero' }),
  );
  const group = team.act({ type: 'input', input: 'liberation' });
  assert.ok(group.ok);
  assert.deepEqual(group.events.find(e => e.type === 'healing')?.recipients, [
    { character: healer.id, restored: 0 },
    { character: mortefi.id, restored: 80 },
    { character: verina.id, restored: 20 },
  ]);
  assert.ok(team.act({ type: 'input', input: 'resonanceSkill' }).ok);
  assert.ok(team.swap(mortefi.id, 'normal').ok);
  assert.equal(team.observe(mortefi.id).hp?.current, 380);
  assert.equal(team.observe(healer.id).cooldowns.includes('rescue'), false);
  assert.ok(!team.trace.some(step => step.events.some(e => e.type === 'healing' && e.source === 'rescue')));
  const tick = team.tick(healer.id, 'regen');
  assert.ok(tick.ok);
  const heal = tick.events.find(e => e.type === 'healing');
  assert.equal(heal?.recipient, mortefi.id);
  assert.equal(heal?.restored, 46);
  assert.equal(team.observe(mortefi.id).hp?.current, 426);
  assert.equal(team.observe(verina.id).hp?.current, 1000);
});

const fieldHealer: CharacterModel = {
  ...sanhua,
  lowHpRescue: { state: 'field', sequence: 3, source: 'rescue', threshold: 0.5, cooldown: 24, flat: 350, ratio: 1.5 },
  lowHpHealing: { passive: '凝冰', threshold: 0.5, bonus: 0.25 },
  onCast: action =>
    action.input === 'dodge'
      ? { states: [{ name: 'field', seconds: 16 }] }
      : action.input === 'basicAttack'
        ? { heals: [{ source: 'group', target: 'team', ratio: 0.1 }] }
        : {},
};
const field = { type: 'input', input: 'dodge' } as const;
const healerOptions = {
  ...options,
  sequence: 3,
  passives: ['凝冰'],
  healingStats: { ...options.healingStats, healingBonus: 0 },
};
function fieldTeam(current: number, other: number) {
  return startTeam(
    [
      healerOptions,
      { character: mortefi.id, hp: { current, max: 10000 } },
      { character: verina.id, hp: { current: other, max: 20000 } },
    ],
    id => ({ model: id === fieldHealer.id ? fieldHealer : id === mortefi.id ? mortefi : verina }),
  );
}

test('按当前生命扣费，低于阈值跳过，跨越急救血线先扣后治且不算受击', () => {
  const spender: CharacterModel = {
    ...fieldHealer,
    onCast: action =>
      action.input === 'dodge'
        ? { states: [{ name: 'field', seconds: 16 }] }
        : { hpChange: { currentHpLossRatio: 0.2, skipBelowRatio: 0.01 } },
  };
  const spend = { type: 'input', input: 'basicAttack' } as const;
  const start = (current?: number) =>
    startBattle(spender, {
      ...healerOptions,
      hp: current === undefined ? undefined : { current, max: 10000 },
    });
  const b = start(6000);
  const result = b.run([field, spend]);
  assert.ok(result.ok);
  const events = result.events[1];
  assert.deepEqual(
    events.filter(e => e.type === 'hpChange' || e.type === 'healing' || e.type === 'damageTaken').map(e => e.type),
    ['hpChange', 'healing'],
  );
  assert.equal(events.find(e => e.type === 'hpChange')?.after, 4800);
  assert.equal(b.observe().hp?.current, 5425);
  assert.ok(b.observe().buffs.some(buff => buff.source === 'set'));
  const edge = start(100);
  const repeated = edge.run([spend, spend]);
  assert.ok(repeated.ok);
  assert.equal(edge.observe().hp?.current, 80);
  assert.equal(repeated.events.flat().filter(e => e.type === 'hpChange').length, 1);
  const unknown = start().run([field, spend]);
  assert.ok(unknown.ok && !unknown.events.flat().some(e => e.type === 'hpChange' || e.type === 'healing'));
});

test('独立急救在开阵时只治疗已知生命比例最低者，冷却共享，不产生周期计划', () => {
  const team = fieldTeam(4000, 6000);
  const cast = team.act(field);
  assert.ok(cast.ok);
  const heal = cast.events.find(e => e.type === 'healing');
  assert.equal(heal?.recipient, verina.id);
  assert.equal(heal?.amount, 625);
  assert.equal(heal?.lowBonus, 0.25);
  assert.equal(team.observe(verina.id).hp?.current, 6625);
  assert.equal(team.observe(mortefi.id).hp?.current, 4000);
  assert.equal(team.observe(caster.id).periodicHealing, undefined);
  assert.ok(cast.events.some(e => e.type === 'cooldown' && e.group === 'rescue' && e.seconds === 24));
  assert.ok(cast.events.some(e => e.type === 'buff' && e.source === 'set'));
  assert.ok(team.swap(mortefi.id, 'normal').ok);
  assert.equal(team.observe(mortefi.id).hp?.current, 4000);
  assert.ok(team.expire(caster.id, 'field').ok);
  assert.ok(team.ready(caster.id, 'rescue').ok);
  assert.ok(team.act({ type: 'damageTaken', remainingHp: 3000 }).ok);
  assert.equal(team.observe(mortefi.id).hp?.current, 3000);
});

const blessing: CharacterModel = {
  ...fieldHealer,
  lowHpHealing: undefined,
  lowHpRescue: {
    passive: '凝冰',
    state: 'field',
    source: 'blessing',
    threshold: 0.5,
    maxHpRatio: 0.5,
    cooldown: 120,
    consumeState: true,
  },
};

test('后台一次性急救按受益者上限治疗并刷新装备，消耗状态后冷却结束不再治疗', () => {
  const team = startTeam(
    [
      { ...healerOptions, sequence: 0 },
      { character: mortefi.id, hp: { current: 5000, max: 10000 } },
      { character: verina.id },
    ],
    id => ({ model: id === blessing.id ? blessing : id === mortefi.id ? mortefi : verina }),
  );
  const read = () => team.observe(blessing.id);
  assert.ok(team.act(field).ok);
  assert.ok(team.swap(mortefi.id, 'normal').ok);
  assert.ok(read().states.includes('field'));
  assert.ok(team.act({ type: 'damageTaken', remainingHp: 4900 }).ok);
  const events = team.trace.filter(s => s.character === blessing.id).flatMap(s => s.events);
  const heal = events.find(e => e.type === 'healing');
  assert.equal(heal?.recipient, mortefi.id);
  assert.equal(heal?.amount, 5000);
  assert.equal(team.observe(mortefi.id).hp?.current, 9900);
  assert.ok(events.some(e => e.type === 'cooldown' && e.group === 'blessing' && e.seconds === 120));
  assert.ok(events.some(e => e.type === 'state' && e.state === 'field' && !e.active));
  assert.ok(read().buffs.some(b => b.source === 'set'));
  assert.ok(!read().states.includes('field'));
  assert.ok(team.expire(blessing.id, 'set').ok);
  assert.ok(team.act({ type: 'damageTaken', remainingHp: 1 }).ok);
  assert.ok(team.ready(blessing.id, 'blessing').ok);
  assert.equal(team.observe(mortefi.id).hp?.current, 1);
  assert.ok(!read().buffs.some(b => b.source === 'set'));
});

test('一次性急救须解锁固有且提供存活血线，新获得的祝福可等冷却结束', () => {
  const hp = { current: 100, max: 1000 };
  const config = { character: blessing.id, passives: ['凝冰'], hp };
  for (const patch of [{ passives: [] }, { hp: undefined }]) {
    const b = startBattle(blessing, { ...config, ...patch });
    assert.ok(b.run([field]).ok);
    assert.ok(!b.observe().cooldowns.includes('blessing'));
  }
  assert.throws(() => startBattle(blessing, { ...config, passives: [], cooldowns: ['blessing'] }), /unknown_cooldown/);
  const waiting = startBattle(blessing, { ...config, cooldowns: ['blessing'] });
  assert.ok(waiting.run([field, { type: 'cooldownReady', group: 'blessing' }]).ok);
  assert.equal(waiting.observe().hp?.current, 600);
  assert.ok(!waiting.observe().states.includes('field'));
});

test('后台急救严格低于阈值才触发，重复受击不重触发，治疗与装备归施放者', () => {
  const team = fieldTeam(5000, 10000);
  assert.ok(team.act(field).ok);
  assert.ok(team.swap(mortefi.id, 'normal').ok);
  assert.ok(!team.observe(caster.id).cooldowns.includes('rescue'));
  assert.ok(team.act({ type: 'damageTaken', remainingHp: 4900 }).ok);
  assert.equal(team.observe(mortefi.id).hp?.current, 5525);
  assert.ok(team.act({ type: 'damageTaken', remainingHp: 4800 }).ok);
  assert.equal(team.observe(mortefi.id).hp?.current, 4800);
  assert.deepEqual(
    team.trace.filter(s => s.events.some(e => e.type === 'healing')).map(s => s.character),
    [caster.id],
  );
  assert.ok(team.observe(caster.id).buffs.some(b => b.source === 'set'));
});

test('全队治疗逐人判定低血加成，未启用固有、链数不足和未知生命均不误触发', () => {
  const team = fieldTeam(4900, 10000);
  assert.ok(team.act({ type: 'input', input: 'basicAttack' }).ok);
  assert.equal(team.observe(mortefi.id).hp?.current, 4912.5);
  assert.equal(team.observe(verina.id).hp?.current, 10010);
  const hp = { current: 100, max: 1000 };
  const single = startBattle(fieldHealer, { ...healerOptions, passives: [], hp });
  assert.ok(single.run([field]).ok);
  assert.equal(single.observe().hp?.current, 600);
  for (const config of [{ hp, sequence: 2 }, { hp: undefined }]) {
    const b = startBattle(fieldHealer, { ...healerOptions, ...config });
    assert.ok(b.run([field]).ok);
    assert.ok(!b.observe().cooldowns.includes('rescue'));
    assert.equal(b.observe().buffs.length, 0);
  }
});

test('显式保护由前台或后台的提供者校验，移除后治疗当时前台并触发来源装备', () => {
  const owner: CharacterModel = {
    ...caster,
    validInitialState: s => s.states.has('proof'),
    onProtectionTrigger(trigger, state) {
      if (!state.states.has('proof')) return;
      if (trigger === 'damageCap' && !state.states.has('used')) return { states: [{ name: 'used' }] };
      return {
        removeStates: ['proof', 'used'],
        heals: [{ source: 'proof', target: 'active', ratio: 0.1 }],
      };
    },
  };
  for (const active of [owner.id, mortefi.id]) {
    const team = startTeam(
      [{ ...options, states: ['proof'] }, { character: mortefi.id, hp: options.hp }, { character: verina.id }],
      id => ({ model: id === owner.id ? owner : id === mortefi.id ? mortefi : verina }),
    );
    if (active !== owner.id) assert.ok(team.swap(active, 'normal').ok);
    const cap = { type: 'damageTaken', protection: 'damageCap' } as const;
    assert.ok(team.act({ type: 'damageTaken', remainingHp: 600 }).ok);
    assert.deepEqual(team.observe(owner.id).states, ['proof']);
    assert.equal(team.act({ ...cap, remainingHp: 610 }).ok, false);
    assert.deepEqual(team.observe(owner.id).states, ['proof']);
    assert.ok(team.act(cap).ok);
    assert.deepEqual(team.observe(owner.id).states, ['proof', 'used']);
    assert.equal(team.observe(owner.id).buffs.length, 0);
    assert.ok(team.act({ type: 'damageTaken', protection: 'lethal', remainingHp: 1 }).ok);
    assert.equal(team.observe(active).hp?.current, 21);
    assert.deepEqual(team.observe(owner.id).states, []);
    assert.deepEqual(
      team.observe(owner.id).buffs.map(b => b.source),
      ['healed', 'set'],
    );
    const heals = team.trace.flatMap(step =>
      step.events.flatMap(e => (e.type === 'healing' ? [[step.character, e.recipient]] : [])),
    );
    assert.deepEqual(heals, [[owner.id, active]]);
    const before = team.trace.length;
    assert.equal(team.act({ ...cap, remainingHp: 5 }).ok, false);
    assert.equal(team.observe(active).hp?.current, 21);
    assert.equal(team.trace.length, before);
  }
});

test('治疗增益按每次治疗时来源的偏谐效率刷新，后台也能触发并保留到下次治疗', () => {
  const healer: CharacterModel = {
    ...caster,
    onCast(action, state) {
      const effect = caster.onCast?.(action, state) ?? {};
      return action.id === 'finish'
        ? {
            ...effect,
            buffs: [{ source: 'field', scope: 'self', stat: 'tuneProgressEfficiency', value: 0.5, seconds: 4 }],
          }
        : effect;
    },
  };
  const gear: Equipment = {
    sonata: {
      ...item,
      source: 'set',
      pieces: 5,
      onHeal: {
        source: 'set',
        stat: 'attackPercent',
        value: 0.2,
        scope: 'team',
        seconds: 4,
        uniqueTeam: true,
        scaleByTuneProgressEfficiency: { cap: 0.25 },
      },
    },
  };
  const team = startTeam(
    [
      { ...options, equipment: gear },
      { character: mortefi.id, hp: options.hp, tuneProgressEfficiency: 0.5 },
      { character: verina.id },
    ],
    id => ({ model: id === healer.id ? healer : id === mortefi.id ? mortefi : verina }),
  );
  const bonus = () => team.observe(healer.id).buffs.find(b => b.source === 'set')?.value;
  assert.ok(team.act({ type: 'input', input: 'dodge' }).ok);
  assert.equal(bonus(), 0.2);
  assert.ok(team.act({ type: 'input', input: 'resonanceSkill' }).ok);
  assert.equal(bonus(), 0.2);
  assert.ok(team.swap(mortefi.id, 'normal').ok);
  assert.ok(team.tick(healer.id, 'regen').ok);
  assert.equal(bonus(), 0.25);
  assert.ok(team.expire(healer.id, 'field').ok);
  assert.equal(bonus(), 0.25);
  const attack = team.act({ type: 'input', input: 'basicAttack' });
  assert.ok(attack.ok);
  assert.deepEqual(
    attack.events
      .find(e => e.type === 'hit')
      ?.modifiers.filter(m => m.source === 'set')
      .map(m => m.value),
    [0.25],
  );
  assert.ok(team.tick(healer.id, 'regen').ok);
  assert.equal(bonus(), 0.2);
});

test('前台低血治疗由后台来源触发，独立冷却，不乘治疗加成，不消耗定时次数', () => {
  const team = startTeam(
    [options, { character: mortefi.id, hp: { current: 300, max: 1000 } }, { character: verina.id }],
    id => ({ model: id === caster.id ? caster : id === mortefi.id ? mortefi : verina, element: 'aero' }),
  );
  assert.ok(team.act({ type: 'input', input: 'resonanceSkill' }).ok);
  assert.ok(team.swap(mortefi.id, 'normal').ok);
  assert.equal(team.observe(mortefi.id).hp?.current, 370);
  assert.ok(team.observe(caster.id).cooldowns.includes('rescue'));
  assert.equal(team.observe(caster.id).periodicHealing?.[0].remaining, 2);
  assert.ok(team.act({ type: 'damageTaken', remainingHp: 200 }).ok);
  assert.equal(team.observe(mortefi.id).hp?.current, 200);
  assert.ok(team.ready(caster.id, 'rescue').ok);
  assert.ok(team.act({ type: 'damageTaken', remainingHp: 100 }).ok);
  assert.equal(team.observe(mortefi.id).hp?.current, 190);
  const tick = team.tick(caster.id, 'regen');
  assert.ok(tick.ok);
  assert.deepEqual(
    tick.events.flatMap(e => (e.type === 'buff' && e.refresh ? [e.source] : [])),
    ['healed', 'set'],
  );
  assert.ok(team.expire(caster.id, 'regen').ok);
  assert.ok(team.ready(caster.id, 'rescue').ok);
  assert.ok(team.act({ type: 'damageTaken', remainingHp: 100 }).ok);
  assert.equal(team.observe(mortefi.id).hp?.current, 100);
});

test('阈值严格小于，省略生命不推断，显式受击不能提高当前生命', () => {
  for (const current of [undefined, 350, 340]) {
    const b = startBattle(caster, { ...options, hp: current === undefined ? undefined : { current, max: 1000 } });
    assert.ok(b.input('resonanceSkill').ok);
    const before = b.observe();
    assert.equal(before.hp?.current, current === 340 ? 406 : current);
    assert.equal(before.cooldowns.includes('rescue'), current === 340);
    assert.equal(b.run([{ type: 'damageTaken', remainingHp: 500 }]).ok, false);
    assert.deepEqual(b.observe(), before);
  }
});
