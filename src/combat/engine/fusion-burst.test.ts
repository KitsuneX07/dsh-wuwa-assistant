import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mortefi } from '../characters/1_0/莫特斐/index.ts';
import { sanhua } from '../characters/1_0/散华/index.ts';
import { verina } from '../characters/1_0/维里奈/index.ts';
import { startBattle } from './battle.ts';
import { FUSION_BURST, type CharacterModel } from './model.ts';
import { settleDamage } from './settlement.ts';
import { startTeam } from './team.ts';

const fixedCrit = { critRate: 0.8, critDamage: 2.75 };
const base = {
  level: 90,
  attack: 100,
  critRate: 1,
  critDamage: 4,
  fusionBonus: 2,
  amplification: 0.5,
  skillLevels: { 7: 1 },
  enemy: { id: 'enemy', level: 100, fusionResistance: 0.2 },
};
const apply = { type: 'input', input: 'dodge' } as const;
const applier: CharacterModel = {
  ...sanhua,
  onCast: a => (a.input === 'dodge' ? { negativeStatus: { name: FUSION_BURST, stacks: 1 } } : {}),
};
const owner: CharacterModel = {
  ...mortefi,
  resonanceModes: ['震谐', '聚爆'],
  resources: { ...mortefi.resources, trail: 60 },
  fusionBurst: s =>
    s.resonanceMode === '聚爆' && !s.states.has('outside')
      ? { threshold: 6, refillAction: 'passive', fixedCrit: s.sequence === 6 ? fixedCrit : undefined }
      : undefined,
  onPartyStatusApplied: e => (e.status === FUSION_BURST ? { gains: [{ resource: 'trail', amount: 1 }] } : undefined),
  onCast: a => (a.input === 'dodge' ? { fusionBurst: { consume: false, rateMultiplier: 3.5 } } : {}),
};

test('显式聚爆击败只在指定队伍模态归前台，未归属也会清除旧目标', () => {
  const active: CharacterModel = { ...applier, onDefeat: () => ({ states: [{ name: '击败奖励' }] }) };
  const observer: CharacterModel = {
    ...owner,
    fusionBurst: undefined,
    fusionDefeatMode: '聚爆',
    onTargetEvent: e => (e.type === 'defeat' ? { states: [{ name: String(e.origin) }] } : undefined),
  };
  for (const mode of ['震谐', '聚爆']) {
    const t = startTeam(
      [
        { character: active.id, targetStacks: { 聚爆效应: 3 } },
        { character: owner.id, resonanceMode: mode },
        { character: verina.id },
      ],
      id => ({ model: id === owner.id ? observer : id === active.id ? active : verina }),
    );
    const r = t.act({ type: 'defeat', cause: 'fusionBurst' });
    assert.ok(r.ok);
    const credited = mode === '聚爆' ? active.id : undefined;
    assert.equal(r.events.find(e => e.type === 'defeat')?.creditedTo, credited);
    assert.equal(t.observe(active.id).states.includes('击败奖励'), mode === '聚爆');
    assert.ok(t.observe(observer.id).states.includes(String(credited)));
    assert.equal(t.observe(active.id).targetStacks, undefined);
    assert.ok(t.act({ type: 'defeat' }).ok);
    assert.ok(t.observe(active.id).states.includes('击败奖励'));
  }
});

test('后台周期命中后按次触发，刷新重置序号，到期补足剩余跳数，聚爆只按引爆计数', () => {
  const caster: CharacterModel = {
    ...applier,
    resources: { ...applier.resources, detonations: 10 },
    actions: applier.actions.map(a => (a.input === 'dodge' ? { ...a, enter: 'field', seconds: 8 } : a)),
    onCast: () => ({}),
    periodicDamage: [
      {
        state: 'field',
        interval: s => (s.sequence >= 4 ? 3 : 4),
        count: 2,
        hit: () => ({ node: 7, source: 'field', damageType: 'liberation', attackMultiplier: 1 }),
        afterTick: (_, i) => ({
          negativeStatus: { name: '聚爆效应', stacks: 2 },
          states: [{ name: `tick${i}` }],
          ...(i === 1 && { fusionBurst: { consume: false, rateMultiplier: 3 } }),
        }),
      },
    ],
    onTargetEvent: e =>
      e.type === 'statusDamage' && e.damageType === 'fusionBurstDamage'
        ? { gains: [{ resource: 'detonations', amount: 1 }] }
        : undefined,
  };
  for (const sequence of [0, 4]) {
    const t = startTeam(
      [{ character: caster.id, sequence }, { character: owner.id }, { character: verina.id }],
      id => ({ model: id === owner.id ? owner : id === caster.id ? caster : verina }),
    );
    assert.ok(t.act(apply).ok);
    assert.equal(t.observe(caster.id).periodicDamage?.[0].interval, sequence ? 3 : 4);
    assert.ok(t.tick(caster.id, 'field').ok);
    assert.equal(t.observe(caster.id).resources.detonations.value, 0);
    assert.ok(t.act(apply).ok);
    assert.equal(t.observe(caster.id).periodicDamage?.[0].remaining, 2);
    assert.ok(t.swap(owner.id, 'normal').ok);
    const first = t.tick(caster.id, 'field');
    assert.ok(first.ok);
    assert.ok(first.events.findIndex(e => e.type === 'hit') < first.events.findIndex(e => e.type === 'statusApplied'));
    assert.equal(t.observe(caster.id).resources.detonations.value, 0);
    const last = t.expire(caster.id, 'field');
    assert.ok(last.ok);
    assert.equal(last.events.find(e => e.type === 'fusionBurstDamage')?.rateMultiplier, 3);
    assert.equal(t.observe(owner.id).targetStacks?.聚爆效应.stacks, 6);
    assert.equal(t.observe(caster.id).resources.detonations.value, 1);
    assert.equal(t.tick(caster.id, 'field').ok, false);
    assert.ok(t.act(apply).ok);
    assert.equal(t.observe(caster.id).resources.detonations.value, 2);
  }
});

test('普通聚爆仅在实际附加至上限时引爆，按来源等级、热熔抗性结算，基础面板双暴不参与', () => {
  const b = startBattle(applier, { character: applier.id, targetStacks: { 聚爆效应: 9 } });
  const r = b.run([apply]);
  assert.ok(r.ok);
  assert.equal(r.state.targetStacks, undefined);
  const result = settleDamage(applier.id, {}, r.events, base, 'glacio');
  assert.equal(result.additional.length, 1);
  assert.ok(Math.abs(result.additional[0].expected - 10030) < 1e-7);
  assert.equal(
    settleDamage(applier.id, {}, r.events, { ...base, level: 80 }, 'glacio').unresolved[0].reason,
    'missing_fusion_burst_level',
  );
});

test('后台聚爆规则开场补层，队友第六层引爆后补层，固定暴击独立于来源面板', () => {
  const team = startTeam(
    [{ character: applier.id }, { character: owner.id, resonanceMode: '聚爆', sequence: 6 }, { character: verina.id }],
    id => ({ model: id === owner.id ? owner : id === applier.id ? applier : verina }),
  );
  const count = () => team.observe(owner.id).targetStacks?.聚爆效应.stacks;
  assert.equal(count(), 1);
  assert.equal(team.observe(owner.id).resources.trail.value, 1);
  for (let i = 2; i <= 5; i++) {
    assert.ok(team.act(apply).ok);
    assert.equal(count(), i);
  }
  const trigger = team.act(apply);
  assert.ok(trigger.ok);
  const hit = trigger.events.find(e => e.type === 'fusionBurstDamage');
  assert.ok(hit);
  assert.equal(hit.source, applier.id);
  assert.equal(hit.stacks, 10);
  assert.deepEqual(hit.fixedCrit, fixedCrit);
  assert.equal(count(), 1);
  assert.equal(team.observe(owner.id).resources.trail.value, 7);
  const damage = settleDamage(applier.id, {}, [[hit]], base, 'glacio');
  assert.ok(Math.abs(damage.additional[0].expected - 10030 * 2.4) < 1e-7);
  assert.ok(team.swap(owner.id, 'normal').ok);
  const forced = team.act(apply);
  assert.ok(forced.ok);
  assert.equal(count(), 1);
  const result = settleDamage(owner.id, {}, [forced.events], base, 'fusion');
  assert.ok(Math.abs(result.additional[0].expected - 10030 * 2.4 * 3.5) < 1e-7);
  assert.equal(team.observe(owner.id).resources.trail.value, 7);
});

test('补层只在对应模式生效，已有初始层数不重复附加，强制引爆使用扩容上限', () => {
  const options = { character: owner.id, resonanceMode: '聚爆' };
  assert.equal(startBattle(owner, { character: owner.id }).observe().targetStacks, undefined);
  assert.equal(startBattle(owner, options).observe().resources.trail.value, 1);
  const expanded: CharacterModel = {
    ...owner,
    onCast(a, s) {
      if (a.input === 'basicAttack')
        return {
          partyHitWindow: { source: 'extend', seconds: 10, statusLimit: { source: 'cap', stacks: 3, seconds: 10 } },
        };
      return owner.onCast?.(a, s) ?? {};
    },
  };
  const b = startBattle(expanded, { ...options, targetStacks: { 聚爆效应: 2 } });
  assert.equal(b.observe().resources.trail.value, 0);
  assert.ok(b.input('basicAttack').ok);
  const r = b.run([apply]);
  assert.ok(r.ok);
  assert.equal(r.state.targetStacks?.聚爆效应.stacks, 2);
  const result = settleDamage(owner.id, {}, r.events, base, 'fusion');
  assert.ok(Math.abs(result.additional[0].expected - 20060 * 3.5) < 1e-7);
});
