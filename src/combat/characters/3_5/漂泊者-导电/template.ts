import type { BuildTemplate } from '../../../builds/templates.ts';

export const electroRoverTemplate: BuildTemplate = {
  id: 1309,
  name: '漂泊者',
  starLevel: 5,
  element: { id: 3, name: '导电' },
  sequence: 0,
  weapon: { id: 21020015, name: '千古洑流', rank: 1, starLevel: 5, type: { id: 2, name: '迅刀' } },
  sonata: { id: 3, name: '彻空冥雷' },
  lead: { id: 6000089, name: '梦魇·朔雷之鳞' },
  slots: { damageBonus: '共鸣技能伤害加成' },
};
export const femaleElectroRoverTemplate: BuildTemplate = { ...electroRoverTemplate, id: 1310 };
