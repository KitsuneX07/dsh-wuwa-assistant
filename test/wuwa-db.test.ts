import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import en from '../locale/wuwa-db/en.json' with { type: 'json' };
import zh from '../locale/wuwa-db/zh.json' with { type: 'json' };
import { createWuwaDb, parseSelector } from '../src/host/db/index.ts';
import type { ToolValue } from '../src/host/db/index.ts';
import { runReadOnlyQuery } from '../src/host/db/query.ts';
import {
  dropCoverage,
  enforceBudget,
  openStore,
  writeCoverage,
  writeNanoka,
  writeRemote,
  writeWiki,
} from '../src/host/db/store.ts';
import type { NanokaRow } from '../src/host/db/store.ts';
import { apply as applyPreset } from '../src/host/preset.ts';
import {
  collectionUrl,
  detailUrl,
  indexUrl,
  MANIFEST_URL,
  wikiRevisionsUrl,
  wikiSearchUrl,
} from '../src/host/db/upstream.ts';

const VERSION = '3.8';
const signal = AbortSignal.timeout(30_000);

interface Reply {
  status?: number;
  body?: unknown;
  etag?: string;
}

type Route = Reply | Error;

function responder(routes: Record<string, Route>, log: string[] = []) {
  const fetch = async (input: string): Promise<Response> => {
    log.push(input);
    const route = routes[input];
    if (route === undefined) return new Response(null, { status: 404 });
    if (route instanceof Error) throw route;
    const status = route.status ?? 200;
    const body = status === 200 && route.body !== undefined ? JSON.stringify(route.body) : null;
    return new Response(body, {
      status,
      headers: route.etag === undefined ? {} : { etag: route.etag },
    });
  };
  return { fetch, log };
}

const manifest = { ww: { live: VERSION, latest: '4.0.0+2', available: ['3.8', '4.0.0', '4.0.0+2'] } };
const characterIndex = {
  '1204': { zh: '莫特斐', en: 'Mortefi', ja: 'モルトフィー', ko: '모트피', weapon: 3, element: 2, rank: 4 },
  '1102': { zh: '散华', en: 'Sanhua', ja: '散華', ko: '산화', weapon: 1, element: 1, rank: 4 },
};
const mortefi = {
  id: 1204,
  name: '莫特斐',
  rarity: 4,
  weapon: 3,
  skill_trees: {
    '1': { skill: { name: '即兴发挥', type: '常态攻击', desc: '普攻造成{0}伤害。', param: ['20%'] } },
    '8': {
      skill: {
        name: '怒意移调',
        type: '延奏技能',
        desc: '下一位登场角色重击伤害加深{0}，效果持续{1}秒。',
        param: ['38%', '14'],
      },
    },
  },
  ascensions: { '1': [{ key: 41100011, value: 4 }] },
};
const sanhua = {
  id: 1102,
  name: '散华',
  weapon: 1,
  skill_trees: {
    '8': {
      skill: {
        name: '无声演武',
        type: '延奏技能',
        desc: '下一位登场角色普攻伤害加深{0}，效果持续{1}秒。',
        param: ['38%', '14'],
      },
    },
  },
};
const weaponIndex = {
  '21010011': { zh: '教学长刃', en: 'Training Broadblade', type: 3, rank: 1 },
  '21020011': { zh: '教学迅刀', en: 'Training Sword', type: 1, rank: 1 },
};
const sonata = {
  '1': { id: 1, name: '凝夜白霜', set: { '2': { desc: '冷凝伤害提升10%', param: ['10%'] } } },
};
const transducer = {
  query: {
    pages: [
      {
        pageid: 3477,
        title: '频整器',
        revisions: [
          {
            revid: 6788,
            timestamp: '2026-07-18T04:00:53Z',
            slots: {
              main: {
                contentmodel: 'wikitext',
                contentformat: 'text/x-wiki',
                content: '只有完全调谐的五星声骸才能修改其副属性。',
              },
            },
          },
        ],
      },
    ],
  },
};

function nanokaRoutes(): Record<string, Route> {
  const routes: Record<string, Route> = { [MANIFEST_URL]: { body: manifest } };
  routes[indexUrl(VERSION, 'character')] = { body: characterIndex };
  routes[indexUrl(VERSION, 'weapon')] = { body: weaponIndex };
  routes[collectionUrl(VERSION, 'zh', 'sonata')] = { body: sonata };
  routes[detailUrl(VERSION, 'zh', 'character', '1204')] = { body: mortefi, etag: '"m1"' };
  routes[detailUrl(VERSION, 'zh', 'character', '1102')] = { body: sanhua };
  return routes;
}

function nanokaRow(version: string, id: string): NanokaRow {
  return {
    version,
    lang: 'zh',
    kind: 'character',
    id,
    level: 'detail',
    name: `角色${id}`,
    url: detailUrl(version, 'zh', 'character', id),
    data: JSON.stringify({ id, name: `角色${id}`, padding: 'x'.repeat(64 * 1024) }),
    fetchedAt: '2026-01-01T00:00:00Z',
  };
}

function open(options: { now?: () => number; locale?: string } = {}) {
  const home = join(tmpdir(), `wuwa-db-${Math.random().toString(36).slice(2)}`);
  return {
    home,
    create(routes: Record<string, Route>, log: string[] = []) {
      const { fetch } = responder(routes, log);
      return createWuwaDb({ home, fetch, now: options.now, locale: options.locale ?? 'en' });
    },
  };
}

function text(tool: { output: { render: (args: unknown, value: ToolValue) => { text: string }[] } }, value: ToolValue) {
  const [block] = tool.output.render(undefined, value);
  return block.text;
}

test('describe returns the query contract without touching the network', async () => {
  const { home, create } = open();
  const log: string[] = [];
  const db = create({}, log);
  try {
    const value = await db.tool.execute({ operation: 'describe' }, { signal });
    assert.equal(value.operation, 'describe');
    assert.match(value.contract ?? '', /nanoka:character/);
    assert.match(value.contract ?? '', /coverage/);
    assert.match(value.contract ?? '', /json_each/);
    assert.equal(log.length, 0);
    assert.deepEqual(value.coverage, []);
    assert.match(text(db.tool, value), /the cache is empty|load selectors/);
    assert.equal(db.tool.name, 'wuwa_db');
    assert.ok((db.tool.timeoutMs ?? 0) > 0);
  } finally {
    db.dispose();
    await rm(home, { recursive: true, force: true });
  }
});

test('localizes Chinese validation, query results, and coverage without changing the result data', async () => {
  const { home, create } = open({ locale: 'zh-CN' });
  const routes = nanokaRoutes();
  routes[detailUrl(VERSION, 'zh', 'character', '1102')] = new Error('ECONNRESET');
  const db = create(routes);
  try {
    await assert.rejects(
      db.tool.execute({ operation: 'query', sql: 'select 1', load: ['nanoka:character:bad'] }, { signal }),
      /nanoka:character:bad.*需要数字 ID/,
    );
    const value = await db.tool.execute(
      { operation: 'query', load: ['nanoka:character'], sql: 'SELECT name FROM nanoka ORDER BY id', maxRows: 1 },
      { signal },
    );
    assert.deepEqual(value.columns, ['name']);
    assert.deepEqual(value.rows, [['散华']]);
    assert.match(text(db.tool, value), /1 行，耗时 \d+ 毫秒（结果已截断）\n列：name/);
    assert.match(text(db.tool, value), /提示：\n- Nanoka character 1102 不可用（ECONNRESET）/);
    assert.ok(value.coverage.some(row => /nanoka:character，部分，1 条记录（缺少 1 条）/.test(row)));
  } finally {
    db.dispose();
    await rm(home, { recursive: true, force: true });
  }
});

test('keeps the same interpolation fields in both database tool locales', () => {
  function fields(dictionary: Record<string, string>): Record<string, string[]> {
    return Object.fromEntries(
      Object.entries(dictionary).map(([key, message]) => [
        key,
        Array.from(message.matchAll(/\{(\w+)\}/g), match => match[1]).sort(),
      ]),
    );
  }

  assert.deepEqual(fields(zh.text), fields(en.text));
});

test('loads one character and filters its 延奏 text with SQL', async () => {
  const { home, create } = open();
  const routes = nanokaRoutes();
  const log: string[] = [];
  const db = create(routes, log);
  try {
    const value = await db.tool.execute(
      {
        operation: 'query',
        load: ['nanoka:character:1204'],
        sql: `SELECT n.name, json_extract(t.value, '$.skill.name') AS skill, json_extract(t.value, '$.skill.param') AS param, n.url
              FROM nanoka AS n, json_each(n.data, '$.skill_trees') AS t
              WHERE n.kind = 'character' AND n.level = 'detail' AND n.lang = 'zh' AND n.version = '${VERSION}'
                AND json_extract(t.value, '$.skill.type') = '延奏技能'
                AND json_extract(t.value, '$.skill.desc') LIKE '%重击伤害加深%'`,
      },
      { signal },
    );
    assert.deepEqual(value.columns, ['name', 'skill', 'param', 'url']);
    assert.equal(value.rowCount, 1);
    const [row] = value.rows ?? [];
    assert.equal(row?.[0], '莫特斐');
    assert.equal(row?.[1], '怒意移调');
    assert.equal(row?.[2], '["38%","14"]');
    assert.equal(row?.[3], detailUrl(VERSION, 'zh', 'character', '1204'));
    assert.equal(value.truncated, false);
    assert.ok(value.coverage.some(line => line.includes('nanoka') && line.includes('partial')));
    assert.ok(log.includes(detailUrl(VERSION, 'zh', 'character', '1204')));
    assert.match(text(db.tool, value), /1 row\(s\)/);
  } finally {
    db.dispose();
    await rm(home, { recursive: true, force: true });
  }
});

test('reuses the cached record from another session', async () => {
  const { home, create } = open({ now: () => Date.parse('2026-01-01T00:00:00Z') });
  const routes = nanokaRoutes();
  const log: string[] = [];
  const first = create(routes, log);
  try {
    await first.tool.execute({ operation: 'query', load: ['nanoka:character:1204'], sql: 'SELECT 1' }, { signal });
  } finally {
    first.dispose();
  }
  const requests = log.length;
  const second = create(routes, log);
  try {
    const value = await second.tool.execute(
      { operation: 'query', sql: "SELECT name FROM nanoka WHERE kind = 'character' AND level = 'detail'" },
      { signal },
    );
    assert.equal(value.rowCount, 1);
    assert.equal(value.rows?.[0]?.[0], '莫特斐');
    // Nothing was fetched again: the record came from the shared cache.
    assert.equal(log.length, requests);
  } finally {
    second.dispose();
    await rm(home, { recursive: true, force: true });
  }
});

test('joins character weapon types with weapon rows', async () => {
  const { home, create } = open();
  const db = create(nanokaRoutes());
  try {
    const value = await db.tool.execute(
      {
        operation: 'query',
        load: ['nanoka:character', 'nanoka:weapon:21010011'],
        sql: `SELECT c.name AS character, json_extract(w.data, '$.zh') AS weapon
              FROM nanoka AS c
              JOIN nanoka AS w ON w.kind = 'weapon' AND w.level = 'index' AND w.version = c.version AND w.lang = c.lang
                AND json_extract(w.data, '$.type') = json_extract(c.data, '$.weapon')
              WHERE c.kind = 'character' AND c.level = 'index' AND c.lang = 'zh' AND c.version = '${VERSION}'
              ORDER BY c.id`,
      },
      { signal },
    );
    assert.deepEqual(value.rows, [
      ['散华', '教学迅刀'],
      ['莫特斐', '教学长刃'],
    ]);
    assert.ok(value.coverage.some(line => line.includes('character') && line.includes('complete')));
  } finally {
    db.dispose();
    await rm(home, { recursive: true, force: true });
  }
});

test('refuses writes, DDL, ATTACH, PRAGMA, and multiple statements', async () => {
  const { home, create } = open();
  const db = create(nanokaRoutes());
  try {
    for (const sql of [
      'DELETE FROM nanoka',
      "INSERT INTO nanoka VALUES ('x')",
      'DROP TABLE wiki',
      "ATTACH DATABASE 'other.sqlite' AS other",
      'PRAGMA table_list',
      'SELECT 1; DROP TABLE wiki',
      'CREATE TABLE x (id INTEGER)',
      "UPDATE nanoka SET name = 'x'",
      "SELECT load_extension('evil')",
    ]) {
      await assert.rejects(db.tool.execute({ operation: 'query', sql }, { signal }), /refused|not allowed/, sql);
    }
    await assert.rejects(
      db.tool.execute({ operation: 'query', sql: "SELECT load_extension('evil')" }, { signal }),
      /not allowed/,
    );
    await assert.rejects(db.tool.execute({ operation: 'query' }, { signal }), /sql is required/);
    await assert.rejects(db.tool.execute({ operation: 'query', sql: '   ' }, { signal }), /empty/);
  } finally {
    db.dispose();
    await rm(home, { recursive: true, force: true });
  }
});

test('caps returned rows and marks the truncation', async () => {
  const { home, create } = open();
  const db = create(nanokaRoutes());
  try {
    const value = await db.tool.execute(
      {
        operation: 'query',
        maxRows: 3,
        sql: 'WITH RECURSIVE counter(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM counter) SELECT n FROM counter',
      },
      { signal },
    );
    assert.equal(value.rowCount, 3);
    assert.equal(value.truncated, true);
    assert.match(text(db.tool, value), /truncated/);
  } finally {
    db.dispose();
    await rm(home, { recursive: true, force: true });
  }
});

test('stops a runaway statement at the deadline', async () => {
  const { home, create } = open();
  const db = create(nanokaRoutes());
  try {
    await db.tool.execute({ operation: 'query', sql: 'SELECT 1' }, { signal });
    const outcome = await runReadOnlyQuery(
      join(home, 'cache', 'wuwa-db', 'wuwa.sqlite'),
      'WITH RECURSIVE counter(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM counter) SELECT count(*) FROM counter',
      { maxRows: 10, timeoutMs: 300 },
    );
    assert.equal(outcome.kind, 'timeout');
  } finally {
    db.dispose();
    await rm(home, { recursive: true, force: true });
  }
});

test('keeps cached rows when upstream fails and reports it', async () => {
  let clock = Date.parse('2026-01-01T00:00:00Z');
  const { home, create } = open({ now: () => clock });
  const routes = nanokaRoutes();
  const db = create(routes);
  try {
    await db.tool.execute({ operation: 'query', load: ['nanoka:character:1204'], sql: 'SELECT 1' }, { signal });
    clock += 24 * 60 * 60 * 1000;
    routes[detailUrl(VERSION, 'zh', 'character', '1204')] = new Error('ECONNRESET');
    const value = await db.tool.execute(
      {
        operation: 'query',
        load: ['nanoka:character:1204'],
        sql: "SELECT name FROM nanoka WHERE kind = 'character' AND level = 'detail' AND id = '1204'",
      },
      { signal },
    );
    assert.equal(value.rows?.[0]?.[0], '莫特斐');
    assert.ok(value.notices.some(note => note.includes('unavailable')));
  } finally {
    db.dispose();
    await rm(home, { recursive: true, force: true });
  }
});

test('loads a wiki page by exact title with its revision', async () => {
  const { home, create } = open();
  const db = create({ [wikiRevisionsUrl('zh', '频整器')]: { body: transducer } });
  try {
    const value = await db.tool.execute(
      {
        operation: 'query',
        load: ['wiki:频整器'],
        sql: "SELECT title, revision, url, json_extract(data, '$.wikitext') FROM wiki WHERE title = '频整器'",
      },
      { signal },
    );
    assert.deepEqual(value.rows, [
      [
        '频整器',
        '6788',
        'https://wutheringwaves.fandom.com/zh/wiki/%E9%A2%91%E6%95%B4%E5%99%A8',
        '只有完全调谐的五星声骸才能修改其副属性。',
      ],
    ]);
    assert.ok(value.coverage.some(line => line.includes('wiki') && line.includes('exact title')));
  } finally {
    db.dispose();
    await rm(home, { recursive: true, force: true });
  }
});

test('falls back to a wiki search when the title is missing', async () => {
  const { home, create } = open();
  const db = create({
    [wikiRevisionsUrl('zh', '声骸副词条')]: { body: { query: { pages: [{ title: '声骸副词条', missing: true }] } } },
    [wikiSearchUrl('zh', '声骸副词条', 2)]: { body: { query: { search: [{ title: '声骸' }] } } },
    [wikiRevisionsUrl('zh', '声骸')]: { body: transducer },
  });
  try {
    const value = await db.tool.execute(
      { operation: 'query', load: ['wiki:声骸副词条'], sql: 'SELECT title FROM wiki' },
      { signal },
    );
    assert.deepEqual(value.rows, [['频整器']]);
    assert.ok(value.notices.some(note => note.includes('by search')));
  } finally {
    db.dispose();
    await rm(home, { recursive: true, force: true });
  }
});

test('distinguishes a missing wiki page from an unreachable wiki', async () => {
  const { home, create } = open();
  const missing = create({
    [wikiRevisionsUrl('zh', '不存在')]: { body: { query: { pages: [{ title: '不存在', missing: true }] } } },
    [wikiSearchUrl('zh', '不存在', 2)]: { body: { query: { search: [] } } },
  });
  try {
    const value = await missing.tool.execute(
      { operation: 'query', load: ['wiki:不存在'], sql: 'SELECT title FROM wiki' },
      { signal },
    );
    assert.equal(value.rowCount, 0);
    assert.ok(value.notices.some(note => note.includes('no page or search hit')));
  } finally {
    missing.dispose();
  }
  const unreachable = create({
    [wikiRevisionsUrl('zh', '频整器')]: new Error('ENOTFOUND'),
    [wikiSearchUrl('zh', '频整器', 2)]: new Error('ENOTFOUND'),
  });
  try {
    const value = await unreachable.tool.execute(
      {
        operation: 'query',
        load: ['wiki:频整器'],
        sql: 'SELECT title FROM wiki',
      },
      { signal },
    );
    assert.equal(value.rowCount, 0);
    assert.ok(value.notices.some(note => note.includes('wiki search unavailable')));
  } finally {
    unreachable.dispose();
    await rm(home, { recursive: true, force: true });
  }
});

test('reclaims cached versions that are no longer active', async () => {
  const { home, create } = open();
  const routes: Record<string, Route> = {
    [MANIFEST_URL]: { body: manifest },
    [indexUrl('4.0.0', 'character')]: { body: characterIndex },
    [detailUrl('4.0.0', 'zh', 'character', '1204')]: { body: mortefi },
  };
  Object.assign(routes, nanokaRoutes());
  const db = create(routes);
  try {
    await db.tool.execute(
      { operation: 'query', version: '4.0.0', load: ['nanoka:character:1204'], sql: 'SELECT 1' },
      { signal },
    );
    const older = await db.tool.execute({ operation: 'query', sql: 'SELECT DISTINCT version FROM nanoka' }, { signal });
    assert.deepEqual(older.rows, [['4.0.0']]);
    await db.tool.execute({ operation: 'query', load: ['nanoka:character:1204'], sql: 'SELECT 1' }, { signal });
    const active = await db.tool.execute(
      { operation: 'query', sql: 'SELECT DISTINCT version FROM nanoka' },
      { signal },
    );
    assert.deepEqual(active.rows, [[VERSION]]);
  } finally {
    db.dispose();
    await rm(home, { recursive: true, force: true });
  }
});

test('mounts the tool only through the wuwa preset', async () => {
  const registered: { id: string; name: string; description: string; plugins: { name: string }[] }[] = [];
  const parent = {
    data: [
      {
        id: 'preset-standard',
        config: {
          plugins: [
            { name: '@deepseek-ai/dsh-tool-bash' },
            { name: '@deepseek-ai/dsh-tool-subagent' },
            { name: '@deepseek-ai/dsh-tool-office' },
          ],
        },
      },
    ],
  };
  const ctx = {
    fiber: { entry: { parent } },
    agentPresets: {
      async register(definition: { id: string; name: string; description: string; plugins: { name: string }[] }) {
        registered.push(definition);
        return async () => {};
      },
    },
  };
  await applyPreset(ctx);
  // A sibling's loader ID and nesting can change while the Standard preset ID stays stable.
  const composed = {
    data: parent.data.map(row => ({ id: 'custom-standard-row', config: { ...row.config, id: 'standard' } })),
  };
  await applyPreset({ ...ctx, fiber: { entry: { parent: { data: [], parent: composed } } } });
  assert.equal(registered.length, 2);
  const [preset, nested] = registered;
  assert.deepEqual(nested, preset);
  assert.equal(preset.id, 'wuwa-assistant');
  assert.match(preset.name, /wuwa/);
  assert.match(preset.description, /鸣潮/);
  const names = preset.plugins.map(plugin => plugin.name);
  assert.ok(names.includes('@kitsunex07/dsh-wuwa-assistant/wuwa-db'));
  assert.ok(names.includes('@kitsunex07/dsh-wuwa-assistant/preset-policy'));
  assert.ok(!names.includes('@deepseek-ai/dsh-tool-subagent'));
  assert.ok(names.includes('@deepseek-ai/dsh-tool-bash'));
});

test('reuses the language-independent index for another language', async () => {
  const { home, create } = open();
  const routes = nanokaRoutes();
  const log: string[] = [];
  const db = create(routes, log);
  try {
    await db.tool.execute({ operation: 'query', load: ['nanoka:character:1204'], sql: 'SELECT 1' }, { signal });
    const value = await db.tool.execute(
      {
        operation: 'query',
        lang: 'en',
        load: ['nanoka:character:1204'],
        sql: "SELECT name FROM nanoka WHERE level = 'index' AND lang = 'en' AND id = '1204'",
      },
      { signal },
    );
    assert.deepEqual(value.rows, [['Mortefi']]);
    assert.equal(log.filter(url => url === indexUrl(VERSION, 'character')).length, 1);
  } finally {
    db.dispose();
    await rm(home, { recursive: true, force: true });
  }
});

test('keeps a shared sonata file usable for one set and for all sets', async () => {
  const { home, create } = open();
  const routes = nanokaRoutes();
  const log: string[] = [];
  const db = create(routes, log);
  try {
    const one = await db.tool.execute(
      { operation: 'query', load: ['nanoka:sonata:1'], sql: "SELECT count(*) FROM nanoka WHERE kind = 'sonata'" },
      { signal },
    );
    assert.deepEqual(one.rows, [[1]]);
    const all = await db.tool.execute(
      {
        operation: 'query',
        load: ['nanoka:sonata'],
        sql: "SELECT name, json_extract(data, '$.set.2.desc') FROM nanoka WHERE kind = 'sonata'",
      },
      { signal },
    );
    assert.deepEqual(all.rows, [['凝夜白霜', '冷凝伤害提升10%']]);
    assert.ok(all.coverage.some(line => line.includes('sonata') && line.includes('complete')));
    assert.equal(log.filter(url => url === collectionUrl(VERSION, 'zh', 'sonata')).length, 1);
  } finally {
    db.dispose();
    await rm(home, { recursive: true, force: true });
  }
});

test('marks a snapshot incomplete when a record fails upstream', async () => {
  const { home, create } = open();
  const routes = nanokaRoutes();
  routes[detailUrl(VERSION, 'zh', 'character', '1102')] = new Error('ECONNRESET');
  const db = create(routes);
  try {
    const value = await db.tool.execute(
      { operation: 'query', load: ['nanoka:character'], sql: "SELECT count(*) FROM nanoka WHERE level = 'detail'" },
      { signal },
    );
    assert.deepEqual(value.rows, [[1]]);
    const coverage = value.coverage.find(line => line.includes('nanoka:character'));
    assert.ok(coverage?.includes('partial'), coverage);
    assert.ok(coverage?.includes('incomplete'), coverage);
    assert.ok(value.notices.some(note => note.includes('unavailable')));
  } finally {
    db.dispose();
    await rm(home, { recursive: true, force: true });
  }
});

test('trims the coverage table by its composite key', async () => {
  const { home } = open();
  const file = join(home, 'cache', 'wuwa-db', 'wuwa.sqlite');
  const db = openStore(file);
  try {
    for (const index of [1, 2, 3]) {
      writeCoverage(db, {
        source: 'nanoka',
        version: VERSION,
        lang: 'zh',
        kind: 'character',
        scope: `nanoka:character:${index}`,
        complete: false,
        records: 1,
        updatedAt: `2026-01-0${index}T00:00:00Z`,
      });
    }
    assert.equal(dropCoverage(db, 2), 1);
    assert.equal(db.prepare('SELECT count(*) AS total FROM coverage').get()?.total, 2);
  } finally {
    db.close();
    await rm(home, { recursive: true, force: true });
  }
});

test('leaves the cache alone when it already fits the budget', async () => {
  const { home } = open();
  const file = join(home, 'cache', 'wuwa-db', 'wuwa.sqlite');
  const db = openStore(file);
  try {
    writeWiki(db, {
      lang: 'zh',
      title: '频整器',
      url: 'https://wutheringwaves.fandom.com/zh/wiki/频整器',
      data: JSON.stringify({ title: '频整器' }),
      fetchedAt: '2026-01-01T00:00:00Z',
    });
    writeNanoka(db, [nanokaRow(VERSION, '1204')]);
    const outcome = enforceBudget(db, file, { protectVersions: [VERSION] });
    assert.equal(outcome.withinBudget, true);
    assert.equal(outcome.removedPages + outcome.removedVersions + outcome.removedRemote, 0);
    assert.equal(db.prepare('SELECT count(*) AS total FROM wiki').get()?.total, 1);
    assert.equal(db.prepare('SELECT count(*) AS total FROM nanoka').get()?.total, 1);
  } finally {
    db.close();
    await rm(home, { recursive: true, force: true });
  }
});

test('reclaims old data first and reports an overage it cannot remove', async () => {
  const { home } = open();
  const file = join(home, 'cache', 'wuwa-db', 'wuwa.sqlite');
  const db = openStore(file);
  try {
    for (const title of ['甲', '乙', '丙']) {
      writeWiki(db, {
        lang: 'zh',
        title,
        url: `https://wutheringwaves.fandom.com/zh/wiki/${title}`,
        data: JSON.stringify({ title, wikitext: title.repeat(50) }),
        fetchedAt: '2026-01-01T00:00:00Z',
      });
    }
    writeNanoka(db, [nanokaRow(VERSION, '1204'), nanokaRow('9.9', '1102')]);
    writeRemote(db, {
      url: 'https://static.nanoka.cc/ww/9.9/zh/character/1102.json',
      checkedAt: '2020-01-01T00:00:00Z',
      status: 200,
    });
    writeRemote(db, {
      url: 'https://wutheringwaves.fandom.com/zh/api.php?titles=miss',
      checkedAt: '2026-01-01T00:00:00Z',
      status: 404,
    });

    const outcome = enforceBudget(db, file, {
      budget: 1,
      keepWiki: 0,
      remoteCutoff: '2025-01-01T00:00:00Z',
      protectVersions: [VERSION],
    });

    assert.equal(outcome.withinBudget, false);
    assert.ok(outcome.sizeBytes > 1);
    assert.equal(outcome.removedPages, 3);
    assert.equal(outcome.removedRemote, 1);
    assert.equal(outcome.removedVersions, 1);
    assert.deepEqual(
      db
        .prepare('SELECT DISTINCT version FROM nanoka ORDER BY version')
        .all()
        .map(row => row.version),
      [VERSION],
    );
    assert.equal(db.prepare('SELECT count(*) AS total FROM remote').get()?.total, 1);
  } finally {
    db.close();
    await rm(home, { recursive: true, force: true });
  }
});

test('warns when the cache cannot be brought inside its budget', async () => {
  const { home } = open();
  const { fetch } = responder(nanokaRoutes());
  const db = createWuwaDb({ home, fetch, locale: 'zh', budgetBytes: 1 });
  try {
    const value = await db.tool.execute(
      { operation: 'query', load: ['nanoka:character:1204'], sql: 'SELECT count(*) FROM nanoka' },
      { signal },
    );
    assert.deepEqual(value.rows, [[3]]);
    assert.ok(
      value.notices.some(note => note.includes('超出 1 KiB 预算')),
      value.notices.join(' | '),
    );
  } finally {
    db.dispose();
    await rm(home, { recursive: true, force: true });
  }
});

test('reads both sources through the entry view and lists the schema', async () => {
  const { home, create } = open();
  const db = create({ ...nanokaRoutes(), [wikiRevisionsUrl('zh', '频整器')]: { body: transducer } });
  try {
    const value = await db.tool.execute(
      {
        operation: 'query',
        load: ['nanoka:character:1204', 'wiki:频整器'],
        sql: `SELECT source, kind, name, version FROM entry
              WHERE level IN ('detail', 'page') ORDER BY source`,
      },
      { signal },
    );
    assert.deepEqual(value.rows, [
      ['nanoka', 'character', '莫特斐', '3.8'],
      ['wiki', 'page', '频整器', '6788'],
    ]);
    const schema = await db.tool.execute(
      { operation: 'query', sql: "SELECT name FROM sqlite_schema WHERE type = 'view'" },
      { signal },
    );
    assert.deepEqual(schema.rows, [['entry']]);
  } finally {
    db.dispose();
    await rm(home, { recursive: true, force: true });
  }
});

test('cuts a result set by its byte budget, not only by rows', async () => {
  const { home, create } = open();
  const db = create(nanokaRoutes());
  try {
    const value = await db.tool.execute(
      {
        operation: 'query',
        maxRows: 100,
        sql: 'WITH RECURSIVE counter(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM counter) SELECT hex(zeroblob(4000)) FROM counter',
      },
      { signal },
    );
    assert.ok((value.rowCount ?? 0) > 0);
    assert.ok((value.rowCount ?? 0) < 20, `rows ${value.rowCount}`);
    assert.equal(value.truncated, true);
  } finally {
    db.dispose();
    await rm(home, { recursive: true, force: true });
  }
});

test('loads only the index when a name needs an ID', async () => {
  const { home, create } = open();
  const log: string[] = [];
  const db = create(
    {
      [MANIFEST_URL]: { body: manifest },
      [indexUrl(VERSION, 'character')]: { body: characterIndex },
      [detailUrl(VERSION, 'zh', 'character', '1204')]: { body: mortefi },
    },
    log,
  );
  try {
    const value = await db.tool.execute(
      {
        operation: 'query',
        load: ['nanoka:character:index'],
        sql: "SELECT id, name FROM nanoka WHERE level = 'index' AND lang = 'zh' ORDER BY id",
      },
      { signal },
    );
    assert.deepEqual(value.rows, [
      ['1102', '散华'],
      ['1204', '莫特斐'],
    ]);
    assert.equal(
      log.some(url => url.includes('/character/1204.json') || url.includes('/character/1102.json')),
      false,
      log.join(' '),
    );
    assert.ok(value.coverage.some(line => line.includes('index only')));

    const detail = await db.tool.execute(
      {
        operation: 'query',
        load: ['nanoka:character:1204'],
        sql: "SELECT count(*) FROM nanoka WHERE level = 'detail'",
      },
      { signal },
    );
    assert.deepEqual(detail.rows, [[1]]);
    assert.equal(log.filter(url => url === detailUrl(VERSION, 'zh', 'character', '1204')).length, 1);
  } finally {
    db.dispose();
    await rm(home, { recursive: true, force: true });
  }
});

test('caps an unqualified query at the default row limit', async () => {
  const { home, create } = open();
  const db = create(nanokaRoutes());
  try {
    const value = await db.tool.execute(
      {
        operation: 'query',
        sql: 'WITH RECURSIVE counter(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM counter) SELECT n FROM counter',
      },
      { signal },
    );
    assert.equal(value.rowCount, 20);
    assert.equal(value.truncated, true);
  } finally {
    db.dispose();
    await rm(home, { recursive: true, force: true });
  }
});

test('selects the active tower and wastes by calendar day even with cached past and future cycles', async () => {
  let now = Date.parse('2026-12-06T15:59:59Z');
  const { home, create } = open({ now: () => now });
  const routes = nanokaRoutes();
  const cycles = {
    41: { begin: '2026-11-09', end: '2026-12-07' },
    42: { begin: '2026-12-07', end: '2027-01-04' },
    43: { begin: '2027-01-04', end: '2027-02-01' },
  };
  for (const kind of ['tower', 'slash']) {
    routes[indexUrl(VERSION, kind)] = { body: cycles };
    for (const [id, dates] of Object.entries(cycles)) {
      routes[detailUrl(VERSION, 'zh', kind, id)] = {
        body: { ...dates, area: { 1: { floor: { 1: { area_name: '残响之塔' } } } } },
      };
    }
  }
  const log: string[] = [];
  const db = create(routes, log);
  const run = () =>
    db.tool.execute(
      {
        operation: 'query',
        load: ['nanoka:tower:current', 'nanoka:slash:current'],
        sql: `SELECT id, $slash, data->>'begin', data->>'$.area.1.floor.1.area_name' FROM nanoka
      WHERE version=$version AND lang=$lang AND kind='tower' AND level='detail' AND id=$tower`,
      },
      { signal },
    );
  try {
    assert.deepEqual((await run()).rows, [['41', '41', '2026-11-09', '残响之塔']]);
    now += 1000;
    assert.deepEqual((await run()).rows, [['42', '42', '2026-12-07', '残响之塔']]);
    assert.ok(!log.some(url => url.endsWith('/43.json')));
    now = Date.parse('2027-02-01T00:00:00Z');
    await assert.rejects(run(), /No unique tower cycle/);
  } finally {
    db.dispose();
    await rm(home, { recursive: true, force: true });
  }
});

test('queries localized item, achievement, matrix, monster and version change records', async () => {
  const { home, create } = open();
  const routes = nanokaRoutes();
  const root = `https://static.nanoka.cc/ww/${VERSION}`;
  routes[`${root}/zh/item.json`] = { body: { 2: { name: '贝币' } } };
  routes[`${root}/zh/item_all.json`] = { body: { 2: { name: '贝币', desc: '货币' }, 3: { name: '星声' } } };
  routes[`${root}/zh/achievement/achievement.json`] = { body: { achievement: { 100101: { name: '抛瓦！' } } } };
  routes[`${root}/diff/zh.json`] = {
    body: { fromVersion: '3.7', toVersion: VERSION, items: [{ id: '1508', name: '千咲' }] },
  };
  routes[`${root}/newtower.json`] = { body: { 18: { name: { zh: '奇点扩张' } } } };
  routes[`${root}/monster.json`] = { body: { 310000010: { zh: '先锋幼岩' } } };
  routes[`${root}/zh/monster/310000010.json`] = { body: { base_stats: { damage_resistance_phys: 1000 } } };
  const db = create(routes);
  try {
    const result = await db.tool.execute(
      {
        operation: 'query',
        load: [
          'nanoka:item:index',
          'nanoka:item:2',
          'nanoka:achievement',
          'nanoka:diff',
          'nanoka:newtower:index',
          'nanoka:monster:310000010',
        ],
        sql: `SELECT kind, name, coalesce(data->>'desc', data->>'fromVersion', data->>'$.base_stats.damage_resistance_phys')
        FROM nanoka WHERE version=$version AND lang=$lang ORDER BY kind, level`,
      },
      { signal },
    );
    assert.deepEqual(result.rows, [
      ['achievement', '抛瓦！', null],
      ['diff', '千咲', '3.7'],
      ['item', '贝币', '货币'],
      ['item', '贝币', null],
      ['monster', '先锋幼岩', 1000],
      ['monster', '先锋幼岩', null],
      ['newtower', '奇点扩张', null],
    ]);
  } finally {
    db.dispose();
    await rm(home, { recursive: true, force: true });
  }
});

test('validates load selectors and query parameters', () => {
  assert.deepEqual(parseSelector('nanoka:character:1204'), { source: 'nanoka', kind: 'character', ids: ['1204'] });
  assert.deepEqual(parseSelector('nanoka:character:index'), {
    source: 'nanoka',
    kind: 'character',
    indexOnly: true,
  });
  assert.deepEqual(parseSelector('nanoka:sonata'), { source: 'nanoka', kind: 'sonata' });
  assert.deepEqual(parseSelector('wiki:频整器'), { source: 'wiki', text: '频整器' });
  assert.throws(() => parseSelector('nanoka:sonata:index'), /no index level/);
  assert.throws(() => parseSelector('nanoka:unknown'), /unknown Nanoka kind/);
  assert.throws(() => parseSelector('nanoka:newtower:current'), /numeric entity ID/);
  assert.throws(() => parseSelector('nanoka:character:abc'), /numeric entity ID/);
  assert.throws(() => parseSelector('character'), /must start with nanoka: or wiki:/);
  assert.throws(() => parseSelector('wiki:'), /title or search text/);
});
