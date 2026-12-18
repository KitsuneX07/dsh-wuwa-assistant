import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { listView, panelRow, sortedCharacters } from '../src/client/character-list-state.ts';
import { parsePortraitCatalog } from '../src/client/portrait-index.ts';
import { writeRoster } from '../src/client/character-cache.ts';
import { characterScores } from '../src/client/character-scores.ts';
import { createCharacters } from '../src/client/characters.ts';
import type { ConnectionState, ConnectionStore } from '../src/client/connection.ts';
import type { CharactersView, Character } from '../src/shared/protocol.ts';
import {
  role,
  secondRole,
  selected,
  roster,
  detail,
  mount,
  reply,
  connected,
  character,
} from './characters-fixtures.ts';

/** The slice of IndexedDB the roster cache uses, kept in memory. */
function memoryIndexedDB() {
  const stores = new Map<string, Map<string, unknown>>();
  const database = (name: string) => ({
    createObjectStore(store: string) {
      stores.set(`${name}/${store}`, new Map());
    },
    transaction(store: string) {
      const rows = stores.get(`${name}/${store}`) ?? new Map<string, unknown>();
      stores.set(`${name}/${store}`, rows);
      const transaction = {
        objectStore: () => ({
          get(key: string) {
            const request = {
              result: undefined as unknown,
              onsuccess: undefined as (() => void) | undefined,
              onerror: undefined as (() => void) | undefined,
            };
            queueMicrotask(() => {
              request.result = rows.get(key);
              request.onsuccess?.();
            });
            return request;
          },
          put(value: unknown, key: string) {
            rows.set(key, value);
          },
        }),
        oncomplete: undefined as (() => void) | undefined,
        onabort: undefined as (() => void) | undefined,
      };
      queueMicrotask(() => transaction.oncomplete?.());
      return transaction;
    },
    close() {},
  });
  return {
    open(name: string) {
      const request = {
        result: undefined as unknown,
        onupgradeneeded: undefined as (() => void) | undefined,
        onsuccess: undefined as (() => void) | undefined,
        onerror: undefined as (() => void) | undefined,
      };
      queueMicrotask(() => {
        request.result = database(name);
        if (!stores.has(`${name}/roster`)) request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
  };
}

await test('keeps the saved details when the list opens before the connection reports a session', async t => {
  const routes: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0]) => {
    if (typeof url === 'string') {
      // The plugin's own route: reading it now would replace the saved details with a bare roster.
      routes.push(url);
      return Response.json({ connected: false });
    }
    assert.ok(url instanceof URL);
    if (url.pathname === '/aki/roleBox/akiBox/roleData') return reply({ roleList: roster, showToGuest: true });
    assert.equal(url.pathname, '/aki/roleBox/akiBox/getRoleDetail');
    return reply(detail(Number(url.searchParams.get('id'))));
  });

  const plugin = mount(
    new Map([
      [
        'dsh-wuwa-assistant/kuro-cn',
        JSON.stringify({
          kind: 'grant',
          payload: { token: 'account-secret', deviceId: 'device', dataToken: 'data-access', roles: [role], selected },
        }),
      ],
    ]),
  );
  let detailed: Character;
  try {
    detailed = character(connected(await plugin.call({ action: 'update', ids: [1210] })), 1210);
  } finally {
    plugin.dispose();
  }
  assert.ok(detailed.weapon);

  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: memoryIndexedDB() });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'indexedDB');
    Reflect.deleteProperty(globalThis, 'window');
  });

  const saved: CharactersView = {
    connected: true,
    roles: [role],
    selected,
    order: [1210],
    characters: [detailed],
    failures: [],
  };
  await writeRoster(`808642915/${selected}`, { savedAt: 1, view: saved });

  let connectionState: ConnectionState = { view: null, busy: false };
  const listeners = new Set<() => void>();
  const connection: ConnectionStore = {
    getSnapshot: () => connectionState,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    ensure() {},
    async run() {
      return {};
    },
    dispose() {
      listeners.clear();
    },
  };
  const characters = createCharacters(connection);
  t.after(() => characters.dispose());

  characters.ensure();
  await setImmediate();
  assert.deepEqual(routes, []);
  assert.equal(characters.getSnapshot().view, null);

  // A connection that failed before it could report a session costs no roster read either.
  connectionState = { view: null, busy: false, error: { code: 'transport' } };
  for (const listener of listeners) listener();
  await setImmediate();
  assert.deepEqual(routes, []);
  assert.equal(characters.getSnapshot().error, 'transport');

  connectionState = { view: { connected: true, account: { id: '808642915' }, roles: [role], selected }, busy: false };
  for (const listener of listeners) listener();
  await setImmediate();
  await setImmediate();

  assert.deepEqual(routes, []);
  assert.deepEqual(characters.getSnapshot().view, saved);
  assert.equal(characters.getSnapshot().cachedAt, 1);
  assert.equal(characters.getSnapshot().error, undefined);
});

/** A resonator with saved details, as the panel reads it from the store. */
const savedCharacter: Character = {
  id: 1210,
  name: '爱弥斯',
  level: 90,
  starLevel: 5,
  element: { id: 3, name: '热熔' },
  weaponType: { id: 1, name: '长刃' },
  chainUnlocked: 3,
  attributes: [{ name: '生命', value: '10000' }],
  skills: [],
  chains: [],
  echoes: { cost: 0, items: [] },
};

await test('shares echo scores across views without reusing stale scores for the same resonator id', () => {
  const echo = {
    id: 1,
    name: '声骸',
    level: 25,
    quality: 5,
    cost: 1,
    mainStats: [{ name: '攻击', value: '18%' }],
    subStats: [
      { name: '生命', value: '2280' },
      { name: '暴击伤害', value: '18.6%' },
    ],
  };
  const character = { ...savedCharacter, echoes: { cost: 2, items: [echo, echo] } };
  const scores = characterScores(character);
  assert.equal(characterScores(character), scores);
  assert.ok(scores.scores[0] && scores.scores[0].score > 0);
  assert.equal(scores.total, scores.scores[0].score * 2);
  assert.ok(scores.grade);
  const partial = characterScores({ ...character, echoes: { cost: 2, items: [{ ...echo, subStats: [] }, echo] } });
  assert.equal(partial.grade, undefined);
  assert.equal(partial.scores[0], undefined);
  assert.equal(partial.total, scores.scores[0].score);
  assert.equal(characterScores(savedCharacter).grade, undefined);
});

await test('orders names by pinyin or English spelling, including rows without details or art', () => {
  const catalog = parsePortraitCatalog({
    1203: { zh: '安可', en: 'Encore' },
    1205: { zh: '长离', en: 'Changli' },
    1411: { zh: '仇远', en: 'Qiuyuan' },
    1304: { zh: '今汐', en: 'Jinhsi' },
  });
  const rows = [1411, 1203, 1304, 1205].map(id => ({
    id,
    failure: { id, name: catalog.names.get(id)?.zh ?? '', error: { code: 'not-loaded' as const } },
  }));
  const names = (language: string, descending = false) =>
    sortedCharacters(rows, 'name', descending, language, catalog).map(entry => entry.name);
  assert.deepEqual(names('zh'), ['安可', '长离', '今汐', '仇远']);
  assert.deepEqual(names('en'), ['Changli', 'Encore', 'Jinhsi', 'Qiuyuan']);
  assert.deepEqual(names('en', true), ['Qiuyuan', 'Jinhsi', 'Encore', 'Changli']);
  assert.deepEqual(
    rows.map(row => row.id),
    [1411, 1203, 1304, 1205],
  );
});

await test('groups elements in either direction, keeping names ascending and unknown elements last', () => {
  const rows = ['湮灭', '热熔', '气动', '衍射', '冷凝', '导电', '热熔', '未知'].map((name, id) => ({
    id,
    character: { ...savedCharacter, id, name: id === 6 ? '安可' : '长离', element: { id, name } },
  }));
  const roster = [...rows, { id: 8, failure: { id: 8, name: '今汐', error: { code: 'not-loaded' as const } } }];
  const ascending = sortedCharacters(roster, 'element', false, 'zh');
  const descending = sortedCharacters(roster, 'element', true, 'zh');
  assert.deepEqual(
    ascending.map(entry => entry.row.id),
    [4, 6, 1, 5, 2, 3, 0, 7, 8],
  );
  assert.deepEqual(
    descending.map(entry => entry.row.id),
    [0, 3, 2, 5, 6, 1, 4, 7, 8],
  );
});

await test('sorts totals numerically, breaking ties by name and keeping missing data last', () => {
  const echo = {
    id: 1,
    name: '声骸',
    level: 25,
    quality: 5,
    cost: 1,
    mainStats: [{ name: '攻击', value: '18%' }],
    subStats: [{ name: '生命', value: '2280' }],
  };
  const row = (id: number, name: string, items: (typeof echo)[]) => ({
    id,
    character: { ...savedCharacter, id, name, echoes: { cost: items.length, items } },
  });
  const rows = [
    row(9001, 'Delta', [echo]),
    row(9002, 'Bravo', [echo]),
    row(9003, 'Echo', [echo, echo]),
    row(9004, 'Charlie', [echo, { ...echo, subStats: [] }]),
    { id: 9005, failure: { id: 9005, name: 'Alpha', error: { code: 'not-loaded' as const } } },
  ];
  const descending = sortedCharacters(rows, 'score', true, 'en');
  const ascending = sortedCharacters(rows, 'score', false, 'en');
  assert.deepEqual(
    descending.map(entry => entry.row.id),
    [9003, 9002, 9001, 9005, 9004],
  );
  assert.deepEqual(
    ascending.map(entry => entry.row.id),
    [9002, 9001, 9003, 9005, 9004],
  );
});

await test('keeps the panel on the rows of the binding it was opened in', () => {
  const rows = [{ id: 1210, character: savedCharacter }];
  const selection = { epoch: 3, id: 1210 };
  assert.equal(panelRow(rows, selection, 3), rows[0]);
  // Another bound role can own a resonator with the same id: its roster must not reopen the panel.
  assert.equal(panelRow(rows, selection, 4), undefined);
  // Returning to the first bound role is another change, so the old selection stays closed.
  assert.equal(panelRow(rows, selection, 5), undefined);
  assert.equal(panelRow(rows, { epoch: 3, id: 1102 }, 3), undefined);
  assert.equal(panelRow(rows, undefined, 3), undefined);
});

await test('keeps saved details and reports the issue when a single update fails', async t => {
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: memoryIndexedDB() });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'indexedDB');
    Reflect.deleteProperty(globalThis, 'window');
  });

  const rosterOnly: CharactersView = {
    connected: true,
    roles: [role],
    selected,
    order: [1210],
    characters: [],
    failures: [{ id: 1210, name: '爱弥斯', level: 90, error: { code: 'not-loaded' } }],
  };
  const updated: CharactersView = {
    connected: true,
    roles: [role],
    selected,
    order: [1210],
    characters: [savedCharacter],
    failures: [],
  };
  const failed: CharactersView = {
    connected: true,
    roles: [role],
    selected,
    order: [1210],
    characters: [],
    failures: [{ id: 1210, name: '爱弥斯', error: { code: 'network' } }],
  };
  const answers = [rosterOnly, updated, failed, updated];
  let answered = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    answered += 1;
    return Response.json(answers[answered - 1]);
  });

  const connectionState: ConnectionState = {
    view: { connected: true, account: { id: '808642915' }, roles: [role], selected },
    busy: false,
  };
  const listeners = new Set<() => void>();
  const connection: ConnectionStore = {
    getSnapshot: () => connectionState,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    ensure() {},
    async run() {
      return {};
    },
    dispose() {
      listeners.clear();
    },
  };
  const characters = createCharacters(connection);
  t.after(() => characters.dispose());

  /** Wait until the store answered `count` requests and settled. */
  async function settle(count: number) {
    for (let attempt = 0; attempt < 100 && (answered < count || characters.getSnapshot().busy); attempt += 1) {
      await setImmediate();
    }
    assert.ok(answered >= count && !characters.getSnapshot().busy);
  }

  characters.ensure();
  await settle(1);
  assert.equal(characters.getSnapshot().bindingEpoch, 0);
  // A roster row without details stays openable: it carries the roster's own data.
  assert.equal(listView(characters.getSnapshot()).rows[0]?.character, undefined);
  assert.equal(listView(characters.getSnapshot()).rows[0]?.failure?.name, '爱弥斯');

  characters.updateOne(1210);
  await settle(2);
  assert.deepEqual(listView(characters.getSnapshot()).rows[0]?.character, savedCharacter);

  characters.updateOne(1210);
  await settle(3);
  const afterFailure = characters.getSnapshot();
  // The failed refresh keeps the details and still says why it failed.
  assert.deepEqual(listView(afterFailure).rows[0]?.character, savedCharacter);
  assert.deepEqual(afterFailure.updateIssues?.get(1210), { code: 'network' });
  assert.deepEqual(afterFailure.view?.connected ? afterFailure.view.failures : undefined, []);

  characters.updateOne(1210);
  await settle(4);
  assert.equal(characters.getSnapshot().updateIssues?.size, 0);
});

await test('counts every binding change, so a panel opened before one stays closed', async t => {
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: memoryIndexedDB() });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'indexedDB');
    Reflect.deleteProperty(globalThis, 'window');
  });

  // Both bound roles own a resonator with the same id.
  const rosterFor = (bound: string): CharactersView => ({
    connected: true,
    roles: [role, secondRole],
    selected: bound,
    order: [1210],
    characters: [],
    failures: [{ id: 1210, name: '爱弥斯', level: 90, error: { code: 'not-loaded' } }],
  });
  let bound = selected;
  let answered = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    answered += 1;
    return Response.json(rosterFor(bound));
  });

  let connectionState: ConnectionState = {
    view: { connected: true, account: { id: '808642915' }, roles: [role, secondRole], selected },
    busy: false,
  };
  const listeners = new Set<() => void>();
  const connection: ConnectionStore = {
    getSnapshot: () => connectionState,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    ensure() {},
    async run() {
      return {};
    },
    dispose() {
      listeners.clear();
    },
  };
  const characters = createCharacters(connection);
  t.after(() => characters.dispose());

  /** Bind another game role and wait until its roster is on screen, saved or freshly read. */
  async function rebind(next: string, epoch: number) {
    bound = next;
    connectionState = {
      view: { connected: true, account: { id: '808642915' }, roles: [role, secondRole], selected: next },
      busy: false,
    };
    for (const listener of listeners) listener();
    for (let attempt = 0; attempt < 100; attempt += 1) {
      await setImmediate();
      const snapshot = characters.getSnapshot();
      if (!snapshot.busy && snapshot.bindingEpoch === epoch && snapshot.view !== null) return;
    }
    assert.fail(`the roster of ${next} never settled`);
  }

  // The connection reports its session once, as it does before the list is ever opened.
  for (const listener of listeners) listener();
  characters.ensure();
  for (let attempt = 0; attempt < 100 && (answered < 1 || characters.getSnapshot().busy); attempt += 1) {
    await setImmediate();
  }
  const opened = characters.getSnapshot();
  const selection = { epoch: opened.bindingEpoch, id: 1210 };
  assert.equal(opened.bindingEpoch, 0);
  assert.equal(panelRow(listView(opened).rows, selection, opened.bindingEpoch)?.id, 1210);

  // A → B: the rows of the other bound role never reopen the panel.
  await rebind(secondRole.id, 1);
  const other = characters.getSnapshot();
  assert.equal(other.bindingEpoch, 1);
  assert.equal(panelRow(listView(other).rows, selection, other.bindingEpoch), undefined);

  // B → A: the first roster is back with the same resonator id, and the panel stays closed.
  await rebind(selected, 2);
  const back = characters.getSnapshot();
  assert.equal(back.bindingEpoch, 2);
  assert.equal(listView(back).rows[0]?.id, 1210);
  assert.equal(panelRow(listView(back).rows, selection, back.bindingEpoch), undefined);
});
