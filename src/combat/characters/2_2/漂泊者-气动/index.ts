import type { Action, CharacterModel, State } from '../../../engine/model.ts';
import type { Support } from '../../../engine/support.ts';
import { healing, hitEnergy } from './data.ts';

const 普攻 = ['一', '二', '三', '四'].map(n => `普攻第${n}段`);
const 重击 = '重击';
const 绞息 = '重击·绞息';
const 空攻 = '空中攻击';
const 长按下落 = '空中攻击·长按';
const 反击 = '闪避反击';
const 苍息 = '苍息破象';
const 碧霄 = '碧霄断行';
const 抃风 = ['抃风儛润第一段', '抃风儛润第二段'];
const 缥缈 = ['缥缈无相第一段', '缥缈无相第二段'];
const 万象 = '万象归墟';
const 变奏 = '狂岚未尽';
const 延奏 = '流风回响';
const 空中 = '空中';
const 空中窗口 = ['抃风儛润第一段可用', '抃风儛润第二段可用'];
const 落地窗口 = '下落衔接';
const 续段 = '缥缈无相第二段可用';
const 自动续段 = '缥缈无相自动续段窗口';
const 二链 = '流光乍隐于长夜';
const 急救 = '流光乍隐于长夜·急救';
const 绞息窗口 = '绞息衔接';
const 重击窗口 = '重击后衔接';
const 弦风息 = (amount: number) => ({ resource: '弦风息', amount });
const airborne = (s: State) => s.states.has(空中);
const full = (s: State) => s.resources.弦风息.value === 120;
const 零碎刃 = Array<number>(25).fill(1406003003);
const 下落: Action = {
  id: 空攻,
  input: 'basicAttack',
  node: 1,
  damageType: 'basic',
  hits: [1406007002],
  staminaCost: 30,
};
const 第二段: Action = {
  id: 普攻[1],
  input: 'basicAttack',
  node: 1,
  damageType: 'basic',
  hits: [1406002001, 1406002002],
};

const actions: Action[] = [
  { id: 普攻[0], input: 'basicAttack', node: 1, damageType: 'basic', hits: [1406001001] },
  第二段,
  {
    id: 普攻[2],
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    hits: [1406003001, ...零碎刃],
    gainOnHit: 弦风息(10),
  },
  { id: 普攻[3], input: 'basicAttack', node: 1, damageType: 'basic', hits: [1406004001], gainOnHit: 弦风息(10) },
  {
    id: 重击,
    input: 'heavyAttack',
    node: 1,
    damageType: 'heavy',
    hits: [1406204002, 1406204002, 1406204002],
    staminaCost: 25,
  },
  { id: 绞息, input: 'heavyAttack', node: 1, damageType: 'heavy', hits: [1406004002, 1406004003], staminaCost: 25 },
  下落,
  { ...下落, id: 长按下落, input: 'heavyAttack' },
  {
    id: 反击,
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    hits: [1406013001, ...零碎刃],
    gainOnHit: 弦风息(10),
    counter: true,
  },
  {
    id: 苍息,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: [1406103001, 1406103002],
    cooldown: 苍息,
    cooldownSeconds: 3,
    selectionResource: '弦风息',
  },
  {
    id: 碧霄,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: [1406204004, 1406204004, 1406204004, 1406204003],
    cooldown: 碧霄,
    cooldownSeconds: 12,
  },
  {
    id: 抃风[0],
    input: 'basicAttack',
    node: 7,
    damageType: 'resonanceSkill',
    hits: [1406005001],
    gainOnHit: 弦风息(25),
  },
  {
    id: 抃风[1],
    input: 'basicAttack',
    node: 7,
    damageType: 'resonanceSkill',
    hits: [1406006001],
    gainOnHit: 弦风息(25),
  },
  {
    id: 缥缈[0],
    input: 'resonanceSkill',
    node: 7,
    damageType: 'resonanceSkill',
    hits: Array<number>(5).fill(1406202001),
    cost: 弦风息(60),
    selectionResource: '弦风息',
  },
  {
    id: 缥缈[1],
    input: 'resonanceSkill',
    node: 7,
    damageType: 'resonanceSkill',
    hits: [1406202002],
    cost: 弦风息(60),
    consumeState: 续段,
  },
  {
    id: 万象,
    input: 'liberation',
    node: 3,
    damageType: 'liberation',
    hits: [1406301001],
    cost: { resource: 'resonance', amount: 150 },
    cooldown: 'liberation',
    cooldownSeconds: 24,
  },
  {
    id: 变奏,
    input: 'intro',
    swap: 'in',
    node: 6,
    damageType: 'intro',
    hits: [1406401001, 1406401002],
    gain: 弦风息(20),
  },
  { ...第二段, id: '切入', input: 'swapIn', swap: 'in' },
  { ...下落, id: '空中切入', input: 'swapIn', swap: 'in', explicitVariant: true },
  { id: '抃风儛润切回', input: 'swapIn', swap: 'in', hits: [] },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: 延奏, input: 'swapOut', swap: 'out', handover: true, explicitVariant: true, hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
];
function basic(s: State) {
  if (s.states.has(续段)) return 缥缈[1];
  if (s.previous === 'dodgeSuccess') return 反击;
  if (airborne(s)) return s.states.has(空中窗口[0]) ? 抃风[0] : s.states.has(空中窗口[1]) ? 抃风[1] : 空攻;
  if (s.states.has(落地窗口)) return full(s) ? 缥缈[0] : 普攻[3];
  if (s.previous === '切入' || s.states.has(重击窗口)) return 普攻[2];
  if (s.previous === 反击) return 普攻[3];
  return 普攻[(普攻.indexOf(s.previous ?? '') + 1) % 普攻.length];
}
export const aeroRover: CharacterModel = {
  id: 1408,
  version: '1',
  dataVersion: '3.8',
  actions,
  hitEnergy,
  resources: { 弦风息: 120, resonance: 150 },
  passives: ['空渡浮尘', '无垠之风'],
  passiveCooldowns: [急救],
  cooldownGroups: [苍息, 碧霄],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  airborne,
  validInitialState(s) {
    return (
      [...s.states].every(name => [空中, ...空中窗口, 落地窗口, 续段, 自动续段, 绞息窗口, 重击窗口].includes(name)) &&
      Number.isInteger(s.resources.弦风息.value) &&
      空中窗口.filter(name => s.states.has(name)).length <= 1 &&
      (!空中窗口.some(name => s.states.has(name)) || airborne(s)) &&
      (!s.states.has(落地窗口) || !airborne(s)) &&
      (!s.states.has(续段) || (s.active && !airborne(s) && s.resources.弦风息.value >= 60)) &&
      (!s.states.has(自动续段) || s.states.has(续段)) &&
      (!(s.states.has(重击窗口) || s.states.has(绞息窗口)) || (s.active && !airborne(s))) &&
      !(s.states.has(重击窗口) && s.states.has(绞息窗口))
    );
  },
  resolve(s) {
    return {
      basicAttack: basic(s),
      heavyAttack: airborne(s) ? 长按下落 : s.states.has(绞息窗口) || s.states.has(重击窗口) ? 绞息 : 重击,
      resonanceSkill: s.states.has(续段) ? 缥缈[1] : airborne(s) ? 碧霄 : full(s) ? 缥缈[0] : 苍息,
      liberation: 万象,
      intro: 变奏,
      swapIn: 空中窗口.some(name => s.states.has(name)) ? '抃风儛润切回' : '切入',
      swapOut: '切出',
      dodge: '闪避',
      jump: '起跳',
      land: '落地',
    };
  },
  check(id, s) {
    if (id === 缥缈[0] && !full(s))
      return { type: 'insufficient_resource', resource: '弦风息', current: s.resources.弦风息.value, required: 120 };
    if (id === 缥缈[1] && !s.states.has(续段)) return { type: 'pending_state', state: 续段 };
    if (id === '起跳' && airborne(s)) return { type: 'airborne' };
    if (id === '落地' && !airborne(s)) return { type: 'grounded' };
  },
  actionOnExit(s) {
    return s.states.has(自动续段) ? 缥缈[1] : undefined;
  },
  adjustAction(a, s) {
    if (a.node === undefined) return a;
    if (s.sequence >= 5 && a.id === 万象) return { ...a, hits: [1406301301] };
    if (s.sequence >= 6 && a.id === 缥缈[0]) return { ...a, hits: Array<number>(5).fill(1406202601) };
    if (s.sequence >= 6 && a.id === 缥缈[1]) return { ...a, hits: [1406202602] };
    return a;
  },
  modifiers(_, s) {
    return s.sequence >= 3 ? [{ source: '虚相陷落于掌中', stat: 'aeroBonus', value: 0.15 }] : [];
  },
  onCast(a, s) {
    const effect: Support = {};
    if (a.id === 变奏 && s.passives.has('空渡浮尘'))
      effect.buffs = [{ source: '空渡浮尘', stat: 'attackPercent', value: 0.2, scope: 'self', seconds: 10 }];
    if (抃风.includes(a.id)) {
      if (s.sequence >= 4)
        effect.buffs = [
          { source: '界限崩折于刹那', stat: 'resonanceSkillBonus', value: 0.15, scope: 'self', seconds: 5 },
        ];
      effect.heals = [{ source: a.id, target: 'team', node: 7, rates: healing[7] }];
    }
    if (缥缈.includes(a.id) && s.sequence >= 2)
      effect.periodicHealing = [
        {
          state: 二链,
          count: 10,
          interval: 3,
          heal: { source: 二链, target: 'active', ratio: 0.2 },
          lowHp: { source: 急救, threshold: 0.35, missingHpRatio: 0.1, cooldown: 10 },
        },
      ];
    if (a.id === 延奏)
      effect.partyHitWindow = {
        source: 延奏,
        seconds: 30,
        erosionLimit: { source: '流风回响·风蚀上限', stacks: 3, seconds: 10 },
      };
    return effect;
  },
  onHit(a, s, index) {
    if (a.id === 碧霄 && index === a.hits.length - 1) return { erosion: { convert: true } };
    if (a.id === 万象)
      return {
        heals: [
          {
            source: 万象,
            target: 'team',
            node: 3,
            rates: healing[3],
            ...(s.passives.has('无垠之风') && { bonus: 0.2 }),
          },
        ],
      };
    return {};
  },
  onFinish(a, s) {
    const id = a.id;
    if (id === '抃风儛润切回') return {};
    if (a.swap === 'out' && 空中窗口.some(name => s.states.has(name)))
      return { removeStates: [落地窗口, 续段, 自动续段] };
    const effect: Support = { removeStates: [...空中窗口, 落地窗口, 续段, 自动续段, 空中, 绞息窗口, 重击窗口] };
    if (id === 重击) effect.states = [{ name: 重击窗口 }];
    if ([普攻[2], 反击].includes(id)) effect.states = [{ name: 绞息窗口 }];
    if ([苍息, 绞息, 变奏].includes(id)) effect.states = [{ name: 空中 }, { name: 空中窗口[0] }];
    if (id === 抃风[0]) effect.states = [{ name: 空中 }, { name: 空中窗口[1] }];
    if ([抃风[1], 碧霄, '起跳'].includes(id)) effect.states = [{ name: 空中 }];
    if (id === '闪避' && airborne(s)) effect.states = [{ name: 空中 }];
    if ([空攻, 长按下落, '空中切入'].includes(id)) effect.states = [{ name: 落地窗口 }];
    if (id === 缥缈[0]) effect.states = [{ name: 续段 }, { name: 自动续段 }];
    return effect;
  },
  onExpiryEffect(name) {
    if (name === 续段) return { removeStates: [自动续段] };
    if (name === 空中) return { removeStates: 空中窗口 };
  },
};
export const maleAeroRover: CharacterModel = { ...aeroRover, id: 1406 };
