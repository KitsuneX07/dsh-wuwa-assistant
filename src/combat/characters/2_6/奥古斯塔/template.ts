import type { BuildTemplate } from '../../../builds/templates.ts';

const crown = { id: 20, name: '荣斗铸锋之冠' };
const thunder = { id: 3, name: '彻空冥雷' };

export const augustaTemplate: BuildTemplate = {
  id: 1306,
  name: '奥古斯塔',
  starLevel: 5,
  element: { id: 3, name: '导电' },
  sequence: 0,
  weapon: { id: 21010046, name: '驭冕铸雷之权', rank: 1, starLevel: 5, type: { id: 1, name: '长刃' } },
  sonata: [crown, crown, crown, thunder, thunder],
  lead: { id: 6000121, name: '伪作的神王' },
  slots: { damageBonus: '重击伤害加成' },
};
