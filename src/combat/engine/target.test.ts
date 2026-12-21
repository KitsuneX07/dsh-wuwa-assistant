import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanhua } from '../characters/1_0/散华/index.ts';
import { mortefi } from '../characters/1_0/莫特斐/index.ts';
import { verina } from '../characters/1_0/维里奈/index.ts';
import { 无常凶鹭 } from '../echoes/无常凶鹭/index.ts';
import { startBattle } from './battle.ts';
import { FRAZZLE, type CharacterModel } from './model.ts';
import { settleDamage, type DamageSetup } from './settlement.ts';
import { startTeam } from './team.ts';

const marker: CharacterModel = {
  ...sanhua,
  markOnHit(action, state) {
    if (action.input !== 'resonanceSkill') return;
    return {
      source: 'mark',
      seconds: 6,
      protection: state.sequence === 6 ? { source: 'guard', seconds: 1.2 } : undefined,
      hit: { source: 'reaction', node: 2, damageType: 'basic', attackMultiplier: 1 },
    };
  },
  onHit(action) {
    if (action.input !== 'resonanceSkill') return {};
    return { hits: [{ source: 'assist', node: 2, damageType: 'basic', attackMultiplier: 1, coordinated: true }] };
  },
};

test('施加命中和协同攻击不消费新标记，探索工具跳过，后续多段只追加一次', () => {
  const battle = startBattle(marker, { character: marker.id });
  assert.ok(battle.input('resonanceSkill').ok);
  battle.receiveTool({ passive: 'grant', action: 'tool', seconds: 12, element: 'havoc', damage: 50 });
  assert.ok(battle.execute('tool').ok);
  assert.deepEqual(battle.observe().debuffs, ['mark']);
  const before = battle.observe();
  assert.equal(battle.input('resonanceSkill').ok, false);
  assert.deepEqual(battle.observe(), before);
  const result = battle.input('heavyAttack');
  assert.ok(result.ok);
  const hits = result.events.filter(e => e.type === 'hit');
  assert.equal(hits[1].action, 'reaction');
  assert.equal(hits.filter(e => e.action === 'reaction').length, 1);
  assert.deepEqual(battle.observe().debuffs, []);
});

test('指定直伤与追加攻击保留具名标记，其他直伤仍能消费该标记', () => {
  const attacker: CharacterModel = {
    ...mortefi,
    actions: mortefi.actions.map(a => (a.input === 'swapIn' && a.damageType ? { ...a, preserveMarks: ['mark'] } : a)),
    onHit: a =>
      a.input === 'swapIn'
        ? { hits: [{ source: 'assist', node: 3, damageType: 'echo', attackMultiplier: 1, preserveMarks: ['mark'] }] }
        : {},
  };
  const team = startTeam(
    [{ character: marker.id, sequence: 6 }, { character: attacker.id }, { character: verina.id }],
    id => ({ model: id === marker.id ? marker : id === attacker.id ? attacker : verina }),
  );
  assert.ok(team.act({ type: 'input', input: 'resonanceSkill' }).ok);
  assert.ok(team.swap(attacker.id, 'normal').ok);
  assert.ok(
    team.trace.some(
      step =>
        step.character === attacker.id &&
        step.events.some(e => e.type === 'hit' && e.action === 'assist' && !e.coordinated),
    ),
  );
  assert.deepEqual(team.observe(marker.id).debuffs, ['mark', 'guard']);
  assert.ok(team.act({ type: 'input', input: 'basicAttack' }).ok);
  assert.deepEqual(team.observe(marker.id).debuffs, []);
});

test('标记保护期内仅重新施加触发旧标记，保护与标记可分开到期', () => {
  const battle = startBattle(marker, { character: marker.id, sequence: 6 });
  assert.ok(battle.input('resonanceSkill').ok);
  assert.ok(battle.input('basicAttack').ok);
  assert.deepEqual(battle.observe().debuffs, ['mark', 'guard']);
  assert.ok(battle.assumeCooldownReady('resonanceSkill').ok);
  const refresh = battle.input('resonanceSkill');
  assert.ok(refresh.ok);
  assert.equal(refresh.events.filter(e => e.type === 'hit' && e.action === 'reaction').length, 1);
  assert.deepEqual(battle.observe().debuffs, ['mark', 'guard']);
  assert.ok(battle.assumeStateExpired('guard').ok);
  assert.deepEqual(battle.observe().debuffs, ['mark']);
  const result = battle.input('basicAttack');
  assert.ok(result.ok);
  assert.ok(result.events.some(e => e.type === 'hit' && e.action === 'reaction'));
  assert.deepEqual(battle.observe().debuffs, []);
  assert.ok(battle.assumeCooldownReady('resonanceSkill').ok);
  assert.ok(battle.input('resonanceSkill').ok);
  assert.ok(battle.assumeStateExpired('mark').ok);
  assert.deepEqual(battle.observe().debuffs, []);
});

test('队友切入命中清除共享标记与保护，不代替施加者触发追加伤害', () => {
  const team = startTeam(
    [{ character: marker.id, sequence: 6 }, { character: mortefi.id }, { character: verina.id }],
    id => ({ model: id === marker.id ? marker : id === mortefi.id ? mortefi : verina, element: 'glacio' }),
  );
  assert.ok(team.act({ type: 'input', input: 'resonanceSkill' }).ok);
  assert.deepEqual(team.observe(mortefi.id).debuffs, ['mark', 'guard']);
  assert.ok(team.swap(mortefi.id, 'normal').ok);
  assert.deepEqual(team.observe(marker.id).debuffs, []);
  assert.ok(team.swap(marker.id, 'normal').ok);
  assert.ok(!team.trace.some(step => step.events.some(e => e.type === 'hit' && e.action === 'reaction')));
});

const applier: CharacterModel = {
  ...sanhua,
  onHit(action, _, index) {
    if (index !== 0) return {};
    if (action.input === 'resonanceSkill')
      return {
        frazzle: { stacks: 2, preventDecay: { source: 'shield', seconds: 9 } },
        targetModifiers: [{ source: 'shred', stat: 'spectroResistance', value: -0.1, seconds: 20 }],
      };
    return action.input === 'basicAttack' ? { frazzle: { stacks: 6 } } : {};
  },
};
const tick = { type: 'periodicTick', state: FRAZZLE } as const;
const setup: DamageSetup = {
  attack: 9999,
  level: 90,
  critRate: 1,
  critDamage: 3,
  amplification: 1,
  spectroBonus: 1,
  skillLevels: {},
  enemy: { id: 'enemy', level: 90, spectroResistance: 0.1 },
};

test('光噪逐次按减层前层数结算，忽略普通增益、攻击与双暴，不猜测未知等级', () => {
  const battle = startBattle(applier, { character: applier.id });
  assert.ok(battle.input('basicAttack').ok);
  const result = battle.run(Array(6).fill(tick));
  assert.ok(result.ok);
  const damage = settleDamage(applier.id, {}, result.events, setup, 'spectro');
  assert.deepEqual(
    damage.additional.map(h => Math.round(h.expected)),
    [2519, 2115, 1711, 1307, 902, 498],
  );
  assert.equal(
    damage.totalExpected,
    damage.additional.reduce((sum, h) => sum + h.expected, 0),
  );
  assert.equal(damage.hits.length, 0);
  assert.equal(result.state.frazzle, undefined);
  assert.deepEqual(result.state.debuffs, []);
  const before = battle.record();
  assert.equal(battle.run([tick]).ok, false);
  assert.deepEqual(battle.record(), before);
  const missing = settleDamage(applier.id, {}, result.events, { ...setup, level: 79 }, 'spectro');
  assert.equal(missing.totalExpected, null);
  assert.equal(missing.unresolved[0].reason, 'missing_frazzle_level');
});

test('共享目标按最后施加者记账，保护跨多次结算，最高等级持续到清空，减抗独立到期', () => {
  const other: CharacterModel = {
    ...mortefi,
    onHit: action => (action.input === 'basicAttack' ? { frazzle: { stacks: 1 } } : {}),
  };
  const team = startTeam(
    [{ character: applier.id, level: 90 }, { character: other.id, level: 80 }, { character: verina.id }],
    id => ({ model: id === applier.id ? applier : id === other.id ? other : verina, element: 'spectro' }),
  );
  assert.ok(team.act({ type: 'input', input: 'resonanceSkill' }).ok);
  assert.ok(team.swap(other.id, 'normal').ok);
  for (const id of [applier.id, other.id, verina.id]) {
    assert.deepEqual(team.observe(id).frazzle, { stacks: 2, source: applier.id, preventDecay: true });
    assert.ok(team.observe(id).debuffs.includes('shred'));
  }
  for (let i = 0; i < 2; i++) {
    const result = team.act(tick);
    assert.ok(result.ok);
    assert.equal(team.trace.at(-1)?.character, applier.id);
    assert.equal(team.observe(other.id).frazzle?.stacks, 2);
    const damage = settleDamage(applier.id, {}, [result.events], setup, 'spectro');
    assert.equal(damage.totalExpected, 2000 * (190 / 379));
  }
  assert.ok(team.expire(verina.id, 'shield').ok);
  const hit = team.act({ type: 'input', input: 'basicAttack' });
  assert.ok(hit.ok);
  assert.ok(hit.events.find(e => e.type === 'hit')?.modifiers.some(m => m.source === 'shred'));
  assert.ok(team.expire(other.id, 'shred').ok);
  assert.ok(team.act(tick).ok);
  const next = team.trace.at(-1)?.events.find(e => e.type === 'frazzleDamage');
  assert.equal(next?.source, other.id);
  assert.equal(next?.level, 90);
  assert.deepEqual(next?.modifiers, []);
  assert.equal(team.observe(applier.id).frazzle?.stacks, 2);
  assert.ok(team.expire(applier.id, FRAZZLE).ok);
  assert.ok(team.act({ type: 'input', input: 'basicAttack' }).ok);
  assert.ok(team.act(tick).ok);
  assert.equal(team.trace.at(-1)?.events.find(e => e.type === 'frazzleDamage')?.level, 80);
});

test('延奏的光噪加深按来源叠加、同源刷新，周期和减抗随对应来源解除', () => {
  const model: CharacterModel = {
    ...applier,
    onCast(action) {
      if (action.input === 'dodge') return { removeTargetModifiers: ['field'] };
      if (!action.handover) return {};
      return {
        targetModifiers: [
          { source: 'field', stat: 'spectroResistance', value: -0.1, seconds: 20 },
          { source: 'field', stat: 'frazzleAmplification', value: 1, nextIntervalMultiplier: 1.5, seconds: 20 },
        ],
      };
    },
  };
  const battle = startBattle(model, {
    character: model.id,
    equipment: {
      weapon: {
        id: 2,
        source: 'weapon',
        rank: 1,
        dataVersion: '1',
        version: '1',
        onOutroTargetModifiers: [{ source: 'weapon', stat: 'frazzleAmplification', value: 0.3, seconds: 30 }],
      },
    },
  });
  assert.ok(battle.input('basicAttack').ok);
  assert.ok(battle.input('swapOut').ok);
  assert.deepEqual(battle.observe().debuffs, [FRAZZLE]);
  for (let i = 0; i < 2; i++) {
    assert.ok(battle.input('swapIn').ok);
    assert.ok(battle.execute('凛絜').ok);
  }
  const check = (stacks: number, amplification: number, resistance: number, interval: number) => {
    const result = battle.run([tick]);
    assert.ok(result.ok);
    const event = result.events[0].find(e => e.type === 'frazzleDamage');
    assert.equal(event?.nextIntervalSeconds, interval);
    const report = settleDamage(applier.id, {}, result.events, setup, 'spectro');
    const expected = (208 + 896 * stacks) * (1 + amplification) * (190 / 379) * (1 - resistance);
    assert.ok(Math.abs((report.totalExpected ?? 0) - expected) < 1e-8);
  };
  check(6, 1.3, 0, 4.5);
  const entry = battle.input('swapIn');
  assert.ok(entry.ok);
  const hit = entry.events.find(e => e.type === 'hit');
  assert.deepEqual(
    hit?.modifiers.filter(m => m.source === 'field' || m.source === 'weapon'),
    [{ source: 'field', stat: 'spectroResistance', value: -0.1 }],
  );
  assert.ok(battle.input('dodge').ok);
  check(5, 0.3, 0.1, 3);
  assert.ok(battle.assumeStateExpired('weapon').ok);
  check(4, 0, 0.1, 3);
  assert.ok(battle.execute('凛絜').ok);
  assert.ok(battle.assumeStateExpired('field').ok);
  check(3, 0.3, 0.1, 3);
});

test('光噪施加与满层命中分别触发装备，布尔条件只影响条件声骸，不能凭空结算', () => {
  const echo = { ...无常凶鹭(5), targetMultiplier: { state: FRAZZLE, multiplier: 2 } };
  const create = (targetStates: string[]) =>
    startBattle(applier, {
      character: applier.id,
      targetStates,
      equipment: {
        echo,
        sonata: {
          id: 1,
          source: 'set',
          dataVersion: '1',
          version: '1',
          pieces: 5,
          effects: [
            { key: 'applied', trigger: ['applyFrazzle'], stat: 'critRate', value: 0.2, seconds: 15 },
            { key: 'full', onDamage: true, minFrazzleStacks: 10, stat: 'spectroBonus', value: 0.15, seconds: 15 },
          ],
        },
      },
    });
  for (const active of [false, true]) {
    const battle = create(active ? [FRAZZLE] : []);
    assert.equal(battle.run([tick]).ok, false);
    const result = battle.execute(echo.source);
    assert.ok(result.ok);
    assert.equal(result.events.find(e => e.type === 'echoHit')?.attackMultiplier, echo.multiplier * (active ? 2 : 1));
    assert.equal(battle.observe().equipment?.stacks.full, undefined);
  }
  const battle = create([]);
  const first = battle.input('basicAttack');
  assert.ok(first.ok);
  assert.deepEqual(first.events.find(e => e.type === 'hit')?.modifiers, []);
  assert.equal(battle.observe().equipment?.stacks.applied, 1);
  const second = battle.input('basicAttack');
  assert.ok(second.ok);
  assert.equal(second.events.find(e => e.type === 'hit')?.modifiers[0]?.stat, 'critRate');
  assert.equal(battle.observe().frazzle?.stacks, 10);
  assert.equal(battle.observe().equipment?.stacks.full, undefined);
  const multi = battle.input('basicAttack');
  assert.ok(multi.ok);
  const hits = multi.events.filter(e => e.type === 'hit');
  assert.equal(
    hits[0].modifiers.some(m => m.stat === 'spectroBonus'),
    false,
  );
  assert.equal(
    hits[1].modifiers.some(m => m.stat === 'spectroBonus'),
    true,
  );
  assert.equal(create([]).observe().frazzle, undefined);
});
