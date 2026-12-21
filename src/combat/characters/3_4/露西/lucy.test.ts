import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { prepareCombatant } from '../../../builds/combatant.ts';
import { templateCharacter } from '../../../builds/templates.ts';
import type { BattleEvent, CharacterModel, Command, Input } from '../../../engine/model.ts';
import { startTeam } from '../../../engine/team.ts';
import {
  createBattle,
  prepareTemplate,
  settleCharacterDamage,
  蜃影,
  碎梦亡鬼之魇,
  共鸣回响梦魇亚当重锤,
} from '../../../index.ts';
import { sanhua } from '../../1_0/散华/index.ts';
import { verina } from '../../1_0/维里奈/index.ts';
import { lucy, lucyIntro, lucyRebeccaId, lucyTurretOverload } from './index.ts';

const input = (input: Input): Command => ({ type: 'input', input });
const execute = (action: string): Command => ({ type: 'execute', action });
const expire = (state: string): Command => ({ type: 'stateExpired', state });
const tick = (state: string): Command => ({ type: 'periodicTick', state });
const ready = (group: string): Command => ({ type: 'cooldownReady', group });
const basic = input('basicAttack');
const heavy = input('heavyAttack');
const skill = input('resonanceSkill');
const ult = input('liberation');
const tune = { type: 'tuneBreak' } as const;
const shell = { character: 1511, sequence: 0, passives: ['幽灵义体', '进程破解'], level: 90 };
const hits = (events: BattleEvent[]) => events.filter(e => e.type === 'hit');
const hack = (events: BattleEvent[]) => events.filter(e => e.type === 'tuneHackDamage');
const cast = (events: BattleEvent[]) => events.find(e => e.type === 'cast')?.action;
const ids = (events: BattleEvent[]) => hits(events).map(e => e.damageId);
function run(b: ReturnType<typeof createBattle>, steps: Command[]) {
  const result = b.run(steps);
  assert.ok(result.ok, JSON.stringify(result));
  return result.events;
}
function refuse(b: ReturnType<typeof createBattle>, command: Command) {
  const before = b.observe();
  assert.equal(b.run([command]).ok, false);
  assert.deepEqual(b.observe(), before);
}
const startup = [
  skill,
  skill,
  basic,
  basic,
  heavy,
  ...Array<Command>(4).fill(tick('非正式握手')),
  skill,
  basic,
  basic,
  basic,
  heavy,
  basic,
];

test('有效载荷三种失败与成功命中、衔接和冷却', () => {
  for (const [suffix, seconds] of [
    ['未命中', 4.5],
    ['被打断', 15],
    ['未完成', 15],
  ] as const) {
    const b = createBattle(shell);
    const [event] = run(b, [execute(`共鸣技能·有效载荷·${suffix}`)]);
    assert.deepEqual(ids(event), []);
    assert.ok(event.some(e => e.type === 'cooldown' && e.group === '有效载荷' && e.seconds === seconds));
    assert.equal(b.observe().resources.传输协议.value, 0);
    assert.equal(b.observe().resources.resonance.value, 0);
    assert.equal(b.observe().debuffs.length, 0);
    refuse(b, skill);
    run(b, [ready('有效载荷'), skill]);
    assert.equal(b.observe().inputs.resonanceSkill, '共鸣技能·脉冲干扰');
  }
  const c1 = createBattle({ ...shell, sequence: 1 });
  refuse(c1, execute('共鸣技能·有效载荷·被打断'));
  const b = createBattle(shell);
  const [first, second] = run(b, [skill, skill]);
  assert.deepEqual(ids(first), [151103101, 151103102, 151103103, 151103104, 151103105]);
  assert.deepEqual(ids(second), [151103201, 151103201, 151103302, 151103302, 151103302, 151103303]);
  assert.ok(b.observe().debuffs.includes('骇破·偏移'));
  assert.ok(b.observe().debuffs.includes('傀儡标记'));
  assert.ok(b.observe().states.includes('非正式握手'));
  assert.equal(b.observe().inputs.basicAttack, '普攻第2段');
  refuse(b, execute('共鸣技能·脉冲干扰'));
  const intro = createBattle({ ...shell, active: false, sequence: 1 });
  const [event] = run(intro, [input('intro')]);
  assert.ok(hits(event)[0].modifiers.some(m => m.source === '月球、船票与梦想' && m.value === 0.2));
  run(intro, [skill, skill]);
  assert.equal(intro.observe().resources.传输协议.value, 54);
  assert.equal(intro.observe().resources.传输协议.confidence, 'estimated');
  run(intro, Array(10).fill(tick('非正式握手')));
  assert.equal(intro.observe().resources.传输协议.value, 100);
  refuse(intro, tick('非正式握手'));
  assert.equal(intro.observe().inputs.resonanceSkill, '共鸣技能·死锁');
});

test('普攻、持续射击、重击与空中/闪避衔接及显式耐力', () => {
  const b = createBattle({ ...shell, stamina: 100 });
  const [held, z1, z2] = run(b, [{ type: 'execute', action: '普攻第一段·持续射击', holdHits: 8 }, heavy, heavy]);
  assert.equal(hits(held).length, 9);
  assert.equal(cast(z1), '重击第一段');
  assert.equal(cast(z2), '重击第二段');
  assert.equal(b.observe().stamina, 60);
  run(b, [input('jump'), basic]);
  assert.equal(b.observe().inputs.basicAttack, '普攻第2段');
  assert.equal(b.observe().stamina, 30);
  run(b, [{ type: 'dodgeSuccess' }, basic]);
  assert.equal(b.observe().inputs.basicAttack, '普攻第4段');
  assert.equal(b.observe().inputs.heavyAttack, '重击第二段');
  run(b, [heavy, heavy]);
  refuse(b, heavy);
  const c = createBattle(shell);
  const events = run(c, [basic, basic, basic, heavy]);
  assert.deepEqual(events.map(cast).filter(Boolean), ['普攻第1段', '普攻第2段', '普攻第3段', '重击第二段']);
  const swap = createBattle(shell);
  run(swap, [basic, basic, basic, input('swapOut'), input('swapIn'), basic]);
  assert.equal(swap.observe().inputs.heavyAttack, '重击第一段');
});

test('算法压缩、满根权限及SQL逐击，解放清空，六链条件性重击易伤', () => {
  const b = createBattle(shell);
  const events = run(b, startup);
  assert.deepEqual(events.map(cast).filter(Boolean), [
    '共鸣技能·有效载荷',
    '共鸣技能·脉冲干扰',
    '普攻第2段',
    '普攻第3段',
    '重击第二段',
    '共鸣技能·死锁',
    '普攻·线程撕裂第2段',
    '普攻·线程撕裂第3段',
    '普攻·线程撕裂第4段',
    '重击·双线程',
    '重击·多线程',
  ]);
  const multiEvent = events.at(-1);
  assert.ok(multiEvent);
  assert.deepEqual(ids(multiEvent), [151102421, 151102422, 151102422, 151102422]);
  assert.equal(b.observe().resources.根权限.value, 0);
  assert.equal(b.observe().resources.根权限.confidence, 'confirmed');
  assert.equal(b.observe().inputs.liberation, '共鸣解放·暗网深潜');
  assert.ok(!b.observe().states.includes('SQL'));
  run(b, [expire('算法压缩·多线程倒计时')]);
  assert.ok(!b.observe().states.includes('算法压缩'));
  assert.equal(b.observe().inputs.liberation, '共鸣解放·网络行者');

  const c2 = createBattle({ ...shell, sequence: 2, states: ['算法压缩', 'SQL'], resources: { 根权限: 100 } });
  const [, multi] = run(c2, [heavy, basic]);
  assert.deepEqual(ids(multi), [151102441, 151102442, 151102442, 151102442]);
  run(c2, [skill]);
  assert.ok(!c2.observe().states.includes('SQL'));
  const noSQL = createBattle({
    ...shell,
    states: ['算法压缩'],
    resources: { 根权限: 100 },
    hp: { current: 100, max: 100 },
  });
  const [, plain] = run(noSQL, [heavy, basic]);
  assert.deepEqual(ids(plain), [151102411, 151102412, 151102412, 151102412]);
  assert.ok(plain.some(e => e.type === 'hpChange' && e.after === 80));
  const c6 = createBattle({ ...shell, sequence: 6, states: ['算法压缩'], resources: { 根权限: 100 } });
  const [first, second] = run(c6, [heavy, basic]);
  assert.ok(hits(first).every(h => !h.modifiers.some(m => m.stat === 'vulnerability')));
  assert.ok(
    hits(second)
      .slice(1)
      .every(h => h.modifiers.some(m => m.stat === 'vulnerability' && m.value === 0.4)),
  );
  const grounded = createBattle({ ...shell, states: ['算法压缩'], resources: { 根权限: 100 } });
  run(grounded, [heavy, input('land')]);
  refuse(grounded, execute('重击·多线程'));
  assert.equal(grounded.observe().inputs.basicAttack, '普攻·线程撕裂第2段');
  const swapped = createBattle({ ...shell, states: ['算法压缩'], resources: { 根权限: 100 } });
  run(swapped, [heavy, input('swapOut'), input('swapIn')]);
  refuse(swapped, expire('露西空中'));
  assert.equal(swapped.observe().inputs.basicAttack, '重击·多线程');
  run(swapped, [basic]);
  const single = createBattle({ ...shell, states: ['算法压缩'] });
  refuse(single, execute('重击·双线程'));
  run(single, [heavy, basic]);
  assert.equal(single.observe().inputs.basicAttack, '普攻·线程撕裂第2段');
});

test('协议界面次序、扣费、拒绝、无标记及到期自动收招', () => {
  const partial = createBattle({ ...shell, states: ['协议界面', '欺骗程式·义体故障·已选'] });
  assert.equal(partial.observe().resources.Ram.value, 20);
  assert.throws(
    () => createBattle({ ...shell, states: ['协议界面', '欺骗程式·义体故障·已选'], resources: { Ram: 24 } }),
    /invalid_state/,
  );
  const b = createBattle(shell);
  refuse(b, execute('欺骗程式·义体故障'));
  run(b, [ult]);
  assert.equal(b.observe().resources.Ram.value, 24);
  refuse(b, skill);
  const [one, two, three, four, five, finish] = run(b, Array(6).fill(basic));
  assert.deepEqual([one, two, three, four, five, finish].map(cast), [
    '欺骗程式·集群入侵',
    '欺骗程式·义体故障',
    '欺骗程式·突破协议',
    '欺骗程式·突触熔融',
    '欺骗程式·运动失能',
    '覆写篡改',
  ]);
  assert.equal(hack(five)[0].damageId, 151102003);
  assert.equal(hack(five)[0].response, false);
  assert.deepEqual(ids(finish), [151104101]);
  assert.ok(hits(finish)[0].modifiers.some(m => m.stat === 'vulnerability' && m.value === 0.05));
  assert.ok(hits(finish)[0].modifiers.some(m => m.stat === 'defenseReduction' && m.value === 0.05));
  assert.equal(b.observe().resources.Ram.value, 0);
  assert.ok(!b.observe().states.includes('协议界面'));
  refuse(b, execute('覆写篡改'));
  const c = createBattle({ ...shell, sequence: 3, states: ['算法压缩', '暗网深潜待用'] });
  run(c, [ult, execute('欺骗程式·运动失能')]);
  assert.equal(c.observe().resources.Ram.value, 26);
  refuse(c, execute('欺骗程式·运动失能'));
  const [end] = run(c, [expire('协议界面')]);
  assert.deepEqual(ids(end), [151104211]);
  assert.ok(hits(end)[0].modifiers.some(m => m.stat === 'critDamage' && m.value === 1));
  const empty = createBattle(shell);
  run(empty, [execute('共鸣解放·网络行者·无标记')]);
  for (const name of ['集群入侵', '义体故障', '突破协议', '突触熔融', '运动失能', '武装故障', '赛博精神病'])
    refuse(empty, execute(`欺骗程式·${name}`));
  assert.equal(empty.observe().resources.Ram.value, 24);
  run(empty, [execute('协议界面·重新标记'), execute('欺骗程式·义体故障'), heavy]);
  assert.ok(empty.observe().debuffs.includes('欺骗程式·义体故障'));
  const noMark = createBattle(shell);
  run(noMark, [execute('共鸣解放·网络行者·无标记')]);
  assert.deepEqual(ids(run(noMark, [expire('协议界面')])[0]), []);
  const budget = createBattle(shell);
  run(budget, [ult, ...Array(5).fill(basic)]);
  assert.equal(budget.observe().resources.Ram.value, 3);
  refuse(budget, execute('欺骗程式·武装故障'));
  refuse(budget, execute('欺骗程式·赛博精神病'));
  run(budget, [basic]);
  for (const targetRank of ['common', 'overlord'] as const) {
    const p = createBattle({ ...shell, targetRank, sequence: 2 });
    run(p, [ult, ...Array(7).fill(basic)]);
    assert.equal(p.observe().resources.Ram.value, 0);
    assert.equal(p.observe().debuffs.includes('欺骗程式·赛博精神病·中立'), targetRank === 'common');
    run(p, [basic]);
  }
});

test('骇破响应五击、三链和网络后门、傀儡资格及快捷响应', () => {
  const b = createBattle(shell);
  const [, response] = run(b, [skill, tune]);
  assert.deepEqual(
    hack(response).map(h => h.damageId),
    [151107101, 151107111, 151107111, 151107111, 151107111],
  );
  assert.ok(hack(response).every(h => h.response));
  refuse(b, tune);
  const c6 = createBattle({ ...shell, sequence: 6 });
  const [, six] = run(c6, [skill, tune]);
  assert.ok(hack(six).every(h => h.vulnerability === 0.6));
  const c3 = createBattle({ ...shell, sequence: 3 });
  const [, r] = run(c3, [skill, tune]);
  assert.deepEqual(
    hack(r).map(h => h.damageId),
    [151107102, 151107112, 151107112, 151107112, 151107112],
  );
  const c2 = createBattle({ ...shell, sequence: 2 });
  const [, pulse] = run(c2, [skill, skill]);
  assert.equal(hits(pulse).at(-1)?.damageId, 151103601);
  assert.equal(hits(pulse).at(-1)?.damageType, 'heavy');
  assert.ok(c2.observe().debuffs.includes('欺骗程式·义体故障'));
  const c1 = createBattle({ ...shell, sequence: 1 });
  run(c1, [
    skill,
    ult,
    execute('欺骗程式·义体故障'),
    execute('欺骗程式·突破协议'),
    heavy,
    { type: 'defeat' },
    { type: 'lockTarget' },
  ]);
  assert.ok(c1.observe().debuffs.includes('欺骗程式·义体故障'));
  assert.ok(c1.observe().debuffs.includes('欺骗程式·突破协议'));
  assert.equal(c1.observe().buffs.find(b => b.source === '网络后门' && b.stat === 'amplification')?.value, 0.1);
  run(c1, [ready('有效载荷'), skill, { type: 'defeat' }]);
  assert.equal(c1.observe().buffs.find(b => b.source === '网络后门' && b.stat === 'amplification')?.value, 0.25);
  const small = createBattle({ ...shell, targetRank: 'elite' });
  run(small, [skill, { type: 'defeat' }]);
  assert.ok(!small.observe().buffs.some(b => b.source === '网络后门'));
  const fusion = createBattle(shell);
  run(fusion, [skill, { type: 'defeat', cause: 'fusionBurst' }]);
  assert.ok(!fusion.observe().buffs.some(b => b.source === '网络后门'));
});

test('光学欺骗8秒与受击反应、五链上限及盾事件', () => {
  const b = createBattle(shell);
  run(b, [tick('光学欺骗·未受伤')]);
  assert.equal(b.observe().resources.光学欺骗.value, 1);
  refuse(b, tick('光学欺骗·未受伤'));
  const [plain] = run(b, [{ type: 'damageTaken' }]);
  assert.ok(!plain.some(e => e.type === 'dodgeSuccess'));
  assert.equal(b.observe().resources.光学欺骗.value, 0);
  run(b, [tick('光学欺骗·未受伤'), ready('光学欺骗·触发间隔')]);
  const [reaction] = run(b, [{ type: 'damageTaken', reaction: 'knockup' }]);
  assert.ok(reaction.some(e => e.type === 'dodgeSuccess'));
  assert.equal(b.observe().inputs.basicAttack, '闪避反击');
  const c5 = createBattle({ ...shell, sequence: 5, hp: { current: 40, max: 100 } });
  run(c5, [tick('光学欺骗·未受伤'), tick('光学欺骗·未受伤')]);
  assert.equal(c5.observe().resources.光学欺骗.value, 2);
  const [shield] = run(c5, [{ type: 'damageTaken', reaction: 'interrupted' }]);
  assert.ok(shield.some(e => e.type === 'shield' && e.source === '光学欺骗'));
  assert.ok(c5.observe().cooldowns.includes('光学欺骗·五链间隔'));
  const half = createBattle({ ...shell, sequence: 5, hp: { current: 50, max: 100 } });
  run(half, [{ type: 'damageTaken' }]);
  assert.equal(half.observe().resources.光学欺骗.value, 0);
  assert.ok(!half.observe().cooldowns.includes('光学欺骗·五链间隔'));
  const airborne = createBattle({ ...shell, states: ['露西空中'], resources: { 光学欺骗: 1 } });
  const [air] = run(airborne, [{ type: 'damageTaken', reaction: 'knockup' }]);
  assert.ok(!air.some(e => e.type === 'dodgeSuccess'));
  const locked = createBattle({ ...shell, passives: [] });
  refuse(locked, tick('光学欺骗·未受伤'));
});

test('反制程序激活后切出结束，队伍四链和丽贝卡联动接口', () => {
  // Simulate a listener with Rebecca's ID without implementing her character.
  const partner = (base: CharacterModel, id: number): CharacterModel => ({
    ...base,
    id,
    onCast: a => (a.input === 'dodge' ? { tuneShift: '骇破·偏移' } : {}),
    onAllyCast: event =>
      event.origin === 1511 && event.action === lucyIntro
        ? { states: [{ name: lucyTurretOverload, seconds: 4 }] }
        : undefined,
  });
  const rebecca = partner(sanhua, lucyRebeccaId);
  const other = partner(verina, 1503);
  const team = startTeam([{ ...shell, sequence: 4 }, { character: lucyRebeccaId }, { character: 1503 }], id => ({
    model: id === 1511 ? lucy : id === lucyRebeccaId ? rebecca : other,
    element: id === 1511 ? 'spectro' : 'glacio',
  }));
  assert.ok(team.act(skill).ok);
  assert.ok(team.swap(lucyRebeccaId, 'intro').ok);
  assert.ok(team.observe(1511).states.includes('反制程序'));
  const next = team.act(basic);
  assert.ok(next.ok && hits(next.events).some(e => e.modifiers.some(m => m.source === '反制程序' && m.value === 0.25)));
  assert.ok(team.swap(1503, 'normal').ok);
  assert.ok(team.observe(1511).states.includes('反制程序'));
  assert.ok(team.act({ type: 'damageTaken' }).ok);
  assert.ok(team.observe(1503).debuffs.includes('反制程序·停滞'));
  assert.ok(
    team.trace.some(t =>
      t.events.some(e => e.type === 'damageReduction' && e.source === '反制程序' && e.recipient === 1503),
    ),
  );
  assert.ok(team.act(input('dodge')).ok);
  const activated = team.act(basic);
  assert.ok(
    activated.ok && hits(activated.events).some(e => e.modifiers.some(m => m.source === '反制程序' && m.value === 0.2)),
  );
  assert.ok(
    activated.ok &&
      hits(activated.events).some(e => e.modifiers.some(m => m.source === '夜之城没有活着的传奇' && m.value === 0.2)),
  );
  assert.ok(team.swap(lucyRebeccaId, 'normal').ok);
  assert.ok(!team.observe(1511).states.includes('反制程序'));
  assert.ok(team.act({ type: 'defeat' }).ok);
  const boosted = team.act(basic);
  assert.ok(
    boosted.ok && hits(boosted.events).some(e => e.modifiers.some(m => m.source === '网络后门' && m.value === 0.1)),
  );
  assert.ok(hits(boosted.ok ? boosted.events : []).every(e => !e.modifiers.some(m => m.source === '反制程序')));
  assert.ok(team.swap(1511, 'intro').ok);
  assert.ok(team.observe(lucyRebeccaId).states.includes(lucyTurretOverload));
  assert.ok(team.act(skill).ok);
  assert.ok(team.swap(lucyRebeccaId, 'normal').ok);
  assert.ok(team.act(input('dodge')).ok);
  assert.ok(team.act(tune).ok);
  assert.ok(team.trace.some(t => t.character === 1511 && hack(t.events).length === 5));
});

test('默认装备、词条、精炼档位和公开工具可执行伤害', async () => {
  const c = templateCharacter(1511);
  assert.ok(c?.weapon);
  const template = prepareTemplate(1511);
  assert.ok(template);
  for (let rank = 1; rank <= 5; rank++) {
    const p = prepareCombatant(
      { ...c, weapon: { ...c.weapon, resonanceLevel: rank } },
      { enemyLevel: 100, spectroResistance: 0.1 },
    );
    assert.equal(p.panel.contributions.find(x => x.source === 'weapon_passive')?.value, 12 + 3 * (rank - 1));
    assert.equal(蜃影(rank).effects[0].value, [0.2, 0.25, 0.3, 0.35, 0.4][rank - 1]);
    assert.equal(蜃影(rank).effects[1].stats[1].value, [0.1, 0.125, 0.15, 0.175, 0.2][rank - 1]);
  }
  assert.equal(碎梦亡鬼之魇(0), undefined);
  assert.equal(碎梦亡鬼之魇(1)?.pieces, 1);
  assert.equal(共鸣回响梦魇亚当重锤(5).multiplier, 2.736);
  const tool = combatTool(toolText('zh'));
  const initial = await tool.execute({ character: 1511 });
  assert.equal(initial.build?.source, 'template');
  assert.deepEqual(initial.build?.panel.sets, { 5: 2, 11: 2, 32: 1 });
  assert.deepEqual(initial.build?.panel.leadBonuses, [{ stat: '暴击', value: 15 }]);
  assert.deepEqual(initial.build?.panel.excluded, []);
  assert.deepEqual(
    initial.build?.slots?.map(s => s.cost),
    [4, 3, 3, 1, 1],
  );
  const contributions = (slot: number) =>
    initial.build?.panel.contributions.filter(c => c.source === `echo:${slot}`).map(c => [c.stat, c.value]);
  assert.deepEqual(contributions(1), [
    ['暴击', 22],
    ['攻击', 150],
    ['暴击', 8.1],
    ['暴击伤害', 16.2],
  ]);
  for (const slot of [2, 3])
    assert.deepEqual(contributions(slot), [
      ['衍射伤害加成', 30],
      ['攻击', 100],
      ['暴击', 8.1],
      ['暴击伤害', 16.2],
      ['重击伤害加成', 8.6],
    ]);
  for (const slot of [4, 5])
    assert.deepEqual(contributions(slot), [
      ['攻击', 18],
      ['生命', 2280],
      ['暴击', 8.1],
      ['暴击伤害', 16.2],
      ['攻击', 8.6],
    ]);
  const result = await tool.execute({ character: 1511, steps: [...startup, tune, ult, ...Array(6).fill(basic)] });
  assert.equal(result.ok, true);
  assert.deepEqual(result.damage?.unresolved, []);
  assert.ok((result.damage?.totalExpected ?? 0) > 0);
  assert.equal(result.damage?.additional.filter(x => x.event.type === 'tuneHackDamage').length, 6);
  assert.equal(result.damage?.hits[0].input.critRate, 0.905);
  assert.ok(!result.damage?.hits[0].event.modifiers.some(m => m.source === '碎梦亡鬼之魇'));
  assert.ok(
    result.damage?.hits.some(
      x =>
        x.event.type === 'hit' &&
        x.event.damageType === 'heavy' &&
        x.event.modifiers.some(m => m.source === '碎梦亡鬼之魇' && m.stat === 'heavyBonus' && m.value === 0.35),
    ),
  );
  assert.ok(
    result.damage?.hits.some(
      x =>
        x.event.type === 'hit' &&
        x.event.damageType === 'heavy' &&
        x.event.modifiers.some(m => m.source === '蜃影' && m.stat === 'defenseIgnore'),
    ),
  );
  assert.ok(
    result.damage?.hits
      .filter(x => x.event.type === 'hit' && x.event.damageType === 'resonanceSkill')
      .every(x => !x.event.modifiers.some(m => m.source === '蜃影' && m.stat === 'defenseIgnore')),
  );
  assert.ok(result.estimates.length > 0);
  const echo = await tool.execute({ character: 1511, steps: [execute('共鸣回响·梦魇亚当·重锤')] });
  assert.equal(echo.ok, true);
  assert.deepEqual(echo.damage?.unresolved, []);
  const failure = await tool.execute({
    character: 1511,
    steps: [ult, execute('欺骗程式·义体故障'), execute('欺骗程式·义体故障')],
  });
  assert.equal(failure.ok, false);
  assert.equal(failure.state.resources.Ram.value, 20);
  const miss = await tool.execute({ character: 1511, steps: [execute('共鸣技能·有效载荷·未命中'), skill] });
  assert.equal(miss.ok, false);
  assert.equal(miss.state.resources.传输协议.value, 0);
  await assert.rejects(() => tool.execute({ character: 1511, resonanceMode: '骇破' }));
  const compared = await tool.execute({
    character: 1511,
    compareEcho: { slot: 2, mainStat: '攻击' },
    steps: [skill, skill, basic],
  });
  assert.equal(compared.ok, true);
  assert.ok(compared.comparison);
  const noEquipment = createBattle(shell);
  const events = run(noEquipment, [skill, tune, ult, execute('欺骗程式·运动失能'), heavy]);
  const damage = settleCharacterDamage(1511, events, template.setup);
  assert.deepEqual(damage.unresolved, []);
});
