import { HAVOC_BANE, type Action, type ActionBase, type CharacterModel, type State } from '../../../engine/model.ts';
import type { FollowUp, Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 流响 = '流响';
const 苍翎 = '苍翎';
const 羽誓 = '羽誓';
const 风息 = '风息相依';
const 同频 = '风我同频';
const 苍强 = '绝息';
const 羽强 = '流岚';
const 聆风 = '聆风祀声';
const 羽式 = '羽剑式';
const 空中 = '玄翎空中';
const 换式 = '剑式切换待用';
const 特闪 = '剑式成功闪避待用';
const 闪避 = '玄翎成功闪避待用';
const 反击 = '玄翎闪避反击待用';
const 幻身 = '声之幻身待流转';
const 声声 = '声声流转';
const 恒守 = '恒守之誓';
const 一生 = '一生一器';
const 贯珠 = '贯珠';
const 离战 = '玄翎非战斗';
const 离战等待 = '玄翎离战等待';
const 六链重击 = '万声皆流';
const 六链状态 = '止如槁木';
const 六链次数 = '止如槁木召唤次数';
const 六链间隔 = '止如槁木·召唤间隔';
const 羽誓间隔 = '羽誓·获得间隔';
const 风息间隔 = '风息相依·获得间隔';
const 移宫 = '移宫换羽';
const 三链上限 = '追念暨云陵·虚湮上限';
const 四链 = '一纸信笺遥眷';
const 普连 = [2, 3, 4].map(n => `剑式普攻第${n}段待用`);
const 湮连 = [2, 3].map(n => `湮象风华第${n}段待用`);
const 苍普 = [1, 2, 3, 4].map(n => `普攻·苍剑式第${n}段`);
const 羽普 = [1, 2, 3, 4].map(n => `普攻·羽剑式第${n}段`);
const 湮普 = [1, 2, 3].map(n => `普攻·湮象风华第${n}段`);
const 湮反 = [1, 2, 3].map(n => `闪避反击·湮象风华第${n}段`);
const 苍反 = '闪避反击·苍剑式';
const 羽反 = '闪避反击·羽剑式';
const 苍落 = '空中攻击·苍剑式';
const 羽落 = '空中攻击·羽剑式';
const 苍重 = '重击·苍剑式';
const 羽重 = '重击·羽剑式';
const 释羽 = '空中攻击·释羽风落';
const 苍切 = '剑式切换·苍';
const 羽切 = '剑式切换·羽';
const 苍起 = '剑式切换·苍·起手';
const 羽起 = '剑式切换·羽·起手';
const 苍流 = '剑式流转·苍';
const 羽流 = '剑式流转·羽';
const 解放 = '裁羽寂万音';
const 变奏 = '羽挟苍空';
const 延奏 = '且随风引';
const 苍入 = '切入·苍剑式';
const 羽入 = '切入·羽剑式';
const 正常普攻 = [...苍普, ...羽普, 苍起, 羽起, 苍入, 羽入];
const 加成重击 = [苍重, 羽重, 释羽, ...湮普, ...湮反];
const 流转 = [苍流, 羽流];
const 特殊切换 = [苍切, 羽切, ...流转];
const 剑式切换 = [苍起, 羽起, ...特殊切换];
const 常态连段 = [...普连, 换式];
const value = (s: Pick<State, 'resources'>, r: string) => s.resources[r].value;
const has = (s: Pick<State, 'states'>, n: string) => s.states.has(n);
const gain = (resource: string, amount: number) => ({ resource, amount });
const mark = (name: string, seconds?: number) => ({ name, seconds });
const cd = (group: string, seconds: number) => ({ group, seconds, hitTiming: true });
const bane = (stacks: number): Support => ({ negativeStatus: { name: HAVOC_BANE, stacks } });
const repeated = (id: number, n: number) => Array<number>(n).fill(id);
const estimate = {
  source: 'BV1eiNj6nEY3 02:19–02:25, 02:37–02:39 gauge length; stage totals and per-hit split provisional',
  method: 'gauge_reading',
} as const;
const normalHits = [
  [1610001010],
  [1610002010, 1610002020, 1610002030],
  [1610003010, 1610003020],
  [1610004010, 1610004020, 1610004030],
  [1610101010, 1610101020],
  repeated(1610102010, 3),
  [1610103010, ...repeated(1610103020, 3), 1610103030],
  [1610104010, 1610104020, 1610104030],
];
// The video shows a full gauge clearing in a full four-stage chain. Exact unit values are inferred.
const normalCosts = [[10], [5, 5, 15], [10, 15], [5, 5, 30], [5, 10], [5, 5, 10], [5, 5, 5, 5, 5], [10, 10, 20]];
function attack(
  id: string,
  node: number,
  damageType: NonNullable<Action['damageType']>,
  hits: number[],
  extra: Partial<ActionBase> = {},
): Action {
  return { id, input: 'basicAttack', node, damageType, hits, ...extra };
}
function normal(id: string, hits: number[], costs: number[], extra: Partial<ActionBase> = {}): Action {
  return {
    id,
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    hits,
    selectionResource: 流响,
    hitCosts: Object.fromEntries(costs.map((amount, i) => [i, { resource: 流响, amount, estimate, timing: 'after' }])),
    ...extra,
  };
}
const baseNormal = [...苍普, ...羽普].map((id, i) => normal(id, normalHits[i], normalCosts[i]));
const cancel = new Map<string, { base: string; paid: number }>();
const partials: Action[] = [];
for (const [i, id] of [...苍普, ...羽普].entries()) {
  for (let n = 0; n < normalHits[i].length; n++) {
    const name = `${id}·第${n}击后流转`;
    cancel.set(name, { base: id, paid: normalCosts[i].slice(0, n).reduce((sum, x) => sum + x, 0) });
    partials.push(normal(name, normalHits[i].slice(0, n), normalCosts[i].slice(0, n), { explicitVariant: true }));
  }
}
const actions: Action[] = [
  ...baseNormal,
  ...partials,
  normal(苍起, normalHits[0], normalCosts[0], { input: 'resonanceSkill' }),
  normal(羽起, normalHits[4], normalCosts[4], { input: 'resonanceSkill' }),
  normal(苍入, normalHits[0], normalCosts[0], { input: 'swapIn', swap: 'in' }),
  normal(羽入, normalHits[4], normalCosts[4], { input: 'swapIn', swap: 'in' }),
  normal(苍反, [1610041010, 1610041020, 1610041030], normalCosts[1], { counter: true }),
  normal(羽反, repeated(1610141010, 3), normalCosts[5], { counter: true }),
  normal(苍落, [1610031010], [20], { staminaCost: 30 }),
  normal(羽落, [1610131010], [20], { staminaCost: 30 }),
  attack(苍切, 2, 'heavy', [161015101, ...repeated(161015102, 3)], {
    input: 'resonanceSkill',
    selectionResource: 流响,
  }),
  attack(羽切, 2, 'heavy', repeated(161005101, 3), { input: 'resonanceSkill', selectionResource: 流响 }),
  attack(苍流, 7, 'heavy', [161015201, ...repeated(161015203, 3)], {
    input: 'resonanceSkill',
    selectionResource: 流响,
  }),
  attack(羽流, 7, 'heavy', repeated(161005201, 3), { input: 'resonanceSkill', selectionResource: 流响 }),
  attack(苍重, 7, 'heavy', [161002101, 161002102, 161002103], {
    input: 'heavyAttack',
    staminaCost: 10,
    cost: gain(苍翎, 2),
  }),
  attack(羽重, 7, 'heavy', [161012101, 161012102], { input: 'heavyAttack', staminaCost: 10, selectionResource: 苍翎 }),
  attack(释羽, 7, 'heavy', [...repeated(161013201, 3), 161013202], {
    staminaCost: 20,
    cost: gain(苍翎, 2),
    explicitVariant: true,
  }),
  attack(湮普[0], 7, 'heavy', repeated(161013301, 3)),
  attack(湮普[1], 7, 'heavy', [161013401, 161013402, 161013403]),
  attack(湮普[2], 7, 'heavy', [...repeated(161013501, 5), 161013502]),
  attack(湮反[0], 7, 'heavy', repeated(161014201, 3), { counter: true }),
  attack(湮反[1], 7, 'heavy', [161014301, 161014302, 161014303], { counter: true }),
  attack(湮反[2], 7, 'heavy', [...repeated(161014401, 5), 161014402], { counter: true }),
  attack(解放, 3, 'heavy', [161029901], {
    input: 'liberation',
    cost: gain('resonance', 125),
    cooldown: 解放,
    cooldownSeconds: 25,
  }),
  attack(变奏, 6, 'intro', [161020101], { input: 'intro', swap: 'in' }),
  {
    id: 延奏,
    input: 'swapOut',
    swap: 'out',
    handover: true,
    explicitVariant: true,
    hits: [],
    outro: { node: 8, count: 1, attackMultiplier: 3 },
  },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [], staminaCost: 20 },
];
function normalStage(s: State) {
  const stage = 普连.findIndex(n => has(s, n));
  return stage < 0 ? 0 : stage + 1;
}
function enhancedStage(s: State) {
  const stage = 湮连.findIndex(n => has(s, n));
  return stage < 0 ? 0 : stage + 1;
}
function basic(s: State) {
  const feather = has(s, 羽式);
  if (feather && has(s, 聆风)) return (has(s, 反击) ? 湮反 : 湮普)[enhancedStage(s)];
  if (has(s, 反击)) return feather ? 羽反 : 苍反;
  if (has(s, 空中)) return feather ? (value(s, 苍翎) === 2 ? 释羽 : 羽落) : 苍落;
  return (feather ? 羽普 : 苍普)[normalStage(s)];
}
function skill(s: State) {
  const feather = has(s, 羽式);
  if (!value(s, 流响)) return feather ? 苍流 : 羽流;
  if (has(s, 换式)) return feather ? 苍切 : 羽切;
  return feather ? 苍起 : 羽起;
}
function normalStageOf(id: string) {
  const base = cancel.get(id)?.base ?? id;
  if ([苍起, 羽起, 苍入, 羽入].includes(base)) return 0;
  if ([苍反, 羽反].includes(base)) return 1;
  return Math.max(苍普.indexOf(base), 羽普.indexOf(base));
}
function shadow(source: string, critical = false): FollowUp {
  return { source, node: 7, damageType: 'heavy', attackMultiplier: 3.3798, ...(critical && { critical: true }) };
}
function nextNormal(stage: number): Support {
  return { removeStates: 常态连段, states: [mark(换式), ...(stage < 3 ? [mark(普连[stage])] : [])] };
}
const chainFourBuff = { source: 四链, scope: 'team', stat: 'attackPercent', value: 0.2, untilState: 四链 } as const;
function addState(effect: Support, ...states: NonNullable<Support['states']>) {
  effect.states = [...(effect.states ?? []), ...states];
}
function remove(effect: Support, ...states: string[]) {
  effect.removeStates = [...(effect.removeStates ?? []), ...states];
}
function addCooldown(effect: Support, group: string, seconds: number) {
  effect.cooldowns = [...(effect.cooldowns ?? []), cd(group, seconds)];
}
function addHit(effect: Support, hit: FollowUp) {
  effect.hits = [...(effect.hits ?? []), hit];
}

export const xuanling: CharacterModel = {
  id: 1610,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  actions,
  resources: { resonance: 125, [流响]: 100, [苍翎]: 2, [羽誓]: 6, [风息]: 6, [六链次数]: 5 },
  initialResources: () => ({ [流响]: 100 }),
  passives: [恒守, 一生],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  passiveCooldowns: [],
  cooldownGroups: [苍强, 羽强, 羽誓间隔, 风息间隔, 六链状态, 六链间隔],
  derivedStates: [羽式, 空中, 贯珠, 离战, 幻身],
  validInitialState(s) {
    return (
      Object.keys(s.resources).every(r => r === 'resonance' || Number.isInteger(value(s, r))) &&
      普连.filter(n => has(s, n)).length <= 1 &&
      湮连.filter(n => has(s, n)).length <= 1 &&
      (!湮连.some(n => has(s, n)) || has(s, 聆风)) &&
      !has(s, 苍强) &&
      !has(s, 幻身) &&
      (!has(s, 离战等待) || has(s, 离战)) &&
      (!has(s, 特闪) || !has(s, 闪避)) &&
      has(s, 羽誓) === value(s, 羽誓) > 0 &&
      (!has(s, 同频) || (s.passives.has(一生) && !value(s, 风息))) &&
      (s.passives.has(一生) || !value(s, 风息)) &&
      value(s, 风息) < 6 &&
      ((!has(s, 贯珠) && !has(s, 离战等待)) || s.sequence >= 2) &&
      ((!has(s, 六链状态) && !has(s, 六链重击)) || s.sequence >= 6) &&
      (!has(s, 四链) || s.sequence >= 4) &&
      (has(s, 六链状态) ? value(s, 六链次数) < 5 : !value(s, 六链次数))
    );
  },
  resolve(s) {
    const b = basic(s);
    const feather = has(s, 羽式);
    const full = value(s, 苍翎) === 2;
    const heavy = !full || (feather && has(s, 聆风)) ? b : has(s, 空中) ? (feather ? 释羽 : b) : feather ? 羽重 : 苍重;
    return {
      basicAttack: b,
      heavyAttack: heavy,
      resonanceSkill: skill(s),
      liberation: 解放,
      intro: 变奏,
      swapIn: has(s, 羽式) ? 羽入 : 苍入,
      swapOut: '切出',
      jump: '起跳',
      land: '落地',
      dodge: '闪避',
    };
  },
  airborne: s => has(s, 空中),
  check(id, s) {
    if (has(s, 幻身) && !流转.includes(id)) return { type: 'pending_state', state: 幻身 };
    const partial = cancel.get(id);
    if (partial && (basic(s) !== partial.base || value(s, 流响) > partial.paid)) return { type: 'not_applicable' };
    if ([羽重, 苍重, 释羽].includes(id) && value(s, 苍翎) < 2)
      return { type: 'insufficient_resource', resource: 苍翎, current: value(s, 苍翎), required: 2 };
    if ([湮普[0], 湮反[0]].includes(id) && has(s, 空中)) return { type: 'airborne' };
    if (id === 羽重 && has(s, 聆风)) return { type: 'not_applicable' };
    if ([羽重, 苍重, 解放, '起跳', ...剑式切换].includes(id) && has(s, 空中)) return { type: 'airborne' };
    if (id === 羽重 && s.stamina !== undefined && s.stamina < 30)
      return { type: 'insufficient_resource', resource: 'stamina', current: s.stamina, required: 30 };
    if (id === '落地' && !has(s, 空中)) return { type: 'grounded' };
    if (id === 释羽 && (!has(s, 羽式) || !has(s, 空中) || has(s, 聆风))) return { type: 'not_applicable' };
  },
  adjustAction(action, s) {
    if (action.id === 变奏 && action.damageType && has(s, 羽式)) return { ...action, hits: [161020102] };
    return action;
  },
  hitEnergyRegen(action, s) {
    return (正常普攻.includes(action.id) || cancel.has(action.id)) && value(s, 流响) > 0 ? 0.2 : 0;
  },
  modifiers(a, s) {
    const mods: ReturnType<NonNullable<CharacterModel['modifiers']>> = [];
    const stacks = s.havocBaneStacks;
    if (s.passives.has(恒守) && stacks)
      mods.push({
        source: 恒守,
        stat: 'amplification',
        value: Math.min(stacks, 3) * 0.1 + Math.min(Math.max(stacks - 3, 0), 3) * 0.12,
      });
    if (a.id && 加成重击.includes(a.id)) {
      if (s.sequence >= 2) mods.push({ source: '戛剑棹歌而远', stat: 'damageBonus', value: 1 });
      if (s.active) {
        if (value(s, 羽誓)) mods.push({ source: 羽誓, stat: 'critDamage', value: value(s, 羽誓) * 0.25 });
        if (a.id === 苍重 && has(s, 苍强)) mods.push({ source: 苍强, stat: 'critDamage', value: 1.6 });
        if (a.id !== 苍重 && has(s, 羽强)) mods.push({ source: 羽强, stat: 'critDamage', value: 1.6 });
      }
    }
    if (a.id === 解放 && s.sequence >= 3) mods.push({ source: '追念暨云陵', stat: 'amplification', value: 1.75 });
    if (s.sequence >= 6 && has(s, 六链重击) && a.damageType === 'heavy')
      mods.push({ source: 六链重击, stat: 'vulnerability', value: 0.4 });
    return mods;
  },
  canAssumeDodgeSuccess(s) {
    return has(s, 闪避) || has(s, 特闪);
  },
  onDodgeSuccess(s) {
    return has(s, 特闪)
      ? { costs: [gain(流响, Math.min(50, value(s, 流响)))], removeStates: [特闪, 闪避] }
      : { states: [mark(反击)], removeStates: [闪避, ...常态连段] };
  },
  onCombatState(inCombat, s) {
    if (inCombat) return has(s, 离战) ? { removeStates: [离战, 离战等待] } : undefined;
    if (has(s, 离战)) return;
    return { states: [mark(离战), ...(s.sequence >= 2 ? [mark(离战等待, 4)] : [])] };
  },
  onExpiryEffect(name, s) {
    if (name === 离战等待 && s.sequence >= 2 && has(s, 离战))
      return { gains: [gain(苍翎, 2)], states: [mark(贯珠)], cooldownResets: [苍强, 羽强] };
    if (name === 羽誓) return { costs: [gain(羽誓, value(s, 羽誓))] };
    if (name === 六链状态) return { costs: [gain(六链次数, value(s, 六链次数))] };
    if (name === 聆风) return { removeStates: 湮连 };
    if (常态连段.includes(name)) return { removeStates: 常态连段 };
  },
  initialBuffs(s) {
    return has(s, 四链) ? [chainFourBuff] : [];
  },
  onCast(a, s) {
    const id = a.id;
    const effect: Support = { removeStates: [反击, 闪避, 特闪] };
    if (a.damageType) remove(effect, 离战, 离战等待);
    if (id === 延奏) return { removeStates: [移宫, ...常态连段, 空中, 反击, 闪避, 特闪], states: [mark(移宫, 20)] };
    if (id === '切出') return { removeStates: [空中, 反击, 闪避, 特闪, ...常态连段] };
    if (id === '起跳') {
      addState(effect, mark(空中));
      remove(effect, ...常态连段);
    }
    if (id === '落地') remove(effect, 空中);
    if (id === '闪避') addState(effect, mark(闪避));
    if (剑式切换.includes(id)) {
      if ([羽切, 羽流, 羽起].includes(id)) addState(effect, mark(羽式));
      else remove(effect, 羽式);
      remove(effect, 换式);
      if (特殊切换.includes(id)) addState(effect, mark(特闪));
    }
    if (流转.includes(id)) {
      effect.gains = [gain(流响, 100), gain(苍翎, 1)];
      if (s.sequence >= 6 && !s.cooldowns.has(六链状态)) {
        addState(effect, mark(六链状态, 30));
        addCooldown(effect, 六链状态, 25);
      }
    }
    if (id === 解放) {
      effect.costs = [gain(流响, value(s, 流响))];
      effect.gains = [gain(苍翎, 1)];
      addState(effect, mark(声声));
      remove(effect, ...常态连段);
    }
    if (id === 变奏) {
      effect.gains = [gain(苍翎, 1)];
      remove(effect, ...常态连段, 空中);
    }
    if (s.sequence >= 3 && (id === 变奏 || 流转.includes(id)))
      effect.havocBaneLimit = { source: 三链上限, stacks: 3, seconds: 20 };
    if (s.sequence >= 4 && (id === 变奏 || 特殊切换.includes(id))) {
      addState(effect, mark(四链, 20));
      effect.buffs = [chainFourBuff];
    }
    if (id === 苍重 || id === 羽重) {
      const window = id === 苍重 ? 苍强 : 羽强;
      if (!s.cooldowns.has(window)) {
        addState(effect, mark(window, id === 羽重 ? 15 : undefined));
        addCooldown(effect, window, 25);
      }
      if (id === 羽重) addState(effect, mark(空中));
      remove(effect, ...常态连段);
    }
    if (id === 释羽) {
      addState(effect, mark(聆风, 12));
      remove(effect, ...湮连, ...常态连段);
    }
    if (正常普攻.includes(id) || cancel.has(id)) {
      if (has(s, 贯珠) && s.sequence >= 2) {
        remove(effect, 贯珠);
        addHit(effect, shadow('玄翎之影·贯珠'));
      }
    }
    return effect;
  },
  onHit(a, s, i) {
    if (流转.includes(a.id) && i === 0) return { havocBane: { consume: 1 } };
    if (a.id === 解放 && s.passives.has(一生)) return { havocBane: 'fill' };
    if (!a.damageType || i !== a.hits.length - 1) return {};
    if (a.id === 变奏) return bane(1);
    if (a.id === 苍普[3] || a.id === 羽普[3]) return bane(s.sequence >= 3 ? 2 : 1);
    if (a.id === 苍重 || a.id === 羽重) return bane(s.sequence >= 3 ? 3 : 2);
    return {};
  },
  onFinish(a, s) {
    const id = a.id;
    const stage = normalStageOf(id);
    if (stage >= 0) {
      const effect = nextNormal(stage);
      if (cancel.has(id)) addState(effect, mark(幻身));
      return effect;
    }
    if ([苍落, 羽落].includes(id)) {
      const effect = nextNormal(0);
      remove(effect, 空中);
      return effect;
    }
    if (流转.includes(id)) {
      const effect: Support = {};
      if (has(s, 幻身)) {
        addHit(effect, { source: '声之幻身', node: 7, damageType: 'basic', fixedDamage: 523 });
        remove(effect, 幻身);
      }
      if (has(s, 声声)) {
        addHit(effect, { source: '玄翎之影', node: 3, damageType: 'heavy', damageId: 161040001 });
        remove(effect, 声声);
      }
      if (s.sequence >= 1) addHit(effect, shadow('玄翎之影·抗坠'));
      if (has(s, 同频) && s.passives.has(一生)) {
        effect.negativeStatus = { name: HAVOC_BANE, stacks: 6 };
        // The application happens while 风我同频 remains active.
        remove(effect, 同频);
      }
      return effect;
    }
    if (id === 苍重) return { removeStates: [苍强] };
    if (id === 释羽) return { removeStates: [空中] };
    const enhanced = Math.max(湮普.indexOf(id), 湮反.indexOf(id));
    if (enhanced >= 0)
      return {
        removeStates: [...湮连, ...(enhanced === 2 ? [聆风, 羽强, 空中] : [])],
        states: enhanced < 2 ? [mark(湮连[enhanced]), mark(空中)] : [],
      };
    return {};
  },
  actionAfterFinish: a => (a.id === 羽重 ? 释羽 : undefined),
  onPartyStatusApplied(application, s) {
    const effect: Support = {};
    if (application.status === HAVOC_BANE) {
      if (!s.cooldowns.has(羽誓间隔)) {
        effect.gains = [gain(羽誓, 1)];
        addState(effect, mark(羽誓, 4));
        addCooldown(effect, 羽誓间隔, 1);
      }
      if (s.passives.has(一生) && !has(s, 同频) && !s.cooldowns.has(风息间隔)) {
        if (value(s, 风息) === 5) {
          effect.costs = [gain(风息, 5)];
          addState(effect, mark(同频));
        } else effect.gains = [...(effect.gains ?? []), gain(风息, 1)];
        addCooldown(effect, 风息间隔, 1);
      }
      if (has(s, 移宫) && application.origin !== 1610)
        effect.buffs = [
          {
            source: `${移宫}·${application.origin}`,
            scope: 'allies',
            characters: [application.origin],
            stat: 'havocAmplification',
            value: 0.2,
            untilState: 移宫,
          },
        ];
      if (s.sequence >= 6 && application.origin === 1610) addState(effect, mark(六链重击, 30));
    }
    if (s.sequence >= 6 && s.active && has(s, 六链状态) && !s.cooldowns.has(六链间隔)) {
      addCooldown(effect, 六链间隔, 1);
      if (value(s, 六链次数) === 4) {
        effect.costs = [...(effect.costs ?? []), gain(六链次数, 4)];
        remove(effect, 六链状态);
      } else effect.gains = [...(effect.gains ?? []), gain(六链次数, 1)];
      addHit(effect, shadow('玄翎之影·止如槁木', true));
    }
    return effect;
  },
};
