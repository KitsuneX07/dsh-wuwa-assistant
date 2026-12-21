import type { Action, CharacterModel, Gain, Modifier, PartyTuneEvent, State } from '../../../engine/model.ts';
import type { Buff, Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 同步率 = '同步率';
const 共鸣率 = '共鸣率';
const 轨迹 = '轨迹层数';
const 封存 = '封存轨迹层数';
const 星屑次数 = '星屑共振剩余次数';
const 星间 = '星与星之间';
const 二链层数 = '光翼震谐倍率层数';
const 机兵 = '机兵形态';
const 空中 = '空中';
const 闪反待用 = '爱弥斯闪避反击待用';
const 光翼之时 = '光翼共奏之时';
const 过载状态 = '星辉破界而来·于此释放';
const 星屑 = '星屑共振';
const 免耗 = '光翼共奏免耗轨迹';
const 流光 = '流光增幅';
const 即刻 = '即刻响应';
const 辉芒 = '即刻响应·辉芒';
const 轨迹状态 = '爱弥斯轨迹';
const 封存状态 = '轨迹封存';
const 二链状态 = '光翼震谐倍率提升';
const 延奏 = '不可见的守候';
const 固有一 = '于万籁之前';
const 固有二 = 星间;
const 变奏 = ['以旋律穿越长空', '携星辉降临于此'];
const 过载 = '星辉破界而来·过载';
const 终结 = '星辉破界而来·终结';
const 切换 = '构型切换';
const 合击 = ['合击·突刺·兵装融合', '合击·突刺·启明之音'];
const 光翼 = ['光翼共奏·降临', '光翼共奏·登台'];
const 形态 = ['爱弥斯', '机兵'];
const 切入 = 形态.map(name => `切入·${name}`);
const 普攻 = 形态.map(name => Array.from({ length: 4 }, (_, n) => `普攻·${name}第${n + 1}段`));
const 重击 = 形态.map(name => ['一段', '二段'].map(stage => `重击·${name}·${stage}蓄力`));
const 下落 = 形态.map(name => `空中攻击·${name}`);
const 闪反 = 形态.map(name => `闪避反击·${name}`);
const 连段 = [2, 3, 4].map(stage => `爱弥斯普攻第${stage}段待用`);
const 切换续段 = [2, 3].map(stage => `构型切换自动普攻第${stage}段`);
const 合击待用 = '合击·突刺待用';
const 非战斗 = '非战斗状态';
const 非战斗等待 = '爱弥斯非战斗等待4秒';
const 幽灵 = '二维电子幽灵';
const C5 = '远航至那星海尽处';
const 入战 = '进入战斗';
const 离战 = '脱离战斗';
const 固定暴击 = { critRate: 0.8, critDamage: 2.75 };
const 星爆 = '震谐响应·星爆';
const 星间前缀 = '星与星之间·队员';
const 延奏前缀 = '不可见的守候·队员';
const val = (s: State, resource: string) => s.resources[resource].value;
const has = (s: State, name: string) => s.states.has(name);
const form = (s: State) => Number(has(s, 机兵));
const fusion = (s: State) => s.resonanceMode === '聚爆';
const air = (s: State) => has(s, 空中);
const response = (s: State) => has(s, 即刻) || has(s, 辉芒);
const flag = (name: string, seconds?: number) => ({ name, ...(seconds === undefined ? {} : { seconds }) });
const gain = (resource: string, amount: number): Gain => ({ resource, amount });
const clear = (s: State, resource: string) => gain(resource, val(s, resource));
const repeat = (id: number, count: number) => Array<number>(count).fill(id);
type Attack = Extract<Action, { damageType: string }>;
const attack = (
  id: string,
  input: Action['input'],
  node: number,
  damageType: Attack['damageType'],
  hits: number[],
): Attack => ({ id, input, node, damageType, hits });
const basic = [
  [
    attack(普攻[0][0], 'basicAttack', 1, 'basic', [1210100101]),
    attack(普攻[0][1], 'basicAttack', 1, 'basic', [1210100201, 1210100202, 1210100203]),
    attack(普攻[0][2], 'basicAttack', 1, 'basic', [1210100301, 1210100302, 1210100303, 1210100304, 1210100305]),
    attack(普攻[0][3], 'basicAttack', 1, 'basic', [...repeat(1210100401, 3), ...repeat(1210100402, 2), 1210100403]),
  ],
  [
    attack(普攻[1][0], 'basicAttack', 2, 'basic', repeat(1210200101, 3)),
    attack(普攻[1][1], 'basicAttack', 2, 'basic', [1210200201, 1210200202]),
    attack(普攻[1][2], 'basicAttack', 2, 'basic', [
      ...repeat(1210200301, 3),
      ...repeat(1210200302, 3),
      1210200304,
      1210200305,
    ]),
    attack(普攻[1][3], 'basicAttack', 2, 'basic', [1210200401, 1210200402]),
  ],
];
const estimate = {
  method: 'gauge_reading',
  source:
    'https://wikiwiki.jp/w-w/エイメス#forte_circuit 同调率目测表及各段说明；BV1BjFwzJECP 03:16–03:54、14:40–14:45与鱼头回路分析。整招量采用日文Wiki近似值，逐击按原始回能权重分配',
} as const;
// The gauge is separate from resonance. Estimate the allocation within each attack by hit weight.
function withGauge(a: Attack, total: number, final?: number): Attack {
  const weight = (id: number) => hitEnergy[String(id) as keyof typeof hitEnergy];
  const weightedHits = final === undefined ? a.hits : a.hits.slice(0, -1);
  const weightedTotal = total - (final ?? 0);
  const sum = weightedHits.reduce((n, id) => n + weight(id), 0);
  let allocatedWeight = 0;
  let allocated = 0;
  const hitGains = Object.fromEntries(
    a.hits.map((id, index) => {
      if (index === a.hits.length - 1 && final !== undefined)
        return [index, { resource: 同步率, amount: final, estimate }];
      allocatedWeight += weight(id);
      const next = Math.round(((weightedTotal * allocatedWeight) / sum) * 4) / 4;
      const amount = next - allocated;
      allocated = next;
      return [index, { resource: 同步率, amount, estimate }];
    }),
  );
  return { ...a, hitGains };
}
const gaugeTotals = [
  [3, 6, 16, 23],
  [7, 10, 16, 26],
];
const basics = basic.map((row, i) => row.map((a, n) => withGauge(a, gaugeTotals[i][n], n === 3 ? 17 : undefined)));
const cancelFourth = basics.map(row => ({
  ...row[3],
  id: `${row[3].id}·末击前取消`,
  hits: row[3].hits.slice(0, -1),
  hitGains: Object.fromEntries(
    Object.entries(row[3].hitGains ?? {}).filter(([index]) => Number(index) < row[3].hits.length - 1),
  ),
  explicitVariant: true,
}));
const cancelFourthBeforeHit: Action[] = basics.map(row => ({
  id: `${row[3].id}·命中前取消`,
  input: 'basicAttack',
  explicitVariant: true,
  hits: [],
}));
const plunges = [
  withGauge({ ...attack(下落[0], 'basicAttack', 1, 'basic', [1210100701]), staminaCost: 30 }, 12),
  withGauge(
    {
      ...attack(下落[1], 'basicAttack', 2, 'basic', [1210200801, 1210200802, 1210200803, 1210200804]),
      staminaCost: 30,
      explicitVariant: true,
    },
    12,
  ),
];
const counters = [
  withGauge(
    {
      ...attack(闪反[0], 'basicAttack', 1, 'basic', [1210100601, 1210100602, 1210100603, 1210100604, 1210100605]),
      counter: true,
    },
    16,
  ),
  withGauge(
    {
      ...attack(闪反[1], 'basicAttack', 2, 'basic', [
        ...repeat(1210200501, 3),
        ...repeat(1210200502, 3),
        1210200504,
        1210200505,
      ]),
      counter: true,
    },
    16,
  ),
];
const heavies = [
  [
    attack(重击[0][0], 'heavyAttack', 1, 'liberation', [1210100501, 1210100502]),
    attack(重击[0][1], 'heavyAttack', 1, 'liberation', [
      ...repeat(1210100503, 2),
      ...repeat(1210100504, 2),
      1210100505,
    ]),
  ],
  [
    attack(重击[1][0], 'heavyAttack', 2, 'liberation', [1210200601]),
    attack(重击[1][1], 'heavyAttack', 2, 'liberation', [1210200602]),
  ],
]
  .flat()
  .map(a => ({ ...a, staminaCost: 20, explicitVariant: true }));
const combinations = [
  withGauge(attack(合击[0], 'resonanceSkill', 2, 'resonanceSkill', [1210210401, 1210210402, 1210210403]), 20),
  withGauge(
    attack(合击[1], 'resonanceSkill', 2, 'resonanceSkill', [1210110401, 1210110402, 1210110403, 1210110404]),
    20,
  ),
];
const wings = [
  attack(光翼[0], 'resonanceSkill', 7, 'liberation', [
    12102105010,
    ...repeat(12102105020, 6),
    ...repeat(12102105030, 3),
    ...repeat(12102105040, 3),
  ]),
  attack(光翼[1], 'resonanceSkill', 7, 'liberation', [
    12101105010,
    ...repeat(12101105090, 3),
    ...repeat(12101105030, 2),
    12101105060,
    12101105040,
  ]),
].map(a => ({ ...a, cost: gain(同步率, 100), selectionResource: 同步率 }));
const switchId = (target: number, stage: number) =>
  `${切换}·${形态[target]}·${stage === -1 ? '空中攻击' : `普攻第${stage + 1}段`}`;
const switches = basics.flatMap((row, i) =>
  row.slice(0, 3).map(
    (a, stage): Attack => ({
      ...a,
      id: switchId(i, stage),
      input: 'resonanceSkill',
      cooldown: 切换,
      cooldownSeconds: 1,
    }),
  ),
);
switches.push({ ...plunges[0], id: switchId(0, -1), input: 'resonanceSkill', cooldown: 切换, cooldownSeconds: 1 });
const over = {
  ...attack(过载, 'liberation', 3, 'liberation', [12101201010, ...repeat(12101201020, 3)]),
  cost: gain('resonance', 125),
  cooldown: 过载,
  cooldownSeconds: 25,
};
const finish = {
  ...attack(终结, 'liberation', 3, 'liberation', [12101202010]),
  cost: gain(同步率, 200),
  additionalCosts: [gain(共鸣率, 4)],
  cooldown: 终结,
  cooldownSeconds: 25,
  selectionResource: 同步率,
};
const actions: Action[] = [
  ...basics.flat(),
  ...cancelFourth,
  ...cancelFourthBeforeHit,
  ...plunges,
  ...counters,
  ...heavies,
  ...combinations,
  ...wings,
  ...switches,
  over,
  finish,
  { ...finish, id: `${终结}·技能键`, input: 'resonanceSkill', castInput: 'liberation' },
  { ...attack(变奏[0], 'intro', 6, 'intro', [1210100801, 1210100802, 1210100803]), swap: 'in' },
  { ...attack(变奏[1], 'intro', 6, 'intro', [1210100804, 1210100805]), swap: 'in' },
  { id: 延奏, input: 'swapOut', swap: 'out', handover: true, explicitVariant: true, hits: [] },
  ...basics.map((row, i) => ({ ...row[1], id: 切入[i], input: 'swapIn' as const, swap: 'in' as const })),
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  ...[入战, 离战].map(id => ({
    id,
    input: 'basicAttack' as const,
    hits: [] as const,
    explicitVariant: true,
    preparation: true,
  })),
];
const ready = (s: State) => has(s, 过载状态) && val(s, 同步率) === 200 && val(s, 共鸣率) === 4;
const stage = (s: State) => 连段.findIndex(n => has(s, n)) + 1;
const nextBasic = (s: State) =>
  has(s, 闪反待用) ? 闪反[form(s)] : air(s) && !form(s) ? 下落[0] : 普攻[form(s)][stage(s)];
const nextSkill = (s: State) => {
  if (ready(s)) return `${终结}·技能键`;
  if (has(s, 光翼之时) && val(s, 同步率) >= 100) return 光翼[form(s)];
  if (has(s, 合击待用)) return 合击[form(s)];
  const auto = 切换续段.findIndex(n => has(s, n));
  return switchId(1 - form(s), auto >= 0 ? auto + 1 : air(s) && form(s) ? -1 : 0);
};
const nextHeavy = (s: State) => 重击[form(s)][1];
const isFinish = (id: string) => id.startsWith(终结);
const automaticBasic = new Map([
  ...普攻.flatMap((row, i) => row.slice(0, 3).map((id, n) => [switchId(i, n), id] as const)),
  [switchId(0, -1), 下落[0]],
  ...切入.map((id, i) => [id, 普攻[i][1]] as const),
  ...cancelFourth.map((a, i) => [a.id, 普攻[i][3]] as const),
  ...cancelFourthBeforeHit.map((a, i) => [a.id, 普攻[i][3]] as const),
]);
const actualBasic = (id: string) => automaticBasic.get(id) ?? id;
const applyMode = (s: State): Support =>
  fusion(s) ? { negativeStatus: { name: '聚爆效应', stacks: 1 } } : { tuneShift: '震谐·偏移' };
const statusMoves = [...普攻.flat().filter(id => /第[34]段/.test(id)), ...合击, ...变奏];
const statusCooldown = (id: string) => `${id}·附加间隔`;
const formChange = (to: number) =>
  to ? { states: [flag(机兵)], removeStates: [] } : { states: [], removeStates: [机兵, 空中] };
const combo = (next: number, canSkill = false, auto = -1): Support => ({
  removeStates: [...连段, ...切换续段, 合击待用, 闪反待用],
  states: [
    ...(next > 0 ? [flag(连段[next - 1])] : []),
    ...(canSkill ? [flag(合击待用)] : []),
    ...(auto >= 0 ? [flag(切换续段[auto])] : []),
  ],
});
const fixedCrit = (s: State) => (s.sequence >= 6 ? 固定暴击 : undefined);
const baseBuff = (source: string, stat: Modifier['stat'], value: number): Modifier => ({ source, stat, value });
function application(s: State, origin: number, qualifies: boolean, tracks = 0, outro = qualifies): Support {
  const gains: Gain[] = [];
  const states: NonNullable<Support['states']> = [];
  const buffs: Buff[] = [];
  const marker = 星间前缀 + origin;
  const amount = s.sequence >= 3 ? (fusion(s) ? 2 : 3) : 1;
  if (qualifies && s.passives.has(固有二) && !has(s, marker) && val(s, 星间) < s.resources[星间].max) {
    gains.push(gain(星间, amount));
    states.push(flag(marker));
  }
  if (tracks) {
    gains.push(gain(轨迹, tracks * (s.sequence >= 6 ? 2 : 1)));
    states.push(flag(轨迹状态, 30));
  }
  const enhancement = 延奏前缀 + origin;
  if (outro && origin !== 1210 && has(s, 延奏) && !has(s, enhancement)) {
    states.push(flag(enhancement));
    buffs.push({
      ...baseBuff(enhancement, 'amplification', 0.1),
      scope: 'allies',
      characters: [origin],
      untilState: 延奏,
    });
  }
  return { gains, states, buffs };
}
function tuneEvent(event: PartyTuneEvent, s: State) {
  if (fusion(s)) return;
  if (event.type === 'shift') return event.shift === '震谐·偏移' ? application(s, event.origin, true) : undefined;
  const effect = application(s, event.origin, true, Number(event.response) * 10, false);
  if (s.sequence >= 2 && event.origin === 1210 && 光翼.includes(event.action))
    return {
      ...effect,
      gains: [...(effect.gains ?? []), gain(二链层数, 1)],
      states: [...(effect.states ?? []), flag(二链状态, 1)],
    };
  return effect;
}
const C4 = '于无垠电子海间轻舞';
const c4Buff: Buff = { ...baseBuff(C4, 'damageBonus', 0.2), scope: 'team', seconds: 30 };
function lightWing(s: State, id: string): Support {
  const track = val(s, 轨迹);
  const enhanced = has(s, 星屑);
  const free = has(s, 免耗);
  const removeStates = [...(!free ? [轨迹状态] : [免耗]), ...(val(s, 星屑次数) === 1 ? [星屑] : [])];
  const costs = [...(!free ? [clear(s, 轨迹)] : []), ...(enhanced ? [gain(星屑次数, 1)] : [])];
  if (fusion(s)) {
    return {
      removeStates,
      costs,
      ...(track > 0 && {
        fusionBurst: {
          consume: false,
          rateMultiplier: 1 + track * (s.sequence >= 2 ? 0.15 : 0.1) + (enhanced ? (s.sequence >= 2 ? 4 : 2) : 0),
        },
      }),
    };
  }
  const damageIds = id === 光翼[0] ? [1210210506, 1210210507] : [1210110507, 1210110508];
  const count = enhanced ? 10 : 5;
  return {
    removeStates,
    costs,
    ruptureHits: Array.from({ length: count }, (_, i) => ({
      action: id,
      node: 7,
      damageId: damageIds[i % 2],
      fixedCrit: fixedCrit(s),
      rateMultiplier: 1 + track * 0.04 + (s.sequence >= 2 ? Math.min(5, val(s, 二链层数) + i) * 0.2 : 0),
    })),
  };
}
function onCombatState(inCombat: boolean, s: State) {
  if (inCombat !== s.states.has(非战斗)) return;
  return inCombat
    ? { removeStates: [非战斗, 非战斗等待] }
    : { states: [flag(非战斗), ...(s.sequence >= 1 ? [flag(非战斗等待, 4)] : [])] };
}

export const aemeath: CharacterModel = {
  onCombatState,
  id: 1210,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  resonanceModes: ['震谐', '聚爆'],
  tuning: {
    baseBoost: 10,
    rupture: s => (fusion(s) ? undefined : { action: 星爆, node: 7, damageId: 121099004, fixedCrit: fixedCrit(s) }),
  },
  fusionBurst: s =>
    fusion(s) && !has(s, 非战斗) ? { threshold: 6, refillAction: '为寂静赋形', fixedCrit: fixedCrit(s) } : undefined,
  actions,
  passives: [固有一, 固有二],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  resources: {
    同步率: 200,
    共鸣率: 4,
    轨迹层数: 30,
    封存轨迹层数: 30,
    星屑共振剩余次数: 2,
    星与星之间: 3,
    光翼震谐倍率层数: 5,
    resonance: 125,
  },
  resourceMax: (r, seq, _, mode) =>
    r === 轨迹 || r === 封存 ? (seq >= 6 ? 60 : 30) : r === 星间 ? (mode === '聚爆' ? 2 : 3) : undefined,
  passiveCooldowns: [],
  cooldownGroups: [切换, 过载, 终结, ...statusMoves.map(statusCooldown), 封存状态, C5],
  derivedStates: [机兵, 空中, 闪反待用, 非战斗],
  isDerivedState: name => name.startsWith(星间前缀) || name.startsWith(延奏前缀),
  airborne: air,
  clearStatesOnEcho: [...连段, ...切换续段, 合击待用, 闪反待用],
  onDodgeSuccess: () => ({ ...combo(0), states: [flag(闪反待用)] }),
  clearStatesOnDodgeSuccess: [...连段, ...切换续段, 合击待用],
  validInitialState(s) {
    const allowed = [
      机兵,
      空中,
      闪反待用,
      光翼之时,
      过载状态,
      星屑,
      免耗,
      流光,
      即刻,
      辉芒,
      轨迹状态,
      封存状态,
      二链状态,
      延奏,
      非战斗,
      非战斗等待,
      幽灵,
      合击待用,
      ...连段,
      ...切换续段,
    ];
    return (
      [...s.states].every(name => allowed.includes(name)) &&
      [共鸣率, 轨迹, 封存, 星屑次数, 星间, 二链层数].every(r => Number.isInteger(val(s, r))) &&
      连段.filter(n => has(s, n)).length <= 1 &&
      切换续段.filter(n => has(s, n)).length <= 1 &&
      (!has(s, 即刻) || (has(s, 过载状态) && val(s, 共鸣率) === 4)) &&
      (!has(s, 辉芒) || s.sequence >= 1) &&
      (!has(s, 幽灵) || s.sequence >= 5) &&
      has(s, 星屑) === val(s, 星屑次数) > 0 &&
      has(s, 轨迹状态) === val(s, 轨迹) > 0 &&
      has(s, 封存状态) === val(s, 封存) > 0 &&
      has(s, 二链状态) === val(s, 二链层数) > 0 &&
      (s.sequence >= 2 || !val(s, 二链层数)) &&
      (s.sequence >= 1 || !val(s, 封存))
    );
  },
  resolve: s => ({
    basicAttack: nextBasic(s),
    resonanceSkill: nextSkill(s),
    heavyAttack: nextHeavy(s),
    liberation: has(s, 过载状态) ? 终结 : 过载,
    intro: 变奏[form(s)],
    swapIn: 切入[form(s)],
    swapOut: '切出',
    dodge: '闪避',
    jump: '起跳',
    land: '落地',
  }),
  check(id, s) {
    if (has(s, 幽灵) && id !== '切出') return { type: 'pending_state', state: 幽灵 };
    if ((id.endsWith('末击前取消') || id.endsWith('命中前取消')) && nextBasic(s) !== actualBasic(id))
      return { type: 'replaced', by: nextBasic(s) };
    if (isFinish(id) && !has(s, 过载状态)) return { type: 'not_applicable' };
    if (isFinish(id) && val(s, 共鸣率) < 4)
      return { type: 'insufficient_resource', resource: 共鸣率, current: val(s, 共鸣率), required: 4 };
    if (isFinish(id) && val(s, 同步率) < 200)
      return { type: 'insufficient_resource', resource: 同步率, current: val(s, 同步率), required: 200 };
    if (光翼.includes(id) && id === 光翼[form(s)]) {
      if (!has(s, 光翼之时)) return { type: 'not_applicable' };
      if (val(s, 同步率) < 100)
        return { type: 'insufficient_resource', resource: 同步率, current: val(s, 同步率), required: 100 };
    }
    if (下落.includes(id) && (!air(s) || id !== 下落[form(s)])) return { type: 'not_applicable' };
    if (重击.flat().includes(id)) {
      if (!重击[form(s)].includes(id)) return { type: 'replaced', by: nextHeavy(s) };
      if (air(s) && !form(s)) return { type: 'airborne' };
    }
    if ((id === 离战 && has(s, 非战斗)) || (id === 入战 && !has(s, 非战斗))) return { type: 'not_applicable' };
    if (id === '起跳' && air(s)) return { type: 'airborne' };
    if (id === '落地' && !air(s)) return { type: 'not_applicable' };
  },
  adjustAction(a, s) {
    if (!a.damageType) return a;
    const id = a.id;
    const mods: Modifier[] = [];
    if (重击.flat().includes(id) && response(s)) {
      if (s.passives.has(固有一)) mods.push(baseBuff(固有一, 'amplification', 2));
      if (s.sequence >= 1) mods.push(baseBuff('如金粉般洒落的初煦', 'critDamage', 3));
    }
    if (isFinish(id) && s.passives.has(固有二) && val(s, 星间) === s.resources[星间].max)
      mods.push(baseBuff(固有二, 'amplification', 0.25));
    if (s.sequence >= 6 && a.damageType === 'liberation')
      mods.push(baseBuff('春风祝颂你的旅途', 'independentMultiplier', 1.4));
    const hits =
      s.sequence >= 3 && (id === 过载 || isFinish(id))
        ? a.hits.map(id => id + 3)
        : s.sequence >= 2 && 光翼.includes(id)
          ? a.hits.map(id => id + 2)
          : a.hits;
    return {
      ...a,
      hits,
      modifiers: [...(a.modifiers ?? []), ...mods],
      ...(a.input === 'resonanceSkill' && has(s, 光翼之时) && { selectionResource: 同步率 }),
    };
  },
  modifiers(_, s) {
    return s.passives.has(固有二) && val(s, 星间)
      ? [baseBuff(固有二, 'critDamage', val(s, 星间) * (fusion(s) ? 0.3 : 0.2))]
      : [];
  },
  onCast(a, s) {
    const id = a.id;
    if (id === 过载) {
      const stars = has(s, 流光) ? 2 : 1;
      return {
        ...formChange(1),
        gains: [gain(同步率, 30), gain(共鸣率, stars), gain(星屑次数, 2)],
        states: [
          flag(机兵),
          flag(星屑, 30),
          flag(过载状态, 60),
          flag(免耗, 30),
          ...(val(s, 共鸣率) + stars >= 4 ? [flag(即刻)] : []),
        ],
        removeStates: [流光],
      };
    }
    if (光翼.includes(id)) {
      return {
        gains: [gain(共鸣率, 1), ...(s.sequence >= 6 ? [gain(轨迹, 10)] : [])],
        states: [
          ...(s.sequence >= 6 ? [flag(轨迹状态, 30)] : []),
          ...(has(s, 过载状态) && val(s, 共鸣率) === 3 ? [flag(即刻)] : []),
        ],
        ...(s.sequence >= 4 && { buffs: [c4Buff] }),
      };
    }
    if (重击.flat().includes(id) && response(s)) {
      return {
        ...(s.sequence >= 3 && applyMode(s)),
        gains: id.endsWith('二段蓄力') ? [gain(同步率, has(s, 过载状态) ? 200 : has(s, 辉芒) ? 100 : 0)] : [],
      };
    }
    if (变奏.includes(id))
      return { gains: [gain(同步率, 40)], states: [flag(流光, 15)], ...(s.sequence >= 4 && { buffs: [c4Buff] }) };
    if (合击.includes(id) && s.sequence >= 4) return { buffs: [c4Buff] };
    if (普攻.flat().includes(actualBasic(id)) && actualBasic(id).endsWith('第4段'))
      return { states: [flag(光翼之时, 5)] };
    return {};
  },
  onHit(a, s, index) {
    const id = actualBasic(a.id);
    if (index === 0 && statusMoves.includes(id) && !s.cooldowns.has(statusCooldown(id)))
      return { ...applyMode(s), cooldowns: [{ group: statusCooldown(id), seconds: 3 }] };
    return {};
  },
  onTargetEvent(event, s) {
    if (event.type === 'defeat') {
      const own = event.origin === 1210;
      const save = own && s.sequence >= 1 && val(s, 轨迹) > 0 && !s.cooldowns.has(封存状态);
      return {
        costs: [clear(s, 轨迹), clear(s, 二链层数)],
        removeStates: [轨迹状态, 二链状态],
        ...(save && { gains: [gain(封存, Math.max(0, val(s, 轨迹) - val(s, 封存)))], states: [flag(封存状态, 10)] }),
        ...(s.sequence >= 2 && fusion(s) && !has(s, 非战斗) && { fusionBurst: { consume: false } }),
      };
    }
    if (event.type === 'hit' && event.origin === 1210 && event.action && has(s, 封存状态) && !event.coordinated) {
      return {
        gains: [gain(轨迹, val(s, 封存))],
        costs: [clear(s, 封存)],
        removeStates: [封存状态],
        states: [flag(轨迹状态, 30)],
        cooldowns: [{ group: 封存状态, seconds: 1 }],
      };
    }
  },
  onProtectionTrigger(trigger, s) {
    if (trigger !== 'lethal' || !s.active || s.sequence < 5 || has(s, 幽灵) || s.cooldowns.has(C5)) return;
    return {
      states: [flag(幽灵, 5)],
      shields: [{ source: C5, ratio: 3.6, seconds: 5, target: 'team' }],
      cooldowns: [{ group: C5, seconds: 600 }],
    };
  },
  onPartyTuneEvent: tuneEvent,
  onPartyStatusApplied(event, s) {
    if (fusion(s) && event.status === '聚爆效应') return application(s, event.origin, true, 1);
  },
  onTuneBreak: () => combo(2),
  onFinish(a, s) {
    const id = a.id;
    if (光翼.includes(id)) {
      const effect = lightWing(s, id);
      const shape = formChange(1 - form(s));
      const c = combo(1);
      return {
        ...effect,
        states: [...shape.states, ...(c.states ?? [])],
        removeStates: [...shape.removeStates, ...(c.removeStates ?? []), ...(effect.removeStates ?? []), 光翼之时],
      };
    }
    if (isFinish(id))
      return {
        ...formChange(0),
        removeStates: [机兵, 空中, 过载状态, 光翼之时, 即刻, 辉芒, ...连段, ...切换续段, 合击待用, 闪反待用],
      };
    if (id === 过载) return combo(1, false, 0);
    if (变奏.includes(id)) return combo(2, false, 1);
    if (合击.includes(id)) {
      const shape = formChange(1 - form(s));
      const c = combo(1);
      return {
        states: [...shape.states, ...(c.states ?? [])],
        removeStates: [...shape.removeStates, ...(c.removeStates ?? []), 光翼之时],
      };
    }
    const actual = actualBasic(id);
    const row = 普攻.findIndex(r => r.includes(actual));
    if (row >= 0 || 下落.includes(actual) || 闪反.includes(actual) || 重击.flat().includes(id)) {
      const n = row >= 0 ? 普攻[row].indexOf(actual) : -1;
      const next = n >= 0 ? (n + 1) % 4 : 闪反.includes(actual) ? 3 : id.endsWith('二段蓄力') ? 2 : 1;
      const c = combo(
        id === switchId(1, 0) && air(s) ? 0 : next,
        n >= 1 || 闪反.includes(actual) || 重击.flat().includes(id),
      );
      const shape = id.startsWith(切换) ? formChange(Math.max(row, 0)) : { states: [], removeStates: [] };
      return {
        states: [...shape.states, ...(c.states ?? [])],
        removeStates: [
          ...shape.removeStates,
          ...(c.removeStates ?? []),
          ...(下落.includes(actual) ? [空中] : []),
          ...(id.endsWith('二段蓄力') ? [即刻, 辉芒] : []),
        ],
      };
    }
    if (id === '起跳') return { states: [flag(空中)], removeStates: [...连段, 合击待用, ...切换续段] };
    if (id === '落地') return { removeStates: [空中] };
    if (id === '切出' || id === 延奏) return { removeStates: [空中, 闪反待用, ...连段, ...切换续段, 合击待用] };
    if (id === 入战 || id === 离战) return onCombatState(id === 入战, s) ?? {};
    return {};
  },
  onHandover(s) {
    return {
      states: [flag(延奏, 20)],
      removeStates: [延奏, ...[...s.states].filter(n => n.startsWith(延奏前缀))],
      buffs: [{ ...baseBuff(延奏, 'amplification', 0.1), scope: 'allies', untilState: 延奏 }],
    };
  },
  onExpiryEffect(name, s) {
    if (name === 轨迹状态) return { costs: [clear(s, 轨迹)] };
    if (name === 封存状态) return { costs: [clear(s, 封存)] };
    if (name === 二链状态) return { costs: [clear(s, 二链层数)] };
    if (name === 星屑) return { costs: [clear(s, 星屑次数)] };
    if (name === 幽灵) return { resonance: 30, resonanceSource: C5, hpChange: { restoreRatio: 1 } };
    if (name === 过载状态) return { removeStates: [即刻] };
    if (name === 非战斗等待 && has(s, 非战斗) && s.sequence >= 1) return { states: [flag(辉芒)] };
    if (name === 延奏) return { removeStates: [...s.states].filter(n => n.startsWith(延奏前缀)) };
  },
};
