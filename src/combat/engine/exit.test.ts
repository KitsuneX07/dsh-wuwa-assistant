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
