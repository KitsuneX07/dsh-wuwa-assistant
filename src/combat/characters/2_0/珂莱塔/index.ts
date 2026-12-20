import type { Action, CharacterModel, Modifier, State } from '../../../engine/model.ts';
import type { Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 晶质 = '可塑晶质';
const 灵萃 = '灵萃';
const 镜向箔 = '镜向箔';
const 镀色晶 = '镀色晶';
const 揭幕者 = '揭幕者';
const 枪花轮舞 = '枪花轮舞';
const 示我璀璨窗口 = '示我璀璨可用';
const 空中 = '空中';
const 解离 = '解离';
const 变彩 = '变彩';
const 艺术至上 = '艺术至上';
const 暴力美学 = '暴力美学';
const 示我璀璨 = '示我璀璨';
const 入冬叹调 = '入冬叹调';
const 致辞 = '致辞';
const 限制性策略 = '重击·限制性策略';
const 末路见行 = '重击·末路见行';
const 新浪潮时代 = '新浪潮时代';
const 死兆 = '死兆';
const 致死以终 = '致死以终';
const 礼节性问候 = '空中攻击·礼节性问候';
const 闪避反击 = '闪避反击';
const 普攻 = ['普攻第一段', '普攻第二段'];
const 必要性手段 = [...'一二三'].map(n => `普攻·必要性手段第${n}段`);
const 枪花招式 = [新浪潮时代, 死兆, 致死以终];
const 重击招式 = ['重击', 限制性策略, 末路见行];
const value = (s: State, gauge: string) => s.resources[gauge].value;
const gain = (resource: string, amount: number) => ({ resource, amount });
const airborne = (s: State) => s.states.has(空中);
const dancing = (s: State) => s.states.has(枪花轮舞);
const full = (s: State) => value(s, 灵萃) === 120;

type DamageAction = Extract<Action, { node: number }>;
const basic = (id: string, hits: readonly number[]): DamageAction => ({
  id,
  input: 'basicAttack',
  node: 1,
  damageType: 'basic',
  hits,
});
const shots = [110703101, 110703201, 110703301, 110703401];
const enhancedShots = [110703111, 110703211, 110703311, 110703411];
const crystals = [110701102, 110701103, 110701104, 110701105];
const actions: Action[] = [
  basic(普攻[0], [110700101]),
  basic(普攻[1], [110700201, 110700202, 110700203]),
  basic(必要性手段[0], [110701101]),
  basic(必要性手段[1], [110701201, 110701202]),
  basic(必要性手段[2], [110701301, 110701302, 110701303, 110701304, 110701305]),
  {
    id: '重击',
    input: 'heavyAttack',
    node: 1,
    damageType: 'heavy',
    staminaCost: 25,
    hits: [110706001, 110706001, 110706002, 110706002, 110706003],
  },
  {
    id: 限制性策略,
    input: 'heavyAttack',
    node: 1,
    damageType: 'heavy',
    hits: [110706101, 110706101, 110706102, 110706102, 110706103],
    cost: gain(灵萃, 120),
  },
  {
    id: 末路见行,
    input: 'heavyAttack',
    node: 7,
    damageType: 'resonanceSkill',
    hits: [110706201, 110706201, 110706202, 110706202, 110706202, 110706203],
    cost: gain(灵萃, 120),
    cooldown: 镀色晶,
    cooldownSeconds: 22,
  },
  { ...basic('空中攻击', [110702101]), staminaCost: 30 },
  basic(礼节性问候, [110700301, 110700302]),
  { ...basic(闪避反击, [110700401, 110700402]), counter: true },
  {
    id: 暴力美学,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: [110705101, 110705102],
    enter: 示我璀璨窗口,
    seconds: 7,
  },
  {
    id: 示我璀璨,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: [110705201, 110705202, 110705203],
    consumeState: 示我璀璨窗口,
  },
  {
    id: 新浪潮时代,
    input: 'liberation',
    node: 3,
    damageType: 'resonanceSkill',
    hits: [110709101],
    cost: gain('resonance', 125),
    cooldown: 'liberation',
    cooldownSeconds: 25,
    enter: 枪花轮舞,
    seconds: 10,
  },
  {
    id: 死兆,
    input: 'liberation',
    node: 3,
    damageType: 'resonanceSkill',
    hits: [shots[0], ...crystals],
    gain: gain(镜向箔, 1),
  },
  { id: 致死以终, input: 'liberation', node: 3, damageType: 'resonanceSkill', hits: [110709201] },
  {
    id: 入冬叹调,
    input: 'intro',
    node: 6,
    damageType: 'intro',
    swap: 'in',
    hits: [110708101, 110708102, 110708102],
  },
  { ...basic('切入', [110700501, 110700502]), input: 'swapIn', swap: 'in' },
  { ...basic('空中切入', [110702101]), input: 'swapIn', swap: 'in', staminaCost: 30 },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  {
    id: 致辞,
    input: 'swapOut',
    swap: 'out',
    handover: true,
    explicitVariant: true,
    hits: [],
    outro: { node: 8, count: 1, attackMultiplier: 7.942, damageId: 110708501 },
  },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
];

function nextShot(s: State) {
  return value(s, 镜向箔) === 4 ? 致死以终 : 死兆;
}
function nextBasic(s: State) {
  if (airborne(s)) return '空中攻击';
  if (s.previous === 'dodgeSuccess') return 闪避反击;
  if (s.previous === '空中攻击' || s.previous === '空中切入') return 礼节性问候;
  if (dancing(s)) return nextShot(s);
  if (value(s, 晶质)) {
    if (s.previous === 闪避反击) return 必要性手段[1];
    return 必要性手段[(必要性手段.indexOf(s.previous ?? '') + 1) % 必要性手段.length];
  }
  return s.previous === 普攻[0] ? 普攻[1] : 普攻[0];
}
function loadCrystals(s: State, intro = false): Support {
  if (dancing(s)) return {};
  return {
    gains: [gain(晶质, 3), ...(intro ? [gain(灵萃, 30)] : [])],
    states: [{ name: 晶质, seconds: 10 }],
  };
}
function spendCrystals(s: State, amount: number): Support {
  const consumed = Math.min(value(s, 晶质), amount);
  if (!consumed) return {};
  return {
    costs: [gain(晶质, consumed)],
    gains: dancing(s) ? [] : [gain(灵萃, consumed * 10)],
    removeStates: consumed === value(s, 晶质) ? [晶质] : [],
  };
}
function markOpener(s: State): Support {
  return !s.states.has(揭幕者) ? { states: [{ name: 揭幕者 }] } : {};
}
function endDance(s: State): Support {
  return {
    costs: [gain(灵萃, value(s, 灵萃)), gain(镜向箔, value(s, 镜向箔))],
    removeStates: [枪花轮舞, 揭幕者],
  };
}

export const carlotta: CharacterModel = {
  id: 1107,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  passives: ['无瑕净度', 艺术至上],
  passiveCooldowns: [],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  resources: { resonance: 125, [晶质]: 6, [灵萃]: 120, [镜向箔]: 4 },
  cooldownGroups: ['resonanceSkill'],
  derivedStates: [空中, 揭幕者],
  stateEndCooldowns: { [示我璀璨窗口]: { group: 'resonanceSkill', seconds: 14 } },
  airborne,
  actions,
  validInitialState(s) {
    return (
      [...s.states].every(name => [晶质, 揭幕者, 枪花轮舞, 示我璀璨窗口, 空中].includes(name)) &&
      [晶质, 灵萃, 镜向箔].every(gauge => Number.isInteger(value(s, gauge))) &&
      (!s.states.has(晶质) || value(s, 晶质) > 0) &&
      (dancing(s) ? value(s, 灵萃) === 0 && (s.active || !s.states.has(揭幕者)) : value(s, 镜向箔) === 0) &&
      (!s.states.has(示我璀璨窗口) || (s.active && !s.cooldowns.has('resonanceSkill')))
    );
  },
  resolve(s) {
    return {
      basicAttack: nextBasic(s),
      heavyAttack: dancing(s) ? nextShot(s) : full(s) ? (s.cooldowns.has(镀色晶) ? 限制性策略 : 末路见行) : '重击',
      resonanceSkill: s.states.has(示我璀璨窗口) ? 示我璀璨 : 暴力美学,
      liberation: dancing(s) ? nextShot(s) : 新浪潮时代,
      dodge: '闪避',
      jump: '起跳',
      land: '落地',
      swapIn: airborne(s) ? '空中切入' : '切入',
      swapOut: '切出',
      intro: 入冬叹调,
    };
  },
  check(id, s) {
    if (id === '起跳' && airborne(s)) return { type: 'airborne' };
    if (id === '落地' && !airborne(s)) return { type: 'grounded' };
    if ((重击招式.includes(id) || id === 暴力美学) && airborne(s)) return { type: 'airborne' };
    if (id === 暴力美学 && s.cooldowns.has('resonanceSkill')) return { type: 'cooldown', group: 'resonanceSkill' };
    if (id === 示我璀璨 && !s.states.has(示我璀璨窗口)) return { type: 'not_applicable' };
  },
  adjustAction(action, s) {
    if (s.sequence >= 3) {
      if (action.id === 暴力美学)
        return { ...action, node: 2, damageType: 'resonanceSkill', hits: [110705103, 110705104] };
      if (action.id === 示我璀璨)
        return { ...action, node: 2, damageType: 'resonanceSkill', hits: [110705204, 110705205, 110705206] };
      if (action.id === 致辞 && action.outro)
        return { ...action, outro: { ...action.outro, extraHit: { attackMultiplier: 10.3218, damageId: 110708502 } } };
    }
    if (s.sequence >= 5 && action.id === 末路见行)
      return {
        ...action,
        node: 7,
        damageType: 'resonanceSkill',
        hits: [110706301, 110706301, 110706302, 110706302, 110706302, 110706303],
      };
    if (s.sequence >= 2 && action.id === 致死以终)
      return { ...action, node: 3, damageType: 'resonanceSkill', hits: [110709202] };
    if (action.id === 死兆) {
      const i = Math.min(value(s, 镜向箔), 3);
      const hits = s.sequence >= 6 ? [enhancedShots[i], ...crystals, ...crystals] : [shots[i], ...crystals];
      return { ...action, node: 3, damageType: 'resonanceSkill', hits };
    }
    return action;
  },
  modifiers(_action, s) {
    const modifiers: Modifier[] = [];
    if (s.debuffs.has(解离)) {
      modifiers.push({ source: 解离, stat: 'defenseIgnore', value: 0.18 });
      if (s.sequence >= 1) modifiers.push({ source: '美或死，璀璨即凋零', stat: 'critRate', value: 0.125 });
    }
    return modifiers;
  },
  hitRateScale(action, s) {
    if (枪花招式.includes(action.id) && s.states.has(揭幕者)) return { multiplier: 1.8, confidence: 'confirmed' };
  },
  onDodgeSuccess(s) {
    return loadCrystals(s);
  },
  onEchoFinish(inAir) {
    return inAir ? { states: [{ name: 空中 }] } : { removeStates: [空中] };
  },
  onCast(action, s) {
    if (action.id === 新浪潮时代) return { ...(full(s) ? markOpener(s) : {}), costs: [gain(灵萃, value(s, 灵萃))] };
    if (action.id === 示我璀璨) return spendCrystals(s, value(s, 晶质));
    if (必要性手段.includes(action.id) || action.id === 闪避反击) return spendCrystals(s, 1);
    if (重击招式.includes(action.id)) {
      const effect: Support =
        action.id === '重击'
          ? loadCrystals(s)
          : { ...markOpener(s), cooldownReductions: [{ group: 'resonanceSkill', seconds: 6 }] };
      if (s.sequence >= 4)
        effect.buffs = [
          { source: '以旧雨，为颂赞的苦酒', stat: 'resonanceSkillBonus', value: 0.25, seconds: 30, scope: 'team' },
        ];
      return effect;
    }
    if (action.id === 入冬叹调) return loadCrystals(s, true);
    if ([普攻[1], 礼节性问候, 暴力美学].includes(action.id)) return loadCrystals(s);
    return {};
  },
  onHit(action, s, index) {
    if (action.id === 示我璀璨 && index === 0 && s.sequence >= 1 && s.debuffs.has(变彩) && !dancing(s))
      return { gains: [gain(灵萃, 30)] };
    return {};
  },
  onFirstHit(action, s) {
    if (action.id === 暴力美学) return [{ type: 'debuff', source: 变彩, seconds: 1.5 }];
    if (
      action.id === 新浪潮时代 ||
      (s.passives.has(艺术至上) && [入冬叹调, 示我璀璨, 死兆, 末路见行].includes(action.id))
    )
      return [{ type: 'debuff', source: 解离, seconds: 4 }];
    return [];
  },
  onFinish(action, s) {
    if (action.id === 致死以终) return endDance(s);
    const effect: Support = full(s) ? markOpener(s) : {};
    if (action.swap === 'out') {
      effect.removeStates = [示我璀璨窗口, ...(dancing(s) ? [揭幕者] : [])];
    } else if (action.id === 示我璀璨 || action.id === '起跳') {
      effect.states = [...(effect.states ?? []), { name: 空中 }];
    } else if (['空中攻击', '空中切入', '落地', 新浪潮时代, 入冬叹调].includes(action.id)) {
      effect.removeStates = [空中];
    }
    return effect;
  },
  onExpiryEffect(name, s) {
    if (name === 枪花轮舞) return endDance(s);
    if (name === 晶质) return { costs: [gain(晶质, value(s, 晶质))] };
  },
};
