import type { BuildTemplate } from '../../../builds/templates.ts';

export const baizhiTemplate: BuildTemplate = {
  id: 1103,
  name: '白芷',
  starLevel: 4,
  element: { id: 1, name: '冷凝' },
  sequence: 6,
  weapon: { id: 21050024, name: '奇幻变奏', rank: 1, starLevel: 4, type: { id: 5, name: '音感仪' } },
  sonata: { id: 7, name: '隐世回光' },
  lead: { id: 6000060, name: '无归的谬误' },
  slots: { damageBonus: '普攻伤害加成', leadMain: ['治疗效果加成', '26%'] },
};
