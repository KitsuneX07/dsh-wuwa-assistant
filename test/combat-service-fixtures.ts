import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NanokaLookup } from '../src/host/combat/nanoka-read.ts';
import { createCombatService, roleKeyFor } from '../src/host/combat/service.ts';
import type { CombatRole } from '../src/host/combat/service.ts';
import { toolText } from '../src/host/tools/common.ts';
import type { Character } from '../src/shared/protocol.ts';
import type { PlanHit } from '../src/shared/combat/contracts.ts';

export const text = toolText('zh');

export function character(attack = '2000'): Character {
  return {
    id: 1205,
    name: '长离',
    level: 90,
    breach: 0,
    starLevel: 5,
    element: { id: 2, name: '热熔' },
    weaponType: { id: 1, name: '迅刀' },
    chainUnlocked: 0,
    skillBreakList: [],
    skills: [{ type: '共鸣技能', name: '斩', level: 1 }],
    chains: [],
    attributes: [
      { name: '攻击', value: attack },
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

export const team = [1205, 1102, 1301];

export function teamRows(first: Character, updatedAt: number) {
  return team.map((id, i) => {
    const name = ['长离', '散华', '卡卡罗'][i];
    return { id, name, character: i === 0 ? first : { ...character(), id, name }, updatedAt };
  });
}

export function hit(percent: number): PlanHit {
  return {
    id: 'cycle-skill',
    ownerId: 1205,
    skill: { type: '共鸣技能', name: '斩' },
    formula: 'direct',
    element: 2,
    damageType: 4,
    baseStat: 'atk',
    multiplier: { kind: 'manual', percent },
    hits: 1,
    canCrit: true,
    source: { kind: 'manual', note: 'test' },
  };
}

export function harness(options?: { rate?: number[] }) {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-combat-'));
  const lookup: NanokaLookup = {
    character(id) {
      if (id !== 1205) return undefined;
      return {
        version: '3.8',
        lang: 'zh',
        data: {
          id: 1205,
          stats: { '0': { '90': { life: 10000, atk: 300, def: 400 } } },
          skill_trees: {
            '2': {
              skill: {
                type: '共鸣技能',
                name: '斩',
                level: {
                  '17': { name: '斩冷却时间', param: [Array.from({ length: 20 }, () => '20')] },
                  '18': { name: '回复协奏能量', param: [Array.from({ length: 20 }, () => '10')] },
                },
                damage: {
                  '9001': { element: 2, type: 4, related_property: '攻击', rate_lv: options?.rate ?? [10000, 20000] },
                  '9002': { element: 2, type: 1, related_property: '攻击', rate_lv: [5000] },
                },
              },
            },
          },
        },
      };
    },
    weapon(id) {
      if (id !== 21000001) return undefined;
      return { version: '3.8', lang: 'zh', data: { id, stats: { '0': { '90': [{ name: '攻击', value: 400 }] } } } };
    },
    sonata(id) {
      if (id !== 19) return undefined;
      return {
        version: '3.8',
        lang: 'zh',
        data: {
          id: 19,
          set: {
            '2': { desc: '暴击提升10%', param: ['10%'] },
            '3': { desc: '共鸣能量为0时，暴击提升20%', param: ['20%'] },
          },
        },
      };
    },
  };
  const role: CombatRole = {
    roleKey: roleKeyFor(['tests', 'a', '1']),
    roleName: '玩家',
    rows: teamRows(character(), 1),
    rosterAt: new Date(1).toISOString(),
  };
  const service = createCombatService({ home, nanoka: lookup, now: () => new Date('2026-06-01T00:00:00.000Z') });
  return { home, lookup, role, service };
}
