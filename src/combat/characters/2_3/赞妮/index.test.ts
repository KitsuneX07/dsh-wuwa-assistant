import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, settleCharacterDamage, type BattleEvent, type Input } from '../../../index.ts';
import { prepareCombatant } from '../../../builds/combatant.ts';
import { battleTarget, templateCharacter } from '../../../builds/templates.ts';
import { 焰光裁定 } from '../../../weapons/臂铠/焰光裁定/index.ts';
import { 荣光节使 } from '../../../echoes/荣光节使/index.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { rates, hitEnergy } from './data.ts';

const character = 1507;
const radiance = '此间永驻之光·衍射';
const radianceCrit = '此间永驻之光·暴击';
const input = (input: Input) => ({ type: 'input' as const, input });
const execute = (action: string) => ({ type: 'execute' as const, action });
const expired = (state: string) => ({ type: 'stateExpired' as const, state });
const ready = (group: string) => ({ type: 'cooldownReady' as const, group });
const incoming = { type: 'damageTaken' } as const;
const success = { type: 'dodgeSuccess' } as const;
const basic = input('basicAttack');
const skill = input('resonanceSkill');
const burst = input('liberation');
const outro = execute('来日道标');
const hits = (events: readonly BattleEvent[]) => events.filter(e => e.type === 'hit');
const near = (x: number, y: number) => assert.ok(Math.abs(x - y) < 1e-8, `${x} != ${y}`);
const mod = (
  event: { modifiers: readonly { source: string; stat: string; value: number }[] },
  source: string,
  stat: string,
) => event.modifiers.find(m => m.source === source && m.stat === stat)?.value;
const flameCosts = (events: readonly BattleEvent[]) =>
  events
    .filter(
      (e): e is Extract<BattleEvent, { type: 'resource' }> =>
        e.type === 'resource' && e.kind === 'cost' && e.resource === '焰光',
    )
    .map(e => e.amount);
const direct = (resources: Record<string, number> = {}, states: string[] = [], sequence = 0) =>
  createBattle({ character, resources, states, sequence });

test('公开单 ID 模板首位3C、精一专武及逐槽词条，完整逐击结算并对照换装', async () => {
  const tool = combatTool(toolText('zh'));
  const q = await tool.execute({ character });
  const b = q.build;
  assert.equal(b?.source, 'template');
  assert.equal(b.sequence, 0);
  assert.deepEqual(b.passives, ['快速响应', '无惧苦痛']);
  assert.deepEqual(b.weapon, { id: 21040036, level: 90, breach: 6, rank: 1 });
  assert.deepEqual(
    b.slots?.map(s => [s.cost, ...s.mainStats.map(x => x.value)]),
    [
      [3, '30%', '100'],
      [4, '22%', '150'],
      [3, '30%', '100'],
      [1, '18%', '2280'],
      [1, '18%', '2280'],
    ],
  );
  assert.ok(b.slots?.every(s => s.level === 25 && s.quality === 5 && s.sonata?.id === 11));
  const crit = [
    ['暴击', '8.1%'],
    ['暴击伤害', '16.2%'],
  ];
  assert.deepEqual(
    b.slots?.map(s => s.subStats.map(x => [x.name, x.value])),
    [
      [...crit, ['重击伤害加成', '8.6%']],
      crit,
      [...crit, ['重击伤害加成', '8.6%']],
      [...crit, ['攻击', '8.6%']],
      [...crit, ['攻击', '8.6%']],
    ],
  );
  assert.equal(b.equipment.echo?.id, 6000104);
  assert.deepEqual(b.panel.excluded, []);
  assert.deepEqual(b.panel.leadBonuses, [
    { stat: '衍射伤害加成', value: 12 },
    { stat: '重击伤害加成', value: 12 },
  ]);
  assert.equal(b.setup.attack, 2164);
  assert.equal(b.setup.critRate, 0.755);
  near(b.setup.critDamage, 2.796);
  assert.equal(b.setup.spectroBonus, 0.7);
  assert.equal(b.setup.typeBonus?.heavy, 0.172);
  assert.ok(q.catalog?.some(entry => entry.action === '突破性进展' && entry.amount === 90));
  const steps = [
    skill,
    basic,
    expired('突破性进展·后退窗口'),
    basic,
    skill,
    skill,
    burst,
    basic,
    basic,
    basic,
    basic,
    burst,
    execute('荣光节使'),
    outro,
  ];
  const r = await tool.execute({ character, steps, compareEcho: { slot: 1, mainStat: '攻击' } });
  assert.ok(r.ok);
  assert.deepEqual(r.damage?.unresolved, []);
  assert.equal(r.damage?.hits.length, 41);
  near(r.damage?.totalExpected ?? 0, 307568.7224915017);
  assert.ok(r.comparison?.total);
  assert.equal(r.state.resources.焰光.value, 0);
  assert.equal(r.state.resources.焰光.max, 100);
  assert.equal(r.state.ember, undefined);
  assert.ok(r.estimates.some(e => e.action === '标准防卫预案'));
  assert.ok(r.trace.find(e => e.action === '危机处理预案')?.estimatedResource === '冗余动能');
  assert.ok(r.trace.find(e => e.action === '重燃')?.ledger.some(e => e.beforeMax === 100 && e.afterMax === 150));
  for (const h of r.damage?.hits ?? []) {
    const e = h.event;
    if (e.type === 'hit' && e.damageId !== undefined) {
      near(
        h.input.multiplier,
        (rates[e.node][e.damageId][9] / 10000 + (e.rateBonusByLevel?.[9] ?? 0)) * (e.rateScale ?? 1),
      );
      assert.ok(e.damageId in hitEnergy);
      assert.equal(mod(e, '荣光节使', 'spectroBonus'), 0.12);
      assert.equal(mod(e, '荣光节使', 'heavyBonus'), e.damageType === 'heavy' ? 0.12 : undefined);
    }
  }
});

test('常态普攻、延迟踢盾、切出重入、重击空攻与格挡衔接', () => {
  const b = direct();
  assert.ok(b.run([basic, basic, basic]).ok);
  assert.equal(b.observe().inputs.basicAttack, '普攻第四段');
  assert.ok(b.run([expired('突破性进展·后退窗口')]).ok);
  assert.equal(b.observe().inputs.basicAttack, '突破性进展');
  assert.ok(b.input('swapOut').ok);
  assert.ok(b.input('swapIn').ok);
  assert.equal(b.observe().inputs.basicAttack, '突破性进展');
  assert.ok(b.input('basicAttack').ok);
  assert.equal(b.observe().inputs.basicAttack, '普攻第四段');
  assert.equal(b.observe().resources.冗余动能.value, 100);
  const h = direct();
  assert.ok(h.input('heavyAttack').ok);
  assert.equal(h.observe().inputs.basicAttack, '普攻第三段');
  assert.ok(h.run([input('jump'), basic]).ok);
  assert.equal(h.observe().inputs.basicAttack, '普攻第三段');
  const guard = direct();
  assert.ok(guard.run([skill, basic]).ok);
  assert.equal(guard.observe().resources.冗余动能.value, 50);
  const late = direct();
  assert.ok(late.run([skill, expired('格挡状态'), basic]).ok);
  assert.equal(late.observe().resources.冗余动能.value, 30);
});

test('精准反击、提前取消防卫命中、普通切出取消格挡、技能冷却独立', () => {
  const standard = direct();
  let r = standard.run([skill, incoming]);
  assert.ok(r.ok);
  assert.deepEqual(
    hits(r.events.flat()).map(e => e.damageId),
    [150770102, 150770201, 150770202],
  );
  assert.equal(r.state.resources.冗余动能.value, 55);
  assert.equal(r.state.inputs.basicAttack, '普攻第二段');
  const early = direct();
  r = early.run([execute('标准防卫预案·提前格挡'), incoming]);
  assert.ok(r.ok);
  assert.deepEqual(
    hits(r.events.flat()).map(e => e.damageId),
    [150770201, 150770202],
  );
  assert.equal(r.state.resources.冗余动能.value, 55);
  const canceled = direct();
  assert.ok(canceled.run([skill, input('swapOut'), input('swapIn')]).ok);
  assert.ok(!canceled.observe().states.includes('格挡状态'));
  assert.equal(canceled.execute('精准反击').ok, false);
  assert.equal(canceled.input('resonanceSkill').ok, false);
  assert.ok(canceled.run([ready('标准防卫预案')]).ok);
  const full = direct({ 冗余动能: 100 });
  assert.ok(full.run([skill, input('swapOut'), input('swapIn')]).ok);
  assert.equal(full.observe().resources.冗余动能.value, 100);
  assert.equal(full.observe().resources.焰光.value, 0);
  assert.equal(full.observe().ember, undefined);
  assert.ok(full.run([skill, incoming]).ok);
  assert.equal(full.observe().resources.冗余动能.value, 0);
  assert.equal(full.observe().resources.焰光.value, 10);
  assert.equal(full.observe().ember?.stacks, 1);
});

test('危机准备到期、松手、反击、切换和两段的实际伤害、增益与末段回复', () => {
  for (const release of [skill, incoming, expired('危机处理预案·准备架势')]) {
    const b = direct({ 冗余动能: 100 });
    const r = b.run([skill, release]);
    assert.ok(r.ok);
    const damage = hits(r.events.flat());
    assert.deepEqual(
      damage.map(e => e.damageId),
      [150730101, 150730103, 150730102],
    );
    assert.ok(damage.every(e => e.countsAsFrazzle && mod(e, '斩棘', 'frazzleAmplification') === 0.2));
    assert.equal(r.state.ember?.stacks, 1);
    assert.equal(r.state.resources.焰光.value, 10);
    assert.equal(r.state.equipment?.stacks[radiance], undefined);
  }
  const split = direct({ 冗余动能: 100 });
  assert.ok(split.run([skill, execute('集中压制第一段')]).ok);
  assert.equal(split.observe().resources.焰光.value, 0);
  assert.equal(split.observe().resources.冗余动能.value, 0);
  const exit = split.input('swapOut');
  assert.ok(exit.ok);
  assert.deepEqual(
    hits(exit.events).map(e => e.damageId),
    [150730102],
  );
  assert.equal(split.observe().resources.焰光.value, 10);
  const low = direct({ 冗余动能: 99 });
  const state = low.observe();
  assert.equal(low.execute('集中压制').ok, false);
  assert.deepEqual(low.observe(), state);
});

test('灼焰阈值、扩容与自然到期、余量不足继续重斩按逐击实付、解放二段', () => {
  const b = direct({ 焰光: 100, 冗余动能: 80 });
  assert.ok(b.input('liberation').ok);
  assert.equal(b.observe().resources.焰光.value, 150);
  assert.equal(b.observe().resources.焰光.max, 150);
  assert.equal(b.execute('终绝将至之刻').ok, false);
  assert.ok(b.run([expired('终绝将至之刻·8秒限制')]).ok);
  assert.ok(b.input('liberation').ok);
  assert.equal(b.observe().resources.焰光.value, 100);
  assert.equal(b.observe().resources.焰光.max, 100);
  assert.equal(b.observe().resources.冗余动能.value, 80);
  const natural = direct({ 焰光: 150 }, ['灼焰形态']);
  assert.ok(natural.run([expired('灼焰形态')]).ok);
  assert.equal(natural.observe().resources.焰光.value, 100);
  const low = direct({ 焰光: 30, 冗余动能: 80 }, ['灼焰形态']);
  const r = low.run([basic, basic, basic]);
  assert.ok(r.ok);
  assert.deepEqual(r.events.map(flameCosts), [[-10], [-10, -10], [0, 0, 0, 0]]);
  assert.equal(r.state.resources.焰光.value, 0);
  assert.equal(r.state.resources.冗余动能.value, 80);
  assert.equal(r.state.inputs.resonanceSkill, '标准防卫预案');
  assert.equal(r.state.inputs.basicAttack, '普攻第一段');
  assert.equal(r.state.inputs.liberation, '终绝将至之刻');
  const small = direct({ 焰光: 17 }, ['灼焰形态', '重斩·终夜可用']);
  const terminal = small.input('basicAttack');
  assert.ok(terminal.ok);
  assert.deepEqual(flameCosts(terminal.events), [-5, -5, -7, 0]);
  assert.deepEqual(
    hits(terminal.events).map(e => Number((e.rateBonusByLevel?.[9] ?? 0).toFixed(6))),
    [0.4975, 0, 0.4975, 0, 0.6965, 0, 0, 0, 0],
  );
});

test('引燃明灯短按、长按到期、受击反击、闪反以及准备取消', () => {
  const start = () => direct({ 焰光: 80 }, ['灼焰形态']);
  for (const finish of [skill, incoming, expired('引燃明灯·准备架势')]) {
    const b = start();
    assert.ok(b.input('resonanceSkill').ok);
    const r = b.run([finish]);
    assert.ok(r.ok);
    assert.equal(hits(r.events.flat()).length, finish === skill ? 3 : finish === incoming ? 5 : 9);
    assert.equal(r.state.resources.焰光.value, finish === skill ? 70 : finish === incoming ? 60 : 40);
  }
  const late = start();
  assert.ok(late.run([skill, expired('引燃明灯·防反窗口')]).ok);
  assert.equal(late.observe().inputs.resonanceSkill, '引燃明灯·终夜');
  assert.equal(late.execute('引燃明灯·闪裂').ok, false);
  assert.ok(late.input('resonanceSkill').ok);
  const canceled = start();
  assert.ok(canceled.run([skill, input('swapOut'), input('swapIn')]).ok);
  assert.equal(canceled.observe().resources.焰光.value, 80);
  assert.ok(!canceled.observe().states.includes('引燃明灯·准备架势'));
  const dodge = start();
  assert.ok(dodge.run([success, basic]).ok);
  assert.equal(dodge.observe().inputs.basicAttack, '重斩·终夜');
  const low = direct({ 焰光: 29 }, ['灼焰形态']);
  assert.equal(low.execute('引燃明灯').ok, false);
  assert.equal(low.execute('重斩·破晓').ok, false);
});

test('终夜分段、形态到期续段不付焰光、自动切出实际命中发生于退出后', () => {
  const start = () => direct({ 焰光: 60 }, ['灼焰形态', '重斩·终夜可用']);
  const b = start();
  assert.ok(b.execute('重斩·终夜第一段').ok);
  assert.ok(b.run([expired('灼焰形态')]).ok);
  const second = b.input('basicAttack');
  assert.ok(second.ok);
  assert.equal(hits(second.events).length, 5);
  assert.deepEqual(flameCosts(second.events), []);
  assert.equal(b.observe().resources.焰光.value, 50);
  const swap = start();
  assert.ok(swap.execute('重斩·终夜第一段').ok);
  const exit = swap.input('swapOut');
  assert.ok(exit.ok);
  assert.deepEqual(flameCosts(exit.events), [-10, -20]);
  assert.ok(exit.events.findIndex(e => e.type === 'hit') > exit.events.findIndex(e => e.type === 'swap'));
  const early = start();
  assert.ok(early.execute('重斩·终夜切出起手').ok);
  assert.equal(early.observe().resources.焰光.value, 60);
  const all = early.input('swapOut');
  assert.ok(all.ok);
  assert.deepEqual(flameCosts(all.events), [-5, -5, -10, -20]);
  assert.equal(hits(all.events).length, 9);
  const dodge = start();
  assert.ok(dodge.run([execute('重斩·终夜第一段'), input('dodge'), success]).ok);
  assert.equal(dodge.observe().inputs.basicAttack, '重斩·终夜第二段');
  assert.ok(dodge.input('basicAttack').ok);
  const canceled = start();
  assert.ok(canceled.run([execute('重斩·终夜第一段提前取消'), basic]).ok);
  assert.equal(canceled.observe().resources.焰光.value, 30);
});

test('一至六链增益与实际焰光消费、六链回复一次和倍率独立', () => {
  for (const sequence of [0, 1, 2]) {
    const b = direct({ 冗余动能: 100 }, [], sequence);
    const r = b.run([skill, skill]);
    assert.ok(r.ok);
    const [h] = hits(r.events.flat());
    assert.equal(mod(h, '当清晨闹钟响起时', 'spectroBonus'), sequence >= 1 ? 0.5 : undefined);
    assert.equal(mod(h, '冷面包配饮料', 'critRate'), sequence >= 2 ? 0.2 : undefined);
    assert.equal(h.damageId, sequence >= 2 ? 150730151 : 150730101);
  }
  const c = direct({ 焰光: 17 }, ['灼焰形态', '重斩·终夜可用'], 3);
  const r = c.run([basic, burst]);
  assert.ok(r.ok);
  const final = hits(r.events.flat()).at(-1);
  near(final?.rateBonusByLevel?.[9] ?? 0, 17 * 0.08);
  assert.equal(r.state.resources.灼焰期间消耗焰光.value, 0);
  for (const sequence of [0, 4, 5]) {
    const b = createBattle({ character, sequence, active: false, passives: ['快速响应'] });
    const intro = b.input('intro');
    assert.ok(intro.ok);
    assert.equal(mod(hits(intro.events)[0], '快速响应', 'spectroBonus'), 0.12);
    assert.equal(mod(hits(intro.events)[0], '高效节能主义者', 'attackPercent'), sequence >= 4 ? 0.2 : undefined);
    const r = b.input('liberation');
    assert.ok(r.ok);
    assert.equal(hits(r.events)[0].damageId, sequence >= 5 ? 150750154 : 150750104);
  }
  const entry = direct({ 焰光: 19 }, [], 6);
  const open = entry.input('liberation');
  assert.ok(open.ok);
  assert.equal(entry.observe().resources.焰光.value, 139);
  const refundIndex = open.events.findIndex(e => e.type === 'resource' && e.resource === '焰光' && e.amount === 70);
  assert.ok(refundIndex >= 0 && refundIndex < open.events.findIndex(e => e.type === 'hit'));
  const exactly = direct({ 焰光: 20 }, [], 6);
  assert.ok(exactly.input('liberation').ok);
  assert.equal(exactly.observe().resources.焰光.value, 70);
  assert.ok(!exactly.observe().states.includes('当务之急？下班！·已回复'));
  const six = direct({ 焰光: 75 }, ['灼焰形态', '重斩·终夜可用'], 6);
  const terminal = six.input('basicAttack');
  assert.ok(terminal.ok);
  assert.equal(hits(terminal.events)[0].damageId, 150740251);
  near(hits(terminal.events)[0].rateBonusByLevel?.[9] ?? 0, 5 * 0.0995 * 1.4);
  assert.equal(six.observe().resources.焰光.value, 105);
  assert.ok(six.observe().states.includes('当务之急？下班！·已回复'));
  assert.ok(six.run([basic, basic, basic]).ok);
  assert.equal(six.observe().resources.焰光.value, 35);
  assert.equal(six.observe().resources.灼焰期间消耗焰光.value, 110);
});

test('专武精炼、首位效果、套装门槛与闪反不刷新，对照独立回放', () => {
  for (let rank = 1; rank <= 5; rank++) {
    const c = templateCharacter(character);
    assert.ok(c?.weapon);
    c.weapon.resonanceLevel = rank;
    const build = prepareCombatant(c, battleTarget(character));
    assert.equal(
      build.panel.contributions.find(x => x.source === 'weapon_passive')?.value,
      [12, 15, 18, 21, 24][rank - 1],
    );
    const weapon = 焰光裁定(rank);
    const b = createBattle({ character, equipment: { weapon } });
    const first = b.input('resonanceSkill');
    assert.ok(first.ok);
    assert.equal(mod(hits(first.events)[0], '焰光裁定', 'defenseIgnore'), undefined);
    const attack = b.input('basicAttack');
    assert.ok(attack.ok);
    assert.equal(mod(hits(attack.events)[0], '焰光裁定', 'defenseIgnore'), [0.08, 0.1, 0.12, 0.14, 0.16][rank - 1]);
    assert.ok(b.run([expired('焰光裁定')]).ok);
    const counter = b.run([success, basic]);
    assert.ok(counter.ok);
    assert.equal(mod(hits(counter.events.flat())[0], '焰光裁定', 'defenseIgnore'), undefined);
  }
  for (let level = 1; level <= 5; level++) {
    const echo = 荣光节使(level);
    near(echo.multiplier, [0.66, 0.792, 0.924, 1.056, 1.188][level - 1]);
    assert.equal(echo.additionalHits.length, 4);
    assert.ok(echo.additionalHits.every(h => h.energy === 82 && Math.abs(h.multiplier - echo.multiplier / 2) < 1e-8));
  }
  const c = templateCharacter(character);
  assert.ok(c?.weapon);
  const target = battleTarget(character);
  const build = prepareCombatant(c, target);
  c.echoes.items[0].slot = 2;
  c.echoes.items[2].slot = 0;
  const swapped = prepareCombatant(c, target);
  assert.equal(swapped.equipment.echo, undefined);
  assert.equal(swapped.setup.spectroBonus, build.setup.spectroBonus);
  assert.deepEqual(swapped.panel.leadBonuses, []);
  c.echoes.items[2].sonata = { id: 5, name: '浮星祛暗', pieces: 1 };
  const four = prepareCombatant(c, target);
  assert.equal(four.equipment.sonata, undefined);
  assert.equal(four.setup.spectroBonus, 0.7);
  c.echoes.items[1].sonata = { id: 5, name: '浮星祛暗', pieces: 2 };
  c.echoes.items[3].sonata = { id: 5, name: '浮星祛暗', pieces: 3 };
  c.echoes.items[4].sonata = { id: 5, name: '浮星祛暗', pieces: 4 };
  assert.equal(prepareCombatant(c, target).panel.sets[11], 1);
});

test('真实光主和菲比队伍转化、余烬五件套阈值、延奏及队友伤害加深', () => {
  const team = createTeam([{ character: 1501 }, { character }, { character: 1506 }]);
  assert.ok(team.act(burst).ok);
  assert.equal(team.observe(character).resources.焰光.value, 30);
  assert.equal(team.observe(character).ember?.stacks, 6);
  assert.equal(team.observe(character).frazzle, undefined);
  assert.equal(team.observe(character).equipment?.stacks[radianceCrit], 1);
  assert.equal(team.observe(character).equipment?.stacks[radiance], undefined);
  const instant = team.trace.flatMap(s => s.events).find(e => e.type === 'frazzleDamage');
  assert.ok(instant?.immediate);
  assert.equal(instant.origin, 1501);
  assert.equal(instant.source, character);
  assert.ok(team.swap(character, 'intro').ok);
  assert.ok(team.act(skill).ok);
  assert.ok(team.act(basic).ok);
  assert.ok(team.act(skill).ok);
  assert.ok(team.act(skill).ok);
  assert.equal(team.observe(character).ember?.stacks, 7);
  assert.equal(team.observe(character).resources.焰光.value, 40);
  assert.ok(team.swap(1506, 'intro').ok);
  const e = team.trace.flatMap(s => s.events).find(e => e.type === 'outroHit' && e.source === character);
  assert.ok(e?.type === 'outroHit' && e.countsAsFrazzle);
  near(e.attackMultiplier, 2.55);
  assert.equal(team.observe(character).ember, undefined);
  assert.ok(team.act(input('heavyAttack')).ok);
  assert.equal(team.observe(character).ember?.stacks, 1);
  const next = team.act(basic);
  assert.ok(next.ok);
  assert.ok(hits(next.events).some(h => mod(h, '来日道标', 'spectroAmplification') === 0.2));
  const two = createTeam([{ character: 1501 }, { character }, { character: 1506 }]);
  assert.ok(two.act(burst).ok);
  assert.ok(two.act(ready('liberation')).ok);
  assert.ok(two.act(burst).ok);
  assert.equal(two.observe(character).ember?.stacks, 12);
  assert.ok(two.swap(character, 'normal').ok);
  assert.equal(two.observe(character).equipment?.stacks[radiance], 1);
  assert.ok(two.expire(character, '烈阳余烬').ok);
  assert.equal(two.observe(character).ember?.stacks, 11);
  const events = team.trace.filter(s => s.character === character).map(s => s.events);
  assert.deepEqual(settleCharacterDamage(character, events).unresolved, []);
});

test('公开工具初始烈阳余烬只建立目标层数，十层阈值与延奏清空', async () => {
  const tool = combatTool(toolText('zh'));
  for (const emberStacks of [0, 9, 10, 60]) {
    const initial = await tool.execute({ character, emberStacks, resources: { 焰光: 100 } });
    assert.equal(initial.build?.source, 'template');
    assert.equal(initial.state.ember?.stacks ?? 0, emberStacks);
    assert.equal(initial.state.frazzle, undefined);
    assert.equal(initial.state.resources.焰光.value, 100);
    assert.deepEqual(initial.state.equipment?.stacks, {});
    const result = await tool.execute({ character, emberStacks, resources: { 焰光: 100 }, steps: [outro] });
    assert.ok(result.ok);
    const hit = result.damage?.hits[0];
    assert.equal(hit?.event.type, 'outroHit');
    near(hit?.input.multiplier ?? 0, 1.5 * (1 + emberStacks * 0.1));
    assert.equal(result.state.ember, undefined);
    assert.equal(result.state.resources.焰光.value, 100);
  }
  for (const emberStacks of [9, 10]) {
    const r = await tool.execute({ character, emberStacks, steps: [basic, basic] });
    assert.ok(r.ok);
    const first = r.damage?.hits[0].event;
    const second = r.damage?.hits[1].event;
    assert.ok(first && second);
    assert.equal(mod(first, '此间永驻之光', 'spectroBonus'), undefined);
    assert.equal(mod(second, '此间永驻之光', 'spectroBonus'), emberStacks === 10 ? 0.15 : undefined);
    assert.equal(mod(second, '此间永驻之光', 'critRate'), undefined);
  }
  const direct = await tool.execute({
    character,
    emberStacks: 9,
    resources: { 冗余动能: 100 },
    steps: [skill, skill, basic],
  });
  assert.ok(direct.ok);
  assert.equal(direct.state.ember?.stacks, 10);
  assert.equal(direct.state.equipment?.stacks[radianceCrit], 1);
  assert.equal(direct.state.equipment?.stacks[radiance], 1);
  assert.ok(direct.trace.find(e => e.action === '集中压制')?.hits?.every(e => e.type === 'hit' && e.countsAsFrazzle));
});
