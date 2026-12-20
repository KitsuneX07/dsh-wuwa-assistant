import type { Action, CharacterModel, State } from '../../../engine/model.ts';
import type { Support } from '../../../engine/support.ts';
import { healingRates, hitEnergy, shieldRates } from './data.ts';

const guard = '磐岩守势';
const wall = '磐岩护壁';
const gauge = '刚柔化势';
const window = '御反之隙可用';
const shield = '御反之隙护盾';
const fourth = '承负重之担';
const counter = '后发制人';
const skillCounter = '固若金汤·受击';
const names = [...'一二三四'].map(n => `普攻第${n}段`);
const forte = [...'一二三'].map(n => `御反之隙第${n}段`);
const basics: Action[] = [[1601001001], [1601002001], [1601003002, 1601003003], [1601004001]].map((hits, i) => ({
  id: names[i],
  input: 'basicAttack',
  node: 1,
  damageType: 'basic',
  hits,
}));
const enhanced: Action[] = [1601025001, 1601026001, 1601027001].map((hit, i) => ({
  id: forte[i],
  input: 'basicAttack',
  node: 7,
  attribute: 'defense',
  damageType: 'basic',
  hits: [hit],
  selectionResource: gauge,
}));
const skill: Action = {
  id: '固若金汤',
  input: 'resonanceSkill',
  node: 2,
  attribute: 'defense',
  damageType: 'resonanceSkill',
  hits: [1601030001],
  cooldown: 'resonanceSkill',
};
const actions: Action[] = [
  ...basics,
  ...enhanced,
  { id: guard, input: 'heavyAttack', hits: [], staminaCost: 30, enter: guard, seconds: 3, preparation: true },
  {
    id: '重击',
    input: 'heavyAttack',
    node: 1,
    damageType: 'heavy',
    hits: [1601011001],
    staminaCost: 30,
    explicitVariant: true,
  },
  {
    id: counter,
    input: 'heavyAttack',
    node: 1,
    attribute: 'defense',
    damageType: 'heavy',
    hits: [1601028001],
    consumeState: guard,
    explicitVariant: true,
  },
  { id: '闪避反击', input: 'basicAttack', node: 1, damageType: 'basic', hits: [1601022001], counter: true },
  { id: '空中攻击', input: 'basicAttack', node: 1, damageType: 'basic', hits: [1601005001], staminaCost: 30 },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
  { ...basics[1], id: '切入', input: 'swapIn', swap: 'in' },
  {
    id: '空中切入',
    input: 'swapIn',
    swap: 'in',
    node: 1,
    damageType: 'basic',
    hits: [1601005001],
    explicitVariant: true,
  },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: '千钧', input: 'swapOut', swap: 'out', handover: true, explicitVariant: true, hits: [] },
  {
    id: '携攻守阵',
    input: 'intro',
    swap: 'in',
    node: 6,
    damageType: 'intro',
    hits: [1601061001],
    gain: { resource: gauge, amount: 3 },
  },
  skill,
  { ...skill, id: skillCounter, explicitVariant: true, incomingHit: true },
  {
    id: '不动如山',
    input: 'liberation',
    node: 3,
    attribute: 'defense',
    damageType: 'liberation',
    hits: [1601040001],
    cooldown: 'liberation',
    cost: { resource: 'resonance', amount: 125 },
  },
];

const airborne = (s: State) => s.previous === '起跳';
const wallCount = (s: State) => s.resources[wall].value;
function convert(s: State, count: number): Support | undefined {
  if (!count) return;
  return {
    costs: [{ resource: wall, amount: count }],
    gains: [{ resource: gauge, amount: count }],
    removeStates: count === wallCount(s) ? [wall] : [],
  };
}
function counterFinish(s: State): Support {
  const chain = s.sequence >= 4 && !s.cooldowns.has(fourth);
  return {
    states: [{ name: window }, ...(chain ? [{ name: fourth, seconds: 5 }] : [])],
    staminaGain: s.passives.has('岿然') ? 25 : undefined,
    ...(chain && {
      heals: [{ source: fourth, target: 'active', maxHpRatio: 0.25 }],
      cooldowns: [{ group: fourth, seconds: 15 }],
    }),
  };
}

export const taoqi: CharacterModel = {
  id: 1601,
  version: '1',
  dataVersion: '3.8',
  actions,
  hitEnergy,
  resources: { [gauge]: 3, [wall]: 3, resonance: 125 },
  passives: ['护心', '岿然'],
  passiveCooldowns: [],
  cooldownGroups: [fourth],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  transfer: {
    source: '千钧',
    stat: 'amplification',
    value: 0.38,
    damageType: 'resonanceSkill',
    untilSwap: true,
    seconds: 14,
  },
  airborne,
  clearStatesOnEcho: [window],
  clearStatesOnDodgeSuccess: [guard, window],
  validInitialState(s) {
    const hasWall = wallCount(s) > 0;
    return (
      Number.isInteger(s.resources[gauge].value) &&
      Number.isInteger(wallCount(s)) &&
      s.states.has(wall) === hasWall &&
      (!s.cooldowns.has(fourth) || s.sequence >= 4) &&
      [...s.states].every(
        name => [wall, guard, window, shield].includes(name) || (name === fourth && s.sequence >= 4),
      ) &&
      (!s.states.has(guard) || s.active) &&
      (!s.states.has(window) || (s.active && !s.states.has(guard)))
    );
  },
  resolve(s) {
    const previous = s.previous ?? '';
    const next = previous === '切入' ? 2 : (names.indexOf(previous) + 1) % 4;
    const stage = forte.indexOf(previous) + 1;
    const canForte = s.states.has(window) && stage < 3 && s.resources[gauge].value > 0;
    return {
      basicAttack:
        previous === 'dodgeSuccess'
          ? '闪避反击'
          : airborne(s)
            ? '空中攻击'
            : canForte
              ? forte[stage]
              : s.states.has(window)
                ? names[3]
                : names[next],
      heavyAttack: s.states.has(guard) ? '重击' : guard,
      resonanceSkill: skill.id,
      liberation: '不动如山',
      swapIn: '切入',
      swapOut: '切出',
      intro: '携攻守阵',
      jump: '起跳',
      land: '落地',
      dodge: '闪避',
    };
  },
  check(id, s) {
    if (id === counter && !s.states.has(guard)) return { type: 'pending_state', state: guard };
    if (s.states.has(guard) && ![counter, '重击', '闪避', '切出', '千钧'].includes(id))
      return { type: 'pending_state', state: guard };
    if (forte.includes(id) && s.resources[gauge].value < 1)
      return { type: 'insufficient_resource', resource: gauge, current: s.resources[gauge].value, required: 1 };
    if (airborne(s) && [guard, '重击', '起跳'].includes(id)) return { type: 'airborne' };
    if (!airborne(s) && id === '落地') return { type: 'grounded' };
  },
  adjustAction(action, s) {
    if (action.id === '重击' && s.states.has(guard)) return { ...action, staminaCost: undefined, consumeState: guard };
    return action;
  },
  modifiers(action, s) {
    const modifiers: ReturnType<NonNullable<CharacterModel['modifiers']>> = [];
    if (wallCount(s) > 0 && s.passives.has('护心')) modifiers.push({ source: '护心', stat: 'defPercent', value: 0.15 });
    if (s.states.has(fourth)) modifiers.push({ source: fourth, stat: 'defPercent', value: 0.5 });
    if (s.sequence >= 2 && action.damageType === 'liberation')
      modifiers.push(
        { source: '假泯于众人', stat: 'critRate', value: 0.2 },
        { source: '假泯于众人', stat: 'critDamage', value: 0.2 },
      );
    if (s.sequence >= 5 && action.node === 7 && action.damageType === 'basic')
      modifiers.push({ source: '解市井民忧', stat: 'damageBonus', value: 0.5 });
    if (s.sequence >= 6 && wallCount(s) > 0 && (action.damageType === 'basic' || action.damageType === 'heavy'))
      modifiers.push({
        source: '护城邦安危',
        stat: action.damageType === 'basic' ? 'basicBonus' : 'heavyBonus',
        value: 0.4,
      });
    return modifiers;
  },
  onCast(action, s) {
    if ([skill.id, skillCounter].includes(action.id))
      return {
        gains: [{ resource: wall, amount: 3 }],
        states: [{ name: wall, seconds: s.sequence >= 3 ? 30 : 15 }],
        heals: [{ source: skill.id, target: 'active', attribute: 'defense', node: 2, rates: healingRates }],
      };
    return {};
  },
  onHit(action, s) {
    const stage = forte.indexOf(action.id);
    if (stage >= 0)
      return {
        costs: [{ resource: gauge, amount: 1 }],
        shields: [
          {
            source: shield,
            node: 7,
            attribute: 'defense',
            rates: shieldRates[stage],
            seconds: 18,
            bonus: s.sequence >= 1 ? 0.4 : 0,
          },
        ],
        resonance: s.sequence >= 5 ? 20 : undefined,
        resonanceSource: '解市井民忧',
        states: [{ name: shield, seconds: 18 }],
      };
    if (action.id === names[3]) return convert(s, wallCount(s)) ?? {};
    return {};
  },
  onComplete(action) {
    return action.id === skillCounter
      ? [
          {
            source: counter,
            node: 1,
            attribute: 'defense',
            damageType: 'heavy',
            damageId: 1601028001,
            hitEnergy: true,
          },
        ]
      : [];
  },
  onFinish(action, s) {
    if (action.id === counter || action.id === skillCounter) return counterFinish(s);
    if (action.id === '携攻守阵') return { states: [{ name: window }] };
    if (forte.includes(action.id) && action.id !== forte[2] && s.resources[gauge].value > 0) return {};
    return { removeStates: [window, ...(['闪避', '切出', '千钧'].includes(action.id) ? [guard] : [])] };
  },
  onDamageTaken(s) {
    const conversion = convert(s, Math.min(1, wallCount(s)));
    const guarding = s.active && s.states.has(guard);
    if (!conversion && !guarding) return;
    return {
      ...conversion,
      damageReduction: [
        ...(guarding ? [{ source: guard, ratio: 0.35 }] : []),
        ...(conversion ? [{ source: wall, ratio: 0.15 }] : []),
      ],
    };
  },
  damageTakenAction(s) {
    return s.active && s.states.has(guard) ? counter : undefined;
  },
  expiryAction(name, s) {
    return name === guard && s.active ? counter : undefined;
  },
  onExpiryEffect(name, s) {
    return name === wall ? convert(s, wallCount(s)) : undefined;
  },
};
