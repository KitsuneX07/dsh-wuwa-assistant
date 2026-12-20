import type { BuildTemplate } from '../../../builds/templates.ts';

const crit = ['暴击', '8.1%'] as const;
const critDamage = ['暴击伤害', '16.2%'] as const;
const energySubstat = ['共鸣效率', '9.2%'] as const;
const energy = [3, ['共鸣效率', '32%'], ['攻击', '100'], crit, critDamage, energySubstat] as const;
const hp = [1, ['生命', '22.8%'], ['生命', '2280'], crit, critDamage, ['生命', '8.6%']] as const;
export const shorekeeperTemplate: BuildTemplate = {
  id: 1505,
  name: '守岸人',
  starLevel: 5,
  element: { id: 5, name: '衍射' },
  sequence: 0,
  weapon: { id: 21050036, name: '星序协响', rank: 1, starLevel: 5, type: { id: 5, name: '音感仪' } },
  sonata: { id: 7, name: '隐世回光' },
  lead: { id: 6000060, name: '无归的谬误' },
  slots: [[4, ['治疗效果加成', '26%'], ['攻击', '150'], crit, critDamage], energy, energy, hp, hp],
};
