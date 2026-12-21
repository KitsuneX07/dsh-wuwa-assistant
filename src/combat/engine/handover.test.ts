import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanhua } from '../characters/1_0/散华/index.ts';
import { mortefi } from '../characters/1_0/莫特斐/index.ts';
import { verina } from '../characters/1_0/维里奈/index.ts';
import { changli } from '../characters/1_1/长离/index.ts';
import { 无常凶鹭 } from '../echoes/无常凶鹭/index.ts';
import { startBattle } from './battle.ts';
import type { BattleEvent, CharacterModel } from './model.ts';
import { settleDamage, type DamageSetup } from './settlement.ts';
import { startTeam } from './team.ts';

const setup: DamageSetup = {
  level: 90,
  attack: 1200,
  baseAttack: 800,
  critRate: 0.5,
  critDamage: 2,
  skillLevels: {},
  glacioBonus: 0.4,
  havocBonus: 0.2,
  enemy: { id: 'enemy', level: 90, glacioResistance: 0.1, havocResistance: 0.3 },
};

const source: CharacterModel = {
  ...sanhua,
  passives: ['grant'],
  transfer: [
    { source: 'transfer', stat: 'amplification', damageType: 'basic', value: 0.25, seconds: 14, untilSwap: true },
    { source: 'transfer', stat: 'havocAmplification', value: 0.2, seconds: 14, untilSwap: true },
  ],
  handoverTool: { passive: 'grant', action: 'tool', seconds: 12, element: 'havoc', damage: 50 },
  onCast: action =>
    action.handover ? { buffs: [{ source: 'party', stat: 'critRate', value: 0.1, seconds: 10, scope: 'team' }] } : {},
};

const weapon = { id: 1, version: '1', dataVersion: '1', source: 'weapon', rank: 1 } as const;

test('待用交接只由持有者实际附加异常激活一次，两阶段均可切出或显式到期', () => {
  const giver: CharacterModel = {
    ...sanhua,
    transfer: {
      source: 'waiting',
      stat: 'amplification',
      value: 0.25,
      seconds: 20,
      untilSwap: true,
      onStatusApplied: { source: 'active', seconds: 14 },
    },
  };
  const holder: CharacterModel = {
    ...mortefi,
    actions: mortefi.actions.map(a =>
      a.damageType && a.id === '普攻第一段' ? { ...a, hits: [1204001001, 1204001001] } : a,
    ),
    onHit: a => (a.input === 'basicAttack' ? { negativeStatus: { name: '电磁效应', stacks: 1 } } : {}),
  };
  const other: CharacterModel = {
    ...verina,
    onAllyCast: () => ({ negativeStatus: { name: '虚湮效应', stacks: 1 } }),
  };
  for (const activate of [false, true])
    for (const swap of [false, true]) {
      const team = startTeam(
        [giver, holder, other].map(m => ({ character: m.id })),
        id => ({
          model: id === giver.id ? giver : id === holder.id ? holder : other,
        }),
      );
      const entry = team.swap(holder.id, 'intro');
      assert.ok(entry.ok);
      assert.ok(team.trace.some(s => s.character === other.id && s.events.some(e => e.type === 'statusApplied')));
      const observed = () => team.observe(holder.id).received.map(e => [e.source, e.seconds]);
      assert.deepEqual(observed(), [['waiting', 20]]);
      const amplified = (events: BattleEvent[]) =>
        events.filter(e => e.type === 'hit').map(e => e.modifiers.some(m => m.stat === 'amplification'));
      assert.ok(!amplified(entry.events).includes(true));
      const attack = () => {
        const result = team.act({ type: 'input', input: 'basicAttack' });
        assert.ok(result.ok);
        return result.events;
      };
      if (activate) {
        const events = attack();
        assert.deepEqual(amplified(events), [false, true]);
        assert.equal(events.filter(e => e.type === 'buff' && e.source === 'active').length, 1);
        assert.deepEqual(observed(), [['active', 14]]);
      }
      if (swap) {
        assert.ok(team.swap(giver.id, 'normal').ok);
        assert.ok(team.swap(holder.id, 'normal').ok);
      } else assert.ok(team.expire(holder.id, activate ? 'active' : 'waiting').ok);
      assert.deepEqual(observed(), []);
      assert.ok(!amplified(attack()).includes(true));
      assert.deepEqual(observed(), []);
    }
});

test('普通切出保留替换延奏，交接只转移对应招式和通用装备的效果', () => {
  const owner: CharacterModel = {
    ...sanhua,
    actions: [
      ...sanhua.actions,
      {
        id: 'special',
        input: 'swapOut',
        swap: 'out',
        explicitVariant: true,
        handover: true,
        hits: [],
        consumeState: 'ready',
      },
    ],
    validInitialState: () => true,
    check(id, { states }) {
      if (id !== '凛絜' && id !== 'special') return;
      if (states.has('locked')) return { type: 'pending_state', state: 'locked' };
      const by = states.has('ready') ? 'special' : '凛絜';
      if (id !== by) return { type: 'replaced', by };
    },
    transfer: { source: 'normal', handoverAction: '凛絜', stat: 'amplification', value: 0.5, seconds: 14 },
  };
  const team = startTeam(
    [
      {
        character: owner.id,
        states: ['ready', 'locked'],
        equipment: {
          weapon: { ...weapon, transfer: { source: 'weapon', stat: 'attackPercent', value: 0.1, seconds: 10 } },
        },
      },
      { character: mortefi.id },
      { character: verina.id },
    ],
    id => ({ model: id === owner.id ? owner : id === mortefi.id ? mortefi : verina }),
  );
  assert.deepEqual(team.swap(mortefi.id, 'intro'), { ok: false, reason: { type: 'pending_state', state: 'locked' } });
  assert.equal(team.trace.length, 0);
  assert.ok(team.expire(owner.id, 'locked').ok);
  assert.ok(team.swap(mortefi.id, 'normal').ok);
  assert.ok(team.observe(owner.id).states.includes('ready'));
  assert.ok(team.swap(owner.id, 'normal').ok);
  assert.ok(team.swap(mortefi.id, 'intro').ok);
  assert.ok(!team.observe(owner.id).states.includes('ready'));
  assert.deepEqual(
    team.observe(mortefi.id).received.map(e => e.source),
    ['weapon'],
  );
  assert.ok(team.swap(owner.id, 'normal').ok);
  assert.ok(team.swap(verina.id, 'intro').ok);
  assert.deepEqual(
    team.observe(verina.id).received.map(e => e.source),
    ['normal', 'weapon'],
  );
});

test('延奏受益者在有效期内再次延奏才返还资源，原角色记账，普通切换与到期均失效', () => {
  const owner: CharacterModel = {
    ...sanhua,
    resources: { ...sanhua.resources, second: 1 },
    transfer: {
      source: 'handover',
      stat: 'amplification',
      value: 0.15,
      seconds: 14,
      untilSwap: true,
      onHandoverGains: [
        { resource: '透视', amount: 1 },
        { resource: 'second', amount: 1 },
      ],
    },
  };
  for (const mode of ['intro', 'normal', 'expired'] as const) {
    const team = startTeam(
      [owner, mortefi, verina].map(m => ({ character: m.id })),
      id => ({
        model: id === owner.id ? owner : id === mortefi.id ? mortefi : verina,
      }),
    );
    assert.ok(team.swap(mortefi.id, 'intro').ok);
    if (mode === 'expired') assert.ok(team.expire(mortefi.id, 'handover').ok);
    const start = team.trace.length;
    assert.equal(team.swap(mortefi.id, 'intro').ok, false);
    assert.equal(team.trace.length, start);
    assert.ok(team.swap(verina.id, mode === 'normal' ? 'normal' : 'intro').ok);
    const expected = mode === 'intro' ? 1 : 0;
    assert.equal(team.observe(owner.id).resources.透视.value, expected);
    assert.equal(team.observe(owner.id).resources.second.value, expected);
    const credits = team.trace
      .slice(start)
      .flatMap(step =>
        step.events.flatMap(e =>
          e.type === 'resource' && e.origin === mortefi.id && e.kind === 'gain' ? [[step.character, e.resource]] : [],
        ),
      );
    assert.deepEqual(
      credits,
      expected
        ? [
            [owner.id, '透视'],
            [owner.id, 'second'],
          ]
        : [],
    );
    assert.ok(team.swap(mortefi.id, 'normal').ok);
    assert.ok(team.swap(verina.id, 'intro').ok);
    assert.equal(team.observe(owner.id).resources.透视.value, expected);
  }
});

function party(grant = true, recipient: CharacterModel = mortefi) {
  return startTeam(
    [
      {
        character: source.id,
        passives: grant ? ['grant'] : [],
        equipment: {
          sonata: {
            id: 2,
            source: 'set',
            version: '1',
            dataVersion: '1',
            pieces: 5,
            outro: { element: 'havoc', attackMultiplier: 2 },
          },
        },
      },
      {
        character: recipient.id,
        sequence: 2,
        critRate: 0.4,
        healingStats: { attack: 1200, baseAttack: 800, healingBonus: 0, skillLevels: {} },
        equipment: {
          echo: 无常凶鹭(5),
          weapon: {
            ...weapon,
            effects: [
              { trigger: ['echoCast'], key: 'echoBuff', stat: 'attackPercent', value: 0.1, max: 2, seconds: 12 },
              { trigger: ['intro'], key: 'crit', stat: 'critRate', value: 0.05, seconds: 10 },
            ],
          },
        },
      },
      { character: verina.id },
    ],
    id => {
      if (id === source.id) return { model: source, element: 'glacio' };
      if (id === recipient.id) return { model: recipient, element: 'fusion' };
      return { model: verina, element: 'spectro' };
    },
  );
}

test('延奏交接后的攻击归切出者，失去切换即止和前台限定增益，在变奏首击前命中', () => {
  const giver: CharacterModel = {
    ...source,
    transfer: [
      { source: 'ended', stat: 'amplification', value: 0.1, seconds: 10, untilSwap: true },
      { source: 'kept', stat: 'amplification', value: 0.15, seconds: 10 },
    ],
    onCast: a =>
      a.handover
        ? {
            buffs: [{ source: 'active', stat: 'critRate', value: 0.2, seconds: 10, scope: 'active' }],
          }
        : {},
  };
  const owner: CharacterModel = {
    ...mortefi,
    onHandover: s =>
      s.active
        ? undefined
        : {
            hits: [{ source: 'follow', node: 3, damageType: 'echo', attackMultiplier: 1 }],
          },
  };
  const team = startTeam(
    [giver, owner, verina].map(m => ({ character: m.id })),
    id => ({
      model: id === giver.id ? giver : id === owner.id ? owner : verina,
    }),
  );
  assert.ok(team.swap(owner.id, 'intro').ok);
  const first = team.trace.flatMap(step => step.events).find(e => e.type === 'hit' && e.source === owner.id);
  assert.ok(first?.type === 'hit');
  assert.deepEqual(
    first.modifiers.map(m => m.source),
    ['active', 'ended', 'kept'],
  );
  const start = team.trace.length;
  assert.equal(team.swap(owner.id, 'intro').ok, false);
  assert.equal(team.trace.length, start);
  assert.ok(team.swap(verina.id, 'intro').ok);
  const hits = team.trace.slice(start).flatMap(step => step.events.filter(e => e.type === 'hit'));
  assert.equal(hits[0].source, owner.id);
  assert.equal(hits[0].action, 'follow');
  assert.deepEqual(
    hits[0].modifiers.map(m => m.source),
    ['kept'],
  );
  assert.equal(hits[1].source, verina.id);
  assert.ok(hits[1].modifiers.some(m => m.source === 'active'));
  assert.equal(hits.filter(h => h.action === 'follow').length, 1);

  const solo = startBattle(owner, { character: owner.id });
  const outro = owner.actions.find(a => a.handover);
  assert.ok(outro);
  const result = solo.execute(outro.id);
  assert.ok(result.ok);
  const swap = result.events.findIndex(e => e.type === 'swap' && !e.active);
  assert.ok(swap >= 0 && result.events.findIndex(e => e.type === 'hit' && e.action === 'follow') > swap);
  const plain = startBattle(owner, { character: owner.id }).input('swapOut');
  assert.ok(plain.ok && !plain.events.some(e => e.type === 'hit'));
});

test('交接加深按伤害类型和实际元素分别筛选，湮灭普攻同时享受两项', () => {
  const team = party();
  assert.ok(team.swap(mortefi.id, 'intro').ok);
  for (const input of ['basicAttack', 'heavyAttack'] as const) {
    const result = team.act({ type: 'input', input });
    assert.ok(result.ok);
    const hit = result.events.find(e => e.type === 'hit');
    assert.ok(hit && hit.damageId !== undefined);
    const rates = { [hit.node]: { [hit.damageId]: [10000] } };
    const panel = { ...setup, skillLevels: { [hit.node]: 1 } };
    for (const element of ['havoc', 'glacio'] as const) {
      const actual: number = settleDamage(mortefi.id, rates, [[hit]], panel, element).hits[0].input.amplification ?? 0;
      const expected = (input === 'basicAttack' ? 0.25 : 0) + (element === 'havoc' ? 0.2 : 0);
      assert.equal(actual, expected);
    }
  }
  const echo = team.act({ type: 'execute', action: '无常凶鹭' });
  assert.ok(echo.ok);
  const [hit] = settleDamage(mortefi.id, {}, [echo.events], setup, 'glacio').hits;
  assert.equal(hit.input.amplification, 0.2);
});

test('固定倍率延奏保留伤害 ID 和声骸分类，无需虚构技能等级', () => {
  const hit = {
    type: 'hit',
    source: source.id,
    target: 'enemy',
    action: 'outro',
    node: 8,
    damageType: 'echo',
    damageId: 100,
    modifiers: [{ source: 'set', stat: 'echoBonus', value: 0.16 }],
  } satisfies BattleEvent;
  const rates = { 8: { 100: [10000, 10000], 101: [50000, 50000], 102: [10000, 12000] }, 1: { 100: [10000, 10000] } };
  const fixed = settleDamage(source.id, rates, [[hit, { ...hit, damageId: 101 }]], setup, 'glacio');
  assert.deepEqual(fixed.unresolved, []);
  assert.deepEqual(
    fixed.hits.map(h => [h.event.damageId, h.input.multiplier, h.skillLevel]),
    [
      [100, 1, undefined],
      [101, 5, undefined],
    ],
  );
  assert.equal(fixed.hits[0].input.bonus, 0.4 + 0.16);
  const variable = { ...hit, damageId: 102 };
  const missing = settleDamage(
    source.id,
    rates,
    [[variable, { ...hit, rateBonusByLevel: [0, 0.5] }, { ...hit, node: 1 }]],
    setup,
    'glacio',
  );
  assert.deepEqual(
    missing.unresolved.map(e => e.reason),
    Array(3).fill('missing_skill_level'),
  );
  const leveled = settleDamage(source.id, rates, [[variable]], { ...setup, skillLevels: { 8: 2 } }, 'glacio');
  assert.equal(leveled.hits[0].input.multiplier, 1.2);
});

test('套装延奏伤害按装备属性和抗性结算，普通切出不追加', () => {
  const team = party();
  assert.ok(team.swap(mortefi.id, 'intro').ok);
  const hits = team.trace.flatMap(step => step.events).filter(e => e.type === 'outroHit');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].action, 'set');
  const [hit] = settleDamage(source.id, {}, [hits], setup, 'glacio').hits;
  assert.equal(hit.input.multiplier, 2);
  assert.equal(hit.input.resistance, 0.3);
  assert.equal(hit.input.bonus, 0.2);
  const plain = party();
  assert.ok(plain.swap(mortefi.id, 'normal').ok);
  assert.equal(
    plain.trace.flatMap(step => step.events).some(e => e.type === 'outroHit'),
    false,
  );
  assert.equal(plain.observe(mortefi.id).actions.tool, undefined);
});

test('交接的探索工具仅可使用一次，共享声骸施放触发，不消耗首位充能或套用伤害乘区', () => {
  const team = party();
  assert.ok(team.swap(mortefi.id, 'intro').ok);
  assert.equal(team.observe(mortefi.id).actions.tool, null);
  const before = team.observe(mortefi.id);
  assert.equal(team.act({ type: 'execute', action: 'tool', holdHits: 1 }).ok, false);
  assert.deepEqual(team.observe(mortefi.id), before);
  const result = team.act({ type: 'execute', action: 'tool' });
  assert.ok(result.ok);
  assert.equal(team.observe(mortefi.id).equipment?.charges, 1);
  assert.equal(team.observe(mortefi.id).equipment?.stacks.echoBuff, 1);
  assert.equal(
    result.events.some(e => e.type === 'echoHit'),
    false,
  );
  assert.ok(result.events.some(e => e.type === 'resource' && e.source === 'fixed:虚伪的赞美诗'));
  const damage = settleDamage(mortefi.id, {}, [result.events], setup, 'fusion');
  assert.equal(damage.totalExpected, 50);
  assert.equal(damage.hits.length, 0);
  assert.equal(damage.additional[0].event.type, 'toolDamage');
  assert.equal(settleDamage(source.id, {}, [result.events], setup, 'glacio').totalExpected, null);
  assert.equal(team.act({ type: 'execute', action: 'tool' }).ok, false);
  const echo = team.act({ type: 'execute', action: '无常凶鹭' });
  assert.ok(echo.ok);
  assert.equal(team.observe(mortefi.id).equipment?.stacks.echoBuff, 2);
  assert.equal(
    echo.events.some(e => e.type === 'resource' && e.source === 'fixed:虚伪的赞美诗'),
    false,
  );
});

test('角色招式与装备声骸共用施放触发，原招式冷却和声骸次数各自独立', () => {
  const team = party(false, {
    ...mortefi,
    actions: mortefi.actions.map(action =>
      action.input === 'resonanceSkill' ? { ...action, echoCast: true } : action,
    ),
    onEchoCast: () => ({
      buffs: [{ source: 'passive', stat: 'damageBonus', value: 0.1, maxStacks: 2, seconds: 10, scope: 'self' }],
    }),
  });
  assert.ok(team.swap(mortefi.id, 'normal').ok);
  const skill = team.act({ type: 'input', input: 'resonanceSkill' });
  assert.ok(skill.ok);
  assert.ok(skill.events.some(e => e.type === 'cast' && e.echoCast));
  assert.ok(!skill.events.some(e => e.type === 'echoHit'));
  assert.ok(skill.events.find(e => e.type === 'hit')?.modifiers.some(m => m.source === 'passive' && m.value === 0.1));
  const before = team.observe(mortefi.id);
  assert.equal(before.equipment?.charges, 1);
  assert.equal(before.equipment?.stacks.echoBuff, 1);
  assert.equal(team.act({ type: 'input', input: 'resonanceSkill' }).ok, false);
  assert.deepEqual(team.observe(mortefi.id), before);
  const echo = team.act({ type: 'execute', action: '无常凶鹭' });
  assert.ok(echo.ok);
  assert.ok(
    echo.events.find(e => e.type === 'echoHit')?.modifiers.some(m => m.source === 'passive' && m.value === 0.2),
  );
  assert.equal(team.observe(mortefi.id).equipment?.charges, 0);
  assert.equal(team.observe(mortefi.id).equipment?.stacks.echoBuff, 2);
});

test('本人施放按名字和来源各通知一次，纯声骸伤害、拒绝动作和多段命中不额外通知', () => {
  const team = party(true, {
    ...mortefi,
    actions: mortefi.actions.map(action => {
      if (action.input === 'resonanceSkill') return { ...action, echoCast: true };
      if (action.input === 'basicAttack' && action.damageType) return { ...action, damageType: 'echo' };
      return action;
    }),
    onEchoCast: (_, { action, echoCast }) => ({ states: [{ name: `cast:${echoCast}:${action}` }] }),
  });
  assert.ok(team.swap(mortefi.id, 'intro').ok);
  const basic = team.act({ type: 'input', input: 'basicAttack' });
  assert.ok(basic.ok && basic.events.some(e => e.type === 'hit' && e.damageType === 'echo'));
  const skill = team.observe(mortefi.id).inputs.resonanceSkill;
  assert.ok(team.act({ type: 'input', input: 'resonanceSkill' }).ok);
  assert.ok(team.act({ type: 'execute', action: 'tool' }).ok);
  assert.equal(team.act({ type: 'execute', action: 'tool' }).ok, false);
  assert.ok(team.act({ type: 'execute', action: '无常凶鹭', holdHits: 3 }).ok);
  assert.deepEqual(
    team.trace.flatMap(step =>
      step.events.flatMap(e => (e.type === 'state' && e.state.startsWith('cast:') ? [e.state] : [])),
    ),
    [`cast:character:${skill}`, 'cast:tool:tool', 'cast:equipment:无常凶鹭'],
  );
});

test('未解锁、到期、提前切出均不可使用交接工具', () => {
  for (const mode of ['locked', 'expired', 'exit']) {
    const team = party(mode !== 'locked');
    assert.ok(team.swap(mortefi.id, 'intro').ok);
    if (mode === 'expired') assert.ok(team.expire(mortefi.id, 'tool').ok);
    if (mode === 'exit') {
      assert.ok(team.swap(verina.id, 'normal').ok);
      assert.ok(team.swap(mortefi.id, 'normal').ok);
    }
    assert.equal(team.observe(mortefi.id).states.includes('tool'), false);
    assert.equal(team.act({ type: 'execute', action: 'tool' }).ok, false);
  }
});

test('暴击读取含静态、装备、角色和队友增益，固定攻击快照同时影响治疗与伤害', () => {
  const team = party(false, {
    ...mortefi,
    onCast(action, state) {
      if (action.input === 'intro')
        return { buffs: [{ source: 'self', stat: 'critRate', value: 0.05, seconds: 10, scope: 'self' }] };
      if (action.input !== 'basicAttack') return {};
      return {
        buffs: [
          {
            source: 'snapshot',
            stat: 'attackFlat',
            value: Math.round(state.critRate * 100),
            seconds: 15,
            scope: 'team',
          },
        ],
        heals: [{ source: 'heal', target: 'active', ratio: 1 }],
      };
    },
  });
  assert.ok(team.swap(mortefi.id, 'intro').ok);
  const result = team.act({ type: 'input', input: 'basicAttack' });
  assert.ok(result.ok);
  assert.equal(result.events.find(e => e.type === 'healing')?.amount, 1260);
  assert.ok(team.expire(source.id, 'party').ok);
  assert.ok(team.swap(source.id, 'intro').ok);
  const hit = team.trace.flatMap(s => s.events).find(e => e.type === 'hit' && e.source === source.id);
  assert.ok(hit?.type === 'hit' && hit.damageId !== undefined);
  const damage = settleDamage(
    source.id,
    { [hit.node]: { [hit.damageId]: [10000] } },
    [[hit]],
    { ...setup, skillLevels: { [hit.node]: 1 } },
    'glacio',
  );
  assert.equal(damage.hits[0].input.attribute, 1260);
});

const fieldEcho = {
  ...无常凶鹭(5),
  source: 'fieldEcho',
  hold: undefined,
  transfer: undefined,
  firstHitResonance: undefined,
  seconds: undefined,
  element: 'fusion',
  energy: 51,
  multiplier: 0.3681,
  castPeriodic: { state: 'field', count: 2, interval: 1, seconds: 1 },
} as const;

const reactiveEcho = {
  ...fieldEcho,
  castPeriodic: undefined,
  element: 'havoc',
  additionalHits: [fieldEcho],
  activeDamageHit: {
    state: 'core',
    seconds: 15,
    count: 3,
    interval: 0.5,
    multiplier: 0.2457,
    targetMultiplier: { state: '虚湮效应', multiplier: 2 },
  },
} as const;

test('前台伤害触发后台声骸，额度和间隔跨切人，按命中时条件结算且不递归', () => {
  const team = startTeam(
    [{ character: sanhua.id, equipment: { echo: reactiveEcho } }, { character: mortefi.id }, { character: verina.id }],
    id => ({ model: id === sanhua.id ? sanhua : id === mortefi.id ? mortefi : verina }),
  );
  const cast = team.act({ type: 'execute', action: reactiveEcho.source });
  assert.ok(cast.ok);
  assert.equal(cast.events.filter(e => e.type === 'echoHit').length, 2);
  assert.equal(team.observe(sanhua.id).activeDamageHit?.remaining, 3);
  assert.ok(team.act({ type: 'input', input: 'basicAttack' }).ok);
  assert.equal(team.observe(sanhua.id).activeDamageHit?.remaining, 2);
  assert.ok(team.swap(mortefi.id, 'normal').ok);
  assert.ok(team.act({ type: 'input', input: 'basicAttack', hitOffsetsMs: [499] }).ok);
  assert.equal(team.observe(sanhua.id).activeDamageHit?.remaining, 2);
  assert.ok(team.act({ type: 'targetState', state: '虚湮效应', active: true }).ok);
  assert.ok(team.act({ type: 'input', input: 'resonanceSkill', hitOffsetsMs: [1] }).ok);
  assert.equal(team.observe(sanhua.id).activeDamageHit?.remaining, 1);
  assert.ok(team.ready(sanhua.id, 'core').ok);
  assert.ok(team.act({ type: 'targetState', state: '虚湮效应', active: false }).ok);
  assert.ok(team.act({ type: 'input', input: 'basicAttack' }).ok);
  assert.equal(team.observe(sanhua.id).activeDamageHit, undefined);
  assert.ok(!team.observe(sanhua.id).states.includes('core'));
  assert.equal(team.observe(sanhua.id).equipment?.charges, 0);
  assert.equal(team.ready(sanhua.id, 'core').ok, false);
  const hits = team.trace
    .flatMap(step => step.events)
    .filter(e => e.type === 'echoHit')
    .filter(e => e.action === 'core');
  assert.deepEqual(
    hits.map(e => e.attackMultiplier),
    [0.2457, 0.4914, 0.2457],
  );
  assert.ok(
    hits.every(
      e =>
        e.source === sanhua.id && e.element === 'havoc' && e.damageId === undefined && e.rateSource === 'description',
    ),
  );
  assert.equal(settleDamage(sanhua.id, {}, [hits], setup, 'glacio').hits.length, 3);
});

test('前台触发声骸到期清掉间隔，不能手动补跳，重放重置且开场攻击不触发旧效果', () => {
  const b = startBattle(sanhua, { character: sanhua.id, equipment: { echo: reactiveEcho } });
  assert.ok(b.execute(reactiveEcho.source).ok);
  assert.ok(b.input('basicAttack').ok);
  assert.equal(b.run([{ type: 'periodicTick', state: 'core' }]).ok, false);
  assert.ok(b.assumeCooldownReady(reactiveEcho.source).ok);
  const recast = b.execute(reactiveEcho.source);
  assert.ok(recast.ok && !recast.events.some(e => e.type === 'echoHit' && e.action === 'core'));
  assert.equal(b.observe().activeDamageHit?.remaining, 3);
  assert.ok(b.input('basicAttack').ok);
  assert.ok(b.assumeStateExpired('core').ok);
  assert.equal(b.observe().activeDamageHit, undefined);
  assert.ok(!b.observe().cooldowns.includes('core'));
  const next = b.input('basicAttack');
  assert.ok(next.ok && !next.events.some(e => e.type === 'echoHit'));
});

function skillParty(sequence = 2, duplicateField = false) {
  const owner: CharacterModel = {
    ...sanhua,
    transfer: undefined,
    coordinatedOutro: {
      sequenceMin: 2,
      trigger: 'skillHit',
      hitDamageType: 'basic',
      coordinated: false,
      source: 'burst',
      seconds: 20,
      cooldown: 1,
      count: 2,
      node: 8,
      multiplier: () => 4.4,
    },
    onDamage: type =>
      type === 'basic'
        ? { buffs: [{ source: 'after', scope: 'self', stat: 'basicBonus', value: 0.15, seconds: 10 }] }
        : {},
  };
  const recipient: CharacterModel = {
    ...changli,
    onCast(action, state) {
      const effect = changli.onCast?.(action, state) ?? {};
      return action.input === 'intro'
        ? {
            ...effect,
            buffs: [
              ...(effect.buffs ?? []),
              { source: 'regen', scope: 'team', stat: 'energyRegen', value: 0.1, seconds: 10 },
            ],
          }
        : effect;
    },
  };
  return startTeam(
    [
      {
        character: owner.id,
        sequence,
        energyRegen: 2.4,
        equipment: {
          echo: fieldEcho,
          sonata: {
            id: 2,
            version: '1',
            dataVersion: '1',
            source: 'set',
            pieces: 5,
            effects: [
              { passive: true, stat: 'basicBonus', value: 0.2 },
              { passive: true, energyRegenAtLeast: 2.5, stat: 'damageBonus', value: 0.3 },
            ],
          },
        },
      },
      { character: recipient.id, ...(duplicateField && { equipment: { echo: fieldEcho } }) },
      { character: verina.id },
    ],
    id => ({
      model: id === owner.id ? owner : id === recipient.id ? recipient : verina,
      element: id === verina.id ? 'spectro' : 'fusion',
    }),
  );
}
function bursts(team: ReturnType<typeof skillParty>) {
  return team.trace
    .flatMap(step => step.events)
    .filter(e => e.type === 'hit')
    .filter(e => e.action === 'burst');
}
const skill = { type: 'input', input: 'resonanceSkill' } as const;
test('延奏追加按接收者的技能命中触发，切出保留，伤害与实时效率门槛归属施放者', () => {
  const team = skillParty();
  assert.ok(team.swap(changli.id, 'intro').ok);
  const attack = team.act({ type: 'input', input: 'basicAttack' });
  assert.ok(attack.ok && attack.events.some(e => e.type === 'hit' && e.damageType === 'resonanceSkill'));
  assert.equal(bursts(team).length, 0);
  assert.ok(team.act(skill).ok);
  assert.equal(bursts(team).length, 1);
  const [first] = bursts(team);
  assert.equal(first.source, sanhua.id);
  assert.equal(first.damageType, 'basic');
  assert.equal(first.attackMultiplier, 4.4);
  assert.equal(first.coordinated, undefined);
  assert.deepEqual(
    first.modifiers.filter(m => m.source === 'set').map(m => m.value),
    [0.2, 0.3],
  );
  assert.ok(!first.modifiers.some(m => m.source === 'after'));
  assert.ok(team.ready(sanhua.id, 'burst').ok);
  assert.ok(team.expire(changli.id, 'regen').ok);
  assert.ok(team.swap(verina.id, 'normal').ok);
  assert.ok(team.act(skill).ok);
  assert.equal(team.observe(changli.id).coordinatedOutro?.remaining, 1);
  assert.ok(team.swap(changli.id, 'normal').ok);
  assert.ok(team.act(skill).ok);
  const hits = bursts(team);
  assert.equal(hits.length, 2);
  assert.ok(hits[1].modifiers.some(m => m.source === 'after'));
  assert.deepEqual(
    hits[1].modifiers.filter(m => m.source === 'set').map(m => m.value),
    [0.2],
  );
  assert.equal(team.observe(changli.id).coordinatedOutro, undefined);
});

test('命中触发遵守链数、显式到期与同次多段的毫秒间隔', () => {
  for (const sequence of [1, 2, 3]) {
    const team = skillParty(sequence);
    assert.ok(team.swap(changli.id, 'intro').ok);
    if (sequence === 3) assert.ok(team.expire(changli.id, 'burst').ok);
    assert.ok(team.act({ ...skill, hitOffsetsMs: [0, 100, 999, 1000] }).ok);
    assert.deepEqual(
      bursts(team).map(e => e.offsetMs),
      sequence === 2 ? [0, 1000] : [],
    );
    assert.equal(team.observe(changli.id).coordinatedOutro, undefined);
  }
});

test('声骸领域只在显式跳数命中，后台仍按原装备者回能，最后一跳清除', () => {
  const team = skillParty();
  const cast = team.act({ type: 'execute', action: fieldEcho.source });
  assert.ok(cast.ok && !cast.events.some(e => e.type === 'echoHit'));
  assert.ok(cast.events.some(e => e.type === 'state' && e.state === 'field' && e.seconds === 1));
  assert.equal(team.observe(sanhua.id).equipment?.charges, 0);
  assert.ok(team.swap(changli.id, 'normal').ok);
  const tick = { type: 'periodicTick', state: 'field' } as const;
  const result = team.act(tick);
  assert.ok(result.ok);
  const hit = result.events.find(e => e.type === 'echoHit');
  assert.equal(hit?.source, sanhua.id);
  assert.equal(hit?.element, 'fusion');
  assert.equal(hit?.attackMultiplier, 0.3681);
  assert.ok(
    result.events.some(e => e.type === 'resource' && e.origin === sanhua.id && e.base === 0.51 && e.efficiency === 2.4),
  );
  assert.deepEqual(team.observe(sanhua.id).periodicDamage, [{ state: 'field', remaining: 1, interval: 1 }]);
  assert.ok(team.tick(sanhua.id, 'field').ok);
  assert.equal(team.act(tick).ok, false);
  assert.equal(team.observe(sanhua.id).states.includes('field'), false);
  assert.equal(team.active, changli.id);
});

test('声骸立即首击与独立延迟命中分别回能，换人后读取实时加成且只花一次充能', () => {
  const echo = {
    ...fieldEcho,
    damageId: 28002801,
    energy: 114,
    multiplier: 0.8208,
    castPeriodic: { state: 'tail', count: 1, tickHit: { damageId: 28002802, energy: 266, multiplier: 1.9152 } },
  };
  const ally: CharacterModel = {
    ...changli,
    onCast: a =>
      a.input === 'swapIn'
        ? { buffs: [{ source: 'late', scope: 'team', stat: 'fusionBonus', value: 0.2, seconds: 10 }] }
        : {},
  };
  const team = startTeam(
    [{ character: sanhua.id, equipment: { echo } }, { character: ally.id }, { character: verina.id }],
    id => ({ model: id === sanhua.id ? sanhua : id === ally.id ? ally : verina }),
  );
  const first = team.act({ type: 'execute', action: echo.source });
  assert.ok(first.ok);
  const opening = first.events.filter(e => e.type === 'echoHit');
  assert.deepEqual(
    opening.map(e => [e.damageId, e.attackMultiplier]),
    [[28002801, 0.8208]],
  );
  assert.ok(!opening[0].modifiers.some(m => m.source === 'late'));
  assert.ok(first.events.some(e => e.type === 'resource' && e.base === 1.14));
  assert.equal(team.observe(sanhua.id).equipment?.charges, 0);
  assert.ok(team.swap(ally.id, 'normal').ok);
  const last = team.act({ type: 'periodicTick', state: 'tail' });
  assert.ok(last.ok && !last.events.some(e => e.type === 'cast'));
  const tail = last.events.filter(e => e.type === 'echoHit');
  assert.deepEqual(
    tail.map(e => [e.source, e.damageId, e.attackMultiplier]),
    [[sanhua.id, 28002802, 1.9152]],
  );
  assert.ok(tail[0].modifiers.some(m => m.source === 'late'));
  assert.ok(last.events.some(e => e.type === 'resource' && e.origin === sanhua.id && e.base === 2.66));
  assert.equal(team.observe(sanhua.id).equipment?.charges, 0);
  assert.equal(team.tick(sanhua.id, 'tail').ok, false);
});

test('重名领域显式指定归属，提前到期不补发剩余命中', () => {
  const team = skillParty(2, true);
  const cast = { type: 'execute', action: fieldEcho.source } as const;
  assert.ok(team.act(cast).ok);
  assert.ok(team.swap(changli.id, 'normal').ok);
  assert.ok(team.act(cast).ok);
  assert.equal(team.act({ type: 'periodicTick', state: 'field' }).ok, false);
  assert.ok(team.tick(changli.id, 'field').ok);
  assert.ok(team.expire(changli.id, 'field').ok);
  assert.ok(team.act({ type: 'stateExpired', state: 'field' }).ok);
  assert.equal(team.trace.flatMap(s => s.events).filter(e => e.type === 'echoHit').length, 1);
  assert.equal(team.tick(sanhua.id, 'field').ok, false);
});
