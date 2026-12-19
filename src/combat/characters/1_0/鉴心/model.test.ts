import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, prepareTemplate, settleCharacterDamage } from '../../../index.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';

const character = 1405;
const full = { 气: 120 };
const hits = (events: readonly { type: string }[]) => events.filter(e => e.type === 'hit');

test('变奏、四段普攻、战技两次回气后封顶，满气消耗清空估测', () => {
  const b = createBattle({ character, sequence: 0, active: false });
  assert.ok(b.input('intro').ok);
  for (const count of [1, 3, 4, 1]) {
    const r = b.input('basicAttack');
    assert.ok(r.ok);
    assert.equal(hits(r.events).length, count);
  }
  const skill = b.input('resonanceSkill');
  assert.ok(skill.ok);
  assert.equal(skill.events.filter(e => e.type === 'resource' && e.resource === '气').length, 2);
  assert.equal(b.observe().resources.气.value, 120);
  assert.equal(b.observe().resources.气.confidence, 'estimated');
  assert.equal(b.observe().estimatedInputs.heavyAttack, '气');
  const before = b.observe();
  assert.equal(b.execute('重击').ok, false);
  assert.deepEqual(b.observe(), before);
  const channel = b.input('heavyAttack');
  assert.ok(channel.ok);
  assert.equal(channel.action, '混元气旋·大周天·外');
  assert.equal(hits(channel.events).length, 22);
  assert.deepEqual(b.observe().resources.气, { value: 0, max: 120, confidence: 'confirmed' });
  assert.equal(b.record().estimates.length, 7);
});

test('静气循行施放回复、主动松手、格挡和三链自然结束，冷却只花一次', () => {
  for (const sequence of [0, 3]) {
    const b = createBattle({ character, sequence });
    assert.ok(b.execute('静气循行').ok);
    assert.equal(b.observe().resources.气.value, (9 * 120) / 41);
    assert.ok(b.observe().states.includes('架势姿态'));
    assert.equal(b.input('basicAttack').ok, false);
    const end = b.assumeStateExpired('架势姿态');
    assert.ok(end.ok);
    assert.deepEqual(
      end.events.flatMap(e => (e.type === 'hit' ? [e.damageId] : [])),
      [sequence >= 3 ? 1405022001 : 1405023001],
    );
    assert.equal(b.observe().resources.气.value, (14 * 120) / 41);
    assert.ok(!b.observe().states.includes('架势姿态'));
  }
  for (const action of ['降气反击', '行气反击']) {
    const b = createBattle({ character, sequence: 0 });
    assert.ok(b.execute('静气循行').ok);
    assert.ok(b.execute(action).ok);
    assert.deepEqual(b.observe().cooldowns, ['resonanceSkill']);
    assert.equal(b.input('resonanceSkill').ok, false);
  }
  const b = createBattle({ character, sequence: 0 });
  assert.ok(b.execute('静气循行').ok);
  assert.ok(b.input('swapOut').ok);
  assert.ok(b.input('swapIn').ok);
  assert.ok(b.observe().states.includes('架势姿态'));
  assert.ok(b.input('resonanceSkill').ok);
});

test('普通切入和闪避反击接普攻第三段，空中攻击消耗耐力', () => {
  const b = createBattle({ character, sequence: 0, active: false, stamina: 30 });
  const entry = b.input('swapIn');
  assert.ok(entry.ok);
  assert.equal(hits(entry.events).length, 3);
  assert.equal(b.observe().inputs.basicAttack, '普攻第三段');
  assert.ok(b.assumeDodgeSuccess().ok);
  assert.ok(b.input('basicAttack').ok);
  assert.equal(b.observe().inputs.basicAttack, '普攻第三段');
  assert.ok(b.input('jump').ok);
  assert.ok(b.input('basicAttack').ok);
  assert.equal(b.observe().stamina, 0);
  assert.equal(b.input('heavyAttack').ok, false);
});

test('分段运气：累计命中、盾量和释放边界，显式跳数在阶段范围内', () => {
  const setup = prepareTemplate(character);
  assert.ok(setup);
  for (const [stage, count, shields, flat, ratio] of [
    ['未达小周天', 1, 2, 831, 0.3583],
    ['小周天', 10, 3, 1662, 0.7166],
    ['大周天·内', 19, 4, 3325, 1.4333],
    ['大周天·外', 22, 5, 5539, 2.3878],
  ] as const) {
    const b = createBattle({ character, resources: full });
    const r = b.execute(`混元气旋·${stage}`);
    assert.ok(r.ok);
    assert.equal(hits(r.events).length, count);
    const shield = r.events.filter(e => e.type === 'shield');
    assert.equal(shield.length, shields);
    const amount = shield.at(-1)?.amount;
    assert.ok(amount !== undefined);
    assert.ok(Math.abs(amount - (flat + setup.setup.attack * ratio) * 1.2) < 1e-6);
    assert.ok(b.assumePeriodicTick().ok);
    assert.ok(b.assumeStateExpired('混元气旋护盾').ok);
    assert.equal(b.assumePeriodicTick().ok, false);
  }
  const b = createBattle({ character, resources: full });
  const bad = b.run([{ type: 'execute', action: '混元气旋·小周天', holdHits: 16 }]);
  assert.equal(bad.ok, false);
  assert.equal(b.observe().resources.气.value, 120);
  const r = b.run([{ type: 'execute', action: '混元气旋·小周天', holdHits: 12 }]);
  assert.ok(r.ok);
  assert.equal(hits(r.events[0]).length, 14);
  assert.equal(settleCharacterDamage(character, r.events).unresolved.length, 0);
});

test('一链回气、二链冷却、四链解放增伤、六链强化反击条件及共鸣回能', () => {
  const s1 = createBattle({ character, sequence: 1, active: false });
  assert.ok(s1.input('intro').ok);
  const before = s1.observe().resources.气.value;
  assert.ok(s1.input('basicAttack').ok);
  assert.ok(Math.abs(s1.observe().resources.气.value - before - (4 * 120) / 41) < 1e-9);
  assert.ok(s1.assumeStateExpired('林间青枝').ok);
  const next = s1.observe().resources.气.value;
  assert.ok(s1.input('basicAttack').ok);
  assert.ok(Math.abs(s1.observe().resources.气.value - next - (3.5 * 120) / 41) < 1e-9);
  const b = createBattle({ character, sequence: 6, resources: full, passives: ['形释无极'] });
  assert.equal(b.execute('特殊行气反击').ok, false);
  assert.ok(b.input('resonanceSkill').ok);
  assert.ok(b.execute('混元气旋·未达小周天').ok);
  assert.equal(b.observe().inputs.resonanceSkill, '特殊行气反击');
  const special = b.input('resonanceSkill');
  assert.ok(special.ok);
  assert.deepEqual(
    special.events.flatMap(e => (e.type === 'hit' ? [e.attackMultiplier] : [])),
    [5.5667],
  );
  const energy = special.events.find(e => e.type === 'resource' && e.kind === 'hit');
  assert.ok(energy?.type === 'resource');
  assert.equal(energy.base, 15.61);
  assert.ok(!b.observe().states.includes('特殊行气反击'));
  assert.equal(b.input('resonanceSkill').ok, false);
  const r = b.input('liberation');
  assert.ok(r.ok);
  assert.equal(hits(r.events).length, 16);
  const first = r.events.find(e => e.type === 'hit');
  assert.ok(first);
  assert.equal(
    first.modifiers.filter(m => m.stat === 'liberationBonus').reduce((n, m) => n + m.value, 0),
    1,
  );
  const s0 = createBattle({ character, sequence: 0, resources: full });
  assert.ok(s0.execute('混元气旋·未达小周天').ok);
  assert.equal(s0.execute('特殊行气反击').ok, false);
  const fullChannel = createBattle({ character, sequence: 6, resources: full });
  assert.ok(fullChannel.input('heavyAttack').ok);
  assert.equal(fullChannel.execute('特殊行气反击').ok, false);
});

test('延奏只加深下一人解放且切出失效，后台盾治疗发给当前角色', () => {
  const team = createTeam([
    { character, resources: full },
    { character: 1604, hp: { current: 5000, max: 15000 } },
    { character: 1503 },
  ]);
  assert.ok(team.act({ type: 'input', input: 'heavyAttack' }).ok);
  assert.ok(team.swap(1604, 'intro').ok);
  assert.ok(team.observe(1604).received.some(e => e.source === '化境' && e.damageType === 'liberation'));
  const tick = team.tick(character);
  assert.ok(tick.ok);
  const heal = tick.events.find(e => e.type === 'healing');
  assert.ok(heal);
  assert.equal(heal.recipient, 1604);
  assert.ok(heal.amount && heal.amount > 0);
  assert.ok(heal.restored !== undefined);
  assert.equal(team.observe(1604).hp?.current, 5000 + heal.restored);
  const lib = team.act({ type: 'input', input: 'liberation' });
  assert.ok(lib.ok);
  assert.ok(lib.events.some(e => e.type === 'hit' && e.modifiers.some(m => m.source === '化境')));
  assert.ok(team.swap(1503, 'normal').ok);
  assert.ok(!team.observe(1604).received.some(e => e.source === '化境'));
  assert.ok(team.expire(character, '混元气旋护盾').ok);
  assert.equal(team.tick(character).ok, false);
});

test('wuwa_combat 默认模板逐槽、武器、套装、声骸及伤害结算', async () => {
  const t = combatTool(toolText('zh'));
  const initial = await t.execute({ character });
  assert.equal(initial.build?.source, 'template');
  assert.deepEqual(
    initial.build?.slots?.map(s => s.cost),
    [4, 3, 3, 1, 1],
  );
  assert.equal(initial.build?.panel.stats.暴击, 75.5);
  assert.equal(initial.build?.panel.stats.暴击伤害, 231);
  assert.equal(initial.build?.panel.stats.共鸣效率, 122.8);
  assert.equal(initial.build?.panel.stats.气动伤害加成, 60);
  assert.equal(initial.build?.panel.stats.共鸣解放伤害加成, 17.2);
  assert.equal(initial.build?.equipment.weapon?.source, '擎渊怒涛');
  assert.equal(initial.build?.equipment.sonata?.source, '轻云出月');
  assert.equal(initial.build?.equipment.echo?.source, '无常凶鹭');
  assert.ok(initial.catalog?.some(e => e.action === '降气反击' && e.method === 'gauge_reading'));
  const r = await t.execute({
    character,
    resources: full,
    steps: [
      { type: 'input', input: 'heavyAttack' },
      { type: 'input', input: 'liberation' },
      { type: 'execute', action: '无常凶鹭' },
    ],
  });
  assert.equal(r.ok, true);
  assert.equal(r.damage?.hits.length, 39);
  assert.equal(r.damage?.unresolved.length, 0);
  assert.ok(r.damage?.totalExpected);
});

test('长按战技的释放不重复触发莫特斐一链协同，普通短按仍触发', () => {
  const team = createTeam([
    { character, sequence: 2 },
    { character: 1204, sequence: 1, states: ['浮翼狂想'] },
    { character: 1503 },
  ]);
  const before = team.trace.length;
  assert.ok(team.act({ type: 'execute', action: '静气循行' }).ok);
  const first = team
    .traceSince(before)
    .filter(e => e.character === 1204)
    .flatMap(e => e.events);
  assert.equal(hits(first).length, 2);
  assert.ok(team.ready(1204, '加强音').ok);
  const second = team.trace.length;
  assert.ok(team.act({ type: 'input', input: 'resonanceSkill' }).ok);
  assert.equal(
    hits(
      team
        .traceSince(second)
        .filter(e => e.character === 1204)
        .flatMap(e => e.events),
    ).length,
    0,
  );
  const third = team.trace.length;
  assert.ok(team.act({ type: 'input', input: 'resonanceSkill' }).ok);
  assert.equal(
    hits(
      team
        .traceSince(third)
        .filter(e => e.character === 1204)
        .flatMap(e => e.events),
    ).length,
    2,
  );
});

test('运气受击或切人中断不打终结技、不刷新盾，六链也不能强化反击', () => {
  for (const [stage, count, shields] of [
    ['未达小周天', 0, 1],
    ['小周天', 9, 2],
    ['大周天·内', 18, 3],
  ] as const) {
    const b = createBattle({ character, sequence: 6, resources: full });
    const r = b.execute(`混元气旋·${stage}·中断`);
    assert.ok(r.ok);
    assert.equal(hits(r.events).length, count);
    assert.equal(r.events.filter(e => e.type === 'shield').length, shields);
    assert.equal(b.observe().resources.气.value, 0);
    assert.equal(b.execute('特殊行气反击').ok, false);
    assert.ok(b.input('swapOut').ok);
    assert.ok(b.observe().states.includes('混元气旋护盾'));
  }
  const b = createBattle({ character, resources: full });
  const r = b.run([{ type: 'execute', action: '混元气旋·小周天·中断', holdHits: 12 }]);
  assert.ok(r.ok);
  assert.equal(hits(r.events[0]).length, 13);
  assert.equal(r.events[0].filter(e => e.type === 'shield').length, 2);
});

test('一链窗口期间空中攻击、闪避反击和空中切入回气翻倍，重击不翻倍', () => {
  const b = createBattle({ character, sequence: 1, states: ['林间青枝'] });
  assert.ok(b.input('jump').ok);
  assert.ok(b.input('basicAttack').ok);
  assert.equal(b.observe().resources.气.value, (4 * 120) / 41);
  assert.ok(b.assumeDodgeSuccess().ok);
  assert.ok(b.input('basicAttack').ok);
  assert.ok(Math.abs(b.observe().resources.气.value - (16 * 120) / 41) < 1e-9);
  const before = b.observe().resources.气.value;
  assert.ok(b.input('heavyAttack').ok);
  assert.ok(Math.abs(b.observe().resources.气.value - before - (3 * 120) / 41) < 1e-9);
  assert.ok(b.input('swapOut').ok);
  assert.ok(b.execute('空中切入').ok);
  assert.ok(Math.abs(b.observe().resources.气.value - before - (7 * 120) / 41) < 1e-9);
});
