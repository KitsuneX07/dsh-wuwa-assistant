import type { Action, CharacterModel, Gain, Modifier, State } from '../../../engine/model.ts';
import type { Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 尘微之声 = '尘微之声';
const 鸣奏 = '重击·鸣奏';
const 余音 = '重击·余音';
const 普攻 = [...'一二三四'].map(n => `普攻第${n}段`);
const 旋音 = '浮声千斩·旋音';
const 回声 = '浮声千斩·回声';
const 战技 = '浮声千斩';
const 解放 = '回响奏鸣';
const 鸣奏窗口 = '鸣奏可用';
const 回声窗口 = '回声可用';
const 余音窗口 = '余音可用';
const 空中 = '空中';
const 反击 = '闪避反击';
const video = 'https://www.bilibili.com/video/BV1EzKnebEKg/';
const wiki = 'https://wikiwiki.jp/w-w/漂泊者#ability_guide';
const gauge = (
  amount: number,
  source = `${video}?t=338`,
  method: NonNullable<Gain['estimate']>['method'] = 'gauge_reading',
): Gain => ({
  resource: 尘微之声,
  amount,
  estimate: { source, method },
});
const basic = (id: string, hits: readonly number[], amount: number): Action => ({
  id,
  input: 'basicAttack',
  node: 1,
  damageType: 'basic',
  hits,
  gainOnHit: gauge(amount),
});
const heavy = (id: string, hits: readonly number[], amount: number): Action => ({
  id,
  input: 'basicAttack',
  node: 1,
  damageType: 'heavy',
  hits,
  gainOnHit: gauge(amount),
});
const second = basic(普攻[1], [1502002001], 5);
const aerial = {
  ...basic('空中攻击', [1502009002], 2),
  staminaCost: 30,
  gainOnHit: gauge(2, '普攻第一段', 'similar_basic'),
} satisfies Action;
const actions: Action[] = [
  basic(普攻[0], [1502001001], 3),
  second,
  basic(普攻[2], Array(5).fill(1502003001), 8),
  { ...basic(普攻[3], [1502004001], 10), gainOnHit: gauge(10, `${video}?t=130`), explicitVariant: true },
  { ...heavy('重击', Array(5).fill(1502008001), 10), input: 'heavyAttack', staminaCost: 25 },
  heavy(鸣奏, [1502006001], 4),
  { ...heavy(余音, [1502007002], 40), gainOnHit: gauge(40, wiki) },
  { ...heavy(反击, [1502007003], 8), gainOnHit: gauge(8, '重击·鸣奏', 'similar_heavy'), counter: true },
  aerial,
  {
    id: 战技,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: [1502100101],
    selectionResource: 尘微之声,
    cooldown: 'resonanceSkill',
    cooldownSeconds: 6,
  },
  {
    id: 旋音,
    input: 'resonanceSkill',
    node: 7,
    damageType: 'resonanceSkill',
    hits: [1502100201, 1502100201, 1502100205],
    selectionResource: 尘微之声,
    cost: { resource: 尘微之声, amount: 50 },
    cooldown: 'resonanceSkill',
    cooldownSeconds: 6,
    enter: 回声窗口,
  },
  {
    id: 回声,
    input: 'basicAttack',
    node: 7,
    damageType: 'resonanceSkill',
    hits: [1502005001, 1502005002],
    consumeState: 回声窗口,
  },
  {
    id: 解放,
    input: 'liberation',
    node: 3,
    damageType: 'liberation',
    hits: [1502100303, 1502110101],
    cost: { resource: 'resonance', amount: 125 },
    cooldown: 'liberation',
    cooldownSeconds: 20,
  },
  {
    id: '震声',
    input: 'intro',
    swap: 'in',
    node: 6,
    damageType: 'intro',
    hits: [1502009003],
    gain: { resource: 尘微之声, amount: 50 },
  },
  { ...second, id: '切入', input: 'swapIn', swap: 'in' },
  { id: '回声切回', input: 'swapIn', swap: 'in', hits: [] },
  { ...aerial, id: '空中切入', input: 'swapIn', swap: 'in', explicitVariant: true },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: '瞬刻', input: 'swapOut', swap: 'out', handover: true, explicitVariant: true, hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
];

function nextBasic(s: State) {
  if (s.states.has(空中)) return '空中攻击';
  if (s.previous === 'dodgeSuccess') return 反击;
  if (s.states.has(回声窗口)) return 回声;
  if (s.states.has(鸣奏窗口)) return 鸣奏;
  if (s.states.has(余音窗口)) return 余音;
  if (s.previous === '切入') return 普攻[2];
  return 普攻[(普攻.indexOf(s.previous ?? '') + 1) % 普攻.length];
}
const skill = (id: string) => id === 旋音 || id === 战技;

export const spectroRover: CharacterModel = {
  id: 1502,
  version: '1',
  dataVersion: '3.8',
  modeledSequences: [1, 2, 3, 4, 5, 6],
  resources: { [尘微之声]: 100, resonance: 125 },
  hitEnergy,
  actions,
  passives: ['屏息', '静聆'],
  passiveCooldowns: [],
  clearStatesOnEcho: [鸣奏窗口, 回声窗口, 余音窗口, 空中],
  clearStatesOnDodgeSuccess: [鸣奏窗口, 回声窗口, 余音窗口],
  validInitialState(s) {
    return [...s.states].every(name => [鸣奏窗口, 回声窗口, 余音窗口, 空中].includes(name)) && s.states.size <= 1;
  },
  airborne(s) {
    return s.states.has(空中);
  },
  resolve(s) {
    const afterSecond = s.previous === 普攻[1] || s.previous === '切入';
    const afterThird = s.previous === 普攻[2] && s.states.has(鸣奏窗口);
    return {
      basicAttack: nextBasic(s),
      heavyAttack: afterSecond ? 普攻[2] : afterThird ? 鸣奏 : '重击',
      resonanceSkill: s.resources[尘微之声].value >= 50 ? 旋音 : 战技,
      liberation: 解放,
      intro: '震声',
      swapIn: s.states.has(回声窗口) ? '回声切回' : '切入',
      swapOut: '切出',
      jump: '起跳',
      land: '落地',
      dodge: '闪避',
    };
  },
  check(id, s) {
    if (id === 旋音 && s.resources[尘微之声].value < 50)
      return { type: 'insufficient_resource', resource: 尘微之声, current: s.resources[尘微之声].value, required: 50 };
    if (id === 普攻[3] && s.previous !== 普攻[2]) return { type: 'not_applicable' };
    if (id === '起跳' && s.states.has(空中)) return { type: 'airborne' };
    if (id === '落地' && !s.states.has(空中)) return { type: 'grounded' };
    if (s.states.has(空中) && (skill(id) || id === '重击' || id === 解放)) return { type: 'airborne' };
  },
  modifiers(action, s) {
    const result: Modifier[] = [];
    if (s.sequence >= 2) result.push({ source: '微物细语', stat: 'spectroBonus', value: 0.2 });
    if (s.sequence >= 5 && action.damageType === 'liberation')
      result.push({ source: '回声流转', stat: 'liberationBonus', value: 0.4 });
    return result;
  },
  adjustAction(action, s) {
    if (action.id === 回声 && s.passives.has('屏息'))
      return {
        ...action,
        modifiers: [{ source: '屏息', stat: 'damageBonus', value: 0.6 }],
      };
    return action;
  },
  onCast(action, s) {
    const effect: Support = {};
    if (skill(action.id) && s.sequence >= 1)
      effect.buffs = [{ source: '始源纪行', stat: 'critRate', value: 0.15, seconds: 7, scope: 'self' }];
    if (action.id === 鸣奏 && s.passives.has('静聆'))
      effect.buffs = [{ source: '静聆', stat: 'attackPercent', value: 0.15, seconds: 5, scope: 'self' }];
    if (action.id === 解放 && s.sequence >= 4)
      effect.periodicHealing = [
        { state: '连音扫弦', count: 5, interval: 1, heal: { source: '连音扫弦', target: 'team', ratio: 0.2 } },
      ];
    return effect;
  },
  onHit(action, s, index) {
    const effect: Support = {};
    if (action.id === 旋音 && index < 2)
      effect.frazzle = index === 0 ? { stacks: 1, preventDecay: { source: '微光', seconds: 9 } } : { stacks: 1 };
    if (action.id === 解放 && index === 1) effect.frazzle = { stacks: 6 };
    if (skill(action.id) && s.sequence >= 6)
      effect.targetModifiers = [{ source: '长路归鸣', stat: 'spectroResistance', value: -0.1, seconds: 20 }];
    return effect;
  },
  onFinish(action) {
    if (action.id === 旋音 || action.id === '回声切回') return { removeStates: [鸣奏窗口, 余音窗口, 空中] };
    if (action.id === '切出') return { removeStates: [鸣奏窗口, 余音窗口, 空中] };
    if (action.id === 普攻[2] || action.id === '重击')
      return { states: [{ name: 鸣奏窗口 }], removeStates: [回声窗口, 余音窗口, 空中] };
    if (action.id === 鸣奏 || action.id === 反击)
      return { states: [{ name: 余音窗口 }], removeStates: [鸣奏窗口, 回声窗口, 空中] };
    if (action.id === '起跳') return { states: [{ name: 空中 }], removeStates: [鸣奏窗口, 回声窗口, 余音窗口] };
    return { removeStates: [鸣奏窗口, 回声窗口, 余音窗口, 空中] };
  },
};

// The male and female forms share skill rules; Nanoka 1501 omits the otherwise matching 鸣奏 damage ID.
export const maleSpectroRover: CharacterModel = { ...spectroRover, id: 1501 };
