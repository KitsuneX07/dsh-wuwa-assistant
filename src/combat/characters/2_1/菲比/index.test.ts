import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, settleCharacterDamage, type BattleEvent, type Input } from '../../../index.ts';
import { prepareCombatant } from '../../../builds/combatant.ts';
import { templateCharacter } from '../../../builds/templates.ts';
import { 和光回唱 } from '../../../weapons/音感仪/和光回唱/index.ts';
import { 此间永驻之光 } from '../../../sonatas/此间永驻之光/index.ts';
import { 梦魇哀声鸷 } from '../../../echoes/梦魇·哀声鸷/index.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { rates, hitEnergy } from './data.ts';

const character = 1506;
const input = (input: Input) => ({ type: 'input' as const, input });
const execute = (action: string) => ({ type: 'execute' as const, action });
const expired = (state: string) => ({ type: 'stateExpired' as const, state });
const ready = (group: string, count?: number) => ({
  type: 'cooldownReady' as const,
  group,
  ...(count !== undefined && { count }),
});
const tick = { type: 'periodicTick', state: '光噪效应' } as const;
const basic = input('basicAttack');
const heavy = input('heavyAttack');
const skill = input('resonanceSkill');
const burst = input('liberation');
const blue = execute('显明告解');
const yellow = execute('圣祷赦罪');
const outro = execute('倾听之心');
const combo = [basic, basic, basic, heavy];
const hits = (events: readonly BattleEvent[]) => events.filter(e => e.type === 'hit');
const frazzle = (events: readonly BattleEvent[]) => events.find(e => e.type === 'frazzleDamage');
const has = (
  event: { modifiers: readonly { source: string; stat: string; value: number }[] },
  source: string,
  stat?: string,
  value?: number,
) =>
  event.modifiers.some(
    m =>
      m.source === source &&
      (stat === undefined || m.stat === stat) &&
      (value === undefined || Math.abs(m.value - value) < 1e-9),
  );
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);

test('公开模板、逐槽和黄形态伤害回放、光噪与换装', async () => {
  const tool = combatTool(toolText('zh'));
  const q = await tool.execute({ character });
  const build = q.build;
  assert.equal(build?.source, 'template');
  assert.equal(build.sequence, 0);
  assert.deepEqual(build.passives, ['临在', '启示']);
  assert.deepEqual(build.weapon, { id: 21050046, level: 90, breach: 6, rank: 1 });
  assert.deepEqual(
    build.slots?.map(s => [s.cost, ...s.mainStats.map(x => x.value)]),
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
    build.slots?.map(s => s.subStats.map(x => [x.name, x.value])),
    [
      crit,
      [...crit, ['重击伤害加成', '8.6%']],
      [...crit, ['重击伤害加成', '8.6%']],
      [...crit, ['攻击', '8.6%']],
      [...crit, ['攻击', '8.6%']],
    ],
  );
  assert.ok(build.slots?.every(s => s.level === 25 && s.quality === 5 && s.sonata?.id === 11));
  assert.equal(build.equipment.echo?.id, 6000092);
  assert.equal(build.setup.attack, 1966);
  assert.equal(build.setup.critRate, 0.815);
  assert.equal(build.setup.critDamage, 2.91);
  assert.equal(build.setup.spectroBonus, 0.7);
  assert.deepEqual(build.panel.leadBonuses, [{ stat: '衍射伤害加成', value: 12 }]);
  assert.deepEqual(build.panel.excluded, []);
  assert.equal(q.state.resources.祈愿.value, 120);
  const steps = [yellow, burst, skill, skill, ...combo, execute('梦魇·哀声鸷'), tick, outro];
  const r = await tool.execute({ character, steps, compareEcho: { slot: 2, sonataId: 5 } });
  assert.ok(r.ok);
  assert.equal(r.damage?.unresolved.length, 0);
  near(r.damage?.totalExpected ?? 0, 298943.05857777485);
  assert.equal(r.damage?.hits.length, 25);
  assert.equal(r.damage?.additional.length, 1);
  assert.deepEqual(
    r.damage?.hits.filter(h => h.event.type === 'outroHit').map(h => h.event.damageId),
    Array(8).fill(1506201011),
  );
  assert.equal(r.state.resources.福音.value, 45);
  assert.equal(r.trace[1].damageIds[0], 1506202093);
  assert.ok(
    r.damage?.hits
      .filter(h => h.event.type === 'hit')
      .every(
        h =>
          h.event.type === 'hit' &&
          h.event.damageId !== undefined &&
          !!rates[h.event.node]?.[h.event.damageId] &&
          h.event.damageId in hitEnergy,
      ),
  );
  assert.equal(r.damage?.hits.find(h => h.event.type === 'echoHit')?.input.multiplier, 5.472);
  assert.ok(r.comparison?.total);
  assert.ok(r.comparison.total.delta < 0);
});

test('祈愿批量恢复合法性、福音消耗与形态互斥、没有主动消费光噪', async () => {
  const b = createBattle({ character, sequence: 0, passives: ['启示'] });
  const start = b.run([blue, burst, ...combo, ...combo]);
  assert.ok(start.ok);
  assert.equal(start.state.resources.福音.value, 0);
  assert.deepEqual(start.state.states, ['告解']);
  assert.equal(start.state.frazzle?.stacks, 10);
  assert.equal(start.events.flatMap(e => e.filter(x => x.type === 'frazzle')).length, 4);
  const before = b.record();
  assert.equal(b.run([yellow]).ok, false);
  assert.equal(b.run([ready('祈愿', 25)]).ok, false);
  assert.deepEqual(b.record(), before);
  const refill = b.run([ready('祈愿', 24)]);
  assert.ok(refill.ok);
  assert.equal(refill.events[0].filter(e => e.type === 'resource' && e.resource === '祈愿').length, 24);
  assert.equal(refill.state.resources.祈愿.value, 120);
  const changed = b.run([yellow, ...combo, ...combo, ...combo, ...combo]);
  assert.ok(changed.ok);
  assert.equal(changed.state.resources.福音.value, 0);
  assert.deepEqual(changed.state.states, ['赦罪']);
  assert.equal(changed.state.frazzle?.stacks, 10);
  assert.ok(
    changed.events
      .flatMap(hits)
      .filter(h => h.action === '重击·星辉')
      .every(h => has(h, '赦罪', 'amplification', 2.56)),
  );
  assert.ok(b.run([tick]).ok);
  assert.equal(b.observe().frazzle?.stacks, 9);
  const without = createBattle({ character, sequence: 0, states: ['赦罪'], resources: { 福音: 15 } });
  assert.ok(
    without
      .run(combo)
      .events.flatMap(hits)
      .every(h => !has(h, '赦罪')),
  );
  const tool = combatTool(toolText('zh'));
  const publicRefill = await tool.execute({ character, steps: [blue, ready('祈愿', 24)] });
  assert.ok(publicRefill.ok);
  assert.equal(publicRefill.state.resources.祈愿.value, 120);
  const blocked = await tool.execute({ character, steps: [blue, ready('祈愿', 25)] });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.state.resources.祈愿.value, 0);
  assert.equal(blocked.trace.length, 1);
});

test('镜之环派生、折射间隔、闪反星辉、切回及到期', () => {
  const b = createBattle({ character, sequence: 0 });
  const r = b.run([
    yellow,
    skill,
    basic,
    basic,
    ready('镜之环·折射圣辉'),
    basic,
    input('swapOut'),
    input('swapIn'),
    heavy,
    skill,
    basic,
    basic,
    basic,
    heavy,
  ]);
  assert.ok(r.ok);
  assert.deepEqual(
    hits(r.events[2]).map(h => h.damageId),
    [1506001010, 1506999990, 1506999990],
  );
  assert.deepEqual(
    hits(r.events[3]).map(h => h.damageId),
    [1506002010, 1506002020],
  );
  assert.equal(hits(r.events[5]).filter(h => h.damageId === 1506999990).length, 2);
  assert.equal(r.events[7].find(e => e.type === 'cast')?.action, '星辉切回');
  assert.equal(r.events[9].find(e => e.type === 'cast')?.action, '追寻光芒之所·传送');
  assert.deepEqual(
    hits(r.events[10]).map(h => h.damageId),
    [1506004010],
  );
  assert.equal(hits(r.events[12]).length, 6);
  const dodge = b.run([{ type: 'dodgeSuccess' }, basic, heavy]);
  assert.ok(dodge.ok);
  assert.equal(hits(dodge.events[1]).length, 6);
  assert.equal(dodge.state.resources.福音.value, 15);
  assert.ok(b.run([execute('闪避离开镜之环'), expired('镜之环'), ready('resonanceSkill'), skill]).ok);
  assert.ok(b.run([ready('resonanceSkill'), skill]).ok);
  assert.equal(b.observe().inputs.resonanceSkill, '追寻光芒之所·传送');
  assert.ok(b.run([expired('镜之环')]).ok);
  assert.ok(!b.observe().states.includes('镜之环·传送可用'));
  assert.equal(b.run([execute('追寻光芒之所·传送')]).ok, false);
});

test('临在只增加空中重击次数，闪避和钩索重置', () => {
  const b = createBattle({ character, sequence: 0, passives: ['临在'], stamina: 200 });
  assert.ok(b.run([input('jump'), heavy, heavy]).ok);
  assert.equal(b.run([heavy]).ok, false);
  assert.ok(b.run([input('dodge'), heavy, heavy, execute('钩索'), heavy, basic]).ok);
  assert.ok(!b.observe().states.includes('空中'));
  const no = createBattle({ character, sequence: 0, passives: [], stamina: 200 });
  assert.ok(no.run([input('jump'), heavy]).ok);
  assert.equal(no.run([heavy]).ok, false);
});

test('全链差异、共享四链减抗及六链免费星辉', () => {
  const b = createBattle({ character, sequence: 6, passives: ['启示'] });
  const r = b.run([blue, burst, skill, ...combo, ...combo, outro]);
  assert.ok(r.ok);
  assert.equal(r.events[1].find(e => e.type === 'frazzle')?.after, 10);
  assert.equal(hits(r.events[1])[0].damageId, 1506202095);
  assert.deepEqual(
    hits(r.events[2]).map(x => x.damageId),
    [1506101010, 1506012012, 1506012012, 1506012012],
  );
  assert.ok(hits(r.events[2]).every(h => has(h, '于静寂窗边啁啾歌唱', 'attackPercent', 0.1)));
  assert.equal(r.events[2].filter(e => e.type === 'resource' && e.resource === '福音').length, 0);
  assert.ok(!has(hits(r.events[3])[0], '再次敲响振翅的钟声'));
  assert.ok(has(hits(r.events[4])[0], '再次敲响振翅的钟声', 'spectroResistance', -0.1));
  assert.ok(r.events.at(-1)?.some(e => e.type === 'debuff' && e.source === '默祷'));
  const intro = b.run([input('intro')]);
  assert.ok(intro.ok);
  assert.ok(has(hits(intro.events[0])[0], '向遥远光辉虔声祈祷'));
  const y = createBattle({ character, sequence: 6 });
  const yResult = y.run([yellow, burst, skill, ...combo, outro]);
  assert.ok(yResult.ok);
  assert.equal(hits(yResult.events[1])[0].damageId, 1506202094);
  assert.equal(hits(yResult.events[2])[1].damageId, 1506012011);
  assert.ok(
    yResult.events
      .at(-1)
      ?.filter(e => e.type === 'outroHit')
      .every(e => has(e, '泪水中飘摇的孤船', 'amplification', 1.2)),
  );
  assert.ok(!yResult.events.at(-1)?.some(e => e.type === 'debuff' && e.source === '默祷'));
});

test('光主与菲比共享光噪及默祷，微光、归属、赦罪主动结束与独立武器到期', () => {
  const t = createTeam([
    { character, sequence: 2, level: 80, equipment: { weapon: 和光回唱(1) } },
    { character: 1502, sequence: 6, level: 90, resources: { 尘微之声: 100 } },
    { character: 1503 },
  ]);
  assert.ok(t.act(blue).ok);
  assert.ok(t.act(burst).ok);
  for (const action of [...combo, ...combo]) assert.ok(t.act(action).ok);
  assert.ok(t.swap(1502, 'intro').ok);
  const first = t.act(tick);
  assert.ok(first.ok);
  const firstDamage = frazzle(first.events);
  assert.equal(firstDamage?.source, character);
  assert.equal(firstDamage?.level, 80);
  assert.equal(firstDamage?.nextIntervalSeconds, 4.5);
  assert.ok(firstDamage && has(firstDamage, '默祷', 'frazzleAmplification', 2.2));
  assert.ok(firstDamage && has(firstDamage, '和光回唱·光噪加深', 'frazzleAmplification', 0.3));
  assert.ok(firstDamage);
  const enhanced = settleCharacterDamage(character, [[firstDamage]]).additional[0].expected;
  const noBuff = settleCharacterDamage(character, [[{ ...firstDamage, modifiers: [] }]]).additional[0].expected;
  near(enhanced / noBuff, 3.5 / 0.9);
  const rover = t.act(skill);
  assert.ok(rover.ok);
  assert.ok(has(hits(rover.events)[0], '默祷', 'spectroResistance', -0.1));
  assert.equal(t.observe(character).frazzle?.source, 1502);
  assert.equal(t.observe(character).frazzle?.stacks, 10);
  const protectedTick = t.act(tick);
  assert.ok(protectedTick.ok);
  assert.equal(frazzle(protectedTick.events)?.level, 90);
  assert.equal(t.observe(character).frazzle?.stacks, 10);
  assert.ok(t.swap(character, 'normal').ok);
  assert.ok(t.ready(character, '祈愿', 24).ok);
  assert.ok(t.act(yellow).ok);
  const after = t.act(tick);
  assert.ok(after.ok);
  const afterDamage = frazzle(after.events);
  assert.equal(afterDamage?.source, character);
  assert.equal(afterDamage?.level, 90);
  assert.equal(afterDamage?.nextIntervalSeconds, 3);
  assert.ok(afterDamage && !has(afterDamage, '默祷') && has(afterDamage, '和光回唱·光噪加深'));
  assert.ok(t.expire(1502, '和光回唱·光噪加深').ok);
  assert.ok(t.expire(character, '微光').ok);
  const unprotected = t.act(tick);
  assert.ok(unprotected.ok);
  assert.equal(t.observe(character).frazzle?.stacks, 9);
  const unprotectedDamage = frazzle(unprotected.events);
  assert.ok(unprotectedDamage && !has(unprotectedDamage, '和光回唱·光噪加深'));
  const natural = createTeam([
    { character, sequence: 0, equipment: { weapon: 和光回唱(1) }, level: 90 },
    { character: 1502 },
    { character: 1503 },
  ]);
  assert.ok(natural.act(blue).ok);
  assert.ok(natural.act(burst).ok);
  assert.ok(natural.swap(1502, 'intro').ok);
  assert.ok(natural.expire(1502, '默祷').ok);
  const normalInterval = natural.act(tick);
  assert.ok(normalInterval.ok);
  assert.equal(frazzle(normalInterval.events)?.nextIntervalSeconds, 3);
  const normalDamage = frazzle(normalInterval.events);
  assert.ok(normalDamage && has(normalDamage, '和光回唱·光噪加深'));
});

test('和光回唱五档、命中条件、叠层刷新、延奏与普通切出', () => {
  const c = templateCharacter(character);
  assert.ok(c?.weapon);
  for (let rank = 1; rank <= 5; rank++) {
    const p = prepareCombatant(
      { ...c, weapon: { ...c.weapon, resonanceLevel: rank } },
      { enemyLevel: 100, spectroResistance: 0.1 },
    );
    const weapon = p.equipment.weapon;
    assert.ok(weapon);
    const value = [0.14, 0.175, 0.21, 0.245, 0.28][rank - 1];
    assert.equal(weapon.id, 21050046);
    assert.equal(
      p.panel.contributions.find(x => x.source === 'weapon_passive' && x.stat === '攻击')?.value,
      [12, 15, 18, 21, 24][rank - 1],
    );
    assert.equal(p.panel.excluded.includes('weapon_conditional'), false);
    const b = createBattle({ character, sequence: 0, equipment: { weapon }, level: 90, resources: { 祈愿: 0 } });
    const r = b.run([basic, basic, basic]);
    assert.ok(r.ok);
    assert.ok(r.events.flatMap(hits).every(h => !has(h, '和光回唱')));
    const withFrazzle = createBattle({ character, sequence: 0, equipment: { weapon }, level: 90 });
    const active = withFrazzle.run([yellow, basic, basic, basic, heavy]);
    assert.ok(active.ok);
    assert.ok(!has(hits(active.events[1])[0], '和光回唱'));
    assert.ok(has(hits(active.events[2])[0], '和光回唱', 'basicBonus', value));
    assert.ok(hits(active.events[4]).every(h => has(h, '和光回唱', 'heavyBonus', value * 3)));
    assert.ok(withFrazzle.run([expired('和光回唱'), input('swapOut'), input('swapIn')]).ok);
    assert.ok(!withFrazzle.observe().debuffs.includes('和光回唱·光噪加深'));
    const after = withFrazzle.run([outro, tick]);
    assert.ok(after.ok);
    const damage = frazzle(after.events[1]);
    assert.ok(damage && has(damage, '和光回唱·光噪加深', 'frazzleAmplification', 0.3 + (rank - 1) * 0.075));
    assert.equal(withFrazzle.observe().frazzle?.stacks, undefined);
  }
});

test('套装门槛和首位单次加成、条件倍率与光噪层数', () => {
  assert.equal(此间永驻之光(4), undefined);
  for (const withSet of [false, true]) {
    const b = createBattle({
      character,
      sequence: 0,
      equipment: { ...(withSet && { sonata: 此间永驻之光(5) }), echo: 梦魇哀声鸷(5) },
    });
    const r = b.run([blue, burst, ...combo, basic, execute('梦魇·哀声鸷')]);
    assert.ok(r.ok);
    assert.equal(has(hits(r.events[0])[0], '此间永驻之光'), false);
    assert.equal(has(hits(r.events[1])[0], '此间永驻之光', 'critRate', 0.2), withSet);
    assert.equal(has(hits(r.events[6])[0], '此间永驻之光', 'spectroBonus', 0.15), false);
    assert.equal(r.events[7].find(e => e.type === 'echoHit')?.attackMultiplier, 5.472);
    assert.equal(b.observe().equipment?.stacks.此间永驻之光·衍射, withSet ? 1 : undefined);
  }
  const c = templateCharacter(character);
  assert.ok(c);
  const changed = {
    ...c,
    echoes: { ...c.echoes, items: c.echoes.items.map((e, i) => ({ ...e, slot: i === 0 ? 1 : i === 1 ? 0 : i })) },
  };
  assert.equal(prepareCombatant(changed, { enemyLevel: 100, spectroResistance: 0.1 }).equipment.echo, undefined);
});
