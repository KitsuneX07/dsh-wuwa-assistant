import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, settleCharacterDamage, type BattleEvent, type Input } from '../../../index.ts';
import { prepareCombatant } from '../../../builds/combatant.ts';
import { battleTarget, templateCharacter } from '../../../builds/templates.ts';
import { 血誓盟约 } from '../../../weapons/迅刀/血誓盟约/index.ts';
import { 鸣钟之龟 } from '../../../echoes/鸣钟之龟/index.ts';
import { 共鸣回响芙露德莉斯 } from '../../../echoes/共鸣回响·芙露德莉斯/index.ts';
import { 隐世回光 } from '../../../sonatas/隐世回光/index.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { rates, hitEnergy } from './data.ts';

const character = 1408;
const input = (input: Input) => ({ type: 'input' as const, input });
const execute = (action: string) => ({ type: 'execute' as const, action });
const ready = (group: string) => ({ type: 'cooldownReady' as const, group });
const expired = (state: string) => ({ type: 'stateExpired' as const, state });
const basic = input('basicAttack');
const heavy = input('heavyAttack');
const skill = input('resonanceSkill');
const burst = input('liberation');
const outro = execute('流风回响');
const turtle = execute('鸣钟之龟');
const fleurdelys = execute('共鸣回响·芙露德莉斯');
const tick = { type: 'periodicTick', state: '风蚀效应' } as const;
const hits = (events: readonly BattleEvent[]) => events.filter(e => e.type === 'hit');
const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
const modifier = (
  event: { modifiers: readonly { source: string; stat: string; value: number }[] },
  source: string,
  stat: string,
) => event.modifiers.find(m => m.source === source && m.stat === stat)?.value;
const launchCombo = [skill, basic, basic, basic, basic];

test('男女 ID 公开模板精五愿戴套、逐槽贡献、气动声骸及自动与手动二段回放', async () => {
  const tool = combatTool(toolText('zh'));
  for (const character of [1406, 1408]) {
    const q = await tool.execute({ character });
    const b = q.build;
    assert.equal(b?.source, 'template');
    assert.equal(b.sequence, 0);
    assert.deepEqual(b.passives, ['空渡浮尘', '无垠之风']);
    assert.deepEqual(b.weapon, { id: 21020046, level: 90, breach: 6, rank: 5 });
    assert.equal(b.equipment.weapon?.onHeal?.value, 0.26);
    assert.equal(b.equipment.weapon?.onActionCast?.buff.value, 0.26);
    assert.deepEqual(
      b.slots?.map(s => [s.cost, ...s.mainStats.map(x => x.value)]),
      [
        [4, '22%', '150'],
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
        [...crit, ['共鸣技能伤害加成', '8.6%']],
        [...crit, ['共鸣技能伤害加成', '8.6%']],
        [...crit, ['攻击', '8.6%']],
        [...crit, ['攻击', '8.6%']],
      ],
    );
    assert.ok(b.slots?.every(s => s.level === 25 && s.quality === 5 && s.sonata?.id === 17));
    assert.deepEqual(b.panel.sets, { 17: 5 });
    assert.deepEqual(b.panel.excluded, []);
    assert.deepEqual(b.panel.gaps, []);
    assert.deepEqual(b.panel.leadBonuses, [
      { stat: '气动伤害加成', value: 10 },
      { stat: '气动伤害加成', value: 10 },
    ]);
    assert.equal(b.equipment.echo?.id, 6000106);
    assert.equal(b.equipment.sonata?.id, 17);
    assert.deepEqual(b.equipment.echo?.lead, [{ stat: 'aeroBonus', value: 0.2 }]);
    assert.equal(b.setup.attack, 2041);
    assert.equal(b.panel.stats.防御, 1136);
    assert.equal(b.setup.critRate, 0.675);
    assert.equal(b.setup.critDamage, 2.31);
    assert.equal(b.panel.stats.共鸣效率, 138.8);
    assert.equal(b.setup.aeroBonus, 0.7);
    assert.equal(b.setup.typeBonus?.resonanceSkill, 0.172);
    assert.equal(b.setup.enemy.level, 100);
    assert.equal(b.setup.enemy.aeroResistance, 0.1);
    assert.equal(b.setup.enemy.glacioResistance, undefined);
    const steps = [...launchCombo, ready('苍息破象'), ...launchCombo, burst, skill, fleurdelys, outro];
    for (const hasErosion of [false, true]) {
      const targetStacks = hasErosion ? { 风蚀效应: 1 } : undefined;
      const r = await tool.execute({ character, targetStacks, steps, compareEcho: { slot: 2, mainStat: '攻击' } });
      assert.ok(r.ok);
      assert.equal(r.damage?.hits.length, 28);
      assert.deepEqual(r.damage?.unresolved, []);
      near(r.damage?.totalExpected ?? 0, hasErosion ? 141401.94821245034 : 116308.06018645284);
      assert.deepEqual(
        r.trace.at(-1)?.casts?.map((e: Extract<BattleEvent, { type: 'cast' }>) => e.action),
        ['缥缈无相第二段', '流风回响'],
      );
      assert.equal(r.state.resources.弦风息.value, 0);
      assert.equal(r.state.active, false);
      near(r.state.resources.resonance.value, 48.49672);
      assert.ok(r.comparison?.total);
      const manual = await tool.execute({ character, targetStacks, steps: [...steps.slice(0, -1), skill, outro] });
      assert.ok(manual.ok);
      assert.equal(manual.damage?.hits.length, 28);
      assert.deepEqual(manual.damage?.unresolved, []);
      near(manual.damage?.totalExpected ?? 0, hasErosion ? 150348.05327010568 : 123719.2212076775);
      assert.equal(manual.state.resources.弦风息.value, 0);
      near(manual.state.resources.resonance.value, 48.49672);
      const last = manual.damage?.hits.at(-1)?.event;
      assert.ok(last?.type === 'hit');
      assert.equal(modifier(last, '血誓盟约·缥缈无相', 'aeroAmplification'), 0.26);
      assert.equal(modifier(last, '愿戴荣光之旅', 'aeroBonus'), hasErosion ? 0.3 : undefined);
      assert.equal(modifier(last, '鸣钟之盾', 'damageBonus'), undefined);
      const echoHits = r.damage?.hits.filter(h => h.event.type === 'echoHit') ?? [];
      assert.deepEqual(
        echoHits.map(h => h.event.damageId),
        [...Array(8).fill(28002601), 28002602],
      );
      const echoLedger = r.trace.find(s => s.action === fleurdelys.action)?.ledger ?? [];
      assert.deepEqual(
        echoLedger.map(e => e.base),
        [...Array(8).fill(0.38), 1.9],
      );
      for (const e of echoLedger) {
        assert.equal(e.origin, character);
        near(Number(e.efficiency), 1.388);
        near(Number(e.amount), Number(e.base) * 1.388);
      }
      near(
        echoLedger.reduce((sum, e) => sum + Number(e.amount), 0),
        6.85672,
      );
      for (const h of [...(r.damage?.hits ?? []), ...(manual.damage?.hits ?? [])]) {
        const e = h.event;
        assert.deepEqual(
          e.modifiers.filter(m => m.source === fleurdelys.action && m.stat === 'aeroBonus'),
          [{ source: fleurdelys.action, stat: 'aeroBonus', value: 0.2 }],
        );
        if (e.type === 'echoHit') {
          assert.equal(e.element, 'aero');
          near(h.input.multiplier, e.damageId === 28002601 ? 0.2736 : 1.368);
          assert.equal(h.input.attribute, 2041);
          assert.equal(h.input.resistance, 0.1);
          near(h.input.bonus ?? 0, hasErosion ? 1.2 : 0.9);
          near(h.input.critRate, hasErosion ? 0.775 : 0.675);
        } else if (e.type === 'hit' && e.damageId !== undefined) {
          near(h.input.multiplier, rates[e.node][e.damageId][9] / 10000);
          assert.ok(e.damageId in hitEnergy);
        }
      }
      const automatic =
        r.damage?.hits.filter(h => h.event.type === 'hit' && h.event.action.startsWith('缥缈无相')) ?? [];
      assert.equal(automatic.length, 6);
      for (const { event } of automatic) {
        assert.equal(modifier(event, '血誓盟约·治疗', 'resonanceSkillBonus'), 0.26);
        assert.equal(
          modifier(event, '血誓盟约·缥缈无相', 'aeroAmplification'),
          event.action === '缥缈无相第一段' ? 0.26 : undefined,
        );
        assert.equal(modifier(event, '愿戴荣光之旅', 'aeroBonus'), hasErosion ? 0.3 : undefined);
      }
    }
  }
});

test('冷启动、重击/闪反升空、跳跃及普通切入的派生和资源边界', () => {
  const b = createBattle({ character, sequence: 0, stamina: 200 });
  const r = b.run([heavy, basic, heavy, basic, basic, heavy, basic]);
  assert.ok(r.ok);
  assert.deepEqual(
    r.events.map(e => e.find(x => x.type === 'cast')?.action),
    ['重击', '普攻第三段', '重击·绞息', '抃风儛润第一段', '抃风儛润第二段', '空中攻击·长按', '普攻第四段'],
  );
  assert.equal(hits(r.events[1]).length, 26);
  assert.deepEqual(
    hits(r.events[1]).map(h => h.damageId),
    [1406003001, ...Array(25).fill(1406003003)],
  );
  assert.equal(b.observe().resources.弦风息.value, 70);
  assert.equal(b.observe().stamina, 120);
  const counter = b.run([{ type: 'dodgeSuccess' }, basic, heavy, basic, heavy, basic]);
  assert.ok(counter.ok);
  assert.equal(hits(counter.events[1]).length, 26);
  assert.equal(b.observe().resources.弦风息.value, 115);
  assert.ok(b.run([input('swapOut'), input('swapIn'), basic]).ok);
  assert.equal(b.observe().resources.弦风息.value, 120);
  const before = b.observe();
  assert.equal(b.run([execute('苍息破象')]).ok, false);
  assert.deepEqual(b.observe(), before);
  const timing = createBattle({ character, sequence: 0 });
  assert.ok(timing.run([heavy, expired('重击后衔接')]).ok);
  assert.equal(timing.observe().inputs.heavyAttack, '重击');
  assert.equal(timing.observe().inputs.basicAttack, '普攻第一段');
  const jump = createBattle({ character, sequence: 0 });
  assert.ok(jump.run([input('jump'), skill, basic]).ok);
  assert.equal(jump.observe().inputs.basicAttack, '普攻第四段');
  assert.ok(jump.observe().cooldowns.includes('碧霄断行'));
  assert.ok(!jump.observe().cooldowns.includes('苍息破象'));
  const inAir = createBattle({ character, sequence: 0, active: false, stamina: 100 });
  assert.ok(inAir.run([execute('空中切入'), basic]).ok);
  assert.equal(inAir.observe().resources.弦风息.value, 10);
  const midway = createBattle({ character, sequence: 0 });
  assert.ok(midway.run([skill, input('swapOut'), input('swapIn'), basic, basic]).ok);
  assert.equal(midway.observe().resources.弦风息.value, 50);
  assert.ok(midway.run([input('swapOut'), input('swapIn')]).ok);
  assert.equal(midway.observe().inputs.basicAttack, '普攻第三段');
});

test('变奏获得20与固有增攻，风息不足不能缥缈、下落短按和手动续段及到期', () => {
  const b = createBattle({ character, sequence: 0, active: false, passives: ['空渡浮尘'] });
  const r = b.run([input('intro'), basic, basic]);
  assert.ok(r.ok);
  assert.equal(b.observe().resources.弦风息.value, 70);
  assert.equal(modifier(hits(r.events[0])[0], '空渡浮尘', 'attackPercent'), 0.2);
  assert.equal(r.events.flat().filter(e => e.type === 'healing').length, 2);
  const before = b.observe();
  assert.equal(b.run([execute('缥缈无相第一段')]).ok, false);
  assert.deepEqual(b.observe(), before);
  assert.ok(b.run([basic, skill, basic, basic, heavy]).ok);
  assert.equal(b.observe().resources.弦风息.value, 120);
  assert.equal(b.observe().inputs.basicAttack, '缥缈无相第一段');
  assert.ok(b.run([basic, expired('缥缈无相自动续段窗口')]).ok);
  assert.equal(b.observe().resources.弦风息.value, 60);
  assert.equal(b.observe().inputs.basicAttack, '缥缈无相第二段');
  assert.ok(b.run([basic]).ok);
  assert.equal(b.observe().resources.弦风息.value, 0);
  const late = createBattle({ character, sequence: 0, resources: { 弦风息: 120 } });
  assert.ok(late.run([skill, expired('缥缈无相自动续段窗口'), input('swapOut')]).ok);
  assert.equal(late.observe().resources.弦风息.value, 60);
  const expire = createBattle({ character, sequence: 0, resources: { 弦风息: 120 } });
  assert.ok(expire.run([skill, expired('缥缈无相第二段可用'), input('swapOut')]).ok);
  assert.equal(expire.observe().resources.弦风息.value, 60);
  assert.ok(!expire.observe().states.includes('缥缈无相自动续段窗口'));
});

test('两种退场自动施放一次二段及团队增益归属，之后无窗口', () => {
  for (const mode of ['normal', 'intro'] as const) {
    const t = createTeam([
      {
        character,
        sequence: 0,
        resources: { 弦风息: 120 },
        equipment: { weapon: 血誓盟约(5), echo: 鸣钟之龟(5), sonata: 隐世回光(5) },
      },
      { character: 1404, sequence: 0 },
      { character: 1503, sequence: 0 },
    ]);
    assert.ok(t.act(burst).ok);
    assert.ok(t.act(turtle).ok);
    assert.ok(t.act(skill).ok);
    assert.ok(t.swap(1404, mode).ok);
    assert.deepEqual(
      t.trace
        .flatMap(s => s.events)
        .filter(e => e.type === 'cast')
        .slice(2, 5)
        .map(e => e.action),
      ['缥缈无相第一段', '缥缈无相第二段', mode === 'intro' ? '流风回响' : '切出'],
    );
    const incoming = t.trace.findIndex(step => step.character === 1404 && step.events.some(e => e.type === 'cast'));
    const deferred = t.trace.findIndex(step =>
      step.events.some(e => e.type === 'hit' && e.action === '缥缈无相第二段'),
    );
    assert.ok(incoming >= 0 && deferred > incoming);
    const deferredHit = hits(t.trace[deferred].events)[0];
    assert.equal(deferredHit.source, character);
    assert.equal(modifier(deferredHit, '血誓盟约·治疗', 'resonanceSkillBonus'), 0.26);
    assert.equal(modifier(deferredHit, '血誓盟约·缥缈无相', 'aeroAmplification'), undefined);
    assert.equal(modifier(deferredHit, '鸣钟之盾', 'damageBonus'), undefined);
    assert.equal(t.observe(character).resources.弦风息.value, 0);
    assert.ok(!t.observe(character).states.includes('缥缈无相第二段可用'));
    const hit = t.act(basic);
    assert.ok(hit.ok);
    assert.equal(modifier(hits(hit.events)[0], '血誓盟约·缥缈无相', 'aeroAmplification'), 0.26);
    assert.equal(t.observe(1404).erosionLimit ?? 3, mode === 'intro' ? 6 : 3);
    assert.ok(t.swap(1503, 'normal').ok);
    const other = t.act(basic);
    assert.ok(other.ok);
    const dealt = settleCharacterDamage(1503, [other.events]);
    assert.equal(dealt.hits[0].input.amplification ?? 0, 0);
  }
});

test('碧霄转换五种异常，真实层数和空条件区别，延奏扩容、风蚀周期不扣层及到期', async () => {
  const tool = combatTool(toolText('zh'));
  const targetStacks = { 光噪效应: 2, 虚湮效应: 1, 聚爆效应: 2, 霜渐效应: 1, 电磁效应: 1 };
  const r = await tool.execute({ character, targetStacks, steps: [input('jump'), skill, tick] });
  assert.ok(r.ok);
  assert.deepEqual(r.state.erosion, { stacks: 3, source: character, limit: 3 });
  assert.deepEqual(r.trace[1].effects.find(e => e.type === 'conversion')?.removed, targetStacks);
  assert.equal(r.damage?.additional[0].confidence, 'estimated');
  near(r.damage?.additional[0].expected ?? 0, ((8280 * 190) / 389) * 0.9);
  assert.deepEqual(r.damage?.unresolved, []);
  const bare = await tool.execute({
    character,
    targetStates: ['光噪效应', '电磁效应'],
    steps: [input('jump'), skill, tick],
  });
  assert.equal(bare.ok, false);
  assert.equal(bare.state.erosion, undefined);
  const t = createTeam([
    { character, sequence: 0, targetStacks: { 光噪效应: 8 } },
    { character: 1503, sequence: 0 },
    { character: 1404, sequence: 0 },
  ]);
  assert.ok(t.swap(1503, 'intro').ok);
  assert.equal(t.observe(character).erosionLimit, 6);
  assert.ok(t.swap(character, 'normal').ok);
  assert.ok(t.act(input('jump')).ok);
  assert.ok(t.act(skill).ok);
  assert.deepEqual(t.observe(1503).erosion, { stacks: 6, source: character, limit: 6 });
  const once = t.tick(character, '风蚀效应');
  assert.ok(once.ok);
  assert.equal(t.observe(character).erosion?.stacks, 6);
  assert.ok(t.expire(character, '流风回响').ok);
  assert.equal(t.observe(character).erosionLimit, 6);
  const truncated = t.expire(character, '流风回响·风蚀上限');
  assert.ok(truncated.ok);
  assert.ok(
    truncated.events.some(e => e.type === 'debuff' && e.source === '风蚀效应' && e.refresh && e.seconds === 15),
  );
  assert.ok(!truncated.events.some(e => e.type === 'erosionDamage'));
  assert.deepEqual(t.observe(character).erosion, { stacks: 3, source: character, limit: 3 });
  assert.ok(t.expire(character, '风蚀效应').ok);
  assert.equal(t.tick(character, '风蚀效应').ok, false);
  const below = createBattle({ character, sequence: 0, targetStacks: { 风蚀效应: 2 } });
  assert.ok(below.run([outro, input('swapIn')]).ok);
  const noTruncate = below.run([expired('流风回响·风蚀上限')]);
  assert.ok(noTruncate.ok);
  assert.ok(!noTruncate.events[0].some(e => e.type === 'debuff' && e.source === '风蚀效应'));
});

test('三至六链倍率、四链施放增伤和治疗倍率、未解锁条件', () => {
  for (const sequence of [0, 1, 2, 3, 4, 5, 6]) {
    const b = createBattle({ character, sequence, resources: { 弦风息: 110 }, states: ['空中', '抃风儛润第一段可用'] });
    const r = b.run([basic, heavy, burst, skill, skill]);
    assert.ok(r.ok);
    const airHit = hits(r.events[0])[0];
    assert.equal(modifier(airHit, '虚相陷落于掌中', 'aeroBonus'), sequence >= 3 ? 0.15 : undefined);
    assert.equal(modifier(airHit, '界限崩折于刹那', 'resonanceSkillBonus'), sequence >= 4 ? 0.15 : undefined);
    assert.equal(hits(r.events[2])[0].damageId, sequence >= 5 ? 1406301301 : 1406301001);
    assert.deepEqual(
      hits(r.events[3]).map(h => h.damageId),
      Array(5).fill(sequence >= 6 ? 1406202601 : 1406202001),
    );
    assert.equal(hits(r.events[4])[0].damageId, sequence >= 6 ? 1406202602 : 1406202002);
    assert.equal(!!b.observe().periodicHealing?.length, sequence >= 2);
  }
  const b = createBattle({ character, resources: { 弦风息: 0 } });
  const r = b.run([skill, basic, burst]);
  assert.ok(r.ok);
  const [airHeal, burstHeal] = r.events.flat().filter(e => e.type === 'healing');
  assert.ok(airHeal.amount !== undefined && burstHeal.amount !== undefined);
  near(airHeal.amount, (627 + 2041 * 0.231) * 1.12);
  near(burstHeal.amount, (2090 + 2041 * 0.77) * 1.32);
  assert.ok(!r.events[1].some(e => e.type === 'buff' && e.source === '隐世回光'));
});

test('二链低血线、实际全队即时治疗、周期不重复记账及公开 remainingHp', async () => {
  const equipment = { weapon: 血誓盟约(5), sonata: 隐世回光(5) };
  const healingStats = { attack: 1000, baseAttack: 1000, healingBonus: 0, skillLevels: { 7: 10, 3: 10 } };
  const t = createTeam([
    { character, sequence: 2, resources: { 弦风息: 100 }, equipment, healingStats, hp: { current: 1000, max: 1000 } },
    { character: 1404, sequence: 0, hp: { current: 300, max: 1000 } },
    { character: 1503, sequence: 0 },
  ]);
  assert.ok(t.act(skill).ok);
  assert.ok(t.act(basic).ok);
  assert.equal(t.observe(1404).hp?.current, 1000);
  assert.ok(t.act(heavy).ok);
  assert.ok(t.act(skill).ok);
  assert.ok(t.swap(1404, 'normal').ok);
  assert.ok(!t.observe(character).cooldowns.includes('流光乍隐于长夜·急救'));
  assert.ok(t.act({ type: 'damageTaken', remainingHp: 340 }).ok);
  assert.equal(t.observe(1404).hp?.current, 406);
  assert.ok(t.observe(character).cooldowns.includes('流光乍隐于长夜·急救'));
  assert.equal(t.observe(character).periodicHealing?.[0].remaining, 10);
  assert.ok(t.act({ type: 'damageTaken', remainingHp: 300 }).ok);
  assert.equal(t.observe(1404).hp?.current, 300);
  const periodic = t.tick(character, '流光乍隐于长夜');
  assert.ok(periodic.ok);
  // 隐世回光提供15%攻击，周期治疗按当前1150攻击的20%结算一次。
  near(t.observe(1404).hp?.current ?? 0, 530);
  assert.equal(t.observe(character).periodicHealing?.[0].remaining, 9);
  assert.ok(periodic.events.some(e => e.type === 'buff' && e.source === '血誓盟约·治疗' && e.refresh));
  const tool = combatTool(toolText('zh'));
  const r = await tool.execute({
    character,
    sequence: 2,
    hp: { current: 350, max: 1000 },
    resources: { 弦风息: 120 },
    steps: [skill, { type: 'damageTaken', remainingHp: 340 }],
  });
  assert.ok(r.ok);
  assert.equal(r.state.hp?.current, 406);
  assert.equal(r.state.periodicHealing?.[0].remaining, 10);
  const missing = await tool.execute({
    character,
    sequence: 2,
    resources: { 弦风息: 120 },
    steps: [skill, { type: 'damageTaken', remainingHp: 340 }],
  });
  assert.equal(missing.ok, false);
});

test('专武一至五实际精炼取值，满血治疗和技能施放触发、到期及普通命中不触发', () => {
  const c = templateCharacter(character);
  assert.ok(c?.weapon);
  for (let rank = 1; rank <= 5; rank++) {
    const p = prepareCombatant({ ...c, weapon: { ...c.weapon, resonanceLevel: rank } }, battleTarget(character));
    assert.equal(p.weapon?.rank, rank);
    const value = [0.1, 0.14, 0.18, 0.22, 0.26][rank - 1];
    assert.equal(p.equipment.weapon?.onHeal?.value, value);
    assert.equal(p.equipment.weapon?.onActionCast?.buff.value, value);
    const b = createBattle({
      character,
      sequence: 0,
      equipment: p.equipment,
      healingStats: p.healingStats,
      hp: { current: 1000, max: 1000 },
      resources: { 弦风息: 120 },
    });
    const first = b.run([basic]);
    assert.ok(first.ok);
    assert.ok(!b.observe().buffs.some(x => x.source.startsWith('血誓盟约')));
    const after = b.run([burst, skill, skill]);
    assert.ok(after.ok);
    const h = hits(after.events[1])[0];
    assert.equal(modifier(h, '血誓盟约·治疗', 'resonanceSkillBonus'), value);
    assert.equal(modifier(h, '血誓盟约·缥缈无相', 'aeroAmplification'), value);
    assert.equal(b.observe().hp?.current, 1000);
    const d = settleCharacterDamage(character, [[h]], p.setup);
    const without = settleCharacterDamage(
      character,
      [[{ ...h, modifiers: h.modifiers.filter(m => !m.source.startsWith('血誓盟约')) }]],
      p.setup,
    );
    assert.ok(d.totalExpected !== null && without.totalExpected !== null && d.totalExpected > without.totalExpected);
    assert.ok(b.run([expired('血誓盟约·治疗'), expired('血誓盟约·缥缈无相'), basic]).ok);
    assert.ok(!b.observe().buffs.some(x => x.source.startsWith('血誓盟约')));
  }
});

test('鸣钟之龟防御冷凝伤害、跨队伍三次受击失效、独立到期及充能', () => {
  const t = createTeam([
    { character, sequence: 0, equipment: { echo: 鸣钟之龟(5) } },
    { character: 1404, sequence: 0 },
    { character: 1503, sequence: 0 },
  ]);
  const cast = t.act(turtle);
  assert.ok(cast.ok);
  const e = cast.events.find(e => e.type === 'echoHit');
  assert.ok(e && e.attribute === 'defense' && e.element === 'glacio');
  assert.ok(t.swap(1404, 'normal').ok);
  assert.equal(t.observe(character).buffs.find(b => b.source === '鸣钟之盾')?.hitsRemaining, 3);
  for (let i = 0; i < 3; i++) {
    const hit = t.act(basic);
    assert.ok(hit.ok);
    assert.equal(modifier(hits(hit.events)[0], '鸣钟之盾', 'damageBonus'), 0.1);
    assert.ok(t.act({ type: 'damageTaken' }).ok);
  }
  const end = t.act(basic);
  assert.ok(end.ok);
  assert.equal(modifier(hits(end.events)[0], '鸣钟之盾', 'damageBonus'), undefined);
  assert.equal(t.observe(character).equipment?.charges, 0);
  assert.ok(t.ready(character, '鸣钟之龟').ok);
  assert.ok(t.swap(character, 'normal').ok);
  assert.ok(t.act(turtle).ok);
  assert.ok(t.expire(character, '鸣钟之盾').ok);
  assert.equal(t.observe(character).equipment?.charges, 0);
  const other = templateCharacter(1503);
  assert.ok(other);
  const p = prepareCombatant(
    {
      ...other,
      echoes: {
        ...other.echoes,
        items: other.echoes.items.map(item => (item.slot === 0 ? { ...item, id: 390080005, name: '鸣钟之龟' } : item)),
      },
    },
    { enemyLevel: 100, spectroResistance: 0.1, glacioResistance: 0.1 },
  );
  assert.ok(p.setup.defense && p.setup.baseDefense);
  const b = createBattle({ character: 1503, sequence: 0, equipment: p.equipment });
  const r = b.run([turtle]);
  assert.ok(r.ok);
  const damage = settleCharacterDamage(1503, r.events, p.setup, false, ['glacio']);
  assert.equal(damage.hits[0].input.attribute, p.setup.defense);
  assert.deepEqual(damage.unresolved, []);
});

test('愿戴荣光命中真实风蚀后触发、到期、四件换装失效及两ID首位去重', async () => {
  const tool = combatTool(toolText('zh'));
  const source = '愿戴荣光之旅';
  for (const character of [1406, 1408]) {
    const unmarked = await tool.execute({ character, steps: [basic, basic] });
    assert.ok(unmarked.ok);
    assert.ok(unmarked.damage?.hits.every(h => modifier(h.event, source, 'critRate') === undefined));
    const marked = await tool.execute({
      character,
      targetStacks: { 风蚀效应: 1 },
      steps: [basic, basic],
      compareEcho: { slot: 2, sonataId: 7 },
    });
    assert.ok(marked.ok);
    const [first, ...later] = marked.damage?.hits ?? [];
    assert.equal(modifier(first.event, source, 'critRate'), undefined);
    for (const h of later) {
      assert.equal(modifier(h.event, source, 'critRate'), 0.1);
      assert.equal(modifier(h.event, source, 'aeroBonus'), 0.3);
    }
    assert.deepEqual(marked.comparison?.sets, { before: { 17: 5 }, after: { 17: 4, 7: 1 } });
    assert.equal(marked.comparison?.panel.气动伤害加成.delta, 0);
    assert.equal(marked.comparison?.steps?.[0].expected.delta, 0);
    assert.ok((marked.comparison?.steps?.[1].expected.delta ?? 0) < 0);
    const converted = await tool.execute({
      character,
      targetStacks: { 光噪效应: 1 },
      steps: [input('jump'), skill, basic, basic, expired('风蚀效应'), expired(source), basic],
    });
    assert.ok(converted.ok);
    assert.equal(converted.state.erosion, undefined);
    assert.ok(converted.trace[1].effects.some(e => e.type === 'conversion'));
    assert.ok(!converted.trace[1].effects.some(e => e.type === 'equipment' && e.source === source));
    assert.ok(converted.trace[2].effects.some(e => e.type === 'equipment' && e.source === source && e.seconds === 10));
    assert.equal(modifier(converted.trace[2], source, 'aeroBonus'), undefined);
    assert.equal(modifier(converted.trace[3], source, 'aeroBonus'), 0.3);
    assert.equal(modifier(converted.trace.at(-1) ?? { modifiers: [] }, source, 'aeroBonus'), undefined);
    const c = templateCharacter(character);
    assert.ok(c);
    c.echoes.items[0].slot = 1;
    c.echoes.items[1].slot = 0;
    const changed = prepareCombatant(c, battleTarget(character));
    assert.equal(changed.equipment.echo, undefined);
    assert.deepEqual(changed.panel.leadBonuses, []);
    near(changed.setup.aeroBonus ?? 0, 0.7);
    for (let level = 1; level <= 5; level++) {
      const echo = 共鸣回响芙露德莉斯(level, character);
      assert.equal(echo.lead[0].value, 0.2);
      near(echo.multiplier, [0.152, 0.1824, 0.2128, 0.2432, 0.2736][level - 1]);
      assert.equal(echo.additionalHits.length, 8);
    }
  }
});

test('旧隐世回光与鸣钟之龟显式配装仍按实际装备、冷凝抗性及旧轴结算', () => {
  for (const character of [1406, 1408]) {
    const c = templateCharacter(character);
    assert.ok(c);
    c.echoes.items = c.echoes.items.map(item => ({
      ...item,
      ...(item.slot === 0 && { id: 390080005, name: '鸣钟之龟' }),
      sonata: { id: 7, name: '隐世回光', pieces: 5 },
    }));
    const old = prepareCombatant(c, battleTarget(character, { aeroResistance: 0.1, glacioResistance: 0.1 }));
    assert.equal(old.equipment.sonata?.id, 7);
    assert.equal(old.equipment.echo?.id, 390080005);
    assert.equal(old.setup.defense, 1136);
    assert.equal(old.setup.enemy.glacioResistance, 0.1);
    const options = {
      character,
      sequence: old.sequence,
      passives: old.passives,
      equipment: old.equipment,
      healingStats: old.healingStats,
      energyRegen: old.panel.stats.共鸣效率 / 100,
    };
    const steps = [...launchCombo, ready('苍息破象'), ...launchCombo, burst, skill, turtle, outro];
    const r = createBattle(options).run(steps);
    assert.ok(r.ok);
    const d = settleCharacterDamage(character, r.events, old.setup);
    assert.deepEqual(d.unresolved, []);
    assert.equal(d.hits.length, 20);
    near(d.totalExpected ?? 0, 95401.3766441002);
    const shield = d.hits.find(h => h.event.type === 'echoHit');
    assert.ok(shield);
    near(shield.input.multiplier, 1.4592);
    assert.equal(shield.input.attribute, 1136);
    assert.equal(shield.input.resistance, 0.1);
    const manual = createBattle(options).run([...steps.slice(0, -1), skill, outro]);
    assert.ok(manual.ok);
    const manualDamage = settleCharacterDamage(character, manual.events, old.setup);
    near(manualDamage.totalExpected ?? 0, 104001.14831258284);
    assert.equal(modifier(manualDamage.hits.at(-1)?.event ?? { modifiers: [] }, '鸣钟之盾', 'damageBonus'), 0.1);
    const healed = createBattle(options).run([skill, basic, burst]);
    assert.ok(healed.ok);
    const [airHeal, burstHeal] = healed.events.flat().filter(e => e.type === 'healing');
    assert.ok(airHeal.amount !== undefined && burstHeal.amount !== undefined);
    near(airHeal.amount, (627 + 2041 * 0.231) * 1.22);
    near(burstHeal.amount, (2090 + (2041 + 1024 * 0.15) * 0.77) * 1.42);
  }
});
