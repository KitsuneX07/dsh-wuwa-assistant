import type { BuildTemplate } from '../../../builds/templates.ts';

const hunt = { id: 22, name: '焚羽猎魔之影' };
const wolf = { id: 18, name: '奔狼燎原之焰' };
const crit = ['暴击', '8.1%'] as const;
const cd = ['暴击伤害', '16.2%'] as const;
const fusion = [3, ['热熔伤害加成', '30%'], ['攻击', '100'], crit, cd, ['重击伤害加成', '8.6%']] as const;
const attack = [1, ['攻击', '18%'], ['生命', '2280'], crit, cd, ['攻击', '8.6%']] as const;

export const galbrenaTemplate: BuildTemplate = {
  id: 1208,
  name: '嘉贝莉娜',
  starLevel: 5,
  element: { id: 2, name: '热熔' },
  sequence: 0,
  weapon: { id: 21030036, name: '光影双生', rank: 1, starLevel: 5, type: { id: 3, name: '佩枪' } },
  sonata: [hunt, wolf, wolf, hunt, hunt],
  lead: { id: 6000120, name: '蚀脊龙' },
  slots: [fusion, [4, ['暴击', '22%'], ['攻击', '150'], crit, cd], fusion, attack, attack],
};
