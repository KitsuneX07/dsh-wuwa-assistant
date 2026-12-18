import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';
import { apply } from '../src/host/index.ts';
import { characterTool } from '../src/host/tools/characters.ts';
import { toolText } from '../src/host/tools/common.ts';
import type { ConnectionRoute, HostContext } from '../src/host/index.ts';
import { CHARACTERS_PATH } from '../src/shared/protocol.ts';
import type { CharactersRequest, CharactersResponse, Character } from '../src/shared/protocol.ts';

const home = mkdtempSync(join(tmpdir(), 'wuwa-characters-'));

const originalHome = process.env.DSH_HOME;

process.env.DSH_HOME = home;

after(() => {
  if (originalHome === undefined) delete process.env.DSH_HOME;
  else process.env.DSH_HOME = originalHome;
  rmSync(home, { recursive: true, force: true });
});

export const role = {
  serverId: 'server',
  roleId: '123456789',
  roleName: '神尾观铃',
  id: 'server/123456789',
};

export const secondRole = {
  serverId: 'other',
  roleId: '987654321',
  roleName: '另一角色',
  id: 'other/987654321',
};

export const selected = role.id;

const characterUrl = `http://localhost${CHARACTERS_PATH}`;

export const roster = [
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

export function detail(id: number, overrides: Record<string, unknown> = {}) {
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

export function mount(records = new Map<string, string>()) {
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
    query: characterTool(ctx.credentials, toolText('zh')).execute,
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

export function reply(data: unknown, code = 200) {
  return Response.json({ code, success: code === 200, data: typeof data === 'string' ? data : JSON.stringify(data) });
}

export function connected(response: CharactersResponse) {
  assert.ok('connected' in response && response.connected);
  return response;
}

export function character(response: CharactersResponse, id: number): Character {
  const view = connected(response);
  const found = view.characters.find(item => item.id === id);
  assert.ok(found);
  return found;
}
