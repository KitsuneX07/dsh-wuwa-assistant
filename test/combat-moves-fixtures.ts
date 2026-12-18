import { readFileSync } from 'node:fs';
import type { Character } from '../src/shared/protocol.ts';
import type { SavedRow } from '../src/host/snapshot.ts';
import type { NanokaLookup } from '../src/host/combat/nanoka-read.ts';
import { roleKeyFor } from '../src/host/combat/service.ts';
import type { CombatRole } from '../src/host/combat/service.ts';
import { toolText } from '../src/host/tools/common.ts';

export const text = toolText('zh');

export const LEVELS = 20;

/** Ten-thousandth curve with the usual growth, so a level can be told from another. */
const curve = (base: number, step = 0.0852) =>
  Array.from({ length: LEVELS }, (_, index) => Math.round(base * (1 + step * index)));

export const ROW = {
  first: curve(1644),
  compoundA: curve(1887),
  compoundB: curve(708),
  duplicate: curve(6438),
  ambiguous: curve(1488),
  absent: curve(5610),
  short: curve(3000),
  liberation: curve(1680),
  liberationEnd: curve(67200),
};

/** `param[0]`: one `a%+b%*N` string per level column. */
export function columnsOf(segments: { curve: number[]; count?: number }[]): string[][] {
  return [
    Array.from({ length: LEVELS }, (_, level) =>
      segments
        .map(segment => {
          const count = segment.count ?? 1;
          return `${(segment.curve[level] / 100).toFixed(2)}%${count > 1 ? `*${count}` : ''}`;
        })
        .join('+'),
    ),
  ];
}

export function entry(element: number, type: number, rate: number[]) {
  return { element, type, related_property: '攻击', rate_lv: rate };
}

export const DETAIL = {
  id: 9001,
  skill_trees: {
    '1': {
      skill: {
        name: '测试布景',
        desc: '<color=Title>落地</color>后接第{1}段。\n倍率提升{0}，持续{2}秒。',
        param: ['100%', 3],
        type: '常态攻击',
        damage: {
          '9001001001': entry(2, 0, ROW.first),
          '9001002001': entry(2, 0, ROW.compoundA),
          '9001002002': entry(2, 0, ROW.compoundB),
          '9001004011': entry(2, 0, ROW.duplicate),
          '9001004021': entry(2, 0, ROW.duplicate),
          '9001005011': entry(2, 0, ROW.ambiguous),
          '9001005012': entry(2, 1, ROW.ambiguous),
          '9001007011': entry(2, 0, [ROW.short[0]]),
          '9001008011': entry(
            2,
            0,
            ROW.duplicate.map(value => value * 2),
          ),
          '9001009011': entry(0, 0, ROW.first),
        },
        level: {
          '1': { name: '普攻第一段伤害', param: columnsOf([{ curve: ROW.first }]) },
          '2': {
            name: '普攻第二段伤害',
            param: columnsOf([{ curve: ROW.compoundA }, { curve: ROW.compoundB, count: 4 }]),
          },
          '3': { name: '普攻第四段伤害', param: columnsOf([{ curve: ROW.duplicate }]) },
          '4': { name: '空中攻击伤害', param: columnsOf([{ curve: ROW.ambiguous }]) },
          '5': { name: '无匹配伤害', param: columnsOf([{ curve: ROW.absent }]) },
          '6': { name: '冷却时间', param: columnsOf([{ curve: ROW.first }]) },
          '7': { name: '证据不足伤害', param: columnsOf([{ curve: ROW.short }]) },
          '8': { name: '混合伤害', param: [['1000']] },
        },
      },
    },
    '2': {
      skill: {
        name: '测试解放',
        type: '共鸣解放',
        damage: {
          '9003100010': entry(2, 2, ROW.liberation),
          '9003100020': entry(2, 2, ROW.liberation),
          '9003100030': entry(2, 2, ROW.liberationEnd),
        },
        level: {
          '1': {
            name: '技能伤害',
            param: columnsOf([{ curve: ROW.liberation, count: 10 }, { curve: ROW.liberationEnd }]),
          },
        },
      },
    },
    '3': { skill: { name: '测试固有', type: '固有技能', damage: { '9003001001': entry(2, 0, ROW.first) } } },
  },
};

export const REAL_FIXTURE = JSON.parse(
  readFileSync(new URL('./combat-moves-real-3.8-zh.json', import.meta.url), 'utf8'),
) as {
  Qingxiao: { id: number; name: string; version: string; lang: string; fetchedAt: string; data: unknown };
  Daniya: { id: number; name: string; version: string; lang: string; fetchedAt: string; data: unknown };
};

const erosionFixture = JSON.parse(readFileSync(new URL('./combat-erosion-3.8-zh.json', import.meta.url), 'utf8')) as {
  id: number;
  version: string;
  lang: string;
  data: unknown;
}[];

const lingyang = JSON.parse(
  readFileSync(new URL('./combat-lingyang-3.8-zh.json', import.meta.url), 'utf8'),
) as (typeof erosionFixture)[number];

export function realNanoka(): NanokaLookup {
  return {
    character(id) {
      if (id === 1104) return lingyang;
      if (id === 1413) return REAL_FIXTURE.Qingxiao;
      if (id === 1211) return REAL_FIXTURE.Daniya;
      return erosionFixture.find(item => item.id === id);
    },
    weapon() {
      return undefined;
    },
    sonata() {
      return undefined;
    },
  };
}

function character(): Character {
  return {
    id: 9001,
    name: '测试共鸣者',
    level: 90,
    breach: 0,
    starLevel: 5,
    element: { id: 2, name: '热熔' },
    weaponType: { id: 1, name: '迅刀' },
    chainUnlocked: 0,
    skillBreakList: [],
    skills: [
      { type: '常态攻击', name: '测试布景', level: 10 },
      { type: '共鸣解放', name: '测试解放', level: 10 },
    ],
    chains: [],
    attributes: [
      { name: '攻击', value: '2000' },
      { name: '暴击', value: '50%' },
      { name: '暴击伤害', value: '200%' },
      { name: '防御', value: '1000' },
      { name: '生命', value: '10000' },
    ],
    echoes: { cost: 0, items: [] },
    weapon: {
      id: 21000001,
      name: '测试刃',
      typeId: 1,
      starLevel: 5,
      level: 90,
      breach: 0,
      resonanceLevel: 1,
      mainStats: [{ name: '攻击', value: '400' }],
    },
  };
}

function rows(): SavedRow[] {
  return [{ id: 9001, name: '测试共鸣者', character: character(), updatedAt: 1 }];
}

export const role: CombatRole = { roleKey: roleKeyFor(['combat', 'moves']), roleName: '测试', rows: rows() };
