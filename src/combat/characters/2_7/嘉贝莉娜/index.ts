import type { Action, CharacterModel, Gain, HitCost, Modifier, State } from '../../../engine/model.ts';
import type { Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 罪火 = '罪火';
const 净炼火 = '净炼火';
const 余火 = '余火';
const 位格 = '恶魔位格';
const 永恒 = '永恒位格';
const 炼净 = '炼净';
const 内燃烧 = '内燃烧';
const 誓猎 = '誓猎';
const 食罪 = '食罪';
const 死运 = '死运既定';
const 记录 = '余火已响应·';
const 空中 = '空中';
const 扫射中 = '扫射中';
const 扫射中断 = '扫射中断';
const 滑步 = '地狱穿行';
const 滑步待用 = '地狱穿行待用';
const 闪反待用 = '闪避反击待用';
const 迫近 = '共鸣技能·迫近';
const 扬升 = '共鸣技能·恶翼扬升';
const 掠袭 = '共鸣技能·掠袭';
const 变奏 = '永火上膛';
const 延奏 = '驱猎逐烬';
const 普攻 = ['普攻第一段', '普攻第二段', '普攻第三段', '普攻第四段'];
const 炽天 = [
  '普攻·炽天猎杀第一段',
  '普攻·炽天猎杀第二段',
  '普攻·炽天猎杀第三段',
  '普攻·炽天猎杀第四段',
  '普攻·炽天猎杀第五段',
];
const 燧发 = ['重击·燧发杀戮第一段', '重击·燧发杀戮第二段', '重击·燧发杀戮第三段'];
const 炼羽 = ['重击·炼羽裁决第一段', '重击·炼羽裁决第二段', '重击·炼羽裁决第三段'];
const 下落 = ['空中攻击·枪弹暴雨·下落', '空中攻击·火狱暴雨·下落'];
const 扫射 = ['空中攻击·枪弹暴雨·扫射', '空中攻击·火狱暴雨·扫射'];
const 闪反 = ['闪避反击·血债将偿', '闪避反击·罪业当涤'];
const 普攻连段 = Array.from({ length: 5 }, (_, i) => `普攻接续第${i + 1}段`);
const 重击连段 = Array.from({ length: 3 }, (_, i) => `重击接续第${i + 1}段`);
const 连段 = [...普攻连段, ...重击连段, 滑步待用, 闪反待用];
const 退魔连段 = ['退魔接续第二段', '退魔接续第三段', '退魔接续第四段'];
const 尾击 = '炽天猎杀第五段·爆炸待命中';
const 起手 = `${炽天[4]}·起手`;
const 分类 = ['普攻', '炽天猎杀', '燧发杀戮', '炼羽裁决', '空中攻击', '闪避反击', 滑步, 迫近, 扬升, 炼净, 变奏];
const 间隔 = (category: string) => `${死运}·${category}`;
const gain = (resource: string, amount: number): Gain => ({ resource, amount });
const value = (s: State, name: string) => s.resources[name].value;
const inForm = (s: State) => s.states.has(位格);
const air = (s: State) => s.states.has(空中);
const repeat = (id: number, count: number) => Array<number>(count).fill(id);
const resourceEvidence =
  '日文Wiki ガルブレーナ 技能考察目测整段回路总量；BV1LFxrzRE5U 03:30–04:30、07:15–08:35；逐击分配估测';
type Attack = Extract<Action, { damageType: string }>;
function attack(
  id: string,
  input: Action['input'],
  node: number,
  damageType: Attack['damageType'],
  hits: number[],
  gauge?: readonly number[],
  consume = false,
): Attack {
  const estimate = { method: 'gauge_reading', source: resourceEvidence } as const;
  return {
    id,
    input,
    node,
    damageType,
    hits,
    ...(gauge &&
      !consume && {
        hitGains: Object.fromEntries(gauge.map((amount, index) => [index, { resource: 罪火, amount, estimate }])),
      }),
    ...(gauge &&
      consume && {
        hitCosts: Object.fromEntries(
          gauge.map((amount, index) => [
            index,
            {
              resource: 净炼火,
              amount,
              timing: 'after',
              requiresState: 位格,
              estimate,
            } satisfies HitCost,
          ]),
        ),
        selectionResource: 净炼火,
      }),
  };
}
const normal = [
  attack(普攻[0], 'basicAttack', 1, 'heavy', [1208001001], [5]),
  attack(普攻[1], 'basicAttack', 1, 'heavy', [1208002001, 1208002002, 1208002004], [5, 5, 9]),
  attack(普攻[2], 'basicAttack', 1, 'heavy', [1208003001, 1208003002, 1208003003, 1208003004], [5, 5, 5, 5]),
  attack(普攻[3], 'basicAttack', 1, 'echo', [1208004005], [15]),
];
const enhanced = [
  attack(炽天[0], 'basicAttack', 7, 'heavy', [12080110010], [5], true),
  attack(炽天[1], 'basicAttack', 7, 'heavy', [12080120010, 12080120020, 12080120030], [3, 3, 4], true),
  attack(炽天[2], 'basicAttack', 7, 'heavy', [...repeat(12080130010, 3), 12080130040], [5, 5, 5, 5], true),
  attack(炽天[3], 'basicAttack', 7, 'echo', [...repeat(12080140010, 3), 12080140020], [2, 2, 2, 4], true),
  attack(炽天[4], 'basicAttack', 7, 'echo', [12080040070, 12080049970], [10, 10], true),
];
const normalHeavy = [
  attack(燧发[0], 'heavyAttack', 1, 'heavy', [1208016001, 1208016003], [5, 5]),
  attack(燧发[1], 'heavyAttack', 1, 'heavy', repeat(1208016002, 2), [7, 7]),
  attack(燧发[2], 'heavyAttack', 1, 'echo', [...repeat(1208016007, 3), 1208016008], [2, 2, 2, 13]),
].map(a => ({ ...a, staminaCost: 10 }));
const enhancedHeavy = [
  attack(炼羽[0], 'heavyAttack', 7, 'heavy', [12080160190, 12080160100], [5, 5], true),
  attack(炼羽[1], 'heavyAttack', 7, 'heavy', repeat(12080160110, 2), [5, 5], true),
  attack(炼羽[2], 'heavyAttack', 7, 'echo', [...repeat(12080160130, 3), 12080160090], [2, 2, 2, 8], true),
].map(a => ({ ...a, staminaCost: 10 }));
const 取消 = [enhanced[1], enhanced[2], enhanced[3]].flatMap(a =>
  a.hits.slice(1).map(
    (_, index): Attack => ({
      ...a,
      id: `${a.id}·前${index + 1}击取消`,
      hits: a.hits.slice(0, index + 1),
      hitCosts: Object.fromEntries(Object.entries(a.hitCosts ?? {}).filter(([i]) => Number(i) <= index)),
      explicitVariant: true,
    }),
  ),
);
const sweep = (form: boolean): Attack => {
  const id = form ? 12080080110 : 1208008001;
  return {
    ...attack(扫射[Number(form)], 'heavyAttack', form ? 7 : 1, 'heavy', repeat(id, 1)),
    staminaCost: 5,
    staminaPerExtraHit: 5,
    hold: { min: 1, max: 24, damageId: id, finisherHits: 0, defaultHits: 1, onExhaustion: 'basicAttack' },
    ...(form
      ? {
          hitCosts: Object.fromEntries(
            Array.from({ length: 24 }, (_, i) => [
              i,
              {
                resource: 净炼火,
                amount: 25 / 6,
                timing: 'after',
                requiresState: 位格,
                estimate: { method: 'gauge_reading', source: '日文Wiki目测约6秒耗尽100；按每秒4击估测' },
              } satisfies HitCost,
            ]),
          ),
          selectionResource: 净炼火,
        }
      : {
          hitGains: Object.fromEntries(
            Array.from({ length: 24 }, (_, i) => [
              i,
              {
                resource: 罪火,
                amount: 4,
                estimate: { method: 'gauge_reading', source: '鱼头空中扫射攒能较快；按每秒4击及普通空中攻击总量估测' },
              },
            ]),
          ),
        }),
  };
};
const actions: Action[] = [
  ...normal,
  ...enhanced,
  ...normalHeavy,
  ...enhancedHeavy,
  ...取消,
  { ...attack(起手, 'basicAttack', 7, 'echo', [12080040070], [10], true), explicitVariant: true },
  { ...attack(下落[0], 'basicAttack', 1, 'heavy', [1208008003], [12]), staminaCost: 30 },
  { ...attack(下落[1], 'basicAttack', 7, 'heavy', [12080080130], [12], true), staminaCost: 30 },
  sweep(false),
  sweep(true),
  { ...attack(闪反[0], 'basicAttack', 1, 'heavy', [1208003011, 1208003012, 1208003013, 1208003014]), counter: true },
  {
    ...attack(闪反[1], 'basicAttack', 7, 'heavy', [...repeat(12080130110, 3), 12080130140], [5, 5, 5, 5], true),
    counter: true,
  },
  {
    ...attack(迫近, 'resonanceSkill', 2, 'heavy', [12080070010, 12080070020], [3, 7]),
    cooldown: 迫近,
    cooldownSeconds: 5,
    selectionResource: 罪火,
  },
  {
    ...attack(扬升, 'resonanceSkill', 2, 'heavy', [12081010020, 12081010030]),
    cooldown: 扬升,
    cooldownSeconds: 13,
    cost: gain(罪火, 100),
    gain: gain(净炼火, 100),
    selectionResource: 罪火,
  },
  {
    ...attack(掠袭, 'resonanceSkill', 7, 'heavy', [120800701101, 120800703201], [3, 7], true),
    cooldown: 迫近,
    cooldownSeconds: 5,
  },
  {
    ...attack(炼净, 'liberation', 3, 'echo', [12083020020, ...repeat(12083020030, 11)]),
    cooldown: 炼净,
    cooldownSeconds: 25,
    cost: gain('resonance', 125),
  },
  { id: 滑步, input: 'dodge', node: 7, damageType: 'basic', hits: [], fixedDamage: 666, staminaCost: 20 },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '切入', input: 'swapIn', swap: 'in', hits: [] },
  { id: '空中切入', input: 'swapIn', swap: 'in', explicitVariant: true, hits: [] },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { ...attack(变奏, 'intro', 6, 'intro', [1208401001], [10]), swap: 'in' },
  {
    id: 延奏,
    input: 'swapOut',
    swap: 'out',
    handover: true,
    explicitVariant: true,
    hits: [],
    outro: {
      node: 8,
      count: 3,
      attackMultiplier: 0.795,
      damageId: 1208007003,
      extraHit: { attackMultiplier: 5.565, damageId: 1208007004 },
    },
  },
];
const enhancedNames = [
  ...炽天,
  ...炼羽,
  ...下落.slice(1),
  ...扫射.slice(1),
  闪反[1],
  掠袭,
  起手,
  ...取消.map(a => a.id),
];
function nextIndex(s: State, marks: string[]) {
  const index = marks.findIndex(name => s.states.has(name));
  return Math.max(index, 0);
}
function basic(s: State) {
  const form = Number(inForm(s));
  if (air(s)) return 下落[form];
  if (s.states.has(闪反待用)) return 闪反[form];
  const list = form ? 炽天 : 普攻;
  return list[Math.min(nextIndex(s, 普攻连段), list.length - 1)];
}
function heavy(s: State) {
  if (air(s)) return 扫射[Number(inForm(s))];
  return (inForm(s) ? 炼羽 : 燧发)[nextIndex(s, 重击连段)];
}
function category(id: string) {
  if (id.startsWith('普攻·炽天猎杀')) return '炽天猎杀';
  if (id.startsWith('普攻')) return '普攻';
  if (id.startsWith('重击·燧发杀戮')) return '燧发杀戮';
  if (id.startsWith('重击·炼羽裁决')) return '炼羽裁决';
  if (id.startsWith('空中攻击')) return '空中攻击';
  if (id.startsWith('闪避反击')) return '闪避反击';
  if (id === 掠袭) return 迫近;
  if (分类.includes(id)) return id;
}
function echoCast(name: string, s: State): Support {
  const marker = 记录 + name;
  return {
    ...(!inForm(s) &&
      !s.states.has(marker) && {
        gains: [gain(余火, 8)],
        states: [{ name: marker }],
      }),
    ...(s.sequence >= 4 && {
      buffs: [{ source: '四链·承负无薪孤惧苦火', stat: 'damageBonus', value: 0.2, seconds: 20, scope: 'team' }],
    }),
  };
}
function leaveForm(s: State): Support {
  return {
    removeStates: [位格, 永恒, ...连段, ...退魔连段, ...[...s.states].filter(name => name.startsWith(记录))],
    costs: [gain(余火, value(s, 余火)), gain(净炼火, value(s, 净炼火))],
  };
}
const next = (index: number, heavyIndex?: number) => ({
  removeStates: [...连段, ...退魔连段],
  states: [
    { name: 普攻连段[index] },
    ...(heavyIndex !== undefined ? [{ name: 重击连段[heavyIndex] }] : []),
    { name: 滑步待用 },
  ],
});
export const galbrena: CharacterModel = {
  id: 1208,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  actions,
  modeledSequences: [1, 2, 3, 4, 5, 6],
  resources: { resonance: 125, [罪火]: 100, [净炼火]: 100, [余火]: 40, [死运]: 4 },
  passives: [誓猎, 食罪],
  passiveCooldowns: 分类.map(间隔),
  derivedStates: [尾击, 永恒],
  isDerivedState: name => name.startsWith(记录),
  validInitialState(s) {
    const observedEchoes = [...s.states].filter(name => name.startsWith(记录));
    return (
      [...s.states].every(
        name =>
          [位格, 永恒, 炼净, 空中, 扫射中, 扫射中断, 死运, ...连段, ...退魔连段].includes(name) ||
          name.startsWith(记录),
      ) &&
      observedEchoes.every(name => name.length > 记录.length) &&
      value(s, 余火) >= Math.min(40, observedEchoes.length * 8) &&
      (inForm(s) ? value(s, 罪火) === 0 && value(s, 净炼火) > 0 : value(s, 净炼火) === 0) &&
      (!s.states.has(永恒) || (inForm(s) && s.sequence >= 6)) &&
      (!s.states.has(扫射中) || (air(s) && !s.states.has(扫射中断))) &&
      (!s.states.has(扫射中断) || air(s)) &&
      s.states.has(死运) === value(s, 死运) > 0 &&
      Number.isInteger(value(s, 死运)) &&
      普攻连段.filter(mark => s.states.has(mark)).length <= 1 &&
      重击连段.filter(mark => s.states.has(mark)).length <= 1
    );
  },
  airborne: air,
  resolve(s) {
    return {
      basicAttack: basic(s),
      heavyAttack: heavy(s),
      resonanceSkill: inForm(s) ? 掠袭 : value(s, 罪火) >= 100 ? 扬升 : 迫近,
      liberation: 炼净,
      dodge: !air(s) && s.states.has(滑步待用) ? 滑步 : '闪避',
      jump: '起跳',
      land: '落地',
      swapIn: '切入',
      swapOut: '切出',
      intro: 变奏,
    };
  },
  check(id, s) {
    if (id === 扬升 && value(s, 罪火) < 100)
      return { type: 'insufficient_resource', resource: 罪火, current: value(s, 罪火), required: 100 };
    if ([迫近, 掠袭, 扬升, '起跳', 滑步].includes(id) && air(s)) return { type: 'airborne' };
    if (id === '落地' && !air(s)) return { type: 'grounded' };
    if (扫射.includes(id) && s.states.has(扫射中断)) return { type: 'pending_state', state: 扫射中断 };
    if (id === 起手 && (basic(s) !== 炽天[4] || s.states.has(尾击))) return { type: 'not_applicable' };
    if (id === 炽天[4] && s.states.has(尾击)) return { type: 'pending_state', state: 尾击 };
    if (取消.some(a => a.id === id) && !id.startsWith(`${basic(s)}·`)) return { type: 'not_applicable' };
  },
  adjustAction(a, s) {
    if (a.id === 变奏 && inForm(s) && a.damageType) return { ...a, hitGains: undefined };
    if (下落.includes(a.id) && s.states.has(扫射中)) return { ...a, staminaCostAllowExhaustion: true };
    return a;
  },
  onEchoCast(s, cast) {
    const effect = echoCast(cast.action, s);
    if (air(s) && s.states.has(扫射中)) {
      effect.states = [...(effect.states ?? []), { name: 扫射中断 }];
      effect.removeStates = [扫射中];
    }
    return effect;
  },
  onAllyCast(cast, s) {
    if (cast.echoCast) return echoCast(cast.action, s);
  },
  clearStatesOnEcho: [...连段, ...退魔连段, 扫射中],
  onEchoFinish(airborne) {
    return airborne ? { states: [{ name: 空中 }] } : { removeStates: [空中, 扫射中断] };
  },
  onTuneBreak() {
    return { removeStates: [...连段, ...退魔连段] };
  },
  onDodgeSuccess(s) {
    if (!air(s)) return { states: [{ name: 闪反待用 }], removeStates: [滑步待用] };
  },
  onDamageTaken(s) {
    if (air(s) && s.states.has(扫射中) && !(s.sequence >= 1 && inForm(s)))
      return { removeStates: [扫射中], states: [{ name: 扫射中断 }] };
    return {};
  },
  onCast(a, s) {
    const effect: Support = {};
    if ([变奏, 滑步, 炽天[3], 迫近, 扬升, 掠袭].includes(a.id) || a.id.startsWith(`${炽天[3]}·`))
      effect.buffs = [
        { source: 内燃烧, stat: 'attackPercent', value: s.sequence >= 2 ? 0.9 : 0.2, scope: 'self', seconds: 4 },
      ];
    if (a.id === 扬升) effect.states = [{ name: 位格, seconds: 50 }, ...(s.sequence >= 6 ? [{ name: 永恒 }] : [])];
    if (a.id === 炼净) effect.states = [{ name: 炼净, seconds: 14 }];
    if (s.passives.has(食罪) && [普攻[3], 炽天[4], 起手, 燧发[2], 炼羽[2]].includes(a.id)) effect.staminaGain = 10;
    return effect;
  },
  onHit(a, s) {
    const effect: Support = {};
    const type = category(a.id);
    if (s.passives.has(誓猎) && type && !s.cooldowns.has(间隔(type))) {
      effect.gains = [gain(死运, 1)];
      effect.states = [{ name: 死运, seconds: 5.5 }];
      effect.cooldowns = [{ group: 间隔(type), seconds: 5 }];
    }
    if (inForm(s) && value(s, 净炼火) === 0) {
      const end = leaveForm(s);
      effect.removeStates = end.removeStates;
      effect.costs = end.costs;
    }
    return effect;
  },
  onExpiryEffect(name, s) {
    if (name === 位格) return leaveForm(s);
    if (name === 死运) return { costs: [gain(死运, value(s, 死运))] };
  },
  onFinish(a, s) {
    const id = a.id;
    if (id === 滑步) {
      const stage = 退魔连段.findIndex(mark => s.states.has(mark));
      return { removeStates: [滑步待用, ...退魔连段], ...(stage >= 0 && { states: [{ name: 普攻连段[stage + 1] }] }) };
    }
    if (id === '起跳') return { removeStates: 连段, states: [{ name: 空中 }] };
    if (id === '落地' || a.swap) {
      const effect: Support = { removeStates: [...连段, ...退魔连段, 空中, 扫射中, 扫射中断] };
      if (id === 变奏) effect.states = next(1, 1).states;
      if (id === '空中切入') effect.states = [{ name: 空中 }];
      return effect;
    }
    if (id === '闪避')
      return {
        removeStates: [...连段, ...退魔连段, 扫射中],
        ...(air(s) && s.states.has(扫射中) && { states: [{ name: 扫射中断 }] }),
      };
    if ([迫近, 掠袭].includes(id)) return { removeStates: 连段, states: [{ name: 空中 }] };
    if (id === 扬升 || id === 炼净) return { ...next(1), removeStates: [...连段, ...退魔连段, 空中, 扫射中, 扫射中断] };
    if (扫射.includes(id)) return { states: [{ name: 扫射中 }] };
    if (下落.includes(id)) return { ...next(2), removeStates: [...连段, ...退魔连段, 空中, 扫射中, 扫射中断] };
    if (闪反.includes(id)) return next(3);
    const en = enhancedNames.includes(id);
    const base = id.split('·前')[0].replace('·起手', '');
    const n = (en ? 炽天 : 普攻).indexOf(base);
    const h = (en ? 炼羽 : 燧发).indexOf(base);
    if (en && !inForm(s)) {
      const stage = n >= 0 ? Math.min(n === 4 ? 2 : n + 1, 3) : h === 0 ? 1 : 2;
      return {
        removeStates: [...连段, ...退魔连段],
        states: [{ name: 滑步待用 }, { name: 退魔连段[stage - 1] }, ...(id === 起手 ? [{ name: 尾击 }] : [])],
      };
    }
    if (n >= 0) {
      const effect = next(en ? (n === 4 ? 2 : n + 1) : n === 3 ? 1 : n + 1);
      if (id === 起手) effect.states.push({ name: 尾击 });
      return effect;
    }
    if (h >= 0) return next(h === 0 ? 1 : 2, (h + 1) % 3);
    return {};
  },
  delayedAttack: {
    state: 尾击,
    tick(s) {
      if (!s.states.has(尾击)) return;
      return { action: 炽天[4], fromHit: 1, effect: { removeStates: [尾击] } };
    },
  },
  hitRateScale(a, s) {
    let multiplier = 1;
    if (a.id === 炼净 && s.sequence >= 3) multiplier *= 2.3;
    if ([迫近, 扬升, 掠袭].includes(a.id) && s.sequence >= 5) multiplier *= 2.5;
    if (inForm(s) && enhancedNames.includes(a.id) && a.id !== 掠袭) {
      if (s.states.has(炼净)) multiplier *= 1.85;
      if (s.sequence >= 6) multiplier *= 1.6;
    }
    return multiplier === 1 ? undefined : { multiplier, confidence: 'confirmed' };
  },
  modifiers(a, s) {
    const modifiers: Modifier[] = [];
    if (s.passives.has(誓猎) && value(s, 死运) && (a.node !== undefined || a.damageType === undefined))
      modifiers.push({ source: 死运, stat: 'amplification', value: value(s, 死运) * 0.05 });
    // Node 7 also contains the fixed slide, for which the engine deliberately ignores modifiers.
    if (inForm(s) && a.node === 7 && value(s, 余火) > 0) {
      const ember = value(s, 余火);
      modifiers.push({ source: 余火, stat: 'independentMultiplier', value: 1 + ember * 0.015 });
      if (s.sequence >= 1) modifiers.push({ source: '一链', stat: 'critDamage', value: ember * 0.02 });
      if (s.sequence >= 6) modifiers.push({ source: '六链', stat: 'fusionAmplification', value: ember * 0.00875 });
    }
    return modifiers;
  },
};
