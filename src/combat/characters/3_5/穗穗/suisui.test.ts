import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, prepareTemplate, 栖霞饮露 } from '../../../index.ts';
import { startBattle } from '../../../engine/battle.ts';
import type { BattleEvent, Command, Input } from '../../../engine/model.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { suisui } from './index.ts';

const input = (input: Input): Command => ({ type: 'input', input });
const execute = (action: string): Command => ({ type: 'execute', action });
const expire = (state: string): Command => ({ type: 'stateExpired', state });
const ready = (group: string): Command => ({ type: 'cooldownReady', group });
const tick = (state: string): Command => ({ type: 'periodicTick', state });
const basic = input('basicAttack');
const skill = input('resonanceSkill');
const ult = input('liberation');
const dodge = input('dodge');
const success = { type: 'dodgeSuccess' } as const;
const outro = execute('渌水盈盈');
const hits = (events: BattleEvent[]) => events.filter(e => e.type === 'hit');
const run = (b: ReturnType<typeof createBattle>, ...commands: Command[]) => {
  const r = b.run(commands);
  assert.ok(r.ok, JSON.stringify(r));
  return r.events.flat();
};
const mod = (events: BattleEvent[], source: string, stat: string) =>
  hits(events)
    .flatMap(e => e.modifiers)
    .find(m => m.source === source && m.stat === stat)?.value;
const template = prepareTemplate(1110);
assert.ok(template);
const stats = template.healingStats;
const shared = '浣尘时/濯雨时共鸣技能';

test('两套连段、回路、共享冷却，醒春潮独立且高亮替换', () => {
  const b = createBattle({ character: 1110 });
  assert.ok(!b.run([execute('醒春潮')]).ok);
  assert.equal(hits(run(b, basic, basic, basic)).length, 6);
  assert.equal(b.observe().resources.水云息.value, 120);
  assert.equal(b.observe().resources.水云息.confidence, 'estimated');
  assert.equal(b.observe().inputs.resonanceSkill, '醒春潮');
  const enter = run(b, skill);
  assert.equal(hits(enter)[0].damageId, 1110010002);
  assert.equal(hits(enter)[0].attribute, 'maxHp');
  assert.equal(mod(enter, '近水纳天光', 'critRate'), 0.8);
  assert.equal(b.observe().resources.水云息.value, 0);
  assert.equal(b.observe().inputs.basicAttack, '飞燕裁风');
  assert.equal(hits(run(b, skill)).length, 7);
  assert.equal(hits(run(b, basic, basic, basic, basic)).length, 24);
  assert.equal(b.observe().resources.芳菲信.value, 600);
  assert.ok(!b.run([skill]).ok);
  run(b, expire('濯雨时'));
  assert.equal(b.observe().resources.芳菲信.value, 0);
  assert.ok(!b.run([skill]).ok);
  run(b, ready(shared), skill);
  assert.equal(b.observe().resources.水云息.value, 40);
  const cold = createBattle({ character: 1110, resources: { 水云息: 80 }, passives: [] });
  run(cold, skill, skill);
  assert.ok(!cold.run([skill]).ok);
});

test('拨云雾见成功才获得资源；常态反击接四段，强化保留连段，重击明确松手与保持', () => {
  const b = createBattle({ character: 1110, passives: [], stamina: 240 });
  run(b, basic, dodge);
  assert.equal(b.observe().resources.水云息.value, 20);
  run(b, success);
  assert.equal(b.observe().resources.水云息.value, 55);
  assert.equal(b.observe().inputs.basicAttack, '闪避反击·浣尘时');
  run(b, basic);
  assert.equal(b.observe().inputs.basicAttack, '普攻·浣尘时第4段');
  run(b, basic, skill, input('land'), basic, dodge, success);
  assert.equal(b.observe().resources.芳菲信.value, 182);
  assert.equal(b.observe().inputs.basicAttack, '普攻·濯雨时第2段');
  assert.equal(hits(run(b, execute('重击·濯雨时·第4击后松手'))).length, 4);
  assert.ok(!b.run([skill]).ok);
  assert.equal(hits(run(b, basic))[0].damageId, 1110015002);
  assert.equal(hits(run(b, input('heavyAttack'))).length, 11);
  assert.equal(hits(run(b, input('heavyAttack')))[0].damageId, 1110015001);
  assert.equal(b.observe().stamina, 100);
});

test('润物逐人独立消费，春生仅缺血扣层，并验证25秒门槛和四链真实乘法', () => {
  const healer = {
    character: 1110,
    sequence: 0,
    passives: ['近水纳天光'],
    healingStats: stats,
    resources: { 水云息: 120 },
    hp: { current: 1000, max: 30000 },
  };
  const t = createTeam([
    healer,
    { character: 1407, hp: { current: 100, max: 20000 } },
    { character: 1610, hp: { current: 20000, max: 20000 } },
  ]);
  assert.ok(t.act(skill).ok);
  assert.equal(t.observe(1110).entryHealing?.filter(h => h.source === '润物').length, 2);
  assert.ok(t.swap(1407, 'normal').ok);
  assert.ok(t.swap(1610, 'intro').ok);
  assert.ok(t.swap(1407, 'normal').ok);
  assert.equal(t.observe(1110).entryHealing?.filter(h => h.source === '润物').length, 0);
  assert.ok(t.tick(1110, '春生').ok);
  const pulses = t.observe(1110).entryHealing;
  assert.ok(pulses);
  assert.equal(pulses.find(h => h.recipient === 1407)?.remaining, 9);
  assert.equal(pulses.find(h => h.recipient === 1610)?.remaining, 10);
  assert.ok(t.swap(1110, 'intro').ok);
  assert.equal(t.observe(1110).entryHealing?.find(h => h.recipient === 1110)?.remaining, 9);
  assert.ok(t.ready(1110, '润物').ok);
  assert.ok(t.swap(1407, 'normal').ok);
  assert.ok(t.swap(1110, 'intro').ok);
  assert.equal(t.observe(1110).entryHealing?.find(h => h.recipient === 1110)?.remaining, 10);
  const healing = [0, 4].map(sequence => {
    const b = startBattle(suisui, { ...healer, sequence, active: true });
    return run(b, skill, tick('春生'))
      .filter(e => e.type === 'healing')
      .map(e => {
        assert.ok(e.amount !== undefined);
        return e.amount;
      });
  });
  assert.ok(Math.abs(healing[1][0] / healing[0][0] - 1.5) < 1e-10);
  assert.ok(Math.abs(healing[1][1] / healing[0][1] - 1.5) < 1e-10);
});

test('四档延奏、后台次数、前台暂停、重明及一链末跳和领域消失', () => {
  for (const points of [0, 200, 400, 600]) {
    const b = createBattle({
      character: 1110,
      sequence: 1,
      passives: [],
      energyRegen: 2.6,
      resources: { 芳菲信: points },
      states: ['濯雨时'],
    });
    run(b, ult, outro);
    assert.equal(b.observe().resources.翾舞剩余次数.value, points / 200);
    assert.ok(b.observe().states.includes('重明照影'));
    assert.equal(
      b.observe().buffs.some(b => b.source === '重明照影'),
      points >= 400,
    );
    if (points === 0) assert.ok(!b.run([tick('翾舞')]).ok);
    if (points > 0) {
      run(b, input('swapIn'));
      assert.ok(!b.run([tick('翾舞')]).ok);
      run(b, input('swapOut'));
      const dances = run(b, ...Array<Command>(points / 200).fill(tick('翾舞')));
      const light = dances.filter(e => e.type === 'state').filter(e => e.state === '重明照影' && e.active);
      assert.equal(light.length, points / 200);
      assert.equal(light.at(-1)?.seconds, points === 600 ? 12 : 6);
      assert.ok(!b.run([tick('翾舞')]).ok);
    }
    run(b, expire('山河水境'));
    assert.ok(!b.observe().states.includes('仙游碧落'));
    assert.equal(b.observe().resources.翾舞剩余次数.value, 0);
  }
  const noField = createBattle({ character: 1110, states: ['濯雨时'], resources: { 芳菲信: 600 } });
  run(noField, outro);
  assert.ok(!noField.run([tick('翾舞')]).ok);
});

test('真实夏空、玄翎：分项扩容、烟岚转交后消耗者获益，切出清除及二链领域暂停', () => {
  for (const sequence of [0, 1, 2]) {
    const t = createTeam([
      { character: 1110, sequence, passives: [], energyRegen: 2.6, states: ['濯雨时'], resources: { 芳菲信: 600 } },
      { character: 1407 },
      { character: 1610, targetStacks: { 虚湮效应: 3 } },
    ]);
    assert.ok(t.act(ult).ok);
    assert.ok(t.swap(1407, 'intro').ok);
    assert.ok(t.observe(1407).debuffs.includes('山河水境·风蚀效应上限'));
    assert.ok(!t.observe(1407).debuffs.includes('山河水境·霜渐效应上限'));
    assert.ok(t.tick(1110, '翾舞').ok);
    assert.ok(t.observe(1407).debuffs.includes('山河水境·霜渐效应上限'));
    assert.ok(t.observe(1407).outroRelays?.length);
    assert.ok(t.swap(1610, 'normal').ok);
    assert.ok(!t.observe(1610).states.includes('烟岚'));
    assert.ok(t.swap(1407, 'normal').ok);
    assert.ok(t.swap(1610, 'intro').ok);
    assert.ok(t.observe(1610).states.includes('烟岚'));
    const buffs = () => t.observe(1610).buffs;
    assert.equal(
      buffs().some(b => b.source === '烟岚·攻击提升'),
      sequence >= 1,
    );
    assert.ok(t.act(ult).ok);
    assert.ok(t.act(skill).ok);
    assert.equal(buffs().find(b => b.source === '烟岚·攻击提升')?.value, 0.5);
    assert.ok(buffs().some(b => b.stat === 'havocDefenseIgnore' && b.value === 0.06));
    assert.ok(buffs().some(b => b.stat === 'havocResistance' && b.value === -0.12));
    assert.equal(
      buffs().some(b => b.source === '霞铺万顷欲流金'),
      sequence >= 2,
    );
    assert.ok(t.expire(1610, '烟岚·攻击提升').ok);
    assert.ok(t.observe(1610).states.includes('烟岚'));
    assert.ok(!buffs().some(b => b.source === '烟岚·攻击提升'));
    assert.ok(t.expire(1110, '山河水境').ok);
    const after = t.act(basic);
    assert.ok(after.ok);
    assert.ok(!mod(after.events, '霞铺万顷欲流金', 'critDamage'));
    assert.ok(t.swap(1407, 'normal').ok);
    assert.ok(!buffs().some(b => b.source === '烟岚·攻击提升'));
  }
});

test('三五六链以及固有的独立冷却', () => {
  const b = createBattle({ character: 1110, sequence: 6, passives: ['近水纳天光'], resources: { 水云息: 120 } });
  const enter = run(b, skill);
  assert.equal(mod(enter, '不负江山锦绣心', 'critDamage'), 5);
  run(b, skill);
  const fourth = run(b, basic);
  assert.equal(hits(fourth)[0].damageId, 11100090021);
  assert.equal(b.observe().resources.芳菲信.value, 600);
  run(b, input('swapOut'));
  const reenter = run(b, input('intro'));
  assert.equal(hits(reenter)[0].damageId, 1110022001);
  assert.equal(mod(reenter, '近水纳天光', 'critRate'), undefined);
});

test('公开工具模板、逐槽、武器、声骸、伤害、估测和拒绝', async () => {
  const tool = combatTool(toolText('zh'));
  const opening = await tool.execute({ character: 1110 });
  assert.equal(opening.build?.source, 'template');
  assert.equal(opening.build?.panel.stats.共鸣效率, 287.8);
  assert.deepEqual(opening.build?.panel.leadBonuses, [{ stat: '治疗效果加成', value: 10 }]);
  assert.ok(opening.build);
  const panel = opening.build.panel;
  const slots = [1, 2, 3, 4, 5].map(i => panel.contributions.filter(c => c.source === `echo:${i}`));
  const statsOf = (slot: (typeof slots)[number]) => slot.map(c => [c.stat, c.value]);
  for (const i of [0, 2])
    assert.deepEqual(statsOf(slots[i]), [
      ['共鸣效率', 32],
      ['攻击', 100],
      ['暴击', 8.1],
      ['暴击伤害', 16.2],
      ['共鸣效率', 9.2],
    ]);
  assert.deepEqual(statsOf(slots[1]), [
    ['治疗效果加成', 26],
    ['攻击', 150],
    ['暴击', 8.1],
    ['暴击伤害', 16.2],
  ]);
  for (const i of [3, 4])
    assert.deepEqual(statsOf(slots[i]), [
      ['生命', 22.8],
      ['生命', 2280],
      ['暴击', 8.1],
      ['暴击伤害', 16.2],
      ['生命', 8.6],
      ['共鸣效率', 9.2],
    ]);
  assert.deepEqual(
    panel.contributions.filter(c => c.source === 'weapon_passive').map(c => [c.stat, c.value]),
    [['生命', 12]],
  );
  assert.deepEqual(panel.excluded, []);
  const result = await tool.execute({
    character: 1110,
    steps: [basic, basic, basic, skill, input('land'), execute('封庭械囿')],
  });
  assert.ok(result.ok);
  assert.ok(result.damage && result.damage.totalExpected !== null);
  assert.ok(Math.abs(result.damage.totalExpected - 40422.03378233264) < 1e-6);
  assert.equal(result.damage.unresolved.length, 0);
  assert.ok(result.state.buffs.some(b => b.source === '栖霞饮露' && b.value === 0.2));
  assert.ok(result.state.buffs.some(b => b.source === '重明之羽' && b.value === 0.25));
  const healing = result.trace.flatMap(s => s.effects ?? []).find(e => e.type === 'healing' && e.source === '润物');
  assert.ok(
    healing?.type === 'healing' &&
      healing.amount !== undefined &&
      Math.abs(healing.amount - (627 + panel.stats.生命 * 0.0342) * 1.48) < 1e-6,
  );
  assert.ok(result.estimates.some(e => e.confidence === 'estimated' && e.resource === '水云息'));
  const fail = await tool.execute({ character: 1110, steps: [execute('醒春潮')] });
  assert.equal(fail.ok, false);
  await assert.rejects(() => tool.execute({ character: 1110, resonanceMode: '濯雨时' }));
  await assert.rejects(() => tool.execute({ character: 1110, resources: { 芳菲信: 200 } }));
  for (let rank = 1; rank <= 5; rank++)
    assert.equal(栖霞饮露(rank).windowBuff?.value, [0.2, 0.25, 0.3, 0.35, 0.4][rank - 1]);
});

test('实际光主、达妮娅、雷主独立附加；光噪伤害可重新扩容，电磁爆发同步扩容', () => {
  const team = createTeam([
    { character: 1110, sequence: 2, passives: [] },
    { character: 1501 },
    { character: 1211, resonanceMode: '聚爆' },
  ]);
  assert.ok(team.act(ult).ok);
  assert.ok(team.swap(1501, 'normal').ok);
  assert.ok(team.act(basic).ok);
  assert.equal(team.observe(1501).statusLimits, undefined);
  assert.ok(team.act(ult).ok);
  assert.equal(team.observe(1501).statusLimits?.光噪效应, 13);
  assert.equal(team.observe(1501).statusLimits?.聚爆效应, 10);
  assert.ok(team.expire(1110, '山河水境·光噪效应上限').ok);
  assert.ok(team.tick(1501, '光噪效应').ok);
  assert.equal(team.observe(1501).statusLimits?.光噪效应, 13);
  assert.ok(team.swap(1211, 'intro').ok);
  assert.equal(team.observe(1211).statusLimits?.聚爆效应, 13);
  assert.equal(team.observe(1211).statusLimits?.霜渐效应, 10);
  assert.equal(team.observe(1211).statusLimits?.风蚀效应, 3);
  assert.equal(team.observe(1211).statusLimits?.虚湮效应, 3);

  const electro = createTeam([
    { character: 1110, sequence: 2, passives: [] },
    { character: 1309, sequence: 2, passives: ['解明', '归枢'], targetStacks: { 电磁效应: 10 } },
    { character: 1503 },
  ]);
  assert.ok(electro.act(ult).ok);
  assert.ok(electro.swap(1309, 'normal').ok);
  assert.ok(electro.act(ult).ok);
  const state = electro.observe(1309);
  assert.equal(state.targetStacks?.电磁爆发?.stacks, 5);
  assert.equal(state.statusLimits?.电磁效应, 13);
  assert.equal(state.statusLimits?.电磁爆发, 13);
  assert.equal(state.statusLimits?.聚爆效应, 10);
  assert.ok(electro.expire(1110, '山河水境').ok);
  assert.ok(electro.expire(1110, '山河水境·电磁效应上限').ok);
  assert.ok(electro.tick(1309, '电磁效应').ok);
  assert.equal(electro.observe(1309).statusLimits, undefined);
});

test('专武双窗交集与套装实队伤害；失效、延奏恢复、后台翾舞刷新', () => {
  const t = createTeam([{ character: 1110, resources: { 水云息: 120 } }, { character: 1407 }, { character: 1610 }]);
  assert.ok(t.act(skill).ok);
  assert.ok(t.expire(1110, '生漪').ok);
  assert.ok(!t.observe(1110).buffs.some(b => b.source === '栖霞饮露'));
  // 前台两项资格独立保留，换人时实际延奏刷新双窗。
  assert.ok(t.act(input('land')).ok);
  for (let i = 0; i < 4; i++) assert.ok(t.act(basic).ok);
  assert.ok(t.act(ult).ok);
  const swap = t.swap(1407, 'intro');
  assert.ok(swap.ok);
  assert.equal(mod(swap.events, '栖霞饮露', 'attackPercent'), 0.2);
  assert.equal(mod(swap.events, '重明之羽', 'attackPercent'), 0.25);
  assert.ok(Math.abs((mod(swap.events, '重明照影', 'damageBonus') ?? 0) - 0.12) < 1e-10);
  assert.ok(t.expire(1110, '染雪色').ok);
  assert.ok(!t.observe(1110).buffs.some(b => b.source === '栖霞饮露'));
  assert.ok(t.tick(1110, '翾舞').ok);
  const next = t.act(basic);
  assert.ok(next.ok);
  assert.equal(mod(next.events, '栖霞饮露', 'attackPercent'), 0.2);
  assert.equal(mod(next.events, '重明之羽', 'attackPercent'), 0.25);
  assert.ok(!t.observe(1110).equipment?.handoverWindows?.length);
});

test('200%、230%、260%及以上效率分别验证烟岚和重明连续换算', () => {
  for (const [efficiency, attack, damage] of [
    [2, 0, 0],
    [2.3, 0.25, 0.06],
    [2.6, 0.5, 0.12],
    [3, 0.5, 0.12],
  ]) {
    const t = createTeam([
      {
        character: 1110,
        sequence: 1,
        passives: [],
        energyRegen: efficiency,
        states: ['濯雨时'],
        resources: { 芳菲信: 600 },
      },
      { character: 1407 },
      { character: 1610 },
    ]);
    assert.ok(t.act(ult).ok);
    assert.ok(t.swap(1407, 'intro').ok);
    assert.ok(t.tick(1110, '翾舞').ok);
    const swap = t.swap(1610, 'intro');
    assert.ok(swap.ok);
    assert.ok(Math.abs((mod(swap.events, '重明照影', 'damageBonus') ?? 0) - damage) < 1e-10);
    const smoke = t.observe(1610).buffs.find(b => b.source === '烟岚·攻击提升');
    assert.ok(smoke && Math.abs(smoke.value - attack) < 1e-10);
  }
});

test('领域提前结束撤销未用交接与剩余翾舞；无效操作保持资源与状态', () => {
  const t = createTeam([
    { character: 1110, states: ['濯雨时'], resources: { 芳菲信: 600 } },
    { character: 1407 },
    { character: 1610 },
  ]);
  assert.ok(t.act(ult).ok);
  assert.ok(t.swap(1407, 'intro').ok);
  assert.ok(t.tick(1110, '翾舞').ok);
  assert.ok(t.observe(1407).outroRelays?.length);
  assert.ok(t.expire(1110, '山河水境').ok);
  assert.equal(t.observe(1407).outroRelays, undefined);
  assert.equal(t.observe(1110).resources.翾舞剩余次数.value, 0);
  const before = t.observe(1110);
  assert.ok(!t.tick(1110, '翾舞').ok);
  assert.deepEqual(t.observe(1110), before);
  assert.ok(t.swap(1610, 'intro').ok);
  assert.ok(!t.observe(1610).states.includes('烟岚'));
});
