import type { Action, CharacterModel, Gain, State } from '../../../engine/model.ts';
import type { Buff, Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 喝彩 = '喝彩';
const 燃焰 = '燃焰';
const 幕间掌声 = '幕间掌声';
const 空中 = '空中';
const 空中段位 = ['空中第二段可用', '空中第三段可用', '空中第四段可用'];
const 狂想窗口 = '狂想即兴可用';
const 普攻 = [...'一二三四'].map(n => `普攻第${n}段`);
const 空攻 = [...'一二三四'].map(n => `空中攻击第${n}段`);
const 长按 = 空攻.slice(0, 2).map(n => `${n}·长按`);
const 重击 = '重击';
const 狂想 = '重击·狂想即兴';
const 下落 = '空中下落攻击';
const 下落取消 = '空中下落攻击·闪避取消';
const 复接 = '闪避·复接空中攻击';
const 战技 = '起锚！';
const 归亡曲 = '火焰归亡曲';
const 解放 = '直到世界尽头';
const 变奏 = '为我！';
const 延奏 = '航向确定！';
const 二链 = '掠夺欢声与笑颜';
const 一链 = '跟随洋流和信风';
const 五链 = '演员说：生活皆舞台';
const video = 'https://www.bilibili.com/video/BV1xcRPYcEU5/';
const airborne = (s: State) => s.states.has(空中);
const full = (s: State) => s.resources[喝彩].value === 100;
const marks = (amount: number): Gain => ({ resource: 喝彩, amount });
const measured = (amount: number, time: number): Gain => ({
  ...marks(amount),
  estimate: {
    source: `${video}?t=${time}`,
    method: time === 309 ? 'gauge_reading' : 'provisional_circuit',
    mayBeHigher: true,
  },
});
const gains = (amount: number, time: number) => ({
  gainOnHit: measured(amount, time),
  gainOnHitWhile: { state: 燃焰, gain: measured(amount * 2, time) },
});

type DamageAction = Extract<Action, { node: number }>;
const basic = (id: string, hits: readonly number[], amount: number, time: number): DamageAction => ({
  id,
  input: 'basicAttack',
  node: 1,
  damageType: 'basic',
  hits,
  ...gains(amount, time),
});
const times = (id: number, count: number) => Array<number>(count).fill(id);
const 空翻 = [1206010301, 1206505000];
const air = (index: number, hits: readonly number[], amount: number, hold = false): DamageAction => ({
  ...basic(hold ? 长按[index] : 空攻[index], hits, amount, hold ? 466 : 309),
  input: hold ? 'heavyAttack' : 'basicAttack',
  staminaCost: hold ? 15 : 5,
});
const 空中动作 = [
  air(0, [1206010100, ...空翻], 9),
  air(1, [1206020101, 1206020102, 1206020301, 1206505000], 12),
  air(2, [...times(1206030101, 6), 1206030201, 1206505000], 12),
  air(3, [1206006002, ...times(1206006007, 3), 1206006008], 13),
];
const 长按动作 = [
  air(0, [1206010101, 1206010102, ...times(1206010201, 6), ...空翻], 22, true),
  air(1, [1206020101, 1206020102, ...times(1206020201, 6), 1206020301, 1206505000], 26, true),
];
const 普攻动作 = [
  basic(普攻[0], [1206001001], 3, 11),
  basic(普攻[1], [1206002001, 1206002002], 5, 11),
  basic(普攻[2], [...times(1206003000, 3), ...times(1206003001, 2)], 6, 11),
  basic(普攻[3], [1206004001, ...times(1206004002, 5)], 7, 11),
];
const actions: Action[] = [
  ...普攻动作,
  ...空中动作,
  ...长按动作,
  { ...basic(重击, [1206101101], 9, 24), input: 'heavyAttack', damageType: 'heavy', staminaCost: 25 },
  {
    ...basic(狂想, [1206101001], 10, 36),
    input: 'heavyAttack',
    damageType: 'heavy',
    staminaCost: 25,
    explicitVariant: true,
  },
  { ...basic('闪避反击', [...times(1206501000, 3), ...times(1206501001, 2)], 10, 11), counter: true },
  {
    id: 战技,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: [1206201001, 1206201002],
    cooldown: 'resonanceSkill',
    cooldownSeconds: 4,
    selectionResource: 喝彩,
    ...gains(10, 156),
  },
  {
    id: 下落,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'basic',
    hits: [1206005001],
    staminaCost: 30,
    selectionResource: 喝彩,
    ...gains(5, 168),
  },
  { id: 下落取消, input: 'resonanceSkill', hits: [], staminaCost: 30, explicitVariant: true, selectionResource: 喝彩 },
  { id: 复接, input: 'dodge', hits: [], explicitVariant: true },
  {
    id: 归亡曲,
    input: 'resonanceSkill',
    node: 7,
    damageType: 'basic',
    hits: [1206203001, 1206203001, 1206203002, 1206203005, 1206203005, 1206203006],
    cost: marks(100),
    selectionResource: 喝彩,
  },
  {
    id: 解放,
    input: 'liberation',
    node: 3,
    damageType: 'liberation',
    hits: [...times(1206300010, 4), 1206300020],
    cooldown: 'liberation',
    cooldownSeconds: 24,
    cost: { resource: 'resonance', amount: 175 },
    enter: 燃焰,
    seconds: 12,
  },
  {
    id: 变奏,
    input: 'intro',
    swap: 'in',
    node: 6,
    damageType: 'intro',
    hits: [1206400102, 1206400103],
    gainOnHit: marks(25),
  },
  { ...普攻动作[0], id: '切入', input: 'swapIn', swap: 'in' },
  { ...空中动作[0], id: '空中切入', input: 'swapIn', swap: 'in', explicitVariant: true },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: 延奏, input: 'swapOut', swap: 'out', handover: true, explicitVariant: true, hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '钩索', input: 'jump', explicitVariant: true, hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
];

const 空段 = (s: State) => (s.states.has(幕间掌声) ? 1 : 空中段位.findIndex(name => s.states.has(name)) + 1);
const 空攻序号 = (id: string) => (id === '空中切入' ? 0 : Math.max(空攻.indexOf(id), 长按.indexOf(id)));
const clearAir = [空中, 幕间掌声, ...空中段位];
const stateMarkers = [...clearAir, 狂想窗口, 燃焰];
const clearCombo = [...clearAir, 狂想窗口];
const nextBasic = (s: State) => {
  if (airborne(s)) return 空攻[空段(s)];
  if (s.states.has(狂想窗口) && s.previous === 空攻[3]) return 狂想;
  if (s.previous === 'dodgeSuccess') return '闪避反击';
  const last = s.previous === '切入' ? 0 : 普攻.indexOf(s.previous ?? '');
  return 普攻[(last + 1) % 普攻.length];
};

const 六链空攻ID: Record<number, number> = {
  1206006002: 1206006102,
  1206006007: 1206006017,
  1206006008: 1206006018,
  1206010100: 1206010110,
  1206010101: 1206010111,
  1206010102: 1206010112,
  1206010201: 1206010211,
  1206010301: 1206010311,
  1206020101: 1206020111,
  1206020102: 1206020112,
  1206020201: 1206020211,
  1206020301: 1206020311,
  1206030101: 1206030111,
  1206030201: 1206030211,
  1206505000: 1206505100,
};
const 三链归亡曲ID: Record<number, number> = {
  1206203001: 1206203011,
  1206203002: 1206203012,
  1206203005: 1206203015,
  1206203006: 1206203016,
};
const 一链增益: Buff = { source: 一链, stat: 'damageBonus', value: 0.2, maxStacks: 3, seconds: 5, scope: 'self' };
const groupHeal = (source: string) => ({ source, target: 'team' as const });

export const brant: CharacterModel = {
  id: 1206,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  passives: ['领航之焰', '迎海投火的决意'],
  passiveCooldowns: [],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  resources: { resonance: 175, [喝彩]: 100 },
  cooldownGroups: ['resonanceSkill', 二链],
  derivedStates: [...clearAir, 狂想窗口],
  actions,
  airborne,
  transfer: [
    { source: 延奏, stat: 'fusionAmplification', value: 0.2, seconds: 14, untilSwap: true },
    { source: 延奏, stat: 'amplification', damageType: 'resonanceSkill', value: 0.25, seconds: 14, untilSwap: true },
  ],
  coordinatedOutro: {
    source: 二链,
    sequenceMin: 2,
    trigger: 'skillHit',
    hitDamageType: 'basic',
    coordinated: false,
    node: 8,
    multiplier: () => 4.4,
    seconds: 20,
    count: 2,
    cooldown: 1,
  },
  validInitialState(s) {
    return (
      [...s.states].every(name => stateMarkers.includes(name)) &&
      空中段位.filter(name => s.states.has(name)).length <= 1 &&
      (!s.states.has(幕间掌声) || (airborne(s) && !空中段位.some(name => s.states.has(name)))) &&
      (airborne(s) || !空中段位.some(name => s.states.has(name))) &&
      !(airborne(s) && s.states.has(狂想窗口)) &&
      (s.active || !clearCombo.some(name => s.states.has(name)))
    );
  },
  resolve(s) {
    const combo = nextBasic(s);
    return {
      basicAttack: combo,
      heavyAttack: airborne(s) ? (长按[空段(s)] ?? 空攻[空段(s)]) : s.states.has(狂想窗口) ? 狂想 : 重击,
      resonanceSkill: full(s) ? 归亡曲 : airborne(s) ? 下落 : 战技,
      liberation: 解放,
      intro: 变奏,
      swapIn: '切入',
      swapOut: '切出',
      dodge: '闪避',
      jump: '起跳',
      land: '落地',
    };
  },
  check(id, s) {
    if (id === '起跳' && airborne(s)) return { type: 'airborne' };
    if (id === '落地' && !airborne(s)) return { type: 'grounded' };
    if (id === 狂想 && !s.states.has(狂想窗口)) return { type: 'not_applicable' };
    if (id === 重击 && airborne(s)) return { type: 'airborne' };
    if (id === 下落取消 && (!airborne(s) || 空段(s) !== 3 || full(s) || s.previous !== 空攻[2]))
      return { type: 'not_applicable' };
    if (
      id === 复接 &&
      !(s.previous === undefined && airborne(s) && 空段(s) === 3) &&
      !(s.states.has(狂想窗口) && (s.previous === 空攻[3] || s.previous === undefined))
    )
      return { type: 'not_applicable' };
    if (id === 归亡曲 && !full(s))
      return { type: 'insufficient_resource', resource: 喝彩, current: s.resources[喝彩].value, required: 100 };
  },
  modifiers(_action, s) {
    const aflame = s.states.has(燃焰);
    const excess = Math.max(0, Math.min(130, ((s.energyRegen ?? 1) - 1.5) * 100));
    return [
      { source: aflame ? '「我」的人生' : '戏中人生', stat: 'attackFlat', value: excess * (aflame ? 20 : 12) },
      ...(s.passives.has('迎海投火的决意')
        ? [{ source: '迎海投火的决意', stat: 'fusionBonus' as const, value: 0.15 }]
        : []),
    ];
  },
  adjustAction(action, s) {
    if (!action.damageType) return action;
    const aerial = 空攻序号(action.id) >= 0;
    const anchor = action.id === 归亡曲;
    if (!aerial && !anchor) return action;
    const hits =
      aerial && s.sequence >= 6
        ? action.hits.map(id => 六链空攻ID[id] ?? id)
        : anchor && s.sequence >= 3
          ? action.hits.map(id => 三链归亡曲ID[id] ?? id)
          : action.hits;
    return {
      ...action,
      hits: anchor && s.sequence >= 6 ? [...hits, 1206203007] : hits,
      ...(s.sequence >= 2 && { modifiers: [{ source: 二链, stat: 'critRate', value: 0.3 }] }),
    };
  },
  onHit(action, s, index) {
    const result: Support = {};
    const aerial = 空攻序号(action.id);
    if (s.sequence >= 1 && aerial >= 0 && aerial < 3 && index === action.hits.length - 3) result.buffs = [一链增益];
    // Gauge totals are credited at the last hit. Emit threshold healing at that same hit.
    if (index === action.hits.length - 1) {
      const gain = s.states.has(燃焰) ? (action.gainOnHitWhile?.gain ?? action.gainOnHit) : action.gainOnHit;
      if (gain) {
        const before = s.resources[喝彩].value;
        const after = Math.min(100, before + gain.amount);
        const count = Math.floor(after / 25) - Math.floor(before / 25);
        if (count) result.heals = Array.from({ length: count }, () => groupHeal('涛声喝彩'));
      }
    }
    return result;
  },
  onTuneBreak() {
    return { removeStates: clearCombo, states: [{ name: 空中 }] };
  },
  onDamage(type, s) {
    if (s.sequence >= 5 && type === 'basic')
      return { buffs: [{ source: 五链, stat: 'basicBonus', value: 0.15, seconds: 10, scope: 'self' }] };
    return {};
  },
  onCast(action, s) {
    if (action.id === 归亡曲 && s.sequence >= 4) return { heals: [groupHeal(归亡曲)] };
    return {};
  },
  onFinish(action, s) {
    const id = action.id;
    const aerial = 空攻序号(id);
    if (id === 变奏)
      return {
        removeStates: clearCombo,
        states: [{ name: 空中 }, { name: 幕间掌声 }],
        ...(s.sequence >= 1 && { buffs: [一链增益] }),
      };
    if (id === 解放) return { states: [{ name: 空中 }], removeStates: [狂想窗口], heals: [groupHeal(解放)] };
    if (id === 归亡曲) return { removeStates: [...clearCombo, 燃焰] };
    if (id === 下落取消 || id === 复接) {
      const stage = s.states.has(狂想窗口) ? 2 : 1;
      return { removeStates: clearCombo, states: [{ name: 空中 }, { name: 空中段位[stage] }] };
    }
    if (id === 战技 || id === '起跳' || id === '钩索')
      return { removeStates: id === '钩索' && airborne(s) ? [狂想窗口] : clearCombo, states: [{ name: 空中 }] };
    if (aerial >= 0) {
      const states = aerial < 3 ? [{ name: 空中 }, { name: 空中段位[aerial] }] : [{ name: 狂想窗口 }];
      return { removeStates: clearCombo, states };
    }
    if (id === '闪避' && airborne(s)) return {};
    if (id === 下落 || id === '落地' || action.swap === 'out') return { removeStates: clearCombo };
    if (id === 普攻[1] || id === 普攻[3]) return { states: [{ name: 狂想窗口 }] };
    return { removeStates: [狂想窗口] };
  },
};
