import type { BuildTemplate } from '../../../builds/templates.ts';

export const spectroTemplate: BuildTemplate = {
  id: 1502,
  name: '漂泊者',
  starLevel: 5,
  element: { id: 5, name: '衍射' },
  sequence: 0,
  weapon: { id: 21020015, name: '千古洑流', rank: 1, starLevel: 5, type: { id: 2, name: '迅刀' } },
  sonata: { id: 11, name: '此间永驻之光' },
  lead: { id: 6000092, name: '梦魇·哀声鸷' },
  slots: { damageBonus: '共鸣技能伤害加成' },
};
export const maleSpectroTemplate: BuildTemplate = { ...spectroTemplate, id: 1501 };
