import type { BuildTemplate } from '../../../builds/templates.ts';

const dream = { id: 19, name: '失序彼岸之梦' };
const eclipse = { id: 6, name: '沉日劫明' };
export const phrolovaTemplate: BuildTemplate = {
  id: 1608,
  name: '弗洛洛',
  starLevel: 5,
  element: { id: 6, name: '湮灭' },
  sequence: 0,
  weapon: { id: 21050066, name: '幽冥的忘忧章', rank: 1, starLevel: 5, type: { id: 5, name: '音感仪' } },
  sonata: [dream, dream, dream, eclipse, eclipse],
  lead: { id: 6000115, name: '梦魇·赫卡忒' },
  slots: { damageBonus: '共鸣技能伤害加成' },
};
