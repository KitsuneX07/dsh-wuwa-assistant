import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combatTool } from '../../host/tools/combat.ts';
import { toolText } from '../../host/tools/common.ts';
import { mortefi } from '../characters/1_0/莫特斐/index.ts';
import { sanhua } from '../characters/1_0/散华/index.ts';
import { verina } from '../characters/1_0/维里奈/index.ts';
import { startBattle } from './battle.ts';
import type { Equipment } from './equipment.ts';
import type { CharacterModel } from './model.ts';
import { settleDamage } from './settlement.ts';
import { startTeam } from './team.ts';

const rupture = { type: 'input', input: 'dodge' } as const;
const strain = { type: 'input', input: 'basicAttack' } as const;
const full = { type: 'tuneProgress', amount: 100 } as const;
const execute = { type: 'tuneBreak' } as const;
const model: CharacterModel = {
  ...sanhua,
  tuning: { baseBoost: 10, strain: 0.0012, rupture: { action: 'response', node: 7, damageId: 1 } },
  onCast: action =>
    action.input === 'dodge'
      ? {
          tuneShift: '震谐·偏移',
          buffs: [{ source: 'boost', stat: 'tuneBoost', scope: 'team', value: 40, seconds: 30 }],
        }
      : {},
  onHit: action => (action.input === 'basicAttack' ? { tuneShift: '集谐·偏移' } : {}),
  onPartyTuneBreak: event => (event.interference === '震谐·干涉' ? { states: [{ name: '响应' }] } : undefined),
};
const conditional: CharacterModel = {
  ...mortefi,
  resonanceModes: ['聚爆', '集谐'],
  tuning: mode =>
    mode === '集谐'
      ? {
          baseBoost: 10,
          strain: 0.0012,
          strainOnBreak: { sequenceMin: 6, stacks: 1, group: '额外层', seconds: 3 },
        }
      : { baseBoost: 10 },
  targetCooldownGroups: ['进度', '额外层'],
  transfer: {
    source: '交接',
    resonanceMode: '集谐',
    stat: 'amplification',
    value: 0.15,
    seconds: 16,
    untilSwap: true,
    onTuneShift: { shift: '集谐·偏移', value: 0.4 },
  },
  onCast: a =>
    a.input === 'dodge'
      ? {
          buffs: [
            {
              source: '效率转换',
              stat: 'tuneBoost',
              scope: 'team',
              value: 10,
              seconds: 30,
              tuneBoostByEfficiency: { threshold: 1, step: 0.1, perStep: 8, cap: 40 },
            },
          ],
        }
      : {},
  onHit: (a, s) =>
    a.input === 'basicAttack' && s.resonanceMode === '集谐' ? { tuneShift: '集谐·偏移', refreshStrain: true } : {},
  onPartyTuneEvent(event, s) {
    if (s.resonanceMode !== '集谐' || event.type !== 'shift' || event.shift !== '集谐·偏移') return;
    return {
      tuneProgress: { amount: s.sequence >= 2 ? 100 : 50, group: '进度', seconds: 300 },
      originBuffs:
        s.sequence >= 2 ? [{ source: '施加者', scope: 'self', stat: 'tuneBoost', value: 20, seconds: 15 }] : [],
    };
  },
};
function conditionalTeam(resonanceMode?: string, sequence = 0) {
  return startTeam(
    [
      { character: conditional.id, resonanceMode, sequence, tuneProgressEfficiency: 1.2 },
      { character: model.id, tuneProgressEfficiency: 1.19 },
      { character: verina.id, tuneProgressEfficiency: 1.8 },
    ],
    id => ({ model: id === model.id ? model : id === conditional.id ? conditional : verina }),
  );
}

test('按固定模态决定单人及队伍的集谐上限、响应与延奏资格', () => {
  for (const resonanceMode of [undefined, '集谐']) {
    const enabled = resonanceMode === '集谐';
    const b = startBattle(conditional, { character: conditional.id, resonanceMode, targetStates: ['集谐·干涉'] });
    const result = b.run([strain]);
    assert.ok(result.ok);
    assert.equal(result.state.tuning?.strainLimit, enabled ? 2 : 1);
    assert.equal(
      result.events[0].some(e => e.type === 'hit' && e.modifiers.some(m => m.source === '集谐·干涉')),
      enabled,
    );
    assert.equal(
      result.events[0].some(e => e.type === 'debuff' && e.source === '集谐·干涉' && e.refresh && e.seconds === 30),
      enabled,
    );
    const t = conditionalTeam(resonanceMode);
    assert.equal(t.observe(model.id).tuning?.strainLimit, enabled ? 3 : 2);
    assert.ok(t.swap(model.id, 'intro').ok);
    assert.equal(t.observe(model.id).received.length, enabled ? 1 : 0);
    assert.ok(t.act(strain).ok);
    assert.equal(t.observe(model.id).tuning?.progress, enabled ? 50 : undefined);
  }
});

test('偏移补给由后台持有者记录，触发间隔独立于施加者，目标击败清除间隔', () => {
  const t = conditionalTeam('集谐');
  assert.ok(t.swap(model.id, 'normal').ok);
  assert.ok(t.act({ type: 'targetState', state: '集谐·偏移', active: true }).ok);
  assert.equal(t.observe(model.id).tuning?.progress, undefined);
  assert.ok(t.act(strain).ok);
  assert.ok(t.act(strain).ok);
  assert.equal(t.observe(model.id).tuning?.progress, 50);
  assert.equal(t.act(execute).ok, false);
  const progress = t.trace
    .filter(s => s.character === conditional.id)
    .flatMap(s => s.events)
    .filter(e => e.type === 'tuneProgress');
  assert.deepEqual(progress, [{ type: 'tuneProgress', source: conditional.id, before: 0, after: 50 }]);
  assert.ok(
    t.trace.some(
      s =>
        s.character === conditional.id &&
        s.events.some(e => e.type === 'cooldown' && e.group === '进度' && e.seconds === 300),
    ),
  );
  assert.ok(t.act({ type: 'defeat' }).ok);
  assert.ok(!t.observe(conditional.id).cooldowns.includes('进度'));
  assert.ok(t.act(strain).ok);
  assert.ok(t.ready(conditional.id, '进度').ok);
  assert.ok(t.act(strain).ok);
  assert.ok(t.act(execute).ok);
  assert.equal(t.observe(model.id).tuning?.strainStacks, 1);
  assert.ok(t.ready(conditional.id, '进度').ok);
  assert.ok(t.act(strain).ok);
  assert.equal(t.observe(model.id).tuning?.progress, 0);
  assert.ok(!t.observe(conditional.id).cooldowns.includes('进度'));
});

test('实际施加者取得增幅，升级延奏保留原期限，六链处决额外层在观察前生效', () => {
  const t = conditionalTeam('集谐', 6);
  assert.ok(t.swap(model.id, 'intro').ok);
  const before = t.observe(model.id).received;
  assert.equal(before[0].value, 0.15);
  assert.ok(t.act(strain).ok);
  assert.equal(t.observe(conditional.id).tuneBoost, 10);
  assert.equal(t.observe(model.id).tuneBoost, 30);
  assert.deepEqual(t.observe(model.id).received, [{ ...before[0], value: 0.4 }]);
  const result = t.act(execute);
  assert.ok(result.ok);
  assert.equal(result.events.find(e => e.type === 'tuneBreakDamage')?.boost, 30);
  assert.equal(result.events.find(e => e.type === 'tuneBreak')?.stacks, 2);
  assert.equal(t.observe(conditional.id).tuning?.strainStacks, 2);
  assert.ok(t.observe(conditional.id).cooldowns.includes('额外层'));
  const follow = t.act(strain);
  assert.ok(follow.ok);
  assert.equal(follow.events.find(e => e.type === 'hit')?.modifiers.find(m => m.source === '交接')?.value, 0.4);
  assert.ok(t.expire(model.id, '施加者').ok);
  assert.equal(t.observe(model.id).tuneBoost, 10);
  assert.ok(t.swap(verina.id, 'normal').ok);
  assert.deepEqual(t.observe(model.id).received, []);
  assert.ok(t.act({ type: 'defeat' }).ok);
  assert.ok(!t.observe(conditional.id).cooldowns.includes('额外层'));
});

test('后台附加只强化实际施加者，不能代替前台升级交接，已到期交接不能重启', () => {
  const applier: CharacterModel = {
    ...verina,
    delayedAttack: [
      { state: 'shift', tick: () => ({ hits: [], effect: { tuneShift: '集谐·偏移' } }) },
      { state: 'burst', tick: () => ({ hits: [], effect: { negativeStatus: { name: '聚爆效应', stacks: 1 } } }) },
    ],
  };
  const observer: CharacterModel = {
    ...conditional,
    onPartyStatusApplied: a =>
      a.status === '聚爆效应'
        ? {
            originBuffs: [{ source: '附加者', scope: 'self', stat: 'fusionBonus', value: 0.5, seconds: 15 }],
          }
        : undefined,
  };
  const t = startTeam(
    [
      { character: observer.id, resonanceMode: '集谐', sequence: 2 },
      { character: model.id },
      { character: applier.id },
    ],
    id => ({ model: id === observer.id ? observer : id === model.id ? model : applier }),
  );
  assert.ok(t.swap(model.id, 'intro').ok);
  assert.ok(t.tick(applier.id, 'shift').ok);
  assert.equal(t.observe(applier.id).tuneBoost, 20);
  assert.equal(t.observe(model.id).tuneBoost, 10);
  assert.equal(t.observe(model.id).received[0].value, 0.15);
  const burst = t.tick(applier.id, 'burst');
  assert.ok(burst.ok);
  assert.ok(burst.events.some(e => e.type === 'buff' && e.source === '附加者'));
  assert.ok(t.expire(applier.id, '附加者').ok);
  assert.ok(t.expire(model.id, '交接').ok);
  assert.ok(t.act(strain).ok);
  assert.deepEqual(t.observe(model.id).received, []);
  assert.equal(t.observe(model.id).tuneBoost, 30);
  assert.equal(t.observe(observer.id).tuneBoost, 10);
});

test('队伍增幅按每名受益者的实时效率分档，含自身、整档浮点边界和封顶', () => {
  const t = conditionalTeam('集谐');
  assert.ok(t.act(rupture).ok);
  assert.equal(t.observe(conditional.id).tuneBoost, 36);
  assert.equal(t.observe(model.id).tuneBoost, 28);
  assert.equal(t.observe(verina.id).tuneBoost, 50);
  assert.ok(t.expire(conditional.id, '效率转换').ok);
  assert.equal(t.observe(model.id).tuneBoost, 10);
});

const setup = {
  level: 90,
  attack: 9999,
  critRate: 1,
  critDamage: 2,
  glacioBonus: 1,
  amplification: 1,
  skillLevels: { 7: 1, 1: 1 },
  enemy: { id: 'enemy', level: 100, glacioResistance: 0.1, tuneResistance: 0.2 },
};

test('属性限定无视防御只影响同属性震谐响应，不影响谐度破坏本身', () => {
  const b = startBattle(
    {
      ...model,
      modifiers: () => [
        { source: 'all', stat: 'defenseIgnore', value: 0.1 },
        { source: 'glacio', stat: 'glacioDefenseIgnore', value: 0.2 },
        { source: 'aero', stat: 'aeroDefenseIgnore', value: 0.4 },
      ],
    },
    { character: model.id },
  );
  const result = b.run([rupture, execute]);
  assert.ok(result.ok);
  const damage = settleDamage(model.id, { 7: { 1: [10000] } }, [result.events[1]], setup, 'glacio');
  assert.deepEqual(damage.unresolved, []);
  assert.deepEqual(
    damage.additional.map(hit => 'damage' in hit && hit.damage?.effectiveDefense),
    [1592 * 0.9, 1592 * 0.7],
  );
});

test('队伍偏移按施加者发布，震谐按每位响应者发布，额外震谐只计伤害且不要求干涉', () => {
  const fixedCrit = { critRate: 0.8, critDamage: 2.75 };
  const response = { action: 'response', node: 7, damageId: 1, fixedCrit };
  const owner: CharacterModel = {
    ...mortefi,
    tuning: { baseBoost: 10, rupture: response },
    resources: { ...mortefi.resources, responses: 30, extra: 10 },
    onPartyTuneEvent(event) {
      if (event.type === 'shift') return { states: [{ name: event.shift + event.origin }] };
      return {
        states: [{ name: `hit${event.origin}` }],
        gains: [{ resource: event.response ? 'responses' : 'extra', amount: event.response ? 10 : 1 }],
      };
    },
    onCast: a =>
      a.input === 'dodge'
        ? { ruptureHits: [1, 1.2].map(rateMultiplier => ({ ...response, action: 'extra', rateMultiplier })) }
        : {},
  };
  const team = startTeam([{ character: model.id }, { character: owner.id }, { character: verina.id }], id => ({
    model: id === owner.id ? owner : id === model.id ? model : verina,
  }));
  assert.ok(team.act({ type: 'targetState', state: '震谐·偏移', active: true }).ok);
  assert.deepEqual(team.observe(owner.id).states, []);
  assert.ok(team.act(rupture).ok);
  assert.ok(team.observe(owner.id).states.includes(`震谐·偏移${model.id}`));
  assert.ok(team.act(execute).ok);
  const observed = team.observe(owner.id);
  assert.equal(observed.resources.responses.value, 20);
  assert.equal(observed.resources.extra.value, 0);
  for (const id of [model.id, owner.id]) assert.ok(observed.states.includes(`hit${id}`));
  const own = team.trace
    .flatMap(step => step.events)
    .find(e => e.type === 'tuneRuptureDamage' && e.source === owner.id);
  assert.ok(own && own.type === 'tuneRuptureDamage');
  assert.deepEqual(own.fixedCrit, fixedCrit);
  const solo = startBattle(owner, { character: owner.id });
  const result = solo.run([rupture]);
  assert.ok(result.ok);
  assert.equal(result.state.resources.responses.value, 0);
  assert.equal(result.state.resources.extra.value, 2);
  const damage = settleDamage(owner.id, { 7: { 1: [5500] } }, result.events, setup, 'glacio');
  assert.deepEqual(damage.unresolved, []);
  assert.equal(damage.additional.length, 2);
  const [first, second] = damage.additional;
  assert.ok('damage' in first && first.damage);
  assert.equal(first.damage.critRate, 0.8);
  assert.ok(Math.abs(first.expected / first.damage.nonCrit - 2.4) < 1e-9);
  assert.ok(Math.abs(second.expected / first.expected - 1.2) < 1e-9);
});

test('共鸣模态在初始化时确定，默认值写入回放，不能靠换人、到期或修改观察结果改变', () => {
  const dual: CharacterModel = {
    ...model,
    resonanceModes: ['震谐', '集谐'],
    initialResources: ({ resonanceMode }) => ({ 透视: resonanceMode === '集谐' ? 1 : 0 }),
    onHit: (_, state) => ({ tuneShift: state.resonanceMode === '集谐' ? '集谐·偏移' : '震谐·偏移' }),
  };
  const initial = { character: dual.id };
  const b = startBattle(dual, initial);
  assert.equal(b.record().initial.resonanceMode, '震谐');
  const reversed: CharacterModel = { ...dual, resonanceModes: ['集谐', '震谐'] };
  const replay = startBattle(reversed, b.record().initial);
  assert.equal(replay.observe().resonanceMode, '震谐');
  assert.equal(replay.observe().resources.透视.value, 0);
  const selected = { ...initial, resonanceMode: '集谐' };
  const team = startTeam([selected, { character: mortefi.id }, { character: verina.id }], id => ({
    model: id === dual.id ? dual : id === mortefi.id ? mortefi : verina,
  }));
  selected.resonanceMode = '震谐';
  const observed = team.observe(dual.id);
  assert.equal(observed.resources.透视.value, 1);
  observed.resonanceModes?.reverse();
  assert.deepEqual(team.observe(dual.id).resonanceModes, ['震谐', '集谐']);
  assert.ok(team.swap(mortefi.id, 'normal').ok);
  assert.equal(team.expire(dual.id, '集谐').ok, false);
  assert.ok(team.swap(dual.id, 'intro').ok);
  assert.equal(team.observe(dual.id).resonanceMode, '集谐');
  assert.ok(team.observe(dual.id).debuffs.includes('集谐·偏移'));
  assert.throws(() => startBattle(dual, { ...initial, resonanceMode: '无效' }), /invalid_resonance_mode/);
  assert.throws(() => startBattle(sanhua, selected), /invalid_resonance_mode/);
});

test('首位声骸的偏移加成由本人实际附加触发，独立于主动充能和持续时间', () => {
  const equipment: Equipment = {
    echo: {
      source: 'lead',
      version: '1',
      dataVersion: '1',
      id: 1,
      level: 5,
      element: 'aero',
      charges: 1,
      max: 1,
      recharge: 25,
      damageId: 11,
      multiplier: 1,
      energy: 100,
      seconds: 5,
      lead: [{ stat: 'aeroBonus', value: 0.1 }],
      effects: [
        {
          key: 'lead-shift',
          trigger: ['applyTuneShift'],
          appliedTuneShift: '集谐·偏移',
          seconds: 15,
          stat: 'aeroBonus',
          value: 0.1,
        },
      ],
    },
  };
  const wearer: CharacterModel = { ...model, onHit: a => (a.id === '重击' ? { tuneShift: '集谐·偏移' } : {}) };
  const team = startTeam(
    [{ character: mortefi.id }, { character: wearer.id, equipment }, { character: verina.id }],
    id => ({ model: id === wearer.id ? wearer : id === mortefi.id ? { ...mortefi, onHit: model.onHit } : verina }),
  );
  const gear = () => team.observe(wearer.id).equipment;
  assert.ok(team.act(strain).ok);
  assert.ok(team.swap(wearer.id, 'normal').ok);
  assert.ok(team.act(rupture).ok);
  assert.ok(team.act({ type: 'targetState', state: '集谐·偏移', active: true }).ok);
  assert.equal(gear()?.stacks['lead-shift'], undefined);
  const result = team.act({ type: 'execute', action: '重击' });
  assert.ok(result.ok);
  const hits = result.events.filter(e => e.type === 'hit');
  assert.deepEqual(
    hits.slice(0, 2).map(hit => hit.modifiers.filter(m => m.source === 'lead').map(m => m.value)),
    [[0.1], [0.1, 0.1]],
  );
  assert.equal(
    result.events.filter(e => e.type === 'equipment' && e.key === 'lead-shift' && e.seconds === 15).length,
    1,
  );
  assert.equal(gear()?.charges, 1);
  assert.ok(team.act({ type: 'execute', action: 'lead' }).ok);
  assert.equal(gear()?.charges, 0);
  assert.ok(team.swap(verina.id, 'normal').ok);
  assert.ok(team.expire(wearer.id, 'lead').ok);
  assert.equal(gear()?.stacks['lead-shift'], 1);
  assert.ok(team.expire(wearer.id, 'lead-shift').ok);
  assert.equal(gear()?.stacks['lead-shift'], undefined);
  assert.equal(gear()?.charges, 0);
});

const shiftWeapon: Equipment = {
  weapon: {
    source: 'weapon',
    id: 1,
    version: '1',
    dataVersion: '1',
    rank: 1,
    trigger: ['applyTuneShift'],
    tuneShiftCast: 'basicAttack',
    onTriggerBuffs: [
      { source: 'shift', stat: 'damageBonus', scope: 'team', value: 0.08, maxStacks: 3, seconds: 30, uniqueTeam: true },
    ],
  },
};

test('装备按实际偏移种类和异常独立筛选，同一窗口接受后台偏移并排除手动目标条件', () => {
  const equipment: Equipment = {
    ...shiftWeapon,
    sonata: {
      id: 27,
      source: 'set',
      dataVersion: '1',
      version: '1',
      pieces: 5,
      trigger: ['applyTuneShift', 'applyNegativeStatus'],
      appliedTuneShift: '震谐·偏移',
      appliedStatus: '聚爆效应',
      stat: 'critRate',
      value: 0.2,
      max: 1,
      seconds: 8,
    },
  };
  const wearer: CharacterModel = {
    ...model,
    onCast: a =>
      a.input === 'dodge'
        ? { negativeStatus: { name: '聚爆效应', stacks: 1 } }
        : a.input === 'jump'
          ? { negativeStatus: { name: '电磁效应', stacks: 1 } }
          : {},
    onHit: a => (a.input === 'basicAttack' ? { tuneShift: '集谐·偏移' } : {}),
    delayedAttack: { state: 'paint', tick: () => ({ hits: [], effect: { tuneShift: '震谐·偏移' } }) },
  };
  const team = startTeam(
    [{ character: wearer.id, equipment }, { character: mortefi.id }, { character: verina.id }],
    id => ({ model: id === wearer.id ? wearer : id === mortefi.id ? mortefi : verina }),
  );
  const count = () => team.observe(wearer.id).equipment?.stacks.set;
  assert.ok(team.act({ type: 'targetState', state: '震谐·偏移', active: true }).ok);
  assert.ok(team.act(strain).ok);
  assert.equal(count(), undefined);
  assert.equal(team.observe(wearer.id).buffs[0]?.stacks, 1);
  assert.ok(team.act(rupture).ok);
  assert.equal(count(), 1);
  assert.ok(team.swap(mortefi.id, 'normal').ok);
  const refresh = team.tick(wearer.id, 'paint');
  assert.ok(refresh.ok);
  assert.ok(refresh.events.some(e => e.type === 'equipment' && e.source === 'set' && e.seconds === 8));
  assert.equal(count(), 1);
  assert.equal(team.observe(wearer.id).buffs[0]?.stacks, 1);
  assert.ok(team.expire(wearer.id, 'set').ok);
  assert.equal(count(), undefined);
  assert.ok(team.swap(wearer.id, 'normal').ok);
  assert.ok(team.act({ type: 'input', input: 'jump' }).ok);
  assert.equal(count(), undefined);
});

test('多段同次施放按装备各自首次符合的偏移触发，通用触发不重复', () => {
  const equipment: Equipment = {
    ...shiftWeapon,
    sonata: {
      id: 27,
      source: 'set',
      dataVersion: '1',
      version: '1',
      pieces: 5,
      trigger: ['applyTuneShift'],
      appliedTuneShift: '震谐·偏移',
      stat: 'critRate',
      value: 0.2,
      seconds: 8,
    },
  };
  const wearer: CharacterModel = {
    ...model,
    actions: model.actions.map(a => (a.id === '重击' ? { ...a, castInput: 'basicAttack' } : a)),
    onHit: (_, __, i) => ({ tuneShift: i ? '震谐·偏移' : '集谐·偏移' }),
  };
  const result = startBattle(wearer, { character: wearer.id, equipment }).execute('重击');
  assert.ok(result.ok);
  assert.equal(result.events.filter(e => e.type === 'equipment' && e.source === 'set').length, 1);
  assert.equal(result.events.filter(e => e.type === 'buff' && e.source === 'shift').length, 1);
  const hits = result.events.filter(e => e.type === 'hit');
  assert.ok(!hits[1].modifiers.some(m => m.source === 'set'));
  assert.ok(hits[2].modifiers.some(m => m.source === 'set'));
});

test('偏移装备按施放分类去重，变奏与后台颜料不触发，后续命中享受全队层数', () => {
  const wearer: CharacterModel = {
    ...model,
    actions: model.actions.map(a => (a.id === '重击' ? { ...a, castInput: 'basicAttack' } : a)),
    onHit: () => ({ tuneShift: '震谐·偏移' }),
    delayedAttack: { state: 'paint', tick: () => ({ hits: [], effect: { tuneShift: '集谐·偏移' } }) },
  };
  const team = startTeam(
    [{ character: mortefi.id }, { character: wearer.id, equipment: shiftWeapon }, { character: verina.id }],
    id => ({ model: id === wearer.id ? wearer : id === mortefi.id ? mortefi : verina }),
  );
  assert.ok(team.swap(wearer.id, 'intro').ok);
  const stacks = () => team.observe(wearer.id).buffs.find(b => b.source === 'shift')?.stacks;
  assert.equal(stacks(), undefined);
  for (const count of [1, 2, 3, 3]) {
    const result = team.act({ type: 'execute', action: '重击', hitOffsetsMs: [0, 100, 200, 300, 400] });
    assert.ok(result.ok);
    assert.equal(stacks(), count);
    assert.equal(result.events.filter(e => e.type === 'buff' && e.source === 'shift').length, 1);
    const hits = result.events.filter(e => e.type === 'hit');
    if (count === 1) assert.ok(!hits[0].modifiers.some(m => m.source === 'shift'));
    assert.equal(hits[4].modifiers.find(m => m.source === 'shift')?.value, 0.08 * count);
  }
  assert.ok(team.swap(verina.id, 'normal').ok);
  const attack = team.act(strain);
  assert.ok(attack.ok);
  assert.equal(attack.events.find(e => e.type === 'hit')?.modifiers.find(m => m.source === 'shift')?.value, 0.24);
  assert.ok(team.expire(wearer.id, 'shift').ok);
  assert.ok(team.tick(wearer.id, 'paint').ok);
  assert.ok(team.observe(verina.id).debuffs.includes('集谐·偏移'));
  assert.equal(stacks(), undefined);
});

test('交接按受益者增幅快照并封顶，变奏首击生效，切出清除且普通切换不触发', () => {
  const equipment: Equipment = {
    sonata: {
      id: 1,
      source: 'set',
      pieces: 5,
      version: '1',
      dataVersion: '1',
      transfer: {
        source: 'set',
        stat: 'attackPercent',
        value: 0.15,
        seconds: 15,
        untilSwap: true,
        recipientTuneBoost: { perPoint: 0.003, cap: 0.15 },
      },
    },
  };
  for (const [boost, expected] of [
    [0, 0.27],
    [10, 0.3],
    [30, 0.3],
  ]) {
    const t = startTeam(
      [{ character: model.id, equipment }, { character: mortefi.id, tuneBoost: boost }, { character: verina.id }],
      id => ({ model: id === model.id ? model : id === mortefi.id ? mortefi : verina }),
    );
    assert.ok(t.act(rupture).ok);
    const intro = t.swap(mortefi.id, 'intro');
    assert.ok(intro.ok);
    const bonus = () => t.observe(mortefi.id).received.find(m => m.source === 'set')?.value;
    assert.equal(bonus(), expected);
    assert.equal(intro.events.find(e => e.type === 'hit')?.modifiers.find(m => m.source === 'set')?.value, expected);
    assert.ok(t.expire(model.id, 'boost').ok);
    assert.equal(bonus(), expected);
    assert.ok(t.swap(model.id, 'normal').ok);
    assert.equal(bonus(), undefined);
    assert.ok(t.swap(mortefi.id, 'normal').ok);
    assert.equal(bonus(), undefined);
  }
});

test('偏移覆盖，显式偏谐未满拒绝，任一前台破坏后按后台响应者增幅和属性记账', () => {
  const t = startTeam([{ character: model.id }, { character: mortefi.id }, { character: verina.id }], id => ({
    model: id === model.id ? model : id === mortefi.id ? mortefi : verina,
  }));
  assert.ok(t.act(strain).ok);
  const cast = t.act(rupture);
  assert.ok(cast.ok && cast.events.some(e => e.type === 'debuff' && e.source === '震谐·偏移' && e.seconds === 25));
  assert.ok(!t.observe(model.id).debuffs.includes('集谐·偏移'));
  assert.ok(t.act({ ...full, amount: 60 }).ok);
  assert.ok(t.swap(mortefi.id, 'normal').ok);
  assert.equal(t.act(execute).ok, false);
  assert.equal(t.observe(mortefi.id).tuning?.progress, 60);
  assert.ok(t.act({ ...full, amount: 40 }).ok);
  const result = t.act(execute);
  assert.ok(result.ok);
  assert.ok(result.events.some(e => e.type === 'tuneBreakDamage' && e.source === mortefi.id && e.boost === 40));
  const dealt = settleDamage(mortefi.id, {}, [result.events], setup, 'fusion');
  assert.ok(Math.abs((dealt.totalExpected ?? 0) - (10027 * 16 * 1.4 * 0.8 * 190) / 389) < 1e-6);
  const responses = t.trace.filter(s => s.events.some(e => e.type === 'tuneRuptureDamage'));
  assert.equal(responses.length, 1);
  assert.equal(responses[0].character, model.id);
  assert.ok(t.observe(model.id).states.includes('响应'));
  assert.equal(t.observe(model.id).tuning?.progress, 0);
  const damage = settleDamage(model.id, { 7: { 1: [188075] } }, [responses[0].events], setup, 'glacio');
  assert.ok(Math.abs((damage.totalExpected ?? 0) - (10027 * 18.8075 * 1.5 * 0.9 * 190) / 389) < 1e-6);
  assert.ok(t.act(rupture).ok);
  assert.equal(t.act(full).ok, false);
  assert.equal(t.act(execute).ok, false);
  assert.ok(t.expire(model.id, '震谐·干涉').ok);
  assert.equal(t.act(execute).ok, false);
  assert.ok(t.act(full).ok);
});

test('震谐响应在触发时按后台角色自身链数选倍率，前台链数不影响响应', () => {
  const responder: CharacterModel = {
    ...verina,
    tuning: {
      baseBoost: 10,
      rupture: state =>
        state.active ? undefined : { action: 'response', node: 7, damageId: state.sequence >= 5 ? 2 : 1 },
    },
  };
  for (const sequence of [4, 5, 6]) {
    const t = startTeam(
      [
        { character: model.id, sequence: sequence < 5 ? 6 : 0 },
        { character: responder.id, sequence },
        { character: mortefi.id },
      ],
      id => ({ model: id === model.id ? model : id === responder.id ? responder : mortefi }),
    );
    assert.ok(t.act(rupture).ok && t.act(execute).ok);
    const events = t.trace.filter(s => s.character === responder.id).flatMap(s => s.events);
    const hits = events.filter(e => e.type === 'tuneRuptureDamage');
    assert.deepEqual(
      hits.map(h => h.damageId),
      [sequence >= 5 ? 2 : 1],
    );
    const result = settleDamage(responder.id, { 7: { 1: [15000], 2: [39000] } }, [events], setup, 'glacio');
    assert.equal(result.additional[0].damage?.base, 10027 * (sequence >= 5 ? 3.9 : 1.5));
    assert.ok(t.expire(model.id, '震谐·干涉').ok);
    assert.ok(t.act(rupture).ok && t.swap(responder.id, 'normal').ok);
    const own = t.act(execute);
    assert.ok(own.ok && !own.events.some(e => e.type === 'tuneRuptureDamage'));
  }
});

test('集谐按来源记录授予量，额外两层逐层计入锁定，同目标满层刷新不重获首次奖励', () => {
  const responder: CharacterModel = {
    ...model,
    passives: ['first'],
    tuning: {
      baseBoost: 10,
      strain: s => (s.sequence === 6 ? 0.00144 : 0.0012),
      firstStrainOnBreak: s => (s.passives.has('first') ? (s.sequence >= 3 ? 2 : 1) : 0),
    },
    onTargetEvent: e =>
      e.type === 'hit'
        ? { targetCounters: [{ name: 'mark', amount: 1, max: 25, oncePerTarget: 'initial' }] }
        : undefined,
    onPartyTuneBreak: event => {
      const stacks = event.strainApplications?.reduce((total, entry) => total + entry.amount, 0);
      if (stacks) return { targetCounters: [{ name: 'mark', amount: stacks * 2, max: 25 }] };
    },
  };
  const ally: CharacterModel = {
    ...mortefi,
    tuning: { baseBoost: 10, strain: 0.0012 },
    onHit: () => ({ tuneShift: '集谐·偏移' }),
  };
  const t = startTeam(
    [{ character: ally.id }, { character: responder.id, sequence: 6, passives: ['first'] }, { character: verina.id }],
    id => ({ model: id === ally.id ? ally : id === responder.id ? responder : verina }),
  );
  function convert() {
    assert.ok(t.act(strain).ok);
    const step = t.act(execute);
    assert.ok(step.ok);
    return step.events.find(e => e.type === 'tuneBreak')?.strainApplications;
  }
  const expected = [
    { kind: 'conversion', source: ally.id, amount: 1, before: 0, after: 1 },
    { kind: 'bonus', source: responder.id, amount: 2, before: 1, after: 3 },
  ];
  assert.deepEqual(convert(), expected);
  assert.equal(t.observe(ally.id).targetCounters?.mark, 7);
  assert.ok(t.expire(ally.id, '偏谐恢复').ok);
  assert.deepEqual(convert(), [{ ...expected[0], before: 3, after: 3 }]);
  assert.equal(t.observe(ally.id).targetCounters?.mark, 9);
  assert.ok(t.act({ type: 'defeat', cause: 'erosion' }).ok);
  assert.equal(t.observe(ally.id).targetCounters, undefined);
  assert.deepEqual(convert(), expected);
  assert.ok(t.swap(responder.id, 'normal').ok);
  const hit = t.act(strain);
  assert.ok(hit.ok);
  assert.equal(
    hit.events.find(e => e.type === 'hit')?.modifiers.find(m => m.source === '集谐·干涉')?.value,
    1 + 0.00144 * 3 * 10,
  );
  const solo = startBattle(responder, { character: responder.id, passives: [] });
  const noPassive = solo.run([strain, execute]);
  assert.ok(noPassive.ok);
  assert.equal(noPassive.state.tuning?.strainStacks, 1);
});

test('后台角色在新目标处决时回填干涉，同次事件和队友读取实际层数，超上限的虚拟层只算本人', () => {
  const keeper: CharacterModel = {
    ...model,
    passives: ['save'],
    passiveCooldowns: ['save'],
    resources: { ...model.resources, saved: 4 },
    tuning: {
      baseBoost: 10,
      strain: 0.0012,
      extraStrain: { sequenceMin: 6, stacks: 2 },
      strainTransfer: { resource: 'saved', passive: 'save', seconds: 1 },
    },
    onTargetEvent: (event, s) =>
      event.type === 'defeat' && s.strainStacks
        ? { gains: [{ resource: 'saved', amount: s.strainStacks }] }
        : undefined,
  };
  const ally: CharacterModel = {
    ...mortefi,
    tuning: { baseBoost: 10, strain: 0.0012 },
    onPartyTuneBreak: e => (e.stacks === 2 ? { states: [{ name: 'two' }] } : undefined),
  };
  const t = startTeam(
    [
      { character: ally.id, targetStates: ['集谐·干涉'] },
      { character: keeper.id, sequence: 6, passives: ['save'] },
      { character: verina.id },
    ],
    id => ({ model: id === keeper.id ? keeper : id === ally.id ? ally : verina }),
  );
  assert.ok(t.act({ type: 'defeat' }).ok);
  assert.equal(t.observe(keeper.id).resources.saved.value, 1);
  assert.ok(t.act({ type: 'targetState', state: '集谐·偏移', active: true }).ok);
  const result = t.act(execute);
  assert.ok(result.ok);
  assert.equal(result.events.find(e => e.type === 'tuneBreak')?.stacks, 2);
  assert.ok(t.observe(ally.id).states.includes('two'));
  assert.equal(t.observe(keeper.id).resources.saved.value, 0);
  assert.ok(t.observe(keeper.id).cooldowns.includes('save'));
  const log = t.trace.find(step => step.events.some(e => e.type === 'strainTransfer'));
  assert.deepEqual(result.events.find(e => e.type === 'tuneBreak')?.strainApplications?.[1], {
    kind: 'transfer',
    source: keeper.id,
    before: 1,
    after: 2,
    amount: 1,
  });
  assert.equal(log?.character, keeper.id);
  assert.deepEqual(
    log?.events.find(e => e.type === 'strainTransfer'),
    {
      type: 'strainTransfer',
      source: keeper.id,
      target: 'enemy',
      before: 1,
      after: 2,
      amount: 1,
    },
  );
  for (const [id, layers] of [
    [ally.id, 2],
    [keeper.id, 4],
  ]) {
    if (id === keeper.id) assert.ok(t.swap(id, 'normal').ok);
    const hit = t.act(strain);
    assert.ok(hit.ok);
    const m = hit.events.find(e => e.type === 'hit')?.modifiers.find(m => m.source === '集谐·干涉');
    assert.equal(m?.value, 1 + 0.0012 * layers * 10);
    assert.equal(t.observe(id).tuning?.strainStacks, 2);
  }
  const solo = startBattle(keeper, { character: keeper.id, sequence: 6, resources: { saved: 4 }, passives: ['save'] });
  const first = solo.input('basicAttack');
  assert.ok(first.ok && !first.events.find(e => e.type === 'hit')?.modifiers.some(m => m.source === '集谐·干涉'));
  const over = solo.run([execute]);
  assert.ok(over.ok);
  assert.equal(over.state.resources.saved.value, 0);
  assert.equal(over.state.tuning?.strainStacks, 2);
  assert.equal(over.events[0].find(e => e.type === 'strainTransfer')?.amount, 4);
  assert.deepEqual(over.events[0].find(e => e.type === 'tuneBreak')?.strainApplications?.[1], {
    kind: 'transfer',
    source: keeper.id,
    amount: 4,
    before: 1,
    after: 2,
  });
  assert.ok(solo.assumeDefeat().ok);
  assert.ok(solo.run([strain, execute]).ok);
  assert.equal(solo.observe().resources.saved.value, 2);
  assert.equal(solo.observe().tuning?.strainStacks, 1);
  assert.ok(solo.assumeCooldownReady('save').ok);
  assert.ok(solo.assumeStateExpired('偏谐恢复').ok);
  assert.ok(solo.run([rupture, execute]).ok);
  assert.equal(solo.observe().resources.saved.value, 2);
});

test('集谐每次破坏叠一层，刷新持续时间，最终伤害只作用于响应者且按当击增幅计算', () => {
  const b = startBattle(model, { character: model.id, tuneBoost: 50 });
  for (const count of [1, 2, 2]) {
    const r = b.run([strain, full, execute]);
    assert.ok(r.ok);
    assert.equal(r.state.tuning?.strainStacks, count);
    assert.equal(r.state.tuning?.strainLimit, 2);
    assert.ok(r.events[2].some(e => e.type === 'debuff' && e.source === '集谐·干涉' && e.seconds === 30));
    assert.ok(!r.events[2].some(e => e.type === 'tuneRuptureDamage'));
    const hit = b.input('basicAttack');
    assert.ok(hit.ok);
    const e = hit.events.find(e => e.type === 'hit');
    assert.ok(e?.damageId);
    const damage = settleDamage(model.id, { 1: { [e.damageId]: [10000] } }, [[e]], setup, 'glacio');
    assert.equal(damage.hits[0].damage.independentMultiplier, 1 + count * 0.06);
    assert.ok(b.assumeStateExpired('偏谐恢复').ok);
  }
  assert.ok(b.assumeStateExpired('集谐·干涉').ok);
  assert.equal(b.observe().tuning?.strainStacks, 0);
  assert.ok(b.run([rupture, full, execute]).ok);
  assert.ok(b.run([{ type: 'defeat' }]).ok);
  assert.equal(b.observe().tuning?.recovering, false);
});

test('集谐上限按全队响应者数计算，非响应者不增伤，换偏移后下一次处决才替换干涉', () => {
  const ally = { ...verina, tuning: { baseBoost: 10, strain: 0.0012 } };
  const t = startTeam(
    [{ character: model.id }, { character: mortefi.id, tuneBoost: 50 }, { character: ally.id }],
    id => ({ model: id === model.id ? model : id === mortefi.id ? mortefi : ally }),
  );
  assert.ok(t.act(strain).ok);
  assert.ok(t.act(execute).ok);
  assert.equal(t.observe(mortefi.id).tuning?.strainLimit, 3);
  assert.ok(t.act(rupture).ok);
  assert.equal(t.observe(ally.id).tuning?.strainStacks, 1);
  assert.ok(t.swap(mortefi.id, 'normal').ok);
  const hit = t.act(strain);
  assert.ok(hit.ok);
  assert.ok(!hit.events.find(e => e.type === 'hit')?.modifiers.some(m => m.source === '集谐·干涉'));
  assert.equal(t.act(execute).ok, false);
  assert.ok(t.expire(ally.id, '偏谐恢复').ok);
  assert.ok(t.act(execute).ok);
  assert.equal(t.observe(ally.id).tuning?.strainStacks, 0);
  assert.ok(t.observe(ally.id).debuffs.includes('震谐·干涉'));
});

test('公开轴可直接给出实测进度，旧角色也能结算处决，缺少等级系数不猜算', async () => {
  const tool = combatTool(toolText('zh'));
  const r = await tool.execute({
    character: 1604,
    targetRank: 'elite',
    enemy: { tuneResistance: 0.2 },
    steps: [full, execute],
  });
  assert.ok(r.ok);
  assert.ok(Math.abs((r.damage?.totalExpected ?? 0) - (2149 * 16 * 0.8 * 190) / 389) < 1e-6);
  assert.equal(r.trace[0].type, 'tuneProgress');
  assert.equal(r.trace[1].type, 'tuneBreak');
  const b = startBattle(model, { character: model.id });
  const cast = b.run([rupture, execute]);
  assert.ok(cast.ok);
  assert.deepEqual(
    settleDamage(model.id, {}, cast.events, { ...setup, level: 80 }, 'glacio').unresolved.map(x => x.reason),
    ['missing_tune_break_level', 'missing_rate'],
  );
});
