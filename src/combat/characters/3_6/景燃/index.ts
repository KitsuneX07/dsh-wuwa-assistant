import type { Action, CharacterModel, Gain, HitModifier, State } from '../../../engine/model.ts';
import type { FollowUp, Support } from '../../../engine/support.ts';
import { hitEnergy, lifeRate } from './data.ts';

const 炁 = '炁',
  命火 = '命火',
  行途 = '行途',
  鬼护 = '鬼护',
  祸兮福兮 = '祸兮福兮';
const 负阴 = '负阴',
  荧惑 = '荧惑',
  破秽 = '破秽',
  画地 = '画地',
  敛神 = '敛神';
const 通幽 = '通幽',
  通幽增益 = '通幽·重击加深',
  阴阳交错 = '阴阳交错',
  万鬼同行 = '万鬼同行';
const 召唤次数 = '万鬼同行剩余次数',
  召唤间隔 = '万鬼同行·间隔';
const 空中 = '景燃空中',
  入战 = '景燃已入战',
  反击 = '景燃闪避反击待用';
const 连段 = [2, 3, 4].map(i => `景燃普攻第${i}段待用`);
const 窗口 = [...连段, 反击];
const 摄召 = [1, 2, 3, 4].map(i => `普攻·摄召第${i}段`);
const 灭煞 = [1, 2, 3, 4].map(i => `普攻·灭煞第${i}段`);
const 劫魄 = '重击·劫魄',
  踏罡 = '重击·踏罡';
const 阴蚀骨 = '阴蚀骨',
  阳焚身 = '阳焚身',
  黄泉渡 = '黄泉渡',
  往生送 = '往生送';
const 探幽 = '闪避反击·探幽',
  守明 = '闪避反击·守明',
  潜影 = '潜影',
  下落 = '空中攻击';
const 解放 = '万鬼同葬',
  变奏 = '挑灯问冢',
  延奏 = '收山出煞',
  魑魅魍魉 = '魑魅魍魉';
const 固有一 = '贴壁听尘',
  固有二 = '扫痕观迹';
const 鬼护入战 = '鬼护·入战',
  敛神入战 = '敛神·入战',
  通幽入战 = '通幽·入战';
const 本人盾 = '鬼护·本人获盾',
  队友盾 = '鬼护·队友获盾',
  画地盾 = '画地·护盾',
  荧惑盾 = '荧惑·护盾';
const 二链 = '孤灯踩影，有迹山河',
  四链 = '虚实莫辨，人鬼无间',
  五链 = '原始反终，故知死生',
  六链 = '恩仇了了，后文有期';
const has = (s: State, name: string) => s.states.has(name);
const value = (s: State, resource: string) => s.resources[resource].value;
const flag = (name: string, seconds?: number) => ({ name, seconds });
const gain = (resource: string, amount: number): Gain => ({ resource, amount });
const firstHitQi = (amount: number): Gain => ({
  resource: 炁,
  amount,
  estimate: {
    source: '鱼头景燃技能分析·普攻（命中取得炁）与 Nanoka 节点1施放文本；首击集中入账',
    method: 'provisional_circuit',
  },
});
const repeat = (id: number, count: number) => Array<number>(count).fill(id);
const heavy = (id: string) => id === 劫魄 || id === 踏罡;
const skill = (id: string) => id === 阴蚀骨 || id === 阳焚身;
const derived = (id: string) => id === 黄泉渡 || id === 往生送;
const air = (s: State) => has(s, 空中);
const yin = (s: State) => has(s, 负阴);
type Attack = Extract<Action, { damageType: string }>;
function attack(
  id: string,
  input: Action['input'],
  node: number,
  damageType: Attack['damageType'],
  hits: number[],
): Attack {
  return { id, input, node, damageType, hits };
}
const yinHits = [
  [1212000101],
  [1212000201, 1212000202],
  repeat(1212000301, 4),
  [1212000401, 1212000402, 1212000403, 1212000404],
];
const yangHits = [
  [1212010101],
  [1212010201, 1212010202],
  [1212010301, 1212010302, 1212010303],
  [1212010401, ...repeat(1212010402, 3)],
];
const normals = (names: string[], hits: number[][]) =>
  names.map(
    (id, i): Attack => ({
      ...attack(id, 'basicAttack', 1, i >= 2 ? 'heavy' : 'basic', hits[i]),
      ...(i >= 2 && { hitGains: { 0: firstHitQi(50) } }),
    }),
  );
const actions: Action[] = [
  ...normals(摄召, yinHits),
  ...normals(灭煞, yangHits),
  {
    ...attack(探幽, 'basicAttack', 1, 'heavy', repeat(1212090301, 4)),
    counter: true,
    hitGains: { 0: firstHitQi(100) },
  },
  {
    ...attack(守明, 'basicAttack', 1, 'heavy', [1212090201, 1212090202, 1212090203]),
    counter: true,
    hitGains: { 0: firstHitQi(100) },
  },
  { ...attack(下落, 'basicAttack', 1, 'basic', [1212050101]), staminaCost: 30 },
  { id: 潜影, input: 'dodge', node: 1, damageType: 'basic', hits: [], fixedDamage: 30, staminaCost: 20 },
  {
    ...attack(阴蚀骨, 'resonanceSkill', 2, 'resonanceSkill', [12120301019, ...repeat(12120301029, 3)]),
    cooldown: 阴蚀骨,
    cooldownSeconds: 15,
  },
  {
    ...attack(阳焚身, 'resonanceSkill', 2, 'resonanceSkill', [12120301019, ...repeat(12120301029, 3)]),
    cooldown: 阳焚身,
    cooldownSeconds: 15,
  },
  {
    ...attack(黄泉渡, 'basicAttack', 2, 'heavy', [12120402019, ...repeat(12120402029, 2), ...repeat(12120402039, 4)]),
    castInput: 'resonanceSkill',
    gain: gain(炁, 100),
  },
  {
    ...attack(往生送, 'basicAttack', 2, 'heavy', [12120401019, 12120401029, 12120401049]),
    castInput: 'resonanceSkill',
    gain: gain(炁, 100),
  },
  {
    ...attack(劫魄, 'heavyAttack', 7, 'heavy', [...repeat(12120701019, 2), ...repeat(12120701029, 3), 12120701039]),
    cost: gain(炁, 300),
    selectionResource: 炁,
  },
  {
    ...attack(踏罡, 'heavyAttack', 7, 'heavy', [12120601019, 12120601029, 12120601039, 12120601049]),
    cost: gain(炁, 300),
    selectionResource: 炁,
  },
  {
    ...attack(解放, 'liberation', 3, 'heavy', repeat(1212080101, 8)),
    cost: gain('resonance', 125),
    cooldown: 解放,
    cooldownSeconds: 25,
    gain: gain(命火, 100),
  },
  { ...attack(变奏, 'intro', 6, 'intro', [1212100101]), swap: 'in', gain: gain(炁, 100) },
  {
    id: 延奏,
    input: 'swapOut',
    swap: 'out',
    handover: true,
    hits: [],
    outro: { node: 8, count: 1, attackMultiplier: 7.95 },
    explicitVariant: true,
  },
  { id: '切入', input: 'swapIn', swap: 'in', hits: [] },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [], explicitVariant: true },
];
function basic(s: State) {
  if (air(s)) return has(s, 破秽) ? (yin(s) ? 黄泉渡 : 往生送) : 下落;
  if (has(s, 反击)) return yin(s) ? 探幽 : 守明;
  const index = 连段.findIndex(n => has(s, n)) + 1;
  return (yin(s) ? 摄召 : 灭煞)[index];
}
function ghost(s: State, extra = false): FollowUp {
  return {
    source: extra ? 万鬼同行 : 魑魅魍魉,
    node: 3,
    damageType: 'heavy',
    damageId: s.sequence >= 6 ? 12120801028 : 12120801029,
  };
}
const expireResource = { [荧惑]: 命火, [行途]: 行途, [祸兮福兮]: 祸兮福兮, [万鬼同行]: 召唤次数 };
const cooldown = (group: string, seconds: number, hitTiming = false) => ({
  group,
  seconds,
  ...(hitTiming && { hitTiming: true }),
});
export const jingran: CharacterModel = {
  id: 1212,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  modeledSequences: [1, 2, 3, 4, 5, 6],
  resources: { resonance: 125, [炁]: 300, [命火]: 100, [行途]: 3, [鬼护]: 50, [祸兮福兮]: 50, [召唤次数]: 8 },
  passives: [固有一, 固有二],
  passiveCooldowns: [],
  cooldownGroups: [鬼护入战, 敛神入战, 本人盾, 队友盾, 画地盾, 荧惑盾, 通幽入战, 召唤间隔, 五链],
  fixedDefense: 0,
  deathProtection: { source: 五链, sequence: 5, attribute: 'maxHp', ratio: 0.5, seconds: 15, cooldown: 600 },
  derivedStates: [负阴, 入战],
  clearStatesOnEcho: 窗口,
  actions,
  exhaustOnExpiry: expireResource,
  resourceMax(resource, sequence) {
    if (resource === 召唤次数) return sequence >= 6 ? 8 : 0;
  },
  validInitialState(s) {
    return (
      (!air(s) || s.active) &&
      (!has(s, 破秽) || s.active) &&
      (has(s, 荧惑) || value(s, 命火) === 0) &&
      (has(s, 行途) || value(s, 行途) === 0) &&
      (has(s, 祸兮福兮) || value(s, 祸兮福兮) === 0) &&
      (!has(s, 祸兮福兮) || s.active) &&
      (!has(s, 通幽) || s.sequence >= 2) &&
      (!has(s, 通幽增益) || s.sequence >= 2) &&
      (!has(s, 阴阳交错) || s.sequence >= 3) &&
      (!has(s, 万鬼同行) || (s.sequence >= 6 && has(s, 荧惑))) &&
      (has(s, 万鬼同行) || value(s, 召唤次数) === 0) &&
      [命火, 行途, 鬼护, 祸兮福兮, 召唤次数].every(resource => Number.isInteger(value(s, resource))) &&
      窗口.filter(n => has(s, n)).length <= 1
    );
  },
  airborne: air,
  resolve(s) {
    const normal = basic(s);
    return {
      basicAttack: normal,
      heavyAttack: value(s, 炁) >= 300 && (!air(s) || !yin(s)) ? (yin(s) ? 劫魄 : 踏罡) : normal,
      resonanceSkill: yin(s) ? 阴蚀骨 : 阳焚身,
      liberation: 解放,
      dodge: !air(s) && has(s, 入战) ? 潜影 : '闪避',
      jump: '起跳',
      land: '落地',
      swapIn: '切入',
      swapOut: '切出',
      intro: 变奏,
    };
  },
  check(id, s) {
    if (id === '起跳' && air(s)) return { type: 'airborne' };
    if (id === '落地' && !air(s)) return { type: 'grounded' };
    if (id === 劫魄 && air(s)) return { type: 'airborne' };
    if ((id === 劫魄 && !yin(s)) || (id === 踏罡 && yin(s))) return { type: 'replaced', by: yin(s) ? 劫魄 : 踏罡 };
    if (heavy(id) && value(s, 炁) < 300)
      return { type: 'insufficient_resource', resource: 炁, current: value(s, 炁), required: 300 };
    if (id === 潜影 && (!has(s, 入战) || air(s))) return { type: 'not_applicable' };
    if (derived(id) && (!air(s) || !has(s, 破秽))) return { type: 'not_applicable' };
  },
  onCombatState(inCombat, s) {
    if (inCombat === has(s, 入战)) return;
    if (!inCombat) return { removeStates: [入战] };
    const states = [flag(入战)],
      gains: Gain[] = [],
      cooldowns: NonNullable<Support['cooldowns']>[number][] = [];
    if (s.passives.has(固有二)) {
      if (!s.cooldowns.has(鬼护入战) && value(s, 鬼护) < 25) {
        gains.push(gain(鬼护, 25 - value(s, 鬼护)));
        cooldowns.push(cooldown(鬼护入战, 4));
      }
      if (!s.cooldowns.has(敛神入战)) {
        states.push(flag(敛神));
        cooldowns.push(cooldown(敛神入战, 4));
      }
    }
    if (s.sequence >= 2 && !s.cooldowns.has(通幽入战)) {
      states.push(flag(通幽));
      gains.push(gain(炁, 300));
      cooldowns.push(cooldown(通幽入战, 4));
    }
    return { source: 入战, states, gains, cooldowns };
  },
  onShieldReceived(event, s) {
    const own = event.recipient === 1212;
    const group = own ? 本人盾 : 队友盾;
    const regular = (own || s.passives.has(固有二)) && !s.cooldowns.has(group);
    const collect = !own && s.passives.has(固有二) && has(s, 敛神);
    return {
      gains: [...(regular ? [gain(鬼护, own ? 1 : 2)] : []), ...(collect ? [gain(鬼护, 15)] : [])],
      cooldowns: regular ? [cooldown(group, 0.5, true)] : [],
      removeStates: collect ? [敛神] : [],
      buffs: s.sequence >= 4 ? [{ source: 四链, scope: 'team', stat: 'damageBonus', value: 0.2, seconds: 30 }] : [],
    };
  },
  modifiers(a, s) {
    const hp = s.maxHp ?? 0,
      capped = Math.min(hp, 50000) / 1000;
    const result: HitModifier[] = [
      { source: '幽而复明', stat: 'fusionBonus', value: capped * 0.015 },
      {
        source: has(s, 阴阳交错) ? 阴阳交错 : '阳变阴合',
        stat: 'attackFlat',
        value: capped * (has(s, 阴阳交错) ? 50 : 36),
      },
    ];
    if (has(s, 祸兮福兮) && value(s, 祸兮福兮) > 0)
      result.push({ source: 祸兮福兮, stat: 'fusionBonus', value: capped * 0.0005 * value(s, 祸兮福兮) });
    if (heavy(a.id ?? '') && has(s, 通幽增益)) result.push({ source: 二链, stat: 'amplification', value: 1.8 });
    if (a.damageType === 'heavy' && s.sequence >= 6) result.push({ source: 六链, stat: 'vulnerability', value: 0.4 });
    return result;
  },
  adjustAction(a, s) {
    if (!a.damageType) return a;
    if (s.sequence >= 1 && (skill(a.id) || derived(a.id))) return { ...a, hits: a.hits.map(id => id - 1) };
    if (!heavy(a.id)) return a;
    const hits = a.hits.map(id => (s.sequence >= 2 ? id - 1 : id));
    const hp = Math.max(0, Math.min((s.maxHp ?? 0) - 25000, 25000)) / 1000;
    const perLevel = a.id === 踏罡 ? lifeRate.踏罡 : lifeRate.劫魄;
    const groups = a.id === 踏罡 ? [0, 1, 2, 3] : [0, 0, 1, 1, 1, 2];
    const hitRateBonus =
      has(s, 荧惑) && value(s, 命火) > 0
        ? Object.fromEntries(
            hits.map((id, i) => [id, perLevel.map(row => row[groups[i]] * hp * (s.sequence >= 2 ? 1.46 : 1))]),
          )
        : undefined;
    return { ...a, hits, hitRateBonus };
  },
  onCast(a, s) {
    const id = a.id;
    if (heavy(id)) {
      const journey = value(s, 行途) > 0 && has(s, 行途);
      const fire = has(s, 荧惑) && value(s, 命火) > 0;
      const through = s.sequence >= 2 && has(s, 通幽);
      return {
        costs: [...(journey ? [gain(行途, 1)] : []), ...(fire ? [gain(命火, 25)] : [])],
        gains: [...(journey ? [gain(炁, 200)] : []), ...(s.sequence >= 3 ? [gain(鬼护, 5)] : [])],
        removeStates: [破秽, ...窗口, ...(through ? [通幽] : [])],
        states: through ? [flag(通幽增益, 4)] : [],
        ...(through && { resonance: 31.25, resonanceSource: 二链 }),
      };
    }
    if (skill(id))
      return {
        states: [flag(破秽, 4), flag(空中), ...(s.passives.has(固有一) ? [flag(画地, 15)] : [])],
        removeStates: 窗口,
      };
    if (derived(id)) return { removeStates: [破秽, ...窗口] };
    if (id === 解放)
      return {
        removeStates: [万鬼同行, ...窗口],
        costs: [gain(召唤次数, value(s, 召唤次数))],
        cooldownResets: [召唤间隔],
      };
    if (id === 变奏)
      return {
        costs: [gain(鬼护, value(s, 鬼护)), gain(祸兮福兮, value(s, 祸兮福兮))],
        gains: [gain(祸兮福兮, value(s, 鬼护))],
        states: [
          ...(value(s, 鬼护) > 0 ? [flag(祸兮福兮, 15)] : []),
          ...(s.passives.has(固有一) ? [flag(画地, 15)] : []),
        ],
        removeStates: [...窗口, 空中],
      };
    if (a.swap === 'out')
      return {
        removeStates: [破秽, 祸兮福兮, 空中, ...窗口],
        costs: [gain(祸兮福兮, value(s, 祸兮福兮))],
        states: id === 延奏 && s.passives.has(固有二) ? [flag(敛神)] : [],
      };
    if (id === '起跳') return { states: [flag(空中)], removeStates: 窗口 };
    if (id === '落地') return { removeStates: [空中, ...窗口] };
    if (id === '闪避' || id === 潜影) return { removeStates: 窗口 };
    if (a.damageType) return { removeStates: 窗口 };
    return {};
  },
  onFinish(a, s) {
    const id = a.id;
    if (id === 解放)
      return {
        states: [
          flag(荧惑, 15),
          flag(行途, 15),
          ...(s.sequence >= 3 ? [flag(阴阳交错, 15)] : []),
          ...(s.sequence >= 6 ? [flag(万鬼同行, 15)] : []),
        ],
        gains: [gain(炁, 200), gain(行途, 3), ...(s.sequence >= 6 ? [gain(召唤次数, 8)] : [])],
        removeStates: [空中],
      };
    if (heavy(id))
      return {
        removeStates: [空中, 破秽, ...(id === 劫魄 ? [负阴] : [])],
        states: [flag(连段[0]), ...(id === 踏罡 ? [flag(负阴)] : [])],
      };
    if (derived(id) || id === 下落 || id === 潜影 || id === 变奏 || id === '切入')
      return {
        removeStates: [空中, ...窗口],
        states: [flag(连段[0])],
        ...(id === 潜影 && { hits: [{ source: 潜影, node: 1, damageType: 'basic', fixedDamage: 25 }] }),
      };
    if (id === 守明 || id === 探幽) return { states: [flag(连段[2])] };
    const index = Math.max(摄召.indexOf(id), 灭煞.indexOf(id));
    if (index >= 0 && index < 3) return { states: [flag(连段[index])] };
    return {};
  },
  onDodgeSuccess(s) {
    return air(s) ? {} : { removeStates: 窗口, states: [flag(反击)] };
  },
  onTuneBreak() {
    return { removeStates: [空中, ...窗口], states: [flag(连段[0])] };
  },
  onHit(a, _s, index) {
    return a.id === 解放 && index === 0 ? { hpChange: { capRatio: 0.5 } } : {};
  },
  onComplete(a, s) {
    return heavy(a.id) && has(s, 荧惑) ? [ghost(s)] : [];
  },
  onDamage(type, s) {
    if (!s.active || type === 'tool') return {};
    const shield = has(s, 画地) && s.passives.has(固有一) && !s.cooldowns.has(画地盾);
    const extraShield = has(s, 荧惑) && s.passives.has(固有一) && !s.cooldowns.has(荧惑盾);
    const summon = has(s, 万鬼同行) && value(s, 召唤次数) > 0 && !s.cooldowns.has(召唤间隔);
    return {
      shields: [
        ...(shield ? [{ source: 画地, attribute: 'maxHp' as const, ratio: 0.016, flat: 700, seconds: 5 }] : []),
        ...(extraShield ? [{ source: 荧惑, attribute: 'maxHp' as const, ratio: 0.008, flat: 350, seconds: 5 }] : []),
      ],
      cooldowns: [
        ...(shield ? [cooldown(画地盾, 0.5, true)] : []),
        ...(extraShield ? [cooldown(荧惑盾, 0.5, true)] : []),
        ...(summon ? [cooldown(召唤间隔, 1, true)] : []),
      ],
      costs: summon ? [gain(召唤次数, 1)] : [],
      hits: summon ? [ghost(s, true)] : [],
    };
  },
  onExpiryEffect(name, s) {
    if (name === 荧惑)
      return { removeStates: [万鬼同行], costs: [gain(召唤次数, value(s, 召唤次数))], cooldownResets: [召唤间隔] };
  },
};
