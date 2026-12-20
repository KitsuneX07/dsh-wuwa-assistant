import type { Action, CharacterModel, Gain, State } from '../../../engine/model.ts';
import type { ErosionOperation, Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 小普攻 = ['一', '二', '三', '四'].map(n => `普攻·卡提希娅第${n}段`);
const 大普攻 = ['一', '二', '三', '四', '五'].map(n => `普攻·芙露德莉斯第${n}段`);
const 小重击 = '重击·卡提希娅';
const 小空攻 = '空中攻击·卡提希娅';
const 小闪反 = '闪避反击·卡提希娅';
const 小技能 = '此剑以人之名';
const 小变奏 = '此剑，为潮水的过去';
const 大重击 = '重击·芙露德莉斯';
const 强重 = '强化重击·芙露德莉斯';
const 上挑 = '上挑攻击·芙露德莉斯';
const 大空攻 = ['一', '二', '三'].map(n => `空中攻击·芙露德莉斯第${n}段`);
const 大闪反 = '闪避反击·芙露德莉斯';
const 大技能 = '此剑为潮浪之意';
const 大技能二 = '凭风斩浪破敌';
const 空中技能二 = '凭风斩浪破敌·空中取消';
const 大变奏 = '此剑，为自由的未来';
const 解放 = '听骑士从心祈愿';
const 终结 = '看潮怒风哮之刃';
const 化小 = '化身·卡提希娅';
const 空化小 = '化身·卡提希娅·空中';
const 化大 = '化身·芙露德莉斯';
const 空化大 = '化身·芙露德莉斯·空中';
const 延奏 = '听风潮为你祝颂';
const 大形态 = '芙露德莉斯';
const 显化 = '显化';
const 暂停 = '显化·暂停';
const 空中 = '空中';
const 二段技能 = '凭风斩浪破敌可用';
const 决意 = '决意';
const 集意 = '集意';
const 后续风蚀 = '听风潮斩断利刃·待附加';
const 二链 = '听风潮斩断利刃';
const 六链 = '尽一线挣扎自由';
const 剑影 = ['人权剑之影', '神权剑之影', '异权剑之影'];
const 权能 = ['人权之心', '神权之意', '异权之力'];
const 阈值 = [30, 60, 90, 120];
const 达成 = 阈值.map(n => `决意·已达${n}`);
const 暴伤 = 阈值.map(n => `因命运戴上冠冕·${n}`);
const 衔接 = (id: string) => `${id}·衔接`;
const 衔接状态 = [...小普攻, ...大普攻, ...大空攻, 强重, 上挑].map(衔接);
const isBig = (s: State) => s.states.has(大形态);
const isAir = (s: State) => s.states.has(空中);
const full = (s: State) => s.resources[决意].value >= 120;
const repeat = (id: number, n: number) => Array<number>(n).fill(id);
type Attack = Extract<Action, { node: number }>;
function attack(id: string, input: Action['input'], node: number, hits: number[], extra: Partial<Attack> = {}): Attack {
  return { id, input, node, hits, attribute: 'maxHp', damageType: 'basic', ...extra };
}
function will(amounts: number[]): Record<number, Gain> {
  return Object.fromEntries(
    amounts.map((amount, index) => [
      index,
      {
        resource: 决意,
        amount,
        estimate: {
          method: 'gauge_reading',
          source: 'wikiwiki.jp/w-w/カルテジア#ability_guide；BV1dfToz9EbK 13:45–14:15',
        },
      },
    ]),
  );
}
function bigAttack(id: string, input: Action['input'], hits: number[], amounts: number[], extra: Partial<Attack> = {}) {
  return attack(id, input, 7, hits, { hitGains: will(amounts), ...extra });
}

const smallBasics = [
  attack(小普攻[0], 'basicAttack', 1, [140900101]),
  attack(小普攻[1], 'basicAttack', 1, [140900201, 140900210, 140900211]),
  attack(小普攻[2], 'basicAttack', 1, [140900301, 140900311, 140900321, 140900331]),
  attack(小普攻[3], 'basicAttack', 1, [140900401, 140900401, 140900411, 140900402]),
];
const smallSkill = attack(小技能, 'resonanceSkill', 2, [...repeat(140901101, 3), 140901110], {
  cooldown: 小技能,
  cooldownSeconds: 14,
});
const plunge = attack(小空攻, 'basicAttack', 1, [140902101], { countsAsErosion: true, staminaCost: 30 });
const bigBasics = [
  bigAttack(大普攻[0], 'basicAttack', [140920101], [4]),
  bigAttack(大普攻[1], 'basicAttack', [140920201, 140920202, 140920203, 140920204], [5, 3, 3, 3]),
  bigAttack(大普攻[2], 'basicAttack', [140920301, 140920302, 140920303, 140920304], [3, 3, 3, 5]),
  bigAttack(大普攻[3], 'basicAttack', repeat(140920431, 5), [2, 2, 2, 2, 2]),
  bigAttack(大普攻[4], 'basicAttack', [140920531, 140920541], [4, 16]),
];
const air = [
  bigAttack(大空攻[0], 'basicAttack', [140927101, 140927102, 140927105], [2, 2, 2], { staminaCost: 5 }),
  bigAttack(大空攻[1], 'basicAttack', [140927110, 140927120, 140927111], [4, 4, 7], { staminaCost: 5 }),
  bigAttack(大空攻[2], 'basicAttack', [140927210], [10], { staminaCost: 30 }),
];
const secondSkill = bigAttack(
  大技能二,
  'resonanceSkill',
  [140925201, 140925201, ...repeat(140925221, 3)],
  [2, 2, 7, 8, 8],
  {
    damageType: 'resonanceSkill',
    consumeState: 二段技能,
  },
);
// Once these attacks reach the cancellation point, their remaining hits still land.
const pendingAttacks = [
  { action: smallBasics[3], fromHit: 0 },
  { action: smallSkill, fromHit: 0 },
  { action: bigBasics[3], fromHit: 0 },
  { action: bigBasics[4], fromHit: 1 },
  { action: secondSkill, fromHit: 2 },
].map(({ action, fromHit }) => ({
  action,
  fromHit,
  state: `${action.id}·待命中`,
  start: `${action.id}·起手`,
}));
const pendingStarts: Action[] = pendingAttacks.map(({ action, fromHit, start }) => ({
  ...action,
  id: start,
  explicitVariant: true,
  hits: action.hits.slice(0, fromHit),
  hitGains: Object.fromEntries(Object.entries(action.hitGains ?? {}).filter(([index]) => Number(index) < fromHit)),
}));
const transform = (a: Attack, id: string): Attack => ({
  ...a,
  id,
  input: 'liberation',
  castInput: 'basicAttack',
  cooldown: '化身',
  cooldownSeconds: 1.5,
});
const actions: Action[] = [
  ...smallBasics,
  attack(小重击, 'heavyAttack', 1, [...repeat(140904101, 3), 140904111], { staminaCost: 20 }),
  plunge,
  attack(小闪反, 'basicAttack', 1, [140900341, 140900351, 140900361, 140900371], { counter: true }),
  smallSkill,
  attack(小变奏, 'intro', 6, [...repeat(140904201, 3), 140904211], { damageType: 'intro', swap: 'in' }),
  ...bigBasics,
  ...air,
  ...pendingStarts,
  bigAttack(大闪反, 'basicAttack', [140920311, 140920312, 140920313, 140920314], [3, 3, 3, 5], { counter: true }),
  bigAttack(大重击, 'heavyAttack', [140921101, 140921102], [2, 6], { staminaCost: 20 }),
  bigAttack(强重, 'basicAttack', [140921201, 140921201, 140921301], [10, 10, 4], { staminaCost: 20 }),
  bigAttack(上挑, 'jump', [140920601, 140920601], [4, 4], { castInput: 'basicAttack' }),
  { ...air[2], id: '空中重击·芙露德莉斯', input: 'heavyAttack' },
  bigAttack(大技能, 'resonanceSkill', [...repeat(140925101, 4), 140925103], [1, 1, 1, 1, 9], {
    damageType: 'resonanceSkill',
  }),
  secondSkill,
  { ...secondSkill, id: 空中技能二, explicitVariant: true },
  bigAttack(大变奏, 'intro', [140921401, 140921402], [3, 7], { node: 6, damageType: 'intro', swap: 'in' }),
  {
    id: 解放,
    input: 'liberation',
    hits: [],
    cost: { resource: 'resonance', amount: 125 },
    cooldown: 解放,
    cooldownSeconds: 25,
  },
  attack(终结, 'liberation', 3, repeat(140900002, 7), {
    damageType: 'liberation',
    cost: { resource: 决意, amount: 120 },
    cooldown: 终结,
    cooldownSeconds: 25,
    selectionResource: 决意,
  }),
  transform(smallBasics[1], 化小),
  transform(plunge, 空化小),
  transform(bigBasics[1], 化大),
  transform(air[0], 空化大),
  { ...smallBasics[1], id: '切入·卡提希娅', input: 'swapIn', swap: 'in' },
  { ...plunge, id: '空中切入·卡提希娅', input: 'swapIn', swap: 'in', explicitVariant: true },
  { ...bigBasics[2], id: '切入·芙露德莉斯', input: 'swapIn', swap: 'in' },
  { ...air[0], id: '空中切入·芙露德莉斯', input: 'swapIn', swap: 'in', explicitVariant: true },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: 延奏, input: 'swapOut', swap: 'out', handover: true, explicitVariant: true, hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
];
const plunges = [小空攻, 空化小, '空中切入·卡提希娅'];
const smallEnhanced = new Set([...小普攻, 小重击, 小闪反, 小变奏, 化小, '切入·卡提希娅', ...plunges]);
const erosionFinish = [大普攻[4], 大空攻[1], 大技能二, 空中技能二];
function basic(s: State) {
  if (s.previous === 'dodgeSuccess') return isBig(s) ? 大闪反 : 小闪反;
  if (isAir(s)) return isBig(s) ? (大空攻.find(id => s.states.has(衔接(id))) ?? 大空攻[0]) : 小空攻;
  if (isBig(s)) {
    if (s.states.has(衔接(强重))) return 强重;
    if (s.states.has(衔接(上挑))) return 上挑;
    return 大普攻.find(id => s.states.has(衔接(id))) ?? 大普攻[0];
  }
  return 小普攻.find(id => s.states.has(衔接(id))) ?? 小普攻[0];
}
function skill(s: State) {
  return isBig(s) ? (s.states.has(二段技能) ? 大技能二 : 大技能) : 小技能;
}
function liberation(s: State) {
  if (isBig(s)) return full(s) ? 终结 : isAir(s) ? 空化小 : 化小;
  if (s.states.has(暂停)) return isAir(s) ? 空化大 : 化大;
  return 解放;
}
function godEffect(s: State): Support {
  return s.states.has(权能[1])
    ? {
        targetModifiers: [
          { source: 权能[1], stat: 'erosionAmplification', value: 0.5, nextIntervalMultiplier: 0.5, seconds: 12 },
        ],
      }
    : {};
}
function collect(s: State): Support {
  const swords = 剑影.filter(name => s.states.has(name));
  return {
    removeStates: swords,
    states: swords.map(name => ({ name: 权能[剑影.indexOf(name)] })),
    cooldownReductions: s.sequence >= 2 ? [{ group: 小技能, seconds: swords.length }] : [],
  };
}
function decisionCost(s: State) {
  return [{ resource: 决意, amount: s.resources[决意].value }];
}

export const cartethyia: CharacterModel = {
  id: 1409,
  version: '1',
  dataVersion: '3.8',
  resources: { [决意]: 120, [集意]: 9, resonance: 125 },
  actions,
  hitEnergy,
  passives: ['以心织就颂愿', '以风刻痕留蚀'],
  passiveCooldowns: [集意],
  cooldownGroups: [大技能, 集意],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  derivedStates: [大形态, 暂停, ...权能, ...达成, 后续风蚀, ...pendingAttacks.map(pending => pending.state)],
  delayedAttack: pendingAttacks.map(({ action, fromHit, state }) => ({
    state,
    tick: s => (s.states.has(state) ? { action: action.id, fromHit, effect: { removeStates: [state] } } : undefined),
  })),
  stateEndCooldowns: { [二段技能]: { group: 大技能, seconds: 14 } },
  airborne: isAir,
  validInitialState(s) {
    return (
      !s.resources[集意].value &&
      !s.resources[决意].value &&
      [...s.states].every(name => [空中, ...剑影, ...小普攻.map(衔接)].includes(name)) &&
      衔接状态.filter(name => s.states.has(name)).length <= 1
    );
  },
  resolve: s => ({
    basicAttack: basic(s),
    heavyAttack: isBig(s) ? (isAir(s) ? '空中重击·芙露德莉斯' : 大重击) : 小重击,
    resonanceSkill: skill(s),
    liberation: liberation(s),
    intro: isBig(s) ? 大变奏 : 小变奏,
    swapIn: isBig(s) ? '切入·芙露德莉斯' : '切入·卡提希娅',
    swapOut: '切出',
    jump: isBig(s) ? 上挑 : '起跳',
    land: '落地',
    dodge: '闪避',
  }),
  check(id, s) {
    const pending = pendingAttacks.find(attack => attack.start === id || attack.action.id === id);
    if (pending && s.states.has(pending.state)) return { type: 'pending_state', state: pending.state };
    if (pending?.start === id) {
      const selected = pending.action.input === 'resonanceSkill' ? skill(s) : basic(s);
      if (selected !== pending.action.id) return { type: 'replaced', by: selected };
    }
    if (id === 大技能 && s.cooldowns.has(大技能)) return { type: 'cooldown', group: 大技能 };
    if (id === 空中技能二 && !isAir(s)) return { type: 'grounded' };
    if (id === 空中技能二 && (!isBig(s) || !s.states.has(二段技能))) return { type: 'pending_state', state: 二段技能 };
    if (id.startsWith('空中切入') && id.endsWith('芙露德莉斯') !== isBig(s))
      return { type: 'replaced', by: isBig(s) ? '切入·芙露德莉斯' : '切入·卡提希娅' };
    if (id === '落地' && !isAir(s)) return { type: 'grounded' };
    if (['起跳', 上挑].includes(id) && isAir(s)) return { type: 'airborne' };
    if (id === 终结 && !full(s))
      return { type: 'insufficient_resource', resource: 决意, current: s.resources[决意].value, required: 120 };
  },
  adjustAction(a, s) {
    if (!a.damageType) {
      return a;
    }
    let hits = a.hits;
    if (plunges.includes(a.id)) {
      const count = 剑影.filter(name => s.states.has(name)).length;
      hits = [[140902101], [140902110], [140902120, 140902120, 140902122], repeat(140902130, 3)][count];
    }
    if (s.sequence >= 2 && smallEnhanced.has(a.id))
      hits = hits.map(id =>
        Number(`${({ 140900411: 140900401, 140902122: 140902120 } as Record<number, number>)[id] ?? id}1`),
      );
    if (s.sequence >= 3 && a.id === 终结) hits = repeat(1409000021, 7);
    return { ...a, hits };
  },
  modifiers(a, s) {
    const stacks = s.erosionStacks;
    // Small-form attacks that remain on the field keep their original damage source after transforming.
    const fleurdelysDamage = isBig(s) && (a.node === undefined || [3, 6, 7].includes(a.node));
    return [
      ...(stacks > 0 && s.passives.has('以风刻痕留蚀')
        ? [
            {
              source: '以风刻痕留蚀',
              stat: 'damageBonus' as const,
              value: 0.3 + 0.1 * Math.min(3, Math.max(0, stacks - 3)),
            },
          ]
        : []),
      ...(a.node === 3 && stacks
        ? [{ source: 终结, stat: 'amplification' as const, value: 0.2 * Math.min(5, stacks) }]
        : []),
      ...(fleurdelysDamage && s.sequence >= 6
        ? [{ source: 六链, stat: 'independentMultiplier' as const, value: 1.4 }]
        : []),
      ...(fleurdelysDamage
        ? 暴伤.filter(name => s.states.has(name)).map(source => ({ source, stat: 'critDamage' as const, value: 0.25 }))
        : []),
    ];
  },
  onCast(a, s) {
    const id = pendingAttacks.find(attack => attack.start === a.id)?.action.id ?? a.id;
    if (id === 解放) {
      return {
        costs: decisionCost(s),
        removeStates: [...达成, ...暴伤, ...衔接状态, 暂停],
        states: [{ name: 大形态 }, { name: 显化, seconds: 12 }, ...(s.sequence >= 2 ? [{ name: 后续风蚀 }] : [])],
        hpChange: { capRatio: s.sequence >= 5 && (s.hpRatio ?? 0) > 0.75 ? 0.75 : 0.5 },
        ...(s.sequence >= 2 ? { erosionLimit: { source: 二链, stacks: 3 } } : {}),
        ...(s.sequence >= 6 ? { erosionAtCap: { source: 六链, seconds: 30 } } : {}),
        ...godEffect(s),
      };
    }
    if ([化大, 空化大].includes(id))
      return {
        removeStates: [暂停],
        states: [{ name: 大形态 }, { name: 显化 }],
        ...godEffect(s),
      };
    if ([化小, 空化小].includes(id)) {
      const manifest = s.states.has(显化);
      return {
        removeStates: [大形态, 显化, 二段技能],
        states: manifest ? [{ name: 暂停 }] : [],
        removeTargetModifiers: [权能[1]],
        ...(!manifest ? { costs: decisionCost(s), removeStates: [大形态, 显化, 二段技能, ...达成, ...暴伤] } : {}),
      };
    }
    if (id === 终结)
      return {
        removeStates: [显化, 暂停, 二段技能, ...权能],
        removeTargetModifiers: [权能[1]],
        hpChange: { restoreRatio: 0.5 },
        ...(s.sequence >= 6 ? { erosionAtCap: { source: 六链, seconds: 30 }, erosion: { fill: true } } : {}),
      };
    if (a.swap === 'out')
      return {
        removeStates: [二段技能],
        ...(a.handover
          ? {
              buffs: [
                {
                  source: 延奏,
                  scope: 'activeAllies',
                  stat: 'aeroAmplification',
                  value: 0.175,
                  seconds: 20,
                  targetState: '异常效应',
                },
              ],
            }
          : {}),
      };
    const sword =
      id === 小技能 ? 剑影[0] : id === 小普攻[3] ? 剑影[1] : [小重击, 小变奏].includes(id) ? 剑影[2] : undefined;
    return {
      ...(sword ? { states: [{ name: sword, seconds: 20 }] } : {}),
      ...(s.sequence >= 6 && a.input === 'intro' ? { erosionAtCap: { source: 六链, seconds: 30 } } : {}),
    };
  },
  onHit(a, s, index) {
    const effect: Support = {};
    const erosion: ErosionOperation[] = [];
    if (s.states.has(集意) && s.resources[集意].value) {
      erosion.push({ stacks: s.resources[集意].value });
      effect.costs = [{ resource: 集意, amount: s.resources[集意].value }];
      effect.removeStates = [集意];
      effect.cooldowns = [{ group: 集意, seconds: 1 }];
    }
    if (s.states.has(后续风蚀)) {
      erosion.push({ stacks: 3 }, { resolve: true, consume: 0 });
      effect.removeStates = [...(effect.removeStates ?? []), 后续风蚀];
    }
    if (s.sequence >= 1 && (isBig(s) || (s.states.has(暂停) && a.node === 7)) && a.id !== 终结)
      effect.states = 阈值.flatMap((n, i) =>
        s.resources[决意].value >= n && !s.states.has(达成[i])
          ? [{ name: 达成[i] }, { name: 暴伤[i], seconds: 15 }]
          : [],
      );
    if (index === a.hits.length - 1) {
      if (a.id === 小普攻[3]) erosion.push({ stacks: 1 });
      if ([小技能, 小变奏].includes(a.id)) erosion.push({ stacks: 2 });
      if (isBig(s) && erosionFinish.includes(a.id)) erosion.push({ resolve: true, consume: 1 });
      if (s.sequence >= 3 && [...erosionFinish, 强重].includes(a.id)) erosion.push({ stacks: 2 });
      if (a.id === 终结 && s.sequence < 6) erosion.push({ clear: true });
    }
    if (erosion.length) effect.erosion = erosion;
    return effect;
  },
  onFinish(a, s) {
    const pending = pendingAttacks.find(attack => attack.start === a.id);
    const id = pending?.action.id ?? a.id;
    if (id === 解放) return {};
    if (id === 终结) return { removeStates: [大形态, ...权能, ...剑影, ...达成, ...暴伤, ...衔接状态, 空中] };
    const effect: Support = { removeStates: [...衔接状态, 空中] };
    const next = (id: string, airborne = false) => [{ name: 衔接(id) }, ...(airborne ? [{ name: 空中 }] : [])];
    const smallIndex = 小普攻.indexOf(id);
    const bigIndex = 大普攻.indexOf(id);
    if (smallIndex >= 0 && smallIndex < 3) effect.states = next(小普攻[smallIndex + 1]);
    if (bigIndex >= 0 && bigIndex < 4) effect.states = next(大普攻[bigIndex + 1]);
    if (plunges.includes(id)) {
      const collected = collect(s);
      return {
        ...collected,
        removeStates: [...(effect.removeStates ?? []), ...(collected.removeStates ?? [])],
        states: [...next(小普攻[1]), ...(collected.states ?? [])],
      };
    }
    if (id === 小变奏) effect.states = next(小普攻[1]);
    if ([化小, '切入·卡提希娅'].includes(id)) effect.states = next(小普攻[2]);
    if (id === 小闪反) effect.states = next(小普攻[3]);
    if (id === 小技能 || id === '起跳' || (id === 小重击 && isAir(s))) effect.states = [{ name: 空中 }];
    if (id === 大变奏) effect.states = next(大普攻[1]);
    if (id === '切入·芙露德莉斯') effect.states = next(大普攻[3]);
    if (id === 化大) effect.states = next(大普攻[2]);
    if (id === 大闪反) effect.states = next(大普攻[3]);
    if (id === 大重击) effect.states = next(强重);
    if (id === 强重) effect.states = next(上挑);
    if (id === 上挑) effect.states = [{ name: 空中 }];
    if ([大空攻[0], 空化大, '空中切入·芙露德莉斯'].includes(id)) effect.states = next(大空攻[1], true);
    if (id === 大空攻[1]) effect.states = next(大空攻[2], true);
    if ([大空攻[2], '空中重击·芙露德莉斯', 大技能二].includes(id)) effect.states = next(大普攻[2]);
    if (id === 大技能) effect.states = [{ name: 空中 }, { name: 二段技能, seconds: 8 }];
    if (id === 空中技能二) effect.states = [{ name: 空中 }];
    if (id === '闪避' && isAir(s)) effect.states = [{ name: 空中 }];
    if (pending) effect.states = [...(effect.states ?? []), { name: pending.state }];
    return effect;
  },
  onExpiryEffect(name, s) {
    if (name === 显化) return { removeStates: 权能, removeTargetModifiers: [权能[1]] };
    if (name === 集意) return { costs: [{ resource: 集意, amount: s.resources[集意].value }] };
  },
  onDefeat(s) {
    if (s.sequence < 1 || !s.erosionStacks) return;
    if (s.cooldowns.has(集意)) return { erosion: { clear: true } };
    return {
      erosion: { clear: true },
      states: [{ name: 集意, seconds: 10 }],
      gains: [{ resource: 集意, amount: Math.max(0, s.erosionStacks - s.resources[集意].value) }],
    };
  },
  onPartyCast(cast, s) {
    if (s.passives.has('以心织就颂愿') && [1406, 1408].includes(cast.origin) && cast.action === '万象归墟')
      return { source: '以心织就颂愿', gain: { resource: '弦风息', amount: 25 } };
  },
  onPartyStatusApplied(_, s) {
    if (s.sequence >= 4)
      return { buffs: [{ source: '为拯救舍弃其身', scope: 'team', stat: 'damageBonus', value: 0.2, seconds: 20 }] };
  },
};
