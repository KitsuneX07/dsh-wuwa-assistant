import { EMBER, type Action, type CharacterModel, type Gain, type State } from '../../../engine/model.ts';
import type { Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 普攻 = ['一', '二', '三', '四'].map(n => `普攻第${n}段`);
const 突破 = '突破性进展';
const 重击 = '重击';
const 空攻 = '空中攻击';
const 闪反 = '闪避反击';
const 防卫 = '标准防卫预案';
const 提前格挡 = '标准防卫预案·提前格挡';
const 精准 = '精准反击';
const 危机 = '危机处理预案';
const 压制 = '集中压制';
const 破袭 = '破袭反击';
const 压制一 = '集中压制第一段';
const 破袭一 = '破袭反击第一段';
const 危机二 = '危机处理预案第二段';
const 危机续段 = '危机处理预案第二段可用';
const 危机后撤 = '危机处理预案·后撤';
const 重燃 = '重燃';
const 终绝 = '终绝将至之刻';
const 引燃 = '引燃明灯';
const 破晓 = '重斩·破晓';
const 技能破晓 = '引燃明灯·破晓';
const 将明 = '重斩·将明';
const 闪裂 = '重斩·闪裂';
const 技能闪裂 = '引燃明灯·闪裂';
const 终夜 = '重斩·终夜';
const 终夜一 = '重斩·终夜第一段';
const 终夜二 = '重斩·终夜第二段';
const 终夜一取消 = '重斩·终夜第一段提前取消';
const 终夜一半 = '重斩·终夜第一段首轮';
const 技能终夜 = '引燃明灯·终夜';
const 技能终夜一 = '引燃明灯·终夜第一段';
const 终夜切出 = '重斩·终夜切出起手';
const 终夜落击 = '重斩·终夜切出落击';
const 终夜待命中 = '重斩·终夜待命中';
const 引燃后撤 = '引燃明灯·后撤';
const 变奏 = '即刻执行';
const 延奏 = '来日道标';
const 灼焰 = '灼焰形态';
const 解放锁 = '终绝将至之刻·8秒限制';
const 初次普攻 = '重燃后衔接';
const 斩棘 = '斩棘';
const 格挡 = '格挡状态';
const 危机架势 = '危机处理预案·准备架势';
const 引燃架势 = '引燃明灯·准备架势';
const 蓄满 = '引燃明灯·蓄满';
const 踢盾 = '突破性进展可用';
const 椅子 = '突破性进展·恰当时机';
const 椅前 = '突破性进展·后退窗口';
const 防反窗口 = '引燃明灯·防反窗口';
const 四段 = '普攻第四段衔接';
const 三段 = '普攻第三段衔接';
const 二段 = '普攻第二段衔接';
const 将明窗口 = '重斩·将明可用';
const 终夜窗口 = '重斩·终夜可用';
const 二段终夜窗口 = '重斩·终夜第二段可用';
const 自动续段 = '重斩·终夜自动续段窗口';
const 六链已用 = '当务之急？下班！·已回复';
const 空中 = '空中';
const 焰光 = '焰光';
const 冗余 = '冗余动能';
const 累计 = '灼焰期间消耗焰光';
const 普攻窗口 = [踢盾, 椅子, 椅前, 四段, 三段, 二段];
const 重斩窗口 = [初次普攻, 将明窗口, 终夜窗口, 二段终夜窗口, 自动续段, 终夜待命中];
const 架势 = [格挡, 危机架势, 引燃架势, 蓄满, 防反窗口];
const form = (s: State) => s.states.has(灼焰);
const hasFlame = (s: State) => s.resources[焰光].value >= 30;
const full = (s: State) => s.resources[冗余].value === 100;
const flameGain = (amount: number) => ({ resource: 焰光, amount });
const gaugeGain = (amount: number): Gain => ({ resource: 冗余, amount });
const estimatedGauge = (amount: number, source: string): Gain => ({
  ...gaugeGain(amount),
  estimate: { source, method: 'gauge_reading' },
});

const gaugeEstimate = (amount: number) => estimatedGauge(amount, 'https://www.bilibili.com/video/BV1RvGrzXEKY?t=135');
const guardGain = estimatedGauge(20, 'https://www.bilibili.com/video/BV1RvGrzXEKY?t=206');
const 普攻二: Action = {
  id: 普攻[1],
  input: 'basicAttack',
  node: 1,
  damageType: 'basic',
  hits: [150700201],
  gainOnHit: gaugeEstimate(5),
};
const 下落: Action = {
  id: 空攻,
  input: 'basicAttack',
  node: 1,
  damageType: 'basic',
  hits: [150760101],
  staminaCost: 30,
  gainOnHit: gaugeEstimate(20),
};
const 防卫动作: Action = {
  id: 防卫,
  input: 'resonanceSkill',
  node: 2,
  damageType: 'resonanceSkill',
  hits: [150770102],
  cooldown: 防卫,
  cooldownSeconds: 5,
  selectionResource: 冗余,
  gain: guardGain,
};
const 压制动作: Action = {
  id: 压制,
  input: 'resonanceSkill',
  node: 2,
  damageType: 'resonanceSkill',
  countsAsFrazzle: true,
  hits: [150730101, 150730103, 150730102],
  cost: gaugeGain(100),
  selectionResource: 冗余,
};
const perPoint = [
  0.05, 0.0541, 0.0582, 0.064, 0.0681, 0.0728, 0.0794, 0.0859, 0.0925, 0.0995, 0.1077, 0.1159, 0.1241, 0.1323, 0.1405,
  0.1487, 0.1569, 0.1651, 0.1733, 0.1815,
];
const hitCost = (amount: number, bonus = false) => ({
  resource: 焰光,
  amount,
  requiresState: 灼焰,
  ...(bonus && { rateBonusPerPoint: perPoint }),
});
const 破晓动作: Action = {
  id: 破晓,
  input: 'basicAttack',
  node: 7,
  damageType: 'heavy',
  countsAsFrazzle: true,
  hits: [150740207, 150740101, 150740111],
  hitCosts: { 1: hitCost(10) },
  selectionResource: 焰光,
};
const 将明动作: Action = {
  ...破晓动作,
  id: 将明,
  hits: [150740102, 150740112, 150740103, 150740113, 150740113],
  hitCosts: { 0: hitCost(10), 2: hitCost(10) },
};
const 终夜一动作: Action = {
  ...破晓动作,
  id: 终夜一,
  hits: [150740201, 150740211, 150740202, 150740212],
  hitCosts: { 0: hitCost(5, true), 2: hitCost(5, true) },
  explicitVariant: true,
};
const 终夜二动作: Action = {
  ...终夜一动作,
  id: 终夜二,
  hits: [150740203, 150740213, 150740213, 150740205, 150740204],
  hitCosts: { 0: hitCost(10, true), 4: hitCost(20, true) },
  continuation: true,
};
const 终夜动作: Action = {
  ...终夜一动作,
  id: 终夜,
  explicitVariant: false,
  hits: [...终夜一动作.hits, ...终夜二动作.hits],
  hitCosts: { ...终夜一动作.hitCosts, 4: hitCost(10, true), 8: hitCost(20, true) },
};

const actions: Action[] = [
  { id: 普攻[0], input: 'basicAttack', node: 1, damageType: 'basic', hits: [150700101], gainOnHit: gaugeEstimate(10) },
  普攻二,
  {
    id: 普攻[2],
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    hits: [150700301, 150700302, 150700303],
    gainOnHit: gaugeGain(20),
    gainOnHitWhile: { state: 格挡, gain: gaugeGain(30) },
  },
  {
    id: 普攻[3],
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    hits: [150700401, 150700402, 150700403, 150700404],
    gainOnHit: gaugeEstimate(20),
  },
  {
    id: 突破,
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    hits: [150710101, ...Array<number>(7).fill(150710102)],
    gainOnHit: gaugeEstimate(90),
  },
  {
    id: 重击,
    input: 'heavyAttack',
    node: 1,
    damageType: 'heavy',
    hits: [150720101, 150720102, 150720102, 150720105],
    staminaCost: 20,
    gainOnHit: gaugeEstimate(20),
  },
  下落,
  { ...下落, id: '空中攻击·长按', input: 'heavyAttack' },
  {
    id: 闪反,
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    counter: true,
    hits: [150700501, 150700502, 150700503],
    gainOnHit: gaugeEstimate(30),
  },
  防卫动作,
  {
    id: 提前格挡,
    input: 'resonanceSkill',
    hits: [],
    cooldown: 防卫,
    cooldownSeconds: 5,
    explicitVariant: true,
    gain: guardGain,
  },
  {
    id: 精准,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: [150770201, 150770202],
    explicitVariant: true,
    continuation: true,
  },
  { id: 危机, input: 'resonanceSkill', preparation: true, hits: [], selectionResource: 冗余 },
  压制动作,
  { ...压制动作, id: 破袭, explicitVariant: true },
  { ...压制动作, id: 压制一, hits: [150730101, 150730103], explicitVariant: true },
  { ...压制动作, id: 破袭一, hits: [150730101, 150730103], explicitVariant: true },
  { ...压制动作, id: 危机二, hits: [150730102], cost: undefined, continuation: true, explicitVariant: true },
  { id: 危机后撤, input: 'dodge', hits: [], explicitVariant: true },
  {
    id: 重燃,
    input: 'liberation',
    node: 3,
    damageType: 'liberation',
    hits: [150750104],
    cost: { resource: 'resonance', amount: 125 },
    cooldown: 'liberation',
    cooldownSeconds: 25,
  },
  {
    id: 终绝,
    input: 'liberation',
    node: 3,
    damageType: 'liberation',
    hits: [150750102, 150750103],
    selectionResource: 焰光,
  },
  { id: 引燃, input: 'resonanceSkill', preparation: true, hits: [], selectionResource: 焰光 },
  破晓动作,
  { ...破晓动作, id: 技能破晓, input: 'resonanceSkill' },
  将明动作,
  { ...将明动作, id: 闪裂, counter: true },
  { ...将明动作, id: 技能闪裂, input: 'resonanceSkill', explicitVariant: true, counter: true },
  终夜动作,
  终夜一动作,
  { ...终夜一动作, id: 终夜一半, hits: [150740201, 150740211], hitCosts: { 0: hitCost(5, true) } },
  { id: 终夜一取消, input: 'basicAttack', hits: [], explicitVariant: true },
  { id: 终夜切出, input: 'basicAttack', hits: [], explicitVariant: true },
  { ...终夜动作, id: 终夜落击, continuation: true, explicitVariant: true },
  { id: 引燃后撤, input: 'dodge', hits: [], explicitVariant: true },
  终夜二动作,
  { ...终夜动作, id: 技能终夜, input: 'resonanceSkill', explicitVariant: true },
  { ...终夜一动作, id: 技能终夜一, input: 'resonanceSkill' },
  {
    id: 变奏,
    input: 'intro',
    swap: 'in',
    node: 6,
    damageType: 'intro',
    hits: [150710201, ...Array<number>(4).fill(150710202), 150710203],
    gainOnHit: gaugeGain(50),
  },
  { ...普攻二, id: '切入', input: 'swapIn', swap: 'in' },
  { ...下落, id: '空中切入', input: 'swapIn', swap: 'in', explicitVariant: true },
  { id: '突破性进展切回', input: 'swapIn', swap: 'in', hits: [] },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  {
    id: 延奏,
    input: 'swapOut',
    swap: 'out',
    handover: true,
    explicitVariant: true,
    hits: [],
    countsAsFrazzle: true,
    outro: { node: 8, count: 1, attackMultiplier: 1.5, damageId: 150790103 },
  },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
];

function skill(s: State) {
  if (s.states.has(危机续段)) return 危机二;
  if (s.states.has(危机架势)) return 压制;
  if (s.states.has(引燃架势)) return s.states.has(蓄满) ? 技能终夜 : 技能破晓;
  if (form(s)) return hasFlame(s) ? 引燃 : 防卫;
  return full(s) ? 危机 : 防卫;
}
function basic(s: State) {
  if (s.states.has(终夜待命中)) return 终夜落击;
  if (s.states.has(危机续段)) return 危机二;
  if (s.states.has(空中)) return 空攻;
  if (s.states.has(引燃架势)) return skill(s);
  if (s.states.has(二段终夜窗口)) return 终夜二;
  if (form(s)) {
    if (s.states.has(终夜窗口)) return 终夜;
    if (s.previous === 'dodgeSuccess' && hasFlame(s)) return 闪裂;
    if (s.states.has(将明窗口)) return 将明;
    if (hasFlame(s)) return s.states.has(初次普攻) ? 引燃 : 破晓;
  }
  if (s.previous === 'dodgeSuccess') return 闪反;
  if (s.states.has(椅子)) return 突破;
  if (s.states.has(四段) || s.states.has(踢盾)) return 普攻[3];
  if (s.states.has(格挡) || s.states.has(三段)) return 普攻[2];
  if (s.states.has(二段)) return 普攻[1];
  return 普攻[0];
}
function exitForm(s: State): Support {
  return {
    resourceMax: { resource: 焰光, max: 100 },
    costs: s.resources[累计].value ? [{ resource: 累计, amount: s.resources[累计].value }] : [],
    removeStates: [灼焰, 解放锁, 初次普攻, 将明窗口, 终夜窗口, 引燃架势, 蓄满, 防反窗口, 六链已用],
  };
}
const sixRefund = (s: State): Support =>
  s.sequence >= 6 && form(s) && s.resources[焰光].value < 70 && !s.states.has(六链已用)
    ? { gains: [flameGain(70)], states: [{ name: 六链已用 }] }
    : {};

export const zani: CharacterModel = {
  id: 1507,
  version: '1',
  dataVersion: '3.8',
  actions,
  hitEnergy,
  resources: { [冗余]: 100, [焰光]: 100, [累计]: 150, resonance: 125 },
  resourceMax: (resource, _, states) => (resource === 焰光 && states.has(灼焰) ? 150 : undefined),
  frazzleConversion: { resource: 焰光, perStack: 5 },
  passives: ['快速响应', '无惧苦痛'],
  passiveCooldowns: [],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  airborne: s => s.states.has(空中),
  validInitialState(s) {
    return (
      [...s.states].every(name =>
        [灼焰, 解放锁, 六链已用, 空中, 危机续段, ...普攻窗口, ...重斩窗口, ...架势].includes(name),
      ) &&
      [冗余, 焰光, 累计].every(name => Number.isInteger(s.resources[name].value)) &&
      (!s.states.has(解放锁) || form(s)) &&
      (!s.states.has(六链已用) || (s.sequence >= 6 && form(s))) &&
      (!s.resources[累计].value || (s.sequence >= 3 && form(s))) &&
      (!s.states.has(危机架势) || (s.active && full(s) && !form(s))) &&
      (!s.states.has(引燃架势) || (s.active && form(s) && hasFlame(s))) &&
      (!s.states.has(蓄满) || s.states.has(引燃架势)) &&
      (!(s.states.has(椅子) || s.states.has(椅前)) || s.states.has(踢盾)) &&
      (!s.states.has(自动续段) || s.states.has(二段终夜窗口)) &&
      (![初次普攻, 将明窗口, 终夜窗口].some(name => s.states.has(name)) || form(s))
    );
  },
  resolve(s) {
    return {
      basicAttack: basic(s),
      heavyAttack: s.states.has(空中)
        ? '空中攻击·长按'
        : form(s) && s.states.has(初次普攻) && hasFlame(s)
          ? 引燃
          : 重击,
      resonanceSkill: skill(s),
      liberation: form(s) && (!s.states.has(解放锁) || !hasFlame(s)) ? 终绝 : 重燃,
      intro: 变奏,
      swapIn: s.states.has(踢盾) || s.states.has(四段) ? '突破性进展切回' : '切入',
      swapOut: '切出',
      jump: '起跳',
      land: '落地',
      dodge: '闪避',
    };
  },
  check(id, s) {
    if (s.states.has(危机续段) && ![危机二, '切出', 延奏].includes(id))
      return { type: 'pending_state', state: 危机续段 };
    if (id === 重燃 && form(s)) return { type: 'pending_state', state: 解放锁 };
    if (id === 提前格挡 && skill(s) !== 防卫) return { type: 'replaced', by: skill(s) };
    if (id === 精准 && !s.states.has(格挡)) return { type: 'pending_state', state: 格挡 };
    if ([破袭, 破袭一, 压制一, 危机后撤].includes(id) && !s.states.has(危机架势))
      return { type: 'pending_state', state: 危机架势 };
    if (id === 技能闪裂 && (!s.states.has(引燃架势) || s.states.has(蓄满)))
      return { type: 'pending_state', state: 引燃架势 };
    if ([终夜一, 终夜一半, 终夜一取消, 终夜切出].includes(id) && basic(s) !== 终夜)
      return { type: 'replaced', by: basic(s) };
    if ([技能终夜, 技能终夜一].includes(id) && !s.states.has(引燃架势))
      return { type: 'pending_state', state: 引燃架势 };
    if (id === 危机二 && !s.states.has(危机续段)) return { type: 'pending_state', state: 危机续段 };
    if (id === 终夜落击 && !s.states.has(终夜待命中)) return { type: 'pending_state', state: 终夜待命中 };
    if (id === 引燃后撤 && !s.states.has(引燃架势)) return { type: 'pending_state', state: 引燃架势 };
    if (s.states.has(终夜待命中) && ![终夜落击, '切出', 延奏].includes(id))
      return { type: 'pending_state', state: 终夜待命中 };
    if (id === 终夜二 && !s.states.has(二段终夜窗口)) return { type: 'pending_state', state: 二段终夜窗口 };
    if (id === '起跳' && s.states.has(空中)) return { type: 'airborne' };
    if (id === '落地' && !s.states.has(空中)) return { type: 'grounded' };
  },
  damageTakenAction(s) {
    if (s.states.has(格挡)) return 精准;
    if (s.states.has(危机架势)) return 破袭;
    if (s.states.has(引燃架势) && !s.states.has(蓄满)) return 技能闪裂;
  },
  onDamageTaken(s) {
    if (s.states.has(自动续段)) return s.sequence >= 1 ? {} : { removeStates: [自动续段] };
  },
  actionOnExit: s =>
    s.states.has(危机续段) ? 危机二 : s.states.has(终夜待命中) ? 终夜落击 : s.states.has(自动续段) ? 终夜二 : undefined,
  expiryAction(name) {
    if (name === 危机架势) return 压制;
    if (name === 引燃架势) return 技能终夜;
  },
  onExpiryEffect(name, s) {
    if (name === 灼焰) return exitForm(s);
    if (name === 踢盾) return { removeStates: [椅子, 椅前] };
    if (name === 椅子) return { removeStates: [踢盾, 椅前] };
    if (name === 椅前 && s.states.has(踢盾)) return { states: [{ name: 椅子 }] };
    if (name === 防反窗口 && s.states.has(引燃架势)) return { states: [{ name: 蓄满 }] };
    if (name === 二段终夜窗口) return { removeStates: [自动续段] };
    if (name === 引燃架势) return { removeStates: [蓄满, 防反窗口] };
  },
  adjustAction(a, s) {
    if (a.id === 延奏 && a.outro)
      return { ...a, outro: { ...a.outro, attackMultiplier: 1.5 * (1 + s.emberStacks * 0.1) } };
    if (a.node === 3 && a.id === 终绝 && s.sequence >= 3)
      return { ...a, hitRateBonus: { 150750103: Array<number>(20).fill(s.resources[累计].value * 0.08) } };
    if (a.node === 3 && a.id === 重燃 && s.sequence >= 5) return { ...a, hits: [150750154] };
    if (a.node === 2 && [压制, 破袭, 压制一, 破袭一, 危机二].includes(a.id) && s.sequence >= 2)
      return { ...a, hits: a.hits.map(id => id + 50) };
    if (a.node === 7 && s.sequence >= 6)
      return {
        ...a,
        hits: a.hits.map(id => id + 50),
        hitCosts: Object.fromEntries(
          Object.entries(a.hitCosts ?? {}).map(([i, c]) => [
            i,
            { ...c, ...(c.rateBonusPerPoint && { rateBonusPerPoint: c.rateBonusPerPoint.map(x => x * 1.4) }) },
          ]),
        ),
      };
    if (form(s)) a = { ...a, gain: undefined, gainOnHit: undefined, gainOnHitWhile: undefined };
    if (form(s) && a.node === 1 && a.damageType === 'basic' && [...普攻, 突破, '切入'].includes(a.id)) {
      return {
        ...a,
        hits: a.hits.map(id =>
          id === 150700101 || id === 150700201
            ? id + 1
            : id >= 150700301 && id <= 150700303
              ? id + 3
              : id >= 150700401 && id <= 150700404
                ? id + 4
                : id + 2,
        ),
      };
    }
    return a;
  },
  hitRateScale(a, s) {
    if (a.node === 7 && form(s)) return { multiplier: 1.25, confidence: 'confirmed' };
  },
  modifiers(_, s) {
    return s.sequence >= 2 ? [{ source: '冷面包配饮料', stat: 'critRate', value: 0.2 }] : [];
  },
  onCast(a, s) {
    const id = a.id;
    if (id === 重燃) {
      const refundOnEntry = s.sequence >= 6 && s.resources[焰光].value + 50 < 70;
      return {
        resourceMax: { resource: 焰光, max: 150 },
        gains: [flameGain(50), ...(refundOnEntry ? [flameGain(70)] : [])],
        states: [
          { name: 灼焰, seconds: 20 },
          { name: 解放锁, seconds: 8 },
          ...(refundOnEntry ? [{ name: 六链已用 }] : []),
        ],
      };
    }
    if ([防卫, 提前格挡].includes(id)) return { states: [{ name: 格挡, seconds: 1.5 }] };
    if (id === 危机) return { states: [{ name: 危机架势, seconds: 1 }] };
    if (id === 引燃)
      return {
        states: [
          { name: 引燃架势, seconds: 2 },
          { name: 防反窗口, seconds: 1 },
        ],
      };
    if ([压制, 破袭, 压制一, 破袭一].includes(id))
      return {
        buffs: [
          { source: 斩棘, stat: 'frazzleAmplification', value: 0.2, seconds: 14, scope: 'self' },
          ...(s.sequence >= 1
            ? [
                {
                  source: '当清晨闹钟响起时',
                  stat: 'spectroBonus' as const,
                  value: 0.5,
                  seconds: 14,
                  scope: 'self' as const,
                },
              ]
            : []),
        ],
      };
    if (id === 变奏)
      return {
        buffs: [
          ...(s.passives.has('快速响应')
            ? [{ source: '快速响应', stat: 'spectroBonus' as const, value: 0.12, seconds: 14, scope: 'self' as const }]
            : []),
          ...(s.sequence >= 4
            ? [
                {
                  source: '高效节能主义者',
                  stat: 'attackPercent' as const,
                  value: 0.2,
                  seconds: 30,
                  scope: 'team' as const,
                },
              ]
            : []),
        ],
      };
    return {};
  },
  onHit(a, s, index, paid) {
    if (a.node === 7 && paid !== undefined) {
      const effect = sixRefund(s);
      if (s.sequence >= 3 && paid > 0)
        return { ...effect, gains: [...(effect.gains ?? []), { resource: 累计, amount: paid }] };
      return effect;
    }
    if ([压制, 破袭, 压制一, 破袭一].includes(a.id) && index === 0) return { ember: { stacks: 1 } };
    if (form(s)) return {};
    if (a.id === 精准) return { gains: [gaugeGain(index === 0 ? 15 : 20)] };
    return {};
  },
  onFinish(a, s) {
    const id = a.id;
    if (id === 终绝) return exitForm(s);
    if (id === 延奏 || a.swap === 'out')
      return {
        removeStates: [...架势, ...重斩窗口.filter(name => name !== 二段终夜窗口), 三段, 二段, 空中],
        ...(id === 延奏 && {
          ember: { clear: true },
          buffs: [
            {
              source: 延奏,
              stat: 'spectroAmplification',
              value: 0.2,
              seconds: 20,
              scope: 'allies',
              targetState: EMBER,
            },
          ],
        }),
      };
    if (id === '突破性进展切回') return {};
    if (id === 危机后撤) return { states: [{ name: 危机架势, seconds: 1 }] };
    if (id === 引燃后撤)
      return {
        removeStates: [蓄满],
        states: [
          { name: 引燃架势, seconds: 2 },
          { name: 防反窗口, seconds: 1 },
        ],
      };
    const effect: Support = { removeStates: [...普攻窗口, ...重斩窗口, ...架势, 空中, 危机续段] };
    if (id === 重燃) return { ...effect, states: [{ name: 初次普攻 }] };
    if ([防卫, 提前格挡].includes(id))
      return { ...effect, removeStates: effect.removeStates?.filter(name => name !== 格挡) };
    if ([危机, 引燃].includes(id))
      return {
        ...effect,
        removeStates: effect.removeStates?.filter(
          name => !(id === 危机 ? [危机架势] : [引燃架势, 防反窗口]).includes(name),
        ),
      };
    if ([压制, 破袭, 危机二].includes(id))
      return { ...effect, gains: [flameGain(10)], states: s.active ? [{ name: 二段 }] : [] };
    if ([压制一, 破袭一].includes(id)) return { ...effect, states: [{ name: 危机续段 }] };
    if (id === 精准 || id === 普攻[0]) effect.states = [{ name: 二段 }];
    if ([普攻[1], 重击, 空攻, '空中攻击·长按', '切入', '空中切入'].includes(id)) effect.states = [{ name: 三段 }];
    if ([普攻[2], 闪反].includes(id)) effect.states = [{ name: 踢盾 }, { name: 椅前 }];
    if (id === 突破) effect.states = [{ name: 四段 }];
    if ([破晓, 技能破晓].includes(id)) effect.states = [{ name: 将明窗口 }];
    if ([将明, 闪裂, 技能闪裂].includes(id)) effect.states = [{ name: 终夜窗口 }];
    if (id === 终夜切出) effect.states = [{ name: 终夜待命中 }];
    if ([终夜一, 技能终夜一, 终夜一半, 终夜一取消].includes(id))
      effect.states = [{ name: 二段终夜窗口 }, ...([终夜一, 技能终夜一].includes(id) ? [{ name: 自动续段 }] : [])];
    if (id === '闪避')
      effect.removeStates = effect.removeStates?.filter(name => ![二段终夜窗口, 终夜窗口, 将明窗口].includes(name));
    if (id === '起跳') effect.states = [{ name: 空中 }];
    return effect;
  },
};
