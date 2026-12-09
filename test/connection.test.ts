import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apply } from '../src/host/index.ts';
import type { ConnectionRoute, HostContext } from '../src/host/index.ts';
import { API_PATH } from '../src/shared/protocol.ts';
import type { ConnectionRequest, ConnectionResponse, DailyNote, IssueCode } from '../src/shared/protocol.ts';

const proof = { lot_number: 'lot', captcha_output: 'solved', pass_token: 'proof', gen_time: '1' };
const phone = '13800000000';
const connectionUrl = `http://localhost${API_PATH}`;
const role = { gameId: 3, serverId: 'server', roleId: '123456789', roleName: '漂泊者' };
const other = { gameId: 3, serverId: 'other', roleId: '123456789', roleName: '另一角色' };

function mount(records = new Map<string, string>()) {
  const disposers: (() => void | Promise<void>)[] = [];
  let route: ConnectionRoute | undefined;
  const ctx: HostContext = {
    effect(setup) {
      disposers.push(setup());
    },
    connection: {
      fetch: {
        register(entry) {
          route = entry;
          return () => {
            route = undefined;
          };
        },
      },
    },
    credentials: {
      async readRecord(key) {
        return JSON.parse(records.get(key) ?? 'null') ?? undefined;
      },
      async modifyRecord(key, edit) {
        records.set(key, JSON.stringify(edit()));
      },
      async deleteRecord(key) {
        records.delete(key);
      },
    },
  };
  apply(ctx);
  return {
    records,
    dispose() {
      for (const dispose of disposers.reverse()) void dispose();
    },
    async call(action: ConnectionRequest['action'], args?: Record<string, unknown>): Promise<ConnectionResponse> {
      assert.ok(route);
      const response = await route.fetch(
        new Request(connectionUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action, ...args }),
        }),
      );
      return response.json();
    },
  };
}

function reply(data: unknown, code = 0) {
  return Response.json({ code, success: code === 0, data });
}

function daily(body: URLSearchParams, current: number) {
  return {
    roleId: body.get('roleId'),
    serverId: body.get('serverId'),
    energyData: { cur: current, total: 240 },
    livenessData: { cur: 60, total: 100 },
    battlePassData: [{ name: '电台', cur: 200, total: 1000 }],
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
        device = headers.get('devCode');
        assert.equal(body.get('mobile'), phone);
        const payload = body.get('geeTestData');
        assert.ok(payload);
        assert.equal(JSON.parse(payload).captcha_output, proof.captcha_output);
        return Response.json({ success: true });
      }
      case '/user/sdkLogin':
        assert.equal(body.get('devCode'), device);
        return body.get('code') === '123456' ? reply({ token: 'account-secret' }) : reply(null, 130);
      case '/gamer/role/list':
        assert.equal(headers.get('token'), 'account-secret');
        return reply([role, other, { gameId: 2 }]);
      case '/aki/roleBox/requestToken':
        assert.equal(headers.get('token'), 'account-secret');
        assert.equal(headers.get('did'), device);
        accessCalls++;
        return reply({ accessToken: `data-secret-${accessCalls}` });
      case '/gamer/widget/game3/refresh':
        assert.equal(headers.get('token'), 'account-secret');
        assert.equal(headers.get('did'), device);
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
    const signedIn = await plugin.call('sign-in', { ticket, code: '123456' });
    assert.ok('connected' in signedIn && signedIn.connected);
    assert.equal(signedIn.roles.length, 2);
    assert.equal(signedIn.selected, undefined);
    assert.equal(errorCode(await plugin.call('select-role', { role: 'unlinked-server/123456789' })), 'unknown-role');
    const selectedRole = signedIn.roles.find(item => item.serverId === other.serverId);
    assert.ok(selectedRole);
    const selection = selectedRole.id;
    const first = await plugin.call('select-role', { role: selection });
    assert.ok('connected' in first && first.connected && first.daily);
    assert.equal(first.selected, selection);
    assert.equal(first.daily.energy.current, 47);
    assert.equal(first.daily.battlePass[0].current, 200);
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
      error: { code: 'login-expired', upstreamCode: 220 },
    });
    assert.equal(records.size, 0);
    assert.deepEqual(await plugin.call('refresh'), { connected: false });
    assert.deepEqual(unexpected, []);
  } finally {
    plugin.dispose();
  }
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
