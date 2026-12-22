import type { BuildTemplate } from '../../../builds/templates.ts';

const support = { id: 21, name: '息界同调之律' };
const aero = { id: 16, name: '流云逝尽之空' };
const crit = ['暴击', '8.1%'] as const;
const cd = ['暴击伤害', '16.2%'] as const;
const wind = [3, ['气动伤害加成', '30%'], ['攻击', '100'], crit, cd, ['重击伤害加成', '8.6%']] as const;
const attack = [1, ['攻击', '18%'], ['生命', '2280'], crit, cd, ['攻击', '8.6%']] as const;

export const qiuyuanTemplate: BuildTemplate = {
  id: 1411,
  name: '仇远',
  starLevel: 5,
  element: { id: 4, name: '气动' },
  sequence: 0,
  weapon: { id: 21020066, name: '裁竹', rank: 1, starLevel: 5, type: { id: 2, name: '迅刀' } },
  sonata: [aero, aero, support, support, support],
  lead: { id: 6000106, name: '共鸣回响·芙露德莉斯' },
  slots: [[4, ['暴击伤害', '44%'], ['攻击', '150'], crit, cd], wind, wind, attack, attack],
};
