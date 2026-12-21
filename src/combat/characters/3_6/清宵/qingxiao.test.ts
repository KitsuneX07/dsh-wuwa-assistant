import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, prepareTemplate, 云琅 } from '../../../index.ts';
import { templateCharacter, battleTarget } from '../../../builds/templates.ts';
import { prepareCombatant } from '../../../builds/combatant.ts';
import { startBattle } from '../../../engine/battle.ts';
import { startTeam } from '../../../engine/team.ts';
import type { BattleEvent, Command, Input } from '../../../engine/model.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { qingxiao } from './index.ts';
import { denia } from '../../3_3/达妮娅/index.ts';
import { luuk } from '../../3_1/陆·赫斯/index.ts';

const input = (input: Input): Command => ({ type: 'input', input });
const execute = (action: string): Command => ({ type: 'execute', action });
const expire = (state: string): Command => ({ type: 'stateExpired', state });
const ready = (group: string): Command => ({ type: 'cooldownReady', group });
const enter = { type: 'combatState', inCombat: true } as const;
const leave = { type: 'combatState', inCombat: false } as const;
const basic = input('basicAttack');
const heavy = input('heavyAttack');
const skill = input('resonanceSkill');
const ult = input('liberation');
const land = input('land');
const tuneBreak = { type: 'tuneBreak' } as const;
const defeat = { type: 'defeat' } as const;
const passives = qingxiao.passives;
const full = { 琴心: 100, 剑韵: 100 };
const hits = (events: BattleEvent[]) => events.filter(e => e.type === 'hit');
function run(b: ReturnType<typeof startBattle>, ...commands: Command[]) {
  const r = b.run(commands);
  assert.ok(r.ok, JSON.stringify(r));
  return r.events.flat();
}
const battle = (options: Partial<Parameters<typeof startBattle>[1]> = {}) =>
  startBattle(qingxiao, { character: 1413, passives, ...options });
const lock = (b: ReturnType<typeof startBattle>) => b.observe().targetCounters?.心识锁定;
const mod = (hit: ReturnType<typeof hits>[number], source: string, stat: string) =>
  hit.modifiers.find(m => m.source === source && m.stat === stat)?.value;

test('冷启动、地面技能替换、空中快捷三段及落地接续，天心空明双倍回路', () => {
  const b = battle({ stamina: 120 });
  assert.ok(!b.run([heavy]).ok);
  run(b, enter, basic, basic);
  assert.equal(b.observe().resources.琴心.value, 25);
  assert.equal(b.observe().resources.剑韵.value, 15);
  assert.equal(b.observe().inputs.resonanceSkill, '浮声一刹·凌霄');
  assert.ok(!b.run([execute('浮声一刹·行罚')]).ok);
  run(b, skill);
  assert.ok(b.observe().states.includes('御剑飞行'));
  assert.equal(b.observe().resources.御剑气劲.value, 100);
  assert.equal(b.observe().resources.剑韵.value, 31);
  const drop = run(b, skill);
  assert.equal(hits(drop).length, 6);
  assert.equal(b.observe().inputs.basicAttack, '普攻·弦剑第3段');
  assert.ok(!b.observe().states.includes('御剑飞行'));
  run(b, basic, basic, skill);
  assert.equal(b.observe().resources.琴心.value, 100);
  assert.ok(!b.run([heavy]).ok);
  run(b, input('jump'), input('dodge'));
  assert.equal(b.observe().stamina, 100);
  assert.equal(b.observe().resources.御剑气劲.value, 100);
  run(b, execute('清绝剑遁'));
  assert.ok(!b.run([execute('清绝剑遁')]).ok);
  run(b, input('jump'));
  assert.equal(b.observe().stamina, 70);
  assert.equal(b.observe().inputs.basicAttack, '普攻·弦剑第3段');
  const plain = battle();
  run(plain, basic, basic);
  assert.equal(plain.observe().resources.琴心.value, 12.5);
  assert.equal(plain.observe().resources.剑韵.value, 7.5);
  run(plain, expire('清宵地面第3段待用'));
  assert.equal(plain.observe().inputs.resonanceSkill, '浮声一刹·行罚');
  assert.equal(plain.observe().inputs.basicAttack, '普攻·弦剑第1段');
});

test('变奏升空、金声玉振与完整昙体连段，满档边界逐击使用真实伤害ID', () => {
  const b = battle({ active: false, stamina: 100 });
  run(b, enter, input('intro'));
  assert.equal(b.observe().resources.剑韵.value, 30);
  assert.equal(b.observe().resources.护体剑光.value, 1);
  run(b, basic, basic, basic, basic, basic, skill);
  assert.equal(b.observe().resources.剑韵.value, 100);
  assert.equal(b.observe().resources.琴心.value, 100);
  assert.equal(b.observe().resources.琴心.confidence, 'estimated');
  assert.ok(!b.observe().states.includes('金声玉振'));
  const transform = hits(run(b, heavy));
  assert.equal(transform.length, 10);
  assert.equal(b.observe().resources.琴心.value, 0);
  assert.equal(b.observe().resources.剑韵.value, 0);
  assert.equal(b.observe().stamina, 70);
  assert.ok(b.observe().states.includes('昙体仙身'));
  assert.equal(lock(b), 4);
  assert.equal(mod(transform[0], '心识锁定', 'amplification'), 0.28);
  assert.equal(mod(transform[0], '通晓万物，指名破祟', 'damageBonus'), 0.28);
  assert.ok(!b.run([heavy]).ok);
  const four = hits(run(b, basic, basic, basic, basic));
  assert.equal(four.length, 18);
  assert.ok(four.every(h => h.damageId !== undefined && h.damageId % 10 === 1));
  assert.equal(b.observe().resources.心剑意.value, 100);
  const after = hits(run(b, basic));
  assert.equal(after[0].damageId, 1413080010);
  const finish = hits(run(b, heavy));
  assert.equal(finish.length, 10);
  assert.equal(finish[9].damageId, 14130100031);
  assert.ok(!b.observe().states.includes('天心空明'));
  assert.ok(!b.observe().states.includes('昙体仙身'));
  assert.equal(b.observe().resources.心剑意.value, 0);
  assert.equal(b.observe().resources.心剑意.confidence, 'confirmed');
  run(b, ult);
  assert.ok(b.observe().states.includes('天心空明'));
  assert.ok(!b.observe().states.includes('御剑飞行'));
  const threshold = battle({ states: ['昙体仙身'], resources: { 心剑意: 95 } });
  const crossing = hits(run(threshold, basic));
  assert.deepEqual(
    crossing.map(h => h.damageId),
    [1413080011, 1413080020, 1413080030],
  );
});

test('切人消除终结强化而保留仙身；地面和空中闪反、护体剑光独立限频', () => {
  const b = battle({ sequence: 1, resources: full });
  run(b, enter, heavy);
  assert.equal(b.observe().resources.护体剑光.value, 2);
  assert.equal(b.observe().resources.清邪剑诀.value, 25);
  const protect = run(b, { type: 'damageTaken', reaction: 'interrupted' });
  assert.ok(protect.some(e => e.type === 'damageReduction' && e.ratio === 0.6));
  assert.ok(b.observe().states.includes('御剑飞行'));
  run(b, { type: 'damageTaken', reaction: 'interrupted' });
  assert.equal(b.observe().resources.护体剑光.value, 1);
  assert.ok(b.observe().states.includes('御剑飞行'));
  run(b, expire('护体剑光·生效'), ready('护体剑光'), { type: 'damageTaken' });
  assert.equal(b.observe().resources.护体剑光.value, 0);
  run(b, input('swapOut'), input('swapIn'));
  assert.ok(!b.observe().states.includes('天钧荡煞·强化'));
  assert.ok(b.observe().states.includes('昙体仙身'));
  run(b, input('dodge'), { type: 'dodgeSuccess' }, basic, basic, basic, basic);
  assert.equal(b.observe().resources.心剑意.value, 100);
  const finish = hits(run(b, heavy));
  assert.equal(finish[9].damageId, 14130100030);
  run(b, land, input('dodge'), { type: 'dodgeSuccess' }, basic);
  assert.equal(b.observe().inputs.basicAttack, '普攻·弦剑第4段');
  assert.equal(b.observe().inputs.resonanceSkill, '浮声一刹·凌霄');
});

function party(sequence = 0, targetRank: 'common' | 'overlord' | 'calamity' | 'elite' = 'overlord', deniaSequence = 0) {
  return startTeam(
    [
      { character: denia.id, resonanceMode: '集谐', sequence: deniaSequence, passives: denia.passives, targetRank },
      { character: qingxiao.id, sequence, passives, resources: full },
      { character: luuk.id, sequence: 3, passives: luuk.passives },
    ],
    id => ({ model: id === denia.id ? denia : id === qingxiao.id ? qingxiao : luuk }),
  );
}
test('真实队友首伤、首次干涉逐层授予、目标级别、天心变身锁定及直接继承', () => {
  for (const [sequence, rank, afterBreak, afterHeavy] of [
    [0, 'overlord', 5, 8],
    [3, 'overlord', 7, 13],
    [0, 'common', 3, 6],
    [0, 'elite', 3, 6],
    [0, 'calamity', 5, 8],
  ] as const) {
    const t = party(sequence, rank);
    const count = () => t.observe(1413).targetCounters?.心识锁定;
    assert.ok(t.act(enter).ok);
    assert.ok(t.act(basic).ok);
    assert.equal(count(), 1);
    assert.ok(t.act(basic).ok);
    assert.equal(count(), 1);
    assert.ok(t.swap(1413, 'normal').ok);
    assert.ok(t.act(basic).ok);
    const progress = t.observe(1413).tuning?.progress;
    if (progress !== undefined && progress < 100) assert.ok(t.act({ type: 'tuneProgress', amount: 100 - progress }).ok);
    assert.ok(t.act(tuneBreak).ok);
    assert.equal(count(), afterBreak);
    assert.ok(t.act(heavy).ok);
    assert.equal(count(), afterHeavy);
    if (sequence === 3) assert.equal(t.observe(1413).resources.万物和鸣.value, afterHeavy);
    assert.ok(t.swap(denia.id, 'normal').ok);
    assert.ok(t.act({ type: 'defeat', origin: 1413 }).ok);
    assert.equal(count(), undefined);
    assert.equal(t.observe(1413).resources.凝识.value, afterHeavy);
    assert.ok(t.act(basic).ok);
    assert.equal(count(), afterHeavy);
    assert.ok(t.act({ type: 'defeat', cause: 'erosion' }).ok);
    assert.equal(t.observe(1413).resources.凝识.value, afterHeavy);
    assert.ok(t.expire(1413, '凝识').ok);
    assert.equal(t.observe(1413).resources.凝识.value, 0);
    assert.ok(t.act(leave).ok);
    assert.ok(t.act(enter).ok);
    assert.equal(t.observe(1413).resources.凝识.value, 1);
    assert.ok(!t.act(enter).ok);
  }
});

test('陆赫斯回填逐授予层数，满层刷新仍叠锁，六链响应与实际偏移触发者增攻', () => {
  const t = party(6, 'overlord', 6);
  assert.ok(t.act(enter).ok);
  assert.ok(t.swap(1413, 'normal').ok);
  assert.ok(t.act(basic).ok);
  assert.ok(t.act(tuneBreak).ok);
  // Base 1 + 清宵 bonus 2 + 达妮娅 bonus 1, owner first hit one layer.
  assert.equal(t.observe(1413).targetCounters?.心识锁定, 9);
  assert.equal(t.observe(1413).tuning?.strainStacks, 4);
  assert.ok(t.act(defeat).ok);
  assert.equal(t.observe(luuk.id).resources.续写白昼.value, 4);
  assert.ok(t.act(basic).ok);
  assert.ok(t.act(tuneBreak).ok);
  assert.equal(t.observe(1413).tuning?.strainStacks, 4);
  assert.equal(t.observe(1413).targetCounters?.心识锁定, 25);
  assert.ok(t.expire(1413, '偏谐恢复').ok);
  assert.ok(t.act(basic).ok);
  // Explicit measured progress needed after first conversion.
  assert.ok(t.act({ type: 'tuneProgress', amount: 100 }).ok);
  assert.ok(t.act(tuneBreak).ok);
  assert.equal(t.observe(1413).targetCounters?.心识锁定, 25);
  assert.equal(t.observe(1413).tuning?.strainStacks, 4);
  const strike = t.act(heavy);
  assert.ok(strike.ok);
  const hit = hits(strike.events)[0];
  const boost = t.observe(1413).tuneBoost;
  assert.ok(boost !== undefined);
  assert.equal(mod(hit, '集谐·干涉', 'independentMultiplier'), 1 + 4 * 0.00144 * boost);
  assert.equal(mod(hit, '涤荡浊岁天地清', 'vulnerability'), 0.4);
  assert.ok(t.swap(denia.id, 'intro').ok);
  const buff = t.observe(denia.id).buffs.find(b => b.source === '红尘杳渺且偕行');
  assert.equal(buff?.value, 0.2);
});

test('巨阙消耗后追加，逐击限频、独立受伤提升到期，三链和六链重击快照', () => {
  const b = battle({ sequence: 6, resources: full });
  run(b, enter);
  const a = hits(run(b, { type: 'input', input: 'basicAttack', hitOffsetsMs: [0, 1000] }));
  const giant = a.filter(h => h.action === '巨阙灭迹');
  assert.equal(giant.length, 2);
  const near = battle({ sequence: 1 });
  run(near, enter);
  assert.equal(
    hits(run(near, { type: 'input', input: 'basicAttack', hitOffsetsMs: [0, 999] })).filter(
      h => h.action === '巨阙灭迹',
    ).length,
    1,
  );
  assert.equal(near.observe().resources.清邪剑诀.value, 24);
  assert.ok(!hits(run(near, skill)).some(h => h.action === '巨阙灭迹'));
  assert.equal(b.observe().resources.清邪剑诀.value, 23);
  assert.equal(mod(giant[0], '巨阙灭迹·受伤提升', 'vulnerability'), 0.04);
  assert.equal(mod(giant[1], '巨阙灭迹·受伤提升', 'vulnerability'), 0.08);
  run(b, expire('巨阙灭迹·受伤提升'));
  assert.equal(b.observe().targetCounters?.巨阙灭迹·受伤提升, 1);
  run(b, heavy);
  assert.equal(b.observe().resources.万物和鸣.value, 7);
  assert.equal(b.observe().resources.清邪剑诀.value, 25);
  run(b, basic, basic, basic, basic);
  run(b, tuneBreak);
  assert.ok((lock(b) ?? 0) > b.observe().resources.万物和鸣.value);
  const final = hits(run(b, heavy));
  assert.equal(final[0].damageId, 14130100011);
  assert.equal(final[0].rateScale, 1 + (7 * 0.03) / 2);
  assert.equal(b.observe().resources.万物和鸣.value, 0);
  const five = battle({ sequence: 5 });
  const fiveSkill = hits(run(five, skill));
  assert.equal(fiveSkill[0].damageId, 1413060015);
  assert.equal(hits(run(battle(), skill))[0].damageId, 1413060010);
});

test('公开工具默认模板、五槽词条、首位去重、真实伤害、装备触发/到期和拒绝', async () => {
  const tool = combatTool(toolText('zh'));
  const initial = await tool.execute({ character: 1413 });
  assert.ok(initial.ok);
  assert.equal(initial.build?.source, 'template');
  assert.ok(initial.catalog?.length);
  assert.equal(initial.build?.weapon?.id, 21020106);
  assert.equal(initial.build?.panel.sets[34], 5);
  const panel = initial.build?.panel;
  assert.ok(panel);
  assert.deepEqual(panel.leadBonuses, [{ stat: '气动伤害加成', value: 10 }]);
  assert.equal(panel.stats.气动伤害加成, 70);
  assert.equal(panel.stats.重击伤害加成, 17.2);
  assert.equal(panel.stats.暴击, 81.5);
  assert.equal(panel.stats.暴击伤害, 291);
  assert.equal(panel.contributions.filter(c => c.source === 'weapon_passive' && c.stat === '攻击')[0].value, 12);
  const slots = [1, 2, 3, 4, 5].map(i =>
    panel.contributions.filter(c => c.source === `echo:${i}`).map(c => [c.stat, c.value]),
  );
  assert.deepEqual(slots[0], [
    ['暴击伤害', 44],
    ['攻击', 150],
    ['暴击', 8.1],
    ['暴击伤害', 16.2],
  ]);
  for (const i of [1, 2])
    assert.deepEqual(slots[i], [
      ['气动伤害加成', 30],
      ['攻击', 100],
      ['暴击', 8.1],
      ['暴击伤害', 16.2],
      ['重击伤害加成', 8.6],
    ]);
  for (const i of [3, 4])
    assert.deepEqual(slots[i], [
      ['攻击', 18],
      ['生命', 2280],
      ['暴击', 8.1],
      ['暴击伤害', 16.2],
      ['攻击', 8.6],
    ]);
  const r = await tool.execute({
    character: 1413,
    active: false,
    steps: [
      enter,
      input('intro'),
      basic,
      basic,
      basic,
      basic,
      basic,
      skill,
      heavy,
      basic,
      basic,
      basic,
      basic,
      heavy,
      ult,
      execute('弦歌不绝'),
    ],
  });
  assert.ok(r.ok);
  assert.ok(r.damage?.totalExpected && r.damage.totalExpected > 0);
  assert.deepEqual(r.damage?.unresolved, []);
  assert.ok(r.estimates.length);
  assert.equal(r.state.resources.心剑意.value, 0);
  assert.equal(r.state.targetCounters?.心识锁定, 4);
  assert.equal(r.damage?.hits[0].input.bonus, 0.7999999999999999);
  assert.equal(r.damage?.hits[1].input.bonus, 1.312);
  const bad = await tool.execute({ character: 1413, steps: [heavy] });
  assert.equal(bad.ok, false);
  assert.equal(bad.damage?.totalExpected, 0);
  assert.equal(bad.state.resources.琴心.value, 0);
  const b = createBattle({ character: 1413 });
  const first = hits(run(b, basic));
  assert.equal(mod(first[0], '天傀劫煞', 'aeroBonus'), 0.1);
  assert.equal(
    first[1].modifiers.filter(m => m.source === '天傀劫煞').reduce((sum, m) => sum + m.value, 0),
    0.2,
  );
  for (let i = 1; i < 5; i++) run(b, ready('却邪'), basic);
  const peak = hits(run(b, basic))[0];
  assert.equal(mod(peak, '云琅', 'aeroDefenseIgnore'), 0.1);
  run(b, expire('却邪'), expire('天傀劫煞·集谐'), expire('清邪荡煞之心'));
  const cleared = hits(run(b, basic))[0];
  assert.equal(mod(cleared, '云琅', 'aeroDefenseIgnore'), undefined);
  assert.equal(cleared.modifiers.filter(m => m.source === '天傀劫煞').length, 1);
  const echo = run(b, execute('天傀劫煞'));
  assert.ok(echo.some(h => h.type === 'echoHit' && h.damageId === 28004401));
  assert.equal(b.run([execute('天傀劫煞')]).ok, false);
  for (let rank = 1; rank <= 5; rank++) {
    const c = templateCharacter(1413);
    assert.ok(c?.weapon);
    c.weapon.resonanceLevel = rank;
    const prepared = prepareCombatant(c, battleTarget(1413));
    assert.equal(
      prepared.panel.contributions.find(c => c.source === 'weapon_passive' && c.stat === '攻击')?.value,
      [12, 15, 18, 21, 24][rank - 1],
    );
    assert.deepEqual(prepared.equipment.weapon, 云琅(rank));
    assert.equal(云琅(rank).value, [0.112, 0.14, 0.168, 0.196, 0.224][rank - 1]);
    assert.equal(云琅(rank).atMax[0].value, [0.1, 0.125, 0.15, 0.175, 0.2][rank - 1]);
  }
  assert.ok(prepareTemplate(1413));
  await assert.rejects(tool.execute({ character: 1413, resonanceMode: '昙体仙身' }));
  const compared = await tool.execute({ character: 1413, compareEcho: { slot: 2, mainStat: '攻击' }, steps: [basic] });
  assert.ok(compared.ok && compared.comparison);
});

test('未解锁固有与凝识逾期不赠层，非直接击败即使锁定更高也不继承', () => {
  const noPassive = battle({ passives: [] });
  run(noPassive, enter, basic, tuneBreak);
  assert.equal(noPassive.observe().resources.凝识.value, 0);
  assert.equal(lock(noPassive), 1);
  const b = battle({ resources: full });
  run(b, enter, basic, expire('凝识'), tuneBreak);
  assert.equal(lock(b), 3);
  assert.equal(b.observe().tuning?.strainStacks, 1);
  run(b, heavy);
  assert.equal(lock(b), 6);
  assert.ok(!b.run([expire('昙体仙身')]).ok);
  assert.ok(!b.run([expire('天心空明')]).ok);
  run(b, { type: 'defeat', cause: 'frazzle' });
  assert.equal(b.observe().resources.凝识.value, 0);
  assert.equal(lock(b), undefined);
  assert.throws(() => battle({ sequence: 0, resources: { 凝识: 1.5 }, states: ['凝识'] }));
  assert.throws(() => battle({ resonanceMode: '昙体仙身' }));
});

test('真实默认装备队伍偏移只触发施加者，切出保留归属，三件效果独立到期', () => {
  const t = createTeam([{ character: 1413 }, { character: 1211, resonanceMode: '集谐' }, { character: 1209 }]);
  assert.ok(t.act(enter).ok);
  assert.ok(t.act(basic).ok);
  const own = () => t.observe(1413).equipment?.stacks;
  assert.equal(own()?.却邪, 1);
  assert.equal(own()?.天傀劫煞·集谐, 1);
  assert.equal(own()?.清邪荡煞之心, 1);
  assert.ok(t.swap(1211, 'intro').ok);
  assert.ok(t.act(basic).ok);
  assert.equal(own()?.却邪, 1);
  assert.ok(t.expire(1413, '天傀劫煞·集谐').ok);
  assert.equal(own()?.天傀劫煞·集谐, undefined);
  assert.equal(own()?.却邪, 1);
  assert.equal(own()?.清邪荡煞之心, 1);
  assert.ok(t.expire(1413, '却邪').ok);
  assert.equal(own()?.清邪荡煞之心, 1);
  assert.ok(t.swap(1413, 'normal').ok);
  assert.ok(t.expire(1413, '清邪荡煞之心').ok);
  const result = t.act(basic);
  assert.ok(result.ok);
  assert.equal(mod(hits(result.events)[0], '清邪荡煞之心', 'aeroBonus'), undefined);
});
