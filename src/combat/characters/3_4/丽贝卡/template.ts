import type { BuildTemplate } from '../../../builds/templates.ts';

const hack = { id: 32, name: '碎梦亡鬼之魇' };
const electro = { id: 3, name: '彻空冥雷' };
const attack = { id: 9, name: '不绝余音' };

export const rebeccaTemplate: BuildTemplate = {
  id: 1308,
  name: '丽贝卡',
  starLevel: 5,
  element: { id: 3, name: '导电' },
  sequence: 0,
  weapon: { id: 21030066, name: '碎骨', rank: 1, starLevel: 5, type: { id: 3, name: '佩枪' } },
  sonata: [hack, electro, electro, attack, attack],
  lead: { id: 6000201, name: '共鸣回响·梦魇亚当·重锤' },
  slots: { damageBonus: '普攻伤害加成' },
};
