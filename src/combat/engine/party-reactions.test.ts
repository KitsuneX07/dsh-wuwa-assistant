import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanhua } from '../characters/1_0/散华/index.ts';
import { mortefi } from '../characters/1_0/莫特斐/index.ts';
import { verina } from '../characters/1_0/维里奈/index.ts';
import { startBattle } from './battle.ts';
import type { CharacterModel } from './model.ts';
import { settleDamage } from './settlement.ts';
import { startTeam } from './team.ts';

const party = [{ character: mortefi.id }, { character: sanhua.id }, { character: verina.id }];
const basic = { type: 'input', input: 'basicAttack' } as const;
const liberation = { type: 'input', input: 'liberation' } as const;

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
