import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { prepareCombatant } from '../../../builds/combatant.ts';
import { templateCharacter } from '../../../builds/templates.ts';
import { createBattle, createTeam, settleCharacterDamage, type BattleEvent, type Input } from '../../../index.ts';
import { hitEnergy, rates } from './data.ts';

const character = 1203;
const input = (input: Input) => ({ type: 'input' as const, input });
const action = (action: string) => ({ type: 'execute' as const, action });
const expiry = (state: string) => ({ type: 'stateExpired' as const, state });
const tick = (state: string) => ({ type: 'periodicTick' as const, state });
const basic = input('basicAttack');
const skill = input('resonanceSkill');
const heavy = input('heavyAttack');
const liberation = input('liberation');
const hitEvents = (events: BattleEvent[]) => events.filter(e => e.type === 'hit');
const ids = (events: BattleEvent[]) => hitEvents(events).map(e => e.damageId);
const fixed = (events: BattleEvent[]) =>
  events.filter((e): e is Extract<BattleEvent, { type: 'resource' }> => e.type === 'resource' && e.kind === 'fixed');

test('安可按形态、闪避与切入续接普攻，空中攻击和普通重击校验耐力', () => {
  const battle = createBattle({ character, sequence: 0, stamina: 55 });
  const normal = battle.run([basic, basic, basic, basic, basic, input('dodge'), basic, heavy, input('jump'), basic]);
  assert.ok(normal.ok);
  assert.deepEqual(normal.events.slice(0, 5).map(ids), [
    [1203600001],
    [1203600002],
    [1203600003, 1203600004],
    Array(4).fill(1203003011),
    [1203900001],
  ]);
  assert.deepEqual(ids(normal.events[9]), [1203007001]);
  assert.equal(normal.state.stamina, 0);
  assert.equal(battle.blocked('重击')?.type, 'insufficient_resource');
  assert.equal(battle.run([input('jump'), heavy]).ok, false);
  assert.ok(battle.input('land').ok);

  for (const states of [[], ['黑咩大暴走']]) {
    const inRave = states.length > 0;
    const swap = createBattle({ character, sequence: 0, states, active: false });
    const lines = swap.run([input('swapIn'), basic, { type: 'dodgeSuccess' }, basic, basic]);
    assert.ok(lines.ok);
    assert.deepEqual(ids(lines.events[0]), inRave ? [1203302002, 1203302003, 1203302004] : [1203600003, 1203600004]);
    assert.equal(hitEvents(lines.events[1])[0].action, inRave ? '黑咩·胡闹第三段' : '普攻第四段');
    assert.equal(hitEvents(lines.events[3])[0].action, inRave ? '黑咩·闪避反击' : '闪避反击');
    assert.equal(hitEvents(lines.events[4])[0].action, inRave ? '黑咩·胡闹第四段' : '普攻第四段');
  }
});

test('攻略 02:03 和 04:39 的战技分支，普通与黑咩战技各有冷却，普通派生在换人后保留', () => {
  const battle = createBattle({ character, sequence: 0, passives: ['咩咩加油歌'], resources: { 失序值: 1 } });
  assert.equal(battle.blocked('热情欢迎式')?.type, 'replaced');
  const beam = battle.run([skill, input('swapOut'), input('swapIn'), basic]);
  assert.ok(beam.ok);
  assert.deepEqual(ids(beam.events[0]), Array(8).fill(1203001986));
  assert.deepEqual(ids(beam.events[3]), [1203201001]);
  assert.equal(beam.state.resources.失序值.value, 77);
  assert.deepEqual(beam.state.cooldowns, ['resonanceSkill']);
  assert.equal(hitEvents(beam.events[0])[0].modifiers.find(mod => mod.source === '咩咩加油歌')?.value, 0.1);
  assert.ok(battle.assumeStateExpired('咩咩加油歌').ok);
  const changed = battle.run([liberation, skill]);
  assert.ok(changed.ok);
  assert.deepEqual(ids(changed.events[0]), []);
  assert.deepEqual(ids(changed.events[1]), [1203303002, 1203303003, 1203303005, 1203303005]);
  assert.equal(changed.state.resources.失序值.value, 97);
  assert.equal(battle.blocked('黑咩·狂热')?.type, 'cooldown');
  assert.ok(battle.assumeCooldownReady('黑咩·狂热').ok);
  assert.ok(battle.assumeStateExpired('黑咩大暴走').ok);
  assert.equal(battle.blocked('热力羊咩')?.type, 'cooldown');
  assert.ok(battle.assumeCooldownReady('resonanceSkill').ok);
  assert.ok(battle.input('resonanceSkill').ok);
  assert.ok(battle.assumeStateExpired('热情欢迎式窗口').ok);
  assert.equal(battle.blocked('热情欢迎式')?.type, 'replaced');
});

test('白咩延迟命中与回能，黑咩六跳加爆炸在后台保留并避免重复命中', () => {
  const white = createBattle({ character, sequence: 0, stamina: 0, resources: { 失序值: 100 } });
  const cast = white.run([heavy, input('swapOut'), expiry('失序状态')]);
  assert.ok(cast.ok);
  assert.deepEqual(cast.events.map(ids), [[], [], [1203110002]]);
  assert.equal(cast.state.resources.resonance.value, 10);
  assert.equal(cast.state.resources.失序值.value, 0);
  assert.ok(!white.assumeStateExpired('失序状态').ok);

  const cancel = createBattle({ character, sequence: 0, resources: { 失序值: 100 } });
  assert.ok(cancel.run([heavy, liberation]).ok);
  assert.ok(!cancel.assumeStateExpired('失序状态').ok);

  const black = createBattle({ character, sequence: 3, states: ['黑咩大暴走'], resources: { 失序值: 100 } });
  assert.ok(black.input('heavyAttack').ok);
  assert.equal(black.blocked('黑咩·狂热')?.type, 'pending_state');
  const pending = black.run([input('swapOut'), tick('黑咩失序状态'), expiry('黑咩大暴走'), expiry('黑咩失序状态')]);
  assert.ok(pending.ok);
  assert.deepEqual(pending.events.map(ids), [[], [1203001991], [], [...Array(5).fill(1203001991), 1203311101]]);
  assert.equal(pending.state.resources.resonance.value, 0);
  assert.equal(pending.state.resources.失序值.value, 0);
  assert.equal(rates[7][1203110102][0], 23520);
  const damage = settleCharacterDamage(character, pending.events);
  assert.equal(damage.unresolved.length, 0);
  assert.ok(damage.hits.every(hit => hit.event.type === 'hit' && hit.event.damageType === 'liberation'));
});

test('四链给队伍热熔加成，黑咩失序与热场各推进自己的后台命中', () => {
  const team = createTeam([
    { character: 1503, sequence: 0, passives: ['自然的献礼'] },
    { character, sequence: 4, passives: ['生气的黑咩'], hp: { current: 100, max: 100 }, resources: { 失序值: 100 } },
    { character: 1204 },
  ]);
  assert.ok(team.swap(character, 'intro').ok);
  assert.ok(team.act(liberation).ok);
  const cast = team.act(heavy);
  assert.ok(cast.ok && cast.events.some(e => e.type === 'buff' && e.stat === 'fusionBonus' && e.scope === 'team'));
  const intro = team.swap(1204, 'intro');
  assert.ok(intro.ok);
  assert.equal(hitEvents(intro.events)[0].modifiers.find(m => m.source === '冒险？好有趣！')?.value, 0.2);
  assert.ok(!team.tick(character).ok);
  assert.ok(team.tick(character, '热场').ok);
  assert.ok(team.tick(character, '黑咩失序状态').ok);
  assert.ok(team.expire(1503, '自然的献礼').ok);
  assert.ok(team.expire(1503, '盛放').ok);
  assert.ok(team.expire(character, '黑咩大暴走').ok);
  assert.ok(team.expire(character, '冒险？好有趣！').ok);
  assert.ok(team.expire(character, '热场').ok);
  assert.ok(team.expire(character, '黑咩失序状态').ok);
  const ownTrace = team.trace.filter(entry => entry.character === character).map(entry => entry.events);
  const damage = settleCharacterDamage(character, ownTrace);
  assert.equal(damage.unresolved.length, 0);
  assert.equal(damage.hits.filter(hit => hit.event.type === 'outroHit').length, 4);
  const snapshotted = damage.hits.filter(hit => 'snapshot' in hit.event);
  assert.equal(snapshotted.length, 11);
  assert.ok(snapshotted.every(hit => Math.abs((hit.input.bonus ?? 0) - 1.24) < 1e-10));
  assert.ok(snapshotted.every(hit => hit.input.amplification === 0.15 && hit.input.attribute === 2063));
  assert.ok(snapshotted.every(hit => hit.event.modifiers.filter(m => m.source === '自然的献礼').length === 1));

  const noTeamBuff = createBattle({ character, sequence: 3, states: ['黑咩大暴走'], resources: { 失序值: 100 } });
  assert.ok(noTeamBuff.input('heavyAttack').ok);
  assert.deepEqual(noTeamBuff.observe().buffs, []);
  const ordinary = createBattle({ character, sequence: 4, resources: { 失序值: 100 } });
  assert.ok(ordinary.input('heavyAttack').ok);
  assert.deepEqual(ordinary.observe().buffs, []);
});

test('一、二、五、六链按命中与施放的顺序结算，HP 阈值严格高于 70%', () => {
  const capped = createBattle({ character, sequence: 2, passives: ['咩咩加油歌'] });
  const result = capped.run([basic, basic, basic, basic, basic, skill, skill]);
  assert.ok(result.ok);
  assert.deepEqual(
    hitEvents(result.events[2]).map(e => e.modifiers[0]?.value),
    [0.06, 0.09],
  );
  assert.equal(fixed(result.events[4]).length, 1);
  assert.equal(fixed(result.events[6]).length, 0);
  assert.ok(capped.assumeCooldownReady('数羊安眠曲').ok);
  assert.ok(capped.assumeCooldownReady('resonanceSkill').ok);
  assert.ok(capped.input('resonanceSkill').ok);
  const again = capped.input('resonanceSkill');
  assert.ok(again.ok && fixed(again.events).some(e => e.source === 'fixed:数羊安眠曲' && e.amount === 10));
  assert.ok(!hitEvents(again.events)[0].modifiers.some(mod => mod.source === '咩咩加油歌' && mod.value > 0.1));

  for (const current of [70, 71]) {
    const battle = createBattle({
      character,
      sequence: 6,
      passives: ['生气的黑咩'],
      hp: { current, max: 100 },
      states: ['黑咩大暴走'],
    });
    const rave = battle.run([skill, basic, expiry('黑咩大暴走'), basic]);
    assert.ok(rave.ok);
    const hits = hitEvents(rave.events[0]);
    assert.deepEqual(
      hits.map(e => e.modifiers.filter(m => m.source === '迷失羔羊').map(m => Math.round(m.value * 100))[0]),
      [undefined, 5, 10, 15],
    );
    assert.ok(hits.every(e => e.modifiers.some(m => m.stat === 'resonanceSkillBonus' && m.value === 0.35)));
    assert.equal(
      hits[0].modifiers.some(m => m.source === '生气的黑咩'),
      current === 71,
    );
    assert.equal(hitEvents(rave.events[3])[0].modifiers.find(m => m.source === '迷失羔羊')?.value, 0.25);
    assert.equal(
      hitEvents(rave.events[3])[0].modifiers.some(m => m.source === '生气的黑咩'),
      false,
    );
    assert.ok(battle.assumeStateExpired('迷失羔羊').ok);
    assert.ok(battle.assumeStateExpired('羊咩的童话书').ok);
  }
});

test('安可默认配装复用两件套面板、五件套触发和掣傀之手，燎照之骑只在三段命中后增伤', () => {
  const base = templateCharacter(character);
  assert.ok(base);
  const fewer = structuredClone(base);
  for (const slot of fewer.echoes.items.slice(2)) slot.sonata = { id: 0, name: '', pieces: 1 };
  const twoPiece = prepareCombatant(fewer, { enemyLevel: 100, fusionResistance: 0.1 });
  const stripped = createBattle(twoPiece);
  const normalSkill = stripped.input('resonanceSkill');
  assert.ok(normalSkill.ok);
  assert.ok(!hitEvents(normalSkill.events)[0].modifiers.some(m => m.source === '熔山裂谷'));
  assert.equal(twoPiece.setup.fusionBonus, 0.94);

  const battle = createBattle({ character });
  const replay = battle.run([action('燎照之骑'), skill, skill, expiry('燎照之骑'), expiry('熔山裂谷'), basic]);
  assert.ok(replay.ok);
  assert.deepEqual(
    replay.events[0].filter(e => e.type === 'echoHit').map(e => e.damageId),
    [28000201, 28000202, 28000203],
  );
  assert.ok(replay.events[0].filter(e => e.type === 'echoHit').every(e => e.modifiers.length === 0));
  const beam = hitEvents(replay.events[1]);
  assert.ok(beam[0].modifiers.some(m => m.source === '熔山裂谷' && m.value === 0.3));
  assert.ok(beam[0].modifiers.some(m => m.source === '燎照之骑' && m.stat === 'fusionBonus' && m.value === 0.12));
  assert.ok(!beam[0].modifiers.some(m => m.source === '掣傀之手'));
  assert.ok(beam[2].modifiers.some(m => m.source === '掣傀之手' && m.value === 0.24));
  assert.ok(hitEvents(replay.events[5])[0].modifiers.every(m => !['燎照之骑', '熔山裂谷'].includes(m.source)));
  const unchanged = battle.observe();
  assert.ok(!battle.execute('燎照之骑').ok);
  assert.deepEqual(battle.observe(), unchanged);
  assert.ok(battle.assumeCooldownReady('燎照之骑').ok);
  const ride = battle.run([{ ...action('燎照之骑'), holdHits: 1 }]);
  assert.ok(ride.ok);
  assert.deepEqual(
    ride.events[0].filter(e => e.type === 'echoHit').map(e => e.damageId),
    [28000266],
  );
  assert.ok(ride.state.buffs.every(b => b.source !== '燎照之骑'));
});

test('wuwa_combat 以角色 ID 查配装和估测，按装备、等级与热熔抗性结算逐击伤害', async () => {
  const tool = combatTool(toolText('zh'));
  const initial = await tool.execute({ character });
  assert.equal(initial.build?.source, 'template');
  assert.equal(initial.build?.sequence, 0);
  assert.deepEqual(initial.build?.weapon, { id: 21050016, level: 90, breach: 6, rank: 1 });
  assert.deepEqual(initial.build?.passives, ['生气的黑咩', '咩咩加油歌']);
  assert.deepEqual(initial.build?.setup.skillLevels, { 1: 10, 2: 10, 3: 10, 6: 10, 7: 10 });
  assert.equal(initial.build?.setup.enemy.fusionResistance, 0.1);
  assert.deepEqual(initial.build?.panel.excluded, []);
  assert.deepEqual(initial.build?.panel.leadBonuses, []);
  assert.deepEqual(
    initial.build?.slots?.map(e => [e.cost, ...e.mainStats.map(s => s.value), ...e.subStats.map(s => s.value)]),
    [
      [4, '44%', '150', '8.1%', '16.2%'],
      [3, '30%', '100', '8.1%', '16.2%', '8.6%'],
      [3, '30%', '100', '8.1%', '16.2%', '8.6%'],
      [1, '18%', '2280', '8.1%', '16.2%', '8.6%'],
      [1, '18%', '2280', '8.1%', '16.2%', '8.6%'],
    ],
  );
  assert.deepEqual(
    ['攻击', '暴击', '暴击伤害', '热熔伤害加成', '普攻伤害加成', '共鸣效率'].map(
      stat => initial.build?.panel.stats[stat],
    ),
    [1878, 81.5, 275, 94, 17.2, 100],
  );
  assert.ok(initial.catalog?.some(entry => entry.action === '热力羊咩' && entry.fullHits === 8 && entry.basis));
  const failed = await tool.execute({ character, resources: { 失序值: 98 }, steps: [basic, action('重击')] });
  assert.equal(failed.failure?.estimatedResource, '失序值');
  assert.equal(failed.state.resources.失序值.confidence, 'estimated');
  assert.deepEqual(failed.failure?.reason, { type: 'replaced', by: '白咩·失控之炎' });
  assert.equal(failed.trace[0].ledger.find(e => e.resource === '失序值')?.overflow, 1);
  const replay = await tool.execute({
    character,
    hp: { current: 100, max: 100 },
    enemy: { fusionResistance: 0.2 },
    steps: [
      action('燎照之骑'),
      skill,
      skill,
      liberation,
      skill,
      basic,
      heavy,
      action('热场'),
      tick('黑咩失序状态'),
      expiry('黑咩失序状态'),
      expiry('热场'),
    ],
  });
  assert.equal(replay.ok, true);
  assert.equal(replay.trace[6].estimatedResource, '失序值');
  assert.equal(replay.state.resources.失序值.confidence, 'confirmed');
  assert.equal(replay.damage?.unresolved.length, 0);
  assert.equal(replay.trace[4].ledger.filter(e => e.kind === 'hit').length, 4);
  for (const hit of replay.damage?.hits ?? []) {
    assert.equal(hit.input.resistance, 0.2);
    if (hit.event.type === 'hit' && hit.event.damageId) {
      assert.equal(hit.skillLevel, 10);
      assert.equal(hit.input.multiplier, rates[hit.event.node][hit.event.damageId][9] / 10000);
      assert.ok(Object.hasOwn(hitEnergy, hit.event.damageId));
    }
  }
  assert.equal(replay.damage?.hits.filter(hit => hit.event.type === 'outroHit').length, 4);
  assert.equal(replay.estimates[0].uses[0].step, 2);
  assert.ok(replay.damage?.totalExpected && replay.damage.totalExpected > 0);
  await assert.rejects(tool.execute({ character, enemy: { electroResistance: 0.1 } }));
});
