import type { BuildTemplate } from '../../../builds/templates.ts';

export const mornyeTemplate: BuildTemplate = {
  id: 1209,
  name: '莫宁',
  starLevel: 5,
  element: { id: 2, name: '热熔' },
  sequence: 0,
  weapon: { id: 21010066, name: '宙算仪轨', rank: 1, starLevel: 5, type: { id: 1, name: '长刃' } },
  sonata: { id: 25, name: '星构寻辉之环' },
  lead: { id: 6000190, name: '炉芯机骸' },
  slots: { damageBonus: '共鸣解放伤害加成', leadMain: ['暴击伤害', '44%'] },
};
