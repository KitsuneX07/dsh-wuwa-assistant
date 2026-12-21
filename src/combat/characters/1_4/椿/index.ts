import type { Action, CharacterModel, Input, State } from '../../../engine/model.ts';
import type { Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 蕊 = '红椿·蕊';
const 蕾 = '红椿·蕾';
const 蕾进度 = '红椿·蕾进度';
const 酣梦 = '酣梦层数';
const 盛绽 = '盛绽状态';
const 含苞 = '含苞状态';
const 空中 = '空中';
const 一日花 = '一日花';
const 永生花 = '永生花';
const 花期 = '永生花可用';
const 延奏强化 = '缠绕强化';
const 八千春秋 = '八千春秋';
const 芳华绽烬 = '芳华绽烬';
const 缠绕 = '缠绕';
const 红椿盛绽 = '红椿盛绽';
const 黯蕊猎心 = '黯蕊猎心';
const 修枝 = '修枝';
const 旋舞 = '旋舞';
const 烬华 = '烬华蔓舞';
const 白椿 = [...'一二三四五'].map(n => `普攻第${n}段`);
const 红椿 = [...'一二三四'].map(n => `蔓舞第${n}段`);
const source = 'https://www.youtube.com/watch?v=4_G1MjXr-Qo';
const repeat = (id: number, count: number) => Array<number>(count).fill(id);
const gain = (resource: string, amount: number) => ({ resource, amount });
const value = (s: State, resource: string) => s.resources[resource].value;
const red = (s: State) => s.states.has(盛绽);
const budding = (s: State) => s.states.has(含苞);
const airborne = (s: State) => s.states.has(空中);
const estimated = { source, method: 'camellya_pollen' as const, mayBeHigher: true };
type DamageAction = Extract<Action, { node: number }>;
const attack = (
  id: string,
  node: number,
  hits: number[],
  amount: number,
  input: Input = 'basicAttack',
): DamageAction => ({
  id,
  input,
  node,
  hits,
  damageType: 'basic',
  costPerHit: { resource: 蕊, amount, estimate: estimated },
});
const whiteHits = [
  [1603001001],
  [1603002001, 1603002002],
  [1603003001, 1603003002, 1603003003],
  [1603004001, 1603004002, 1603004003, 1603004004],
  [1603005000, 1603005001, 1603005002, 1603005005],
];
const redHits = [
  [1603101001],
  [1603102001, 1603102002],
  [1603103001, 1603103003, 1603103001, 1603103003, 1603103001, 1603103003],
  [1603104000, 1603104001, 1603104004],
];
const white = 白椿.map((id, i) => attack(id, 1, whiteHits[i], [6, 5, 5, 2, 5][i]));
const crimson = 红椿.map((id, i) => attack(id, 2, redHits[i], [10, 5, 2, 7][i]));
white[3] = { ...white[3], hold: { min: 4, max: 20, damageId: 1603004001, finisherHits: 0 } };
const longWhite = {
  ...white[3],
  id: '普攻第四段·长按',
  input: 'heavyAttack' as const,
  hits: [...whiteHits[3], ...repeat(1603004001, 16)],
  hold: undefined,
};
const pruning = attack(修枝, 1, [1603200903, 1603200904, 1603200905], 9, 'heavyAttack');
const plunge = attack('空中攻击', 1, [1603100001, 1603100002], 7);
const enterRed = attack(红椿盛绽, 2, [1603010001, 1603010002], 11, 'resonanceSkill');
const leaveRed = attack(黯蕊猎心, 2, [1603011001, 1603011002, 1603011003, 1603011004, 1603011005], 5, 'resonanceSkill');
const flower: DamageAction = {
  id: 一日花,
  input: 'resonanceSkill',
  explicitVariant: true,
  circuitCast: true,
  consumesConcerto: 70,
  node: 7,
  damageType: 'basic',
  hits: [1603014001],
  cooldown: 一日花,
  cooldownSeconds: 25,
};
const actions: Action[] = [
  ...white,
  ...crimson,
  longWhite,
  { ...pruning, staminaCost: 25 },
  { ...plunge, staminaCost: 30 },
  { ...attack('闪避反击', 1, [1603500100, 1603500101, 1603500102], 10), counter: true },
  { ...attack('偿赎', 2, [1603500200, 1603500201], 11), counter: true },
  {
    ...attack(烬华, 2, [1603103001], 2, 'heavyAttack'),
    hold: { min: 1, max: 19, damageId: 1603103001, finisherHits: 0, defaultHits: 19 },
  },
  { ...enterRed, cooldown: 'resonanceSkill', cooldownSeconds: 4, enter: 盛绽 },
  { ...leaveRed, cooldown: 'resonanceSkill', cooldownSeconds: 4 },
  { ...attack(旋舞, 2, [1603012001, 1603012002, 1603012003], 5, 'jump'), staminaCost: 5 },
  flower,
  { ...flower, id: 永生花, cooldown: 永生花, consumesConcerto: 50 },
  {
    id: 芳华绽烬,
    input: 'liberation',
    node: 3,
    damageType: 'liberation',
    hits: [1603300001],
    cost: gain('resonance', 125),
    cooldown: 'liberation',
    cooldownSeconds: 25,
  },
  { id: 八千春秋, input: 'intro', swap: 'in', node: 6, damageType: 'intro', hits: [1603600001], gain: gain(蕊, 100) },
  { ...white[1], id: '切入', input: 'swapIn', swap: 'in' },
  { ...crimson[0], id: '盛绽切入', input: 'swapIn', swap: 'in' },
  { ...plunge, id: '空中切入', input: 'swapIn', swap: 'in', staminaCost: 30 },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  {
    id: 缠绕,
    input: 'swapOut',
    swap: 'out',
    handover: true,
    explicitVariant: true,
    hits: [],
    outro: { node: 8, count: 1, attackMultiplier: 3.2924, damageId: 1603602001 },
  },
  { id: '控物', input: 'jump', explicitVariant: true, hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
];
function whiteNext(s: State) {
  if ([修枝, '闪避反击'].includes(s.previous ?? '')) return 白椿[3];
  if (s.previous === longWhite.id || s.previous === 白椿[3]) return 白椿[4];
  if (airborne(s)) return '空中攻击';
  if (s.previous === 'dodgeSuccess') return '闪避反击';
  if (s.previous === '切入') return 白椿[2];
  return 白椿[(白椿.indexOf(s.previous ?? '') + 1) % 白椿.length];
}
function redNext(s: State) {
  if (s.previous === 'dodgeSuccess') return '偿赎';
  if (s.previous === '偿赎') return 红椿[2];
  if (s.previous === 烬华) return 红椿[3];
  if (s.previous === '盛绽切入') return 红椿[1];
  return 红椿[(红椿.indexOf(s.previous ?? '') + 1) % 红椿.length];
}
const clearDream = (s: State): Support => ({
  removeStates: [含苞],
  costs: budding(s) ? [gain(酣梦, value(s, 酣梦))] : [],
});
export const camellya: CharacterModel = {
  id: 1603,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  passives: ['温床', '侵占'],
  passiveCooldowns: [],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  resources: { resonance: 125, [蕊]: 100, [蕾]: 10, [蕾进度]: 9, [酣梦]: 10 },
  cooldownGroups: ['在无人知晓的秘密小径'],
  derivedStates: [盛绽, 空中, 延奏强化],
  airborne,
  clearStatesOnEcho: [空中],
  actions,
  validInitialState(s) {
    return (
      [...s.states].every(name => [盛绽, 含苞, 空中, 花期, 延奏强化, 蕾].includes(name)) &&
      (budding(s)
        ? s.active && value(s, 蕊) > 0 && value(s, 蕾) === 0 && value(s, 蕾进度) === 0
        : value(s, 酣梦) === 0) &&
      (value(s, 蕾) === 0 || s.states.has(蕾)) &&
      (!s.states.has(花期) || s.sequence >= 6) &&
      [蕊, 蕾, 蕾进度, 酣梦].every(resource => Number.isInteger(value(s, resource)))
    );
  },
  resolve(s) {
    const basic = red(s) ? redNext(s) : whiteNext(s);
    return {
      basicAttack: basic,
      heavyAttack: red(s)
        ? s.previous === 红椿[2]
          ? 烬华
          : basic
        : [白椿[3], longWhite.id].includes(s.previous ?? '')
          ? 白椿[4]
          : [白椿[2], 修枝, '闪避反击'].includes(s.previous ?? '')
            ? longWhite.id
            : 修枝,
      resonanceSkill: red(s) ? 黯蕊猎心 : 红椿盛绽,
      liberation: 芳华绽烬,
      dodge: '闪避',
      jump: red(s) ? 旋舞 : '起跳',
      land: '落地',
      swapIn: red(s) ? '盛绽切入' : airborne(s) ? '空中切入' : '切入',
      swapOut: '切出',
      intro: 八千春秋,
    };
  },
  check(id, s) {
    if (id === 永生花 && (s.sequence < 6 || !s.states.has(花期))) return { type: 'not_applicable' };
    if (id === '控物' && !red(s)) return { type: 'not_applicable' };
    if (id === '落地' && !airborne(s)) return { type: 'grounded' };
    if (id === '起跳' && airborne(s)) return { type: 'airborne' };
    if (id === 修枝 && airborne(s)) return { type: 'airborne' };
  },
  adjustAction(action, s) {
    if (action.id === 修枝 && !s.passives.has('温床'))
      return { ...action, damageType: 'heavy', hits: [1603200003, 1603200004, 1603200005], node: 1 };
    if (action.id === 芳华绽烬 && s.sequence >= 3)
      return { ...action, hits: [1603300901], node: 3, damageType: 'liberation' };
    if (action.id === 八千春秋 && s.sequence >= 5)
      return { ...action, hits: [1603600901], node: 6, damageType: 'intro' };
    if ((action.id === 一日花 || action.id === 永生花) && s.sequence >= 2)
      return { ...action, hits: [1603014901], node: 7, damageType: 'basic' };
    if (action.id === 缠绕 && action.outro)
      return {
        ...action,
        outro: {
          ...action.outro,
          attackMultiplier: s.sequence >= 5 ? 5.5311 : 3.2924,
          damageId: s.sequence >= 5 ? 1603602901 : 1603602001,
          ...(s.states.has(延奏强化)
            ? {
                extraHit: {
                  attackMultiplier: s.sequence >= 5 ? 7.7115 : 4.5902,
                  damageId: s.sequence >= 5 ? 1603602904 : 1603602004,
                },
              }
            : {}),
        },
      };
    if (
      action.damageType &&
      action.node === 2 &&
      action.input !== 'resonanceSkill' &&
      action.id !== 旋舞 &&
      airborne(s)
    )
      return { ...action, staminaCost: 5 };
    return action;
  },
  modifiers(action, s) {
    return [
      ...(s.passives.has('温床') ? [{ source: '温床', stat: 'havocBonus' as const, value: 0.15 }] : []),
      ...(s.passives.has('侵占') && action.damageType === 'basic'
        ? [{ source: '侵占', stat: 'basicBonus' as const, value: 0.15 }]
        : []),
      ...(budding(s) && s.sequence >= 3
        ? [{ source: '一根荆棘胜过千颗花种', stat: 'attackPercent' as const, value: 0.58 }]
        : []),
    ];
  },
  hitRateScale(action, s) {
    if (!action.costPerHit) return;
    return {
      multiplier: budding(s) ? 1.5 + value(s, 酣梦) * 0.05 + (s.sequence >= 6 ? 1.5 : 0) : 1,
      confidence:
        (budding(s) && (s.resources[蕊].confidence === 'estimated' || s.resources[酣梦].confidence === 'estimated')) ||
        (s.states.has(延奏强化) && value(s, 蕊) === 0 && s.resources[蕊].confidence === 'estimated')
          ? 'estimated'
          : 'confirmed',
    };
  },
  hitEnergyScale(action, s) {
    if (!action.costPerHit) return;
    return {
      multiplier: budding(s) ? 0 : value(s, 蕊) > 0 ? 1.5 : 1,
      confidence: s.resources[蕊].confidence,
    };
  },
  onHit(action, s, _index, consumed = 0) {
    if (!action.costPerHit || consumed === 0) return {};
    if (budding(s)) return value(s, 蕊) === 0 ? clearDream(s) : {};
    const progress = value(s, 蕾进度) + consumed;
    const layers = Math.floor(progress / 10);
    return {
      costs: [gain(蕾进度, value(s, 蕾进度))],
      gains: [
        { ...gain(蕾进度, progress % 10), estimate: estimated },
        { ...gain(蕾, layers), estimate: estimated },
      ],
      ...(layers > 0 ? { states: [{ name: 蕾, seconds: 15 }] } : {}),
    };
  },
  onCast(action, s) {
    if (action.id === 一日花 || action.id === 永生花) {
      const layers = action.id === 永生花 ? 10 : value(s, 蕾);
      return {
        costs: [gain(蕾, value(s, 蕾)), gain(蕾进度, value(s, 蕾进度)), gain(酣梦, value(s, 酣梦))],
        gains: [
          gain(蕊, action.id === 一日花 ? 100 : 50),
          {
            ...gain(酣梦, layers),
            ...(action.id === 一日花 && s.resources[蕾].confidence === 'estimated' ? { estimate: estimated } : {}),
          },
        ],
        removeStates: [蕾, ...(action.id === 永生花 ? [花期] : [])],
        states: [
          { name: 含苞, seconds: 15 },
          { name: 延奏强化 },
          ...(action.id === 一日花 && s.sequence >= 6 ? [{ name: 花期, seconds: 15 }] : []),
        ],
      };
    }
    if (action.id === 八千春秋 && s.sequence >= 1 && !s.cooldowns.has('在无人知晓的秘密小径'))
      return {
        buffs: [{ source: '在无人知晓的秘密小径', stat: 'critDamage', value: 0.28, seconds: 18, scope: 'self' }],
        cooldowns: [{ group: '在无人知晓的秘密小径', seconds: 25 }],
      };
    return {};
  },
  onFinish(action, s) {
    if (action.swap === 'out')
      return {
        ...clearDream(s),
        removeStates: [含苞, ...(action.handover ? [延奏强化, 空中] : [])],
      };
    if (action.id === 八千春秋)
      return {
        states: [{ name: 空中 }],
        buffs:
          s.sequence >= 4
            ? [{ source: '它的根茎持续到永恒中', stat: 'basicBonus', value: 0.25, seconds: 30, scope: 'team' }]
            : [],
      };
    if ([一日花, 永生花, 修枝, '起跳'].includes(action.id)) return { states: [{ name: 空中 }] };
    if ([黯蕊猎心, 旋舞, '控物'].includes(action.id)) return { removeStates: [盛绽, 空中] };
    if ([芳华绽烬, '落地', '空中攻击', '空中切入', 白椿[4]].includes(action.id)) return { removeStates: [空中] };
    return {};
  },
  onExpiryEffect(name, s) {
    if (name === 含苞) return { costs: [gain(酣梦, value(s, 酣梦))] };
    if (name === 蕾) return { costs: [gain(蕾, value(s, 蕾)), gain(蕾进度, value(s, 蕾进度))] };
  },
};
