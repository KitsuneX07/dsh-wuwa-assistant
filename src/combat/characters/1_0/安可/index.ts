import type { Action, CharacterModel, Gain, Modifier, State } from '../../../engine/model.ts';
import type { Buff, FollowUp } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const disorder = '失序值';
const rave = '黑咩大暴走';
const whiteCharge = '失序状态';
const blackCharge = '黑咩失序状态';
const whiteFlame = '白咩·失控之炎';
const blackFlame = '黑咩·暴走之炎';
const woolies = '普攻·咩咩';
const beam = '热力羊咩';
const welcome = '热情欢迎式';
const welcomeWindow = '热情欢迎式窗口';
const rampage = '黑咩·狂热';
const intro = '咩咩帮手';
const outro = '热场';
const cheer = '咩咩加油歌';
const angry = '生气的黑咩';
const bedtime = '数羊安眠曲';
const dive = '空中攻击';
const airSwap = '空中切入';
const groundSwap = '切入';
const raveSwap = '黑咩·切入';
const counter = '闪避反击';
const raveCounter = '黑咩·闪避反击';

const basics = [
  ['普攻第一段', [1203600001], 3],
  ['普攻第二段', [1203600002], 3],
  ['普攻第三段', [1203600003, 1203600004], 6],
  ['普攻第四段', Array<number>(4).fill(1203003011), 8],
  [woolies, [1203900001], 10],
] as const;
const raveBasics = [
  ['黑咩·胡闹第一段', [1203301001, 1203301003], 10],
  ['黑咩·胡闹第二段', [1203302002, 1203302003, 1203302004], 10],
  ['黑咩·胡闹第三段', [1203304002, 1203304003, 1203304004, 1203304005], 15],
  ['黑咩·胡闹第四段', [1203305002, 1203305003, 1203305004], 25],
] as const;

const circuit = (amount: number) => ({ resource: disorder, amount });
const estimated = (amount: number): Gain => ({
  ...circuit(amount),
  estimate: {
    source: 'https://www.bilibili.com/video/BV1nT42167p9/?t=279',
    method: 'encore_gauge',
  },
});
function basic(node: number, [id, hits, amount]: readonly [string, readonly number[], number]): Action {
  return { id, input: 'basicAttack', node, hits, damageType: 'basic', gainOnHit: estimated(amount) };
}
const heavy = (id: string, node: number, hit: number, amount: number): Action => ({
  id,
  input: 'heavyAttack',
  node,
  damageType: 'heavy',
  hits: [hit],
  staminaCost: 25,
  selectionResource: disorder,
  gainOnHit: estimated(amount),
});
const charged = (id: string, enter: string): Action => ({
  id,
  input: 'heavyAttack',
  hits: [],
  selectionResource: disorder,
  cost: circuit(100),
  enter,
  seconds: 3,
  consumeState: welcomeWindow,
});
const actions: Action[] = [
  ...basics.map(entry => basic(1, entry)),
  ...raveBasics.map(entry => basic(3, entry)),
  { ...basic(1, [counter, [1203600913, 1203600914], 10]), counter: true },
  { ...basic(3, [raveCounter, [1203408002, 1203408003, 1203408004, 1203408005], 15]), counter: true },
  { ...basic(1, [dive, [1203007001], 5]), staminaCost: 30 },
  heavy('重击', 1, 1203100002, 10),
  heavy('黑咩·重击', 3, 1203110001, 10),
  charged(whiteFlame, whiteCharge),
  charged(blackFlame, blackCharge),
  {
    id: beam,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: Array<number>(8).fill(1203001986),
    cooldown: 'resonanceSkill',
    enter: welcomeWindow,
    gainOnHit: estimated(50),
  },
  {
    id: welcome,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: [1203201001],
    consumeState: welcomeWindow,
    gainOnHit: estimated(20),
  },
  {
    id: rampage,
    input: 'resonanceSkill',
    node: 3,
    damageType: 'resonanceSkill',
    hits: [1203303002, 1203303003, 1203303005, 1203303005],
    cooldown: rampage,
    gainOnHit: estimated(20),
  },
  {
    id: rave,
    input: 'liberation',
    hits: [],
    cooldown: 'liberation',
    cost: { resource: 'resonance', amount: 125 },
    enter: rave,
    seconds: 10,
    consumeState: welcomeWindow,
  },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { ...basic(1, [groundSwap, basics[2][1], basics[2][2]]), input: 'swapIn', swap: 'in' },
  { ...basic(3, [raveSwap, raveBasics[1][1], raveBasics[1][2]]), input: 'swapIn', swap: 'in' },
  { ...basic(1, [airSwap, [1203007001], 5]), input: 'swapIn', swap: 'in', explicitVariant: true },
  {
    id: intro,
    input: 'intro',
    swap: 'in',
    node: 6,
    damageType: 'intro',
    hits: [1203601002],
    gainOnHit: estimated(25),
  },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  {
    id: outro,
    input: 'swapOut',
    swap: 'out',
    handover: true,
    explicitVariant: true,
    hits: [],
    enter: outro,
    seconds: 6,
  },
];

const airborne = (state: State) => state.previous === '起跳';
const charging = (state: State) => [blackCharge, whiteCharge].find(name => state.states.has(name));
const inRave = (state: State) => state.states.has(rave);
const fusionBuff = (source: string, value: number, seconds: number, scope: Buff['scope'] = 'self'): Buff => ({
  source,
  stat: 'fusionBonus',
  value,
  seconds,
  scope,
});
function flame(source: string, damageId: number, hitEnergy = false): FollowUp {
  return { source, node: 7, damageType: 'liberation', damageId, hitEnergy };
}

export const encore: CharacterModel = {
  id: 1203,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  modeledSequences: [1, 2, 3, 4, 5, 6],
  passives: [angry, cheer],
  passiveCooldowns: [],
  cooldownGroups: [bedtime],
  resources: { resonance: 125, [disorder]: 100 },
  actions,
  airborne,
  validInitialState: state =>
    [...state.states].every(name => [rave, whiteCharge, welcomeWindow].includes(name)) &&
    !(state.states.has(whiteCharge) && inRave(state)) &&
    !(state.states.has(welcomeWindow) && (inRave(state) || charging(state))) &&
    (state.sequence >= 2 || !state.cooldowns.has(bedtime)),
  resolve(state) {
    const ravaging = inRave(state);
    const { previous } = state;
    const combo = ravaging ? raveBasics : basics;
    const afterThird = previous === (ravaging ? raveCounter : counter) || (!ravaging && previous === groundSwap);
    const previousIndex = ravaging && previous === raveSwap ? 1 : combo.findIndex(([id]) => id === previous);
    const followUpReady = !ravaging && state.states.has(welcomeWindow);
    const full = state.resources[disorder].value === 100;
    return {
      basicAttack: airborne(state)
        ? dive
        : previous === 'dodgeSuccess'
          ? ravaging
            ? raveCounter
            : counter
          : followUpReady
            ? welcome
            : combo[afterThird ? 3 : (previousIndex + 1) % combo.length][0],
      heavyAttack: ravaging ? (full ? blackFlame : '黑咩·重击') : full ? whiteFlame : '重击',
      resonanceSkill: ravaging ? rampage : followUpReady ? welcome : beam,
      liberation: rave,
      dodge: '闪避',
      jump: '起跳',
      land: '落地',
      swapIn: ravaging ? raveSwap : groundSwap,
      swapOut: '切出',
      intro,
    };
  },
  check(id, state) {
    const pending = charging(state);
    if (
      pending &&
      id !== '切出' &&
      id !== outro &&
      !(id === rave && pending === whiteCharge) &&
      ![groundSwap, raveSwap, airSwap, intro].includes(id)
    )
      return { type: 'pending_state', state: pending };
    if (id === '落地' && !airborne(state)) return { type: 'grounded' };
    const action = actions.find(action => action.id === id);
    if (airborne(state) && action && ['heavyAttack', 'resonanceSkill', 'liberation', 'jump'].includes(action.input))
      return { type: 'airborne' };
    if (id === rave && inRave(state) && !state.cooldowns.has('liberation'))
      return { type: 'pending_state', state: rave };
  },
  adjustAction(action, state) {
    if (action.id === rave && state.states.has(whiteCharge)) return { ...action, consumeState: whiteCharge };
    if (state.sequence >= 2 && (action.id === woolies || action.id === welcome) && !state.cooldowns.has(bedtime))
      return { ...action, extraCooldown: { group: bedtime, seconds: 10 }, castEnergy: { source: bedtime, amount: 10 } };
    return action;
  },
  onCast(action, state) {
    if ((action.id === beam || action.id === rampage) && state.passives.has(cheer))
      return { buffs: [fusionBuff(cheer, 0.1, 10)] };
    if (action.id === blackFlame && state.sequence >= 4)
      return { buffs: [fusionBuff('冒险？好有趣！', 0.2, 30, 'team')] };
    return {};
  },
  onDamage(type, state) {
    const buffs: Buff[] = [];
    if (state.sequence >= 1 && type === 'basic') buffs.push({ ...fusionBuff('羊咩的童话书', 0.03, 6), maxStacks: 4 });
    if (state.sequence >= 6 && inRave(state))
      buffs.push({ source: '迷失羔羊', stat: 'attackPercent', value: 0.05, maxStacks: 5, seconds: 10, scope: 'self' });
    return { buffs };
  },
  modifiers(action, state) {
    const result: Modifier[] = [];
    if (inRave(state) && state.passives.has(angry) && state.hpRatio !== undefined && state.hpRatio > 0.7)
      result.push({ source: angry, stat: 'damageBonus', value: 0.1 });
    if (action.damageType === 'resonanceSkill' && state.sequence >= 5)
      result.push({ source: '聚光灯，勇士登场！', stat: 'resonanceSkillBonus', value: 0.35 });
    return result;
  },
  periodicDamage: [
    {
      state: blackCharge,
      count: 6,
      snapshot: true,
      hit: state => flame(blackFlame, state.sequence >= 3 ? 1203001991 : 1203001990),
    },
    {
      state: outro,
      count: 4,
      interval: 1.5,
      snapshot: true,
      hit: () => ({ source: outro, node: 8, outroMultiplier: 1.7676 }),
    },
  ],
  onExpiry(name, state) {
    if (name === whiteCharge) return [flame(whiteFlame, state.sequence >= 3 ? 1203110102 : 1203110002, true)];
    if (name === blackCharge) return [flame(blackFlame, state.sequence >= 3 ? 1203311101 : 1203311001)];
    return [];
  },
};
