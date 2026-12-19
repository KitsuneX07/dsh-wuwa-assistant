import type { BuildTemplate } from '../../../builds/templates.ts';

export const verinaTemplate: BuildTemplate = {
  id: 1503,
  name: '维里奈',
  starLevel: 5,
  element: { id: 5, name: '衍射' },
  sequence: 2,
  weapon: { id: 21050024, name: '奇幻变奏', rank: 1, starLevel: 4, type: { id: 5, name: '音感仪' } },
  sonata: { id: 7, name: '隐世回光' },
  lead: { id: 6000060, name: '无归的谬误' },
  slots: { damageBonus: '普攻伤害加成', leadMain: ['治疗效果加成', '26%'] },
};
