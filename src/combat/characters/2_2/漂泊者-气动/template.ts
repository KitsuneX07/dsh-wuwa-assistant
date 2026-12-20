import type { BuildTemplate } from '../../../builds/templates.ts';

export const aeroRoverTemplate: BuildTemplate = {
  id: 1408,
  name: '漂泊者',
  starLevel: 5,
  element: { id: 4, name: '气动' },
  sequence: 0,
  weapon: { id: 21020046, name: '血誓盟约', rank: 5, starLevel: 5, type: { id: 2, name: '迅刀' } },
  sonata: { id: 17, name: '愿戴荣光之旅' },
  lead: { id: 6000106, name: '共鸣回响·芙露德莉斯' },
  slots: { leadMain: ['暴击', '22%'], damageBonus: '共鸣技能伤害加成' },
};
export const maleAeroRoverTemplate: BuildTemplate = { ...aeroRoverTemplate, id: 1406 };
