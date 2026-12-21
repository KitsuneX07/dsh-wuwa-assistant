import {
  FUSION_BURST,
  type Action,
  type CharacterModel,
  type Gain,
  type HitModifier,
  type State,
} from '../../../engine/model.ts';
import type { Buff, Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 黯核 = '黯核';
const 虚质粒子 = '虚质粒子';
const 共形能量 = '共形能量';
const 幻灭之形 = '幻灭之形';
const 布景熵变 = '熵变强化·布景之形';
const 幻灭熵变 = '熵变强化·幻灭之形';
const 蚀域 = '蚀域';
const 固有一 = '伪物弥留';
const 固有二 = '蚀刻繁彩';
const 入战标记 = '达妮娅已入战';
const 空中 = '达妮娅空中';
const 闪反 = '达妮娅闪避反击待用';
const 黯核回复 = '熵变强化·黯核回复';
const 粒子回复 = '熵变强化·虚质粒子回复';
const 简并虚质 = '简并虚质';
const 聚爆次数 = '蚀域·六链聚爆已触发';
const 聚爆重置 = '蚀域·六链聚爆重置间隔';
const 偏谐间隔 = '达妮娅偏谐累积间隔';
const 六链集谐 = '达妮娅六链集谐间隔';
const 常普 = [1, 2, 3, 4].map(i => `普攻·布景之形第${i}段`);
const 幻普 = [1, 2, 3, 4].map(i => `普攻·幻灭之形第${i}段`);
const 空普 = [1, 2, 3, 4].map(i => `空中攻击·幻灭之形第${i}段`);
const 常连 = 常普.slice(1).map(id => `${id}待用`);
const 幻连 = 幻普.slice(1).map(id => `${id}待用`);
const 空连 = 空普.slice(1).map(id => `${id}待用`);
const 连段 = [...常连, ...幻连, ...空连];
const 常重 = '重击·布景之形';
const 幻重 = '重击·幻灭之形';
const 常空 = '空中攻击·布景之形';
const 幻空重 = '空中重击·幻灭之形';
const 常反 = '闪避反击·布景之形';
const 幻反 = '闪避反击·幻灭之形';
const 常技 = '拟态泡泡·布景之形';
const 幻技 = '轻唤·幻灭之形';
const 放逐一 = '放逐·幻灭之形第1段';
const 放逐二 = '放逐·幻灭之形第2段';
const 放逐待用 = '放逐·幻灭之形第2段待用';
const 幻技冷却 = '轻唤·幻灭之形/放逐·幻灭之形';
const 常大 = '帷幕终景·布景之形';
const 幻大 = '帷幕终景·幻灭之形';
const 常变奏 = '久疏问候！';
const 幻变奏 = '轻叩门扉';
const 延奏 = '未竟的谎言';
const 入战 = '进入战斗';
const 离战 = '脱离战斗';

const has = (s: State, name: string) => s.states.has(name);
const value = (s: State, name: string) => s.resources[name].value;
const phantom = (s: State) => has(s, 幻灭之形);
const airborne = (s: State) => has(s, 空中);
const entropy = (s: State) => has(s, 布景熵变) || has(s, 幻灭熵变);
const gain = (resource: string, amount: number) => ({ resource, amount });
const flag = (name: string, seconds?: number) => ({ name, seconds });
const repeat = (id: number, count: number) => Array<number>(count).fill(id);
const evidence = 'https://www.bilibili.com/video/BV1KiLS6dE7Z';
function estimated(resource: string, amounts: number[]): Record<number, Gain> {
  return Object.fromEntries(
    amounts.map((amount, index) => [
      index,
      { resource, amount, estimate: { source: evidence, method: 'gauge_reading' as const } },
    ]),
  );
}
function attack(
  id: string,
  input: Action['input'],
  node: number,
  damageType: NonNullable<Action['damageType']>,
  hits: number[],
) {
  return { id, input, node, damageType, hits };
}
// The video shows the whole normal combo filling about half of the 100-point gauge.
// Exact per-hit values are unavailable. Use the observed proportions as estimates.
const common = [[1211001001], repeat(1211002002, 2), repeat(1211003004, 3), [1211004011]].map((hits, i) => ({
  ...attack(常普[i], 'basicAttack', 1, 'basic', hits),
  hitGains: estimated(虚质粒子, [[5], [5, 5], [5, 5, 5], [25]][i]),
}));
const phantomHits = [[1211101001], [1211102001, ...repeat(1211102002, 4)], [1211103001], [1211104001, 1211104003]];
// 02:54–03:08 shows a full particle gauge depleted over four attacks. 03:24–03:36
// and the 40-point Exile gain bound the boosted combo to approximately 60 Conformity.
const phantomCosts = [[15], [20, 5, 5, 5, 5], [10], [10, 25]];
const phantomGains = [[5], [5, 1, 1, 1, 1], [5], [3, 8]];
function phantomAttack(
  id: string,
  input: Action['input'],
  type: 'basic' | 'heavy',
  hits: number[],
  costs: number[],
  gains: number[],
  staminaCost?: number,
) {
  const hitCosts = Object.fromEntries(
    Object.entries(estimated(虚质粒子, costs)).map(([i, cost]) => [
      i,
      { ...cost, timing: 'after' as const, requiresState: 幻灭之形 },
    ]),
  );
  return {
    ...attack(id, input, 1, type, hits),
    hitCosts,
    hitGainsWhile: { state: 幻灭之形, gains: estimated(共形能量, gains) },
    staminaCost,
  };
}
const enhanced = phantomHits.map((hits, i) =>
  phantomAttack(幻普[i], 'basicAttack', 'basic', hits, phantomCosts[i], phantomGains[i]),
);
const aerial = phantomHits.map((hits, i) =>
  phantomAttack(空普[i], 'basicAttack', 'basic', hits, phantomCosts[i], phantomGains[i], 5),
);
const enhancedIds: Readonly<Record<number, number>> = {
  1211101001: 1211101002,
  1211102001: 1211102005,
  1211102002: 1211102006,
  1211103001: 1211103002,
  1211104001: 1211104011,
  1211104003: 1211104012,
  1211106003: 1211106004,
  1211103008: 1211103009,
  1211100081: 1211100082,
  1211100083: 1211100084,
};
const baseActions: Action[] = [
  ...common,
  ...enhanced,
  ...aerial,
  {
    ...attack(常重, 'heavyAttack', 1, 'heavy', repeat(1211005002, 2)),
    staminaCost: 20,
    hitGains: estimated(虚质粒子, [10, 10]),
  },
  {
    ...attack(常空, 'basicAttack', 1, 'basic', [1211000001, 1211000002]),
    staminaCost: 30,
    hitGains: estimated(虚质粒子, [5, 10]),
  },
  {
    ...attack(常反, 'basicAttack', 1, 'basic', repeat(1211003009, 3)),
    counter: true,
    hitGains: estimated(虚质粒子, [5, 5, 5]),
  },
  phantomAttack(幻重, 'heavyAttack', 'heavy', [1211106003], [30], [15], 20),
  phantomAttack(幻空重, 'heavyAttack', 'heavy', [1211100081, 1211100083], [10, 20], [5, 10], 30),
  { ...phantomAttack(幻反, 'basicAttack', 'basic', [1211103008], [25], [12]), counter: true },
  {
    ...attack(常技, 'resonanceSkill', 2, 'resonanceSkill', [...repeat(1211006013, 3), 1211006023]),
    cooldown: 常技,
    cooldownSeconds: 20,
    gain: gain(虚质粒子, 25),
  },
  {
    ...attack(幻技, 'resonanceSkill', 2, 'resonanceSkill', [1211105001, ...repeat(1211105002, 5)]),
    cooldown: 幻技冷却,
    cooldownSeconds: 4,
    hitGains: estimated(共形能量, [5, 1, 1, 1, 1, 1]),
  },
  {
    ...attack(放逐一, 'resonanceSkill', 2, 'liberation', repeat(12111051010, 3)),
    cooldown: 幻技冷却,
    cooldownSeconds: 4,
  },
  {
    ...attack(放逐二, 'resonanceSkill', 2, 'liberation', [12111052110]),
    gain: gain(共形能量, 40),
  },
  {
    ...attack(常大, 'liberation', 3, 'liberation', [1211009001]),
    cooldown: 常大,
    cooldownSeconds: 25,
    cost: gain('resonance', 125),
  },
  {
    ...attack(幻大, 'liberation', 3, 'liberation', repeat(12111080120, 4)),
    cooldown: 幻大,
    cooldownSeconds: 25,
    cost: gain(共形能量, 100),
    selectionResource: 共形能量,
    enter: 蚀域,
    seconds: 30,
  },
  {
    ...attack(常变奏, 'intro', 6, 'intro', [1211003014]),
    swap: 'in',
    gain: gain(黯核, 1),
    extraGain: gain(虚质粒子, 25),
  },
  {
    ...attack(幻变奏, 'intro', 6, 'intro', repeat(1211100076, 3)),
    swap: 'in',
    gain: gain(黯核, 1),
    extraGain: gain(虚质粒子, 25),
  },
  { id: '切入', input: 'swapIn', swap: 'in', hits: [] },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: 延奏, input: 'swapOut', swap: 'out', handover: true, explicitVariant: true, hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
  ...[入战, 离战].map(id => ({
    id,
    input: 'basicAttack' as const,
    explicitVariant: true,
    preparation: true,
    hits: [] as const,
  })),
];

// Fish-head's swap notes identify these moves as able to finish after switching.
const delayedMoves = [常普[1], ...幻普, 常重, 幻重, 常技, 幻技, 放逐一, 放逐二];
const delayedVariants = baseActions.flatMap(base => {
  if (!base.damageType || !delayedMoves.includes(base.id)) return [];
  return Array.from({ length: base.hits.length }, (_, count) => {
    const id = `${base.id}·${count}击后脱手`;
    const prefix = `${id}·待命`;
    const truncate = <T>(entries: Readonly<Record<number, T>>) =>
      Object.fromEntries(Object.entries(entries).filter(([index]) => Number(index) < count));
    const suffixes =
      base.id === 放逐二 ? [1, 2, 3, 4, 5].map(cores => `·${cores}枚黯核`) : base.id === 常技 ? ['', '·强化'] : [''];
    const action: Action = {
      ...base,
      id,
      explicitVariant: true,
      hits: base.hits.slice(0, count),
      ...(base.hitGains && { hitGains: truncate(base.hitGains) }),
      ...(base.hitGainsWhile && {
        hitGainsWhile: { ...base.hitGainsWhile, gains: truncate(base.hitGainsWhile.gains) },
      }),
      ...(base.hitCosts && { hitCosts: truncate(base.hitCosts) }),
    };
    return { base: base.id, action, count, prefix, pending: suffixes.map(suffix => prefix + suffix) };
  });
});
const delayedByAction = new Map(delayedVariants.map(variant => [variant.action.id, variant]));
const actions = [...baseActions, ...delayedVariants.map(variant => variant.action)];
const baseId = (id: string) => delayedByAction.get(id)?.base ?? id;
function pendingMoves(id: string, s: State) {
  return delayedVariants
    .filter(variant => variant.base === id)
    .flatMap(variant => variant.pending)
    .filter(name => has(s, name));
}
function finishVariant(action: Action, s: State, count: number, prefix: string): Action {
  if (!action.damageType) return action;
  const suffix =
    baseId(action.id) === 放逐二
      ? `·${value(s, 黯核)}枚黯核`
      : baseId(action.id) === 常技 && s.sequence >= 3 && value(s, 黯核) === s.resources[黯核].max
        ? '·强化'
        : '';
  return { ...action, hits: action.hits.slice(0, count), enter: prefix + suffix };
}

const doubleApplication = [常变奏, 幻变奏, 常大, 幻大];
const singleApplication = [常普[2], 常普[3], 幻普[2], 幻普[3], 空普[2], 空普[3]];
const applying = [...doubleApplication, ...singleApplication];
const interval = (id: string) => `${id}·附加间隔`;
const targetGroups = [...applying.map(interval), 偏谐间隔, 聚爆重置, 六链集谐];
function application(s: State, stacks: number): Support {
  return s.resonanceMode === '聚爆'
    ? { negativeStatus: { name: FUSION_BURST, stacks } }
    : { tuneShift: '集谐·偏移', refreshStrain: true };
}

function entropyBuffs(s: State, name: string): Buff[] {
  const buffs: Buff[] = [];
  if (name === 幻灭熵变)
    buffs.push({ source: name, stat: 'attackPercent', value: 0.3, scope: 'self', untilState: name });
  if (s.passives.has(固有二)) {
    buffs.push(
      s.resonanceMode === '聚爆'
        ? { source: 固有二, stat: 'fusionBonus', value: 0.3, scope: 'team', untilState: name }
        : {
            source: 固有二,
            stat: 'tuneBoost',
            value: 10,
            scope: 'team',
            untilState: name,
            tuneBoostByEfficiency: { threshold: 1, step: 0.1, perStep: 8, cap: 40 },
          },
    );
  }
  if (s.sequence >= 6) {
    const source = '祝愿你于静默中，得到太阳';
    buffs.push(
      { source, stat: 'attackPercent', value: 0.6, scope: 'self', untilState: name },
      { source, stat: 'fusionBonus', value: 0.6, scope: 'self', untilState: name },
    );
  }
  return buffs;
}
function entropyEffect(s: State, name: string) {
  return {
    states: [flag(name, name === 布景熵变 ? 30 : 12)],
    removeStates: [name === 布景熵变 ? 幻灭熵变 : 布景熵变],
    buffs: entropyBuffs(s, name),
  };
}
function onCombatState(inCombat: boolean, s: State): ReturnType<NonNullable<CharacterModel['onCombatState']>> {
  if (inCombat === has(s, 入战标记)) return;
  if (!inCombat) return { removeStates: [入战标记] };
  const extra = s.sequence >= 1 ? entropyEffect(s, phantom(s) ? 幻灭熵变 : 布景熵变) : undefined;
  const gains =
    s.passives.has(固有一) && !s.cooldowns.has(固有一) && (!phantom(s) || s.sequence >= 3)
      ? [
          gain(黯核, Math.max(0, (s.sequence >= 3 ? s.resources[黯核].max : 2) - value(s, 黯核))),
          gain(虚质粒子, Math.max(0, (s.sequence >= 3 ? 100 : 20) - value(s, 虚质粒子))),
        ].filter(credit => credit.amount > 0)
      : [];
  return {
    ...extra,
    source: 固有一,
    states: [flag(入战标记), ...(extra?.states ?? [])],
    gains,
    ...(gains.length > 0 && { cooldowns: [{ group: 固有一, seconds: 12 }] }),
  };
}
function next(s: State, moves: string[], markers: string[]) {
  return moves[markers.findIndex(name => has(s, name)) + 1];
}
const initialStates = [幻灭之形, 空中, 闪反, 放逐待用, 入战标记, ...连段];
const periodicResources = [
  ...[12, 6].map(seconds => ({
    state: 黯核回复,
    interval: seconds,
    enabled: (s: State) => entropy(s) && (s.sequence >= 3 ? seconds === 6 : seconds === 12),
    gain: gain(黯核, 1),
  })),
  ...[1, 4].map(amount => ({
    state: 粒子回复,
    interval: 1,
    enabled: (s: State) => has(s, 布景熵变) && (s.sequence >= 3 ? amount === 4 : amount === 1),
    gain: gain(虚质粒子, amount),
  })),
];

function adjust(a: Action, s: State): Action {
  if (!a.damageType) return a;
  const id = baseId(a.id);
  if (id === 放逐二) {
    const pending = pendingMoves(放逐二, s)[0];
    const count = pending ? Number(pending.match(/·(\d)枚黯核$/)?.[1]) : value(s, 黯核);
    const damageId = 12111052100 + 10 * Math.max(1, count) + (s.sequence >= 2 ? 2 : 0);
    return { ...a, hits: [damageId], additionalCosts: [gain(黯核, count)] };
  }
  if (id === 放逐一 && s.sequence >= 2) return { ...a, hits: repeat(12111051012, 3) };
  if (id === 幻大) {
    return {
      ...a,
      hits: repeat(s.sequence >= 3 ? 12111080123 : 12111080120, 4),
      additionalCosts: [gain(虚质粒子, value(s, 虚质粒子))],
    };
  }
  if (
    s.sequence >= 3 &&
    (value(s, 黯核) === s.resources[黯核].max || pendingMoves(常技, s).some(name => name.endsWith('·强化')))
  ) {
    if (id === 常普[3]) return { ...a, damageType: 'liberation', hits: [1211004012], additionalCosts: [gain(黯核, 5)] };
    if (id === 常技 && (!pendingMoves(常技, s).length || pendingMoves(常技, s).some(name => name.endsWith('·强化'))))
      return {
        ...a,
        damageType: 'liberation',
        hits: [...repeat(1211006113, 3), 1211006123],
        additionalCosts: [gain(黯核, 5)],
      };
  }
  return a;
}

export const denia: CharacterModel = {
  id: 1211,
  version: '1',
  dataVersion: '3.8',
  resonanceModes: ['聚爆', '集谐'],
  fusionDefeatMode: '聚爆',
  modeledSequences: [0, 1, 2, 3, 4, 5, 6],
  resources: { resonance: 125, [黯核]: 3, [虚质粒子]: 100, [共形能量]: 100 },
  resourceMax: (name, sequence) => (name === 黯核 ? (sequence >= 3 ? 5 : 3) : undefined),
  actions,
  hitEnergy,
  passives: [固有一, 固有二],
  passiveCooldowns: [固有一],
  targetCooldownGroups: targetGroups,
  tuning: mode =>
    mode === '集谐'
      ? { baseBoost: 10, strain: 0.0012, strainOnBreak: { sequenceMin: 6, stacks: 1, group: 六链集谐, seconds: 3 } }
      : { baseBoost: 10 },
  onCombatState,
  derivedStates: [入战标记, 幻灭之形, 聚爆次数, 黯核回复, 粒子回复],
  isDerivedState: name => delayedVariants.some(variant => variant.pending.includes(name)),
  delayedAttack: delayedVariants.flatMap(variant =>
    variant.pending.map(pending => ({
      state: pending,
      tick: (s: State) =>
        has(s, pending)
          ? { action: variant.base, fromHit: variant.count, effect: { removeStates: [pending] } }
          : undefined,
    })),
  ),
  periodicResources,
  periodicDamage: [
    {
      state: 蚀域,
      count: s => (s.sequence >= 4 ? 10 : 8),
      interval: s => (s.sequence >= 4 ? 3 : 4),
      hit: () => ({ source: 蚀域, node: 7, damageType: 'liberation', damageId: 1211990011, hitEnergy: true }),
      afterTick(s) {
        const effect = application(s, 2);
        if (s.sequence < 6 || s.resonanceMode !== '聚爆' || has(s, 聚爆次数)) return effect;
        return {
          ...effect,
          fusionBurst: { consume: false, rateMultiplier: 3 },
          states: [flag(聚爆次数)],
        };
      },
    },
  ],
  airborne,
  validInitialState(s) {
    return (
      [...s.states].every(name => initialStates.includes(name)) &&
      Number.isInteger(value(s, 黯核)) &&
      (phantom(s) || (!value(s, 共形能量) && !has(s, 放逐待用))) &&
      (!has(s, 放逐待用) || value(s, 黯核) > 0) &&
      连段.filter(name => has(s, name)).length <= 1 &&
      (phantom(s) ? 常连.every(name => !has(s, name)) : [...幻连, ...空连].every(name => !has(s, name))) &&
      (airborne(s) ? [...常连, ...幻连].every(name => !has(s, name)) : 空连.every(name => !has(s, name)))
    );
  },
  resolve(s) {
    const pending = has(s, 放逐待用);
    const basic = pending
      ? 放逐二
      : has(s, 闪反)
        ? phantom(s)
          ? 幻反
          : 常反
        : phantom(s)
          ? airborne(s)
            ? next(s, 空普, 空连)
            : next(s, 幻普, 幻连)
          : airborne(s)
            ? 常空
            : next(s, 常普, 常连);
    return {
      basicAttack: basic,
      resonanceSkill: pending ? 放逐二 : phantom(s) ? (value(s, 黯核) ? 放逐一 : 幻技) : 常技,
      heavyAttack: phantom(s) ? (airborne(s) ? 幻空重 : 幻重) : 常重,
      liberation: phantom(s) ? 幻大 : 常大,
      jump: '起跳',
      land: '落地',
      dodge: '闪避',
      intro: phantom(s) ? 幻变奏 : 常变奏,
      swapIn: '切入',
      swapOut: '切出',
    };
  },
  check(id, s) {
    const variant = delayedByAction.get(id);
    if (variant) {
      const current = denia.resolve(s)[variant.action.input];
      if (!current) return { type: 'not_applicable' };
      if (current !== variant.base) return { type: 'replaced', by: current };
    }
    id = baseId(id);
    const pending = pendingMoves(id, s)[0];
    if (pending) return { type: 'pending_state', state: pending };
    if ((id === 入战 && has(s, 入战标记)) || (id === 离战 && !has(s, 入战标记))) return { type: 'not_applicable' };
    if (id === '起跳' && airborne(s)) return { type: 'airborne' };
    if (id === '落地' && !airborne(s)) return { type: 'grounded' };
    if ([常重, 常技, 常大].includes(id) && airborne(s)) return { type: 'airborne' };
  },
  adjustAction(a, s) {
    const adjusted = adjust(a, s);
    const variant = delayedByAction.get(a.id);
    return variant ? finishVariant(adjusted, s, variant.count, variant.prefix) : adjusted;
  },
  adjustHit(a, s, index) {
    const id = enhancedIds[a.hits[index]];
    if (!id || !phantom(s) || !value(s, 虚质粒子)) return;
    return { damageId: id, damageType: 'liberation', gainScale: { resource: 共形能量, multiplier: 2 } };
  },
  hitRateScale(a, s) {
    if (a.node === 1 && phantom(s) && s.resources[虚质粒子].confidence === 'estimated')
      return { multiplier: 1, confidence: 'estimated' };
  },
  modifiers(a, s) {
    const modifiers: HitModifier[] = [];
    if (s.sequence >= 1) modifiers.push({ source: '薄明梦中的寂静光辉', stat: 'critDamage', value: 0.3 });
    if (s.sequence >= 5 && a.node === 3 && !phantom(s))
      modifiers.push({ source: '若能以谎言缝补心脏', stat: 'damageBonus', value: 1 });
    return modifiers;
  },
  transfer: {
    source: 延奏,
    stat: 'amplification',
    value: 0.15,
    seconds: 16,
    untilSwap: true,
    resonanceMode: '集谐',
    onTuneShift: { shift: '集谐·偏移', value: 0.4 },
  },
  onPartyTuneEvent(event, s) {
    if (s.resonanceMode !== '集谐' || event.type !== 'shift' || event.shift !== '集谐·偏移') return;
    return {
      tuneProgress: { amount: s.sequence >= 2 ? 100 : 50, group: 偏谐间隔, seconds: 300 },
      ...(s.sequence >= 2 && {
        originBuffs: [{ source: '坠入此世一片潮水', stat: 'tuneBoost', value: 20, scope: 'self', seconds: 15 }],
      }),
    };
  },
  onPartyStatusApplied(event, s) {
    if (s.resonanceMode !== '聚爆' || s.sequence < 2 || event.status !== FUSION_BURST) return;
    return {
      originBuffs: [{ source: '坠入此世一片潮水', stat: 'fusionBonus', value: 0.5, scope: 'self', seconds: 15 }],
    };
  },
  onTargetEvent(event, s) {
    if (event.type === 'defeat' && has(s, 聚爆次数)) return { removeStates: [聚爆次数] };
    if (
      s.sequence >= 2 &&
      s.resonanceMode === '聚爆' &&
      event.type === 'statusDamage' &&
      event.damageType === 'fusionBurstDamage'
    ) {
      return {
        buffs: [
          {
            source: 简并虚质,
            stat: 'fusionResistance',
            value: -0.01,
            maxStacks: 10,
            scope: 'self',
            seconds: 15,
          },
        ],
      };
    }
  },
  onDodgeSuccess: s =>
    !phantom(s) && airborne(s) ? { removeStates: [...连段, 闪反] } : { states: [flag(闪反)], removeStates: 连段 },
  onCast(a, s) {
    if (a.id === 入战 || a.id === 离战) return onCombatState(a.id === 入战, s) ?? {};
    if (a.id === 常大 || a.id === 幻变奏) return entropyEffect(s, 幻灭熵变);
    if (a.id === 延奏 && s.resonanceMode === '聚爆') {
      return {
        targetModifiers: [{ source: 延奏, stat: 'fusionBurstAmplification', value: 0.6, seconds: 30 }],
      };
    }
    return {};
  },
  onHit(a, s) {
    const id = baseId(a.id);
    if (!applying.includes(id)) return {};
    const attach = !s.cooldowns.has(interval(id));
    const reset = id === 幻大 && s.sequence >= 6 && s.resonanceMode === '聚爆' && !s.cooldowns.has(聚爆重置);
    return {
      ...(attach && application(s, doubleApplication.includes(id) ? 2 : 1)),
      cooldowns: [
        ...(attach ? [{ group: interval(id), seconds: 2, hitTiming: true }] : []),
        ...(reset ? [{ group: 聚爆重置, seconds: 2, hitTiming: true }] : []),
      ],
      ...(reset && { removeStates: [聚爆次数] }),
    };
  },
  onFinish(a, s) {
    const id = baseId(a.id);
    if (id === 入战 || id === 离战 || id === '切入') return {};
    if (a.swap === 'out') return { removeStates: [空中, 闪反, ...空连] };
    const removeStates = [...连段, 闪反];
    const states: NonNullable<Support['states']> = [];
    for (const [moves, markers] of [
      [常普, 常连],
      [幻普, 幻连],
      [空普, 空连],
    ]) {
      const index = moves.indexOf(id);
      if (index >= 0 && index < markers.length) states.push(flag(markers[index], 3));
    }
    if (id === '起跳') states.push(flag(空中));
    if ([常空, 幻空重, '落地', 常变奏, 幻变奏, 常大, 幻大].includes(id)) removeStates.push(空中);
    if (id === 常反 || id === 常变奏) states.push(flag(常连[2], 3));
    if (id === 幻反) states.push(flag(airborne(s) ? 空连[2] : 幻连[2], 3));
    if (id === 放逐一) states.push(flag(放逐待用, 4));
    else if (id === 放逐二 || id === 幻大 || id === 常大) removeStates.push(放逐待用);
    if (id === 常大) states.push(flag(幻灭之形));
    if (id === 幻大) {
      const effect = entropyEffect(s, 布景熵变);
      return {
        ...effect,
        states: [...states, ...effect.states],
        removeStates: [...removeStates, 幻灭之形, ...effect.removeStates],
      };
    }
    return { states, removeStates };
  },
};
