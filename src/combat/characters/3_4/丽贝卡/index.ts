import type { Action, CharacterModel, Gain, State, HitModifier } from '../../../engine/model.ts';
import type { Buff, Support } from '../../../engine/support.ts';
import { lucyIntro, lucySharedState, lucyTurretOverload } from '../露西/index.ts';
import { hitEnergy } from './data.ts';

const 狂热 = '狂热';
const 手感 = '手感火热';
const 过载 = '过载';
const 提速 = '31型重机枪·提速次数';
const 超限 = '超限';
const 直觉 = '街头直觉';
const 铁胆 = '铁胆';
const 兼得 = '小孩子才做选择！';
const 机枪 = '31型重机枪';
const 炮塔 = '机枪塔';
const 浪客 = '浪客羁绊';
const 脱战 = '丽贝卡脱战';
const 空中 = '丽贝卡空中';
const 突袭待用 = '空中突袭！·猎手待用';
const 持续 = '重击·猎手持续射击';
const 免费射击 = '重击·猎手·免耐力待用';
const 免耗持续 = '重击·猎手·免耐力持续';
const 战术 = '战术闪避待用';
const 闪反 = '闪避反击待用';
const 固有一 = '该你了！';
const 固有二 = '有破绽！';
const 二链 = '哦，原来是你啊！';
const 五链 = '边缘幻梦';
const 六链 = '也许……';
const 换枪 = '战术性调整';
const 解放组 = '狂欢时间！';
const 起炮 = '共鸣解放·狂欢时间！';
const 烟花 = '共鸣解放·大烟花！';
const 升级 = '31型重机枪·提升威力';
const 射击 = ['31型重机枪·射击', '31型重机枪·一级射击', '31型重机枪·二级射击'];
const 猎手普 = [1, 2, 3].map(n => `普攻·猎手第${n}段`);
const 铁胆普 = [1, 2, 3].map(n => `普攻·铁胆第${n}段`);
const 连段 = [...猎手普.slice(1), ...铁胆普.slice(1)].map(n => `${n}待用`);
const 猎手重 = '重击·猎手';
const 猎手续 = '重击·猎手·续射';
const 猎手免 = '重击·猎手·免耐力';
const 猎手收 = '重击·吃枪子吧！·猎手';
const 铁胆重 = '重击·铁胆';
const 猎手强 = '重击·哒哒哒！·猎手';
const 铁胆强 = '重击·砰砰砰！·铁胆';
const 猎手空 = '空中攻击·猎手';
const 铁胆空 = '空中攻击·铁胆';
const 猎手反 = '闪避反击·猎手';
const 铁胆反 = '闪避反击·铁胆';
const 猎手闪 = '战术闪避·猎手';
const 铁胆闪 = '战术闪避·铁胆';
const 猎手闪成 = '战术闪避·猎手·成功';
const 铁胆闪成 = '战术闪避·铁胆·成功';
const 突袭 = '空中突袭！·猎手';
const 技一 = '共鸣技能·来发大的！';
const 技二 = '共鸣技能·有本事来抓我！';
const 变一 = '变奏技能·呜呼，来发大的！';
const 变二 = '变奏技能·蠢货，有本事来抓我！';
const 延奏 = '好搭档';
const 强重 = [猎手强, 铁胆强];
const 变奏 = [变一, 变二];
const 技能 = [技一, 技二];
const 切换 = [...技能, ...变奏];
const 偏移 = [...变奏, ...强重, 烟花];
const 偏移间隔 = 偏移.map(a => `${a}·骇破间隔`);
const 战术动作 = [猎手闪, 铁胆闪, 猎手闪成, 铁胆闪成];
const 射击动作 = [猎手重, 猎手续, 猎手免];
const 连招状态 = [...连段, 战术, 闪反, 空中, 突袭待用, 免费射击, 持续, 免耗持续];
const evidence = 'https://www.bilibili.com/video/BV1haEK6nEUc';
const has = (s: State, state: string) => s.states.has(state);
const value = (s: State, resource: string) => s.resources[resource].value;
const gain = (resource: string, amount: number) => ({ resource, amount });
const flag = (name: string, seconds?: number) => ({ name, seconds });
const full = (s: State, resource: string) => value(s, resource) === s.resources[resource].max;
const iron = (s: State) => has(s, 铁胆);
const airborne = (s: State) => has(s, 空中);
const gun = (s: State) => has(s, 机枪);
const repeat = (n: number, count: number) => Array<number>(count).fill(n);
const range = (n: number, count: number) => Array.from({ length: count }, (_, i) => n + i);
const estimate = (amount: number): Gain => ({
  resource: 狂热,
  amount,
  estimate: { source: evidence, method: 'gauge_reading' },
});
const perHit = (amounts: number[]) => Object.fromEntries(amounts.map((n, i) => [i, estimate(n)]));
const attack = (
  id: string,
  input: Action['input'],
  node: number,
  damageType: NonNullable<Action['damageType']>,
  hits: number[],
  amounts?: number[],
) => ({ id, input, node, damageType, hits, ...(amounts && { hitGains: perHit(amounts) }) });
const normal = (id: string, input: Action['input'], type: 'basic' | 'heavy', hits: number[], amounts: number[]) =>
  attack(id, input, 1, type, hits, amounts);
const hunterHits = [[13081010010, 13081010020], [...repeat(13081020010, 4), 13081020080], [13081030010]];
const ironHits = [[13080010010, 13080010020], [13080020010], [13080030010, 13080030020, 13080030030]];
const hunter = hunterHits.map((hits, i) =>
  normal(猎手普[i], 'basicAttack', 'basic', hits, [[5, 5], [2, 2, 2, 2, 2], [15]][i]),
);
const shotgun = ironHits.map((hits, i) =>
  normal(铁胆普[i], 'basicAttack', 'basic', hits, [[7, 8], [15], [4, 4, 12]][i]),
);
const hunterHold = normal(猎手重, 'heavyAttack', 'basic', [13081110010, 13081110020], [2, 2]);
const hunterDodge = normal(猎手闪, 'dodge', 'basic', [...repeat(13081110010, 4), 13081110020], [2, 2, 2, 2, 2]);
const ironDodge = normal(铁胆闪, 'dodge', 'basic', [13084011010], [10]);
const moves: Action[] = [
  ...hunter,
  ...shotgun,
  { ...hunterHold, staminaCost: 20, selectionResource: 狂热 },
  { ...hunterHold, id: 猎手免, explicitVariant: true, selectionResource: 狂热 },
  { ...hunterHold, id: 猎手续, continuation: true, explicitVariant: true },
  {
    ...normal(猎手收, 'heavyAttack', 'heavy', [1308114001, 1308114002], [5, 5]),
    explicitVariant: true,
    continuation: true,
    selectionResource: 狂热,
  },
  { ...normal(铁胆重, 'heavyAttack', 'heavy', [1308011001], [20]), staminaCost: 20, selectionResource: 狂热 },
  {
    ...attack(猎手强, 'heavyAttack', 7, 'basic', [1308112001, 1308112002, 1308112003, 1308112005, 1308112006]),
    cost: gain(狂热, 120),
    selectionResource: 狂热,
  },
  { ...attack(铁胆强, 'heavyAttack', 7, 'basic', [1308012001]), cost: gain(狂热, 120), selectionResource: 狂热 },
  { ...normal(猎手空, 'basicAttack', 'basic', [1308131001], [15]), staminaCost: 30 },
  { ...normal(铁胆空, 'basicAttack', 'basic', [1308031001], [15]), staminaCost: 30 },
  { ...normal(猎手反, 'basicAttack', 'basic', [13087010010], [20]), counter: true },
  { ...normal(铁胆反, 'basicAttack', 'basic', [13087020010], [25]), counter: true },
  { ...hunterDodge, staminaCost: 20 },
  { ...ironDodge, staminaCost: 20 },
  {
    ...hunterDodge,
    id: 猎手闪成,
    hits: [...hunterDodge.hits, 13087030010],
    hitGains: perHit([2, 2, 2, 2, 2, 10]),
    staminaCost: 20,
    explicitVariant: true,
    dodgeSuccess: true,
  },
  {
    ...ironDodge,
    id: 铁胆闪成,
    hits: [...ironDodge.hits, 13087030010],
    hitGains: perHit([10, 10]),
    staminaCost: 20,
    explicitVariant: true,
    dodgeSuccess: true,
  },
  { id: 突袭, input: 'basicAttack', hits: [] },
  {
    ...attack(技一, 'resonanceSkill', 2, 'resonanceSkill', range(1308121001, 8), [2, 2, 2, 2, 3, 3, 3, 3]),
    cooldown: 换枪,
    cooldownSeconds: 1,
  },
  {
    ...attack(技二, 'resonanceSkill', 2, 'resonanceSkill', range(1308021001, 7), [2, 1, 2, 2, 9, 2, 2]),
    cooldown: 换枪,
    cooldownSeconds: 1,
  },
  { ...attack(变一, 'intro', 6, 'intro', range(1308511001, 8)), swap: 'in' },
  { ...attack(变二, 'intro', 6, 'intro', range(1308501002, 6)), swap: 'in' },
  {
    id: 起炮,
    input: 'liberation',
    hits: [],
    cost: gain('resonance', 125),
    cooldown: 解放组,
    cooldownSeconds: 25,
    enter: 机枪,
    seconds: 9.5,
  },
  ...射击.map(
    (id, i): Action => ({
      ...attack(id, 'basicAttack', 3, 'basic', [13082010020 + i * 10000]),
      continuation: true,
      gainPerHit: gain(过载, (i + 1) * 2),
    }),
  ),
  { id: 升级, input: 'liberation', hits: [], continuation: true, gain: gain(提速, 1) },
  { ...attack(烟花, 'liberation', 3, 'basic', [13083020010, 13083020020]), continuation: true, explicitVariant: true },
  {
    id: 延奏,
    input: 'swapOut',
    swap: 'out',
    handover: true,
    explicitVariant: true,
    hits: [],
    enter: 炮塔,
    seconds: 14,
  },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: '切入', input: 'swapIn', swap: 'in', hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [], staminaCost: 20 },
];

const dual = (s: State) => has(s, 兼得);
function atkBuff(): Buff {
  return { source: `${固有一}·攻击`, stat: 'attackPercent', scope: 'self', value: 0.1, maxStacks: 2, seconds: 12 };
}
function limitBuff(stacks: number): Buff {
  return { source: 超限, stat: 'heavyAmplification', scope: 'activeAllies', value: stacks * 0.005, untilState: 浪客 };
}
function nextBasic(s: State) {
  if (gun(s)) return 射击[value(s, 提速)];
  if (has(s, 突袭待用)) return 突袭;
  if (airborne(s)) return iron(s) ? 铁胆空 : 猎手空;
  if (has(s, 持续)) return full(s, 狂热) ? 猎手强 : 猎手收;
  if (has(s, 闪反)) return iron(s) ? 铁胆反 : 猎手反;
  const list = iron(s) ? 铁胆普 : 猎手普;
  return list.find(id => has(s, `${id}待用`)) ?? list[0];
}
function nextHeavy(s: State) {
  if (gun(s)) return 升级;
  if (has(s, 突袭待用)) return 突袭;
  if (airborne(s)) return iron(s) ? 铁胆空 : 猎手空;
  if (has(s, 持续)) return 猎手续;
  if (full(s, 狂热)) return iron(s) ? 铁胆强 : 猎手强;
  if (iron(s)) return 铁胆重;
  return has(s, 免费射击) ? 猎手免 : 猎手重;
}
const turretInterval = 0.2; // Estimate from the overlapping damage numbers at 09:04–09:10.
const allowed = [铁胆, 兼得, 机枪, 炮塔, lucyTurretOverload, lucySharedState, 浪客, 脱战, 直觉, ...连招状态];
const stanceChangeAt = (id: string) => (id === 技一 ? 3 : id === 技二 ? 4 : id === 变一 ? 5 : 1);

export const rebecca: CharacterModel = {
  id: 1308,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  modeledSequences: [1, 2, 3, 4, 5, 6],
  passives: [固有一, 固有二],
  passiveCooldowns: [],
  cooldownGroups: [换枪, 解放组, ...偏移间隔],
  targetCooldownGroups: 偏移间隔,
  resources: { resonance: 125, [狂热]: 120, [手感]: 120, [过载]: 90, [提速]: 2, [超限]: 70, [直觉]: 3 },
  initialResources: () => ({ [手感]: 120 }),
  timeStopState: 机枪,
  actions: moves,
  tuning: { baseBoost: 10, hack: () => [{ action: '骇破响应·熔触', node: 7, damageId: 1308090001 }] },
  derivedStates: [铁胆, 空中, 脱战, 免耗持续],
  validInitialState(s) {
    return (
      [...s.states].every(n => allowed.includes(n)) &&
      [过载, 提速, 超限, 直觉].every(resource => Number.isInteger(value(s, resource))) &&
      连段.filter(n => has(s, n)).length <= 1 &&
      (!has(s, 免耗持续) || has(s, 持续)) &&
      (!has(s, 直觉) || s.sequence >= 1) &&
      (value(s, 直觉) === 0 || has(s, 直觉)) &&
      (!gun(s)
        ? value(s, 过载) === 0 && value(s, 提速) === 0
        : s.active && value(s, 过载) < 90 && !连招状态.some(n => has(s, n))) &&
      !has(s, 浪客) &&
      value(s, 超限) === 0 &&
      (!has(s, 兼得) || value(s, 手感) > 0) &&
      (!has(s, 持续) || (!iron(s) && s.active)) &&
      (!has(s, 突袭待用) || (airborne(s) && !iron(s))) &&
      (!has(s, 炮塔) || !has(s, lucyTurretOverload)) &&
      (s.sequence >= 1 || value(s, 直觉) === 0)
    );
  },
  airborne,
  resolve(s) {
    return {
      basicAttack: nextBasic(s),
      heavyAttack: nextHeavy(s),
      resonanceSkill: iron(s) ? 技二 : 技一,
      liberation: gun(s) ? 升级 : 起炮,
      dodge: has(s, 战术) && !airborne(s) ? (iron(s) ? 铁胆闪 : 猎手闪) : '闪避',
      jump: '起跳',
      land: '落地',
      swapIn: '切入',
      swapOut: '切出',
      intro: iron(s) ? 变二 : 变一,
    };
  },
  check(id, s) {
    if (gun(s) && ![...射击, 升级, 烟花].includes(id)) return { type: 'pending_state', state: 机枪 };
    if (!gun(s) && [...射击, 升级, 烟花].includes(id)) return { type: 'not_applicable' };
    if (id === 升级 && full(s, 提速)) return { type: 'not_applicable' };
    if (id === 猎手收 && (!has(s, 持续) || full(s, 狂热))) return { type: 'not_applicable' };
    if (id === 猎手续 && !has(s, 持续)) return { type: 'not_applicable' };
    if (id === 猎手免 && (iron(s) || !has(s, 免费射击) || full(s, 狂热) || airborne(s)))
      return { type: 'not_applicable' };
    if (id === 猎手闪成 && (iron(s) || !has(s, 战术) || airborne(s))) return { type: 'not_applicable' };
    if (id === 铁胆闪成 && (!iron(s) || !has(s, 战术) || airborne(s))) return { type: 'not_applicable' };
    if (id === 起炮 && airborne(s)) return { type: 'airborne' };
  },
  adjustAction(a, s) {
    if (a.id === 猎手强 && has(s, 持续)) return { ...a, continuation: true, explicitVariant: true };
    return a;
  },
  // The data table provides separate, already enhanced C1/C3 damage IDs.
  adjustHit(a, s, i) {
    const id = a.hits[i];
    const c1 = [...猎手普, ...铁胆普, ...射击动作, ...战术动作, 猎手反, 铁胆反].includes(a.id);
    const c3 = [...射击, 烟花].includes(a.id);
    if ((s.sequence >= 1 && c1) || (s.sequence >= 3 && c3)) return { damageId: id + 1, damageType: a.damageType };
  },
  modifiers(_a, s) {
    const mods: HitModifier[] = [];
    const scale = dual(s) && s.sequence >= 4 ? 1.6 : 1;
    if (!iron(s) || dual(s)) mods.push({ source: '猎手', stat: 'critDamage', value: 0.3 * scale });
    if (iron(s) || dual(s)) mods.push({ source: 铁胆, stat: 'defenseIgnore', value: 0.15 * scale });
    if (s.sequence >= 6) mods.push({ source: 六链, stat: 'basicBonusIncrease', value: 0.4 });
    return mods;
  },
  periodicResources: [
    {
      state: 手感,
      interval: 1,
      enabled: s => !dual(s) && !(has(s, 脱战) && s.sequence >= 2) && !full(s, 手感),
      gain: gain(手感, 10),
    },
    {
      state: 手感,
      interval: 1,
      enabled: s => !dual(s) && has(s, 脱战) && s.sequence >= 2 && !full(s, 手感),
      gain: gain(手感, 20),
    },
    {
      state: 兼得,
      interval: 1,
      enabled: s => dual(s),
      cost: gain(手感, 10),
      afterTick: s => (value(s, 手感) === 0 ? { removeStates: [兼得] } : undefined),
    },
    { state: 持续, interval: 1, enabled: s => has(s, 持续) && !has(s, 免耗持续), staminaCost: 20 },
    {
      state: 六链,
      interval: 4,
      enabled: s => s.sequence >= 6 && has(s, 脱战) && !full(s, 狂热),
      gain: gain(狂热, 120),
    },
    {
      state: 超限,
      interval: 0.2,
      enabled: s => has(s, 浪客) && !full(s, 超限),
      gain: gain(超限, 1),
      afterTick: s => ({ buffs: [limitBuff(value(s, 超限))] }),
    },
  ],
  periodicDamage: [
    {
      state: 炮塔,
      count: 70,
      interval: turretInterval,
      hit: () => ({ source: 炮塔, node: 8, outroMultiplier: 0.025 }),
    },
    {
      state: lucyTurretOverload,
      count: 20,
      interval: turretInterval,
      hit: () => ({ source: lucyTurretOverload, node: 8, outroMultiplier: 0.025 * 3.5 }),
    },
  ],
  onCombatState(inCombat) {
    return inCombat ? { removeStates: [脱战] } : { states: [flag(脱战)] };
  },
  onHandover(s) {
    return {
      costs: [gain(超限, value(s, 超限))],
      states: [flag(浪客, 14)],
      removeStates: [lucyTurretOverload],
      buffs: [{ source: 浪客, stat: 'amplification', scope: 'activeAllies', value: 0.15, untilState: 浪客 }],
    };
  },
  onAllyCast(cast, s) {
    if (cast.origin !== 1511 || cast.action !== lucyIntro) return;
    const result: Support = { states: [flag(lucySharedState, 25)] };
    if (has(s, 炮塔) || has(s, lucyTurretOverload)) {
      result.removeStates = [炮塔, lucyTurretOverload];
      result.states?.push({ name: lucyTurretOverload, seconds: 4, resetTicks: true });
    }
    if (has(s, 浪客)) {
      result.gains = [gain(超限, 70)];
      result.buffs = [limitBuff(70)];
    }
    return result;
  },
  onAllySwapOut(_, s) {
    if (has(s, 浪客)) return { removeStates: [浪客], costs: [gain(超限, value(s, 超限))] };
  },
  onPartyTuneEvent(event, s) {
    if (event.type !== 'shift' || event.shift !== '骇破·偏移') return;
    const buffs: Buff[] = [];
    if (s.passives.has(固有一))
      buffs.push({ source: `${固有一}·谐度破坏增幅`, stat: 'tuneBoost', value: 30, scope: 'self', seconds: 30 });
    if (s.sequence >= 2)
      buffs.push({ source: `${二链}·加深`, stat: 'amplification', value: 0.15, scope: 'self', seconds: 30 });
    if (s.sequence >= 5 && event.origin === 1308)
      buffs.push({ source: 五链, stat: 'basicBonus', value: 0.2, scope: 'self', seconds: 8 });
    return { buffs };
  },
  onDodgeSuccess(s) {
    if (!gun(s) && !airborne(s)) return { states: [flag(闪反, 3)] };
  },
  onHitReaction(reaction, s) {
    if (!gun(s)) return { removeStates: 连招状态, ...(reaction === 'knockup' && { states: [flag(空中)] }) };
  },
  expiryAction(name) {
    if (name === 机枪) return 烟花;
  },
  actionAfterFinish(a, s) {
    if (射击.includes(a.id) && full(s, 过载)) return 烟花;
  },
  onExpiryEffect(name, s) {
    if (name === 兼得) return { costs: [gain(手感, value(s, 手感))] };
    if (name === 直觉) return { costs: [gain(直觉, value(s, 直觉))] };
    if (name === 浪客) return { costs: [gain(超限, value(s, 超限))] };
    if (name === 持续) return { removeStates: [免费射击, 免耗持续, 战术] };
  },
  onCast(a, s) {
    const id = a.id;
    const effect: Support = {};
    if (id === 烟花) return { removeStates: [机枪], costs: [gain(过载, value(s, 过载)), gain(提速, value(s, 提速))] };
    if (切换.includes(id)) {
      const intro = 变奏.includes(id);
      const heat = full(s, 手感) || (intro && s.sequence >= 3 && !dual(s));
      if (intro && s.sequence >= 3 && !dual(s)) effect.gains = [gain(手感, 120)];
      if (heat && !dual(s)) {
        effect.states = [flag(兼得, 12)];
        if (intro) effect.gains = [...(effect.gains ?? []), gain(狂热, 50)];
        if (s.passives.has(固有一)) effect.buffs = [atkBuff()];
        if (s.sequence >= 1) {
          effect.gains = [...(effect.gains ?? []), gain(直觉, 3)];
          effect.states.push(flag(直觉, 12));
        }
      }
    }
    if ((变奏.includes(id) || id === 起炮) && s.sequence >= 2)
      effect.buffs = [
        ...(effect.buffs ?? []),
        { source: 二链, scope: 'team', stat: 'damageBonus', value: 0.2, seconds: 30 },
      ];
    if (id === 起炮 && s.passives.has(固有二))
      effect.buffs = [
        ...(effect.buffs ?? []),
        { source: 固有二, scope: 'team', stat: 'attackPercent', value: 0.2, seconds: 30 },
      ];
    if (强重.includes(id)) {
      if (!dual(s)) effect.gains = [gain(手感, s.sequence >= 6 ? 60 : 40)];
      if (s.passives.has(固有一)) effect.buffs = [atkBuff()];
    }
    if (战术动作.includes(id) && s.sequence >= 1 && value(s, 直觉) > 0) {
      effect.costs = [gain(直觉, 1)];
      effect.staminaGain = 20;
    }
    return effect;
  },
  onHit(a, s, index) {
    const effect: Support = {};
    if (切换.includes(a.id) && index === stanceChangeAt(a.id)) {
      if (iron(s)) effect.removeStates = [铁胆];
      else effect.states = [flag(铁胆)];
    }
    if (偏移.includes(a.id) && !s.cooldowns.has(`${a.id}·骇破间隔`)) {
      effect.tuneShift = '骇破·偏移';
      effect.cooldowns = [{ group: `${a.id}·骇破间隔`, seconds: 3 }];
    }
    return effect;
  },
  onComplete(a, s) {
    if (s.sequence >= 6 && 强重.includes(a.id))
      return [{ source: 六链, node: 7, damageType: 'basic', attackMultiplier: 9 }];
    return [];
  },
  onFinish(a, s) {
    const id = a.id;
    if ([...射击, 升级, 烟花, '切入'].includes(id)) return {};
    // Normal swaps preserve weapon and basic combo windows. Outro clears short derivations.
    if (id === '切出') return { removeStates: [战术, 闪反, 空中, 突袭待用, 免费射击, 持续, 免耗持续] };
    if (a.swap === 'out' || id === 起炮) return { removeStates: 连招状态 };
    const states: NonNullable<Support['states']> = [];
    for (const list of [猎手普, 铁胆普]) {
      const i = list.indexOf(id);
      if (i >= 0 && i < 2) states.push(flag(`${list[i + 1]}待用`, 3));
    }
    if ([技一, 变一].includes(id)) states.push(flag(`${铁胆普[1]}待用`, 3));
    // Intro starts A1; skill's follow-up starts from second segment.
    if (id === 变一) states.length = 0;
    if ([技二, 变二].includes(id)) states.push(flag(空中), flag(突袭待用, 3));
    if (id === 突袭 || (!iron(s) && 战术动作.includes(id))) states.push(flag(免费射击, 3));
    if (射击动作.includes(id)) {
      states.push(flag(持续));
      if (id === 猎手免 || (id === 猎手续 && has(s, 免耗持续))) states.push(flag(免耗持续));
    }
    if ([...猎手普, ...铁胆普, ...射击动作, 猎手收, 突袭, ...切换, ...战术动作].includes(id))
      states.push(flag(战术, 3));
    if (iron(s) && 战术动作.includes(id)) for (const mark of 连段.filter(n => has(s, n))) states.push(flag(mark, 3));
    if (id === '起跳') states.push(flag(空中));
    return { removeStates: 连招状态, states };
  },
};
