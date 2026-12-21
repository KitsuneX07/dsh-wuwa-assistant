import type { Action, CharacterModel, State } from '../../../engine/model.ts';
import type { Healing, Support } from '../../../engine/support.ts';
import { healing, hitEnergy } from './data.ts';

const 卦位 = ['卦象一', '卦象二', '卦象三', '卦象四'];
const 艮 = 1;
const 震 = 2;
const 少阴 = '少阴';
const 少阳 = '少阳';
const 阴阳 = '阴阳相生';
const 法阵 = '五雷荡煞阵';
const 阵跳 = '五雷荡煞阵剩余跳数';
const 牵引 = '遁影牵雷·牵引';
const 牵引跳 = '牵引剩余命中';
const 雷法 = ['雷法·一气初动', '雷法·两仪交泰', '雷法·三才合一'];
const 少阳重击 = ['重击·山雷颐', '重击·雷山小过'];
const 艮为山 = '重击·艮为山';
const 震为雷 = '重击·震为雷';
const 少阴重击 = [艮为山, 震为雷];
const 失败 = '重击·鬼门占卦';
const 起手 = '重击·占卦起手';
const 待占卦 = '占卦待生效';
const 失败状态 = '卜卦失败';
const 空中 = '空中';
const 普攻 = ['普攻第一段', '普攻第二段', '普攻第三段', '普攻第四段'];
const 连段 = ['卜灵普攻二段待用', '卜灵普攻三段待用', '卜灵普攻四段待用'];
const 技能 = '遁影牵雷';
const 解放 = '飞雷诀';
const 归一 = '飞雷诀·归一';
const 变奏 = '召劾鬼神';
const 延奏 = '役将驱邪';
const 固有一 = '吉时已至，厄运退散';
const 固有二 = '我名地上仙';
const 二链 = '符法通玄，神鬼咸听';
const 三链 = '召灵遣将，窥探天机';
const 四链 = '索拉云游，气运加身';
const 一链 = '百般法宝，借物打力';
const 重击治疗 = '震为雷治疗';
const 延奏治疗 = '役将驱邪治疗';
const flag = (name: string, seconds?: number) => ({ name, ...(seconds !== undefined && { seconds }) });
const value = (s: State, name: string) => s.resources[name].value;
const queue = (s: State) => 卦位.map(name => value(s, name));
const heavy = (s: State) => {
  const [left, right] = queue(s).slice(-2);
  if (!left || !right) return 失败;
  if (left === right) return left === 艮 ? 少阴重击[0] : 少阴重击[1];
  return left === 艮 ? 少阳重击[0] : 少阳重击[1];
};
const replaceQueue = (s: State, next: readonly number[]): Support => {
  const padded = [...Array(4 - next.length).fill(0), ...next];
  const differences = 卦位.map((resource, i) => ({ resource, amount: padded[i] - value(s, resource) }));
  return {
    costs: differences.filter(g => g.amount < 0).map(g => ({ ...g, amount: -g.amount })),
    gains: differences.filter(g => g.amount > 0),
  };
};
const addGua = (s: State, gua: number) => replaceQueue(s, [...queue(s).slice(1), gua]);
// The highlighted pair is always at the right end. Repack the unspent left pair.
const consumePair = (s: State) => replaceQueue(s, queue(s).slice(0, 2));

function basic(s: State) {
  if (s.states.has(空中)) return '空中攻击';
  if (s.previous === 'dodgeSuccess') return '闪避反击';
  return 普攻[1 + 连段.findIndex(name => s.states.has(name))];
}
const basicHits = [[1307001001, 1307001001], [1307002001, 1307002001], [1307003003, 1307003004], [1307004001]];
const plunge = { node: 1, damageType: 'basic', hits: [1307001101] } as const;
const liberation = {
  input: 'liberation',
  cooldown: 'liberation',
  cooldownSeconds: 24,
  cost: { resource: 'resonance', amount: 150 },
  damageType: 'liberation',
} as const;
const actions: Action[] = [
  ...普攻.map((id, i): Action => ({ id, input: 'basicAttack', node: 1, damageType: 'basic', hits: basicHits[i] })),
  { id: '切入', input: 'swapIn', swap: 'in', node: 1, damageType: 'basic', hits: basicHits[0] },
  { id: '空中切入', input: 'swapIn', swap: 'in', explicitVariant: true, ...plunge },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: '起跳', input: 'jump', hits: [], enter: 空中 },
  { id: '落地', input: 'land', hits: [], consumeState: 空中 },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '闪避反击', input: 'basicAttack', node: 1, damageType: 'basic', counter: true, hits: basicHits[2] },
  { id: '空中攻击', input: 'basicAttack', ...plunge, staminaCost: 30, consumeState: 空中 },
  { id: 起手, input: 'heavyAttack', hits: [], explicitVariant: true, preparation: true, staminaCost: 20 },
  ...少阳重击.map(
    (id, i): Action => ({
      id,
      input: 'heavyAttack',
      node: 1,
      damageType: 'heavy',
      hits: [i === 0 ? 1307005002 : 1307005004],
      staminaCost: 20,
    }),
  ),
  ...[...少阴重击, 失败].map((id): Action => ({ id, input: 'heavyAttack', hits: [], staminaCost: 20 })),
  {
    id: 技能,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: [1307005014],
    cooldown: 'resonanceSkill',
    cooldownSeconds: 15,
  },
  { id: 解放, ...liberation, node: 3, hits: [1307019001] },
  { id: 归一, ...liberation, node: 7, hits: [1307019101] },
  { id: 变奏, input: 'intro', swap: 'in', node: 6, damageType: 'intro', hits: [1307008002] },
  { id: 延奏, input: 'swapOut', swap: 'out', handover: true, explicitVariant: true, hits: [] },
];

const heal = (source: keyof typeof healing, node: number): Healing => ({
  source,
  node,
  target: 'team',
  rates: healing[source],
});
function getPolarity(s: State, polarity: string): Support {
  const other = polarity === 少阴 ? 少阳 : 少阴;
  const entering = !s.states.has(阴阳) && s.states.has(other);
  const fixed = entering && s.sequence >= 2 && !s.cooldowns.has(二链);
  return {
    states: [flag(polarity), ...(entering ? [flag(阴阳)] : [])],
    ...(fixed && { resonance: 25, resonanceSource: 二链, cooldowns: [{ group: 二链, seconds: 24 }] }),
  };
}
function upgrade(s: State): Support | undefined {
  if (!s.states.has(法阵) || s.states.has(雷法[2])) return;
  const next = s.states.has(雷法[1]) ? 2 : 1;
  return {
    removeStates: 雷法,
    states: [flag(雷法[next])],
    buffs: [
      {
        source: 雷法[next],
        stat: 'resonanceSkillBonus',
        scope: 'active',
        value: next === 1 ? 0.1 : s.sequence >= 6 ? 0.5 : 0.25,
        untilState: 雷法[next],
      },
    ],
  };
}
const electro = (stacks: number) => ({ name: '电磁效应', stacks }) as const;
const clearGua = (s: State) => replaceQueue(s, []);
const clearResource = (s: State, resource: string) => ({ resource, amount: value(s, resource) });

export const buling: CharacterModel = {
  id: 1307,
  version: '1',
  dataVersion: '3.8',
  actions,
  hitEnergy,
  resources: { 卦象一: 2, 卦象二: 2, 卦象三: 2, 卦象四: 2, [阵跳]: 12, [牵引跳]: 10, resonance: 150 },
  passives: [固有一, 固有二],
  passiveCooldowns: [固有二],
  cooldownGroups: [二链, 三链],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  lowHpRescue: { state: 法阵, sequence: 3, source: 三链, threshold: 0.5, cooldown: 24, flat: 350, ratio: 1.5 },
  lowHpHealing: { passive: 固有一, threshold: 0.5, bonus: 0.25 },
  derivedStates: [...雷法, 少阴, 少阳, 阴阳, 四链, 待占卦, ...连段],
  clearStatesOnDodgeSuccess: [...连段, 待占卦, 失败状态],
  clearStatesOnEcho: [...连段, 待占卦, 失败状态],
  airborne: s => s.states.has(空中),
  validInitialState(s) {
    const q = queue(s);
    return (
      q.every((v, i) => Number.isInteger(v) && (v !== 0 || q.slice(0, i).every(x => x === 0))) &&
      s.states.has(阴阳) === (s.states.has(少阴) && s.states.has(少阳)) &&
      value(s, 阵跳) === 0 &&
      value(s, 牵引跳) === 0 &&
      [...s.states].every(name => [空中, 少阴, 少阳, 阴阳, ...连段].includes(name)) &&
      连段.filter(name => s.states.has(name)).length <= 1
    );
  },
  resolve: s => ({
    basicAttack: basic(s),
    heavyAttack: heavy(s),
    resonanceSkill: 技能,
    liberation: s.states.has(阴阳) ? 归一 : 解放,
    intro: 变奏,
    swapIn: '切入',
    swapOut: '切出',
    dodge: '闪避',
    jump: '起跳',
    land: '落地',
  }),
  check(id, s) {
    if (s.states.has(空中) && [技能, 起手, 解放, 归一, ...少阳重击, ...少阴重击, 失败, '起跳'].includes(id))
      return { type: 'airborne' };
    if (id === '落地' && !s.states.has(空中)) return { type: 'grounded' };
    if (id === 起手 && s.states.has(待占卦)) return { type: 'pending_state', state: 待占卦 };
    if (id === 起手 && heavy(s) === 失败) return { type: 'replaced', by: 失败 };
  },
  adjustAction(a, s) {
    if (a.input === 'heavyAttack' && a.id !== 起手 && s.states.has(待占卦)) return { ...a, staminaCost: 0 };
    if (a.id === 归一 && s.sequence >= 1) return { ...a, modifiers: [{ source: 一链, stat: 'critRate', value: 0.2 }] };
    return a;
  },
  onPartyIntro: upgrade,
  onCast(a, s) {
    const removeStates = [...连段, 待占卦, 失败状态];
    if (a.id === 归一) removeStates.push(少阴, 少阳, 阴阳);
    if (a.swap) removeStates.push(空中);
    const effect: Support = {
      removeStates,
      ...(s.sequence >= 4 &&
        !s.states.has(四链) && {
          states: [flag(四链)],
          buffs: [{ source: 四链, stat: 'healingBonus', value: 0.2, scope: 'self', untilState: 四链 }],
        }),
    };
    if (a.id === 起手) return { ...effect, states: [...(effect.states ?? []), flag(待占卦)] };
    if (a.id === 技能) {
      const gua = addGua(s, 震);
      return {
        ...effect,
        costs: [...(gua.costs ?? []), clearResource(s, 牵引跳)],
        gains: [...(gua.gains ?? []), { resource: 牵引跳, amount: 10 }],
        states: [...(effect.states ?? []), flag(牵引)],
      };
    }
    if (a.id === 延奏)
      return {
        ...effect,
        buffs: [
          ...(effect.buffs ?? []),
          { source: 延奏, scope: 'team', stat: 'amplification', value: 0.15, seconds: 30 },
        ],
        periodicHealing: [
          { state: 延奏治疗, count: 16, interval: 1, heal: { source: 延奏, target: 'active', ratio: 0.18 } },
        ],
      };
    return effect;
  },
  onHit(a, s, index) {
    if (a.id === 普攻[1] && index === 1) return addGua(s, 艮);
    if ([普攻[3], '空中攻击', '空中切入'].includes(a.id)) return addGua(s, 震);
    if (a.id === 变奏)
      return {
        heals: [heal(变奏, 6)],
        ...(s.passives.has(固有二) &&
          !s.cooldowns.has(固有二) && {
            negativeStatus: electro(4),
            cooldowns: [{ group: 固有二, seconds: 10 }],
          }),
      };
    return {};
  },
  onFinish(a, s) {
    const stage = 普攻.indexOf(a.id);
    if (stage >= 0 && stage < 3) return { states: [flag(连段[stage])] };
    if (a.id === '切入') return { states: [flag(连段[0])] };
    if (a.id === 变奏) return upgrade(s) ?? {};
    if (a.id === 技能 || a.id === '闪避反击') return { states: [flag(连段[2])] };
    if (a.id === 失败)
      return {
        ...clearGua(s),
        states: [flag(失败状态)],
        hpChange: { currentHpLossRatio: 0.2, skipBelowRatio: 0.01 },
      };
    if (少阳重击.includes(a.id)) return { ...consumePair(s), ...getPolarity(s, 少阳) };
    if (少阴重击.includes(a.id)) {
      const immediate = a.id === 少阴重击[0];
      return {
        ...consumePair(s),
        ...getPolarity(s, 少阴),
        ...(immediate
          ? { heals: [heal(艮为山, 1)] }
          : {
              heals: [heal(震为雷, 1)],
              periodicHealing: [{ state: 重击治疗, count: 7, interval: 1, heal: heal(震为雷, 1) }],
            }),
      };
    }
    if (a.id === 归一)
      return {
        removeStates: [法阵, ...雷法],
        states: [flag(法阵, 24), flag(雷法[0])],
        costs: [clearResource(s, 阵跳)],
        gains: [{ resource: 阵跳, amount: 12 }],
        ...(s.sequence >= 5 && { negativeStatus: electro(6) }),
      };
    return {};
  },
  delayedAttack: [
    {
      state: 牵引,
      tick(s) {
        if (!s.states.has(牵引) || !value(s, 牵引跳)) return;
        return {
          hits: [{ source: 牵引, node: 2, damageType: 'resonanceSkill', damageId: 1307005021, hitEnergy: true }],
          effect: { costs: [{ resource: 牵引跳, amount: 1 }], ...(value(s, 牵引跳) === 1 && { removeStates: [牵引] }) },
        };
      },
    },
    {
      state: 法阵,
      tick(s) {
        if (!s.states.has(法阵) || !value(s, 阵跳)) return;
        return {
          hits: [{ source: 法阵, node: 7, damageType: 'liberation', damageId: 1307019002 }],
          effect: { costs: [{ resource: 阵跳, amount: 1 }], negativeStatus: electro(2) },
        };
      },
    },
  ],
  onExpiryEffect(name, s) {
    if (name === 法阵) return { removeStates: 雷法, costs: [clearResource(s, 阵跳)] };
    if (name === 牵引) return { costs: [clearResource(s, 牵引跳)] };
  },
};
