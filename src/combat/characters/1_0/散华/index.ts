import type { Action, CharacterModel, Modifier } from '../../../engine/model.ts';
import { hitEnergy } from './data.ts';
const gain = { resource: '透视', amount: 1 };
const basic = [...'一二三四五'].map(n => `普攻第${n}段`);
const ice = new Map([
  ['冰棘', 1102040003],
  ['冰棱', 1102020003],
  ['冰川', 1102030010],
]);
function bloom(name: string, sequence: number) {
  const damageId = ice.get(name);
  if (!damageId) return [];
  const buff =
    sequence >= 6 && name !== '冰棘'
      ? ({ source: '曙色天光', stat: 'attackPercent', scope: 'team', value: 0.1, seconds: 20, maxStacks: 2 } as const)
      : undefined;
  return [
    {
      buff,
      source: `冰绽·${name}`,
      consumeState: name,
      node: 7,
      damageId,
      damageType: 'resonanceSkill' as const,
      hitEnergy: true,
    },
  ];
}
function shatter({ states, sequence }: import('../../../engine/model.ts').State) {
  return [...states].flatMap(name => bloom(name, sequence));
}
const burst: Action = {
  id: '重击·爆裂',
  input: 'heavyAttack',
  explicitVariant: true,
  consumeState: '剑修五蕴',
  node: 7,
  damageType: 'heavy',
  hits: [1102011001, 1102011001],
  staminaCost: 25,
};
const dash = '重击·爆裂（冲刺中）';
const plunge = { node: 1, damageType: 'basic', hits: [1102007001], staminaCost: 30 } as const;
const basicHits = [[1102001001], [1102002001], Array(4).fill(1102003001), [1102004001, 1102004002], [1102005002]];
const actions: Action[] = [
  burst,
  { ...burst, id: dash, enter: '爆裂冲刺' },
  ...basicHits.map(
    (hits, i): Action => ({
      id: basic[i],
      input: 'basicAttack',
      node: 1,
      damageType: 'basic',
      hits,
      gain: i === 4 ? gain : undefined,
    }),
  ),
  { id: '重击', input: 'heavyAttack', node: 1, damageType: 'heavy', hits: Array(5).fill(1102010001), staminaCost: 25 },
  { ...plunge, id: '空中攻击', input: 'basicAttack' },
  { id: '闪避反击', input: 'basicAttack', node: 1, damageType: 'heavy', hits: [1102009001] },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '切入', input: 'swapIn', swap: 'in', node: 1, damageType: 'basic', hits: basicHits[1] },
  { ...plunge, id: '空中切入', input: 'swapIn', swap: 'in', explicitVariant: true },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: '凛絜', input: 'swapOut', swap: 'out', hits: [], explicitVariant: true, handover: true },
  {
    id: '凛刺',
    input: 'intro',
    swap: 'in',
    node: 6,
    damageType: 'intro',
    hits: [1102040002],
    gain,
    enter: '冰棘',
    seconds: 8,
  },
  {
    id: '朔雪永冻',
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: [1102020011],
    gain,
    enter: '冰棱',
    seconds: 5,
    cooldown: 'resonanceSkill',
  },
  {
    id: '焦瞑冻土',
    input: 'liberation',
    node: 3,
    damageType: 'liberation',
    hits: [1102030002],
    gain: { ...gain, amount: 2 },
    enter: '冰川',
    seconds: 5,
    cooldown: 'liberation',
    cost: { resource: 'resonance', amount: 100 },
  },
];
export const sanhua: CharacterModel = {
  transfer: { source: '凛絜', stat: 'amplification', value: 0.38, damageType: 'basic', untilSwap: true, seconds: 14 },
  id: 1102,
  version: '2',
  dataVersion: '3.8',
  actions,
  hitEnergy,
  resources: { 透视: 2, resonance: 100 },
  passives: ['凝冰', '瀑雪'],
  passiveCooldowns: [],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  expiringResources: ['透视'],
  onCast(action, { sequence, passives }) {
    const states = [];
    if (action.input === 'intro' && passives.has('凝冰')) states.push({ name: '凝冰', seconds: 8 });
    if (action.id === basic[4]) {
      if (passives.has('瀑雪')) states.push({ name: '瀑雪', seconds: 8 });
      if (sequence >= 1)
        return { states, buffs: [{ source: '孤身孑然', scope: 'self', stat: 'critRate', value: 0.15, seconds: 10 }] };
    }
    if (action.input === 'resonanceSkill' && sequence >= 2) states.push({ name: '净雪明心', seconds: 5 });
    if (action.input === 'liberation' && sequence >= 4)
      return { resonance: 10, states: [{ name: '剑修五蕴', seconds: 5 }] };
    return { states };
  },
  modifiers({ node, damageType }, { states, sequence, targetHpRatio }) {
    const mods: Modifier[] = [];
    if (sequence >= 3 && (targetHpRatio ?? 1) < 0.7)
      mods.push({ source: '目视异常', stat: 'damageBonus', value: 0.35 });
    if (damageType === 'resonanceSkill') {
      if (states.has('凝冰')) mods.push({ source: '凝冰', stat: 'resonanceSkillBonus', value: 0.2 });
      if (node === 7) {
        if (states.has('瀑雪')) mods.push({ source: '瀑雪', stat: 'damageBonus', value: 0.2 });
        if (sequence >= 5) mods.push({ source: '颠覆无常', stat: 'critDamage', value: 1 });
      }
    }
    if (node === 7 && damageType === 'heavy' && states.has('剑修五蕴'))
      mods.push({ source: '剑修五蕴', stat: 'damageBonus', value: 1.2 });
    return mods;
  },
  onExpiry(name, state) {
    if (name === '爆裂冲刺') return shatter(state);
    return state.sequence >= 5 ? bloom(name, state.sequence) : [];
  },
  adjustAction(action, state) {
    if (action.input === 'resonanceSkill' && state.states.has('爆裂冲刺'))
      return { ...action, consumeState: '爆裂冲刺' };
    if (action.id !== burst.id && action.id !== dash) return action;
    const amount = state.resources.透视.value;
    return {
      ...action,
      staminaCost: state.sequence >= 2 ? 15 : 25,
      cost: amount ? { resource: '透视', amount } : undefined,
    };
  },
  onComplete(action, state) {
    return action.id === burst.id || action.consumeState === '爆裂冲刺' ? shatter(state) : [];
  },
  validInitialState: s => !s.states.size && Number.isInteger(s.resources.透视.value),
  airborne: s => s.previous === '起跳',
  check(id, { previous, states }) {
    if (states.has('爆裂冲刺') && id !== '朔雪永冻') return { type: 'pending_state', state: '爆裂冲刺' };
    if (previous === '起跳' && ['起跳', '朔雪永冻', '焦瞑冻土', '重击', burst.id, dash].includes(id))
      return { type: 'airborne' };
    if (previous !== '起跳' && id === '落地') return { type: 'grounded' };
  },
  resolve({ previous }) {
    return {
      swapIn: '切入',
      swapOut: '切出',
      intro: '凛刺',
      land: '落地',
      jump: '起跳',
      dodge: '闪避',
      resonanceSkill: '朔雪永冻',
      liberation: '焦瞑冻土',
      heavyAttack: '重击',
      basicAttack:
        previous === '起跳'
          ? '空中攻击'
          : previous === 'dodgeSuccess'
            ? '闪避反击'
            : previous === '切入'
              ? basic[2]
              : basic[(basic.indexOf(previous ?? '') + 1) % 5],
    };
  },
};
