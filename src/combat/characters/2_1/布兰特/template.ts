import type { BuildTemplate } from '../../../builds/templates.ts';

const crit = ['暴击', '8.1%'] as const;
const critDamage = ['暴击伤害', '16.2%'] as const;
const efficiency = ['共鸣效率', '9.2%'] as const;

// 用户提供的布兰特·标准词条集，未列出的副词条留空。
export const brantTemplate: BuildTemplate = {
  id: 1206,
  name: '布兰特',
  starLevel: 5,
  element: { id: 2, name: '热熔' },
  sequence: 0,
  weapon: { id: 21020036, name: '不灭航路', rank: 1, starLevel: 5, type: { id: 2, name: '迅刀' } },
  sonata: { id: 14, name: '无惧浪涛之勇' },
  lead: { id: 6000084, name: '叹息古龙' },
  slots: [
    [4, ['暴击', '22%'], ['攻击', '150'], crit, critDamage, efficiency],
    [3, ['共鸣效率', '32%'], ['攻击', '100'], crit, critDamage, efficiency],
    [3, ['热熔伤害加成', '30%'], ['攻击', '100'], crit, critDamage, efficiency],
    [1, ['攻击', '18%'], ['生命', '2280'], crit, critDamage, efficiency],
    [1, ['攻击', '18%'], ['生命', '2280'], crit, critDamage],
  ],
};
