import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanhua } from '../characters/1_0/散华/index.ts';
import { mortefi } from '../characters/1_0/莫特斐/index.ts';
import { verina } from '../characters/1_0/维里奈/index.ts';
import { startBattle } from './battle.ts';
import type { CharacterModel } from './model.ts';
import { settleDamage } from './settlement.ts';
import { startTeam } from './team.ts';

const lock = { type: 'lockTarget' } as const;
const basic = { type: 'input', input: 'basicAttack' } as const;

test('前台归属随切人更新，追加协同保留来源，自然电磁按伤害拥有者判断', () => {
  const seen: unknown[] = [];
  const observer: CharacterModel = {
    ...sanhua,
    onTargetEvent(e) {
      if (e.origin === mortefi.id && (e.type === 'hit' || e.type === 'statusDamage'))
        seen.push([e.type, e.origin, e.originActive, e.source, e.coordinated]);
    },
  };
  const attacker: CharacterModel = {
    ...mortefi,
    onCast: a =>
      a.input === 'dodge'
        ? {
            negativeStatus: { name: '电磁效应', stacks: 4 },
            hits: [{ source: 'follow', node: 1, damageType: 'liberation', coordinated: true, attackMultiplier: 1 }],
          }
        : {},
  };
  const t = startTeam([{ character: attacker.id }, { character: observer.id }, { character: verina.id }], id => ({
    model: id === attacker.id ? attacker : id === observer.id ? observer : verina,
  }));
  const tick = { type: 'periodicTick', state: '电磁效应' } as const;
  assert.ok(t.act({ type: 'input', input: 'dodge' }).ok);
  assert.ok(t.act(tick).ok);
  assert.ok(t.swap(observer.id, 'normal').ok);
  assert.ok(t.act(tick).ok);
  assert.deepEqual(seen, [
    ['hit', attacker.id, true, 'follow', true],
    ['statusDamage', attacker.id, true, undefined, undefined],
    ['statusDamage', attacker.id, false, undefined, undefined],
  ]);
});

test('标记跨队员共享，每个目标只触发一次，独立消退与指定后台直接击败均保留归属', () => {
  const marker: CharacterModel = {
    ...sanhua,
    onTargetEvent(e, s) {
      if (e.type === 'hit')
        return {
          targetCounters: [
            { name: 'mark', amount: 3, max: 5, oncePerTarget: 'initial' },
            { name: 'short', amount: 1, max: 2, seconds: 2, independent: true },
          ],
        };
      if (e.type === 'defeat' && e.cause === undefined)
        return { states: [{ name: `saved${s.targetCounters.get('mark')}` }] };
    },
  };
  const ally: CharacterModel = { ...mortefi, onDefeat: () => ({ states: [{ name: 'reward' }] }) };
  const t = startTeam([{ character: verina.id }, { character: marker.id }, { character: ally.id }], id => ({
    model: id === marker.id ? marker : id === ally.id ? ally : verina,
  }));
  assert.ok(t.act(basic).ok);
  assert.ok(t.act(basic).ok);
  assert.deepEqual(t.observe(ally.id).targetCounters, { mark: 3, short: 2 });
  assert.ok(t.expire(ally.id, 'short').ok);
  assert.deepEqual(t.observe(marker.id).targetCounters, { mark: 3, short: 1 });
  assert.ok(!t.expire(ally.id, 'mark').ok);
  for (const cause of ['frazzle', 'electroFlare', 'erosion', 'other'] as const) {
    assert.ok(t.act({ type: 'defeat', cause }).ok);
    assert.equal(t.observe(marker.id).targetCounters, undefined);
    assert.ok(!t.observe(marker.id).states.includes('saved3'));
    assert.ok(t.act(basic).ok);
    assert.equal(t.observe(verina.id).targetCounters?.mark, 3);
  }
  assert.ok(!t.act({ type: 'defeat', origin: 999 }).ok);
  assert.ok(!t.act({ type: 'defeat', origin: ally.id, cause: 'erosion' }).ok);
  const direct = t.act({ type: 'defeat', origin: ally.id });
  assert.ok(direct.ok);
  assert.equal(direct.events.find(e => e.type === 'defeat')?.creditedTo, ally.id);
  assert.ok(t.observe(marker.id).states.includes('saved3'));
  assert.ok(t.observe(ally.id).states.includes('reward'));
  assert.equal(t.observe(verina.id).targetCounters, undefined);
  assert.equal(t.active, verina.id);
});
const setup = {
  level: 90,
  attack: 100,
  critRate: 0,
  critDamage: 1.5,
  skillLevels: { 1: 1 },
  enemy: { id: 'enemy', level: 90, glacioResistance: 0.1, aeroResistance: 0.1 },
};
const owner: CharacterModel = {
  ...sanhua,
  onTargetEvent(event, state) {
    if (event.type === 'lockTarget')
      return {
        targetMark: {
          source: 'mark',
          seconds: 30,
          statusAmplification: 0.3,
          ...(state.sequence === 1 && {
            oncePerTarget: { source: 'fixed', node: 7, damageType: 'basic', amount: 61803, hpFloor: 0.618 },
          }),
        },
      };
    if (!state.debuffs.has('mark')) return;
    if (event.type === 'defeat')
      return {
        cooldownResets: ['resonanceSkill'],
        states: event.originStates.has('line') ? [{ name: 'vision', seconds: 3 }] : [],
      };
    if (event.type === 'hit' && !event.coordinated && !state.cooldowns.has('interval'))
      return {
        cooldowns: [{ group: 'interval', seconds: 2, hitTiming: true }],
        negativeStatus: { name: '虚湮效应', stacks: 1 },
      };
  },
  onCast(action) {
    if (!action.handover) return {};
    return {
      partyHitWindow: {
        source: 'window',
        seconds: 20,
        statusLimit: { source: 'cap', seconds: 15, stacks: 3 },
        onStatus: {
          states: [{ name: 'line', seconds: 15 }],
          buffs: [
            {
              source: 'line',
              scope: 'self',
              untilState: 'line',
              targetState: 'mark',
              stat: 'defenseIgnore',
              value: 0.18,
            },
          ],
        },
      },
    };
  },
};

test('锁定触发固定伤害按目标生命截断，标记刷新或到期不重置，击败后重置', () => {
  const options = { character: owner.id, sequence: 1, targetMaxHp: 100000, targetHpRatio: 0.7 };
  const b = startBattle(owner, options);
  const result = b.run([lock, lock, { type: 'stateExpired', state: 'mark' }, lock, { type: 'defeat' }, lock]);
  assert.ok(result.ok);
  const fixed = result.events.map(events => events.filter(e => e.type === 'hit'));
  assert.deepEqual(
    fixed.map(events => events.length),
    [1, 0, 0, 0, 0, 1],
  );
  assert.equal(settleDamage(owner.id, {}, fixed, setup, 'glacio').totalExpected, 16400);
  for (const targetHpRatio of [0.618, 0.5]) {
    const low = startBattle(owner, { ...options, targetHpRatio }).run([lock]);
    assert.ok(low.ok && !low.events.flat().some(e => e.type === 'hit'));
  }
  const assumed = startBattle(owner, { character: owner.id, sequence: 1 }).run([lock]);
  assert.ok(
    assumed.ok &&
      assumed.events
        .flat()
        .some(e => e.type === 'hit' && 'fixedDamage' in e && e.assumedFullDamage && e.fixedDamage === 61803),
  );
  assert.throws(() => startBattle(owner, { ...options, targetMaxHp: 0 }), /invalid_target_hp/);
  assert.equal(startBattle(mortefi, { character: mortefi.id }).run([lock]).ok, false);
});

test('后台观察直接命中和击败，施加者与异常伤害来源各自获得有时限的增益', () => {
  const ally: CharacterModel = {
    ...mortefi,
    onHit: action => (action.input === 'basicAttack' ? { frazzle: { stacks: 1 } } : {}),
  };
  const t = startTeam(
    [
      { character: owner.id, targetStacks: { 虚湮效应: 3 }, cooldowns: ['resonanceSkill'] },
      { character: ally.id },
      { character: verina.id, targetStacks: { 风蚀效应: 2 }, level: 90 },
    ],
    id => ({ model: id === owner.id ? owner : id === ally.id ? ally : verina }),
  );
  assert.ok(t.act(lock).ok);
  assert.ok(t.swap(ally.id, 'intro').ok);
  assert.equal(t.observe(owner.id).targetStacks?.虚湮效应.stacks, 4);
  assert.ok(t.observe(owner.id).states.includes('line'));
  assert.ok(!t.observe(ally.id).states.includes('line'));
  assert.equal(t.observe(owner.id).statusLimits?.电磁爆发, 13);
  assert.ok(t.act(basic).ok);
  assert.ok(t.observe(ally.id).states.includes('line'));
  assert.equal(t.observe(owner.id).targetStacks?.虚湮效应.stacks, 4);
  assert.ok(t.ready(owner.id, 'interval').ok);
  assert.ok(t.act(basic).ok);
  assert.equal(t.observe(owner.id).targetStacks?.虚湮效应.stacks, 5);
  assert.equal(t.observe(owner.id).statusLimits?.风蚀效应, 6);
  for (let i = 0; i < 2; i++) {
    const result = t.act({ type: 'periodicTick', state: '风蚀效应' });
    assert.ok(result.ok);
    const tick = result.events.find(e => e.type === 'erosionDamage');
    assert.ok(tick && tick.source === verina.id);
    assert.ok(tick.modifiers.some(m => m.stat === 'erosionAmplification' && m.value === 0.3));
    assert.ok(tick.modifiers.some(m => m.stat === 'defenseReduction' && m.value === 0.1));
    assert.equal(
      tick.modifiers.some(m => m.stat === 'defenseIgnore'),
      i === 1,
    );
    assert.ok(t.observe(verina.id).states.includes('line'));
    const damage = settleDamage(verina.id, {}, [[tick]], setup, 'glacio');
    assert.ok(damage.totalExpected && damage.totalExpected > 0);
  }
  assert.ok(t.expire(owner.id, 'window').ok);
  assert.ok(t.expire(verina.id, 'line').ok);
  assert.ok(t.act({ type: 'periodicTick', state: '风蚀效应' }).ok);
  assert.ok(!t.observe(verina.id).states.includes('line'));
  assert.equal(t.observe(ally.id).targetStacks?.虚湮效应.stacks, 5);
  assert.ok(t.expire(owner.id, 'cap').ok);
  assert.equal(t.observe(ally.id).targetStacks?.虚湮效应.stacks, 3);
  assert.ok(t.act({ type: 'defeat' }).ok);
  assert.ok(!t.observe(owner.id).cooldowns.includes('resonanceSkill'));
  assert.ok(t.observe(owner.id).states.includes('vision'));
  assert.ok(!t.observe(ally.id).debuffs.includes('mark'));
  assert.equal(t.observe(ally.id).targetStacks, undefined);
});

test('同次附加的标记独立到期，按后台施加者实时效率和目标干涉判定全队增伤', () => {
  const observer: CharacterModel = {
    ...sanhua,
    tuning: { baseBoost: 10 },
    onTargetEvent: event =>
      event.type === 'lockTarget'
        ? {
            targetMark: [
              { source: '观察', seconds: 30 },
              {
                source: '增益',
                seconds: 8,
                modifiers: owner => {
                  if (!owner.debuffs.has('震谐·干涉') && !owner.debuffs.has('集谐·干涉')) return [];
                  const excess = Math.max(0, (owner.energyRegen ?? 1) - 1);
                  return [
                    { stat: 'damageBonus', value: Math.min(0.4, excess * 0.25) },
                    { stat: 'critDamage', value: Math.min(0.32, excess * 0.2) },
                  ];
                },
              },
            ],
            buffs: [
              { source: '效率', scope: 'self', stat: 'energyRegen', value: 1, seconds: 5 },
              { source: '场', scope: 'team', stat: 'tuneProgressEfficiency', value: 0.5, seconds: 25 },
            ],
          }
        : undefined,
  };
  const t = startTeam(
    [{ character: mortefi.id }, { character: observer.id, energyRegen: 2 }, { character: verina.id }],
    id => ({ model: id === observer.id ? observer : id === mortefi.id ? mortefi : verina }),
  );
  const values = () => {
    const hit = t.act(basic);
    assert.ok(hit.ok);
    return hit.events
      .find(e => e.type === 'hit')
      ?.modifiers.filter(m => m.source === '增益')
      .map(m => m.value);
  };
  assert.ok(t.act(lock).ok);
  assert.equal(t.observe(mortefi.id).tuneProgressEfficiency, 1.5);
  assert.ok(t.act({ type: 'tuneProgress', amount: 40 }).ok);
  assert.equal(t.observe(observer.id).tuning?.progress, 40);
  assert.deepEqual(values(), []);
  assert.ok(t.act({ type: 'targetState', state: '震谐·干涉', active: true }).ok);
  assert.deepEqual(values(), [0.4, 0.32]);
  assert.ok(t.expire(observer.id, '效率').ok);
  assert.ok(t.act({ type: 'targetState', state: '集谐·干涉', active: true }).ok);
  assert.deepEqual(values(), [0.25, 0.2]);
  assert.ok(t.expire(mortefi.id, '观察').ok);
  assert.deepEqual(values(), [0.25, 0.2]);
  assert.ok(t.expire(observer.id, '增益').ok);
  assert.deepEqual(values(), []);
  assert.ok(t.act(lock).ok);
  assert.ok(t.act({ type: 'defeat' }).ok);
  assert.deepEqual(t.observe(observer.id).debuffs, []);
  assert.ok(t.expire(observer.id, '场').ok);
  assert.equal(t.observe(verina.id).tuneProgressEfficiency, 1);
});

test('后台标记触发按真实命中间距计时，跨角色保留冷却且伤害归属标记者', () => {
  const team = startTeam(
    [{ character: mortefi.id, targetMaxHp: 100000 }, { character: owner.id, sequence: 1 }, { character: verina.id }],
    id => ({ model: id === owner.id ? owner : id === mortefi.id ? mortefi : verina }),
  );
  assert.ok(team.act(lock).ok);
  const fixed = team.trace.filter(step =>
    step.events.some(e => e.type === 'hit' && 'fixedDamage' in e && e.fixedDamage === 38200),
  );
  assert.deepEqual(
    fixed.map(step => step.character),
    [owner.id],
  );
  assert.equal(team.observe(owner.id).targetStacks?.虚湮效应.stacks, 1);
  assert.ok(team.act({ ...basic, hitOffsetsMs: [1999] }).ok);
  assert.equal(team.observe(owner.id).targetStacks?.虚湮效应.stacks, 1);
  assert.ok(team.act({ type: 'input', input: 'resonanceSkill', hitOffsetsMs: [1] }).ok);
  assert.equal(team.observe(owner.id).targetStacks?.虚湮效应.stacks, 2);
});

test('异常上限按命中刷新，光噪与电磁爆发独立截断，虚湮减防不依赖施加者', () => {
  const model: CharacterModel = {
    ...owner,
    onHit: () => ({ frazzle: { stacks: 15 }, negativeStatus: { name: '电磁效应', stacks: 30 } }),
  };
  const b = startBattle(model, { character: model.id, targetStacks: { 虚湮效应: 3 } });
  const result = b.run([{ type: 'execute', action: '凛絜' }, { type: 'input', input: 'swapIn' }, basic, basic]);
  assert.ok(result.ok);
  const first = result.events.flat().find(e => e.type === 'hit');
  assert.ok(first?.damageId);
  const damage = settleDamage(owner.id, { 1: { [first.damageId]: [10000] } }, [[first]], setup, 'glacio');
  assert.equal(damage.hits[0].input.defenseReduction, 0.06);
  assert.equal(b.observe().frazzle?.stacks, 13);
  assert.equal(b.observe().targetStacks?.电磁效应.stacks, 13);
  assert.equal(b.observe().targetStacks?.电磁爆发.stacks, 13);
  assert.ok(b.assumeStateExpired('cap').ok);
  assert.equal(b.observe().frazzle?.stacks, 10);
  assert.equal(b.observe().targetStacks?.电磁爆发.stacks, 10);
});
