import type { BuildTemplate } from '../../../builds/templates.ts';

const special = { id: 32, name: '碎梦亡鬼之魇' };
const spectro = { id: 5, name: '浮星祛暗' };
const spectro2 = { id: 11, name: '此间永驻之光' };

export const lucyTemplate: BuildTemplate = {
  id: 1511,
  name: '露西',
  starLevel: 5,
  element: { id: 5, name: '衍射' },
  sequence: 0,
  weapon: { id: 21030056, name: '蜃影', rank: 1, starLevel: 5, type: { id: 3, name: '佩枪' } },
  sonata: [special, spectro, spectro, spectro2, spectro2],
  lead: { id: 6000201, name: '共鸣回响·梦魇亚当·重锤' },
  slots: { damageBonus: '重击伤害加成' },
};
