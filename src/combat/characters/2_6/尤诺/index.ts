import type { Action, CharacterModel, Gain, State } from '../../../engine/model.ts';
import type { Buff, Healing, Support } from '../../../engine/support.ts';
import { healRates, hitEnergy } from './data.ts';

const 灵性 = '灵性',
  次数 = '越限的弦引次数';
const 月相 = '月相流转',
  弦月 = '月相流转·弦月',
  新月 = '月相流转·新月',
  空中 = '空中';
const 派生 = '告终的喧响待用',
  闪反待用 = '闪避反击待用';
const 领域 = '满月领域',
  周期治疗 = '满月领域·周期治疗',
  周期回能 = '满月领域·周期回能';
const 祝颂 = '苍白死光的祝颂',
  祝颂间隔 = '苍白死光的祝颂·触发间隔';
const 盈昇 = '盈昇',
  新衍 = '新衍';
const 环 = ['月环·普攻第一段', '月环·普攻第二段', '月环·普攻第三段'];
const 弓 = ['月弓·普攻第一段', '月弓·普攻第二段', '月弓·普攻第三段'];
const 连段 = ['普攻第一段已用', '普攻第二段已用'];
const 窗口 = [...连段, 闪反待用];
const 环闪 = '月环·闪避反击',
  弓闪 = '月弓·闪避反击',
  下落 = '空中攻击';
const 原初 = '原初的律动',
  告终 = '告终的喧响',
  未终 = '未终的喧响',
  越限 = '越限的弦引';
const 喧响冷却 = '告终与未终的喧响',
  解放 = '溺失月海';
const 流变弓 = '重击·流变·月弓',
  流变环 = '重击·流变·月环';
const 完满 = '重击·至臻的完满',
  完满起手 = '重击·至臻的完满·起手',
  完满待命中 = '至臻的完满待命中';
const 退出月相 = '长按跳跃·退出月相流转';
const 变奏 = '照我以显',
  延奏 = '晦渡为明';
const 一链 = '圆与缺，皆替金枝镀色',
  三链 = '我痛饮他者的遗忘',
  四链 = '任雨季栖息于眼眸',
  五链 = '万千次虚掷的注视';
const has = (s: State, name: string) => s.states.has(name);
const value = (s: State, resource: string) => s.resources[resource].value;
const air = (s: State) => has(s, 空中);
const gain = (resource: string, amount: number): Gain => ({ resource, amount });
const repeat = (id: number, count: number) => Array<number>(count).fill(id);
type Attack = Extract<Action, { damageType: string }>;
function attack(
  id: string,
  input: Action['input'],
  node: number,
  damageType: Attack['damageType'],
  hits: number[],
): Attack {
  return { id, input, node, damageType, hits };
}
const 估测来源 = '日文Wiki ユーノ 共鳴回路：月环段总量；BV139p1zWEPD 05:37–06:08；按相近命中倍率均分，余量分配至末击';
function ring(a: Attack, total: number): Attack {
  const amount = Math.floor(total / a.hits.length);
  return {
    ...a,
    hitGainsWhile: {
      state: 弦月,
      gains: Object.fromEntries(
        a.hits.map((_, i) => [
          i,
          {
            resource: 灵性,
            amount: i === a.hits.length - 1 ? total - amount * i : amount,
            ...(a.hits.length > 1 && { estimate: { source: 估测来源, method: 'split_combo_total' as const } }),
          },
        ]),
      ),
    },
  };
}
const rings = [
  ring(attack(环[0], 'basicAttack', 1, 'basic', [1410001001]), 5),
  ring(attack(环[1], 'basicAttack', 1, 'basic', [1410002001, 1410002002, 1410002003]), 10),
  ring(attack(环[2], 'basicAttack', 1, 'basic', [1410003001, 1410003003, 1410003004]), 20),
];
const bows = [
  attack(弓[0], 'basicAttack', 1, 'liberation', [1410101021]),
  attack(弓[1], 'basicAttack', 1, 'liberation', repeat(1410102021, 3)),
  attack(弓[2], 'basicAttack', 1, 'liberation', [1410103021, 1410103022]),
];
const bowEnhancements: Record<string, { cost: number; hits: number[]; healId: number }> = {
  [弓[0]]: { cost: 10, hits: [1410101011], healId: 1410300011 },
  新月切入: { cost: 10, hits: [1410101011], healId: 1410300011 },
  [弓[1]]: { cost: 15, hits: repeat(1410102011, 3), healId: 1410300011 },
  [弓[2]]: { cost: 25, hits: [1410103011, 1410103012], healId: 1410300012 },
  [弓闪]: { cost: 10, hits: repeat(1410510011, 3), healId: 1410300014 },
  [越限]: { cost: 25, hits: [1410204011, 1410204012], healId: 1410300012 },
};
function heal(source: string, id: number, target: Healing['target'] = 'team'): Healing {
  return { source, target, node: 7, rates: healRates[id].map(rate => [0, rate / 100] as const) };
}
const noiseHits = [1410202001, 1410202003, 1410202004];
const perfect = {
  ...attack(完满, 'heavyAttack', 7, 'liberation', [1410205002]),
  explicitVariant: true,
};
const actions: Action[] = [
  ...rings,
  ...bows,
  { ...ring(attack(环闪, 'basicAttack', 1, 'basic', [1410500001, 1410500002, 1410500003]), 20), counter: true },
  { ...attack(弓闪, 'basicAttack', 1, 'liberation', repeat(1410510021, 3)), counter: true },
  { ...ring(attack(下落, 'basicAttack', 1, 'basic', [1410100001, 1410100002]), 10), staminaCost: 30 },
  {
    ...attack(原初, 'resonanceSkill', 2, 'resonanceSkill', [...repeat(1410201001, 7), 1410201003]),
    cooldown: 原初,
    cooldownSeconds: 6,
  },
  {
    ...attack(告终, 'resonanceSkill', 2, 'resonanceSkill', noiseHits),
    gain: gain(灵性, 25),
    cooldown: 喧响冷却,
    cooldownSeconds: 8,
  },
  {
    ...attack(未终, 'resonanceSkill', 2, 'resonanceSkill', noiseHits),
    gain: gain(灵性, 25),
    cooldown: 喧响冷却,
    cooldownSeconds: 8,
  },
  { ...attack(越限, 'resonanceSkill', 2, 'liberation', [1410204021, 1410204022]), cost: gain(次数, 1) },
  {
    ...attack(解放, 'liberation', 3, 'liberation', [1410300001]),
    cost: gain('resonance', 125),
    gain: gain(灵性, 60),
    cooldown: 解放,
    cooldownSeconds: 25,
  },
  { ...attack(流变弓, 'jump', 7, 'liberation', [1410004001]), castInput: 'heavyAttack', staminaCost: 25 },
  {
    ...attack(流变环, 'jump', 7, 'liberation', [1410005001, 1410005002, 1410005003, 1410005004]),
    castInput: 'heavyAttack',
    staminaCost: 25,
  },
  perfect,
  { id: 完满起手, input: 'heavyAttack', explicitVariant: true, hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: 退出月相, input: 'jump', explicitVariant: true, hits: [] },
  { id: '漫溯巡游·空中1秒', input: 'jump', explicitVariant: true, staminaCost: 10, hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
  { ...rings[0], id: '切入', input: 'swapIn', swap: 'in' },
  { ...bows[0], id: '新月切入', input: 'swapIn', swap: 'in' },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { ...attack(变奏, 'intro', 6, 'intro', [...repeat(1410600001, 7), 1410600003]), swap: 'in', gain: gain(灵性, 40) },
  {
    id: 延奏,
    input: 'swapOut',
    swap: 'out',
    handover: true,
    explicitVariant: true,
    hits: [],
    outro: { node: 8, count: 1, attackMultiplier: 1 },
  },
];

function phaseAttackBuff(): Buff {
  return { source: 一链, stat: 'attackPercent', value: 0.4, scope: 'self', untilState: 月相 };
}
function blessing(sequence: number, stacks = 1): Buff {
  return {
    source: 祝颂,
    scope: 'self',
    stat: 'amplification',
    value: 0.04,
    stacks,
    maxStacks: 10,
    ...(sequence >= 2 && { maxStackBonus: 0.4 }),
    seconds: 10,
    untilSwap: true,
  };
}
function phaseStart(s: State): Support {
  const next = has(s, 新月) ? 新月 : 弦月;
  return {
    removeStates: [派生, 弦月, 新月, 空中, ...窗口],
    states: [{ name: 月相, seconds: 15 }, { name: next }, ...(next === 新月 ? [{ name: 空中 }] : [])],
  };
}
function phaseSwitch(next: string): Support {
  return {
    removeStates: [弦月, 新月, 空中, ...窗口],
    states: [{ name: next }, ...(next === 新月 ? [{ name: 空中 }] : [])],
  };
}
function field(s: State): Support {
  if (s.cooldowns.has(领域)) return {};
  return {
    states: [{ name: 领域, seconds: 30 }],
    cooldowns: [{ group: 领域, seconds: 25 }],
    staminaGain: 20,
    periodicHealing: [
      {
        state: 周期治疗,
        count: 5,
        interval: 5,
        untilState: 领域,
        heal: heal(领域, 1410300014, 'active'),
        activeStaminaGain: 20,
      },
    ],
    ...(s.sequence >= 1 && {
      periodicResonance: [{ state: 周期回能, source: 一链, untilState: 领域, count: 30, interval: 1, resonance: 1 }],
    }),
  };
}
function basic(s: State): string {
  if (has(s, 闪反待用)) return has(s, 新月) ? 弓闪 : 环闪;
  if (air(s) && !has(s, 新月)) return 下落;
  const group = has(s, 新月) ? 弓 : 环;
  return group[连段.findIndex(name => has(s, name)) + 1];
}
function skill(s: State): string {
  return has(s, 新月) ? 越限 : has(s, 弦月) ? 未终 : has(s, 派生) ? 告终 : 原初;
}

export const iuno: CharacterModel = {
  id: 1410,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  actions,
  modeledSequences: [1, 2, 3, 4, 5, 6],
  resources: { resonance: 125, [灵性]: 100, [次数]: 2 },
  recharges: { [次数]: { group: 越限, seconds: 10 } },
  passives: [盈昇, 新衍],
  passiveCooldowns: [],
  cooldownGroups: [领域, 祝颂间隔],
  derivedStates: [弦月, 新月, 完满待命中],
  validInitialState(s) {
    return (
      [...s.states].every(name => [月相, 弦月, 新月, 空中, 派生, ...窗口].includes(name)) &&
      Number.isInteger(value(s, 次数)) &&
      has(s, 月相) === (has(s, 弦月) || has(s, 新月)) &&
      !(has(s, 弦月) && has(s, 新月)) &&
      !(has(s, 月相) && has(s, 派生)) &&
      连段.filter(name => has(s, name)).length <= 1
    );
  },
  airborne: air,
  resolve(s) {
    return {
      basicAttack: basic(s),
      heavyAttack: basic(s),
      resonanceSkill: skill(s),
      liberation: 解放,
      jump: has(s, 新月) ? 流变环 : has(s, 弦月) ? 流变弓 : '起跳',
      land: '落地',
      dodge: '闪避',
      swapIn: has(s, 新月) ? '新月切入' : '切入',
      swapOut: '切出',
      intro: 变奏,
    };
  },
  check(id, s) {
    if (id === '起跳' && air(s)) return { type: 'airborne' };
    if (id === '落地' && !air(s)) return { type: 'grounded' };
    if ([原初, 告终, 未终].includes(id) && air(s)) return { type: 'airborne' };
    if (id === 退出月相 && !has(s, 月相)) return { type: 'not_applicable' };
    if (id === '漫溯巡游·空中1秒' && (!has(s, 月相) || !air(s))) return { type: 'not_applicable' };
    if ([完满, 完满起手].includes(id) && has(s, 完满待命中)) return { type: 'pending_state', state: 完满待命中 };
  },
  adjustAction(a, s) {
    if (!a.damageType) return a;
    if (a.id === 完满 && s.sequence >= 6) return { ...a, hits: [1410205003] };
    const enhancement = bowEnhancements[a.id];
    if (!enhancement) return a;
    const amount = Math.min(value(s, 灵性), enhancement.cost);
    return {
      ...a,
      selectionResource: 灵性,
      ...(s.sequence >= 3 && { modifiers: [{ source: 三链, stat: 'amplification', value: 0.65 }] }),
      ...(amount > 0 && { node: 7, hits: enhancement.hits }),
    };
  },
  onPartyShield(shield, s) {
    if (has(s, 领域) && shield.recipientState.active)
      return { buff: blessing(s.sequence), cooldown: { group: 祝颂间隔, seconds: 0.5 } };
  },
  transfer: { source: 延奏, stat: 'amplification', damageType: 'heavy', value: 0.5, seconds: 14, untilSwap: true },
  onCast(a, s) {
    const id = a.id;
    const effect: Support = {};
    const shields: NonNullable<Support['shields']>[number][] = [];
    if (s.passives.has(盈昇) && ((a.damageType && ![下落, 延奏].includes(id)) || id === 完满起手)) {
      shields.push({ source: 盈昇, seconds: 15, ratio: 0.32 });
    }
    if ([告终, 解放].includes(id)) Object.assign(effect, phaseStart(s));
    if ([变奏, 解放].includes(id) && s.passives.has(新衍)) effect.buffs = [blessing(s.sequence, 5)];
    if (bowEnhancements[id] && a.node === 7) {
      effect.costs = [gain(灵性, bowEnhancements[id].cost)];
      effect.heals = [heal(id, bowEnhancements[id].healId)];
    }
    if ([完满, 完满起手].includes(id)) {
      Object.assign(effect, field(s));
      effect.heals = [heal(完满, 1410300013), ...(effect.staminaGain ? [heal(领域, 1410300014, 'active')] : [])];
      effect.removeStates = [月相, 弦月, 新月, 空中, 派生, ...窗口];
      effect.states = [...(effect.states ?? []), ...(id === 完满起手 ? [{ name: 完满待命中 }] : [])];
      if (s.sequence >= 4) shields.push({ source: 四链, seconds: 30, target: 'team', ratio: 1.6 });
      if (s.sequence >= 6) {
        effect.states.push({ name: 月相, seconds: 15 }, { name: 新月 }, { name: 空中 });
        effect.gains = [gain(灵性, 100)];
        effect.cooldownResets = [越限, 越限];
      }
    }
    const entersPhase = effect.states?.some(state => state.name === 月相);
    const leavesPhase = effect.removeStates?.includes(月相) || id === 退出月相;
    if (s.sequence >= 1 && (entersPhase || (has(s, 月相) && !leavesPhase)))
      effect.buffs = [...(effect.buffs ?? []), phaseAttackBuff()];
    if (shields.length) effect.shields = shields;
    return effect;
  },
  onFinish(a, s) {
    const id = a.id;
    if (id === 流变弓) return phaseSwitch(新月);
    if (id === 流变环) return phaseSwitch(弦月);
    if (id === 退出月相) return { removeStates: [月相, 弦月, 新月, ...窗口] };
    if (id === '起跳') return { removeStates: 窗口, states: [{ name: 空中 }] };
    if (id === '落地' || id === 下落) return { removeStates: [空中, ...窗口] };
    if (id === '切出' || id === 延奏) return { removeStates: [...窗口, 空中] };
    if (id === 变奏)
      return {
        removeStates: [...窗口, 空中],
        states: has(s, 新月) ? [{ name: 空中 }] : has(s, 月相) ? [] : [{ name: 派生, seconds: 5 }],
      };
    if (id === 原初) return { removeStates: 窗口, states: [{ name: 派生, seconds: 5 }] };
    if (id === 越限) return { removeStates: s.sequence >= 3 ? [闪反待用] : 窗口, states: [{ name: 空中 }] };
    if ([告终, 解放, 完满, 完满起手, '漫溯巡游·空中1秒'].includes(id)) return {};
    if (id === 环闪 || id === 弓闪) return { removeStates: 窗口, states: [{ name: 连段[1] }] };
    const index = id === '切入' || id === '新月切入' ? 0 : Math.max(环.indexOf(id), 弓.indexOf(id));
    if (index >= 0)
      return {
        removeStates: 窗口,
        states: [
          ...(index < 2 ? [{ name: 连段[index] }] : []),
          ...(id === 环[2] && !has(s, 月相) ? [{ name: 派生, seconds: 5 }] : []),
          ...(id === '新月切入' ? [{ name: 空中 }] : []),
        ],
      };
    return { removeStates: 窗口 };
  },
  onDodgeSuccess() {
    return { removeStates: 窗口, states: [{ name: 闪反待用 }] };
  },
  onEchoCast(s) {
    return { removeStates: 窗口, ...(s.sequence >= 1 && has(s, 月相) && { buffs: [phaseAttackBuff()] }) };
  },
  onExpiryEffect(name) {
    if (name === 月相) return { removeStates: [弦月, 新月, ...窗口] };
  },
  delayedAttack: {
    state: 完满待命中,
    tick(s) {
      if (has(s, 完满待命中)) return { action: 完满, fromHit: 0, effect: { removeStates: [完满待命中] } };
    },
  },
  modifiers(_a, s) {
    return s.sequence >= 5 ? [{ source: 五链, stat: 'liberationBonus', value: 0.2 }] : [];
  },
};
