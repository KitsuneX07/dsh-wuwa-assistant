import type { Action, CharacterModel, Gain, HitModifier, State } from '../../../engine/model.ts';
import type { FollowUp, Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 能流 = '日髓能流';
const 黄金 = '黄金的裁量';
const 释义 = '终局之释义';
const 白昼 = '续写白昼';
const 充能 = '流金回潮次数';
const 飞刃次数 = '飞刃剩余命中';
const 碎刃次数 = '日髓碎刃剩余命中';
const 受击闪避次数 = '光雨裁下受击剩余次数';
const 受击浮空 = '陆·赫斯受击浮空';
const 悬空 = '光雨裁下·悬空';
const 刷新 = '光雨裁下·次数刷新';
const 飞刃 = '飞刃';
const 碎刃 = '日髓碎刃';
const 空中 = '空中';
const 闪反 = '陆·赫斯闪避反击待用';
const 地段 = [2, 3, 4].map(n => `陆·赫斯普攻第${n}段待用`);
const 空段 = [2, 3, 4].map(n => `陆·赫斯空中攻击第${n}段待用`);
const 日冕待用 = '斩杀日冕待用';
const 破待用 = '斩杀日冕·破顺序';
const 曜待用 = '斩杀日冕·曜顺序';
const 环破派生 = '流金贯行待用';
const 判决待用 = '判决大地裂响待用';
const 阵列 = '日髓阵列';
const 阵列强化 = '日髓阵列·黄金强化';
const 日冕强化 = '斩杀日冕·黄金结算';
const 诊律 = '黄金诊律';
const 固有一 = '雪下的脉搏';
const 固有二 = '无因的医谕';
const 六链 = '冰原之上，铺开无垠曦光';
const 普攻 = [1, 2, 3, 4].map(n => `普攻第${n}段`);
const 空攻一 = '空中攻击第1段';
const 剖解 = [2, 3].map(n => `空中攻击第${n}段·镰刀·剖解`);
const 裁断 = [2, 3].map(n => `空中攻击第${n}段·镰刀·裁断`);
const 下落 = '空中攻击第4段';
const 重击 = '重击';
const 地闪反 = '地面闪避反击';
const 空闪反 = '空中闪避反击';
const 流金 = '流金回潮';
const 日冕 = ['斩杀日冕·环', '斩杀日冕·破', '斩杀日冕·曜'];
const 贯行 = '普攻·流金贯行';
const 判决 = '空中攻击·判决大地裂响';
const 解放 = '于永冻中释义';
const 变奏 = '注入黎明以前';
const 延奏 = '致濒死以答';
const 飞刃命中 = '飞刃·命中';
const 碎刃命中 = '日髓碎刃·命中';
const 光雨 = '光雨裁下';
const 跳跃 = '跳跃';
const 落地 = '落地';
const 取消 = '·命中前取消';
const 飞刃待命 = '普攻第3段·飞刃待命';
const 剖解末击 = '空中攻击第3段·镰刀·剖解·末击待命';
const has = (s: State, name: string) => s.states.has(name);
const value = (s: State, name: string) => s.resources[name].value;
const gain = (resource: string, amount: number): Gain => ({ resource, amount });
const clear = (s: State, resource: string) => gain(resource, value(s, resource));
const resetAirDodges = (s: State) =>
  value(s, 受击闪避次数) < 3 ? [gain(受击闪避次数, 3 - value(s, 受击闪避次数))] : [];
const flag = (name: string, seconds?: number) => ({ name, ...(seconds === undefined ? {} : { seconds }) });
const repeat = (id: number, n: number) => Array<number>(n).fill(id);
type Attack = Extract<Action, { damageType: string }>;
const provisional = {
  source: 'Nanoka 3.8 1510 日髓能流获取规则；参照视频空中段回路增长按相似招式量级暂估',
  method: 'provisional_circuit',
} as const;
const estimate = {
  source: 'BV1VUfbBJE5G 01:58–02:28、02:46–02:56、03:28–04:43 回路条量级目测，按命中数分摊，未显示逐击日髓能流数值',
  method: 'gauge_reading',
} as const;
function attack(
  id: string,
  input: Action['input'],
  node: number,
  damageType: Attack['damageType'],
  hits: number[],
  total = 0,
): Attack {
  const hitGains = Object.fromEntries(
    hits.map((_, i) => [
      i,
      {
        resource: 能流,
        amount: total / hits.length,
        estimate: node === 2 || id.startsWith('空中攻击第') ? estimate : provisional,
      },
    ]),
  );
  return {
    id,
    input,
    node,
    damageType,
    hits,
    ...(total > 0 && {
      hitGains,
      hitGainsWhile: {
        state: 黄金,
        gains: Object.fromEntries(hits.map((_, i) => [i, gain(能流, 0)])),
      },
    }),
  };
}
const ground = [
  attack(普攻[0], 'basicAttack', 1, 'basic', [151000101, 151000102], 10),
  attack(普攻[1], 'basicAttack', 1, 'basic', [151000201, 151000202], 15),
  attack(普攻[2], 'basicAttack', 1, 'basic', repeat(151000301, 30), 30),
  attack(普攻[3], 'basicAttack', 1, 'basic', [151000401], 20),
];
const airAttacks = [
  attack(空攻一, 'basicAttack', 1, 'basic', [151010101], 10),
  attack(剖解[0], 'basicAttack', 1, 'basic', [151010201, 151010202, 151010203], 20),
  attack(剖解[1], 'basicAttack', 1, 'basic', [151010301, 151010302, 151010331], 30),
  { ...attack(裁断[0], 'jump', 1, 'basic', [151011101, 151011102], 20), castInput: 'basicAttack' as const },
  { ...attack(裁断[1], 'jump', 1, 'basic', [151011201, 151011202], 30), castInput: 'basicAttack' as const },
];
const coronas = [
  attack(日冕[0], 'resonanceSkill', 2, 'basic', [...repeat(151010401, 5), 151010402], 30),
  attack(日冕[1], 'resonanceSkill', 2, 'basic', repeat(151020401, 3), 40),
  attack(日冕[2], 'resonanceSkill', 2, 'basic', [151030402], 50),
];
const cancelVariants = [
  ground[3],
  airAttacks[2],
  airAttacks[4],
  attack(贯行, 'basicAttack', 2, 'basic', [151060151], 25),
].map(a => ({
  ...a,
  id: a.id + 取消,
  hits: [],
  hitGains: undefined,
  hitGainsWhile: undefined,
  explicitVariant: true,
}));
const partialBreaks = [1, 2].map(n => ({
  ...attack(`${日冕[1]}·${n}击取消`, 'resonanceSkill', 2, 'basic', repeat(151020401, n), (40 * n) / 3),
  explicitVariant: true,
}));
const actions: Action[] = [
  ...ground,
  { ...attack(飞刃待命, 'basicAttack', 1, 'basic', []), explicitVariant: true },
  ...airAttacks,
  { ...attack(剖解末击, 'basicAttack', 1, 'basic', [151010301, 151010302], 20), explicitVariant: true },
  ...cancelVariants,
  ...coronas,
  ...partialBreaks,
  { ...attack(重击, 'heavyAttack', 1, 'heavy', [151001001], 15), staminaCost: 25 },
  { ...attack(下落, 'basicAttack', 1, 'basic', [151040101], 20), staminaCost: 30 },
  { ...attack('空中下落攻击', 'heavyAttack', 1, 'basic', [151040101], 20), staminaCost: 30, castInput: 'basicAttack' },
  { ...attack(地闪反, 'basicAttack', 1, 'basic', [151050401, 151050402], 30), counter: true },
  { ...attack(空闪反, 'basicAttack', 1, 'basic', [151050450], 30), counter: true },
  { ...attack(流金, 'resonanceSkill', 2, 'resonanceSkill', [1510601010], 30), cost: gain(充能, 1) },
  attack(贯行, 'basicAttack', 2, 'basic', [151060151], 25),
  attack(判决, 'basicAttack', 7, 'basic', [151030452], 50),
  {
    ...attack(解放, 'liberation', 3, 'basic', [1510801010, ...repeat(1510801110, 5)]),
    cost: gain('resonance', 125),
    cooldown: 解放,
    cooldownSeconds: 25,
  },
  { ...attack(变奏, 'intro', 6, 'intro', repeat(151070101, 3)), swap: 'in', gain: gain(能流, 100) },
  {
    id: 延奏,
    input: 'swapOut',
    swap: 'out',
    handover: true,
    hits: [],
    outro: { node: 8, count: 1, attackMultiplier: 5 },
    explicitVariant: true,
  },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: '切入', input: 'swapIn', swap: 'in', hits: [] },
  { id: 跳跃, input: 'jump', hits: [] },
  { id: 落地, input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: 光雨, input: 'dodge', hits: [] },
  { ...attack(飞刃命中, 'basicAttack', 1, 'basic', [151000301], 1), explicitVariant: true, counter: false },
  {
    id: 碎刃命中,
    input: 'basicAttack',
    node: 7,
    damageType: 'basic',
    hits: [],
    fixedDamage: 10,
    explicitVariant: true,
    counter: false,
  },
];
const stage = (s: State, markers: string[]) => markers.findIndex(n => has(s, n)) + 1;
const coronaIndex = (s: State) => (has(s, 曜待用) ? 2 : has(s, 破待用) ? 1 : 0);
const corona = (id: string) => 日冕.findIndex(n => id === n || id.startsWith(`${n}·`));
const airStage = (s: State) => stage(s, 空段);
const airBasic = [空攻一, 剖解[0], 剖解[1], 下落];
const isAirAttack = (id: string) => airBasic.includes(id) || 裁断.includes(id) || id === '空中下落攻击' || id === 判决;
const goldId = (s: State, base: number) => base + Number(s.sequence >= 3);
const clearBlades = (s: State): Support => ({
  removeStates: [飞刃, 碎刃],
  costs: [飞刃次数, 碎刃次数].filter(r => value(s, r) > 0).map(r => clear(s, r)),
});
const shard = (s: State): Support => ({
  states: [flag(碎刃, 5)],
  costs: value(s, 碎刃次数) ? [clear(s, 碎刃次数)] : [],
  gains: [gain(碎刃次数, 33)],
});
const attackBuff = (s: State): Support | undefined =>
  s.passives.has(固有二)
    ? {
        buffs: [{ source: 固有二, stat: 'attackPercent', value: 0.25, scope: 'self', seconds: 20 }],
      }
    : undefined;
function arrayHit(s: State): FollowUp {
  return {
    source: 阵列,
    node: 2,
    damageType: 'basic',
    damageId: has(s, 阵列强化) ? goldId(s, 1510304610) : 151030451,
    ...(s.sequence >= 6 && has(s, 六链)
      ? { modifiers: [{ source: 六链, stat: 'independentMultiplier', value: 1.3 }] }
      : {}),
  };
}
function clearChain(s: State): Support {
  const blades = clearBlades(s);
  return {
    ...blades,
    removeStates: [
      ...(blades.removeStates ?? []),
      ...地段,
      ...空段,
      空中,
      闪反,
      日冕待用,
      破待用,
      曜待用,
      环破派生,
      判决待用,
      剖解末击,
    ],
    costs: [...(blades.costs ?? []), ...(value(s, 释义) ? [clear(s, 释义)] : [])],
  };
}
function basicInput(s: State): string {
  if (has(s, 闪反)) return has(s, 空中) ? 空闪反 : 地闪反;
  if (has(s, 空中) && has(s, 判决待用)) return 判决;
  if (has(s, 环破派生)) return 贯行;
  return has(s, 空中) ? airBasic[airStage(s)] : 普攻[stage(s, 地段)];
}
export const luuk: CharacterModel = {
  id: 1510,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  modeledSequences: [0, 1, 2, 3, 4, 5, 6],
  initialResources: () => ({ [受击闪避次数]: 3 }),
  resources: {
    resonance: 125,
    [受击闪避次数]: 3,
    [能流]: 300,
    [释义]: 3,
    [白昼]: 2,
    [充能]: 2,
    [飞刃次数]: 30,
    [碎刃次数]: 33,
  },
  passives: [固有一, 固有二],
  passiveCooldowns: [固有一],
  cooldownGroups: [诊律],
  recharges: { [充能]: { group: 流金, seconds: seq => (seq >= 5 ? 6 : 8) } },
  resourceMax(name, seq) {
    if (name === 白昼) return seq >= 3 ? 4 : 2;
    if (name === 充能) return seq >= 5 ? 3 : 2;
  },
  tuning: {
    baseBoost: 10,
    strain: 0.0012,
    strainTransfer: { passive: 固有一, resource: 白昼, seconds: 1 },
    extraStrain: { sequenceMin: 6, stacks: 2 },
  },
  actions,
  derivedStates: [黄金, 日冕强化, 阵列强化, 日冕待用, 破待用, 曜待用, 环破派生, ...空段],
  airborne: s => has(s, 空中),
  validInitialState(s) {
    const possible = [
      黄金,
      空中,
      受击浮空,
      悬空,
      刷新,
      闪反,
      ...地段,
      ...空段,
      日冕待用,
      破待用,
      曜待用,
      环破派生,
      判决待用,
      阵列,
      阵列强化,
      飞刃,
      碎刃,
      六链,
      剖解末击,
    ];
    return (
      [...s.states].every(n => possible.includes(n)) &&
      (has(s, 黄金) ? value(s, 能流) > 0 : value(s, 能流) < 300) &&
      (!has(s, 刷新) || !has(s, 空中)) &&
      (!has(s, 阵列强化) || has(s, 阵列)) &&
      (![受击浮空, 悬空].some(n => has(s, n)) || has(s, 空中)) &&
      (s.active || ![受击浮空, 悬空, 飞刃, 碎刃, 剖解末击].some(n => has(s, n))) &&
      (!has(s, 判决待用) || (has(s, 空中) && has(s, 阵列))) &&
      !(has(s, 破待用) && has(s, 曜待用)) &&
      地段.filter(n => has(s, n)).length <= 1 &&
      空段.filter(n => has(s, n)).length <= 1 &&
      (!空段.some(n => has(s, n)) || has(s, 空中)) &&
      has(s, 飞刃) === value(s, 飞刃次数) > 0 &&
      has(s, 碎刃) === value(s, 碎刃次数) > 0 &&
      [释义, 白昼, 飞刃次数, 碎刃次数, 受击闪避次数].every(r => Number.isInteger(value(s, r))) &&
      (s.passives.has(固有一) || value(s, 白昼) === 0) &&
      (s.sequence >= 6 || !has(s, 六链))
    );
  },
  resolve: s => ({
    basicAttack: basicInput(s),
    resonanceSkill: has(s, 日冕待用) ? 日冕[coronaIndex(s)] : 流金,
    heavyAttack: has(s, 空中) ? '空中下落攻击' : 重击,
    jump: has(s, 空中) && [1, 2].includes(airStage(s)) ? 裁断[airStage(s) - 1] : 跳跃,
    land: 落地,
    dodge: has(s, 空中) ? 光雨 : '闪避',
    intro: 变奏,
    swapIn: '切入',
    swapOut: '切出',
    liberation: 解放,
  }),
  check(id, s) {
    if ([飞刃命中, 碎刃命中].includes(id)) return { type: 'unknown_action' };
    if (id === 剖解末击 && has(s, 剖解末击)) return { type: 'pending_state', state: 剖解末击 };
    const base =
      id === 飞刃待命
        ? 普攻[2]
        : id === 剖解末击
          ? 剖解[1]
          : id.endsWith(取消)
            ? id.slice(0, -取消.length)
            : partialBreaks.find(a => a.id === id)
              ? 日冕[1]
              : undefined;
    if (base) {
      const inputs = luuk.resolve(s);
      const input = actions.find(a => a.id === id)?.input;
      const current = input && inputs[input];
      if (current !== base) return current ? { type: 'replaced', by: current } : { type: 'unknown_action' };
    }
    if (id === 光雨 && has(s, 受击浮空) && value(s, 受击闪避次数) === 0)
      return { type: 'insufficient_resource', resource: 受击闪避次数, current: 0, required: 1 };
    if (id === 落地 && !has(s, 空中)) return { type: 'grounded' };
    if (id === 跳跃 && has(s, 空中)) return { type: 'airborne' };
  },
  adjustAction(a, s) {
    const index = corona(a.id);
    if (a.id === 变奏 && has(s, 黄金)) return { ...a, gain: undefined };
    if (!a.damageType) return a;
    if (a.id === 解放) {
      const level = value(s, 释义) * 10 + Number(s.sequence >= 2);
      return { ...a, hits: [1510801010 + level, ...repeat(1510801110 + level, 5)] };
    }
    if (a.id === 流金 && s.sequence >= 5) return { ...a, hits: [1510601011] };
    if (index >= 0) {
      const boosted = has(s, 黄金);
      const ids = [[1510104510, 1510104520], [1510204510], [1510304120]][index];
      const hits = boosted ? a.hits.map((_, i) => goldId(s, ids[index === 0 && i === 5 ? 1 : 0])) : a.hits;
      return {
        ...a,
        hits,
        selectionResource: 能流,
        ...(boosted ? { cost: gain(能流, 100) } : {}),
        ...(s.sequence >= 6 && has(s, 六链)
          ? { modifiers: [{ source: 六链, stat: 'independentMultiplier', value: 1.3 }] }
          : {}),
      };
    }
    if (a.id === 判决)
      return {
        ...a,
        hits: [has(s, 阵列强化) ? goldId(s, 1510304620) : 151030452],
        ...(s.sequence >= 6 && has(s, 六链)
          ? { modifiers: [{ source: 六链, stat: 'independentMultiplier', value: 1.3 }] }
          : {}),
      };
    return a;
  },
  modifiers(a, s) {
    const mods: HitModifier[] = [];
    if (s.passives.has(固有二) && s.strainStacks && a.damageType !== 'echo') {
      const amount = Math.min(
        s.sequence >= 2 ? 0.6 : 0.3,
        Math.floor(s.tuneBoost / 10) * (s.sequence >= 2 ? 0.1 : 0.05),
      );
      if (amount > 0) mods.push({ source: 固有二, stat: 'amplification', value: amount });
    }
    if (
      s.sequence >= 1 &&
      a.node === 1 &&
      a.damageType === 'basic' &&
      'id' in a &&
      (isAirAttack(String(a.id)) || a.id === 剖解末击)
    )
      mods.push({ source: '流金于灰白中灼烧', stat: 'damageBonus', value: 1.5 });
    if (s.sequence >= 5 && (a.node === 6 || ('outro' in a && a.outro)))
      mods.push({ source: '穿过风雪构筑的静场', stat: 'damageBonus', value: 0.8 });
    if (s.sequence >= 6 && a.node === 3) mods.push({ source: 六链, stat: 'basicBonus', value: 0.4 * value(s, 释义) });
    return mods;
  },
  onCast(a, s) {
    if (a.swap === 'out') {
      const effect = clearChain(s);
      return {
        ...effect,
        removeStates: [...(effect.removeStates ?? []), 悬空, 受击浮空],
        ...(value(s, 受击闪避次数) < 3 && !has(s, 刷新) ? { states: [flag(刷新, 3)] } : {}),
      };
    }
    const damage = !!a.damageType || !!a.outro;
    const effect: Support = damage ? { ...clearBlades(s), removeStates: [飞刃, 碎刃, 悬空] } : {};
    if (a.id === 变奏) {
      const entersFromTeam = s.partyElements.length > 1 && !s.cooldowns.has(诊律);
      return {
        ...effect,
        ...(entersFromTeam && {
          gains: has(s, 黄金) ? [] : [gain(能流, 200)],
          cooldowns: [{ group: 诊律, seconds: 24 }],
        }),
      };
    }
    const index = corona(a.id);
    if (index >= 0)
      return {
        ...effect,
        removeStates: [...(effect.removeStates ?? []), 日冕待用, ...空段, ...地段, 破待用, 曜待用, 环破派生, 判决待用],
        gains: [gain(释义, 1)],
        states: [
          ...(has(s, 黄金) ? [flag(日冕强化)] : []),
          ...(index === 0 ? [flag(破待用)] : index === 1 ? [flag(曜待用)] : []),
        ],
      };
    if (a.id === 解放) return { ...effect, removeStates: [...(effect.removeStates ?? []), 判决待用] };
    return effect;
  },
  onHit(a, s, index) {
    const shifts = a.id === 变奏 || a.id === 流金 || 裁断.includes(a.id) || corona(a.id) >= 0;
    return {
      ...(shifts && index === 0 ? { tuneShift: '集谐·偏移' } : {}),
      ...(!has(s, 黄金) && value(s, 能流) === 300 ? { states: [flag(黄金)] } : {}),
    };
  },
  onFinish(a, s) {
    const base =
      a.id === 飞刃待命
        ? 普攻[2]
        : a.id === 剖解末击
          ? 剖解[1]
          : a.id.endsWith(取消)
            ? a.id.slice(0, -取消.length)
            : a.id;
    const g = 普攻.indexOf(base);
    const core = corona(a.id);
    if (a.swap === 'out') return {};
    if (g >= 0) {
      const states = g === 3 ? [flag(日冕待用)] : [flag(地段[g])];
      const remaining = g === 2 ? 30 - a.hits.length : 0;
      return {
        removeStates: [...地段, 闪反],
        states: [...states, ...(remaining > 0 ? [flag(飞刃)] : [])],
        ...(remaining > 0 ? { gains: [gain(飞刃次数, remaining)] } : {}),
      };
    }
    if (base === 空攻一 || 剖解.includes(base) || 裁断.includes(base)) {
      const n = base === 空攻一 ? 0 : 1 + Math.max(剖解.indexOf(base), 裁断.indexOf(base));
      return {
        removeStates: [...空段, 闪反],
        states: [flag(空段[n]), ...(n === 2 ? [flag(日冕待用)] : []), ...(a.id === 剖解末击 ? [flag(剖解末击)] : [])],
      };
    }
    if (core >= 0) {
      const boosted = has(s, 日冕强化);
      return {
        ...(core === 1 ? shard(s) : {}),
        removeStates: [日冕强化, 刷新, ...(value(s, 能流) === 0 ? [黄金] : []), ...(core === 2 ? [阵列强化] : [])],
        states: [
          flag(空中),
          ...(core < 2 ? [flag(环破派生)] : [flag(阵列, 5), flag(判决待用), ...(boosted ? [flag(阵列强化)] : [])]),
          ...(core === 1 ? [flag(碎刃, 5)] : []),
        ],
      };
    }
    if (a.id === 变奏)
      return {
        ...shard(s),
        removeStates: [...地段, ...空段, 闪反, 刷新],
        states: [flag(空中), flag(空段[0]), flag(碎刃, 5)],
      };
    if (a.id === 光雨) {
      const effect = shard(s);
      return {
        ...effect,
        states: [flag(碎刃, 5), flag(悬空)],
        costs: [...(effect.costs ?? []), ...(has(s, 受击浮空) ? [gain(受击闪避次数, 1)] : [])],
      };
    }
    if (a.id === 流金 || a.id === 重击 || base === 贯行 || a.id === 空闪反 || a.id === 跳跃)
      return {
        removeStates: [
          ...地段,
          刷新,
          ...(a.id === 空闪反 ? [环破派生, 闪反] : []),
          ...(base === 贯行 ? [环破派生, ...空段] : []),
        ],
        states: [flag(空中)],
      };
    if (a.id === 地闪反) return { removeStates: [...地段, 闪反], states: [flag(地段[1])] };
    if ([落地, 下落, '空中下落攻击', 判决].includes(a.id))
      return {
        removeStates: [
          空中,
          ...空段,
          ...地段,
          闪反,
          悬空,
          受击浮空,
          判决待用,
          ...(a.id === 判决 ? [阵列, 阵列强化] : []),
        ],
        ...(value(s, 受击闪避次数) < 3 && !has(s, 刷新) ? { states: [flag(刷新, 3)] } : {}),
        ...(a.id === 判决 ? { fillStamina: true } : {}),
      };
    if (a.id === 解放) return { costs: [clear(s, 释义)], removeStates: [...地段, 刷新], states: [flag(空中)] };
    return {};
  },
  onComplete(a, s) {
    return a.id === 判决 && has(s, 阵列) ? [arrayHit(s)] : [];
  },
  onExpiry(name, s) {
    return name === 阵列 ? [arrayHit(s)] : [];
  },
  onExpiryEffect(name, s) {
    if (name === 阵列) return { removeStates: [阵列强化, 判决待用] };
    if (name === 刷新) return { gains: resetAirDodges(s) };
    if (name === 飞刃) return { costs: [clear(s, 飞刃次数)] };
    if (name === 碎刃) return { costs: [clear(s, 碎刃次数)] };
  },
  delayedAttack: [
    {
      state: 剖解末击,
      tick(s) {
        if (!s.active || !has(s, 剖解末击)) return;
        return { action: 剖解[1], fromHit: 2, effect: { removeStates: [剖解末击] } };
      },
    },
    {
      state: 飞刃,
      tick(s) {
        if (!s.active || !has(s, 飞刃) || !value(s, 飞刃次数)) return;
        return {
          action: 飞刃命中,
          fromHit: 0,
          effect: { costs: [gain(飞刃次数, 1)], ...(value(s, 飞刃次数) === 1 ? { removeStates: [飞刃] } : {}) },
        };
      },
    },
    {
      state: 碎刃,
      tick(s) {
        if (!s.active || !has(s, 碎刃) || !value(s, 碎刃次数)) return;
        return {
          action: 碎刃命中,
          fromHit: 0,
          effect: { costs: [gain(碎刃次数, 1)], ...(value(s, 碎刃次数) === 1 ? { removeStates: [碎刃] } : {}) },
        };
      },
    },
  ],
  periodicResources: [
    {
      state: 悬空,
      interval: 1,
      staminaCost: 5,
      enabled: s => has(s, 悬空) && has(s, 空中),
      afterTick: s => (s.stamina === 0 ? { removeStates: [悬空] } : undefined),
    },
  ],
  onHitReaction(reaction) {
    if (reaction === 'knockup')
      return { removeStates: [...地段, ...空段, 闪反, 悬空, 刷新], states: [flag(空中), flag(受击浮空)] };
  },
  canAssumeDodgeSuccess: s => !has(s, 受击浮空) || value(s, 受击闪避次数) > 0 || s.previous === 光雨,
  onDodgeSuccess: () => ({ states: [flag(闪反)] }),
  onEchoCast(s) {
    return { ...clearBlades(s), removeStates: [飞刃, 碎刃, 悬空] };
  },
  onEchoFinish(airborne, s) {
    return airborne
      ? { states: [flag(空中)], removeStates: [刷新] }
      : {
          ...(value(s, 受击闪避次数) < 3 && !has(s, 刷新) ? { states: [flag(刷新, 3)] } : {}),
          removeStates: [空中, ...空段, 悬空, 受击浮空, ...(has(s, 判决待用) ? [判决待用] : [])],
        };
  },
  onPartyTuneEvent(event, s) {
    if (event.type === 'shift' && event.shift === '集谐·偏移') return attackBuff(s);
  },
  onPartyTuneBreak(_, s) {
    return {
      ...attackBuff(s),
      ...(s.sequence >= 6 ? { states: [flag(六链, 25)] } : {}),
      buffs: [
        ...(attackBuff(s)?.buffs ?? []),
        ...(s.sequence >= 4
          ? [
              {
                source: '冻土之下，亦有新生',
                stat: 'damageBonus' as const,
                value: 0.2,
                scope: 'team' as const,
                seconds: 20,
              },
            ]
          : []),
      ],
    };
  },
  onTargetEvent(event, s) {
    if (event.type !== 'defeat') return;
    const retained = event.cause === undefined ? Math.min(s.resources[白昼].max, s.strainStacks) : 0;
    if ((!s.passives.has(固有一) || retained <= value(s, 白昼)) && !has(s, 六链)) return;
    return {
      ...(s.passives.has(固有一) && retained > value(s, 白昼)
        ? { gains: [gain(白昼, retained - value(s, 白昼))] }
        : {}),
      removeStates: [六链],
    };
  },
};
