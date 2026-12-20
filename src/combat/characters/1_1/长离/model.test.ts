import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, prepareTemplate, settleCharacterDamage, type BattleEvent, type Input } from '../../../index.ts';
import { changli } from './index.ts';
import { hitEnergy, rates } from './data.ts';

const id = 1205;
const input = (input: Input) => ({ type: 'input' as const, input });
const execute = (action: string) => ({ type: 'execute' as const, action });
const ready = (group: string) => ({ type: 'cooldownReady' as const, group });
const expire = (state: string) => ({ type: 'stateExpired' as const, state });
const hits = (events: readonly BattleEvent[]) => events.filter(event => event.type === 'hit');
const casts = (events: readonly BattleEvent[][]) =>
  events.flatMap(step => step.filter(event => event.type === 'cast').map(event => event.action));
const basic = input('basicAttack');
const skill = input('resonanceSkill');
const heavy = input('heavyAttack');
const jump = input('jump');
const burst = input('liberation');

test('长离根据心眼和地空位置选招，并按证据衔接重击和三四段', () => {
  const ground = createBattle({ character: id, sequence: 0 }).run([basic, basic, basic, basic, basic, basic]);
  assert.ok(ground.ok);
  assert.deepEqual(casts(ground.events), [
    '普攻第一段',
    '普攻第二段',
    '普攻第三段',
    '普攻第四段',
    '心眼·征',
    '普攻第一段',
  ]);
  assert.equal(ground.state.resources.离火.value, 1);
  assert.deepEqual(
    hits(ground.events[3]).map(hit => hit.damageId),
    [1205004001, 1205004002, 1205004002, 1205004002, 1205004002],
  );

  const air = createBattle({ character: id, sequence: 0, stamina: 100 }).run([
    jump,
    basic,
    basic,
    basic,
    basic,
    basic,
    basic,
    basic,
    basic,
    basic,
  ]);
  assert.ok(air.ok);
  assert.deepEqual(casts(air.events), [
    '起跳',
    '空中攻击第一段',
    '空中攻击第二段',
    '空中攻击第三段',
    '空中攻击第四段',
    '心眼·冲',
    '心眼·冲后空中重击',
    '普攻第三段',
    '普攻第四段',
    '心眼·征',
  ]);
  assert.equal(air.state.stamina, 50);
  assert.equal(air.state.resources.离火.value, 2);

  const lifted = createBattle({ character: id, sequence: 0 }).run([heavy, basic, basic, basic]);
  assert.ok(lifted.ok);
  assert.deepEqual(casts(lifted.events), ['重击', '空中攻击第三段', '空中攻击第四段', '心眼·冲']);
  const groundSkill = createBattle({ character: id, sequence: 0 }).run([skill, basic]);
  const jumpSkill = createBattle({ character: id, sequence: 0 }).run([skill, jump, basic]);
  const liftSkill = createBattle({ character: id, sequence: 0 }).run([skill, heavy, basic]);
  assert.deepEqual(casts(groundSkill.events), ['心眼·劫', '心眼·征']);
  assert.equal(groundSkill.events[0].filter(e => e.type === 'state' || e.type === 'hit')[3].type, 'state');
  assert.deepEqual(casts(jumpSkill.events), ['心眼·劫', '跳跃·心眼·冲', '心眼·冲后空中重击']);
  assert.deepEqual(casts(liftSkill.events), ['心眼·劫', '重击', '心眼·冲']);
  const cut = createBattle({ character: id, sequence: 0 }).run([execute('心眼·劫（空中闪避取消）'), basic]);
  assert.ok(cut.ok);
  assert.deepEqual(
    hits(cut.events[0]).map(hit => hit.damageId),
    hits(groundSkill.events[0])
      .slice(0, 3)
      .map(hit => hit.damageId),
  );
  assert.deepEqual(casts(cut.events).slice(1), ['心眼·冲']);

  const dodged = createBattle({ character: id, sequence: 0 }).run([{ type: 'dodgeSuccess' }, basic, basic]);
  assert.deepEqual(casts(dodged.events), ['闪避反击', '普攻第四段']);
  const airborneDodge = createBattle({ character: id, sequence: 0 }).run([jump, { type: 'dodgeSuccess' }, basic]);
  assert.deepEqual(casts(airborneDodge.events), ['起跳', '空中攻击第一段']);
  const sightDodge = createBattle({ character: id, sequence: 0, states: ['心眼'] }).run([
    { type: 'dodgeSuccess' },
    basic,
  ]);
  assert.deepEqual(casts(sightDodge.events), ['心眼·征']);
});

test('赫羽三相逐次恢复，非法出招不消耗次数、耐力和装备触发', () => {
  const battle = createBattle({ character: id });
  assert.equal(battle.observe().resources.赫羽三相次数.value, 2);
  const first = battle.run([skill]);
  assert.ok(first.ok);
  assert.deepEqual(
    first.events[0].filter(event => event.type === 'cooldown' && event.group === 'resonanceSkill'),
    [{ type: 'cooldown', group: 'resonanceSkill', seconds: 12, active: true }],
  );
  const second = battle.run([skill]);
  assert.ok(second.ok);
  assert.ok(!second.events[0].some(event => event.type === 'cooldown' && event.group === 'resonanceSkill'));
  const before = battle.observe();
  const failure = battle.run([skill]);
  assert.ok(!failure.ok);
  assert.deepEqual(failure.reason, {
    type: 'insufficient_resource',
    resource: '赫羽三相次数',
    current: 0,
    required: 1,
  });
  assert.deepEqual(battle.observe(), before);
  const recharge = battle.run([ready('resonanceSkill')]);
  assert.ok(recharge.ok);
  assert.equal(recharge.state.resources.赫羽三相次数.value, 1);
  assert.deepEqual(
    recharge.events[0].filter(event => event.type === 'cooldown').map(event => event.active),
    [false, true],
  );
  assert.ok(battle.run([skill]).ok, '仍在恢复的第二充能不会封锁已恢复的一次');
  assert.ok(battle.run([ready('resonanceSkill'), ready('resonanceSkill')]).ok);
  assert.ok(!battle.run([ready('resonanceSkill')]).ok);

  const low = createBattle({ character: id, stamina: 24 });
  const initial = low.observe();
  assert.ok(!low.run([heavy]).ok);
  assert.deepEqual(low.observe(), initial);
  assert.ok(!low.run([execute('心眼·征')]).ok);
  assert.deepEqual(low.observe(), initial);
  assert.ok(!low.run([execute('焚身以火')]).ok);
  assert.deepEqual(low.observe(), initial);
  assert.ok(!low.run([input('land')]).ok);
  assert.deepEqual(low.observe(), initial);
});

test('离火按首个派生命中入账，潜谋按施放时层数结算，焰羽只强化下一次焚身以火', () => {
  const replay = createBattle({ character: id, passives: ['潜谋', '散势'], resources: { 离火: 3 } }).run([
    skill,
    basic,
    heavy,
    burst,
    heavy,
  ]);
  assert.ok(replay.ok);
  assert.deepEqual(casts(replay.events), ['心眼·劫', '心眼·征', '焚身以火', '离火照丹心', '焚身以火']);
  const conquest = replay.events[1];
  const first = conquest.findIndex(event => event.type === 'hit');
  const gain = conquest.findIndex(event => event.type === 'resource' && event.resource === '离火');
  const second = conquest.findIndex((event, i) => i > first && event.type === 'hit');
  assert.ok(first < gain && gain < second);
  for (const hit of hits(conquest)) {
    assert.ok(Math.abs((hit.modifiers.find(m => m.source === '潜谋')?.value ?? 0) - 0.15) < 1e-10);
    assert.equal(hit.damageType, 'resonanceSkill');
  }
  const damage = settleCharacterDamage(id, replay.events);
  assert.equal(damage.unresolved.length, 0);
  const [plain] = damage.hits.filter(hit => hit.step === 3);
  const enhanced = damage.hits.filter(hit => hit.step === 5);
  assert.equal(enhanced.length, 6);
  const template = prepareTemplate(id);
  assert.ok(template);
  assert.equal(enhanced[0].input.attribute - plain.input.attribute, template.panel.baseAttack * 0.25);
  assert.equal(enhanced[0].input.multiplier, plain.input.multiplier);
  assert.equal(plain.input.defenseIgnore, 0.15);
  assert.ok(!replay.state.states.includes('焰羽'));
  assert.deepEqual(replay.state.resources.离火, { value: 0, max: 4, confidence: 'confirmed' });
  assert.ok(!replay.estimates.length);

  const expired = createBattle({ character: id, passives: [], states: ['心眼'], resources: { 离火: 4 } }).run([
    burst,
    expire('焰羽'),
    heavy,
    basic,
  ]);
  assert.ok(expired.ok);
  assert.deepEqual(casts(expired.events), ['离火照丹心', '焚身以火', '心眼·征']);
  assert.ok(hits(expired.events[2]).every(hit => !hit.modifiers.length));
  assert.ok(
    expired.events[0].some(event => event.type === 'resource' && event.resource === '离火' && event.overflow === 4),
  );
  assert.equal(expired.state.resources.离火.value, 1);
  const airborneFull = createBattle({ character: id, sequence: 0, states: ['空中'], resources: { 离火: 4 } }).run([
    heavy,
    heavy,
  ]);
  assert.deepEqual(casts(airborneFull.events), ['空中重击', '焚身以火']);
});

test('长离一至六链按逐击乘区、强化伤害 ID 和时点结算', () => {
  const s6 = createBattle({ character: id, sequence: 6, passives: ['散势'], active: false }).run([
    input('intro'),
    basic,
    input('land'),
    skill,
    basic,
    burst,
    heavy,
    basic,
  ]);
  assert.ok(s6.ok);
  const damage = settleCharacterDamage(id, s6.events);
  const step = (n: number) => damage.hits.filter(h => h.step === n);
  assert.ok(step(1).every(h => !h.event.modifiers.some(m => m.source === '饰我所言')));
  assert.ok(s6.events[0].some(e => e.type === 'buff' && e.source === '饰我所言' && e.scope === 'team'));
  assert.ok(!step(2)[0].event.modifiers.some(m => m.source === '循我所望'));
  assert.ok(step(2)[1].event.modifiers.some(m => m.source === '循我所望'));
  assert.equal(step(2)[0].input.defenseIgnore, 0.4);
  assert.equal(step(4)[0].input.defenseIgnore, 0.4);
  assert.ok(step(6)[0].event.modifiers.some(m => m.source === '据我所闻' && m.value === 0.8));
  assert.ok(step(6)[0].event.modifiers.some(m => m.source === '循我所望'));
  assert.equal(step(6)[0].input.defenseIgnore, 0.55);
  assert.equal(step(7)[0].input.defenseIgnore, 0.55);
  assert.deepEqual(
    hits(s6.events[6]).map(hit => hit.damageId),
    [1205007101, 1205007101, 1205007101, 1205007101, 1205007101, 1205007102],
  );
  assert.ok(step(7)[0].event.modifiers.some(m => m.source === '舍我所得' && m.value === 0.5));
  assert.equal(step(7).at(-1)?.input.multiplier, rates[7][1205007102][9] / 10_000);
  assert.ok(Math.abs(rates[7][1205007102][9] / rates[7][1205007002][9] - 1.5) < 0.0001);
  assert.equal(step(8)[0].input.defenseIgnore, undefined);
  const s1 = createBattle({ character: id, sequence: 1, states: ['心眼'] }).run([basic, skill, burst, heavy]);
  assert.ok(s1.ok);
  assert.ok(hits(s1.events[0]).every(h => h.modifiers.some(m => m.source === '隐我所思')));
  assert.ok(hits(s1.events[2]).every(h => h.modifiers.length === 0));
  assert.equal(hits(s1.events[3]).at(-1)?.damageId, 1205007002);
});

test('逐击倍率和回能引用均来自对应 Nanoka 技能节点', () => {
  const rateTable: Record<number, Record<number, readonly number[]>> = rates;
  const energyTable: Record<number, number> = hitEnergy;
  for (const action of changli.actions) {
    if (!action.node) continue;
    for (const hit of action.hits) {
      assert.ok(rateTable[action.node][hit].length >= 10);
      assert.ok(energyTable[hit] >= 0);
    }
  }
  const result = createBattle({ character: id, sequence: 0 }).run([skill, basic, burst, heavy]);
  assert.ok(result.ok);
  assert.deepEqual(
    result.events[0].flatMap(e => (e.type === 'resource' && e.kind === 'hit' ? (e.base ?? []) : [])),
    [1.6, 1.6, 1.6, 3.2],
  );
  const spend = result.events[2].find(e => e.type === 'resource' && e.kind === 'cost');
  assert.ok(spend?.type === 'resource');
  assert.equal(spend.nominal, 125);
  assert.equal(result.state.resources.resonance.value, 6.61);
});
