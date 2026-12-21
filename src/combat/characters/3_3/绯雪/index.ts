import type { Action, CharacterModel, Gain, Modifier, State } from '../../../engine/model.ts';
import { GLACIO_CHAFE } from '../../../engine/model.ts';
import type { Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 心念 = '心念';
const 寒意 = '寒意';
const 武霜 = '武霜·居合';
const 淬寒 = '淬寒·枯霜';
const 锻雪 = '锻雪·归刃';
const 雪锈 = '雪锈';
const 霜罚次数 = '霜罚剩余次数';
const 二链次数 = '霜罚额外寒意次数';
const 预求身 = '预求身';
const 空中 = '绯雪空中';
const 居合架势 = '居合架势';
const 反击 = '绯雪闪避反击待用';
const 强化常三 = '常世身第三段强化';
const 见心待用 = '预求我身·见心待用';
const 武霜附加 = '武霜居合附加待用';
const 沉息 = '沉息';
const 非战斗 = '绯雪非战斗';
const 离战等待 = '绯雪非战斗满4秒';
const 雪锈等待 = '雪锈编队满2秒';
const 雪锈来源 = '雪锈来源·';
const 一链附加 = ['不见春·第一段待用', '不见春·第二段待用'];
const 常普 = [1, 2, 3].map(n => `普攻·常世身第${n}段`);
const 预普 = [1, 2, 3, 4, 5].map(n => `普攻·预求身第${n}段`);
const 空普 = [1, 2, 3].map(n => `空中攻击·预求身第${n}段`);
const 常连 = 常普.slice(1).map(name => `${name}待用`);
const 预连 = 预普.slice(1).map(name => `${name}待用`);
const 空连 = 空普.slice(1).map(name => `${name}待用`);
const 连段 = [...常连, ...预连, ...空连];
const 常技 = '共鸣技能·常世身';
const 白玉 = '霜罚·白玉切';
const 落华 = '霜罚·落华';
const 霜罚冷却 = '霜罚·白玉切/霜罚·落华';
const 寒簇 = '重击·寒簇·常世身';
const 枯霜 = '重击·枯霜·预求身';
const 重击 = '重击·预求身';
const 见切 = '重击·预求身·见切成功';
const 蓄势 = '重击·预求身·沉息';
const 释放 = '重击·预求身·松手';
const 释放见切 = '重击·预求身·见切松手';
const 常落 = '空中攻击·常世身';
const 空重 = '空中下落攻击·预求身';
const 常反 = '闪避反击·常世身';
const 预反 = '闪避反击·预求身';
const 居合 = '普攻·居合';
const 长按技 = '居合架势·长按共鸣技能';
const 见心 = '预求我身·见心';
const 归刃 = '预求我身·归刃';
const 蓄力归刃 = [1, 2, 3].map(n => `${归刃}·蓄力${n}点`);
const 变奏 = '霜锋';
const 延奏 = '挽雪照身';
const 细雪 = '细雪';
const 无常世 = '无常世';
const 入战 = '进入战斗';
const 离战 = '脱离战斗';
const 切入 = '切入';
const 预切入 = '切入·预求身';
const 空切入 = '切入·空中';
const 预空切入 = '切入·预求身空中';
const 续段切入 = '切入·续段';
const 蓄弓切入 = '切入·蓄弓';
const 切出 = '切出';
const 四链 = '有如苇草浮沉';
const 六链 = '纵使前路永夜无终';

const gain = (resource: string, amount: number) => ({ resource, amount });
const state = (name: string, seconds?: number) => ({ name, seconds });
const has = (s: State, name: string) => s.states.has(name);
const value = (s: State, name: string) => s.resources[name].value;
const clear = (s: State, name: string) => gain(name, value(s, name));
const repeat = (id: number, count: number) => Array<number>(count).fill(id);
const 形态 = (s: State) => has(s, 预求身);
const air = (s: State) => has(s, 空中);
const chafe = (stacks: number) => ({ negativeStatus: { name: GLACIO_CHAFE, stacks } }) as const;
const source = 'https://wikiwiki.jp/w-w/緋雪#forte_circuit';
function splitCold(amounts: number[]): Record<number, Gain> {
  return Object.fromEntries(
    amounts.map((amount, i) => [
      i,
      {
        resource: 寒意,
        amount,
        ...(amounts.length > 1 && { estimate: { source, method: 'split_combo_total' as const } }),
      },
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
const common = [[1108001001, 1108001002], [1108002001], [...repeat(1108003001, 5), 1108003002]].map((hits, i) =>
  attack(常普[i], 'basicAttack', 1, 'basic', hits),
);
const enhanced = [
  [11081010010],
  [11081020010, 11081020020],
  [...repeat(11081030010, 4), 11081030020],
  [11081040010, 11081040020, 11081040030, 11081040040, 11081040050],
  [11081050010, 11081050020],
].map((hits, i) => ({
  ...attack(预普[i], 'basicAttack', 1, 'liberation', hits),
  hitGains: splitCold([[10], [7, 8], [5, 5, 5, 5, 12], [6, 6, 6, 6, 6], [24]][i]),
}));
const airAttacks = [
  [11081410010, 11081410020, 11081410030],
  [11081420010, 11081420020, 11081420030, 11081420040],
  [11081080030],
].map((hits, i) => ({
  ...attack(空普[i], 'basicAttack', 1, 'liberation', hits),
  staminaCost: i === 2 ? 30 : 5,
  hitGains: splitCold([[5, 5, 9], [5, 5, 5, 5], [22]][i]),
}));
const heavy = {
  ...attack(重击, 'heavyAttack', 1, 'liberation', [11081060010]),
  hitGains: splitCold([21]),
  staminaCost: 20,
};
const returning = {
  ...attack(归刃, 'liberation', 3, 'liberation', [1108131001, 1108131002]),
  cost: gain('resonance', 125),
  cooldown: 归刃,
  cooldownSeconds: 25,
};
// Guaranteed attacks may finish after a swap. The axis specifies how many hits
// have landed when the character leaves, then explicitly resolves the tail.
const 脱手招式: Extract<Action, { node: number }>[] = [common[2], enhanced[2], enhanced[4]];
const 脱手变体 = 脱手招式.flatMap(base =>
  Array.from({ length: base.hits.length - 1 }, (_, index) => {
    const count = index + 1;
    const id = `${base.id}·${count}击后脱手`;
    const pending = `${id}·待命`;
    const action = {
      ...base,
      id,
      hits: base.hits.slice(0, count),
      explicitVariant: true,
      ...(base.hitGains && {
        hitGains: Object.fromEntries(Object.entries(base.hitGains).filter(([i]) => Number(i) < count)),
      }),
    };
    return { action, base: base.id, pending, count };
  }),
);
const 脱手映射 = new Map(脱手变体.map(variant => [variant.action.id, variant]));
const actions: Action[] = [
  ...脱手变体.map(variant => variant.action),
  ...common,
  ...enhanced,
  ...airAttacks,
  {
    ...attack(寒簇, 'heavyAttack', 1, 'liberation', [11080050030, 11080050030, 11080050070]),
    staminaCost: 20,
    hitCosts: { 2: { ...gain(心念, 300), timing: 'before' as const } },
    selectionResource: 心念,
  },
  { ...attack(常落, 'basicAttack', 1, 'basic', [1108006001]), staminaCost: 30 },
  { ...attack(常反, 'basicAttack', 1, 'basic', [1108007001]), counter: true },
  heavy,
  { ...heavy, id: 见切, explicitVariant: true },
  { id: 蓄势, input: 'heavyAttack', hits: [], preparation: true, explicitVariant: true, staminaCost: 20 },
  { ...heavy, id: 释放, explicitVariant: true, staminaCost: 0 },
  { ...heavy, id: 释放见切, explicitVariant: true, staminaCost: 0 },
  {
    ...attack(枯霜, 'heavyAttack', 1, 'liberation', [...repeat(11081070010, 8), 11081070020]),
    cost: gain(淬寒, 3),
    staminaCost: 20,
    freezeTimers: true as const,
    selectionResource: 淬寒,
  },
  { ...airAttacks[2], id: 空重, input: 'heavyAttack', castInput: 'basicAttack' },
  {
    ...attack(预反, 'basicAttack', 1, 'liberation', [11081090010, 11081090020]),
    counter: true,
    hitGains: splitCold([16, 16]),
  },
  {
    ...attack(常技, 'resonanceSkill', 2, 'resonanceSkill', [...repeat(11080110010, 4), 11080110030]),
    cooldown: 常技,
    cooldownSeconds: 20,
  },
  { ...attack(白玉, 'resonanceSkill', 2, 'resonanceSkill', repeat(11081110010, 4)), cost: gain(霜罚次数, 1) },
  {
    ...attack(落华, 'resonanceSkill', 2, 'resonanceSkill', [...repeat(11081120010, 4), 11081120030]),
    cost: gain(霜罚次数, 1),
  },
  {
    ...attack(居合, 'basicAttack', 7, 'liberation', [11081220010, ...repeat(11081220020, 4)]),
    cost: gain(寒意, 100),
    selectionResource: 寒意,
  },
  { id: 居合架势, input: 'dodge', hits: [], staminaCost: 20, selectionResource: 寒意 },
  {
    id: 长按技,
    input: 'resonanceSkill',
    hits: [],
    staminaCost: 20,
    explicitVariant: true,
    circuitCast: true,
    selectionResource: 寒意,
  },
  { ...attack(见心, 'liberation', 3, 'liberation', [1108031001]), cooldown: 见心, cooldownSeconds: 25 },
  returning,
  ...蓄力归刃.map((id, i) => ({
    ...returning,
    id,
    explicitVariant: true,
    freezeTimers: true as const,
    additionalCosts: [gain(锻雪, i + 1)],
    hits: [1108131001 + (i + 1) * 100, 1108131002 + (i + 1) * 100],
  })),
  { ...attack(变奏, 'intro', 6, 'liberation', [1108201001]), swap: 'in' },
  { ...common[1], id: 切入, input: 'swapIn', swap: 'in', explicitVariant: true },
  { ...enhanced[1], id: 预切入, input: 'swapIn', swap: 'in', explicitVariant: true },
  { ...airAttacks[0], id: 预空切入, input: 'swapIn', swap: 'in', explicitVariant: true, staminaCost: 0 },
  { id: 续段切入, input: 'swapIn', swap: 'in', hits: [] },
  { ...attack(空切入, 'swapIn', 1, 'basic', [1108006001]), explicitVariant: true, swap: 'in' },
  { id: 蓄弓切入, input: 'swapIn', swap: 'in', explicitVariant: true, hits: [] },
  { id: 切出, input: 'swapOut', swap: 'out', hits: [] },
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
function next(s: State, moves: string[], markers: string[]) {
  const index = markers.findIndex(name => has(s, name));
  return moves[index + 1];
}
function canStance(s: State) {
  return (
    形态(s) &&
    value(s, 寒意) >= 100 &&
    [
      ...预普,
      ...空普,
      空重,
      ...[重击, 见切, 释放, 释放见切, 白玉, 落华, 居合, 预反, 变奏, 切入, 预切入, 空切入, 预空切入],
    ].includes(脱手映射.get(s.previous ?? '')?.base ?? s.previous ?? '')
  );
}
function basic(s: State) {
  if (形态(s) && has(s, 居合架势) && value(s, 寒意) >= 100) return 居合;
  if (has(s, 反击)) return 形态(s) ? 预反 : 常反;
  if (air(s)) return 形态(s) ? next(s, 空普, 空连) : 常落;
  return 形态(s) ? next(s, 预普, 预连) : next(s, 常普, 常连);
}
function combo(markers: string[], index: number): Support {
  return {
    removeStates: [...连段, 反击, 居合架势],
    states: markers[index] ? [state(markers[index])] : [],
  };
}
const allowed = [
  预求身,
  空中,
  反击,
  居合架势,
  强化常三,
  见心待用,
  沉息,
  非战斗,
  离战等待,
  雪锈等待,
  ...连段,
  ...一链附加,
];
function onCombatState(inCombat: boolean, s: State) {
  if (inCombat !== has(s, 非战斗)) return;
  return inCombat ? { removeStates: [非战斗, 离战等待] } : { states: [state(非战斗), state(离战等待, 4)] };
}
export const hiyuki: CharacterModel = {
  onCombatState,
  id: 1108,
  version: '1',
  dataVersion: '3.8',
  actions,
  hitEnergy,
  modeledSequences: [0, 1, 2, 3, 4, 5, 6],
  resources: {
    resonance: 125,
    [心念]: 300,
    [寒意]: 300,
    [武霜]: 3,
    [淬寒]: 3,
    [锻雪]: 3,
    [雪锈]: 3,
    [霜罚次数]: 2,
    [二链次数]: 2,
  },
  passives: [细雪, 无常世],
  passiveCooldowns: [],
  tuning: { baseBoost: 0 },
  recharges: { [霜罚次数]: { group: 霜罚冷却, seconds: 12 } },
  initialResources(s) {
    return {
      ...(s.passives.has(无常世) && !s.states.has(离战等待) && { [锻雪]: s.sequence >= 2 ? 3 : 1 }),
      ...(s.sequence >= 2 && !s.states.has(离战等待) && { [二链次数]: 2 }),
      ...(s.sequence >= 3 && s.passives.has(细雪) && !s.states.has(雪锈等待) && { [雪锈]: 1 }),
    };
  },
  isDerivedState: name => name.startsWith(雪锈来源) || 脱手变体.some(variant => variant.pending === name),
  delayedAttack: 脱手变体.map(({ base, pending, count }) => ({
    state: pending,
    tick: s => (has(s, pending) ? { action: base, fromHit: count, effect: { removeStates: [pending] } } : undefined),
  })),
  derivedStates: [预求身, 见心待用, 强化常三, 武霜附加, 沉息, 非战斗, ...一链附加],
  airborne: air,
  validInitialState(s) {
    return (
      [...s.states].every(name => allowed.includes(name)) &&
      [心念, 寒意, 武霜, 淬寒, 锻雪, 雪锈, 霜罚次数, 二链次数].every(name => Number.isInteger(value(s, name))) &&
      (形态(s)
        ? value(s, 心念) === 0 && !has(s, 见心待用) && !has(s, 强化常三) && !常连.some(name => has(s, name))
        : value(s, 寒意) === 0 &&
          !has(s, 居合架势) &&
          !has(s, 沉息) &&
          !预连.some(name => has(s, name)) &&
          !空连.some(name => has(s, name))) &&
      (!has(s, 居合架势) || (value(s, 寒意) >= 100 && s.active)) &&
      (!has(s, 沉息) || (s.active && !air(s) && value(s, 淬寒) < 3)) &&
      (!has(s, 强化常三) || s.active) &&
      (!has(s, 离战等待) || has(s, 非战斗)) &&
      (!has(s, 雪锈等待) || (s.sequence >= 3 && s.passives.has(细雪) && value(s, 雪锈) === 0)) &&
      (!value(s, 二链次数) || s.sequence >= 2) &&
      value(s, 雪锈) === Number(s.sequence >= 3 && s.passives.has(细雪) && !has(s, 雪锈等待)) &&
      连段.filter(name => has(s, name) && !空连.includes(name)).length <= 1 &&
      空连.filter(name => has(s, name)).length <= 1
    );
  },
  resolve(s) {
    return {
      basicAttack: basic(s),
      heavyAttack: 形态(s)
        ? has(s, 沉息)
          ? 释放
          : value(s, 淬寒) === 3
            ? 枯霜
            : air(s)
              ? 空重
              : 重击
        : value(s, 心念) >= 300
          ? 寒簇
          : basic(s),
      resonanceSkill: 形态(s) ? (air(s) ? 落华 : 白玉) : 常技,
      liberation: 形态(s) ? 归刃 : 见心,
      dodge: canStance(s) ? 居合架势 : '闪避',
      jump: '起跳',
      land: '落地',
      intro: 变奏,
      swapIn: [常连[1], 预连[2], 预连[3], ...空连].some(name => has(s, name)) ? 续段切入 : 形态(s) ? 预切入 : 切入,
      swapOut: 切出,
    };
  },
  check(id, s) {
    if (has(s, 沉息) && ![释放, 释放见切, 切出, 延奏, '闪避', '起跳'].includes(id))
      return { type: 'pending_state', state: 沉息 };
    const variant = 脱手映射.get(id);
    if (variant) {
      const expected = basic(s);
      if (variant.base !== expected) return { type: 'replaced', by: expected };
      const pending = 脱手变体.find(other => other.base === variant.base && has(s, other.pending));
      if (pending) return { type: 'pending_state', state: pending.pending };
    }
    if (id === 寒簇 && value(s, 心念) < 300)
      return { type: 'insufficient_resource', resource: 心念, current: value(s, 心念), required: 300 };
    if (id === 见心 && !has(s, 见心待用)) return { type: 'pending_state', state: 见心待用 };
    if (id === 枯霜 && value(s, 淬寒) < 3)
      return { type: 'insufficient_resource', resource: 淬寒, current: value(s, 淬寒), required: 3 };
    if ([居合架势, 长按技, 居合].includes(id) && value(s, 寒意) < 100)
      return { type: 'insufficient_resource', resource: 寒意, current: value(s, 寒意), required: 100 };
    if (id === 长按技 && (!形态(s) || ![白玉, 落华].includes(s.previous ?? ''))) return { type: 'not_applicable' };
    if (蓄力归刃.includes(id) && !形态(s)) return { type: 'not_applicable' };
    if ([蓄势, 见切].includes(id) && (air(s) || !形态(s) || value(s, 淬寒) === 3 || has(s, 沉息)))
      return { type: 'not_applicable' };
    if ([释放, 释放见切].includes(id) && !has(s, 沉息)) return { type: 'pending_state', state: 沉息 };
    if (([切入, 空切入].includes(id) && 形态(s)) || ([预切入, 预空切入].includes(id) && !形态(s)))
      return { type: 'not_applicable' };
    if (id === 蓄弓切入 && (形态(s) || value(s, 心念) < 300)) return { type: 'not_applicable' };
    if (id === '起跳' && air(s)) return { type: 'airborne' };
    if (id === '落地' && !air(s)) return { type: 'grounded' };
    if (air(s) && [常技, 寒簇, 见心].includes(id)) return { type: 'airborne' };
    if ((id === 离战 && has(s, 非战斗)) || (id === 入战 && !has(s, 非战斗))) return { type: 'not_applicable' };
  },
  adjustAction(a, s) {
    if (!a.damageType) return a;
    let action = a;
    const id = 脱手映射.get(a.id)?.base ?? a.id;
    if (脱手招式.some(move => move.id === id) && !形态(s)) action = { ...action, hitGains: undefined };
    if (id === 居合) {
      action = {
        ...action,
        ...(value(s, 武霜) > 0 && { additionalCosts: [gain(武霜, 1)] }),
        hits: air(s) ? [11081220030, ...repeat(11081220040, 4)] : action.hits,
      };
    }
    if (a.id === 归刃 && value(s, 锻雪) === 3)
      action = { ...action, additionalCosts: [gain(锻雪, 3)], hits: [1108131301, 1108131302] };
    if (s.sequence >= 1 && [...预普, ...空普, 重击, 见切, 释放, 释放见切, 空重, 预反, 预切入, 预空切入].includes(id))
      return { ...action, hits: action.hits.map(id => id + 1) };
    if (s.sequence >= 2 && a.id === 居合) return { ...action, hits: action.hits.map(id => id + 1) };
    if (s.sequence >= 3 && [寒簇, 枯霜].includes(a.id)) return { ...action, hits: action.hits.map(id => id + 1) };
    if (s.sequence >= 5 && [常技, 白玉, 落华].includes(a.id)) return { ...action, hits: action.hits.map(id => id + 1) };
    return action;
  },
  glacioBite(origin, s) {
    const stacks = value(s, 雪锈);
    return {
      ...(s.active && stacks >= 1 && { amplification: stacks === 3 ? 0.6 : 0.3 }),
      ...(s.active &&
        stacks >= 2 &&
        (origin === 1108 || s.sequence >= 6) && { extraRate: 1.02 * (s.sequence >= 3 ? 5.88 : 1) }),
      ...(stacks === 3 && s.sequence >= 6 && { finalMultiplier: 1.25 }),
    };
  },
  onPartyStatusApplied(application, s) {
    const marker = 雪锈来源 + application.origin;
    if (
      !s.passives.has(细雪) ||
      ![GLACIO_CHAFE, '虚湮效应'].includes(application.status) ||
      has(s, marker) ||
      value(s, 雪锈) === 3
    )
      return;
    return { states: [state(marker)], gains: [gain(雪锈, 1)] };
  },
  modifiers(a, s) {
    const modifiers: Modifier[] = [];
    if (value(s, 雪锈) >= 1) modifiers.push({ source: 细雪, stat: 'critDamage', value: 0.4 });
    if (s.sequence >= 6 && value(s, 雪锈) >= 2) modifiers.push({ source: 六链, stat: 'critDamage', value: 0.4 });
    if (s.sequence >= 6 && a.node === 3) modifiers.push({ source: 六链, stat: 'critDamage', value: 5 });
    return modifiers;
  },
  onCast(a, s) {
    const id = 脱手映射.get(a.id)?.base ?? a.id;
    if (id === 入战 || id === 离战) return onCombatState(id === 入战, s) ?? {};
    const removeStates = a.damageType ? [非战斗, 离战等待] : [];
    if (a.swap === 'out')
      return {
        removeStates: [
          强化常三,
          居合架势,
          反击,
          沉息,
          空中,
          ...连段.filter(name => a.handover || ![常连[1], 预连[2], 预连[3], ...空连].includes(name)),
        ],
        ...(a.handover && {
          buffs: [
            {
              source: 延奏,
              stat: 'glacioAmplification',
              value: 0.2,
              scope: 'allies',
              targetState: GLACIO_CHAFE,
              seconds: 20,
            },
          ],
        }),
      };
    if (id === 常普[2])
      return { removeStates: [...removeStates, 强化常三], gains: [gain(心念, has(s, 强化常三) ? 200 : 100)] };
    if (id === 常技 || id === 白玉 || id === 落华) {
      const enhanced = id !== 常技;
      const extra = enhanced && value(s, 二链次数) > 0;
      return {
        removeStates,
        ...(!enhanced && { states: [state(强化常三)] }),
        ...(enhanced && { gains: [gain(寒意, 75), ...(extra ? [gain(寒意, 50)] : [])] }),
        ...(extra && { costs: [gain(二链次数, 1)] }),
        ...(s.sequence >= 4 && {
          buffs: [{ source: 四链, stat: 'damageBonus', value: 0.2, scope: 'team', seconds: 30 }],
          ...(enhanced && { heals: [{ source: 四链, target: 'active', maxHpRatio: 0.18 }] }),
        }),
      };
    }
    if (id === 见心)
      return {
        removeStates: [...removeStates, ...连段, 见心待用, 强化常三, 空中, 反击],
        states: [state(预求身), ...(s.sequence >= 1 ? 一链附加.map(name => state(name)) : [])],
        costs: [clear(s, 心念), clear(s, 寒意)],
        gains: [gain(武霜, 3), gain(寒意, 50)],
      };
    if (id === 归刃 || 蓄力归刃.includes(id))
      return {
        removeStates: [...removeStates, ...连段, 预求身, 空中, 居合架势, 沉息, 反击, ...一链附加],
        costs: [clear(s, 心念), clear(s, 寒意)],
      };
    if (id === 居合)
      return {
        removeStates,
        ...(a.additionalCosts?.some(cost => cost.resource === 武霜) && {
          states: [state(武霜附加)],
          gains: [gain(淬寒, 1)],
        }),
      };
    if (id === 枯霜) return { removeStates: [...removeStates, 空中, 居合架势, 沉息, ...连段], gains: [gain(锻雪, 1)] };
    if (id === 变奏 && !形态(s)) return { removeStates, gains: [gain(心念, 200)] };
    return { removeStates };
  },
  onHit(a, s, index) {
    const variant = 脱手映射.get(a.id);
    const id = variant?.base ?? a.id;
    if (id === 见心) return { ...chafe(4), frostbind: 'consume' };
    if (id === 居合 && index === 0) return { ...(has(s, 武霜附加) && chafe(3)), frostbind: 'consume' };
    if (id === 白玉 || id === 落华) return index === 0 ? { frostbind: 'remove' } : {};
    if ([变奏, 空普[2], 空重].includes(id) && index === 0) return chafe(1);
    if (id === 预普[4] && index === 0) return chafe(1);
    if (!variant && [常普[2], 寒簇, 枯霜, 预普[2], 预普[3], 空普[1]].includes(id) && index === a.hits.length - 1) {
      return { ...chafe(1), ...(id === 寒簇 && { states: [state(见心待用)] }) };
    }
    const mark = id === 预普[0] ? 一链附加[0] : id === 预普[1] || id === 预切入 ? 一链附加[1] : undefined;
    if (mark && has(s, mark) && index === 0) return { ...chafe(1), removeStates: [mark] };
    return {};
  },
  onFinish(a, s) {
    const variant = 脱手映射.get(a.id);
    if (variant) {
      const effect = variant.base === 预普[2] ? combo(预连, 2) : combo([], 0);
      return { ...effect, states: [...(effect.states ?? []), state(variant.pending)] };
    }
    const id = a.id;
    if (id === 居合架势 || id === 长按技) return { removeStates: [...连段, 反击], states: [state(居合架势)] };
    if (id === 居合) return { removeStates: [武霜附加, ...连段, ...(value(s, 寒意) < 100 ? [居合架势] : [])] };
    if (id === 蓄势) return { removeStates: [...连段, 居合架势, 反击], states: [state(沉息)] };
    if ([重击, 见切, 释放, 释放见切].includes(id))
      return { ...combo(预连, [见切, 释放见切].includes(id) ? 2 : 0), removeStates: [...连段, 反击, 居合架势, 沉息] };
    if (id === 常技 || id === 常反) return combo(常连, 1);
    if (id === 预反) return combo(预连, 1);
    if (id === 变奏 || id === 切入 || id === 预切入)
      return {
        ...combo(形态(s) ? 预连 : 常连, id === 变奏 && 形态(s) ? 0 : 1),
        removeStates: [...连段, 空中, 反击, 居合架势],
      };
    if (id === 续段切入) return { states: 空连.some(name => has(s, name)) ? [state(空中)] : [] };
    if (id === 空切入 || id === 预空切入)
      return {
        removeStates: [...连段, 反击, 居合架势, 空中],
        states: id === 预空切入 ? [state(空中), state(空连[0])] : [],
      };
    if (id === 白玉) return { removeStates: [...常连, ...预连, 反击, 居合架势], states: [state(空中)] };
    if (id === 落华 || id === 常落 || id === 空重 || id === 空普[2] || id === '落地')
      return { removeStates: [...连段, 空中, 反击, 居合架势] };
    if (id === '起跳') return { removeStates: [...连段, 反击, 居合架势, 沉息], states: [state(空中)] };
    if (id === '闪避')
      return { removeStates: [...连段.filter(name => !air(s) || !空连.includes(name)), 反击, 居合架势, 沉息] };
    if (id === 寒簇) return { removeStates: [...连段, 强化常三, 反击] };
    const normal = 常普.indexOf(id);
    if (normal >= 0) return combo(常连, normal);
    const enhanced = 预普.indexOf(id);
    if (enhanced >= 0) return combo(预连, enhanced);
    const airborne = 空普.indexOf(id);
    if (airborne >= 0) return combo(空连, airborne);
    return {};
  },
  onDodgeSuccess(s) {
    return has(s, 居合架势) ? {} : { removeStates: 连段, states: [state(反击)] };
  },
  onTuneBreak(s) {
    return { ...combo(形态(s) ? 预连 : 常连, 1), removeStates: [...连段, 空中, 居合架势, 反击] };
  },
  onEchoCast() {
    return { removeStates: [...连段, 居合架势, 反击] };
  },
  onExpiryEffect(name, s) {
    if (name === 雪锈等待 && s.sequence >= 3 && s.passives.has(细雪)) return { gains: [gain(雪锈, 1)] };
    if (name === 离战等待 && has(s, 非战斗))
      return {
        gains: [
          ...(s.sequence >= 2
            ? [gain(锻雪, 3), gain(二链次数, 2), ...(形态(s) ? [gain(武霜, 3)] : [])]
            : s.passives.has(无常世) && value(s, 锻雪) < 1
              ? [gain(锻雪, 1)]
              : []),
        ],
        ...(s.sequence >= 2 && { cooldownResets: [霜罚冷却, 霜罚冷却] }),
      };
  },
  periodicResources: [{ state: 沉息, interval: 1, enabled: s => has(s, 沉息), staminaCost: 10 }],
};
