import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createBattle,
  createTeam,
  settleCharacterDamage,
  type BattleEvent,
  type Input,
  type BattleOptions,
  type Command,
  梦魇赫卡忒,
  幽冥的忘忧章,
  失序彼岸之梦,
} from '../../../index.ts';
import { battleTarget, templateCharacter } from '../../../builds/templates.ts';
import { prepareCombatant } from '../../../builds/combatant.ts';
import { 梦魇无常凶鹭 } from '../../../echoes/梦魇·无常凶鹭/index.ts';
import { 无常凶鹭 } from '../../../echoes/无常凶鹭/index.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { rates, hitEnergy } from './data.ts';

const character = 1608;
const passives = ['变音符', '八重奏'];
const input = (input: Input) => ({ type: 'input' as const, input });
const execute = (action: string) => ({ type: 'execute' as const, action });
const expired = (state: string) => ({ type: 'stateExpired' as const, state });
const ready = (group: string) => ({ type: 'cooldownReady' as const, group });
const basic = input('basicAttack');
const skill = input('resonanceSkill');
const heavy = input('heavyAttack');
const burst = input('liberation');
const outro = execute('未完成的曲目');
const echo = execute('梦魇·赫卡忒');
const tick = { type: 'periodicTick', state: '赫卡忒后台普攻' } as const;
const notes = ['管乐', '彩乐', '弦乐', '管乐', '彩乐', '弦乐'].map((note, i) => `乐声${i + 1}·${note}`);
const full = ['定音', ...notes];
const conducting = ['指挥状态', '永生组歌待用', '演奏第1枚乐声', ...notes];
const build = (options: Partial<BattleOptions> = {}) => createBattle({ character, sequence: 0, passives, ...options });
const hits = (events: readonly BattleEvent[]) => events.filter(e => e.type === 'hit');
const modifier = (
  event: { modifiers: readonly { source: string; stat: string; value: number }[] },
  source: string,
  stat: string,
) => event.modifiers.find(m => m.source === source && m.stat === stat)?.value;
const near = (actual: number | null | undefined, expected: number) =>
  assert.ok(actual != null && Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
const run = (b: ReturnType<typeof build>, steps: readonly Command[]) => {
  const r = b.run(steps);
  assert.ok(r.ok, JSON.stringify(r));
  return r.events;
};
const obtain = [skill, basic, ...Array.from({ length: 8 }, () => basic)];

test('公开工具模板、每槽和面板，首位与三件套仅计一次，武器在首击后生效', async () => {
  const tool = combatTool(toolText('zh'));
  const initial = await tool.execute({ character });
  const b = initial.build;
  assert.ok(b);
  assert.equal(b.source, 'template');
  assert.deepEqual(b.weapon, { id: 21050066, level: 90, breach: 6, rank: 1 });
  assert.equal(b.sequence, 0);
  assert.deepEqual(b.passives, passives);
  assert.deepEqual(
    b.slots?.map(s => [s.cost, s.sonata?.id, ...s.mainStats.map(x => x.value)]),
    [
      [4, 19, '44%', '150'],
      [3, 19, '30%', '100'],
      [3, 19, '30%', '100'],
      [1, 6, '18%', '2280'],
      [1, 6, '18%', '2280'],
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
      [...crit, ['共鸣技能伤害加成', '8.6%']],
      [...crit, ['共鸣技能伤害加成', '8.6%']],
      [...crit, ['攻击', '8.6%']],
      [...crit, ['攻击', '8.6%']],
    ],
  );
  assert.ok(b.slots?.every(s => s.level === 25 && s.quality === 5));
  assert.equal(b.equipment.echo?.id, 6000115);
  assert.equal(b.setup.attack, 2164);
  near(b.setup.critRate, 0.778);
  near(b.setup.critDamage, 2.75);
  near(b.setup.havocBonus, 0.7);
  near(b.setup.typeBonus?.resonanceSkill, 0.172);
  assert.deepEqual(b.panel.excluded, []);
  assert.equal(initial.state.resources.余响.value, 10);
  assert.equal(initial.state.resources.resonance.max, 0);
  const r = await tool.execute({
    character,
    steps: [echo, ...obtain, heavy, burst, basic, basic, basic, expired('演奏第1枚乐声'), basic, basic, basic],
  });
  assert.ok(r.ok);
  assert.ok(r.damage);
  assert.deepEqual(r.damage.unresolved, []);
  near(r.damage.totalExpected, 414491.242655162);
  const damage = r.damage.hits;
  assert.equal(damage.length, 65);
  assert.equal(damage[0].event.damageId, 28002901);
  near(damage[0].input.bonus, 1.37);
  near(damage[0].input.critRate, 0.978);
  near(damage[0].input.critDamage, 3);
  near(damage[0].input.amplification ?? 0, 0);
  near(damage[1].input.amplification, 0.32);
  near(damage[1].input.defenseIgnore, 0.08);
  const finisher = damage.find(h => h.event.damageId === 1608008003);
  assert.ok(finisher);
  near(finisher.input.multiplier, rates[1][1608008003][9] / 10000 + 0.8255 * 10);
  assert.equal(damage.filter(h => h.event.damageId === 1608008002).length, 8);
  assert.equal(r.state.resources.resonance.value, 0);
  assert.equal(r.state.resources.乐声.value, 6);
  assert.ok(r.state.states.includes('演奏第2枚乐声'));
  assert.equal(
    r.trace.find(t => t.action === '往日深渊的圆舞曲')?.ledger?.find(l => l.resource === 'resonance')?.nominal,
    0,
  );
  const comparison = await tool.execute({ character, steps: [echo], compareEcho: { slot: 2, sonataId: 6 } });
  assert.ok(comparison.ok);
  assert.ok(comparison.comparison?.ok);
  assert.ok(comparison.comparison.total);
  assert.ok(comparison.comparison.total.delta < 0);
  assert.deepEqual(comparison.comparison.sets.after, { 6: 3, 19: 2 });
  const bad = await tool.execute({ character, steps: [burst] });
  assert.equal(bad.ok, false);
  assert.equal(bad.failure?.reason.type, 'pending_state');
  assert.equal(bad.state.resources.余响.value, 10);
});

test('重世两种派生、普攻与技能逐击、彩音优先保留和切入衔接', () => {
  const b = build({ equipment: { echo: 梦魇赫卡忒(5) } });
  const a = run(b, [echo, skill, skill, basic, basic, basic, basic]);
  assert.deepEqual(
    a.map(e => hits(e).length),
    [0, 2, 6, 2, 1, 6, 7],
  );
  assert.ok(b.observe().states.includes('乐声1·彩乐'));
  assert.ok(b.observe().states.includes('乐声2·管乐'));
  assert.ok(b.observe().states.includes('乐声3·弦乐'));
  assert.ok(b.observe().states.includes('乐声4·弦乐'));
  const cast = a[1].find(e => e.type === 'cast');
  assert.equal(cast?.action, '稍纵即逝的梦呓');
  assert.ok(a[1].some(e => e.type === 'resource' && e.source === 'hit:1608101001' && e.base === 6.67));
  assert.equal(hitEnergy[1608003002], 52);
  run(b, [ready('resonanceSkill'), skill, basic]);
  assert.equal(b.observe().resources.乐声.value, 6);
  run(b, [basic, basic, basic]);
  assert.ok(b.observe().states.includes('乐声1·彩乐'));
  assert.ok(b.observe().states.includes('乐声2·弦乐'));
  assert.equal(b.observe().inputs.basicAttack, '亡与死的乐章');
  const before = b.observe();
  assert.equal(b.execute('稍纵即逝的梦呓').ok, false);
  assert.deepEqual(b.observe(), before);
  const plain = build({ active: false });
  const entry = run(plain, [input('swapIn'), basic, basic]);
  assert.deepEqual(
    entry.map(e => hits(e).length),
    [2, 1, 6],
  );
  assert.equal(plain.observe().inputs.resonanceSkill, '永不消逝的梦呓');
  const intro = build({ active: false });
  run(intro, [input('intro'), basic]);
  assert.ok(intro.observe().states.includes('乐声1·彩乐'));
  const counter = build();
  const c = run(counter, [{ type: 'dodgeSuccess' }, basic, basic]);
  assert.deepEqual(
    c.map(e => hits(e).length),
    [0, 1, 6],
  );
  const noPassive = build({ passives: [], active: false });
  run(noPassive, [input('intro'), basic]);
  assert.ok(noPassive.observe().states.includes('乐声1·弦乐'));
});

test('定音锁乐声、谱曲冷却、谢幕五种入口和显式推进乐声', () => {
  const b = build({ states: notes });
  run(b, [heavy]);
  assert.ok(b.observe().states.includes('定音'));
  assert.ok(b.observe().cooldowns.includes('谱曲'));
  run(b, [skill, skill]);
  assert.deepEqual(
    b.observe().states.filter(s => s.startsWith('乐声')),
    notes,
  );
  assert.equal(b.execute('谱曲终末').ok, false);
  run(b, [execute('谢幕')]);
  assert.equal(b.observe().resources.乐声.value, 0);
  assert.ok(!b.observe().states.includes('定音'));
  assert.ok(b.observe().cooldowns.includes('谱曲'));
  const active = build({ states: full });
  run(active, [burst, basic, input('dodge'), basic, input('jump')]);
  assert.equal(active.observe().inputs.basicAttack, '强化攻击·管乐·赫卡忒');
  const e = run(active, [expired('演奏第1枚乐声'), basic, basic, basic, basic]);
  assert.deepEqual(
    hits(e[1]).map(h => h.damageId),
    [1608301131, 1608301132],
  );
  assert.equal(active.observe().resources.余响.value, 10);
  assert.equal(active.run([tick]).ok, false);
  const end = run(active, [expired('指挥状态')]);
  assert.deepEqual(
    hits(end[0]).map(h => h.damageId),
    [1608302006],
  );
  assert.equal(active.observe().resources.乐声.value, 0);
  assert.ok(!active.observe().states.includes('永生组歌待用'));
  const early = build({ states: conducting, active: false });
  assert.deepEqual(
    hits(run(early, [tick])[0]).map(h => h.damageId),
    [1608301001],
  );
  assert.deepEqual(
    hits(run(early, [input('swapIn')])[0]).map(h => h.damageId),
    [1608302006],
  );
  const expiredOff = build({ states: conducting, active: false });
  run(expiredOff, [expired('指挥状态')]);
  assert.ok(expiredOff.observe().states.includes('谢幕待用'));
  assert.equal(expiredOff.observe().resources.乐声.value, 0);
  assert.deepEqual(
    hits(run(expiredOff, [input('swapIn')])[0]).map(h => h.damageId),
    [1608302006],
  );
  const reintro = build({ states: conducting, active: false });
  assert.deepEqual(
    hits(run(reintro, [input('intro')])[0]).map(h => h.damageId),
    [1608302002],
  );
  assert.equal(reintro.observe().resources.乐声.value, 0);
  assert.equal(reintro.observe().inputs.basicAttack, '普攻第三段');
  const late = build({ states: conducting, active: false });
  run(late, [expired('指挥状态')]);
  assert.deepEqual(
    hits(run(late, [input('intro')])[0]).map(h => h.damageId),
    [1608302002],
  );
  const final = build({ states: full });
  run(final, [burst, ...Array.from({ length: 6 }, (_, i) => expired(`演奏第${i + 1}枚乐声`))]);
  assert.ok(!final.observe().states.includes('指挥状态'));
  assert.equal(final.observe().resources.乐声.value, 0);
});

test('共鸣链全部覆盖，二链倍率、余响初始与溢出、四链和六链命中', () => {
  for (let sequence = 0; sequence <= 6; sequence++) {
    const b = build({ sequence, states: notes, resources: { 余响: 12 } });
    const result = run(b, [heavy]);
    const damage = hits(result[0]);
    const final = damage.at(-1);
    assert.ok(final);
    assert.equal(final.damageId, sequence >= 2 ? 1608028003 : 1608008003);
    near(final.rateBonusByLevel?.[9], 0.8255 * (sequence >= 2 ? 24 * 1.75 : 12));
    assert.equal(modifier(final, '匕首，消弭妄想的力量', 'echoAmplification'), undefined);
    assert.equal(b.observe().resources.余响.value, sequence >= 2 ? 24 : 12);
    assert.equal(b.observe().resources.余响溢出.value, sequence >= 2 ? 2 : 0);
    assert.equal(
      b.observe().states.filter(s => s.startsWith('乐声') && s.endsWith('彩乐')).length,
      sequence >= 3 ? 6 : 2,
    );
    assert.equal(
      b.observe().buffs.some(s => s.source === '火炬，新径启行的引导'),
      sequence >= 4,
    );
    run(b, [burst]);
    const command = run(b, [basic, basic, basic]);
    const last = hits(command[2])[0];
    assert.equal(last.damageType, 'echo');
    assert.equal(modifier(last, '匕首，消弭妄想的力量', 'echoAmplification'), sequence >= 3 ? 0.8 : undefined);
    assert.equal(modifier(last, '深夜，走出安息与终结', 'havocBonus'), sequence >= 6 ? 0.6 : undefined);
    assert.equal(last.damageId, sequence >= 6 ? 1608361131 : sequence >= 3 ? 1608301131 : 1608301121);
    const derivation = build({ sequence, states: ['重世'], resources: { 余响: 21 } });
    const r = run(derivation, [basic]);
    const h = hits(r[0]);
    assert.equal(h[0].damageId, sequence >= 1 ? 1608014013 : 1608004013);
    assert.equal(h.filter(h => h.action === '重世幻象·赫卡忒').length, sequence >= 6 ? 1 : 0);
    assert.equal(derivation.observe().resources.余响.value, sequence >= 6 ? 24 : 21);
    assert.equal(derivation.observe().resources.余响溢出.value, sequence >= 6 ? 5 : 0);
  }
  const cap = build({ sequence: 2, states: notes, resources: { 余响: 24, 余响溢出: 95 } });
  run(cap, [heavy]);
  assert.equal(cap.observe().resources.余响溢出.value, 100);
  const outOfCombat = build({
    sequence: 1,
    states: ['脱战4秒', '脱战30秒'],
    resources: { 余响: 24, 余响溢出: 100 },
  });
  run(outOfCombat, [expired('脱战4秒'), expired('脱战30秒')]);
  assert.equal(outOfCombat.observe().resources.余响.value, 0);
  assert.equal(outOfCombat.observe().resources.余响溢出.value, 0);
  assert.ok(outOfCombat.observe().states.includes('乐声1·彩乐'));
  assert.ok(outOfCombat.observe().states.includes('乐声2·彩乐'));
  assert.equal(build({ active: false }).observe().resources.余响.value, 10);
  assert.equal(build({ resources: { 余响: 0 } }).observe().resources.余响.value, 0);
  assert.equal(build({ passives: [] }).observe().resources.余响.value, 0);
});

test('延奏切出后两次强化独立于声骸次数，旧交接增益清除，下一位重击享受双加深', () => {
  const t = createTeam([
    { character: 1607, sequence: 0 },
    { character, states: full, sequence: 6, passives },
    { character: 1604, sequence: 0 },
  ]);
  assert.ok(t.swap(character, 'intro').ok);
  assert.ok(t.act(burst).ok);
  const before = t.trace.length;
  assert.ok(t.swap(1604, 'intro').ok);
  const handover = t.trace.slice(before);
  const follow = handover.flatMap(x => hits(x.events)).filter(h => h.source === character);
  assert.equal(follow.length, 4);
  assert.ok(
    handover.findIndex(step => hits(step.events).some(h => h.source === character)) <
      handover.findIndex(step => hits(step.events).some(h => h.source === 1604)),
  );
  assert.ok(follow.every(h => h.damageType === 'echo' && h.action === '强化攻击·管乐·赫卡忒'));
  assert.ok(follow.every(h => modifier(h, '柔软触手', 'havocAmplification') === undefined));
  assert.ok(follow.every(h => modifier(h, '深夜，走出安息与终结', 'independentMultiplier') === 1.4));
  near(modifier(follow[0], '八重奏', 'critDamage'), 11 * 0.025);
  near(modifier(follow[2], '八重奏', 'critDamage'), 12 * 0.025);
  assert.equal(t.observe(character).resources.余响.value, 12);
  assert.equal(t.observe(character).resources.赫卡忒声骸触发次数.value, 0);
  const next = t.act(heavy);
  assert.ok(next.ok);
  assert.equal(modifier(hits(next.events)[0], '未完成的曲目', 'havocAmplification'), 0.2);
  assert.equal(modifier(hits(next.events)[0], '未完成的曲目', 'amplification'), 0.25);
  const direct = build({ states: conducting });
  assert.equal(hits(run(direct, [outro])[0]).length, 4);
  assert.equal(direct.observe().resources.余响.value, 12);
  const normal = build({ states: conducting });
  assert.equal(hits(run(normal, [input('swapOut')])[0]).length, 0);
  assert.equal(normal.observe().resources.余响.value, 10);
});

test('后台声骸等效施放、同名拒绝、切换清理、普攻交替及迷梦保留', () => {
  const shared = 梦魇无常凶鹭(5);
  const t = createTeam([
    { character, states: full, passives, sequence: 0 },
    { character: 1606, passives: ['无尽引力珍奇箱'], sequence: 0, equipment: { echo: shared } },
    { character: 1607, sequence: 0, states: ['蜃境状态'], resources: { 迷离: 5 }, equipment: { echo: shared } },
  ]);
  assert.ok(t.act(burst).ok);
  assert.ok(t.swap(1606, 'intro').ok);
  const first = t.trace.length;
  assert.ok(t.act(execute(shared.source)).ok);
  assert.equal(t.observe(character).resources.赫卡忒声骸触发次数.value, 1);
  assert.deepEqual(
    t.trace
      .slice(first)
      .flatMap(s => hits(s.events))
      .filter(h => h.source === character)
      .map(h => h.damageId),
    [1608301123, 1608301124],
  );
  const stateBefore = t.observe(character);
  const traceBefore = t.trace;
  assert.equal(t.act(execute(shared.source)).ok, false);
  assert.equal(t.expire(character, '赫卡忒已响应·equipment·梦魇·无常凶鹭').ok, false);
  assert.deepEqual(t.observe(character), stateBefore);
  assert.deepEqual(t.trace, traceBefore);
  assert.ok(t.ready(1606, shared.source).ok);
  assert.ok(t.act(execute(shared.source)).ok);
  assert.equal(t.observe(character).resources.赫卡忒声骸触发次数.value, 1);
  assert.ok(t.swap(1607, 'intro').ok);
  assert.ok(t.act(execute(shared.source)).ok);
  assert.equal(t.observe(character).resources.赫卡忒声骸触发次数.value, 1);
  assert.ok(t.act(execute('珍奇箱')).ok);
  assert.equal(t.observe(character).resources.赫卡忒声骸触发次数.value, 2);
  assert.ok(t.act(burst).ok);
  assert.equal(t.observe(character).resources.赫卡忒声骸触发次数.value, 3);
  assert.ok(t.act(skill).ok);
  assert.equal(t.observe(character).resources.赫卡忒声骸触发次数.value, 4);
  assert.ok(t.observe(1607).debuffs.includes('迷梦'));
  const firstNormal = t.tick(character, tick.state);
  const secondNormal = t.tick(character, tick.state);
  assert.ok(firstNormal.ok && secondNormal.ok);
  assert.deepEqual(
    hits(firstNormal.events).map(h => h.damageId),
    [1608301001],
  );
  assert.deepEqual(
    hits(secondNormal.events).map(h => h.damageId),
    [1608301002, 1608301003],
  );
  assert.ok(t.observe(1607).debuffs.includes('迷梦'));
  assert.ok(t.act(basic).ok);
  assert.ok(!t.observe(1607).debuffs.includes('迷梦'));
  assert.ok(t.act(basic).ok);
  assert.ok(t.act(basic).ok);
  assert.equal(t.observe(1607).resources.颤栗.value, 3);
  assert.ok(t.act(skill).ok);
  assert.equal(t.observe(character).resources.赫卡忒声骸触发次数.value, 5);
  assert.ok(t.expire(character, '演奏第1枚乐声').ok);
  assert.ok(t.expire(character, '指挥状态').ok);
  assert.equal(t.observe(character).resources.赫卡忒声骸触发次数.value, 0);
  assert.ok(!t.observe(character).states.some(s => s.startsWith('赫卡忒已响应')));
  assert.equal(t.tick(character, tick.state).ok, false);
  assert.ok(t.swap(character, 'intro').ok);
  assert.equal(t.ready(character, 'resonanceSkill').ok, false);
  // The next performance uses a fresh name set. Its first ally cast can trigger again.
  for (const cmd of [skill, basic, ...Array.from({ length: 8 }, () => basic), heavy, burst])
    assert.ok(t.act(cmd).ok, JSON.stringify(cmd));
  assert.ok(t.swap(1606, 'normal').ok);
  assert.ok(t.ready(1606, shared.source).ok);
  assert.ok(t.act(execute(shared.source)).ok);
  assert.equal(t.observe(character).resources.赫卡忒声骸触发次数.value, 1);
});

test('后台10次封顶、余响封顶与溢出，额外延奏不占声骸次数', () => {
  const t = createTeam([
    { character: 1606, sequence: 0, equipment: { echo: 无常凶鹭(5) } },
    {
      character,
      sequence: 0,
      passives,
      states: [
        ...conducting,
        '赫卡忒后台普攻',
        ...[
          '鸣钟之龟',
          '梦魇·哀声鸷',
          '角',
          '梦魇·无常凶鹭',
          '赫卡忒',
          '梦魇·赫卡忒',
          '异构武装',
          '叹息古龙',
          '无归的谬误',
        ].map(name => `赫卡忒已响应·equipment·${name}`),
      ],
      resources: { 余响: 24, 余响溢出: 99 },
    },
    { character: 1607, sequence: 0, equipment: { echo: 梦魇赫卡忒(5) } },
  ]);
  assert.ok(t.act(execute('无常凶鹭')).ok);
  assert.equal(t.observe(character).resources.赫卡忒声骸触发次数.value, 10);
  assert.equal(t.observe(character).resources.余响溢出.value, 100);
  assert.ok(t.swap(1607, 'normal').ok);
  assert.ok(t.act(burst).ok);
  assert.equal(t.observe(character).resources.赫卡忒声骸触发次数.value, 10);
  assert.equal(t.observe(character).resources.余响溢出.value, 100);
});

test('三件套门槛、四五件仍只激活一档、非零共鸣取消条件，专武精炼和回放', () => {
  const source = templateCharacter(character);
  assert.ok(source);
  for (const count of [2, 3, 4, 5]) {
    const candidate = structuredClone(source);
    candidate.echoes.items.forEach((item, index) => {
      item.sonata =
        index < count
          ? { id: 19, name: '失序彼岸之梦', pieces: count }
          : { id: 6, name: '沉日劫明', pieces: 5 - count };
    });
    const prepared = prepareCombatant(candidate, battleTarget(character));
    assert.equal(prepared.equipment.sonata?.id, count >= 3 ? 19 : undefined);
    assert.ok(!prepared.panel.excluded.includes('sonata:19:3'));
    const b = build({ equipment: prepared.equipment });
    const event = hits(run(b, [basic])[0])[0];
    assert.equal(modifier(event, '失序彼岸之梦', 'critRate'), count >= 3 ? 0.2 : undefined);
  }
  const other = createBattle({
    character: 1604,
    sequence: 0,
    resources: { resonance: 1 },
    equipment: { sonata: 失序彼岸之梦(3) },
  });
  const nonzero = hits(run(other, [basic])[0])[0];
  assert.equal(modifier(nonzero, '失序彼岸之梦', 'critRate'), undefined);
  const zero = createBattle({ character: 1604, sequence: 0, equipment: { sonata: 失序彼岸之梦(3) } });
  assert.equal(modifier(hits(run(zero, [basic])[0])[0], '失序彼岸之梦', 'critRate'), 0.2);
  for (let rank = 1; rank <= 5; rank++) {
    const b = build({ equipment: { weapon: 幽冥的忘忧章(rank), echo: 梦魇赫卡忒(5) } });
    const events = run(b, [echo, skill, expired('幽冥的忘忧章'), basic]);
    const gearHits = events[0].filter(e => e.type === 'echoHit');
    assert.equal(gearHits.length, 3);
    assert.equal(modifier(gearHits[0], '幽冥的忘忧章', 'echoAmplification'), undefined);
    near(modifier(gearHits[1], '幽冥的忘忧章', 'echoAmplification'), [0.32, 0.4, 0.48, 0.56, 0.64][rank - 1]);
    assert.equal(
      modifier(hits(events[1])[0], '幽冥的忘忧章', 'resonanceSkillBonus'),
      [0.32, 0.4, 0.48, 0.56, 0.64][rank - 1],
    );
    assert.equal(modifier(hits(events[3])[0], '幽冥的忘忧章', 'defenseIgnore'), undefined);
  }
  const prepared = prepareCombatant(source, battleTarget(character));
  const b = build({ states: full, equipment: prepared.equipment });
  const events = run(b, [burst, basic, basic, basic, outro, tick]);
  const damage = settleCharacterDamage(character, events, prepared.setup);
  assert.equal(damage.unresolved.length, 0);
  assert.ok(damage.hits.every(h => h.input.multiplier > 0));
});

test('四链声骸施放的团队属性加成在切人后保留且显式到期，三链无此效果', () => {
  for (const sequence of [3, 4]) {
    const t = createTeam([
      { character, sequence, passives, equipment: { echo: 梦魇赫卡忒(5) } },
      { character: 1304, sequence: 0 },
      { character: 1604, sequence: 0 },
    ]);
    assert.ok(t.act(echo).ok);
    assert.ok(t.swap(1304, 'normal').ok);
    const attack = t.act(basic);
    assert.ok(attack.ok);
    assert.equal(
      modifier(hits(attack.events)[0], '火炬，新径启行的引导', 'spectroBonus'),
      sequence === 4 ? 0.2 : undefined,
    );
    assert.ok(t.swap(1604, 'normal').ok);
    const next = t.act(basic);
    assert.ok(next.ok);
    assert.equal(
      modifier(hits(next.events)[0], '火炬，新径启行的引导', 'havocBonus'),
      sequence === 4 ? 0.2 : undefined,
    );
    if (sequence === 4) assert.ok(t.expire(character, '火炬，新径启行的引导').ok);
    const after = t.act(basic);
    assert.ok(after.ok);
    assert.equal(modifier(hits(after.events)[0], '火炬，新径启行的引导', 'havocBonus'), undefined);
  }
});

test('拒绝非法乐声顺序、未定义溢出、指挥输入和不足耐力，失败无副作用', () => {
  const invalid: Partial<BattleOptions>[] = [
    { resources: { 乐声: 6 } },
    { states: ['乐声2·彩乐'] },
    { resources: { resonance: 1 } },
    { resources: { 余响: 23, 余响溢出: 1 } },
    { states: ['指挥状态', ...notes] },
  ];
  for (const options of invalid) assert.throws(() => build(options), /invalid_/);
  const b = build({ states: notes, stamina: 24 });
  const before = b.observe();
  assert.equal(b.input('heavyAttack').ok, false);
  assert.deepEqual(b.observe(), before);
  const conduct = build({ states: full });
  run(conduct, [burst]);
  const initial = conduct.observe();
  assert.equal(conduct.input('resonanceSkill').ok, false);
  assert.equal(conduct.execute('亡与死的乐章').ok, false);
  assert.equal(conduct.run([expired('乐声1·管乐')]).ok, false);
  assert.deepEqual(conduct.observe(), initial);
});

test('普通重击、空中攻击、闪避反击及六链强化技能逐击引用正确', () => {
  const b = build({ stamina: 100 });
  const events = run(b, [heavy, basic, input('jump'), basic, { type: 'dodgeSuccess' }, basic]);
  assert.deepEqual(
    events.map(e => hits(e).map(h => h.damageId)),
    [[1608005001, 1608005002], [1608002001], [], [1608006001], [], [1608009001]],
  );
  assert.equal(b.observe().stamina, 45);
  const template = templateCharacter(character);
  assert.ok(template);
  const gear = prepareCombatant(template, battleTarget(character));
  const damage = settleCharacterDamage(character, events, gear.setup);
  assert.deepEqual(damage.unresolved, []);
  for (const h of damage.hits) {
    assert.equal(h.event.type, 'hit');
    assert.ok(h.event.damageId);
    near(h.input.multiplier, rates[h.event.node][h.event.damageId][9] / 10000);
  }
  for (const sequence of [0, 1, 6]) {
    const variant = build({ sequence });
    const result = run(variant, [skill, skill]);
    const skillHits = hits(result[1]);
    assert.equal(skillHits.length, sequence === 6 ? 7 : 6);
    assert.equal(skillHits[0].damageId, sequence === 0 ? 1608102001 : 1608112001);
    assert.equal(skillHits[5].damageId, sequence === 0 ? 1608102004 : 1608112004);
    assert.ok(skillHits.slice(0, 6).every(h => h.damageId && hitEnergy[h.damageId] > 0));
    const settled = settleCharacterDamage(character, result, gear.setup);
    assert.deepEqual(settled.unresolved, []);
    if (sequence === 6) {
      near(settled.hits.at(-1)?.input.multiplier, 2.1642);
      assert.equal(variant.observe().resources.余响.value, 18);
    }
  }
});
