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
import { 死与舞 } from '../../../weapons/佩枪/死与舞/index.ts';
import { 异构武装 } from '../../../echoes/异构武装/index.ts';
import { 凌冽决断之心 } from '../../../sonatas/凌冽决断之心/index.ts';
import { rates, hitEnergy } from './data.ts';

const character = 1107;
const input = (input: Input) => ({ type: 'input' as const, input });
const execute = (action: string) => ({ type: 'execute' as const, action });
const expiry = (state: string) => ({ type: 'stateExpired' as const, state });
const ready = (group: string) => ({ type: 'cooldownReady' as const, group });
const basic = input('basicAttack');
const heavy = input('heavyAttack');
const skill = input('resonanceSkill');
const burst = input('liberation');
const dodgeSuccess = { type: 'dodgeSuccess' as const };
const echo = execute('异构武装');
const hits = (events: readonly BattleEvent[]) => events.filter(e => e.type === 'hit');
const ids = (events: readonly BattleEvent[]) => hits(events).map(e => e.damageId);
const tool = combatTool(toolText('zh'));
const videoSteps = [
  input('intro'),
  skill,
  skill,
  basic,
  basic,
  basic,
  basic,
  basic,
  heavy,
  echo,
  burst,
  basic,
  burst,
  basic,
  burst,
  burst,
  echo,
  execute('致辞'),
];

test('公开工具默认配装、视频爆发核心及全命中回放', async () => {
  const q = await tool.execute({ character });
  const build = q.build;
  assert.equal(build?.source, 'template');
  assert.deepEqual(build.weapon, { id: 21030016, level: 90, breach: 6, rank: 1 });
  assert.equal(build.sequence, 0);
  assert.equal(build.equipment.echo?.id, 6000083);
  assert.deepEqual(build.passives, ['无瑕净度', '艺术至上']);
  assert.deepEqual(
    build.slots?.map(slot => [slot.cost, ...slot.mainStats.map(stat => stat.value)]),
    [
      [4, '22%', '150'],
      [3, '30%', '100'],
      [3, '30%', '100'],
      [1, '18%', '2280'],
      [1, '18%', '2280'],
    ],
  );
  assert.ok(build.slots?.every(slot => slot.sonata?.id === 10 && slot.level === 25 && slot.quality === 5));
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
  assert.equal(build.setup.attack, 2054);
  assert.equal(build.setup.critRate, 0.755);
  assert.equal(build.setup.critDamage, 3.03);
  assert.equal(build.setup.glacioBonus, 0.6);
  assert.equal(build.setup.typeBonus?.resonanceSkill, 0.292);
  assert.equal(build.panel.stats.共鸣效率, 100);
  assert.deepEqual(build.panel.excluded, []);
  assert.deepEqual(build.panel.leadBonuses, [
    { stat: '冷凝伤害加成', value: 12 },
    { stat: '共鸣技能伤害加成', value: 12 },
  ]);
  const r = await tool.execute({ character, active: false, steps: videoSteps });
  assert.ok(r.ok);
  assert.deepEqual(
    r.trace.map(t => t.action),
    [
      '入冬叹调',
      '暴力美学',
      '示我璀璨',
      '空中攻击',
      '空中攻击·礼节性问候',
      '普攻·必要性手段第一段',
      '普攻·必要性手段第二段',
      '普攻·必要性手段第三段',
      '重击·末路见行',
      '异构武装',
      '新浪潮时代',
      '死兆',
      '死兆',
      '死兆',
      '死兆',
      '致死以终',
      '异构武装',
      '致辞',
    ],
  );
  assert.equal(r.trace[2].resources.灵萃, 90);
  assert.equal(r.trace[7].resources.灵萃, 120);
  assert.deepEqual(r.trace[9].damageIds, [28001401]);
  assert.deepEqual(r.trace[16].damageIds, [28001402]);
  assert.deepEqual(r.trace[17].damageIds, [110708501]);
  assert.ok(r.trace.slice(10, 16).every(t => t.damageType === 'resonanceSkill'));
  assert.ok(r.trace[15].effects.some(e => e.type === 'cooldown' && e.group === '异构武装' && !e.active));
  assert.ok(r.damage?.totalExpected && Math.abs(r.damage.totalExpected - 538006.2628467664) < 0.001);
  assert.equal(r.damage.hits.length, 50);
  assert.deepEqual(r.damage.unresolved, []);
  assert.equal(r.state.resources.镜向箔.value, 0);
  assert.equal(r.state.resources.灵萃.value, 0);
  assert.equal(r.state.resources.resonance.value, 25.62);
  assert.deepEqual(r.state.states, []);
  for (const { event, input: damageInput } of r.damage.hits) {
    if (event.type === 'hit' && event.damageId !== undefined) {
      const table: Record<number, Record<number, readonly number[]>> = rates;
      assert.equal(damageInput.multiplier, (table[event.node][event.damageId][9] / 10000) * (event.rateScale ?? 1));
      assert.ok(Object.hasOwn(hitEnergy, event.damageId));
    }
  }
  const skillHit = r.damage.hits.find(h => h.event.action === '死兆');
  assert.ok(skillHit);
  assert.equal(skillHit.input.defenseIgnore, 0.18);
  assert.equal(skillHit.event.modifiers.filter(m => m.source === '异构武装').length, 2);
  const echoHit = r.damage.hits.find(h => h.event.type === 'echoHit');
  assert.ok(echoHit);
  assert.equal(echoHit.input.resistance, 0.1);
  assert.equal(echoHit.event.modifiers.filter(m => m.source === '异构武装').length, 1);
});

test('普通、强化普攻与晶质收支；过期清空；普通重击耐力失败不改状态', () => {
  const b = createBattle({ character, sequence: 0, stamina: 24 });
  const before = b.observe();
  assert.equal(b.run([heavy]).ok, false);
  assert.deepEqual(b.observe(), before);
  const r = b.run([basic, basic, basic, basic, basic]);
  assert.ok(r.ok);
  assert.deepEqual(r.events.map(ids), [
    [110700101],
    [110700201, 110700202, 110700203],
    [110701101],
    [110701201, 110701202],
    [110701301, 110701302, 110701303, 110701304, 110701305],
  ]);
  assert.equal(r.state.resources.灵萃.value, 30);
  assert.equal(r.state.resources.可塑晶质.value, 0);
  assert.equal(r.state.inputs.basicAttack, '普攻第一段');
  assert.ok(b.run([basic, basic, basic, expiry('可塑晶质')]).ok);
  assert.equal(b.observe().resources.灵萃.value, 40);
  assert.equal(b.observe().resources.可塑晶质.value, 0);
  assert.equal(b.observe().inputs.basicAttack, '普攻第一段');
  assert.equal(b.run([expiry('可塑晶质')]).ok, false);
  const plunge = createBattle({ character, sequence: 0, resources: { 可塑晶质: 3 }, states: ['可塑晶质', '空中'] });
  assert.ok(plunge.run([basic, expiry('可塑晶质'), basic]).ok);
  assert.equal(plunge.observe().resources.可塑晶质.value, 3);
  assert.equal(plunge.observe().resources.灵萃.value, 0);
});

test('成功闪避获得晶质，溢出记账；反击消耗一颗接必要性手段第二段；解放期间禁回', async () => {
  const b = createBattle({ character, sequence: 0, resources: { 可塑晶质: 5 }, states: ['可塑晶质'] });
  const neutral = b.run([input('dodge')]);
  assert.ok(neutral.ok);
  assert.equal(neutral.state.resources.可塑晶质.value, 5);
  const r = b.run([dodgeSuccess, basic, basic]);
  assert.ok(r.ok);
  assert.deepEqual(r.events.slice(1).map(ids), [
    [110700401, 110700402],
    [110701201, 110701202],
  ]);
  const load = r.events[0].find(e => e.type === 'resource' && e.resource === '可塑晶质');
  assert.ok(load?.type === 'resource');
  assert.deepEqual([load.amount, load.overflow, load.after.value, load.source], [3, 2, 6, 'gain:dodgeSuccess']);
  assert.equal(r.state.resources.可塑晶质.value, 4);
  assert.equal(r.state.resources.灵萃.value, 20);
  const dance = b.run([burst, dodgeSuccess, basic, skill, skill, input('land')]);
  assert.ok(dance.ok);
  assert.equal(dance.state.resources.可塑晶质.value, 0);
  assert.equal(dance.state.resources.灵萃.value, 0);
  assert.equal(dance.state.resources.镜向箔.value, 0);
  assert.ok(!dance.events[1].some(e => e.type === 'resource'));
  assert.equal(dance.events[2].find(e => e.type === 'cast')?.action, '闪避反击');
  assert.equal(dance.state.inputs.liberation, '死兆');
  const pub = await tool.execute({ character, steps: [dodgeSuccess, basic] });
  assert.equal(pub.trace[0].type, 'dodgeSuccess');
  assert.equal(pub.trace[0].resources.可塑晶质, 3);
  assert.equal(pub.trace[1].resources.可塑晶质, 2);
});

test('战技二段窗口、晶质整组转化、空中衔接及切出/到期冷却', () => {
  const b = createBattle({ character, sequence: 0 });
  const r = b.run([skill, heavy, skill, basic, basic]);
  assert.ok(r.ok);
  assert.equal(r.state.resources.灵萃.value, 60);
  assert.equal(r.state.resources.可塑晶质.value, 3);
  assert.deepEqual(r.events.map(ids), [
    [110705101, 110705102],
    [110706001, 110706001, 110706002, 110706002, 110706003],
    [110705201, 110705202, 110705203],
    [110702101],
    [110700301, 110700302],
  ]);
  assert.ok(r.events[2].some(e => e.type === 'cooldown' && e.group === 'resonanceSkill' && e.seconds === 14));
  assert.equal(b.run([skill]).ok, false);
  const expired = createBattle({ character, sequence: 0 });
  assert.ok(expired.run([skill, expiry('示我璀璨可用')]).ok);
  assert.ok(expired.observe().cooldowns.includes('resonanceSkill'));
  assert.equal(expired.run([execute('示我璀璨')]).ok, false);
  const swapped = createBattle({ character, sequence: 0 });
  assert.ok(swapped.run([skill, input('swapOut'), input('swapIn')]).ok);
  assert.equal(swapped.observe().resources.可塑晶质.value, 3);
  assert.ok(swapped.observe().cooldowns.includes('resonanceSkill'));
  assert.equal(swapped.run([skill]).ok, false);
  assert.deepEqual(swapped.observe().inputs.resonanceSkill, '暴力美学');
});

test('三种重击门槛、镀色晶冷却和两种强化重击的冷却缩减', () => {
  for (const prismReady of [true, false]) {
    for (const skillCooling of [true, false]) {
      const b = createBattle({
        character,
        sequence: 0,
        resources: { 灵萃: 120 },
        states: ['揭幕者'],
        cooldowns: [...(!prismReady ? ['镀色晶'] : []), ...(skillCooling ? ['resonanceSkill'] : [])],
      });
      const action = prismReady ? '重击·末路见行' : '重击·限制性策略';
      assert.equal(b.observe().inputs.heavyAttack, action);
      const before = b.observe();
      assert.equal(b.run([execute('重击')]).ok, false);
      assert.deepEqual(b.observe(), before);
      const r = b.run([heavy]);
      assert.ok(r.ok);
      assert.equal(r.state.resources.灵萃.value, 0);
      assert.ok(r.state.states.includes('揭幕者'));
      assert.ok(r.state.cooldowns.includes('镀色晶'));
      assert.deepEqual(
        r.events[0].filter(e => e.type === 'cooldownReduction'),
        skillCooling ? [{ type: 'cooldownReduction', group: 'resonanceSkill', seconds: 6, source: action }] : [],
      );
      if (skillCooling) assert.ok(r.state.cooldowns.includes('resonanceSkill'));
    }
  }
  const b = createBattle({ character, sequence: 0, resources: { 灵萃: 110, 可塑晶质: 1 }, states: ['可塑晶质'] });
  assert.ok(b.run([basic, heavy, burst]).ok);
  assert.equal(b.observe().inputs.liberation, '死兆');
  assert.ok(b.observe().states.includes('揭幕者'));
});

test('揭幕者在重击及解放前普通切换保留，枪花轮舞中切出只清揭幕者；到期清空镜向箔', () => {
  const b = createBattle({ character, sequence: 0, resources: { 灵萃: 120 }, states: ['揭幕者'] });
  const r = b.run([heavy, input('swapOut'), input('swapIn'), burst, burst]);
  assert.ok(r.ok);
  assert.equal(hits(r.events[3])[0].rateScale, 1.8);
  assert.equal(hits(r.events[4])[0].rateScale, 1.8);
  assert.ok(b.run([input('swapOut'), input('swapIn')]).ok);
  assert.ok(b.observe().states.includes('枪花轮舞'));
  assert.ok(!b.observe().states.includes('揭幕者'));
  const shot = b.run([burst, expiry('枪花轮舞')]);
  assert.ok(shot.ok);
  assert.equal(hits(shot.events[0])[0].rateScale, undefined);
  assert.equal(shot.state.resources.镜向箔.value, 0);
  assert.ok(!shot.state.states.includes('枪花轮舞'));
  assert.equal(b.run([burst]).ok, false);
  assert.ok(b.run([ready('liberation'), burst]).ok);
  assert.ok(!b.observe().states.includes('揭幕者'));
  assert.throws(() => createBattle({ character, sequence: 0, resources: { 镜向箔: 1 } }), /invalid_state/);
  assert.throws(
    () => createBattle({ character, sequence: 0, states: ['枪花轮舞'], resources: { 灵萃: 1 } }),
    /invalid_state/,
  );
});

test('解离自身防御忽视、一链暴击与变彩命中回复，首击施加、到期及未解锁对照', () => {
  for (const sequence of [0, 1]) {
    for (const expired of [false, true]) {
      const b = createBattle({ character, sequence, passives: ['艺术至上'] });
      const r = b.run([skill, ...(expired ? [expiry('变彩')] : []), skill]);
      assert.ok(r.ok);
      assert.equal(r.state.resources.灵萃.value, sequence === 1 && !expired ? 60 : 30);
      const last = r.events.at(-1);
      assert.ok(last);
      const h = hits(last);
      assert.ok(!h[0].modifiers.some(m => m.source === '解离'));
      assert.ok(h[1].modifiers.some(m => m.source === '解离' && m.value === 0.18));
      assert.equal(
        h[1].modifiers.some(m => m.stat === 'critRate' && m.value === 0.125),
        sequence === 1,
      );
      assert.ok(b.run([expiry('解离'), basic]).ok);
      assert.ok(!b.observe().debuffs.includes('解离'));
    }
  }
  const bare = createBattle({ character, sequence: 1, passives: [] });
  assert.ok(bare.run([skill, skill]).ok);
  assert.ok(!bare.observe().debuffs.includes('解离'));
  const r = bare.run([burst]);
  assert.ok(r.ok);
  assert.ok(r.state.debuffs.includes('解离'));
  assert.ok(!hits(r.events[0])[0].modifiers.some(m => m.source === '解离'));
});

test('二、三、五、六链实际伤害ID和倍率，四链团队增益及普通/强化重击范围', () => {
  for (const sequence of [0, 2, 3, 5, 6]) {
    const b = createBattle({ character, sequence, resources: { 灵萃: 120 }, states: ['揭幕者'] });
    const r = b.run([heavy, skill, skill, input('land'), burst, burst, burst, burst, burst, burst, execute('致辞')]);
    assert.ok(r.ok);
    assert.equal(ids(r.events[0])[0], sequence >= 5 ? 110706301 : 110706201);
    assert.equal(ids(r.events[1])[0], sequence >= 3 ? 110705103 : 110705101);
    assert.equal(ids(r.events[2])[0], sequence >= 3 ? 110705204 : 110705201);
    assert.deepEqual(
      ids(r.events[5]),
      sequence >= 6
        ? [110703111, 110701102, 110701103, 110701104, 110701105, 110701102, 110701103, 110701104, 110701105]
        : [110703101, 110701102, 110701103, 110701104, 110701105],
    );
    assert.equal(ids(r.events[9])[0], sequence >= 2 ? 110709202 : 110709201);
    assert.equal(r.events[10].filter(e => e.type === 'outroHit').length, sequence >= 3 ? 2 : 1);
    const damage = settleCharacterDamage(character, r.events);
    assert.deepEqual(damage.unresolved, []);
    assert.equal(
      damage.hits.find(h => h.event.action === '致死以终')?.input.multiplier,
      (rates[3][sequence >= 2 ? 110709202 : 110709201][9] / 10000) * 1.8,
    );
  }
  for (const sequence of [3, 4]) {
    for (const initial of [
      {},
      { resources: { 灵萃: 120 }, states: ['揭幕者'] },
      {
        resources: { 灵萃: 120 },
        states: ['揭幕者'],
        cooldowns: ['镀色晶'],
      },
    ]) {
      const team = createTeam([{ character, sequence, ...initial }, { character: 1205 }, { character: 1503 }]);
      assert.ok(team.act(heavy).ok);
      assert.ok(team.swap(1205, 'normal').ok);
      const skillResult = team.act(skill);
      assert.ok(skillResult.ok);
      const hit = skillResult.events.find(e => e.type === 'hit' && e.source === 1205);
      assert.ok(hit?.type === 'hit');
      assert.equal(
        hit.modifiers.some(m => m.source === '以旧雨，为颂赞的苦酒' && m.value === 0.25),
        sequence === 4,
      );
    }
  }
});

test('死与舞五档精炼常驻与触发分开，变奏及每次解放刷新，失败与到期', () => {
  for (const rank of [1, 2, 3, 4, 5]) {
    const c = templateCharacter(character);
    assert.ok(c?.weapon);
    c.weapon.resonanceLevel = rank;
    const build = prepareCombatant(c, { enemyLevel: 100, glacioResistance: 0.1 });
    assert.equal(
      build.panel.contributions.find(x => x.source === 'weapon_passive' && x.stat === '攻击')?.value,
      [12, 15, 18, 21, 24][rank - 1],
    );
    assert.equal(build.panel.contributions.find(x => x.source === 'weapon' && x.stat === '攻击')?.value, 500);
    assert.equal(build.panel.contributions.find(x => x.source === 'weapon' && x.stat === '暴击伤害')?.value, 72);
    const b = createBattle({ character, active: false, sequence: 0, equipment: { weapon: 死与舞(rank) } });
    const r = b.run([input('intro'), skill, expiry('死与舞'), skill, input('land'), burst, expiry('死与舞'), basic]);
    assert.ok(r.ok);
    const value = [0.48, 0.6, 0.72, 0.84, 0.96][rank - 1];
    for (const i of [1, 5, 7])
      assert.ok(hits(r.events[i])[0].modifiers.some(m => m.source === '死与舞' && m.value === value));
    assert.ok(!hits(r.events[3])[0].modifiers.some(m => m.source === '死与舞'));
    const before = b.observe();
    assert.equal(b.run([execute('新浪潮时代')]).ok, false);
    assert.deepEqual(b.observe(), before);
  }
});

test('凌冽决断之心两件、五件门槛及两层刷新，分开到期和换装', async () => {
  const c = templateCharacter(character);
  assert.ok(c);
  for (const count of [1, 2, 4, 5]) {
    const items = c.echoes.items.map((item, i) => ({ ...item, sonata: i < count ? item.sonata : undefined }));
    const build = prepareCombatant(
      { ...c, echoes: { ...c.echoes, items } },
      { enemyLevel: 100, glacioResistance: 0.1 },
    );
    assert.equal(build.panel.stats.共鸣技能伤害加成, count >= 2 ? 29.2 : 17.2);
    assert.equal(!!build.equipment.sonata, count === 5);
  }
  const b = createBattle({ character, sequence: 0, equipment: { sonata: 凌冽决断之心(5) } });
  const r = b.run([
    basic,
    skill,
    burst,
    basic,
    burst,
    expiry('凌冽决断之心·共鸣技能'),
    burst,
    expiry('凌冽决断之心·冷凝'),
    burst,
  ]);
  assert.ok(r.ok);
  assert.ok(!hits(r.events[0])[0].modifiers.some(m => m.source === '凌冽决断之心'));
  const skillBonus = (step: number) =>
    hits(r.events[step])[0].modifiers.find(m => m.source === '凌冽决断之心' && m.stat === 'resonanceSkillBonus')?.value;
  assert.deepEqual([2, 3, 4, 6, 8].map(skillBonus), [0.18, 0.36, 0.36, 0.18, 0.36]);
  assert.ok(!hits(r.events[8])[0].modifiers.some(m => m.source === '凌冽决断之心' && m.stat === 'glacioBonus'));
  const compared = await tool.execute({
    character,
    active: false,
    steps: videoSteps,
    compareEcho: { slot: 2, sonataId: 1 },
  });
  assert.ok(compared.comparison?.ok && compared.comparison.total);
  assert.ok(compared.comparison.total.delta < 0);
  assert.equal(compared.comparison.sets.after[10], 4);
});

test('异构武装首位去重、等级、六次解放充能、切人保留与普通/强化落点', () => {
  const c = templateCharacter(character);
  assert.ok(c);
  const initial = prepareTemplate(character);
  assert.ok(initial);
  const items = c.echoes.items.map(item => ({ ...item, slot: item.slot === 0 ? 1 : item.slot === 1 ? 0 : item.slot }));
  const changed = prepareCombatant(
    { ...c, echoes: { ...c.echoes, items } },
    { enemyLevel: 100, glacioResistance: 0.1 },
  );
  assert.ok(!changed.equipment.echo);
  assert.deepEqual(changed.panel.leadBonuses, []);
  assert.equal(initial.setup.glacioBonus, changed.setup.glacioBonus);
  assert.deepEqual(initial.setup.typeBonus, changed.setup.typeBonus);
  for (const level of [1, 2, 3, 4, 5]) {
    const gear = 异构武装(level);
    assert.equal(gear.multiplier, [2.25, 2.7, 3.15, 3.6, 4.05][level - 1]);
    assert.equal(gear.empowerment.hit.multiplier, gear.multiplier);
  }
  const b = createBattle({ character, sequence: 0, equipment: { echo: 异构武装(5) } });
  assert.ok(b.run([echo]).ok);
  assert.equal(b.observe().inputs.basicAttack, '空中攻击');
  assert.ok(b.run([burst, burst, input('swapOut'), input('swapIn')]).ok);
  assert.equal(b.observe().equipment?.stacks.强袭功率, 2);
  assert.ok(b.run([burst, burst, burst]).ok);
  const before = b.observe();
  assert.equal(before.equipment?.stacks.强袭功率, 5);
  assert.equal(b.run([echo]).ok, false);
  assert.deepEqual(b.observe(), before);
  const finish = b.run([burst, echo]);
  assert.ok(finish.ok);
  assert.equal(finish.events[1].find(e => e.type === 'echoHit')?.damageId, 28001402);
  assert.equal(finish.state.inputs.basicAttack, '普攻第一段');
  assert.equal(finish.state.equipment?.stacks.强袭功率, undefined);
  assert.equal(finish.state.equipment?.charges, 0);
  const fresh = createBattle({ character, sequence: 0, equipment: { echo: 异构武装(5) } });
  assert.equal(fresh.observe().equipment?.stacks.强袭功率, undefined);
  assert.equal(fresh.observe().equipment?.charges, 1);
  assert.ok(fresh.run([echo, ready('异构武装'), echo]).ok);
});

test('空中普通切入按下落攻击衔接礼节性问候，地面切入无装弹', () => {
  const ground = createBattle({ character, sequence: 0, active: false });
  const normal = ground.run([input('swapIn')]);
  assert.ok(normal.ok);
  assert.deepEqual(ids(normal.events[0]), [110700501, 110700502]);
  assert.equal(normal.state.resources.可塑晶质.value, 0);
  assert.equal(normal.state.inputs.basicAttack, '普攻第一段');
  const air = createBattle({ character, sequence: 0, active: false, states: ['空中'], stamina: 30 });
  const dive = air.run([input('swapIn'), basic]);
  assert.ok(dive.ok);
  assert.deepEqual(dive.events.map(ids), [[110702101], [110700301, 110700302]]);
  assert.equal(dive.state.resources.可塑晶质.value, 3);
  assert.equal(dive.state.stamina, 0);
});

test('已知战技14秒冷却累计缩减两次后仍拒绝，第三次自动完成', () => {
  const b = createBattle({ character, sequence: 0, resources: { 灵萃: 90 } });
  assert.ok(b.run([skill, skill, input('land'), heavy]).ok);
  assert.ok(b.observe().cooldowns.includes('resonanceSkill'));
  const refill = Array.from({ length: 4 }, () => [input('swapOut'), input('intro')]).flat();
  assert.ok(b.run([...refill, heavy]).ok);
  assert.ok(b.observe().cooldowns.includes('resonanceSkill'));
  assert.equal(b.run([skill]).ok, false);
  const r = b.run([...refill, heavy]);
  assert.ok(r.ok);
  assert.ok(!r.state.cooldowns.includes('resonanceSkill'));
  assert.ok(r.events.at(-1)?.some(e => e.type === 'cooldown' && !e.active && e.group === 'resonanceSkill'));
  assert.ok(b.run([skill]).ok);
});
