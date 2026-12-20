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
import { 不灭航路 } from '../../../weapons/迅刀/不灭航路/index.ts';
import { 无惧浪涛之勇 } from '../../../sonatas/无惧浪涛之勇/index.ts';
import { 叹息古龙 } from '../../../echoes/叹息古龙/index.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { hitEnergy, rates } from './data.ts';

const character = 1206;
const input = (input: Input) => ({ type: 'input' as const, input });
const execute = (action: string) => ({ type: 'execute' as const, action });
const expire = (state: string) => ({ type: 'stateExpired' as const, state });
const tick = { type: 'periodicTick', state: '悲恸领域' } as const;
const basic = input('basicAttack');
const heavy = input('heavyAttack');
const skill = input('resonanceSkill');
const burst = input('liberation');
const jump = input('jump');
const hits = (events: readonly BattleEvent[]) => events.filter(e => e.type === 'hit');
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const has = (
  event: { modifiers: readonly { source: string; stat: string; value: number }[] },
  source: string,
  stat: string,
  value?: number,
) =>
  event.modifiers.some(
    m => m.source === source && m.stat === stat && (value === undefined || Math.abs(m.value - value) < 1e-8),
  );

const echoSteps = Array.from({ length: 11 }, () => tick);
test('公开模板逐槽和面板来源、标准轴、命中回能与换装', async () => {
  const tool = combatTool(toolText('zh'));
  const q = await tool.execute({ character });
  const build = q.build;
  assert.equal(build?.source, 'template');
  assert.equal(build.sequence, 0);
  assert.deepEqual(build.passives, ['领航之焰', '迎海投火的决意']);
  assert.deepEqual(build.weapon, { id: 21020036, level: 90, breach: 6, rank: 1 });
  const crit = ['暴击', '8.1%'];
  const cd = ['暴击伤害', '16.2%'];
  const er = ['共鸣效率', '9.2%'];
  assert.deepEqual(
    build.slots?.map(s => [s.cost, s.mainStats.map(x => [x.name, x.value]), s.subStats.map(x => [x.name, x.value])]),
    [
      [
        4,
        [
          ['暴击', '22%'],
          ['攻击', '150'],
        ],
        [crit, cd, er],
      ],
      [
        3,
        [
          ['共鸣效率', '32%'],
          ['攻击', '100'],
        ],
        [crit, cd, er],
      ],
      [
        3,
        [
          ['热熔伤害加成', '30%'],
          ['攻击', '100'],
        ],
        [crit, cd, er],
      ],
      [
        1,
        [
          ['攻击', '18%'],
          ['生命', '2280'],
        ],
        [crit, cd, er],
      ],
      [
        1,
        [
          ['攻击', '18%'],
          ['生命', '2280'],
        ],
        [crit, cd],
      ],
    ],
  );
  assert.ok(build.slots?.every(s => s.level === 25 && s.quality === 5 && s.sonata?.id === 14));
  const contributions = build.panel.contributions.filter(c => c.source.startsWith('echo:'));
  const sum = (stat: string, unit: string) =>
    contributions.filter(c => c.stat === stat && c.unit === unit).reduce((v, c) => v + c.value, 0);
  for (const [stat, unit, value] of [
    ['共鸣效率', 'percent', 68.8],
    ['暴击', 'percent', 62.5],
    ['暴击伤害', 'percent', 81],
    ['攻击', 'percent', 36],
    ['攻击', 'flat', 350],
    ['热熔伤害加成', 'percent', 30],
    ['生命', 'flat', 4560],
  ] as const)
    near(sum(stat, unit), value);
  assert.equal(contributions.length, 24);
  assert.equal(build.panel.stats.共鸣效率, 255.8);
  assert.equal(build.panel.stats.暴击, 83.5);
  assert.equal(build.panel.stats.暴击伤害, 231);
  assert.equal(build.setup.attack, 1632);
  assert.deepEqual(build.panel.breakdown.攻击, { base: 787, percent: 63, flat: 350 });
  assert.equal(build.setup.fusionBonus, 0.3);
  assert.equal(build.setup.typeBonus?.basic, 0);
  assert.deepEqual(build.panel.leadBonuses, [
    { stat: '热熔伤害加成', value: 12 },
    { stat: '普攻伤害加成', value: 12 },
  ]);
  assert.deepEqual(build.panel.excluded, []);
  const first = await tool.execute({ character, steps: [basic] });
  assert.ok(first.ok);
  const ledger = first.trace[0].ledger.find(x => x.resource === 'resonance');
  assert.equal(ledger?.base, 0.75);
  near(Number(ledger?.efficiency), 2.558);
  near(Number(ledger?.amount), 1.9185);
  const event = first.damage?.hits[0].event;
  assert.ok(event?.type === 'hit');
  assert.ok(has(event, '戏中人生', 'attackFlat', 1269.6));
  assert.ok(has(event, '无惧浪涛之勇', 'damageBonus', 0.3));
  assert.ok(has(event, '叹息古龙', 'fusionBonus', 0.12));
  assert.ok(has(event, '叹息古龙', 'basicBonus', 0.12));
  const steps = [
    input('swapOut'),
    input('intro'),
    burst,
    heavy,
    basic,
    skill,
    execute('叹息古龙'),
    ...echoSteps,
    execute('航向确定！'),
  ];
  const replay = await tool.execute({ character, steps, compareEcho: { slot: 2, mainStat: '攻击' } });
  assert.ok(replay.ok);
  assert.deepEqual(replay.damage?.unresolved, []);
  assert.equal(replay.damage?.hits.length, 42);
  assert.equal(replay.damage?.hits.filter(h => h.event.type === 'echoHit').length, 11);
  assert.ok(replay.trace[6].effects?.some(e => e.type === 'state' && e.state === '悲恸领域' && e.seconds === 5));
  assert.equal(replay.trace[3].action, '空中攻击第二段·长按');
  assert.equal(replay.trace[5].action, '火焰归亡曲');
  assert.equal(replay.state.resources.喝彩.value, 0);
  assert.equal(replay.state.resources.喝彩.confidence, 'confirmed');
  assert.ok(replay.comparison?.total);
  assert.ok(replay.comparison.total.delta < 0);
  near(replay.damage.totalExpected ?? 0, 288618.4624055408);
  near(replay.comparison.total.after ?? 0, 227018.4709040037);
  assert.ok(replay.estimates.length > 0);
});

test('常态和燃焰的实时效率转化，150%、250%、280% 阈值与到期', () => {
  for (const [energyRegen, normal, aflame] of [
    [1.49, 0, 0],
    [1.5, 0, 0],
    [1.51, 12, 20],
    [2.49, 1188, 1980],
    [2.5, 1200, 2000],
    [2.8, 1560, 2600],
    [3, 1560, 2600],
  ]) {
    const b = createBattle({ character, sequence: 0, energyRegen, equipment: { sonata: 无惧浪涛之勇(5) } });
    const r = b.run([basic, burst, basic, expire('燃焰'), basic]);
    assert.ok(r.ok);
    for (const hit of [...hits(r.events[0]), ...hits(r.events[1]), ...hits(r.events[4])]) {
      assert.ok(has(hit, '戏中人生', 'attackFlat', normal));
      assert.equal(has(hit, '无惧浪涛之勇', 'damageBonus', 0.3), energyRegen >= 2.5);
    }
    assert.ok(hits(r.events[2]).every(h => has(h, '「我」的人生', 'attackFlat', aflame)));
  }
});

test('地面与空中派生、长按、幕间掌声、闪反、复接、满喝彩与拒绝', () => {
  const b = createBattle({ character, sequence: 0, stamina: 200 });
  assert.ok(b.run([basic, basic, heavy]).ok);
  assert.equal(b.record().steps.length, 3);
  assert.ok(b.run([jump, basic]).ok);
  assert.equal(b.observe().inputs.basicAttack, '空中攻击第二段');
  assert.ok(b.run([heavy, basic]).ok);
  assert.equal(b.observe().inputs.basicAttack, '空中攻击第四段');
  assert.ok(b.run([execute('空中下落攻击·闪避取消')]).ok);
  assert.equal(b.observe().inputs.basicAttack, '空中攻击第三段');
  assert.ok(b.run([basic, basic]).ok);
  assert.equal(b.observe().inputs.basicAttack, '重击·狂想即兴');
  assert.ok(b.run([execute('闪避·复接空中攻击'), basic, basic]).ok);
  assert.equal(b.observe().inputs.basicAttack, '普攻第一段');
  const intro = createBattle({ character, sequence: 0, active: false });
  assert.ok(intro.run([input('intro')]).ok);
  assert.equal(intro.observe().inputs.basicAttack, '空中攻击第二段');
  assert.equal(intro.observe().resources.喝彩.value, 25);
  assert.ok(intro.run([input('land'), jump]).ok);
  assert.equal(intro.observe().inputs.basicAttack, '空中攻击第一段');
  assert.ok(intro.run([input('land'), { type: 'dodgeSuccess' }, basic]).ok);
  assert.equal(intro.record().steps.at(-1)?.type, 'input');
  const start = createBattle({ character, sequence: 0, resources: { 喝彩: 24 } });
  const r = start.run([basic]);
  assert.ok(r.ok);
  assert.equal(r.events[0].filter(e => e.type === 'healing' && e.source === '涛声喝彩').length, 1);
  const before = start.record();
  assert.equal(start.run([execute('火焰归亡曲')]).ok, false);
  assert.deepEqual(start.record(), before);
  const full = createBattle({ character, sequence: 0, states: ['燃焰'], resources: { 喝彩: 100 } });
  const f = full.run([skill]);
  assert.ok(f.ok);
  assert.equal(f.state.resources.喝彩.value, 0);
  assert.ok(!f.state.states.includes('燃焰'));
  assert.equal(hits(f.events[0]).length, 6);
  assert.ok(hits(f.events[0]).every(h => h.damageType === 'basic'));
  const tune = createBattle({ character, sequence: 0 });
  assert.ok(tune.run([basic, basic, { type: 'tuneBreak' }]).ok);
  assert.equal(tune.observe().inputs.basicAttack, '空中攻击第一段');
  assert.equal(tune.observe().inputs.resonanceSkill, '空中下落攻击');
});

test('一二三四五六链命中与触发边界', () => {
  for (const sequence of [0, 1, 2, 3, 4, 5, 6]) {
    const b = createBattle({ character, sequence, energyRegen: 2.8, active: false });
    const r = b.run([input('intro'), burst, heavy, basic, skill]);
    assert.ok(r.ok);
    const aerial = hits(r.events[2]);
    const anchor = hits(r.events[4]);
    assert.equal(has(aerial[0], '跟随洋流和信风', 'damageBonus', 0.2), sequence >= 1);
    assert.equal(has(aerial[0], '掠夺欢声与笑颜', 'critRate', 0.3), sequence >= 2);
    assert.equal(has(aerial[0], '演员说：生活皆舞台', 'basicBonus'), false);
    assert.equal(has(aerial[1], '演员说：生活皆舞台', 'basicBonus', 0.15), sequence >= 5);
    assert.equal(anchor[0].damageId, sequence >= 3 ? 1206203011 : 1206203001);
    assert.equal(anchor.length, sequence === 6 ? 7 : 6);
    assert.equal(
      r.events[4].some(e => e.type === 'healing' && e.source === '火焰归亡曲'),
      sequence >= 4,
    );
    assert.equal(aerial[0].damageId, sequence === 6 ? 1206020111 : 1206020101);
    for (const hit of r.events.flatMap(hits)) {
      assert.ok(hit.damageId !== undefined && hitEnergy[hit.damageId] !== undefined);
      assert.ok(rates[hit.node as keyof typeof rates][hit.damageId as never]);
    }
  }
});

test('不灭航路精炼与逐击刷新、无惧浪涛套装、叹息古龙跳数和后台归属', () => {
  for (let rank = 1; rank <= 5; rank++) {
    const c = templateCharacter(character);
    assert.ok(c?.weapon);
    c.weapon.resonanceLevel = rank;
    const p = prepareCombatant(c, { enemyLevel: 100, fusionResistance: 0.1 });
    near(p.setup.critRate, (75.5 + [8, 10, 12, 14, 16][rank - 1]) / 100);
    const b = createBattle({ character, sequence: 0, equipment: { weapon: 不灭航路(rank) } });
    const r = b.run([basic, basic, burst, basic, expire('不灭航路·普攻'), expire('不灭航路·解放'), basic]);
    assert.ok(r.ok);
    const value = [0.24, 0.3, 0.36, 0.42, 0.48][rank - 1];
    assert.ok(!has(hits(r.events[0])[0], '不灭航路', 'basicBonus'));
    assert.ok(has(hits(r.events[1])[0], '不灭航路', 'basicBonus', value));
    assert.equal(
      hits(r.events[3])[0].modifiers.filter(m => m.source === '不灭航路' && m.stat === 'basicBonus').length,
      2,
    );
    assert.ok(!has(hits(r.events[6])[0], '不灭航路', 'basicBonus'));
  }
  const c = templateCharacter(character);
  assert.ok(c);
  c.echoes.items[4].sonata = { id: 2, name: '熔山裂谷', pieces: 1 };
  const changed = prepareCombatant(c, { enemyLevel: 100, fusionResistance: 0.1 });
  assert.equal(changed.equipment.sonata, undefined);
  assert.equal(changed.panel.stats.共鸣效率, 255.8);
  assert.equal(changed.panel.breakdown.攻击.percent, 48);
  const p = prepareTemplate(character);
  assert.ok(p);
  const team = createTeam([{ character }, { character: 1205 }, { character: 1503 }]);
  assert.ok(team.act(execute('叹息古龙')).ok);
  assert.ok(!team.trace.flatMap(t => t.events).some(e => e.type === 'echoHit'));
  assert.ok(team.swap(1205, 'normal').ok);
  for (const _ of echoSteps) assert.ok(team.tick(character, '悲恸领域').ok);
  assert.equal(team.tick(character, '悲恸领域').ok, false);
  const field = team.trace.flatMap(t => t.events).filter(e => e.type === 'echoHit');
  assert.equal(field.length, 11);
  assert.ok(
    field.every(
      h =>
        h.source === character &&
        h.element === 'fusion' &&
        has(h, '叹息古龙', 'fusionBonus', 0.12) &&
        !has(h, '叹息古龙', 'basicBonus'),
    ),
  );
  assert.equal(settleCharacterDamage(character, [field], p.setup).unresolved.length, 0);
  for (let level = 1; level <= 5; level++)
    near(叹息古龙(level).multiplier, [0.2045, 0.2454, 0.2863, 0.3272, 0.3681][level - 1]);
  const isolated = createBattle({ character });
  assert.ok(isolated.run([execute('叹息古龙'), tick]).ok);
  const before = isolated.record();
  assert.equal(isolated.run([execute('叹息古龙')]).ok, false);
  assert.deepEqual(isolated.record(), before);
  assert.equal(isolated.observe().periodicDamage?.[0].remaining, 10);
});

test('延奏双加深与二链追加伤害的链数、冷却及接收者切换', () => {
  for (const sequence of [0, 2]) {
    const p = prepareTemplate(character);
    assert.ok(p);
    const team = createTeam([
      { character, sequence, equipment: p.equipment, passives: p.passives, energyRegen: 2.558 },
      { character: 1205 },
      { character: 1503 },
    ]);
    assert.ok(team.swap(1205, 'intro').ok);
    assert.ok(team.act(skill).ok);
    const first = team.trace
      .flatMap(t => hits(t.events))
      .filter(e => e.source === 1205 && e.damageType === 'resonanceSkill');
    assert.ok(first.length > 0);
    assert.ok(
      first.every(h => has(h, '航向确定！', 'fusionAmplification', 0.2) && has(h, '航向确定！', 'amplification', 0.25)),
    );
    const extra = () =>
      team.trace.flatMap(t => t.events).filter(e => e.type === 'hit' && e.action === '掠夺欢声与笑颜');
    assert.equal(extra().length, sequence === 2 ? 1 : 0);
    if (sequence === 2) {
      const hit = extra()[0];
      assert.ok(
        hit.type === 'hit' &&
          hit.damageType === 'basic' &&
          hit.source === character &&
          'rateSource' in hit &&
          hit.rateSource === 'description' &&
          hit.attackMultiplier === 4.4,
      );
      assert.ok(has(hit, '叹息古龙', 'basicBonus', 0.12));
      assert.ok(team.ready(character, '掠夺欢声与笑颜').ok);
    }
    assert.ok(team.swap(1503, 'normal').ok);
    assert.ok(team.act(skill).ok);
    assert.equal(extra().length, sequence === 2 ? 1 : 0);
    assert.ok(team.swap(1205, 'normal').ok);
    assert.equal(team.observe(1205).received.length, 0);
    assert.ok(team.act(skill).ok);
    assert.equal(extra().length, sequence === 2 ? 2 : 0);
  }
});
