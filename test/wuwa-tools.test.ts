import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Grant } from '../src/host/grant.ts';
import { saveSnapshot } from '../src/host/snapshot.ts';
import { characterTool } from '../src/host/tools/characters.ts';
import { combatTool } from '../src/host/tools/combat.ts';
import { toolText } from '../src/host/tools/common.ts';
import { scoreTool } from '../src/host/tools/score.ts';
import type { Character, CharacterFailure } from '../src/shared/protocol.ts';
import { scoreEcho, selectCalcMap } from '../src/shared/scoring/index.ts';

const text = toolText('zh');
const score = scoreTool(text).execute;
const echo = {
  cost: 4,
  mainStats: { 暴击率: '22%', 攻击: '150' },
  subStats: { '攻击%': '8.6%', 攻击: '40', 防御: '60' },
};
const props = [
  ['暴击', '22%'],
  ['攻击', '150'],
  ['攻击', '8.6%'],
  ['攻击', '40'],
  ['防御', '60'],
];

test('scores unfinished candidates independently with flat, percentage and zero contributions', async () => {
  const batch = await score({ character: '长离', echoes: [echo, { ...echo, subStats: {} }] });
  const expected = scoreEcho({
    cost: 4,
    props: props.map(([attributeName, attributeValue]) => ({ attributeName, attributeValue })),
    calcMap: selectCalcMap('1205'),
  });
  const [first, second] = batch.echoes;
  assert.equal(first.score, expected.score);
  assert.equal(first.grade, expected.level.toUpperCase());
  assert.ok(first.breakdown && second.score !== null);
  assert.equal(first.breakdown[4].score, 0);
  assert.ok(first.breakdown[2].score > first.breakdown[3].score);
  assert.ok(Math.abs(first.breakdown.reduce((sum, item) => sum + item.score, 0) - expected.score) < 0.011);
  assert.equal(batch.totalScore, Number((expected.score + second.score).toFixed(2)));
  assert.ok(batch.notices.includes(text.partial));
});

test('selects conditional schemes and identifies missing conditions and generic weights', async () => {
  const echoes = [echo];
  assert.ok((await score({ character: '心', echoes })).notices.includes(text.missingChain));
  assert.equal((await score({ character: 1311, chain: 6, echoes })).scheme, selectCalcMap('1311', { chain: 6 }).name);
  assert.ok((await score({ character: '菲比', echoes })).notices.includes(text.missingSonata));
  const sonata = '此间永驻之光';
  assert.equal((await score({ character: '菲比', sonata, echoes })).scheme, selectCalcMap('1506', { ph: sonata }).name);
  assert.ok((await score({ character: 1213, echoes })).notices.includes(text.fallback));
});

test('rejects multiple targets, invalid costs and malformed stats, and excludes off-element damage', async () => {
  const input = { character: '长离', echoes: [echo] };
  await assert.rejects(score({ ...input, character: ['长离', '菲比'] }), /参数/);
  await assert.rejects(score({ ...input, character: '未知' }), /未收录/);
  for (const invalid of [{ cost: 2 }, { subStats: { 暴击: '错' } }, { mainStats: { 攻击: '10' } }]) {
    await assert.rejects(score({ ...input, echoes: [{ ...echo, ...invalid }] }), /词条/);
  }
  const echoes = [{ cost: 3, mainStats: { 冷凝伤害加成: '30%', 攻击: '100' }, subStats: {} }];
  await assert.rejects(score({ ...input, echoes }), /属性/);
  const result = await score({ ...input, echoes, element: '热熔' });
  assert.equal(result.echoes[0].breakdown?.[0].score, 0);
});

test('reads only saved rows of the selected binding, retaining old detail times on partial failure', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-tools-'));
  const original = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  t.after(() => {
    if (original === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = original;
    rmSync(home, { recursive: true, force: true });
  });
  const role = { id: 'a/1', serverId: 'a', roleId: '1', roleName: '玩家' };
  const other = { ...role, id: 'b/1', serverId: 'b' };
  const grant: Grant = {
    token: 'secret',
    deviceId: 'device',
    roles: [role, other],
    selected: role.id,
    account: { id: 'me' },
  };
  let current: Grant | undefined;
  const tool = characterTool(
    {
      async readRecord() {
        return current && { kind: 'grant', payload: current };
      },
      async modifyRecord() {
        throw new Error('unexpected write');
      },
      async deleteRecord() {
        throw new Error('unexpected delete');
      },
    },
    text,
  );
  const run = (args: unknown) => tool.execute(args, { signal: new AbortController().signal });
  const list = { operation: 'list' };
  await assert.rejects(run(list), /登录/);
  current = grant;
  const empty = await run(list);
  assert.match(empty.notices.join(), /频繁更新.*风控/);
  assert.deepEqual(empty, JSON.parse(JSON.stringify(empty)));
  const roster: CharacterFailure[] = [
    { id: 1205, name: '长离', error: { code: 'not-loaded' } },
    { id: 1102, name: '散华', error: { code: 'not-loaded' } },
  ];
  const order = [1205, 1102];
  const stats = props.map(([name, value]) => ({ name, value }));
  const character: Character = {
    id: 1205,
    name: '长离',
    level: 90,
    starLevel: 5,
    element: { id: 2, name: '热熔' },
    weaponType: { id: 1, name: '迅刀' },
    chainUnlocked: 2,
    skills: [],
    chains: [],
    attributes: [{ name: '攻击', value: '2100' }],
    echoes: {
      cost: 4,
      items: [
        {
          id: 1,
          name: '声骸',
          cost: 4,
          slot: 2,
          quality: 5,
          level: 15,
          mainStats: stats.slice(0, 1),
          subStats: stats.slice(1),
        },
      ],
    },
  };
  saveSnapshot(grant, role, { roster, order, characters: [character], failures: [] }, 1000);
  saveSnapshot(
    grant,
    role,
    { roster, order, characters: [], failures: [{ ...roster[0], error: { code: 'upstream-verification' } }] },
    2000,
  );
  const summary = await run(list);
  assert.deepEqual(summary, JSON.parse(JSON.stringify(summary)));
  assert.deepEqual(
    summary.characters.map(row => row.loaded),
    [true, false],
  );
  assert.equal(summary.characters[0].updatedAt, new Date(1000).toISOString());
  assert.equal(summary.characters[0].issue, 'upstream-verification');
  assert.ok(summary.notices.includes(text.update));
  const detail = { operation: 'detail', characters: [1205, '散华', '未知'], include: ['scoring'] };
  const result = await run(detail);
  assert.deepEqual(result.missing, ['未知']);
  assert.deepEqual(result, JSON.parse(JSON.stringify(result)));
  const saved = result.characters[0];
  assert.ok('scoring' in saved && saved.scoring);
  assert.ok(!('attributes' in saved));
  assert.equal(saved.scoring.echoes[0].slot, 3);
  assert.equal(saved.scoring.totalScore, (await score({ character: '长离', echoes: [echo] })).totalScore);
  for (const input of [
    { operation: 'refresh' },
    { operation: 'update' },
    { ...detail, force: true },
    { ...detail, include: ['token'] },
  ]) {
    await assert.rejects(run(input), /参数/);
  }
  for (const switched of [{ selected: other.id }, { account: { id: 'another' } }]) {
    current = { ...grant, ...switched };
    assert.deepEqual((await run(list)).characters, []);
  }
  current = undefined;
  await assert.rejects(run(detail), /登录/);
});

test('wuwa_combat renders model estimates and flags the action relying on them, even on failure', async () => {
  const tool = combatTool(text);
  const query = await tool.execute({ character: 1604 });
  assert.equal(query.catalog?.length, 8);
  assert.deepEqual(query.estimates, []);
  const args = {
    character: 1604,
    sequence: 0,
    resources: { 暗流: 95 },
    steps: [
      { type: 'input', input: 'basicAttack' },
      { type: 'input', input: 'heavyAttack' },
      { type: 'execute', action: '行刃' },
    ],
  };
  const result = await tool.execute(args);
  assert.deepEqual(result, JSON.parse(tool.output.render(args, result)[0].text));
  assert.equal(result.ok, false);
  assert.equal(result.failure?.step, 3);
  assert.deepEqual(
    result.estimates.map(item => [item.action, item.amount, item.confidence]),
    [['普攻第一段', 5, 'estimated']],
  );
  assert.equal(result.trace[0].change?.confidence, 'estimated');
  assert.equal(result.trace[0].change?.before.value, 95);
  assert.equal(result.trace[0].change?.after.value, 100);
  assert.equal(result.trace[1].damageType, 'heavy');
  assert.equal(result.trace[1].node, 7);
  assert.equal(result.trace[1].estimatedResource, '暗流');
  assert.equal(result.trace[1].action, '灭音');
  assert.match(result.notices.join(), /估测/);
  const confirmed = await tool.execute({
    character: 1604,
    states: ['暗涌'],
    resources: { 暗流: 25 },
    steps: [{ type: 'execute', action: '破命' }],
  });
  assert.deepEqual(confirmed.estimates, []);
  assert.equal(confirmed.state.resources.暗流.confidence, 'confirmed');
  assert.equal(confirmed.state.resources.暗流.value, 65);
  await assert.rejects(
    tool.execute({ character: 1604, steps: [{ type: 'execute', action: '行刃', amount: 50 }] }),
    /参数/,
  );
});

test('wuwa_combat explains the estimate basis and rejects partial hits', async () => {
  const tool = combatTool(text);
  const result = await tool.execute({
    character: 1604,
    steps: [
      { type: 'execute', action: '重击' },
      { type: 'input', input: 'basicAttack' },
    ],
  });
  assert.match(result.estimates[0].basis, /28.*7.*8/);
  assert.match(result.estimates[1].basis, /30/);
  assert.equal(result.estimates[1].uses[0].amount, 7);
  await assert.rejects(
    tool.execute({ character: 1604, steps: [{ type: 'input', input: 'basicAttack', landedHits: 0 }] }),
    /参数/,
  );
});

test('wuwa_combat exposes chain effects, all resource changes, swaps and passive cooldowns in a single replay', async () => {
  const tool = combatTool(text);
  const args = {
    character: 1604,
    active: false,
    sequence: 6,
    passives: ['变格', '拢音'],
    hp: { current: 500, max: 1000 },
    resources: { 暗流: 70, resonance: 125 },
    steps: [
      { type: 'input', input: 'intro' },
      { type: 'execute', action: '灭音' },
      ...Array.from({ length: 5 }, () => ({ type: 'input', input: 'basicAttack' })),
      { type: 'cooldownReady', group: '拢音' },
      { type: 'execute', action: '临渊死寂' },
      { type: 'execute', action: '唤声' },
    ],
  };
  const result = await tool.execute(args);
  assert.ok(result.ok);
  assert.deepEqual(result, JSON.parse(tool.output.render(args, result)[0].text));
  assert.equal(result.trace[0].resources.暗流, 100);
  assert.equal(result.trace[0].resources.resonance, 125);
  assert.equal('concerto' in result.state.resources, false);
  await assert.rejects(tool.execute({ ...args, resources: { concerto: 90 } }));
  assert.equal(result.trace[1].modifiers?.length, 0);
  assert.deepEqual(
    result.trace[2].modifiers?.map(m => m.source),
    ['变格', '暗涌潮升', '尘声湮灭'],
  );
  assert.ok(result.trace[6].effects.some(e => e.type === 'additionalDamage'));
  assert.equal(result.state.hp?.current, 550);
  assert.equal(result.state.active, false);
  assert.equal(result.trace.at(-1)?.effects.filter(e => e.type === 'outroHit').length, 3);
  assert.deepEqual(result.assumptions, [{ step: 8, type: 'cooldownReady', group: '拢音' }]);
});

test('wuwa_combat rejects a step that tries to force a replaced variant', async () => {
  const tool = combatTool(text);
  await assert.rejects(
    tool.execute({ character: 1604, steps: [{ type: 'execute', action: '强化普攻第五段', explicit: true }] }),
    /参数/,
  );
  const result = await tool.execute({
    character: 1604,
    steps: [{ type: 'execute', action: '强化普攻第五段' }],
  });
  assert.equal(result.ok, false);
  assert.deepEqual(result.failure?.reason, { type: 'replaced', by: '普攻第一段' });
});

test('wuwa_combat casts a liberation at zero resonance and exposes a traceable energy ledger', async () => {
  const tool = combatTool(text);
  const result = await tool.execute({
    character: 1604,
    steps: [
      { type: 'input', input: 'liberation' },
      { type: 'input', input: 'basicAttack' },
    ],
  });
  assert.ok(result.ok);
  const cost = result.trace[0].ledger.find(entry => entry.kind === 'cost');
  assert.equal(cost?.nominal, 125);
  assert.equal(cost?.amount, 0);
  assert.equal(cost?.source, 'cost:临渊死寂');
  const hit = result.trace[1].ledger.find(entry => entry.kind === 'hit');
  assert.equal(hit?.base, 0.6);
  assert.equal(hit?.efficiency, 1.128);
  assert.equal(hit?.source, 'hit:1604001001');
  assert.equal(result.state.resources.resonance.value, 0.6768);
  const full = await tool.execute({
    character: 1604,
    resources: { resonance: 125 },
    steps: [{ type: 'input', input: 'basicAttack' }],
  });
  assert.ok(full.ok);
  assert.equal(full.trace[0].ledger.find(entry => entry.kind === 'hit')?.overflow, 0.6768);
});

test('wuwa_combat 通过角色 ID 使用吟霖模板并查询审判值估测', async () => {
  const tool = combatTool(text);
  const result = await tool.execute({
    character: 1302,
    enemy: { electroResistance: 0.2 },
    resources: { 审判值: 93 },
    steps: [{ type: 'dodgeSuccess' }, { type: 'input', input: 'basicAttack' }, { type: 'execute', action: '重击' }],
  });
  assert.equal(result.build?.source, 'template');
  assert.equal(result.ok, false);
  assert.equal(result.failure?.estimatedResource, '审判值');
  assert.equal(result.state.inputs.heavyAttack, '千面魅影');
  assert.equal(result.state.resources.审判值.confidence, 'estimated');
  const initial = await tool.execute({ character: 1302 });
  assert.equal(initial.build?.source, 'template');
  assert.ok(initial.catalog?.some(estimate => estimate.action === '闪避反击' && estimate.amount === 7));
  assert.equal(result.damage?.hits[0].input.resistance, 0.2);
  const capped = await tool.execute({
    character: 1302,
    resources: { 审判值: 93 },
    steps: [
      { type: 'dodgeSuccess' },
      { type: 'input', input: 'basicAttack' },
      { type: 'input', input: 'heavyAttack' },
      { type: 'input', input: 'basicAttack', coordinatedCrit: true },
      { type: 'cooldownReady', group: '审判之雷' },
    ],
  });
  assert.equal(capped.ok, true);
  assert.equal(capped.trace[1].estimatedResource, '审判值');
  assert.equal(capped.state.resources.审判值.confidence, 'confirmed');
  assert.equal(capped.estimates[0].uses[0].step, 2);
  assert.ok(capped.assumptions.some(a => a.type === 'coordinatedCrit' && a.step === 4));
  assert.equal(capped.damage?.hits.find(h => h.event.action === '审判之雷')?.damage.critRate, 1);
  await assert.rejects(tool.execute({ character: 1302, enemy: { havocResistance: 0.1 } }));
});

test('wuwa_combat exposes targetState apply and remove in the trace without relabeling', async () => {
  const tool = combatTool(text);
  const applied = await tool.execute({
    character: 1604,
    steps: [{ type: 'targetState', state: '集谐·干涉', active: true }],
  });
  assert.ok(applied.ok);
  assert.ok(applied.state.debuffs.includes('集谐·干涉'));
  assert.equal(applied.trace.length, 1);
  assert.equal(applied.trace[0].type, 'targetState');
  assert.equal(applied.trace[0].action, '集谐·干涉');
  assert.equal(applied.trace[0].active, true);
  assert.ok(applied.trace[0].effects.some(e => e.type === 'debuff'));

  const removed = await tool.execute({
    character: 1604,
    targetStates: ['集谐·干涉'],
    steps: [{ type: 'targetState', state: '集谐·干涉', active: false }],
  });
  assert.ok(removed.ok);
  assert.ok(!removed.state.debuffs.includes('集谐·干涉'));
  assert.equal(removed.trace.length, 1);
  assert.equal(removed.trace[0].type, 'targetState');
  assert.equal(removed.trace[0].action, '集谐·干涉');
  assert.equal(removed.trace[0].active, false);
  assert.ok(removed.trace[0].effects.some(e => e.type === 'state' && !e.active));

  const expired = await tool.execute({
    character: 1604,
    targetStates: ['集谐·干涉'],
    steps: [{ type: 'stateExpired', state: '集谐·干涉' }],
  });
  assert.ok(expired.ok);
  assert.equal(expired.trace.length, 1);
  assert.equal(expired.trace[0].type, 'stateExpired');
  assert.equal(expired.trace[0].action, '集谐·干涉');
  assert.ok(expired.trace[0].effects.some(e => e.type === 'state' && !e.active));
});

test('wuwa_combat 单独记录谐度破坏假设及来源，保留空中攻击', async () => {
  const tool = combatTool(text);
  const result = await tool.execute({
    character: 1604,
    steps: [{ type: 'input', input: 'jump' }, { type: 'tuneBreak' }],
  });
  assert.ok(result.ok);
  assert.deepEqual(result.assumptions, [{ step: 2, type: 'tuneBreak' }]);
  assert.equal(result.trace[1].type, 'tuneBreak');
  assert.deepEqual(result.trace[1].effects, [{ type: 'tuneBreak', source: 1604 }]);
  assert.equal(result.state.inputs.basicAttack, '空中攻击');
  await assert.rejects(tool.execute({ character: 1604, steps: [{ type: 'input', input: 'tuneBreak' }] }));
});
