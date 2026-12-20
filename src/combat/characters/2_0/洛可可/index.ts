import type { Action, CharacterModel, Gain, Modifier, State } from '../../../engine/model.ts';
import type { Buff, Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 想象力 = '想象力';
const 飞跃幻想 = '飞跃幻想';
const 空中 = '空中';
const 空闪 = '空中闪避已用';
const 蓄力 = '重击蓄力';
const 二段 = '幻想照进现实第二段可用';
const 三段 = '幻想照进现实第三段可用';
const 构筑 = '构筑现实可用';
const 切回 = '飞跃幻想切回窗口';
const 战技 = '高难度设计';
const 解放 = '即兴喜剧，开场';
const 变奏 = '佩洛，来帮忙';
const 延奏 = '掌声鼓励';
const 沉浸 = '沉浸式演出';
const 珍奇箱 = '无尽引力珍奇箱';
const 二链 = '海萤石闪烁着微弱光芒';
const 三链 = '用心观察，以手丈量';
const 四链 = '千万“奇藏”于箱中汇聚';
const 六链 = '飞吧，乘着金色的翅膀';
const 二链层数 = '海萤石层数';
const 普攻 = [...'一二三四'].map(n => `普攻第${n}段`);
const 幻想 = [...'一二三'].map(n => `普攻·幻想照进现实第${n}段`);
const 构筑现实 = '普攻·构筑现实';
const 取消重击 = '重击·闪避取消';
const 取消战技 = '高难度设计·闪避取消';
const 取消幻想 = '幻想照进现实·闪避取消';
const 取消重击解放 = '重击·解放取消';
const 蓄力动作 = [0.5, 1, 1.5, 2].map(seconds => `重击蓄力${seconds}秒`);
const value = (s: State, gauge = 想象力) => s.resources[gauge].value;
const airborne = (s: State) => s.states.has(空中);
const flying = (s: State) => s.states.has(飞跃幻想);
const gain = (amount: number): Gain => ({ resource: 想象力, amount });
const gauge = (amount: number): Gain => ({
  ...gain(amount),
  estimate: {
    source: 'https://wikiwiki.jp/w-w/ロココ#forte_circuit',
    method: 'gauge_reading',
  },
});
const flyingStates = [空中, 飞跃幻想, 二段, 三段, 构筑, 空闪];
const grounded: Support = { removeStates: [...flyingStates, 切回, 蓄力] };
const takeoff: Support = {
  states: [{ name: 空中 }, { name: 飞跃幻想 }],
  removeStates: [二段, 三段, 构筑, 蓄力, 切回, 空闪],
};
const buff = (
  source: string,
  stat: Modifier['stat'],
  value: number,
  seconds: number,
  scope: Buff['scope'] = 'self',
): Buff => ({ source, stat, value, seconds, scope });
type DamageAction = Extract<Action, { node: number }>;
const basic = (id: string, hits: readonly number[], amount: number): DamageAction => ({
  id,
  input: 'basicAttack',
  node: 1,
  damageType: 'basic',
  hits,
  gainOnHit: gauge(amount),
});
const skill: DamageAction = {
  id: 战技,
  input: 'resonanceSkill',
  node: 2,
  damageType: 'resonanceSkill',
  hits: Array.from({ length: 8 }, () => 1606009001),
  cooldown: 'resonanceSkill',
  cooldownSeconds: 10,
  gain: gain(100),
};
const normalHeavy: DamageAction = {
  id: '重击',
  input: 'heavyAttack',
  node: 1,
  damageType: 'heavy',
  hits: [1606006001],
  staminaCost: 10,
  gainOnHit: gain(100),
  selectionResource: 想象力,
};
const actions: Action[] = [
  basic(普攻[0], [1606001001], 19),
  basic(普攻[1], [1606002001, 1606002001, 1606002001], 33),
  basic(普攻[2], [1606003001, 1606003001, 1606003003], 49),
  { ...basic(普攻[3], [1606004002, 1606004002], 100), gainOnHit: gain(100) },
  { ...basic('闪避反击', [1606002005, 1606002005, 1606002005], 39), counter: true },
  { ...basic('空中攻击', [1606015001], 38), staminaCost: 30 },
  normalHeavy,
  ...蓄力动作.map(
    (id, i): Action => ({
      id,
      input: 'heavyAttack',
      explicitVariant: true,
      preparation: true,
      hits: [],
      gain: gain((i + 1) * 50),
      staminaCost: (i + 1) * 7.5,
      staminaCostAllowExhaustion: true,
      enter: 蓄力,
    }),
  ),
  { id: 取消重击, input: 'heavyAttack', hits: [], explicitVariant: true, staminaCost: 10, selectionResource: 想象力 },
  { id: 取消重击解放, input: 'heavyAttack', hits: [], explicitVariant: true, staminaCost: 10 },
  skill,
  {
    id: 取消战技,
    input: 'resonanceSkill',
    hits: [],
    cooldown: skill.cooldown,
    cooldownSeconds: 10,
    gain: gain(100),
    explicitVariant: true,
  },
  ...幻想.map(
    (id, i): Action => ({
      id,
      input: 'basicAttack',
      node: 7,
      damageType: 'heavy',
      hits: [1606012001 + i],
      selectionResource: 想象力,
    }),
  ),
  { id: 取消幻想, input: 'basicAttack', explicitVariant: true, hits: [], selectionResource: 想象力 },
  { id: 构筑现实, input: 'basicAttack', node: 7, damageType: 'heavy', hits: [1606012013] },
  {
    id: 解放,
    input: 'liberation',
    node: 3,
    damageType: 'heavy',
    hits: [1606010001, 1606010001, 1606010001],
    cost: { resource: 'resonance', amount: 125 },
    cooldown: 'liberation',
    cooldownSeconds: 20,
  },
  { id: 变奏, input: 'intro', swap: 'in', node: 6, damageType: 'intro', hits: [1606024001], gain: gain(100) },
  { ...basic('切入', [1606002001, 1606002001, 1606002001], 33), input: 'swapIn', swap: 'in' },
  { ...basic('空中切入', [1606015001], 38), input: 'swapIn', swap: 'in', explicitVariant: true, staminaCost: 30 },
  { id: '飞跃幻想切回', input: 'swapIn', swap: 'in', explicitVariant: true, hits: [] },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: 延奏, input: 'swapOut', swap: 'out', hits: [], explicitVariant: true, handover: true },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
];

function nextForte(s: State) {
  if (s.states.has(构筑) && s.states.has(六链)) return 构筑现实;
  if (value(s) < 100) return '空中攻击';
  return s.states.has(三段) ? 幻想[2] : s.states.has(二段) ? 幻想[1] : 幻想[0];
}
function nextBasic(s: State) {
  if (flying(s)) return nextForte(s);
  if (airborne(s)) return '空中攻击';
  if (s.previous === 'dodgeSuccess') return '闪避反击';
  if (s.previous === 变奏) return 普攻[3];
  if (s.previous === '切入' || s.previous === '闪避反击') return 普攻[2];
  return 普攻[(普攻.indexOf(s.previous ?? '') + 1) % 4];
}
function isForte(id: string) {
  return 幻想.includes(id) || id === 取消幻想;
}
function skillCast(id: string) {
  return id === 战技 || id === 取消战技;
}
function heavyCast(id: string) {
  return ['重击', 取消重击, 取消重击解放].includes(id);
}

export const roccia: CharacterModel = {
  id: 1606,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  passives: [沉浸, 珍奇箱],
  passiveCooldowns: [],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  resources: { resonance: 125, [想象力]: 300, [二链层数]: 3 },
  derivedStates: [空中, 飞跃幻想, 蓄力, 二段, 三段, 构筑, 空闪],
  handoverTool: { passive: 珍奇箱, action: '珍奇箱', seconds: 14, element: 'havoc', damage: 100 },
  transfer: [
    { source: 延奏, stat: 'amplification', damageType: 'basic', value: 0.25, seconds: 14, untilSwap: true },
    { source: 延奏, stat: 'havocAmplification', value: 0.2, seconds: 14, untilSwap: true },
  ],
  actions,
  airborne,
  validInitialState(s) {
    return (
      [...s.states].every(name => [...flyingStates, 切回, 蓄力, 四链, 六链].includes(name)) &&
      (!flying(s) || (airborne(s) && s.active)) &&
      (!s.states.has(空闪) || airborne(s) || s.states.has(切回)) &&
      (!s.states.has(蓄力) || (s.active && !airborne(s))) &&
      [二段, 三段, 构筑].filter(name => s.states.has(name)).length <= 1 &&
      (![二段, 三段, 构筑].some(name => s.states.has(name)) || flying(s) || s.states.has(切回)) &&
      (!s.states.has(构筑) || (s.sequence >= 6 && s.states.has(六链))) &&
      (!s.states.has(切回) || !s.active) &&
      (!s.states.has(四链) || s.sequence >= 4) &&
      (!s.states.has(六链) || s.sequence >= 6) &&
      value(s, 二链层数) === 0
    );
  },
  resolve(s) {
    return {
      basicAttack: nextBasic(s),
      heavyAttack: '重击',
      resonanceSkill: 战技,
      liberation: 解放,
      intro: 变奏,
      swapIn: airborne(s) ? '空中切入' : '切入',
      swapOut: '切出',
      jump: '起跳',
      land: '落地',
      dodge: '闪避',
    };
  },
  check(id, s) {
    if (id === '起跳' && airborne(s)) return { type: 'airborne' };
    if (id === '落地' && !airborne(s)) return { type: 'grounded' };
    if ((heavyCast(id) || 蓄力动作.includes(id) || skillCast(id) || id === 解放) && airborne(s))
      return { type: 'airborne' };
    if (蓄力动作.includes(id) && s.states.has(蓄力)) return { type: 'not_applicable' };
    if (id === 取消重击解放 && s.cooldowns.has('liberation')) return { type: 'cooldown', group: 'liberation' };
    if (((id === '闪避' && airborne(s)) || id === 取消幻想) && s.states.has(空闪)) return { type: 'not_applicable' };
    if (isForte(id) && (!flying(s) || s.states.has(构筑))) return { type: 'not_applicable' };
    if (isForte(id) && value(s) < 100)
      return { type: 'insufficient_resource', resource: 想象力, current: value(s), required: 100 };
    if (id === '飞跃幻想切回' && !s.states.has(切回)) return { type: 'not_applicable' };
  },
  adjustAction(action, s) {
    if (s.sequence >= 1 && skillCast(action.id)) return { ...action, extraGain: gain(100) };
    if (s.sequence >= 5 && action.id === '重击') return { ...normalHeavy, hits: [1606006002] };
    if (s.sequence >= 5 && action.id === 解放 && action.node === 3)
      return { ...action, hits: [1606010004, 1606010004, 1606010004] };
    if (幻想.includes(action.id) && action.node === 7 && s.states.has(四链))
      return { ...action, hits: [1606012010 + 幻想.indexOf(action.id)] };
    return action;
  },
  onCast(action, s) {
    const effect: Support = {};
    const buffs: Buff[] = [];
    if ((heavyCast(action.id) || skillCast(action.id)) && s.passives.has(沉浸))
      buffs.push(buff(沉浸, 'attackPercent', 0.2, 12));
    if (skillCast(action.id)) {
      effect.states = [...(takeoff.states ?? []), ...(s.sequence >= 4 ? [{ name: 四链, seconds: 12 }] : [])];
      effect.removeStates = takeoff.removeStates;
      if (action.id === 取消战技) effect.states.push({ name: 空闪 });
    }
    if (action.id === 变奏 && s.sequence >= 3)
      buffs.push(buff(三链, 'critRate', 0.1, 15), buff(三链, 'critDamage', 0.3, 15));
    if (isForte(action.id) && s.sequence >= 2) {
      const stacks = Math.min(3, value(s, 二链层数) + 1);
      effect.gains = [{ resource: 二链层数, amount: 1 }];
      effect.states = [{ name: 二链, seconds: 30 }];
      buffs.push(buff(二链, 'havocBonus', [0, 0.1, 0.2, 0.4][stacks], 30, 'team'));
    }
    if (action.id === 解放) {
      const flat = Math.min(200, Math.max(0, Math.floor((s.critRate - 0.5) * 1000 + 1e-8)));
      if (flat) {
        buffs.push(buff(解放, 'attackFlat', flat, 30, 'team'));
        effect.states = [{ name: 解放, seconds: 30 }];
      } else effect.removeStates = [解放];
      if (s.sequence >= 6) effect.states = [...(effect.states ?? []), { name: 六链, seconds: 12 }];
    }
    if (buffs.length) effect.buffs = buffs;
    return effect;
  },
  onHit(action, s) {
    if (action.id === '重击' && value(s) >= 100) return takeoff;
    if (幻想.includes(action.id)) return { costs: [gain(100)] };
    return {};
  },
  modifiers(action, s) {
    if (action.node === 7 && s.states.has(六链) && !s.states.has(构筑))
      return [{ source: 六链, stat: 'defenseIgnore', value: 0.6 }];
    return [];
  },
  onFinish(action, s) {
    if (skillCast(action.id)) return {};
    if (action.id === 取消重击 && value(s) >= 100)
      return {
        ...takeoff,
        states: [...(takeoff.states ?? []), { name: 空闪 }],
      };
    if (action.id === 取消重击 || action.id === 取消重击解放) return grounded;
    if (action.id === '重击') return flying(s) ? {} : grounded;
    if (action.id === 构筑现实) return { removeStates: [空闪] };
    const index = 幻想.indexOf(action.id);
    if (index >= 0) {
      if (index === 2 && s.states.has(六链)) return { removeStates: [二段, 三段, 空闪], states: [{ name: 构筑 }] };
      if (index < 2 && value(s) >= 100)
        return { removeStates: [二段, 三段, 空闪], states: [{ name: index === 0 ? 二段 : 三段 }] };
      return grounded;
    }
    if (action.id === 取消幻想) return { states: [{ name: 空闪 }] };
    if (action.id === '飞跃幻想切回') return { removeStates: [切回], states: [{ name: 空中 }, { name: 飞跃幻想 }] };
    if (action.swap === 'out') {
      if (flying(s) && !action.handover) return { removeStates: [空中, 飞跃幻想, 蓄力], states: [{ name: 切回 }] };
      return grounded;
    }
    if (action.id === '起跳') return { states: [{ name: 空中 }], removeStates: [蓄力] };
    if (action.id === '闪避') return { removeStates: [蓄力], ...(airborne(s) && { states: [{ name: 空闪 }] }) };
    if (蓄力动作.includes(action.id)) return {};
    if (action.id === '落地' || action.id === 解放 || action.id === '空中攻击' || action.swap === 'in') return grounded;
    return { removeStates: [蓄力] };
  },
  onEchoFinish(inAir, s) {
    return inAir ? (flying(s) ? {} : { states: [{ name: 空中 }] }) : grounded;
  },
  onDodgeSuccess(s) {
    return { removeStates: [蓄力], ...(airborne(s) && { states: [{ name: 空闪 }] }) };
  },
  onDamageTaken() {
    return { removeStates: [蓄力] };
  },
  onExpiryEffect(name, s) {
    if (name === 二链) return { costs: [{ resource: 二链层数, amount: value(s, 二链层数) }] };
    if (name === 六链) return { removeStates: [构筑] };
    if (name === 切回) return { removeStates: [二段, 三段, 构筑, 空闪] };
  },
};
