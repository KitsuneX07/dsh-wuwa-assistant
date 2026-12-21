import type { BuildTemplate } from '../../../builds/templates.ts';

const thread = { id: 23, name: '命理崩毁之弦' };
const havoc = { id: 6, name: '沉日劫明' };

export const chisaTemplate: BuildTemplate = {
  id: 1508,
  name: '千咲',
  starLevel: 5,
  element: { id: 6, name: '湮灭' },
  sequence: 0,
  weapon: { id: 21010056, name: '昙切', rank: 1, starLevel: 5, type: { id: 1, name: '长刃' } },
  sonata: [thread, thread, havoc, thread, havoc],
  lead: { id: 6000167, name: '共鸣回响·鸣式·利维亚坦' },
  slots: { damageBonus: '共鸣解放伤害加成' },
};
