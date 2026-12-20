import type { Action, CharacterModel, Gain, State } from '../../../engine/model.ts';
import type { Buff, Healing, PeriodicHealing } from '../../../engine/support.ts';
import { healing, hitEnergy } from './data.ts';

const pet = '忧昙';
const feather = '天籁';
const echo = '频隙回响';
const skill = '应急预案';
const liberation = '刹那合弥';
const intro = '覆雪流盈';
const outro = '命源输送';
const circuit = '念意';
const nonBasicGain: Gain = {
  resource: circuit,
  amount: 0,
  estimate: {
    source: 'https://xytgfm.wiki/character/%E7%99%BD%E8%8A%B7',
    method: 'baizhi_nonbasic',
    mayBeHigher: true,
  },
};
const basics = ['普攻第一段', '普攻第二段', '普攻第三段', '普攻第四段'];

const heal = (source: string, node: number): Healing => ({
  source,
  node,
  target: 'team',
  attribute: 'maxHp',
  rates: healing[source],
});
const healRatio = (source: string, ratio: number, target: Healing['target']): Healing => ({
  source,
  target,
  attribute: 'maxHp',
  ratio,
});
const actions: Action[] = [
  ...[[1103100101], [1103100201], Array<number>(7).fill(1103100301), [1103100401]].map(
    (hits, i): Action => ({
      id: basics[i],
      input: 'basicAttack',
      node: 1,
      damageType: 'basic',
      hits,
      gainOnHit: { resource: circuit, amount: 1 },
    }),
  ),
  // Wiki confirms the switch-in attack generates no circuit. Its damage ID remains provisional.
  { id: '切入', input: 'swapIn', swap: 'in', node: 1, damageType: 'basic', hits: [11030100503] },
  { id: '召唤忧昙', input: 'basicAttack', hits: [], enter: pet, preparation: true },
  { id: '共鸣技能·召唤忧昙', input: 'resonanceSkill', hits: [], enter: pet, preparation: true },
  {
    id: '重击',
    input: 'heavyAttack',
    node: 1,
    damageType: 'heavy',
    hits: [1103110001],
    selectionResource: circuit,
    hold: { min: 1, max: 64, damageId: 1103110001, finisherHits: 0 },
    staminaCost: 12.5,
    staminaPerExtraHit: 12.5,
  },
  {
    id: '空中攻击',
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    hits: [1103120001],
    staminaCost: 30,
    gainOnHit: nonBasicGain,
  },
  {
    id: '闪避反击',
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    hits: [1103100501],
    counter: true,
    gainOnHit: nonBasicGain,
  },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  {
    id: skill,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    attribute: 'maxHp',
    hits: [1103200012],
    cooldown: 'resonanceSkill',
    selectionResource: circuit,
  },
  {
    id: liberation,
    input: 'liberation',
    hits: [],
    cooldown: 'liberation',
    cost: { resource: 'resonance', amount: 175 },
    enter: echo,
  },
  { id: intro, input: 'intro', swap: 'in', node: 6, damageType: 'intro', hits: [1103160001], enter: pet },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: outro, input: 'swapOut', swap: 'out', hits: [], explicitVariant: true, handover: true },
];

const airborne = (state: State) => state.previous === '起跳';
const echoes = (state: State) => (state.sequence >= 4 ? 6 : 4);
const consumesCircuit = (action: Action) => action.id === skill || action.id === '重击';

export const baizhi: CharacterModel = {
  id: 1103,
  version: '1',
  dataVersion: '3.8',
  actions,
  hitEnergy,
  passives: ['泛音区间', '激策回馈'],
  passiveCooldowns: [],
  cooldownGroups: ['被回应的祈愿'],
  allyRevival: { source: '被回应的祈愿', sequence: 5, cooldown: 600 },
  modeledSequences: [1, 2, 3, 4, 5, 6],
  resources: { resonance: 175, 念意: 4 },
  validInitialState: state =>
    Number.isInteger(state.resources.念意.value) &&
    [...state.states].every(
      name => [pet, echo].includes(name) || (name === feather && state.passives.has('泛音区间')),
    ) &&
    (state.sequence >= 5 || !state.cooldowns.has('被回应的祈愿')),
  airborne,
  resolve(state) {
    const { previous } = state;
    const summoned = state.states.has(pet);
    return {
      basicAttack: airborne(state)
        ? '空中攻击'
        : previous === 'dodgeSuccess'
          ? '闪避反击'
          : !summoned
            ? '召唤忧昙'
            : basics[(basics.indexOf(previous ?? '') + 1) % 4],
      heavyAttack: '重击',
      resonanceSkill: summoned ? skill : '共鸣技能·召唤忧昙',
      liberation,
      intro,
      swapIn: '切入',
      swapOut: '切出',
      dodge: '闪避',
      jump: '起跳',
      land: '落地',
    };
  },
  check(id, state) {
    if (id === '落地' && !airborne(state)) return { type: 'grounded' };
    if (airborne(state) && ['重击', skill, '共鸣技能·召唤忧昙', liberation, '起跳'].includes(id))
      return { type: 'airborne' };
    if (id === '重击' && !state.states.has(pet)) return { type: 'pending_state', state: pet };
  },
  adjustAction(action, state) {
    if (action.id === liberation) return { ...action, seconds: echoes(state) * 2.5 };
    if (!consumesCircuit(action)) return action;
    const amount = state.resources.念意.value;
    return {
      ...action,
      cost: { resource: circuit, amount },
      ...((amount || state.resources.念意.confidence === 'estimated') && (action.id === '重击' || state.sequence >= 1)
        ? { castEnergy: { source: action.id === '重击' ? circuit : '极简与繁复', amount: amount * 2.5 } }
        : {}),
    };
  },
  onCast(action, state) {
    const buffs: Buff[] = [];
    const heals: Healing[] = [];
    const periodicHealing: PeriodicHealing[] = [];
    const states: { name: string; seconds?: number }[] = [];
    if (consumesCircuit(action)) {
      const spent = action.cost?.amount ?? 0;
      if (spent) periodicHealing.push({ state: '念意治疗', count: spent, interval: 2, heal: heal(circuit, 7) });
      if (action.id === skill) {
        if (state.sequence >= 2 && spent === 4) {
          buffs.push(
            { source: '沉默的冰原', scope: 'self', stat: 'glacioBonus', value: 0.15, seconds: 12 },
            { source: '沉默的冰原', scope: 'self', stat: 'healingBonus', value: 0.15, seconds: 12 },
          );
        }
        heals.push(heal(skill, 2));
        if (state.passives.has('泛音区间')) states.push({ name: feather, seconds: 15 });
      }
    }
    if (action.id === '切入' || action.id === '空中攻击' || action.id === '闪避反击' || action.id === liberation) {
      if (!state.states.has(pet)) states.push({ name: pet });
    }
    if (action.id === liberation) heals.push(heal(liberation, 3));
    if (action.id === intro && state.sequence >= 3) {
      buffs.push({ source: '真理的崇奉', scope: 'self', stat: 'hpPercent', value: 0.12, seconds: 10 });
    }
    if (action.id === outro)
      periodicHealing.push({
        state: '命源输送治疗',
        count: 10,
        interval: 3,
        heal: healRatio(outro, 0.0154, 'active'),
        buff: { source: outro, scope: 'recipient', stat: 'amplification', value: 0.15, seconds: 6 },
      });
    return { buffs, heals, states, periodicHealing };
  },
  onHit(action, state) {
    if (action.id === intro) return { heals: [heal(intro, 6)] };
    if (action.id === '重击' && state.passives.has('激策回馈'))
      return { heals: [healRatio('激策回馈', 0.0025, 'lowest')] };
    return {};
  },
  periodicDamage: [
    {
      state: echo,
      count: echoes,
      interval: 2.5,
      hit: state => ({
        source: echo,
        node: 3,
        damageType: 'liberation',
        damageId: 1103130001,
        attribute: 'maxHp',
        coordinated: true,
        hitEnergy: true,
        ...(state.sequence >= 4 && { rateBonus: 0.012 }),
        heal: {
          ...heal(echo, 3),
          ...(state.sequence >= 4 && {
            rates: healing[echo].map(([flat, ratio]) => [flat * 1.2, ratio * 1.2] as const),
          }),
        },
      }),
    },
  ],
  pickup(name, state) {
    if (name !== feather || !state.states.has(feather)) return;
    return {
      buffs: [
        { source: feather, scope: 'recipient', stat: 'attackPercent', value: 0.15, seconds: 20 },
        ...(state.sequence >= 6
          ? [{ source: '闻道者的觉悟', scope: 'team', stat: 'glacioBonus', value: 0.12, seconds: 20 } as const]
          : []),
      ],
    };
  },
};
