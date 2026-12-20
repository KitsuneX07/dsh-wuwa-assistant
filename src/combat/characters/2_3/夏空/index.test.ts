import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, settleCharacterDamage, type BattleEvent, type Input } from '../../../index.ts';
import { prepareCombatant } from '../../../builds/combatant.ts';
import { battleTarget, templateCharacter } from '../../../builds/templates.ts';
import { 林间的咏叹调 } from '../../../weapons/佩枪/林间的咏叹调/index.ts';
import { 流云逝尽之空 } from '../../../sonatas/流云逝尽之空/index.ts';
import { 共鸣回响芙露德莉斯 } from '../../../echoes/共鸣回响·芙露德莉斯/index.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { rates, hitEnergy } from './data.ts';

const character = 1407;
const input = (input: Input) => ({ type: 'input' as const, input });
const execute = (action: string) => ({ type: 'execute' as const, action });
const tick = (state: string) => ({ type: 'periodicTick' as const, state });
const expire = (state: string) => ({ type: 'stateExpired' as const, state });
const ready = (group: string) => ({ type: 'cooldownReady' as const, group });
const basic = input('basicAttack'),
  skill = input('resonanceSkill'),
  heavy = input('heavyAttack'),
  burst = input('liberation');
const jump = input('jump'),
  dodge = input('dodge'),
  outro = execute('和声引风'),
  intro = input('intro');
const hit = (events: readonly BattleEvent[]) => events.filter(e => e.type === 'hit');
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const mod = (
  e: { modifiers: readonly { source: string; stat: string; value: number }[] },
  source: string,
  stat: string,
) => e.modifiers.find(m => m.source === source && m.stat === stat)?.value;
const direct = (resources: Record<string, number> = {}, states: string[] = [], sequence = 0) =>
  createBattle({ character, sequence, resources, states });
const solo = '音律独奏·有效';
const one = '合奏音影一',
  two = '合奏音影二',
  note = '四拍重奏·音符',
  recital = '演绎状态',
  main = '交响诗·主音';
const reduction = '林间的咏叹调·减抗';
const weaponBonusKey = '林间的咏叹调·气动';
const critKey = '此间永驻之光·暴击';
const spectroKey = '此间永驻之光·衍射';

test('角色ID公开默认精一43311实际配装及逐击轴、换装对照', async () => {
  const tool = combatTool(toolText('zh'));
  const q = await tool.execute({ character });
  const b = q.build;
  assert.equal(b?.source, 'template');
  assert.equal(b.sequence, 0);
  assert.deepEqual(b.passives, ['幕间伴奏', '黎那汐塔之风']);
  assert.deepEqual(b.weapon, { id: 21030026, level: 90, breach: 6, rank: 1 });
  assert.deepEqual(
    b.slots?.map(s => [s.cost, ...s.mainStats.map(x => x.value)]),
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
    b.slots?.map(s => s.subStats.map(x => [x.name, x.value])),
    [
      crit,
      [...crit, ['共鸣解放伤害加成', '8.6%']],
      [...crit, ['共鸣解放伤害加成', '8.6%']],
      [...crit, ['攻击', '8.6%']],
      [...crit, ['攻击', '8.6%']],
    ],
  );
  assert.ok(b.slots?.every(s => s.level === 25 && s.quality === 5 && s.sonata?.id === 16));
  assert.deepEqual(b.panel.excluded, []);
  assert.deepEqual(b.panel.leadBonuses, [{ stat: '气动伤害加成', value: 10 }]);
  assert.equal(b.setup.attack, 1900);
  near(b.setup.critRate, 0.815);
  near(b.setup.critDamage, 2.91);
  near(b.setup.aeroBonus ?? 0, 0.7);
  near(b.setup.typeBonus?.liberation ?? 0, 0.172);
  assert.equal(b.equipment.echo?.id, 6000106);
  const steps = [
    intro,
    basic,
    basic,
    skill,
    basic,
    basic,
    basic,
    heavy,
    execute('共鸣回响·芙露德莉斯'),
    burst,
    execute('交响诗·主音·绿色'),
    outro,
    tick(main),
  ];
  const r = await tool.execute({ character, active: false, steps, compareEcho: { slot: 2, mainStat: '攻击' } });
  assert.ok(r.ok);
  assert.equal(r.damage?.hits.length, 48);
  assert.deepEqual(r.damage?.unresolved, []);
  near(r.damage?.totalExpected ?? 0, 208266.0074259212);
  assert.equal(r.state.resources.音律.value, 0);
  assert.equal(r.state.resources.演绎剩余主音.value, 18);
  assert.ok(r.comparison?.total);
  for (const h of r.damage?.hits ?? []) {
    const e = h.event;
    if (e.type === 'hit' && e.damageId !== undefined) {
      near(h.input.multiplier, rates[e.node][e.damageId][9] / 10000);
      assert.ok(e.damageId in hitEnergy);
      near(mod(e, '共鸣回响·芙露德莉斯', 'aeroBonus') ?? 0, 0.1);
    }
  }
  const ending = await tool.execute({ character, steps: [burst, execute('交响诗·主音·黄色'), outro, tick(main)] });
  assert.ok(ending.ok);
  assert.equal(ending.state.frazzle?.stacks, 2);
});

test('常态攻段、重击升空、闪避重复与闪反、变奏和切回', () => {
  const b = direct();
  assert.ok(b.run([basic, basic, dodge]).ok);
  assert.equal(b.observe().inputs.basicAttack, '普攻第二段');
  assert.ok(b.run([basic, basic, basic]).ok);
  assert.equal(b.observe().resources.音律.value, 1);
  assert.ok(b.observe().states.includes(solo));
  const aerial = direct();
  assert.ok(aerial.run([heavy, basic, basic]).ok);
  assert.equal(aerial.observe().inputs.basicAttack, '普攻第四段');
  assert.ok(aerial.input('basicAttack').ok);
  assert.equal(aerial.observe().resources.音律.value, 1);
  assert.ok(aerial.run([jump, basic, input('swapOut'), input('swapIn')]).ok);
  assert.equal(aerial.observe().inputs.basicAttack, '空中攻击第二段');
  const counter = direct();
  assert.ok(counter.run([{ type: 'dodgeSuccess' }, basic]).ok);
  assert.equal(counter.observe().inputs.basicAttack, '普攻第四段');
  const entry = createBattle({ character, active: false, sequence: 0 });
  assert.ok(entry.input('intro').ok);
  assert.equal(entry.observe().resources.音律.value, 1);
  assert.equal(entry.observe().inputs.basicAttack, '普攻第三段');
  assert.ok(entry.input('resonanceSkill').ok);
  assert.equal(entry.observe().inputs.basicAttack, '普攻第二段');
});

test('第四段起手先给音律，影子各自完成原攻击，第三影替换最早创建者', () => {
  const b = direct({}, ['普攻第四段衔接']);
  const setup = [execute('普攻第四段·起手'), jump, basic, basic];
  assert.ok(b.run(setup).ok);
  assert.equal(b.observe().resources.音律.value, 1);
  assert.ok(b.observe().states.includes(one));
  assert.equal(b.observe().erosion, undefined);
  assert.ok(b.run(setup).ok);
  assert.ok(b.observe().states.includes(two));
  const first = b.run([tick(one)]);
  assert.ok(first.ok);
  assert.deepEqual(
    hit(first.events.flat()).map(e => e.damageId),
    [1407004010, 1407004020, 1407004030, 1407004040],
  );
  assert.equal(b.observe().erosion?.stacks, 1);
  assert.ok(b.observe().states.includes(solo));
  const second = b.run([tick(two)]);
  assert.ok(second.ok);
  assert.equal(b.observe().erosion?.stacks, 2);
  assert.equal(b.observe().buffs.filter(x => x.source === '音律独奏').length, 1);
  assert.ok(b.run(setup).ok);
  assert.ok(b.observe().states.includes(`${one}·普攻第四段`));
  assert.ok(b.observe().states.includes(`${two}·独奏`));
  assert.ok(b.run([expire(two)]).ok);
  assert.ok(!b.observe().states.includes(solo));
  assert.ok(b.run([tick(one)]).ok);
  assert.ok(b.observe().states.includes(solo));
  assert.ok(b.run([expire(one)]).ok);
  assert.ok(!b.observe().states.includes(solo));
  const before = b.observe();
  assert.equal(b.run([tick(one)]).ok, false);
  assert.deepEqual(b.observe(), before);
  const pending = direct({}, ['普攻第四段衔接']);
  assert.ok(pending.run([...setup, ...setup, ...setup]).ok);
  assert.equal(pending.observe().resources.音律.value, 3);
  assert.ok(pending.run([tick(one), tick(two)]).ok);
  assert.equal(pending.observe().erosion?.stacks, 2);
  assert.equal(pending.run([tick(one)]).ok, false);
});

test('E中断非四段攻击只生成静立影子，普通切出前台独奏转移且不叠加', () => {
  const b = direct();
  assert.ok(b.run([execute('普攻第一段·起手'), skill]).ok);
  assert.equal(b.observe().erosion?.stacks, 1);
  const shadow = b.run([tick(one)]);
  assert.ok(shadow.ok);
  assert.deepEqual(
    hit(shadow.events.flat()).map(e => e.damageId),
    [1407001010],
  );
  assert.ok(b.observe().states.includes(`${one}·静立`));
  assert.ok(!b.observe().states.includes(solo));
  assert.ok(b.run([basic, basic, basic, input('swapOut')]).ok);
  assert.ok(b.observe().states.includes(`${two}·独奏`));
  assert.ok(b.observe().states.includes(solo));
  const old = b.observe();
  assert.equal(b.run([tick(two)]).ok, false);
  assert.deepEqual(b.observe(), old);
  const noClone = direct();
  assert.ok(noClone.run([basic, dodge]).ok);
  assert.ok(!noClone.observe().states.includes(one));
});

test('重奏发射前取消和发射后保留，切出自动发射，末击才附风蚀', () => {
  const early = direct({ 音律: 3 });
  assert.ok(early.run([execute('重击·四拍重奏·起手'), burst]).ok);
  assert.equal(early.observe().resources.音律.value, 0);
  assert.equal(early.run([tick(note)]).ok, false);
  const late = direct({ 音律: 3 });
  assert.ok(late.run([execute('重击·四拍重奏·发射'), burst]).ok);
  const steps = Array.from({ length: 11 }, () => tick(note));
  const landed = late.run(steps);
  assert.ok(landed.ok);
  assert.deepEqual(
    hit(landed.events.flat()).map(e => e.damageId),
    [...Array<number>(10).fill(1407103010), 1407103011],
  );
  assert.equal(late.observe().erosion?.stacks, 1);
  assert.equal(late.observe().resources.四拍重奏剩余命中.value, 0);
  assert.equal(late.run([tick(note)]).ok, false);
  const exit = direct({ 音律: 3 });
  assert.ok(exit.run([execute('重击·四拍重奏·起手'), input('swapOut')]).ok);
  assert.equal(exit.observe().resources.四拍重奏剩余命中.value, 11);
  assert.ok(exit.run(steps).ok);
  assert.equal(exit.observe().erosion?.stacks, 1);
  const low = direct({ 音律: 2 });
  assert.equal(low.execute('重击·四拍重奏').ok, false);
  assert.ok(low.input('heavyAttack').ok);
});

test('演绎前台选色、错过、后台默认绿或沿最后颜色，20次结束或手动/切回终止', () => {
  for (const color of [undefined, '交响诗·主音·绿色', '交响诗·主音·黄色']) {
    const b = direct();
    assert.ok(b.input('liberation').ok);
    assert.equal(b.observe().resources.演绎剩余主音.value, 20);
    assert.ok(b.observe().states.includes(one) && b.observe().states.includes(two));
    assert.equal(b.run([tick(main)]).ok, false);
    assert.equal(b.input('heavyAttack').ok, false);
    assert.equal(b.input('jump').ok, false);
    if (color) assert.ok(b.execute(color).ok);
    assert.ok(b.input('swapOut').ok);
    const r = b.run([tick(main)]);
    assert.ok(r.ok);
    assert.equal(b.observe().resources.演绎剩余主音.value, color ? 18 : 19);
    if (color === '交响诗·主音·黄色') {
      assert.equal(b.observe().frazzle?.stacks, 2);
      assert.equal(b.observe().erosion, undefined);
    } else assert.equal(b.observe().erosion?.stacks, color ? 2 : 1);
    const remaining = b.observe().resources.演绎剩余主音.value;
    assert.ok(b.run(Array.from({ length: remaining }, () => tick(main))).ok);
    assert.equal(b.observe().resources.演绎剩余主音.value, 0);
    assert.ok(!b.observe().states.includes(recital) && !b.observe().states.includes(solo));
    assert.equal(b.run([tick(main)]).ok, false);
  }
  const skip = direct();
  assert.ok(
    skip.run([burst, execute('交响诗·主音·黄色'), execute('交响诗·主音·错过'), input('swapOut'), tick(main)]).ok,
  );
  assert.equal(skip.observe().resources.演绎剩余主音.value, 17);
  assert.equal(skip.observe().frazzle?.stacks, 2);
  assert.ok(skip.input('swapIn').ok);
  assert.equal(skip.observe().resources.演绎剩余主音.value, 0);
  const manual = direct();
  assert.ok(manual.run([burst, burst]).ok);
  assert.equal(manual.observe().resources.演绎剩余主音.value, 0);
  const natural = direct();
  assert.ok(natural.run([burst, expire(recital)]).ok);
  assert.ok(!natural.observe().states.includes(solo));
});

test('全链数条件：普攻增攻、抗打断状态、演绎团队增益、技能充能、无视防御、解放与六链附伤', () => {
  for (const sequence of [0, 1]) {
    const b = direct({}, [], sequence);
    const r = b.input('basicAttack');
    assert.ok(r.ok);
    assert.equal(mod(hit(r.events)[0], '故风的吟游序曲', 'attackPercent'), sequence ? 0.35 : undefined);
    assert.ok(b.input('resonanceSkill').ok);
    assert.equal(b.observe().states.includes('故风的吟游序曲·抗打断'), sequence === 1);
    assert.ok(b.run([basic, basic, execute('普攻第四段·起手'), { type: 'damageTaken' }]).ok);
    assert.equal(b.observe().states.includes('普攻第四段·待命中'), sequence === 1);
  }
  for (const sequence of [0, 2]) {
    const b = direct({}, [], sequence);
    const r = b.input('liberation');
    assert.ok(r.ok);
    assert.equal(mod(hit(r.events)[0], '四季的连奏之音', 'aeroBonus'), sequence ? 0.4 : undefined);
    assert.ok(b.run([burst]).ok);
    assert.ok(!b.observe().buffs.some(x => x.source === '四季的连奏之音'));
  }
  const three = direct({}, ['普攻第四段衔接'], 3);
  assert.ok(three.input('basicAttack').ok);
  assert.equal(three.observe().resources.音律.value, 2);
  assert.ok(three.run([skill, skill]).ok);
  assert.equal(three.observe().resources.谐律速奏次数.value, 0);
  const before = three.observe();
  assert.equal(three.input('resonanceSkill').ok, false);
  assert.deepEqual(three.observe(), before);
  assert.ok(three.run([ready('谐律速奏')]).ok);
  assert.equal(three.observe().resources.谐律速奏次数.value, 1);
  for (const sequence of [3, 4, 5, 6]) {
    const b = direct({ 音律: 3 }, [], sequence);
    const r = b.run([heavy, burst]);
    assert.ok(r.ok);
    for (const h of hit(r.events.flat())) {
      assert.equal(mod(h, '托卡塔与赋格', 'defenseIgnore'), sequence >= 4 ? 0.45 : undefined);
      assert.equal(
        mod(h, '献予长夏的永恒叙诗', 'liberationBonus'),
        sequence >= 5 && h.damageType === 'liberation' ? 0.4 : undefined,
      );
    }
  }
  for (const sequence of [5, 6]) {
    const b = direct({}, ['普攻第四段衔接'], sequence);
    const r = b.input('basicAttack');
    assert.ok(r.ok);
    const extra = hit(r.events).filter(e => e.action === '终曲未终');
    assert.equal(extra.length, sequence === 6 ? 1 : 0);
    if (extra.length) {
      assert.equal(extra[0].attackMultiplier, 2.2);
      assert.equal(extra[0].damageType, 'liberation');
    }
    assert.ok(b.input('jump').ok);
    assert.ok(!b.observe().states.includes('音律独奏状态'));
  }
  const shadow = direct({}, ['普攻第四段衔接'], 6);
  assert.ok(shadow.run([execute('普攻第四段·起手'), jump]).ok);
  const landed = shadow.run([tick(one)]);
  assert.ok(landed.ok);
  assert.equal(hit(landed.events.flat()).filter(e => e.action === '终曲未终').length, 1);
});

test('武器五档、条件不触发与命中后目标减抗，套装门槛及首位声骸去重', () => {
  for (let rank = 1; rank <= 5; rank++) {
    const c = templateCharacter(character);
    assert.ok(c?.weapon);
    c.weapon.resonanceLevel = rank;
    const build = prepareCombatant(c, battleTarget(character));
    assert.equal(
      build.panel.contributions.find(x => x.source === 'weapon_passive')?.value,
      [12, 15, 18, 21, 24][rank - 1],
    );
    const b = createBattle({ character, equipment: { weapon: 林间的咏叹调(rank) }, sequence: 0 });
    const first = b.input('basicAttack');
    assert.ok(first.ok);
    assert.equal(mod(hit(first.events)[0], reduction, 'aeroResistance'), undefined);
    const applied = b.input('resonanceSkill');
    assert.ok(applied.ok);
    assert.ok(hit(applied.events).every(e => mod(e, reduction, 'aeroResistance') === undefined));
    const triggered = b.input('basicAttack');
    assert.ok(triggered.ok);
    const damage = hit(triggered.events);
    assert.equal(mod(damage[0], '林间的咏叹调', 'aeroBonus'), [0.24, 0.3, 0.36, 0.42, 0.48][rank - 1]);
    assert.equal(mod(damage[0], reduction, 'aeroResistance'), undefined);
    assert.equal(mod(damage[1], reduction, 'aeroResistance'), -[0.1, 0.115, 0.13, 0.145, 0.16][rank - 1]);
    assert.ok(b.run([expire(reduction), expire('林间的咏叹调·气动')]).ok);
    const after = b.input('basicAttack');
    assert.ok(after.ok);
    assert.equal(mod(hit(after.events)[0], reduction, 'aeroResistance'), undefined);
    assert.equal(mod(hit(after.events)[0], '林间的咏叹调', 'aeroBonus'), undefined);
  }
  assert.equal(流云逝尽之空(4), undefined);
  for (const pieces of [4, 5]) {
    const b = createBattle({ character, sequence: 0, equipment: { sonata: 流云逝尽之空(pieces) } });
    assert.ok(b.input('basicAttack').ok);
    assert.deepEqual(b.observe().buffs, []);
    assert.ok(b.input('resonanceSkill').ok);
    assert.equal(b.observe().buffs.filter(x => x.source.startsWith('流云逝尽之空')).length, pieces === 5 ? 2 : 0);
    if (pieces === 5) {
      assert.ok(b.run([expire('流云逝尽之空')]).ok);
      assert.deepEqual(b.observe().buffs, []);
    }
  }
  for (let level = 1; level <= 5; level++) {
    const echo = 共鸣回响芙露德莉斯(level, character);
    near(echo.multiplier, [0.152, 0.1824, 0.2128, 0.2432, 0.2736][level - 1]);
    assert.equal(echo.additionalHits.length, 8);
    assert.equal(echo.lead[0].value, 0.1);
    assert.equal(共鸣回响芙露德莉斯(level, 1408).lead[0].value, 0.2);
  }
  const c = templateCharacter(character);
  assert.ok(c);
  c.echoes.items[0].slot = 1;
  c.echoes.items[1].slot = 0;
  const swapped = prepareCombatant(c, battleTarget(character));
  assert.equal(swapped.equipment.echo, undefined);
  assert.deepEqual(swapped.panel.leadBonuses, []);
  assert.equal(swapped.setup.aeroBonus, 0.7);
});

test('风主延奏扩容、夏空后台绿音及和声引风放大真实风蚀，队友享套装与专武减抗', () => {
  const team = createTeam([{ character: 1408 }, { character }, { character: 1507 }]);
  assert.ok(team.swap(character, 'intro').ok);
  assert.equal(team.observe(character).erosion?.stacks, 1);
  assert.equal(team.observe(character).erosion?.limit, 6);
  assert.ok(team.act(burst).ok);
  assert.ok(team.swap(1408, 'intro').ok);
  for (let i = 0; i < 5; i++) assert.ok(team.tick(character, main).ok);
  const state = team.observe(1408);
  assert.equal(state.erosion?.stacks, 6);
  assert.equal(state.erosion?.source, character);
  const attack = team.act(basic);
  assert.ok(attack.ok);
  const h = hit(attack.events)[0];
  assert.equal(mod(h, '音律独奏', 'aeroBonus'), 0.24);
  assert.equal(mod(h, '流云逝尽之空', 'aeroBonus'), 0.15);
  assert.equal(mod(h, reduction, 'aeroResistance'), -0.1);
  assert.equal(mod(h, '林间的咏叹调', 'aeroBonus'), undefined);
  assert.ok(team.tick(character, '风蚀效应').ok);
  const amplified = team.trace.at(-1);
  assert.ok(amplified);
  const wind = amplified.events.find(e => e.type === 'erosionDamage');
  assert.ok(wind?.type === 'erosionDamage');
  assert.equal(wind.stacks, 6);
  assert.ok(wind.modifiers.some(m => m.source === '和声引风' && m.value === 1));
  assert.ok(wind.modifiers.some(m => m.source === reduction && m.value === -0.1));
  const first = settleCharacterDamage(character, [amplified.events]);
  assert.ok(team.expire(1408, '和声引风').ok);
  assert.ok(team.tick(character, '风蚀效应').ok);
  const ordinary = team.trace.at(-1);
  assert.ok(ordinary);
  const second = settleCharacterDamage(character, [ordinary.events]);
  assert.ok(first.totalExpected !== null && second.totalExpected !== null);
  near(first.totalExpected, 2 * second.totalExpected);
  assert.ok(team.expire(1408, '流风回响').ok);
  assert.ok(team.expire(1408, '流风回响·风蚀上限').ok);
  assert.equal(team.observe(character).erosion?.stacks, 3);
  assert.ok(team.expire(character, '流云逝尽之空').ok);
  assert.ok(team.expire(1408, reduction).ok);
  const returned = team.swap(character, 'normal');
  assert.ok(returned.ok);
  assert.ok(!team.observe(character).states.includes(recital));
  assert.ok(!team.observe(character).states.includes(solo));
});

test('黄音与赞妮瞬结归属、焰光回复及余烬，风主转换保留余烬且黄音不触发风蚀装备', () => {
  const team = createTeam([{ character }, { character: 1507 }, { character: 1408 }]);
  assert.ok(team.act(burst).ok);
  assert.ok(team.act(execute('交响诗·主音·黄色')).ok);
  assert.equal(team.observe(1507).resources.焰光.value, 5);
  assert.equal(team.observe(1507).ember?.stacks, 1);
  assert.equal(team.observe(character).frazzle, undefined);
  assert.ok(!team.observe(character).buffs.some(b => b.source === '流云逝尽之空'));
  assert.equal(team.observe(character).equipment?.stacks[weaponBonusKey], undefined);
  assert.ok(team.swap(1507, 'intro').ok);
  for (let i = 0; i < 9; i++) assert.ok(team.tick(character, main).ok);
  assert.equal(team.observe(1507).resources.焰光.value, 50);
  assert.equal(team.observe(1507).ember?.stacks, 10);
  assert.equal(team.observe(1507).equipment?.stacks[critKey], 1);
  const instant = team.trace.flatMap(s => s.events).filter(e => e.type === 'frazzleDamage');
  assert.equal(instant.length, 10);
  assert.ok(instant.every(e => e.source === 1507 && e.origin === character && e.immediate && e.stacks === 1));
  assert.ok(team.act(basic).ok);
  assert.equal(team.observe(1507).equipment?.stacks[spectroKey], 1);
  assert.ok(team.swap(1408, 'normal').ok);
  assert.ok(team.act(skill).ok);
  assert.ok(team.act(skill).ok);
  assert.equal(team.observe(1408).ember?.stacks, 10);
  assert.equal(team.observe(1408).erosion, undefined);
  assert.equal(team.observe(1408).frazzle, undefined);
  const conversion = team.trace.flatMap(s => s.events).filter(e => e.type === 'conversion');
  assert.equal(conversion.length, 0);
  const ownerEvents = team.trace.filter(s => s.character === 1507).map(s => s.events);
  assert.deepEqual(settleCharacterDamage(1507, ownerEvents).unresolved, []);
});

test('演绎进行时禁止声骸与普通动作，拒绝和两次回放隔离', async () => {
  const t = combatTool(toolText('zh'));
  const r = await t.execute({ character, steps: [burst, execute('共鸣回响·芙露德莉斯')] });
  assert.equal(r.ok, false);
  assert.equal(r.state.equipment?.charges, 1);
  assert.equal(r.state.resources.演绎剩余主音.value, 20);
  const q = await t.execute({ character });
  assert.equal(q.state.resources.演绎剩余主音.value, 0);
  assert.ok(!q.state.states.includes(recital));
});
