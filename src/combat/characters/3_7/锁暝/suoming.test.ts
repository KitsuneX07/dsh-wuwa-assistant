import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, prepareTemplate, 沉冥 } from '../../../index.ts';
import { startBattle } from '../../../engine/battle.ts';
import type { BattleEvent, BattleOptions, Command, Input } from '../../../engine/model.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { suoming } from './index.ts';
import { rates, hitEnergy } from './data.ts';

const input = (input: Input): Command => ({ type: 'input', input });
const execute = (action: string): Command => ({ type: 'execute', action });
const ready = (group: string): Command => ({ type: 'cooldownReady', group });
const expire = (state: string): Command => ({ type: 'stateExpired', state });
const basic = input('basicAttack');
const heavy = input('heavyAttack');
const skill = input('resonanceSkill');
const ult = input('liberation');
const intro = input('intro');
const 破隙 = '共鸣技能·拢伞形·破隙';
const 重锁 = '共鸣解放·暝伞形·重锁狱瘴';
const 刻心 = '普攻·暝伞形·刻心念';
const 无舍 = '共鸣技能·解伞形·无舍念';
const model = (options: Partial<BattleOptions> = {}) =>
  startBattle(suoming, { character: 1312, passives: suoming.passives, ...options }, undefined, 'electro');
const hits = (events: BattleEvent[]) => events.filter(e => e.type === 'hit');
const casts = (events: BattleEvent[]) => events.flatMap(e => (e.type === 'cast' ? [e.action] : []));
function run(b: ReturnType<typeof model>, ...steps: Command[]) {
  const r = b.run(steps);
  assert.ok(r.ok, JSON.stringify(r));
  return r.events.flat();
}
function gauge(b: ReturnType<typeof model>) {
  return b.observe().resources.妄执;
}
function mod(hit: ReturnType<typeof hits>[number], source: string, stat: string) {
  return hit.modifiers.find(m => m.source === source && m.stat === stat)?.value;
}
function withJinhsi(sequence = 0, template = true) {
  return createTeam([
    { character: 1304, states: ['游龙廻光', '空中'] },
    { character: 1312, ...(template && !sequence ? {} : { sequence, passives: suoming.passives }) },
    { character: 1311 },
  ]);
}
function enterSuoming(t: ReturnType<typeof withJinhsi>) {
  assert.ok(t.act(skill).ok);
  assert.ok(t.swap(1312, 'intro').ok);
}

test('念起回路、独立冷却、受击追加和念深入场', () => {
  const b = model();
  const before = b.record();
  assert.equal(b.run([ult]).ok, false);
  assert.deepEqual(b.record(), before);
  const normal = run(b, basic, basic, basic);
  assert.equal(hits(normal).length, 8);
  assert.equal(gauge(b).value, 480);
  assert.ok(Math.abs(b.observe().resources.resonance.value - 12.36) < 1e-9);
  assert.equal(gauge(b).confidence, 'estimated');
  run(b, skill);
  assert.equal(b.observe().inputs.basicAttack, '普攻第二段');
  assert.equal(b.run([skill]).ok, false);
  run(b, basic, basic);
  assert.equal(gauge(b).value, 800);
  assert.equal(b.observe().inputs.resonanceSkill, '共鸣技能·拢伞形·锁妄念');
  run(b, skill);
  assert.ok(b.observe().states.includes('念深'));
  assert.ok(!b.observe().cooldowns.includes(破隙));
  assert.deepEqual(gauge(b), { max: 800, value: 0, confidence: 'confirmed' });
  const counter = run(b, execute(`${破隙}·受击`));
  assert.deepEqual(casts(counter), [`${破隙}·受击`, '共鸣技能·解伞形·赤芒瞬闪']);
  assert.equal(hits(counter).length, 5);
  assert.ok(counter.some(e => e.type === 'damageTaken'));
  assert.equal(b.observe().inputs.basicAttack, '普攻·解伞形第4段');
  assert.equal(gauge(b).value, 200);
  assert.equal(b.run([execute('共鸣技能·解伞形·赤芒瞬闪')]).ok, false);

  const normalEntry = model({ active: false });
  const entry = run(normalEntry, intro);
  assert.equal(hits(entry).length, 6);
  assert.equal(mod(hits(entry)[0], '雨浸旧契', 'electroBonus'), 0.5);
  assert.ok(normalEntry.observe().states.includes('念深'));
  run(normalEntry, input('swapOut'), intro);
  assert.equal(gauge(normalEntry).value, 200);
  assert.equal(normalEntry.observe().inputs.basicAttack, '普攻·解伞形·旋雷破第2段');
});

test('短按/长按、无舍/刻心、分段时停和资源清空', () => {
  const b = model({ states: ['念深'] });
  assert.deepEqual(casts(run(b, heavy, heavy, heavy, basic)), [
    '普攻·解伞形第1段·长按',
    '普攻·解伞形第2段·长按',
    '普攻·解伞形·旋雷破第1段',
    '普攻·解伞形·旋雷破第2段',
  ]);
  assert.equal(gauge(b).value, 750);
  const resume = model({ states: ['念深'] });
  run(resume, basic, basic, input('swapOut'), input('swapIn'));
  assert.equal(resume.observe().inputs.heavyAttack, '普攻·解伞形·旋雷破第1段');
  assert.equal(b.run([execute(无舍)]).ok, false);
  run(b, ult);
  assert.equal(gauge(b).value, 800);
  run(b, skill);
  assert.equal(b.observe().inputs.basicAttack, 刻心);
  assert.equal(b.run([ult]).ok, false);
  const full = run(b, heavy);
  assert.deepEqual(casts(full), [`${刻心}·长按`, `${刻心}·收招·18击`]);
  assert.equal(hits(full).length, 30);
  assert.ok(full.some(e => e.type === 'cast' && e.action.endsWith('收招·18击') && e.freezeTimers));
  assert.ok(!b.observe().states.includes('念深'));
  assert.ok(!b.observe().states.includes('念劫'));
  assert.equal(gauge(b).value, 0);
  assert.equal(b.run([execute(`${刻心}·收招·18击`)]).ok, false);
  const expired = model({ states: ['念深'], resources: { 妄执: 800 } });
  run(expired, skill, expire('刻心念待用'));
  assert.equal(expired.observe().inputs.resonanceSkill, 无舍);
  assert.equal(expired.run([execute(刻心)]).ok, false);
  const short = model({ states: ['念深'], resources: { 妄执: 800 } });
  run(short, skill);
  assert.equal(hits(run(short, basic)).length, 12);
  const partial = model({ states: ['念深'], resources: { 妄执: 800 } });
  run(partial, skill);
  assert.equal(hits(run(partial, execute(`${刻心}·长按11击`))).length, 23);
  const heldSkill = model({ states: ['念深'], resources: { 妄执: 800 } });
  assert.equal(hits(run(heldSkill, execute(`${无舍}·长按`))).length, 31);
  const aerial = model({ stamina: 20 });
  run(aerial, input('jump'));
  assert.equal(aerial.run([basic]).ok, false);
  assert.equal(aerial.run([skill]).ok, false);
  assert.equal(aerial.observe().stamina, 20);
  const dodge = model({ states: ['念深'] });
  run(dodge, { type: 'dodgeSuccess' }, basic);
  assert.equal(dodge.observe().inputs.heavyAttack, '普攻·解伞形·旋雷破第1段');
});

test('今汐真实同奏应答与接棒归属，心的同奏响应授层在变奏后', () => {
  for (const recipient of [1304, 1311]) {
    const t = withJinhsi();
    assert.ok(t.act(skill).ok);
    const previous = t.trace.length;
    assert.equal(t.swap(1312, 'normal').ok, false);
    assert.equal(t.trace.length, previous);
    assert.ok(t.swap(1312, 'intro').ok);
    assert.ok(t.trace.some(s => s.character === 1312 && casts(s.events).includes('变奏技能·拢伞形·锁妄念·同奏')));
    assert.equal(t.observe(1312).unisonStacks, 2);
    assert.ok(t.act(ult).ok);
    assert.ok(t.observe(1312).states.includes('同奏'));
    assert.ok(t.swap(recipient, 'intro').ok);
    assert.ok(!t.observe(1312).states.includes('同奏'));
    assert.ok(t.observe(1312).states.includes('协契'));
    const buffs = t.observe(recipient).received ?? [];
    assert.equal(buffs.find(b => b.source === '沉契凝锁')?.value, recipient === 1304 ? 0.3 : 0.7);
    assert.equal(
      buffs.find(b => b.stat === 'amplification' && b.source === '伞机鸣动')?.value,
      recipient === 1304 ? 0 : 0.25,
    );
    assert.equal(buffs.find(b => b.stat === 'electroAmplification' && b.source === '伞机鸣动')?.value, 0.2);
    if (recipient === 1311) {
      const entryHits = t.trace.flatMap(step => step.events).filter(e => e.type === 'hit' && e.source === 1311);
      assert.ok(
        entryHits.some(h => h.type === 'hit' && h.modifiers.some(m => m.source === '同奏增益' && m.value === 1.06)),
      );
      assert.ok(
        entryHits.every(
          h =>
            h.type === 'hit' &&
            mod(h, '沉契凝锁', 'electroBonus') === 0.7 &&
            mod(h, '伞机鸣动', 'amplification') === 0.25,
        ),
      );
      assert.equal(t.observe(1311).unisonStacks, 3);
      for (const source of [...(t.observe(1311).unisonSources ?? [])]) assert.ok(t.expire(1311, source).ok);
      assert.equal(t.observe(1311).received?.find(b => b.source === '沉契凝锁')?.value, 0.3);
      assert.equal(
        t.observe(1311).received?.find(b => b.source === '伞机鸣动' && b.stat === 'amplification')?.value,
        0,
      );
    }
    assert.ok(t.swap(1312, 'normal').ok);
    assert.ok(!t.observe(recipient).received?.some(b => b.source === '沉契凝锁'));
  }
});

test('雷痕为锁暝后台解放伤害，前台命中刷新三跳且六跳封顶', () => {
  const t = withJinhsi();
  enterSuoming(t);
  assert.ok(t.act(ult).ok);
  assert.ok(t.swap(1311, 'intro').ok);
  assert.equal(t.observe(1312).resources.雷痕剩余次数.value, 6);
  for (let i = 0; i < 3; i++) {
    const r = t.tick(1312, '雷痕待命');
    assert.ok(r.ok);
    const h = hits(r.events);
    assert.equal(h.length, 1);
    assert.equal(h[0].source, 1312);
    assert.equal(h[0].damageType, 'liberation');
    assert.equal(h[0].coordinated, true);
    assert.equal(h[0].damageId, 1312071002);
  }
  assert.equal(t.tick(1312, '雷痕待命').ok, false);
  assert.ok(t.ready(1312, '雷痕待命').ok);
  assert.ok(t.act(basic).ok);
  for (let i = 0; i < 3; i++) assert.ok(t.tick(1312, '雷痕待命').ok);
  assert.equal(t.observe(1312).resources.雷痕剩余次数.value, 0);
  assert.ok(!t.observe(1312).states.includes('凄雨瘴雷'));
  assert.equal(t.tick(1312, '雷痕待命').ok, false);
  const self = createTeam([{ character: 1312, states: ['念深'] }, { character: 1311 }, { character: 1304 }]);
  assert.ok(self.act(ult).ok);
  assert.ok(self.swap(1311, 'intro').ok);
  assert.ok(self.swap(1312, 'normal').ok);
  assert.ok(self.ready(1312, '雷痕待命').ok);
  const remaining = self.observe(1312).resources.雷痕待命次数.value;
  assert.ok(self.tick(1312, '雷痕待命').ok);
  assert.equal(self.observe(1312).resources.雷痕待命次数.value, remaining - 1);
  assert.ok(self.expire(1312, '凄雨瘴雷').ok);
  assert.equal(self.tick(1312, '雷痕待命').ok, false);
  const ordinary = model({ states: ['念深'] });
  run(ordinary, execute('伞机鸣动'));
  assert.ok(!ordinary.observe().states.includes('凄雨瘴雷'));
});

test('沉冥羁念与怅念互斥、个人增伤保留、协契限制及禁锁契主连段', () => {
  const t = withJinhsi();
  enterSuoming(t);
  assert.ok(t.act(ult).ok);
  assert.deepEqual(t.observe(1312).equipment?.windows, ['羁念']);
  assert.ok(t.act(skill).ok);
  assert.deepEqual(t.observe(1312).equipment?.windows, ['怅念']);
  assert.equal(t.observe(1312).equipment?.stacks.囚雷困雨, 1);
  assert.equal(t.observe(1312).unisonStacks, 0);
  assert.equal(t.observe(1311).unisonStacks, 2);
  assert.equal(t.observe(1312).resources.妄执.value, 0);
  assert.ok(t.observe(1312).states.includes('禁锁契主'));
  assert.ok(!t.observe(1312).states.includes('同奏'));
  assert.ok(t.act(basic).ok);
  assert.ok(t.act(basic).ok);
  assert.equal(t.observe(1312).inputs.basicAttack, '普攻·解伞形第2段');
  assert.ok(t.swap(1311, 'normal').ok);
  assert.ok(!t.observe(1312).states.includes('禁锁契主'));
  assert.ok(!t.observe(1312).equipment?.windows?.includes('怅念'));

  const covenant = createBattle({ character: 1312, states: ['念深', '协契'] });
  run(covenant, ult, skill);
  assert.ok(!covenant.observe().states.includes('同奏'));
  assert.ok(!covenant.observe().states.includes('禁锁契主'));
  assert.equal(gauge(covenant).value, 0);
  assert.ok(covenant.observe().equipment?.windows?.includes('怅念'));
  const renewed = createBattle({ character: 1312, states: ['念深'] });
  run(renewed, ult, skill, ready(重锁), ult);
  assert.ok(renewed.observe().equipment?.windows?.includes('羁念'));
  assert.ok(!renewed.observe().equipment?.windows?.includes('怅念'));
  assert.ok(!renewed.observe().states.includes('禁锁契主'));
});

test('六链及逐击倍率、普通变奏三链授层、延奏二链动态', () => {
  const normal = model({ active: false, sequence: 6 });
  const introHits = hits(run(normal, intro));
  assert.ok(introHits.every(h => h.rateScale === 1.6));
  assert.equal(normal.observe().unisonStacks, 1);
  assert.equal(mod(introHits[0], '九影相随', 'critDamage'), undefined);
  const release = hits(run(normal, ult));
  assert.ok(release.every(h => h.rateScale === 1.4));
  assert.equal(mod(release[0], '破雷斩恶', 'critDamage'), 0.4);
  assert.equal(mod(release[0], '承印于心', 'attackPercent'), 0.2);
  run(normal, skill);
  const enhanced = hits(run(normal, basic));
  assert.ok(enhanced.every(h => h.rateScale === 2));
  assert.equal(mod(enhanced[0], '禁锁契主', 'critDamage'), 3);
  assert.equal(mod(enhanced[0], '孤伞独行', 'amplification'), 0.3);
  const finisher = model({ sequence: 6, states: ['念深'], resources: { 妄执: 800 } });
  run(finisher, skill);
  assert.ok(hits(run(finisher, heavy)).every(h => h.rateScale === 1.5));
  const party = withJinhsi(6, false);
  enterSuoming(party);
  assert.ok(party.act(ult).ok);
  assert.ok(party.swap(1311, 'intro').ok);
  assert.equal(party.observe(1311).received?.find(b => b.source === '破雷斩恶')?.value, 0.28);
  assert.equal(party.observe(1311).unisonStacks, 3);
  const after = party.act(basic);
  assert.ok(after.ok);
  assert.ok(hits(after.events).some(h => mod(h, '同奏增益', 'independentMultiplier') === 1.135));
  const noResponse = createTeam([
    { character: 1304, states: ['游龙廻光', '空中'] },
    { character: 1312, sequence: 6, passives: suoming.passives },
    { character: 1311, resonanceMode: '电磁' },
  ]);
  enterSuoming(noResponse);
  assert.ok(noResponse.act(ult).ok);
  assert.ok(noResponse.swap(1311, 'intro').ok);
  assert.equal(noResponse.observe(1311).unisonStacks, undefined);
  assert.equal(noResponse.observe(1311).received?.find(b => b.source === '破雷斩恶')?.value, 0.1);
});

test('脱手续击在后台不回妄执，持有同奏延奏取消未完成攻击', () => {
  const name = '普攻·解伞形第3段·1击后脱手';
  const t = createTeam([{ character: 1312, states: ['念深'] }, { character: 1311 }, { character: 1304 }]);
  assert.ok(t.act(basic).ok);
  assert.ok(t.act(basic).ok);
  assert.ok(t.act(execute(name)).ok);
  const before = t.observe(1312).resources.妄执.value;
  assert.ok(t.swap(1311, 'normal').ok);
  const late = t.tick(1312, `${name}·待命`);
  assert.ok(late.ok);
  assert.equal(hits(late.events).length, 3);
  assert.equal(t.observe(1312).resources.妄执.value, before);
  assert.ok(t.swap(1312, 'normal').ok);
  assert.equal(t.observe(1312).inputs.basicAttack, '普攻·解伞形第4段');

  const cancel = createTeam([{ character: 1312, states: ['念深'] }, { character: 1311 }, { character: 1304 }]);
  assert.ok(cancel.act(ult).ok);
  assert.ok(cancel.act(basic).ok);
  assert.ok(cancel.act(basic).ok);
  assert.ok(cancel.act(execute(name)).ok);
  assert.ok(cancel.swap(1311, 'intro').ok);
  assert.equal(cancel.tick(1312, `${name}·待命`).ok, false);
});

test('沉冥精炼档位、模板面板和公开工具伤害/估测/拒绝', async () => {
  for (let rank = 1; rank <= 5; rank++) {
    const weapon = 沉冥(rank);
    assert.equal(weapon.windowBuff?.value, [0.24, 0.3, 0.36, 0.42, 0.48][rank - 1]);
    assert.equal(weapon.effects?.[0].value, [0.3, 0.375, 0.45, 0.525, 0.6][rank - 1]);
    assert.equal(weapon.effects?.[2].value, [0.4, 0.5, 0.6, 0.7, 0.8][rank - 1]);
  }
  assert.throws(() => 沉冥(0), /weapon_rank/);
  const template = prepareTemplate(1312);
  assert.ok(template);
  assert.deepEqual(template.passives, suoming.passives);
  const tool = combatTool(toolText('zh'));
  const start = await tool.execute({ character: 1312 });
  assert.ok(start.ok);
  assert.equal(start.build?.source, 'template');
  assert.equal(start.build?.weapon?.id, 21020107);
  assert.ok(start.catalog?.length);
  const panel = start.build?.panel;
  assert.ok(panel);
  assert.equal(panel.sets[36], 5);
  assert.deepEqual(panel.leadBonuses, [{ stat: '导电伤害加成', value: 10 }]);
  assert.equal(panel.stats.普攻伤害加成, 17.2);
  assert.equal(panel.stats.导电伤害加成, 70);
  assert.deepEqual(
    panel.contributions.filter(c => c.source === 'weapon_passive').map(c => [c.stat, c.value]),
    [['攻击', 12]],
  );
  const opening = await tool.execute({ character: 1312, steps: [basic] });
  assert.ok(opening.ok);
  const first = opening.damage?.hits[0];
  assert.equal(first?.skillLevel, 10);
  assert.equal(first?.input.multiplier, 0.3155);
  assert.equal(first?.input.bonus, 0.972);
  assert.ok(Math.abs((first?.damage.expected ?? 0) - 1426.066579840905) < 1e-8);
  const slots = [1, 2, 3, 4, 5].map(i =>
    panel.contributions.filter(c => c.source === `echo:${i}`).map(c => [c.stat, c.value]),
  );
  assert.deepEqual(slots[0], [
    ['暴击伤害', 44],
    ['攻击', 150],
    ['暴击', 8.1],
    ['暴击伤害', 16.2],
  ]);
  for (const slot of slots.slice(1, 3))
    assert.deepEqual(slot, [
      ['导电伤害加成', 30],
      ['攻击', 100],
      ['暴击', 8.1],
      ['暴击伤害', 16.2],
      ['普攻伤害加成', 8.6],
    ]);
  for (const slot of slots.slice(3))
    assert.deepEqual(slot, [
      ['攻击', 18],
      ['生命', 2280],
      ['暴击', 8.1],
      ['暴击伤害', 16.2],
      ['攻击', 8.6],
    ]);
  const result = await tool.execute({
    character: 1312,
    active: false,
    steps: [intro, ult, basic, basic, basic, basic, skill, heavy, execute('共鸣回响·天演溯心')],
  });
  assert.ok(result.ok, JSON.stringify(result));
  assert.ok(result.damage?.totalExpected && result.damage.totalExpected > 0);
  assert.deepEqual(result.damage?.unresolved, []);
  assert.ok(result.estimates.length > 0);
  assert.equal(result.state.resources.妄执.value, 0);
  const changed = await tool.execute({ character: 1312, compareEcho: { slot: 2, mainStat: '攻击' }, steps: [basic] });
  assert.ok(changed.ok);
  assert.ok(changed.damage?.totalExpected && changed.damage.totalExpected > 0);
  const denied = await tool.execute({ character: 1312, steps: [ult] });
  assert.equal(denied.ok, false);
  const table: Record<string, Record<string, number[]>> = rates;
  for (const action of suoming.actions)
    for (const id of action.hits) {
      assert.ok(action.node && table[String(action.node)][String(id)]?.length === 20);
      assert.ok(id in hitEnergy);
    }
});
