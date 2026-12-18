import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { listView } from '../src/client/character-list-state.ts';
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

function failure(code: number, msg = '失败') {
  return Response.json({ code, success: false, msg, data: null });
}

await test('reads every owned character with attributes, weapon, skills, chains, and echoes', async t => {
  let roleListCalls = 0;
  let detailCalls = 0;
  const cultivation: URLSearchParams[] = [];
  t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0], options?: RequestInit) => {
    assert.ok(url instanceof URL);
    if (url.origin === 'https://event.kurobbs.com') return new Response('203.0.113.7');
    assert.equal(url.origin, 'https://api.kurobbs.com');
    assert.equal(options?.method, 'POST');
    if (url.pathname === '/aki/calculator/roleCultivateStatus') {
      const headers = new Headers(options.headers);
      if (headers.get('token') !== 'account-secret' || headers.get('b-at') !== 'data-access') return reply([]);
      cultivation.push(new URLSearchParams(String(options.body)));
      return reply([
        { roleId: 1102, skillBreakList: [] },
        { roleId: 1210, skillBreakList: ['2-1', '3-3'] },
      ]);
    }
    assert.equal(options?.body, undefined);
    const headers = new Headers(options?.headers);
    assert.equal(headers.get('token'), null);
    assert.equal(headers.get('did'), 'device');
    assert.equal(headers.get('b-at'), 'data-access');
    assert.match(headers.get('devCode') ?? '', /^203\.0\.113\.7, /);
    switch (url.pathname) {
      case '/aki/roleBox/akiBox/roleData':
        roleListCalls++;
        assert.equal(url.searchParams.get('gameId'), '3');
        assert.equal(url.searchParams.get('serverId'), role.serverId);
        assert.equal(url.searchParams.get('roleId'), role.roleId);
        return reply({ roleList: roster, showToGuest: true });
      case '/aki/roleBox/akiBox/getRoleDetail': {
        detailCalls++;
        assert.equal(url.searchParams.get('gameId'), '3');
        assert.equal(url.searchParams.get('serverId'), role.serverId);
        assert.equal(url.searchParams.get('roleId'), role.roleId);
        assert.equal(url.searchParams.get('channelId'), '19');
        assert.equal(url.searchParams.get('countryCode'), '1');
        const id = Number(url.searchParams.get('id'));
        return reply(detail(id));
      }
      default:
        throw new Error(`unexpected ${url.pathname}`);
    }
  });

  const records = new Map([
    [
      'dsh-wuwa-assistant/kuro-cn',
      JSON.stringify({
        kind: 'grant',
        payload: {
          token: 'account-secret',
          deviceId: 'device',
          dataToken: 'data-access',
          roles: [role],
          selected,
        },
      }),
    ],
  ]);
  const plugin = mount(records);
  try {
    const listing = connected(await plugin.call({ action: 'list' }));
    assert.deepEqual(plugin.records, records);
    assert.equal(roleListCalls, 1);
    assert.equal(detailCalls, 0);
    assert.equal(cultivation.length, 0);
    assert.deepEqual(
      listing.order,
      roster.map(entry => entry.roleId),
    );
    assert.deepEqual(listing.characters, []);
    assert.deepEqual(
      listing.failures.map(failure => [failure.id, failure.error.code]),
      [
        [1210, 'not-loaded'],
        [1102, 'not-loaded'],
      ],
    );

    const response = await plugin.call({ action: 'update' });
    assert.equal(detailCalls, 2);
    const view = connected(response);
    assert.deepEqual(
      cultivation.map(form => Object.fromEntries(form)),
      [{ serverId: role.serverId, roleId: role.roleId, ids: '1210,1102' }],
    );
    assert.deepEqual(
      view.characters.map(item => item.skillBreakList),
      [['2-1', '3-3'], []],
    );
    assert.equal(view.roles.length, 1);
    assert.equal(view.selected, selected);
    assert.equal(view.characters.length, 2);
    assert.deepEqual(view.failures, []);
    assert.ok(view.fetchedAt);
    const exec = { signal: new AbortController().signal };
    const saved = await plugin.query({ operation: 'detail', characters: ['爱弥斯', 1102] }, exec);
    const skillsOnly = await plugin.query({ operation: 'detail', characters: [1210], include: ['skills'] }, exec);
    const skillRow = skillsOnly.characters[0];
    assert.ok('skillBreakList' in skillRow);
    assert.deepEqual(skillRow.skillBreakList, ['2-1', '3-3']);
    assert.equal(saved.characters[0].updatedAt, new Date(view.fetchedAt).toISOString());
    assert.deepEqual(
      saved.characters.map(row => row.name),
      ['爱弥斯', '散华'],
    );
    assert.doesNotMatch(JSON.stringify(saved), /account-secret|data-access|https:|123456789/);
    assert.equal(detailCalls, 2);
    assert.equal(roleListCalls, 2);

    const aemeath = character(response, 1210);
    assert.equal(aemeath.name, '爱弥斯');
    assert.equal(aemeath.level, 90);
    assert.equal(aemeath.breach, 6);
    assert.equal(aemeath.starLevel, 5);
    assert.deepEqual(aemeath.element, { id: 3, name: '热熔' });
    assert.deepEqual(aemeath.weaponType, { id: 1, name: '长刃' });
    assert.equal(aemeath.chainUnlocked, 3);
    assert.equal(aemeath.totalSkillLevel, 50);
    assert.equal(aemeath.iconUrl, 'https://web-static.kurobbs.com/adminConfig/27/role_icon/aemeath.png');
    assert.equal(aemeath.portraitUrl, 'https://web-static.kurobbs.com/adminConfig/27/role_pic/aemeath.png');
    assert.equal(aemeath.attributes.length, 2);
    assert.deepEqual(
      aemeath.attributes.map(item => [item.name, item.value]),
      [
        ['生命', '16941'],
        ['攻击', '2169'],
      ],
    );
    assert.ok(aemeath.weapon);
    assert.equal(aemeath.weapon.name, '永远的启明星');
    assert.equal(aemeath.weapon.level, 90);
    assert.equal(aemeath.weapon.resonanceLevel, 1);
    assert.equal(aemeath.weapon.effectName, '永恒');
    assert.deepEqual(
      aemeath.weapon.mainStats.map(item => [item.name, item.value]),
      [
        ['攻击', '587'],
        ['暴击', '24.3%'],
      ],
    );
    assert.deepEqual(
      aemeath.skills.map(item => [item.type, item.level]),
      [
        ['常态攻击', 10],
        ['共鸣技能', 10],
        ['共鸣回路', 10],
        ['共鸣解放', 10],
        ['变奏技能', 10],
        ['延奏技能', 1],
        ['谐度破坏', 1],
      ],
    );
    assert.equal(aemeath.chains.length, 6);
    assert.deepEqual(
      aemeath.chains.map(item => item.unlocked),
      [true, true, true, false, false, false],
    );
    assert.equal(aemeath.echoes.cost, 12);
    assert.equal(aemeath.echoes.items.length, 1);
    const heron = aemeath.echoes.items[0];
    assert.ok(heron);
    assert.equal(heron.slot, 0);
    assert.equal(heron.name, '无常凶鹭');
    assert.equal(heron.level, 25);
    assert.equal(heron.quality, 5);
    assert.equal(heron.sonata?.name, '轻云出月');
    assert.equal(heron.sonata?.pieces, 5);
    assert.deepEqual(
      heron.mainStats.map(item => [item.name, item.value]),
      [['暴击伤害', '44.0%']],
    );
    assert.deepEqual(
      heron.subStats.map(item => [item.name, item.value]),
      [
        ['攻击', '150'],
        ['暴击伤害', '15.0%'],
        ['共鸣解放伤害加成', '10.9%'],
        ['暴击', '9.3%'],
        ['防御', '60'],
        ['攻击', '40'],
      ],
    );
    assert.equal(heron.subStats[2]?.iconUrl, 'https://web-static.kurobbs.com/echo-attribute/liberation.png');
    assert.doesNotMatch(JSON.stringify(response), /account-secret|data-access/);

    const sanhua = character(response, 1102);
    assert.equal(sanhua.weapon, undefined);
    assert.equal(sanhua.echoes.cost, 0);
    assert.deepEqual(sanhua.echoes.items, []);
  } finally {
    plugin.dispose();
  }
});

await test('rotates an expired data token and reports per-character failures', async t => {
  let tokenCalls = 0;
  let sanhuaCalls = 0;
  t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0], options?: RequestInit) => {
    assert.ok(url instanceof URL);
    const headers = new Headers(options?.headers);
    switch (url.pathname) {
      case '/aki/roleBox/akiBox/roleData':
        assert.equal(options?.body, undefined);
        return reply({ roleList: roster, showToGuest: true });
      case '/aki/roleBox/requestToken':
        tokenCalls++;
        assert.ok(options?.body instanceof URLSearchParams);
        assert.equal(options.body.get('roleId'), role.roleId);
        assert.equal(options.body.get('serverId'), role.serverId);
        return reply({ accessToken: 'data-access-2', tokenRequire: false });
      case '/aki/roleBox/akiBox/getRoleDetail': {
        const id = Number(url.searchParams.get('id'));
        if (id === 1210) {
          if (headers.get('b-at') === 'data-access') return failure(10903, '数据令牌已失效');
          return reply(detail(id));
        }
        sanhuaCalls++;
        return failure(500, '服务器错误');
      }
      default:
        throw new Error(`unexpected ${url.pathname}`);
    }
  });

  const records = new Map([
    [
      'dsh-wuwa-assistant/kuro-cn',
      JSON.stringify({
        kind: 'grant',
        payload: {
          token: 'account-secret',
          deviceId: 'device',
          dataToken: 'data-access',
          roles: [role],
          selected,
        },
      }),
    ],
  ]);
  const plugin = mount(records);
  try {
    const response = await plugin.call({ action: 'update' });
    const view = connected(response);
    assert.equal(tokenCalls, 1);
    assert.equal(view.characters.length, 1);
    assert.equal(view.characters[0]?.id, 1210);
    assert.deepEqual(view.failures, [
      {
        id: 1102,
        name: '散华',
        level: 90,
        portraitUrl: roster[1].rolePicUrl,
        error: { code: 'upstream', upstreamCode: 500 },
      },
    ]);
    assert.equal(sanhuaCalls, 4);
    assert.match(plugin.records.get('dsh-wuwa-assistant/kuro-cn') ?? '', /data-access-2/);
    assert.doesNotMatch(JSON.stringify(response), /account-secret|data-access/);
  } finally {
    plugin.dispose();
  }
});

await test('stops scheduling blocked character details and keeps roster data until refresh', async t => {
  const entries = [
    ...roster,
    ...Array.from({ length: 4 }, (_, index) => ({
      ...roster[1],
      roleId: 2000 + index,
      roleName: `共鸣者 ${index + 1}`,
    })),
  ];
  const requested: number[] = [];
  let verificationRequired = true;
  t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0]) => {
    assert.ok(url instanceof URL);
    if (url.pathname === '/aki/roleBox/akiBox/roleData') return reply({ roleList: entries });
    assert.equal(url.pathname, '/aki/roleBox/akiBox/getRoleDetail');
    const id = Number(url.searchParams.get('id'));
    requested.push(id);
    if (verificationRequired && id !== 1210) return failure(270);
    if (verificationRequired) await setImmediate();
    const entry = entries.find(item => item.roleId === id);
    assert.ok(entry);
    return reply(detail(1210, { role: entry }));
  });
  const key = 'dsh-wuwa-assistant/kuro-cn';
  const grant = JSON.stringify({
    kind: 'grant',
    payload: { token: 'account-secret', deviceId: 'device', dataToken: 'data-access', roles: [role], selected },
  });
  const plugin = mount(new Map([[key, grant]]));
  try {
    const listed = connected(await plugin.call({ action: 'list' }));
    assert.deepEqual(requested, []);
    assert.equal(listed.failures.length, entries.length);
    assert.deepEqual(
      listed.order,
      entries.map(entry => entry.roleId),
    );

    const blocked = connected(await plugin.call({ action: 'update' }));
    assert.deepEqual(
      requested,
      entries.slice(0, 4).map(entry => entry.roleId),
    );
    assert.deepEqual(
      blocked.characters.map(character => character.id),
      [1210],
    );
    assert.deepEqual(
      blocked.failures,
      entries.slice(1).map(entry => ({
        id: entry.roleId,
        name: entry.roleName,
        level: entry.level,
        portraitUrl: entry.rolePicUrl,
        error: { code: 'upstream-verification', upstreamCode: 270 },
      })),
    );
    assert.equal(plugin.records.get(key), grant);
    const shown = listView({ view: blocked, busy: false, bindingEpoch: 0 });
    assert.equal(shown.status, 'charactersVerification');
    assert.equal(shown.upstreamCode, 270);
    assert.equal(shown.hint, undefined);

    verificationRequired = false;
    const refreshed = connected(await plugin.call({ action: 'update' }));
    assert.deepEqual(refreshed.failures, []);
    assert.deepEqual(
      refreshed.characters.map(character => character.id),
      entries.map(entry => entry.roleId),
    );
    assert.equal(listView({ view: refreshed, busy: false, bindingEpoch: 0 }).status, undefined);
  } finally {
    plugin.dispose();
  }
});

await test('returns the bound roles without data when no role is selected', async t => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('unexpected upstream call');
  });
  const records = new Map([
    [
      'dsh-wuwa-assistant/kuro-cn',
      JSON.stringify({
        kind: 'grant',
        payload: { token: 'account-secret', deviceId: 'device', roles: [role, secondRole] },
      }),
    ],
  ]);
  const plugin = mount(records);
  try {
    const response = await plugin.call({ action: 'list' });
    assert.deepEqual(response, {
      connected: true,
      roles: [
        { id: role.id, serverId: role.serverId, roleId: role.roleId, roleName: role.roleName },
        { id: secondRole.id, serverId: secondRole.serverId, roleId: secondRole.roleId, roleName: secondRole.roleName },
      ],
      order: [],
      characters: [],
      failures: [],
    });
  } finally {
    plugin.dispose();
  }
});

await test('drops the grant when KuroBBS rejects the account token', async t => {
  t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0], options?: RequestInit) => {
    assert.ok(url instanceof URL && options?.body === undefined);
    assert.equal(url.pathname, '/aki/roleBox/akiBox/roleData');
    assert.equal(new Headers(options?.headers).get('b-at'), 'data-access');
    return failure(220, '登录已过期，请重新登录');
  });
  const records = new Map([
    [
      'dsh-wuwa-assistant/kuro-cn',
      JSON.stringify({
        kind: 'grant',
        payload: {
          token: 'account-secret',
          deviceId: 'device',
          dataToken: 'data-access',
          roles: [role],
          selected,
        },
      }),
    ],
  ]);
  const plugin = mount(records);
  try {
    assert.deepEqual(await plugin.call({ action: 'list' }), {
      connected: false,
      error: { code: 'login-expired', upstreamCode: 220, upstreamPath: '/aki/roleBox/akiBox/roleData' },
    });
    assert.equal(plugin.records.size, 0);
  } finally {
    plugin.dispose();
  }
});

await test('fetches details only for the row the user updates', async t => {
  const requested: number[] = [];
  const batches: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0], options?: RequestInit) => {
    assert.ok(url instanceof URL);
    if (url.pathname === '/aki/calculator/roleCultivateStatus') {
      batches.push(new URLSearchParams(String(options?.body)).get('ids') ?? '');
      return new Response(null, { status: 503 });
    }
    if (url.pathname === '/aki/roleBox/akiBox/roleData') return reply({ roleList: roster, showToGuest: true });
    assert.equal(url.pathname, '/aki/roleBox/akiBox/getRoleDetail');
    const id = Number(url.searchParams.get('id'));
    requested.push(id);
    return reply(detail(id));
  });
  const records = new Map([
    [
      'dsh-wuwa-assistant/kuro-cn',
      JSON.stringify({
        kind: 'grant',
        payload: {
          token: 'account-secret',
          deviceId: 'device',
          dataToken: 'data-access',
          roles: [role],
          selected,
        },
      }),
    ],
  ]);
  const plugin = mount(records);
  try {
    const listed = connected(await plugin.call({ action: 'list' }));
    assert.deepEqual(requested, []);
    assert.deepEqual(
      listed.failures.map(failure => failure.error.code),
      ['not-loaded', 'not-loaded'],
    );

    const updated = connected(await plugin.call({ action: 'update', ids: [1102] }));
    assert.deepEqual(requested, [1102]);
    assert.deepEqual(batches, ['1102']);
    assert.equal(updated.characters[0].skillBreakList, undefined);
    assert.deepEqual(
      updated.characters.map(item => item.id),
      [1102],
    );
    assert.deepEqual(updated.failures, []);
    assert.deepEqual(
      updated.order,
      roster.map(entry => entry.roleId),
    );
  } finally {
    plugin.dispose();
  }
});
