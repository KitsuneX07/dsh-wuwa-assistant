import { FRAZZLE, type Action, type CharacterModel, type Modifier, type State } from '../../../engine/model.ts';
import type { FollowUp, Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 祈愿 = '祈愿';
const 福音 = '福音';
const 赦罪 = '赦罪';
const 告解 = '告解';
const 圣祷赦罪 = '圣祷赦罪';
const 显明告解 = '显明告解';
const 星辉 = '重击·星辉';
const 星辉窗口 = '星辉可用';
const 镜之环 = '镜之环';
const 环内 = '镜之环内';
const 传送窗口 = '镜之环·传送可用';
const 折射 = '镜之环·折射圣辉';
const 战技 = '追寻光芒之所';
const 传送 = '追寻光芒之所·传送';
const 解放 = '启明之誓愿';
const 延奏 = '倾听之心';
const 空中 = '空中';
const 飞行一次 = '空中重击一次';
const 飞行耗尽 = '空中重击耗尽';
const 普攻 = [...'一二三'].map(n => `普攻第${n}段`);
const 夏弥尔之星 = [...'一二三'].map(n => `夏弥尔之星第${n}段`);
const 普通反击 = '闪避反击';
const 环内反击 = '夏弥尔之星·闪避反击';
const 攻击 = (id: string, node: number, hits: readonly number[]): Action => ({
  id,
  input: 'basicAttack',
  node,
  damageType: 'basic',
  hits,
});
const 普攻动作 = [
  攻击(普攻[0], 1, [1506001010]),
  攻击(普攻[1], 1, [1506002010, 1506002020]),
  攻击(普攻[2], 1, Array(8).fill(1506003010)),
];
const 环内普攻动作 = [
  攻击(夏弥尔之星[0], 2, [1506004010]),
  攻击(夏弥尔之星[1], 2, Array(2).fill(1506005010)),
  攻击(夏弥尔之星[2], 2, Array(6).fill(1506006010)),
];

const 形态动作 = (id: string, input: 'heavyAttack' | 'resonanceSkill', damageId: number): Action => ({
  id,
  input,
  node: 7,
  damageType: input === 'heavyAttack' ? 'heavy' : 'resonanceSkill',
  hits: [damageId],
  cost: { resource: 祈愿, amount: 120 },
  gain: { resource: 福音, amount: 60 },
  explicitVariant: true,
});
const actions: Action[] = [
  ...普攻动作,
  ...环内普攻动作,
  { ...攻击(普通反击, 1, Array(8).fill(1506031010)), counter: true },
  { ...攻击(环内反击, 1, Array(6).fill(1506031020)), counter: true },
  { id: '重击', input: 'heavyAttack', node: 1, damageType: 'heavy', hits: Array(4).fill(1506011010), staminaCost: 25 },
  形态动作(圣祷赦罪, 'heavyAttack', 1506400000),
  形态动作(显明告解, 'resonanceSkill', 1506400010),
  {
    id: 星辉,
    input: 'heavyAttack',
    node: 7,
    damageType: 'heavy',
    hits: Array(3).fill(1506012010),
    cost: { resource: 福音, amount: 30 },
    staminaCost: 25,
    consumeState: 星辉窗口,
  },
  {
    id: 战技,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: [1506101010],
    cooldown: 'resonanceSkill',
    cooldownSeconds: 12,
  },
  {
    id: 传送,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: [1506101010],
    consumeState: 传送窗口,
  },
  {
    id: 解放,
    input: 'liberation',
    node: 3,
    damageType: 'liberation',
    hits: [1506202092],
    cooldown: 'liberation',
    cooldownSeconds: 25,
    cost: { resource: 'resonance', amount: 125 },
  },
  { id: '金色恩典', input: 'intro', swap: 'in', node: 6, damageType: 'intro', hits: [1506300010] },
  { ...普攻动作[0], id: '切入', input: 'swapIn', swap: 'in' },
  { ...环内普攻动作[0], id: '镜之环内切入', input: 'swapIn', swap: 'in' },
  { id: '星辉切回', input: 'swapIn', swap: 'in', hits: [] },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  {
    id: 延奏,
    input: 'swapOut',
    swap: 'out',
    handover: true,
    explicitVariant: true,
    hits: [],
    outro: { node: 8, count: 8, attackMultiplier: 0.6606, damageId: 1506201012 },
  },
  { ...攻击('空中攻击', 1, Array(2).fill(1506020010)), staminaCost: 30 },
  { id: '空中重击', input: 'heavyAttack', hits: [], staminaCost: 20 },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '闪避进入镜之环', input: 'dodge', explicitVariant: true, hits: [] },
  { id: '闪避离开镜之环', input: 'dodge', explicitVariant: true, hits: [] },
  { id: '钩索', input: 'jump', explicitVariant: true, hits: [] },
];

const inForm = (s: State) => s.states.has(赦罪) || s.states.has(告解);
const canChange = (s: State) => s.resources[祈愿].value === 120 && s.resources[福音].value === 0;
const canStar = (s: State) => s.states.has(星辉窗口) && s.resources[福音].value >= (s.states.has(赦罪) ? 15 : 30);
const basicCombo = (s: State) => (s.states.has(环内) ? 夏弥尔之星 : 普攻);
const isCombo = (id: string) => 普攻.includes(id) || 夏弥尔之星.includes(id);
const isCounter = (id: string) => id === 普通反击 || id === 环内反击;
const isBasic = (id: string) => isCombo(id) || isCounter(id) || id === '切入' || id === '镜之环内切入';
const nextBasic = (s: State) => {
  if (s.states.has(空中)) return '空中攻击';
  if (s.previous === 'dodgeSuccess') return s.states.has(环内) ? 环内反击 : 普通反击;
  const combo = basicCombo(s);
  if (s.previous === '切入' || s.previous === '镜之环内切入') return combo[1];
  return combo[(Math.max(普攻.indexOf(s.previous ?? ''), 夏弥尔之星.indexOf(s.previous ?? '')) + 1) % 3];
};
const 星辉倍率ID = (s: State) => (s.sequence < 3 ? 1506012010 : s.states.has(赦罪) ? 1506012011 : 1506012012);
const 星辉加深 = (s: State): Modifier[] =>
  s.states.has(赦罪) && s.debuffs.has(FRAZZLE) ? [{ source: '赦罪', stat: 'amplification', value: 2.56 }] : [];
const flightStates = [飞行一次, 飞行耗尽];

export const phoebe: CharacterModel = {
  id: 1506,
  version: '1',
  dataVersion: '3.8',
  modeledSequences: [1, 2, 3, 4, 5, 6],
  resources: { [祈愿]: 120, [福音]: 60, resonance: 125 },
  recharges: { [祈愿]: { group: 祈愿, amount: 5, seconds: 1 } },
  hitEnergy,
  actions,
  passives: ['临在', '启示'],
  passiveCooldowns: [],
  cooldownGroups: [折射],
  derivedStates: [赦罪, 告解],
  clearStatesOnEcho: [星辉窗口, 空中, ...flightStates],
  clearStatesOnDodgeSuccess: [星辉窗口, ...flightStates],
  validInitialState(s) {
    const allowed = [赦罪, 告解, 星辉窗口, 镜之环, 环内, 传送窗口, 空中, ...flightStates];
    return (
      [...s.states].every(name => allowed.includes(name)) &&
      !(s.states.has(赦罪) && s.states.has(告解)) &&
      (!s.resources[福音].value || inForm(s)) &&
      s.resources[福音].value % (s.states.has(赦罪) ? 15 : 30) === 0 &&
      (!s.states.has(星辉窗口) || s.resources[福音].value > 0) &&
      (!(s.states.has(环内) || s.states.has(传送窗口)) || s.states.has(镜之环)) &&
      (!flightStates.some(name => s.states.has(name)) || s.states.has(空中)) &&
      !(s.states.has(飞行一次) && s.states.has(飞行耗尽))
    );
  },
  airborne: s => s.states.has(空中),
  resolve(s) {
    const teleport = s.states.has(传送窗口) && s.cooldowns.has('resonanceSkill');
    return {
      basicAttack: nextBasic(s),
      heavyAttack: s.states.has(空中) ? '空中重击' : canStar(s) ? 星辉 : canChange(s) ? 圣祷赦罪 : '重击',
      resonanceSkill: teleport ? 传送 : 战技,
      liberation: 解放,
      intro: '金色恩典',
      swapIn: canStar(s) ? '星辉切回' : s.states.has(环内) ? '镜之环内切入' : '切入',
      swapOut: '切出',
      jump: '起跳',
      land: '落地',
      dodge: '闪避',
    };
  },
  check(id, s) {
    if (id === 圣祷赦罪 || id === 显明告解) {
      if (s.resources[福音].value > 0) return { type: 'not_applicable' };
      if (s.resources[祈愿].value < 120)
        return { type: 'insufficient_resource', resource: 祈愿, current: s.resources[祈愿].value, required: 120 };
    }
    if (id === '起跳' && s.states.has(空中)) return { type: 'airborne' };
    if (id === '落地' && !s.states.has(空中)) return { type: 'grounded' };
    if (['空中重击', '钩索'].includes(id) && !s.states.has(空中)) return { type: 'grounded' };
    if (id === '空中重击' && (s.states.has(飞行耗尽) || (s.states.has(飞行一次) && !s.passives.has('临在'))))
      return { type: 'not_applicable' };
    if ([战技, 传送, 解放, 圣祷赦罪, 显明告解, 星辉, '重击'].includes(id) && s.states.has(空中))
      return { type: 'airborne' };
    if (id === '闪避进入镜之环' && (!s.states.has(镜之环) || s.states.has(环内))) return { type: 'not_applicable' };
    if (id === '闪避离开镜之环' && !s.states.has(环内)) return { type: 'not_applicable' };
  },
  modifiers(_action, s) {
    return inForm(s) && s.passives.has('启示') ? [{ source: '启示', stat: 'spectroBonus', value: 0.12 }] : [];
  },
  adjustAction(action, s) {
    if (action.id === 星辉 && action.damageType) {
      return {
        ...action,
        hits: Array(3).fill(星辉倍率ID(s)),
        cost: { resource: 福音, amount: s.states.has(赦罪) ? 15 : 30 },
        modifiers: 星辉加深(s),
      };
    }
    if (action.id === 解放 && action.damageType) {
      const id = s.states.has(赦罪)
        ? s.sequence >= 1
          ? 1506202094
          : 1506202093
        : s.states.has(告解) && s.sequence >= 1
          ? 1506202095
          : 1506202092;
      return { ...action, hits: [id] };
    }
    if (action.id === 延奏 && action.outro && s.states.has(赦罪)) {
      return {
        ...action,
        outro: {
          ...action.outro,
          attackMultiplier: 2.345,
          damageId: 1506201011,
        },
        modifiers:
          s.sequence >= 2 && s.debuffs.has(FRAZZLE)
            ? [{ source: '泪水中飘摇的孤船', stat: 'amplification', value: 1.2 }]
            : [],
      };
    }
    return action;
  },
  onCast(action, s) {
    if (action.id === 圣祷赦罪 || action.id === 显明告解) {
      const yellow = action.id === 圣祷赦罪;
      return {
        removeStates: [yellow ? 告解 : 赦罪, 星辉窗口],
        states: [{ name: yellow ? 赦罪 : 告解 }],
        ...(yellow && { removeTargetModifiers: ['默祷'] }),
      };
    }
    if (action.id === '金色恩典' && s.sequence >= 5)
      return {
        buffs: [{ source: '向遥远光辉虔声祈祷', stat: 'spectroBonus', value: 0.12, seconds: 15, scope: 'self' }],
      };
    if (action.id === 战技 && s.sequence >= 6 && inForm(s))
      return {
        buffs: [{ source: '于静寂窗边啁啾歌唱', stat: 'attackPercent', value: 0.1, seconds: 20, scope: 'self' }],
      };
    return {};
  },
  onHit(action, s, index) {
    const effect: Support = {};
    if (action.id === 圣祷赦罪 || action.id === 显明告解) effect.frazzle = { stacks: 1 };
    if (action.id === 解放 && s.states.has(告解)) effect.frazzle = { stacks: s.sequence >= 1 ? 10 : 8 };
    if (action.id === 星辉 && s.states.has(告解) && index === action.hits.length - 1) effect.frazzle = { stacks: 5 };
    if (isBasic(action.id)) {
      if (s.sequence >= 4)
        effect.targetModifiers = [
          { source: '再次敲响振翅的钟声', stat: 'spectroResistance', value: -0.1, seconds: 30 },
        ];
      if (s.states.has(镜之环) && !s.states.has(环内) && !s.cooldowns.has(折射)) {
        effect.hits = [
          { source: 折射, node: 2, damageType: 'basic', damageId: 1506999990, hitEnergy: true },
          { source: 折射, node: 2, damageType: 'basic', damageId: 1506999990, hitEnergy: true, cooldown: 0.5 },
        ];
      }
    }
    return effect;
  },
  onComplete(action, s) {
    if (action.id !== 战技 || s.sequence < 6 || !inForm(s)) return [];
    return Array.from(
      { length: 3 },
      (): FollowUp => ({
        source: '于静寂窗边啁啾歌唱·星辉',
        node: 7,
        damageType: 'heavy',
        damageId: 星辉倍率ID(s),
        hitEnergy: true,
        modifiers: 星辉加深(s),
      }),
    );
  },
  onFinish(action, s) {
    const { id } = action;
    if (id === 战技)
      return {
        states: [
          { name: 镜之环, seconds: 30 },
          { name: 传送窗口, seconds: 12 },
        ],
        removeStates: [星辉窗口],
        ...(s.sequence >= 6 && s.states.has(告解) && { frazzle: { stacks: 5 } }),
      };
    if (id === 传送) return { states: [{ name: 环内 }], removeStates: [星辉窗口] };
    if (id === '闪避进入镜之环') return { states: [{ name: 环内 }], removeStates: [星辉窗口, ...flightStates] };
    if (id === '闪避离开镜之环') return { removeStates: [环内, 星辉窗口, ...flightStates] };
    if (id === 延奏)
      return {
        removeStates: [星辉窗口, 空中, ...flightStates],
        ...(s.states.has(告解) && {
          targetModifiers: [
            { source: '默祷', stat: 'spectroResistance', value: -0.1, seconds: 30 },
            {
              source: '默祷',
              stat: 'frazzleAmplification',
              value: s.sequence >= 2 ? 2.2 : 1,
              seconds: 30,
              nextIntervalMultiplier: 1.5,
            },
          ],
        }),
      };
    if ((id === 普攻[2] || id === 夏弥尔之星[2] || isCounter(id)) && s.resources[福音].value > 0)
      return { states: [{ name: 星辉窗口 }] };
    if (id === '切出' || id === '星辉切回') return { removeStates: [空中, ...flightStates] };
    if (id === '起跳') return { states: [{ name: 空中 }], removeStates: [星辉窗口, ...flightStates] };
    if (id === '空中重击')
      return s.states.has(飞行一次) || !s.passives.has('临在')
        ? { states: [{ name: 飞行耗尽 }], removeStates: [飞行一次, 星辉窗口] }
        : { states: [{ name: 飞行一次 }], removeStates: [星辉窗口] };
    if (id === '钩索' || id === '闪避') return { removeStates: [星辉窗口, ...flightStates] };
    if (id === '落地' || id === '空中攻击' || action.swap === 'in')
      return { removeStates: [空中, 星辉窗口, ...flightStates] };
    return { removeStates: [星辉窗口] };
  },
  onExpiryEffect(name) {
    if (name === 镜之环) return { removeStates: [环内, 传送窗口] };
    if (name === 空中) return { removeStates: flightStates };
  },
};
