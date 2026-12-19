import type { Action, CharacterModel, Gain, Modifier, State } from '../../../engine/model.ts';
import type { FollowUp } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const anger = '怒气值';
const variation = '激昂变奏';
const fugue = '怒火赋格';
const boost = '怒气额外回复';
const harmonic = '密接和应';
const rhapsody = '浮翼狂想';
const marcato = '加强音';
const rhythm = '节奏自由';
const anthem = '虚伪的赞美诗';
const intro = '不协和音';
const outro = '怒意移调';
const gaugeSource = 'https://wikiwiki.jp/w-w/モルトフィー#forte_circuit';

const circuit = (amount: number) => ({ resource: anger, amount });
const measured = (amount: number): Gain => ({
  ...circuit(amount),
  estimate: { source: gaugeSource, method: 'gauge_reading' },
});
// Values are full-action totals. The sources do not give a gain for each projectile.
const attack = (
  id: string,
  hits: number[],
  amount: number,
  boosted?: number,
  options: Partial<Pick<Action, 'input' | 'damageType' | 'staminaCost' | 'counter' | 'explicitVariant' | 'swap'>> = {},
): Action => ({
  id,
  input: 'basicAttack',
  node: 1,
  damageType: 'basic',
  hits,
  gainOnHit: measured(amount),
  ...(boosted === undefined ? {} : { gainOnHitWhile: { state: boost, gain: measured(boosted) } }),
  ...options,
});
const basics = ['普攻第一段', '普攻第二段', '普攻第三段', '普攻第四段'];
const lastHits = [1204004001, 1204004002, 1204004003, 1204004004, 1204004005];
const firstAir = '空中攻击第一段';
const secondAir = '空中攻击第二段';
const airSwap = '空中切入';
const aimed = '瞄准射击';
const charged = '完全蓄力重击';
const liberation: Action = {
  id: '暴烈终曲',
  input: 'liberation',
  node: 3,
  damageType: 'liberation',
  hits: [1204030015],
  cooldown: 'liberation',
  cost: { resource: 'resonance', amount: 125 },
};
const actions: Action[] = [
  attack(basics[0], [1204001001], 5, 12),
  attack(basics[1], [1204002001, 1204002002], 10, 24),
  attack(basics[2], [1204003001], 10, 18),
  attack(basics[3], lastHits, 25, 60),
  attack(aimed, [1204008023], 7, undefined, { input: 'heavyAttack', damageType: 'heavy', explicitVariant: true }),
  attack(charged, [1204008024], 13, undefined, { input: 'heavyAttack', damageType: 'heavy' }),
  attack(firstAir, [1204005001], 2, 9, { staminaCost: 5 }),
  attack(secondAir, [1204005002], 2, 9, { staminaCost: 5 }),
  attack('闪避反击', [1204003002], 20, undefined, { counter: true }),
  attack('切入', lastHits, 25, 60, { input: 'swapIn', swap: 'in' }),
  attack(airSwap, [1204005001], 2, 9, { input: 'swapIn', swap: 'in', explicitVariant: true }),
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: outro, input: 'swapOut', swap: 'out', hits: [], handover: true, explicitVariant: true },
  {
    id: intro,
    input: 'intro',
    swap: 'in',
    node: 6,
    damageType: 'intro',
    hits: [1204010001],
    gainOnHit: measured(60),
  },
  {
    id: variation,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: [1204006010],
    cooldown: 'resonanceSkill',
    selectionResource: anger,
    gainOnHit: measured(40),
  },
  {
    id: fugue,
    input: 'resonanceSkill',
    node: 7,
    damageType: 'resonanceSkill',
    hits: [1204006020],
    cost: circuit(100),
    selectionResource: anger,
  },
  liberation,
];

const airborne = (state: State) => ['起跳', firstAir, secondAir, airSwap].includes(state.previous ?? '');
const isSkill = (id: string) => id === variation || id === fugue;
function marcatoHits(count: number, state: State, chainFive = false): FollowUp[] {
  const duringLiberation = state.states.has(rhapsody);
  const modifiers: Modifier[] = [];
  if (state.sequence >= 3 && duringLiberation)
    modifiers.push({ source: '预热的宣叙调', stat: 'critDamage', value: 0.3 });
  if (chainFive) modifiers.push({ source: '葬送的四重奏', stat: 'damageBonus', value: -0.5 });
  const buff =
    duringLiberation && state.passives.has(rhythm)
      ? {
          source: rhythm,
          stat: 'damageBonus' as const,
          value: 0.015,
          maxStacks: 50,
          scope: 'self' as const,
          seconds: state.sequence >= 4 ? 17 : 10,
          untilState: rhapsody,
          coordinatedOnly: true,
        }
      : undefined;
  return Array.from({ length: count }, () => ({
    source: marcato,
    node: 3,
    damageType: 'liberation',
    damageId: 1204020010,
    coordinated: true,
    modifiers,
    buff,
  }));
}

export const mortefi: CharacterModel = {
  id: 1204,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  passives: [harmonic, rhythm],
  passiveCooldowns: [],
  cooldownGroups: [marcato, anthem],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  resources: { resonance: 125, [anger]: 100 },
  actions,
  validInitialState: state =>
    [...state.states].every(
      name => name === boost || name === rhapsody || (name === harmonic && state.passives.has(harmonic)),
    ) &&
    (state.sequence >= 2 || !state.cooldowns.has(anthem)),
  airborne,
  resolve(state) {
    const { previous } = state;
    const next = previous ? basics.indexOf(previous) + 1 : 0;
    const basicAttack = airborne(state)
      ? previous === firstAir || previous === airSwap
        ? secondAir
        : firstAir
      : previous === 'dodgeSuccess'
        ? '闪避反击'
        : basics[next % basics.length];
    return {
      basicAttack,
      heavyAttack: charged,
      resonanceSkill: state.resources[anger].value === 100 ? fugue : variation,
      liberation: liberation.id,
      dodge: '闪避',
      jump: '起跳',
      land: '落地',
      swapIn: '切入',
      swapOut: '切出',
      intro,
    };
  },
  check(id, state) {
    if (id === '落地' && !airborne(state)) return { type: 'grounded' };
    if (airborne(state) && (id === aimed || id === charged || id === '起跳' || id === liberation.id || isSkill(id)))
      return { type: 'airborne' };
  },
  onCast(action, state) {
    if (action.id === variation)
      return {
        states: [
          { name: boost, seconds: 5 },
          ...(state.passives.has(harmonic) ? [{ name: harmonic, seconds: 8 }] : []),
        ],
      };
    if (action.id === liberation.id)
      return {
        states: [{ name: rhapsody, seconds: state.sequence >= 4 ? 17 : 10 }],
        ...(state.sequence >= 6 && {
          buffs: [{ source: '盛怒的无言歌', stat: 'attackPercent', value: 0.2, scope: 'team', seconds: 20 }],
        }),
      };
    return {};
  },
  modifiers(action, state) {
    return action.node === 7 && state.states.has(harmonic)
      ? [{ source: harmonic, stat: 'resonanceSkillBonus', value: 0.25 }]
      : [];
  },
  coordinatedAttack(trigger, state) {
    if (!state.states.has(rhapsody)) return;
    const count =
      trigger.type === 'skillCast'
        ? state.sequence >= 1
          ? 2
          : 0
        : trigger.damageType === 'heavy'
          ? 2
          : trigger.damageType === 'basic'
            ? 1
            : 0;
    if (count) return { group: marcato, cooldown: 0.35, hits: marcatoHits(count, state) };
  },
  followUps(action, state) {
    return action && isSkill(action.id) && state.sequence >= 5 ? marcatoHits(4, state, true) : [];
  },
  echoCastEnergy: { source: anthem, sequence: 2, amount: 10, seconds: 20 },
  transfer: { source: outro, stat: 'amplification', value: 0.38, seconds: 14, damageType: 'heavy', untilSwap: true },
};
