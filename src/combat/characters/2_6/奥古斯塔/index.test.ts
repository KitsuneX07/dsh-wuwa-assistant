import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { saveSnapshot } from '../../../../host/snapshot.ts';
import type { Grant } from '../../../../host/grant.ts';
import {
  createBattle,
  createTeam,
  settleCharacterDamage,
  type BattleOptions,
  type BattleEvent,
  type Input,
} from '../../../index.ts';
import { battleTarget, templateCharacter } from '../../../builds/templates.ts';
import { prepareCombatant } from '../../../builds/combatant.ts';
import { 驭冕铸雷之权 } from '../../../weapons/长刃/驭冕铸雷之权/index.ts';
import { 荣斗铸锋之冠 } from '../../../sonatas/荣斗铸锋之冠/index.ts';
import { 伪作的神王 } from '../../../echoes/伪作的神王/index.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { rates, hitEnergy } from './data.ts';

const character = 1306;
const passives = ['荣誉的加护', '炽盛决意'];
const input = (input: Input) => ({ type: 'input' as const, input });
const execute = (action: string) => ({ type: 'execute' as const, action });
const ready = (group: string) => ({ type: 'cooldownReady' as const, group });
const expire = (state: string) => ({ type: 'stateExpired' as const, state });
const tick = (state: string) => ({ type: 'periodicTick' as const, state });
const basic = input('basicAttack'),
  heavy = input('heavyAttack'),
  skill = input('resonanceSkill'),
  jump = input('jump'),
  land = input('land'),
  burst = input('liberation'),
  dodge = input('dodge');
const stop = execute('赫日威临'),
  finish = execute('赫日威临·不朽者之肃');
const echo = execute('伪作的神王');
const b = (options: Partial<BattleOptions> = {}) => createBattle({ character, passives, ...options });
const prepared = () => {
  const template = templateCharacter(character);
  assert.ok(template);
  return prepareCombatant(template, battleTarget(character));
};
const hits = (events: readonly BattleEvent[]) => events.filter(e => e.type === 'hit');
const mod = (
  hit: { modifiers: readonly { source: string; stat: string; value: number }[] },
  source: string,
  stat: string,
) => hit.modifiers.find(m => m.source === source && m.stat === stat)?.value;
const near = (a: number | undefined, b: number) => assert.ok(a !== undefined && Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const run = (battle: ReturnType<typeof b>, steps: Parameters<ReturnType<typeof b>['run']>[0]) => {
  const r = battle.run(steps);
  assert.ok(r.ok, JSON.stringify(r));
  return r.events;
};

test('公开默认模板、逐槽词条、首位去重、逐击回复估测与换装', async () => {
  const tool = combatTool(toolText('zh'));
  const q = await tool.execute({ character });
  assert.equal(q.build?.source, 'template');
  assert.deepEqual(q.build?.passives, passives);
  assert.deepEqual(q.build?.weapon, { id: 21010046, level: 90, breach: 6, rank: 1 });
  assert.deepEqual(
    q.build?.slots?.map(s => [s.cost, s.sonata?.id, ...s.mainStats.map(x => x.value)]),
    [
      [4, 20, '44%', '150'],
      [3, 20, '30%', '100'],
      [3, 20, '30%', '100'],
      [1, 3, '18%', '2280'],
      [1, 3, '18%', '2280'],
    ],
  );
  assert.deepEqual(
    q.build?.slots?.map(s => s.subStats.map(x => x.value)),
    [
      ['8.1%', '16.2%'],
      ['8.1%', '16.2%', '8.6%'],
      ['8.1%', '16.2%', '8.6%'],
      ['8.1%', '16.2%', '8.6%'],
      ['8.1%', '16.2%', '8.6%'],
    ],
  );
  assert.deepEqual(q.build?.panel.gaps, []);
  assert.deepEqual(q.build?.panel.excluded, []);
  assert.deepEqual(q.build?.panel.leadBonuses, [
    { stat: '导电伤害加成', value: 12 },
    { stat: '重击伤害加成', value: 12 },
  ]);
  near(q.build?.setup.electroBonus, 0.7);
  near(q.build?.setup.typeBonus?.heavy, 0.172);
  assert.equal(q.state.resources.威慑.value, 1);
  assert.equal(q.state.resources.以众愿为冕.value, 1);
  assert.deepEqual(
    q.catalog?.filter(x => x.action === '普攻第一段').map(x => x.resource),
    ['战势', '权炳'],
  );
  const r = await tool.execute({ character, steps: [basic, basic, basic, heavy, basic] });
  assert.ok(r.ok);
  assert.ok(r.damage?.hits.length);
  assert.equal(r.damage?.unresolved.length, 0);
  assert.ok(r.damage);
  const first = r.damage.hits[0];
  near(first.input.multiplier, rates[1][1306001001][9] / 10000);
  near(first.input.bonus, 0.97);
  assert.ok(r.estimates?.some(x => x.resource === '战势' && x.uses[0].step === 1));
  assert.ok(r.estimates?.some(x => x.resource === '权炳' && x.uses[0].step === 1));
  assert.equal(r.state.resources.战势.value, 0);
  assert.equal(r.state.resources.战势.confidence, 'confirmed');
  const compare = await tool.execute({ character, compareEcho: { slot: 2, mainStat: '攻击' }, steps: [basic] });
  assert.ok(compare.ok);
  const brokenSet = await tool.execute({ character, compareEcho: { slot: 2, sonataId: 3 }, steps: [basic, basic] });
  assert.ok(brokenSet.ok);
  assert.ok(brokenSet.comparison);
  const invalid = await tool.execute({ character, steps: [stop] });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.state.resources.威慑.value, 1);
});

test('地面、空中、闪反选招与资源获取、消耗和清空的顺序', () => {
  const battle = b({ resources: { 战势: 0, 权炳: 0 }, stamina: 100 });
  const events = run(battle, [basic, basic, basic, heavy, basic]);
  assert.deepEqual(
    events.map(es => hits(es).map(h => h.damageId)),
    [
      [1306001001],
      [1306002001, 1306002002],
      [1306003001, 1306003002, 1306003003],
      [1306210101],
      [1306211101, 1306211102, 1306211102],
    ],
  );
  assert.equal(battle.observe().resources.战势.value, 0);
  assert.equal(battle.observe().resources.战势.confidence, 'confirmed');
  assert.equal(battle.observe().stamina, 80);
  const fromSkill = b({ resources: { 战势: 0 } });
  run(fromSkill, [skill]);
  assert.equal(fromSkill.observe().inputs.resonanceSkill, '重击·烁雷·升拳');
  assert.equal(fromSkill.observe().inputs.basicAttack, '普攻第一段');
  assert.equal(fromSkill.observe().estimatedInputs.resonanceSkill, '战势');
  assert.equal(fromSkill.observe().estimatedInputs.jump, '战势');
  run(fromSkill, [skill, basic]);
  assert.equal(fromSkill.observe().resources.战势.value, 50);
  const fromHeavy = b({ resources: { 战势: 50 } });
  run(fromHeavy, [heavy]);
  assert.equal(fromHeavy.observe().inputs.basicAttack, '重击·烁雷·升拳');
  assert.equal(fromHeavy.observe().inputs.resonanceSkill, '斩锋');
  run(fromHeavy, [basic]);
  assert.ok(fromHeavy.observe().states.includes('空中'));
  assert.equal(fromHeavy.execute('不败恒阳·落袭').ok, false);
  for (const [resources, air, expected] of [
    [{ 战势: 0, 权炳: 0 }, false, '闪避反击'],
    [{ 战势: 100, 权炳: 0 }, false, '闪避反击·重击·鸣铁'],
    [{ 战势: 100, 权炳: 100 }, false, '闪避反击·烁雷·后撤'],
    [{ 战势: 100, 权炳: 0 }, true, '空中闪避反击'],
    [{ 战势: 0, 权炳: 100 }, true, '闪避反击·不败恒阳·迅击'],
  ] as const) {
    const x = b({ resources, states: air ? ['空中'] : [] });
    assert.ok(x.assumeDodgeSuccess().ok);
    assert.equal(x.observe().inputs.basicAttack, expected);
    assert.ok(x.input('basicAttack').ok);
    if (expected === '闪避反击·烁雷·后撤') assert.equal(x.observe().resources.战势.value, 100);
  }
});

test('不败恒阳三段空地条件、资源与迟到震荡波', () => {
  const battle = b({ resources: { 权炳: 100, 威慑: 0 } });
  assert.equal(battle.execute('不败恒阳·跃空').ok, false);
  const events = run(battle, [skill, basic, skill]);
  assert.deepEqual(
    events.map(es => hits(es).map(h => h.damageId)),
    [
      [1306410001, 1306410002],
      [1306411001, 1306411002, 1306411003],
      [1306420102, 1306420103],
    ],
  );
  assert.equal(battle.observe().resources.权炳.value, 0);
  assert.equal(battle.observe().resources.威慑.value, 1);
  assert.equal(battle.observe().states.includes('空中'), false);
  assert.equal(
    events[2].findIndex(e => e.type === 'resource' && e.resource === '威慑') <
      events[2].findIndex(e => e.type === 'hit'),
    true,
  );
  const canceled = b({ resources: { 权炳: 100, 威慑: 1 } });
  run(canceled, [skill, basic, dodge, land, skill, basic, execute('不败恒阳·落袭·起手')]);
  assert.equal(canceled.observe().resources.威慑.value, 2);
  assert.ok(canceled.observe().states.includes('落袭·震荡波待命中'));
  const swept = run(canceled, [tick('落袭·震荡波待命中')]);
  assert.equal(hits(swept[0])[0].damageId, 1306420103);
  const stopped = b({ resources: { 权炳: 100, 威慑: 1 } });
  run(stopped, [skill, basic, execute('不败恒阳·落袭·起手'), stop]);
  assert.equal(stopped.run([tick('落袭·震荡波待命中')]).ok, false);
});

test('时停九刀自动选招、提前长按和到期、拒绝技能/切人/声骸', () => {
  const battle = b({ resources: { 威慑: 2 }, equipment: prepared().equipment });
  run(battle, [stop]);
  assert.equal(battle.observe().resources.威慑.value, 0);
  assert.equal(battle.observe().resources.以众愿为冕.value, 1);
  for (const step of [skill, burst, jump, input('swapOut'), execute('不屈的战歌'), echo]) {
    const state = battle.observe();
    const rejected = battle.run([step]);
    assert.equal(rejected.ok, false);
    assert.deepEqual(battle.observe(), state);
  }
  const events = run(battle, [...Array(9).fill(basic), basic]);
  assert.deepEqual(
    events.slice(0, 9).map(es => hits(es)[0].damageId),
    [1306610101, 1306620101, 1306630101, 1306610101, 1306620101, 1306630101, 1306610101, 1306620101, 1306630101],
  );
  assert.equal(hits(events[9]).length, 12);
  assert.ok(hits(events[9]).every(h => mod(h, '以众愿为冕', 'electroBonus') === 0.15));
  assert.equal(battle.observe().resources.以众愿为冕.value, 0);
  assert.equal(battle.observe().resources.烈阳次数.value, 0);
  for (const end of [finish, expire('俯首之刻')]) {
    const early = b({ resources: { 威慑: 2 } });
    const es = run(early, [stop, heavy, end]);
    assert.equal(hits(es[2]).length, 12);
    assert.ok(!early.observe().states.includes('俯首之刻'));
  }
  const airborne = b({ resources: { 威慑: 2 }, states: ['空中'] });
  run(airborne, [stop, basic, basic]);
  assert.equal(airborne.observe().resources.烈阳次数.value, 1);
  const team = createTeam([{ character, resources: { 威慑: 2 } }, { character: 1204 }, { character: 1503 }]);
  assert.ok(team.act(stop).ok);
  assert.equal(team.swap(1204, 'normal').ok, false);
  assert.equal(team.swap(1204, 'intro').ok, false);
});

test('延奏期限和中途切出、王之界域护盾受益者及变奏前触发', () => {
  for (const mode of ['intro', 'normal', 'expire', 'switch'] as const) {
    const t = createTeam([
      { character, passives, resources: { 威慑: 2, 以众愿为冕: 0 } },
      { character: 1204, equipment: { sonata: 荣斗铸锋之冠(3) } },
      { character: 1503 },
    ]);
    assert.ok(t.act(stop).ok);
    assert.ok(t.act(finish).ok);
    assert.ok(t.swap(1204, 'intro').ok);
    const shield = t.trace.flatMap(s => s.events).find(e => e.type === 'shield' && e.source === '王之界域');
    assert.equal(shield?.type === 'shield' && shield.recipient, 1204);
    const hit = t.act(basic);
    assert.ok(hit.ok);
    assert.equal(mod(hits(hit.events)[0], '不屈的战歌', 'amplification'), 0.15);
    assert.equal(mod(hits(hit.events)[0], '荣斗铸锋之冠', 'attackPercent'), 0.06);
    if (mode === 'expire') assert.ok(t.expire(1204, '不屈的战歌').ok);
    if (mode === 'switch') {
      assert.ok(t.swap(1503, 'normal').ok);
      assert.ok(t.swap(1204, 'normal').ok);
    }
    assert.ok(t.swap(1503, mode === 'normal' ? 'normal' : 'intro').ok);
    assert.equal(t.observe(character).resources.威慑.value, mode === 'intro' ? 1 : 0);
    assert.equal(t.observe(character).resources.以众愿为冕.value, mode === 'intro' ? 1 : 0);
  }
});

test('六条共鸣链及溢出暴击、脱战补满', () => {
  for (let sequence = 0; sequence <= 6; sequence++) {
    const battle = b({ sequence, resources: { 战势: 100, 以众愿为冕: 0 }, critRate: 0.9 });
    const events = run(battle, [jump]);
    const all = hits(events[0]);
    assert.equal(all[0].damageId, sequence >= 3 ? 1306311201 : 1306311101);
    assert.equal(all.filter(h => h.action === '怒霆').length, sequence === 6 ? 2 : 0);
    assert.equal(battle.observe().resources.以众愿为冕.max, sequence === 6 ? 4 : sequence >= 1 ? 2 : 1);
  }
  const opening = b({ sequence: 6, states: ['脱战4秒'], resources: { 威慑: 0, 以众愿为冕: 0 } });
  run(opening, [expire('脱战4秒')]);
  assert.equal(opening.observe().resources.以众愿为冕.value, 4);
  assert.equal(opening.observe().resources.威慑.value, 1);
  const high = b({ sequence: 6, critRate: 0.9, resources: { 以众愿为冕: 4 } });
  const damage = settleCharacterDamage(character, run(high, [basic]), { ...prepared().setup, critRate: 0.9 });
  assert.equal(damage.unresolved.length, 0);
  near(damage.hits[0].input.critDamage, prepared().setup.critDamage + 0.6 + 1 + 0.4);
  const intro = b({ sequence: 4, active: false, resources: { 以众愿为冕: 0 } });
  const es = run(intro, [input('intro')]);
  assert.equal(intro.observe().resources.以众愿为冕.value, 1);
  assert.equal(intro.observe().resources.战势.confidence, 'confirmed');
  assert.ok(es[0].some(e => e.type === 'buff' && e.source === '于荣辉中孤行'));
});

test('装备触发时点、层数与类型限定、变奏追加和主动声骸', () => {
  for (let rank = 1; rank <= 5; rank++) {
    const template = templateCharacter(character);
    assert.ok(template?.weapon);
    template.weapon.resonanceLevel = rank;
    const build = prepareCombatant(template, battleTarget(character));
    assert.equal(
      build.panel.contributions.find(c => c.source === 'weapon_passive' && c.stat === '攻击')?.value,
      [12, 15, 18, 21, 24][rank - 1],
    );
    const g = build.equipment;
    assert.deepEqual(g.weapon, 驭冕铸雷之权(rank));
    assert.deepEqual(g.echo, 伪作的神王(5));
    const battle = b({ equipment: g, resources: { 战势: 100 } });
    const es = run(battle, [basic, heavy, basic]);
    assert.equal(mod(hits(es[0])[0], '驭冕铸雷之权', 'defenseIgnore'), undefined);
    near(mod(hits(es[1])[0], '驭冕铸雷之权', 'defenseIgnore'), [0.072, 0.084, 0.096, 0.108, 0.12][rank - 1]);
    assert.equal(mod(hits(es[1])[0], '荣斗铸锋之冠', 'attackPercent'), 0.06);
    assert.equal(es[0].filter(e => e.type === 'shield').length, 1);
    assert.equal(es[1].filter(e => e.type === 'shield').length, 0);
    const skillHit = run(battle, [skill]);
    near(mod(hits(skillHit[0])[0], '驭冕铸雷之权', 'heavyBonus') ?? 0, 0);
    const state = battle.observe();
    assert.ok(state.equipment?.stacks.驭冕铸雷之权·重击);
  }
  assert.equal(荣斗铸锋之冠(2), undefined);
  for (const count of [3, 4, 5]) assert.equal(荣斗铸锋之冠(count)?.pieces, count);
  const g = prepared().equipment;
  const battle = b({ equipment: g });
  const first = run(battle, [echo, echo]);
  assert.equal(first[0].filter(e => e.type === 'echoHit').length, 4);
  assert.equal(battle.observe().equipment?.charges, 0);
  assert.equal(battle.execute('伪作的神王').ok, false);
  run(battle, [input('swapOut'), input('swapIn')]);
  assert.equal(battle.observe().equipment?.charges, 0);
  const intro = run(battle, [input('swapOut'), input('intro')]);
  assert.deepEqual(
    intro[1].filter(e => e.type === 'echoHit').map(e => e.damageId),
    [28003102],
  );
  assert.equal(battle.observe().equipment?.charges, 0);
  const settled = settleCharacterDamage(character, [...first, ...intro], prepared().setup);
  assert.equal(settled.unresolved.length, 0);
  assert.ok(settled.hits.every(h => h.input.multiplier > 0));
  for (const h of settled.hits) {
    if (h.event.type !== 'hit' || h.event.damageId === undefined) continue;
    assert.equal(h.input.multiplier, rates[h.event.node][h.event.damageId][9] / 10000);
    assert.ok(h.event.damageId in hitEnergy);
  }
});

test('时停期间莫特斐协同及新增护盾增益冻结，结束恢复原来的触发资格', () => {
  const gear = prepared().equipment;
  const t = createTeam([
    { character: 1204, sequence: 6 },
    { character, passives, equipment: gear, resources: { 威慑: 2 } },
    { character: 1503 },
  ]);
  assert.ok(t.act(burst).ok);
  assert.ok(t.swap(character, 'intro').ok);
  const before = t.observe(character);
  for (const group of ['荣誉的加护', '驭冕铸雷之权·护盾', '荣斗铸锋之冠']) assert.ok(t.ready(character, group).ok);
  assert.ok(t.act(stop).ok);
  const start = t.trace.length;
  const attack = t.act(basic);
  assert.ok(attack.ok);
  assert.ok(!attack.events.some(e => e.type === 'shield' || e.type === 'equipment'));
  assert.equal(mod(hits(attack.events)[0], '荣斗铸锋之冠', 'attackPercent'), 0.06);
  assert.deepEqual(t.observe(character).equipment?.stacks, before.equipment?.stacks);
  assert.equal(t.expire(1204, '浮翼狂想').ok, false);
  assert.equal(t.expire(character, '荣斗铸锋之冠').ok, false);
  assert.ok(!t.traceSince(start).some(s => s.character === 1204 && hits(s.events).some(h => h.coordinated)));
  assert.ok(t.act(finish).ok);
  assert.ok(t.traceSince(start).some(s => s.character === 1204 && hits(s.events).some(h => h.coordinated)));
  assert.ok(t.observe(1204).states.includes('浮翼狂想'));
  assert.equal(t.observe(character).equipment?.stacks.荣斗铸锋之冠, 2);
});

test('终结强制结束弗洛洛与夏空后台演奏，时停期间等待显式推进被拒绝', () => {
  const notes = ['管乐', '彩乐', '弦乐', '管乐', '彩乐', '弦乐'].map((note, i) => `乐声${i + 1}·${note}`);
  const t = createTeam([
    { character: 1608, states: ['定音', ...notes] },
    { character: 1407 },
    { character, resources: { 威慑: 2 } },
  ]);
  assert.ok(t.act(burst).ok);
  assert.ok(t.swap(1407, 'normal').ok);
  assert.ok(t.act(burst).ok);
  assert.ok(t.swap(character, 'normal').ok);
  assert.ok(t.observe(1608).states.includes('指挥状态'));
  assert.ok(t.observe(1407).states.includes('演绎状态'));
  assert.ok(t.act(stop).ok);
  assert.equal(t.tick(1608, '赫卡忒后台普攻').ok, false);
  assert.equal(t.expire(1407, '演绎状态').ok, false);
  assert.ok(t.act(basic).ok);
  assert.ok(t.act(finish).ok);
  assert.ok(!t.observe(1608).states.includes('指挥状态'));
  assert.ok(!t.observe(1407).states.includes('演绎状态'));
  assert.equal(t.observe(1407).resources.演绎剩余主音.value, 0);
  assert.equal(t.tick(1608, '赫卡忒后台普攻').ok, false);
});

test('护盾装备独立间隔、五层封顶刷新、各自到期和反复回放隔离', () => {
  const gear = prepared().equipment;
  const battle = b({ equipment: gear });
  run(battle, [basic, ready('荣誉的加护'), basic]);
  assert.equal(battle.observe().equipment?.stacks.荣斗铸锋之冠, 1);
  for (let i = 0; i < 5; i++) {
    run(battle, [ready('荣誉的加护'), ready('驭冕铸雷之权·护盾'), ready('荣斗铸锋之冠'), basic]);
  }
  assert.equal(battle.observe().equipment?.stacks.驭冕铸雷之权·护盾, 5);
  assert.equal(battle.observe().equipment?.stacks.荣斗铸锋之冠, 5);
  const es = run(battle, [heavy]);
  near(mod(hits(es[0])[0], '驭冕铸雷之权', 'defenseIgnore'), 0.36);
  near(mod(hits(es[0])[0], '荣斗铸锋之冠', 'attackPercent'), 0.3);
  run(battle, [expire('荣斗铸锋之冠'), expire('驭冕铸雷之权·护盾')]);
  assert.equal(battle.observe().equipment?.stacks.荣斗铸锋之冠, undefined);
  assert.equal(battle.observe().equipment?.stacks.驭冕铸雷之权·护盾, undefined);
  assert.deepEqual(b({ equipment: gear }).observe().equipment?.stacks, {});
});

test('公开工具完整重击主轴、早收尾、变奏自动声骸伤害及拒绝', async () => {
  const tool = combatTool(toolText('zh'));
  const steps = [
    input('swapOut'),
    input('intro'),
    heavy,
    basic,
    skill,
    heavy,
    basic,
    burst,
    skill,
    basic,
    skill,
    stop,
    ...Array(9).fill(basic),
    basic,
  ];
  const r = await tool.execute({ character, steps });
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.damage?.unresolved.length, 0);
  assert.equal(r.damage?.hits.filter(h => h.event.type === 'echoHit' && h.event.damageId === 28003102).length, 1);
  assert.equal(r.state.resources.威慑.value, 0);
  assert.equal(r.state.resources.以众愿为冕.value, 0);
  assert.equal(r.state.resources.权炳.confidence, 'confirmed');
  assert.ok(r.estimates?.some(e => e.resource === '权炳'));
  const refusal = await tool.execute({ character, resources: { 威慑: 2 }, steps: [stop, skill] });
  assert.equal(refusal.ok, false);
  assert.equal(refusal.state.resources.威慑.value, 0);
  const estimateSelection = await tool.execute({ character, steps: [skill] });
  assert.equal(estimateSelection.state.estimatedInputs.resonanceSkill, '战势');
  assert.equal(estimateSelection.state.estimatedInputs.jump, '战势');
  const early = await tool.execute({ character, resources: { 威慑: 2 }, steps: [stop, basic, expire('俯首之刻')] });
  assert.ok(early.ok);
  assert.equal(early.damage?.hits.length, 13);
  assert.equal(early.damage?.unresolved.length, 0);
});

test('派生未命中取消、空中晚取消以及交互提前解除俯首之刻', () => {
  const battle = b({ resources: { 权炳: 100 } });
  assert.equal(battle.execute('不败恒阳·跃空·提前取消').ok, false);
  const es = run(battle, [execute('不败恒阳·迅击·提前取消'), skill, execute('不败恒阳·跃空·提前取消')]);
  assert.equal(hits(es[0]).length, 0);
  assert.equal(hits(es[2]).length, 0);
  assert.equal(battle.observe().resources.权炳.value, 100);
  assert.equal(battle.observe().inputs.resonanceSkill, '不败恒阳·跃空');
  run(battle, [skill, dodge]);
  assert.equal(battle.observe().inputs.resonanceSkill, '不败恒阳·落袭');
  run(battle, [land]);
  assert.equal(battle.observe().inputs.resonanceSkill, '不败恒阳·迅击');
  const x = b({ resources: { 威慑: 2 } });
  assert.equal(x.execute('赫日威临·交互中断').ok, false);
  const ended = run(x, [stop, basic, execute('赫日威临·交互中断')]);
  assert.equal(hits(ended[2]).length, 0);
  assert.equal(x.observe().resources.烈阳次数.value, 0);
  assert.equal(x.observe().resources.以众愿为冕.value, 1);
  assert.ok(x.observe().states.includes('王之界域'));
  assert.ok(!x.observe().states.includes('俯首之刻'));
});

test('保存练度角色与精炼、等级对应，缺少详情提示奥古斯塔', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-augusta-'));
  const previous = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  t.after(() => {
    if (previous === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previous;
    rmSync(home, { recursive: true, force: true });
  });
  const role = { id: 'a/1', serverId: 'a', roleId: '1', roleName: '测试' };
  const grant: Grant = {
    token: 'fixture',
    deviceId: 'fixture',
    roles: [role],
    selected: role.id,
    account: { id: 'fixture' },
  };
  const tool = combatTool(toolText('zh'), {
    async readRecord() {
      return { kind: 'grant', payload: grant };
    },
    async modifyRecord() {
      throw new Error('unexpected write');
    },
    async deleteRecord() {
      throw new Error('unexpected delete');
    },
  });
  await assert.rejects(tool.execute({ character, saved: {} }), /缺少奥古斯塔/);
  const source = templateCharacter(character);
  assert.ok(source?.weapon);
  source.chainUnlocked = 3;
  source.weapon.resonanceLevel = 4;
  source.skills = source.skills.map(s => ({ ...s, level: 4 }));
  saveSnapshot(
    grant,
    role,
    {
      roster: [{ id: character, name: source.name, error: { code: 'not-loaded' } }],
      order: [character],
      characters: [source],
      failures: [],
    },
    1234,
  );
  const r = await tool.execute({ character, saved: { electroResistance: 0.2 }, steps: [burst] });
  assert.ok(r.ok);
  assert.equal(r.build?.source, 'saved');
  assert.equal(r.build?.weapon?.rank, 4);
  assert.equal(r.damage?.hits[0].skillLevel, 4);
  assert.equal(r.damage?.hits[0].input.resistance, 0.2);
});

test('首位伪作的神王跨属性装备，普通切入不召唤，变奏不消耗充能', () => {
  const source = templateCharacter(1604);
  assert.ok(source);
  source.echoes.items[0] = { ...source.echoes.items[0], id: 6000121, name: '伪作的神王' };
  const gear = prepareCombatant(source, { enemyLevel: 100, havocResistance: 0.1, electroResistance: 0.2 });
  assert.equal(gear.equipment.echo?.id, 6000121);
  const rover = createBattle({ character: 1604, equipment: gear.equipment, active: false });
  const normal = rover.input('swapIn');
  assert.ok(normal.ok);
  assert.ok(!normal.events.some(e => e.type === 'echoHit'));
  assert.ok(rover.input('swapOut').ok);
  const intro = rover.input('intro');
  assert.ok(intro.ok);
  const result = settleCharacterDamage(1604, [intro.events], gear.setup);
  const echo = result.hits.find(h => h.event.type === 'echoHit');
  assert.equal(echo?.event.damageId, 28003102);
  assert.equal(echo?.input.resistance, 0.2);
  assert.equal(rover.observe().equipment?.charges, 2);
});

test('王之界域自我变奏盾先于首击，界域到期后仅固有命中盾', () => {
  for (const domain of [false, true]) {
    const battle = b({ active: false, states: domain ? ['王之界域'] : [], equipment: prepared().equipment });
    const es = run(battle, [input('intro')])[0];
    const shield = es.findIndex(e => e.type === 'shield' && e.source === '王之界域');
    const hit = es.findIndex(e => e.type === 'hit');
    assert.equal(shield >= 0 && shield < hit, domain);
    assert.equal(mod(hits(es)[0], '荣斗铸锋之冠', 'attackPercent'), domain ? 0.06 : undefined);
  }
});

test('三链各派生倍率、六链怒霆独立于冕的叠层间隔', () => {
  const battle = b({ sequence: 3, active: false, resources: { 威慑: 1 } });
  const es = run(battle, [
    input('intro'),
    heavy,
    basic,
    skill,
    heavy,
    basic,
    burst,
    skill,
    basic,
    skill,
    stop,
    basic,
    finish,
  ]);
  const ids = es.flatMap(e => hits(e)).map(h => h.damageId);
  for (const id of [
    1306210201, 1306211201, 1306211202, 1306420202, 1306420203, 1306610201, 1306690201, 1306690202, 1306690203,
  ])
    assert.ok(ids.includes(id));
  assert.equal(settleCharacterDamage(character, es, prepared().setup).unresolved.length, 0);
  const sixth = b({ sequence: 6, resources: { 战势: 100, 以众愿为冕: 0 } });
  const first = run(sixth, [jump]);
  assert.equal(sixth.observe().resources.以众愿为冕.value, 2);
  assert.equal(hits(first[0]).filter(h => h.action === '怒霆').length, 2);
  const next = run(sixth, [land, skill, jump]);
  assert.equal(sixth.observe().resources.以众愿为冕.value, 2);
  assert.equal(hits(next[2]).filter(h => h.action === '怒霆').length, 2);
  run(sixth, [land, ready('于耀光中刻名'), ready('resonanceSkill'), skill, jump]);
  assert.equal(sixth.observe().resources.以众愿为冕.value, 4);
});
