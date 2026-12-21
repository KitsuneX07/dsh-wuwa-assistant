import type { Action, CharacterModel, Gain, State, HitModifier } from '../../../engine/model.ts';
import type { Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 琴心 = '琴心';
const 剑韵 = '剑韵';
const 心剑意 = '心剑意';
const 凝识 = '凝识';
const 锁定 = '心识锁定';
const 清邪 = '清邪剑诀';
const 巨阙 = '巨阙灭迹';
const 巨阙易伤 = '巨阙灭迹·受伤提升';
const 万物 = '万物和鸣';
const 护体 = '护体剑光';
const 护体生效 = '护体剑光·生效';
const 气劲 = '御剑气劲';
const 天心 = '天心空明';
const 强化 = '天钧荡煞·强化';
const 金声 = '金声玉振';
const 仙身 = '昙体仙身';
const 飞行 = '御剑飞行';
const 空中 = '清宵空中';
const 入战 = '清宵已入战';
const 反击 = '清宵闪避反击待用';
const 普攻 = [1, 2, 3, 4].map(i => `普攻·弦剑第${i}段`);
const 空攻 = [1, 2, 3].map(i => `空中攻击·弦剑第${i}段`);
const 仙攻 = [1, 2, 3, 4].map(i => `普攻·昙体仙身第${i}段`);
const 连段 = [2, 3, 4].map(i => `清宵地面第${i}段待用`);
const 空段 = [2, 3].map(i => `清宵空中第${i}段待用`);
const 仙段 = [2, 3, 4].map(i => `清宵仙身第${i}段待用`);
const 凌霄窗口 = '浮声一刹·凌霄待用';
const 全连段 = [...连段, ...空段, ...仙段, 反击, 凌霄窗口];
const 重 = '重击·弦剑';
const 终结 = '重击·天钧荡煞·昙体仙身';
const 行罚 = '浮声一刹·行罚';
const 凌霄 = '浮声一刹·凌霄';
const 常反 = '闪避反击·弦剑';
const 仙反 = '闪避反击·昙体仙身';
const 下落 = '空中下落攻击';
const 解放 = '天光云影沧澜兴';
const 变奏 = '改韵易调';
const 延奏 = '弦歌不绝';
const 疾行 = '御剑疾行';
const 剑遁 = '清绝剑遁';
const 切入 = '普通切入·弦剑';
const 仙入 = '普通切入·昙体仙身';
const 固有一 = '识海浩渺，尘世万千';
const 固有二 = '通晓万物，指名破祟';

const 回路证据 =
  '鱼头清宵回路/技能分析，BV1PpbZ6yE6T 04:04–04:09、04:48–04:50、06:18–06:28 回路条读数；逐击量按招式合计分配';
const flag = (name: string, seconds?: number) => ({ name, seconds });
const has = (s: State, name: string) => s.states.has(name);
const value = (s: State, name: string) => s.resources[name].value;
const count = (s: State) => s.targetCounters.get(锁定) ?? 0;
const cap = (s: State) => (s.sequence >= 2 ? 25 : 15);
const lockBonus = (stacks: number) => stacks * 0.02 + Math.min(stacks, 7) * 0.05;
const lockCounter = (s: State, amount: number, oncePerTarget?: string) => ({
  name: 锁定,
  amount,
  max: cap(s),
  oncePerTarget,
});
const repeat = (id: number, n: number) => Array<number>(n).fill(id);
function estimate(resource: string, amount: number): Gain {
  return { resource, amount, estimate: { source: 回路证据, method: 'gauge_reading' } };
}
function hitGains(resource: string, amounts: readonly number[], factor = 1) {
  return Object.fromEntries(amounts.map((amount, index) => [index, estimate(resource, amount * factor)]));
}
function circuit(resource: string, amounts: number[]) {
  return {
    hitGains: hitGains(resource, amounts),
    hitGainsWhile: { state: 天心, gains: hitGains(resource, amounts, 2) },
  };
}
const groundHits = [
  [1413010010, 1413010011],
  [1413020010, 1413020011],
  [1413030010, 1413030011, 1413030010, 1413030011],
  [1413040010, 1413040020, 1413040030, 1413040021, 1413040031],
];
const groundAmounts = [
  [6.25, 6.25],
  [3.75, 3.75],
  [2.25, 2.25, 2.25, 2.25],
  [5, 2.5, 2.5, 2.5, 2.5],
];
const airHits = [
  [...repeat(14130110020, 5), 14130110050],
  [14130110100, 14130110110, 14130110120],
  [...repeat(14130110030, 5), 14130110060],
];
const airAmounts = [
  [1, 1, 1, 1, 1, 2.5],
  [5, 2.5, 2.5],
  [1.5, 1.5, 1.5, 1.5, 1.5, 5],
];
const immortalHits = [
  [1413080010, 1413080020, 1413080030],
  [1413081010, 1413081020, 1413081010, 1413081020, 1413081010],
  [1413082010, 1413082010, 1413082010, 1413082020, 1413082020],
  [1413083010, 1413083020, 1413083010, 1413083020, 1413083030],
];
const immortalAmounts = [
  [10, 5, 5],
  [5, 5, 5, 5, 5],
  [5, 5, 5, 5, 5],
  [3, 3, 3, 3, 18],
];
const actions: Action[] = [
  ...普攻.map(
    (id, i): Action => ({
      id,
      input: 'basicAttack',
      node: 1,
      damageType: 'basic',
      hits: groundHits[i],
      ...circuit(i === 0 || i === 3 ? 琴心 : 剑韵, groundAmounts[i]),
    }),
  ),
  ...空攻.map(
    (id, i): Action => ({
      id,
      input: 'basicAttack',
      node: 1,
      damageType: 'basic',
      hits: airHits[i],
      ...circuit(剑韵, airAmounts[i]),
      ...(i === 2 && { explicitVariant: true }),
    }),
  ),
  ...仙攻.map(
    (id, i): Action => ({
      id,
      input: 'basicAttack',
      node: 7,
      damageType: 'basic',
      hits: immortalHits[i],
      hitGains: hitGains(心剑意, immortalAmounts[i]),
    }),
  ),
  {
    id: 切入,
    input: 'swapIn',
    swap: 'in',
    node: 1,
    damageType: 'basic',
    hits: groundHits[0],
    ...circuit(琴心, groundAmounts[0]),
  },
  {
    id: 仙入,
    input: 'swapIn',
    swap: 'in',
    node: 7,
    damageType: 'basic',
    hits: immortalHits[0],
    hitGains: hitGains(心剑意, immortalAmounts[0]),
  },
  {
    id: 常反,
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    counter: true,
    hits: [14130120010, 14130120011, 14130120010, 14130120011],
    ...circuit(剑韵, [3, 3, 3, 3]),
  },
  {
    id: 仙反,
    input: 'basicAttack',
    node: 7,
    damageType: 'basic',
    counter: true,
    hits: [14130120040, 14130120050, 14130120040, 14130120050, 14130120060],
    hitGains: hitGains(心剑意, [4, 4, 4, 4, 19]),
  },
  {
    id: 重,
    input: 'heavyAttack',
    node: 1,
    damageType: 'heavy',
    hits: [...repeat(1413070010, 3), ...repeat(1413070020, 3), ...repeat(1413070030, 3), 1413070040],
    staminaCost: 30,
    cost: { resource: 琴心, amount: 100 },
    additionalCosts: [{ resource: 剑韵, amount: 100 }],
    selectionResource: 琴心,
  },
  {
    id: 终结,
    input: 'heavyAttack',
    node: 7,
    damageType: 'heavy',
    hits: [...repeat(14130100010, 5), ...repeat(14130100020, 4), 14130100030],
    cost: { resource: 心剑意, amount: 100 },
    selectionResource: 心剑意,
  },
  {
    id: 行罚,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    cooldown: 行罚,
    cooldownSeconds: 20,
    hits: [1413060010, 1413060020, 1413060030],
  },
  {
    id: 凌霄,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: [1413050010, 1413050020, 1413050021],
    ...circuit(剑韵, [2, 3, 3]),
  },
  { id: 下落, input: 'jump', node: 1, damageType: 'basic', hits: [1413011001], staminaCost: 30, explicitVariant: true },
  {
    id: 解放,
    input: 'liberation',
    node: 3,
    damageType: 'liberation',
    hits: [...repeat(1413014001, 5), ...repeat(1413014002, 5), 1413014003],
    cost: { resource: 'resonance', amount: 125 },
    cooldown: 解放,
    cooldownSeconds: 25,
  },
  { id: 变奏, input: 'intro', swap: 'in', node: 6, damageType: 'intro', hits: [14130150010, 14130150020, 14130150021] },
  {
    id: 延奏,
    input: 'swapOut',
    swap: 'out',
    handover: true,
    explicitVariant: true,
    hits: [],
    outro: { node: 8, count: 1, attackMultiplier: 8, damageId: 1413018001 },
  },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: '闪避', input: 'dodge', hits: [], staminaCost: 20 },
  { id: 疾行, input: 'dodge', hits: [], staminaCost: 20 },
  { id: '起跳', input: 'jump', hits: [] },
  { id: 剑遁, input: 'jump', hits: [], explicitVariant: true, cooldown: 剑遁, cooldownSeconds: 30 },
  { id: '落地', input: 'land', hits: [] },
];

function stage(s: State, stages: readonly string[]) {
  return stages.findIndex(name => has(s, name)) + 1;
}
const flight = (s: State) => (value(s, 气劲) > 0 ? [flag(空中), flag(飞行)] : []);
const exitFlight = [空中, 飞行, '清绝剑遁已用'];
const immortalBasic = (id?: string) => !!id && (仙攻.includes(id) || id === 仙反 || id === 仙入);
const giantTrigger = (id: string) =>
  普攻.includes(id) || 空攻.includes(id) || 仙攻.includes(id) || id === 切入 || id === 仙入;
const lockedDamage = (id?: string) => immortalBasic(id) || id === 重 || id === 终结 || id === 解放;
const firstLock = (s: State) =>
  s.passives.has(固有一) && has(s, 凝识) && value(s, 凝识) > 0 ? [lockCounter(s, value(s, 凝识), '凝识首伤')] : [];
const clearCondensation = (s: State): Support => ({ costs: [{ resource: 凝识, amount: value(s, 凝识) }] });

export const qingxiao: CharacterModel = {
  id: 1413,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  actions,
  modeledSequences: [1, 2, 3, 4, 5, 6],
  resources: {
    resonance: 125,
    [琴心]: 100,
    [剑韵]: 100,
    [心剑意]: 100,
    [凝识]: 25,
    [护体]: 2,
    [清邪]: 25,
    [万物]: 25,
    [气劲]: 100,
  },
  passives: [固有一, 固有二],
  passiveCooldowns: [],
  cooldownGroups: [巨阙, 护体],
  derivedStates: [入战, 仙身, 天心, 强化, 金声, '清绝剑遁已用'],
  clearStatesOnEcho: 全连段,
  tuning: {
    baseBoost: 10,
    strain: s => (s.sequence >= 6 ? 0.00144 : 0.0012),
    firstStrainOnBreak: s =>
      s.passives.has(固有一) && has(s, 凝识) && value(s, 凝识) > 0 ? (s.sequence >= 3 ? 2 : 1) : 0,
  },
  resourceMax(resource, sequence, _states, _mode, passives) {
    if (resource === 凝识) return passives.has(固有一) ? (sequence >= 2 ? 25 : 15) : 0;
    if (resource === 护体) return sequence >= 1 ? 2 : 1;
    if (resource === 清邪) return sequence >= 1 ? 25 : 0;
    if (resource === 万物) return sequence >= 3 ? 25 : 0;
  },
  initialResources: () => ({ [气劲]: 100 }),
  validInitialState(s) {
    return (
      (has(s, 仙身) ? !value(s, 琴心) && !value(s, 剑韵) : !value(s, 心剑意) && !value(s, 万物) && !has(s, 强化)) &&
      (!has(s, 飞行) || (has(s, 空中) && value(s, 气劲) > 0 && s.active)) &&
      has(s, 凝识) === value(s, 凝识) > 0 &&
      (!has(s, 强化) || (s.active && has(s, 天心))) &&
      (!has(s, 空中) || s.active) &&
      (!has(s, '清绝剑遁已用') || has(s, 飞行)) &&
      ![凝识, 护体, 清邪, 万物].some(resource => !Number.isInteger(value(s, resource))) &&
      (!连段.some(name => has(s, name)) || (!has(s, 仙身) && !has(s, 空中))) &&
      (!空段.some(name => has(s, name)) || (!has(s, 仙身) && has(s, 空中))) &&
      (!仙段.some(name => has(s, name)) || has(s, 仙身)) &&
      (!has(s, 凌霄窗口) || (!has(s, 仙身) && !has(s, 空中) && (has(s, 连段[1]) || has(s, 连段[2])))) &&
      [...连段, ...空段, ...仙段, 反击].filter(name => has(s, name)).length <= 1
    );
  },
  airborne: s => has(s, 空中),
  resolve(s) {
    const immortal = has(s, 仙身);
    const airborne = has(s, 空中);
    const basic =
      has(s, 反击) && (immortal || !airborne)
        ? immortal
          ? 仙反
          : 常反
        : immortal
          ? 仙攻[stage(s, 仙段)]
          : airborne
            ? 空攻[stage(s, 空段)]
            : 普攻[stage(s, 连段)];
    const skySkill = has(s, 凌霄窗口) && !immortal;
    return {
      basicAttack: basic,
      resonanceSkill: airborne ? 空攻[2] : skySkill ? 凌霄 : 行罚,
      heavyAttack: immortal ? 终结 : 重,
      liberation: 解放,
      dodge: airborne ? 疾行 : '闪避',
      jump: has(s, 飞行) ? 下落 : '起跳',
      land: '落地',
      swapIn: immortal ? 仙入 : 切入,
      swapOut: '切出',
      intro: 变奏,
    };
  },
  check(id, s) {
    if (id === 重 && (has(s, 仙身) || has(s, 空中))) return { type: 'not_applicable' };
    if (id === 终结 && !has(s, 仙身)) return { type: 'not_applicable' };
    if (id === 空攻[2] && !has(s, 空中)) return { type: 'grounded' };
    if (id === 下落 && !has(s, 空中)) return { type: 'grounded' };
    if (id === 剑遁 && (!has(s, 飞行) || has(s, '清绝剑遁已用'))) return { type: 'not_applicable' };
    if (id === '起跳' && has(s, 空中)) return { type: 'airborne' };
    if (id === '落地' && !has(s, 空中)) return { type: 'grounded' };
  },
  adjustAction(a, s) {
    if (a.damageType && has(s, 仙身) && a.id === 空攻[2])
      return { ...a, hitGains: undefined, hitGainsWhile: undefined };
    if (a.id === 重 && value(s, 琴心) >= 100) {
      const selectionResource = value(s, 剑韵) < 100 || s.resources[琴心].confidence === 'confirmed' ? 剑韵 : 琴心;
      return { ...a, selectionResource };
    }
    return a;
  },
  adjustHit(a, s, i) {
    const damageId = a.hits[i];
    if (immortalBasic(a.id) && value(s, 心剑意) < 100) return { damageId: damageId + 1, damageType: a.damageType };
    if (a.id === 终结 && has(s, 强化)) return { damageId: damageId + 1, damageType: a.damageType };
    if (a.id === 重 && s.sequence >= 2) return { damageId: damageId + 2, damageType: a.damageType };
    if (a.id === 行罚 && s.sequence >= 5) return { damageId: damageId + 5, damageType: a.damageType };
  },
  hitRateScale(a, s) {
    if (a.id === 终结 && value(s, 万物) > 0)
      return { multiplier: 1 + (value(s, 万物) * 0.03) / (has(s, 强化) ? 2 : 1), confidence: 'confirmed' };
  },
  modifiers(a, s) {
    const modifiers: HitModifier[] = [];
    if (s.sequence >= 1) modifiers.push({ source: '起若流云聚还散', stat: 'critRate', value: 0.16 });
    const special = lockedDamage(a.id) || (a.id === 巨阙 && s.sequence >= 6);
    const stacks = count(s);
    if (special && stacks) {
      if (s.passives.has(固有二)) modifiers.push({ source: 固有二, stat: 'damageBonus', value: lockBonus(stacks) });
      modifiers.push({ source: 锁定, stat: 'amplification', value: lockBonus(stacks) });
    }
    if (a.id === 巨阙) {
      const consumed = s.targetCounters.get(巨阙易伤) ?? 0;
      if (consumed) modifiers.push({ source: 巨阙易伤, stat: 'vulnerability', value: consumed * 0.04 });
    }
    if (s.sequence >= 3 && a.id === 解放) modifiers.push({ source: '长梦无痕剑留影', stat: 'critDamage', value: 1 });
    if (s.sequence >= 6 && [重, 终结, 解放, 巨阙].includes(a.id ?? ''))
      modifiers.push({ source: '涤荡浊岁天地清', stat: 'vulnerability', value: 0.4 });
    return modifiers;
  },
  onCombatState(inCombat, s) {
    if (inCombat === has(s, 入战)) return;
    if (!inCombat) return { removeStates: [入战] };
    const passive = s.passives.has(固有一);
    return {
      states: [flag(入战), flag(天心), ...(passive ? [flag(凝识, 30)] : [])],
      gains: [
        ...(passive ? [{ resource: 凝识, amount: 1 }] : []),
        ...(s.sequence >= 1 ? [{ resource: 清邪, amount: 25 }] : []),
      ],
    };
  },
  onTargetEvent(e, s) {
    if (e.type === 'hit' || e.type === 'statusDamage') {
      const targetCounters = firstLock(s);
      return targetCounters.length ? { targetCounters } : undefined;
    }
    if (
      e.type === 'defeat' &&
      e.cause === undefined &&
      s.passives.has(固有一) &&
      count(s) > 0 &&
      (!has(s, 凝识) || count(s) >= value(s, 凝识))
    ) {
      return { gains: [{ resource: 凝识, amount: count(s) - value(s, 凝识) }], states: [flag(凝识, 30)] };
    }
  },
  onPartyTuneBreak(e, s) {
    const applications = (e.strainApplications ?? []).reduce((sum, app) => sum + app.amount, 0);
    const extra = s.passives.has(固有二) && ['overlord', 'calamity'].includes(s.targetRank) ? 2 : 1;
    return { targetCounters: [...firstLock(s), ...(applications ? [lockCounter(s, applications * extra)] : [])] };
  },
  onPartyTuneEvent(e, s) {
    if (s.sequence >= 4 && e.type === 'shift' && e.shift === '集谐·偏移')
      return {
        originBuffs: [{ source: '红尘杳渺且偕行', scope: 'self', stat: 'attackPercent', value: 0.2, seconds: 8 }],
      };
  },
  onTuneBreak(s) {
    return {
      removeStates: [...exitFlight, ...全连段],
      states: !has(s, 空中) && !has(s, 仙身) ? [flag(连段[1])] : [],
    };
  },
  onCast(a, s) {
    if (a.id === 重) {
      const added = has(s, 天心) ? (s.sequence >= 2 ? 6 : 3) : 0;
      const snapshot = Math.min(cap(s), count(s) + added);
      return {
        states: [flag(仙身), ...flight(s), ...(added ? [flag(强化)] : [])],
        removeStates: 全连段,
        gains: [
          { resource: 护体, amount: s.sequence >= 1 ? 2 : 1 },
          ...(s.sequence >= 3 ? [{ resource: 万物, amount: snapshot }] : []),
          ...(s.sequence >= 6 ? [{ resource: 清邪, amount: snapshot }] : []),
        ],
        ...(added && { targetCounters: [lockCounter(s, added)] }),
      };
    }
    if (a.id === 变奏) {
      return {
        states: [...flight(s), flag(金声)],
        removeStates: 全连段,
        gains: [{ resource: 护体, amount: 1 }, ...(!has(s, 仙身) ? [{ resource: 剑韵, amount: 30 }] : [])],
      };
    }
    if (a.id === 行罚) {
      return {
        removeStates: [金声, ...全连段],
        gains: has(s, 金声) && !has(s, 仙身) ? [{ resource: 琴心, amount: 30 }] : [],
      };
    }
    if (a.id === 解放) return { states: [flag(天心)], removeStates: [...exitFlight, ...全连段] };
    if (a.id === '起跳') return { states: [flag(空中)], removeStates: 全连段 };
    if (a.id === 疾行 || a.id === 凌霄) return { states: flight(s), removeStates: 全连段 };
    if (a.id === 剑遁) return { states: [flag('清绝剑遁已用')] };
    if (a.id === '闪避') return { removeStates: 全连段 };
    if (a.id === '落地') return { removeStates: [...exitFlight, ...空段] };
    if (a.swap === 'out') return { removeStates: [...exitFlight, 强化, ...空段, 反击] };
    return {};
  },
  onHit(a, s, i) {
    const effect: Support = i === 0 ? { tuneShift: '集谐·偏移' } : {};
    if (a.id === 行罚 && i === a.hits.length - 1 && !has(s, 仙身)) effect.gains = [{ resource: 琴心, amount: 45 }];
    if (s.sequence >= 1 && giantTrigger(a.id) && value(s, 清邪) && !s.cooldowns.has(巨阙)) {
      effect.costs = [{ resource: 清邪, amount: 1 }];
      effect.targetCounters = [{ name: 巨阙易伤, amount: 1, max: 25, seconds: 2, independent: true }];
      effect.cooldowns = [{ group: 巨阙, seconds: 1, hitTiming: true }];
      effect.hits = [{ source: 巨阙, node: 7, damageType: 'basic', attackMultiplier: 4 }];
    }
    return effect;
  },
  onFinish(a, s) {
    const normal = 普攻.indexOf(a.id);
    const airborne = 空攻.indexOf(a.id);
    const immortal = 仙攻.indexOf(a.id);
    if (normal >= 0)
      return {
        removeStates: 全连段,
        states: normal < 3 ? [flag(连段[normal]), ...([1, 2].includes(normal) ? [flag(凌霄窗口)] : [])] : [],
      };
    if (a.id === 仙入)
      return {
        states: [...flight(s), ...(stage(s, 仙段) === 0 ? [flag(仙段[0])] : [])],
      };
    if (immortal >= 0 || a.id === 仙反)
      return {
        removeStates: 全连段,
        states: [...flight(s), ...(immortal >= 0 && immortal < 3 ? [flag(仙段[immortal])] : [])],
      };
    if (airborne >= 0)
      return airborne === 2
        ? { removeStates: [...exitFlight, ...全连段], states: has(s, 仙身) ? [] : [flag(连段[1])] }
        : { removeStates: 全连段, states: [...flight(s), flag(空段[airborne])] };
    if (a.id === 下落) return { removeStates: [...exitFlight, ...全连段], states: has(s, 仙身) ? [] : [flag(连段[1])] };
    if (a.id === 行罚 && !has(s, 仙身)) return { states: [flag(连段[2])] };
    if (a.id === 常反) return { removeStates: 全连段, states: [flag(连段[2]), flag(凌霄窗口)] };
    if (a.id === 终结)
      return {
        removeStates: [仙身, 天心, 强化, ...全连段],
        states: flight(s),
        costs: [{ resource: 万物, amount: value(s, 万物) }],
      };
    if (a.id === 延奏) return { tuneShift: '集谐·偏移' };
    if (a.id === 切入 && !has(s, 连段[1]) && !has(s, 连段[2])) return { removeStates: 全连段, states: [flag(连段[0])] };
    return {};
  },
  onDodgeSuccess: () => ({ states: [flag(反击)], removeStates: [...连段, ...空段, ...仙段, 凌霄窗口] }),
  onDamageTaken(s) {
    if (value(s, 护体) && !s.cooldowns.has(护体))
      return {
        costs: [{ resource: 护体, amount: 1 }],
        cooldowns: [{ group: 护体, seconds: 1, hitTiming: true }],
        states: [flag(护体生效, 1)],
        damageReduction: [{ source: 护体, ratio: 0.6, seconds: 1 }],
      };
    if (has(s, 护体生效)) return {};
  },
  onHitReaction(_reaction, s) {
    if (has(s, 护体生效) || (value(s, 护体) && !s.cooldowns.has(护体))) return {};
    return { removeStates: [...exitFlight, ...全连段] };
  },
  onExpiryEffect(name, s) {
    if (name === 凝识) return clearCondensation(s);
    if (连段.includes(name)) return { removeStates: [凌霄窗口] };
    if (name === 飞行 || name === 空中) return { removeStates: [...exitFlight, ...空段] };
  },
};
