import type { BuildTemplate } from '../../../builds/templates.ts';

const crit = ['暴击', '8.1%'] as const;
const critDamage = ['暴击伤害', '16.2%'] as const;
const energySubstat = ['共鸣效率', '9.2%'] as const;
const energy = [3, ['共鸣效率', '32%'], ['攻击', '100'], crit, critDamage, energySubstat] as const;
const attack = [1, ['攻击', '18%'], ['生命', '2280'], crit, critDamage, ['攻击', '8.6%']] as const;

export const bulingTemplate: BuildTemplate = {
  id: 1307,
  name: '卜灵',
  starLevel: 4,
  element: { id: 3, name: '导电' },
  sequence: 0,
  weapon: { id: 21050024, name: '奇幻变奏', rank: 1, starLevel: 4, type: { id: 5, name: '音感仪' } },
  sonata: { id: 7, name: '隐世回光' },
  lead: { id: 6000060, name: '无归的谬误' },
  slots: [[4, ['治疗效果加成', '26%'], ['攻击', '150'], crit, critDamage], energy, energy, attack, attack],
};
