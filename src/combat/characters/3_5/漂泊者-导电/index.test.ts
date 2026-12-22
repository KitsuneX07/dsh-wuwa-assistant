import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { createBattle, createTeam, prepareTemplate, 镜影流电之瞬 } from '../../../index.ts';
import type { BattleEvent, Command, Input } from '../../../engine/model.ts';
import { electroRover, femaleElectroRover } from './index.ts';
import { rates, hitEnergy } from './data.ts';

const input = (input: Input): Command => ({ type: 'input', input });
const execute = (action: string): Command => ({ type: 'execute', action });
const tick = (state: string): Command => ({ type: 'periodicTick', state });
const basic = input('basicAttack');
const heavy = input('heavyAttack');
const skill = input('resonanceSkill');
const dodge = input('dodge');
const ult = input('liberation');
const success: Command = { type: 'dodgeSuccess' };
const damage: Command = { type: 'damageTaken' };
const shell = { character: 1309, sequence: 0, passives: ['解明', '归枢'] };
const hits = (events: BattleEvent[]) => events.filter(e => e.type === 'hit');
const casts = (events: BattleEvent[]) => events.filter(e => e.type === 'cast').map(e => e.action);
const value = (b: ReturnType<typeof createBattle>, resource: string) => b.observe().resources[resource].value;
function run(b: ReturnType<typeof createBattle>, ...steps: Command[]) {
  const r = b.run(steps);
  assert.ok(r.ok, JSON.stringify(r));
  return r.events.flat();
}
function reject(b: ReturnType<typeof createBattle>, command: Command) {
  const before = b.observe();
  assert.equal(b.run([command]).ok, false);
  assert.deepEqual(b.observe(), before);
}

test('格挡、松手、耐力耗尽、瞬身和受击派生都保留真实命中与连段', () => {
  const normal = createBattle(shell);
  reject(normal, execute('普攻·逆转一击·崩解'));
  assert.deepEqual(casts(run(normal, heavy, basic, basic)), ['格挡架势', '普攻·逆转一击', '普攻第二段']);
  assert.equal(value(normal, '电涌'), 10);
  reject(normal, damage);
  for (const stamina of [20, 40, 45, 50, 80]) {
    const b = createBattle({ ...shell, stamina });
    const events = run(b, heavy);
    if (stamina === 20) assert.equal(casts(events).at(-1), '普攻·逆转一击');
    else if (stamina === 40) assert.equal(casts(run(b, dodge)).at(-1), '普攻·逆转一击');
    else if (stamina === 45 || stamina === 50) assert.equal(casts(run(b, tick('格挡架势'))).at(-1), '普攻·逆转一击');
    else {
      run(b, tick('格挡架势'));
      assert.equal(b.observe().stamina, 30);
      assert.ok(b.observe().states.includes('格挡架势'));
      run(b, basic);
    }
    assert.equal(value(b, '电涌'), 5);
    assert.ok(!b.observe().states.includes('格挡架势'));
    assert.equal(casts(run(b, basic))[0], '普攻第二段');
  }
  const b = createBattle(shell);
  run(b, heavy);
  reject(b, success);
  run(b, damage, heavy);
  reject(b, execute('普攻·逆转一击·崩解'));
  const e = run(b, damage, basic, basic, basic, basic);
  assert.deepEqual(casts(e), [
    '普攻·逆转一击·崩解',
    '空中攻击·湮灭第一段',
    '空中攻击·湮灭第二段',
    '空中攻击·湮灭第三段',
    '普攻·克敌',
  ]);
  assert.equal(hits(e).filter(h => h.element === 'havoc').length, 5);
  const d = createBattle({ ...shell, stamina: 100 });
  assert.deepEqual(casts(run(d, heavy, dodge, success, basic, basic)), [
    '格挡架势',
    '闪避·瞬身',
    '闪避反击',
    '普攻第三段',
  ]);
  const air = createBattle({ ...shell, stamina: 100 });
  assert.deepEqual(casts(run(air, input('jump'), dodge, success, basic)), ['起跳', '闪避', '空中闪避反击']);
  assert.equal(air.observe().stamina, 70);
});

test('超负荷清空、长短分支、逐击电磁、临界地面链及离战暂停', () => {
  const b = createBattle(shell);
  reject(b, execute('超负荷·长按'));
  reject(b, execute('千声翻涌·气动'));
  run(b, input('swapOut'), input('intro'), skill, basic, heavy, heavy, basic, basic, basic);
  assert.equal(value(b, '电涌'), 120);
  const e = run(b, skill);
  assert.equal(hits(e).length, 9);
  assert.equal(value(b, '电涌'), 0);
  assert.equal(value(b, '霆怒'), 0);
  assert.equal(b.observe().targetStacks?.电磁效应.stacks, 10);
  assert.ok(b.observe().buffs.some(x => x.source === '超负荷' && x.value === 0.1));
  assert.equal(casts(run(b, basic))[0], '普攻第四段');
  const long = createBattle({ ...shell, resources: { 电涌: 120 } });
  run(long, execute('超负荷·长按'));
  assert.equal(value(long, '霆怒'), 100);
  assert.ok(long.observe().buffs.some(x => x.source === '归枢'));
  assert.ok(!long.observe().buffs.some(x => x.source === '超负荷'));
  run(long, tick('临界共鸣'), { type: 'combatState', inCombat: false });
  assert.equal(value(long, '霆怒'), 90);
  reject(long, tick('临界共鸣'));
  run(long, { type: 'combatState', inCombat: true });
  const chain = run(long, ...Array<Command>(7).fill(skill));
  assert.deepEqual(casts(chain), [
    '千声翻涌·衍射第一段',
    '千声翻涌·衍射第二段',
    '千声翻涌·衍射第三段',
    '千声翻涌·湮灭第一段',
    '千声翻涌·湮灭第二段',
    '千声翻涌·湮灭第三段',
    '千声翻涌·剑止万律',
  ]);
  const primary = hits(chain).filter(h => h.action !== '雷陨');
  assert.equal(hits(chain).filter(h => h.action === '雷陨' && h.element === 'electro').length, primary.length);
  assert.deepEqual([...new Set(primary.map(h => h.element))], ['spectro', 'havoc', 'aero']);
  run(long, ...Array<Command>(10).fill(tick('临界共鸣')));
  assert.equal(value(long, '霆怒'), 0);
  assert.ok(!long.observe().states.includes('临界共鸣'));
  reject(long, execute('千声翻涌·气动'));
});

test('临界空中链、短长下落、治疗和普攻跨链，延奏清除霆怒', () => {
  const open = { ...shell, resources: { 电涌: 120 } };
  const b = createBattle(open);
  run(b, execute('超负荷·长按'), execute('千声翻涌·气动'));
  const e = run(b, ...Array<Command>(7).fill(skill));
  assert.deepEqual(casts(e), [
    '千声翻涌·湮灭空中攻击第一段',
    '千声翻涌·湮灭空中攻击第二段',
    '千声翻涌·湮灭空中攻击第三段',
    '千声翻涌·气动空中攻击第一段',
    '千声翻涌·气动空中攻击第二段',
    '千声翻涌·气动下落攻击',
    '千声翻涌·剑止万律',
  ]);
  assert.equal(e.filter(x => x.type === 'healing' && x.target === 'team').length, 2);
  const team = createTeam(
    [{ character: 1309, resources: { 电涌: 120 } }, { character: 1304 }, { character: 1503 }].map(member => ({
      ...member,
      hp: { current: 1000, max: 10000 },
    })),
  );
  for (const command of [execute('超负荷·长按'), execute('千声翻涌·气动'), ...Array<Command>(5).fill(skill)])
    assert.ok(team.act(command).ok);
  for (const id of [1309, 1304, 1503]) assert.ok((team.observe(id).hp?.current ?? 0) > 1000);
  const shortcut = createBattle(open);
  run(shortcut, execute('超负荷·长按'), basic);
  assert.equal(casts(run(shortcut, skill))[0], '千声翻涌·湮灭第二段');
  run(shortcut, execute('千声翻涌·气动'), execute('千声翻涌·气动下落攻击'));
  assert.equal(casts(run(shortcut, skill))[0], '千声翻涌·剑止万律');
  run(shortcut, execute('殷殷其雷'));
  assert.equal(value(shortcut, '霆怒'), 0);
  assert.ok(!shortcut.observe().states.includes('临界共鸣'));
  assert.ok(!shortcut.observe().buffs.some(x => x.source === '归枢'));
});

test('剑止万律的聚气切人保留已完成的五击，聚气结束后剑气可在后台命中', () => {
  const initial = { ...shell, resources: { 霆怒: 60 }, states: ['临界共鸣', '千声翻涌·剑止万律待用'] };
  const charge = '千声翻涌·剑止万律·聚气';
  const charging = `${charge}持续`;
  const blade = '千声翻涌·剑止万律·剑气';
  const pending = `${blade}待命中`;
  const b = createBattle(initial);
  const whole = createBattle(initial);
  const splitHits = hits(run(b, execute(charge), skill));
  assert.deepEqual(
    splitHits.map(h => h.damageId),
    hits(run(whole, skill)).map(h => h.damageId),
  );
  assert.equal(value(b, '霆怒'), value(whole, '霆怒'));
  const team = () => createTeam([initial, { character: 1304 }, { character: 1503 }]);
  const early = team();
  assert.ok(early.act(execute(charge)).ok);
  assert.ok(early.swap(1304, 'normal').ok);
  assert.ok(early.expire(1309, charging).ok);
  assert.equal(early.tick(1309, pending).ok, false);
  const late = team();
  assert.ok(late.act(execute(charge)).ok);
  assert.ok(late.expire(1309, charging).ok);
  assert.ok(late.swap(1304, 'normal').ok);
  const tail = late.tick(1309, pending);
  assert.ok(tail.ok);
  assert.deepEqual(
    hits(tail.events).map(h => [h.source, h.damageId, h.element]),
    [
      [1309, 13091260020, 'aero'],
      [1309, 13091110500, 'electro'],
    ],
  );
  assert.equal(late.tick(1309, pending).ok, false);
});

test('共鸣链2/3/4/5/6只修正指定技能，电磁爆发独立记录', () => {
  const zero = createBattle({ ...shell, passives: [], resources: { 电涌: 120 } });
  const base = run(zero, execute('超负荷·长按'), skill, ult);
  assert.ok(!zero.observe().targetStacks);
  const six = createBattle({ ...shell, sequence: 6, resources: { 电涌: 120 } });
  const enhanced = run(six, execute('超负荷·长按'), skill, ult);
  assert.deepEqual(
    hits(enhanced).map(h => h.damageId),
    hits(base).map(h => {
      assert.ok(h.damageId);
      return h.damageId + 1;
    }),
  );
  assert.ok(
    hits(enhanced)
      .filter(h => h.action === '雷陨' || h.action === '最终战略')
      .every(h => h.modifiers.some(m => m.source === '变转之理' && m.value === 0.2)),
  );
  assert.equal(six.observe().targetStacks?.电磁效应.stacks, 10);
  assert.equal(six.observe().targetStacks?.电磁爆发.stacks, 5);
  assert.ok(run(six, tick('电磁效应')).some(e => e.type === 'electroFlareDamage' && e.rageStacks === 5));
});

test('真实队友今汐按实际属性累积韶光，卡提希娅自身变奏附加风蚀消费电髓', () => {
  const t = createTeam([{ ...shell, resources: { 电涌: 120 } }, { character: 1304 }, { character: 1409 }]);
  const act = (c: Command) => {
    const r = t.act(c);
    assert.ok(r.ok);
    return r.events;
  };
  act(execute('超负荷·长按'));
  assert.equal(t.observe(1304).resources.韶光.value, 1);
  for (let i = 0; i < 7; i++) act(skill);
  assert.equal(t.observe(1304).resources.韶光.value, 4);
  const intro = t.swap(1409, 'intro');
  assert.ok(intro.ok);
  assert.deepEqual(
    t.observe(1409).received.map(x => [x.source, x.seconds]),
    [['殷殷其雷', 14]],
  );
  assert.ok(
    !hits(intro.events)
      .filter(h => h.source === 1409)
      .some(h => h.modifiers.some(m => m.source === '殷殷其雷')),
  );
  assert.ok(hits(act(basic)).some(h => h.modifiers.some(m => m.source === '殷殷其雷' && m.value === 0.25)));
  assert.ok(t.swap(1304, 'normal').ok);
  assert.ok(t.swap(1409, 'normal').ok);
  assert.deepEqual(t.observe(1409).received, []);
  const pending = createTeam([shell, { character: 1304 }, { character: 1409 }]);
  assert.ok(pending.swap(1304, 'intro').ok);
  assert.deepEqual(
    pending.observe(1304).received.map(x => [x.source, x.seconds]),
    [['电髓', 20]],
  );
  assert.ok(pending.swap(1409, 'normal').ok);
  assert.equal(pending.observe(1304).received.length, 0);
  const background = createTeam([{ character: 1407 }, shell, { character: 1304 }]);
  assert.ok(background.act(ult).ok);
  assert.ok(background.swap(1309, 'normal').ok);
  assert.ok(background.swap(1304, 'intro').ok);
  assert.ok(background.tick(1407, '交响诗·主音').ok);
  assert.deepEqual(
    background.observe(1304).received.map(x => [x.source, x.seconds]),
    [['电髓', 20]],
  );
  assert.ok(background.expire(1304, '电髓').ok);
  assert.deepEqual(background.observe(1304).received, []);
});

test('镜影流电之瞬在附加电磁后生效，延奏转移与自身增益独立到期', () => {
  assert.equal(镜影流电之瞬(4), undefined);
  const build = prepareTemplate(1309);
  assert.ok(build);
  const team = createTeam([
    { ...shell, equipment: build.equipment, resources: { 电涌: 120 } },
    { character: 1304 },
    { character: 1409 },
  ]);
  const gift = () => team.observe(1304).received.find(m => m.source === '镜影流电之瞬·延奏');
  assert.ok(team.swap(1304, 'intro').ok);
  assert.equal(gift(), undefined);
  assert.ok(team.swap(1309, 'normal').ok);
  const cast = team.act(skill);
  assert.ok(cast.ok);
  assert.ok(hits(cast.events).every(h => !h.modifiers.some(m => m.source === '镜影流电之瞬')));
  const next = team.act(basic);
  assert.ok(next.ok);
  assert.ok(
    hits(next.events).some(h =>
      h.modifiers.some(m => m.source === '镜影流电之瞬' && m.stat === 'electroBonus' && m.value === 0.1),
    ),
  );
  assert.ok(team.swap(1304, 'intro').ok);
  assert.deepEqual(gift(), { source: '镜影流电之瞬·延奏', stat: 'electroBonus', value: 0.25, seconds: 15 });
  assert.ok(team.expire(1309, '镜影流电之瞬').ok);
  assert.ok(gift());
  assert.ok(team.expire(1304, '镜影流电之瞬·延奏').ok);
  assert.ok(team.swap(1309, 'normal').ok);
  assert.ok(team.swap(1304, 'intro').ok);
  assert.equal(gift(), undefined);
});

test('两ID公开工具模板、词条、跨属性增伤抗性、比较、拒绝和耐力收招', async () => {
  for (const model of [electroRover, femaleElectroRover]) {
    for (const action of model.actions)
      if (action.damageType)
        for (const id of action.hits) {
          assert.ok(id in hitEnergy);
          assert.ok(id in rates[action.node]);
        }
    const tool = combatTool(toolText('zh'));
    const start = await tool.execute({ character: model.id });
    assert.equal(start.build?.source, 'template');
    assert.deepEqual(start.build?.panel.sets, { 37: 5 });
    assert.equal(start.build?.panel.stats.导电伤害加成, 70);
    assert.deepEqual(start.build?.panel.leadBonuses, [{ stat: '导电伤害加成', value: 10 }]);
    const slots = (slot: number) =>
      start.build?.panel.contributions.filter(c => c.source === `echo:${slot}`).map(c => [c.stat, c.value]);
    assert.deepEqual(slots(1), [
      ['暴击伤害', 44],
      ['攻击', 150],
      ['暴击', 8.1],
      ['暴击伤害', 16.2],
    ]);
    for (const slot of [2, 3])
      assert.deepEqual(slots(slot), [
        ['导电伤害加成', 30],
        ['攻击', 100],
        ['暴击', 8.1],
        ['暴击伤害', 16.2],
        ['共鸣技能伤害加成', 8.6],
      ]);
    for (const slot of [4, 5])
      assert.deepEqual(slots(slot), [
        ['攻击', 18],
        ['生命', 2280],
        ['暴击', 8.1],
        ['暴击伤害', 16.2],
        ['攻击', 8.6],
      ]);
    const replay = await tool.execute({
      character: model.id,
      resources: { 电涌: 120 },
      steps: [execute('超负荷·长按'), ...Array<Command>(7).fill(skill)],
    });
    assert.ok(replay.ok);
    assert.deepEqual(replay.damage?.unresolved, []);
    assert.equal(replay.damage?.hits.length, 63);
    assert.ok(Math.abs((replay.damage?.totalExpected ?? 0) - 163774.117957971) < 1e-6);
    const short = await tool.execute({ character: model.id, resources: { 电涌: 120 }, steps: [skill] });
    assert.ok(short.ok);
    assert.equal(short.state.targetStacks?.电磁效应.stacks, 10);
    assert.ok(short.state.buffs.some(b => b.source === '超负荷' && b.scope === 'team' && b.value === 0.1));
    assert.ok(Math.abs((short.damage?.totalExpected ?? 0) - 60796.4237303641) < 1e-6);
    assert.ok(replay.damage?.hits.some(h => h.event.type === 'hit' && h.event.element === 'spectro'));
    const resist = await tool.execute({
      character: model.id,
      enemy: { electroResistance: 0.1, spectroResistance: 0.3, havocResistance: 0.4, aeroResistance: 0.5 },
      resources: { 电涌: 120 },
      steps: [execute('超负荷·长按'), ...Array<Command>(7).fill(skill)],
    });
    for (const h of resist.damage?.hits ?? [])
      assert.equal(
        h.input.resistance,
        { spectro: 0.3, havoc: 0.4, aero: 0.5, electro: 0.1, fusion: undefined, glacio: undefined }[
          h.event.element ?? 'electro'
        ],
      );
    const compare = await tool.execute({
      character: model.id,
      resources: { 电涌: 120 },
      compareEcho: { slot: 2, mainStat: '衍射伤害加成' },
      steps: [execute('超负荷·长按'), skill],
    });
    assert.ok(compare.ok);
    assert.ok(compare.comparison);
    const spectral = compare.comparison.steps.flatMap(step => step.hits).find(h => h.damageId === 13091250010);
    const lightning = compare.comparison.steps.flatMap(step => step.hits).find(h => h.damageId === 13091110500);
    assert.ok(spectral && (spectral.expected.delta ?? 0) > 0);
    assert.ok(lightning && (lightning.expected.delta ?? 0) < 0);
    const partial = await tool.execute({
      character: model.id,
      enemy: { electroResistance: 0.1 },
      resources: { 电涌: 120 },
      steps: [execute('超负荷·长按'), skill],
    });
    assert.equal(partial.damage?.unresolved.length, 1);
    assert.equal(partial.damage?.totalExpected, null);
    const fail = await tool.execute({ character: model.id, steps: [execute('超负荷·长按')] });
    assert.equal(fail.ok, false);
    const guard = await tool.execute({ character: model.id, stamina: 45, steps: [heavy, tick('格挡架势'), basic] });
    assert.ok(guard.ok);
    assert.ok(guard.damage?.hits.some(h => h.event.action === '普攻·逆转一击'));
    assert.ok(guard.damage?.hits.some(h => h.event.action === '普攻第二段'));
    assert.ok(start.catalog?.some(x => x.resource === '电涌'));
    assert.ok(guard.estimates.length);
    assert.ok(prepareTemplate(model.id));
  }
});
