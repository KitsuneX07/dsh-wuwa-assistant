import type { BuildTemplate } from '../../../builds/templates.ts';

const crit = ['暴击', '8.1%'] as const;
const critDamage = ['暴击伤害', '16.2%'] as const;
const energySubstat = ['共鸣效率', '9.2%'] as const;
const aero = [3, ['气动伤害加成', '30%'], ['攻击', '100'], crit, critDamage, energySubstat] as const;
const energy = [3, ['共鸣效率', '32%'], ['攻击', '100'], crit, critDamage, energySubstat] as const;
const attack = [1, ['攻击', '18%'], ['生命', '2280'], crit, critDamage, ['攻击', '8.6%']] as const;

export const sigrikaTemplate: BuildTemplate = {
  id: 1412,
  name: '西格莉卡',
  starLevel: 5,
  element: { id: 4, name: '气动' },
  sequence: 0,
  weapon: { id: 21040066, name: '昭日译注', rank: 1, starLevel: 5, type: { id: 4, name: '臂铠' } },
  sonata: { id: 29, name: '听唤语义之愿' },
  lead: { id: 6000192, name: '无铭探索者' },
  slots: [[4, ['暴击', '22%'], ['攻击', '150'], crit, critDamage], aero, energy, attack, attack],
};
