import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, settleCharacterDamage, type Input } from '../../../index.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';

const inputs = (...keys: Input[]) => keys.map(input => ({ type: 'input' as const, input }));

test('视频 2:37–2:47：五段普攻累计估测 32，变奏 30，消耗后保留估测来源', () => {
  const b = createBattle({ character: 1404, sequence: 0 });
  const r = b.run(inputs('basicAttack', 'basicAttack', 'basicAttack', 'basicAttack', 'basicAttack'));
  assert.ok(r.ok);
  assert.equal(r.state.resources.破阵值.value, 32);
  assert.equal(r.state.resources.破阵值.confidence, 'estimated');
  assert.deepEqual(
    r.estimates.map(e => e.amount),
    [3, 2, 6, 5, 16],
  );
  assert.equal(r.events.flat().filter(e => e.type === 'hit').length, 18);
  assert.equal(b.observe().estimatedInputs.liberation, '破阵值');
  const failed = b.execute('苍躣八荒·谋定');
  assert.equal(failed.ok, false);
  assert.ok('estimatedResource' in failed);
  assert.equal(failed.estimatedResource, '破阵值');
  const skill = b.input('resonanceSkill');
  assert.ok(skill.ok);
  assert.equal(skill.action, '枪扫风定·强化');
  assert.equal(b.observe().resources.破阵值.value, 2);
  assert.equal(b.observe().resources.破阵值.confidence, 'estimated');
  assert.ok(b.assumeStateExpired('破阵值').ok);
  assert.ok(b.assumeStateExpired('破阵值').ok);
  assert.equal(b.observe().resources.破阵值.confidence, 'confirmed');
  assert.ok(b.input('swapOut').ok);
  assert.ok(b.input('intro').ok);
  assert.equal(b.observe().resources.破阵值.value, 30);
  assert.equal(b.record().estimates.length, 5);
});

test('视频 3:45–4:05：谋定无伤害；后动三击、消耗 30，破阵内战技不消耗', () => {
  for (const value of [29, 30, 60]) {
    const b = createBattle({ character: 1404, sequence: 0, resources: { 破阵值: value } });
    const result = b.input('liberation');
    assert.ok(result.ok);
    assert.equal(result.action, value < 30 ? '苍躣八荒·谋定' : '苍躣八荒·后动');
    assert.equal(result.events.filter(e => e.type === 'hit').length, value < 30 ? 0 : 3);
    assert.deepEqual(b.observe().states, ['破阵状态']);
    const remaining = value < 30 ? value : value - 30;
    assert.equal(b.observe().resources.破阵值.value, remaining);
    const skill = b.input('resonanceSkill');
    assert.ok(skill.ok);
    assert.equal(skill.action, '枪扫风定·强化');
    assert.equal(b.observe().resources.破阵值.value, remaining);
    assert.equal(b.input('resonanceSkill').ok, false);
    const chain = b.run(inputs('basicAttack', 'heavyAttack', 'basicAttack', 'dodge', 'basicAttack'));
    assert.ok(chain.ok);
    assert.deepEqual(
      chain.events.map(events => events.find(e => e.type === 'cast')?.action),
      ['破阵之枪第一段', '破阵之枪第二段', '破阵之枪第三段', '闪避', '破阵之枪第一段'],
    );
    assert.equal(chain.events.flat().filter(e => e.type === 'hit' && e.damageType === 'heavy').length, 32);
    assert.ok(b.assumeStateExpired('破阵状态').ok);
    assert.equal(b.observe().inputs.basicAttack, '普攻第一段');
  }
});

test('一、二、六链同时生效；后动消耗锐意之势，第二次战技仍受冷却约束', () => {
  const b = createBattle({ character: 1404, sequence: 6, active: false });
  assert.ok(b.input('intro').ok);
  assert.equal(b.observe().resources.破阵值.value, 60);
  assert.equal(b.observe().resources.锐意之势.value, 1);
  assert.ok(b.input('resonanceSkill').ok);
  assert.equal(b.observe().resources.破阵值.value, 45);
  assert.equal(b.observe().resources.锐意之势.value, 2);
  assert.ok(b.input('resonanceSkill').ok);
  assert.equal(b.observe().resources.破阵值.value, 30);
  assert.equal(b.input('resonanceSkill').ok, false);
  const liberation = b.input('liberation');
  assert.ok(liberation.ok);
  assert.deepEqual(
    liberation.events.flatMap(e => (e.type === 'hit' ? [e.damageId] : [])),
    [1404302021, 1404302022, 1404302023],
  );
  assert.equal(b.observe().resources.锐意之势.value, 0);
  assert.equal(b.observe().resources.破阵值.value, 0);
  assert.ok(b.assumeCooldownReady('resonanceSkill').ok);
  assert.ok(b.input('resonanceSkill').ok);
});

test('克己只随指定队友重击触发，归忌炎结算，两次上限和一秒冷却', () => {
  const t = createTeam([{ character: 1404 }, { character: 1604 }, { character: 1102 }]);
  assert.ok(t.swap(1604, 'intro').ok);
  const hits = () =>
    t.trace
      .filter(s => s.character === 1404)
      .flatMap(s => s.events)
      .filter(e => e.type === 'outroHit');
  assert.ok(t.act({ type: 'input', input: 'basicAttack' }).ok);
  assert.equal(hits().length, 0);
  assert.ok(t.act({ type: 'input', input: 'heavyAttack' }).ok);
  assert.equal(hits().length, 1);
  assert.ok(t.act({ type: 'input', input: 'heavyAttack' }).ok);
  assert.equal(hits().length, 1);
  assert.ok(t.ready(1404, '克己').ok);
  assert.ok(t.act({ type: 'input', input: 'heavyAttack' }).ok);
  assert.equal(hits().length, 2);
  assert.ok(t.ready(1404, '克己').ok);
  assert.ok(t.act({ type: 'input', input: 'heavyAttack' }).ok);
  assert.equal(hits().length, 2);
  const damage = settleCharacterDamage(
    1404,
    t.trace.filter(s => s.character === 1404).map(s => s.events),
  );
  assert.equal(damage.unresolved.length, 0);
  assert.equal(damage.hits.length, 2);
});

test('wuwa_combat 默认模板逐槽贡献、装备增益去重以及变奏后动回放', async () => {
  const tool = combatTool(toolText('zh'));
  const query = await tool.execute({ character: 1404 });
  assert.equal(query.build?.source, 'template');
  assert.equal(query.build?.sequence, 0);
  assert.deepEqual(
    query.build?.slots?.map(s => s.cost),
    [4, 3, 3, 1, 1],
  );
  assert.equal(query.build?.panel.stats.暴击, 75.5);
  assert.equal(query.build?.panel.stats.暴击伤害, 279.6);
  assert.equal(query.build?.panel.stats.攻击, 2041);
  assert.equal(query.build?.panel.stats.气动伤害加成, 82);
  assert.equal(query.build?.panel.stats.重击伤害加成, 17.2);
  assert.deepEqual(query.build?.panel.excluded, []);
  const result = await tool.execute({
    character: 1404,
    active: false,
    steps: [
      ...inputs('intro', 'liberation', 'basicAttack', 'resonanceSkill'),
      { type: 'execute', action: '梦魇·飞廉之猩' },
    ],
  });
  assert.ok(result.ok);
  assert.equal(result.damage?.unresolved.length, 0);
  assert.equal(result.damage?.hits.length, 22);
  const hit = result.damage?.hits[1];
  assert.ok(hit);
  assert.equal(hit.event.modifiers.filter(m => m.source === '梦魇·飞廉之猩' && m.stat === 'aeroBonus').length, 1);
  assert.equal(hit.event.modifiers.find(m => m.source === '苍鳞千嶂')?.value, 0.48);
  assert.equal(hit.event.modifiers.find(m => m.source === '啸谷长风')?.value, 0.3);
  assert.ok(Math.abs((hit.input.bonus ?? 0) - 2.012) < 1e-9);
  assert.ok((result.damage?.totalExpected ?? 0) > 0);
});

test('固有技能逐击生效，装备叠层按施放，显式到期后失效', () => {
  const b = createBattle({ character: 1404, active: false });
  const intro = b.input('intro');
  assert.ok(intro.ok);
  const first = intro.events.find(e => e.type === 'hit');
  assert.ok(first);
  assert.ok(first.modifiers.some(m => m.source === '垂天平澜'));
  assert.ok(!first.modifiers.some(m => m.source === '蕴风集流'));
  assert.ok(!first.modifiers.some(m => m.stat === 'heavyBonus'));
  assert.ok(b.input('liberation').ok);
  const lance = b.input('basicAttack');
  assert.ok(lance.ok);
  const hit = lance.events.find(e => e.type === 'hit');
  assert.ok(hit);
  assert.ok(hit.modifiers.some(m => m.source === '蕴风集流' && m.value === 0.12));
  assert.ok(hit.modifiers.some(m => m.source === '苍鳞千嶂' && m.value === 0.48));
  assert.ok(b.assumeStateExpired('苍鳞千嶂').ok);
  assert.ok(b.assumeStateExpired('啸谷长风').ok);
  assert.ok(b.assumeStateExpired('蕴风集流').ok);
  const next = b.input('basicAttack');
  assert.ok(next.ok);
  const hits = next.events.filter(e => e.type === 'hit');
  assert.ok(!hits[0].modifiers.some(m => m.source === '蕴风集流'));
  assert.ok(hits[1].modifiers.some(m => m.source === '蕴风集流'));
  assert.ok(hits.every(h => !h.modifiers.some(m => ['苍鳞千嶂', '啸谷长风'].includes(m.source))));
});

test('估测值在两次确定变奏封顶后恢复确定，历史保留', () => {
  const b = createBattle({ character: 1404, sequence: 0 });
  assert.ok(b.input('basicAttack').ok);
  for (let i = 0; i < 2; i++) {
    assert.ok(b.input('swapOut').ok);
    assert.ok(b.input('intro').ok);
  }
  assert.deepEqual(b.observe().resources.破阵值, { value: 60, max: 60, confidence: 'confirmed' });
  assert.equal(b.record().estimates.length, 1);
});

test('重击期间按住或松手的派生以及低空战技后长空不坠', () => {
  const b = createBattle({ character: 1404, sequence: 0, stamina: 55 });
  assert.ok(b.input('heavyAttack').ok);
  assert.equal(b.observe().inputs.heavyAttack, '凌空击');
  assert.equal(b.observe().inputs.basicAttack, '潜渊斩');
  assert.ok(b.input('heavyAttack').ok);
  assert.equal(b.observe().inputs.basicAttack, '长空不坠');
  const airSkill = b.input('resonanceSkill');
  assert.ok(airSkill.ok);
  assert.equal(airSkill.action, '空中枪扫风定');
  assert.ok(b.input('basicAttack').ok);
  assert.equal(b.observe().inputs.basicAttack, '空中攻击');
  assert.ok(b.input('basicAttack').ok);
  assert.equal(b.observe().stamina, 0);
  assert.equal(b.observe().inputs.basicAttack, '空中攻击追击');
});

test('破阵之枪逐击时点标注视频估测，显式回放覆盖时保留八击和回能', async () => {
  const tool = combatTool(toolText('zh'));
  const base = { character: 1404, states: ['破阵状态'] };
  const initial = await tool.execute(base);
  assert.deepEqual(
    initial.timingCatalog?.map(t => t.action),
    ['破阵之枪第一段', '破阵之枪第二段', '破阵之枪第三段'],
  );
  assert.ok(initial.timingCatalog?.every(t => t.confidence === 'estimated' && t.offsetsMs.length === 8));
  const result = await tool.execute({ ...base, steps: inputs('basicAttack', 'basicAttack', 'heavyAttack') });
  assert.ok(result.ok);
  assert.deepEqual(result.assumptions, []);
  for (const step of result.trace) {
    assert.deepEqual(
      step.hits?.map(h => h.offsetMs),
      [0, 133, 233, 367, 500, 767, 933, 1033],
    );
    assert.deepEqual(step.hitTiming, {
      confidence: 'estimated',
      source: 'https://www.bilibili.com/video/BV1hFydY4Edm/?t=357',
      offsetsMs: step.hits?.map(e => e.offsetMs),
    });
  }
  const explicit = await tool.execute({
    ...base,
    steps: inputs('basicAttack', 'basicAttack', 'heavyAttack').map(c => ({ ...c, hitOffsetsMs: Array(8).fill(0) })),
  });
  assert.ok(explicit.ok);
  assert.equal(explicit.damage?.totalExpected, result.damage?.totalExpected);
  assert.deepEqual(explicit.state.resources, result.state.resources);
  assert.deepEqual(explicit.trace[0].hitTiming, { confidence: 'provided', offsetsMs: Array(8).fill(0) });
  assert.equal(explicit.assumptions.length, 3);
});

test('克己在同一招第二次触发后耗尽次数', () => {
  const t = createTeam([{ character: 1404 }, { character: 1503, resources: { 光合能量: 2 } }, { character: 1204 }]);
  assert.ok(t.swap(1503, 'intro').ok);
  assert.ok(t.act(inputs('land')[0]).ok);
  assert.ok(t.act({ ...inputs('heavyAttack')[0], hitOffsetsMs: [0, 1000] }).ok);
  const hits = t.trace.flatMap(s => s.events).filter(e => e.type === 'outroHit');
  assert.deepEqual(
    hits.map(h => h.offsetMs),
    [0, 1000],
  );
  assert.equal(t.observe(1503).coordinatedOutro, undefined);
});
