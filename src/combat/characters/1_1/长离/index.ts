import type { Action, CharacterModel, Modifier, State } from '../../../engine/model.ts';
import type { Buff } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const sight = '心眼';
const flame = '离火';
const feather = '焰羽';
const air = '空中';
const charges = '赫羽三相次数';
const strategist = '潜谋';
const force = '散势';
const capture = '心眼·劫';
const cancelCapture = '心眼·劫（空中闪避取消）';
const conquest = '心眼·征';
const charge = '心眼·冲';
const jumpCharge = '跳跃·心眼·冲';
const lift = '重击';
const plunge = '空中重击';
const plungeAfterCharge = '心眼·冲后空中重击';
const sacrifice = '焚身以火';
const liberation = '离火照丹心';
const intro = '天道持枢';
const outro = '奇正相生';
const counter = '闪避反击';
const groundSwap = '切入';
const airSwap = '空中切入';
const conquestSwap = '切入·心眼·征';
const chargeSwap = '切入·心眼·冲';

const ground = [
  ['普攻第一段', [1205001000, 1205001001]],
  ['普攻第二段', [1205002001, 1205002002]],
  ['普攻第三段', [1205003001, 1205003002, 1205003003]],
  ['普攻第四段', [1205004001, ...Array<number>(4).fill(1205004002)]],
] as const;
const aerial = [
  ['空中攻击第一段', [1205001100]],
  ['空中攻击第二段', [1205002100, 1205002101]],
  ['空中攻击第三段', [1205003100, 1205003101, 1205003102]],
  ['空中攻击第四段', [1205004100, ...Array<number>(4).fill(1205004101)]],
] as const;

function basic(id: string, hits: readonly number[]): Action {
  return { id, input: 'basicAttack', node: 1, damageType: 'basic', hits };
}

const see = { enter: sight, seconds: 12 };
const derive = (id: string, input: Action['input'], hits: readonly number[]): Action => ({
  id,
  input,
  node: 2,
  damageType: 'resonanceSkill',
  hits,
  counter: false,
  consumeState: sight,
});
const groundSight = derive(conquest, 'basicAttack', [1205005001, 1205005002, 1205005003, 1205005004]);
const airSight = derive(charge, 'basicAttack', [1205005100, 1205005101]);
const captureAction = {
  id: capture,
  input: 'resonanceSkill',
  node: 2,
  damageType: 'resonanceSkill',
  hits: [1205201001, 1205201004, 1205201005, 1205201002],
  cost: { resource: charges, amount: 1 },
} satisfies Action;
const airHeavy = {
  id: plunge,
  input: 'heavyAttack',
  node: 1,
  damageType: 'heavy',
  hits: [1205006100],
  staminaCost: 30,
} satisfies Action;

const actions: Action[] = [
  ...ground.map(([id, hits], index) => ({ ...basic(id, hits), ...(index === 3 && see) })),
  ...aerial.map(([id, hits], index) => ({ ...basic(id, hits), staminaCost: 5, ...(index === 3 && see) })),
  { ...basic(counter, [1205003011, 1205003012, 1205003013]), counter: true },
  {
    id: lift,
    input: 'heavyAttack',
    node: 1,
    damageType: 'heavy',
    hits: [1205006001, 1205006001, 1205006001, 1205006002],
    staminaCost: 25,
  },
  airHeavy,
  { ...airHeavy, id: plungeAfterCharge, input: 'basicAttack' },
  captureAction,
  { ...captureAction, id: cancelCapture, hits: captureAction.hits.slice(0, -1), explicitVariant: true },
  groundSight,
  airSight,
  { ...airSight, id: jumpCharge, input: 'jump' },
  {
    id: sacrifice,
    input: 'heavyAttack',
    node: 7,
    damageType: 'resonanceSkill',
    hits: [...Array<number>(5).fill(1205007001), 1205007002],
    cost: { resource: flame, amount: 4 },
    consumeState: feather,
  },
  {
    id: liberation,
    input: 'liberation',
    node: 3,
    damageType: 'liberation',
    hits: [1205401001],
    cost: { resource: 'resonance', amount: 125 },
    gain: { resource: flame, amount: 4 },
    cooldown: 'liberation',
    cooldownSeconds: 20,
    enter: feather,
    seconds: 10,
  },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { ...basic(groundSwap, ground[1][1]), input: 'swapIn', swap: 'in' },
  { ...basic(airSwap, aerial[0][1]), input: 'swapIn', swap: 'in', staminaCost: 5 },
  { ...groundSight, id: conquestSwap, input: 'swapIn', swap: 'in' },
  { ...airSight, id: chargeSwap, input: 'swapIn', swap: 'in' },
  {
    id: intro,
    input: 'intro',
    swap: 'in',
    node: 6,
    damageType: 'intro',
    hits: [1205004300, ...Array<number>(4).fill(1205004301)],
    ...see,
  },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: outro, input: 'swapOut', swap: 'out', handover: true, explicitVariant: true, hits: [] },
];

const airborne = (state: State) => state.states.has(air);
const isDerivation = (action: Action) => action.consumeState === sight;
const chargedAir = (previous?: string) => previous === charge || previous === jumpCharge || previous === chargeSwap;
const critBuff: Buff = { source: '循我所望', stat: 'critRate', value: 0.25, seconds: 8, scope: 'self' };

function basicInput(state: State) {
  const { previous } = state;
  const inAir = airborne(state);
  if (state.states.has(sight)) return inAir ? charge : conquest;
  if (inAir && chargedAir(previous)) return plungeAfterCharge;
  if (inAir && previous === lift) return aerial[2][0];
  if (!inAir && (previous === plunge || previous === plungeAfterCharge || previous === groundSwap)) return ground[2][0];
  if (!inAir && previous === 'dodgeSuccess') return counter;
  if (!inAir && previous === counter) return ground[3][0];
  if (inAir && previous === airSwap) return aerial[1][0];
  const combo = inAir ? aerial : ground;
  return combo[(combo.findIndex(([id]) => id === previous) + 1) % combo.length][0];
}

export const changli: CharacterModel = {
  id: 1205,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  modeledSequences: [1, 2, 3, 4, 5, 6],
  passives: [strategist, force],
  passiveCooldowns: [],
  recharges: { [charges]: { group: 'resonanceSkill', seconds: 12 } },
  resources: { resonance: 125, [flame]: 4, [charges]: 2 },
  transfer: [
    { source: outro, stat: 'fusionAmplification', value: 0.2, seconds: 10, untilSwap: true },
    { source: outro, stat: 'amplification', value: 0.25, damageType: 'liberation', seconds: 10, untilSwap: true },
  ],
  actions,
  airborne,
  validInitialState: state =>
    [...state.states].every(name => [sight, feather, air].includes(name)) &&
    Number.isInteger(state.resources[flame].value),
  resolve(state) {
    const inAir = airborne(state);
    const hasSight = state.states.has(sight);
    return {
      basicAttack: basicInput(state),
      heavyAttack: inAir ? plunge : state.resources[flame].value === 4 ? sacrifice : lift,
      resonanceSkill: capture,
      liberation,
      dodge: '闪避',
      jump: hasSight ? jumpCharge : '起跳',
      land: '落地',
      swapIn: inAir ? (hasSight ? chargeSwap : airSwap) : hasSight ? conquestSwap : groundSwap,
      swapOut: '切出',
      intro,
    };
  },
  check(id, state) {
    if (id === '落地' && !airborne(state)) return { type: 'grounded' };
    if ((id === '起跳' || id === sacrifice) && airborne(state)) return { type: 'airborne' };
  },
  adjustAction(action, state) {
    const derived = isDerivation(action);
    const skill = action.input === 'resonanceSkill';
    const burst = action.id === liberation;
    const forte = action.id === sacrifice;
    const modifiers: Modifier[] = [];
    if (derived && state.passives.has(strategist) && state.resources[flame].value > 0)
      modifiers.push({ source: strategist, stat: 'fusionBonus', value: state.resources[flame].value * 0.05 });
    if ((forte || burst) && state.passives.has(force)) {
      modifiers.push(
        { source: force, stat: 'fusionBonus', value: 0.2 },
        { source: force, stat: 'defenseIgnore', value: 0.15 },
      );
    }
    if (forte && state.states.has(feather)) modifiers.push({ source: feather, stat: 'attackPercent', value: 0.25 });
    if (state.sequence >= 1 && (skill || derived || forte))
      modifiers.push({ source: '隐我所思', stat: 'damageBonus', value: 0.1 });
    if (state.sequence >= 3 && burst) modifiers.push({ source: '据我所闻', stat: 'damageBonus', value: 0.8 });
    if (state.sequence >= 5 && forte) modifiers.push({ source: '舍我所得', stat: 'damageBonus', value: 0.5 });
    if (state.sequence >= 6 && (skill || derived || forte || burst))
      modifiers.push({ source: '成我所谋', stat: 'defenseIgnore', value: 0.4 });
    if (forte && action.damageType && state.sequence >= 5)
      return { ...action, hits: [...Array<number>(5).fill(1205007101), 1205007102], modifiers };
    return modifiers.length ? { ...action, modifiers } : action;
  },
  onCast(action, state) {
    if (state.sequence >= 2 && action.id === liberation) return { buffs: [critBuff] };
    return {};
  },
  onHit(action, state, index) {
    if (action.input === 'resonanceSkill' && index === 2) return { states: [{ name: sight, seconds: 12 }] };
    if (index !== 0 || !isDerivation(action)) return {};
    return { gains: [{ resource: flame, amount: 1 }], ...(state.sequence >= 2 && { buffs: [critBuff] }) };
  },
  onFinish(action, state) {
    if (action.id === intro)
      return {
        states: [{ name: air }],
        ...(state.sequence >= 4 && {
          buffs: [{ source: '饰我所言', stat: 'attackPercent', value: 0.2, seconds: 30, scope: 'team' }],
        }),
      };
    if (action.id === '起跳' || action.id === lift || action.id === cancelCapture || chargedAir(action.id))
      return { states: [{ name: air }] };
    if ([capture, plunge, plungeAfterCharge, liberation, '落地'].includes(action.id)) return { removeStates: [air] };
    return {};
  },
};
