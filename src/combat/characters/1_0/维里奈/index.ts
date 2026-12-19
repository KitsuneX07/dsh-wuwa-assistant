import type { Buff, Healing, FollowUp } from '../../../engine/support.ts';
import type { Action, CharacterModel } from '../../../engine/model.ts';
import { hitEnergy, healing } from './data.ts';

const gain = { resource: '光合能量', amount: 1 };
const ground = ['一', '二', '三', '四', '五'].map(n => `普攻第${n}段`);
const air = (enhanced: boolean, i: number) => `${enhanced ? '空中攻击·星星花绽放' : '空中攻击'}第${'一二三'[i]}段`;
const third = [1503003002, 1503003002];
const actions: Action[] = [
  { id: '蔓延', input: 'intro', swap: 'in', gain, concerto: 10, node: 6, damageType: 'intro', hits: [1503401011] },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '闪避反击', input: 'basicAttack', node: 1, damageType: 'basic', hits: [1503007002] },
  { id: '重击', input: 'heavyAttack', node: 1, damageType: 'heavy', hits: [1503608011], staminaCost: 30 },
  {
    id: '重击·星星花绽放',
    input: 'heavyAttack',
    node: 7,
    damageType: 'heavy',
    hits: [1503608014, 1503608015],
    cost: gain,
    staminaCost: 30,
    concerto: 12,
  },
  { id: '空中重击', input: 'heavyAttack', node: 1, damageType: 'heavy', hits: [1503103001], staminaCost: 30 },
  { id: '落地', input: 'land', hits: [] },

  ...[[1503001002], [1503002002], third, [1503004002], [1503005002]].map(
    (hits, i): Action => ({
      id: ground[i],
      input: 'basicAttack',
      node: 1,
      damageType: 'basic',
      hits,
      gainOnHit: i === 4 ? gain : undefined,
    }),
  ),
  { id: '切入', input: 'swapIn', swap: 'in', node: 1, damageType: 'basic', hits: third },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: '盛放', input: 'swapOut', swap: 'out', hits: [], cost: { resource: 'concerto', amount: 100 } },
  {
    id: '扩繁试验',
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: [1503021002, 1503021002, 1503021002, 1503021003],
    gain,
    concerto: 30,
    cooldown: 'resonanceSkill',
  },
  {
    id: '草木生长',
    input: 'liberation',
    node: 3,
    damageType: 'liberation',
    hits: [1503031101],
    cost: { resource: 'resonance', amount: 175 },
    concerto: 20,
    cooldown: 'liberation',
  },
  { id: '起跳', input: 'jump', hits: [] },
  ...[false, true].flatMap(enhanced =>
    [0, 1, 2].map(
      (i): Action => ({
        id: air(enhanced, i),
        input: 'basicAttack',
        node: enhanced ? 7 : 1,
        damageType: 'basic',
        hits: Array(i === 2 ? 3 : 1).fill(1503011101 + 1000 * i + (enhanced ? 10 : 0)),
        staminaCost: 5,
        cost: enhanced ? gain : undefined,
        concerto: enhanced ? 12 : 0,
      }),
    ),
  ),
];
function airIndex(previous?: string) {
  if (previous === '起跳' || previous === '蔓延' || previous === '重击' || previous === '重击·星星花绽放') return 0;
  for (const i of [0, 1]) if (previous === air(true, i) || previous === air(false, i)) return i + 1;
  return -1;
}
export const verina: CharacterModel = {
  id: 1503,
  version: '1',
  dataVersion: '3.8',
  actions,
  hitEnergy,
  resources: { 光合能量: 4, resonance: 175, concerto: 100 },
  passives: ['自然的献礼', '生命的恩惠'],
  deathProtection: { source: '生命的恩惠', ratio: 1.2, seconds: 10, cooldown: 600 },
  passiveCooldowns: ['生命的恩惠'],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  lowHpHealing: { sequence: 5, threshold: 0.5, bonus: 0.2 },
  modifiers(action, state) {
    return action.node === 7 && state.sequence >= 6 ? [{ source: '丰收的喜悦', stat: 'damageBonus', value: 0.2 }] : [];
  },
  onCast(action, state) {
    if (action.input !== 'liberation' && action.node !== 7 && action.id !== '盛放') return {};
    const buffs: Buff[] = [];
    const heals: Healing[] = [];
    if (state.passives.has('自然的献礼'))
      buffs.push({ source: '自然的献礼', scope: 'team', stat: 'attackPercent', value: 0.2, seconds: 20 });
    if (state.sequence >= 4)
      buffs.push({ source: '盛放的拥抱', scope: 'team', stat: 'spectroBonus', value: 0.15, seconds: 24 });
    if (action.id === '盛放') {
      buffs.push({ source: '盛放', scope: 'team', stat: 'amplification', value: 0.15, seconds: 30 });
      heals.push({ source: '盛放', target: 'next', ratio: 0.19, interval: 1, seconds: 6 });
      if (state.sequence >= 1)
        heals.push({ source: '萌芽的一瞬', target: 'active', ratio: 0.2, interval: 5, seconds: 30 });
    } else if (action.node === 7)
      heals.push({ source: '星星花绽放', node: 7, target: 'team', rates: healing.星星花绽放 });
    else heals.push({ source: '草木生长', node: 3, target: 'team', rates: healing.草木生长 });
    return { buffs, heals };
  },
  afterHits(action) {
    return action.input === 'liberation' ? [{ type: 'debuff', source: '光合标记', seconds: 12 }] : [];
  },
  followUps(action, state) {
    const follow: FollowUp[] = [];
    const mark: FollowUp = {
      source: '光合标记',
      node: 3,
      damageId: 1503031013,
      damageType: 'liberation',
      heal: {
        source: '光合标记',
        node: 3,
        target: 'active',
        rates: healing.光合标记,
        bonus: state.sequence >= 3 ? 0.12 : 0,
      },
    };
    if (state.debuffs.has('光合标记')) follow.push({ ...mark, cooldown: 1 });
    if (action?.node === 7 && state.sequence >= 6)
      follow.push({ ...mark, source: '丰收的喜悦', heal: { ...mark.heal, source: '丰收的喜悦', target: 'team' } });
    return follow;
  },
  adjustAction(action, { sequence }) {
    if (sequence >= 2 && action.id === '扩繁试验') return { ...action, concerto: 40, gain: { ...gain, amount: 2 } };
    return action;
  },
  check(action, { previous }) {
    if (airIndex(previous) >= 0) {
      if (['扩繁试验', '草木生长', '起跳'].includes(action)) return { type: 'airborne' };
    } else if (action === '落地') return { type: 'grounded' };
  },
  airborne: s => airIndex(s.previous) >= 0,
  validInitialState: s => !s.states.size && Number.isInteger(s.resources.光合能量.value),
  resolve({ previous, resources }) {
    const i = airIndex(previous);
    const next = previous === '切入' ? 3 : (ground.indexOf(previous ?? '') + 1) % 5;
    return {
      swapIn: '切入',
      swapOut: resources.concerto.value === 100 ? '盛放' : '切出',
      intro: '蔓延',
      land: '落地',
      basicAttack:
        previous === 'dodgeSuccess' ? '闪避反击' : i >= 0 ? air(resources.光合能量.value > 0, i) : ground[next],
      resonanceSkill: '扩繁试验',
      liberation: '草木生长',
      jump: '起跳',
      dodge: '闪避',
      heavyAttack: i >= 0 ? '空中重击' : resources.光合能量.value ? '重击·星星花绽放' : '重击',
    };
  },
};
