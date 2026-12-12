import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Grant } from '../src/host/grant.ts';
import { saveSnapshot } from '../src/host/snapshot.ts';
import { characterTool } from '../src/host/tools/characters.ts';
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
