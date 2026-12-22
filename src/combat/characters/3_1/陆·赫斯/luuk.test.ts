import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, prepareTemplate, 白昼之脊, 流金溯真之式 } from '../../../index.ts';
import { templateCharacter } from '../../../builds/templates.ts';
import type { BattleEvent, Command, Input } from '../../../engine/model.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';

const input = (input: Input): Command => ({ type: 'input', input });
const execute = (action: string): Command => ({ type: 'execute', action });
const tick = (state: string): Command => ({ type: 'periodicTick', state });
const expire = (state: string): Command => ({ type: 'stateExpired', state });
const ready = (group: string): Command => ({ type: 'cooldownReady', group });
const basic = input('basicAttack');
const skill = input('resonanceSkill');
const jump = input('jump');
const dodge = input('dodge');
const heavy = input('heavyAttack');
const intro = input('intro');
const ult = input('liberation');
const swapOut = input('swapOut');
const swapIn = input('swapIn');
const land = input('land');
const defeat = { type: 'defeat' } as const;
const tune = { type: 'tuneBreak' } as const;
const full = { type: 'tuneProgress', amount: 100 } as const;
const passives = ['雪下的脉搏', '无因的医谕'];
const shell = { character: 1510, sequence: 0, passives };
const hits = (events: BattleEvent[]) => events.filter(e => e.type === 'hit');
const ids = (events: BattleEvent[]) => hits(events).map(e => e.damageId);
const cycle = [jump, jump, skill, basic, basic, jump, jump, skill, basic, basic, jump, jump, skill];

test('地面三段飞刃逐击、其他伤害技能或切出取消，地面第四段和闪反派生', () => {
  const b = createBattle(shell);
  const opening = b.run([basic, basic, execute('普攻第3段·飞刃待命'), tick('飞刃'), tick('飞刃')]);
  assert.ok(opening.ok);
  assert.deepEqual(ids(opening.events.flat()), [151000101, 151000102, 151000201, 151000202, 151000301, 151000301]);
  assert.equal(b.observe().resources.飞刃剩余命中.value, 28);
  assert.ok(b.run([dodge, tick('飞刃')]).ok);
  assert.equal(b.observe().resources.飞刃剩余命中.value, 27);
  const last = b.run([basic]);
  assert.ok(last.ok);
  assert.deepEqual(ids(last.events[0]), [151000401]);
  assert.equal(b.observe().inputs.resonanceSkill, '斩杀日冕·环');
  assert.equal(b.observe().resources.飞刃剩余命中.value, 0);
  assert.equal(b.run([tick('飞刃')]).ok, false);
  const c = createBattle(shell);
  assert.equal(hits(c.run([basic, basic, basic]).events[2]).length, 30);
  const d = createBattle(shell);
  assert.ok(d.run([basic, basic, execute('普攻第3段·飞刃待命'), tick('飞刃'), swapOut, swapIn]).ok);
  assert.equal(d.run([tick('飞刃')]).ok, false);
  assert.ok(d.run([{ type: 'dodgeSuccess' }, basic]).ok);
  assert.equal(d.observe().inputs.basicAttack, '普攻第3段');
});

test('跳跃和普攻空中分支共用连段，空中闪反接续，第三段未命中仍激活日冕', () => {
  const a = createBattle(shell);
  assert.ok(a.run([jump, basic, basic]).ok);
  assert.equal(a.observe().inputs.basicAttack, '空中攻击第3段·镰刀·剖解');
  const snapshot = a.observe();
  assert.equal(a.run([expire('陆·赫斯空中攻击第3段待用')]).ok, false);
  assert.deepEqual(a.observe(), snapshot);
  assert.ok(!a.observe().debuffs.includes('集谐·偏移'));
  const third = a.run([jump]);
  assert.ok(third.ok);
  assert.deepEqual(ids(third.events[0]), [151011201, 151011202]);
  assert.ok(a.observe().debuffs.includes('集谐·偏移'));
  assert.equal(a.observe().inputs.resonanceSkill, '斩杀日冕·环');
  const b = createBattle(shell);
  assert.ok(b.run([jump, basic, jump, execute('空中攻击第3段·镰刀·剖解·命中前取消')]).ok);
  assert.equal(b.observe().inputs.resonanceSkill, '斩杀日冕·环');
  assert.ok(b.run([skill, dodge, tick('日髓碎刃')]).ok);
  assert.equal(b.observe().inputs.basicAttack, '普攻·流金贯行');
  assert.ok(b.run([{ type: 'dodgeSuccess' }, basic]).ok);
  assert.equal(b.observe().inputs.basicAttack, '空中攻击第1段');
  assert.equal(b.run([execute('普攻·流金贯行')]).ok, false);
});

test('日冕三形态，黄金消耗、判决双击和耐力回满，解放普攻归类及全链倍率', () => {
  for (const sequence of [0, 1, 2, 3, 4, 5, 6]) {
    const b = createBattle({
      ...shell,
      sequence,
      active: false,
      resources: { 日髓能流: 200 },
      stamina: 10,
      staminaMax: 100,
    });
    const r = b.run([intro, ...cycle, basic, ult]);
    assert.ok(r.ok);
    const all = r.events.flat();
    assert.deepEqual(
      all
        .filter(e => e.type === 'cast')
        .filter(e => e.action.startsWith('斩杀日冕'))
        .map(e => e.action),
      ['斩杀日冕·环', '斩杀日冕·破', '斩杀日冕·曜'],
    );
    const final = hits(all).filter(e => e.action === '空中攻击·判决大地裂响' || e.action === '日髓阵列');
    assert.deepEqual(
      final.map(e => e.damageId),
      sequence >= 3 ? [1510304621, 1510304611] : [1510304620, 1510304610],
    );
    assert.equal(b.observe().resources.终局之释义.value, 0);
    assert.equal(b.observe().stamina, 100);
    const liberation = hits(r.events.at(-1) ?? []);
    assert.equal(liberation.length, 6);
    assert.equal(liberation[0].damageId, sequence >= 2 ? 1510801041 : 1510801040);
    assert.ok(liberation.every(h => h.damageType === 'basic'));
    const mod = liberation[0].modifiers.find(m => m.source === '冰原之上，铺开无垠曦光');
    if (sequence === 6) assert.ok(Math.abs((mod?.value ?? 0) - 1.2) < 1e-12);
    else assert.equal(mod, undefined);
    assert.equal(b.run([ult]).ok, false);
  }
  const b = createBattle({ ...shell, resources: { 日髓能流: 300 }, states: ['黄金的裁量', '斩杀日冕待用'] });
  const initial = b.observe();
  assert.equal(b.run([execute('斩杀日冕·曜')]).ok, false);
  assert.deepEqual(b.observe(), initial);
});

test('日髓阵列到期与解放/切出边界，碎刃固定伤害和取消', () => {
  const state = {
    ...shell,
    states: ['空中', '斩杀日冕待用', '斩杀日冕·曜顺序', '黄金的裁量'],
    resources: { 日髓能流: 100 },
  };
  const b = createBattle(state);
  assert.ok(b.run([skill, swapOut]).ok);
  assert.ok(b.observe().states.includes('日髓阵列'));
  assert.equal(b.observe().resources.终局之释义.value, 0);
  const off = b.run([expire('日髓阵列')]);
  assert.ok(off.ok);
  assert.deepEqual(ids(off.events[0]), [1510304610]);
  assert.equal(b.run([expire('日髓阵列')]).ok, false);
  const c = createBattle(state);
  assert.ok(c.run([skill, ult]).ok);
  assert.equal(c.run([execute('空中攻击·判决大地裂响')]).ok, false);
  assert.ok(c.run([expire('日髓阵列')]).ok);
  const d = createBattle({ ...shell, states: ['空中'] });
  assert.ok(d.run([dodge]).ok);
  const hit = d.run([tick('日髓碎刃')]);
  assert.ok(hit.ok);
  const shard = hits(hit.events[0])[0];
  assert.ok('fixedDamage' in shard && shard.fixedDamage === 10 && shard.damageType === 'basic');
  assert.deepEqual(shard.modifiers, []);
  assert.ok(d.run([basic]).ok);
  assert.equal(d.run([tick('日髓碎刃')]).ok, false);
});

test('流金回潮次数与冷却恢复独立于强化技能，五链三充能和6秒冷却', () => {
  for (const sequence of [0, 5]) {
    const b = createBattle({ ...shell, sequence });
    const charges = sequence === 5 ? 3 : 2;
    const r = b.run(Array<Command>(charges).fill(skill));
    assert.ok(r.ok);
    assert.equal(b.observe().resources.流金回潮次数.value, 0);
    const cd = r.events[0].filter(e => e.type === 'cooldown').find(e => e.group === '流金回潮');
    assert.equal(cd?.seconds, sequence === 5 ? 6 : 8);
    assert.equal(ids(r.events[0])[0], sequence === 5 ? 1510601011 : 1510601010);
    assert.equal(b.run([skill]).ok, false);
    assert.ok(b.run([basic, jump, jump, skill]).ok);
    assert.equal(b.observe().resources.流金回潮次数.value, 0);
    const recharge = b.run([ready('流金回潮')]);
    assert.ok(recharge.ok);
    assert.equal(b.observe().resources.流金回潮次数.value, 1);
    assert.equal(
      recharge.events[0].filter(e => e.type === 'cooldown').find(e => e.active)?.seconds,
      sequence === 5 ? 6 : 8,
    );
  }
});

test('黄金诊律交接冷却、正常切入、续写白昼后台保存及处决转移', () => {
  const indirect = createBattle({ ...shell, targetStates: ['集谐·干涉'] });
  assert.ok(indirect.run([{ type: 'defeat', cause: 'erosion' }]).ok);
  assert.equal(indirect.observe().resources.续写白昼.value, 0);
  const team = createTeam([{ character: 1102 }, { ...shell, sequence: 6 }, { character: 1503 }]);
  assert.ok(team.swap(1510, 'intro').ok);
  assert.equal(team.observe(1510).resources.日髓能流.value, 300);
  assert.ok(team.observe(1510).cooldowns.includes('黄金诊律'));
  assert.ok(team.act(full).ok && team.act(tune).ok);
  assert.ok(team.swap(1102, 'normal').ok);
  assert.ok(team.act(defeat).ok);
  assert.equal(team.observe(1510).resources.续写白昼.value, 1);
  assert.ok(team.act({ type: 'targetState', state: '集谐·偏移', active: true }).ok);
  assert.ok(team.act(full).ok);
  const result = team.act(tune);
  assert.ok(result.ok);
  assert.equal(team.observe(1510).resources.续写白昼.value, 0);
  assert.equal(team.observe(1102).tuning?.strainStacks, 2);
  assert.ok(team.observe(1510).buffs.some(b => b.source === '无因的医谕'));
  assert.ok(team.observe(1510).buffs.some(b => b.source === '冻土之下，亦有新生'));
  assert.ok(team.trace.flatMap(t => t.events).some(e => e.type === 'strainTransfer' && e.source === 1510));
  assert.ok(team.swap(1510, 'normal').ok);
  const h = team.act(basic);
  assert.ok(h.ok);
  assert.equal(hits(h.events)[0].modifiers.find(m => m.source === '集谐·干涉')?.value, 1.048);
  const noPassive = createBattle({ character: 1510, sequence: 0, passives: [], targetStates: ['集谐·干涉'] });
  assert.ok(noPassive.run([defeat]).ok);
  assert.equal(noPassive.observe().resources.续写白昼.value, 0);
});

test('悬空的显式秒耗、耗尽、落地、切出、受击浮空三次刷新与不限普通空中闪避', () => {
  const b = createBattle({ ...shell, states: ['空中'], stamina: 30 });
  assert.ok(b.run([dodge, tick('光雨裁下·悬空')]).ok);
  assert.equal(b.observe().stamina, 25);
  const before = b.observe();
  assert.equal(b.run([heavy]).ok, false);
  assert.deepEqual(b.observe(), before);
  assert.ok(b.run([expire('光雨裁下·悬空')]).ok);
  assert.equal(b.run([tick('光雨裁下·悬空')]).ok, false);
  const exhausted = createBattle({ ...shell, states: ['空中'], stamina: 7 });
  assert.ok(exhausted.run([dodge, tick('光雨裁下·悬空'), tick('光雨裁下·悬空')]).ok);
  assert.equal(exhausted.observe().stamina, 0);
  assert.equal(exhausted.run([tick('光雨裁下·悬空')]).ok, false);
  assert.ok(exhausted.run([tick('日髓碎刃')]).ok);
  const noBudget = createBattle({ ...shell, states: ['空中'] });
  assert.ok(noBudget.run([dodge]).ok);
  assert.equal(noBudget.run([tick('光雨裁下·悬空')]).ok, false);
  const c = createBattle(shell);
  assert.ok(c.run([{ type: 'damageTaken', reaction: 'knockup' }, dodge, dodge, dodge]).ok);
  assert.equal(c.observe().resources.光雨裁下受击剩余次数.value, 0);
  assert.equal(c.run([dodge]).ok, false);
  assert.ok(c.run([land]).ok);
  assert.equal(c.observe().resources.光雨裁下受击剩余次数.value, 0);
  assert.ok(c.run([jump, dodge, dodge, dodge, dodge]).ok);
  assert.equal(c.run([expire('光雨裁下·次数刷新')]).ok, false);
  assert.ok(c.run([land, expire('光雨裁下·次数刷新')]).ok);
  assert.equal(c.observe().resources.光雨裁下受击剩余次数.value, 3);
  const d = createBattle({ ...shell, stamina: 30 });
  assert.ok(d.run([{ type: 'damageTaken', reaction: 'knockup' }, dodge, swapOut]).ok);
  assert.equal(d.run([tick('光雨裁下·悬空')]).ok, false);
  assert.ok(d.run([expire('光雨裁下·次数刷新')]).ok);
  assert.equal(d.observe().resources.光雨裁下受击剩余次数.value, 3);
});

test('公开模板、装备触发/未触发、伤害与资源估测、非法输入零副作用', async () => {
  const tool = combatTool(toolText('zh'));
  const initial = await tool.execute({ character: 1510 });
  assert.equal(initial.build?.source, 'template');
  const b = prepareTemplate(1510);
  assert.ok(b);
  assert.deepEqual(b.panel.sets, { 26: 5 });
  assert.deepEqual(b.panel.excluded, []);
  assert.deepEqual(b.panel.leadBonuses, [
    { stat: '衍射伤害加成', value: 12 },
    { stat: '普攻伤害加成', value: 12 },
  ]);
  const paired = await tool.execute({ character: 1510, steps: [execute('双极·星升辉铳'), execute('双极·星升辉铳')] });
  assert.ok(paired.ok);
  assert.equal(paired.damage?.hits.length, 3);
  assert.equal(b.panel.stats.攻击, 2208);
  assert.equal(b.panel.stats.暴击, 77.8);
  assert.equal(b.panel.stats.暴击伤害, 275);
  assert.equal(b.panel.stats.衍射伤害加成, 70);
  assert.equal(b.panel.stats.普攻伤害加成, 17.2);
  assert.deepEqual(
    templateCharacter(1510)?.echoes.items.map(e => e.cost),
    [3, 4, 3, 1, 1],
  );
  const contributions = (slot: number) =>
    b.panel.contributions.filter(c => c.source === `echo:${slot}`).map(c => [c.stat, c.value, c.unit]);
  assert.deepEqual(contributions(2), [
    ['暴击伤害', 44, 'percent'],
    ['攻击', 150, 'flat'],
    ['暴击', 8.1, 'percent'],
    ['暴击伤害', 16.2, 'percent'],
  ]);
  for (const slot of [1, 3])
    assert.deepEqual(contributions(slot), [
      ['衍射伤害加成', 30, 'percent'],
      ['攻击', 100, 'flat'],
      ['暴击', 8.1, 'percent'],
      ['暴击伤害', 16.2, 'percent'],
      ['普攻伤害加成', 8.6, 'percent'],
    ]);
  for (const slot of [4, 5])
    assert.deepEqual(contributions(slot), [
      ['攻击', 18, 'percent'],
      ['生命', 2280, 'flat'],
      ['暴击', 8.1, 'percent'],
      ['暴击伤害', 16.2, 'percent'],
      ['攻击', 8.6, 'percent'],
    ]);
  assert.deepEqual(
    b.panel.contributions.filter(c => c.source === 'weapon_passive'),
    [{ source: 'weapon_passive', stat: '攻击', value: 12, unit: 'percent' }],
  );
  const r = await tool.execute({
    character: 1510,
    active: false,
    resources: { 日髓能流: 200 },
    steps: [intro, ...cycle, basic, ult, basic],
  });
  assert.ok(r.ok, JSON.stringify(r.failure));
  assert.ok(Math.abs((r.damage?.totalExpected ?? 0) - 518442.2994516782) < 1e-6);
  assert.equal(r.damage?.hits.length, 38);
  const d = createBattle({ character: 1510 });
  const start = d.run([ult, basic]);
  assert.ok(start.ok);
  assert.ok(
    hits(start.events[0]).every(h => !h.modifiers.some(m => m.source === '流金溯真之式' && m.stat === 'basicBonus')),
  );
  const e = createBattle({ character: 1510, active: false, resources: { 日髓能流: 200 } });
  const capped = e.run([intro, ...cycle, basic, ult, basic]);
  assert.ok(capped.ok);
  assert.ok(
    hits(capped.events.at(-2) ?? []).every(h =>
      h.modifiers.some(m => m.source === '流金溯真之式' && m.stat === 'basicBonus' && m.value === 0.4),
    ),
  );
  assert.ok(
    hits(capped.events.at(-1) ?? []).every(
      h => !h.modifiers.some(m => m.source === '流金溯真之式' && m.stat === 'basicBonus'),
    ),
  );
  const f = createBattle({ character: 1510 });
  const shifted = f.run([skill, basic]);
  assert.ok(shifted.ok);
  assert.ok(
    hits(shifted.events[1])[0].modifiers.some(
      m => m.source === '白昼之脊' && m.stat === 'defenseIgnore' && m.value === 0.1,
    ),
  );
  assert.ok(initial.catalog?.some(x => x.action === '流金回潮'));
  const est = await tool.execute({ character: 1510, steps: [skill] });
  assert.ok(est.ok && est.estimates.some(x => x.action === '流金回潮'));
  const transfer = await tool.execute({
    character: 1510,
    targetStates: ['集谐·干涉'],
    steps: [defeat, skill, full, tune, basic],
  });
  assert.ok(transfer.ok);
  assert.equal(transfer.state.tuning?.strainStacks, 2);
  assert.equal(transfer.state.resources.续写白昼.value, 0);
  const invalidMode = await tool.execute({ character: 1510, steps: [execute('切换共鸣模态·震谐')] });
  assert.equal(invalidMode.ok, false);
  const refused = await tool.execute({ character: 1510, steps: [execute('斩杀日冕·环')] });
  assert.equal(refused.ok, false);
  assert.equal(refused.state.resources.日髓能流.value, 0);
  const compare = await tool.execute({
    character: 1510,
    steps: [skill, basic, ult],
    compareEcho: { slot: 3, sonataId: 27 },
  });
  assert.ok(compare.ok && compare.comparison);
  assert.equal(流金溯真之式(4), undefined);
  for (let rank = 1; rank <= 5; rank++)
    assert.equal(白昼之脊(rank).effects[0].value, [0.2, 0.25, 0.3, 0.35, 0.4][rank - 1]);
});

test('剖解末击可在处决后落击，贯行取消后重置连段，解放后升空', () => {
  const b = createBattle({ ...shell, targetStates: ['集谐·偏移'] });
  const r = b.run([jump, basic, basic, execute('空中攻击第3段·镰刀·剖解·末击待命')]);
  assert.ok(r.ok);
  assert.deepEqual(ids(r.events.at(-1) ?? []), [151010301, 151010302]);
  assert.ok(b.run([full, tune]).ok);
  const last = b.run([tick('空中攻击第3段·镰刀·剖解·末击待命')]);
  assert.ok(last.ok);
  assert.deepEqual(ids(last.events[0]), [151010331]);
  assert.equal(b.run([tick('空中攻击第3段·镰刀·剖解·末击待命')]).ok, false);
  const continued = b.run([skill, execute('普攻·流金贯行·命中前取消')]);
  assert.ok(continued.ok);
  assert.equal(hits(continued.events[1]).length, 0);
  assert.equal(b.observe().inputs.basicAttack, '空中攻击第1段');
  const fresh = createBattle(shell);
  assert.ok(fresh.run([ult]).ok);
  assert.equal(fresh.observe().inputs.basicAttack, '空中攻击第1段');
});

test('固有技能与高链增伤条件、装备满层与到期重叠', () => {
  for (const sequence of [0, 2, 6]) {
    const b = createBattle({ ...shell, sequence, tuneBoost: 70, targetStates: ['集谐·干涉'] });
    const r = b.run([basic]);
    assert.ok(r.ok);
    assert.equal(hits(r.events[0])[0].modifiers.find(m => m.source === '无因的医谕')?.value, sequence >= 2 ? 0.6 : 0.3);
    assert.equal(
      hits(r.events[0])[0].modifiers.find(m => m.source === '集谐·干涉')?.value,
      sequence === 6 ? 1.252 : 1.084,
    );
  }
  const c = createBattle({ ...shell, sequence: 6, states: ['空中', '斩杀日冕待用'], targetStates: ['集谐·偏移'] });
  assert.ok(c.run([full, tune]).ok);
  const enhanced = c.run([skill]);
  assert.ok(enhanced.ok);
  assert.ok(
    hits(enhanced.events[0]).every(h =>
      h.modifiers.some(
        m => m.source === '冰原之上，铺开无垠曦光' && m.stat === 'independentMultiplier' && m.value === 1.3,
      ),
    ),
  );
  const follow = c.run([basic, basic, jump, jump, expire('冰原之上，铺开无垠曦光'), skill]);
  assert.ok(follow.ok);
  assert.ok(
    hits(follow.events.at(-1) ?? []).every(
      h => !h.modifiers.some(m => m.source === '冰原之上，铺开无垠曦光' && m.stat === 'independentMultiplier'),
    ),
  );
  const s1 = createBattle({ ...shell, sequence: 1, states: ['空中', '斩杀日冕待用', '斩杀日冕·曜顺序'] });
  const m = s1.run([basic, skill, basic]);
  assert.ok(m.ok);
  assert.ok(hits(m.events[0]).some(h => h.modifiers.some(m => m.source === '流金于灰白中灼烧' && m.value === 1.5)));
  assert.ok(hits(m.events[2]).every(h => !h.modifiers.some(m => m.source === '流金于灰白中灼烧')));
  const s5 = createBattle({ ...shell, sequence: 5, active: false });
  const introOutro = s5.run([intro, execute('致濒死以答')]);
  assert.ok(introOutro.ok);
  assert.ok(
    hits(introOutro.events[0]).every(h => h.modifiers.some(m => m.source === '穿过风雪构筑的静场' && m.value === 0.8)),
  );
  assert.ok(
    introOutro.events[1].some(
      h => h.type === 'outroHit' && h.modifiers.some(m => m.source === '穿过风雪构筑的静场' && m.value === 0.8),
    ),
  );
  const gear = createBattle({ character: 1510 });
  assert.ok(gear.run([skill, basic, basic, basic]).ok);
  assert.equal(gear.observe().equipment?.stacks.流金溯真之式, 3);
  assert.ok(gear.run([expire('流金溯真之式'), expire('白昼之脊·集谐'), expire('白昼之脊·衍射')]).ok);
  const after = gear.run([ult]);
  assert.ok(after.ok);
  assert.ok(!hits(after.events[0])[0].modifiers.some(m => ['白昼之脊', '流金溯真之式'].includes(m.source)));
  assert.ok(
    hits(after.events[0]).every(h => !h.modifiers.some(m => m.source === '流金溯真之式' && m.stat === 'basicBonus')),
  );
});

test('续写白昼保存最高层数，三链上限以及诊律未就绪时的变奏', () => {
  const b = createBattle({ ...shell, sequence: 3, resources: { 续写白昼: 3 }, targetStates: ['集谐·干涉'] });
  assert.ok(b.run([defeat]).ok);
  assert.equal(b.observe().resources.续写白昼.value, 3);
  assert.equal(b.observe().resources.续写白昼.max, 4);
  assert.ok(b.run([skill, full, tune]).ok);
  assert.equal(b.observe().resources.续写白昼.value, 0);
  assert.equal(b.observe().tuning?.strainStacks, 2);
  const t = createTeam([{ character: 1102 }, { ...shell, cooldowns: ['黄金诊律'] }, { character: 1503 }]);
  assert.ok(t.swap(1510, 'intro').ok);
  assert.equal(t.observe(1510).resources.日髓能流.value, 100);
  assert.ok(t.swap(1503, 'normal').ok);
  assert.ok(t.ready(1510, '黄金诊律').ok);
  assert.ok(t.swap(1510, 'intro').ok);
  assert.equal(t.observe(1510).resources.日髓能流.value, 300);
});

test('队友实际附加集谐偏移才使后台陆·赫斯获得攻击增益，未附加与到期均无增益', () => {
  const team = createTeam([{ character: 1102 }, { character: 1509, resonanceMode: '集谐' }, { ...shell }]);
  assert.ok(team.act({ type: 'targetState', state: '集谐·偏移', active: true }).ok);
  assert.ok(!team.observe(1510).buffs.some(b => b.source === '无因的医谕'));
  assert.ok(team.swap(1509, 'intro').ok);
  assert.ok(team.observe(1510).buffs.some(b => b.source === '无因的医谕' && b.value === 0.25));
  assert.ok(team.expire(1510, '无因的医谕').ok);
  assert.ok(!team.observe(1510).buffs.some(b => b.source === '无因的医谕'));
});
