import {
  GLACIO_CHAFE,
  HAVOC_BANE,
  type Action,
  type CharacterModel,
  type Gain,
  type State,
} from '../../../engine/model.ts';
import type { Buff, Support } from '../../../engine/support.ts';
import { hitEnergy, entryHealingRates, danceHealingRates } from './data.ts';

const 水 = '水云息';
const 芳 = '芳菲信';
const 舞次 = '翾舞剩余次数';
const 雨 = '濯雨时';
const 领域 = '山河水境';
const 飞仙 = '仙游碧落';
const 翾舞 = '翾舞';
const 重明 = '重明照影';
const 烟岚 = '烟岚';
const 烟岚攻击 = '烟岚·攻击提升';
const 额外增伤 = '仙游碧落·四百档';
const 首舞 = '仙游碧落·六百档首舞';
const 三舞 = '仙游碧落·三次翾舞';
const 空中 = '穗穗空中';
const 点翠 = '点翠';
const 普通闪 = '闪避';
const 特闪 = '闪避·拨云雾见';
const 特闪待用 = '拨云雾见待用';
const 特闪后 = '拨云雾见后';
const 反击待用 = '穗穗闪避反击待用';
const 反 = '闪避反击·浣尘时';
const 常 = [1, 2, 3, 4].map(n => `普攻·浣尘时第${n}段`);
const 强 = [1, 2, 3, 4].map(n => `普攻·濯雨时第${n}段`);
const 连段 = [2, 3, 4].map(n => `普攻第${n}段待用`);
const 常技 = '共鸣技能·浣尘时';
const 强技 = '共鸣技能·濯雨时';
const 共冷却 = '浣尘时/濯雨时共鸣技能';
const 醒 = '醒春潮';
const 变 = '泠泠漱玉声';
const 延 = '渌水盈盈';
const 解 = '康衢之谣';
const 重 = '重击·濯雨时';
const 重收 = '重击·濯雨时收招待用';
const 松手 = '重击·濯雨时松手待用';
const 枕露 = '重明枕露';
const 裁风 = '飞燕裁风';
const 常落 = '空中攻击·浣尘时';
const 常入 = '普通切入·浣尘时';
const 强入 = '普通切入·濯雨时';
const 固有 = '近水纳天光';
const 润物冷却 = '润物';
const 固有冷却 = '近水纳天光';
const 点翠冷却 = '点翠';
const 抗性源 = '山河水境·虚湮';
const 暴伤源 = '霞铺万顷欲流金';

const has = (s: State, name: string) => s.states.has(name);
const value = (s: State, resource: string) => s.resources[resource].value;
const gain = (resource: string, amount: number): Gain => ({ resource, amount });
const estimate = (resource: string, amount: number): Gain => ({
  resource,
  amount,
  estimate: {
    source: 'BV1pN3s6KETi 01:39–01:43、03:06–03:16、04:12–04:20；未显示精确数值，按回路条和对应命中次数分配',
    method: 'gauge_reading',
  },
});
const repeats = (id: number, count: number) => Array<number>(count).fill(id);
const marker = (name: string, seconds?: number) => ({ name, seconds });
const ice = (): Support => ({ negativeStatus: { name: GLACIO_CHAFE, stacks: 1 } });
const regularHits = [
  [1110001001],
  [1110002001, 1110002002],
  [1110003007, 1110003012, 1110003013],
  [1110004001, ...repeats(1110004109, 5)],
];
const rainHits = [
  [...repeats(11100060010, 2), ...repeats(11100060020, 2)],
  [11100070000, ...repeats(11100070010, 2), ...repeats(11100070020, 2), 11100070030, 11100070040],
  [11100080010, 11100080020, 11100080030, 11100080040].flatMap(id => repeats(id, 3)),
  [11100090020],
];
const regularGains = [[20], [20, 20], [20, 20, 20], [20, 8, 8, 8, 8, 8]];
const rainGains = [
  [20, 20, 20, 20],
  [24, 12, 12, 12, 12, 24, 24],
  [17, 17, 16, 17, 17, 16, 17, 17, 16, 17, 17, 16],
  [200],
];
function gains(resource: string, amounts: number[]) {
  return Object.fromEntries(amounts.map((amount, index) => [index, estimate(resource, amount)]));
}
const heavyHits = [...repeats(11100140010, 10), 11100140020];
const heavyGains = [...Array<number>(10).fill(10), 100];
const release = Array.from({ length: 11 }, (_, i) => `重击·濯雨时·第${i}击后松手`);
const actions: Action[] = [
  ...常.map(
    (id, i): Action => ({
      id,
      input: 'basicAttack',
      node: 1,
      damageType: 'basic',
      counter: false,
      hits: regularHits[i],
      hitGains: gains(水, regularGains[i]),
    }),
  ),
  ...强.map(
    (id, i): Action => ({
      id,
      input: 'basicAttack',
      node: 7,
      damageType: 'basic',
      counter: false,
      hits: rainHits[i],
      hitGains: gains(芳, rainGains[i]),
    }),
  ),
  {
    id: 常入,
    input: 'swapIn',
    swap: 'in',
    node: 1,
    damageType: 'basic',
    hits: regularHits[0],
    hitGains: gains(水, regularGains[0]),
  },
  {
    id: 强入,
    input: 'swapIn',
    swap: 'in',
    node: 7,
    damageType: 'basic',
    hits: rainHits[0],
    hitGains: gains(芳, rainGains[0]),
  },
  {
    id: 反,
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    counter: true,
    hits: [1110200002, 1110200003, 1110200004],
    hitGains: gains(水, [20, 20, 20]),
  },
  {
    id: 常技,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: repeats(1110105001, 6),
    gain: gain(水, 40),
    cooldown: 共冷却,
    cooldownSeconds: 6,
    selectionResource: 水,
  },
  {
    id: 强技,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: [...repeats(1110105002, 6), 1110105003],
    gain: gain(芳, 100),
    cooldown: 共冷却,
    cooldownSeconds: 6,
  },
  {
    id: 醒,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    attribute: 'maxHp',
    hits: [1110010001],
    cost: gain(水, 120),
    selectionResource: 水,
    cooldown: 醒,
    cooldownSeconds: 15,
  },
  { id: 变, input: 'intro', swap: 'in', node: 6, damageType: 'intro', attribute: 'maxHp', hits: [1110022001] },
  { id: 解, input: 'liberation', hits: [], cooldown: 解, cooldownSeconds: 25, cost: gain('resonance', 175) },
  {
    id: 重,
    input: 'heavyAttack',
    node: 7,
    damageType: 'heavy',
    staminaCost: 20,
    hits: heavyHits,
    hitGains: gains(芳, heavyGains),
  },
  ...release.map(
    (id, i): Action => ({
      id,
      input: 'heavyAttack',
      node: 7,
      damageType: 'heavy',
      staminaCost: 20,
      explicitVariant: true,
      hits: heavyHits.slice(0, i),
      hitGains: gains(芳, heavyGains.slice(0, i)),
    }),
  ),
  { id: 枕露, input: 'heavyAttack', node: 7, damageType: 'basic', staminaCost: 30, hits: [1110015001] },
  { id: 裁风, input: 'basicAttack', node: 7, damageType: 'basic', staminaCost: 30, hits: [1110015002] },
  { id: 常落, input: 'basicAttack', node: 1, damageType: 'basic', staminaCost: 30, hits: [1110011001] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: 普通闪, input: 'dodge', hits: [], staminaCost: 20 },
  { id: 特闪, input: 'dodge', hits: [], staminaCost: 20 },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: 延, input: 'swapOut', swap: 'out', handover: true, explicitVariant: true, hits: [], selectionResource: 芳 },
];

function efficiency(s: State, scale: number, cap: number) {
  return Math.min(cap, Math.max(0, (s.energyRegen ?? 1) - 2) * scale);
}
function brilliance(s: State, seconds: number, enabled: boolean): Support {
  return {
    states: [marker(重明, seconds)],
    ...(enabled && {
      buffs: [
        {
          source: 重明,
          scope: 'active',
          stat: 'damageBonus',
          value: efficiency(s, 0.2, 0.12),
          seconds,
          untilState: 飞仙,
        },
      ],
    }),
  };
}
function enterRain(s: State, fromIntro: boolean): Support {
  const effect: Support = {
    costs: [gain(芳, value(s, 芳)), ...(fromIntro ? [gain(水, value(s, 水))] : [])],
    states: [marker(雨, 15), marker(空中)],
  };
  if (!s.cooldowns.has(润物冷却)) {
    const multiplier = s.sequence >= 4 ? 1.5 : 1;
    effect.cooldowns = [{ group: 润物冷却, seconds: 25 }];
    effect.entryHealing = {
      heal: {
        source: '润物',
        attribute: 'maxHp',
        node: 2,
        rates: entryHealingRates.map(([flat, ratio]) => [flat * multiplier, ratio * multiplier] as const),
      },
      ...(s.passives.has(固有) && {
        periodic: {
          state: '春生',
          count: 10,
          interval: 2,
          heal: { source: '春生', attribute: 'maxHp', flat: 62 * multiplier, ratio: 0.0034 * multiplier },
        },
      }),
    };
  }
  return effect;
}
function leaveRain(s: State): Support {
  return { costs: [gain(芳, value(s, 芳))], removeStates: [雨, 点翠, 重收, 松手, ...连段, 特闪待用, 特闪后, 反击待用] };
}
function endDance(s: State): Support {
  return { costs: [gain(舞次, value(s, 舞次))], removeStates: [飞仙, 额外增伤, 首舞, 三舞] };
}
function stage(s: State) {
  const index = 连段.findIndex(name => has(s, name));
  return index < 0 ? 0 : index + 1;
}

export const suisui: CharacterModel = {
  id: 1110,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  actions,
  resources: { resonance: 175, [水]: 120, [芳]: 600, [舞次]: 3 },
  passives: [固有, '浮光跃金处'],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  passiveCooldowns: [固有冷却],
  cooldownGroups: [润物冷却, 点翠冷却],
  clearStatesOnEcho: [...连段, 特闪待用, 特闪后, 反击待用, 重收],
  derivedStates: [空中, 松手, 额外增伤, 首舞, 三舞],
  validInitialState(s) {
    return (
      连段.filter(name => has(s, name)).length <= 1 &&
      (has(s, 雨) ? value(s, 水) === 0 : value(s, 芳) === 0) &&
      (!has(s, 重收) || (has(s, 雨) && !has(s, 空中))) &&
      (!has(s, 松手) || (has(s, 雨) && has(s, 空中))) &&
      (!has(s, 反击待用) || !has(s, 雨)) &&
      !(has(s, 特闪待用) && has(s, 特闪后)) &&
      !has(s, 飞仙) &&
      !value(s, 舞次) &&
      (!has(s, 点翠) || (has(s, 雨) && s.sequence >= 3 && s.active)) &&
      !has(s, 额外增伤) &&
      !has(s, 首舞) &&
      !has(s, 三舞) &&
      !has(s, 重明) &&
      !has(s, 烟岚)
    );
  },
  airborne: s => has(s, 空中),
  resolve(s) {
    const rain = has(s, 雨);
    const airborne = has(s, 空中);
    const basic =
      airborne || has(s, 松手)
        ? rain
          ? 裁风
          : 常落
        : !rain && has(s, 反击待用)
          ? 反
          : rain && s.previous === 'dodgeSuccess' && !has(s, 特闪后)
            ? 强[0]
            : (rain ? 强 : 常)[s.previous === 特闪 ? 0 : stage(s)];
    return {
      basicAttack: basic,
      heavyAttack: rain ? (has(s, 重收) ? 枕露 : 重) : basic,
      resonanceSkill: rain ? 强技 : value(s, 水) >= 120 ? 醒 : 常技,
      liberation: 解,
      dodge: has(s, 特闪待用) && !airborne ? 特闪 : 普通闪,
      jump: '起跳',
      land: '落地',
      swapIn: rain ? 强入 : 常入,
      swapOut: '切出',
      intro: 变,
    };
  },
  check(id, s) {
    if ((id === 重 || release.includes(id)) && (!has(s, 雨) || has(s, 空中) || has(s, 松手)))
      return { type: 'not_applicable' };
    if (id === 枕露 && !has(s, 重收)) return { type: 'not_applicable' };
    if (id === '落地' && !has(s, 空中)) return { type: 'grounded' };
    if (id === '起跳' && has(s, 空中)) return { type: 'airborne' };
    if (id === 醒 && value(s, 水) < 120)
      return { type: 'insufficient_resource', resource: 水, current: value(s, 水), required: 120 };
    if (has(s, 松手) && ![裁风, '切出', 延].includes(id)) return { type: 'pending_state', state: 松手 };
  },
  adjustAction(a, s) {
    const passive = s.passives.has(固有) && !s.cooldowns.has(固有冷却);
    if ((a.id === 醒 || a.id === 变) && a.damageType && passive) {
      return {
        ...a,
        hits: [a.id === 醒 ? 1110010002 : 1110022002],
        modifiers: [
          { source: 固有, stat: 'critRate', value: 0.8 },
          { source: 固有, stat: 'glacioBonus', value: 2.4 },
        ],
      };
    }
    if (
      a.damageType &&
      s.sequence >= 5 &&
      (强.includes(a.id) || a.id === 强入 || a.id === 重 || release.includes(a.id))
    ) {
      return { ...a, hits: a.hits.map(id => id + 1) };
    }
    return a;
  },
  modifiers(a, s) {
    if (s.sequence >= 6 && (a.id === 醒 || a.id === 变))
      return [{ source: '不负江山锦绣心', stat: 'critDamage', value: 5 }];
    return [];
  },
  onCast(a, s) {
    if (a.id === 醒 || a.id === 变)
      return { ...enterRain(s, a.id === 变), removeStates: [...连段, 特闪待用, 特闪后, 反击待用, 重收, 松手, 点翠] };
    if (a.id === 解) return { states: [marker(领域, 30)], removeStates: [...连段, 特闪待用, 特闪后, 反击待用, 重收] };
    if (a.id === 延) {
      const tier = Math.floor(value(s, 芳) / 200);
      const field = has(s, 领域);
      const effect = leaveRain(s);
      const light = brilliance(s, 6, field && tier >= 2);
      return {
        ...effect,
        removeStates: [...(effect.removeStates ?? []), 空中, 飞仙, 额外增伤, 首舞, 三舞],
        costs: [...(effect.costs ?? []), gain(舞次, value(s, 舞次))],
        states: [
          ...(light.states ?? []),
          ...(field
            ? [
                marker(飞仙, 30),
                ...(tier >= 2 ? [marker(额外增伤)] : []),
                ...(tier === 3 ? [marker(首舞), marker(三舞)] : []),
              ]
            : []),
        ],
        gains: field && tier ? [gain(舞次, tier)] : [],
        buffs: [{ source: 延, scope: 'team', stat: 'amplification', value: 0.25, seconds: 30 }, ...(light.buffs ?? [])],
      };
    }
    if (a.id === 强技 || a.id === 常技) {
      return {
        removeStates: [空中, ...连段, 特闪后, 重收, 松手, 反击待用],
        states: [marker(特闪待用), ...(a.id === 强技 && s.sequence >= 3 ? [marker(连段[2]), marker(点翠)] : [])],
      };
    }
    if (a.id === 特闪) return { removeStates: [特闪待用], states: [marker(特闪后)] };
    if (a.id === 普通闪) return { removeStates: [...连段, 特闪待用, 特闪后, 反击待用, 重收] };
    if (a.id === '起跳') return { states: [marker(空中)], removeStates: [...连段, 特闪待用, 特闪后, 反击待用, 重收] };
    if (a.id === '落地' || [常落, 裁风, 枕露].includes(a.id))
      return { removeStates: [空中, 松手, 重收, ...连段, 特闪待用, 特闪后, 反击待用] };
    if (a.id === '切出') return { removeStates: [点翠, 空中, ...连段, 特闪待用, 特闪后, 反击待用, 重收, 松手] };
    if (a.id === 强[3] && has(s, 点翠) && !s.cooldowns.has(点翠冷却)) {
      return { removeStates: [点翠], gains: [gain(芳, 350)], cooldowns: [{ group: 点翠冷却, seconds: 25 }] };
    }
    return {};
  },
  onHit(a, s, index) {
    if ((a.id === 醒 || a.id === 变) && index === 0) {
      return {
        ...ice(),
        ...(s.passives.has(固有) && !s.cooldowns.has(固有冷却) && { cooldowns: [{ group: 固有冷却, seconds: 25 }] }),
      };
    }
    if (a.id === 强[3]) return ice();
    return {};
  },
  onFinish(a) {
    const stage = a.id === 常入 || a.id === 强入 ? 0 : a.id === 反 ? 2 : Math.max(常.indexOf(a.id), 强.indexOf(a.id));
    if (stage >= 0)
      return {
        removeStates: [...连段, 特闪后, 重收, 松手, 反击待用],
        states: [marker(特闪待用), ...(stage < 3 ? [marker(连段[stage])] : [])],
      };
    if (a.id === 重) return { removeStates: [...连段, 特闪后, 反击待用], states: [marker(重收), marker(特闪待用)] };
    if (release.includes(a.id))
      return { removeStates: [...连段, 特闪后, 反击待用, 重收], states: [marker(松手), marker(空中)] };
    return {};
  },
  canAssumeDodgeSuccess: s => [普通闪, 特闪].includes(s.previous ?? ''),
  onDodgeSuccess(s) {
    const rain = has(s, 雨);
    return {
      ...(!rain && { states: [marker(反击待用)] }),
      ...(has(s, 特闪后) && { gains: [rain ? gain(芳, 102) : gain(水, 35)] }),
      removeStates: rain && has(s, 特闪后) ? [] : 连段,
    };
  },
  onExpiryEffect(name, s) {
    if (name === 雨) return leaveRain(s);
    if (name === 领域 || name === 飞仙) return endDance(s);
  },
  periodicResources: [
    {
      state: 翾舞,
      interval: 6,
      enabled: s => !s.active && has(s, 领域) && has(s, 飞仙) && value(s, 舞次) > 0,
      cost: gain(舞次, 1),
      afterTick(s) {
        const first = has(s, 首舞);
        const light = brilliance(
          s,
          s.sequence >= 1 && has(s, 额外增伤) && value(s, 舞次) === 0 && has(s, 三舞) ? 12 : 6,
          has(s, 额外增伤),
        );
        return {
          ...ice(),
          ...light,
          states: light.states,
          ...(first && {
            removeStates: [首舞],
            outroRelay: { source: '烟岚交接', untilState: 飞仙, grant: { name: 烟岚, seconds: 14 } },
          }),
          heals: [{ source: 翾舞, target: 'active', attribute: 'maxHp', node: 3, rates: danceHealingRates }],
        };
      },
    },
  ],
  onPartyStatus(e, s) {
    const buffs: Buff[] = [];
    const field = has(s, 领域);
    const extend = field && e.type !== 'consumed' && e.status !== HAVOC_BANE && e.status !== '电磁爆发';
    const havoc = field && e.type === 'consumed' && e.status === HAVOC_BANE;
    if (havoc)
      buffs.push(
        { source: 抗性源, scope: 'self', stat: 'havocDefenseIgnore', value: 0.06, seconds: 30 },
        { source: 抗性源, scope: 'self', stat: 'havocResistance', value: -0.12, seconds: 30 },
      );
    if (s.sequence >= 2 && (extend || havoc))
      buffs.push({ source: 暴伤源, scope: 'self', stat: 'critDamage', value: 0.5, seconds: 30, whilePartyState: 领域 });
    if (e.originStates.has(烟岚) && (e.type === 'consumed' || s.sequence >= 1))
      buffs.push({
        source: 烟岚攻击,
        scope: 'self',
        stat: 'attackPercent',
        value: efficiency(s, 0.1 / 0.12, 0.5),
        seconds: 6,
        untilState: 烟岚,
      });
    return {
      ...(extend && { limit: { source: `山河水境·${e.status}上限`, stacks: 3, seconds: 15 } }),
      originBuffs: buffs,
    };
  },
};
