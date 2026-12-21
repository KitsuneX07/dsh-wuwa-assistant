import type { Action, CharacterModel, Gain, Modifier, State } from '../../../engine/model.ts';
import type { Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 溢彩 = '溢彩';
const 流光 = '流光';
const 本色 = '本色';
const 预调色 = '预调色';
const 心之彩 = '心之彩';
const 颜料次数 = '颜料剩余次数';
const 巡游 = '绮彩巡游';
const 空中 = '空中';
const 非战斗 = '非战斗状态';
const 颜料 = '颜料';
const 回复 = '流光回复窗口';
const 移动 = '轮滑移动';
const 待落地 = '幻光折跃待落地';
const 重击中 = '绮彩巡游·地面重击中';
const 空重已用 = '绮彩巡游·空中重击已用';
const 闪反待用 = '闪避反击待用';
const 明天待用 = '向着多彩的明天待用';
const 取样技 = '琳奈式创想';
const 混合 = '加色混合';
const 解放 = '爆炸喷涂';
const 明天 = '普攻·向着多彩的明天！';
const 视觉 = '普攻·视觉冲击';
const 虹彩 = '普攻·虹彩飞溅';
const 变奏 = '来点儿颜色瞧瞧！';
const 延奏 = '有空一起兜风！';
const 固有一 = '永不褪色！';
const 固有二 = '《自适应光学在生活中的实际应用》';
const 普攻 = ['普攻第一段', '普攻第二段', '普攻第三段'];
const 滑攻 = Array.from({ length: 5 }, (_, i) => `绮彩巡游·普攻第${i + 1}段`);
const 连段 = Array.from({ length: 4 }, (_, i) => `琳奈普攻第${i + 2}段待用`);
const 折跃 = Array.from({ length: 3 }, (_, i) => `普攻·幻光折跃·第${i + 1}段`);
const 跳段 = ['幻光折跃第二段待用', '幻光折跃第三段待用'];
const 地重 = '绮彩巡游·地面重击';
const 跃动 = '绮彩巡游·跃动集束';
const 空重 = '绮彩巡游·空中重击';
const 下落 = ['空中攻击', '绮彩巡游·空中攻击'];
const 闪反 = ['闪避反击', '绮彩巡游·闪避反击'];
const 退出 = '琳奈式创想·长按退出';
const 蓄满 = '普攻·灵感碰撞·3级';
const 蓄力起手 = '普攻·灵感碰撞·蓄力起手';
const 蓄力中 = '灵感碰撞蓄力中';
const 蓄力 = Array.from({ length: 9 }, (_, i) => (i === 8 ? 蓄满 : `普攻·灵感碰撞·${i < 4 ? 1 : 2}级·转换${i}次松手`));
const 开始轮滑 = '开始轮滑';
const 停止轮滑 = '停止轮滑';
const 入战 = '进入战斗';
const 离战 = '脱离战斗';
const flag = (name: string, seconds?: number) => ({ name, ...(seconds === undefined ? {} : { seconds }) });
const gain = (resource: string, amount: number): Gain => ({ resource, amount });
const val = (s: State, resource: string) => s.resources[resource].value;
const form = (s: State) => s.states.has(巡游);
const air = (s: State) => s.states.has(空中);
const shift = (s: State) => (s.resonanceMode === '集谐' ? ('集谐·偏移' as const) : ('震谐·偏移' as const));
const repeat = (id: number, count: number) => Array<number>(count).fill(id);
const clear = (s: State, resource: string) => gain(resource, val(s, resource));
const estimate = {
  method: 'gauge_reading',
  source: 'BV1efBDBbE3y 01:47–02:01 黄条目测与两套普攻加技能；空中及闪反按相近总量估测',
} as const;
type Attack = Extract<Action, { damageType: string }>;
const attack = (
  id: string,
  input: Action['input'],
  node: number,
  damageType: Attack['damageType'],
  hits: number[],
): Attack => ({ id, input, node, damageType, hits });
const sampling = (a: Attack, amounts: number[]): Attack => ({
  ...a,
  hitGains: Object.fromEntries(amounts.map((amount, index) => [index, { resource: 溢彩, amount, estimate }])),
});
const basic = [
  sampling(attack(普攻[0], 'basicAttack', 1, 'basic', [1509001001]), [10]),
  sampling(attack(普攻[1], 'basicAttack', 1, 'basic', [1509002001, 1509002002, 1509002003]), [5, 10, 5]),
  sampling(attack(普攻[2], 'basicAttack', 1, 'basic', [1509003001]), [20]),
];
const roller = [
  attack(滑攻[0], 'basicAttack', 1, 'basic', [1509031001]),
  attack(滑攻[1], 'basicAttack', 1, 'basic', repeat(1509032001, 2)),
  attack(滑攻[2], 'basicAttack', 1, 'basic', repeat(1509033001, 3)),
  attack(滑攻[3], 'basicAttack', 1, 'basic', [1509034001, 1509034001, 1509034002, 1509034003]),
  attack(滑攻[4], 'basicAttack', 1, 'basic', [1509035001, ...repeat(1509035004, 5), 1509035005]),
];
const jumpAttacks = 折跃.map(
  (id, i): Attack => ({
    ...attack(id, 'jump', 7, 'basic', repeat([15090240010, 15090250010, 15090260020][i], [3, 6, 8][i])),
    castInput: 'basicAttack',
    cost: gain(流光, 40),
    selectionResource: 流光,
  }),
);
const prep = (id: string, input: Action['input'] = 'basicAttack'): Action => ({
  id,
  input,
  hits: [],
  explicitVariant: true,
  preparation: true,
});
const skillAttack = (id: string): Attack => ({
  ...sampling(attack(id, 'resonanceSkill', 2, 'resonanceSkill', [1509008001, ...repeat(1509008002, 3)]), [5, 5, 5, 5]),
  cooldown: 取样技,
  cooldownSeconds: 6,
});
const actions: Action[] = [
  ...basic,
  ...roller,
  ...basic.map(a => ({ ...a, id: `${a.id}·长按`, input: 'heavyAttack' as const, castInput: 'basicAttack' as const })),
  ...蓄力.map(
    (id, i): Attack => ({
      ...attack(id, 'heavyAttack', 1, 'basic', repeat(i < 4 ? 15090230010 : i < 8 ? 15090230011 : 15090230012, 2)),
      cost: gain(溢彩, 120),
      gain: gain(流光, i * 15),
      explicitVariant: i !== 8,
      castInput: 'basicAttack',
      selectionResource: 溢彩,
    }),
  ),
  {
    ...attack(地重, 'heavyAttack', 1, 'basic', [1509038002]),
    castInput: 'basicAttack',
    staminaCost: 25,
    hold: { min: 1, max: 7, damageId: 1509038002, finisherHits: 0, defaultHits: 7 },
  },
  { ...attack(跃动, 'basicAttack', 1, 'basic', [1509038001]), explicitVariant: true, continuation: true },
  { ...attack(空重, 'heavyAttack', 1, 'basic', repeat(1509039001, 7)), castInput: 'basicAttack', staminaCost: 25 },
  { ...sampling(attack(下落[0], 'basicAttack', 1, 'basic', [1509007001, 1509007002]), [5, 15]), staminaCost: 30 },
  { ...attack(下落[1], 'basicAttack', 1, 'basic', [1509054001, 1509054002]), staminaCost: 30 },
  { ...sampling(attack(闪反[0], 'basicAttack', 1, 'basic', [1509006001]), [20]), counter: true },
  { ...attack(闪反[1], 'basicAttack', 1, 'basic', [1509040001]), counter: true },
  skillAttack(取样技),
  { ...skillAttack(退出), explicitVariant: true },
  {
    ...attack(混合, 'resonanceSkill', 2, 'resonanceSkill', repeat(1509008010, 2)),
    cooldown: 取样技,
    cooldownSeconds: 6,
  },
  ...jumpAttacks,
  ...[视觉, 虹彩].flatMap((id, i) =>
    (['basicAttack', 'resonanceSkill'] as const).map(input => ({
      ...attack(input === 'basicAttack' ? id : `${id}·技能键`, input, 7, 'basic', [
        i === 0 ? 15090270020 : 15090550010,
      ]),
      castInput: 'basicAttack' as const,
      circuitCast: true,
      cost: gain(本色, 3),
      selectionResource: 本色,
      ...(i === 0 && { cooldown: 视觉, cooldownSeconds: 25 }),
    })),
  ),
  {
    ...attack(解放, 'liberation', 3, 'liberation', repeat(15090050010, 10)),
    cooldown: 解放,
    cooldownSeconds: 25,
    cost: gain('resonance', 125),
  },
  attack(明天, 'basicAttack', 3, 'basic', [...repeat(1509063001, 12), ...repeat(1509063002, 10)]),
  { ...attack(变奏, 'intro', 6, 'intro', repeat(1509044001, 10)), swap: 'in' },
  {
    id: 延奏,
    input: 'swapOut',
    swap: 'out',
    handover: true,
    explicitVariant: true,
    hits: [],
    outro: { node: 8, count: 1, attackMultiplier: 1 },
  },
  { id: '切入', input: 'swapIn', swap: 'in', hits: [] },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  prep(蓄力起手, 'heavyAttack'),
  ...[开始轮滑, 停止轮滑, 入战, 离战].map(id => prep(id)),
];
const next = (s: State) => Math.max(0, 连段.findIndex(m => s.states.has(m)) + 1);
const isFinisher = (id: string) => id.startsWith(视觉) || id.startsWith(虹彩);
const visual = (id: string) => id.startsWith(视觉);
const eligibleFinisher = (s: State) => form(s) && air(s) && val(s, 本色) === 3;
function resolveBasic(s: State) {
  if (eligibleFinisher(s)) return s.cooldowns.has(视觉) ? 虹彩 : 视觉;
  if (s.states.has(明天待用)) return 明天;
  if (s.states.has(闪反待用)) return 闪反[Number(form(s))];
  if (s.states.has(重击中)) return 跃动;
  if (air(s)) return 下落[Number(form(s))];
  return form(s) ? 滑攻[next(s)] : 普攻[next(s) % 3];
}
function resolveSkill(s: State) {
  if (eligibleFinisher(s)) return `${s.cooldowns.has(视觉) ? 虹彩 : 视觉}·技能键`;
  return form(s) ? 混合 : 取样技;
}
function resolveHeavy(s: State) {
  if (form(s)) return air(s) ? 空重 : 地重;
  if (!air(s) && val(s, 溢彩) === 120) return 蓄满;
  return `${普攻[next(s) % 3]}·长按`;
}
function resolveJump(s: State) {
  const stage = s.states.has(跳段[1]) ? 2 : s.states.has(跳段[0]) ? 1 : 0;
  if (form(s) && val(s, 流光) >= s.resources[流光].max / 3 && (!air(s) || stage > 0)) return 折跃[stage];
  return '起跳';
}
const exitForm = (s: State) => ({
  costs: [clear(s, 流光), clear(s, 本色)],
  removeStates: [巡游, 回复, 移动, 空重已用, 待落地, 重击中, ...跳段, ...连段],
});
const recovery = (s: State) => form(s) && s.active && (s.states.has(回复) || s.states.has(移动));
const drain = (s: State) => form(s) && (!s.active || (!air(s) && !recovery(s)));
const skatingGain = (id: string) => [...滑攻, 地重, 跃动, 空重, 闪反[1], 混合, 变奏, 明天, '闪避'].includes(id);
const C2 = '驶向光彩交绘的彼方';
const C3 = '为一瞬的绚烂';
const C4 = '灰影随风呼啸而去';
const C6 = '以「我」为名的真彩';

function onCombatState(inCombat: boolean, s: State) {
  if (inCombat !== s.states.has(非战斗)) return;
  return inCombat ? { removeStates: [非战斗] } : { states: [flag(非战斗)] };
}

export const lynae: CharacterModel = {
  onCombatState,
  id: 1509,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  actions,
  resonanceModes: ['震谐', '集谐'],
  tuning: { baseBoost: 10, strain: 0.0012, rupture: { action: '震谐响应·光谱解析', node: 7, damageId: 1509056001 } },
  resources: { 溢彩: 120, 流光: 120, 本色: 3, 预调色: 25, 心之彩: 3, 颜料剩余次数: 5, resonance: 125 },
  resourceMax: (resource, sequence) => (resource === 流光 && sequence >= 6 ? 360 : undefined),
  modeledSequences: [1, 2, 3, 4, 5, 6],
  passives: [固有一, 固有二],
  passiveCooldowns: [],
  cooldownGroups: [取样技, 视觉, 解放],
  derivedStates: [巡游, 非战斗, 移动, 蓄力中, ...连段, ...跳段, 空重已用, 重击中, 闪反待用],
  airborne: air,
  clearStatesOnEcho: [...连段, 闪反待用, 重击中, 明天待用],
  clearStatesOnDodgeSuccess: [...连段, 重击中, 明天待用],
  onDodgeSuccess(s) {
    return { states: [flag(闪反待用), ...(form(s) && !air(s) ? [flag(回复)] : [])] };
  },
  validInitialState(s) {
    if (
      [...s.states].some(
        n =>
          ![巡游, 空中, 非战斗, 移动, 回复, ...连段, ...跳段, 空重已用, 待落地, 明天待用, 闪反待用, 重击中].includes(n),
      )
    )
      return false;
    return (
      (form(s) ? val(s, 溢彩) === 0 : val(s, 流光) === 0 && val(s, 本色) === 0) &&
      (s.sequence >= 3 || val(s, 预调色) === 0) &&
      (s.sequence >= 6 || val(s, 心之彩) === 0) &&
      val(s, 颜料次数) === 0 &&
      [本色, 预调色, 心之彩].every(r => Number.isInteger(val(s, r))) &&
      (form(s) || ![移动, 回复, 空重已用, 待落地, 重击中].some(n => s.states.has(n))) &&
      (!s.states.has(移动) || !air(s)) &&
      (!s.states.has(重击中) || !air(s)) &&
      连段.filter(n => s.states.has(n)).length <= 1 &&
      跳段.filter(n => s.states.has(n)).length <= 1 &&
      (!跳段.some(n => s.states.has(n)) || (form(s) && air(s)))
    );
  },
  resolve: s => ({
    basicAttack: resolveBasic(s),
    heavyAttack: resolveHeavy(s),
    resonanceSkill: resolveSkill(s),
    liberation: 解放,
    intro: 变奏,
    swapIn: '切入',
    swapOut: '切出',
    dodge: '闪避',
    jump: resolveJump(s),
    land: '落地',
  }),
  actionOnExit: s => (s.states.has(蓄力中) ? 蓄满 : undefined),
  check(id, s) {
    if (id === 蓄力起手 && s.states.has(蓄力中)) return { type: 'pending_state', state: 蓄力中 };
    if (蓄力.includes(id) || id === 蓄力起手) {
      if (form(s)) return { type: 'replaced', by: resolveHeavy(s) };
      if (air(s)) return { type: 'airborne' };
      if (val(s, 溢彩) < 120)
        return { type: 'insufficient_resource', resource: 溢彩, current: val(s, 溢彩), required: 120 };
    }
    if (id === 退出 && !form(s)) return { type: 'not_applicable' };
    if (id === 混合 && air(s)) return { type: 'airborne' };
    if (id === '起跳' && air(s)) return { type: 'airborne' };
    if (id === '落地' && !air(s)) return { type: 'grounded' };
    if (id === 空重 && s.states.has(空重已用)) return { type: 'not_applicable' };
    if (id === 跃动 && !s.states.has(重击中)) return { type: 'not_applicable' };
    if ((id === 开始轮滑 || id === 停止轮滑) && (!form(s) || air(s) || s.states.has(移动) === (id === 开始轮滑)))
      return { type: 'not_applicable' };
    if ((id === 入战 && !s.states.has(非战斗)) || (id === 离战 && s.states.has(非战斗)))
      return { type: 'not_applicable' };
    if (air(s) && !form(s) && id.endsWith('·长按')) return { type: 'airborne' };
  },
  adjustAction(a, s) {
    if (!a.damageType) return a;
    if (蓄力.includes(a.id) && s.sequence >= 6) return { ...a, gain: gain(流光, 蓄力.indexOf(a.id) * 45) };
    if (折跃.includes(a.id))
      return {
        ...a,
        cost: gain(流光, s.resources[流光].max / 3),
        hits: s.sequence >= 1 ? a.hits.map(id => id + 1) : a.hits,
      };
    if (isFinisher(a.id)) {
      const modifiers: Modifier[] =
        s.sequence >= 6 && val(s, 心之彩) > 0
          ? [{ source: C6, stat: 'independentMultiplier', value: 1 + val(s, 心之彩) * 0.3 }]
          : [];
      return { ...a, hits: s.sequence >= 3 ? a.hits.map(id => id + 1) : a.hits, modifiers };
    }
    if (a.id === 解放 && s.sequence >= 5) return { ...a, hits: a.hits.map(id => id + 1) };
    if (a.id === 混合 && s.sequence >= 3)
      return { ...a, modifiers: [{ source: C3, stat: 'spectroBonus', value: 0.55 * val(s, 预调色) }] };
    return a;
  },
  periodicResources: [
    ...[false, true].flatMap(six => [
      {
        state: '流光回复',
        interval: 1,
        enabled: (s: State) => recovery(s) && s.sequence >= 6 === six,
        gain: gain(流光, six ? 72 : 24),
      },
      {
        state: '流光衰减',
        interval: 1,
        enabled: (s: State) => drain(s) && s.sequence >= 6 === six,
        cost: gain(流光, six ? 72 : 24),
      },
    ]),
    {
      state: '溢彩·非战斗回复',
      interval: 2,
      enabled: s => s.sequence >= 1 && !form(s) && s.states.has(非战斗),
      gain: gain(溢彩, 120),
    },
    ...[false, true].flatMap(outside => [
      {
        state: '预调色增加',
        interval: outside ? 0.5 : 1,
        enabled: (s: State) => s.sequence >= 3 && form(s) && val(s, 流光) >= 120 && s.states.has(非战斗) === outside,
        gain: gain(预调色, 1),
      },
      {
        state: '预调色衰减',
        interval: outside ? 1 : 0.5,
        enabled: (s: State) => s.sequence >= 3 && val(s, 流光) < 120 && s.states.has(非战斗) === outside,
        cost: gain(预调色, 1),
      },
    ]),
  ],
  onCast(a, s) {
    const id = a.id;
    if (id === 蓄力起手) return { removeStates: [...连段, 闪反待用], states: [flag(蓄力中)] };
    if (id === 入战 || id === 离战) return onCombatState(id === 入战, s) ?? {};
    if (id === 开始轮滑) return { states: [flag(移动)] };
    if (id === 停止轮滑) return { removeStates: [移动] };
    const effect = {
      removeStates: [
        蓄力中,
        ...连段,
        闪反待用,
        ...(id === 地重 ? [] : [重击中]),
        ...(id === 明天 || id === 解放 ? [] : [明天待用]),
      ],
    };
    if (id === 退出 || (id === 延奏 && s.sequence < 6))
      return { ...exitForm(s), removeStates: [...effect.removeStates, ...exitForm(s).removeStates, 空中] };
    if (id === 变奏) {
      return {
        ...effect,
        removeStates: [...effect.removeStates, 空中, ...跳段, 空重已用, 待落地],
        gains: [...(!form(s) ? [gain(溢彩, 100)] : s.sequence >= 6 ? [gain(流光, 120)] : [])],
        states: form(s) ? [flag(回复)] : [],
        buffs: s.passives.has(固有二)
          ? [{ source: 固有二, stat: 'spectroBonus', value: 0.25, scope: 'self', seconds: 9 }]
          : [],
      };
    }
    if (a.swap)
      return { ...effect, removeStates: [...effect.removeStates, 空中, ...跳段, 待落地, 空重已用, 移动, 回复] };
    if (蓄力.includes(id)) return { ...effect, states: [flag(巡游)] };
    if (id === 解放)
      return { ...effect, buffs: [{ source: 解放, scope: 'team', stat: 'damageBonus', value: 0.24, seconds: 30 }] };
    if (折跃.includes(id)) {
      return {
        ...effect,
        removeStates: [...effect.removeStates, ...跳段, 回复, 移动, ...(s.sequence >= 6 ? [空重已用] : [])],
        states: [
          flag(空中),
          ...(折跃.indexOf(id) < 2 ? [flag(跳段[折跃.indexOf(id)])] : []),
          ...(折跃.indexOf(id) === 2 ? [flag(待落地, 15)] : []),
        ],
        gains: s.states.has(非战斗) ? [] : [gain(本色, 1)],
      };
    }
    if (visual(id))
      return { ...effect, buffs: [{ source: 视觉, scope: 'team', stat: 'tuneBoost', value: 40, seconds: 30 }] };
    if (id === 空重 || id === 跃动) return { ...effect, gains: s.sequence >= 6 ? [gain(心之彩, 1)] : [] };
    return effect;
  },
  onHit(a, s) {
    if (折跃.includes(a.id) || isFinisher(a.id) || a.id === 变奏) return { tuneShift: shift(s) };
    return {};
  },
  onFinish(a, s) {
    const id = a.id;
    const set: Support = {};
    if (skatingGain(id) && form(s) && (id !== '闪避' || !air(s))) set.states = [flag(回复)];
    const stage = [...普攻, ...普攻.map(n => `${n}·长按`)].indexOf(id);
    if (stage >= 0 && stage % 3 < 2) set.states = [...(set.states ?? []), flag(连段[stage % 3])];
    const roll = 滑攻.indexOf(id);
    if (roll >= 0 && roll < 4) set.states = [...(set.states ?? []), flag(连段[roll])];
    if ([取样技, 退出, 混合, 闪反[1]].includes(id) || (id === 明天 && form(s)) || isFinisher(id))
      set.states = [...(set.states ?? []), flag(连段[0])];
    if (id === 解放) set.states = [flag(明天待用)];
    if (id === 地重) set.states = [...(set.states ?? []), flag(重击中)];
    if (id === 空重) set.states = [...(set.states ?? []), flag(空重已用)];
    if (id === '起跳') return { states: [flag(空中)], removeStates: [回复, 移动] };
    if (id === '落地' || 下落.includes(id) || isFinisher(id)) {
      set.removeStates = [空中, ...跳段, 空重已用, 待落地];
      if (id === '落地' && s.states.has(跳段[0])) set.states = [flag(连段[0])];
    }
    if (id === 混合) set.costs = [clear(s, 预调色)];
    if (isFinisher(id)) {
      set.costs = [clear(s, 心之彩)];
      if (visual(id) && s.passives.has(固有一)) {
        set.costs = [...set.costs, clear(s, 颜料次数)];
        set.gains = [gain(颜料次数, s.sequence >= 1 ? 5 : 2)];
        set.states = [...(set.states ?? []), flag(颜料, s.sequence >= 1 ? 10 : 5)];
      }
    }
    return set;
  },
  delayedAttack: {
    state: 颜料,
    tick(s) {
      if (!s.states.has(颜料) || val(s, 颜料次数) === 0) return;
      return {
        hits: [],
        effect: { tuneShift: shift(s), costs: [gain(颜料次数, 1)] },
      };
    },
  },
  onExpiryEffect(name, s) {
    if (name === 待落地) return { removeStates: [空中, ...跳段, 空重已用] };
    if (name === 颜料) return { costs: [clear(s, 颜料次数)] };
  },
  modifiers(_a, s) {
    const result: Modifier[] = [];
    if (s.sequence >= 2) result.push({ source: C2, stat: 'amplification', value: 0.25 });
    if (s.sequence >= 4) result.push({ source: C4, stat: 'attackPercent', value: 0.2 });
    return result;
  },
  transfer: [
    { source: 延奏, stat: 'amplification', value: 0.15, seconds: 14, untilSwap: true },
    {
      source: `${延奏}·解放`,
      stat: 'amplification',
      damageType: 'liberation',
      value: 0.25,
      seconds: 14,
      untilSwap: true,
    },
  ],
  onHandover(s) {
    if (s.sequence >= 2)
      return {
        buffs: [{ source: C2, scope: 'recipient', stat: 'amplification', value: 0.25, seconds: 14, untilSwap: true }],
      };
  },
};
