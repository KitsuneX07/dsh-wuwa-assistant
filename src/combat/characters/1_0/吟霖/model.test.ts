import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, prepareTemplate, settleCharacterDamage } from '../../../index.ts';
import type { BattleEvent, Command } from '../../../engine/model.ts';
import { templateCharacter } from '../../../builds/templates.ts';
import { prepareCombatant } from '../../../builds/combatant.ts';

type Hit = Extract<BattleEvent, { type: 'hit' }>;
const hit = (events: BattleEvent[], action: string) =>
  events.filter((e): e is Hit => e.type === 'hit' && e.action === action);
const input = (input: Extract<Command, { type: 'input' }>['input']): Command => ({ type: 'input', input });
const cast = (action: string): Command => ({ type: 'execute', action });
const expiry = (state: string): Command => ({ type: 'stateExpired', state });
const ready = (group: string): Command => ({ type: 'cooldownReady', group });
const values = (events: BattleEvent[], resource: string) =>
  events.flatMap(e => (e.type === 'resource' && e.resource === resource ? [e.after.value] : []));

test('短按、耐力和切入派生，解放零共鸣仍合法', () => {
  const battle = createBattle({ character: 1302, sequence: 0, active: false, stamina: 55 });
  const r = battle.run([
    input('swapIn'),
    input('basicAttack'),
    input('basicAttack'),
    input('jump'),
    input('basicAttack'),
  ]);
  assert.ok(r.ok);
  assert.deepEqual(
    r.events.map(e => e[0].type === 'cast' && e[0].action),
    ['切入', '普攻第三段', '普攻第四段', '起跳', '空中攻击'],
  );
  assert.equal(r.state.resources.审判值.value, 24);
  assert.equal(r.state.stamina, 25);
  assert.ok(battle.execute('重击').ok);
  assert.equal(battle.observe().stamina, 0);
  const before = battle.observe();
  assert.deepEqual(battle.execute('重击'), {
    ok: false,
    reason: { type: 'insufficient_resource', resource: 'stamina', current: 0, required: 25 },
  });
  assert.deepEqual(battle.observe(), before);
  const intro = createBattle({ character: 1302, active: false, sequence: 0 });
  assert.ok(intro.input('intro').ok);
  assert.equal(intro.observe().inputs.basicAttack, '普攻第四段');
  assert.equal(intro.observe().resources.审判值.value, 30);
  const ult = createBattle({ character: 1302, sequence: 0 }).input('liberation');
  assert.ok(ult.ok);
  assert.ok(ult.events.some(e => e.type === 'resource' && e.nominal === 125 && e.amount === 0));
});

test('召雷磁爆关闭二段入口，保留磁殛状态与四次爆发；自然到期与切出各自进入冷却', () => {
  const battle = createBattle({ character: 1302, sequence: 0 });
  const r = battle.run([
    input('resonanceSkill'),
    input('resonanceSkill'),
    input('heavyAttack'),
    input('basicAttack'),
    input('liberation'),
    input('basicAttack'),
    input('basicAttack'),
  ]);
  assert.ok(r.ok);
  assert.deepEqual(values(r.events[0], '审判值'), [10, 20, 30]);
  assert.ok(r.events[1].some(e => e.type === 'cooldown' && e.group === 'resonanceSkill' && e.seconds === 12));
  assert.deepEqual(
    r.events.map(e => hit(e, '磁殛爆发').length),
    [0, 0, 1, 1, 1, 1, 0],
  );
  assert.equal(r.state.resources.磁殛爆发次数.value, 0);
  assert.ok(r.state.states.includes('磁殛状态'));
  assert.equal(r.state.inputs.resonanceSkill, '磁殛咆哮');
  assert.deepEqual(battle.input('resonanceSkill'), {
    ok: false,
    reason: { type: 'cooldown', group: 'resonanceSkill' },
  });
  assert.ok(battle.assumeStateExpired('磁殛状态').ok);
  assert.ok(battle.assumeCooldownReady('resonanceSkill').ok);
  assert.ok(battle.input('resonanceSkill').ok);
  const expired = battle.assumeStateExpired('磁殛状态');
  assert.ok(expired.ok);
  assert.ok(expired.events.some(e => e.type === 'cooldown' && e.group === 'resonanceSkill' && e.seconds === 4));
  assert.deepEqual(battle.observe().states, []);
  assert.equal(battle.observe().resources.磁殛爆发次数.value, 0);

  const exit = createBattle({ character: 1302, sequence: 0 });
  assert.ok(exit.run([input('basicAttack'), input('resonanceSkill'), input('swapOut')]).ok);
  assert.deepEqual(exit.observe().states, ['磁殛状态']);
  assert.deepEqual(exit.observe().debuffs, []);
  assert.deepEqual(exit.observe().cooldowns, ['resonanceSkill']);
  const switched = exit.run([input('swapIn')]);
  assert.ok(switched.ok);
  assert.equal(hit(switched.events[0], '磁殛爆发').length, 1);
});

test('审判值满替换重击，印记需要原有的缚罪标记，审判之雷受每秒限制', () => {
  const blank = createBattle({ character: 1302, sequence: 0, resources: { 审判值: 100 } });
  assert.ok(blank.input('heavyAttack').ok);
  assert.deepEqual(blank.observe().debuffs, []);
  assert.deepEqual(blank.observe().resources.审判值, { value: 0, max: 100, confidence: 'confirmed' });
  const r = createBattle({ character: 1302, sequence: 0, resources: { 审判值: 98 } }).run([
    input('basicAttack'),
    input('heavyAttack'),
    input('basicAttack'),
    input('basicAttack'),
    ready('审判之雷'),
    input('liberation'),
    expiry('惩罚印记'),
    input('basicAttack'),
  ]);
  assert.ok(r.ok);
  assert.equal(r.events[1].find(e => e.type === 'debuff')?.seconds, 18);
  assert.deepEqual(
    r.events.map(e => hit(e, '审判之雷').length),
    [0, 0, 1, 0, 0, 1, 0, 0],
  );
  assert.deepEqual(r.state.debuffs, ['缚罪标记']);
});

test('固有和共鸣链按命中逐次生效，审判之雷三链倍率使用数据表', () => {
  const b = createBattle({ character: 1302, sequence: 6, passives: ['浸渍痛楚', '目标专注'] });
  const r = b.run([
    input('resonanceSkill'),
    input('basicAttack'),
    input('resonanceSkill'),
    input('liberation'),
    input('basicAttack'),
    input('basicAttack'),
    input('basicAttack'),
    input('basicAttack'),
    input('basicAttack'),
    input('heavyAttack'),
    input('basicAttack'),
  ]);
  assert.ok(r.ok);
  const roar = hit(r.events[0], '磁殛咆哮');
  assert.ok(roar[0].modifiers.some(m => m.source === '浸渍痛楚' && m.value === 0.15));
  assert.ok(roar[0].modifiers.some(m => m.source === '矛盾的抉择' && m.value === 0.7));
  assert.ok(r.events[1].some(e => e.type === 'resource' && e.kind === 'fixed' && e.amount === 5));
  const execute = hit(r.events[2], '召雷磁爆');
  assert.ok(execute[0].modifiers.some(m => m.source === '目标专注' && m.stat === 'resonanceSkillBonus'));
  assert.ok(!execute[0].modifiers.some(m => m.source === '目标专注' && m.stat === 'attackPercent'));
  assert.ok(execute[1].modifiers.some(m => m.source === '目标专注' && m.stat === 'attackPercent'));
  assert.ok(hit(r.events[3], '破天雷灭击').every(e => e.modifiers.some(m => m.source === '决意的回响')));
  assert.deepEqual(
    r.events.slice(4, 9).map(e => hit(e, '疾霆昭彰').length),
    [1, 1, 1, 1, 0],
  );
  assert.equal(hit(r.events[10], '审判之雷')[0].damageId, 1302020043);
  assert.ok(r.state.buffs.some(b => b.source === '前行的鼓舞' && b.scope === 'team'));
  const settled = settleCharacterDamage(1302, r.events);
  assert.deepEqual(settled.unresolved, []);
  assert.equal(settled.hits.find(h => h.event.action === '疾霆昭彰')?.input.multiplier, 4.1959);

  const unmarked = createBattle({ character: 1302, sequence: 5, passives: ['目标专注'] });
  const skips = unmarked.run([input('resonanceSkill'), input('resonanceSkill'), input('liberation')]);
  assert.ok(skips.ok);
  assert.ok(!skips.state.buffs.some(b => b.source === '目标专注'));
  const liberation = hit(skips.events[2], '破天雷灭击');
  assert.ok(!liberation[0].modifiers.some(m => m.source === '决意的回响'));
  assert.ok(liberation.slice(1).every(e => e.modifiers.some(m => m.source === '决意的回响')));
});

test('三人回放保留惩罚印记和来源，队友获得策电与高天共奏之曲', () => {
  const team = createTeam([{ character: 1302, resources: { 审判值: 78 } }, { character: 1604 }, { character: 1102 }]);
  assert.ok(team.act(input('resonanceSkill')).ok);
  assert.ok(team.act(input('basicAttack')).ok);
  assert.ok(team.act(input('heavyAttack')).ok);
  assert.ok(team.swap(1604, 'intro').ok);
  assert.deepEqual(team.observe(1302).debuffs, ['惩罚印记']);
  assert.deepEqual(
    team.observe(1604).received.map(e => [e.stat, e.value]),
    [
      ['electroAmplification', 0.2],
      ['amplification', 0.25],
    ],
  );
  const lightning = team.trace.flatMap(step => hit(step.events, '审判之雷'));
  assert.equal(lightning.length, 1);
  assert.equal(lightning[0].source, 1302);
  assert.ok(lightning[0].modifiers.some(m => m.source === '掣傀之手' && m.value === 0.48));
  assert.ok(
    lightning[0].modifiers.some(m => m.source === '高天共奏之曲' && m.stat === 'damageBonus' && m.value === 0.8),
  );
  assert.ok(!team.observe(1302).buffs.some(b => b.source === '高天共奏之曲'));
  assert.ok(team.ready(1302, '审判之雷').ok);
  assert.ok(team.act({ type: 'input', input: 'basicAttack', coordinatedCrit: true }).ok);
  assert.ok(team.trace.flatMap(step => hit(step.events, '审判之雷')).at(-1)?.critical);
  const next = team.act(input('liberation'));
  assert.ok(next.ok);
  const damage = settleCharacterDamage(1604, [next.events]);
  assert.equal(damage.hits[0].input.amplification, 0.25);
  assert.ok(damage.hits[0].event.modifiers.some(m => m.source === '高天共奏之曲' && m.stat === 'attackPercent'));
  assert.ok(team.expire(1302, '高天共奏之曲').ok);
  assert.ok(team.expire(1302, '惩罚印记').ok);
  assert.ok(team.ready(1302, '审判之雷').ok);
  assert.ok(team.swap(1102, 'normal').ok);
  assert.deepEqual(team.observe(1604).received, []);
  assert.ok(team.act(input('basicAttack')).ok);
  assert.equal(team.trace.flatMap(step => hit(step.events, '审判之雷')).length, 2);
});

test('模板重建 43311，首位效果只入账一次，武器和套装遵循各自条件', () => {
  const c = templateCharacter(1302);
  const b = prepareTemplate(1302);
  assert.ok(c && b);
  assert.deepEqual(
    c.echoes.items.map(e => e.cost),
    [4, 3, 3, 1, 1],
  );
  const slotStats = [1, 2, 3, 4, 5].map(slot =>
    b.panel.contributions.filter(entry => entry.source === `echo:${slot}`).map(({ stat, value }) => [stat, value]),
  );
  const elemental = [
    ['导电伤害加成', 30],
    ['攻击', 100],
    ['暴击', 8.1],
    ['暴击伤害', 16.2],
    ['共鸣技能伤害加成', 8.6],
  ];
  const attack = [
    ['攻击', 18],
    ['生命', 2280],
    ['暴击', 8.1],
    ['暴击伤害', 16.2],
    ['攻击', 8.6],
  ];
  assert.deepEqual(slotStats, [
    [
      ['暴击伤害', 44],
      ['攻击', 150],
      ['暴击', 8.1],
      ['暴击伤害', 16.2],
    ],
    elemental,
    elemental,
    attack,
    attack,
  ]);
  assert.equal(b.panel.stats.暴击, 89.5);
  assert.equal(b.panel.stats.暴击伤害, 275);
  assert.equal(b.panel.stats.共鸣效率, 110);
  assert.equal(b.setup.electroBonus, 0.72);
  assert.equal(b.setup.typeBonus?.resonanceSkill, 0.172);
  assert.deepEqual(b.panel.excluded, []);
  const battle = createBattle({ character: 1302, resources: { 审判值: 100 } });
  const run = battle.run([
    input('basicAttack'),
    input('heavyAttack'),
    expiry('惩罚印记'),
    input('resonanceSkill'),
    cast('梦魇·朔雷之鳞'),
    ready('梦魇·朔雷之鳞'),
    cast('梦魇·朔雷之鳞'),
    expiry('掣傀之手'),
    input('resonanceSkill'),
  ]);
  assert.ok(run.ok);
  const r = settleCharacterDamage(1302, run.events);
  assert.deepEqual(r.unresolved, []);
  const [a, b1, b2] = r.hits.filter(h => h.event.action === '磁殛咆哮');
  assert.equal(a.input.bonus?.toFixed(3), '1.132');
  assert.equal(a.input.attribute, b.setup.attack);
  assert.equal(b1.input.attribute, b.setup.attack + b.panel.baseAttack * 0.12);
  assert.equal(b2.input.attribute, b.setup.attack + b.panel.baseAttack * 0.24);
  assert.equal(r.hits.find(h => h.event.type === 'echoHit')?.input.multiplier, 4.05);
  assert.equal(r.hits.find(h => h.event.type === 'echoHit')?.input.bonus, 0.84);

  c.echoes.items[4].sonata = { id: 8, name: '轻云出月', pieces: 1 };
  if (c.weapon) c.weapon.resonanceLevel = 2;
  const other = prepareCombatant(c, { enemyLevel: 100, electroResistance: 0.1 });
  assert.equal(other.equipment.sonata, undefined);
  assert.equal(other.panel.stats.共鸣效率, 110);
  assert.equal(other.setup.electroBonus, 0.75);
  assert.equal(other.equipment.weapon && 'value' in other.equipment.weapon && other.equipment.weapon.value, 0.15);
});

test('审判之雷与加强音分别按一秒和 350 毫秒响应同一段重击，印记到期后停止', () => {
  const team = createTeam([
    { character: 1302, resources: { 审判值: 78 } },
    { character: 1404, states: ['破阵状态'] },
    { character: 1204, states: ['浮翼狂想'] },
  ]);
  for (const key of ['resonanceSkill', 'basicAttack', 'heavyAttack'] as const) assert.ok(team.act(input(key)).ok);
  assert.ok(team.swap(1404, 'normal').ok);
  assert.ok(team.ready(1204, '加强音').ok);
  const offsets = [0, 349, 350, 700, 999, 1000, 1050, 1050];
  const attack = { ...input('basicAttack'), hitOffsetsMs: offsets };
  assert.ok(team.act(attack).ok);
  const times = (source: string) =>
    team.trace
      .flatMap(s => hit(s.events, source))
      .filter(h => h.offsetMs !== undefined)
      .map(h => h.offsetMs);
  assert.deepEqual(times('审判之雷'), [0, 1000]);
  assert.deepEqual(times('加强音'), [0, 0, 350, 350, 700, 700, 1050, 1050]);
  assert.ok(team.expire(1302, '惩罚印记').ok);
  assert.ok(team.act(attack).ok);
  assert.deepEqual(times('审判之雷'), [0, 1000]);
});
