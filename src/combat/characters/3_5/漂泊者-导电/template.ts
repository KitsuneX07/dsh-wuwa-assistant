import type { BuildTemplate } from '../../../builds/templates.ts';

export const electroRoverTemplate: BuildTemplate = {
  id: 1309,
  name: '漂泊者',
  starLevel: 5,
  element: { id: 3, name: '导电' },
  sequence: 0,
  weapon: { id: 21020015, name: '千古洑流', rank: 1, starLevel: 5, type: { id: 2, name: '迅刀' } },
  sonata: { id: 37, name: '镜影流电之瞬' },
  lead: { id: 6000225, name: '共鸣回响·天演溯心' },
  slots: { damageBonus: '共鸣技能伤害加成' },
};
export const femaleElectroRoverTemplate: BuildTemplate = { ...electroRoverTemplate, id: 1310 };
