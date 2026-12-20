import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, prepareTemplate, settleCharacterDamage } from '../../../index.ts';
import type { BattleEvent } from '../../../index.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { prepareCombatant } from '../../../builds/combatant.ts';
import { battleTarget, templateCharacter } from '../../../builds/templates.ts';
import { healingRates, hitEnergy, rates, shieldRates } from './data.ts';

const character = 1601;
const ids = (events: readonly BattleEvent[]) => events.flatMap(e => (e.type === 'hit' ? [e.damageId] : []));
const near = (actual: number | undefined, expected: number) => {
  assert.ok(actual !== undefined);
  assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} != ${expected}`);
};

test('普通切入、闪避反击、普攻四段、空中攻击及资源转换', () => {
  const b = createBattle({ character, sequence: 0, active: false, stamina: 30 });
  const entry = b.input('swapIn');
  assert.ok(entry.ok);
  assert.deepEqual(ids(entry.events), [1601002001]);
  assert.equal(b.observe().inputs.basicAttack, '普攻第三段');
  assert.ok(b.input('basicAttack').ok);
  assert.equal(b.observe().inputs.basicAttack, '普攻第四段');
  assert.ok(b.input('basicAttack').ok);
  assert.ok(b.assumeDodgeSuccess().ok);
  assert.equal(b.observe().inputs.basicAttack, '闪避反击');
  assert.ok(b.input('basicAttack').ok);
  assert.equal(b.observe().inputs.basicAttack, '普攻第一段');
  assert.ok(b.input('resonanceSkill').ok);
  assert.equal(b.observe().resources.磐岩护壁.value, 3);
  for (const i of [1, 2, 3, 4]) {
    const hit = b.input('basicAttack');
    assert.ok(hit.ok);
    assert.equal(ids(hit.events).length, i === 3 ? 2 : 1);
  }
  assert.equal(b.observe().resources.磐岩护壁.value, 0);
  assert.equal(b.observe().resources.刚柔化势.value, 3);
  assert.ok(!b.observe().states.includes('磐岩护壁'));
  assert.ok(b.input('jump').ok);
  assert.equal(b.observe().inputs.basicAttack, '空中攻击');
  assert.ok(b.input('basicAttack').ok);
  assert.equal(b.observe().stamina, 0);
  const before = b.observe();
  assert.equal(b.input('heavyAttack').ok, false);
  assert.deepEqual(b.observe(), before);
});

test('变奏补满回路、三段御反之隙按命中消耗并叠盾，五链每段固定回复20', () => {
  for (const sequence of [0, 1, 5, 6]) {
    const build = prepareTemplate(character);
    assert.ok(
      build?.setup.defense !== undefined &&
        build.setup.baseDefense !== undefined &&
        build.setup.baseAttack !== undefined,
    );
    const b = createBattle({
      character,
      sequence,
      active: false,
      healingStats: build.healingStats,
      resources: { 刚柔化势: 1 },
    });
    const intro = b.input('intro');
    assert.ok(intro.ok);
    assert.equal(b.observe().resources.刚柔化势.value, 3);
    for (const [i, name] of ['一', '二', '三'].entries()) {
      const r = b.input('basicAttack');
      assert.ok(r.ok);
      assert.equal(r.action, `御反之隙第${name}段`);
      assert.deepEqual(ids(r.events), [1601025001 + i * 1000]);
      assert.equal(b.observe().resources.刚柔化势.value, 2 - i);
      const shield = r.events.find(e => e.type === 'shield');
      const [flat, ratio] = shieldRates[i][9];
      near(shield?.amount, (flat + (build.setup.defense * ratio) / 100) * (sequence >= 1 ? 1.4 : 1));
      const fixed = r.events.filter(
        (e): e is Extract<BattleEvent, { type: 'resource' }> => e.type === 'resource' && e.kind === 'fixed',
      );
      assert.equal(fixed.length, sequence >= 5 ? 1 : 0);
      if (sequence >= 5) {
        assert.equal(fixed[0].source, 'fixed:解市井民忧');
        assert.equal(fixed[0].amount, 20);
      }
    }
    assert.equal(b.observe().inputs.basicAttack, '普攻第一段');
    const before = b.observe();
    assert.equal(b.execute('御反之隙第三段').ok, false);
    assert.deepEqual(b.observe(), before);
    assert.ok(b.assumeStateExpired('御反之隙护盾').ok);
    assert.equal(b.assumeStateExpired('御反之隙护盾').ok, false);
  }
});

test('守势主动松手、受击及自然到期，四链冷却和岿然的耐力回复', () => {
  const b = createBattle({
    character,
    sequence: 4,
    passives: ['岿然'],
    stamina: 70,
    hp: { current: 1000, max: 10000 },
  });
  assert.equal(b.observe().inputs.heavyAttack, '磐岩守势');
  assert.ok(b.input('heavyAttack').ok);
  assert.equal(b.observe().stamina, 40);
  const before = b.observe();
  assert.equal(b.input('basicAttack').ok, false);
  assert.deepEqual(b.observe(), before);
  const release = b.input('heavyAttack');
  assert.ok(release.ok);
  assert.deepEqual(ids(release.events), [1601011001]);
  assert.equal(b.observe().stamina, 40);
  assert.equal(b.observe().hp?.current, 1000);
  assert.ok(b.input('heavyAttack').ok);
  const counter = b.assumeDamageTaken();
  assert.ok(counter.ok);
  assert.deepEqual(ids(counter.events), [1601028001]);
  assert.ok(counter.events.some(e => e.type === 'damageReduction' && e.ratio === 0.35));
  assert.equal(b.observe().stamina, 35);
  assert.equal(b.observe().hp?.current, 3500);
  assert.equal(b.observe().inputs.basicAttack, '普攻第四段');
  assert.ok(b.observe().cooldowns.includes('承负重之担'));
  assert.ok(b.assumeStateExpired('承负重之担').ok);
  assert.ok(b.input('heavyAttack').ok);
  const natural = b.assumeStateExpired('磐岩守势');
  assert.ok(natural.ok);
  assert.deepEqual(ids(natural.events), [1601028001]);
  assert.equal(b.observe().hp?.current, 3500);
  assert.equal(b.assumeStateExpired('磐岩守势').ok, false);
  assert.equal(b.record().steps.length, 7);
  assert.ok(b.assumeCooldownReady('承负重之担').ok);
  assert.ok(b.input('heavyAttack').ok);
  assert.ok(b.assumeStateExpired('磐岩守势').ok);
  assert.equal(b.observe().hp?.current, 6000);
  const empty = createBattle({ character, sequence: 0, stamina: 30 });
  assert.ok(empty.input('heavyAttack').ok);
  assert.ok(empty.assumeStateExpired('磐岩守势').ok);
  assert.equal(empty.observe().stamina, 0);
  assert.ok(!empty.observe().cooldowns.includes('承负重之担'));
});

test('护壁持续时间、受击和期满转换、护心、四链及六链修正按条件结算', () => {
  for (const sequence of [0, 3, 6]) {
    const b = createBattle({ character, sequence, passives: ['护心'], stamina: 30 });
    const cast = b.execute('固若金汤·受击');
    assert.ok(cast.ok);
    assert.deepEqual(ids(cast.events), [1601030001, 1601028001]);
    assert.ok(
      cast.events.some(e => e.type === 'state' && e.state === '磐岩护壁' && e.seconds === (sequence >= 3 ? 30 : 15)),
    );
    assert.equal(b.observe().resources.刚柔化势.value, 1);
    assert.equal(b.observe().resources.磐岩护壁.value, 2);
    const enhanced = b.input('basicAttack');
    assert.ok(enhanced.ok);
    const hit = enhanced.events.find(e => e.type === 'hit');
    assert.ok(hit?.modifiers.some(m => m.source === '护心'));
    assert.equal(
      hit?.modifiers.some(m => m.source === '护城邦安危'),
      sequence === 6,
    );
    assert.equal(
      hit?.modifiers.some(m => m.source === '承负重之担'),
      sequence === 6,
    );
    assert.equal(b.observe().resources.刚柔化势.value, 0);
    assert.ok(b.assumeDamageTaken().ok);
    assert.ok(b.assumeStateExpired('磐岩护壁').ok);
    assert.equal(b.observe().resources.刚柔化势.value, 2);
    assert.equal(b.observe().resources.磐岩护壁.value, 0);
    const basic = b.input('basicAttack');
    assert.ok(basic.ok);
    assert.ok(
      !basic.events.some(
        e => e.type === 'hit' && e.modifiers.some(m => m.source === '护心' || m.source === '护城邦安危'),
      ),
    );
    const before = b.observe();
    assert.equal(b.assumeDamageTaken().ok, false);
    assert.deepEqual(b.observe(), before);
  }
  const capped = createBattle({
    character,
    sequence: 0,
    resources: { 刚柔化势: 3, 磐岩护壁: 1 },
    states: ['磐岩护壁'],
  });
  const result = capped.assumeDamageTaken();
  assert.ok(result.ok);
  const overflow = result.events.find(e => e.type === 'resource' && e.resource === '刚柔化势');
  assert.equal(overflow?.type === 'resource' && overflow.overflow, 1);
  assert.equal(capped.observe().resources.磐岩护壁.value, 0);
});

test('后台护壁对队友受击生效，千钧、轻云及凶鹭交接', () => {
  const team = createTeam([{ character }, { character: 1102 }, { character: 1503 }]);
  assert.ok(team.act({ type: 'input', input: 'resonanceSkill' }).ok);
  assert.ok(team.act({ type: 'execute', action: '无常凶鹭' }).ok);
  assert.ok(team.swap(1102, 'intro').ok);
  const received = team.observe(1102).received;
  assert.ok(received.some(e => e.source === '千钧' && e.damageType === 'resonanceSkill' && e.value === 0.38));
  assert.ok(received.some(e => e.source === '轻云出月'));
  assert.ok(received.some(e => e.source === '无常凶鹭'));
  for (let i = 0; i < 3; i++) assert.ok(team.act({ type: 'damageTaken' }).ok);
  assert.equal(team.observe(character).resources.刚柔化势.value, 3);
  assert.equal(team.observe(character).resources.磐岩护壁.value, 0);
  const before = team.trace.length;
  assert.equal(team.act({ type: 'damageTaken' }).ok, false);
  assert.equal(team.trace.length, before);
  assert.ok(team.swap(1503, 'normal').ok);
  assert.ok(!team.observe(1102).received.some(e => e.source === '千钧'));
  assert.ok(team.swap(character, 'intro').ok);
  assert.equal(team.observe(character).inputs.basicAttack, '御反之隙第一段');
  assert.ok(
    team.trace.some(
      t => t.character === character && t.events.some(e => e.type === 'damageReduction' && e.recipient === 1102),
    ),
  );
});

test('wuwa_combat 单角色模板、防御结算、能量台账和声骸覆盖', async () => {
  const tool = combatTool(toolText('zh'));
  const initial = await tool.execute({ character });
  assert.equal(initial.build?.source, 'template');
  const build = prepareTemplate(character);
  assert.ok(
    build?.setup.defense !== undefined && build.setup.baseDefense !== undefined && build.setup.baseAttack !== undefined,
  );
  assert.equal(initial.state.sequence, 6);
  assert.deepEqual(initial.build?.weapon, { id: 21010024, level: 90, breach: 6, rank: 5 });
  assert.deepEqual(
    initial.build?.slots?.map(s => s.mainStats.map(m => m.value)),
    [
      ['41.8%', '150'],
      ['30%', '100'],
      ['30%', '100'],
      ['18%', '2280'],
      ['18%', '2280'],
    ],
  );
  assert.equal(build.panel.stats.暴击, 45.5);
  assert.equal(build.panel.stats.暴击伤害, 231);
  assert.equal(build.panel.stats.共鸣效率, 161.8);
  assert.equal(build.panel.stats.防御, 3359);
  assert.equal(build.panel.stats.湮灭伤害加成, 72);
  assert.equal(build.panel.stats.共鸣解放伤害加成, 17.2);
  assert.deepEqual(build.panel.leadBonuses, []);
  assert.equal(build.equipment.weapon, undefined);
  assert.deepEqual(build.panel.excluded, ['weapon_conditional']);
  assert.equal(build.equipment.echo?.source, '无常凶鹭');
  assert.equal(build.equipment.sonata?.source, '轻云出月');
  const replay = await tool.execute({
    character,
    active: false,
    steps: [
      { type: 'input', input: 'intro' },
      ...Array.from({ length: 3 }, () => ({ type: 'input', input: 'basicAttack' })),
      { type: 'input', input: 'resonanceSkill' },
      { type: 'input', input: 'liberation' },
      { type: 'execute', action: '无常凶鹭' },
    ],
  });
  assert.ok(replay.ok);
  assert.equal(replay.damage?.hits.length, 7);
  assert.equal(replay.damage?.unresolved.length, 0);
  near(replay.damage?.hits[0].input.attribute, build.setup.attack);
  near(replay.damage?.hits[1].input.attribute, build.setup.defense);
  near(replay.damage?.hits[5].input.attribute, build.setup.defense + build.setup.baseDefense * 0.15);
  near(replay.damage?.hits[5].input.critRate, build.setup.critRate + 0.2);
  near(replay.damage?.hits[5].input.critDamage, build.setup.critDamage + 0.2);
  const heal = replay.trace[4].effects.find(e => e.type === 'healing');
  const [flat, ratio] = healingRates[9];
  near(heal?.amount, flat + ((build.setup.defense + build.setup.baseDefense * 0.15) * ratio) / 100);
  const fixed = replay.trace.flatMap(t => t.ledger).filter(e => e.source === 'fixed:解市井民忧');
  assert.deepEqual(
    fixed.map(e => e.amount),
    [20, 20, 20],
  );
  assert.ok(replay.damage);
  for (const hit of replay.damage.hits) {
    if (hit.event.type !== 'hit' || hit.event.damageId === undefined) continue;
    const table = rates as Record<number, Record<number, number[]>>;
    near(hit.input.multiplier, table[hit.event.node][hit.event.damageId][9] / 10000);
    assert.ok(Object.hasOwn(hitEnergy, hit.event.damageId));
  }
  const counter = await tool.execute({
    character,
    stamina: 30,
    steps: [
      { type: 'input', input: 'heavyAttack' },
      { type: 'stateExpired', state: '磐岩守势' },
      { type: 'input', input: 'basicAttack' },
    ],
  });
  assert.ok(counter.ok);
  assert.equal(counter.trace[1].action, '后发制人');
  assert.equal(counter.trace[2].action, '普攻第四段');
  assert.ok(counter.assumptions.some(a => a.type === 'stateExpired' && a.state === '磐岩守势'));
  const attack = createBattle({ character });
  const r = attack.input('basicAttack');
  assert.ok(r.ok);
  assert.equal(settleCharacterDamage(character, [r.events]).hits[0].input.attribute, build.setup.attack);
});

test('解放双暴仅二链生效，攻击与防御乘区互不混入', () => {
  const build = prepareTemplate(character);
  assert.ok(
    build?.setup.defense !== undefined && build.setup.baseDefense !== undefined && build.setup.baseAttack !== undefined,
  );
  for (const sequence of [0, 2]) {
    const b = createBattle({ character, sequence, passives: [] });
    const r = b.input('liberation');
    assert.ok(r.ok);
    const hit = settleCharacterDamage(character, [r.events], build.setup).hits[0];
    near(hit.input.critRate, build.setup.critRate + (sequence >= 2 ? 0.2 : 0));
    near(hit.input.critDamage, build.setup.critDamage + (sequence >= 2 ? 0.2 : 0));
    near(hit.input.attribute, build.setup.defense);
  }
  const b = createBattle({ character, resources: { 刚柔化势: 1 }, stamina: 30 });
  assert.ok(b.input('heavyAttack').ok);
  assert.ok(b.assumeStateExpired('磐岩守势').ok);
  const r = b.input('basicAttack');
  assert.ok(r.ok);
  const hit = r.events.find(e => e.type === 'hit');
  assert.ok(hit);
  const modifiers = [
    { source: '攻击测试', stat: 'attackPercent' as const, value: 0.5 },
    { source: '防御测试', stat: 'defPercent' as const, value: 0.5 },
  ];
  const damage = settleCharacterDamage(character, [[{ ...hit, modifiers }]], build.setup).hits[0];
  near(damage.input.attribute, build.setup.defense + build.setup.baseDefense * 0.5);
  assert.equal(b.observe().resources.刚柔化势.value, 0);
  assert.equal(b.execute('御反之隙第二段').ok, false);
  const base = b.input('basicAttack');
  assert.ok(base.ok);
  const basic = base.events.find(e => e.type === 'hit');
  assert.ok(basic);
  near(
    settleCharacterDamage(character, [[{ ...basic, modifiers }]], build.setup).hits[0].input.attribute,
    build.setup.attack + build.setup.baseAttack * 0.5,
  );
});

test('守势打断与回路派生窗口失效后，失败动作保持状态', () => {
  const b = createBattle({ character, stamina: 30, resources: { 刚柔化势: 3 } });
  assert.ok(b.input('heavyAttack').ok);
  assert.ok(b.assumeDodgeSuccess().ok);
  assert.ok(!b.observe().states.includes('磐岩守势'));
  assert.ok(b.input('basicAttack').ok);
  assert.equal(b.assumeStateExpired('磐岩守势').ok, false);
  const back = createBattle({ character, active: false });
  assert.ok(back.input('intro').ok);
  assert.ok(back.input('basicAttack').ok);
  assert.ok(back.execute('无常凶鹭').ok);
  assert.equal(back.observe().inputs.basicAttack, '普攻第一段');
  const before = back.observe();
  assert.equal(back.execute('御反之隙第二段').ok, false);
  assert.deepEqual(back.observe(), before);
  assert.throws(() => createBattle({ character, resources: { 磐岩护壁: 1 } }), /invalid_state/);
  assert.throws(() => createBattle({ character, resources: { 刚柔化势: 0.5 } }), /invalid_state/);
});

test('三链重施战技只补满护壁并刷新，后台到期转换剩余护壁', () => {
  const team = createTeam([{ character }, { character: 1102 }, { character: 1503 }]);
  assert.ok(team.act({ type: 'input', input: 'resonanceSkill' }).ok);
  assert.ok(team.act({ type: 'damageTaken' }).ok);
  assert.equal(team.observe(character).resources.刚柔化势.value, 1);
  assert.equal(team.observe(character).resources.磐岩护壁.value, 2);
  assert.ok(team.ready(character, 'resonanceSkill').ok);
  assert.ok(team.act({ type: 'input', input: 'resonanceSkill' }).ok);
  assert.equal(team.observe(character).resources.刚柔化势.value, 1);
  assert.equal(team.observe(character).resources.磐岩护壁.value, 3);
  assert.ok(team.swap(1102, 'normal').ok);
  assert.ok(team.expire(character, '磐岩护壁').ok);
  assert.equal(team.observe(character).resources.刚柔化势.value, 3);
  assert.equal(team.observe(character).resources.磐岩护壁.value, 0);
  const before = team.trace.length;
  assert.equal(team.expire(character, '磐岩护壁').ok, false);
  assert.equal(team.trace.length, before);
});

test('保存练度准备路径保留实际链数、技能级别和防御面板', () => {
  const saved = templateCharacter(character);
  assert.ok(saved);
  saved.chainUnlocked = 2;
  saved.skillBreakList = [];
  saved.skills = saved.skills.map(skill => ({ ...skill, level: skill.type === '常态攻击' ? 6 : 4 }));
  const build = prepareCombatant(saved, battleTarget(character));
  assert.equal(build.sequence, 2);
  assert.deepEqual(build.passives, []);
  assert.equal(build.setup.skillLevels[1], 6);
  assert.equal(build.setup.skillLevels[7], 4);
  assert.equal(build.setup.defense, build.panel.stats.防御);
  assert.equal(build.healingStats.defense, build.setup.defense);
  const b = createBattle({
    character,
    sequence: build.sequence,
    passives: build.passives,
    healingStats: build.healingStats,
    equipment: build.equipment,
    active: false,
  });
  const replay = b.run([
    { type: 'input', input: 'intro' },
    { type: 'input', input: 'basicAttack' },
  ]);
  assert.ok(replay.ok);
  const result = settleCharacterDamage(character, replay.events, build.setup);
  assert.equal(result.hits[1].skillLevel, 4);
  near(result.hits[1].input.multiplier, rates[7][1601025001][3] / 10000);
});
