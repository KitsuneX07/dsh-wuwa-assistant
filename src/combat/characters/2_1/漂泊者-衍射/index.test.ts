import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, type BattleEvent, type Input } from '../../../index.ts';
import { prepareCombatant } from '../../../builds/combatant.ts';
import { templateCharacter } from '../../../builds/templates.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { 梦魇哀声鸷 } from '../../../echoes/梦魇·哀声鸷/index.ts';
import { 此间永驻之光 } from '../../../sonatas/此间永驻之光/index.ts';
import { 隐世回光 } from '../../../sonatas/隐世回光/index.ts';
import { rates, hitEnergy } from './data.ts';

const character = 1502;
const input = (input: Input) => ({ type: 'input' as const, input });
const execute = (action: string) => ({ type: 'execute' as const, action });
const expire = (state: string) => ({ type: 'stateExpired' as const, state });
const ready = (group: string) => ({ type: 'cooldownReady' as const, group });
const tick = { type: 'periodicTick', state: '光噪效应' } as const;
const basic = input('basicAttack');
const skill = input('resonanceSkill');
const burst = input('liberation');
const hits = (events: readonly BattleEvent[]) => events.filter(e => e.type === 'hit');
const ids = (events: readonly BattleEvent[]) => hits(events).map(e => e.damageId);
const has = (hit: ReturnType<typeof hits>[number], source: string) => hit.modifiers.some(m => m.source === source);
const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

test('光主男女 ID 共享规则，公开工具默认模板与逐击光噪回放', async () => {
  const tool = combatTool(toolText('zh'));
  for (const id of [1501, 1502]) {
    const q = await tool.execute({ character: id });
    const build = q.build;
    assert.equal(build?.source, 'template');
    assert.equal(build.sequence, 0);
    assert.deepEqual(build.passives, ['屏息', '静聆']);
    assert.deepEqual(build.weapon, { id: 21020015, level: 90, breach: 6, rank: 1 });
    assert.deepEqual(
      build.slots?.map(slot => [slot.cost, ...slot.mainStats.map(stat => stat.value)]),
      [
        [4, '44%', '150'],
        [3, '30%', '100'],
        [3, '30%', '100'],
        [1, '18%', '2280'],
        [1, '18%', '2280'],
      ],
    );
    const crit = [
      ['暴击', '8.1%'],
      ['暴击伤害', '16.2%'],
    ];
    assert.deepEqual(
      build.slots?.map(slot => slot.subStats.map(stat => [stat.name, stat.value])),
      [
        crit,
        [...crit, ['共鸣技能伤害加成', '8.6%']],
        [...crit, ['共鸣技能伤害加成', '8.6%']],
        [...crit, ['攻击', '8.6%']],
        [...crit, ['攻击', '8.6%']],
      ],
    );
    assert.ok(build.slots?.every(slot => slot.sonata?.id === 11 && slot.level === 25 && slot.quality === 5));
    assert.equal(build.equipment.echo?.id, 6000092);
    assert.equal(build.setup.attack, 1939);
    assert.equal(build.setup.critRate, 0.698);
    assert.equal(build.setup.critDamage, 2.75);
    assert.equal(build.setup.spectroBonus, 0.82);
    assert.equal(build.setup.typeBonus?.resonanceSkill, 0.172);
    assert.equal(build.panel.stats.共鸣效率, 112.8);
    assert.deepEqual(build.panel.leadBonuses, [{ stat: '衍射伤害加成', value: 12 }]);
    assert.deepEqual(build.panel.excluded, []);
    assert.ok(q.catalog?.some(e => e.action === '重击·余音' && e.confidence === 'estimated' && e.amount === 40));
    const r = await tool.execute({
      character: id,
      resources: { 尘微之声: 100 },
      steps: [
        skill,
        basic,
        tick,
        burst,
        ready('resonanceSkill'),
        skill,
        basic,
        execute('梦魇·哀声鸷'),
        expire('微光'),
        tick,
      ],
    });
    assert.ok(r.ok);
    assert.equal(r.damage?.unresolved.length, 0);
    assert.deepEqual(r.trace[0].damageIds, [1502100201, 1502100201, 1502100205]);
    assert.deepEqual(r.trace[1].damageIds, [1502005001, 1502005002]);
    assert.deepEqual(
      r.damage?.additional.map(x => x.event.type),
      ['frazzleDamage', 'frazzleDamage'],
    );
    assert.ok(r.damage?.additional.every(x => x.event.source === id));
    assert.deepEqual(r.state.frazzle, { stacks: 9, source: id, preventDecay: false });
    near(r.damage?.totalExpected ?? 0, 128211.94769727615);
    assert.equal(r.damage?.hits.find(h => h.event.type === 'echoHit')?.input.multiplier, 5.472);
    assert.ok(
      r.damage?.hits.every(
        h =>
          h.event.type === 'echoHit' ||
          (h.event.type === 'hit' &&
            h.event.node !== undefined &&
            h.event.damageId !== undefined &&
            rates[h.event.node]?.[h.event.damageId] !== undefined &&
            hitEnergy[h.event.damageId] !== undefined),
      ),
    );
  }
});

test('尘微之声门槛、共享技能冷却、切换和回声窗口', () => {
  const b = createBattle({ character, active: false, sequence: 0, passives: [] });
  const r = b.run([input('intro'), skill, input('swapOut'), input('swapIn'), basic]);
  assert.ok(r.ok);
  assert.equal(r.state.resources.尘微之声.value, 0);
  assert.deepEqual(ids(r.events[0]), [1502009003]);
  assert.deepEqual(ids(r.events[4]), [1502005001, 1502005002]);
  assert.equal(r.state.inputs.basicAttack, '普攻第一段');
  const before = b.record();
  assert.equal(b.run([skill]).ok, false);
  assert.deepEqual(b.record(), before);
  assert.ok(b.run([ready('resonanceSkill'), skill]).ok);
  assert.equal(b.observe().frazzle?.stacks, 2);
  assert.equal(b.observe().inputs.basicAttack, '普攻第一段');
  assert.equal(createBattle({ character, resources: { 尘微之声: 49 } }).observe().inputs.resonanceSkill, '浮声千斩');
  assert.equal(
    createBattle({ character, resources: { 尘微之声: 50 } }).observe().inputs.resonanceSkill,
    '浮声千斩·旋音',
  );
});

test('普攻第四段与鸣奏余音、重击和闪避派生、估测及失败动作无副作用', () => {
  const b = createBattle({ character, sequence: 0, passives: ['静聆'] });
  assert.ok(b.run([basic, basic, basic]).ok);
  assert.equal(b.observe().inputs.basicAttack, '重击·鸣奏');
  const r = b.run([input('heavyAttack'), basic]);
  assert.ok(r.ok);
  assert.deepEqual(ids(r.events[0]), [1502006001]);
  assert.deepEqual(ids(r.events[1]), [1502007002]);
  assert.equal(r.state.resources.尘微之声.value, 60);
  assert.equal(r.state.resources.尘微之声.confidence, 'estimated');
  assert.ok(has(hits(r.events[0])[0], '静聆'));
  const fast = createBattle({ character, sequence: 0, passives: [] });
  assert.ok(fast.run([basic, basic, basic, execute('普攻第四段')]).ok);
  assert.equal(fast.observe().inputs.basicAttack, '普攻第一段');
  const delayed = createBattle({ character, sequence: 0, passives: [] });
  assert.ok(delayed.run([basic, basic, basic, expire('鸣奏可用'), basic]).ok);
  const heavy = createBattle({ character, sequence: 0, passives: [], stamina: 25 });
  assert.ok(heavy.run([input('heavyAttack'), basic, basic]).ok);
  assert.equal(heavy.observe().resources.尘微之声.value, 54);
  const dodge = createBattle({ character, sequence: 0, passives: ['静聆'] });
  const d = dodge.run([{ type: 'dodgeSuccess' }, basic, basic]);
  assert.ok(d.ok);
  assert.equal(hits(d.events[1])[0].damageType, 'heavy');
  assert.equal(has(hits(d.events[1])[0], '静聆'), false);
  assert.deepEqual(ids(d.events[2]), [1502007002]);
  const off = createBattle({ character, sequence: 0, passives: [], active: false });
  assert.ok(off.run([input('swapIn'), basic, basic, basic]).ok);
  assert.equal(off.observe().inputs.resonanceSkill, '浮声千斩·旋音');
  const failed = createBattle({ character, sequence: 0, passives: [], stamina: 24 });
  const initial = failed.record();
  assert.equal(failed.run([input('heavyAttack')]).ok, false);
  assert.deepEqual(failed.record(), initial);
  const capped = createBattle({ character, sequence: 0, passives: [], resources: { 尘微之声: 95 } });
  assert.ok(capped.run([input('heavyAttack'), basic, basic]).ok);
  assert.equal(capped.observe().resources.尘微之声.value, 100);
});

test('旋音两段分别施加微光与光噪，解放爆炸附六层，保护及衰减显式结算', () => {
  const b = createBattle({ character, sequence: 0, passives: [], resources: { 尘微之声: 50 }, level: 90 });
  const r = b.run([skill, tick, tick, burst, tick, expire('微光'), tick]);
  assert.ok(r.ok);
  assert.deepEqual(
    r.events[0].filter(e => e.type === 'frazzle').map(e => [e.before, e.after]),
    [
      [0, 1],
      [1, 2],
    ],
  );
  assert.deepEqual(
    r.events[3].filter(e => e.type === 'frazzle').map(e => [e.before, e.after]),
    [[2, 8]],
  );
  assert.deepEqual(
    r.events.flatMap(es => es.filter(e => e.type === 'frazzleDamage').map(e => e.stacks)),
    [2, 2, 8, 8],
  );
  assert.equal(r.state.frazzle?.stacks, 7);
  assert.equal(r.state.frazzle?.preventDecay, false);
  const cleared = b.run(Array(7).fill(tick));
  assert.ok(cleared.ok);
  assert.equal(cleared.state.frazzle, undefined);
  const initial = b.record();
  assert.equal(b.run([tick]).ok, false);
  assert.deepEqual(b.record(), initial);
  const boolean = createBattle({ character, sequence: 0, targetStates: ['光噪效应'] });
  assert.equal(boolean.run([tick]).ok, false);
});

test('共鸣链与固有技能分别生效，六链减抗全队共享，四链治疗触发装备', () => {
  const b = createBattle({
    character,
    sequence: 6,
    passives: ['屏息'],
    resources: { 尘微之声: 50 },
    equipment: { sonata: 隐世回光(5) },
  });
  const r = b.run([skill, basic, burst, { type: 'periodicTick', state: '连音扫弦' }]);
  assert.ok(r.ok);
  const skillHits = hits(r.events[0]);
  assert.ok(has(skillHits[0], '始源纪行'));
  assert.ok(has(skillHits[0], '微物细语'));
  assert.ok(!has(skillHits[0], '长路归鸣'));
  assert.ok(has(skillHits[1], '长路归鸣'));
  assert.ok(hits(r.events[1]).every(h => has(h, '屏息')));
  assert.ok(hits(r.events[2]).every(h => has(h, '回声流转')));
  assert.ok(r.events[3].some(e => e.type === 'healing' && e.source === '连音扫弦'));
  assert.ok(r.state.buffs.some(e => e.source === '隐世回光'));
  const c = templateCharacter(character);
  assert.ok(c);
  const chain3 = prepareCombatant({ ...c, chainUnlocked: 3 }, { enemyLevel: 100, spectroResistance: 0.1 });
  assert.equal(chain3.panel.stats.共鸣效率, 132.8);
  const t = createTeam([
    { character, sequence: 6, resources: { 尘微之声: 50 } },
    { character: 1503 },
    { character: 1604 },
  ]);
  assert.ok(t.act(skill).ok);
  assert.ok(t.swap(1503, 'normal').ok);
  assert.equal(t.observe(1503).frazzle?.stacks, 2);
  const attack = t.act(basic);
  assert.ok(attack.ok && has(hits(attack.events)[0], '长路归鸣'));
  const periodic = t.act(tick);
  assert.ok(periodic.ok);
  assert.equal(periodic.events.find(e => e.type === 'frazzleDamage')?.source, character);
  assert.ok(t.expire(1604, '长路归鸣').ok);
  const next = t.act(basic);
  assert.ok(next.ok && !has(hits(next.events)[0], '长路归鸣'));
  assert.ok(t.expire(1503, '微光').ok);
  assert.ok(t.act(tick).ok);
  assert.equal(t.observe(character).frazzle?.stacks, 1);
  const absent = createBattle({ character, sequence: 0, passives: [], resources: { 尘微之声: 50 } });
  const a = absent.run([skill, basic, burst]);
  assert.ok(a.ok);
  assert.ok(
    a.events.flatMap(hits).every(h => !['始源纪行', '微物细语', '长路归鸣', '屏息', '回声流转'].some(s => has(h, s))),
  );
  assert.equal(absent.run([{ type: 'periodicTick', state: '连音扫弦' }]).ok, false);
});

test('装备按实际件数及目标层数门槛，条件声骸、独立到期和换装', async () => {
  for (let level = 1; level <= 5; level++) {
    const echo = 梦魇哀声鸷(level);
    near(echo.multiplier, [1.52, 1.824, 2.128, 2.432, 2.736][level - 1]);
    for (const active of [false, true]) {
      const b = createBattle({ character, sequence: 0, equipment: { echo }, targetStates: active ? ['光噪效应'] : [] });
      const r = b.run([execute(echo.source)]);
      assert.ok(r.ok);
      assert.equal(r.events[0].find(e => e.type === 'echoHit')?.attackMultiplier, echo.multiplier * (active ? 2 : 1));
    }
  }
  assert.equal(此间永驻之光(4), undefined);
  const b = createBattle({
    character,
    sequence: 0,
    resources: { 尘微之声: 100 },
    equipment: { sonata: 此间永驻之光(5) },
  });
  const r = b.run([skill, burst, ready('resonanceSkill'), skill, basic]);
  assert.ok(r.ok);
  const first = hits(r.events[0]),
    second = hits(r.events[3]),
    echoHits = hits(r.events[4]);
  assert.ok(!has(first[0], '此间永驻之光') && has(first[1], '此间永驻之光'));
  assert.ok(second.every(h => !h.modifiers.some(m => m.stat === 'spectroBonus')));
  assert.ok(echoHits.every(h => h.modifiers.some(m => m.stat === 'spectroBonus')));
  assert.ok(b.run([expire('此间永驻之光·暴击'), expire('微光'), tick]).ok);
  assert.equal(b.observe().equipment?.stacks.此间永驻之光·暴击, undefined);
  assert.equal(b.observe().equipment?.stacks.此间永驻之光·衍射, 1);
  assert.ok(b.run([expire('此间永驻之光·衍射'), basic]).ok);
  assert.equal(b.observe().equipment?.stacks.此间永驻之光·衍射, undefined);
  const build = templateCharacter(character);
  assert.ok(build);
  const changed = {
    ...build,
    echoes: {
      ...build.echoes,
      items: build.echoes.items.map((e, i) => (i === 1 ? { ...e, sonata: { id: 5, name: '浮星祛暗', pieces: 1 } } : e)),
    },
  };
  const p = prepareCombatant(changed, { enemyLevel: 100, spectroResistance: 0.1 });
  assert.equal(p.equipment.sonata, undefined);
  assert.equal(p.panel.stats.衍射伤害加成, 82);
  const changedLead = {
    ...build,
    echoes: {
      ...build.echoes,
      items: build.echoes.items.map((e, i) => ({ ...e, slot: i === 0 ? 1 : i === 1 ? 0 : i })),
    },
  };
  assert.equal(prepareCombatant(changedLead, { enemyLevel: 100, spectroResistance: 0.1 }).equipment.echo, undefined);
  const tool = combatTool(toolText('zh'));
  const comparison = await tool.execute({
    character,
    resources: { 尘微之声: 100 },
    compareEcho: { slot: 2, sonataId: 5 },
    steps: [skill, basic, burst, tick],
  });
  assert.ok(comparison.ok && comparison.damage?.totalExpected !== null);
  assert.ok(comparison.comparison?.total);
  assert.equal(comparison.comparison.steps.find(step => step.step === 4)?.action, '光噪效应');
  assert.equal(comparison.comparison.steps.find(step => step.step === 4)?.expected.delta, 0);
  assert.ok(comparison.comparison.total.delta < 0);
});

test('长按衔接第三段及鸣奏，空中攻击落地，估测依赖及确定封顶', async () => {
  const b = createBattle({ character, sequence: 0, passives: [] });
  const r = b.run([basic, basic, input('heavyAttack'), input('heavyAttack'), basic]);
  assert.ok(r.ok);
  assert.deepEqual(ids(r.events[2]), Array(5).fill(1502003001));
  assert.deepEqual(ids(r.events[3]), [1502006001]);
  const air = createBattle({ character, stamina: 30 });
  assert.ok(air.run([input('jump')]).ok);
  assert.equal(air.run([skill]).ok, false);
  assert.equal(air.run([execute('梦魇·哀声鸷')]).ok, false);
  assert.ok(air.run([basic]).ok);
  assert.equal(air.observe().inputs.basicAttack, '普攻第一段');
  const tool = combatTool(toolText('zh'));
  const failed = await tool.execute({
    character,
    resources: { 尘微之声: 49 },
    steps: [input('heavyAttack'), execute('浮声千斩')],
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.failure?.estimatedResource, '尘微之声');
  assert.equal(failed.state.resources.尘微之声.confidence, 'estimated');
  const capped = await tool.execute({
    character,
    resources: { 尘微之声: 95 },
    steps: [input('heavyAttack'), input('swapOut'), input('intro'), skill, ready('resonanceSkill'), skill],
  });
  assert.ok(capped.ok);
  assert.equal(capped.state.resources.尘微之声.value, 0);
  assert.equal(capped.state.resources.尘微之声.confidence, 'confirmed');
  assert.ok(capped.estimates.some(e => e.action === '重击'));
});
