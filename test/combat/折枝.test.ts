import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createBattle,
  createTeam,
  prepareTemplate,
  readLedger,
  settleCharacterDamage,
  type Input,
  type Command,
} from '../../src/combat/index.ts';
import { templateCharacter, battleTarget } from '../../src/combat/builds/templates.ts';
import { prepareCombatant } from '../../src/combat/builds/combatant.ts';
import { combatTool } from '../../src/host/tools/combat.ts';
import { toolText } from '../../src/host/tools/common.ts';
import { saveSnapshot } from '../../src/host/snapshot.ts';
import type { Grant } from '../../src/host/grant.ts';
import { 高天共奏之曲 } from '../../src/combat/sonatas/高天共奏之曲/index.ts';

const id = 1105;
const jinhsi = 1304;
const input = (input: Input) => ({ type: 'input' as const, input });
const execute = (action: string) => ({ type: 'execute' as const, action });
const ready = (group: string) => ({ type: 'cooldownReady' as const, group });
const expire = (state: string) => ({ type: 'stateExpired' as const, state });
const basic = input('basicAttack');
const skill = input('resonanceSkill');
const burst = input('liberation');
const tick: Command = { type: 'periodicTick', state: '墨鹤' };
const combo = [basic, basic, basic, skill, basic, skill, skill, skill];
const tool = combatTool(toolText('zh'));

test('公开工具模板、逐击倍率回能、拒绝和换装', async () => {
  const initial = await tool.execute({ character: id });
  assert.equal(initial.build?.source, 'template');
  assert.equal(initial.build?.weapon?.id, 21050026);
  assert.equal(initial.build?.sequence, 0);
  assert.deepEqual(initial.build?.passives, ['挥毫', '点睛']);
  assert.deepEqual(
    initial.build?.slots?.map(s => [s.cost, s.sonata?.id, s.mainStats[0].name, s.mainStats[0].value]),
    [
      [4, 8, '暴击', '22%'],
      [3, 8, '冷凝伤害加成', '30%'],
      [3, 8, '冷凝伤害加成', '30%'],
      [1, 8, '攻击', '18%'],
      [1, 8, '攻击', '18%'],
    ],
  );
  assert.equal(initial.build?.slots?.[0].id, 6000052);
  assert.deepEqual(
    initial.build?.slots?.map(s => s.subStats.map(v => [v.name, v.value])),
    [
      [
        ['暴击', '8.1%'],
        ['暴击伤害', '16.2%'],
      ],
      ...Array.from({ length: 2 }, () => [
        ['暴击', '8.1%'],
        ['暴击伤害', '16.2%'],
        ['普攻伤害加成', '8.6%'],
      ]),
      ...Array.from({ length: 2 }, () => [
        ['暴击', '8.1%'],
        ['暴击伤害', '16.2%'],
        ['攻击', '8.6%'],
      ]),
    ],
  );
  assert.deepEqual(initial.build?.panel.leadBonuses, []);
  assert.equal(initial.build?.panel.stats.共鸣效率, 110);
  assert.equal(initial.build?.setup.typeBonus?.basic, 0.172);
  const replay = await tool.execute({
    character: id,
    resources: { 灵韵: 45 },
    steps: [...combo, burst, basic, tick, execute('无常凶鹭')],
    compareEcho: { slot: 2, mainStat: '攻击' },
  });
  assert.ok(replay.ok, JSON.stringify(replay.failure));
  assert.deepEqual(replay.damage?.unresolved, []);
  assert.equal(replay.state.resources.灵韵.value, 10);
  const energy = replay.trace[0].ledger.find(e => e.source === 'hit:110500101');
  assert.equal(energy?.base, 0.75);
  assert.equal(energy?.efficiency, 1.1);
  assert.equal(energy?.amount, 0.825);
  const hit = replay.damage?.hits.find(h => h.event.type === 'hit' && h.event.damageId === 110511002);
  assert.equal(hit?.input.multiplier, 2.9822);
  assert.equal(replay.damage?.hits.filter(h => h.event.action === '极意·神来之笔').length, 3);
  assert.equal(replay.damage?.hits.find(h => h.event.action === '墨鹤')?.input.multiplier, 0.6521);
  assert.equal(replay.damage?.hits.find(h => h.event.action === '无常凶鹭')?.input.multiplier, 3.1056);
  assert.ok(replay.comparison?.total);
  const invalid = await tool.execute({ character: id, steps: [execute('神来之笔')] });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.state.resources.灵韵.value, 0);
  assert.equal(invalid.trace.length, 0);
});

test('灵韵、地空鹤影、派生、普通切人和非法动作', () => {
  const battle = createBattle({ character: id, sequence: 0, resources: { 灵韵: 59 }, stamina: 100 });
  assert.ok(battle.run([skill]).ok);
  assert.equal(battle.observe().resources.灵韵.value, 59);
  assert.ok(!battle.observe().states.some(s => s.startsWith('鹤影')));
  assert.ok(battle.run([basic]).ok);
  assert.ok(battle.observe().states.includes('鹤影·中'));
  assert.equal(battle.observe().resources.灵韵.value, 29);
  assert.ok(battle.run([skill]).ok);
  assert.equal(battle.observe().resources.极意.value, 1);
  const before = battle.observe();
  assert.equal(battle.execute('极意·神来之笔').ok, false);
  assert.deepEqual(battle.observe(), before);
  const air = createBattle({ character: id, sequence: 0, resources: { 灵韵: 90 } });
  assert.ok(air.run([input('jump'), skill, basic]).ok);
  assert.ok(air.observe().states.includes('鹤影·左·空中'));
  assert.ok(air.observe().states.includes('鹤影·右·空中'));
  assert.ok(air.observe().states.includes('鹤影·中·空中'));
  assert.ok(air.run([skill, skill, skill]).ok);
  assert.ok(air.observe().states.includes('空中'));
  assert.equal(air.observe().resources.极意.value, 0);
  assert.ok(!air.observe().states.some(s => s.startsWith('鹤影')));
  assert.ok(air.run([input('swapOut'), input('swapIn')]).ok);
  assert.ok(!air.observe().states.includes('空中'));
  const hold = createBattle({ character: id, sequence: 0, resources: { 灵韵: 60 } });
  assert.ok(hold.execute('以形写神·长按').ok);
  assert.ok(hold.observe().states.includes('鹤影·左·空中'));
  assert.equal(hold.observe().resources.灵韵.value, 0);
});

test('墨鹤显式延迟、间隔、窗口及上限，不能自触发', () => {
  const battle = createBattle({ character: id, sequence: 0 });
  assert.ok(battle.run([burst]).ok);
  assert.equal(battle.run([tick]).ok, false);
  assert.ok(battle.run([basic]).ok);
  assert.equal(battle.observe().resources.墨鹤待召.value, 3);
  assert.ok(battle.run([tick]).ok);
  const before = battle.observe();
  assert.equal(battle.run([tick]).ok, false);
  assert.deepEqual(battle.observe(), before);
  for (let i = 0; i < 2; i++) assert.ok(battle.run([ready('墨鹤·召唤间隔'), tick]).ok);
  assert.equal(battle.observe().resources.墨鹤待召.value, 0);
  assert.ok(battle.run([ready('墨鹤·召唤间隔')]).ok);
  assert.equal(battle.run([tick]).ok, false);
  assert.ok(battle.run([ready('墨鹤·触发间隔'), basic]).ok);
  assert.ok(battle.run([expire('墨鹤·召唤窗口')]).ok);
  assert.equal(battle.run([tick]).ok, false);
  const cap = createBattle({
    character: id,
    sequence: 0,
    states: ['虚实境趣', '墨鹤·召唤窗口'],
    resources: { 墨鹤次数: 20, 墨鹤待召: 3 },
  });
  assert.ok(cap.run([tick]).ok);
  assert.equal(cap.observe().resources.墨鹤次数.value, 21);
  assert.ok(!cap.observe().states.includes('虚实境趣'));
  const s5 = createBattle({
    character: id,
    sequence: 5,
    states: ['虚实境趣', '墨鹤·召唤窗口'],
    resources: { 墨鹤次数: 2, 墨鹤待召: 3 },
  });
  const result = s5.run([tick]);
  assert.ok(result.ok);
  assert.deepEqual(
    result.events[0].filter(e => e.type === 'hit').map(e => e.damageId),
    [110504002, 110504102],
  );
});

test('今汐队真实协同韶光、提白固定回能和轻云凶鹭交接，切出失效', () => {
  const team = createTeam([
    { character: id, resources: { 灵韵: 90 } },
    { character: jinhsi, energyRegen: 2 },
    { character: 1102 },
  ]);
  for (const step of [skill, basic, skill, skill, skill, burst, execute('无常凶鹭')])
    assert.ok(team.act(step).ok, JSON.stringify(step));
  assert.ok(team.swap(jinhsi, 'intro').ok);
  const received = team.observe(jinhsi).received;
  assert.ok(received.some(b => b.source === '轻云出月' && b.value === 0.225));
  assert.ok(received.some(b => b.source === '无常凶鹭' && b.value === 0.12));
  const ledger = readLedger(team.trace);
  assert.ok(ledger.some(e => e.character === id && e.source === 'hit:110510101' && e.efficiency === 1.1));
  assert.ok(
    ledger.some(
      e => e.character === id && e.source === 'fixed:无常凶鹭' && e.amount === 10 && e.efficiency === undefined,
    ),
  );
  assert.ok(
    ledger.some(e => e.character === jinhsi && e.kind === 'fixed' && e.source === 'fixed:点睛' && e.amount === 15),
  );
  assert.ok(team.tick(id, '墨鹤').ok);
  const coordinated = team.trace.flatMap(s => s.events).filter(e => e.type === 'hit' && e.action === '墨鹤');
  assert.equal(coordinated.length, 1);
  assert.ok(coordinated[0].type === 'hit');
  assert.equal(coordinated[0].source, id);
  assert.equal(coordinated[0].coordinated, true);
  assert.ok(coordinated[0].modifiers.some(m => m.source === '琼枝冰绡' && m.value === 0.52));
  assert.ok(
    readLedger(team.trace).some(
      e => e.character === jinhsi && e.resource === '韶光' && e.origin === id && e.amount === 2,
    ),
  );
  assert.ok(team.act(skill).ok);
  const damage = settleCharacterDamage(
    jinhsi,
    team.trace.filter(s => s.character === jinhsi).map(s => s.events),
  );
  assert.deepEqual(damage.unresolved, []);
  assert.ok(damage.hits.some(h => h.input.amplification === 0.25));
  assert.ok(damage.hits.some(h => h.event.type === 'hit' && h.event.damageType === 'intro' && !h.input.amplification));
  assert.ok(team.swap(1102, 'normal').ok);
  assert.ok(!team.observe(jinhsi).received.some(b => b.source === '提白'));
  const noTransfer = createTeam([{ character: id }, { character: jinhsi }, { character: 1102 }]);
  assert.ok(noTransfer.swap(jinhsi, 'normal').ok);
  assert.equal(noTransfer.observe(jinhsi).received.length, 0);
});

test('折枝交接相里要按伤害类型加深，墨鹤与链式分别结算今汐韶光', () => {
  const yao = 1305;
  const team = createTeam([{ character: id }, { character: yao }, { character: jinhsi }]);
  assert.ok(team.act(burst).ok);
  assert.ok(team.act(execute('无常凶鹭')).ok);
  assert.ok(team.swap(yao, 'intro').ok);
  for (const step of [skill, burst, skill, basic, skill]) assert.ok(team.act(step).ok);
  const damage = settleCharacterDamage(
    yao,
    team.trace.filter(step => step.character === yao).map(step => step.events),
  );
  assert.deepEqual(damage.unresolved, []);
  const boosted = damage.hits.filter(hit => hit.input.amplification === 0.25);
  assert.deepEqual([...new Set(boosted.map(hit => hit.event.action))], ['基本推衍', '一相万殊']);
  const law = damage.hits.filter(hit => hit.event.action === '万方法则');
  assert.equal(law.length, 5);
  assert.ok(law.every(hit => hit.input.amplification === undefined));
  assert.ok(team.tick(id, '墨鹤').ok);
  assert.ok(team.swap(id, 'intro').ok);
  // 恢复导电直伤间隔，单独观察链式给今汐的韶光。
  assert.ok(team.ready(jinhsi, '韶华共济·导电伤害').ok);
  assert.ok(team.act(basic).ok);
  const gains = readLedger(team.trace).filter(e => e.character === jinhsi && e.resource === '韶光');
  assert.deepEqual(
    gains.map(e => [e.origin, e.amount]),
    [
      [yao, 1],
      [id, 1],
      [id, 2],
      [yao, 1],
    ],
  );
});

test('忌炎克己保留协同判定，今汐同时获得气动伤害与协同的韶光', () => {
  const team = createTeam([{ character: 1404 }, { character: id }, { character: jinhsi }]);
  assert.ok(team.swap(id, 'intro').ok);
  assert.ok(team.act(input('heavyAttack')).ok);
  const wind = readLedger(team.trace).filter(e => e.character === jinhsi && e.resource === '韶光' && e.origin === 1404);
  assert.deepEqual(
    wind.map(e => e.amount),
    [1, 2],
  );
});

test('高天可接受显式墨鹤暴击，非暴击不触发', () => {
  const team = createTeam([
    { character: id, sequence: 0, equipment: { sonata: 高天共奏之曲(5) } },
    { character: jinhsi },
    { character: 1102 },
  ]);
  assert.ok(team.act(burst).ok);
  assert.ok(team.swap(jinhsi, 'intro').ok);
  assert.ok(team.tick(id, '墨鹤').ok);
  assert.ok(!team.observe(id).buffs.some(b => b.source === '高天共奏之曲'));
  assert.ok(team.ready(id, '墨鹤·召唤间隔').ok);
  assert.ok(team.tick(id, '墨鹤', true).ok);
  assert.ok(team.observe(id).buffs.some(b => b.source === '高天共奏之曲' && b.value === 0.2));
  assert.ok(team.act(basic).ok);
  const damage = settleCharacterDamage(
    jinhsi,
    team.trace.filter(s => s.character === jinhsi).map(s => s.events),
  );
  assert.ok(
    damage.hits.some(h =>
      h.event.modifiers.some(m => m.source === '高天共奏之曲' && m.stat === 'attackPercent' && m.value === 0.2),
    ),
  );
});

test('保存练度走真实配装及技能等级', async t => {
  const tmp = mkdtempSync(join(tmpdir(), 'zhezhi-test-'));
  const previous = process.env.DSH_HOME;
  process.env.DSH_HOME = tmp;
  t.after(() => {
    if (previous === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previous;
    rmSync(tmp, { recursive: true, force: true });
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
  await assert.rejects(savedTool.execute({ character: id, saved: {} }), /缺少折枝/);
  const character = templateCharacter(id);
  assert.ok(character?.weapon);
  character.weapon.resonanceLevel = 3;
  character.skills = character.skills.map(s => ({ ...s, level: 4 }));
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
  const result = await savedTool.execute({
    character: id,
    saved: { echoSkillLevel: 3 },
    steps: [basic, skill, execute('无常凶鹭')],
  });
  assert.ok(result.ok);
  assert.equal(result.build?.source, 'saved');
  assert.equal(result.build?.weapon?.rank, 3);
  assert.equal(result.damage?.hits[0].skillLevel, 4);
  assert.equal(result.damage?.hits.at(-1)?.input.multiplier, 2.5233);
  assert.equal(prepareTemplate(id)?.panel.gaps.length, 0);
});

test('指定左右中、空中闪避重置和极意到期', () => {
  const battle = createBattle({ character: id, sequence: 0, resources: { 灵韵: 90 }, stamina: 100 });
  assert.ok(battle.run([execute('以形写神·长按'), basic, execute('神来之笔·鹤影·右')]).ok);
  assert.ok(battle.observe().states.includes('鹤影·左·空中'));
  assert.ok(!battle.observe().states.includes('鹤影·右·空中'));
  assert.ok(battle.run([input('dodge')]).ok);
  assert.equal(battle.run([input('dodge')]).ok, false);
  assert.ok(battle.run([execute('神来之笔·鹤影·左')]).ok);
  assert.ok(battle.run([input('dodge')]).ok);
  assert.ok(battle.run([expire('极意')]).ok);
  assert.equal(battle.observe().resources.极意.value, 0);
  assert.ok(battle.run([execute('神来之笔·鹤影·中')]).ok);
  assert.ok(!battle.observe().states.includes('空中'));
  assert.equal(battle.observe().resources.墨鹤次数.max, 21);
  assert.equal(createBattle({ character: id, sequence: 2 }).observe().resources.墨鹤次数.max, 27);
});

test('提白仅适用冷凝和技能，两个条件可叠加，显式到期同时失效', () => {
  const team = createTeam([{ character: id }, { character: 1102 }, { character: jinhsi }]);
  assert.ok(team.swap(1102, 'intro').ok);
  assert.ok(team.observe(1102).received.some(b => b.source === '轻云出月'));
  assert.ok(!team.observe(1102).received.some(b => b.source === '无常凶鹭'));
  assert.ok(team.act(skill).ok);
  assert.ok(team.act(basic).ok);
  const hits = settleCharacterDamage(
    1102,
    team.trace.filter(s => s.character === 1102).map(s => s.events),
  ).hits;
  assert.ok(
    hits.some(h => h.event.type === 'hit' && h.event.damageType === 'resonanceSkill' && h.input.amplification === 0.45),
  );
  assert.ok(hits.some(h => h.event.type === 'hit' && h.event.damageType === 'basic' && h.input.amplification === 0.2));
  assert.ok(team.expire(1102, '提白').ok);
  assert.ok(!team.observe(1102).received.some(b => b.source === '提白'));
});

test('琼枝冰绡各精炼仅三层延奏转换后台增益，普通切出和不足三层均不转换', () => {
  const template = prepareTemplate(id);
  assert.ok(template);
  for (let rank = 1; rank <= 5; rank++) {
    const member = templateCharacter(id);
    assert.ok(member?.weapon);
    member.weapon.resonanceLevel = rank;
    const prepared = prepareCombatant(member, battleTarget(id));
    const weapon = prepared.equipment.weapon;
    assert.ok(weapon);
    const battle = createBattle({ character: id, sequence: 0, resources: { 灵韵: 90 }, equipment: { weapon } });
    assert.ok(battle.run([skill, basic, skill, skill, burst, basic, execute('提白')]).ok);
    const result = battle.run([tick]);
    assert.ok(result.ok);
    const hit = result.events[0].find(e => e.type === 'hit');
    assert.ok(hit?.type === 'hit');
    assert.ok(
      hit.modifiers.some(
        m => m.source === '琼枝冰绡' && Math.abs(m.value - [0.52, 0.65, 0.78, 0.91, 1.04][rank - 1]) < 1e-9,
      ),
    );
    assert.ok(battle.run([expire('琼枝冰绡·后台')]).ok);
    assert.ok(battle.run([ready('墨鹤·召唤间隔')]).ok);
    const after = battle.run([tick]);
    assert.ok(after.ok);
    assert.ok(!after.events[0].some(e => e.type === 'hit' && e.modifiers.some(m => m.source === '琼枝冰绡')));
  }
  for (const [steps, handover] of [
    [[skill, basic, skill, skill], input('swapOut')],
    [[skill], execute('提白')],
  ] as const) {
    const battle = createBattle({ character: id, resources: { 灵韵: 90 } });
    assert.ok(battle.run([...steps, burst, basic, handover]).ok);
    const result = battle.run([tick]);
    assert.ok(result.ok);
    assert.ok(!result.events[0].some(e => e.type === 'hit' && e.modifiers.some(m => m.source === '琼枝冰绡')));
  }
});

test('低影响资源估测累计留痕，重击不打断普攻，封顶回到确定值', async () => {
  const initial = await tool.execute({ character: id, sequence: 0 });
  assert.ok(initial.catalog?.some(e => e.action === '重击'));
  const battle = createBattle({ character: id, sequence: 0, resources: { 灵韵: 75 } });
  assert.ok(battle.run([basic, input('heavyAttack')]).ok);
  assert.equal(battle.observe().inputs.basicAttack, '普攻2');
  const after = battle.run([basic]);
  assert.ok(after.ok);
  assert.equal(after.state.resources.灵韵.value, 90);
  assert.equal(after.state.resources.灵韵.confidence, 'confirmed');
  assert.ok(after.estimates.some(e => e.action === '重击'));
});

test('一三四六链按施放事件叠层、固定回能和追加白鹤，二链增加主墨鹤上限', () => {
  const battle = createBattle({ character: id, sequence: 6, passives: ['挥毫'], resources: { 灵韵: 90 } });
  const result = battle.run([skill, basic, skill, skill, skill, burst]);
  assert.ok(result.ok);
  const last = result.events[4];
  assert.ok(
    last.some(e => e.type === 'resource' && e.kind === 'fixed' && e.source === 'fixed:骨法用笔' && e.amount === 15),
  );
  assert.ok(last.some(e => e.type === 'buff' && e.source === '挥毫' && e.value === 0.18));
  assert.ok(last.some(e => e.type === 'buff' && e.source === '应物象形' && Math.abs(e.value - 0.45) < 1e-10));
  assert.ok(last.some(e => e.type === 'buff' && e.source === '骨法用笔' && e.stat === 'critRate' && e.value === 0.1));
  assert.equal(result.events.flat().filter(e => e.type === 'hit' && e.action === '传移摹写').length, 3);
  assert.ok(result.events[5].some(e => e.type === 'buff' && e.scope === 'team' && e.source === '随类赋彩'));
  const cap = createBattle({
    character: id,
    sequence: 2,
    states: ['虚实境趣', '墨鹤·召唤窗口'],
    resources: { 墨鹤次数: 26, 墨鹤待召: 3 },
  });
  assert.ok(cap.run([tick]).ok);
  assert.equal(cap.observe().resources.墨鹤次数.value, 27);
  assert.ok(!cap.observe().states.includes('虚实境趣'));
});

test('构形短按和长按派生窗口可分别到期，窗口丢失不消费灵韵', () => {
  const battle = createBattle({ character: id, sequence: 0, resources: { 灵韵: 90 } });
  assert.ok(battle.run([skill]).ok);
  assert.equal(battle.observe().inputs.basicAttack, '重击·构形');
  assert.equal(battle.observe().inputs.heavyAttack, '重击');
  assert.ok(battle.run([expire('构形·短按可用')]).ok);
  const before = battle.observe();
  assert.equal(battle.execute('重击·构形').ok, false);
  assert.deepEqual(battle.observe(), before);
  assert.ok(battle.run([skill]).ok);
  assert.equal(battle.observe().inputs.heavyAttack, '重击·构形');
  assert.ok(battle.run([expire('构形·长按可用')]).ok);
  assert.equal(battle.observe().inputs.heavyAttack, '重击');
});

test('无常凶鹭长按逐击与独立湮灭抗性，换掉一件轻云保留二件面板', async () => {
  const replay = await tool.execute({
    character: id,
    enemy: { glacioResistance: 0.2, havocResistance: 0.4 },
    steps: [basic, { ...execute('无常凶鹭'), holdHits: 2 }],
    compareEcho: { slot: 2, sonataId: 7 },
  });
  assert.ok(replay.ok);
  assert.deepEqual(
    replay.damage?.hits.map(h => h.input.resistance),
    [0.2, 0.2, 0.4, 0.4],
  );
  assert.deepEqual(
    replay.damage?.hits.filter(h => h.event.type === 'echoHit').map(h => h.input.multiplier),
    [0.5572, 0.5572],
  );
  const fixed = replay.trace[1].ledger.filter(e => e.kind === 'fixed');
  assert.deepEqual(
    fixed.map(e => [e.source, e.amount]),
    [['fixed:无常凶鹭', 10]],
  );
  assert.deepEqual(replay.comparison?.sets, { before: { 8: 5 }, after: { 7: 1, 8: 4 } });
  assert.equal(replay.comparison?.panel.共鸣效率.delta, 0);
  const team = createTeam([{ character: id }, { character: jinhsi }, { character: 1102 }]);
  assert.ok(team.act(execute('无常凶鹭')).ok);
  assert.ok(team.expire(id, '无常凶鹭').ok);
  assert.ok(team.swap(jinhsi, 'intro').ok);
  assert.ok(!team.observe(jinhsi).received.some(b => b.source === '无常凶鹭'));
});
