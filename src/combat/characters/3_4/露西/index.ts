import type { Action, CharacterModel, Gain, HackHit, State } from '../../../engine/model.ts';
import type { Buff, Support, PersistentTargetMark } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 传输 = '传输协议';
const 根 = '根权限';
const Ram = 'Ram';
const 光学 = '光学欺骗';
const 握手 = '非正式握手';
const 压缩 = '算法压缩';
const 压缩增益 = '算法压缩·衍射增益';
const 超时 = '算法压缩·多线程倒计时';
const SQL = 'SQL';
const 脉冲待用 = '脉冲干扰待用';
const 变奏奖励 = '过时幻觉·传输协议待用';
const 多线程待用 = '多线程待用';
const 深潜待用 = '暗网深潜待用';
const 空中 = '露西空中';
const 闪反 = '露西闪避反击待用';
const 协议 = '协议界面';
const 无标记 = '协议界面·无标记';
const 深潜协议 = '协议界面·暗网深潜';
const 固有一 = '幽灵义体';
const 固有二 = '进程破解';
const 光学间隔 = '光学欺骗·触发间隔';
const 光学恢复 = '光学欺骗·未受伤';
const 五链间隔 = '光学欺骗·五链间隔';
const 傀儡 = '傀儡标记';
const 后门 = '网络后门';
const 反制 = '反制程序';
const 反制激活 = '反制程序·已激活';
const 反制受击 = '反制程序·受击已触发';
const 反制停滞 = '反制程序·停滞';
const 快捷 = '快捷响应';
const 技能组 = '有效载荷';
const 死锁组 = '死锁';
const 解放组 = '网络行者/暗网深潜';
const 有效载荷 = '共鸣技能·有效载荷';
const 有效载荷未命中 = '共鸣技能·有效载荷·未命中';
const 有效载荷被打断 = '共鸣技能·有效载荷·被打断';
const 有效载荷未完成 = '共鸣技能·有效载荷·未完成';
const 脉冲干扰 = '共鸣技能·脉冲干扰';
const 死锁 = '共鸣技能·死锁';
const 网络行者 = '共鸣解放·网络行者';
const 暗网深潜 = '共鸣解放·暗网深潜';
const 网络行者无标记 = '共鸣解放·网络行者·无标记';
const 暗网深潜无标记 = '共鸣解放·暗网深潜·无标记';
const 收招 = '覆写篡改';
const 收招空 = '覆写篡改·无标记';
const 标记 = '协议界面·重新标记';
const 延奏 = '反制程序';
// Rebecca can observe this cast by ID/name using onAllyCast, before the first Intro hit.
export const lucyIntro = '过时幻觉';
export const lucyRebeccaId = 1308;
export const lucySharedState = '非自愿共享';
export const lucyTurretOverload = '机枪塔·过载';

const 常普 = [1, 2, 3, 4].map(n => `普攻第${n}段`);
const 强普 = [1, 2, 3, 4].map(n => `普攻·线程撕裂第${n}段`);
const 常连 = 常普.slice(1).map(a => `${a}待用`);
const 强连 = 强普.slice(1).map(a => `${a}待用`);
const 连段 = [...常连, ...强连];
const 持续 = '普攻第一段·持续射击';
const 续射 = '普攻第一段·追加射击';
const 常重一 = '重击第一段';
const 常重二 = '重击第二段';
const 单线程 = '重击·单线程';
const 双线程 = '重击·双线程';
const 多线程 = '重击·多线程';
const 常重二待用 = '重击第二段待用';
const 常重一待用 = '重击第一段待用';
const 续射待用 = '追加射击待用';
const 空普 = '空中攻击';
const 强空普 = '空中攻击·算法压缩';
const 常反 = '闪避反击';
const 强反 = '闪避反击·算法压缩';
const 程式 = ['集群入侵', '义体故障', '突破协议', '突触熔融', '运动失能', '武装故障', '赛博精神病'].map(
  name => `欺骗程式·${name}`,
);
const 程式费用 = [2, 4, 4, 5, 6, 5, 6];
const 持续程式 = [1, 2, 4, 5, 6];
const 已选 = 程式.map(name => `${name}·已选`);
const 复制 = 持续程式.map(i => `${程式[i]}·快捷响应记录`);
const 复制已用 = '快捷响应·已附加';

const has = (s: State, name: string) => s.states.has(name);
const value = (s: State, resource: string) => s.resources[resource].value;
const amount = (resource: string, amount: number) => ({ resource, amount });
const flag = (name: string, seconds?: number) => ({ name, seconds });
const compressed = (s: State) => has(s, 压缩);
const air = (s: State) => has(s, 空中);
const hackTarget = (s: State) => s.debuffs.has('骇破·偏移') || s.debuffs.has('骇破·干涉');
const e3Available = (s: State) => compressed(s) || value(s, 传输) >= 100;
const evidence = 'https://www.bilibili.com/video/BV1haEK6nEDF';
const repeat = (id: number, count: number) => Array<number>(count).fill(id);
const range = (id: number, count: number) => Array.from({ length: count }, (_, i) => id + i);
const estimate = (resource: string, amount: number): Gain => ({
  resource,
  amount,
  estimate: { source: evidence, method: 'gauge_reading' },
});
function hitGains(resource: string, amounts: number[]) {
  return Object.fromEntries(amounts.map((n, index) => [index, estimate(resource, n)]));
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
function normal(
  id: string,
  input: Action['input'],
  type: 'basic' | 'heavy',
  hits: number[],
  gains: number[],
  staminaCost?: number,
) {
  return { ...attack(id, input, 1, type, hits), hitGains: hitGains(传输, gains), staminaCost };
}
function enhanced(
  id: string,
  input: Action['input'],
  type: 'basic' | 'heavy',
  hits: number[],
  gains: number[],
  staminaCost?: number,
) {
  return { ...attack(id, input, 1, type, hits), hitGains: hitGains(根, gains), staminaCost };
}
const basicHits = [
  [...repeat(151100101, 6), 151100102],
  [151100201, ...repeat(151100202, 2)],
  [151100301, 151100303, 151100304],
  [151100401, ...repeat(151100402, 3), 151100403, 151100404],
];
// Gauge totals estimated from the normal startup and enhanced A2-A4 in the supplied video.
const basics = basicHits.map((hits, i) =>
  normal(
    常普[i],
    'basicAttack',
    'basic',
    hits,
    [
      [1, 1, 1, 1, 1, 1, 4],
      [4, 3, 3],
      [5, 5, 5],
      [4, 2, 2, 2, 5, 5],
    ][i],
  ),
);
const enhancedBasics = [range(151101101, 4), range(151101201, 5), range(151101301, 5), range(151101401, 5)].map(
  (hits, i) =>
    enhanced(
      强普[i],
      'basicAttack',
      'heavy',
      hits,
      [
        [5, 5, 5, 5],
        [6, 6, 6, 6, 6],
        [7, 7, 7, 7, 7],
        [7, 7, 7, 7, 7],
      ][i],
    ),
);
const e1 = {
  ...attack(有效载荷, 'resonanceSkill', 2, 'resonanceSkill', range(151103101, 5)),
  cooldown: 技能组,
  cooldownSeconds: 15,
  selectionResource: 传输,
  hitGains: hitGains(传输, [3, 1, 6, 1, 3]),
};
const e2 = {
  ...attack(脉冲干扰, 'resonanceSkill', 2, 'resonanceSkill', [
    ...repeat(151103201, 2),
    ...repeat(151103302, 3),
    151103303,
  ]),
  hitGains: hitGains(传输, [2, 2, 4, 4, 4, 4]),
  selectionResource: 传输,
};
const e3 = {
  ...attack(死锁, 'resonanceSkill', 2, 'heavy', [151103502, 151103501]),
  cooldown: 死锁组,
  cooldownSeconds: 14,
  selectionResource: 传输,
};
const open = (id: string, explicitVariant = false): Action => ({
  id,
  input: 'liberation',
  cooldown: 解放组,
  cooldownSeconds: 25,
  cost: amount('resonance', 125),
  hits: [],
  explicitVariant,
});
const programActions: Action[] = 程式.map((id, i) => {
  const base = {
    id,
    input: 'basicAttack' as const,
    explicitVariant: true,
    circuitCast: true,
    cost: amount(Ram, 程式费用[i]),
  };
  if (i === 0 || i === 3) return { ...base, node: 3, damageType: 'heavy', hits: [i === 0 ? 151102001 : 151102002] };
  return { ...base, hits: [] };
});
const moves: Action[] = [
  ...basics,
  ...enhancedBasics,
  {
    ...normal(持续, 'heavyAttack', 'basic', basicHits[0], [1, 1, 1, 1, 1, 1, 4]),
    hold: { min: 6, max: 20, damageId: 151100101, finisherHits: 1 },
    hitGains: hitGains(传输, Array<number>(21).fill(1)),
  },
  {
    ...normal(续射, 'heavyAttack', 'basic', [151100101], [1]),
    hold: { min: 1, max: 20, damageId: 151100101, finisherHits: 0 },
    hitGains: hitGains(传输, Array<number>(20).fill(1)),
  },
  normal(常重一, 'heavyAttack', 'heavy', range(151102101, 3), [4, 4, 7], 20),
  normal(
    常重二,
    'heavyAttack',
    'heavy',
    [151102201, 151102201, ...repeat(151102202, 3), 151102203, 151102204],
    [5, 5, 2, 2, 2, 4, 5],
    20,
  ),
  normal(空普, 'basicAttack', 'basic', [151105101, 151105102], [8, 8], 30),
  { ...normal(常反, 'basicAttack', 'basic', range(151100501, 3), [8, 9, 8]), counter: true },
  { ...enhanced(单线程, 'heavyAttack', 'heavy', range(151102501, 5), [6, 6, 6, 6, 6], 20), selectionResource: 根 },
  {
    ...attack(双线程, 'heavyAttack', 1, 'heavy', range(151102301, 5)),
    cost: amount(根, 100),
    selectionResource: 根,
    staminaCost: 20,
  },
  { ...attack(多线程, 'heavyAttack', 1, 'heavy', [151102411, ...repeat(151102412, 3)]), staminaCost: 20 },
  enhanced(强空普, 'basicAttack', 'basic', [151105111, 151105112], [10, 10], 30),
  { ...enhanced(强反, 'basicAttack', 'basic', range(151101501, 5), [6, 6, 6, 6, 6]), counter: true },
  e1,
  e2,
  e3,
  { ...e1, id: 有效载荷未命中, explicitVariant: true, hits: [], hitGains: {}, cooldownSeconds: 4.5 },
  { ...e1, id: 有效载荷被打断, explicitVariant: true, hits: [], hitGains: {} },
  { ...e1, id: 有效载荷未完成, explicitVariant: true, hits: [], hitGains: {} },
  open(网络行者),
  open(暗网深潜),
  open(网络行者无标记, true),
  open(暗网深潜无标记, true),
  ...programActions,
  { ...attack(收招, 'heavyAttack', 3, 'heavy', [151104101]), explicitVariant: true, circuitCast: true },
  { id: 收招空, input: 'heavyAttack', explicitVariant: true, hits: [], circuitCast: true },
  { id: 标记, input: 'basicAttack', explicitVariant: true, preparation: true, hits: [] },
  { ...attack(lucyIntro, 'intro', 6, 'intro', [151105201, 151105202]), swap: 'in' },
  { id: 延奏, input: 'swapOut', explicitVariant: true, swap: 'out', handover: true, hits: [] },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: '切入', input: 'swapIn', swap: 'in', hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
];

function nextProgram(s: State) {
  if (has(s, 无标记)) return 收招空;
  return 程式.find((_, i) => !has(s, 已选[i]) && value(s, Ram) >= 程式费用[i]) ?? 收招;
}
function endProtocol(s: State) {
  return {
    costs: [amount(Ram, value(s, Ram))],
    removeStates: [协议, 无标记, 深潜协议, ...已选],
  };
}
function persistent(i: number): PersistentTargetMark | undefined {
  const source = 程式[i];
  if (i === 1) return { source, seconds: 30, vulnerability: 0.05 };
  if (i === 2) return { source, seconds: 30 };
  if (i === 4 || i === 5 || i === 6) return { source, seconds: 30 };
}
function applyPrograms(indexes: number[], s: State): Support {
  const targetMark = indexes.flatMap(i => {
    const mark = persistent(i);
    return mark ? [mark] : [];
  });
  if (indexes.includes(6) && s.targetRank === 'common') targetMark.push({ source: `${程式[6]}·中立`, seconds: 30 });
  return {
    targetMark,
    targetModifiers: indexes.includes(2)
      ? [{ source: 程式[2], stat: 'defenseReduction', value: 0.05, seconds: 30 }]
      : [],
  };
}
function hackHit(s: State, action: string, node: number, damageId: number): HackHit {
  return { action, node, damageId, ...(s.sequence >= 6 && hackTarget(s) && { vulnerability: 0.6 }) };
}
const opticalEnabled = (s: State) => s.passives.has(固有一);
const opticalLimited = (s: State) => value(s, 光学) >= s.resources[光学].max;
const opticalRecharge = (s: State) => opticalEnabled(s) && s.active && !opticalLimited(s);

export const lucy: CharacterModel = {
  id: 1511,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  modeledSequences: [0, 1, 2, 3, 4, 5, 6],
  resources: { resonance: 125, [传输]: 100, [根]: 100, [Ram]: 24, [光学]: 1 },
  resourceMax(resource, sequence) {
    if (resource === Ram) return sequence >= 2 ? 32 : 24;
    if (resource === 光学) return sequence >= 5 ? 2 : 1;
  },
  initialResources({ sequence, states }) {
    return {
      [传输]: states.has(压缩) ? 100 : 0,
      [Ram]: states.has(协议)
        ? (sequence >= 2 ? 32 : 24) - 已选.reduce((sum, name, i) => sum + (states.has(name) ? 程式费用[i] : 0), 0)
        : 0,
    };
  },
  passives: [固有一, 固有二],
  passiveCooldowns: [光学间隔, 五链间隔],
  cooldownGroups: [技能组, 死锁组, 解放组, 光学间隔, 五链间隔],
  actions: moves,
  tuning: {
    baseBoost: 10,
    hack(s) {
      const first = s.sequence >= 3 ? 151107102 : 151107101;
      const rest = s.sequence >= 3 ? 151107112 : 151107111;
      return [first, ...repeat(rest, 4)].map(id => hackHit(s, '骇破响应·数据崩解', 7, id));
    },
  },
  derivedStates: [
    压缩,
    SQL,
    深潜待用,
    握手,
    变奏奖励,
    空中,
    无标记,
    深潜协议,
    ...已选,
    ...复制,
    复制已用,
    反制激活,
    反制受击,
  ],
  isDerivedState: name => name.startsWith(`${反制激活}·`),
  periodicResources: [
    {
      state: 握手,
      interval: 1,
      enabled: s => s.active && !compressed(s) && value(s, 传输) < 100 && has(s, 握手),
      gain: estimate(传输, 5),
      afterTick: s => (value(s, 传输) >= 100 ? { removeStates: [握手] } : undefined),
    },
    {
      state: 光学恢复,
      interval: 8,
      enabled: opticalRecharge,
      gain: amount(光学, 1),
    },
  ],
  airborne: air,
  validInitialState(s) {
    const known = [
      握手,
      压缩,
      压缩增益,
      超时,
      SQL,
      脉冲待用,
      变奏奖励,
      多线程待用,
      深潜待用,
      空中,
      闪反,
      协议,
      无标记,
      深潜协议,
      反制,
      快捷,
      常重二待用,
      常重一待用,
      续射待用,
      lucySharedState,
      ...连段,
      ...已选,
      ...复制,
    ];
    return (
      [...s.states].every(name => known.includes(name)) &&
      (compressed(s) || (!value(s, 根) && ![SQL, 超时, 多线程待用, 深潜待用, ...强连].some(name => has(s, name)))) &&
      (!compressed(s) || (!has(s, 握手) && value(s, 传输) === 100 && 常连.every(name => !has(s, name)))) &&
      (has(s, 协议) || (!value(s, Ram) && ![无标记, 深潜协议, ...已选].some(name => has(s, name)))) &&
      (!has(s, 协议) ||
        (s.active &&
          !compressed(s) &&
          !has(s, 握手) &&
          !value(s, 传输) &&
          value(s, Ram) ===
            s.resources[Ram].max - 已选.reduce((sum, name, i) => sum + (has(s, name) ? 程式费用[i] : 0), 0))) &&
      (opticalEnabled(s) || !value(s, 光学)) &&
      (has(s, 快捷) ? s.sequence >= 1 && 复制.some(name => has(s, name)) : 复制.every(name => !has(s, name))) &&
      (!has(s, 无标记) || 已选.every(name => !has(s, name))) &&
      连段.filter(name => has(s, name)).length <= 1 &&
      (!has(s, 多线程待用) || air(s))
    );
  },
  resolve(s) {
    if (has(s, 协议)) {
      const finish = has(s, 无标记) ? 收招空 : 收招;
      return {
        basicAttack: nextProgram(s),
        heavyAttack: finish,
        resonanceSkill: 有效载荷,
        liberation: 网络行者,
        dodge: '闪避',
        jump: '起跳',
        land: '落地',
        intro: lucyIntro,
        swapIn: '切入',
        swapOut: '切出',
      };
    }
    const normalNext = 常普[常连.findIndex(name => has(s, name)) + 1];
    const enhancedNext = 强普[强连.findIndex(name => has(s, name)) + 1];
    const basic =
      has(s, 多线程待用) && air(s)
        ? 多线程
        : has(s, 闪反) && !air(s)
          ? compressed(s)
            ? 强反
            : 常反
          : air(s)
            ? compressed(s)
              ? 强空普
              : has(s, 常连[2])
                ? 常普[3]
                : 空普
            : compressed(s)
              ? enhancedNext
              : normalNext;
    const heavy = compressed(s)
      ? has(s, 多线程待用) && air(s)
        ? 多线程
        : value(s, 根) >= 100
          ? 双线程
          : 单线程
      : has(s, 常重二待用)
        ? 常重二
        : has(s, 常重一待用)
          ? 常重一
          : has(s, 续射待用)
            ? 续射
            : 持续;
    return {
      basicAttack: basic,
      heavyAttack: heavy,
      resonanceSkill: e3Available(s) ? 死锁 : has(s, 脉冲待用) ? 脉冲干扰 : 有效载荷,
      liberation: compressed(s) && has(s, 深潜待用) ? 暗网深潜 : 网络行者,
      dodge: '闪避',
      jump: '起跳',
      land: '落地',
      intro: lucyIntro,
      swapIn: '切入',
      swapOut: '切出',
    };
  },
  check(id, s) {
    const program = 程式.indexOf(id);
    const protocol = has(s, 协议);
    const finish = id === 收招 || id === 收招空;
    if (protocol && program < 0 && !finish && id !== 标记) return { type: 'pending_state', state: 协议 };
    if (!protocol && (program >= 0 || finish || id === 标记)) return { type: 'not_applicable' };
    if (program >= 0 && (has(s, 无标记) || has(s, 已选[program]))) return { type: 'not_applicable' };
    if (id === 标记 && !has(s, 无标记)) return { type: 'not_applicable' };
    if (finish && has(s, 无标记) !== (id === 收招空)) return { type: 'not_applicable' };
    if ([有效载荷未命中, 有效载荷被打断, 有效载荷未完成].includes(id) && lucy.resolve(s).resonanceSkill !== 有效载荷)
      return { type: 'replaced', by: lucy.resolve(s).resonanceSkill };
    if (id === 有效载荷被打断 && s.sequence >= 1) return { type: 'not_applicable' };
    if (id === 网络行者无标记 && lucy.resolve(s).liberation !== 网络行者) return { type: 'replaced', by: 暗网深潜 };
    if (id === 暗网深潜无标记 && lucy.resolve(s).liberation !== 暗网深潜) return { type: 'replaced', by: 网络行者 };
    if ([持续, 续射].includes(id) && (compressed(s) || air(s))) return { type: 'not_applicable' };
    if (id === '起跳' && air(s)) return { type: 'airborne' };
    if (id === '落地' && !air(s)) return { type: 'grounded' };
    if (air(s) && [有效载荷, 有效载荷未命中, 有效载荷被打断, 有效载荷未完成, 脉冲干扰, 死锁, 常重一].includes(id))
      return { type: 'airborne' };
  },
  adjustAction(a, s) {
    if (!a.damageType) return a;
    if (a.id === 多线程 && has(s, SQL)) {
      const first = s.sequence >= 2 ? 151102441 : 151102421;
      return { ...a, hits: [first, ...repeat(first + 1, 3)] };
    }
    if (a.id === 脉冲干扰 && s.sequence >= 2) return { ...a, hits: [...e2.hits, 151103601] };
    if (a.id === 收招) {
      const damageId = has(s, 深潜协议)
        ? s.sequence >= 3
          ? 151104211
          : 151104201
        : s.sequence >= 3
          ? 151104111
          : 151104101;
      return {
        ...a,
        hits: [damageId],
        ...(s.sequence >= 3 && { modifiers: [{ source: '赛博朋克', stat: 'critDamage', value: 1 }] }),
      };
    }
    return a;
  },
  adjustHit(a, s, index) {
    if (a.id === 脉冲干扰 && index === e2.hits.length && s.sequence >= 2)
      return { damageId: 151103601, damageType: 'heavy' };
  },
  modifiers(a, s) {
    return [
      ...(has(s, 压缩增益) ? [{ source: 压缩增益, stat: 'spectroBonus' as const, value: 0.65 }] : []),
      ...(s.sequence >= 6 && a.damageType === 'heavy' && hackTarget(s)
        ? [{ source: 'I Really Want to Stay At Your House', stat: 'vulnerability' as const, value: 0.4 }]
        : []),
    ];
  },
  transfer: { source: 延奏, stat: 'amplification', value: 0.25, damageType: 'basic', seconds: 14, untilSwap: true },
  onHandover(s) {
    return {
      states: [flag(反制, 25)],
      removeStates: [反制受击, 反制激活, ...[...s.states].filter(n => n.startsWith(`${反制激活}·`))],
    };
  },
  onPartyTuneEvent(event, s) {
    if (event.type !== 'shift' || event.shift !== '骇破·偏移') return;
    const buffs: Buff[] = [];
    if (s.sequence >= 4)
      buffs.push({ source: '夜之城没有活着的传奇', stat: 'damageBonus', value: 0.2, scope: 'team', seconds: 20 });
    if (event.origin !== 1511 && event.originActive && has(s, 反制) && !has(s, 反制激活)) {
      buffs.push({
        source: 反制,
        stat: 'amplification',
        scope: 'activeAllies',
        characters: [event.origin],
        value: 0.2,
        untilState: 反制,
      });
      return { buffs, states: [flag(反制激活), flag(`${反制激活}·${event.origin}`)] };
    }
    return { buffs };
  },
  onAllySwapOut(origin, s) {
    const activated = `${反制激活}·${origin}`;
    if (has(s, activated)) return { removeStates: [反制, 反制激活, activated, 反制受击] };
  },
  onDodgeSuccess(s) {
    return !air(s) ? { states: [flag(闪反, 3)] } : {};
  },
  onHitReaction(reaction) {
    return {
      removeStates: [...连段, 多线程待用, 常重二待用, 常重一待用, 续射待用, 闪反],
      ...(reaction === 'knockup' && { states: [flag(空中)] }),
    };
  },
  onHitEscape(s, reaction) {
    if (!s.active || !opticalEnabled(s) || !value(s, 光学) || s.cooldowns.has(光学间隔)) return;
    return {
      costs: [amount(光学, 1)],
      cooldowns: [{ group: 光学间隔, seconds: 0.5 }],
      damageReduction: [{ source: 光学, ratio: 1 }],
      dodgeOnEscape: !!reaction,
      ...(s.sequence >= 5 && { shields: [{ source: 光学, ratio: 1.5, seconds: 10 }] }),
    };
  },
  onDamageTaken(s) {
    if (!s.active) {
      if (has(s, 反制) && !has(s, 反制受击))
        return {
          states: [flag(反制受击)],
          damageReduction: [{ source: 反制, ratio: 0.3, seconds: 3 }],
          targetMark: { source: 反制停滞, seconds: 1 },
        };
      return;
    }
    if (!opticalEnabled(s)) return;
    return {
      cooldowns: [
        ...(s.sequence >= 5 && s.hpRatio !== undefined && s.hpRatio < 0.5 && !s.cooldowns.has(五链间隔)
          ? [{ group: 五链间隔, seconds: 180 }]
          : []),
      ],
      ...(s.sequence >= 5 &&
        s.hpRatio !== undefined &&
        s.hpRatio < 0.5 &&
        !s.cooldowns.has(五链间隔) && { gains: [amount(光学, 1)] }),
    };
  },
  onTargetEvent(event, s) {
    if (event.type === 'defeat') {
      if (event.origin === undefined || event.cause === 'fusionBurst') return;
      const buffs: Buff[] = [];
      if (s.passives.has(固有二) && s.debuffs.has(傀儡)) {
        for (const stat of ['amplification', 'hackRateBonus'] as const)
          buffs.push({
            source: 后门,
            stat,
            value: 0.1,
            maxStacks: 2,
            maxStackBonus: 0.05,
            scope: 'team',
            characters: [1511, lucyRebeccaId],
            seconds: 120,
          });
      }
      const saved = s.sequence >= 1 ? 持续程式.filter(i => s.debuffs.has(程式[i])) : [];
      if (!buffs.length && !saved.length && !has(s, 复制已用)) return;
      return {
        buffs,
        removeStates: [复制已用, ...(saved.length ? 复制 : [])],
        states: saved.length ? [flag(快捷, 6), ...saved.map(i => flag(`${程式[i]}·快捷响应记录`))] : [],
      };
    }
    if ((event.type === 'lockTarget' || event.type === 'hit') && s.sequence >= 1 && has(s, 快捷) && !has(s, 复制已用)) {
      const indexes = 持续程式.filter(i => has(s, `${程式[i]}·快捷响应记录`));
      return { ...applyPrograms(indexes, s), states: [flag(复制已用)] };
    }
  },
  expiryAction(name, s) {
    if (name === 协议) return has(s, 无标记) ? 收招空 : 收招;
  },
  onExpiryEffect(name, s) {
    if (name === 超时)
      return { removeStates: [压缩, SQL, 深潜待用, 多线程待用, ...强连], costs: [amount(根, value(s, 根))] };
    if (name === 快捷) return { removeStates: [...复制, 复制已用] };
    if (name === 反制)
      return { removeStates: [反制激活, 反制受击, ...[...s.states].filter(n => n.startsWith(`${反制激活}·`))] };
  },
  onCast(a, s) {
    if ([网络行者, 暗网深潜, 网络行者无标记, 暗网深潜无标记].includes(a.id)) {
      return {
        costs: [amount(传输, value(s, 传输)), amount(根, value(s, 根))],
        gains: [amount(Ram, s.resources[Ram].max)],
        states: [
          flag(协议, 10),
          ...([暗网深潜, 暗网深潜无标记].includes(a.id) ? [flag(深潜协议)] : []),
          ...([网络行者无标记, 暗网深潜无标记].includes(a.id) ? [flag(无标记)] : []),
        ],
        removeStates: [
          压缩,
          SQL,
          深潜待用,
          多线程待用,
          超时,
          握手,
          脉冲待用,
          ...连段,
          空中,
          闪反,
          常重二待用,
          常重一待用,
          续射待用,
        ],
        cooldownResets: [死锁组],
      };
    }
    if (a.id === 多线程)
      return has(s, SQL) ? { removeStates: [SQL] } : { hpChange: { currentHpLossRatio: 0.2, skipBelowRatio: 0.01 } };
    if (a.id === 脉冲干扰 && has(s, 变奏奖励)) return { gains: [amount(传输, 20)], removeStates: [变奏奖励] };
    if (a.id === lucyIntro && s.sequence >= 1)
      return { buffs: [{ source: '月球、船票与梦想', stat: 'attackPercent', value: 0.2, scope: 'self', seconds: 14 }] };
    return {};
  },
  onHit(a, s, index) {
    const effect: Support = {};
    if ([有效载荷, 死锁, 多线程].includes(a.id) && index === 0) effect.tuneShift = '骇破·偏移';
    if (
      [有效载荷, 脉冲干扰, 死锁].includes(a.id) &&
      index === 0 &&
      s.passives.has(固有二) &&
      ['overlord', 'calamity'].includes(s.targetRank)
    )
      effect.targetMark = { source: 傀儡, seconds: 120 };
    if (a.id === 脉冲干扰 && index === e2.hits.length && s.sequence >= 2)
      Object.assign(effect, applyPrograms(持续程式, s));
    if (has(s, 握手) && value(s, 传输) >= 100) effect.removeStates = [握手];
    return effect;
  },
  onFinish(a, s) {
    const id = a.id;
    const program = 程式.indexOf(id);
    if (program >= 0) {
      const effect = applyPrograms([program], s);
      return {
        ...effect,
        states: [flag(已选[program])],
        ...(program === 4 && { hackHits: [hackHit(s, id, 3, s.sequence >= 3 ? 151102005 : 151102003)] }),
      };
    }
    if (id === 标记) return { removeStates: [无标记] };
    if (id === 收招 || id === 收招空) return endProtocol(s);
    if ([网络行者, 暗网深潜, 网络行者无标记, 暗网深潜无标记].includes(id) || id === '切入') return {};
    if (a.swap === 'out') return { removeStates: [闪反, ...(!compressed(s) ? [空中] : [])] };
    const states: NonNullable<Support['states']> = [];
    const removeStates = [...连段, 闪反, 常重二待用, 常重一待用, 续射待用];
    for (const [list, markers] of [
      [常普, 常连],
      [强普, 强连],
    ]) {
      const i = list.indexOf(id);
      if (i >= 0 && i < markers.length) states.push(flag(markers[i], 3));
    }
    if (id === 常普[0]) states.push(flag(续射待用, 3));
    if ([常普[1], 常普[3]].includes(id)) states.push(flag(常重一待用, 3));
    if (id === 常普[2]) states.push(flag(常重二待用, 3), flag(空中));
    if ([持续, 续射].includes(id)) states.push(flag(常连[0], 3), flag(常重一待用, 3));
    if (id === 常重一) states.push(flag(常连[1], 3), flag(常重二待用, 3));
    if ([空普, 常反].includes(id)) states.push(flag(常连[id === 空普 ? 0 : 2], 3));
    if (id === 空普) states.push(flag(常重一待用, 3));
    if (id === 常反) states.push(flag(常重二待用, 3));
    if (id === 有效载荷) states.push(flag(脉冲待用), flag(常连[0], 3), flag(常重二待用, 3));
    if (id === 脉冲干扰) {
      removeStates.push(脉冲待用);
      if (value(s, 传输) < 100) states.push(flag(握手));
      states.push(flag(常连[0], 3), flag(常重一待用, 3));
    }
    if (id === 死锁) {
      removeStates.push(握手, 脉冲待用);
      states.push(flag(强连[0], 3));
      if (!compressed(s)) {
        states.push(flag(压缩), flag(SQL), flag(压缩增益, 8));
        return { states, removeStates };
      }
    }
    if (id === 单线程 || id === 双线程) {
      states.push(flag(空中), flag(强连[0], 3));
      if (id === 双线程) states.push(flag(多线程待用, 3));
    }
    if (id === 多线程) {
      states.push(flag(深潜待用), flag(超时, 8), flag(强连[0], 3));
      removeStates.push(多线程待用, 空中);
    }
    if (id === 强空普) states.push(flag(强连[0], 3));
    if (id === 强反) states.push(flag(强连[1], 3));
    if (id === '起跳') states.push(flag(空中));
    if (id === '落地') {
      removeStates.push(空中, 多线程待用);
      if (compressed(s) && has(s, 强连[0])) states.push(flag(强连[0], 3));
      if (!compressed(s) && has(s, 常连[2])) states.push(flag(常连[2], 3), flag(常重二待用, 3));
    }
    if ([空普, 强空普, lucyIntro, 常普[3], 常重二].includes(id)) removeStates.push(空中);
    if (id === lucyIntro) removeStates.push(多线程待用);
    if (id === lucyIntro)
      states.push(flag(compressed(s) ? 强连[0] : 常连[0], 3), flag(变奏奖励), flag(lucySharedState, 25));
    if (has(s, 超时) && (a.node === 1 || a.node === 2 || id === lucyIntro)) states.push(flag(超时, 8));
    return { states, removeStates };
  },
  onTuneBreak(s) {
    if (has(s, 超时)) return { states: [flag(超时, 8)] };
  },
};
