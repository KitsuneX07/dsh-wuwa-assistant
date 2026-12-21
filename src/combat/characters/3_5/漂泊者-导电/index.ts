import {
  ELECTRO_FLARE,
  type Action,
  type CharacterModel,
  type Element,
  type Gain,
  type State,
} from '../../../engine/model.ts';
import type { Support } from '../../../engine/support.ts';
import { healing, hitEnergy } from './data.ts';

const 普攻 = ['一', '二', '三', '四'].map(n => `普攻第${n}段`);
const 湮空 = ['一', '二', '三'].map(n => `空中攻击·湮灭第${n}段`);
const 地技 = ['衍射', '湮灭'].flatMap(e => ['一', '二', '三'].map(n => `千声翻涌·${e}第${n}段`));
const 空技 = ['湮灭', '气动'].flatMap((e, i) =>
  ['一', '二', '三'].slice(0, i ? 2 : 3).map(n => `千声翻涌·${e}空中攻击第${n}段`),
);
const 格挡 = '格挡架势';
const 逆转 = '普攻·逆转一击';
const 崩解 = '普攻·逆转一击·崩解';
const 反击窗口 = '逆转一击·崩解待用';
const 自动崩解 = '逆转一击·崩解触发';
const 瞬身 = '闪避·瞬身';
const 空中 = '空中';
const 空攻 = '空中攻击';
const 闪反 = '闪避反击';
const 空反 = '空中闪避反击';
const 雷引 = '雷引';
const 克敌 = '普攻·克敌';
const 超负荷 = '超负荷';
const 长超 = '超负荷·长按';
const 临界 = '临界共鸣';
const 离战 = '非战斗状态';
const 上挑 = '千声翻涌·气动';
const 下落 = '千声翻涌·气动下落攻击';
const 剑止 = '千声翻涌·剑止万律';
const 雷陨 = '雷陨';
const 聚气 = `${剑止}·聚气`;
const 剑气 = `${剑止}·剑气`;
const 剑气窗口 = `${剑气}待命中`;
const 聚气窗口 = `${聚气}持续`;
const 解放 = '最终战略';
const 变奏 = '不啻惊雷';
const 延奏 = '殷殷其雷';
const 普连 = 普攻.slice(1).map(n => `${n}待用`);
const 湮连 = 湮空.map(n => `${n}待用`);
const 地连 = [...地技, 剑止].map(n => `${n}待用`);
const 空连 = [...空技, 下落].map(n => `${n}待用`);
const 克敌窗口 = `${克敌}待用`;
const windows = [...普连, ...湮连, ...地连, ...空连, 反击窗口, 克敌窗口];
const repeated = (id: number, n: number) => Array<number>(n).fill(id);
const has = (s: State, name: string) => s.states.has(name);
const airborne = (s: State) => has(s, 空中);
const critical = (s: State) => has(s, 临界);
const full = (s: State) => s.resources.电涌.value === 120;
const mark = (name: string) => ({ name });
const estimate = {
  source: 'BV1stNw68EDK 03:48–04:04, 04:10–04:35, 05:30–06:56 gauge reading; split multi-hit gains provisionally',
  method: 'gauge_reading',
} as const;
const credit = (resource: string, amount: number): Gain => ({ resource, amount, estimate });
function hitGains(resource: string, hits: readonly number[], amount: number) {
  // Divide the observed stage total among its actual hits; the gauge is only readable at stage boundaries.
  return Object.fromEntries(
    hits.map((_, index) => [
      index,
      credit(resource, Math.floor(amount / hits.length) + (index < amount % hits.length ? 1 : 0)),
    ]),
  );
}
type DamageAction = Extract<Action, { node: number }>;
function basic(id: string, hits: number[], amount: number, extra: Partial<DamageAction> = {}): DamageAction {
  return {
    id,
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    hits,
    hitGains: hitGains('电涌', hits, amount),
    ...extra,
  };
}
function skill(
  id: string,
  hits: number[],
  element: Element,
  amount: number,
  extra: Partial<DamageAction> = {},
): DamageAction {
  return {
    id,
    input: 'resonanceSkill',
    node: 7,
    damageType: 'resonanceSkill',
    hits,
    element,
    hitGains: hitGains('霆怒', hits, amount),
    ...extra,
  };
}
const 普通 = [
  basic(普攻[0], [1309001010], 5),
  basic(普攻[1], [1309002010, 1309002020], 5),
  basic(普攻[2], repeated(1309003010, 7), 15),
  basic(普攻[3], [1309004010, 1309004020], 20),
];
const 湮攻击 = [
  basic(湮空[0], [1309107001], 5, { element: 'havoc' }),
  basic(湮空[1], [1309108001], 5, { element: 'havoc' }),
  basic(湮空[2], [1309109001, 1309109002, 1309109003], 10, { element: 'havoc' }),
];
const 超击 = [...repeated(13091110200, 7), 13091110300, 13091110310];
const 界技 = [
  skill(地技[0], [13091250010], 'spectro', 5),
  skill(地技[1], [13091170100, 13091170200, 13091170300], 'spectro', 8),
  skill(地技[2], [13091180100, 13091180200], 'spectro', 10),
  skill(地技[3], [...repeated(13091190100, 3), 13091190200], 'havoc', 8),
  skill(地技[4], [...repeated(13091200100, 4), 13091200200], 'havoc', 8),
  skill(地技[5], [13091210010, 13091210020, 13091210030, 13091210040, 13091210050, 13091210060], 'havoc', 10),
  skill(剑止, [...repeated(13091260010, 5), 13091260020], 'aero', 10),
  skill(聚气, repeated(13091260010, 5), 'aero', 9, { explicitVariant: true }),
  skill(剑气, [13091260020], 'aero', 1, { continuation: true }),
  skill(上挑, [13091160100], 'aero', 5, { explicitVariant: true }),
  skill(空技[0], [13091220010], 'havoc', 5),
  skill(空技[1], [13091230010], 'havoc', 5),
  skill(空技[2], [13091240010, 13091240020, 13091240030], 'havoc', 10),
  skill(空技[3], [13091140100], 'aero', 5),
  skill(空技[4], [13091150100], 'aero', 5),
  skill(下落, [13091130100], 'aero', 10, { explicitVariant: true }),
];
const 界名 = 界技.map(a => a.id);
const 雷引攻击: Action = {
  id: 雷引,
  input: 'resonanceSkill',
  node: 2,
  damageType: 'resonanceSkill',
  hits: repeated(1309012010, 2),
  hitGains: hitGains('电涌', [1309012010, 1309012010], 20),
  cooldown: 雷引,
  cooldownSeconds: 10,
  selectionResource: '电涌',
};
const 超攻击: Action = {
  id: 超负荷,
  input: 'resonanceSkill',
  node: 7,
  damageType: 'resonanceSkill',
  hits: 超击,
  cooldown: 超负荷,
  cooldownSeconds: 25,
  selectionResource: '电涌',
};
const actions: Action[] = [
  ...普通,
  ...湮攻击,
  { id: 格挡, input: 'heavyAttack', hits: [], preparation: true, staminaCost: 20 },
  basic(逆转, [1309101013], 5, { input: 'heavyAttack', damageType: 'heavy' }),
  basic(崩解, [1309106010], 5, { explicitVariant: true, continuation: true, damageType: 'heavy' }),
  basic(空攻, [1309020010], 10, { staminaCost: 30 }),
  basic(闪反, [1309030010, 1309030020], 10, { counter: true }),
  basic(空反, [1309030030], 10, { counter: true, staminaCost: 30 }),
  雷引攻击,
  basic(克敌, [1309005010, 1309005020], 20, { node: 2 }),
  超攻击,
  { ...超攻击, id: 长超, explicitVariant: true },
  ...界技,
  {
    id: 解放,
    input: 'liberation',
    node: 3,
    damageType: 'liberation',
    hits: [13092000100],
    cost: { resource: 'resonance', amount: 125 },
    cooldown: 'liberation',
    cooldownSeconds: 25,
  },
  {
    id: 变奏,
    input: 'intro',
    swap: 'in',
    node: 6,
    damageType: 'intro',
    hits: [1309300010, 1309300010, 1309300020],
    hitGains: hitGains('电涌', [1309300010, 1309300010, 1309300020], 40),
  },
  { ...普通[0], id: '切入', input: 'swapIn', swap: 'in' },
  { id: '衔接切入', input: 'swapIn', swap: 'in', hits: [] },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: 延奏, input: 'swapOut', swap: 'out', hits: [], handover: true, explicitVariant: true },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: 瞬身, input: 'dodge', hits: [], staminaCost: 20 },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
];
function nextBasic(s: State) {
  if (s.previous === 'dodgeSuccess') return airborne(s) ? 空反 : 闪反;
  if (has(s, 格挡)) return 逆转;
  if (has(s, 克敌窗口)) return 克敌;
  const air = 湮连.findIndex(n => has(s, n));
  if (air >= 0) return 湮空[air];
  if (airborne(s)) return 空攻;
  const ground = 普连.findIndex(n => has(s, n));
  return 普攻[ground + 1];
}
function nextSkill(s: State) {
  if (has(s, 聚气窗口)) return 剑气;
  if (!critical(s)) return full(s) ? 超负荷 : 雷引;
  const air = 空连.findIndex(n => has(s, n));
  if (airborne(s)) return [...空技, 下落][Math.max(air, 0)];
  const ground = 地连.findIndex(n => has(s, n));
  return [...地技, 剑止][Math.max(ground, 0)];
}
function exitCritical(s: State): Support {
  return { removeStates: [临界, ...地连, ...空连], costs: [{ resource: '霆怒', amount: s.resources.霆怒.value }] };
}
export const electroRover: CharacterModel = {
  id: 1309,
  version: '1',
  dataVersion: '3.8',
  actions,
  hitEnergy,
  resources: { 电涌: 120, 霆怒: 100, resonance: 125 },
  passives: ['解明', '归枢'],
  passiveCooldowns: [],
  cooldownGroups: [雷引, 超负荷],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  airborne,
  staminaRecoveryBlockedBy: 格挡,
  derivedStates: [格挡, 临界, 离战, 剑气窗口, 自动崩解],
  transfer: {
    source: '电髓',
    stat: 'amplification',
    value: 0.25,
    seconds: 20,
    untilSwap: true,
    onStatusApplied: { source: 延奏, seconds: 14 },
  },
  validInitialState(s) {
    return (
      [...s.states].every(n => [格挡, 空中, 临界, 离战, 聚气窗口, 剑气窗口, ...windows].includes(n)) &&
      ['电涌', '霆怒'].every(resource => Number.isInteger(s.resources[resource].value)) &&
      critical(s) === s.resources.霆怒.value > 0 &&
      (!critical(s) || s.resources.电涌.value === 0) &&
      (!has(s, 格挡) || (s.active && !airborne(s) && s.stamina !== 0)) &&
      [普连, 湮连, 地连, 空连].every(group => group.filter(n => has(s, n)).length <= 1) &&
      (!普连.some(n => has(s, n)) || !airborne(s)) &&
      (!湮连.some(n => has(s, n)) || airborne(s)) &&
      (!空连.some(n => has(s, n)) || (airborne(s) && critical(s))) &&
      (!地连.some(n => has(s, n)) || (!airborne(s) && critical(s))) &&
      !(has(s, 聚气窗口) && has(s, 剑气窗口))
    );
  },
  resolve(s) {
    return {
      basicAttack: nextBasic(s),
      heavyAttack: has(s, 格挡) ? 逆转 : 格挡,
      resonanceSkill: nextSkill(s),
      liberation: 解放,
      dodge: has(s, 格挡) ? 瞬身 : '闪避',
      jump: '起跳',
      land: '落地',
      intro: 变奏,
      swapIn: windows.some(n => has(s, n)) || has(s, 聚气窗口) ? '衔接切入' : '切入',
      swapOut: '切出',
    };
  },
  check(id, s) {
    if ([超负荷, 长超].includes(id) && !full(s))
      return { type: 'insufficient_resource', resource: '电涌', current: s.resources.电涌.value, required: 120 };
    if (id === 聚气 && has(s, 剑气窗口)) return { type: 'pending_state', state: 剑气窗口 };
    if (id === 聚气 && nextSkill(s) !== 剑止) return { type: 'replaced', by: nextSkill(s) };
    if (id === 剑气 && !has(s, 聚气窗口)) return { type: 'pending_state', state: 聚气窗口 };
    if (界名.includes(id) && id !== 剑气 && !critical(s)) return { type: 'pending_state', state: 临界 };
    if ([上挑, 格挡].includes(id) && airborne(s)) return { type: 'airborne' };
    if (id === 下落 && !airborne(s)) return { type: 'grounded' };
    if (id === 崩解 && !has(s, 自动崩解)) return { type: 'pending_state', state: 反击窗口 };
    if (id === '起跳' && airborne(s)) return { type: 'airborne' };
    if (id === '落地' && !airborne(s)) return { type: 'grounded' };
  },
  periodicResources: [
    { state: 格挡, interval: 1, staminaCost: 30, enabled: s => has(s, 格挡), onExhaustion: 逆转 },
    {
      state: 临界,
      interval: 1,
      cost: { resource: '霆怒', amount: 10 },
      enabled: s => critical(s) && !has(s, 离战),
      afterTick: s => (s.resources.霆怒.value === 0 ? { removeStates: [临界, ...地连, ...空连] } : undefined),
    },
  ],
  delayedAttack: [
    {
      state: 剑气窗口,
      tick(s) {
        if (!has(s, 剑气窗口)) return;
        const gain = critical(s) ? credit('霆怒', 1) : undefined;
        return {
          hits: [
            {
              source: 剑气,
              node: 7,
              damageType: 'resonanceSkill',
              element: 'aero',
              damageId: s.sequence >= 6 ? 13091260021 : 13091260020,
              hitEnergy: true,
              gain,
            },
            {
              source: 雷陨,
              node: 7,
              damageType: 'resonanceSkill',
              element: 'electro',
              damageId: s.sequence >= 6 ? 13091110501 : 13091110500,
            },
          ],
          effect: { removeStates: [剑气窗口] },
        };
      },
    },
  ],
  onCombatState(inCombat, s) {
    if (inCombat === !has(s, 离战)) return;
    return inCombat ? { removeStates: [离战] } : { states: [mark(离战)] };
  },
  canAssumeDodgeSuccess(s) {
    return !has(s, 格挡) || s.previous === 瞬身;
  },
  onDodgeSuccess() {
    return { removeStates: [格挡, ...windows] };
  },
  onDamageTaken(s) {
    if (has(s, 反击窗口)) return { states: [mark(自动崩解)] };
    if (has(s, 格挡)) return {};
  },
  damageTakenAction(s) {
    return has(s, 反击窗口) ? 崩解 : undefined;
  },
  actionAfterFinish(a, s) {
    return [格挡, 瞬身].includes(a.id) && has(s, 格挡) && s.stamina === 0 ? 逆转 : undefined;
  },
  adjustAction(a, s) {
    if (!a.damageType) return a;
    if (critical(s) && !界名.includes(a.id) && a.hitGains) return { ...a, hitGains: undefined };
    if (!critical(s) && a.id === 剑气)
      return { ...a, hitGains: undefined, hits: a.hits.map(id => (s.sequence >= 6 ? id + 1 : id)) };
    if (
      (s.sequence >= 3 && [超负荷, 长超].includes(a.id)) ||
      (s.sequence >= 4 && a.id === 解放) ||
      (s.sequence >= 6 && 界名.includes(a.id))
    )
      return { ...a, hits: a.hits.map(id => id + 1) };
    return a;
  },
  modifiers(_, s) {
    return s.sequence >= 5 && critical(s) ? [{ source: '变转之理', stat: 'critDamage', value: 0.2 }] : [];
  },
  onHit(a, s, index) {
    const effect: Support = {};
    if (界名.includes(a.id)) {
      effect.hits = [
        {
          source: 雷陨,
          node: 7,
          damageType: 'resonanceSkill',
          element: 'electro',
          damageId: s.sequence >= 6 ? 13091110501 : 13091110500,
        },
      ];
      if (空技.slice(3).includes(a.id)) effect.heals = [{ source: a.id, target: 'team', node: 7, rates: healing }];
    }
    if (([超负荷, 长超].includes(a.id) && s.passives.has('解明')) || (a.id === 解放 && s.sequence >= 2)) {
      if (index === a.hits.length - 1) effect.negativeStatus = { name: ELECTRO_FLARE, stacks: a.id === 解放 ? 5 : 10 };
    }
    return effect;
  },
  onFinish(a, s) {
    const id = a.id;
    if (id === '衔接切入' || (id === 变奏 && has(s, 聚气窗口))) return {};
    if (id === '切出') {
      const retain = has(s, 普连[2]) || has(s, 地连[5]);
      return { removeStates: [格挡, 空中, ...windows.filter(n => !retain || ![普连[2], 地连[5]].includes(n))] };
    }
    if (id === 延奏) return { ...exitCritical(s), removeStates: [临界, 格挡, 空中, ...windows] };
    if (id === 瞬身) return {};
    if (id === 聚气) return { removeStates: [格挡, 空中, ...windows], states: [mark(聚气窗口)] };
    if (id === 剑气) return { removeStates: [聚气窗口, 剑气窗口, ...windows] };
    const states: { name: string }[] = [];
    const effect: Support = { removeStates: [格挡, 空中, 聚气窗口, 自动崩解, ...windows], states };
    const p = 普攻.indexOf(id === '切入' ? 普攻[0] : id);
    const h = 湮空.indexOf(id);
    const g = 地技.indexOf(id);
    const e = 空技.indexOf(id);
    if (p >= 0) {
      if (p < 3) states.push(mark(普连[p]));
      if (critical(s)) states.push(mark(地连[p + 1]));
    }
    if (id === 格挡) states.push(mark(格挡));
    if (id === 逆转) states.push(mark(普连[0]), mark(反击窗口));
    if (id === 崩解) {
      states.push(mark(空中), mark(湮连[0]));
      if (critical(s)) states.push(mark(空连[0]));
    }
    if (h >= 0) states.push(mark(空中), mark(h < 2 ? 湮连[h + 1] : 克敌窗口));
    if (id === 雷引) states.push(mark(空中), mark(克敌窗口));
    if (id === 闪反) states.push(mark(普连[1]));
    if (id === '起跳' || (id === '闪避' && airborne(s))) states.push(mark(空中));
    if (id === 上挑) states.push(mark(空中), mark(空连[0]));
    if (e >= 0) states.push(mark(空中), mark(空连[e + 1]));
    if (id === 下落) states.push(mark(地连[6]));
    if (g >= 0) {
      states.push(mark(地连[g + 1]));
      if (g >= 2 && g <= 4) states.push(mark(普连[g - 2]));
    }
    if (id === 超负荷 || id === 长超) {
      effect.costs = [{ resource: '电涌', amount: 120 }];
      states.push(mark(普连[2]));
      if (id === 长超) {
        states.push(mark(临界));
        effect.gains = [{ resource: '霆怒', amount: 100 }];
        if (s.passives.has('归枢'))
          effect.buffs = [
            { source: '归枢', stat: 'resonanceSkillBonus', value: 0.2, scope: 'self', seconds: 20, untilSwap: true },
          ];
      } else effect.buffs = [{ source: 超负荷, stat: 'attackPercent', value: 0.1, scope: 'team', seconds: 20 }];
    }
    return effect;
  },
  onExpiryEffect(name, s) {
    if (name === 聚气窗口) return has(s, 剑气窗口) || !s.active ? {} : { states: [mark(剑气窗口)] };
    if (name === 空中) return { removeStates: [...湮连, ...空连, 克敌窗口] };
  },
};
export const femaleElectroRover: CharacterModel = { ...electroRover, id: 1310 };
