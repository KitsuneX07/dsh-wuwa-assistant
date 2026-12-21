import type { Action, CharacterModel, Gain, HitModifier, State } from '../../../engine/model.ts';
import type { Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 战势 = '战势',
  权炳 = '权炳',
  威慑 = '威慑',
  冕 = '以众愿为冕',
  烈阳次数 = '烈阳次数';
const 荣誉 = '荣誉的加护',
  炽盛 = '炽盛决意',
  脱战 = '脱战4秒';
const 俯首 = '俯首之刻',
  界域 = '王之界域',
  空中 = '空中',
  闪避待用 = '闪避反击待用';
const 旋切待用 = '旋切待用',
  升拳待用 = '升拳待用',
  跃空待用 = '跃空待用',
  落袭待用 = '落袭待用';
const 斩锋升拳待用 = '斩锋升拳待用';
const 震荡 = '落袭·震荡波待命中';
const 普攻 = ['普攻第一段', '普攻第二段', '普攻第三段', '普攻第四段'];
const 普攻状态 = 普攻.slice(0, 3).map(id => `${id}已用`);
const 鸣铁 = '重击·鸣铁',
  后撤 = '重击·烁雷·后撤',
  旋切 = '重击·烁雷·旋切',
  升拳 = '重击·烁雷·升拳';
const 闪反 = '闪避反击',
  闪反鸣铁 = '闪避反击·重击·鸣铁',
  闪反后撤 = '闪避反击·烁雷·后撤';
const 下落 = '空中攻击',
  空闪 = '空中闪避反击';
const 斩锋 = '斩锋',
  迅击 = '不败恒阳·迅击',
  跃空 = '不败恒阳·跃空',
  落袭 = '不败恒阳·落袭';
const 迅击取消 = `${迅击}·提前取消`,
  跃空取消 = `${跃空}·提前取消`;
const 闪反迅击 = '闪避反击·不败恒阳·迅击',
  落袭起手 = `${落袭}·起手`;
const 誓锋 = '誓锋不殒',
  赫日 = '赫日威临',
  烈阳 = '赫日威临·烈阳',
  终结 = '赫日威临·不朽者之肃';
const 交互中断 = '赫日威临·交互中断';
const 变奏 = '灼金的巡行',
  延奏 = '不屈的战歌';
const 二链 = '于血戮中涤尘',
  四链 = '于荣辉中孤行',
  六链 = '于耀光中刻名';
const 技能派生 = [跃空待用, 落袭待用];
const 连招 = [...普攻状态, 闪避待用, 升拳待用, 斩锋升拳待用, ...技能派生];
const 窗口 = [旋切待用, ...连招];
const value = (s: State, resource: string) => s.resources[resource].value;
const full = (s: State, resource: string) => value(s, resource) === s.resources[resource].max;
const air = (s: State) => s.states.has(空中);
const stopped = (s: State) => s.states.has(俯首);
const crownCap = (sequence: number) => (sequence >= 6 ? 4 : sequence >= 1 ? 2 : 1);
const gain = (resource: string, amount: number): Gain => ({ resource, amount });
const estimate = (resource: string, amount: number, source: string): Gain => ({
  resource,
  amount,
  estimate: { method: 'gauge_reading', source },
});
const 战势估测 = 'BV1LxeDzME7t 02:27–02:33；鱼头回路图与技能解析；分配各击紫条回复';
const 权炳估测 =
  'BV1LxeDzME7t 06:00–06:36；变奏20、斩锋10、誓锋40，按太阳环变化估测常态逐击；日文Wiki基本攻撃节确认后撤+旋切15与升拳7.5';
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
function normal(action: Attack, war: readonly number[], power: readonly number[]): Attack {
  return {
    ...action,
    hitGains: Object.fromEntries(
      action.hits.map((_, i) => [
        i,
        [
          ...(war[i] ? [estimate(战势, war[i], 战势估测)] : []),
          ...(power[i] ? [estimate(权炳, power[i], 权炳估测)] : []),
        ],
      ]),
    ),
  };
}
const basics = [
  normal(attack(普攻[0], 'basicAttack', 1, 'basic', [1306001001]), [20], [2]),
  normal(attack(普攻[1], 'basicAttack', 1, 'basic', [1306002001, 1306002002]), [15, 15], [2, 2]),
  normal(attack(普攻[2], 'basicAttack', 1, 'basic', [1306003001, 1306003002, 1306003003]), [15, 15, 20], [2, 2, 2]),
  normal(attack(普攻[3], 'basicAttack', 1, 'basic', [1306004001, 1306004002, 1306004003]), [15, 15, 20], [2, 2, 2]),
];
const powerAttack = (a: Attack, power: number[]) => normal(a, [], power);
const falling = attack(落袭, 'resonanceSkill', 7, 'heavy', [1306420102, 1306420103]);
const actions: Action[] = [
  ...basics,
  {
    ...normal(attack(鸣铁, 'heavyAttack', 1, 'heavy', repeat(1306050001, 3)), [17, 17, 16], [2, 2, 2]),
    staminaCost: 20,
    selectionResource: 战势,
  },
  {
    ...powerAttack(attack(后撤, 'heavyAttack', 1, 'heavy', [1306210101]), [3]),
    cost: gain(战势, 100),
    selectionResource: 战势,
  },
  {
    ...powerAttack(attack(旋切, 'basicAttack', 1, 'heavy', [1306211101, 1306211102, 1306211102]), [4, 4, 4]),
    staminaCost: 20,
    castInput: 'heavyAttack',
  },
  {
    ...powerAttack(attack(升拳, 'jump', 1, 'heavy', [1306311101, 1306311102]), [3.75, 3.75]),
    cost: gain(战势, 100),
    staminaCost: 20,
    selectionResource: 战势,
    castInput: 'heavyAttack',
  },
  {
    ...normal(attack(闪反, 'basicAttack', 1, 'basic', [1306700001, 1306700002]), [15, 15], [2, 2]),
    counter: true,
    selectionResource: 权炳,
  },
  {
    ...normal(attack(闪反鸣铁, 'basicAttack', 1, 'heavy', repeat(1306710001, 3)), [17, 17, 16], [2, 2, 2]),
    counter: true,
    selectionResource: 战势,
  },
  {
    ...powerAttack(attack(闪反后撤, 'basicAttack', 1, 'heavy', [1306720001]), [3]),
    counter: true,
    selectionResource: 权炳,
  },
  { ...normal(attack(下落, 'basicAttack', 1, 'basic', [1306200001, 1306200002]), [25, 25], [3, 3]), staminaCost: 30 },
  {
    ...normal(attack(空闪, 'basicAttack', 1, 'basic', [1306730001, 1306730002]), [25, 25], [3, 3]),
    staminaCost: 30,
    counter: true,
    selectionResource: 权炳,
  },
  {
    ...normal(
      attack(斩锋, 'resonanceSkill', 2, 'resonanceSkill', [1306301001, 1306301002, 1306301003]),
      [34, 33, 33],
      [],
    ),
    gain: gain(权炳, 10),
    cooldown: 'resonanceSkill',
    cooldownSeconds: 15,
    selectionResource: 权炳,
  },
  {
    ...attack(迅击, 'resonanceSkill', 7, 'resonanceSkill', [1306410001, 1306410002]),
    staminaCost: 10,
    selectionResource: 权炳,
  },
  { id: 迅击取消, input: 'resonanceSkill', hits: [], staminaCost: 10, explicitVariant: true },
  { id: 跃空取消, input: 'resonanceSkill', hits: [], staminaCost: 10, explicitVariant: true },
  {
    ...attack(闪反迅击, 'resonanceSkill', 7, 'resonanceSkill', [1306740001, 1306740002]),
    staminaCost: 10,
    counter: true,
    selectionResource: 权炳,
  },
  { ...attack(跃空, 'resonanceSkill', 7, 'resonanceSkill', [1306411001, 1306411002, 1306411003]), staminaCost: 10 },
  { ...falling, cost: gain(权炳, 100), gain: gain(威慑, 1), selectionResource: 权炳 },
  {
    ...falling,
    id: 落袭起手,
    hits: falling.hits.slice(0, 1),
    cost: gain(权炳, 100),
    gain: gain(威慑, 1),
    explicitVariant: true,
    selectionResource: 权炳,
  },
  {
    ...attack(誓锋, 'liberation', 3, 'heavy', [
      ...repeat(1306640001, 2),
      ...repeat(1306640002, 3),
      ...repeat(1306640001, 2),
      1306640004,
    ]),
    cost: gain('resonance', 125),
    gain: gain(权炳, 40),
    cooldown: 誓锋,
    cooldownSeconds: 25,
  },
  {
    id: 赫日,
    input: 'liberation',
    hits: [],
    cost: gain(威慑, 2),
    cooldown: 赫日,
    cooldownSeconds: 25,
    explicitVariant: true,
    selectionResource: 威慑,
  },
  {
    ...attack(烈阳, 'basicAttack', 3, 'heavy', [1306610101]),
    gain: gain(烈阳次数, 1),
    castInput: 'heavyAttack',
    selectionResource: 烈阳次数,
  },
  {
    ...attack(终结, 'liberation', 3, 'heavy', [1306690101, 1306690103, ...repeat(1306690102, 10)]),
    explicitVariant: true,
    cooldown: 终结,
    cooldownSeconds: 3,
  },
  { id: 交互中断, input: 'liberation', hits: [], continuation: true, explicitVariant: true },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '起跳', input: 'jump', hits: [], selectionResource: 战势 },
  { id: '落地', input: 'land', hits: [] },
  { ...basics[0], id: '切入', input: 'swapIn', swap: 'in' },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: 延奏, input: 'swapOut', swap: 'out', handover: true, explicitVariant: true, hits: [] },
  {
    ...attack(变奏, 'intro', 6, 'intro', repeat(1306800001, 2)),
    swap: 'in',
    gain: gain(战势, 100),
    extraGain: gain(权炳, 20),
  },
];
const is = (s: State, name: string) => s.states.has(name);
function groundBasic(s: State) {
  if (is(s, 闪避待用)) return full(s, 权炳) ? 闪反后撤 : full(s, 战势) ? 闪反鸣铁 : 闪反;
  if (is(s, 旋切待用)) return 旋切;
  if (is(s, 升拳待用) && full(s, 战势)) return 升拳;
  const previous = 普攻状态.findIndex(name => is(s, name));
  return 普攻[previous + 1];
}
function basic(s: State) {
  if (stopped(s)) return air(s) ? 下落 : full(s, 烈阳次数) ? 终结 : 烈阳;
  if (air(s)) {
    if (is(s, 闪避待用)) return full(s, 权炳) ? 闪反迅击 : 空闪;
    if (is(s, 跃空待用)) return 跃空;
    if (is(s, 落袭待用)) return 落袭;
    return 下落;
  }
  return groundBasic(s);
}
function skill(s: State) {
  if (stopped(s)) return 斩锋;
  if (is(s, 闪避待用) && full(s, 权炳)) return 闪反迅击;
  if (air(s) && is(s, 跃空待用)) return 跃空;
  if (air(s) && is(s, 落袭待用)) return 落袭;
  if (is(s, 斩锋升拳待用) && full(s, 战势)) return 升拳;
  return full(s, 权炳) ? 迅击 : 斩锋;
}
const enhanced = [后撤, 闪反后撤, 旋切, 升拳, 落袭, 落袭起手, 烈阳, 终结];
const s3Id = (id: number) =>
  (
    ({
      1306210101: 1306210201,
      1306211101: 1306211201,
      1306211102: 1306211202,
      1306311101: 1306311201,
      1306311102: 1306311202,
      1306720001: 1306210201,
      1306420102: 1306420202,
      1306420103: 1306420203,
      1306610101: 1306610201,
      1306620101: 1306620201,
      1306630101: 1306630201,
      1306690101: 1306690201,
      1306690102: 1306690202,
      1306690103: 1306690203,
    }) as Record<number, number>
  )[id] ?? id;
export const augusta: CharacterModel = {
  id: 1306,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  actions,
  modeledSequences: [1, 2, 3, 4, 5, 6],
  timeStopState: 俯首,
  dismissAlliesOnFinish: 终结,
  resources: { resonance: 125, [战势]: 100, [权炳]: 100, [威慑]: 2, [冕]: 1, [烈阳次数]: 9 },
  passives: [荣誉, 炽盛],
  passiveCooldowns: [荣誉],
  cooldownGroups: [六链],
  initialResources(s) {
    return s.passives.has(炽盛) && !s.states.has(脱战)
      ? { [威慑]: s.states.has(俯首) ? 0 : 1, [冕]: crownCap(s.sequence) }
      : undefined;
  },
  resourceMax(resource, sequence) {
    return resource === 冕 ? crownCap(sequence) : undefined;
  },
  validInitialState(s) {
    const allowed = [空中, 俯首, 界域, 脱战, ...窗口];
    return (
      [...s.states].every(name => allowed.includes(name)) &&
      [威慑, 冕, 烈阳次数].every(name => Number.isInteger(value(s, name))) &&
      (!stopped(s) ? !value(s, 烈阳次数) : s.active && is(s, 界域) && value(s, 威慑) === 0) &&
      普攻状态.filter(name => is(s, name)).length <= 1 &&
      技能派生.filter(name => is(s, name)).length <= 1 &&
      (!技能派生.some(name => is(s, name)) || (air(s) && full(s, 权炳)))
    );
  },
  airborne: air,
  derivedStates: [震荡],
  resolve(s) {
    return {
      basicAttack: basic(s),
      heavyAttack: stopped(s) ? (full(s, 烈阳次数) ? 终结 : 烈阳) : full(s, 战势) ? 后撤 : 鸣铁,
      resonanceSkill: skill(s),
      liberation: stopped(s) && full(s, 烈阳次数) ? 终结 : 誓锋,
      jump: !stopped(s) && full(s, 战势) ? 升拳 : '起跳',
      land: '落地',
      dodge: '闪避',
      swapIn: '切入',
      swapOut: '切出',
      intro: 变奏,
    };
  },
  check(id, s) {
    if (stopped(s) && ![烈阳, 终结, 交互中断, '闪避', 下落, '落地'].includes(id))
      return { type: 'pending_state', state: 俯首 };
    if (id === 赫日 && !full(s, 威慑))
      return { type: 'insufficient_resource', resource: 威慑, current: value(s, 威慑), required: 2 };
    if ([终结, 交互中断].includes(id) && !stopped(s)) return { type: 'not_applicable' };
    if ([升拳, 后撤, 鸣铁, 旋切, 斩锋, '起跳'].includes(id) && air(s)) return { type: 'airborne' };
    if ([下落, 空闪, 跃空, 落袭, 落袭起手, '落地'].includes(id) && !air(s)) return { type: 'grounded' };
    if (id === 迅击取消 && skill(s) !== 迅击) return { type: 'not_applicable' };
    if (id === 跃空取消 && skill(s) !== 跃空) return { type: 'not_applicable' };
    if (id === 落袭起手 && basic(s) !== 落袭) return { type: 'not_applicable' };
    if (id === 烈阳 && (!stopped(s) || full(s, 烈阳次数) || air(s))) return { type: 'not_applicable' };
  },
  adjustAction(a, s) {
    if (!a.damageType) return a;
    let hits = a.hits;
    if (a.id === 烈阳) hits = [1306610101 + (value(s, 烈阳次数) % 3) * 10000];
    if (s.sequence >= 3 && enhanced.includes(a.id)) hits = hits.map(s3Id);
    return { ...a, hits };
  },
  transfer: {
    source: 延奏,
    stat: 'amplification',
    value: 0.15,
    seconds: 14,
    untilSwap: true,
    onHandoverGains: [gain(威慑, 1), gain(冕, 1)],
  },
  onPartyCast(cast, s) {
    if (is(s, 界域) && cast.castInput === 'intro') return { source: 界域, shieldSeconds: 10 };
  },
  onDamage(_type, s) {
    if (s.passives.has(荣誉) && !s.cooldowns.has(荣誉))
      return { shields: [{ source: 荣誉, seconds: 5 }], cooldowns: [{ group: 荣誉, seconds: 0.5 }] };
    return {};
  },
  onCast(a, s) {
    if (a.id === 赫日)
      return {
        states: [
          { name: 俯首, seconds: 7 },
          { name: 界域, seconds: 30 },
        ],
        removeStates: [...窗口, 震荡],
      };
    if (a.id === 终结) return { removeStates: [俯首, 空中] };
    if (a.id === 交互中断) return { removeStates: [俯首], costs: [gain(烈阳次数, value(s, 烈阳次数))] };
    if (a.id === 变奏)
      return {
        ...(s.sequence >= 1 && { gains: [gain(冕, 1)] }),
        ...(s.sequence >= 4 && {
          buffs: [{ source: 四链, stat: 'attackPercent', value: 0.2, scope: 'team', seconds: 30 }],
        }),
      };
    if (s.sequence >= 6 && [旋切, 升拳].includes(a.id) && !s.cooldowns.has(六链))
      return { gains: [gain(冕, 2)], cooldowns: [{ group: 六链, seconds: 1 }] };
    return {};
  },
  onFinish(a, s) {
    const effect: Support = {};
    const id = a.id;
    if (id === 终结) return { costs: [gain(冕, value(s, 冕)), gain(烈阳次数, value(s, 烈阳次数))] };
    if ([赫日, 烈阳, 交互中断, 迅击取消, 跃空取消].includes(id)) return {};
    if ([后撤, 闪反后撤].includes(id)) return { removeStates: 连招, states: [{ name: 旋切待用 }] };
    if (id === 旋切) return { removeStates: 窗口 };
    if (id === 鸣铁 || id === 闪反鸣铁)
      return { removeStates: 连招, states: [{ name: 普攻状态[0] }, { name: 升拳待用 }] };
    if (id === 斩锋) return { removeStates: 窗口, states: [{ name: 斩锋升拳待用 }] };
    if ([迅击, 闪反迅击].includes(id)) return { removeStates: 窗口, states: [{ name: 空中 }, { name: 跃空待用 }] };
    if (id === 跃空) return { removeStates: 窗口, states: [{ name: 空中 }, { name: 落袭待用 }] };
    if ([落袭, 落袭起手].includes(id))
      return { removeStates: [空中, ...窗口], ...(id === 落袭起手 && { states: [{ name: 震荡 }] }) };
    if ([升拳, '起跳'].includes(id)) return { removeStates: 窗口, states: [{ name: 空中 }] };
    if (id === '闪避') return { removeStates: 连招.filter(name => !air(s) || !技能派生.includes(name)) };
    if (id === '切出' || id === 延奏) return { removeStates: [空中, ...连招] };
    if ([下落, 空闪, '落地', 变奏].includes(id)) return { removeStates: [空中, ...窗口] };
    const index = 普攻.indexOf(id === '切入' ? 普攻[0] : id);
    if (index >= 0)
      return { removeStates: id === '切入' ? 连招 : 窗口, states: index < 3 ? [{ name: 普攻状态[index] }] : [] };
    if (id === 闪反) return { removeStates: 窗口, states: [{ name: 普攻状态[1] }] };
    if (id === 誓锋) return { removeStates: [空中, ...窗口] };
    return effect;
  },
  onDodgeSuccess(s) {
    if (stopped(s)) return {};
    return { removeStates: 连招, states: [{ name: 闪避待用 }] };
  },
  onEchoCast() {
    return { removeStates: 连招 };
  },
  onEchoFinish(airborne) {
    return airborne ? { states: [{ name: 空中 }] } : { removeStates: [空中] };
  },
  expiryAction(name, s) {
    if (name === 俯首 && stopped(s)) return 终结;
  },
  onExpiryEffect(name, s) {
    if (name === 脱战 && s.passives.has(炽盛))
      return { gains: [gain(威慑, Math.max(0, 1 - value(s, 威慑))), gain(冕, crownCap(s.sequence))] };
  },
  delayedAttack: {
    state: 震荡,
    tick(s) {
      if (!is(s, 震荡) || stopped(s)) return;
      return { action: 落袭, fromHit: 1, effect: { removeStates: [震荡] } };
    },
  },
  onComplete(a, s) {
    if (s.sequence >= 6 && [旋切, 升拳].includes(a.id))
      return Array.from({ length: 2 }, () => ({ source: '怒霆', node: 1, damageType: 'heavy', attackMultiplier: 1 }));
    return [];
  },
  modifiers(_a, s) {
    const count = value(s, 冕);
    const mods: HitModifier[] = [];
    if (count) {
      mods.push({ source: 冕, stat: 'electroBonus', value: 0.15 * count });
      if (s.sequence >= 1) mods.push({ source: 冕, stat: 'critDamage', value: 0.15 * count });
      if (s.sequence >= 2) mods.push({ source: 冕, stat: 'critRate', value: 0.2 * count });
    }
    if (s.sequence >= 2) mods.push({ source: 二链, stat: 'critRateOverflow', threshold: 1, value: 2, cap: 1 });
    if (s.sequence >= 6) mods.push({ source: 六链, stat: 'critRateOverflow', threshold: 1.5, value: 2, cap: 0.5 });
    return mods;
  },
};
