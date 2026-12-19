import type { Action, CharacterModel, State } from '../../../engine/model.ts';
import type { Support } from '../../../engine/support.ts';
import { healingRates, hitEnergy, shieldRates } from './data.ts';

const source = 'https://wikiwiki.jp/w-w/鑑心#forte_circuit';
const gain = (marks: number) => ({
  resource: '气',
  amount: (marks * 120) / 41,
  estimate: { source, method: 'gauge_reading' as const },
});
const names = [...'一二三四'].map(n => `普攻第${n}段`);
const repeat = (id: number, count: number) => Array<number>(count).fill(id);
const basics = [
  { hits: [1405001001], marks: 2 },
  { hits: [1405002001, 1405002001, 1405002002], marks: 3.5 },
  { hits: repeat(1405003001, 4), marks: 4 },
  { hits: [1405004001], marks: 4.5 },
];
const basicActions: Action[] = basics.map(({ hits, marks }, i) => ({
  id: names[i],
  input: 'basicAttack',
  node: 1,
  damageType: 'basic',
  hits,
  gainOnHit: gain(marks),
  gainOnHitWhile: { state: '林间青枝', gain: gain(marks * 2) },
}));
const stages = ['未达小周天', '小周天', '大周天·内', '大周天·外'];
const circuitNames = stages.map(stage => `混元气旋·${stage}`);
const interruptedNames = circuitNames.slice(0, 3).map(name => `${name}·中断`);
const circuitStage = (id: string) => Math.max(circuitNames.indexOf(id), interruptedNames.indexOf(id));
const stageHits = [
  [1405017001],
  [...repeat(1405016001, 8), 1405011001, 1405015001],
  [...repeat(1405016001, 8), 1405011001, ...repeat(1405016001, 8), 1405012001, 1405015001],
  [...repeat(1405016001, 8), 1405011001, ...repeat(1405016001, 8), 1405012001, ...repeat(1405016001, 3), 1405013001],
];
const stageHolds = [
  { min: 0, max: 7, damageId: 1405016001 },
  { min: 8, max: 15, damageId: 1405016001 },
  { min: 16, max: 18, damageId: 1405016001 },
];
const circuitActions = circuitNames.map((id, i) => ({
  id,
  input: 'heavyAttack' as const,
  node: 7,
  damageType: 'heavy' as const,
  hits: stageHits[i],
  cost: { resource: '气', amount: 120 },
  explicitVariant: i !== 3,
  ...(i < 3 ? { hold: stageHolds[i] } : {}),
  selectionResource: '气',
}));
const interruptedActions: Action[] = interruptedNames.map((id, i) => ({
  ...circuitActions[i],
  id,
  hits: stageHits[i].slice(0, -1),
  hold: { ...stageHolds[i], finisherHits: 0 },
}));
const stance = '架势姿态';
const special = '特殊行气反击';
const shield = '混元气旋护盾';
const skill = (id: string, hit: number): Action => ({
  id,
  input: 'resonanceSkill',
  node: 2,
  damageType: 'resonanceSkill',
  hits: [hit],
  cooldown: 'resonanceSkill',
  gain: gain(9),
  gainOnHit: gain(5),
  explicitVariant: true,
});
const actions: Action[] = [
  ...basicActions,
  {
    id: '重击',
    input: 'heavyAttack',
    node: 1,
    damageType: 'heavy',
    hits: [1405014001],
    staminaCost: 20,
    gainOnHit: gain(3),
    selectionResource: '气',
  },
  {
    id: '空中攻击',
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    hits: [1405032001],
    staminaCost: 30,
    gainOnHit: gain(2),
    gainOnHitWhile: { state: '林间青枝', gain: gain(4) },
  },
  {
    id: '闪避反击',
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    hits: [1405006001, 1405006001, 1405006002],
    gainOnHit: gain(6),
    gainOnHitWhile: { state: '林间青枝', gain: gain(12) },
    counter: true,
  },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
  { ...basicActions[1], id: '切入', input: 'swapIn', swap: 'in' },
  {
    id: '空中切入',
    input: 'swapIn',
    swap: 'in',
    explicitVariant: true,
    node: 1,
    damageType: 'basic',
    hits: [1405032001],
    gainOnHit: gain(2),
    gainOnHitWhile: { state: '林间青枝', gain: gain(4) },
  },
  { id: '架势切入', input: 'swapIn', swap: 'in', hits: [] },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: '化境', input: 'swapOut', swap: 'out', handover: true, explicitVariant: true, hits: [] },
  {
    id: '掌息之要',
    input: 'intro',
    swap: 'in',
    node: 6,
    damageType: 'intro',
    hits: [1405051001, 1405051001, 1405051001, 1405051002],
    gainOnHit: gain(14),
  },
  {
    id: '静气循行',
    input: 'resonanceSkill',
    hits: [],
    gain: gain(9),
    cooldown: 'resonanceSkill',
    enter: stance,
    seconds: 2.5,
    explicitVariant: true,
  },
  skill('降气反击', 1405023001),
  skill('行气反击', 1405021001),
  { id: special, input: 'resonanceSkill', hits: [], consumeState: special, cooldown: 'resonanceSkill' },
  {
    id: '涤净力场',
    input: 'liberation',
    node: 3,
    damageType: 'liberation',
    hits: [...repeat(1405042001, 15), 1405041001],
    cooldown: 'liberation',
    cost: { resource: 'resonance', amount: 150 },
  },
  ...circuitActions,
  ...interruptedActions,
];
function shieldHealing(): Support {
  return { heals: [{ source: shield, target: 'active', node: 7, rates: healingRates, interval: 6, seconds: 30 }] };
}
function shieldEffect(stage: number, state: State, final: boolean): Support {
  return {
    shields: [
      {
        source: shield,
        node: 7,
        rates: shieldRates[stage],
        seconds: 30,
        bonus: state.passives.has('覆映吾身') ? 0.2 : 0,
      },
    ],
    ...(final ? shieldHealing() : {}),
  };
}
const airborne = (s: State) => s.previous === '起跳';

export const jianxin: CharacterModel = {
  id: 1405,
  version: '1',
  dataVersion: '3.8',
  actions,
  hitEnergy,
  resources: { 气: 120, resonance: 150 },
  passives: ['形释无极', '覆映吾身'],
  passiveCooldowns: [],
  modeledSequences: [1, 2, 3, 4, 6],
  cooldownGroups: ['resonanceSkill2'],
  transfer: {
    source: '化境',
    stat: 'amplification',
    value: 0.38,
    damageType: 'liberation',
    untilSwap: true,
    seconds: 14,
  },
  validInitialState(s) {
    return (
      (s.sequence >= 2 || !s.cooldowns.has('resonanceSkill2')) &&
      [...s.states].every(
        name =>
          (name === '林间青枝' && s.sequence >= 1) ||
          (name === special && s.sequence >= 6) ||
          (name === stance &&
            (s.cooldowns.has('resonanceSkill') || (s.sequence >= 2 && s.cooldowns.has('resonanceSkill2'))) &&
            !s.states.has(special)) ||
          name === shield,
      )
    );
  },
  airborne,
  resolve(s) {
    const previous = s.previous ?? '';
    const next = previous === '切入' || previous === '闪避反击' ? 2 : (names.indexOf(previous) + 1) % 4;
    return {
      basicAttack: previous === 'dodgeSuccess' ? '闪避反击' : airborne(s) ? '空中攻击' : names[next],
      heavyAttack: s.resources.气.value === 120 ? circuitNames[3] : '重击',
      resonanceSkill: s.states.has(special) ? special : '降气反击',
      liberation: '涤净力场',
      intro: '掌息之要',
      swapIn: s.states.has(stance) ? '架势切入' : '切入',
      swapOut: '切出',
      jump: '起跳',
      land: '落地',
      dodge: '闪避',
    };
  },
  check(id, s) {
    if (id === special && !s.states.has(special)) return { type: 'pending_state', state: special };
    if (s.states.has(stance) && !['行气反击', '降气反击', '切出', '化境', '架势切入'].includes(id))
      return { type: 'pending_state', state: stance };
    if (s.states.has(special) && ['静气循行', '行气反击', '降气反击'].includes(id))
      return { type: 'replaced', by: special };
    if (airborne(s) && (id === '起跳' || id === '重击' || circuitStage(id) >= 0)) return { type: 'airborne' };
    if (!airborne(s) && id === '落地') return { type: 'grounded' };
  },
  adjustAction(action, s) {
    if (['行气反击', '降气反击'].includes(action.id) && s.states.has(stance))
      return { ...action, cooldown: undefined, gain: undefined, consumeState: stance, continuation: true };
    if (s.sequence >= 2 && action.cooldown === 'resonanceSkill' && s.cooldowns.has('resonanceSkill'))
      return { ...action, cooldown: 'resonanceSkill2' };
    return action;
  },
  modifiers(action, s) {
    return action.damageType === 'liberation' && s.passives.has('形释无极')
      ? [{ source: '形释无极', stat: 'liberationBonus', value: 0.2 }]
      : [];
  },
  onCast(action, s) {
    if (action.id === '掌息之要' && s.sequence >= 1) return { states: [{ name: '林间青枝', seconds: 10 }] };
    if (circuitStage(action.id) >= 0)
      return {
        ...shieldEffect(0, s, false),
        buffs:
          s.sequence >= 4
            ? [{ source: '十问之思', stat: 'liberationBonus', value: 0.8, seconds: 14, scope: 'self' }]
            : [],
      };
    return {};
  },
  onHit(action, s, index) {
    if (circuitStage(action.id) < 0) return {};
    const hit = action.hits[index];
    const stage = [1405017001, 1405011001, 1405012001, 1405013001].indexOf(hit);
    return stage > 0 ? shieldEffect(stage, s, false) : {};
  },
  onFinish(action, s) {
    const stage = circuitStage(action.id);
    if (interruptedNames.includes(action.id)) return { ...shieldHealing(), states: [{ name: shield, seconds: 30 }] };
    if (stage >= 0)
      return {
        ...shieldEffect(stage, s, true),
        states: [
          { name: shield, seconds: 30 },
          ...(stage === 0 && s.sequence >= 6 ? [{ name: special, seconds: 5 }] : []),
        ],
      };
    if (action.id === special) return { ...shieldEffect(3, s, true), states: [{ name: shield, seconds: 30 }] };
    return {};
  },
  onComplete(action) {
    return action.id === special
      ? [{ source: special, node: 7, damageType: 'heavy', attackMultiplier: 5.5667, baseEnergy: hitEnergy[1405013001] }]
      : [];
  },
  onPeriodicTick(s) {
    return s.states.has(shield)
      ? { heals: [{ source: shield, target: 'active', node: 7, rates: healingRates }] }
      : undefined;
  },
  onExpiry(name, s) {
    if (name !== stance) return [];
    return [
      {
        source: s.sequence >= 3 ? '行气反击' : '降气反击',
        node: 2,
        damageType: 'resonanceSkill',
        damageId: s.sequence >= 3 ? 1405022001 : 1405023001,
        hitEnergy: true,
        gain: gain(5),
      },
    ];
  },
};
