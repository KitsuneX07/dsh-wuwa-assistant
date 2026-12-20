import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  createBattle,
  createTeam,
  prepareTemplate,
  readLedger,
  settleCharacterDamage,
  type Input,
} from '../../src/combat/index.ts';
import { prepareCombatant } from '../../src/combat/builds/combatant.ts';
import { battleTarget, templateCharacter } from '../../src/combat/builds/templates.ts';
import type { Grant } from '../../src/host/grant.ts';
import { saveSnapshot } from '../../src/host/snapshot.ts';
import { combatTool } from '../../src/host/tools/combat.ts';
import { toolText } from '../../src/host/tools/common.ts';

const id = 1205;
const rider = '梦魇·燎照之骑';
const weapon = '赫奕流明';
const input = (input: Input) => ({ type: 'input' as const, input });
const execute = (action: string) => ({ type: 'execute' as const, action });
const ready = (group: string) => ({ type: 'cooldownReady' as const, group });
const expire = (state: string) => ({ type: 'stateExpired' as const, state });
const basic = input('basicAttack');
const skill = input('resonanceSkill');
const burst = input('liberation');
const tool = combatTool(toolText('zh'));
const near = (actual: number | undefined, expected: number) =>
  assert.ok(actual !== undefined && Math.abs(actual - expected) < 1e-9, `${actual} ≈ ${expected}`);

test('公开 wuwa_combat 按 1205 走通满级 43311 模板、逐击结算和换装', async () => {
  assert.equal(tool.name, 'wuwa_combat');
  const initial = await tool.execute({ character: id });
  assert.equal(initial.build?.source, 'template');
  assert.equal(initial.dataVersion, '3.8');
  assert.equal(initial.state.resources.赫羽三相次数.value, 2);
  assert.equal(initial.build.weapon?.id, 21020016);
  assert.deepEqual(initial.build.setup.skillLevels, { 1: 10, 2: 10, 3: 10, 6: 10, 7: 10 });
  assert.deepEqual(initial.build.passives, ['潜谋', '散势']);
  assert.deepEqual(
    initial.build.slots?.map(slot => [slot.cost, ...slot.mainStats.map(stat => stat.value)]),
    [
      [4, '22%', '150'],
      [3, '30%', '100'],
      [3, '30%', '100'],
      [1, '18%', '2280'],
      [1, '18%', '2280'],
    ],
  );
  const expectedSubstats = [
    [
      ['暴击', '8.1%'],
      ['暴击伤害', '16.2%'],
    ],
    ...Array.from({ length: 2 }, () => [
      ['暴击', '8.1%'],
      ['暴击伤害', '16.2%'],
      ['共鸣技能伤害加成', '8.6%'],
    ]),
    ...Array.from({ length: 2 }, () => [
      ['暴击', '8.1%'],
      ['暴击伤害', '16.2%'],
      ['攻击', '8.6%'],
    ]),
  ];
  assert.deepEqual(
    initial.build.slots?.map(slot => slot.subStats.map(stat => [stat.name, stat.value])),
    expectedSubstats,
  );
  assert.ok(initial.build.slots?.every(slot => slot.sonata?.id === 2 && slot.level === 25 && slot.quality === 5));
  assert.equal(initial.build.setup.fusionBonus, 0.7);
  assert.equal(initial.build.setup.typeBonus?.resonanceSkill, 0.172);
  assert.deepEqual(initial.build.panel.leadBonuses, [
    { stat: '热熔伤害加成', value: 12 },
    { stat: '共鸣技能伤害加成', value: 12 },
  ]);
  assert.deepEqual(initial.catalog, []);
  assert.ok(initial.notices.some(notice => /暂定/.test(notice)));
  const steps = [basic, skill, basic, execute(rider), ready('resonanceSkill')];
  const replay = await tool.execute({ character: id, steps, compareEcho: { slot: 2, sonataId: 7 } });
  assert.ok(replay.ok);
  assert.deepEqual(
    replay.trace.map(step => step.action),
    ['普攻第一段', '心眼·劫', '心眼·征', rider, 'resonanceSkill'],
  );
  assert.equal(replay.trace[4].resources.赫羽三相次数, 2);
  assert.deepEqual(replay.damage?.unresolved, []);
  near(replay.damage?.hits[0].input.bonus, 0.82);
  near(replay.damage?.hits.find(hit => hit.step === 2)?.input.bonus, 1.652);
  near(replay.damage?.hits.find(hit => hit.step === 4)?.input.bonus, 1.12);
  assert.deepEqual(replay.comparison?.sets, { before: { 2: 5 }, after: { 2: 4, 7: 1 } });
  near(replay.comparison?.steps.find(step => step.step === 1)?.expected.delta, 0);
  const loss = replay.comparison?.steps.find(step => step.step === 2)?.expected.delta;
  assert.ok(loss !== undefined && loss < 0);
  const invalidSteps = [basic, execute('心眼·征')];
  const invalid = await tool.execute({
    character: id,
    steps: invalidSteps,
    compareEcho: { slot: 2, mainStat: '攻击' },
  });
  assert.equal(invalid.failure?.step, 2);
  assert.equal(invalid.comparison?.failure?.step, 2);
  assert.equal(invalid.comparison?.total, null);
  assert.deepEqual(invalid.trace[0].damageIds, [1205001000, 1205001001]);
  assert.equal(invalid.state.resources.离火.confidence, 'confirmed');
});

test('赫奕流明按伤害间隔与战技施放分别叠同一层数，满层窗口跨切人且不刷新', async () => {
  const b = createBattle({ character: id, resources: { 离火: 4 } });
  const first = b.run([skill, basic, input('heavyAttack')]);
  assert.ok(first.ok);
  const weaponOnHit = (step: number) =>
    first.events[step].filter(e => e.type === 'hit').map(e => e.modifiers.find(m => m.source === weapon)?.value);
  assert.deepEqual(weaponOnHit(0), [0.2, 0.24, 0.24, 0.24]);
  assert.deepEqual(weaponOnHit(1), [0.24, 0.24, 0.24, 0.24]);
  assert.equal(first.state.equipment?.stacks.灼羽, 6);
  assert.equal(first.state.equipment?.stacks.熔山裂谷, 1);
  assert.ok(
    !first.events
      .slice(1)
      .flat()
      .some(e => e.type === 'equipment'),
  );
  assert.ok(!b.run([expire('灼羽')]).ok);
  assert.equal(b.observe().equipment?.stacks.灼羽, 6);
  assert.ok(b.run([skill]).ok);
  assert.equal(b.observe().equipment?.stacks.灼羽, 11);
  assert.ok(b.run([input('swapOut'), ready('灼羽'), input('swapIn')]).ok);
  assert.equal(b.observe().equipment?.stacks.灼羽, 12);
  assert.ok(b.run([ready('灼羽'), basic]).ok);
  const capped = b.run([ready('灼羽'), basic]);
  assert.ok(capped.ok);
  assert.ok(
    capped.events[1].some(e => e.type === 'equipment' && e.key === '灼羽' && e.stacks === 14 && e.seconds === 12),
  );
  const more = b.run([ready('灼羽'), basic, ready('resonanceSkill'), skill]);
  assert.ok(more.ok);
  assert.equal(more.state.equipment?.stacks.灼羽, 14);
  assert.ok(!more.events.flat().some(e => e.type === 'equipment' && e.key === '灼羽'));
  assert.ok(b.run([expire('灼羽')]).ok);
  assert.equal(b.observe().equipment?.stacks.灼羽, undefined);
  assert.ok(!b.run([expire('灼羽')]).ok);
  assert.equal(createBattle({ character: id }).observe().equipment?.stacks.灼羽, undefined);

  const onlyHits = await tool.execute({ character: id, states: ['心眼'], steps: [basic] });
  assert.equal(onlyHits.state.equipment?.stacks.灼羽, 1);
  assert.equal(onlyHits.state.equipment?.stacks.熔山裂谷, undefined);
  const other = templateCharacter(1604);
  const signature = templateCharacter(id)?.weapon;
  assert.ok(other && signature);
  for (const [index, value] of [0.04, 0.05, 0.06, 0.07, 0.08].entries()) {
    const character = { ...other, weapon: { ...signature, resonanceLevel: index + 1 } };
    const prepared = prepareCombatant(character, battleTarget(1604));
    const attack = prepared.panel.contributions.filter(c => c.source === 'weapon_passive');
    assert.deepEqual(attack, [{ source: 'weapon_passive', stat: '攻击', value: 12 + index * 3, unit: 'percent' }]);
    assert.equal(prepared.panel.contributions.find(c => c.source === 'weapon' && c.stat === '攻击')?.value, 587.5);
    assert.equal(prepared.panel.contributions.find(c => c.source === 'weapon' && c.stat === '暴击伤害')?.value, 48.6);
    assert.ok(!prepared.panel.excluded.includes('weapon_conditional'));
    const axis = createBattle({ character: 1604, equipment: prepared.equipment, sequence: 0 }).run([skill]);
    assert.ok(axis.ok);
    near(axis.events[0].find(e => e.type === 'hit')?.modifiers.find(m => m.source === weapon)?.value, value * 5);
  }
});

test('梦魇燎照按首位生效一次，短按和骑行分别命中，并独立恢复声骸次数', async () => {
  const base = templateCharacter(id);
  assert.ok(base);
  const [first, second, ...rest] = base.echoes.items;
  const moved = {
    ...base,
    echoes: { ...base.echoes, items: [{ ...first, slot: 1 }, { ...second, slot: 0 }, ...rest] },
  };
  const noLead = prepareCombatant(moved, battleTarget(id));
  assert.equal(noLead.equipment.echo, undefined);
  assert.deepEqual(noLead.panel.leadBonuses, []);
  assert.equal(noLead.setup.fusionBonus, prepareTemplate(id)?.setup.fusionBonus);
  const result = await tool.execute({
    character: id,
    states: ['空中'],
    steps: [execute(rider), ready(rider), { ...execute(rider), holdHits: 1 }],
  });
  assert.ok(result.ok);
  assert.deepEqual(
    result.damage?.hits.map(h => [h.input.multiplier, h.event.damageId, h.input.bonus]),
    [
      [4.05, 28002301, 0.82],
      [2.835, 28002302, 0.82],
    ],
  );
  assert.deepEqual(
    result.trace.flatMap(s => s.ledger.filter(e => e.kind === 'hit').map(e => e.base)),
    [5.62, 3.93],
  );
  assert.equal(result.state.equipment?.charges, 0);
  assert.ok(result.state.states.includes('空中'));
  const blocked = await tool.execute({ character: id, steps: [execute(rider), execute(rider)] });
  assert.deepEqual(blocked.failure?.reason, { type: 'cooldown', group: rider });
});

test('熔山裂谷按实际件数经过两个门槛，五件增益施放时生效并可到期', () => {
  const base = templateCharacter(id);
  assert.ok(base);
  for (const pieces of [1, 2, 4, 5]) {
    const items = base.echoes.items.map((item, index) =>
      index < pieces ? item : { ...item, sonata: { id: 7, name: '隐世回光', pieces: 5 - pieces } },
    );
    const build = prepareCombatant({ ...base, echoes: { ...base.echoes, items } }, battleTarget(id));
    assert.equal(build.panel.sets[2], pieces);
    assert.equal(build.setup.fusionBonus, pieces >= 2 ? 0.7 : 0.6);
    assert.equal(build.equipment.sonata?.id, pieces === 5 ? 2 : undefined);
    const battle = createBattle({ character: id, equipment: build.equipment, sequence: 0 });
    const cast = battle.run([skill, basic]);
    assert.ok(cast.ok);
    for (const step of cast.events)
      assert.equal(
        step.find(e => e.type === 'hit')?.modifiers.find(m => m.source === '熔山裂谷')?.value,
        pieces === 5 ? 0.3 : undefined,
      );
    assert.equal(battle.run([expire('熔山裂谷')]).ok, pieces === 5);
    assert.ok(
      !battle.run([basic]).events[0].some(e => e.type === 'hit' && e.modifiers.some(m => m.source === '熔山裂谷')),
    );
  }
});

test('保存练度走相同 1205 模型及技能等级、共鸣链和实际装备', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-changli-'));
  const previous = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  t.after(() => {
    if (previous === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previous;
    rmSync(home, { recursive: true, force: true });
  });
  const role = { id: 'a/1', serverId: 'a', roleId: '1', roleName: '测试' };
  const grant: Grant = {
    token: 'fixture',
    deviceId: 'fixture',
    roles: [role],
    selected: role.id,
    account: { id: 'fixture' },
  };
  const savedTool = combatTool(toolText('zh'), {
    async readRecord() {
      return { kind: 'grant', payload: grant };
    },
    async modifyRecord() {
      throw new Error('unexpected write');
    },
    async deleteRecord() {
      throw new Error('unexpected delete');
    },
  });
  await assert.rejects(savedTool.execute({ character: id, saved: {} }), /缺少长离/);
  const character = templateCharacter(id);
  assert.ok(character?.weapon);
  character.chainUnlocked = 5;
  character.weapon.resonanceLevel = 3;
  character.skills = character.skills.map(entry => ({ ...entry, level: 4 }));
  saveSnapshot(
    grant,
    role,
    {
      roster: [{ id, name: character.name, error: { code: 'not-loaded' } }],
      order: [id],
      characters: [character],
      failures: [],
    },
    1234,
  );
  const replay = await savedTool.execute({
    character: id,
    saved: { echoSkillLevel: 3, fusionResistance: 0.2 },
    steps: [burst, input('heavyAttack'), execute(rider)],
  });
  assert.ok(replay.ok);
  assert.equal(replay.build?.source, 'saved');
  assert.equal(replay.build?.sequence, 5);
  assert.equal(replay.build?.weapon?.rank, 3);
  assert.equal(replay.damage?.hits[0].skillLevel, 4);
  assert.equal(replay.damage?.hits[0].input.resistance, 0.2);
  assert.equal(replay.damage?.hits[1].event.damageId, 1205007101);
  assert.equal(replay.damage?.hits.at(-1)?.input.multiplier, 3.15);
});

test('长离交接今汐，热熔与衍射分别积攒韶光，只有解放享受长离加深', () => {
  const jinhsi = 1304;
  const team = createTeam([{ character: id }, { character: jinhsi }, { character: 1503 }]);
  assert.ok(team.act(skill).ok);
  assert.ok(team.act(basic).ok);
  assert.ok(team.swap(jinhsi, 'intro').ok);
  for (const action of [burst, skill, basic, basic, basic, basic, skill]) assert.ok(team.act(action).ok);
  // 未声明间隔恢复，每种属性只能贡献一次直伤韶光。
  assert.deepEqual(
    readLedger(team.trace)
      .filter(entry => entry.character === jinhsi && entry.resource === '韶光')
      .map(entry => [entry.origin, entry.amount]),
    [
      [id, 1],
      [jinhsi, 1],
      [undefined, -2],
    ],
  );
  const { hits, unresolved } = settleCharacterDamage(
    jinhsi,
    team.trace.filter(step => step.character === jinhsi).map(step => step.events),
  );
  assert.deepEqual(unresolved, []);
  assert.deepEqual(
    hits.filter(hit => hit.input.amplification).map(hit => hit.input.amplification),
    [0.25, 0.25],
  );
  for (const hit of hits)
    assert.equal(
      hit.input.amplification,
      hit.event.type === 'hit' && hit.event.damageType === 'liberation' ? 0.25 : undefined,
    );
  assert.ok(team.observe(jinhsi).states.includes('同奏'));
  assert.ok(team.swap(id, 'intro').ok);
  assert.ok(team.observe(jinhsi).states.includes('驭时'));
  assert.deepEqual(team.observe(jinhsi).received, []);
  assert.equal(team.observe(id).resources.赫羽三相次数.value, 1);
});

test('三人联动区分延奏属性与类型、下一位、到期、切出，以及莫特斐一链战技协同', () => {
  function damage(team: ReturnType<typeof createTeam>, recipient: number) {
    return settleCharacterDamage(
      recipient,
      team.trace.filter(step => step.character === recipient).map(step => step.events),
    );
  }
  const fusionTeam = createTeam([{ character: id }, { character: 1204 }, { character: 1302 }]);
  assert.ok(fusionTeam.swap(1204, 'intro').ok);
  assert.ok(fusionTeam.act(burst).ok);
  assert.ok(fusionTeam.act(basic).ok);
  const fusion = damage(fusionTeam, 1204);
  near(
    fusion.hits.find(hit => hit.event.type === 'hit' && hit.event.damageType === 'liberation')?.input.amplification,
    0.45,
  );
  near(fusion.hits.find(hit => hit.event.type === 'hit' && hit.event.damageType === 'basic')?.input.amplification, 0.2);
  assert.ok(fusionTeam.swap(1302, 'normal').ok);
  assert.deepEqual(fusionTeam.observe(1204).received, []);
  assert.deepEqual(fusionTeam.observe(1302).received, []);
  assert.ok(fusionTeam.swap(1204, 'normal').ok);
  assert.equal(damage(fusionTeam, 1204).hits.at(-1)?.input.amplification, undefined);

  const nonFusion = createTeam([{ character: id }, { character: 1302 }, { character: 1204 }]);
  assert.ok(nonFusion.swap(1302, 'intro').ok);
  assert.ok(nonFusion.act(basic).ok);
  assert.ok(nonFusion.act(burst).ok);
  const electro = damage(nonFusion, 1302);
  assert.equal(
    electro.hits.find(hit => hit.event.type === 'hit' && hit.event.damageType === 'basic')?.input.amplification,
    undefined,
  );
  near(
    electro.hits.find(hit => hit.event.type === 'hit' && hit.event.damageType === 'liberation')?.input.amplification,
    0.25,
  );
  assert.ok(nonFusion.expire(1302, '奇正相生').ok);
  assert.ok(nonFusion.act(basic).ok);
  assert.deepEqual(nonFusion.observe(1302).received, []);
  assert.ok(!nonFusion.expire(1302, '奇正相生').ok);

  function coordinated(sequence: number) {
    const team = createTeam([
      { character: id, sequence: 4 },
      { character: 1204, sequence, states: ['浮翼狂想'] },
      { character: 1503 },
    ]);
    let before = team.trace.length;
    assert.ok(team.act(skill).ok);
    const count = team
      .traceSince(before)
      .filter(s => s.character === 1204)
      .flatMap(s => s.events)
      .filter(e => e.type === 'hit').length;
    assert.ok(team.swap(1503, 'normal').ok);
    assert.ok(team.observe(id).states.includes('心眼'));
    assert.equal(team.observe(id).resources.赫羽三相次数.value, 1);
    assert.ok(team.ready(1204, '加强音').ok);
    before = team.trace.length;
    const entry = team.swap(id, 'normal');
    assert.ok(entry.ok && entry.events.some(e => e.type === 'cast' && e.action === '切入·心眼·征'));
    assert.equal(team.observe(id).resources.离火.value, 1);
    assert.ok(!team.traceSince(before).some(s => s.character === 1204 && s.events.some(e => e.type === 'hit')));
    assert.ok(team.swap(1503, 'normal').ok);
    assert.ok(team.swap(id, 'intro').ok);
    assert.equal(team.observe(id).inputs.basicAttack, '心眼·冲');
    assert.ok(team.swap(1503, 'normal').ok);
    assert.ok(
      damage(team, 1503)
        .hits.at(-1)
        ?.event.modifiers.some(m => m.source === '饰我所言'),
    );
    return count;
  }
  assert.equal(coordinated(1), 2);
  assert.equal(coordinated(0), 0);
});
