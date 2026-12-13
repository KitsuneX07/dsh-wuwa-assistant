import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as flushTasks } from 'node:timers/promises';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEVELOPMENT_PATH } from '../src/shared/development.ts';
import { characterTool } from '../src/host/tools/characters.ts';
import { toolText } from '../src/host/tools/common.ts';
import { saveSnapshot } from '../src/host/snapshot.ts';
import { createConnection } from '../src/client/connection.ts';
import { apply } from '../src/host/index.ts';
import type { ConnectionRoute, HostContext } from '../src/host/index.ts';
import { API_PATH, CHARACTERS_PATH } from '../src/shared/protocol.ts';
import type { ConnectionRequest, ConnectionResponse, DailyNote, IssueCode } from '../src/shared/protocol.ts';

const proof = { lot_number: 'lot', captcha_output: 'solved', pass_token: 'proof', gen_time: '1' };
const phone = '13800000000';
const role = { gameId: 3, serverId: 'server', roleId: '123456789', roleName: '漂泊者' };
const other = { gameId: 3, serverId: 'other', roleId: '123456789', roleName: '另一角色' };
const storedRole = { id: 'server/123456789', serverId: 'server', roleId: '123456789', roleName: '漂泊者' };

function storable(record: unknown, path = 'payload'): void {
  if (record === undefined) throw new Error(`${path} is undefined`);
  if (record === null || typeof record !== 'object') return;
  if (Array.isArray(record)) {
    for (const [index, item] of record.entries()) storable(item, `${path}[${index}]`);
    return;
  }
  for (const [key, value] of Object.entries(record)) storable(value, `${path}.${key}`);
}

function mount(records = new Map<string, string>()) {
  const disposers: (() => void | Promise<void>)[] = [];
  const routes = new Map<string, ConnectionRoute>();
  const ctx: HostContext = {
    effect(setup) {
      disposers.push(setup());
    },
    connection: {
      fetch: {
        register(entry) {
          routes.set(entry.path, entry);
          return () => {
            routes.delete(entry.path);
          };
        },
      },
    },
    credentials: {
      async readRecord(key) {
        return JSON.parse(records.get(key) ?? 'null') ?? undefined;
      },
      async modifyRecord(key, edit) {
        const record = edit();
        storable(record);
        records.set(key, JSON.stringify(record));
      },
      async deleteRecord(key) {
        records.delete(key);
      },
    },
  };
  apply(ctx);
  function request(path: string, input: Record<string, unknown>): Promise<Response> {
    const route = routes.get(path);
    assert.ok(route);
    return route.fetch(
      new Request(`http://localhost${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
      }),
    );
  }
  return {
    records,
    dispose() {
      for (const dispose of disposers.reverse()) void dispose();
    },
    async call(action: ConnectionRequest['action'], args?: Record<string, unknown>): Promise<ConnectionResponse> {
      const response = await request(API_PATH, { action, ...args });
      return response.json();
    },
    roster: () => request(CHARACTERS_PATH, { action: 'list' }),
    request,
    query: characterTool(ctx.credentials, toolText('zh')).execute,
  };
}

test('development files isolate the real grant, survive remounts and reject incompatible replacements', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-dev-'));
  for (const key of ['DSH_PROFILE_DIR', 'DSH_HOME']) {
    const previous = process.env[key];
    process.env[key] = home;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const grant = { token: 'private-key', deviceId: 'secret-device', roles: [storedRole], selected: storedRole.id };
  const record = JSON.stringify({ kind: 'grant', payload: grant });
  const records = new Map([['dsh-wuwa-assistant/kuro-cn', record]]);
  let plugin = mount(records);
  t.after(() => plugin.dispose());
  const dev = async (action: string, input: Record<string, unknown> = {}) =>
    (await plugin.request(DEVELOPMENT_PATH, { action, ...input })).json();
  const exec = { signal: new AbortController().signal };
  const row = {
    id: 1205,
    name: '长离',
    level: 90,
    starLevel: 5,
    element: { id: 3, name: '热熔' },
    weaponType: { id: 1, name: '迅刀' },
    chainUnlocked: 1,
    skills: [],
    skillBreakList: ['2-1', '3-3'],
    chains: [],
    attributes: [],
    echoes: { cost: 0, items: [] },
    iconUrl: 'https://web-static.kurobbs.com/role.png',
    portraitUrl: 'https://web-static.kurobbs.com/a.png?token=secret',
  };
  const failure = { id: 1102, name: '散华', error: { code: 'not-loaded' as const } };
  saveSnapshot(
    grant,
    storedRole,
    {
      order: [1205, 1102],
      roster: [{ ...row, error: failure.error }, failure],
      characters: [row],
      failures: [failure],
    },
    1000,
  );
  assert.deepEqual(await dev('status'), { enabled: false, local: false });
  assert.equal((await dev('export')).error.code, 'invalid-input');
  await dev('enable', { enabled: true });
  const file = await dev('export');
  assert.doesNotMatch(JSON.stringify(file), /secret|private-key|123456789|漂泊者/);
  const first = file.data.roles[0];
  assert.equal(first.roster.characters[0].iconUrl, row.iconUrl);
  assert.deepEqual(first.roster.characters[0].skillBreakList, row.skillBreakList);
  first.roster.characters[0].level = 55;
  first.roster.characters[0].futureOptional = true;
  file.data.roles.push({ id: 'other', name: 'other', roster: { order: [], characters: [], failures: [] } });
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<Response>();
  t.mock.method(globalThis, 'fetch', async () => {
    started.resolve();
    return finish.promise;
  });
  const stale = plugin.roster();
  await started.promise;
  const previous = structuredClone(file);
  delete previous.data.roles[0].roster.characters[0].skillBreakList;
  assert.equal((await dev('import', { file: previous })).local, true);
  assert.equal((await (await plugin.roster()).json()).characters[0].skillBreakList, undefined);
  assert.equal((await dev('import', { file })).local, true);
  assert.equal((await (await plugin.roster()).json()).characters[0].level, 55);
  finish.resolve(reply({ accessToken: 'stale-token' }));
  assert.deepEqual(await (await stale).json(), { error: { code: 'cancelled' } });
  plugin.dispose();
  plugin = mount(records);
  assert.equal((await dev('import', { file: { ...file, schemaVersion: 2 } })).error.code, 'newer-schema');
  first.roster.order.push(1205);
  assert.equal((await dev('import', { file })).error.code, 'bad-data');
  assert.equal((await dev('import', { file: { characters: [{ loaded: false }] } })).error.code, 'bad-data');
  const listing = await (await plugin.roster()).json();
  assert.deepEqual(listing.order, [1205, 1102]);
  assert.equal(listing.characters[0].level, 55);
  assert.deepEqual(listing.characters[0].skillBreakList, row.skillBreakList);
  assert.equal(listing.characters[0].futureOptional, undefined);
  const localRow = (await plugin.query({ operation: 'list' }, exec)).characters[0];
  assert.ok('level' in localRow && localRow.level === 55);
  for (const ids of [[1205], undefined]) {
    const update = await (await plugin.request(CHARACTERS_PATH, { action: 'update', ids })).json();
    assert.equal(update.characters[0].level, 55);
    assert.equal(update.failures.length, ids ? 0 : 1);
  }
  assert.equal((await dev('export')).data.roles[0].roster.updatedAt[1205] > 1000, true);
  await plugin.call('select-role', { role: 'role-2' });
  assert.deepEqual((await plugin.query({ operation: 'list' }, exec)).characters, []);
  await plugin.call('disconnect');
  await assert.rejects(plugin.query({ operation: 'list' }, exec));
  await dev('source', { local: true });
  assert.equal(((await plugin.call('refresh')) as { selected: string }).selected, 'role-2');
  await dev('enable', { enabled: false });
  const liveRow = (await plugin.query({ operation: 'list' }, exec)).characters[0];
  assert.ok('level' in liveRow && liveRow.level === 90);
  await dev('enable', { enabled: true });
  assert.equal((await dev('status')).imported.count, 2);
  const legacy = {
    characters: [
      {
        ...row,
        loaded: true,
        basic: row,
        weapon: null,
        chains: { items: [] },
        echoes: {
          cost: 4,
          items: [{ id: 1, name: '声骸', slot: 3, cost: 4, level: 20, quality: 5, mainStats: [], subStats: [] }],
        },
      },
    ],
  };
  await dev('import', { file: legacy });
  assert.equal((await (await plugin.roster()).json()).characters[0].echoes.items[0].slot, 2);
  assert.deepEqual(await dev('clear'), { enabled: true, local: false });
  assert.equal((await dev('source', { local: true })).error.code, 'not-loaded');
  assert.deepEqual([...records.values()], [record]);
});

function reply(data: unknown, code = 0) {
  return Response.json({ code, success: code === 0, data });
}

test('check-in runs while mounted, catches up once on startup, and respects disabling', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse('2026-01-31T07:59:00+08:00') });
  const grant = { token: 'fake', deviceId: 'test', roles: [storedRole], selected: storedRole.id };
  const records = new Map([['dsh-wuwa-assistant/kuro-cn', JSON.stringify({ kind: 'grant', payload: grant })]]);
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    const body = init.body as URLSearchParams;
    calls.push(`${url.pathname}:${body.get('roleId')}:${body.get('reqMonth') ?? ''}`);
    return reply({ isSigIn: false });
  });
  let plugin = mount(records);
  t.after(() => plugin.dispose());
  const args = { role: storedRole.id };
  const status = async () => {
    const view = await plugin.call('check-in-status', args);
    assert.ok('connected' in view && view.connected && view.checkIn);
    return view.checkIn;
  };
  assert.equal(errorCode(await plugin.call('schedule-check-in', { ...args, time: '24:00' })), 'invalid-input');
  await plugin.call('schedule-check-in', { ...args, time: '08:00' });
  assert.deepEqual(calls, []);
  t.mock.timers.tick(60_000);
  await flushTasks();
  assert.deepEqual(calls, ['/encourage/signIn/initSignInV2:123456789:', '/encourage/signIn/v2:123456789:01']);
  assert.equal((await status()).done, true);
  await plugin.call('check-in', args);
  plugin.dispose();
  t.mock.timers.tick(25 * 3600_000);
  assert.equal(calls.length, 2);
  plugin = mount(records);
  await flushTasks();
  assert.equal(calls.at(-1), '/encourage/signIn/v2:123456789:02');
  assert.equal((await status()).day, '2026-02-01');
  plugin.dispose();
  plugin = mount(records);
  await plugin.call('schedule-check-in', { ...args, time: null });
  t.mock.timers.tick(86400_000);
  assert.equal((await status()).time, undefined);
  assert.equal(calls.length, 4);
});

test('check-in skips signed roles, handles duplicate results and never retries a rejected automatic request on restart', async t => {
  const args = { role: storedRole.id };
  const grant = { token: 'fake', deviceId: 'test', roles: [storedRole], selected: storedRole.id };
  const record = JSON.stringify({ kind: 'grant', payload: grant });
  const records = new Map([['dsh-wuwa-assistant/kuro-cn', record]]);
  let plugin = mount(records);
  t.after(() => plugin.dispose());
  let queries = 0;
  let writes = 0;
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    if (url.pathname.endsWith('initSignInV2')) {
      queries++;
      return queries === 1 ? new Response(null, { status: 429 }) : reply({ isSigIn: queries === 2 });
    }
    writes++;
    return reply(null, 1511);
  });
  const failed = await plugin.call('schedule-check-in', { ...args, time: '00:00' });
  assert.ok('connected' in failed && failed.connected && failed.checkIn?.failure === 'rate-limit');
  plugin.dispose();
  plugin = mount(records);
  await plugin.call('check-in-status', args);
  assert.equal(queries, 1);
  const signed = await plugin.call('check-in', args);
  assert.ok('connected' in signed && signed.connected && signed.checkIn?.done);
  assert.equal(writes, 0);
  plugin.dispose();
  plugin = mount(new Map([['dsh-wuwa-assistant/kuro-cn', record]]));
  assert.equal(errorCode(await plugin.call('check-in', { role: 'stale' })), 'unknown-role');
  const duplicate = await plugin.call('check-in', args);
  assert.ok('connected' in duplicate && duplicate.connected && duplicate.checkIn?.done);
  assert.equal(writes, 1);
});

function daily(body: URLSearchParams, current: number) {
  return {
    roleId: body.get('roleId'),
    serverId: body.get('serverId'),
    energyData: { cur: current, total: 240 },
    livenessData: { cur: 60, total: 100 },
    battlePassData: [{ name: '电台', cur: null }],
  };
}

function errorCode(response: ConnectionResponse): IssueCode | undefined {
  return 'error' in response ? response.error?.code : undefined;
}

function note(response: ConnectionResponse): DailyNote {
  assert.ok('connected' in response && response.connected && response.daily);
  return response.daily;
}

await test('validates SMS and the selected role, resumes without SMS, rotates data access, and handles expiry', async t => {
  let device: string | null = null;
  let accessCalls = 0;
  let waveplates = 47;
  let expired = false;
  let transient = false;
  let smsCalls = 0;
  const unexpected: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0], options?: RequestInit) => {
    assert.ok(url instanceof URL);
    assert.ok(options?.body instanceof URLSearchParams);
    const body = options.body;
    const headers = new Headers(options.headers);
    assert.equal(url.origin, 'https://api.kurobbs.com');
    switch (url.pathname) {
      case '/user/getSmsCodeForH5': {
        smsCalls++;
        assert.equal(headers.get('source'), 'h5');
        device = headers.get('devCode');
        assert.match(device ?? '', /^[0-9A-F-]{36}$/);
        assert.equal(body.get('mobile'), phone);
        const payload = body.get('geeTestData');
        assert.ok(payload);
        assert.equal(JSON.parse(payload).captcha_output, proof.captcha_output);
        return Response.json({ success: true });
      }
      case '/user/sdkLogin':
        assert.equal(headers.get('source'), 'ios');
        assert.equal(headers.get('version'), '3.7.0');
        assert.equal(headers.get('devCode'), device);
        assert.equal(body.get('devCode'), device);
        if (body.get('code') === '222222') return reply(null, 220);
        return body.get('code') === '123456'
          ? reply({
              token: 'account-secret',
              userId: 808642915,
              userName: '今州旅人',
              headUrl: 'https://prod-alicdn-community.kurobbs.com/example.webp',
            })
          : reply(null, 130);
      case '/gamer/role/list':
        assert.equal(headers.get('token'), 'account-secret');
        assert.equal(headers.get('source'), 'ios');
        assert.equal(headers.get('devCode'), device);
        return reply([role, other, { gameId: 2 }]);
      case '/aki/roleBox/requestToken':
        assert.equal(headers.get('token'), 'account-secret');
        assert.equal(headers.get('did'), device);
        assert.equal(headers.get('devCode'), device);
        accessCalls++;
        return reply({ accessToken: `data-secret-${accessCalls}` });
      case '/gamer/widget/game3/refresh':
        assert.equal(headers.get('token'), 'account-secret');
        assert.equal(headers.get('did'), device);
        assert.equal(headers.get('devCode'), device);
        assert.equal(body.get('serverId'), other.serverId);
        if (transient) throw new TypeError('offline');
        if (expired) return reply(null, 220);
        if (waveplates > 47 && headers.get('b-at') === 'data-secret-1') return reply(null, 10903);
        return reply(JSON.stringify(daily(body, waveplates)));
      default:
        unexpected.push(url.pathname);
        return reply(null, 400);
    }
  });

  let plugin = mount();
  try {
    assert.deepEqual(await plugin.call('refresh'), { connected: false });
    assert.equal(errorCode(await plugin.call('send-code', { phone, proof: {} })), 'invalid-input');
    assert.equal(smsCalls, 0);
    const sent = await plugin.call('send-code', { phone, proof });
    assert.ok('ticket' in sent);
    const { ticket } = sent;
    assert.equal(errorCode(await plugin.call('send-code', { phone, proof })), 'rate-limit');
    assert.equal(errorCode(await plugin.call('sign-in', { ticket: 'wrong', code: '123456' })), 'sms-expired');
    assert.equal(errorCode(await plugin.call('sign-in', { ticket, code: '111111' })), 'invalid-code');
    assert.deepEqual(await plugin.call('sign-in', { ticket, code: '222222' }), {
      error: { code: 'login-expired', upstreamCode: 220, upstreamPath: '/user/sdkLogin' },
    });
    assert.equal(plugin.records.size, 0);
    const signedIn = await plugin.call('sign-in', { ticket, code: '123456' });
    assert.ok('connected' in signedIn && signedIn.connected);
    assert.equal(signedIn.roles.length, 2);
    assert.equal(signedIn.selected, undefined);
    assert.deepEqual(signedIn.account, {
      id: '808642915',
      avatarUrl: 'https://prod-alicdn-community.kurobbs.com/example.webp',
    });
    assert.equal(errorCode(await plugin.call('select-role', { role: 'unlinked-server/123456789' })), 'unknown-role');
    const selectedRole = signedIn.roles.find(item => item.serverId === other.serverId);
    assert.ok(selectedRole);
    const selection = selectedRole.id;
    const first = await plugin.call('select-role', { role: selection });
    assert.ok('connected' in first && first.connected && first.daily);
    assert.equal(first.selected, selection);
    assert.deepEqual(first.daily, { energy: { current: 47, total: 240 }, liveness: { current: 60, total: 100 } });
    assert.deepEqual(first.account, signedIn.account);
    assert.doesNotMatch(JSON.stringify(first), /secret|123456"|13800000000/);
    assert.equal(accessCalls, 1);

    const records = plugin.records;
    plugin.dispose();
    plugin = mount(records);
    assert.equal(note(await plugin.call('refresh')).energy.current, 47);
    assert.equal(accessCalls, 1);
    assert.equal(smsCalls, 1);
    waveplates = 63;
    assert.equal(note(await plugin.call('refresh')).energy.current, 63);
    assert.equal(accessCalls, 2);
    transient = true;
    assert.equal(errorCode(await plugin.call('refresh')), 'network');
    assert.equal(records.size, 1);
    transient = false;
    expired = true;
    assert.deepEqual(await plugin.call('refresh'), {
      connected: false,
      error: { code: 'login-expired', upstreamCode: 220, upstreamPath: '/gamer/widget/game3/refresh' },
    });
    assert.equal(records.size, 0);
    assert.deepEqual(await plugin.call('refresh'), { connected: false });
    assert.deepEqual(unexpected, []);
  } finally {
    plugin.dispose();
  }
});

await test('connects with a pasted token and refuses a dead one without storing it', async t => {
  const payload = Buffer.from(JSON.stringify({ userId: '808642915' })).toString('base64url');
  const token = `header.${payload}.signature`;
  const paths: string[] = [];
  const devices: (string | null)[] = [];
  t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0], options?: RequestInit) => {
    assert.ok(url instanceof URL);
    assert.ok(options?.body instanceof URLSearchParams);
    const headers = new Headers(options.headers);
    paths.push(url.pathname);
    switch (url.pathname) {
      case '/gamer/role/list':
        devices.push(headers.get('devCode'));
        return headers.get('token') === token ? reply([role]) : reply(null, 220);
      case '/user/mineV2':
        assert.equal(headers.get('token'), token);
        return reply({ mine: { userId: '808642915' } });
      case '/aki/roleBox/requestToken':
        devices.push(headers.get('did'));
        return reply({ accessToken: 'data-secret' });
      case '/gamer/widget/game3/refresh':
        return reply(daily(options.body, 40));
      default:
        throw new Error(`unexpected ${url.pathname}`);
    }
  });

  const plugin = mount();
  try {
    assert.equal(errorCode(await plugin.call('token-login', { token: '  \u200b ' })), 'invalid-input');
    assert.equal(errorCode(await plugin.call('token-login', { token: 'Bearer stale-token' })), 'invalid-token');
    assert.equal(plugin.records.size, 0);
    const connected = await plugin.call('token-login', { token: `零宽\u200b token="${token}" ` });
    assert.ok('connected' in connected && connected.connected);
    assert.deepEqual(
      connected.roles.map(item => item.id),
      [`${role.serverId}/${role.roleId}`],
    );
    assert.deepEqual(connected.account, { id: '808642915' });
    assert.equal(note(connected).energy.current, 40);
    assert.equal(paths.includes('/user/sdkLogin'), false);
    assert.doesNotMatch(JSON.stringify(connected), /signature|data-secret/);
    assert.equal(plugin.records.size, 1);
    // The session gets a fresh device id, sent as both devCode and did.
    assert.match(devices[1] ?? '', /^[0-9A-F-]{36}$/);
    assert.equal(devices[2], devices[1]);

    const remounted = mount(plugin.records);
    try {
      paths.length = 0;
      assert.deepEqual(await remounted.call('refresh'), connected);
      assert.deepEqual(paths, ['/gamer/widget/game3/refresh']);
    } finally {
      remounted.dispose();
    }
  } finally {
    plugin.dispose();
  }
});

await test('identifies a data token rejection during post-login initialization', async t => {
  t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0]) => {
    assert.ok(url instanceof URL);
    switch (url.pathname) {
      case '/user/getSmsCodeForH5':
        return reply(null);
      case '/user/sdkLogin':
        return reply({ token: 'account-secret' });
      case '/gamer/role/list':
        return reply([role]);
      case '/aki/roleBox/requestToken':
        return reply(null, 220);
      default:
        throw new Error(`unexpected ${url.pathname}`);
    }
  });
  const plugin = mount();
  try {
    const sent = await plugin.call('send-code', { phone, proof });
    assert.ok('ticket' in sent);
    assert.deepEqual(await plugin.call('sign-in', { ticket: sent.ticket, code: '123456' }), {
      connected: false,
      error: { code: 'login-expired', upstreamCode: 220, upstreamPath: '/aki/roleBox/requestToken' },
    });
  } finally {
    plugin.dispose();
  }
});

test('schedule edits retain the widget check-in status only for the same day', async t => {
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window');
  });
  const connection = createConnection();
  t.after(() => connection.dispose());
  const role = storedRole.id;
  const base = { connected: true, selected: role, roles: [storedRole] };
  const responses = [
    { day: '2026-01-31', done: true },
    { day: '2026-01-31', time: '09:00' },
    { day: '2026-02-01', time: '09:00' },
  ];
  t.mock.method(globalThis, 'fetch', async () => Response.json({ ...base, checkIn: responses.shift() }));
  await connection.run({ action: 'refresh' });
  await connection.run({ action: 'schedule-check-in', time: '09:00', role });
  const saved = connection.getSnapshot().view;
  assert.ok(saved?.connected && saved.checkIn?.done && saved.checkIn.time === '09:00');
  await connection.run({ action: 'check-in-status', role });
  const tomorrow = connection.getSnapshot().view;
  assert.ok(tomorrow?.connected && tomorrow.checkIn?.day === '2026-02-01' && !tomorrow.checkIn.done);
});

await test('keeps a failed SMS submission separate from an earlier session error', async t => {
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window');
  });
  t.mock.method(globalThis, 'fetch', async (_url: unknown, options: RequestInit) => {
    const request: ConnectionRequest = JSON.parse(String(options.body));
    if (request.action === 'refresh') {
      return Response.json({
        connected: false,
        error: { code: 'login-expired', upstreamCode: 220, upstreamPath: '/gamer/widget/game3/refresh' },
      });
    }
    assert.equal(request.action, 'sign-in');
    const error =
      request.ticket === 'expired'
        ? { code: 'sms-expired' }
        : { code: 'login-expired', upstreamCode: 220, upstreamPath: '/user/sdkLogin' };
    return Response.json({ error }, { status: 400 });
  });
  const connection = createConnection();
  t.after(() => connection.dispose());
  await connection.run({ action: 'refresh' });
  await connection.run({ action: 'sign-in', ticket: 'expired', code: '123456' });
  assert.deepEqual(connection.getSnapshot().error, { code: 'sms-expired' });
  await connection.run({ action: 'sign-in', ticket: 'valid', code: '123456' });
  assert.deepEqual(connection.getSnapshot().error, {
    code: 'login-expired',
    upstreamCode: 220,
    upstreamPath: '/user/sdkLogin',
  });
});

await test('can disconnect an account with no linked character', async t => {
  t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0]) => {
    assert.ok(url instanceof URL);
    if (url.pathname === '/user/getSmsCodeForH5') return Response.json({ success: true });
    if (url.pathname === '/user/sdkLogin') return reply({ token: 'account-secret' });
    assert.equal(url.pathname, '/gamer/role/list');
    return reply([]);
  });
  const plugin = mount();
  try {
    const sent = await plugin.call('send-code', { phone, proof });
    assert.ok('ticket' in sent);
    const { ticket } = sent;
    assert.deepEqual(await plugin.call('sign-in', { ticket, code: '123456' }), { connected: true, roles: [] });
    assert.equal(plugin.records.size, 1);
    assert.deepEqual(await plugin.call('disconnect'), { connected: false });
    assert.deepEqual(await plugin.call('refresh'), { connected: false });
    assert.equal(plugin.records.size, 0);
  } finally {
    plugin.dispose();
  }
});

await test('a roster token refresh cannot restore credentials after disconnect', { timeout: 3000 }, async t => {
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<Response>();
  t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0]) => {
    assert.ok(url instanceof URL);
    if (url.pathname === '/aki/roleBox/requestToken') {
      started.resolve();
      return finish.promise;
    }
    assert.equal(url.pathname, '/aki/roleBox/akiBox/roleData');
    return reply({ roleList: [] });
  });
  const lateToken = reply({ accessToken: 'late-data-token' });

  const grant = { token: 'old-token', deviceId: 'device', roles: [storedRole], selected: storedRole.id };
  const plugin = mount(new Map([['dsh-wuwa-assistant/kuro-cn', JSON.stringify({ kind: 'grant', payload: grant })]]));
  const roster = plugin.roster();
  try {
    await started.promise;
    assert.deepEqual(await plugin.call('disconnect'), { connected: false });
    finish.resolve(lateToken);
    const stale = await roster;
    assert.equal(stale.status, 408);
    assert.deepEqual(await stale.json(), { error: { code: 'cancelled' } });
    assert.equal(plugin.records.size, 0);
    assert.deepEqual(await plugin.call('refresh'), { connected: false });
  } finally {
    finish.resolve(lateToken);
    plugin.dispose();
  }
});

await test('a roster expiry cannot delete credentials from a newer token login', { timeout: 3000 }, async t => {
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<Response>();
  t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0], options?: RequestInit) => {
    assert.ok(url instanceof URL);
    if (url.pathname === '/aki/roleBox/akiBox/roleData') {
      started.resolve();
      return finish.promise;
    }
    assert.equal(new Headers(options?.headers).get('token'), 'new-token');
    if (url.pathname === '/user/mineV2') return reply({ mine: { userId: '808642915' } });
    assert.equal(url.pathname, '/gamer/role/list');
    return reply([]);
  });
  const expired = Response.json({ code: 220, success: false, msg: '登录已过期，请重新登录' });

  const grant = {
    token: 'old-token',
    deviceId: 'device',
    dataToken: 'old-data',
    roles: [storedRole],
    selected: storedRole.id,
  };
  const plugin = mount(new Map([['dsh-wuwa-assistant/kuro-cn', JSON.stringify({ kind: 'grant', payload: grant })]]));
  const roster = plugin.roster();
  try {
    await started.promise;
    const connected = await plugin.call('token-login', { token: 'new-token' });
    assert.ok('connected' in connected && connected.connected);
    finish.resolve(expired);
    const stale = await roster;
    assert.equal(stale.status, 408);
    assert.deepEqual(await stale.json(), { error: { code: 'cancelled' } });
    assert.deepEqual(await plugin.call('refresh'), connected);
  } finally {
    finish.resolve(expired);
    plugin.dispose();
  }
});

await test('backfills a legacy session without SMS and continues to show metrics if profile lookup fails', async t => {
  const payload = Buffer.from(JSON.stringify({ userId: '808642915' })).toString('base64url');
  const token = `header.${payload}.signature`;
  const selected = `${role.serverId}/${role.roleId}`;
  const records = new Map([
    [
      'dsh-wuwa-assistant/kuro-cn',
      JSON.stringify({
        kind: 'grant',
        payload: { token, deviceId: 'device', dataToken: 'data-access', roles: [{ ...role, id: selected }], selected },
      }),
    ],
  ]);
  const profileCalls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0], options?: RequestInit) => {
    assert.ok(url instanceof URL);
    assert.ok(options?.body instanceof URLSearchParams);
    const headers = new Headers(options.headers);
    if (url.pathname === '/user/mineV2') {
      assert.equal(headers.get('token'), token);
      assert.equal(headers.get('source'), 'ios');
      assert.equal(headers.get('devCode'), 'device');
      assert.equal(options.body.get('otherUserId'), '808642915');
      profileCalls.push('profile');
      if (profileCalls.length === 1) throw new TypeError('profile unavailable');
      return reply({ mine: { userId: '808642915', userName: '今州旅人', headUrl: 'https://untrusted.example/a' } });
    }
    assert.equal(url.pathname, '/gamer/widget/game3/refresh');
    assert.equal(headers.get('token'), token);
    assert.equal(headers.get('b-at'), 'data-access');
    return reply(daily(options.body, 48));
  });

  const plugin = mount(records);
  try {
    const first = await plugin.call('refresh');
    assert.equal(note(first).energy.current, 48);
    assert.ok('connected' in first && first.connected);
    assert.equal(first.account, undefined);
    const resumed = await plugin.call('refresh');
    assert.ok('connected' in resumed && resumed.connected);
    assert.deepEqual(resumed.account, { id: '808642915' });
    assert.doesNotMatch(JSON.stringify(resumed), /untrusted\.example|signature|data-access/);
    assert.deepEqual(await plugin.call('refresh'), resumed);
    assert.deepEqual(profileCalls, ['profile', 'profile']);
  } finally {
    plugin.dispose();
  }
});

await test('fetches the avatar when the sign-in response omits it, once', async t => {
  let profileCalls = 0;
  t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0], options?: RequestInit) => {
    assert.ok(url instanceof URL);
    assert.ok(options?.body instanceof URLSearchParams);
    switch (url.pathname) {
      case '/user/getSmsCodeForH5':
        return Response.json({ success: true });
      case '/user/sdkLogin':
        return reply({ token: 'account-secret', userId: 808642915, userName: '今州旅人' });
      case '/gamer/role/list':
        return reply([role]);
      case '/aki/roleBox/requestToken':
        return reply({ accessToken: 'data-secret' });
      case '/gamer/widget/game3/refresh':
        return reply(daily(options.body, 50));
      case '/user/mineV2':
        profileCalls++;
        assert.equal(options.body.get('otherUserId'), '808642915');
        return reply({
          mine: {
            userId: '808642915',
            userName: '今州旅人',
            headUrl: 'https://prod-alicdn-community.kurobbs.com/headCode/RoleHeadTwentyone.png',
          },
        });
      default:
        throw new Error(`unexpected ${url.pathname}`);
    }
  });
  const plugin = mount();
  try {
    const sent = await plugin.call('send-code', { phone, proof });
    assert.ok('ticket' in sent);
    const signedIn = await plugin.call('sign-in', { ticket: sent.ticket, code: '123456' });
    assert.ok('connected' in signedIn && signedIn.connected);
    assert.deepEqual(signedIn.account, {
      id: '808642915',
      avatarUrl: 'https://prod-alicdn-community.kurobbs.com/headCode/RoleHeadTwentyone.png',
    });
    assert.equal(profileCalls, 1);
    assert.match(plugin.records.get('dsh-wuwa-assistant/kuro-cn') ?? '', /headCode/);
    assert.doesNotMatch(JSON.stringify(signedIn), /account-secret|data-secret|"123456"/);
    const resumed = await plugin.call('refresh');
    assert.deepEqual('account' in resumed ? resumed.account : undefined, signedIn.account);
    assert.equal(profileCalls, 1);
  } finally {
    plugin.dispose();
  }
});

await test('drops a display name that did not come from sign-in', async t => {
  const payload = Buffer.from(JSON.stringify({ userId: '808642915' })).toString('base64url');
  const token = `header.${payload}.signature`;
  const selected = `${role.serverId}/${role.roleId}`;
  const avatar = 'https://prod-alicdn-community.kurobbs.com/headCode/RoleHeadTwentyone.png';
  const records = new Map([
    [
      'dsh-wuwa-assistant/kuro-cn',
      JSON.stringify({
        kind: 'grant',
        payload: {
          token,
          deviceId: 'device',
          dataToken: 'data-access',
          account: { id: '808642915', displayName: '2ab5ghi7', avatarUrl: avatar },
          accountComplete: true,
          roles: [{ ...role, id: selected }],
          selected,
        },
      }),
    ],
  ]);
  t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0], options?: RequestInit) => {
    assert.ok(url instanceof URL && options?.body instanceof URLSearchParams);
    assert.equal(url.pathname, '/gamer/widget/game3/refresh');
    return reply(daily(options.body, 52));
  });

  const plugin = mount(records);
  try {
    const view = await plugin.call('refresh');
    assert.ok('connected' in view && view.connected);
    assert.deepEqual(view.account, { id: '808642915', avatarUrl: avatar });
    assert.doesNotMatch(plugin.records.get('dsh-wuwa-assistant/kuro-cn') ?? '', /2ab5ghi7/);
    assert.doesNotMatch(JSON.stringify(view), /signature|data-access/);
  } finally {
    plugin.dispose();
  }
});
