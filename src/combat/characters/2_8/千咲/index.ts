import type { Action, CharacterModel, Gain, HitCost, Modifier, State } from '../../../engine/model.ts';
import type { Support } from '../../../engine/support.ts';
import { finalRatePerPoint, hitEnergy, liberationHealing, scissorHealing } from './data.ts';

const 残响 = '锯环残响';
const 本流 = '命弦·本流';
const 消耗 = '已消耗锯环残响';
const 电锯 = '电锯模式';
const 热力 = '电锯热力';
const 熄火 = '熄火状态';
const 禁回 = '命弦·本流回复暂停';
const 汇终 = '万缕·汇终';
const 绞痕 = '虚无绞痕';
const 线 = '虚湮之线';
const 视界 = '解弦视界';
const 终点 = '终点在此处';
const 命途 = '无解的命途';
const 间隔 = '虚无绞痕·附加间隔';
const 重置间隔 = '无解的命途·重置间隔';
const 延奏 = '解弦式第零定律';
const 变奏 = '鸣响·再临';
const 解放 = '即刻·归无';
const 技能 = '解弦之眼';
const 齿轨 = '齿轨轮回';
const 齿轨长 = '齿轨轮回·长按';
const 齿轨标记 = '齿轨轮回·标记窗口';
const 收弦 = '闪避反击·解弦之眼·收弦';
const 普一 = '普攻第一段';
const 普二 = '普攻第二段';
const 贯穿 = '纷裂贯穿';
const 空贯穿 = '纷裂贯穿·空中';
const 张开 = '断命之铗·张开';
const 追加 = '断命之铗·追加';
const 剪出 = '断命之铗·剪出';
const 剪刀待合 = '断命之铗待剪出';
const 已追加 = '断命之铗已追加';
const 撤弦 = '撤弦';
const 重击 = '重击';
const 碎响 = '重击·碎响切面';
const 下落 = '空中攻击';
const 垂落 = '垂落终焉';
const 掠行 = '命弦·掠行';
const 闪反 = '闪避反击';
const 锯一 = '锯环·疾攻第一段';
const 锯二 = '锯环·疾攻第二段';
const 锯三 = '锯环·疾攻第三段';
const 锯闪反 = '电锯模式·闪避反击';
const 终结 = '锯环·终结';
const 空中 = '空中';
const 重击待续 = '重击后空中派生';
const 重击腾空 = '重击腾空';
const 碎响已用 = '碎响切面已用';
const 碎响已重置 = '碎响切面已重置';
const 掠行待用 = '命弦·掠行待用';
const 闪反待用 = '闪避反击待用';
const 强制贯穿 = '解弦之眼·纷裂贯穿待用';
const 二段待用 = '普攻第二段待用';
const 贯穿待用 = '纷裂贯穿待用';
const 剪刀待用 = '断命之铗待用';
const 撤弦待用 = '撤弦待用';
const 锯二待用 = '锯环第二段待用';
const 锯三待用 = '锯环第三段待用';
const 终结待用 = '锯环终结待用';
const 终结起手 = '锯环·终结·起手';
const 终结待落 = '锯环终结待交接';
const 齿轨起手 = '齿轨轮回·起手';
const 齿轨待交接 = '齿轨轮回待交接';
const 锯三起手 = '锯环·疾攻第三段·长按起手';
const 锯三待交接 = '锯环第三段待交接';
const 贯穿尾击 = '纷裂贯穿待尾击';

const combo = [二段待用, 贯穿待用, 剪刀待用, 撤弦待用, 锯二待用, 锯三待用, 终结待用, 闪反待用, 掠行待用];
const aerial = [空中, 重击待续, 重击腾空, 碎响已用, 碎响已重置];
const sawCombo = [锯二待用, 锯三待用, 终结待用];
const wiki = 'https://wikiwiki.jp/w-w/千咲#ability_guide';
const gaugeEvidence = `${wiki} 技能考察目测整段；BV19aCZBZET6 02:26–03:20、04:06–04:18，逐击分配估测`;
const estimate = { method: 'gauge_reading', source: gaugeEvidence } as const;
const tickEstimate = { method: 'periodic_rate', source: wiki } as const;
const value = (s: State, resource: string) => s.resources[resource].value;
const saw = (s: State) => s.states.has(电锯);
const air = (s: State) => s.states.has(空中);
const repeat = (id: number, n: number) => Array<number>(n).fill(id);
const state = (name: string, seconds?: number) => ({ name, seconds });
const gain = (resource: string, amount: number): Gain => ({ resource, amount });
const resourceGain = (amount: number): Gain => ({ resource: 残响, amount, estimate });

type Attack = Extract<Action, { damageType: string }>;
function attack(
  id: string,
  input: Action['input'],
  node: number,
  damageType: Attack['damageType'],
  hits: number[],
  amounts?: number[],
): Attack {
  return {
    id,
    input,
    node,
    damageType,
    hits,
    ...(amounts && { hitGains: Object.fromEntries(amounts.map((amount, i) => [i, resourceGain(amount)])) }),
  };
}
function distribute(total: number, count: number) {
  const amount = Math.floor((total / count) * 10000) / 10000;
  return [...Array<number>(count - 1).fill(amount), total - amount * (count - 1)];
}
const thrust = attack(
  贯穿,
  'basicAttack',
  1,
  'basic',
  [1508007001, 1508007002, 1508007003, 1508007004, 1508007005],
  [2, 2, 2, 2, 12],
);
const normal: Attack[] = [
  attack(普一, 'basicAttack', 1, 'basic', [1508001001, 1508001002], [2, 2]),
  attack(普二, 'basicAttack', 1, 'basic', [1508000001, 1508000002, 1508000003], [1.35, 2.7, 9.45]),
  thrust,
  attack(
    空贯穿,
    'basicAttack',
    1,
    'basic',
    [1508007001, 1508007002, 1508007003, 1508007004, 1508007005],
    [2, 2, 2, 2, 12],
  ),
  attack(张开, 'basicAttack', 1, 'liberation', [1508006001], [3.5]),
  { ...attack(追加, 'basicAttack', 1, 'liberation', [1508006002]), continuation: true },
  {
    ...attack(剪出, 'basicAttack', 1, 'liberation', [1508006011, 1508006111], [1.75, 12.25]),
    continuation: true,
    explicitVariant: true,
  },
  attack(撤弦, 'basicAttack', 1, 'basic', [1508005001, 1508005001, 1508005011], [2.625, 2.625, 12.25]),
  { ...attack(重击, 'heavyAttack', 1, 'heavy', [1508002001, 1508002002], [5, 5]), staminaCost: 20 },
  { ...attack(碎响, 'heavyAttack', 1, 'heavy', [1508016000, 1508016001], [5, 5]), staminaCost: 10 },
  { ...attack(下落, 'basicAttack', 1, 'basic', [1508008003], [7.5]), staminaCost: 30 },
  {
    ...attack(垂落, 'basicAttack', 1, 'basic', [1508003001, 1508003002, 1508003013, 1508003003], [1.5, 3, 3, 7.5]),
    staminaCost: 10,
  },
  { ...attack(闪反, 'basicAttack', 1, 'basic', [1508011001, 1508011002, 1508011003], [2.3, 4.6, 16.1]), counter: true },
  { ...attack(收弦, 'dodge', 1, 'basic', [1508200011], [14]), counter: true, explicitVariant: true },
  {
    ...attack(技能, 'resonanceSkill', 2, 'resonanceSkill', [1508200001], [5]),
    cooldown: 'resonanceSkill',
    cooldownSeconds: 12,
    selectionResource: 残响,
  },
];
const thrustStart: Attack = {
  ...thrust,
  id: `${贯穿}·起手`,
  explicitVariant: true,
  hits: thrust.hits.slice(0, 4),
  hitGains: { 0: resourceGain(2), 1: resourceGain(2), 2: resourceGain(2), 3: resourceGain(2) },
};
const startup = [...repeat(1508300001, 2), ...repeat(1508300002, 3), ...repeat(1508300013, 3)];
const enterSaw: Attack = {
  ...attack(齿轨, 'resonanceSkill', 2, 'resonanceSkill', startup),
  selectionResource: 残响,
};
const longStartup: Attack = {
  ...enterSaw,
  id: 齿轨长,
  explicitVariant: true,
  hits: [...startup, ...repeat(1508300014, 8), ...repeat(1508300024, 8)],
};
const startupVariants: Attack[] = Array.from({ length: 15 }, (_, i) => ({
  ...longStartup,
  id: `${齿轨长}${i + 1}击后松手`,
  hits: longStartup.hits.slice(0, 8 + i + 1),
}));
const isStartup = (id: string) => id === 齿轨 || id.startsWith(齿轨长);
const saw1Hits = [15084011000, 15084010110, 15084010020, 15084011000, 15084010110, 15084010020];
const saw2Hits = [
  15084020000, 15084020210, 15084020110, 15084020010, 15084020000, 15084020210, 15084020110, 15084020010,
];
const saw3Hits = [...repeat(15084030010, 4), ...repeat(15084030210, 4)];
const foldHits = [15084020030, 15084020020, 15084020030];
const fallHits = [15084030030, 15084030040, 15084030030];
function sawAttack(id: string, hits: number[], amounts: number[], input: Action['input'] = 'basicAttack'): Attack {
  return {
    ...attack(id, input, 7, 'liberation', hits),
    selectionResource: 残响,
    hitCosts: Object.fromEntries(
      amounts.map((amount, index) => [
        index,
        { resource: 残响, amount, timing: 'after', requiresState: 电锯, estimate } satisfies HitCost,
      ]),
    ),
  };
}
const saw1 = sawAttack(锯一, saw1Hits, distribute(20, 6));
function sawStage(
  id: string,
  primary: number[],
  extended: number[],
  tail: number[],
  extraCost: number,
  input: Action['input'],
  counter = false,
): Attack[] {
  // Short form includes its release tail. Partial holds stop on an explicitly selected hit count.
  const stage = (name: string, hits: number[], costs: number[], explicitVariant = false): Attack => ({
    ...sawAttack(name, hits, costs, input),
    explicitVariant,
    counter,
  });
  const short = stage(id, [...primary, ...tail], [...distribute(20, 8), ...distribute(5, 3)]);
  const held = stage(
    `${id}·长按`,
    [...primary, ...extended],
    [...distribute(20, 8), ...distribute(30, extended.length)],
    true,
  );
  const partial = extended.slice(0, -1).map((_, i) => {
    const count = i + 1;
    return stage(
      `${id}·长按${8 + count}击后松手`,
      [...primary, ...extended.slice(0, count), ...tail],
      [...distribute(20, 8), ...distribute(extraCost * count, count), ...distribute(5, 3)],
      true,
    );
  });
  // A release before the regular eight-hit section completes.
  const early = primary
    .slice(0, -1)
    .map((_, i) =>
      stage(
        `${id}·前${i + 1}击松手`,
        [...primary.slice(0, i + 1), ...tail],
        [...distribute(2.5 * (i + 1), i + 1), ...distribute(5, 3)],
        true,
      ),
    );
  return [short, held, ...partial, ...early];
}
const stage2 = sawStage(
  锯二,
  saw2Hits,
  [...repeat(15084020000, 5), ...repeat(15084020210, 5)],
  foldHits,
  3,
  'basicAttack',
);
const stage3 = sawStage(
  锯三,
  saw3Hits,
  [...repeat(15084030010, 3), ...repeat(15084030210, 3)],
  fallHits,
  5,
  'basicAttack',
);
const counters = sawStage(
  锯闪反,
  saw2Hits,
  [...repeat(15084020000, 5), ...repeat(15084020210, 5)],
  foldHits,
  3,
  'basicAttack',
  true,
);
const finish: Attack = {
  ...attack(终结, 'basicAttack', 7, 'liberation', [15084040010, 15084040020]),
  selectionResource: 残响,
};
const actions: Action[] = [
  ...normal,
  thrustStart,
  enterSaw,
  longStartup,
  ...startupVariants,
  saw1,
  ...stage2,
  ...stage3,
  ...counters,
  finish,
  { id: 终结起手, input: 'basicAttack', hits: [], preparation: true, explicitVariant: true },
  {
    id: 齿轨起手,
    input: 'resonanceSkill',
    hits: [],
    preparation: true,
    explicitVariant: true,
    selectionResource: 残响,
  },
  { id: 锯三起手, input: 'basicAttack', hits: [], preparation: true, explicitVariant: true, selectionResource: 残响 },
  {
    ...attack(解放, 'liberation', 3, 'liberation', [1508500001]),
    cooldown: 'liberation',
    cooldownSeconds: 25,
    cost: gain('resonance', 125),
    gain: gain(残响, 40),
  },
  { ...attack(变奏, 'intro', 6, 'intro', [1508008001]), swap: 'in', gain: gain(残响, 20) },
  { ...normal[0], id: '普通切入', input: 'swapIn', swap: 'in' },
  { ...saw1, id: '电锯切入', input: 'swapIn', swap: 'in' },
  { id: '派生待用切入', hits: [], input: 'swapIn', swap: 'in' },
  { id: '切出', hits: [], input: 'swapOut', swap: 'out' },
  { id: 延奏, hits: [], input: 'swapOut', swap: 'out', handover: true, explicitVariant: true },
  { id: 掠行, hits: [], input: 'dodge', selectionResource: 本流 },
  { id: '闪避', hits: [], input: 'dodge' },
  { id: '起跳', hits: [], input: 'jump' },
  { id: '落地', hits: [], input: 'land' },
];

function next(name?: string, remove: string[] = []): Support {
  return { removeStates: [...combo, ...remove], ...(name && { states: [state(name)] }) };
}
function merge(a: Support, b: Support): Support {
  return {
    ...a,
    ...b,
    states: [...(a.states ?? []), ...(b.states ?? [])],
    removeStates: [...(a.removeStates ?? []), ...(b.removeStates ?? [])],
    gains: [...(a.gains ?? []), ...(b.gains ?? [])],
    costs: [...(a.costs ?? []), ...(b.costs ?? [])],
  };
}
function exitSaw(s: State, end: boolean): Support {
  return {
    removeStates: [电锯, 热力, ...sawCombo, 终结待落, 锯三待交接, ...(end ? [汇终] : [])],
    gains: [gain(本流, 100)],
    costs: [gain(消耗, value(s, 消耗)), ...(end ? [gain(残响, value(s, 残响))] : [])],
    ...(end || !value(s, 残响) ? {} : { states: [state(熄火)] }),
  };
}
function mark(s: State): Support {
  return {
    targetMark: {
      source: 绞痕,
      seconds: 30,
      ...(s.sequence >= 6 && { statusAmplification: 0.3 }),
      ...(s.sequence >= 1 && {
        oncePerTarget: { source: '穿行于荒芜长廊', node: 7, damageType: 'basic', amount: 61803, hpFloor: 0.618 },
      }),
    },
    ...(s.sequence >= 1 && {
      buffs: [{ source: '穿行于荒芜长廊', stat: 'attackPercent', value: 0.3, scope: 'self', seconds: 15 }],
    }),
  };
}
function finishScissor(): Support {
  return {
    ...next(撤弦待用, [剪刀待合, 已追加]),
    heals: [{ source: '断命之铗', target: 'team', node: 1, rates: scissorHealing }],
  };
}
function basic(s: State) {
  if (saw(s)) {
    if (!value(s, 残响)) return 终结;
    if (s.states.has(闪反待用)) return 锯闪反;
    if (s.states.has(终结待用)) return 终结;
    if (air(s)) return 下落;
    if (s.states.has(锯三待用)) return 锯三;
    if (s.states.has(锯二待用)) return 锯二;
    return 锯一;
  }
  if (s.states.has(剪刀待合)) return s.states.has(已追加) ? 剪出 : 追加;
  if (s.states.has(闪反待用)) return 闪反;
  if (s.states.has(强制贯穿)) return air(s) ? 空贯穿 : 贯穿;
  if (air(s)) return s.states.has(重击待续) ? 垂落 : 下落;
  if (s.states.has(贯穿待用)) return 贯穿;
  if (s.states.has(剪刀待用)) return 张开;
  if (s.states.has(撤弦待用)) return 撤弦;
  if (s.states.has(二段待用)) return 普二;
  return 普一;
}
function heavy(s: State) {
  if (saw(s)) {
    const id = basic(s);
    if (id === 终结) return id;
    if (id === 锯三 || id === 锯闪反) return `${id}·长按`;
    if (air(s)) return 下落;
    return `${锯二}·长按`;
  }
  if (air(s)) {
    if (s.states.has(强制贯穿)) return 空贯穿;
    if (s.states.has(重击腾空) && !s.states.has(碎响已用)) return 碎响;
    return s.states.has(重击待续) ? 垂落 : 下落;
  }
  return 重击;
}
function targetWindow(s: State): Support {
  const buffs: NonNullable<Support['buffs']> = [
    { source: 线, scope: 'self', untilState: 线, targetState: 绞痕, stat: 'defenseIgnore', value: 0.18 },
    ...(s.sequence >= 2
      ? [{ source: 线, scope: 'self', untilState: 线, stat: 'damageBonus', value: 0.5 } as const]
      : []),
  ];
  return {
    partyHitWindow: {
      source: '拖曳终焉之弦',
      seconds: 20,
      statusLimit: { source: '拖曳终焉之弦·上限', stacks: 3, seconds: 15 },
      onStatus: { states: [state(线, 15)], buffs },
    },
  };
}

export const chisa: CharacterModel = {
  id: 1508,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  actions,
  modeledSequences: [1, 2, 3, 4, 5, 6],
  resources: { resonance: 125, [残响]: 100, [本流]: 100, [消耗]: 100 },
  initialResources: () => ({ [本流]: 100 }),
  passives: [命途, 终点],
  passiveCooldowns: [间隔, 重置间隔],
  derivedStates: [
    电锯,
    重击腾空,
    强制贯穿,
    剪刀待合,
    已追加,
    终结待落,
    齿轨待交接,
    锯三待交接,
    贯穿尾击,
    碎响已用,
    碎响已重置,
  ],
  periodicResources: [
    {
      state: '命弦·本流回复',
      interval: 1,
      gain: { resource: 本流, amount: 10, estimate: tickEstimate },
      enabled: s => !saw(s) && !s.states.has(禁回) && value(s, 本流) < 100,
    },
    {
      state: '熄火·残响衰减',
      interval: 0.5,
      cost: { resource: 残响, amount: 20, estimate: tickEstimate },
      enabled: s => s.states.has(熄火) && value(s, 残响) > 0,
      afterTick: s => (value(s, 残响) === 0 ? { removeStates: [熄火] } : undefined),
    },
  ],
  validInitialState(s) {
    return (
      [...s.states].every(name =>
        [...combo, ...aerial, 电锯, 热力, 熄火, 禁回, 汇终, 强制贯穿, 齿轨标记, 视界].includes(name),
      ) &&
      saw(s) === s.states.has(热力) &&
      !(saw(s) && s.states.has(熄火)) &&
      (saw(s) || (value(s, 消耗) === 0 && !sawCombo.some(name => s.states.has(name)))) &&
      (!saw(s) || ![强制贯穿, 重击腾空, 剪刀待用, 撤弦待用].some(name => s.states.has(name))) &&
      (!s.states.has(熄火) || value(s, 残响) > 0) &&
      (!aerial.slice(1).some(name => s.states.has(name)) || air(s)) &&
      sawCombo.filter(name => s.states.has(name)).length <= 1
    );
  },
  airborne: air,
  resolve(s) {
    return {
      basicAttack: basic(s),
      heavyAttack: heavy(s),
      resonanceSkill: !saw(s) && !air(s) && value(s, 残响) === 100 ? 齿轨 : 技能,
      liberation: 解放,
      dodge: !saw(s) && s.states.has(掠行待用) && value(s, 本流) > 10 ? 掠行 : '闪避',
      jump: '起跳',
      land: '落地',
      swapIn:
        [强制贯穿, 剪刀待用, 剪刀待合, 撤弦待用, 贯穿尾击, 锯二待用].some(name => s.states.has(name)) ||
        (saw(s) && !value(s, 残响))
          ? '派生待用切入'
          : saw(s)
            ? '电锯切入'
            : '普通切入',
      swapOut: '切出',
      intro: 变奏,
    };
  },
  check(id, s) {
    if (isStartup(id) || id === 齿轨起手) {
      if (air(s)) return { type: 'airborne' };
      if (saw(s)) return { type: 'not_applicable' };
      if (value(s, 残响) < 100)
        return { type: 'insufficient_resource', resource: 残响, current: value(s, 残响), required: 100 };
    }
    if (id === 掠行) {
      if (saw(s) || !s.states.has(掠行待用)) return { type: 'not_applicable' };
      if (value(s, 本流) <= 10)
        return { type: 'insufficient_resource', resource: 本流, current: value(s, 本流), required: 11 };
    }
    if (id === 收弦 && (!s.states.has(闪反待用) || air(s))) return { type: 'not_applicable' };
    if (id === 剪出 && !s.states.has(剪刀待合)) return { type: 'not_applicable' };
    if (id === thrustStart.id && basic(s) !== 贯穿) return { type: 'not_applicable' };
    if (id === 终结起手 && (basic(s) !== 终结 || s.states.has(终结待落))) return { type: 'not_applicable' };
    if (id === 锯三起手 && basic(s) !== 锯三) return { type: 'not_applicable' };
    for (const [pending, actual] of [
      [终结待落, 终结],
      [齿轨待交接, 齿轨],
      [锯三待交接, `${锯三}·长按`],
    ]) {
      if (s.states.has(pending) && ![actual, '切出', 延奏].includes(id))
        return { type: 'pending_state', state: pending };
    }
    if (id === '起跳' && air(s)) return { type: 'airborne' };
    if (id === '落地' && !air(s)) return { type: 'grounded' };
    const variants = [...stage2, ...stage3, ...counters];
    if (variants.some(a => a.id === id)) {
      if (!saw(s) || air(s) || value(s, 残响) === 0) return { type: 'not_applicable' };
      const base = id.startsWith(锯闪反) ? 锯闪反 : id.startsWith(锯三) ? 锯三 : 锯二;
      if (basic(s) !== base && !(base === 锯二 && id !== 锯二 && basic(s) === 锯一)) return { type: 'not_applicable' };
    }
  },
  adjustAction(a, s) {
    if (a.id === 掠行) return { ...a, cost: gain(本流, Math.min(value(s, 本流), s.sequence >= 5 ? 25 : 50)) };
    if (!a.damageType) return a;
    if (a.id === 终结) {
      const spent = value(s, 消耗);
      return {
        ...a,
        hitRateBonus: {
          15084040010: finalRatePerPoint.map(rate => rate * spent * 0.2),
          15084040020: finalRatePerPoint.map(rate => rate * spent * 0.8),
        },
      };
    }
    if (a.hitCosts) {
      let remaining = value(s, 残响);
      const hits = a.hits.filter((_, i) => {
        if (remaining <= 1e-8) return false;
        remaining -= a.hitCosts?.[i]?.amount ?? 0;
        return true;
      });
      return {
        ...a,
        hits,
        hitCosts: Object.fromEntries(Object.entries(a.hitCosts).filter(([i]) => Number(i) < hits.length)),
      };
    }
    return a;
  },
  modifiers(a, s) {
    const mods: Modifier[] = [];
    if (s.debuffs.has(绞痕) && !s.states.has(线)) mods.push({ source: 线, stat: 'defenseIgnore', value: 0.18 });
    if (s.sequence >= 2) {
      mods.push({ source: '织作牵绊的弦网', stat: 'havocResistance', value: -0.1 });
      if (!s.states.has(线)) mods.push({ source: '织作牵绊的弦网', stat: 'damageBonus', value: 0.5 });
    }
    if (s.sequence >= 5 && a.node === 3)
      mods.push({ source: '万盏灯火将照亮归途所向', stat: 'liberationBonus', value: 1 });
    if (s.sequence >= 6 && s.debuffs.has(绞痕))
      mods.push({ source: '由此重铸希望，与天光', stat: 'independentMultiplier', value: 1.4 });
    return mods;
  },
  hitRateScale(a, s) {
    if (a.node !== 7) return;
    const multiplier = 1 + (s.states.has(汇终) ? 1.2 : 0) + (s.sequence >= 3 ? 1.2 : 0);
    return {
      multiplier,
      confidence: a.id === 终结 && s.resources[消耗].confidence === 'estimated' ? 'estimated' : 'confirmed',
    };
  },
  onTargetEvent(event, s) {
    const own = event.origin === 1508;
    const hasLine = own || event.originStates.has(线);
    const marked = s.debuffs.has(绞痕);
    if (event.type === 'lockTarget') return own && s.active ? mark(s) : undefined;
    if (event.type === 'defeat' && marked) {
      return {
        ...(s.passives.has(命途) &&
          !s.cooldowns.has(重置间隔) && {
            cooldownResets: ['resonanceSkill'],
            cooldowns: [{ group: 重置间隔, seconds: 3, hitTiming: true }],
          }),
        ...(s.passives.has(终点) && hasLine && { states: [state(视界, 3)] }),
      };
    }
    const hit = event.type === 'hit';
    const applies =
      (hit &&
        own &&
        ([技能, 收弦].includes(event.action?.id ?? '') ||
          isStartup(event.action?.id ?? '') ||
          s.states.has(齿轨标记))) ||
      ((hit || event.type === 'statusDamage') && hasLine && s.states.has(视界));
    const result: Support = applies ? mark(s) : {};
    if (hit && !event.coordinated && marked && !s.cooldowns.has(间隔)) {
      result.negativeStatus = { name: '虚湮效应', stacks: 1 };
      result.cooldowns = [{ group: 间隔, seconds: s.sequence >= 4 ? 1 : 2, hitTiming: true }];
    }
    return applies || result.negativeStatus ? result : undefined;
  },
  onDefeat() {
    return { gains: [gain(本流, 100)] };
  },
  onDodgeSuccess(s) {
    return { states: [state(闪反待用)], removeStates: saw(s) ? [] : combo.filter(name => name !== 闪反待用) };
  },
  onHitReaction(reaction, s) {
    if (saw(s)) return;
    const retry = air(s) && s.previous === 碎响 && s.states.has(碎响已用) && !s.states.has(碎响已重置);
    if (reaction === 'interrupted')
      return retry ? { removeStates: [碎响已用], states: [state(碎响已重置)] } : undefined;
    return {
      removeStates: [...combo, ...(retry ? [碎响已用] : [])],
      states: [state(空中), state(掠行待用), ...(retry ? [state(碎响已重置)] : [])],
    };
  },
  onCast(a, s) {
    const id = a.id;
    if (id === 延奏) return targetWindow(s);
    const effect: Support = {};
    if (id === 解放 || id === 变奏) {
      effect.removeStates = [熄火];
      if (s.passives.has(终点))
        effect.buffs = [
          { source: 终点, scope: 'self', stat: 'havocBonus', value: 0.2, seconds: 12 },
          { source: 终点, scope: 'self', stat: 'healingBonus', value: 0.2, seconds: 12 },
        ];
      if (id === 解放) effect.states = [state(汇终, 15)];
      if (saw(s)) effect.states = [...(effect.states ?? []), state(热力)];
    }
    if (isStartup(id)) {
      return merge(mark(s), {
        states: [state(电锯), state(热力), state(齿轨标记)],
        removeStates: [强制贯穿, 熄火, 齿轨待交接, ...combo, ...aerial],
        costs: [gain(消耗, value(s, 消耗))],
      });
    }
    return effect;
  },
  onDamage(_type, s) {
    if (saw(s)) return { states: [state(热力)] };
    if (s.states.has(熄火)) return { removeStates: [熄火] };
    return {};
  },
  onHit(a, _s, _index, paid) {
    if (a.damageType && a.hitCosts && paid) return { gains: [{ resource: 消耗, amount: paid, estimate }] };
    return {};
  },
  actionOnExit(s) {
    if (s.states.has(终结待落)) return 终结;
    if (s.states.has(齿轨待交接)) return 齿轨;
    if (s.states.has(锯三待交接)) return `${锯三}·长按`;
  },
  delayedAttack: [
    {
      state: 剪刀待合,
      tick: s => (s.states.has(剪刀待合) ? { action: 剪出, fromHit: 0, effect: finishScissor() } : undefined),
    },
    {
      state: 贯穿尾击,
      tick: s =>
        s.states.has(贯穿尾击)
          ? { action: 贯穿, fromHit: 4, effect: { removeStates: [贯穿尾击], states: [state(剪刀待用)] } }
          : undefined,
    },
  ],
  onExpiryEffect(name, s) {
    if (name === 热力 && saw(s)) return exitSaw(s, false);
  },
  onFinish(a, s) {
    const id = a.id;
    if (id === 终结起手) return { states: [state(终结待落)] };
    if (id === 齿轨起手) return { states: [state(齿轨待交接)] };
    if (id === 锯三起手) return { states: [state(锯三待交接)] };
    if (id === 终结) return merge(exitSaw(s, true), { shields: [{ source: 终结, seconds: 30, target: 'team' }] });
    if (isStartup(id)) return next(id === 齿轨 ? 锯二待用 : undefined);
    if (id === 技能 || id === 收弦) {
      if (saw(s)) return air(s) ? {} : next(id === 技能 ? 锯二待用 : 锯三待用);
      const reset = air(s) && s.states.has(碎响已用) && !s.states.has(碎响已重置);
      return {
        ...next(undefined, reset ? [碎响已用] : []),
        states: [state(强制贯穿), ...(air(s) ? [state(掠行待用)] : []), ...(reset ? [state(碎响已重置)] : [])],
      };
    }
    if (id === 变奏 || id === 解放)
      return merge(
        id === 解放 && saw(s) ? { removeStates: aerial } : next(saw(s) ? 锯二待用 : 二段待用, aerial),
        id === 解放 ? { heals: [{ source: 解放, target: 'team', node: 3, rates: liberationHealing }] } : {},
      );
    if (id === 普一 || id === '普通切入') return next(二段待用);
    if (id === 普二 || id === 闪反 || (id === 下落 && !saw(s)))
      return next(id === 下落 ? 二段待用 : 贯穿待用, id === 下落 ? aerial : []);
    if (id === 贯穿) return next(剪刀待用, [强制贯穿]);
    if (id === thrustStart.id) return { ...next(undefined, [强制贯穿]), states: [state(贯穿尾击)] };
    if (id === 空贯穿) return { ...next(undefined, [强制贯穿]), states: [state(重击待续), state(掠行待用)] };
    if (id === 张开) return { ...next(), states: [state(剪刀待合)] };
    if (id === 追加) return { states: [state(已追加)] };
    if (id === 剪出) return finishScissor();
    if (id === 撤弦) return { ...next(), states: [state(掠行待用)] };
    if (id === 重击) return { ...next(), states: [state(空中), state(重击腾空), state(重击待续), state(掠行待用)] };
    if (id === 碎响) return { states: [state(碎响已用), state(掠行待用)] };
    if (id === 垂落) return next(剪刀待用, aerial);
    if (id === 掠行)
      return {
        ...next(),
        states: [
          state(空中),
          ...(s.states.has(重击腾空) || s.states.has(重击待续) ? [state(重击待续)] : []),
          state(掠行待用),
          state(禁回, 2),
          ...(s.states.has(碎响已用) && !s.states.has(碎响已重置) ? [state(碎响已重置)] : []),
        ],
        ...(s.states.has(碎响已用) && !s.states.has(碎响已重置) && { removeStates: [...combo, 碎响已用] }),
      };
    if (id === '起跳') return { ...next(), states: [state(空中)] };
    if (id === '落地' || id === 下落) return next(undefined, aerial);
    if (id === '闪避') return saw(s) ? {} : next();
    if (a.swap === 'out')
      return { removeStates: [...aerial, ...combo.filter(name => ![剪刀待用, 撤弦待用].includes(name))] };
    if (id === 锯一 || id === '电锯切入') return next(锯二待用);
    if (id.startsWith(锯二) || id.startsWith(锯闪反)) return next(锯三待用);
    if (id.startsWith(锯三)) return next(终结待用, [锯三待交接]);
    return {};
  },
};
