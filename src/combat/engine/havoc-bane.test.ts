import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanhua } from '../characters/1_0/散华/index.ts';
import { mortefi } from '../characters/1_0/莫特斐/index.ts';
import { verina } from '../characters/1_0/维里奈/index.ts';
import { startBattle } from './battle.ts';
import { HAVOC_BANE, type CharacterModel } from './model.ts';
import { settleDamage } from './settlement.ts';
import { readLedger, startTeam } from './team.ts';

const basic = { type: 'input', input: 'basicAttack' } as const;
const dodge = { type: 'input', input: 'dodge' } as const;
const cap = { source: 'specific', seconds: 20, stacks: 3 };
const panel = {
  attack: 100,
  level: 90,
  critRate: 0,
  critDamage: 2,
  skillLevels: { 1: 1 },
  enemy: { id: 'enemy', level: 90, havocResistance: 0.1 },
};

test('虚湮专属上限与全异常叠加，同源刷新，到期截断，补满和消耗的触发分开', () => {
  const owner: CharacterModel = {
    ...sanhua,
    onCast: a =>
      a.input === 'dodge'
        ? { havocBaneLimit: cap }
        : a.input === 'jump'
          ? {
              partyHitWindow: { source: 'window', seconds: 20, statusLimit: { source: 'all', stacks: 3, seconds: 15 } },
            }
          : {},
    onHit: () => ({ havocBane: 'fill' }),
    modifiers: (_, s) => [{ source: 'stacks', stat: 'amplification', value: s.havocBaneStacks / 10 }],
    delayedAttack: { state: 'consume', tick: () => ({ hits: [], effect: { havocBane: { consume: 1 } } }) },
  };
  const start = { character: owner.id, targetStacks: { [HAVOC_BANE]: 3 } };
  assert.throws(() => startBattle(owner, { ...start, targetStacks: { [HAVOC_BANE]: 4 } }), /invalid_target_stacks/);
  const b = startBattle(owner, start);
  const consume = { type: 'periodicTick', state: 'consume' } as const;
  const r = b.run([consume, dodge, dodge, basic]);
  assert.ok(r.ok);
  assert.ok(!r.events[0].some(e => e.type === 'statusApplied'));
  const first = r.events[3].find(e => e.type === 'hit');
  assert.equal(first?.modifiers.find(m => m.source === 'stacks')?.value, 0.2);
  assert.equal(first?.modifiers.find(m => m.source === HAVOC_BANE)?.value, 0.04);
  assert.equal(r.state.statusLimits?.[HAVOC_BANE], 6);
  assert.equal(r.state.statusLimits?.风蚀效应, 3);
  assert.equal(r.state.targetStacks?.[HAVOC_BANE].stacks, 6);
  const extended = b.run([{ type: 'input', input: 'jump' }, basic]);
  assert.ok(extended.ok);
  assert.equal(extended.state.targetStacks?.[HAVOC_BANE].stacks, 9);
  assert.equal(extended.state.statusLimits?.风蚀效应, 6);
  assert.ok(b.assumeStateExpired('specific').ok);
  assert.equal(b.observe().targetStacks?.[HAVOC_BANE].stacks, 6);
  assert.ok(b.assumeStateExpired('all').ok);
  assert.equal(b.observe().targetStacks?.[HAVOC_BANE].stacks, 3);
  const end = b.run([consume, consume, consume, consume]);
  assert.ok(end.ok);
  assert.equal(end.events.flat().filter(e => e.type === 'havocBaneConsumed').length, 3);
  assert.ok(!end.state.debuffs.includes(HAVOC_BANE));
  assert.ok(!end.state.targetStacks);
});

test('后台标记附加虚湮触发前台必暴重击，标记间隔先启动，追击不递归或冒充协同', () => {
  const observer: CharacterModel = {
    ...sanhua,
    onPartyStatusApplied(e, s) {
      if (!s.active || e.status !== HAVOC_BANE || s.cooldowns.has('shadow')) return;
      return {
        cooldowns: [{ group: 'shadow', seconds: 1, hitTiming: true }],
        hits: [{ source: 'shadow', node: 7, damageType: 'heavy', critical: true, attackMultiplier: 3.3798 }],
      };
    },
    modifiers: a => (a.id === 'shadow' ? [{ source: 'shadow only', stat: 'critDamage', value: 0.5 }] : []),
  };
  const applier: CharacterModel = {
    ...mortefi,
    onTargetEvent(e, s) {
      if (e.type === 'hit' && !s.cooldowns.has('mark'))
        return {
          negativeStatus: { name: HAVOC_BANE, stacks: 1 },
          cooldowns: [{ group: 'mark', seconds: 2, hitTiming: true }],
        };
    },
  };
  const team = startTeam([{ character: observer.id }, { character: applier.id }, { character: verina.id }], id => ({
    model: id === observer.id ? observer : id === applier.id ? applier : verina,
  }));
  assert.ok(team.act(basic).ok);
  const trace = team.trace.flatMap(s => s.events);
  assert.deepEqual(
    trace.flatMap(e => (e.type === 'hit' ? [e.action] : e.type === 'statusApplied' ? [e.status] : [])),
    ['普攻第一段', HAVOC_BANE, 'shadow'],
  );
  const hit = trace.find(e => e.type === 'hit' && e.action === 'shadow');
  assert.ok(hit?.type === 'hit' && hit.critical && !hit.coordinated);
  assert.equal(hit.source, observer.id);
  const r = settleDamage(observer.id, {}, [[hit]], panel, 'havoc');
  assert.equal(r.hits[0].damage.critRate, 1);
  assert.equal(r.hits[0].input.critDamage, 2.5);
  assert.equal(team.observe(observer.id).targetStacks?.[HAVOC_BANE].stacks, 1);
});

test('逐击效率只增加本人回能，命中后扣费，幻身固定普攻不读面板或附加虚湮', () => {
  const owner: CharacterModel = {
    ...sanhua,
    actions: [
      {
        id: 'prefix',
        input: 'basicAttack',
        node: 1,
        damageType: 'basic',
        hits: [11, 11],
        costPerHit: { resource: '透视', amount: 1 },
      },
    ],
    resolve: s => ({ ...sanhua.resolve(s), basicAttack: 'prefix' }),
    hitEnergy: { 11: 200 },
    hitEnergyRegen: (a, s) => (a.id === 'prefix' && s.resources.透视.value ? 0.2 : 0),
    onComplete: () => [{ source: 'copy', node: 7, damageType: 'basic', fixedDamage: 523 }],
    modifiers: a => [{ source: a.id ?? 'none', stat: 'damageBonus', value: 5 }],
  };
  const team = startTeam(
    [
      { character: owner.id, resources: { 透视: 1 }, energyRegen: 1.5 },
      { character: mortefi.id, energyRegen: 2 },
      { character: verina.id },
    ],
    id => ({
      model: id === owner.id ? owner : id === mortefi.id ? mortefi : verina,
      element: 'havoc',
    }),
  );
  const result = team.act(basic);
  assert.ok(result.ok);
  const ledger = readLedger(team.trace).filter(e => e.resource === 'resonance');
  const rows = (id: number) => ledger.filter(e => e.character === id).map(e => [e.base, e.efficiency, e.amount]);
  assert.deepEqual(rows(owner.id), [
    [2, 1.7, 3.4],
    [2, 1.5, 3],
  ]);
  assert.deepEqual(rows(mortefi.id), [
    [1, 2, 2],
    [1, 2, 2],
  ]);
  const fixed = result.events.filter(e => e.type === 'hit' && e.action === 'copy');
  assert.equal(settleDamage(owner.id, {}, [fixed], panel, 'havoc').totalExpected, 523);
  assert.equal(team.observe(owner.id).targetStacks, undefined);
});
