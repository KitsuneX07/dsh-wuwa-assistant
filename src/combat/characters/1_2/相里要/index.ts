import type { Action, CharacterModel, Gain, State } from '../../../engine/model.ts';
import type { Buff } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const normal = '演算效能';
const superCapacity = '超算效能';
const cubes = '幻方';
const intuition = '洞见';
const air = '空中';
const revamp = '解裂重构';
const skill = '基本推衍';
const decipher = '应刃';
const divergence = '一相万殊';
const law = '万方法则';
const burst = '思维矩阵';
const outro = '链式';
const passive = '睿知';
const basicNames = [...'一二三四五'].map(n => `普攻第${n}段`);
const pivotNames = [...'一二三'].map(n => `枢机·勘破第${n}段`);
const repeat = (id: number, count: number) => Array<number>(count).fill(id);
const gain = (resource: string, amount: number): Gain => ({ resource, amount });
const capacity = (amount: number): Gain => ({
  ...gain(normal, amount),
  estimate: { source: 'https://www.taptap.cn/moment/584200891297435454', method: 'gauge_reading', mayBeHigher: true },
});
const baseHits = [
  [1305001001, 1305001002],
  [1305002001],
  [1305003001, 1305003002, 1305003003],
  [1305004001, 1305004002, 1305004003],
  [1305005001],
];
const pivotHits = [[1305011001], [1305012001, 1305012002, 1305012003, 1305012004], [1305013001, 1305013002]];
const normalAttack = (id: string, hits: number[], amount: number): Extract<Action, { node: number }> => ({
  id,
  input: 'basicAttack',
  node: 1,
  damageType: 'basic',
  hits,
  gainOnHit: capacity(amount),
});
const pivot = (id: string, hits: number[], amount: number): Extract<Action, { node: number }> => ({
  id,
  input: 'basicAttack',
  node: 3,
  damageType: 'basic',
  hits,
  gainOnHit: gain(superCapacity, amount),
});
const revampAction: Extract<Action, { node: number }> = {
  id: revamp,
  input: 'basicAttack',
  node: 7,
  damageType: 'liberation',
  hits: [1305044001, 1305044002, 1305044001, 1305044002, 1305044010, 1305044010],
  staminaCost: 30,
  gainOnHitWhile: { state: intuition, gain: gain(superCapacity, 3) },
};
const actions: Action[] = [
  ...basicNames.map((id, i) => normalAttack(id, baseHits[i], [10, 20, 10, 10, 20][i])),
  ...pivotNames.map((id, i) => pivot(id, pivotHits[i], [1, 2, 2][i])),
  { ...normalAttack('重击', [1305021001, 1305021002], 15), input: 'heavyAttack', damageType: 'heavy', staminaCost: 25 },
  { ...normalAttack('空中攻击', [1305043001], 15), staminaCost: 30 },
  { ...normalAttack('闪避反击', [1305020001], 25), counter: true },
  {
    id: '知无定形',
    input: 'basicAttack',
    node: 3,
    damageType: 'liberation',
    hits: [1305020011, 1305020011, 1305020012],
    counter: true,
    gainOnHit: gain(superCapacity, 2),
  },
  {
    id: skill,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: [1305051001],
    cooldown: 'resonanceSkill',
    cooldownSeconds: 5,
    gainOnHit: capacity(40),
    selectionResource: normal,
  },
  {
    id: decipher,
    input: 'resonanceSkill',
    node: 7,
    damageType: 'liberation',
    hits: [1305052001],
    cost: gain(normal, 100),
    selectionResource: normal,
  },
  {
    id: divergence,
    input: 'resonanceSkill',
    node: 3,
    damageType: 'resonanceSkill',
    hits: [1305031001, 1305031002, 1305031003, 1305031004, 1305031005],
    cooldown: '一相万殊',
    cooldownSeconds: 7,
    gain: gain(superCapacity, 2),
    selectionResource: superCapacity,
  },
  {
    id: law,
    input: 'resonanceSkill',
    node: 7,
    damageType: 'liberation',
    hits: [...repeat(1305053001, 4), 1305053002],
    cost: gain(superCapacity, 5),
    additionalCosts: [gain(cubes, 1)],
    selectionResource: superCapacity,
  },
  revampAction,
  {
    id: burst,
    input: 'liberation',
    node: 3,
    damageType: 'liberation',
    hits: [1305061001],
    cost: gain('resonance', 125),
    cooldown: 'liberation',
    cooldownSeconds: 25,
    enter: intuition,
    seconds: 24,
    gain: gain(cubes, 3),
  },
  { ...normalAttack('切入', baseHits[1], 20), input: 'swapIn', swap: 'in' },
  { ...pivot('洞见切入', pivotHits[1], 2), input: 'swapIn', swap: 'in' },
  { ...normalAttack('空中切入', [1305043001], 15), input: 'swapIn', swap: 'in', staminaCost: 30 },
  { ...revampAction, id: '解裂重构切入', input: 'swapIn', swap: 'in' },
  { id: '正理', input: 'intro', swap: 'in', node: 6, damageType: 'intro', hits: repeat(1305081001, 2) },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: outro, input: 'swapOut', swap: 'out', hits: [], handover: true, explicitVariant: true },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
];
const inIntuition = (s: State) => s.states.has(intuition);
const airborne = (s: State) => s.states.has(air);
function nextBasic(s: State) {
  if (s.states.has(revamp)) return revamp;
  if (airborne(s)) return '空中攻击';
  const empowered = inIntuition(s);
  if (s.previous === 'dodgeSuccess') return empowered ? '知无定形' : '闪避反击';
  const list = empowered ? pivotNames : basicNames;
  const previous = s.previous;
  if (previous === '切入' || previous === '洞见切入') return list[2];
  if (previous === '重击' || previous === '知无定形') return list[1];
  return list[(list.indexOf(previous ?? '') + 1) % list.length];
}
export const xiangliyao: CharacterModel = {
  id: 1305,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  passives: [passive, '潜心'],
  passiveCooldowns: [],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  resources: { resonance: 125, [normal]: 100, [superCapacity]: 5, [cubes]: 3, 邃古的遗墟次数: 5 },
  cooldownGroups: [outro],
  coordinatedOutro: {
    coordinated: false,
    source: outro,
    seconds: 8,
    cooldown: 2,
    count: 3,
    node: 8,
    damageType: 'basic',
    multiplier: sequence => (sequence >= 5 ? 4.5963 : 2.3763),
  },
  actions,
  airborne,
  clearStatesOnEcho: [air, revamp],
  clearStatesOnDodgeSuccess: [air, revamp],
  validInitialState: s =>
    [...s.states].every(name => [intuition, air, revamp, '邃古的遗墟'].includes(name)) &&
    (!s.states.has(revamp) || airborne(s)) &&
    (inIntuition(s)
      ? s.resources[cubes].value > 0
      : s.resources[cubes].value === 0 && s.resources[superCapacity].value === 0) &&
    (s.sequence >= 3 || !s.states.has('邃古的遗墟')) &&
    (s.states.has('邃古的遗墟') || s.resources.邃古的遗墟次数.value === 0) &&
    [normal, superCapacity, cubes, '邃古的遗墟次数'].every(name => Number.isInteger(s.resources[name].value)),
  resolve(s) {
    const empowered = inIntuition(s);
    const basic = nextBasic(s);
    return {
      basicAttack: basic,
      heavyAttack: empowered && !airborne(s) ? basic : '重击',
      resonanceSkill: empowered
        ? s.resources[superCapacity].value === 5
          ? law
          : divergence
        : s.resources[normal].value === 100
          ? decipher
          : skill,
      liberation: burst,
      dodge: '闪避',
      jump: '起跳',
      land: '落地',
      swapIn: s.states.has(revamp) ? '解裂重构切入' : airborne(s) ? '空中切入' : empowered ? '洞见切入' : '切入',
      swapOut: '切出',
      intro: '正理',
    };
  },
  check(id, s) {
    if (id === '落地' && !airborne(s)) return { type: 'grounded' };
    if (airborne(s) && ['重击', '起跳', skill, decipher, divergence, law].includes(id)) return { type: 'airborne' };
    if (id === burst && inIntuition(s)) return { type: 'pending_state', state: intuition };
  },
  adjustAction(action, s) {
    if (action.damageType && action.id === burst && s.sequence >= 5) return { ...action, hits: [1305061011] };
    if (action.damageType && action.id === law && s.sequence >= 1) {
      const enhanced = s.sequence >= 6;
      action = {
        ...action,
        hits: [
          ...repeat(enhanced ? 1305053011 : 1305053001, 4),
          enhanced ? 1305053021 : 1305053002,
          ...repeat(enhanced ? 1305053201 : 1305053101, 6),
        ],
      };
    }
    if (action.input === 'resonanceSkill' && s.states.has('邃古的遗墟') && s.resources.邃古的遗墟次数.value > 0)
      return { ...action, modifiers: [{ source: '邃古的遗墟', stat: 'damageBonus', value: 0.63 }] };
    return action;
  },
  onCast(action, s) {
    const isSkill = action.input === 'resonanceSkill';
    const buffs: Buff[] = [];
    if (isSkill && s.passives.has(passive))
      buffs.push({ source: passive, stat: 'electroBonus', value: 0.05, maxStacks: 4, seconds: 8, scope: 'self' });
    if ((isSkill || action.id === burst) && s.sequence >= 2)
      buffs.push({ source: '前人的行迹', stat: 'critDamage', value: 0.3, seconds: 8, scope: 'self' });
    if (action.id === burst && s.sequence >= 4)
      buffs.push({ source: '再塑的躯骸', stat: 'liberationBonus', value: 0.25, seconds: 30, scope: 'team' });
    return {
      buffs,
      ...(isSkill &&
        s.states.has('邃古的遗墟') &&
        s.resources.邃古的遗墟次数.value > 0 && { costs: [gain('邃古的遗墟次数', 1)] }),
    };
  },
  onFinish(action, s) {
    if (action.id === burst && s.sequence >= 3)
      return {
        states: [{ name: '邃古的遗墟', seconds: 24 }],
        gains: [gain('邃古的遗墟次数', 5)],
        removeStates: [air, revamp],
      };
    if (action.id === decipher || action.id === divergence) return { states: [{ name: air }, { name: revamp }] };
    if (action.id === law && s.resources[cubes].value === 0) return { removeStates: [intuition, air, revamp] };
    if (action.id === '起跳') return { states: [{ name: air }] };
    if ([revamp, '解裂重构切入', '空中切入', '空中攻击', '落地', '闪避', outro, burst, '正理'].includes(action.id))
      return { removeStates: [air, revamp] };
    return {};
  },
  onExpiryEffect(name, s) {
    if (name === '邃古的遗墟') return { costs: [gain('邃古的遗墟次数', s.resources.邃古的遗墟次数.value)] };
    if (name === intuition)
      return {
        costs: [gain(superCapacity, s.resources[superCapacity].value), gain(cubes, s.resources[cubes].value)],
        removeStates: [air, revamp],
      };
    return {};
  },
};
