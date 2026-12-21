import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, prepareTemplate, settleCharacterDamage } from '../../../index.ts';
import { templateCharacter } from '../../../builds/templates.ts';
import { startTeam } from '../../../engine/team.ts';
import type { BattleEvent, CharacterModel, Command } from '../../../engine/model.ts';
import { sanhua } from '../../1_0/散华/index.ts';
import { verina } from '../../1_0/维里奈/index.ts';
import { lynae } from '../../3_0/琳奈/index.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { aemeath } from './index.ts';
import { 永远的启明星 } from '../../../weapons/迅刀/永远的启明星/index.ts';
import { 长路启航之星 } from '../../../sonatas/长路启航之星/index.ts';
import { 辛吉勒姆 } from '../../../echoes/辛吉勒姆/index.ts';

const input = (input: Extract<Command, { type: 'input' }>['input']): Command => ({ type: 'input', input });
const execute = (action: string): Command => ({ type: 'execute', action });
const expire = (state: string): Command => ({ type: 'stateExpired', state });
const cd = (group: string): Command => ({ type: 'cooldownReady', group });
const basic = input('basicAttack');
const skill = input('resonanceSkill');
const heavy = input('heavyAttack');
const ult = input('liberation');
const intro = input('intro');
const full = { type: 'tuneProgress', amount: 100 } as const;
const tune = { type: 'tuneBreak' } as const;
const passives = ['于万籁之前', '星与星之间'];
const loop = [intro, basic, basic, ult, skill, basic, basic, basic, basic, basic, basic, basic, skill, heavy, ult];
const shell = { character: 1210, passives };
const rupture = (events: readonly BattleEvent[]) => events.filter(e => e.type === 'tuneRuptureDamage');
const bursts = (events: readonly BattleEvent[]) => events.filter(e => e.type === 'fusionBurstDamage');
const hits = (events: readonly BattleEvent[]) => events.filter(e => e.type === 'hit');
const hasMod = (event: BattleEvent, source: string, stat: string, value: number) =>
  event.type === 'hit' &&
  event.modifiers.some(m => m.source === source && m.stat === stat && Math.abs(m.value - value) < 1e-9);

test('两模态同一角色，构型切换必打自动普攻，变奏/过载的跨形态续段和空中攻击', () => {
  for (const resonanceMode of ['震谐', '聚爆']) {
    const b = createBattle({ ...shell, resonanceMode });
    const r = b.run([skill]);
    assert.ok(r.ok);
    assert.deepEqual(
      hits(r.events[0]).map(h => h.damageId),
      [1210200101, 1210200101, 1210200101],
    );
    assert.ok(r.state.states.includes('机兵形态'));
    assert.equal(r.state.inputs.basicAttack, '普攻·机兵第2段');
    const before = b.observe();
    assert.equal(b.run([execute('构型切换·爱弥斯·普攻第1段')]).ok, false);
    assert.deepEqual(b.observe(), before);
    assert.ok(b.run([cd('构型切换'), input('jump'), skill]).ok);
    assert.equal(b.observe().inputs.basicAttack, '普攻·爱弥斯第2段');
    assert.equal(b.observe().resonanceMode, resonanceMode);
    assert.ok(!b.observe().states.includes('机兵形态'));
    const introSwitch = createBattle({ ...shell, resonanceMode, active: false });
    const afterIntro = introSwitch.run([intro, skill]);
    assert.ok(afterIntro.ok);
    assert.equal(hits(afterIntro.events[1]).length, 8);
    assert.equal(afterIntro.state.inputs.basicAttack, '普攻·机兵第4段');
    const overSwitch = createBattle({ ...shell, resonanceMode });
    const afterOver = overSwitch.run([ult, skill]);
    assert.ok(afterOver.ok);
    assert.equal(hits(afterOver.events[1])[0].damageId, 1210100201);
    assert.equal(afterOver.state.inputs.basicAttack, '普攻·爱弥斯第3段');
    const locked = b.observe();
    assert.equal(b.run([execute(resonanceMode === '聚爆' ? '共鸣模态·震谐' : '共鸣模态·聚爆')]).ok, false);
    assert.deepEqual(b.observe(), locked);
  }
});

test('双模态完整变奏、过载、两次光翼、即刻响应、终结，含冷却与状态拒绝', () => {
  for (const resonanceMode of ['震谐', '聚爆']) {
    const b = createBattle({ ...shell, resonanceMode, active: false });
    const r = b.run(loop);
    assert.ok(r.ok);
    assert.equal(r.state.resources.同步率.value, 0);
    assert.equal(r.state.resources.同步率.confidence, 'confirmed');
    assert.equal(r.state.resources.共鸣率.value, 0);
    assert.equal(r.state.resources.星屑共振剩余次数.value, 0);
    assert.ok(!r.state.states.includes('机兵形态'));
    assert.ok(!r.state.states.includes('星辉破界而来·于此释放'));
    assert.equal(hits(r.events[3]).length, 4);
    assert.equal(hits(r.events[4]).length, 8);
    assert.equal(hits(r.events[12]).length, 13);
    assert.equal(hits(r.events[13])[0].damageId, 1210200602);
    assert.ok(hasMod(hits(r.events[13])[0], '于万籁之前', 'amplification', 2));
    assert.equal(hits(r.events[14])[0].damageId, 12101202010);
    if (resonanceMode === '震谐') {
      assert.equal(rupture(r.events[4]).length, 10);
      assert.equal(rupture(r.events[12]).length, 10);
      assert.equal(bursts(r.events.flat()).length, 0);
      assert.ok(rupture(r.events.flat()).every(e => e.fixedCrit === undefined));
    } else {
      assert.equal(rupture(r.events.flat()).length, 0);
      assert.equal(bursts(r.events[4])[0].rateMultiplier, 3.4);
      assert.equal(bursts(r.events[12])[0].rateMultiplier, 3.4);
      assert.equal(r.state.resources.轨迹层数.value, 0);
      assert.equal(r.state.targetStacks?.聚爆效应?.stacks, 4);
    }
    const again = b.run([ult]);
    assert.ok(!again.ok);
    const cold = createBattle({ ...shell, resonanceMode });
    for (const action of ['光翼共奏·降临', '星辉破界而来·终结', '重击·机兵·二段蓄力']) {
      const before = cold.observe();
      assert.ok(!cold.run([execute(action)]).ok);
      assert.deepEqual(cold.observe(), before);
    }
    assert.ok(cold.run([ult]).ok);
    assert.ok(!cold.run([ult]).ok);
    assert.ok(cold.run([expire('星辉破界而来·于此释放')]).ok);
    assert.ok(!cold.run([execute('星辉破界而来·终结')]).ok);
  }
});

test('轨迹随各位响应者叠至30层，首个光翼留存、第二个消耗，星间与延奏逐队员判定', () => {
  const t = createTeam([{ character: 1210 }, { character: 1509 }, { character: 1209 }]);
  assert.ok(t.act(basic).ok && t.act(basic).ok && t.act(basic).ok);
  assert.equal(t.observe(1210).resources.星与星之间.value, 1);
  assert.ok(t.swap(1509, 'intro').ok);
  assert.equal(t.observe(1210).resources.星与星之间.value, 2);
  const l = t.act(basic);
  assert.ok(l.ok);
  assert.ok(hits(l.events).some(h => hasMod(h, '不可见的守候', 'amplification', 0.1)));
  assert.ok(hits(l.events).some(h => hasMod(h, '不可见的守候·队员1509', 'amplification', 0.1)));
  assert.ok(t.act(full).ok && t.act(tune).ok);
  assert.equal(t.observe(1210).resources.轨迹层数.value, 30);
  assert.equal(t.observe(1210).resources.星与星之间.value, 3);
  const special = t.trace.flatMap(s => rupture(s.events));
  assert.deepEqual(new Set(special.map(e => e.source)), new Set([1210, 1509, 1209]));
  assert.ok(t.swap(1209, 'normal').ok);
  const m = t.act(basic);
  assert.ok(m.ok);
  assert.ok(hits(m.events).some(h => hasMod(h, '不可见的守候', 'amplification', 0.1)));
  assert.ok(hits(m.events).every(h => !hasMod(h, '不可见的守候·队员1209', 'amplification', 0.1)));
  assert.ok(t.expire(1210, '不可见的守候').ok);
  const expired = t.act(basic);
  assert.ok(expired.ok);
  assert.ok(hits(expired.events).every(h => !hasMod(h, '不可见的守候', 'amplification', 0.1)));

  const b = createBattle({
    ...shell,
    resources: { 同步率: 200, 轨迹层数: 30 },
    states: ['爱弥斯轨迹', '光翼共奏之时'],
  });
  const r = b.run([ult, skill]);
  assert.ok(r.ok);
  assert.equal(r.state.resources.轨迹层数.value, 30);
  assert.equal(rupture(r.events[1])[0].rateMultiplier, 2.2);
  assert.ok(b.run([basic, basic, basic, skill]).ok);
  assert.equal(b.observe().resources.轨迹层数.value, 0);
});

const fusionApplier: CharacterModel = {
  ...sanhua,
  onCast: a => (a.input === 'dodge' ? { negativeStatus: { name: '聚爆效应', stacks: 1 } } : {}),
};
test('聚爆队友独立贡献、六层引爆归最后附加者，六链固定双暴及轨迹上限', () => {
  const team = startTeam(
    [{ character: 1102, level: 90 }, { ...shell, sequence: 6, resonanceMode: '聚爆', level: 90 }, { character: 1503 }],
    id => ({ model: id === 1210 ? aemeath : id === 1102 ? fusionApplier : verina }),
  );
  assert.equal(team.observe(1210).resources.轨迹层数.value, 2);
  assert.equal(team.observe(1210).resources.星与星之间.value, 2);
  for (let i = 0; i < 4; i++) assert.ok(team.act(input('dodge')).ok);
  const sixth = team.act(input('dodge'));
  assert.ok(sixth.ok);
  const proc = bursts(sixth.events)[0];
  assert.equal(proc.source, 1102);
  assert.deepEqual(proc.fixedCrit, { critRate: 0.8, critDamage: 2.75 });
  assert.equal(team.observe(1210).targetStacks?.聚爆效应?.stacks, 1);
  assert.equal(team.observe(1210).resources.轨迹层数.value, 14);

  const solo = createBattle({
    ...shell,
    sequence: 6,
    resonanceMode: '聚爆',
    resources: { 同步率: 100, 轨迹层数: 55 },
    states: ['光翼共奏之时', '爱弥斯轨迹'],
  });
  const r = solo.run([skill]);
  assert.ok(r.ok);
  assert.equal(bursts(r.events[0])[0].rateMultiplier, 10);
  assert.deepEqual(bursts(r.events[0])[0].fixedCrit, { critRate: 0.8, critDamage: 2.75 });
  assert.equal(r.state.resources.轨迹层数.value, 0);
  assert.equal(r.state.resources.轨迹层数.max, 60);
  assert.ok(hits(r.events[0]).every(h => hasMod(h, '春风祝颂你的旅途', 'independentMultiplier', 1.4)));
  assert.equal(hits(r.events[0])[0].damageId, 12102105012);
});

test('零链聚爆星间每队员仅一次，延奏增强不传播到其他成员', () => {
  const team = startTeam(
    [{ ...shell, resonanceMode: '聚爆', level: 90 }, { character: 1102, level: 90 }, { character: 1503 }],
    id => ({ model: id === 1210 ? aemeath : id === 1102 ? fusionApplier : verina }),
  );
  assert.equal(team.observe(1210).resources.星与星之间.value, 1);
  assert.ok(team.swap(1102, 'intro').ok);
  assert.ok(team.act(input('dodge')).ok && team.act(input('dodge')).ok);
  assert.equal(team.observe(1210).resources.星与星之间.value, 2);
  const h = team.act(basic);
  assert.ok(h.ok);
  assert.ok(hits(h.events).some(e => hasMod(e, '不可见的守候·队员1102', 'amplification', 0.1)));
  assert.ok(team.swap(1503, 'normal').ok);
  const v = team.act(basic);
  assert.ok(v.ok);
  assert.ok(hits(v.events).every(e => !hasMod(e, '不可见的守候·队员1102', 'amplification', 0.1)));
});

test('一链辉芒和轨迹封存、二三四链倍率与增益、六链特殊震谐固定暴击', () => {
  const c1 = createBattle({ ...shell, sequence: 1, resources: { 轨迹层数: 20 }, states: ['爱弥斯轨迹'] });
  assert.ok(c1.run([{ type: 'defeat' }]).ok);
  assert.equal(c1.observe().resources.封存轨迹层数.value, 20);
  assert.equal(c1.observe().resources.轨迹层数.value, 0);
  assert.ok(c1.run([basic]).ok);
  assert.equal(c1.observe().resources.轨迹层数.value, 20);
  assert.equal(c1.observe().resources.封存轨迹层数.value, 0);
  assert.ok(c1.run([expire('爱弥斯轨迹'), execute('脱离战斗'), expire('爱弥斯非战斗等待4秒'), execute('进入战斗')]).ok);
  const h = c1.run([heavy]);
  assert.ok(h.ok);
  assert.ok(hasMod(hits(h.events[0])[0], '如金粉般洒落的初煦', 'critDamage', 3));
  assert.ok(!h.state.states.includes('即刻响应·辉芒'));
  assert.ok(h.state.resources.同步率.value >= 100);
  const c6 = createBattle({
    ...shell,
    sequence: 6,
    resources: { 同步率: 100, 轨迹层数: 30 },
    states: ['爱弥斯轨迹', '光翼共奏之时'],
  });
  const r = c6.run([skill]);
  assert.ok(r.ok);
  const special = rupture(r.events[0]);
  assert.equal(special.length, 5);
  assert.deepEqual(
    special.map(e => Math.round((e.rateMultiplier ?? 0) * 10) / 10),
    [2.6, 2.8, 3, 3.2, 3.4],
  );
  assert.ok(special.every(e => e.fixedCrit?.critDamage === 2.75 && e.fixedCrit.critRate === 0.8));
  assert.equal(r.state.resources.光翼震谐倍率层数.value, 5);
  assert.ok(r.state.buffs.some(e => e.source === '于无垠电子海间轻舞'));
  assert.ok(c6.run([expire('光翼震谐倍率提升')]).ok);
  assert.equal(c6.observe().resources.光翼震谐倍率层数.value, 0);

  const c3 = createBattle({
    ...shell,
    sequence: 3,
    states: ['星辉破界而来·于此释放', '即刻响应'],
    resources: { 共鸣率: 4 },
  });
  const f = c3.run([heavy, ult]);
  assert.ok(f.ok);
  assert.equal(f.state.resources.星与星之间.value, 3);
  assert.equal(hits(f.events[1])[0].damageId, 12101202013);
  assert.ok(hasMod(hits(f.events[1])[0], '星与星之间', 'amplification', 0.25));
});

test('装备窗口只由实际自身震谐偏移或聚爆附加触发，首位收益限爱弥斯', () => {
  const b = prepareTemplate(1210);
  assert.ok(b);
  for (let rank = 1; rank <= 5; ++rank) {
    const effect = 永远的启明星(rank).effects[0];
    assert.equal(effect.stats[0].value, [0.32, 0.4, 0.48, 0.56, 0.64][rank - 1]);
    assert.equal(effect.stats[1].value, -[0.1, 0.15, 0.2, 0.25, 0.3][rank - 1]);
  }
  assert.equal(长路启航之星(4), undefined);
  assert.equal(辛吉勒姆(5, 1102).lead.length, 0);
  for (const resonanceMode of ['震谐', '集谐']) {
    const t = startTeam(
      [
        { character: 1509, resonanceMode, equipment: { sonata: 长路启航之星(5) } },
        { character: 1503 },
        { character: 1102 },
      ],
      id => ({ model: id === 1509 ? lynae : id === 1102 ? sanhua : verina }),
    );
    // A normal swap then Intro produces an actual shift, even if no target marker was initially present.
    assert.ok(t.swap(1503, 'normal').ok && t.swap(1509, 'intro').ok);
    const r = t.act(basic);
    assert.ok(r.ok);
    assert.equal(
      hits(r.events).some(h => hasMod(h, '长路启航之星', 'critRate', 0.2)),
      resonanceMode === '震谐',
    );
  }
  const a = createBattle({ character: 1210 });
  const before = a.run([heavy]);
  assert.ok(before.ok);
  assert.ok(!hits(before.events[0]).some(h => hasMod(h, '永远的启明星', 'defenseIgnore', 0.32)));
  const after = a.run([skill, basic, basic, basic, ult]);
  assert.ok(after.ok);
  assert.ok(hits(after.events[4]).some(h => hasMod(h, '永远的启明星', 'defenseIgnore', 0.32)));
  assert.ok(hits(after.events[4]).some(h => hasMod(h, '辛吉勒姆', 'liberationBonus', 0.25)));
  assert.ok(a.run([expire('永远的启明星'), expire('长路启航之星')]).ok);
  const follow = a.run([heavy]);
  assert.ok(follow.ok);
  assert.ok(hits(follow.events[0]).every(h => !hasMod(h, '永远的启明星', 'defenseIgnore', 0.32)));
  const echo = a.run([execute('辛吉勒姆')]);
  assert.ok(echo.ok);
  assert.deepEqual(
    echo.events[0].filter(e => e.type === 'echoHit').map(e => e.damageId),
    [28003701, 28003702],
  );
  const f = createBattle({ character: 1210, resonanceMode: '聚爆' });
  assert.ok(hits(f.run([heavy]).events[0]).some(h => hasMod(h, '永远的启明星', 'defenseIgnore', 0.32)));
});

test('公开工具两模态默认模板、逐槽贡献、首位去重、伤害与拒绝', async () => {
  const tool = combatTool(toolText('zh'));
  const initial = await tool.execute({ character: 1210 });
  assert.equal(initial.build?.source, 'template');
  assert.equal(initial.state.resonanceMode, '震谐');
  assert.ok(initial.catalog?.some(e => e.action === '普攻·机兵第3段' && e.trigger === 'hit'));
  const b = prepareTemplate(1210);
  assert.ok(b);
  assert.deepEqual(b.panel.sets, { 27: 5 });
  assert.equal(b.panel.stats.攻击, 2021);
  assert.equal(b.panel.stats.暴击, 77.8);
  assert.equal(b.panel.stats.暴击伤害, 275);
  assert.equal(b.panel.stats.热熔伤害加成, 82);
  assert.equal(b.panel.stats.共鸣解放伤害加成, 17.2);
  assert.deepEqual(b.panel.leadBonuses, [{ stat: '共鸣解放伤害加成', value: 25 }]);
  assert.deepEqual(b.panel.excluded, []);
  assert.deepEqual(
    templateCharacter(1210)?.echoes.items.map(e => e.cost),
    [4, 3, 3, 1, 1],
  );
  const contributions = (slot: number) =>
    b.panel.contributions.filter(c => c.source === `echo:${slot}`).map(c => [c.stat, c.value, c.unit]);
  assert.deepEqual(contributions(1), [
    ['暴击伤害', 44, 'percent'],
    ['攻击', 150, 'flat'],
    ['暴击', 8.1, 'percent'],
    ['暴击伤害', 16.2, 'percent'],
  ]);
  for (const slot of [2, 3])
    assert.deepEqual(contributions(slot), [
      ['热熔伤害加成', 30, 'percent'],
      ['攻击', 100, 'flat'],
      ['暴击', 8.1, 'percent'],
      ['暴击伤害', 16.2, 'percent'],
      ['共鸣解放伤害加成', 8.6, 'percent'],
    ]);
  for (const slot of [4, 5])
    assert.deepEqual(contributions(slot), [
      ['攻击', 18, 'percent'],
      ['生命', 2280, 'flat'],
      ['暴击', 8.1, 'percent'],
      ['暴击伤害', 16.2, 'percent'],
      ['攻击', 8.6, 'percent'],
    ]);
  for (const resonanceMode of ['震谐', '聚爆']) {
    const r = await tool.execute({ character: 1210, resonanceMode, active: false, steps: loop });
    assert.ok(r.ok);
    assert.equal(r.state.resonanceMode, resonanceMode);
    assert.equal(r.damage?.unresolved.length, 0);
    assert.ok(r.estimates.length > 0);
    assert.equal(r.state.resources.同步率.confidence, 'confirmed');
    assert.ok(
      Math.abs((r.damage?.totalExpected ?? 0) - (resonanceMode === '震谐' ? 510548.3611731639 : 495043.5486525986)) <
        1e-6,
    );
    assert.equal(r.damage?.additional.length, resonanceMode === '震谐' ? 20 : 2);
    const wrong = await tool.execute({
      character: 1210,
      resonanceMode,
      steps: [execute(`共鸣模态·${resonanceMode === '震谐' ? '聚爆' : '震谐'}`)],
    });
    assert.ok(!wrong.ok);
    assert.equal(wrong.state.resonanceMode, resonanceMode);
    const rejected = await tool.execute({
      character: 1210,
      resonanceMode,
      states: ['光翼共奏之时'],
      steps: [execute('光翼共奏·降临')],
    });
    assert.ok(!rejected.ok);
  }
  const s6 = createBattle({ ...shell, sequence: 6, states: ['光翼共奏之时'], resources: { 同步率: 100 } });
  const r = s6.run([skill]);
  const damage = settleCharacterDamage(1210, r.events);
  assert.equal(damage.additional.length, 5);
  assert.ok(damage.additional.every(d => d.damage && Math.abs(d.damage.expected / d.damage.nonCrit - 2.4) < 1e-9));
});

test('五链致命伤害显式事件触发团队护盾和恢复回能，两次触发间隔独立', () => {
  const event = { type: 'damageTaken', protection: 'lethal' } as const;
  const cold = createBattle({ ...shell, sequence: 4 });
  assert.ok(!cold.run([event]).ok);
  const t = createTeam([
    { ...shell, sequence: 5, resources: { resonance: 0 } },
    { character: 1509 },
    { character: 1209 },
  ]);
  const proc = t.act(event);
  assert.ok(proc.ok);
  assert.equal(t.trace.flatMap(step => step.events).filter(e => e.type === 'shield').length, 3);
  assert.ok(t.observe(1210).states.includes('二维电子幽灵'));
  assert.ok(!t.act(basic).ok);
  assert.ok(t.swap(1509, 'normal').ok);
  assert.ok(t.expire(1210, '二维电子幽灵').ok);
  assert.equal(t.observe(1210).resources.resonance.value, 30);
  assert.ok(t.swap(1210, 'normal').ok);
  assert.ok(!t.act(event).ok);
});

test('专武装配迅刀合成角色时，集谐与手填目标条件不触发，实际震谐才触发', () => {
  const sword: CharacterModel = {
    ...sanhua,
    resonanceModes: ['震谐', '集谐'],
    onCast: (a, s) =>
      a.input === 'dodge' ? { tuneShift: s.resonanceMode === '震谐' ? '震谐·偏移' : '集谐·偏移' } : {},
  };
  for (const resonanceMode of ['震谐', '集谐']) {
    const t = startTeam(
      [
        { character: 1102, resonanceMode, equipment: { weapon: 永远的启明星(1) }, targetStates: ['震谐·偏移'] },
        { character: 1503 },
        { character: 1210 },
      ],
      id => ({ model: id === 1210 ? aemeath : id === 1102 ? sword : verina }),
    );
    const cold = t.act(ult);
    assert.ok(cold.ok);
    assert.ok(hits(cold.events).every(h => !hasMod(h, '永远的启明星', 'defenseIgnore', 0.32)));
    assert.ok(t.act(input('dodge')).ok);
    const triggered = t.trace.flatMap(s => s.events).filter(e => e.type === 'equipment' && e.source === '永远的启明星');
    assert.equal(triggered.length > 0, resonanceMode === '震谐');
  }
});

test('普通切入自动第二段与第四段前后取消的资源、标记和光翼资格', () => {
  for (const mech of [false, true]) {
    const b = createBattle({ ...shell, active: false, states: mech ? ['机兵形态'] : [] });
    const entry = b.run([input('swapIn')]);
    assert.ok(entry.ok);
    assert.equal(hits(entry.events[0])[0].damageId, mech ? 1210200201 : 1210100201);
    assert.equal(entry.state.resources.同步率.value, mech ? 10 : 6);
    assert.equal(entry.state.inputs.basicAttack, `普攻·${mech ? '机兵' : '爱弥斯'}第3段`);
    assert.ok(b.run([basic]).ok);
    const cancel = b.run([execute(`普攻·${mech ? '机兵' : '爱弥斯'}第4段·末击前取消`)]);
    assert.ok(cancel.ok);
    assert.equal(hits(cancel.events[0]).length, mech ? 1 : 5);
    assert.equal(cancel.state.resources.同步率.value, mech ? 35 : 28);
    assert.ok(cancel.state.states.includes('光翼共奏之时'));
    assert.equal(cancel.state.estimatedInputs.resonanceSkill, '同步率');
    assert.ok(!b.run([execute(`光翼共奏·${mech ? '登台' : '降临'}`)]).ok);

    const noHit = createBattle({
      ...shell,
      resources: { 同步率: 100 },
      states: ['爱弥斯普攻第4段待用', ...(mech ? ['机兵形态'] : [])],
    });
    const early = noHit.run([execute(`普攻·${mech ? '机兵' : '爱弥斯'}第4段·命中前取消`)]);
    assert.ok(early.ok);
    assert.equal(hits(early.events[0]).length, 0);
    assert.equal(early.state.resources.同步率.value, 100);
    assert.ok(!early.state.debuffs.includes('震谐·偏移'));
    assert.ok(noHit.run([skill]).ok);
  }
});

test('公开工具实际处决响应、聚爆自动引爆补层、声骸换装与双模态估测拒绝', async () => {
  const tool = combatTool(toolText('zh'));
  const tuneReplay = await tool.execute({
    character: 1210,
    steps: [basic, basic, basic, full, tune, basic],
  });
  assert.ok(tuneReplay.ok);
  assert.ok(
    tuneReplay.damage?.additional.some(d => d.event.type === 'tuneRuptureDamage' && d.event.damageId === 121099004),
  );
  assert.equal(tuneReplay.state.resources.轨迹层数.value, 10);
  const burstReplay = await tool.execute({
    character: 1210,
    resonanceMode: '聚爆',
    targetStacks: { 聚爆效应: 5 },
    steps: [basic, basic, basic],
  });
  assert.ok(burstReplay.ok);
  assert.equal(burstReplay.state.targetStacks?.聚爆效应.stacks, 1);
  assert.equal(burstReplay.state.resources.轨迹层数.value, 2);
  assert.equal(burstReplay.damage?.additional[0].event.type, 'fusionBurstDamage');
  assert.equal(burstReplay.damage?.unresolved.length, 0);
  const swap = await tool.execute({
    character: 1210,
    compareEcho: { slot: 2, sonataId: 2 },
    steps: [basic, basic, basic, ult],
  });
  assert.ok(swap.ok && swap.comparison);
});
