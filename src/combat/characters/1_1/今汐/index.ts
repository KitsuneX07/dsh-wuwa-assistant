import type { Action, CharacterModel, Element, State } from '../../../engine/model.ts';
import type { Support } from '../../../engine/support.ts';
import { hitEnergy, 韶光倍率 } from './data.ts';

const 韶光 = '韶光';
const 乘岁凌霄 = '乘岁凌霄';
const 游龙廻光 = '游龙廻光';
const 神霓飞芒 = '神霓飞芒';
const 神霓飞芒可用 = '神霓飞芒可用';
const 流光夕影 = '流光夕影';
const 逐天取月 = '逐天取月';
const 惊龙破空 = '惊龙破空';
const 同奏 = '同奏';
const 驭时 = '驭时';
const 空中 = '空中';
const 惊蛰 = '惊蛰';
const 蟠龙清辉 = '蟠龙清辉';
const 移岁诛邪 = '移岁诛邪';
const 非战斗 = '绒雪凝屏息·非战斗满4秒';
const 普攻 = ['普攻1', '普攻2', '普攻3', '普攻4'];
const 凌霄普攻 = ['凌霄·普攻1', '凌霄·普攻2', '凌霄·普攻3', '凌霄·普攻4'];
const 凌霄重击 = '凌霄·重击';
const 凌霄闪避 = '凌霄·闪避';
const 凌霄反击 = '凌霄·闪避反击';
const 切入 = '切入';
const 切出 = '切出';
const 属性: readonly Element[] = ['glacio', 'fusion', 'electro', 'aero', 'spectro', 'havoc'];
const 属性名: Record<Element, string> = {
  glacio: '冷凝',
  fusion: '热熔',
  electro: '导电',
  aero: '气动',
  spectro: '衍射',
  havoc: '湮灭',
};
const 韶光间隔 = (element: Element, coordinated = false) =>
  `韶华共济·${属性名[element]}${coordinated ? '协同' : '伤害'}`;
const 重复 = (id: number, count: number) => Array<number>(count).fill(id);
const 常态普攻伤害 = [
  [1304001001],
  [1304002001, ...重复(1304002002, 3)],
  [...重复(1304003001, 7), 1304003003],
  [1304004001, 1304004002],
];
const 凌霄普攻伤害 = [
  [1304101002],
  [1304102001, 1304102002, 1304102003],
  [1304103001, 1304103002],
  [...重复(1304104003, 6), 1304104004],
];
const 下落伤害 = [1304006001, 1304006002, 1304006003];
const 凌霄重击伤害 = [1304106001, 1304106002];
const 招式: readonly Action[] = [
  ...普攻.map(
    (id, i): Action => ({
      id,
      input: 'basicAttack',
      node: 1,
      damageType: 'basic',
      hits: 常态普攻伤害[i],
      ...(i === 3 && { enter: 神霓飞芒可用, seconds: 5 }),
    }),
  ),
  ...凌霄普攻.map(
    (id, i): Action => ({
      id,
      input: 'basicAttack',
      node: 7,
      damageType: 'resonanceSkill',
      hits: 凌霄普攻伤害[i],
    }),
  ),
  {
    id: '重击',
    input: 'heavyAttack',
    node: 1,
    damageType: 'heavy',
    staminaCost: 25,
    hits: [...重复(1304100001, 5), 1304100101, 1304100102],
  },
  { id: '空中攻击', input: 'basicAttack', node: 1, damageType: 'basic', staminaCost: 30, hits: 下落伤害 },
  {
    id: '闪避反击',
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    counter: true,
    hits: [...重复(1304600001, 7), 1304600003],
  },
  { id: 凌霄重击, input: 'heavyAttack', node: 7, damageType: 'basic', staminaCost: 30, hits: 凌霄重击伤害 },
  {
    id: 凌霄反击,
    input: 'basicAttack',
    node: 7,
    damageType: 'basic',
    counter: true,
    hits: [1304601001, ...重复(1304601002, 2), 1304601003],
  },
  {
    id: 流光夕影,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    extraCooldown: { group: 流光夕影, seconds: 3 },
    hits: [1304200001, 1304200002, 1304200003, 1304200004, 1304200005],
  },
  {
    id: 神霓飞芒,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    extraCooldown: { group: 神霓飞芒, seconds: 12 },
    enter: 乘岁凌霄,
    seconds: 10,
    consumeState: 神霓飞芒可用,
    hits: [1304200010, 1304200011, 1304200012, 1304200013, 1304200014, 1304200015, 1304200016, 1304200017, 1304200018],
  },
  {
    id: 逐天取月,
    input: 'resonanceSkill',
    node: 7,
    damageType: 'resonanceSkill',
    extraCooldown: { group: 逐天取月, seconds: 10 },
    hits: [1304110001, ...重复(1304110002, 2), 1304110003],
  },
  {
    id: 惊龙破空,
    input: 'resonanceSkill',
    node: 7,
    damageType: 'resonanceSkill',
    extraCooldown: { group: 惊龙破空, seconds: 12 },
    hits: [...重复(1304310001, 6), 1304310003],
  },
  {
    id: 移岁诛邪,
    input: 'liberation',
    node: 3,
    damageType: 'liberation',
    cost: { resource: 'resonance', amount: 150 },
    extraCooldown: { group: 移岁诛邪, seconds: 24 },
    hits: [1304300001, 1304300003],
  },
  { id: 蟠龙清辉, input: 'intro', swap: 'in', node: 6, damageType: 'intro', hits: [1304402001] },
  { id: 切入, input: 'swapIn', swap: 'in', node: 1, damageType: 'basic', hits: 常态普攻伤害[1] },
  { id: 切出, input: 'swapOut', swap: 'out', hits: [] },
  { id: 驭时, input: 'swapOut', swap: 'out', handover: true, explicitVariant: true, consumeState: 同奏, hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: 凌霄闪避, input: 'dodge', staminaCost: 20, hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
];

const 凌霄段数 = (state: State) => 凌霄普攻.findIndex(id => state.states.has(id)) + 1;
const 解锁神霓飞芒 = { name: 神霓飞芒可用, seconds: 5 };
const 状态 = new Set([乘岁凌霄, 游龙廻光, 神霓飞芒可用, 同奏, 驭时, 空中, 惊蛰, 非战斗, ...凌霄普攻.slice(0, 3)]);

export const jinhsi: CharacterModel = {
  id: 1304,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  actions: 招式,
  modeledSequences: [1, 2, 3, 4, 5, 6],
  passives: ['沐光', '凝神'],
  passiveCooldowns: [],
  resources: { 韶光: 50, 惊蛰: 4, resonance: 150 },
  cooldownGroups: [
    流光夕影,
    神霓飞芒,
    逐天取月,
    惊龙破空,
    移岁诛邪,
    同奏,
    ...属性.flatMap(element => [韶光间隔(element), 韶光间隔(element, true)]),
  ],
  airborne: state => state.states.has(空中),
  onPartyDamage({ element, coordinated }, state) {
    const seconds = state.states.has(驭时) ? 1 : 3;
    const direct = { group: 韶光间隔(element), seconds, gain: { resource: 韶光, amount: 1 } };
    return coordinated
      ? [direct, { group: 韶光间隔(element, true), seconds, gain: { resource: 韶光, amount: 2 } }]
      : [direct];
  },
  validInitialState(state) {
    const { states, resources, sequence } = state;
    return (
      [...states].every(name => 状态.has(name)) &&
      [韶光, 惊蛰].every(name => Number.isInteger(resources[name].value)) &&
      (!states.has(乘岁凌霄) || !states.has(游龙廻光)) &&
      (凌霄段数(state) === 0 || states.has(乘岁凌霄)) &&
      凌霄普攻.filter(name => states.has(name)).length <= 1 &&
      states.has(惊蛰) === resources.惊蛰.value > 0 &&
      (!states.has(惊蛰) || sequence >= 1) &&
      (!states.has(非战斗) || sequence >= 2)
    );
  },
  resolve(state) {
    const { previous, states } = state;
    const 凌霄 = states.has(乘岁凌霄);
    const 廻光 = states.has(游龙廻光);
    const 滞空 = states.has(空中);
    const 反击 = previous === 'dodgeSuccess';
    const 普攻进度 = previous === 切入 ? 2 : previous === '闪避反击' ? 3 : 普攻.indexOf(previous ?? '') + 1;
    return {
      basicAttack: 凌霄
        ? 反击
          ? 凌霄反击
          : 凌霄普攻[凌霄段数(state)]
        : 滞空
          ? 廻光
            ? 凌霄重击
            : '空中攻击'
          : 反击
            ? '闪避反击'
            : 普攻[普攻进度 % 4],
      heavyAttack: 滞空 && (凌霄 || 廻光) ? 凌霄重击 : '重击',
      resonanceSkill: 廻光 ? 惊龙破空 : 凌霄 ? 逐天取月 : states.has(神霓飞芒可用) ? 神霓飞芒 : 流光夕影,
      liberation: 移岁诛邪,
      dodge: 凌霄 && 滞空 ? 凌霄闪避 : '闪避',
      jump: '起跳',
      land: '落地',
      swapIn: 切入,
      swapOut: 切出,
      intro: 蟠龙清辉,
    };
  },
  check(action, state) {
    const { states, cooldowns } = state;
    if (action === 切出 && states.has(同奏)) return { type: 'replaced', by: 驭时 };
    if (action === '落地' && !states.has(空中)) return { type: 'grounded' };
    if (states.has(空中) && [流光夕影, '起跳', '重击'].includes(action)) return { type: 'airborne' };
    if (action === 神霓飞芒 && cooldowns.has(流光夕影)) return { type: 'cooldown', group: 流光夕影 };
    if (cooldowns.has(action) && [流光夕影, 神霓飞芒, 逐天取月, 惊龙破空, 移岁诛邪].includes(action))
      return { type: 'cooldown', group: action };
  },
  adjustAction(action, state) {
    const { states, sequence, resources, passives } = state;
    if (!action.damageType) return action;
    if (action.id === 切入) {
      if (states.has(乘岁凌霄))
        return { ...action, node: 7, damageType: 'resonanceSkill', hits: 凌霄普攻伤害[凌霄段数(state)] };
      if (states.has(游龙廻光)) return { ...action, node: 7, hits: 凌霄重击伤害 };
      if (states.has(空中)) return { ...action, hits: 下落伤害 };
    }
    if (action.id === 凌霄重击 && states.has(游龙廻光) && states.has(空中)) {
      // The glow accepts the same attack via both the basic and heavy input.
      return { ...action, explicitVariant: true };
    }
    if (action.id === 蟠龙清辉 && passives.has('凝神')) return { ...action, hits: [1304402002] };
    if (action.id === 移岁诛邪 && sequence >= 5) return { ...action, hits: [1304300002, 1304300004] };
    if (action.id === 惊龙破空) {
      const stacks = resources.韶光.value;
      const s6 = sequence >= 6;
      const stella = s6 ? 1304310013 : 1304310003;
      return {
        ...action,
        hits: [...重复(s6 ? 1304310011 : 1304310001, 6), stella],
        ...(stacks > 0 && {
          hitRateBonus: { [stella]: 韶光倍率.map(rate => (rate * stacks * (s6 ? 1.45 : 1)) / 10000) },
        }),
        ...(stacks && { cost: { resource: 韶光, amount: stacks } }),
        ...(resources.惊蛰.value && {
          additionalCosts: [{ resource: 惊蛰, amount: resources.惊蛰.value }],
          modifiers: [{ source: 惊蛰, stat: 'damageBonus', value: resources.惊蛰.value * 0.2 }],
        }),
      };
    }
    return action;
  },
  modifiers(_action, { passives }) {
    return passives.has('沐光') ? [{ source: '沐光', stat: 'spectroBonus', value: 0.2 }] : [];
  },
  onCast(action, state) {
    const { id } = action;
    const { states, sequence } = state;
    const effect: Support = {};
    const 进度 = id === 切入 && states.has(乘岁凌霄) ? 凌霄段数(state) : 凌霄普攻.indexOf(id);
    if (进度 >= 0) {
      effect.removeStates = [...凌霄普攻];
      if (进度 === 3) {
        effect.removeStates = [...凌霄普攻, 乘岁凌霄];
        effect.states = [{ name: 游龙廻光, seconds: 5 }, { name: 空中 }];
      } else effect.states = [{ name: 凌霄普攻[进度] }, { name: 空中 }];
    }
    if (id === 蟠龙清辉 && !states.has(乘岁凌霄)) effect.states = [解锁神霓飞芒];
    if (id === '起跳' || id === 神霓飞芒) effect.states = [{ name: 空中 }];
    if (id === '落地' || id === '空中攻击' || id === 凌霄重击 || (id === 切入 && 进度 < 0))
      effect.removeStates = [空中];
    if (id === 惊龙破空) effect.removeStates = [游龙廻光, 惊蛰];
    if (sequence >= 1 && (进度 >= 0 || id === 逐天取月)) {
      effect.states = [...(effect.states ?? []), { name: 惊蛰, seconds: 6 }];
      effect.gains = [{ resource: 惊蛰, amount: 1 }];
    }
    if (sequence >= 4 && (id === 移岁诛邪 || id === 惊龙破空))
      effect.buffs = [{ source: '自甘佑凡尘', stat: 'damageBonus', value: 0.2, scope: 'team', seconds: 20 }];
    return effect;
  },
  onFinish(action, state) {
    if (action.id === 蟠龙清辉 && state.sequence >= 3)
      return {
        buffs: [{ source: '谪仙', stat: 'attackPercent', value: 0.25, scope: 'self', seconds: 20, maxStacks: 2 }],
      };
    if (action.id === 驭时) return { states: [{ name: 驭时, seconds: 20 }] };
    if (action.id === 惊龙破空 && !state.cooldowns.has(同奏))
      return { states: [{ name: 同奏, seconds: 5 }], cooldowns: [{ group: 同奏, seconds: 25 }] };
    return {};
  },
  onExpiryEffect(name, state) {
    if (name === 乘岁凌霄) return { removeStates: 凌霄普攻 };
    if (name === 惊蛰) return { costs: [{ resource: 惊蛰, amount: state.resources.惊蛰.value }] };
    if (name === 非战斗) return { gains: [{ resource: 韶光, amount: 50 }] };
  },
};
