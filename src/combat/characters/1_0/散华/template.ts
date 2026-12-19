import type { BuildTemplate } from '../../../builds/templates.ts';

export const sanhuaTemplate: BuildTemplate = {
  id: 1102,
  name: '散华',
  starLevel: 4,
  element: { id: 1, name: '冷凝' },
  sequence: 6,
  weapon: { id: 21020015, name: '千古洑流', rank: 1, starLevel: 5, type: { id: 2, name: '迅刀' } },
  sonata: { id: 8, name: '轻云出月' },
  lead: { id: 6000052, name: '无常凶鹭' },
  slots: { damageBonus: '共鸣解放伤害加成' },
};
