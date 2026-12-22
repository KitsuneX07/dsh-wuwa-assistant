import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createBattle,
  createTeam,
  settleCharacterDamage,
  type BattleEvent,
  type BattleOptions,
  type Command,
  type Input,
} from '../../../index.ts';
import { templateCharacter } from '../../../builds/templates.ts';
import { prepareCombatant } from '../../../builds/combatant.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { 裁竹 } from '../../../weapons/迅刀/裁竹/index.ts';
import { 息界同调之律 } from '../../../sonatas/息界同调之律/index.ts';
import { 共鸣回响芬莱克 } from '../../../echoes/共鸣回响·芬莱克/index.ts';

const character = 1411;
const passives = ['且从容', '与尔同销万古愁'];
const input = (input: Input) => ({ type: 'input' as const, input });
const execute = (action: string) => ({ type: 'execute' as const, action });
const expire = (state: string) => ({ type: 'stateExpired' as const, state });
const ready = (group: string) => ({ type: 'cooldownReady' as const, group });
const basic = input('basicAttack');
const heavy = input('heavyAttack');
const skill = input('resonanceSkill');
const burst = input('liberation');
const intro = input('intro');
const echo = execute('共鸣回响·芬莱克');
const build = (options: Partial<BattleOptions> = {}) => createBattle({ character, sequence: 0, passives, ...options });
const hits = (events: readonly BattleEvent[]) => events.filter(event => event.type === 'hit');
const modifier = (
  event: { modifiers: readonly { source: string; stat: string; value: number }[] },
  source: string,
  stat: string,
) => event.modifiers.find(m => m.source === source && m.stat === stat)?.value;
const near = (actual: number | undefined, expected: number) =>
  assert.ok(actual !== undefined && Math.abs(actual - expected) < 1e-8, String(actual));
const run = (battle: ReturnType<typeof build>, steps: Command[]) => {
  const result = battle.run(steps);
  assert.ok(result.ok, JSON.stringify(result.ok ? undefined : result.reason));
  return result.events;
};
const gauge = (battle: ReturnType<typeof build>) => battle.observe().resources.挑灯问剑.value;

test('公开工具默认模板43311，词条及逐击声骸/重击分类、回能、拒绝', async () => {
  const tool = combatTool(toolText('zh'));
  const opening = await tool.execute({ character });
  assert.ok(opening.ok && opening.build);
  assert.equal(opening.build.source, 'template');
  assert.equal(opening.state.resources.挑灯问剑.value, 0);
  assert.deepEqual(opening.catalog, []);
  const r = await tool.execute({
    character,
    active: false,
    steps: [intro, execute('共鸣回响·芙露德莉斯'), basic, basic, burst, heavy, basic, basic, execute('出其不趋')],
  });
  assert.ok(r.ok && r.build && r.damage);
  assert.equal(r.build.source, 'template');
  assert.equal(r.build.weapon?.id, 21020066);
  assert.equal(r.build.weapon?.rank, 1);
  assert.equal(r.build.sequence, 0);
  assert.deepEqual(r.build.passives, passives);
  assert.deepEqual(
    r.build.slots?.map(s => [s.cost, s.sonata?.id, ...s.mainStats.map(m => m.value)]),
    [
      [4, 16, '44%', '150'],
      [3, 16, '30%', '100'],
      [3, 21, '30%', '100'],
      [1, 21, '18%', '2280'],
      [1, 21, '18%', '2280'],
    ],
  );
  assert.deepEqual(
    r.build.slots?.map(s => s.subStats.map(m => [m.name, m.value])),
    [
      [
        ['暴击', '8.1%'],
        ['暴击伤害', '16.2%'],
      ],
      [
        ['暴击', '8.1%'],
        ['暴击伤害', '16.2%'],
        ['重击伤害加成', '8.6%'],
      ],
      [
        ['暴击', '8.1%'],
        ['暴击伤害', '16.2%'],
        ['重击伤害加成', '8.6%'],
      ],
      [
        ['暴击', '8.1%'],
        ['暴击伤害', '16.2%'],
        ['攻击', '8.6%'],
      ],
      [
        ['暴击', '8.1%'],
        ['暴击伤害', '16.2%'],
        ['攻击', '8.6%'],
      ],
    ],
  );
  assert.equal(r.build.panel.stats.攻击, 2054);
  assert.equal(r.build.panel.stats.暴击, 77.8);
  assert.equal(r.build.panel.stats.暴击伤害, 275);
  assert.equal(r.build.panel.stats.气动伤害加成, 70);
  assert.equal(r.build.panel.stats.重击伤害加成, 17.2);
  assert.equal(r.build.equipment.echo?.id, 6000106);
  assert.equal(r.build.equipment.sonata?.id, 21);
  assert.deepEqual(r.build.panel.excluded, []);
  assert.deepEqual(r.damage.unresolved, []);
  assert.ok(r.damage.hits.every(h => h.damage.expected > 0));
  const first = r.damage.hits[0].event;
  near(modifier(first, '共鸣回响·芙露德莉斯', 'aeroBonus'), 0.1);
  assert.equal(modifier(first, '共鸣回响·芙露德莉斯', 'heavyBonus'), undefined);
  assert.deepEqual(
    r.damage.hits.filter(h => h.event.type === 'echoHit').map(h => h.event.damageId),
    [...Array(8).fill(28002601), 28002602],
  );
  const last = r.damage.hits.at(-1);
  assert.ok(last);
  assert.equal(last.event.type, 'hit');
  assert.equal(last.event.type === 'hit' && last.event.damageType, 'echo');
  assert.equal(last.input.multiplier, 1);
  const fail = await tool.execute({ character, steps: [execute('答剑·弦歌不辍')] });
  assert.equal(fail.ok, false);
  assert.equal(fail.state.resources.挑灯问剑.value, 0);
  assert.equal(fail.damage?.hits.length, 0);
});

test('常态两套A3达到200后强化四段，各施放获得100，400竹照，600淋漓醉墨，结束清空', () => {
  const b = build();
  run(b, [basic, basic]);
  assert.equal(gauge(b), 0);
  run(b, [basic]);
  assert.equal(gauge(b), 100);
  run(b, [basic, basic, basic]);
  assert.equal(gauge(b), 200);
  assert.equal(b.observe().inputs.basicAttack, '普攻·答剑·质黑相青第一段');
  run(b, [basic, basic]);
  assert.equal(gauge(b), 400);
  assert.equal(b.observe().buffs.find(b => b.source === '竹照')?.value, 0.3);
  run(b, [basic, basic]);
  assert.equal(gauge(b), 600);
  assert.ok(b.observe().states.includes('淋漓醉墨'));
  assert.ok(b.observe().states.includes('且从容'));
  assert.ok(b.observe().cooldowns.includes('且从容'));
  const stages = run(b, [heavy, basic, basic]);
  assert.deepEqual(
    stages.map(events => hits(events).length),
    [5, 6, 1],
  );
  assert.ok(
    stages
      .flatMap(events => hits(events))
      .every(event => event.damageType === 'heavy' && modifier(event, '且从容', 'independentMultiplier') === 1.5),
  );
  assert.equal(gauge(b), 0);
  assert.ok(!b.observe().states.includes('淋漓醉墨'));
  assert.ok(b.observe().states.includes('金药玉馔'));
  assert.equal(b.observe().inputs.basicAttack, '普攻第一段');
});

test('常态重击强制第四段、耗耐力、两类反击、无窗口拒绝、空中长E与短E共享冷却', () => {
  const b = build({ stamina: 50 });
  assert.equal(b.run([execute('闪避反击')]).ok, false);
  run(b, [heavy]);
  assert.equal(b.observe().stamina, 30);
  assert.equal(b.observe().inputs.basicAttack, '普攻·答剑·质黑相青第四段');
  const auto = run(b, [{ type: 'damageTaken' }])[0];
  assert.ok(auto.some(e => e.type === 'damageReduction' && e.ratio === 1));
  assert.equal(hits(auto).length, 4);
  assert.equal(gauge(b), 100);
  assert.equal(b.run([{ type: 'damageTaken' }]).ok, false);
  run(b, [{ type: 'dodgeSuccess' }, basic]);
  assert.equal(gauge(b), 200);
  run(b, [input('jump')]);
  assert.equal(b.run([skill]).ok, false);
  const e = run(b, [execute('不辞远')])[0];
  assert.equal(hits(e).length, 5);
  assert.ok(hits(e).every(h => h.damageType === 'echo'));
  assert.ok(!e.some(e => e.type === 'cast' && e.echoCast));
  assert.equal(b.run([skill]).ok, false);
  run(b, [ready('穿林打叶'), skill]);
  assert.equal(b.observe().stamina, 30);
  run(b, [input('jump'), basic]);
  assert.equal(b.observe().stamina, 0);
  assert.equal(b.run([heavy]).ok, false);
});

test('金药玉馔只认声骸施放，下一次资源取得前入账；醉墨期间不能获取，过期清空', () => {
  const b = build({ active: false, equipment: { echo: 共鸣回响芬莱克(5) } });
  run(b, [intro, skill, burst]);
  assert.ok(!b.observe().states.includes('金药玉馔'));
  run(b, [echo]);
  assert.ok(b.observe().states.includes('金药玉馔'));
  const e = run(b, [basic])[0];
  assert.equal(gauge(b), 500);
  assert.ok(!b.observe().states.includes('金药玉馔'));
  assert.equal(modifier(hits(e)[0], '金药玉馔', 'attackPercent'), 0.1);
  run(b, [basic, heavy]);
  assert.equal(gauge(b), 400);
  assert.ok(b.observe().states.includes('金药玉馔'));
  run(b, [input('dodge'), basic]);
  assert.equal(gauge(b), 400);
  const ended = run(b, [expire('淋漓醉墨')])[0];
  assert.equal(gauge(b), 0);
  assert.ok(ended.some(e => e.type === 'resource' && e.resource === '挑灯问剑'));
  assert.ok(b.observe().states.includes('金药玉馔'));
});

test('回路接续可切回；取消重启第一段；且从容切出结束，22秒冷却独立', () => {
  const b = build({ resources: { 挑灯问剑: 200 }, active: false });
  run(b, [intro, heavy, input('swapOut'), input('swapIn')]);
  assert.equal(b.observe().inputs.basicAttack, '答剑·割股之心');
  assert.ok(!b.observe().states.includes('且从容'));
  run(b, [basic, input('dodge')]);
  assert.equal(b.observe().inputs.heavyAttack, '答剑·弦歌不辍');
  const third = run(b, [heavy])[0];
  assert.equal(hits(third).length, 5);
  assert.equal(gauge(b), 0);
  assert.ok(b.observe().cooldowns.includes('且从容'));
  run(b, [input('swapOut'), intro, basic, basic]);
  assert.ok(!b.observe().states.includes('且从容'));
  run(b, [expire('淋漓醉墨'), ready('且从容'), input('swapOut'), intro, basic, basic]);
  assert.ok(b.observe().states.includes('且从容'));
});

test('解放在施放时以有效暴击换取登场角色暴伤，阈值及上限', () => {
  for (const [critRate, sequence, expected] of [
    [0.49, 0, 0],
    [0.5, 0, 0],
    [0.6, 0, 0.2],
    [0.65, 0, 0.3],
    [0.8, 0, 0.3],
    [0.35, 1, 0.1],
  ] as const) {
    const b = build({ critRate, sequence });
    const e = run(b, [burst])[0];
    near(modifier(hits(e)[0], '万钧一断', 'critDamage') ?? 0, expected);
    assert.ok(!e.some(event => event.type === 'cast' && event.echoCast));
  }
});

test('三链明确施放，强化倍率及下一次延奏只替换一次，六链退出命中、四五链数值', () => {
  const b = build({ sequence: 6 });
  const burstEvents = run(b, [burst])[0];
  assert.equal(hits(burstEvents)[0].damageId, 1411230011);
  const special = run(b, [execute('荷蓑出林')])[0];
  assert.deepEqual(
    hits(special).map(h => h.damageId),
    [1411900002, 1411900003, 1411900003, 1411900003, 1411900004],
  );
  near(
    settleCharacterDamage(character, [special]).hits.reduce((sum, h) => sum + h.input.multiplier, 0),
    5,
  );
  near(modifier(hits(special)[0], '四链', 'attackPercent'), 0.2);
  near(modifier(hits(special)[0], '五链', 'defenseIgnore'), 0.15);
  near(modifier(hits(special)[0], '六链·荷蓑出林', 'critDamage'), 1);
  assert.equal(gauge(b), 400);
  const energy = special.filter(
    (e): e is Extract<BattleEvent, { type: 'resource' }> => e.type === 'resource' && e.resource === 'resonance',
  );
  assert.equal(energy.length, 5);
  assert.ok(energy.every(e => e.confidence === 'estimated'));
  near(
    energy.reduce((sum, e) => sum + (e.base ?? 0), 0),
    15.38,
  );
  assert.ok(!b.run([execute('荷蓑出林')]).ok);
  run(b, [input('dodge'), input('swapOut'), input('swapIn'), basic, basic]);
  assert.ok(!b.observe().states.includes('且从容'));
  const stages = run(b, [heavy, basic, basic]);
  assert.deepEqual(
    hits(stages[0]).map(h => h.damageId),
    [1411110011, 1411110012, 1411110013, 1411110014, 1411110015],
  );
  assert.deepEqual(
    hits(stages[2]).map(h => h.damageId),
    [1411120013, 1411900008],
  );
  assert.equal(hits(stages[2])[1].damageType, 'echo');
  run(b, [input('swapOut'), input('swapIn')]);
  assert.ok(!b.run([execute('出其不趋')]).ok);
  const replacement = run(b, [execute('新筠坠箨')])[0];
  assert.equal(hits(replacement)[0].damageId, 1411900019);
  assert.equal(settleCharacterDamage(character, [replacement]).hits[0].input.multiplier, 5);
  run(b, [input('swapIn')]);
  assert.equal(b.run([execute('新筠坠箨')]).ok, false);
  const regular = run(b, [execute('出其不趋')])[0];
  assert.equal(hits(regular)[0].damageId, 1411900009);
  assert.equal(settleCharacterDamage(character, [regular]).hits[0].input.multiplier, 1);
  assert.deepEqual(settleCharacterDamage(character, [...stages, special]).unresolved, []);
  assert.equal(build({ sequence: 2 }).run([execute('荷蓑出林')]).ok, false);
  const off = build({ sequence: 6, resources: { 挑灯问剑: 600 }, states: ['淋漓醉墨'], active: false });
  assert.equal(hits(run(off, [expire('淋漓醉墨')])[0]).length, 0);
});

test('裁竹与息界：同名叠层去重，四层可刷新，武器满层不能刷新，独立到期与切换', () => {
  for (let rank = 1; rank <= 5; rank++) {
    const template = templateCharacter(character);
    assert.ok(template?.weapon);
    template.weapon.resonanceLevel = rank;
    const prepared = prepareCombatant(template, { enemyLevel: 100, aeroResistance: 0.1 });
    assert.equal(prepared.panel.baseAttack, 962);
    near(prepared.panel.breakdown.攻击?.percent, 77.2 + (rank - 1) * 3);
    assert.deepEqual(prepared.panel.excluded, []);
    const b = build({
      active: false,
      equipment: { weapon: 裁竹(rank), sonata: 息界同调之律(3), echo: 共鸣回响芬莱克(5) },
    });
    run(b, [intro, echo, basic, basic]);
    const e = run(b, [heavy])[0];
    near(modifier(hits(e)[0], '裁竹', 'heavyBonus'), [0.6, 0.75, 0.9, 1.05, 1.2][rank - 1]);
    run(b, [basic, basic]);
    const buff = b.observe().buffs.find(b => b.source === '息界同调之律·全队声骸');
    assert.equal(buff?.value, 0.16);
    assert.ok(
      b.observe().buffs.some(b => b.source === '裁竹·人定' && b.value === [0.2, 0.25, 0.3, 0.35, 0.4][rank - 1]),
    );
    run(b, [ready('共鸣回响·芬莱克')]);
    const recast = run(b, [echo])[0];
    assert.ok(!recast.some(event => event.type === 'equipment' && event.key === '解竹'));
    assert.ok(
      recast.some(
        event =>
          event.type === 'buff' && event.source === '息界同调之律·全队声骸' && event.value === 0.16 && event.refresh,
      ),
    );
    run(b, [expire('息界同调之律·全队声骸')]);
    assert.ok(!b.observe().buffs.some(b => b.source === '息界同调之律·全队声骸'));
    run(b, [ready('共鸣回响·芬莱克'), echo]);
    assert.equal(b.observe().buffs.find(b => b.source === '息界同调之律·全队声骸')?.value, 0.04);
    run(b, [input('swapOut'), input('swapIn')]);
    assert.ok(!b.observe().equipment?.stacks.解竹);
  }
  assert.equal(息界同调之律(2), undefined);
});

test('队伍登场作用、普通延奏交接、三链替换不传50%，切出解除转移，二链独立保留', () => {
  const t = createTeam([
    { character, sequence: 3, passives, critRate: 0.7 },
    { character: 1208, sequence: 0, resources: { 罪火: 0 } },
    { character: 1503, sequence: 0 },
  ]);
  assert.ok(t.act(execute('荷蓑出林')).ok);
  assert.ok(t.act(burst).ok);
  assert.ok(t.swap(1208, 'normal').ok);
  const first = t.act(burst);
  assert.ok(first.ok);
  near(modifier(hits(first.events)[0], '竹照', 'echoBonus'), 0.3);
  near(modifier(hits(first.events)[0], '二链·竹照', 'echoAmplification'), 0.3);
  near(modifier(hits(first.events)[0], '万钧一断', 'critDamage'), 0.3);
  assert.ok(t.swap(character, 'normal').ok);
  const before = t.trace.length;
  assert.ok(t.swap(1208, 'intro').ok);
  const outro = t.trace
    .slice(before)
    .flatMap(step => hits(step.events))
    .find(hit => hit.source === character);
  assert.ok(outro);
  assert.equal(outro.action, '新筠坠箨');
  assert.equal(outro.damageId, 1411900019);
  const handover = t.trace.slice(before);
  assert.ok(
    handover.findIndex(step => step.events.some(e => e.type === 'hit' && e.source === character)) <
      handover.findIndex(step => step.events.some(e => e.type === 'hit' && e.source === 1208)),
  );
  assert.ok(
    !handover.flatMap(step => step.events).some(e => e.type === 'cast' && e.action === '新筠坠箨' && e.echoCast),
  );
  assert.ok(t.observe(1208).received.every(effect => effect.source !== '出其不趋'));
  assert.ok(t.swap(character, 'normal').ok);
  assert.ok(t.swap(1208, 'intro').ok);
  assert.ok(t.observe(1208).received.some(effect => effect.source === '出其不趋' && effect.value === 0.5));
  assert.ok(t.swap(1503, 'normal').ok);
  assert.ok(t.observe(1208).received.every(effect => effect.source !== '出其不趋'));
});

test('联测嘉贝莉娜余火去重、弗洛洛后台只响应真实声骸施放', () => {
  const notes = ['管乐', '彩乐', '弦乐', '管乐', '彩乐', '弦乐'].map((n, i) => `乐声${i + 1}·${n}`);
  const t = createTeam([
    { character: 1608, sequence: 0, states: notes, passives: ['变音符', '八重奏'] },
    { character, sequence: 2, passives, resources: { 挑灯问剑: 200 }, equipment: { echo: 共鸣回响芬莱克(5) } },
    { character: 1208, sequence: 0, resources: { 罪火: 0 } },
  ]);
  assert.ok(t.act(heavy).ok);
  assert.ok(t.act(burst).ok);
  assert.ok(t.swap(character, 'intro').ok);
  const oldEmbers = t.observe(1208).resources.余火.value;
  const oldHecate = t.observe(1608).resources.赫卡忒声骸触发次数.value;
  assert.ok(t.act(skill).ok);
  assert.ok(t.act(burst).ok);
  assert.equal(t.observe(1208).resources.余火.value, oldEmbers);
  assert.equal(t.observe(1608).resources.赫卡忒声骸触发次数.value, oldHecate);
  const start = t.trace.length;
  assert.ok(t.act(heavy).ok);
  const background = t.trace
    .slice(start)
    .flatMap(step => hits(step.events))
    .find(hit => hit.source === 1608);
  assert.ok(background);
  assert.equal(modifier(background, '竹照', 'echoBonus'), undefined);
  near(modifier(background, '二链·竹照', 'echoAmplification'), 0.3);
  assert.ok(t.act(input('dodge')).ok);
  assert.ok(t.act(heavy).ok);
  assert.equal(t.observe(1208).resources.余火.value, oldEmbers + 8);
  assert.equal(t.observe(1608).resources.赫卡忒声骸触发次数.value, oldHecate + 1);
  assert.ok(t.act(basic).ok);
  assert.equal(t.observe(1208).resources.余火.value, oldEmbers + 16);
  assert.equal(t.observe(1608).resources.赫卡忒声骸触发次数.value, oldHecate + 2);
  assert.ok(t.act(echo).ok);
  assert.equal(t.observe(1208).resources.余火.value, oldEmbers + 24);
  assert.equal(t.observe(1608).resources.赫卡忒声骸触发次数.value, oldHecate + 3);
  assert.ok(t.swap(1208, 'intro').ok);
  assert.equal(t.observe(1608).resources.赫卡忒声骸触发次数.value, oldHecate + 3);
});

test('息界四层前同名施放不叠全队层数；裁竹第二层需不同名且前置窗口未到期', () => {
  const b = build({ active: false, equipment: { weapon: 裁竹(1), sonata: 息界同调之律(3), echo: 共鸣回响芬莱克(5) } });
  run(b, [intro, echo, ready('共鸣回响·芬莱克'), echo]);
  assert.equal(b.observe().equipment?.stacks.解竹, 1);
  assert.equal(b.observe().buffs.find(effect => effect.source === '息界同调之律·全队声骸')?.value, 0.04);
  run(b, [basic, basic, expire('解竹·前置'), heavy]);
  assert.equal(b.observe().equipment?.stacks.解竹, 1);
  assert.equal(b.observe().buffs.find(effect => effect.source === '息界同调之律·全队声骸')?.value, 0.08);
  run(b, [expire('息界同调之律·重击')]);
  const next = run(b, [basic])[0];
  near(modifier(hits(next)[0], '息界同调之律', 'heavyBonus'), 0.3);
  assert.equal(b.observe().equipment?.stacks.解竹, 1);
});

test('连续长按衔接、受击打断与一链免打断，六链登场到期追加但不触发声骸施放', () => {
  const full = { resources: { 挑灯问剑: 600 }, states: ['淋漓醉墨'] };
  const held = build(full);
  const chain = run(held, [heavy, heavy, heavy]);
  assert.deepEqual(
    chain.map(events => hits(events)[0].action),
    ['答剑·弦歌不辍', '答剑·割股之心', '答剑·忠烈死节'],
  );
  for (const sequence of [0, 1]) {
    const b = build({ sequence, ...full });
    run(b, [heavy, { type: 'damageTaken' }]);
    assert.equal(b.observe().inputs.heavyAttack, sequence ? '答剑·割股之心' : '答剑·弦歌不辍');
    assert.equal(gauge(b), 400);
  }
  const active = build({ sequence: 6, ...full });
  const end = run(active, [expire('淋漓醉墨')])[0];
  assert.equal(hits(end)[0].damageId, 1411900008);
  assert.ok(!end.some(e => e.type === 'cast' && e.echoCast));
  assert.ok(!active.observe().states.includes('金药玉馔'));
  assert.equal(gauge(active), 0);
});

test('变奏封顶溢出与三链技能直接进入强化态，无且从容冷却误触发', () => {
  const b = build({ active: false, resources: { 挑灯问剑: 500 } });
  const e = run(b, [intro])[0];
  assert.ok(e.some(event => event.type === 'resource' && event.resource === '挑灯问剑' && event.overflow === 300));
  assert.equal(gauge(b), 600);
  const special = build({ sequence: 3, resources: { 挑灯问剑: 200 } });
  run(special, [execute('荷蓑出林')]);
  assert.equal(gauge(special), 600);
  assert.ok(special.observe().states.includes('荷蓑出林·淋漓醉墨强化'));
  assert.ok(!special.observe().states.includes('且从容'));
  assert.ok(!special.observe().cooldowns.includes('且从容'));
});

test('强化普攻没有常态免伤反击窗口；高回路普通重击仍可反击并衔接第四段', () => {
  const b = build({ resources: { 挑灯问剑: 200 } });
  run(b, [basic]);
  assert.equal(b.run([{ type: 'damageTaken' }]).ok, false);
  run(b, [heavy, { type: 'damageTaken' }]);
  assert.equal(gauge(b), 400);
  run(b, [heavy, basic]);
  assert.equal(gauge(b), 500);
  assert.equal(b.run([{ type: 'damageTaken' }]).ok, false);
});

test('未解锁固有技能不发金药或且从容，真实声骸触发与非法初始状态', () => {
  const b = build({ active: false, passives: [], equipment: { echo: 共鸣回响芬莱克(5) } });
  run(b, [intro, echo, basic, basic]);
  assert.ok(!b.observe().states.includes('金药玉馔'));
  assert.ok(!b.observe().states.includes('且从容'));
  assert.ok(!b.observe().buffs.some(b => b.source === '金药玉馔'));
  assert.ok(hits(run(b, [heavy])[0]).every(h => modifier(h, '且从容', 'independentMultiplier') === undefined));
  assert.throws(() => build({ resources: { 挑灯问剑: 600 } }), /invalid_state/);
  assert.throws(() => build({ resources: { 挑灯问剑: 601 } }), /invalid_resource/);
  assert.throws(() => build({ states: ['新筠坠箨待用'] }), /invalid_state/);
});
