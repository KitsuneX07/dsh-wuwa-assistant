import type { Action, CharacterModel, Gain, Modifier, State } from '../../../engine/model.ts';
import type { PersistentTargetMark, Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 静质 = '静质量能';
const 动能 = '相对动能';
const 脱离次数 = '广域观测脱离剩余次数';
const 广域 = '广域观测模式';
const 空中 = '空中';
const 降落 = '广域观测·缓慢降落';
const 受击 = '广域观测·受击';
const 格挡 = '期望误差·格挡';
const 二段待用 = '期望误差·普攻第二段待用';
const 反击待用 = '最优求解待用';
const 闪反待用 = '莫宁闪避反击待用';
const 地面连段 = ['莫宁普攻第二段待用', '莫宁普攻第三段待用', '莫宁普攻第四段待用'];
const 空中连段 = ['广域观测普攻第二段待用', '广域观测普攻第三段待用'];
const 连段 = [...地面连段, ...空中连段, 闪反待用, 二段待用];
const 谐振场 = '谐振场';
const 强谐振场 = '强谐振场';
const 观测标记 = '观测标记';
const 干涉标记 = '干涉标记';
const 视域 = '视域';
const 非战斗 = '非战斗状态';
const 非战斗等待 = '莫宁非战斗满4秒';
const 非战斗回复 = '莫宁非战斗共鸣回复';
const 回能跳 = '莫宁·非战斗回能';
const 普攻 = ['普攻第一段', '普攻第二段', '普攻第三段', '普攻第四段'];
const 广域普攻 = ['普攻·广域观测模式第一段', '普攻·广域观测模式第二段', '普攻·广域观测模式第三段'];
const 广域长按 = 广域普攻.map(name => `${name}·长按`);
const 重击 = '重击';
const 转换 = '重击·位势转换';
const 提前收招 = '重击·位势转换·广域展开前取消';
const 反演 = '重击·反演';
const 闪反 = '闪避反击';
const 广域闪反 = '闪避反击·广域观测模式';
const 下落 = '空中攻击';
const 期望误差 = '期望误差';
const 最优求解 = '最优求解';
const 阵列 = '分布式阵列';
const 三链 = '递归的蓝图';
const 解放 = '临界协议';
const 变奏 = '归敛';
const 延奏 = '递归';
const 脱离 = '广域观测·闪避脱离';
const 退出 = '广域观测·退出';
const 跳跃退出 = '广域观测·跳跃退出';
const 下降 = '广域观测·开始降落';
const 固有一 = '蓝图';
const 固有二 = '有界';
const 证明 = '有界性证明';
const 证明次数 = '有界性证明剩余次数';
const 入战 = '进入战斗';
const 离战 = '脱离战斗';

const flag = (name: string, seconds?: number) => ({ name, ...(seconds === undefined ? {} : { seconds }) });
const val = (s: State, resource: string) => s.resources[resource].value;
const form = (s: State) => s.states.has(广域);
const air = (s: State) => form(s) || s.states.has(空中);
const repeat = (id: number, count: number) => Array<number>(count).fill(id);
const gain = (resource: string, amount: number) => ({ resource, amount });
const estimate = {
  method: 'gauge_reading',
  source: 'BV1HirdBhEvZ 01:30–01:33、02:24–02:26、03:32–03:42、08:34–09:25 回路条目测，未独立演示的招式按相近动作估测',
} as const;
const estimated = (resource: string, amount: number): Gain => ({ resource, amount, estimate });
type Attack = Extract<Action, { damageType: string }>;
const attack = (
  id: string,
  input: Action['input'],
  node: number,
  damageType: Attack['damageType'],
  hits: number[],
): Attack => ({ id, input, node, damageType, hits });
const ground = [
  [120900101, 120900102, 120900102],
  [120900201, 120900202, ...repeat(120900203, 4)],
  [120900301, ...repeat(120900302, 6)],
  [120900402],
].map((hits, i) => ({
  ...attack(普攻[i], 'basicAttack', 1, 'basic', hits),
  gain: estimated(静质, [20, 40, 40, 40][i]),
}));

function aerialAttack(id: string, hits: number[], total: number): Attack {
  return {
    ...attack(id, 'basicAttack', 1, 'basic', hits),
    hitGains: Object.fromEntries(hits.map((_, i) => [i, estimated(动能, total / hits.length)])),
  };
}
const aerial = [
  aerialAttack(广域普攻[0], repeat(120900701, 4), 10),
  aerialAttack(广域普攻[1], repeat(120900801, 4), 10),
  // Four small beams then two large final hits. The exact split of the observed 20 points is estimated.
  {
    ...aerialAttack(广域普攻[2], [...repeat(120900901, 4), 120900903, 120900903], 20),
    hitGains: Object.fromEntries([2, 2, 2, 2, 6, 6].map((amount, i) => [i, estimated(动能, amount)])),
  },
];
const actions: Action[] = [
  ...ground,
  ...aerial,
  ...aerial.map((a, i) => ({
    ...a,
    id: 广域长按[i],
    input: 'heavyAttack' as const,
    castInput: 'basicAttack' as const,
    selectionResource: 动能,
  })),
  {
    ...attack(重击, 'heavyAttack', 1, 'heavy', [120902401, 120902402, 120902403]),
    staminaCost: 25,
    gain: estimated(静质, 20),
    selectionResource: 静质,
  },
  { ...attack(转换, 'heavyAttack', 7, 'heavy', [120900501, 120900507]), selectionResource: 静质 },
  {
    ...attack(提前收招, 'heavyAttack', 7, 'heavy', [120900501, 120900507]),
    explicitVariant: true,
    selectionResource: 静质,
  },
  { ...attack(反演, 'heavyAttack', 7, 'heavy', [120900602]), cost: gain(动能, 100), selectionResource: 动能 },
  { ...attack(闪反, 'basicAttack', 1, 'basic', [120901401]), counter: true, gain: estimated(静质, 40) },
  { ...aerialAttack(广域闪反, repeat(120901501, 4), 10), counter: true },
  { ...attack(下落, 'basicAttack', 1, 'basic', [120902501]), staminaCost: 30 },
  { id: 期望误差, input: 'resonanceSkill', hits: [], cooldown: 期望误差, cooldownSeconds: 5 },
  {
    ...attack(最优求解, 'resonanceSkill', 2, 'resonanceSkill', [120902202]),
    explicitVariant: true,
    gainOnHit: estimated(静质, 100),
  },
  {
    ...attack(阵列, 'resonanceSkill', 2, 'resonanceSkill', [120902301, 120902302, 120902303, 120902304]),
    cooldown: 阵列,
    cooldownSeconds: 16,
    hitGains: Object.fromEntries([0, 1, 2, 3].map(i => [i, estimated(动能, 15)])),
  },
  {
    ...attack(解放, 'liberation', 3, 'liberation', [120920002]),
    cooldown: 解放,
    cooldownSeconds: 25,
    cost: gain('resonance', 175),
  },
  { ...attack(变奏, 'intro', 6, 'intro', [120940001]), swap: 'in' },
  { id: 延奏, input: 'swapOut', hits: [], swap: 'out', handover: true, explicitVariant: true },
  { id: '切出', input: 'swapOut', hits: [], swap: 'out' },
  { id: '切入', input: 'swapIn', hits: [], swap: 'in' },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: 脱离, input: 'dodge', hits: [], dodgeSuccess: true, cost: gain(脱离次数, 1), selectionResource: 脱离次数 },
  { id: 退出, input: 'dodge', hits: [], preparation: true },
  { id: 跳跃退出, input: 'jump', hits: [], preparation: true },
  { id: 下降, input: 'jump', hits: [], preparation: true },
  { id: '起跳', input: 'jump', hits: [], preparation: true },
  { id: '落地', input: 'land', hits: [], preparation: true },
  { id: 入战, input: 'basicAttack', hits: [], explicitVariant: true, preparation: true },
  { id: 离战, input: 'basicAttack', hits: [], explicitVariant: true, preparation: true },
];

function excess(s: State) {
  return Math.max(0, (s.energyRegen ?? 1) - 1);
}
const interference = (s: State): PersistentTargetMark => ({
  source: 干涉标记,
  seconds: s.sequence >= 1 ? 20 : 8,
  modifiers(owner) {
    const applies = owner.sequence >= 1 || owner.debuffs.has('震谐·干涉') || owner.debuffs.has('集谐·干涉');
    return [
      ...(applies ? [{ stat: 'damageBonus' as const, value: Math.min(0.4, excess(owner) * 0.25) }] : []),
      ...(owner.sequence >= 2 ? [{ stat: 'critDamage' as const, value: Math.min(0.32, excess(owner) * 0.2) }] : []),
    ];
  },
});
function observeMark(s: State): Support {
  const observation: PersistentTargetMark = { source: 观测标记, seconds: 30 };
  return { targetMark: s.sequence >= 1 ? [observation, interference(s)] : observation };
}
function field(s: State, strong: boolean): Support {
  const name = strong ? 强谐振场 : 谐振场;
  const heal = { source: name, target: 'active' as const };
  return {
    removeStates: [strong ? 谐振场 : 强谐振场, name],
    states: [flag(name, 25)],
    buffs: [
      {
        source: name,
        stat: 'tuneProgressEfficiency',
        scope: 'team',
        value: s.sequence >= 2 ? 0.7 : 0.5,
        untilState: name,
      },
      ...(strong
        ? [{ source: name, stat: 'defPercent' as const, scope: 'team' as const, value: 0.2, untilState: name }]
        : []),
    ],
    heals: [heal],
    periodicHealing: [{ state: `${name}·治疗`, count: 8, interval: 3, untilState: name, heal }],
    ...(!strong && {
      hits: Array.from({ length: 5 }, () => ({
        source: name,
        node: 7,
        damageType: 'liberation' as const,
        damageId: 120900502,
        hitEnergy: true,
      })),
    }),
  };
}
function enterForm(s: State): Support {
  const f = field(s, false);
  return {
    ...f,
    removeStates: [...(f.removeStates ?? []), ...连段, 空中, 格挡, 受击, 降落],
    states: [...(f.states ?? []), flag(广域, 30)],
    costs: [gain(静质, val(s, 静质)), gain(动能, val(s, 动能))].filter(g => g.amount > 0),
    gains: [gain(脱离次数, 3)],
  };
}
function exitForm(s: State): Support {
  return {
    removeStates: [广域, 降落, 受击, 空中, ...连段, 格挡, 反击待用],
    costs: [gain(动能, val(s, 动能)), gain(脱离次数, val(s, 脱离次数))].filter(g => g.amount > 0),
  };
}
function protection(s: State): Support {
  if (!s.passives.has(固有二) || s.cooldowns.has(固有二)) return {};
  return {
    states: [flag(证明, 60)],
    gains: [gain(证明次数, 3)],
    cooldowns: [{ group: 固有二, seconds: 300 }],
  };
}
const unavailable = { type: 'not_applicable' } as const;
function onCombatState(inCombat: boolean, s: State) {
  if (inCombat !== s.states.has(非战斗)) return;
  if (!inCombat && s.sequence < 6) return;
  return inCombat
    ? { removeStates: [非战斗, 非战斗等待, 非战斗回复] }
    : { states: [flag(非战斗), flag(非战斗等待, 4)] };
}

export const mornye: CharacterModel = {
  onCombatState,
  id: 1209,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  actions,
  resources: { [静质]: 100, [动能]: 100, [脱离次数]: 3, [证明次数]: 3, resonance: 175 },
  modeledSequences: [1, 2, 3, 4, 5, 6],
  passives: [固有一, 固有二],
  passiveCooldowns: [固有二],
  passiveEnergyRegen: { passive: 固有一, value: 0.1 },
  cooldownGroups: [期望误差, 阵列, 解放, 三链],
  tuning: {
    baseBoost: 10,
    strain: 0.0012,
    rupture: s => ({ action: '震谐响应·粒子射流', node: 7, damageId: s.sequence >= 5 ? 120999006 : 120999005 }),
  },
  initialResources: ({ states }) => ({ [脱离次数]: states.has(广域) ? 3 : 0, [证明次数]: states.has(证明) ? 3 : 0 }),
  derivedStates: [降落, ...连段, 反击待用, 非战斗, 非战斗回复, 空中],
  airborne: air,
  staminaRecoveryBlockedBy: 广域,
  validInitialState(s) {
    const allowed = [广域, 空中, 降落, 受击, 格挡, 二段待用, ...连段, 视域, 非战斗, 非战斗等待, 非战斗回复, 证明];
    return (
      [...s.states].every(n => allowed.includes(n)) &&
      (!s.states.has(广域) || (s.active && !s.states.has(空中) && val(s, 静质) === 0 && !s.states.has(格挡))) &&
      (form(s) ||
        (!val(s, 动能) &&
          !val(s, 脱离次数) &&
          !s.states.has(降落) &&
          !s.states.has(受击) &&
          !空中连段.some(n => s.states.has(n)))) &&
      连段.filter(n => s.states.has(n)).length <= 1 &&
      (!form(s) || (!地面连段.some(n => s.states.has(n)) && !s.states.has(二段待用))) &&
      (!s.states.has(格挡) || !air(s)) &&
      ((!s.states.has(非战斗等待) && !s.states.has(非战斗回复)) || (s.sequence >= 6 && s.states.has(非战斗))) &&
      (!s.states.has(非战斗等待) || !s.states.has(非战斗回复)) &&
      (s.states.has(证明)
        ? s.passives.has(固有二) && val(s, 证明次数) > 0 && s.cooldowns.has(固有二)
        : val(s, 证明次数) === 0)
    );
  },
  resolve(s) {
    const wide = form(s);
    const groundIndex = 地面连段.findIndex(n => s.states.has(n)) + 1;
    const airIndex = 空中连段.findIndex(n => s.states.has(n)) + 1;
    const basic = wide
      ? s.states.has(降落)
        ? 下落
        : s.states.has(闪反待用)
          ? 广域闪反
          : 广域普攻[airIndex]
      : air(s)
        ? 下落
        : s.states.has(闪反待用)
          ? 闪反
          : s.states.has(格挡) || s.states.has(二段待用)
            ? 普攻[1]
            : 普攻[groundIndex];
    return {
      basicAttack: basic,
      heavyAttack: wide ? (val(s, 动能) >= 100 ? 反演 : 广域长按[airIndex]) : val(s, 静质) >= 100 ? 转换 : 重击,
      resonanceSkill: wide ? 阵列 : 期望误差,
      liberation: 解放,
      dodge: wide && s.states.has(受击) ? 脱离 : wide && s.states.has(降落) ? 退出 : '闪避',
      jump: wide ? (s.states.has(降落) || s.stamina === 0 ? 跳跃退出 : 下降) : '起跳',
      land: '落地',
      swapIn: '切入',
      swapOut: '切出',
      intro: 变奏,
    };
  },
  check(id, s) {
    if (id === 离战) return s.sequence < 6 || s.states.has(非战斗) ? unavailable : undefined;
    if (id === 入战) return s.states.has(非战斗) ? undefined : unavailable;
    if (id === 最优求解) return s.states.has(反击待用) ? undefined : unavailable;
    if (id === 脱离 && (!form(s) || !s.states.has(受击))) return unavailable;
    if (id === 退出 && (!form(s) || !s.states.has(降落))) return unavailable;
    if (id === 跳跃退出 && (!form(s) || (!s.states.has(降落) && s.stamina !== 0))) return unavailable;
    if (s.states.has(受击) && ![脱离, '落地', '切出', 延奏].includes(id)) return { type: 'pending_state', state: 受击 };
    if (s.states.has(降落) && [阵列, 反演, ...广域普攻, ...广域长按, 广域闪反].includes(id))
      return { type: 'pending_state', state: 降落 };
    if (id === 反演 && val(s, 动能) < 100)
      return { type: 'insufficient_resource', resource: 动能, current: val(s, 动能), required: 100 };
    if ([转换, 提前收招].includes(id) && val(s, 静质) < 100)
      return { type: 'insufficient_resource', resource: 静质, current: val(s, 静质), required: 100 };
    if (!form(s) && air(s) && [期望误差, 重击, 转换, 提前收招, '起跳'].includes(id)) return { type: 'airborne' };
    if (id === 提前收招 && form(s)) return unavailable;
    if (id === '落地' && !air(s)) return { type: 'grounded' };
    return;
  },
  adjustAction(a, s) {
    if (a.id === 解放 && a.damageType && s.sequence >= 5) return { ...a, hits: [120920003] };
    if (a.id === 阵列 && s.sequence >= 3 && !s.cooldowns.has(三链))
      return { ...a, extraGain: gain(动能, 100), extraCooldown: { group: 三链, seconds: 25 } };
    return a;
  },
  modifiers(action, s) {
    if (action.node !== 3 || action.damageType !== 'liberation') return [];
    const modifiers: Modifier[] = [
      { source: 解放, stat: 'critRate', value: Math.min(0.8, excess(s) * 0.5) },
      { source: 解放, stat: 'critDamage', value: Math.min(1.6, excess(s)) },
    ];
    if (s.sequence >= 6) modifiers.push({ source: '直到群星的尽头', stat: 'damageBonus', value: 4 });
    return modifiers;
  },
  onCast(a, s) {
    if (a.id === 入战 || a.id === 离战) return onCombatState(a.id === 入战, s) ?? {};
    const combat = a.damageType || [期望误差, 阵列].includes(a.id) ? [非战斗, 非战斗等待, 非战斗回复] : [];
    if (a.id === 脱离) return { removeStates: [受击, ...连段] };
    if ([退出, 跳跃退出, '落地'].includes(a.id) || a.swap === 'out')
      return { ...exitForm(s), removeStates: [...(exitForm(s).removeStates ?? []), ...combat] };
    if (a.id === 下落 && form(s))
      return { ...exitForm(s), removeStates: [...(exitForm(s).removeStates ?? []), ...combat] };
    if (a.id === 期望误差) {
      const proof = protection(s);
      return {
        ...proof,
        removeStates: [...连段, ...combat],
        states: [flag(格挡, 1.2), ...(proof.states ?? [])],
        heals: [{ source: 期望误差, target: 'team' }],
      };
    }
    if (a.id === 阵列)
      return { ...protection(s), removeStates: [...连段, ...combat], heals: [{ source: 阵列, target: 'team' }] };
    if (a.id === 最优求解)
      return {
        removeStates: [格挡, 反击待用, ...连段, ...combat],
        cooldownReductions: [{ group: 期望误差, seconds: 2 }],
      };
    if (a.id === 下降) return { removeStates: [...连段], states: [flag(降落)] };
    if (a.id === '起跳') return { removeStates: [...连段, 格挡], states: [flag(空中)] };
    if (a.id === 解放) return { removeStates: combat };
    return { removeStates: [...连段, 格挡, ...combat] };
  },
  onFinish(a, s) {
    if (a.id === 变奏 || a.id === 转换) return enterForm(s);
    if (a.id === 提前收招) return { states: [flag(空中)] };
    if (a.id === 解放 && s.states.has(谐振场)) return field(s, true);
    if (a.id === 延奏)
      return { buffs: [{ source: 延奏, stat: 'amplification', scope: 'team', value: 0.25, seconds: 30 }] };
    if (a.id === 闪反) return { states: [flag(地面连段[0])] };
    if (a.id === 广域闪反) return { states: [flag(空中连段[1])] };
    if (a.id === 下落) return { removeStates: [空中], states: [flag(地面连段[1])] };
    const g = 普攻.indexOf(a.id);
    if (g >= 0 && g < 3) return { states: [flag(地面连段[g])] };
    const i = 广域普攻.indexOf(a.id);
    const j = 广域长按.indexOf(a.id);
    const k = Math.max(i, j);
    if (k >= 0 && k < 2) return { removeStates: 空中连段, states: [flag(空中连段[k])] };
    return {};
  },
  onHit(a, s) {
    if (a.id === 反演) return observeMark(s);
    return {};
  },
  onProtectionTrigger(trigger, s) {
    if (!s.states.has(证明) || !s.passives.has(固有二)) return;
    const count = val(s, 证明次数);
    if (count <= 0) return;
    if (trigger === 'lethal' || count === 1)
      return { costs: [gain(证明次数, count)], removeStates: [证明], heals: [{ source: 证明, target: 'active' }] };
    return { costs: [gain(证明次数, 1)] };
  },
  onDamageTaken(s) {
    if (s.states.has(格挡)) return { states: [flag(反击待用)] };
  },
  damageTakenAction(s) {
    return s.states.has(格挡) ? 最优求解 : undefined;
  },
  onHitReaction(_, s) {
    if (s.states.has(格挡)) return {};
    if (form(s)) return { states: [flag(受击)], removeStates: 连段 };
    return {};
  },
  canAssumeDodgeSuccess: s => !s.states.has(受击),
  onDodgeSuccess(s) {
    if (form(s) && s.states.has(降落)) return exitForm(s);
    return { removeStates: [...连段, 格挡], states: [flag(闪反待用)] };
  },
  onEchoCast(s, cast) {
    if (cast.echoCast === 'tool' && form(s)) return exitForm(s);
    return { removeStates: [...连段, 格挡] };
  },
  onEchoFinish(airborne, s) {
    if (!airborne) return exitForm(s);
    if (!form(s)) return { states: [flag(空中)] };
  },
  onExpiryEffect(name, s) {
    if (name === 广域 || name === 受击) return exitForm(s);
    if (name === 证明) return { costs: [gain(证明次数, val(s, 证明次数))] };
    if (name === 格挡) return { states: [flag(二段待用)] };
    if (name === 非战斗等待 && s.states.has(非战斗)) return { states: [flag(非战斗回复)] };
  },
  periodicResources: [
    {
      state: 回能跳,
      interval: 0.2,
      resonance: 17.5,
      source: '直到群星的尽头',
      enabled: s => s.sequence >= 6 && s.states.has(非战斗) && s.states.has(非战斗回复),
    },
  ],
  onPartyTuneBreak(_, s) {
    if (s.debuffs.has(观测标记)) return { targetMark: interference(s) };
  },
  onTargetEvent(event, s) {
    if (event.type === 'defeat' && (s.debuffs.has(观测标记) || s.debuffs.has(干涉标记)))
      return { states: [flag(视域, 3)] };
    if ((event.type === 'hit' || event.type === 'statusDamage') && s.states.has(视域)) return observeMark(s);
  },
};
