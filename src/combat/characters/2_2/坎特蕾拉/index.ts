import type { Action, CharacterModel, RateScale, State } from '../../../engine/model.ts';
import type { FollowUp, Healing, Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 蜃境 = '蜃境状态';
const 空中 = '空中';
const 常态 = ['普攻第一段', '普攻第二段', '普攻第三段'];
const 蛰幻 = ['蛰幻第一段', '蛰幻第二段', '蛰幻第三段'];
const 连段 = ['蛰幻第二段可用', '蛰幻第三段可用'];
const 重击 = '重击';
const 浮潜 = '浮潜幻海';
const 空攻 = '空中攻击';
const 漩涡 = '暗涌漩涡';
const 反击 = '闪避反击';
const 掠影 = '掠影';
const 翩跹 = '翩跹';
const 幻梦 = '斑驳幻梦';
const 感知 = '感知汲取';
const 陷溺 = '陷溺';
const 弥漫 = '弥漫';
const 水母 = '织梦水母';
const 窗口 = '织梦水母·召唤窗口';
const 触发间隔 = '织梦水母·触发间隔';
const 召唤间隔 = '织梦水母·召唤间隔';
const 点水 = '点水';
const 逐浪 = '逐浪';
const 延奏 = '柔软触手';
const 六链 = '下坠、下坠……坠入更深的幻梦';
const 迷离 = (amount: number) => ({ resource: '迷离', amount });
const 颤栗 = (amount: number) => ({ resource: '颤栗', amount });
const 强化 = (s: State) => s.states.has(蜃境);
const airborne = (s: State) => s.states.has(空中);
const 上限 = (s: State) => (s.sequence >= 5 ? 26 : 21);
const 蛰幻倍率: RateScale = { multiplier: 1.8, confidence: 'confirmed' };
const 蛰幻命中 = (id: string) => 蛰幻.includes(id) || id === 漩涡 || id === 掠影;
const 强化阶段 = (s: State) => (s.states.has(连段[1]) ? 2 : s.states.has(连段[0]) ? 1 : 0);
const 技能 = [翩跹, 幻梦, 感知];

const actions: Action[] = [
  { id: 常态[0], input: 'basicAttack', node: 1, damageType: 'basic', hits: [1607001001] },
  {
    id: 常态[1],
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    hits: [1607002001, 1607002002, 1607002003, 1607002004],
  },
  {
    id: 常态[2],
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    hits: [1607003001, 1607003002],
    gainOnHit: 迷离(1),
  },
  { id: 重击, input: 'heavyAttack', node: 1, damageType: 'heavy', hits: [1607100001, 1607100002], staminaCost: 20 },
  {
    id: 浮潜,
    input: 'heavyAttack',
    node: 1,
    damageType: 'heavy',
    hits: [1607101001, 1607101002],
    selectionResource: '迷离',
  },
  { id: 空攻, input: 'basicAttack', node: 1, damageType: 'basic', hits: [1607102001, 1607102002], staminaCost: 30 },
  {
    id: 反击,
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    hits: [1607112001, 1607112002, 1607112003, 1607112004],
    counter: true,
  },
  { id: 蛰幻[0], input: 'basicAttack', node: 7, damageType: 'basic', hits: [1607011001, 1607011002, 1607011003] },
  { id: 蛰幻[1], input: 'basicAttack', node: 7, damageType: 'basic', hits: [1607012002, 1607012003] },
  { id: 蛰幻[2], input: 'basicAttack', node: 7, damageType: 'basic', hits: [1607013001] },
  { id: 漩涡, input: 'jump', node: 7, damageType: 'basic', hits: [1607102101, 1607102102], staminaCost: 30 },
  {
    id: 掠影,
    input: 'basicAttack',
    node: 7,
    damageType: 'basic',
    hits: [1607113001, 1607113002, 1607113003],
    counter: true,
  },
  {
    id: 翩跹,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: [1607201001, 1607201002],
    gain: 迷离(1),
    cooldown: 翩跹,
    cooldownSeconds: 6,
  },
  {
    id: 幻梦,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: [1607210011],
    echoCast: true,
    cooldown: 幻梦,
    cooldownSeconds: 12,
  },
  {
    id: 感知,
    input: 'resonanceSkill',
    node: 7,
    damageType: 'basic',
    hits: [1607014001, 1607014002],
    echoCast: true,
    circuitCast: true,
    cooldown: 感知,
    cooldownSeconds: 18,
    cost: 颤栗(3),
    selectionResource: '颤栗',
  },
  {
    id: 陷溺,
    input: 'liberation',
    node: 3,
    damageType: 'basic',
    hits: [1607301001],
    echoCast: true,
    cooldown: 'liberation',
    cooldownSeconds: 25,
    cost: { resource: 'resonance', amount: 125 },
    gain: 迷离(3),
  },
  {
    id: 点水,
    input: 'intro',
    swap: 'in',
    node: 6,
    damageType: 'intro',
    hits: [1607401001, 1607401002, 1607401003, 1607401004],
    gain: 迷离(1),
  },
  { id: 逐浪, input: 'intro', swap: 'in', node: 6, damageType: 'intro', hits: [1607401015], gain: 迷离(1) },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '切入', input: 'swapIn', swap: 'in', node: 1, damageType: 'basic', hits: [1607001001] },
  { id: '蜃境切入', input: 'swapIn', swap: 'in', hits: [] },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: 延奏, input: 'swapOut', swap: 'out', hits: [], handover: true, explicitVariant: true },
];

function basic(s: State): string {
  if (s.previous === 'dodgeSuccess') return 强化(s) ? 掠影 : 反击;
  if (强化(s)) return 蛰幻[强化阶段(s)];
  if (airborne(s)) return 空攻;
  if (s.previous === 点水 || s.previous === 反击) return 常态[2];
  if (s.previous === '切入') return 常态[1];
  return 常态[(常态.indexOf(s.previous ?? '') + 1) % 常态.length];
}

const heal = (source: string): Healing => ({ source, target: 'team' });
const coordinated = (
  source: string,
  node: number,
  damageType: 'basic' | 'intro',
  damageId: number,
  rateScale?: RateScale,
): FollowUp => ({
  source,
  node,
  damageType,
  damageId,
  coordinated: true,
  hitEnergy: true,
  ...(rateScale && { rateScale }),
});

export const cantarella: CharacterModel = {
  id: 1607,
  version: '1',
  dataVersion: '3.8',
  actions,
  hitEnergy,
  resources: { 迷离: 5, 颤栗: 3, resonance: 125, 织梦水母次数: 26, 织梦水母待召: 3 },
  resourceMax: (name, sequence) => (name === '织梦水母次数' ? (sequence >= 5 ? 26 : 21) : undefined),
  modeledSequences: [1, 2, 3, 4, 5, 6],
  passives: ['「药」', '「毒」'],
  passiveCooldowns: [],
  cooldownGroups: [翩跹, 幻梦, 感知, 触发间隔, 召唤间隔],
  derivedStates: 连段,
  validInitialState(s) {
    return (
      [...s.states].every(state => [蜃境, 空中, ...连段, 弥漫, 窗口].includes(state)) &&
      [s.resources.迷离, s.resources.颤栗, s.resources.织梦水母次数, s.resources.织梦水母待召].every(r =>
        Number.isInteger(r.value),
      ) &&
      (!强化(s) || s.resources.迷离.value > 0) &&
      (强化(s) || !连段.some(name => s.states.has(name))) &&
      连段.filter(name => s.states.has(name)).length <= 1 &&
      (s.active || !airborne(s)) &&
      (!s.states.has(窗口) || (s.states.has(弥漫) && s.resources.织梦水母待召.value > 0)) &&
      (!s.resources.织梦水母待召.value || s.states.has(窗口)) &&
      (!s.states.has(弥漫) || s.resources.织梦水母次数.value < 上限(s))
    );
  },
  airborne,
  resolve(s) {
    return {
      basicAttack: basic(s),
      heavyAttack: s.resources.迷离.value ? 浮潜 : 重击,
      resonanceSkill: !强化(s) ? 翩跹 : s.resources.颤栗.value === 3 && !s.cooldowns.has(感知) ? 感知 : 幻梦,
      liberation: 陷溺,
      intro: 强化(s) ? 逐浪 : 点水,
      swapIn: 强化(s) ? '蜃境切入' : '切入',
      swapOut: '切出',
      jump: 强化(s) ? 漩涡 : '起跳',
      land: '落地',
      dodge: '闪避',
    };
  },
  check(id, s) {
    if (id === 浮潜 && !s.resources.迷离.value)
      return { type: 'insufficient_resource', resource: '迷离', current: 0, required: 1 };
    if (id === 感知 && s.resources.颤栗.value < 3)
      return { type: 'insufficient_resource', resource: '颤栗', current: s.resources.颤栗.value, required: 3 };
    if ((id === 翩跹 || id === 重击 || id === '起跳') && airborne(s)) return { type: 'airborne' };
    if (id === '落地' && !airborne(s)) return { type: 'grounded' };
  },
  adjustAction(action, s) {
    if (蛰幻.includes(action.id) && airborne(s)) return { ...action, staminaCost: 5 };
    if (s.sequence >= 1 && action.node !== undefined) {
      if (action.id === 翩跹) return { ...action, hits: [1607201011, 1607201022] };
      if (action.id === 幻梦) return { ...action, hits: [1607210211] };
      if (action.id === 感知) return { ...action, hits: [1607014021, 1607014022] };
    }
    if (s.sequence >= 3 && action.id === 陷溺 && action.node !== undefined) return { ...action, hits: [1607301031] };
    return action;
  },
  onEchoCast(s) {
    if (s.passives.has('「毒」'))
      return {
        buffs: [{ source: '「毒」', stat: 'havocBonus', value: 0.06, maxStacks: 2, seconds: 10, scope: 'self' }],
      };
  },
  onCast(a, s) {
    if (技能.includes(a.id)) {
      return {
        ...(s.sequence >= 1 && { gains: [迷离(1)] }),
        ...(a.id === 感知 && { heals: [heal(感知)] }),
      };
    }
    if (a.id === 陷溺) {
      return {
        costs: [
          { resource: '织梦水母次数', amount: s.resources.织梦水母次数.value },
          { resource: '织梦水母待召', amount: s.resources.织梦水母待召.value },
        ],
        removeStates: [窗口],
        states: [{ name: 弥漫, seconds: 30 }],
        ...(s.sequence >= 6 && {
          buffs: [{ source: 六链, stat: 'defenseIgnore', value: 0.3, seconds: 10, scope: 'self' }],
        }),
      };
    }
    return {};
  },
  onHit(a, s, index) {
    if (index !== 0 || !蛰幻命中(a.id)) return {};
    const depleted = s.resources.迷离.value === 1;
    return {
      costs: [迷离(1)],
      gains: [颤栗(1)],
      heals: [heal(a.id)],
      ...(depleted && { removeStates: [蜃境, ...连段] }),
    };
  },
  hitRateScale(a, s) {
    if (s.sequence >= 6 && 蛰幻.includes(a.id)) return 蛰幻倍率;
  },
  markOnHit(a, s, index) {
    if (index !== a.hits.length - 1 || !(a.id === 幻梦 || a.id === 感知 || (a.id === 陷溺 && s.sequence >= 2))) return;
    return {
      source: '迷梦',
      seconds: 6.5,
      hit: { source: '惊醒', node: 2, damageType: 'basic', damageId: s.sequence >= 2 ? 1607210012 : 1607210002 },
      ...(s.sequence >= 6 && { protection: { source: '迷梦保护', seconds: 1.2 } }),
    };
  },
  onComplete(a, s) {
    if (a.id === 蛰幻[2])
      return Array.from({ length: 3 }, () =>
        coordinated(蛰幻[2], 7, 'basic', 1607013008, s.sequence >= 6 ? 蛰幻倍率 : undefined),
      );
    if (a.id === 逐浪) return [1607401011, 1607401012, 1607401013].map(id => coordinated(逐浪, 6, 'intro', id));
    return [];
  },
  onFinish(a, s) {
    const id = a.id;
    const effect: Support = {};
    if (id === 浮潜 || (id === 陷溺 && s.sequence >= 3)) {
      if (!强化(s)) effect.states = [{ name: 蜃境, seconds: 8 }];
      if (id === 浮潜) effect.states = [...(effect.states ?? []), { name: 空中 }];
    }
    if (id === 重击 || id === '起跳') effect.states = [{ name: 空中 }];
    if (id === 空攻 || id === 漩涡 || id === '落地' || a.swap) effect.removeStates = [空中];
    if (强化(s) && (蛰幻.includes(id) || id === 掠影 || id === 逐浪)) {
      const next = id === 掠影 ? 连段[0] : 连段[蛰幻.indexOf(id)];
      effect.removeStates = [...(effect.removeStates ?? []), ...连段];
      if (next) effect.states = [...(effect.states ?? []), { name: next }];
    }
    return effect;
  },
  onActiveDamage(s) {
    if (!s.states.has(弥漫) || s.cooldowns.has(触发间隔)) return;
    return {
      gains:
        s.resources.织梦水母待召.value < 3
          ? [{ resource: '织梦水母待召', amount: 3 - s.resources.织梦水母待召.value }]
          : [],
      states: [{ name: 窗口, seconds: 3 }],
      cooldowns: [{ group: 触发间隔, seconds: 1 }],
    };
  },
  delayedAttack: {
    state: 水母,
    tick(s) {
      if (
        !s.states.has(弥漫) ||
        !s.states.has(窗口) ||
        s.cooldowns.has(召唤间隔) ||
        !s.resources.织梦水母待召.value ||
        s.resources.织梦水母次数.value >= 上限(s)
      )
        return;
      const finish = s.resources.织梦水母次数.value + 1 === 上限(s);
      return {
        hits: [coordinated(水母, 3, 'basic', 1607301005)],
        effect: {
          gains: [{ resource: '织梦水母次数', amount: 1 }],
          costs: [{ resource: '织梦水母待召', amount: finish ? s.resources.织梦水母待召.value : 1 }],
          cooldowns: [{ group: 召唤间隔, seconds: 1 }],
          removeStates: [...(finish ? [弥漫] : []), ...(finish || s.resources.织梦水母待召.value === 1 ? [窗口] : [])],
        },
      };
    },
  },
  onExpiryEffect(name, s) {
    if (name === 蜃境) return { removeStates: 连段 };
    if (name === 弥漫 || name === 窗口)
      return { removeStates: [窗口], costs: [{ resource: '织梦水母待召', amount: s.resources.织梦水母待召.value }] };
  },
  transfer: [
    { source: 延奏, stat: 'havocAmplification', value: 0.2, seconds: 14, untilSwap: true },
    { source: 延奏, stat: 'amplification', damageType: 'resonanceSkill', value: 0.25, seconds: 14, untilSwap: true },
  ],
};
