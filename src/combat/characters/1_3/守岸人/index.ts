import type { Action, CharacterModel, Gain, State } from '../../../engine/model.ts';
import type { Buff, FollowUp, Healing, Support } from '../../../engine/support.ts';
import { hitEnergy, healing } from './data.ts';

const ground = ['一', '二', '三', '四'].map(n => `普攻第${n}段`);
const data = '实论数据';
const computation = '演算数据';
const core = '坍缩核';
const field = '浅析星域';
const deep = '深潜星域';
const gold = '解限星域';
const used = '洞悉已用';
const flight = '解限状态';
const air = '空中';
const spendData = { resource: data, amount: 5 };
const gainData = (amount: number) => ({ resource: data, amount });
const plunge = { node: 1, damageType: 'basic', hits: [1505202001], staminaCost: 30, gainOnHit: gainData(1) } as const;
const fullPlungeEstimate = {
  source: '守岸人满实论数据空中切入（暂按普通下落）',
  method: 'shorekeeper_full_plunge',
  mayConsumeAll: true,
} as const;
const butterfly: FollowUp = { source: '耀星·蝶', node: 7, damageType: 'basic', damageId: 1505009980, hitEnergy: true };
const butterflies = (count: number) => Array.from({ length: count }, () => butterfly);
const basicHits = [[1505001002], [1505002002, 1505002004], [1505003001, 1505003001, 1505003003], [1505004001]];
const actions: Action[] = [
  ...basicHits.map(
    (hits, i): Action => ({
      id: ground[i],
      input: 'basicAttack',
      node: 1,
      damageType: 'basic',
      hits,
      gainOnHit: gainData(i === 2 ? 2 : 1),
    }),
  ),
  {
    id: '切入',
    input: 'swapIn',
    swap: 'in',
    node: 1,
    damageType: 'basic',
    hits: basicHits[0],
    gainOnHit: {
      ...gainData(1),
      estimate: { source: '守岸人常态普攻第一段（地面普通切入暂按同段处理）', method: 'shorekeeper_swap' },
    },
  },
  {
    ...plunge,
    id: '空中切入',
    input: 'swapIn',
    swap: 'in',
    explicitVariant: true,
    gainOnHit: { ...plunge.gainOnHit, estimate: fullPlungeEstimate },
  },
  { id: '启迪', input: 'intro', swap: 'in', node: 6, damageType: 'resonanceSkill', hits: Array(5).fill(1505505002) },
  {
    id: '洞悉',
    input: 'intro',
    swap: 'in',
    node: 6,
    damageType: 'liberation',
    attribute: 'maxHp',
    critical: true,
    hits: Array(3).fill(1505505001),
  },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: '双联合相', input: 'swapOut', swap: 'out', handover: true, explicitVariant: true, hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
  {
    id: '闪避反击',
    input: 'basicAttack',
    counter: true,
    node: 1,
    damageType: 'basic',
    hits: [1505012002, 1505012004],
    gainOnHit: gainData(1),
  },
  { id: '起跳', input: 'jump', hits: [], enter: air },
  { id: '落地', input: 'land', hits: [], consumeState: air },
  {
    ...plunge,
    id: '空中攻击',
    input: 'basicAttack',
    explicitVariant: true,
    selectionResource: data,
    consumeState: air,
  },
  {
    id: '衍变',
    input: 'basicAttack',
    explicitVariant: true,
    node: 7,
    damageType: 'basic',
    hits: [1505202002],
    staminaCost: 30,
    cost: spendData,
    selectionResource: data,
    consumeState: air,
  },
  {
    id: '演绎',
    input: 'heavyAttack',
    node: 7,
    damageType: 'heavy',
    hits: Array(5).fill(1505211001),
    staminaCost: 25,
    cost: spendData,
    selectionResource: data,
  },
  {
    id: '进入解限状态',
    input: 'heavyAttack',
    hits: [],
    staminaCost: 25,
    enter: flight,
    gain: { resource: computation, amount: 1 },
    preparation: true,
    selectionResource: data,
  },
  {
    id: '积蓄演算数据',
    input: 'heavyAttack',
    explicitVariant: true,
    hits: [],
    staminaCost: 25,
    gain: { resource: computation, amount: 1 },
    preparation: true,
  },
  { id: '解除解限状态', input: 'basicAttack', node: 1, damageType: 'heavy', hits: [1505201001] },
  {
    id: '混沌理论',
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: Array(5).fill(1505301990),
    cooldown: 'resonanceSkill',
    cooldownSeconds: 16,
  },
  {
    id: '终末回环',
    input: 'liberation',
    hits: [],
    cost: { resource: 'resonance', amount: 175 },
    cooldown: 'liberation',
    cooldownSeconds: 25,
  },
];
const fieldSeconds = (state: State) => (state.sequence >= 1 ? 40 : 30);
const fieldStates = [field, deep, gold, used];
const fieldBuff = (source: string, stat: Buff['stat'], value: number, state: State): Buff => ({
  source,
  stat,
  value,
  scope: 'team',
  untilState: field,
  seconds: fieldSeconds(state),
});
function upgrade(state: State): Support | undefined {
  if (!state.states.has(field) || state.states.has(gold)) return;
  const efficiency = state.energyRegen ?? 1;
  const next = state.states.has(deep) ? gold : deep;
  return {
    states: [{ name: next }],
    buffs: [
      fieldBuff(deep, 'critRate', Math.min(0.125, efficiency * 0.05), state),
      ...(next === gold ? [fieldBuff(gold, 'critDamage', Math.min(0.25, efficiency * 0.1), state)] : []),
    ],
  };
}
function addCores(state: State, count: number, estimate?: Gain['estimate']): Support {
  const overflow = Math.max(0, state.resources[core].value + count - 5);
  return { gains: [{ resource: core, amount: count, estimate }], hits: butterflies(overflow) };
}
function releaseFlight(state: State, damage: boolean): Support {
  const count = state.resources[computation].value;
  const effect = addCores(state, count);
  const hit: FollowUp = { source: '解除解限状态', node: 1, damageType: 'heavy', damageId: 1505201001, hitEnergy: true };
  return {
    costs: [{ resource: computation, amount: count }],
    gains: [gainData(count), ...(effect.gains ?? [])],
    removeStates: [flight],
    states: [{ name: air }],
    hits: [...(damage ? [hit] : []), ...(effect.hits ?? [])],
  };
}
const heal = (source: string, node: number, target: Healing['target']): Healing => ({
  source,
  node,
  target,
  attribute: 'maxHp',
  rates: healing[source],
});
export const shorekeeper: CharacterModel = {
  id: 1505,
  version: '2',
  dataVersion: '3.8',
  actions,
  hitEnergy,
  resources: { [data]: 5, [computation]: 5, [core]: 5, resonance: 175 },
  passives: ['死生流溢', '自我引力'],
  passiveCooldowns: [],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  expiringResources: [core],
  derivedStates: [deep, gold, used, '星域治疗', '自我引力', '自我引力·漂泊者'],
  expiryAction(name) {
    return name === flight ? '解除解限状态' : undefined;
  },
  onExpiry(name) {
    return name === core ? butterflies(1) : [];
  },
  onExpiryEffect(name) {
    return name === field ? { removeStates: [deep, gold, used] } : undefined;
  },
  onPartyIntro: upgrade,
  adjustAction(action, state) {
    // Use the gauge before impact. A normal plunge that fills the fifth segment is unambiguous.
    if (action.id === '空中切入' && state.resources[data].value < 5) return { ...action, gainOnHit: plunge.gainOnHit };
    if (action.id === '洞悉' && action.damageType && state.sequence >= 6)
      return {
        ...action,
        hits: Array(3).fill(1505505011),
        modifiers: [{ source: '我所驶向的新世界', stat: 'critDamage', value: 5 }],
      };
    return action;
  },
  onCast(action, state) {
    if (action.id === '终末回环') {
      const seconds = fieldSeconds(state);
      const buffs: Buff[] = [];
      if (state.sequence >= 2) buffs.push(fieldBuff(field, 'attackPercent', 0.4, state));
      if (state.passives.has('自我引力')) {
        buffs.push({ ...fieldBuff('自我引力', 'energyRegen', 0.1, state), scope: 'self' });
        buffs.push({
          ...fieldBuff('自我引力·漂泊者', 'energyRegen', 0.1, state),
          characters: [1309, 1310, 1406, 1408, 1501, 1502, 1604, 1605],
        });
      }
      return {
        removeStates: fieldStates,
        states: [{ name: field, seconds }],
        buffs,
        heals: [heal('终末回环', 3, 'active')],
        periodicHealing: [
          {
            state: '星域治疗',
            untilState: field,
            count: Math.ceil(seconds / 3) - 1,
            interval: 3,
            heal: heal('终末回环', 3, 'active'),
          },
        ],
      };
    }
    if (action.id === '洞悉') {
      return {
        ...(state.sequence >= 1 ? { states: [{ name: used }] } : { removeStates: fieldStates }),
        heals: [heal('洞悉', 6, 'team')],
      };
    }
    const exiting = state.states.has(flight) && !['进入解限状态', '积蓄演算数据'].includes(action.id);
    const effect = exiting ? releaseFlight(state, action.id !== '解除解限状态') : {};
    if (action.id === '双联合相')
      return {
        ...effect,
        buffs: [{ source: '双联合相', scope: 'team', stat: 'amplification', value: 0.15, seconds: 30 }],
      };
    if (action.id === '混沌理论')
      return { ...effect, heals: [{ ...heal('混沌理论', 2, 'team'), bonus: state.sequence >= 4 ? 0.7 : 0 }] };
    if (action.id === '启迪') return { ...upgrade(state), heals: [heal('启迪', 6, 'team')] };
    return effect;
  },
  onFinish(action, state) {
    if (action.id === '演绎' || action.id === '衍变')
      return {
        costs: [{ resource: core, amount: state.resources[core].value }],
        hits: butterflies(state.resources[core].value),
      };
    const stage = ground.indexOf(action.id);
    if (stage >= 0) return addCores(state, stage === 1 ? 2 : 1);
    if (action.id === '空中切入') return addCores(state, 1, action.gainOnHit?.estimate);
    if (['切入', '空中攻击', '闪避反击'].includes(action.id)) return addCores(state, 1);
    if (action.swap === 'out') return { removeStates: [air] };
    if (action.id === '混沌理论') return { removeStates: [air] };
    return {};
  },
  validInitialState(state) {
    return (
      (state.active || state.states.size === 0) &&
      [...state.states].every(name => name === air || name === flight) &&
      !(state.states.has(air) && state.states.has(flight)) &&
      [data, computation, core].every(name => Number.isInteger(state.resources[name].value)) &&
      state.states.has(flight) === state.resources[computation].value > 0
    );
  },
  airborne: state => state.states.has(air) || state.states.has(flight),
  check(id, state) {
    const flying = state.states.has(flight);
    const airborne = state.states.has(air);
    if (id === '积蓄演算数据' && (!flying || state.resources[computation].value === 5))
      return { type: 'not_applicable' };
    if (id === '解除解限状态' && !flying) return { type: 'not_applicable' };
    if (['空中攻击', '衍变'].includes(id)) {
      if (flying) return { type: 'pending_state', state: flight };
      if (!airborne && state.previous !== '混沌理论') return { type: 'grounded' };
      const next = state.resources[data].value === 5 ? '衍变' : '空中攻击';
      if (id !== next) return { type: 'replaced', by: next };
    }
    if (id === '落地' && !airborne) return { type: 'grounded' };
    if ((airborne || flying) && ['进入解限状态', '演绎', '起跳', '终末回环'].includes(id)) return { type: 'airborne' };
  },
  resolve(state) {
    const { previous, resources, states } = state;
    const full = resources[data].value === 5;
    const flying = states.has(flight);
    const next = ['混沌理论', '空中攻击', '衍变', '切入', '空中切入'].includes(previous ?? '')
      ? 1
      : previous === '闪避反击'
        ? 2
        : (ground.indexOf(previous ?? '') + 1) % 4;
    return {
      basicAttack: flying
        ? '解除解限状态'
        : states.has(air)
          ? full
            ? '衍变'
            : '空中攻击'
          : previous === 'dodgeSuccess'
            ? '闪避反击'
            : ground[next],
      heavyAttack: flying ? '积蓄演算数据' : full ? '演绎' : '进入解限状态',
      resonanceSkill: '混沌理论',
      liberation: '终末回环',
      intro: states.has(gold) && !states.has(used) ? '洞悉' : '启迪',
      swapIn: '切入',
      swapOut: '切出',
      jump: '起跳',
      land: '落地',
      dodge: '闪避',
    };
  },
};
