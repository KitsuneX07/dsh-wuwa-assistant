import type { BuildTemplate } from '../../../builds/templates.ts';

const crit = ['暴击', '8.1%'] as const;
const critDamage = ['暴击伤害', '16.2%'] as const;
const energy = [3, ['共鸣效率', '32%'], ['攻击', '100'], crit, critDamage] as const;
const hp = [1, ['生命', '22.8%'], ['生命', '2280'], crit, critDamage, ['生命', '8.6%'], ['共鸣效率', '9.2%']] as const;

// 33111: maximize the HP-scaling finisher, retaining at least 260% effective ER.
export const lilyTemplate: BuildTemplate = {
  id: 1512,
  name: '莉莉',
  starLevel: 5,
  element: { id: 5, name: '衍射' },
  sequence: 0,
  weapon: { id: 21030076, name: '安魂', rank: 1, starLevel: 5, type: { id: 3, name: '佩枪' } },
  sonata: { id: 38, name: '茜染怀想之花' },
  lead: { id: 6000223, name: '解形煞' },
  slots: [energy, energy, hp, hp, hp],
};
