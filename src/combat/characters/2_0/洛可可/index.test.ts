import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createBattle,
  createTeam,
  prepareTemplate,
  settleCharacterDamage,
  type BattleEvent,
  type Input,
} from '../../../index.ts';
import { prepareCombatant } from '../../../builds/combatant.ts';
import { templateCharacter } from '../../../builds/templates.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { 悲喜剧 } from '../../../weapons/臂铠/悲喜剧/index.ts';
import { 梦魇无常凶鹭 } from '../../../echoes/梦魇·无常凶鹭/index.ts';
import { 幽夜隐匿之帷 } from '../../../sonatas/幽夜隐匿之帷/index.ts';
import { rates, hitEnergy } from './data.ts';

const character = 1606;
const input = (input: Input) => ({ type: 'input' as const, input });
const execute = (action: string) => ({ type: 'execute' as const, action });
const expire = (state: string) => ({ type: 'stateExpired' as const, state });
const ready = (group: string) => ({ type: 'cooldownReady' as const, group });
const basic = input('basicAttack');
const heavy = input('heavyAttack');
const skill = input('resonanceSkill');
const burst = input('liberation');
const outro = execute('掌声鼓励');
const echo = execute('梦魇·无常凶鹭');
const hits = (events: readonly BattleEvent[]) => events.filter(e => e.type === 'hit');
const ids = (events: readonly BattleEvent[]) => hits(events).map(e => e.damageId);
const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
const tool = combatTool(toolText('zh'));
const videoSteps = [input('intro'), basic, skill, basic, basic, basic, burst, echo, outro];
const passiveNames = ['沉浸式演出', '无尽引力珍奇箱'];

test('公开工具默认模板、逐槽配装、快速回路和全命中伤害回放', async () => {
  const q = await tool.execute({ character });
  const build = q.build;
  assert.equal(build?.source, 'template');
  assert.equal(build.sequence, 0);
  assert.deepEqual(build.weapon, { id: 21040026, level: 90, breach: 6, rank: 1 });
  assert.deepEqual(build.passives, passiveNames);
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
      [...crit, ['重击伤害加成', '8.6%']],
      [...crit, ['重击伤害加成', '8.6%']],
      [...crit, ['攻击', '8.6%']],
      [...crit, ['攻击', '8.6%']],
    ],
  );
  assert.ok(build.slots?.every(slot => slot.sonata?.id === 12 && slot.level === 25 && slot.quality === 5));
  assert.equal(build.equipment.echo?.id, 6000087);
  assert.equal(build.panel.stats.共鸣效率, 100);
  assert.equal(build.setup.attack, 2054);
  assert.equal(build.setup.critRate, 0.698);
  assert.equal(build.setup.critDamage, 2.91);
  assert.equal(build.setup.havocBonus, 0.7);
  assert.equal(build.setup.typeBonus?.heavy, 0.172);
  assert.deepEqual(build.panel.leadBonuses, [
    { stat: '湮灭伤害加成', value: 12 },
    { stat: '重击伤害加成', value: 12 },
  ]);
  assert.deepEqual(build.panel.excluded, []);
  assert.ok(q.catalog?.some(x => x.action === '普攻第一段' && x.amount === 19 && x.confidence === 'estimated'));
  const r = await tool.execute({ character, active: false, steps: videoSteps });
  assert.ok(r.ok);
  assert.deepEqual(
    r.trace.slice(0, 6).map(t => t.resources.想象力),
    [100, 200, 300, 200, 100, 0],
  );
  assert.deepEqual(
    r.trace.slice(3, 6).map(t => t.damageIds),
    [[1606012001], [1606012002], [1606012003]],
  );
  assert.equal(r.damage?.unresolved.length, 0);
  assert.equal(r.damage?.hits.length, 28);
  assert.ok(r.damage.totalExpected !== null);
  near(r.damage.totalExpected, 190642.11979500295);
  assert.equal(r.trace[8].hits?.[0].type, 'outroHit');
  assert.equal(r.trace[8].hitSources?.[0], '幽夜隐匿之帷');
  assert.equal(r.damage.hits.at(-1)?.input.multiplier, 4.8);
  const liberation = r.damage.hits.find(h => h.event.action === '即兴喜剧，开场');
  assert.ok(liberation);
  near(liberation.input.attribute, 2054 + 962 * 0.2 + 198);
  near(liberation.input.bonus ?? 0, 0.7 + 0.172 + 0.12 + 0.12 + 0.48);
  assert.equal(r.state.resources.想象力.value, 0);
  for (const hit of r.damage.hits) {
    if (hit.event.type !== 'hit') continue;
    assert.equal(hit.skillLevel, 10);
    assert.ok(hit.event.damageId !== undefined);
    const rate = (rates as Record<number, Record<number, readonly number[]>>)[hit.event.node][hit.event.damageId][9];
    near(hit.input.multiplier, rate / 10000);
    assert.ok(hit.event.damageId in hitEnergy);
  }
  assert.deepEqual(r, await tool.execute({ character, active: false, steps: videoSteps }));
  await assert.rejects(tool.execute({ character, saved: {} }));
});

test('普攻、切入、闪反、下落资源估测，封顶和清空恢复确定性', () => {
  const b = createBattle({ character, sequence: 0 });
  const r = b.run([basic, basic, basic, basic]);
  assert.ok(r.ok);
  assert.deepEqual(r.events.map(ids), [
    [1606001001],
    [1606002001, 1606002001, 1606002001],
    [1606003001, 1606003001, 1606003003],
    [1606004002, 1606004002],
  ]);
  assert.equal(r.state.resources.想象力.value, 201);
  assert.equal(r.state.resources.想象力.confidence, 'estimated');
  assert.equal(r.estimates.length, 3);
  assert.ok(b.run([skill, basic, basic, basic]).ok);
  assert.equal(b.observe().resources.想象力.confidence, 'confirmed');
  assert.equal(b.observe().resources.想象力.value, 0);
  const swapped = createBattle({ character, sequence: 0, active: false });
  assert.ok(swapped.run([input('swapIn')]).ok);
  assert.equal(swapped.observe().inputs.basicAttack, '普攻第三段');
  assert.equal(swapped.observe().resources.想象力.value, 33);
  assert.ok(swapped.run([{ type: 'dodgeSuccess' }, basic]).ok);
  assert.equal(swapped.observe().inputs.basicAttack, '普攻第三段');
  assert.equal(swapped.observe().resources.想象力.value, 72);
  assert.ok(swapped.run([input('jump'), basic]).ok);
  assert.equal(swapped.observe().resources.想象力.value, 110);
});

test('蓄力耐力耗尽仍可继续，重击在命中回路前检查起飞门槛', () => {
  const empty = createBattle({ character, sequence: 0, stamina: 0 });
  assert.ok(empty.run([execute('重击蓄力2秒')]).ok);
  assert.equal(empty.observe().resources.想象力.value, 200);
  assert.equal(empty.observe().stamina, 0);
  const before = empty.observe();
  assert.equal(empty.run([heavy]).ok, false);
  assert.deepEqual(empty.observe(), before);
  const short = createBattle({ character, sequence: 0, stamina: 40 });
  assert.ok(short.run([execute('重击蓄力0.5秒'), heavy]).ok);
  assert.equal(short.observe().resources.想象力.value, 150);
  assert.equal(short.observe().states.includes('飞跃幻想'), false);
  assert.equal(short.observe().stamina, 22.5);
  assert.ok(short.run([heavy]).ok);
  assert.equal(short.observe().resources.想象力.value, 250);
  assert.equal(short.observe().states.includes('飞跃幻想'), true);
  assert.equal(short.observe().inputs.basicAttack, '普攻·幻想照进现实第一段');
  assert.ok(short.run([basic, basic]).ok);
  assert.equal(short.observe().inputs.basicAttack, '普攻第一段');
  assert.equal(short.observe().resources.想象力.value, 50);
});

test('取消、落地和切回窗口保持正确选招与资源', () => {
  const b = createBattle({ character, sequence: 0, resources: { 想象力: 200 } });
  assert.ok(b.run([execute('高难度设计·闪避取消')]).ok);
  assert.equal(b.observe().resources.resonance.value, 0);
  assert.equal(b.observe().actions.幻想照进现实·闪避取消?.type, 'not_applicable');
  assert.ok(b.run([basic, execute('幻想照进现实·闪避取消')]).ok);
  assert.equal(b.observe().inputs.basicAttack, '普攻·幻想照进现实第二段');
  assert.equal(b.observe().resources.想象力.value, 200);
  assert.ok(b.run([input('swapOut'), execute('飞跃幻想切回'), basic, basic]).ok);
  assert.equal(b.observe().resources.想象力.value, 0);
  const missed = createBattle({ character, sequence: 0, resources: { 想象力: 100 } });
  assert.ok(missed.run([execute('重击·闪避取消')]).ok);
  assert.equal(missed.observe().resources.想象力.value, 100);
  assert.ok(missed.run([input('land')]).ok);
  assert.equal(missed.observe().states.includes('飞跃幻想'), false);
  const lost = createBattle({ character, sequence: 0 });
  assert.ok(lost.run([skill, input('swapOut'), expire('飞跃幻想切回窗口')]).ok);
  assert.equal(lost.run([execute('飞跃幻想切回')]).ok, false);
  assert.ok(lost.run([input('swapIn')]).ok);
  assert.equal(lost.observe().inputs.basicAttack, '普攻第三段');
});

test('各链资源、叠层、双暴、倍率和六链构筑现实独立到期', () => {
  const b = createBattle({ character, active: false, sequence: 6, critRate: 0.55, passives: passiveNames });
  const r = b.run([input('intro'), burst, skill, basic, basic, basic, basic, basic]);
  assert.ok(r.ok);
  assert.equal(r.events[1].filter(e => e.type === 'buff').find(e => e.stat === 'attackFlat')?.value, 150);
  assert.deepEqual(r.events.slice(3).map(ids), [[1606012010], [1606012011], [1606012012], [1606012013], [1606012013]]);
  assert.deepEqual(
    r.events.slice(3, 6).map(events => events.filter(e => e.type === 'buff').find(e => e.stat === 'havocBonus')?.value),
    [0.1, 0.2, 0.4],
  );
  assert.ok(
    r.events
      .slice(3, 6)
      .every(events => hits(events)[0].modifiers.some(m => m.stat === 'defenseIgnore' && m.value === 0.6)),
  );
  assert.ok(!hits(r.events[6])[0].modifiers.some(m => m.stat === 'defenseIgnore'));
  assert.equal(r.state.resources.想象力.value, 0);
  assert.ok(b.run([expire('飞吧，乘着金色的翅膀'), expire('海萤石闪烁着微弱光芒'), input('land')]).ok);
  assert.equal(b.observe().resources.海萤石层数.value, 0);
  assert.ok(!b.observe().buffs.some(m => m.source === '海萤石闪烁着微弱光芒'));
  assert.ok(b.run([execute('重击蓄力1秒'), heavy]).ok);
  assert.equal(b.record().steps.at(-1)?.type, 'input');
  const zero = createBattle({ character, sequence: 0, resources: { 想象力: 100 }, critRate: 0.5 });
  assert.ok(zero.run([burst, skill, basic, basic]).ok);
  assert.equal(zero.observe().inputs.basicAttack, '普攻第一段');
  assert.ok(!zero.observe().buffs.some(m => m.stat === 'attackFlat' || m.stat === 'havocBonus'));
  const low = createBattle({ character, sequence: 6, critRate: 0.8 });
  assert.ok(low.run([burst, skill, basic, basic]).ok);
  assert.equal(low.observe().inputs.basicAttack, '普攻第一段');
  assert.equal(low.observe().buffs.find(m => m.stat === 'attackFlat')?.value, 200);
});

test('解放固定攻击快照与阈值，队友平铺攻击、延奏、珍奇箱、到期及普通切换', () => {
  const team = createTeam([{ character }, { character: 1604 }, { character: 1204, sequence: 2 }]);
  assert.ok(team.act(burst).ok);
  assert.ok(team.swap(1604, 'intro').ok);
  const attack = team.act(basic);
  assert.ok(attack.ok);
  const hit = hits(attack.events).find(h => h.source === 1604);
  assert.ok(hit);
  const [damage] = settleCharacterDamage(1604, [[hit]]).hits;
  near(damage.input.amplification ?? 0, 0.45);
  assert.ok(hit.modifiers.some(m => m.stat === 'havocBonus' && m.value === 0.15));
  assert.ok(hit.modifiers.some(m => m.stat === 'attackFlat' && m.value === 198));
  assert.ok(team.expire(character, '即兴喜剧，开场').ok);
  const next = team.act(basic);
  assert.ok(next.ok && !hits(next.events)[0].modifiers.some(m => m.stat === 'attackFlat'));
  assert.ok(team.swap(1204, 'normal').ok);
  assert.ok(team.swap(1604, 'normal').ok);
  assert.ok(team.act(execute('珍奇箱')).ok === false);
  assert.ok(team.act(basic).ok);
  assert.ok(team.expire(1604, '幽夜隐匿之帷').ok);
  const party = createTeam([{ character }, { character: 1204, sequence: 2 }, { character: 1604 }]);
  assert.ok(party.swap(1204, 'intro').ok);
  const box = party.act(execute('珍奇箱'));
  assert.ok(box.ok);
  assert.ok(box.events.some(e => e.type === 'resource' && e.source === 'fixed:虚伪的赞美诗'));
  assert.ok(box.events.some(e => e.type === 'cast' && e.echoCast));
  const boxDamage = settleCharacterDamage(1204, [box.events]);
  assert.equal(boxDamage.totalExpected, 100);
  assert.equal(boxDamage.additional[0].event.type, 'toolDamage');
  assert.ok(!party.act(execute('珍奇箱')).ok);
  const absent = createTeam([{ character, sequence: 0, passives: [] }, { character: 1204 }, { character: 1604 }]);
  assert.ok(absent.swap(1204, 'intro').ok);
  assert.ok(!absent.act(execute('珍奇箱')).ok);
});

test('悲喜剧精炼1至5、施放触发、到期、失败无触发', () => {
  for (const rank of [1, 2, 3, 4, 5]) {
    const c = templateCharacter(character);
    assert.ok(c?.weapon);
    c.weapon.resonanceLevel = rank;
    const build = prepareCombatant(c, { enemyLevel: 100, havocResistance: 0.1 });
    const bonus = [0.48, 0.6, 0.72, 0.84, 0.96][rank - 1];
    assert.equal(
      build.panel.contributions.find(x => x.source === 'weapon_passive' && x.stat === '攻击')?.value,
      [12, 15, 18, 21, 24][rank - 1],
    );
    assert.equal(build.equipment.weapon?.value, bonus);
    assert.equal(build.panel.contributions.find(x => x.source === 'weapon' && x.stat === '攻击')?.value, 587.5);
    assert.equal(build.panel.contributions.find(x => x.source === 'weapon' && x.stat === '暴击')?.value, 24.3);
    const b = createBattle({ character, active: false, sequence: 0, equipment: { weapon: 悲喜剧(rank) } });
    const r = b.run([input('intro'), heavy, basic, basic, expire('悲喜剧'), burst, skill, basic]);
    assert.ok(r.ok);
    assert.ok(hits(r.events[1])[0].modifiers.some(m => m.source === '悲喜剧' && m.value === bonus));
    assert.ok(!hits(r.events[5])[0].modifiers.some(m => m.source === '悲喜剧'));
    assert.ok(hits(r.events[7])[0].modifiers.some(m => m.source === '悲喜剧' && m.value === bonus));
    const snapshot = b.observe();
    assert.equal(b.run([skill]).ok, false);
    assert.deepEqual(b.observe(), snapshot);
  }
});

test('梦魇无常凶鹭等级与逐击回能、首位去重、冷却及套装门槛和换装', async () => {
  for (const level of [1, 2, 3, 4, 5]) {
    const b = createBattle({ character, sequence: 0, equipment: { echo: 梦魇无常凶鹭(level) } });
    const r = b.run([echo]);
    assert.ok(r.ok);
    const echoHits = r.events[0].filter(e => e.type === 'echoHit');
    assert.equal(echoHits.length, 10);
    assert.ok(
      echoHits.every(
        h =>
          h.damageId === 28001901 &&
          h.skillLevel === level &&
          h.attackMultiplier === [0.225, 0.27, 0.315, 0.36, 0.405][level - 1],
      ),
    );
    near(r.state.resources.resonance.value, 5.6);
    const snapshot = b.observe();
    assert.ok(!b.run([echo]).ok);
    assert.deepEqual(b.observe(), snapshot);
    assert.ok(b.run([ready('梦魇·无常凶鹭'), echo]).ok);
    near(b.observe().resources.resonance.value, 11.2);
  }
  for (const count of [1, 2, 4, 5]) {
    const c = templateCharacter(character);
    assert.ok(c);
    c.echoes.items.slice(count).forEach(slot => {
      slot.sonata = { id: 8, name: '轻云出月', pieces: 5 - count };
    });
    c.echoes.items.slice(0, count).forEach(slot => {
      assert.ok(slot.sonata);
      slot.sonata.pieces = count;
    });
    const build = prepareCombatant(c, { enemyLevel: 100, havocResistance: 0.1 });
    near(build.setup.havocBonus ?? 0, count >= 2 ? 0.7 : 0.6);
    assert.equal(build.equipment.sonata?.id === 12, count === 5);
    const b = createBattle({ character, sequence: 0, equipment: { sonata: 幽夜隐匿之帷(count) } });
    const r = b.run([outro]);
    assert.ok(r.ok);
    assert.equal(r.events[0].filter(e => e.type === 'outroHit').length, count === 5 ? 1 : 0);
  }
  const compare = await tool.execute({
    character,
    active: false,
    steps: videoSteps,
    compareEcho: { slot: 2, sonataId: 8 },
  });
  assert.ok(compare.comparison?.ok && compare.comparison.total);
  assert.ok((compare.comparison.steps.at(-1)?.expected.delta ?? 0) < 0);
  assert.equal(compare.comparison.steps.at(-1)?.expected.after, 0);
  const build = prepareTemplate(character);
  const swapped = templateCharacter(character);
  assert.ok(build && swapped);
  [swapped.echoes.items[0].slot, swapped.echoes.items[1].slot] = [1, 0];
  const changed = prepareCombatant(swapped, { enemyLevel: 100, havocResistance: 0.1 });
  assert.ok(!changed.equipment.echo);
  assert.deepEqual(changed.panel.leadBonuses, []);
  assert.equal(build.setup.havocBonus, changed.setup.havocBonus);
});

test('非湮灭装备者的套装延奏仍使用湮灭两件加成与实际抗性', () => {
  const c = templateCharacter(1203);
  assert.ok(c);
  for (const slot of c.echoes.items) slot.sonata = { id: 12, name: '幽夜隐匿之帷', pieces: 5 };
  const build = prepareCombatant(c, { enemyLevel: 100, fusionResistance: 0.2, havocResistance: 0.3 });
  assert.equal(build.setup.havocBonus, 0.22);
  const b = createBattle({ character: 1203, equipment: build.equipment, sequence: 0 });
  const r = b.run([execute('热场')]);
  assert.ok(r.ok);
  const damage = settleCharacterDamage(1203, r.events, build.setup);
  const hit = damage.hits.find(h => h.event.action === '幽夜隐匿之帷');
  assert.ok(hit);
  assert.equal(hit.input.multiplier, 4.8);
  assert.equal(hit.input.resistance, 0.3);
  assert.equal(hit.input.bonus, 0.22);
  const original = prepareTemplate(1203);
  assert.ok(original);
  assert.throws(
    () =>
      settleCharacterDamage(1203, [], { ...original.setup, enemy: { ...original.setup.enemy, havocResistance: 0.3 } }),
    /invalid_resistance/,
  );
});

test('守岸人星域参与解放暴击快照，后续星域到期不回溯固定攻击', () => {
  const t = createTeam([
    { character: 1505, sequence: 0, energyRegen: 2.3 },
    { character, sequence: 0, critRate: 0.55 },
    { character: 1604 },
  ]);
  assert.ok(t.act(burst).ok);
  assert.ok(t.swap(character, 'intro').ok);
  const r = t.act(burst);
  assert.ok(r.ok);
  assert.equal(r.events.filter(e => e.type === 'buff').find(e => e.stat === 'attackFlat')?.value, 165);
  assert.ok(t.expire(1505, '浅析星域').ok);
  assert.ok(t.act(basic).ok);
  const result = t.act(skill);
  assert.ok(result.ok && hits(result.events)[0].modifiers.some(m => m.stat === 'attackFlat' && m.value === 165));
  assert.ok(t.expire(character, '即兴喜剧，开场').ok);
  assert.ok(!t.observe(character).buffs.some(b => b.stat === 'attackFlat'));
});

test('四链倍率窗口单独到期，五链只提高指定重击和解放，固有技能可关闭', () => {
  const b = createBattle({ character, sequence: 5, resources: { 想象力: 100 }, passives: [] });
  const r = b.run([burst, heavy, basic, basic, skill, basic, expire('千万“奇藏”于箱中汇聚')]);
  assert.ok(r.ok);
  assert.deepEqual(ids(r.events[0]), [1606010004, 1606010004, 1606010004]);
  assert.deepEqual(ids(r.events[1]), [1606006002]);
  assert.deepEqual(ids(r.events[2]), [1606012001]);
  assert.deepEqual(ids(r.events[5]), [1606012010]);
  assert.ok(!r.events.flat().some(e => e.type === 'buff' && e.source === '沉浸式演出'));
  const later = b.run([basic]);
  assert.ok(later.ok);
  assert.deepEqual(ids(later.events[0]), [1606012002]);
  assert.ok(!later.state.states.includes('构筑现实可用'));
});

test('公开估测历史及手填暴击阈值、主词条比较保留解放快照', async () => {
  const r = await tool.execute({ character, sequence: 0, critRate: 0.6, steps: [basic, heavy] });
  assert.ok(r.ok);
  assert.ok(r.estimates.some(x => x.action === '普攻第一段'));
  assert.equal(r.trace[1].estimatedResource, '想象力');
  assert.equal(r.state.resources.想象力.confidence, 'estimated');
  const manual = await tool.execute({ character, sequence: 0, critRate: 0.6, steps: [burst] });
  assert.equal(manual.state.buffs.find(b => b.stat === 'attackFlat')?.value, 100);
  const compared = await tool.execute({
    character,
    active: false,
    steps: videoSteps,
    compareEcho: { slot: 2, mainStat: '攻击' },
  });
  assert.ok(compared.comparison?.total);
  const before = compared.damage?.hits.find(h => h.event.action === '即兴喜剧，开场');
  const after = compared.comparison.steps.find(s => s.action === '即兴喜剧，开场');
  assert.ok(before && after);
  near(after.hits[0].afterAttribute - before.input.attribute, compared.comparison.panel.攻击.delta);
});
