import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { listView } from '../src/client/character-list-state.ts';
import { writeRoster } from '../src/client/character-cache.ts';
import { createCharacters } from '../src/client/characters.ts';
import type { ConnectionState, ConnectionStore } from '../src/client/connection.ts';
import { apply } from '../src/host/index.ts';
import type { ConnectionRoute, HostContext } from '../src/host/index.ts';
import { CHARACTERS_PATH } from '../src/shared/protocol.ts';
import type { CharactersRequest, CharactersResponse, CharactersView, Character } from '../src/shared/protocol.ts';

const role = {
  serverId: 'server',
  roleId: '123456789',
  roleName: '神尾观铃',
  id: 'server/123456789',
};
const secondRole = {
  serverId: 'other',
  roleId: '987654321',
  roleName: '另一角色',
  id: 'other/987654321',
};
const selected = role.id;
const characterUrl = `http://localhost${CHARACTERS_PATH}`;

const roster = [
  {
    roleId: 1210,
    roleName: '爱弥斯',
    level: 90,
    breach: 6,
    starLevel: 5,
    attributeId: 3,
    attributeName: '热熔',
    weaponTypeId: 1,
    weaponTypeName: '长刃',
    chainUnlockNum: 3,
    totalSkillLevel: 50,
    roleIconUrl: 'https://web-static.kurobbs.com/adminConfig/27/role_icon/aemeath.png',
    rolePicUrl: 'https://web-static.kurobbs.com/adminConfig/27/role_pic/aemeath.png',
  },
  {
    roleId: 1102,
    roleName: '散华',
    level: 90,
    starLevel: 4,
    attributeId: 1,
    attributeName: '冷凝',
    weaponTypeId: 2,
    weaponTypeName: '迅刀',
    chainUnlockNum: 6,
    totalSkillLevel: 58,
    roleIconUrl: 'https://web-static.kurobbs.com/adminConfig/27/role_icon/sanhua.png',
    rolePicUrl: 'https://web-static.kurobbs.com/adminConfig/27/role_pic/sanhua.png',
  },
];

const weapon = {
  level: 90,
  breach: 6,
  resonLevel: 1,
  mainPropList: [
    {
      attributeName: '攻击',
      attributeValue: '587',
      iconUrl: 'https://web-static.kurobbs.com/adminConfig/131/weapon_attribute_icon/attack.png',
    },
    {
      attributeName: '暴击',
      attributeValue: '24.3%',
      iconUrl: 'https://web-static.kurobbs.com/adminConfig/131/weapon_attribute_icon/crit.png',
    },
  ],
  weapon: {
    weaponId: 21010015,
    weaponName: '永远的启明星',
    weaponType: 1,
    weaponStarLevel: 5,
    weaponIcon: 'https://web-static.kurobbs.com/adminConfig/29/weapon_icon/star.png',
    weaponEffectName: '永恒',
    effectDescription: '攻击提升。',
  },
};

const skills = [
  {
    skill: { id: 1, type: '常态攻击', name: '星火', iconUrl: 'https://web-static.kurobbs.com/skill/normal.png' },
    level: 10,
  },
  {
    skill: { id: 2, type: '共鸣技能', name: '启明', iconUrl: 'https://web-static.kurobbs.com/skill/skill.png' },
    level: 10,
  },
  {
    skill: { id: 3, type: '共鸣回路', name: '回路', iconUrl: 'https://web-static.kurobbs.com/skill/circuit.png' },
    level: 10,
  },
  {
    skill: { id: 4, type: '共鸣解放', name: '解放', iconUrl: 'https://web-static.kurobbs.com/skill/liberation.png' },
    level: 10,
  },
  {
    skill: { id: 5, type: '变奏技能', name: '变奏', iconUrl: 'https://web-static.kurobbs.com/skill/variation.png' },
    level: 10,
  },
  {
    skill: { id: 6, type: '延奏技能', name: '延奏', iconUrl: 'https://web-static.kurobbs.com/skill/outro.png' },
    level: 1,
  },
  {
    skill: { id: 7, type: '谐度破坏', name: '谐度破坏·长刃', iconUrl: 'https://web-static.kurobbs.com/skill/tune.png' },
    level: 1,
  },
];

const chains = Array.from({ length: 6 }, (_, index) => ({
  order: index + 1,
  name: `共鸣链 ${index + 1}`,
  description: `第 ${index + 1} 链`,
  iconUrl: `https://web-static.kurobbs.com/chain/${index + 1}.png`,
  unlocked: index < 3,
}));

const echo = {
  cost: 4,
  quality: 5,
  level: 25,
  fetterDetail: {
    groupId: 8,
    name: '轻云出月',
    iconUrl: 'https://web-static.kurobbs.com/sonata/light.png',
    num: 5,
  },
  phantomProp: {
    phantomPropId: 6000052,
    phantomId: 6000052,
    name: '无常凶鹭',
    quality: 5,
    cost: 4,
    iconUrl: 'https://web-static.kurobbs.com/phantom/heron.png',
    skillDescription: '声骸技能描述。',
  },
  mainProps: [
    {
      attributeName: '暴击伤害',
      attributeValue: '44.0%',
      iconUrl: 'https://web-static.kurobbs.com/echo/crit-damage.png',
      valid: true,
    },
    {
      attributeName: '攻击',
      attributeValue: '150',
      iconUrl: 'https://web-static.kurobbs.com/echo/attack.png',
      valid: false,
    },
  ],
  subProps: [
    {
      attributeName: '暴击伤害',
      attributeValue: '15.0%',
      iconUrl: 'https://web-static.kurobbs.com/echo/crit-damage.png',
      key: '9-1',
      valid: true,
    },
    { attributeName: '共鸣解放伤害加成', attributeValue: '10.9%', key: '19-1', valid: true },
    { attributeName: '暴击', attributeValue: '9.3%', key: '8-1', valid: true },
    { attributeName: '防御', attributeValue: '60', key: '10010-1', valid: false },
    { attributeName: '攻击', attributeValue: '40', key: '10007-1', valid: false },
  ],
};

function detail(id: number, overrides: Record<string, unknown> = {}) {
  const source = roster.find(item => item.roleId === id);
  assert.ok(source);
  return {
    level: source.level,
    role: {
      roleId: source.roleId,
      roleName: source.roleName,
      level: source.level,
      breach: source.breach ?? 0,
      starLevel: source.starLevel,
      attributeId: source.attributeId,
      attributeName: source.attributeName,
      weaponTypeId: source.weaponTypeId,
      weaponTypeName: source.weaponTypeName,
      chainUnlockNum: source.chainUnlockNum,
      roleIconUrl: source.roleIconUrl,
      rolePicUrl: source.rolePicUrl,
    },
    roleAttributeList: [
      {
        attributeId: 2,
        attributeName: '生命',
        attributeValue: '16941',
        iconUrl: 'https://web-static.kurobbs.com/attribute/hp.png',
        sort: 1000,
      },
      {
        attributeId: 7,
        attributeName: '攻击',
        attributeValue: '2169',
        iconUrl: 'https://web-static.kurobbs.com/attribute/attack.png',
        sort: 2000,
      },
    ],
    weaponData: id === 1210 ? weapon : undefined,
    skillList: id === 1210 ? skills : [],
    chainList: chains,
    phantomData:
      id === 1210
        ? { cost: 12, equipPhantomList: [echo, null, null, null, null] }
        : { cost: 0, equipPhantomList: [null, null, null, null, null] },
    equipPhantomAddPropList: [
      {
        attributeName: '生命',
        attributeValue: '5916',
        iconUrl: 'https://web-static.kurobbs.com/echo-attribute/hp.png',
      },
    ],
    equipPhantomAttributeList: [
      {
        attributeName: '共鸣解放伤害加成',
        attributeValue: '10.9%',
        iconUrl: 'https://web-static.kurobbs.com/echo-attribute/liberation.png',
        key: '19-1',
        valid: true,
      },
      {
        attributeName: '暴击',
        attributeValue: '9.3%',
        iconUrl: 'https://web-static.kurobbs.com/echo-attribute/crit.png',
        key: '8-1',
        valid: true,
      },
    ],
    ...overrides,
  };
}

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
  return {
    records,
    dispose() {
      for (const dispose of disposers.reverse()) void dispose();
    },
    async call(input: CharactersRequest): Promise<CharactersResponse> {
      const route = routes.get(CHARACTERS_PATH);
      assert.ok(route);
      const response = await route.fetch(
        new Request(characterUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(input),
        }),
      );
      return (await response.json()) as CharactersResponse;
    },
  };
}

function reply(data: unknown, code = 200) {
  return Response.json({ code, success: code === 200, data: typeof data === 'string' ? data : JSON.stringify(data) });
}

function failure(code: number, msg = '失败') {
  return Response.json({ code, success: false, msg, data: null });
}

function connected(response: CharactersResponse) {
  assert.ok('connected' in response && response.connected);
  return response;
}

function character(response: CharactersResponse, id: number): Character {
  const view = connected(response);
  const found = view.characters.find(item => item.id === id);
  assert.ok(found);
  return found;
}

await test('reads every owned character with attributes, weapon, skills, chains, and echoes', async t => {
  let roleListCalls = 0;
  let detailCalls = 0;
  t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0], options?: RequestInit) => {
    assert.ok(url instanceof URL);
    if (url.origin === 'https://event.kurobbs.com') return new Response('203.0.113.7');
    assert.equal(url.origin, 'https://api.kurobbs.com');
    assert.equal(options?.method, 'POST');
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
      'ww-plugin/kuro-cn',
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
    assert.equal(view.roles.length, 1);
    assert.equal(view.selected, selected);
    assert.equal(view.characters.length, 2);
    assert.deepEqual(view.failures, []);
    assert.ok(view.fetchedAt);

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
    assert.deepEqual(
      aemeath.echoes.stats.map(item => [item.name, item.value]),
      [['生命', '5916']],
    );
    const heron = aemeath.echoes.items[0];
    assert.ok(heron);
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
      'ww-plugin/kuro-cn',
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
    assert.match(plugin.records.get('ww-plugin/kuro-cn') ?? '', /data-access-2/);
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
  const key = 'ww-plugin/kuro-cn';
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
    const shown = listView({ view: blocked, busy: false });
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
    assert.equal(listView({ view: refreshed, busy: false }).status, undefined);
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
      'ww-plugin/kuro-cn',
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
      'ww-plugin/kuro-cn',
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
  t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0]) => {
    assert.ok(url instanceof URL);
    if (url.pathname === '/aki/roleBox/akiBox/roleData') return reply({ roleList: roster, showToGuest: true });
    assert.equal(url.pathname, '/aki/roleBox/akiBox/getRoleDetail');
    const id = Number(url.searchParams.get('id'));
    requested.push(id);
    return reply(detail(id));
  });
  const records = new Map([
    [
      'ww-plugin/kuro-cn',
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
        'ww-plugin/kuro-cn',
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
