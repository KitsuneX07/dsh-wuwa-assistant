import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, readLedger, settleCharacterDamage } from '../../../index.ts';
import type { Input } from '../../../engine/model.ts';

const character = 1304;
const input = (input: Input) => ({ type: 'input', input }) as const;
const execute = (action: string) => ({ type: 'execute', action }) as const;
const expire = (state: string) => ({ type: 'stateExpired', state }) as const;
const ready = (group: string) => ({ type: 'cooldownReady', group }) as const;
const basic = input('basicAttack');
const skill = input('resonanceSkill');

test('常态第四段开放神霓飞芒，先检查流光夕影冷却，凌霄连段跨战技和闪避', () => {
  const battle = createBattle({ character, sequence: 0, stamina: 50 });
  const first = battle.run([skill, basic, basic, basic, basic]);
  assert.ok(first.ok);
  assert.equal(first.state.inputs.resonanceSkill, '神霓飞芒');
  assert.deepEqual(first.state.actions.神霓飞芒, { type: 'cooldown', group: '流光夕影' });
  const before = battle.record();
  assert.equal(battle.run([execute('惊龙破空')]).ok, false);
  assert.deepEqual(battle.record(), before);
  const next = battle.run([ready('流光夕影'), skill, basic, input('dodge'), basic, skill, basic, basic]);
  assert.ok(next.ok);
  assert.equal(next.state.stamina, 30);
  assert.equal(next.state.inputs.resonanceSkill, '惊龙破空');
  assert.equal(next.state.inputs.basicAttack, '凌霄·重击');
  assert.ok(!next.state.states.includes('乘岁凌霄'));
  assert.equal(next.state.resources.韶光.value, 1);
  assert.deepEqual(
    next.events.flat().flatMap(event => (event.type === 'cast' ? [event.action] : [])),
    ['神霓飞芒', '凌霄·普攻1', '凌霄·闪避', '凌霄·普攻2', '逐天取月', '凌霄·普攻3', '凌霄·普攻4'],
  );
  assert.ok(next.events[4].every(e => e.type !== 'hit' || e.damageType === 'resonanceSkill'));
  assert.equal(battle.run([basic]).ok, true);
  assert.equal(battle.observe().stamina, 0);
  assert.equal(battle.observe().inputs.basicAttack, '普攻1');
  assert.equal(battle.run([expire('游龙廻光')]).ok, true);
  assert.equal(battle.observe().inputs.resonanceSkill, '流光夕影');
});

test('惊龙在施放时清空韶光，只增强炳星并保留后续命中的新韶光', () => {
  const make = (韶光: number, sequence = 0, cooldowns?: string[]) =>
    createBattle({ character, sequence, states: ['游龙廻光', '空中'], cooldowns, resources: { 韶光 } });
  for (const [stacks, expected] of [
    [0, 3.4792],
    [1, 3.9246],
    [50, 25.7492],
  ]) {
    const battle = make(stacks);
    const result = battle.run([skill]);
    assert.ok(result.ok);
    const damage = settleCharacterDamage(character, result.events);
    assert.deepEqual(
      damage.hits.slice(0, 6).map(hit => hit.input.multiplier),
      Array(6).fill(0.1989),
    );
    assert.ok(Math.abs((damage.hits.at(-1)?.input.multiplier ?? 0) - expected) < 1e-10);
    assert.equal(damage.unresolved.length, 0);
    assert.equal(result.state.resources.韶光.value, 1);
    assert.equal(result.state.resources.韶光.confidence, 'confirmed');
    assert.equal(result.state.resources.resonance.value, 7.65);
    assert.ok(result.state.states.includes('同奏'));
    assert.equal(battle.run([input('swapOut')]).ok, false);
    assert.equal(battle.run([execute('驭时')]).ok, true);
    assert.ok(!battle.observe().states.includes('同奏'));
    assert.ok(battle.observe().states.includes('驭时'));
  }
  const cooldown = make(1, 0, ['同奏']);
  assert.equal(cooldown.run([skill, input('swapOut')]).ok, true);
  const rank6 = make(50, 6).run([skill]);
  assert.ok(
    Math.abs(
      (settleCharacterDamage(character, rank6.events).hits.at(-1)?.input.multiplier ?? 0) - (5.0449 + 22.27 * 1.45),
    ) < 1e-10,
  );
});

test('韶光按实际逐击间隔生效，延奏、封顶、间隔结束可独立检查', () => {
  const battle = createBattle({ character, sequence: 0, resources: { 韶光: 49 } });
  const hit = { ...skill, hitOffsetsMs: [0, 999, 1000, 2999, 3000] };
  const normal = battle.run([hit]);
  assert.ok(normal.ok);
  const ledger = normal.events[0].filter(event => event.type === 'resource' && event.resource === '韶光');
  assert.deepEqual(
    ledger.map(event => [event.offsetMs, 'overflow' in event ? event.overflow : undefined]),
    [
      [0, 0],
      [3000, 1],
    ],
  );
  const fast = createBattle({ character, sequence: 0, states: ['驭时'] }).run([hit]);
  assert.ok(fast.ok);
  assert.deepEqual(
    fast.events[0].filter(e => e.type === 'resource' && e.resource === '韶光').map(e => e.offsetMs),
    [0, 1000, 2999],
  );
  const explicit = createBattle({ character, sequence: 0, states: ['驭时'], cooldowns: ['韶华共济·衍射伤害'] });
  assert.ok(explicit.run([hit]).ok);
  assert.equal(explicit.observe().resources.韶光.value, 0);
  assert.ok(explicit.run([expire('驭时'), ready('韶华共济·衍射伤害'), basic]).ok);
  assert.equal(explicit.observe().resources.韶光.value, 1);
});

test('普通切回推进凌霄下一段，变奏切回保留段数；同奏以显式交接消耗', () => {
  const team = createTeam([{ character, states: ['乘岁凌霄', '空中'] }, { character: 1302 }, { character: 1503 }]);
  assert.ok(team.act(basic).ok);
  assert.ok(team.swap(1302, 'normal').ok);
  assert.ok(team.swap(character, 'normal').ok);
  assert.equal(team.observe(character).inputs.basicAttack, '凌霄·普攻3');
  assert.ok(team.swap(1503, 'normal').ok);
  assert.ok(team.swap(character, 'intro').ok);
  assert.equal(team.observe(character).inputs.basicAttack, '凌霄·普攻3');
  assert.equal(team.observe(character).inputs.resonanceSkill, '逐天取月');
  assert.ok(team.act(basic).ok);
  assert.ok(team.act(basic).ok);
  assert.ok(team.act(skill).ok);
  const before = team.trace;
  assert.deepEqual(team.swap(1503, 'normal'), { ok: false, reason: { type: 'replaced', by: '驭时' } });
  assert.deepEqual(team.trace, before);
  assert.ok(team.swap(1503, 'intro').ok);
  assert.ok(team.observe(character).states.includes('驭时'));
  assert.ok(!team.observe(character).states.includes('同奏'));
  assert.ok(team.observe(character).cooldowns.includes('同奏'));
});

test('实际吟霖和维里奈的协同各记两点，同属性直接伤害共享冷却', () => {
  const team = createTeam([{ character }, { character: 1302, resources: { 审判值: 100 } }, { character: 1503 }]);
  assert.ok(team.act(basic).ok); // 衍射 +1
  assert.ok(team.swap(1302, 'normal').ok); // 导电 +1
  assert.ok(team.act(basic).ok); // 缚罪标记，还没有审判之雷
  assert.equal(team.observe(character).resources.韶光.value, 2);
  assert.ok(team.act(input('heavyAttack')).ok); // 惩罚印记
  assert.ok(team.swap(1503, 'normal').ok); // 衍射冷却中，审判之雷 +2
  assert.equal(team.observe(character).resources.韶光.value, 4);
  assert.ok(team.act(input('liberation')).ok); // 光合标记
  assert.equal(team.observe(character).resources.韶光.value, 4);
  assert.ok(team.swap(character, 'normal').ok); // 光合标记 +2（同属性的 +1 仍在冷却）
  assert.equal(team.observe(character).resources.韶光.value, 6);
  const ledger = () =>
    readLedger(team.trace).filter(entry => entry.character === character && entry.resource === '韶光');
  assert.deepEqual(
    ledger().map(entry => [entry.amount, entry.origin]),
    [
      [1, character],
      [1, 1302],
      [2, 1302],
      [2, 1503],
    ],
  );
  assert.ok(team.swap(1302, 'normal').ok);
  assert.ok(team.expire(1302, '惩罚印记').ok);
  assert.ok(team.expire(1503, '光合标记').ok);
  const initial = team.observe(character).resources.韶光.value;
  assert.ok(team.act(input('dodge')).ok);
  assert.equal(team.observe(character).resources.韶光.value, initial);
  assert.ok(team.ready(character, '韶华共济·导电伤害').ok);
  assert.ok(team.act(basic).ok);
  assert.equal(team.observe(character).resources.韶光.value, initial + 1);
  assert.equal(ledger().at(-1)?.origin, 1302);
});

test('队友逐击时点会在韶光结算前推进后台今汐间隔', () => {
  const run = (略过延奏: boolean) => {
    const team = createTeam([{ character }, { character: 1302 }, { character: 1503 }]);
    assert.ok(team.swap(1302, 略过延奏 ? 'normal' : 'intro').ok);
    assert.ok(team.act({ ...skill, hitOffsetsMs: [1000, 2000, 3000] }).ok);
    return readLedger(team.trace)
      .filter(entry => entry.character === character && entry.resource === '韶光' && entry.origin === 1302)
      .map(entry => entry.after);
  };
  assert.deepEqual(run(true), [1, 2]);
  assert.deepEqual(run(false), [1, 2, 3, 4]);
});

test('驭时开启前启动的韶光间隔保留，显式提早解除可对照炳星差值', () => {
  const compare = (解除旧间隔: boolean) => {
    const battle = createBattle({ character, sequence: 0 });
    const replay = battle.run([
      basic,
      execute('驭时'),
      ...(解除旧间隔 ? [ready('韶华共济·衍射伤害')] : []),
      { ...input('intro'), hitOffsetsMs: [1000] },
      skill,
      basic,
      basic,
      basic,
      basic,
      skill,
    ]);
    assert.ok(replay.ok);
    return settleCharacterDamage(character, replay.events).hits.at(-1)?.input.multiplier;
  };
  assert.equal(compare(false), 3.9246);
  assert.ok(Math.abs((compare(true) ?? 0) - 4.37) < 1e-10);
});

test('二链非战斗一次性起点和四链团队增益有显式边界', () => {
  const state = '绒雪凝屏息·非战斗满4秒';
  assert.throws(() => createBattle({ character, sequence: 1, states: [state] }), /invalid_state/);
  const s2 = createBattle({ character, sequence: 2, states: [state] });
  assert.ok(s2.run([expire(state)]).ok);
  assert.equal(s2.observe().resources.韶光.value, 50);
  assert.equal(s2.run([expire(state)]).ok, false);
  const team = createTeam([{ character, sequence: 4 }, { character: 1302 }, { character: 1503 }]);
  const 吟霖末次 = () => team.trace.filter(step => step.character === 1302).at(-1)?.events;
  assert.ok(team.act(input('liberation')).ok);
  assert.ok(team.swap(1302, 'normal').ok);
  assert.ok(team.act(basic).ok);
  assert.ok(
    吟霖末次()?.some(
      event => event.type === 'hit' && event.modifiers.some(m => m.source === '自甘佑凡尘' && m.value === 0.2),
    ),
  );
  assert.ok(team.expire(character, '自甘佑凡尘').ok);
  assert.ok(team.act(basic).ok);
  assert.ok(!吟霖末次()?.some(event => event.type === 'hit' && event.modifiers.some(m => m.source === '自甘佑凡尘')));
});

test('惊蛰消耗与到期、谪仙叠层时点及五链解放各自结算', () => {
  const run = (endShock: boolean) =>
    createBattle({ character, sequence: 1, states: ['乘岁凌霄', '空中'] }).run([
      basic,
      basic,
      skill,
      basic,
      basic,
      ...(endShock ? [expire('惊蛰')] : []),
      skill,
    ]);
  const stacked = run(false);
  const expired = run(true);
  assert.ok(stacked.ok && expired.ok);
  for (const [result, value] of [
    [stacked, 0.8],
    [expired, undefined],
  ] as const) {
    const hits = result.events.at(-1)?.filter(event => event.type === 'hit') ?? [];
    assert.equal(hits.length, 7);
    assert.ok(hits.every(hit => hit.modifiers.find(m => m.source === '惊蛰')?.value === value));
    assert.equal(result.state.resources.惊蛰.value, 0);
    assert.ok(!result.state.states.includes('惊蛰'));
  }
  const s3 = createBattle({ character, sequence: 3, active: false });
  const first = s3.run([input('intro')]);
  assert.ok(first.ok && first.events[0].every(event => event.type !== 'hit' || event.modifiers.length === 0));
  assert.ok(s3.run([input('swapOut'), input('intro')]).ok);
  assert.equal(s3.observe().buffs.find(b => b.source === '谪仙')?.value, 0.5);
  assert.ok(s3.run([expire('谪仙')]).ok);
  assert.deepEqual(s3.observe().buffs, []);
  const s5 = createBattle({ character, sequence: 5 }).run([input('liberation')]);
  assert.ok(s5.ok);
  const hits = settleCharacterDamage(character, s5.events).hits;
  assert.deepEqual(
    hits.map(hit => hit.input.multiplier),
    [10.9958, 25.6569],
  );
});

test('角后台按目标上的持续伤害推进，遵循衍射普通间隔且不会自我刷新', () => {
  const team = createTeam([{ character }, { character: 1302 }, { character: 1503 }]);
  assert.ok(team.act(execute('角')).ok);
  assert.equal(team.observe(character).resources.韶光.value, 0);
  assert.ok(team.act(skill).ok);
  assert.ok(team.swap(1302, 'normal').ok);
  assert.ok(team.tick(character, '角·持续伤害').ok);
  assert.equal(team.observe(character).resources.韶光.value, 2);
  assert.ok(team.ready(character, '韶华共济·衍射伤害').ok);
  assert.ok(team.tick(character, '角·持续伤害').ok);
  assert.equal(team.observe(character).resources.韶光.value, 3);
  assert.ok(!team.observe(character).cooldowns.includes('韶华共济·衍射协同'));
  for (let i = 0; i < 13; i++) assert.ok(team.tick(character, '角·持续伤害').ok);
  assert.deepEqual(team.observe(character).periodicDamage, []);
  assert.equal(team.tick(character, '角·持续伤害').ok, false);
  const own = team.trace.filter(step => step.character === character);
  const damage = settleCharacterDamage(
    character,
    own.map(step => step.events),
  );
  assert.equal(damage.hits.filter(hit => hit.event.action === '角·持续伤害').length, 15);
  assert.equal(damage.unresolved.length, 0);
});
