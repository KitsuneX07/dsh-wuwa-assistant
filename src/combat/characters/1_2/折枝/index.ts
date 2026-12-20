import type { Action, CharacterModel, Gain, State } from '../../../engine/model.ts';
import type { Buff, FollowUp, Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 普攻 = ['普攻1', '普攻2', '普攻3'];
const 空攻 = ['空中攻击1', '空中攻击2'];
const 战技 = '以形写神';
const 长按 = '以形写神·长按';
const 空中战技 = '以形写神·空中';
const 构形 = '重击·构形';
const 短按构形 = '构形·短按可用';
const 长按构形 = '构形·长按可用';
const 神来 = '神来之笔';
const 极意神来 = '极意·神来之笔';
const 解放 = '虚实境趣';
const 墨鹤 = '墨鹤';
const 窗口 = '墨鹤·召唤窗口';
const 触发间隔 = '墨鹤·触发间隔';
const 召唤间隔 = '墨鹤·召唤间隔';
const 空中 = '空中';
const 空闪已用 = '空中闪避已用';
const 极意 = '极意';
const 鹤影 = ['鹤影·左', '鹤影·中', '鹤影·右'];
const 空中鹤影 = 鹤影.map(name => `${name}·空中`);
const 进度 = ['普攻进度1', '普攻进度2', '普攻进度3'];
const 重复 = (id: number, count: number) => Array<number>(count).fill(id);
const 灵韵 = (amount: number): Gain => ({ resource: '灵韵', amount });
const estimate = (amount: number): Gain => ({
  ...灵韵(amount),
  estimate: { source: 'Nanoka 3.8 常态攻击回复规则；按普攻回能比例估测', method: 'provisional_circuit' },
});
const 攻击 = [[110500101, 110500102], [110500203, ...重复(110500204, 4)], [110500302]];
const 基础战技 = [战技, 长按, 空中战技];
const 派生战技 = [神来, 极意神来];
const 派生类型 = (id: string) => 派生战技.find(name => id === name || id.startsWith(`${name}·鹤影·`));
const 长按可用 = (state: State) =>
  state.states.has(空中) || state.previous === 'dodgeSuccess' || state.states.has(长按构形);
const 构形条件 = (state: State) => 长按可用(state) || state.states.has(短按构形);
const 存在 = (s: State, name: string) => s.states.has(name) || s.states.has(`${name}·空中`);
const 当前鹤 = (s: State) => 鹤影.find(name => 存在(s, name));
const 目标鹤 = (s: State, id: string) => 鹤影.find(name => id.endsWith(name)) ?? 当前鹤(s);
const 招式: Action[] = [
  ...普攻.map(
    (id, i): Action => ({
      id,
      input: 'basicAttack',
      node: 1,
      damageType: 'basic',
      hits: 攻击[i],
      gainPerHit: 灵韵([5, 3, 25][i]),
    }),
  ),
  {
    id: '重击',
    input: 'heavyAttack',
    node: 1,
    damageType: 'heavy',
    hits: [110501101],
    staminaCost: 20,
    gainOnHit: estimate(15),
  },
  {
    id: 空攻[0],
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    hits: [110500703, ...重复(110500704, 4)],
    staminaCost: 5,
    gainOnHit: estimate(15),
  },
  {
    id: 空攻[1],
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    hits: [110500402],
    staminaCost: 25,
    gainOnHit: estimate(15),
  },
  {
    id: '闪避反击',
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    hits: [110500503, ...重复(110500504, 4)],
    gainOnHit: estimate(20),
    counter: true,
  },
  ...基础战技.map(
    (id, i): Action => ({
      id,
      input: 'resonanceSkill',
      node: 2,
      damageType: 'resonanceSkill',
      hits: i === 0 ? [110510101, 110510102, 110510103] : [110510201, 110510202, 110510203],
      cooldown: 战技,
      cooldownSeconds: 6,
      ...(i === 1 && { explicitVariant: true }),
      selectionResource: '灵韵',
    }),
  ),
  {
    id: 构形,
    input: 'heavyAttack',
    explicitVariant: true,
    node: 7,
    damageType: 'heavy',
    hits: [110501201, 110501202, 110501203],
    staminaCost: 15,
    selectionResource: '灵韵',
  },
  { id: 神来, input: 'resonanceSkill', node: 7, damageType: 'basic', hits: [110511002] },
  { id: 极意神来, input: 'resonanceSkill', node: 7, damageType: 'basic', hits: 重复(110511210, 3) },
  ...派生战技.flatMap(id =>
    鹤影.map(
      (crane): Action => ({
        id: `${id}·${crane}`,
        input: 'resonanceSkill',
        explicitVariant: true,
        node: 7,
        damageType: 'basic',
        hits: id === 神来 ? [110511002] : 重复(110511210, 3),
      }),
    ),
  ),
  {
    id: 解放,
    input: 'liberation',
    hits: [],
    cost: { resource: 'resonance', amount: 125 },
    cooldown: 解放,
    cooldownSeconds: 25,
  },
  {
    id: '柔翰生辉',
    input: 'intro',
    swap: 'in',
    node: 6,
    damageType: 'intro',
    hits: 重复(110503004, 3),
    gain: 灵韵(45),
  },
  { id: '切入', input: 'swapIn', swap: 'in', node: 1, damageType: 'basic', hits: 攻击[0], gainOnHit: estimate(10) },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: '提白', input: 'swapOut', swap: 'out', handover: true, explicitVariant: true, hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '空中闪避', input: 'dodge', hits: [], staminaCost: 20 },
];
const buff = (source: string, stat: Buff['stat'], value: number, seconds: number, maxStacks?: number): Buff => ({
  source,
  stat,
  value,
  seconds,
  scope: 'self',
  ...(maxStacks && { maxStacks }),
});
const 上限 = (s: State) => s.resources.墨鹤次数.max;
const 墨鹤伤害 = (damageId: number): FollowUp => ({
  source: 墨鹤,
  node: 3,
  damageType: 'basic',
  damageId,
  coordinated: true,
  hitEnergy: true,
});
export const zhezhi: CharacterModel = {
  id: 1105,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  actions: 招式,
  resources: { 灵韵: 90, 极意: 2, 墨鹤次数: 27, 墨鹤待召: 3, resonance: 125 },
  resourceMax: (resource, sequence) => (resource === '墨鹤次数' ? (sequence >= 2 ? 27 : 21) : undefined),
  passives: ['挥毫', '点睛'],
  passiveCooldowns: [],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  cooldownGroups: [战技, 解放, 触发间隔, 召唤间隔],
  airborne: s => s.states.has(空中),
  validInitialState(s) {
    return (
      [...s.states].every(name =>
        [空中, 空闪已用, 极意, 解放, 窗口, 短按构形, 长按构形, ...鹤影, ...空中鹤影, ...进度].includes(name),
      ) &&
      ['灵韵', '极意', '墨鹤次数', '墨鹤待召'].every(k => Number.isInteger(s.resources[k].value)) &&
      !(s.states.has(短按构形) && s.states.has(长按构形)) &&
      (!s.states.has(空闪已用) || s.states.has(空中)) &&
      s.states.has(极意) === s.resources.极意.value > 0 &&
      s.states.has(窗口) === s.resources.墨鹤待召.value > 0 &&
      (!s.states.has(窗口) || s.states.has(解放)) &&
      (!s.states.has(解放) || s.resources.墨鹤次数.value < 上限(s)) &&
      鹤影.every((name, i) => !(s.states.has(name) && s.states.has(空中鹤影[i]))) &&
      进度.filter(name => s.states.has(name)).length <= 1
    );
  },
  resolve(s) {
    const air = s.states.has(空中);
    const n = 进度.findIndex(name => s.states.has(name)) + 1;
    return {
      basicAttack: s.states.has(短按构形)
        ? 构形
        : air
          ? s.previous === 空攻[0]
            ? 空攻[1]
            : 空攻[0]
          : s.previous === 'dodgeSuccess'
            ? '闪避反击'
            : 普攻[n % 3],
      heavyAttack: 长按可用(s) ? 构形 : '重击',
      resonanceSkill: 当前鹤(s) ? (s.resources.极意.value === 2 ? 极意神来 : 神来) : air ? 空中战技 : 战技,
      liberation: 解放,
      jump: '起跳',
      land: '落地',
      dodge: air ? '空中闪避' : '闪避',
      intro: '柔翰生辉',
      swapIn: '切入',
      swapOut: '切出',
    };
  },
  check(id, s) {
    const variant = 派生类型(id);
    if (variant && variant !== id) {
      const crane = 目标鹤(s, id);
      if (!crane || !存在(s, crane)) return { type: 'not_applicable' };
      const required = s.resources.极意.value === 2 ? 极意神来 : 神来;
      if (variant !== required) return { type: 'replaced', by: required };
    }
    if (id === '空中闪避' && s.states.has(空闪已用)) return { type: 'not_applicable' };
    if (id === '落地' && !s.states.has(空中)) return { type: 'grounded' };
    if ((id === '起跳' || id === 长按) && s.states.has(空中)) return { type: 'airborne' };
    if (id === 长按 && 当前鹤(s)) return { type: 'replaced', by: s.resources.极意.value === 2 ? 极意神来 : 神来 };
    if (id === 构形 && !构形条件(s)) return { type: 'not_applicable' };
  },
  adjustAction(a, s) {
    if (基础战技.includes(a.id) && s.resources.灵韵.value >= 60) return { ...a, cost: 灵韵(60) };
    if (a.id === 构形 && s.resources.灵韵.value >= 30) return { ...a, cost: 灵韵(30) };
    const crane = 目标鹤(s, a.id);
    if (派生类型(a.id) === 神来 && crane && s.states.has(`${crane}·空中`))
      return { ...a, node: 7, damageType: 'basic', hits: [110511102] };
    return a;
  },
  onCast(a, s) {
    const effect: Support = {};
    const id = a.id;
    const air = s.states.has(空中);
    if (基础战技.includes(id) && a.cost) {
      const aerial = air || id === 长按;
      effect.removeStates = [鹤影[0], 鹤影[2], 空中鹤影[0], 空中鹤影[2]];
      effect.states = [0, 2].map(i => ({ name: (aerial ? 空中鹤影 : 鹤影)[i], seconds: 15 }));
    }
    if (id === 构形 && a.cost) {
      effect.removeStates = [鹤影[1], 空中鹤影[1]];
      effect.states = [{ name: air ? 空中鹤影[1] : 鹤影[1], seconds: 15 }];
    }
    const crane = 派生类型(id) && 目标鹤(s, id);
    if (crane) {
      const aerial = s.states.has(`${crane}·空中`);
      effect.removeStates = [crane, `${crane}·空中`, 空中, 空闪已用, ...进度];
      effect.states = aerial ? [{ name: 空中 }] : [];
      if (派生类型(id) === 神来) {
        effect.gains = [{ resource: 极意, amount: 1 }];
        effect.states.push({ name: 极意, seconds: 8 });
      } else {
        effect.removeStates = [...effect.removeStates, 极意];
        effect.costs = [{ resource: 极意, amount: 2 }];
        effect.buffs = [buff(极意神来, 'basicBonus', 0.18, 27)];
        if (s.sequence >= 1) {
          effect.resonance = 15;
          effect.resonanceSource = '骨法用笔';
          effect.buffs = [...effect.buffs, buff('骨法用笔', 'critRate', 0.1, 27)];
        }
      }
      if (s.passives.has('挥毫')) effect.buffs = [...(effect.buffs ?? []), buff('挥毫', 'attackPercent', 0.06, 27, 3)];
    }
    if (s.sequence >= 3 && (基础战技.includes(id) || 派生类型(id) !== undefined))
      effect.buffs = [...(effect.buffs ?? []), buff('应物象形', 'attackPercent', 0.15, 27, 3)];
    if (id === 解放) {
      effect.removeStates = [窗口];
      effect.costs = [
        { resource: '墨鹤次数', amount: s.resources.墨鹤次数.value },
        { resource: '墨鹤待召', amount: s.resources.墨鹤待召.value },
      ];
      effect.states = [{ name: 解放, seconds: 30 }];
      if (s.sequence >= 4) effect.buffs = [{ ...buff('随类赋彩', 'attackPercent', 0.2, 30), scope: 'team' }];
    }
    if (id === '起跳') effect.states = [{ name: 空中 }];
    if (id === '空中闪避') effect.states = [{ name: 空闪已用 }];
    if (id === '落地' || id === 空攻[1] || a.swap)
      effect.removeStates = [...(effect.removeStates ?? []), 空中, 空闪已用, ...进度];
    if (普攻.includes(id) || id === '切入') {
      effect.removeStates = [...进度, ...(effect.removeStates ?? [])];
      effect.states = [{ name: 进度[id === '切入' ? 0 : 普攻.indexOf(id)] }];
    }
    effect.removeStates = [...(effect.removeStates ?? []), 短按构形, 长按构形];
    if (基础战技.includes(id)) effect.states = [...(effect.states ?? []), { name: 短按构形 }];
    if (id === 普攻[2] || 派生类型(id)) effect.states = [...(effect.states ?? []), { name: 长按构形 }];
    return effect;
  },
  onComplete(a, s) {
    return 派生类型(a.id) !== undefined && s.sequence >= 6
      ? [{ source: '传移摹写', node: 7, damageType: 'basic', damageId: 110504202 }]
      : [];
  },
  onActiveDamage(s) {
    if (!s.states.has(解放) || s.cooldowns.has(触发间隔)) return;
    return {
      gains: s.resources.墨鹤待召.value < 3 ? [{ resource: '墨鹤待召', amount: 3 - s.resources.墨鹤待召.value }] : [],
      states: [{ name: 窗口, seconds: 3 }],
      cooldowns: [{ group: 触发间隔, seconds: 1 }],
    };
  },
  delayedAttack: {
    state: 墨鹤,
    tick(s) {
      if (
        !s.states.has(解放) ||
        !s.states.has(窗口) ||
        s.cooldowns.has(召唤间隔) ||
        !s.resources.墨鹤待召.value ||
        s.resources.墨鹤次数.value >= 上限(s)
      )
        return;
      const count = s.resources.墨鹤次数.value + 1;
      const hits = [墨鹤伤害(110504002)];
      if (s.sequence >= 5 && count % 3 === 0) hits.push(墨鹤伤害(110504102));
      const finish = count === 上限(s);
      return {
        hits,
        effect: {
          gains: [{ resource: '墨鹤次数', amount: 1 }],
          costs: [{ resource: '墨鹤待召', amount: finish ? s.resources.墨鹤待召.value : 1 }],
          cooldowns: [{ group: 召唤间隔, seconds: 1 }],
          removeStates: [...(finish ? [解放] : []), ...(finish || s.resources.墨鹤待召.value === 1 ? [窗口] : [])],
        },
      };
    },
  },
  onExpiryEffect(name, s) {
    if (name === 空中) return { removeStates: [空闪已用] };
    if (name === 极意) return { costs: [{ resource: 极意, amount: s.resources.极意.value }] };
    if (name === 解放 || name === 窗口)
      return { removeStates: [窗口], costs: [{ resource: '墨鹤待召', amount: s.resources.墨鹤待召.value }] };
  },
  handoverEnergy: { passive: '点睛', amount: 15 },
  transfer: [
    { source: '提白', stat: 'glacioAmplification', value: 0.2, seconds: 14, untilSwap: true },
    { source: '提白', stat: 'amplification', damageType: 'resonanceSkill', value: 0.25, seconds: 14, untilSwap: true },
  ],
};
