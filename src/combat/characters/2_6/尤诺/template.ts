import type { BuildTemplate } from '../../../builds/templates.ts';

const crown = { id: 20, name: '荣斗铸锋之冠' };
const aero = { id: 4, name: '啸谷长风' };

export const iunoTemplate: BuildTemplate = {
  id: 1410,
  name: '尤诺',
  starLevel: 5,
  element: { id: 4, name: '气动' },
  sequence: 0,
  weapon: { id: 21040046, name: '万物持存的注释', rank: 1, starLevel: 5, type: { id: 4, name: '臂铠' } },
  sonata: [crown, crown, crown, aero, aero],
  lead: { id: 6000160, name: '海之女' },
  slots: { damageBonus: '共鸣解放伤害加成' },
};
