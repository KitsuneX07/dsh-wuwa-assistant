import type { Action, CharacterModel, Gain, State } from '../../../engine/model.ts';
import type { Buff, FollowUp, Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 普攻 = ['一', '二', '三', '四'].map(n => `普攻第${n}段`);
const 空攻 = ['一', '二', '三'].map(n => `空中攻击第${n}段`);
const 重击 = '重击';
const 狼咬 = '重击·狼咬';
const 锐爪 = '重击·锐爪';
const 焰袭 = '空中攻击·焰袭';
const 下落 = '空中下落攻击';
const 星灭 = '星灭';
const 闪反 = '闪避反击';
const 围猎 = '围猎';
const 长围猎 = '围猎·长按';
const 凶噬 = '凶噬';
const 解放 = '荣光欢酣于火';
const 破敌 = '破敌';
const 狼舞 = '狼舞的决意';
const 极 = '狼舞的决意·极';
const 协助 = '此刻，让火焰延燃赛场';
const 变奏 = '你在看哪里？';
const 强变奏 = '你无法逃离！';
const 延奏 = '搭档啊，与我并肩';
const 狼焰 = '狼焰';
const 狼魂 = '狼魂';
const 狼魂状态 = '狼魂持续';
const 追猎 = '追猎';
const 荣光 = '荣光';
const 追杀 = '追杀';
const 追杀已用 = '追杀·已触发';
const 追猎强化 = '追猎强化';
const 脱离 = '自动脱离受击';
const 脱离次数 = '自动脱离剩余次数';
const 赛点 = '赛点沸腾';
const 破敌窗口 = '破敌可用';
const 凶噬窗口 = '凶噬可用';
const 标记 = '围猎·标记';
const 滞场 = '狼舞·滞场';
const 极滞场 = '狼舞·极·滞场';
const 真协助 = '狼舞·已切出';
const 加速 = '加速冲刺';
const 空中 = '空中';
const 空三取消 = '空中第三段·可闪避取消';
const 下落窗口 = '空中下落攻击可用';
const 星灭窗口 = '星灭·衔接';
const 锐爪窗口 = '锐爪·衔接';
const 白光 = '空中攻击第一段·白光衔接';
const 燃旗 = '燃旗';
const 二链 = '所处皆为猎场';
const 六链 = '致那最闪耀的焰星';
const 衔接 = (id: string) => `${id}·衔接`;
const groundCombo = [...普攻.map(衔接), 锐爪窗口, 星灭窗口, 空三取消, 下落窗口];
const airCombo = 空攻.slice(1).map(衔接);
const enhanced = [狼咬, 锐爪, 焰袭];
const flagCasts = [凶噬, ...enhanced, 解放, 狼舞, 极];
const isAir = (s: State) => s.states.has(空中);
const flame = (s: State) => s.resources[狼焰].value;
const souls = (s: State) => s.resources[狼魂].value;
const repeat = (id: number, count: number) => Array<number>(count).fill(id);
type Attack = Extract<Action, { node: number }>;

function gains(amounts: number[], scale: number): Record<number, Gain> {
  return Object.fromEntries(
    amounts.map((amount, index) => [
      index,
      {
        resource: 狼焰,
        amount: amount * scale,
        estimate: {
          method: 'gauge_reading',
          source: 'BV1m23YzJEbr 01:46–01:55、11:09–11:20；普通回路按逐击回能比例估测',
        },
      },
    ]),
  );
}
function attack(id: string, input: Action['input'], node: number, hits: number[], extra: Partial<Attack> = {}): Attack {
  return { id, input, node, damageType: 'basic', hits, ...extra };
}
function normal(id: string, input: Action['input'], hits: number[], amounts: number[], extra: Partial<Attack> = {}) {
  return attack(id, input, 1, hits, {
    hitGains: gains(amounts, 1),
    hitGainsWhile: { state: 赛点, gains: gains(amounts, 6) },
    ...extra,
  });
}
function empower(id: string, input: Action['input'], hits: number[], staminaCost: number): Attack {
  return attack(id, input, 1, hits, {
    damageType: 'heavy',
    staminaCost,
    cost: { resource: 狼焰, amount: 50 },
    gain: { resource: 狼魂, amount: 1 },
    selectionResource: 狼焰,
  });
}
const basics = [
  normal(普攻[0], 'basicAttack', [120710101, 120710102, 120710103], [1.5, 1.5, 3.5]),
  normal(普攻[1], 'basicAttack', [120710201], [6.5]),
  normal(普攻[2], 'basicAttack', [120710301, ...repeat(120710302, 6)], [6, 1, 1, 1, 1, 1, 1]),
  normal(普攻[3], 'basicAttack', [120710401, 120710402, ...repeat(120710403, 2)], [5.5, 5.5, 3.5, 3.5]),
];
const aerial = [
  normal(空攻[0], 'basicAttack', [120740101], [5.5], { staminaCost: 5 }),
  normal(空攻[1], 'basicAttack', [120740201, ...repeat(120740202, 4)], [5.5, 1.5, 1.5, 1.5, 1.5], { staminaCost: 5 }),
  normal(空攻[2], 'basicAttack', [120740301, 120740302], [2, 2], { staminaCost: 5, selectionResource: 狼焰 }),
];
const climb = { ...aerial[0], id: 白光, explicitVariant: true };
const dive = normal(下落, 'heavyAttack', [120720102, 120720101, 120720103], [2, 4, 2], { staminaCost: 30 });
const firestrike = empower(焰袭, 'basicAttack', [120740401, 120740402], 30);
const claw = empower(锐爪, 'heavyAttack', [120751201, ...repeat(120751202, 4), 120751203], 25);
const star = normal(星灭, 'basicAttack', [...repeat(120721101, 4), 120721102], [1, 1, 1, 1, 8.5]);
const firstSkill = attack(围猎, 'resonanceSkill', 2, [120760102], {
  damageType: 'resonanceSkill',
  gain: { resource: 狼焰, amount: 15 },
});
const secondSkill = attack(凶噬, 'resonanceSkill', 2, [120760201], {
  damageType: 'resonanceSkill',
  gain: { resource: 狼焰, amount: 15 },
  consumeState: 凶噬窗口,
});
const breakEnemy = attack(破敌, 'resonanceSkill', 3, [120761101], { damageType: 'resonanceSkill' });
const dance = attack(狼舞, 'resonanceSkill', 7, [120761201, ...repeat(120761202, 4), 120761203], {
  damageType: 'liberation',
  cost: { resource: 狼魂, amount: 2 },
});
const finalDance = { ...dance, id: 极, hits: [120751301, ...repeat(120751302, 4), 120751303] };
const strengthIntro = attack(强变奏, 'intro', 6, [120780101, ...repeat(120780102, 4)], {
  damageType: 'liberation',
  swap: 'in',
});

// Released attacks can finish after a swap. The exact split is provisional.
const pendingAttacks = [
  { action: breakEnemy, fromHit: 0 },
  { action: aerial[1], fromHit: 0 },
  { action: aerial[2], fromHit: 0 },
  { action: firestrike, fromHit: 0 },
  { action: claw, fromHit: 1 },
  { action: star, fromHit: 1 },
  { action: dance, fromHit: 0 },
  { action: finalDance, fromHit: 0 },
].map(({ action, fromHit }) => ({
  action,
  fromHit,
  start: `${action.id}·起手`,
  state: `${action.id}·待命中`,
}));
function firstGains(items: Attack['hitGains'], count: number) {
  return items && Object.fromEntries(Object.entries(items).filter(([index]) => Number(index) < count));
}
const starts: Action[] = pendingAttacks.map(({ action, fromHit, start }) => ({
  ...action,
  id: start,
  explicitVariant: true,
  hits: action.hits.slice(0, fromHit),
  hitGains: firstGains(action.hitGains, fromHit),
  ...(action.hitGainsWhile && {
    hitGainsWhile: { state: 赛点, gains: firstGains(action.hitGainsWhile.gains, fromHit) ?? {} },
  }),
}));
const actions: Action[] = [
  ...basics,
  ...aerial,
  climb,
  normal(重击, 'heavyAttack', [120750101, 120750102], [4, 4], {
    damageType: 'heavy',
    staminaCost: 25,
    selectionResource: 狼焰,
  }),
  empower(狼咬, 'heavyAttack', [120751101, 120751102], 25),
  claw,
  firestrike,
  dive,
  { ...dive, id: '空中下落攻击·闪避衔接', input: 'basicAttack' },
  star,
  normal(闪反, 'basicAttack', [...repeat(120730101, 4), 120730102], [2.5, 2.5, 2.5, 2.5, 10], { counter: true }),
  firstSkill,
  { ...firstSkill, id: 长围猎, explicitVariant: true },
  secondSkill,
  attack(解放, 'liberation', 3, [120790101], {
    damageType: 'liberation',
    cost: { resource: 'resonance', amount: 125 },
    cooldown: 解放,
    cooldownSeconds: 20,
  }),
  breakEnemy,
  dance,
  finalDance,
  ...starts,
  attack(变奏, 'intro', 6, [120780001, ...repeat(120780002, 4)], { damageType: 'intro', swap: 'in' }),
  strengthIntro,
  { ...basics[1], id: '切入', input: 'swapIn', swap: 'in' },
  { ...aerial[0], id: '空中切入', input: 'swapIn', swap: 'in', explicitVariant: true },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: 延奏, input: 'swapOut', swap: 'out', hits: [], explicitVariant: true, handover: true },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
];

function heavy(s: State) {
  if (isAir(s)) return 下落;
  if (flame(s) < 50) return 重击;
  return souls(s) === 1 ? 锐爪 : 狼咬;
}
function skill(s: State) {
  if (souls(s) === 2) return s.sequence >= 6 || s.states.has(赛点) ? 极 : 狼舞;
  if (s.states.has(破敌窗口)) return 破敌;
  if (s.states.has(赛点)) return 围猎;
  return s.states.has(凶噬窗口) ? 凶噬 : 围猎;
}
function basic(s: State) {
  if (s.states.has(破敌窗口)) return 破敌;
  if (s.previous === 'dodgeSuccess' && !isAir(s)) return 闪反;
  if (s.states.has(下落窗口)) return '空中下落攻击·闪避衔接';
  if (!isAir(s) && s.states.has(锐爪窗口) && flame(s) >= 50 && souls(s) === 1) return 锐爪;
  if (isAir(s)) {
    if (s.states.has(衔接(空攻[2]))) return flame(s) >= 50 ? 焰袭 : 空攻[2];
    return s.states.has(衔接(空攻[1])) ? 空攻[1] : 空攻[0];
  }
  if (s.states.has(星灭窗口) || s.states.has(加速)) return 星灭;
  return 普攻.find(id => s.states.has(衔接(id))) ?? 普攻[0];
}
function original(id: string) {
  if (id === 长围猎) return 围猎;
  if (id === 白光 || id === '空中切入') return 空攻[0];
  if (id === '切入') return 普攻[1];
  if (id === '空中下落攻击·闪避衔接') return 下落;
  return pendingAttacks.find(p => p.start === id)?.action.id ?? id;
}
function tempBuff(
  source: string,
  stat: Buff['stat'],
  value: number,
  seconds: number,
  scope: Buff['scope'] = 'self',
): Buff {
  return { source, stat, value, seconds, scope };
}
const originalHunt: Buff = {
  source: 追猎,
  stat: 'attackPercent',
  value: 0.06,
  maxStacks: 3,
  scope: 'team',
  untilState: 追猎,
};
function strengthenHunt(s: State): Support | undefined {
  if (!s.states.has(追猎) || s.resources[追猎强化].value >= 2) return;
  const last = s.resources[追猎强化].value === 1;
  return {
    gains: [{ resource: 追猎强化, amount: 1 }],
    buffs: [originalHunt],
    ...(last && !s.states.has(追杀已用) ? { states: [{ name: 追杀 }, { name: 追杀已用 }] } : {}),
  };
}
function castBuffs(id: string, s: State): Buff[] {
  return [
    ...(flagCasts.includes(id) ? [tempBuff(燃旗, 'attackPercent', 0.12, 8)] : []),
    ...(s.sequence >= 1 && id === 解放 ? [tempBuff('看那无名之人', 'critRate', 0.2, 10)] : []),
    ...(s.sequence >= 2 && [解放, ...enhanced].includes(id)
      ? [{ ...tempBuff(二链, 'fusionBonus', 0.2, 30, 'team'), maxStacks: 2 }]
      : []),
    ...(s.sequence >= 5 && [变奏, 强变奏].includes(id)
      ? [tempBuff('胜利让掌声喝彩', 'liberationBonus', 0.15, 10)]
      : []),
  ];
}
const assistHits: FollowUp[] = [120790202, 120790203].map(damageId => ({
  source: 协助,
  node: 7,
  damageType: 'resonanceSkill',
  damageId,
  hitEnergy: true,
}));

export const lupa: CharacterModel = {
  id: 1207,
  version: '1',
  dataVersion: '3.8',
  actions,
  hitEnergy,
  resources: { [狼焰]: 100, [狼魂]: 2, [追猎强化]: 2, [脱离次数]: 3, resonance: 125 },
  passives: ['记住我的名字', '胜利为我呼嚎'],
  passiveCooldowns: [],
  cooldownGroups: [围猎, 六链],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  derivedStates: [追杀已用, 追杀, 极滞场, 真协助, ...pendingAttacks.map(p => p.state)],
  stateEndCooldowns: { [凶噬窗口]: { group: 围猎, seconds: 12 } },
  delayedAttack: pendingAttacks.map(({ action, fromHit, state }) => ({
    state,
    tick(s) {
      if (!s.states.has(state)) return;
      const land = [空攻[2], 焰袭].includes(action.id) && s.states.has(空三取消);
      return { action: action.id, fromHit, effect: { removeStates: [state, ...(land ? [空中] : [])] } };
    },
  })),
  transfer: [
    { source: 延奏, stat: 'fusionAmplification', value: 0.2, seconds: 14, untilSwap: true },
    { source: 延奏, stat: 'amplification', value: 0.25, damageType: 'basic', seconds: 14, untilSwap: true },
  ],
  airborne: isAir,
  validInitialState(s) {
    return (
      !souls(s) &&
      !s.resources[追猎强化].value &&
      !s.resources[脱离次数].value &&
      [...s.states].every(name => [空中, ...groundCombo, ...airCombo].includes(name)) &&
      groundCombo.filter(name => s.states.has(name)).length <= 1 &&
      airCombo.filter(name => s.states.has(name)).length <= 1
    );
  },
  resolve: s => ({
    basicAttack: basic(s),
    heavyAttack: heavy(s),
    resonanceSkill: skill(s),
    liberation: 解放,
    intro: s.states.has(追杀) ? 强变奏 : 变奏,
    swapIn: '切入',
    swapOut: '切出',
    dodge: '闪避',
    jump: '起跳',
    land: '落地',
  }),
  check(id, s) {
    const base = original(id);
    const p = pendingAttacks.find(p => p.action.id === base);
    if (p && s.states.has(p.state)) return { type: 'pending_state', state: p.state };
    if (base === 围猎 && s.states.has(赛点)) return { type: 'pending_state', state: 赛点 };
    if (base === 围猎 && s.cooldowns.has(围猎)) return { type: 'cooldown', group: 围猎 };
    if (p?.start === id) {
      const selected =
        p.action.input === 'resonanceSkill' ? skill(s) : p.action.input === 'heavyAttack' ? heavy(s) : basic(s);
      if (selected !== base) return { type: 'replaced', by: selected };
    }
    if (id === 长围猎 && skill(s) !== 围猎) return { type: 'replaced', by: skill(s) };
    if (id === 白光 && (isAir(s) || !s.states.has(衔接(普攻[3]))))
      return { type: 'pending_state', state: 衔接(普攻[3]) };
    if (id === '起跳' && isAir(s)) return { type: 'airborne' };
    if (id === '落地' && !isAir(s)) return { type: 'grounded' };
  },
  adjustAction(a, s) {
    if (!a.damageType) return a;
    const id = original(a.id);
    if (id === 凶噬 && s.states.has(标记)) return { ...a, hits: [120760211] };
    if (s.sequence >= 3 && id === 强变奏) return { ...a, hits: [120780111, ...repeat(120780112, 4)] };
    if (s.sequence >= 4 && id === 极)
      return { ...a, hits: [120751311, ...repeat(120751312, 4), 120751313].slice(0, a.hits.length) };
    return a;
  },
  onCast(a, s) {
    const id = original(a.id);
    const buffs = castBuffs(id, s);
    const leaving = a.swap === 'out';
    const removeStates = leaving ? [凶噬窗口] : [滞场, 极滞场, 真协助];
    if (leaving)
      return {
        removeStates,
        ...(s.states.has(滞场) ? { states: [{ name: 真协助 }] } : {}),
      };
    if (id === 解放) {
      const count = s.partyElements.filter(element => element === 'fusion').length;
      const boss = s.targetRank === 'overlord' || s.targetRank === 'calamity';
      const glory = s.passives.has('胜利为我呼嚎');
      return {
        resourceMax: { resource: 狼焰, max: 100 },
        costs: [狼魂, 追猎强化, 脱离次数].map(resource => ({ resource, amount: s.resources[resource].value })),
        gains: [
          { resource: 狼焰, amount: 100 },
          { resource: 脱离次数, amount: 3 },
        ],
        removeStates: [...removeStates, 狼魂状态, 赛点, 追猎, 荣光, 追杀, 追杀已用, 脱离, 破敌窗口],
        states: [
          { name: 追猎, seconds: 35 },
          { name: 脱离, seconds: 35 },
          { name: 破敌窗口, seconds: 5 },
          ...(glory ? [{ name: 荣光, seconds: 35 }] : []),
        ],
        buffs: [
          ...buffs,
          originalHunt,
          ...(boss
            ? [
                {
                  source: 追猎,
                  scope: 'team' as const,
                  stat: 'fusionBonus' as const,
                  value: s.sequence >= 3 || count === 3 ? 0.2 : 0.1,
                  untilState: 追猎,
                },
              ]
            : []),
          ...(glory
            ? [
                {
                  source: 荣光,
                  scope: 'team' as const,
                  stat: 'fusionResistance' as const,
                  value: s.sequence >= 3 || count === 3 ? -0.15 : -0.03 * count,
                  untilState: 荣光,
                },
              ]
            : []),
        ],
      };
    }
    if (id === 破敌)
      return {
        removeStates: [...removeStates, 破敌窗口],
        costs: [{ resource: 狼焰, amount: flame(s) }],
        states: [{ name: 赛点, seconds: 12 }],
        buffs,
      };
    if (enhanced.includes(id))
      return {
        removeStates,
        resourceMax: { resource: 狼焰, max: 100 - 50 * souls(s) },
        states: [{ name: 狼魂状态, seconds: 10 }],
        buffs,
      };
    if ([狼舞, 极].includes(id))
      return {
        removeStates: [...removeStates, 狼魂状态, ...(id === 极 ? [赛点] : [])],
        resourceMax: { resource: 狼焰, max: 100 },
        states: [{ name: 滞场, seconds: 8 }, ...(id === 极 ? [{ name: 极滞场 }] : [])],
        buffs,
      };
    if (id === 强变奏)
      return {
        removeStates: [...removeStates, 追杀, ...(s.sequence < 6 ? [追猎, 荣光, 追杀已用] : [])],
        costs: s.sequence < 6 ? [{ resource: 追猎强化, amount: s.resources[追猎强化].value }] : [],
        buffs,
      };
    if (id === 变奏) {
      const hunt = strengthenHunt(s);
      return { ...hunt, removeStates, buffs: [...buffs, ...(hunt?.buffs ?? [])] };
    }
    if (id === 围猎) return { removeStates, states: [{ name: 凶噬窗口, seconds: 8 }], buffs };
    if (id === 星灭) removeStates.push(加速);
    return { removeStates, buffs };
  },
  onHit(a, s, index) {
    if (original(a.id) === 围猎 && index === 0) return { states: [{ name: 标记, seconds: 8 }] };
    if (a.id === 凶噬 && s.sequence >= 6 && !s.cooldowns.has(六链))
      return {
        gains: [{ resource: 狼焰, amount: 100 }],
        cooldowns: [{ group: 六链, seconds: 20 }],
      };
    return {};
  },
  onFinish(a, s) {
    const id = original(a.id);
    const pending = pendingAttacks.find(p => p.start === a.id);
    const effect: Support = { removeStates: [...groundCombo, 空中] };
    const next = (action: string) => [{ name: 衔接(action) }];
    const air = (states: { name: string }[] = []) => [{ name: 空中 }, ...states];
    const ground = 普攻.indexOf(id);
    if (ground >= 0 && ground < 3) effect.states = next(普攻[ground + 1]);
    if ([空攻[0], 空攻[1], 空攻[2], 焰袭, 变奏, 强变奏, 破敌].includes(id) || a.id === 长围猎)
      effect.removeStates = [...(effect.removeStates ?? []), ...airCombo];
    if (id === 空攻[0]) effect.states = air(next(空攻[1]));
    if (id === 空攻[1]) effect.states = air(next(空攻[2]));
    if ([空攻[2], 焰袭].includes(id))
      effect.states = [{ name: 空三取消 }, ...(id === 焰袭 ? [{ name: 锐爪窗口 }] : []), ...(pending ? air() : [])];
    if (id === 狼咬) effect.states = [{ name: 锐爪窗口 }];
    if (id === 下落) effect.states = [{ name: 星灭窗口 }];
    if ([星灭, 闪反, 围猎, 凶噬].includes(id)) effect.states = next(普攻[1]);
    if (a.id === 长围猎 || id === 破敌) effect.states = air();
    if (id === 变奏) effect.states = air(next(空攻[2]));
    if (id === '起跳' || (id === 解放 && isAir(s))) effect.states = air();
    if (id === '闪避') effect.states = s.states.has(空三取消) ? air([{ name: 下落窗口 }]) : isAir(s) ? air() : [];
    if (pending) effect.states = [...(effect.states ?? []), { name: pending.state }];
    return effect;
  },
  modifiers(a, s) {
    // R uses node 3; the earned finale uses node 7; the enhanced Intro uses node 6.
    return s.sequence >= 6 && a.damageType === 'liberation'
      ? [{ source: 六链, stat: 'defenseIgnore', value: 0.3 }]
      : [];
  },
  onPartyIntro: strengthenHunt,
  onAllyCast(cast, s) {
    if (cast.castInput === 'liberation' && !s.active && s.states.has(滞场) && s.states.has(真协助))
      return { hits: assistHits, removeStates: [滞场, 极滞场, 真协助] };
  },
  onSprint(s) {
    if (!isAir(s) && s.passives.has('记住我的名字')) return { states: [{ name: 加速 }] };
  },
  onHitEscape(s) {
    if (s.active && s.sequence >= 1 && s.states.has(极滞场)) return;
    if (s.states.has(脱离) && s.resources[脱离次数].value)
      return {
        costs: [{ resource: 脱离次数, amount: 1 }],
        ...(s.resources[脱离次数].value === 1 ? { removeStates: [脱离] } : {}),
      };
  },
  onDamageTaken(s) {
    if (s.states.has(滞场))
      return s.sequence >= 1 && s.states.has(极滞场) ? {} : { removeStates: [滞场, 极滞场, 真协助] };
  },
  onDodgeSuccess() {
    return { removeStates: [滞场, 极滞场, 真协助, ...groundCombo] };
  },
  onEchoCast() {
    return { removeStates: [滞场, 极滞场, 真协助] };
  },
  onDefeat(s) {
    if (!s.states.has(标记)) return;
    return s.passives.has('胜利为我呼嚎')
      ? { removeStates: [标记, 凶噬窗口], cooldownResets: [围猎] }
      : { removeStates: [标记] };
  },
  onExpiryEffect(name, s) {
    if (name === 狼魂状态)
      return {
        resourceMax: { resource: 狼焰, max: 100 },
        costs: [{ resource: 狼魂, amount: souls(s) }],
        gains: [{ resource: 狼焰, amount: 50 * souls(s) }],
      };
    if (name === 追猎)
      return { removeStates: [追杀, 追杀已用], costs: [{ resource: 追猎强化, amount: s.resources[追猎强化].value }] };
    if (name === 脱离) return { costs: [{ resource: 脱离次数, amount: s.resources[脱离次数].value }] };
    if (name === 滞场) return { removeStates: [极滞场, 真协助] };
  },
};
