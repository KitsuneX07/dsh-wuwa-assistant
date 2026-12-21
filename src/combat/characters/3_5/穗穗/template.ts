import type { BuildTemplate } from '../../../builds/templates.ts';

const crit = ['暴击', '8.1%'] as const;
const critDamage = ['暴击伤害', '16.2%'] as const;
const energy = [3, ['共鸣效率', '32%'], ['攻击', '100'], crit, critDamage, ['共鸣效率', '9.2%']] as const;
const hp = [1, ['生命', '22.8%'], ['生命', '2280'], crit, critDamage, ['生命', '8.6%'], ['共鸣效率', '9.2%']] as const;

export const suisuiTemplate: BuildTemplate = {
  id: 1110,
  name: '穗穗',
  starLevel: 5,
  element: { id: 1, name: '冷凝' },
  sequence: 0,
  weapon: { id: 21050096, name: '栖霞饮露', rank: 1, starLevel: 5, type: { id: 5, name: '音感仪' } },
  sonata: { id: 33, name: '羽落空尘之歌' },
  lead: { id: 6000216, name: '封庭械囿' },
  slots: [energy, [4, ['治疗效果加成', '26%'], ['攻击', '150'], crit, critDamage], energy, hp, hp],
};
