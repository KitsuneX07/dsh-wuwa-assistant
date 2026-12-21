import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanhua } from '../characters/1_0/散华/index.ts';
import { mortefi } from '../characters/1_0/莫特斐/index.ts';
import { verina } from '../characters/1_0/维里奈/index.ts';
import { startBattle } from './battle.ts';
import { TUNE_SHIFTS, TUNE_INTERFERENCES, type CharacterModel } from './model.ts';
import { settleDamage } from './settlement.ts';
import { startTeam } from './team.ts';

const basic = { type: 'input', input: 'basicAttack' } as const;
const dodge = { type: 'input', input: 'dodge' } as const;
const execute = { type: 'tuneBreak' } as const;
const hit = { action: 'hack', node: 7, damageId: 11 };
const model: CharacterModel = {
  ...sanhua,
  tuning: {
    baseBoost: 10,
    hack: s => [hit, ...Array.from({ length: 4 }, () => ({ ...hit, damageId: s.sequence === 3 ? 13 : 12 }))],
  },
  onCast: a => (a.input === 'dodge' ? { tuneShift: '骇破·偏移' } : {}),
};
const panel = {
  level: 90,
  attack: 100,
  critRate: 1,
  critDamage: 3,
  amplification: 0.5,
  glacioBonus: 2,
  skillLevels: { 7: 1, 1: 1 },
  enemy: { id: 'enemy', level: 90, glacioResistance: 0.2, tuneResistance: 0.1 },
};

const program: CharacterModel = {
  ...model,
  transfer: undefined,
  onHandover: () => ({ states: [{ name: 'waiting', seconds: 25 }], removeStates: ['activated', 'spent'] }),
  onPartyTuneEvent(e, s) {
    if (
      e.type !== 'shift' ||
      e.shift !== '骇破·偏移' ||
      e.origin === model.id ||
      !e.originActive ||
      !s.states.has('waiting') ||
      s.states.has('activated')
    )
      return;
    return {
      states: [{ name: 'activated' }],
      buffs: [
        {
          source: 'program',
          stat: 'amplification',
          value: 0.2,
          scope: 'activeAllies',
          characters: [e.origin],
          untilState: 'waiting',
        },
      ],
    };
  },
  onAllySwapOut: (_, s) =>
    s.states.has('activated') ? { removeStates: ['waiting', 'activated', 'spent'] } : undefined,
  onExpiryEffect: name => (name === 'waiting' ? { removeStates: ['activated', 'spent'] } : undefined),
  onDamageTaken: s =>
    !s.active && s.states.has('waiting') && !s.states.has('spent')
      ? { states: [{ name: 'spent' }], damageReduction: [{ source: 'guard', ratio: 0.3, seconds: 3 }] }
      : undefined,
};
const user = (m: CharacterModel): CharacterModel => ({
  ...m,
  onCast: a => (a.input === 'dodge' ? { tuneShift: '骇破·偏移' } : {}),
  delayedAttack: { state: 'shift', tick: () => ({ hits: [], effect: { tuneShift: '骇破·偏移' } }) },
});
const party = () =>
  startTeam([{ character: program.id }, { character: mortefi.id }, { character: verina.id }], id => ({
    model: id === program.id ? program : user(id === mortefi.id ? mortefi : verina),
  }));

test('前台重击加深按周期叠加，普攻与骇破不受益，成功换人才清空后台持有的层数', () => {
  const giver: CharacterModel = {
    ...mortefi,
    transfer: undefined,
    resources: { ...mortefi.resources, stacks: 70 },
    onHandover: () => ({ states: [{ name: 'link', seconds: 14 }] }),
    periodicResources: [
      {
        state: 'pulse',
        interval: 0.2,
        gain: { resource: 'stacks', amount: 1 },
        enabled: s => s.states.has('link') && s.resources.stacks.value < 70,
        afterTick: s => ({
          buffs: [
            {
              source: 'pulse',
              stat: 'heavyAmplification',
              scope: 'activeAllies',
              untilState: 'link',
              value: s.resources.stacks.value * 0.005,
            },
          ],
        }),
      },
    ],
    onAllySwapOut: (_, s) =>
      s.states.has('link')
        ? { removeStates: ['link'], costs: [{ resource: 'stacks', amount: s.resources.stacks.value }] }
        : undefined,
  };
  for (const mode of ['normal', 'intro'] as const) {
    const t = startTeam([{ character: giver.id }, { character: model.id }, { character: verina.id }], id => ({
      model: id === giver.id ? giver : id === model.id ? model : verina,
    }));
    assert.ok(t.swap(model.id, 'intro').ok);
    assert.ok(t.tick(giver.id, 'pulse').ok);
    const normal = t.act(basic);
    assert.ok(normal.ok && normal.events.some(e => e.type === 'hit' && !e.modifiers.some(m => m.source === 'pulse')));
    assert.ok(t.act(dodge).ok);
    const hack = t.act(execute);
    assert.ok(
      hack.ok && hack.events.some(e => e.type === 'tuneHackDamage' && !e.modifiers.some(m => m.source === 'pulse')),
    );
    for (const count of [1, 2]) {
      if (count > 1) assert.ok(t.tick(giver.id, 'pulse').ok);
      const heavy = t.act({ type: 'input', input: 'heavyAttack' });
      assert.ok(heavy.ok);
      const result = settleDamage(model.id, { 1: { 1102010001: [10000] } }, [heavy.events], panel, 'glacio');
      assert.equal(result.hits.length, 5);
      assert.ok(result.hits.every(h => h.input.amplification === panel.amplification + count * 0.005));
    }
    assert.equal(t.swap(model.id, mode).ok, false);
    assert.equal(t.observe(giver.id).resources.stacks.value, 2);
    assert.ok(t.swap(verina.id, mode).ok);
    assert.equal(t.observe(giver.id).resources.stacks.value, 0);
    assert.ok(!t.observe(giver.id).buffs.some(b => b.source === 'pulse'));
    assert.equal(t.tick(giver.id, 'pulse').ok, false);
  }
});

test('未激活的队伍效果可换人，后台附加不能激活，受益者切出后先清除再结算下一位变奏', () => {
  for (const mode of ['normal', 'intro'] as const) {
    const t = party();
    assert.ok(t.swap(mortefi.id, 'intro').ok);
    assert.ok(t.swap(verina.id, 'normal').ok);
    assert.ok(t.tick(mortefi.id, 'shift').ok);
    assert.deepEqual(t.observe(program.id).states, ['waiting']);
    const guard = t.act({ type: 'damageTaken' });
    assert.ok(guard.ok);
    assert.deepEqual(
      t.trace.flatMap(step => step.events.filter(e => e.type === 'damageReduction')),
      [{ type: 'damageReduction', source: 'guard', recipient: verina.id, ratio: 0.3, seconds: 3 }],
    );
    assert.ok(t.act(dodge).ok);
    const first = t.act(basic);
    assert.ok(first.ok && first.events.some(e => e.type === 'hit' && e.modifiers.some(m => m.source === 'program')));
    const before = t.trace.length;
    assert.equal(t.swap(verina.id, mode).ok, false);
    assert.equal(t.trace.length, before);
    assert.ok(t.observe(program.id).states.includes('activated'));
    const next = t.swap(mortefi.id, mode);
    assert.ok(next.ok && !next.events.some(e => e.type === 'hit' && e.modifiers.some(m => m.source === 'program')));
    assert.deepEqual(t.observe(program.id).states, []);
    assert.ok(t.act(dodge).ok);
    assert.deepEqual(t.observe(program.id).buffs, []);
  }
});
test('激活不刷新原期限，提前到期后再次交接可重新激活', () => {
  const t = party();
  assert.ok(t.swap(mortefi.id, 'intro').ok);
  assert.ok(t.act(dodge).ok);
  assert.ok(t.act(dodge).ok);
  assert.equal(
    t.trace.flatMap(s => s.events).filter(e => e.type === 'state' && e.state === 'waiting' && e.active).length,
    1,
  );
  assert.ok(t.expire(program.id, 'waiting').ok);
  assert.deepEqual(t.observe(program.id).buffs, []);
  assert.ok(t.swap(program.id, 'normal').ok);
  assert.ok(t.swap(verina.id, 'intro').ok);
  assert.ok(t.act(dodge).ok);
  assert.ok(t.observe(program.id).states.includes('activated'));
});

test('三类偏移各自互斥，干涉与新偏移可共存，骇破恢复期间拒绝再次处决', () => {
  for (const group of [TUNE_SHIFTS, TUNE_INTERFERENCES]) {
    for (const [i, name] of group.entries())
      for (const other of group.slice(i + 1))
        assert.throws(
          () => startBattle(model, { character: model.id, targetStates: [name, other] }),
          /invalid_target_state/,
        );
  }
  const b = startBattle(model, { character: model.id, targetStates: ['集谐·偏移', '集谐·干涉'] });
  assert.ok(b.run([dodge]).ok);
  assert.deepEqual(b.observe().debuffs, ['集谐·干涉', '骇破·偏移']);
  const result = b.run([execute, dodge]);
  assert.ok(result.ok);
  assert.equal(result.state.tuning?.strainStacks, 0);
  assert.deepEqual(result.state.debuffs, ['骇破·干涉', '骇破·偏移']);
  assert.ok(result.events[0].some(e => e.type === 'debuff' && e.source === '骇破·干涉' && e.seconds === 8));
  assert.equal(b.run([execute]).ok, false);
  assert.equal(b.run([{ type: 'tuneProgress', amount: 50 }]).ok, false);
  assert.ok(b.assumeStateExpired('骇破·干涉').ok);
  assert.ok(b.run([{ type: 'targetState', state: '震谐·偏移', active: true }, execute]).ok);
  assert.deepEqual(b.observe().debuffs, ['震谐·干涉']);
});

test('骇破逐名响应含后台，响应者各用自己的倍率、增幅和链数，不触发震谐', () => {
  const ally: CharacterModel = {
    ...mortefi,
    tuning: { baseBoost: 50, hack: () => [hit], rupture: { ...hit, action: 'wrong' } },
  };
  const team = startTeam(
    [
      { character: ally.id, targetStates: ['骇破·偏移'] },
      { character: model.id, sequence: 3 },
      { character: verina.id },
    ],
    id => ({ model: id === model.id ? model : id === ally.id ? ally : verina }),
  );
  assert.ok(team.act(execute).ok);
  const trace = team.trace;
  assert.ok(!trace.some(s => s.events.some(e => e.type === 'tuneRuptureDamage')));
  const hits = trace.flatMap(s =>
    s.events
      .filter(e => e.type === 'tuneHackDamage')
      .map(e => [s.character, e.source, e.response, e.damageId, e.boost]),
  );
  assert.deepEqual(hits, [
    [ally.id, ally.id, true, 11, 50],
    [model.id, model.id, true, 11, 10],
    ...Array(4).fill([model.id, model.id, true, 13, 10]),
  ]);
});

test('独立骇破不要求偏移，共享易伤和个人易伤相加，骇破倍率只作用于骇破', () => {
  const owner: CharacterModel = {
    ...model,
    onCast: a =>
      a.input === 'dodge'
        ? {
            targetMark: { source: 'mark', seconds: 30, vulnerability: 0.05 },
            buffs: [{ source: 'network', stat: 'hackRateBonus', value: 0.25, scope: 'team', seconds: 120 }],
            hackHits: [{ ...hit, vulnerability: 0.6 }],
          }
        : {},
    modifiers: a => (a.damageType === 'basic' ? [{ source: 'personal', stat: 'vulnerability', value: 0.4 }] : []),
  };
  const b = startBattle(owner, { character: model.id });
  const result = b.run([dodge, basic, execute]);
  assert.ok(result.ok);
  const primary = result.events[1].find(e => e.type === 'hit');
  assert.ok(primary?.damageId);
  const rates = { 1: { [primary.damageId]: [10000] }, 7: { 11: [20000] } };
  const settled = settleDamage(model.id, rates, result.events, panel, 'glacio');
  assert.deepEqual(settled.unresolved, []);
  assert.equal(settled.hits[0].damage.independentMultiplier, 1.45);
  assert.equal(settled.additional.length, 2);
  const [hack, brk] = settled.additional;
  assert.ok(hack.event.type === 'tuneHackDamage' && !hack.event.response && 'damage' in hack && hack.damage);
  assert.equal(hack.damage.base, 10027 * 2 * 1.25);
  assert.equal(hack.damage.amplificationMultiplier, 1.1);
  assert.equal(hack.damage.independentMultiplier, 1.65);
  assert.equal(hack.damage.resistanceMultiplier, 0.8);
  assert.equal(hack.damage.critRate, 0);
  assert.equal(hack.damage.bonusMultiplier, 1);
  assert.ok('damage' in brk && brk.damage);
  assert.equal(brk.damage.independentMultiplier, 1.05);
  assert.equal(brk.damage.base, 10027 * 16);
  assert.ok(b.assumeDefeat().ok);
  assert.ok(!b.observe().debuffs.includes('mark'));
});

test('附加骇破偏移开启装备窗口，重击加深及无视防御不外溢给普攻和骇破', () => {
  const b = startBattle(model, {
    character: model.id,
    equipment: {
      weapon: {
        id: 1,
        source: 'weapon',
        rank: 1,
        version: '1',
        dataVersion: '1',
        trigger: ['applyTuneShift'],
        appliedTuneShift: '骇破·偏移',
        appliesTo: 'heavy',
        seconds: 14,
        stats: [
          { stat: 'amplification', value: 0.3 },
          { stat: 'defenseIgnore', value: 0.1 },
        ],
      },
    },
  });
  const result = b.run([dodge, basic, { type: 'input', input: 'heavyAttack' }, execute]);
  assert.ok(result.ok);
  const hits = result.events.flat().filter(e => e.type === 'hit' || e.type === 'tuneHackDamage');
  assert.equal(hits.filter(e => e.type === 'hit' && e.damageType === 'heavy').length, 5);
  for (const e of hits) {
    const stats = e.modifiers.filter(m => m.source === 'weapon').map(m => m.stat);
    assert.deepEqual(stats, e.type === 'hit' && e.damageType === 'heavy' ? ['amplification', 'defenseIgnore'] : []);
  }
});

test('落空与中断保留施放和独立冷却时长，不产生技能命中、回能或偏移', () => {
  for (const [action, seconds] of [
    ['miss', 4.5],
    ['interrupt', 15],
  ] as const) {
    const caster: CharacterModel = {
      ...model,
      actions: [
        ...model.actions,
        {
          id: action,
          input: 'resonanceSkill',
          hits: [],
          explicitVariant: true,
          cooldown: 'resonanceSkill',
          cooldownSeconds: seconds,
        },
      ],
      onHit: () => ({ tuneShift: '骇破·偏移' }),
    };
    const b = startBattle(caster, {
      character: caster.id,
      equipment: {
        weapon: {
          id: 1,
          source: 'weapon',
          rank: 1,
          version: '1',
          dataVersion: '1',
          trigger: ['resonanceSkill'],
          stat: 'spectroBonus',
          value: 0.2,
          seconds: 14,
        },
      },
    });
    const result = b.execute(action);
    assert.ok(result.ok);
    assert.equal(result.events.find(e => e.type === 'cooldown')?.seconds, seconds);
    assert.ok(result.events.some(e => e.type === 'equipment'));
    assert.ok(!result.events.some(e => e.type === 'resource' || e.type === 'hit' || e.type === 'debuff'));
    assert.equal(b.input('resonanceSkill').ok, false);
  }
});

test('自身防护只在明确受击反应时地面闪避，空中与普通命中仍消耗，不能保护队友', () => {
  const owner: CharacterModel = {
    ...sanhua,
    resources: { ...sanhua.resources, shield: 3 },
    onHitReaction: () => ({ states: [{ name: 'stagger' }] }),
    onHitEscape: (s, reaction) =>
      s.active && s.resources.shield.value
        ? {
            costs: [{ resource: 'shield', amount: 1 }],
            dodgeOnEscape: !!reaction,
          }
        : undefined,
  };
  const t = startTeam(
    [{ character: owner.id, resources: { shield: 3 } }, { character: mortefi.id }, { character: verina.id }],
    id => ({ model: id === owner.id ? owner : id === mortefi.id ? mortefi : verina }),
  );
  const damage = { type: 'damageTaken' } as const;
  const normal = t.act(damage);
  assert.ok(normal.ok && !normal.events.some(e => e.type === 'dodgeSuccess'));
  assert.ok(t.swap(mortefi.id, 'normal').ok);
  t.act(damage);
  assert.equal(t.observe(owner.id).resources.shield.value, 2);
  assert.ok(t.swap(owner.id, 'normal').ok);
  const interrupted = t.act({ ...damage, reaction: 'interrupted' });
  assert.ok(interrupted.ok && interrupted.events.some(e => e.type === 'dodgeSuccess'));
  assert.ok(t.act({ type: 'input', input: 'jump' }).ok);
  const air = t.act({ ...damage, reaction: 'knockup' });
  assert.ok(air.ok && !air.events.some(e => e.type === 'dodgeSuccess'));
  assert.equal(t.observe(owner.id).resources.shield.value, 0);
  assert.ok(!t.observe(owner.id).states.includes('stagger'));
  assert.ok(t.act({ ...damage, reaction: 'knockup' }).ok);
  assert.ok(t.observe(owner.id).states.includes('stagger'));
});
