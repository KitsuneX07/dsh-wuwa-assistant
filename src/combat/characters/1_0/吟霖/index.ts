import type { Action, CharacterModel, Gain, State } from '../../../engine/model.ts';
import type { Buff, FollowUp } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 普攻 = [...'一二三四'].map(n => `普攻第${n}段`);
const 日文机制记录 = 'https://wikiwiki.jp/w-w/%E5%90%9F%E9%9C%96';
const repeat = (id: number, count: number) => Array<number>(count).fill(id);
const 审判值 = (amount: number): Gain => ({ resource: '审判值', amount });
const 常态攻击 = (
  id: string,
  hits: number[],
  amount: number,
  extra: Partial<
    Pick<Action, 'input' | 'damageType' | 'staminaCost' | 'swap' | 'gainOnHit' | 'gainPerHit' | 'selectionResource'>
  > = {},
): Action => ({
  id,
  input: 'basicAttack',
  node: 1,
  damageType: 'basic',
  hits,
  ...(extra.gainPerHit ? {} : { gainOnHit: 审判值(amount) }),
  ...extra,
});

const 第二段 = [1302002001, 1302002002];
const actions: Action[] = [
  常态攻击(普攻[0], [1302001001], 2),
  常态攻击(普攻[1], 第二段, 4, { gainPerHit: 审判值(2) }),
  常态攻击(普攻[2], [1302003001, 1302003002, 1302003003, 1302003004, 1302003005, 1302003006, 1302003007], 7, {
    gainPerHit: 审判值(1),
  }),
  常态攻击(普攻[3], [1302004001], 8),
  常态攻击('重击', [1302010001, 1302010002], 20, {
    input: 'heavyAttack',
    damageType: 'heavy',
    staminaCost: 25,
    gainPerHit: 审判值(10),
    selectionResource: '审判值',
  }),
  常态攻击('空中攻击', [1302060001], 5, { staminaCost: 30 }),
  常态攻击('闪避反击', [1302070001, 1302070002, 1302070003, 1302070004, 1302070005, 1302070006, 1302070007], 7, {
    gainOnHit: { ...审判值(7), estimate: { source: 日文机制记录, method: 'yinlin_counter' } },
  }),
  常态攻击('切入', 第二段, 4, { input: 'swapIn', swap: 'in', gainPerHit: 审判值(2) }),
  {
    id: '狂雷飓风',
    input: 'intro',
    swap: 'in',
    node: 6,
    damageType: 'intro',
    hits: [...repeat(1302050010, 5), ...repeat(1302050011, 5)],
    gain: 审判值(30),
  },
  {
    id: '磁殛咆哮',
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: repeat(1302020001, 3),
    gainPerHit: 审判值(10),
    extraGain: { resource: '磁殛爆发次数', amount: 4 },
  },
  {
    id: '召雷磁爆',
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: [1302021010, ...repeat(1302021001, 3)],
    gain: 审判值(10),
    consumeState: '召雷磁爆可用',
  },
  {
    id: '千面魅影',
    input: 'heavyAttack',
    node: 7,
    damageType: 'heavy',
    hits: [1302013010, 1302013011],
    cost: 审判值(100),
    selectionResource: '审判值',
  },
  {
    id: '破天雷灭击',
    input: 'liberation',
    node: 3,
    damageType: 'liberation',
    hits: repeat(1302040002, 7),
    cost: { resource: 'resonance', amount: 125 },
    cooldown: 'liberation',
  },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [], consumeState: '召雷磁爆可用' },
  {
    id: '策电',
    input: 'swapOut',
    swap: 'out',
    hits: [],
    consumeState: '召雷磁爆可用',
    explicitVariant: true,
    handover: true,
  },
];

const airborne = (s: State) => s.previous === '起跳';
function basic(s: State) {
  if (airborne(s)) return '空中攻击';
  if (s.previous === 'dodgeSuccess') return '闪避反击';
  if (s.previous === '切入') return 普攻[2];
  if (s.previous === '狂雷飓风' || s.previous === '闪避反击') return 普攻[3];
  return 普攻[(普攻.indexOf(s.previous ?? '') + 1) % 普攻.length];
}
const buff = (
  source: string,
  stat: Buff['stat'],
  value: number,
  seconds: number,
  scope: Buff['scope'] = 'self',
): Buff => ({ source, stat, value, seconds, scope });
const appliesSinner = (action: Action) =>
  action.node === 1 || action.input === 'liberation' || action.input === 'intro';
const marked = (s: State) => s.debuffs.has('缚罪标记') || s.debuffs.has('惩罚印记');

export const yinlin: CharacterModel = {
  id: 1302,
  version: '1',
  dataVersion: '3.8',
  actions,
  hitEnergy,
  resources: { 审判值: 100, resonance: 125, 磁殛爆发次数: 4, 疾霆昭彰次数: 4 },
  passives: ['浸渍痛楚', '目标专注'],
  passiveCooldowns: [],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  cooldownGroups: ['resonanceSkill', '审判之雷'],
  transfer: [
    { source: '策电', stat: 'electroAmplification', value: 0.2, seconds: 14, untilSwap: true },
    { source: '策电', stat: 'amplification', value: 0.25, damageType: 'liberation', seconds: 14, untilSwap: true },
  ],
  clearDebuffsOnExit: ['缚罪标记'],
  stateEndCooldowns: {
    召雷磁爆可用: { group: 'resonanceSkill', seconds: 12, expiry: { state: '磁殛状态', seconds: 4 } },
  },
  exhaustOnExpiry: { 磁殛状态: '磁殛爆发次数', 正义的践行: '疾霆昭彰次数' },
  validInitialState: ({ active, states, cooldowns, sequence, resources }) =>
    [...states].every(s => s === '磁殛状态' || s === '召雷磁爆可用' || s === '正义的践行') &&
    (!states.has('召雷磁爆可用') || (active && states.has('磁殛状态') && !cooldowns.has('resonanceSkill'))) &&
    (!resources.磁殛爆发次数.value || states.has('磁殛状态')) &&
    (!states.has('正义的践行') || sequence === 6) &&
    (!resources.疾霆昭彰次数.value || states.has('正义的践行')) &&
    [resources.磁殛爆发次数, resources.疾霆昭彰次数].every(r => Number.isInteger(r.value)),
  airborne,
  resolve(s) {
    return {
      basicAttack: basic(s),
      heavyAttack: s.resources.审判值.value === 100 ? '千面魅影' : '重击',
      resonanceSkill: s.states.has('召雷磁爆可用') ? '召雷磁爆' : '磁殛咆哮',
      liberation: '破天雷灭击',
      intro: '狂雷飓风',
      swapIn: '切入',
      swapOut: '切出',
      dodge: '闪避',
      jump: '起跳',
      land: '落地',
    };
  },
  check(id, s) {
    if (id === '落地' && !airborne(s)) return { type: 'grounded' };
    if (airborne(s) && ['起跳', '重击', '千面魅影', '磁殛咆哮', '召雷磁爆', '破天雷灭击'].includes(id))
      return { type: 'airborne' };
    if (id === '磁殛咆哮' && s.cooldowns.has('resonanceSkill')) return { type: 'cooldown', group: 'resonanceSkill' };
  },
  adjustAction(action, s) {
    if (action.input === 'liberation' && s.sequence === 6)
      return { ...action, extraGain: { resource: '疾霆昭彰次数', amount: 4 } };
    if (action.input !== 'resonanceSkill') return action;
    const modifiers: NonNullable<Action['modifiers']>[number][] = [];
    if (s.sequence >= 1) modifiers.push({ source: '矛盾的抉择', stat: 'resonanceSkillBonus', value: 0.7 });
    if (action.id === '召雷磁爆' && s.passives.has('目标专注') && s.debuffs.has('缚罪标记'))
      modifiers.push({ source: '目标专注', stat: 'resonanceSkillBonus', value: 0.1 });
    return { ...action, modifiers };
  },
  modifiers(action, s) {
    return s.sequence >= 5 && action.damageType === 'liberation' && marked(s)
      ? [{ source: '决意的回响', stat: 'damageBonus', value: 1 }]
      : [];
  },
  onCast(action, s) {
    if (action.id === '磁殛咆哮')
      return {
        states: [
          { name: '磁殛状态', seconds: 10 },
          { name: '召雷磁爆可用', seconds: 10 },
        ],
        buffs: s.passives.has('浸渍痛楚') ? [buff('浸渍痛楚', 'critRate', 0.15, 5)] : [],
      };
    if (action.input === 'liberation' && s.sequence === 6) return { states: [{ name: '正义的践行', seconds: 30 }] };
    return {};
  },
  onHit(action, _state, index) {
    if (index === 0 && action.modifiers?.some(m => m.source === '目标专注'))
      return { buffs: [buff('目标专注', 'attackPercent', 0.1, 4)] };
    return {};
  },
  onFirstHit(action, s) {
    if (appliesSinner(action) && !marked(s)) return [{ type: 'debuff', source: '缚罪标记' }];
    return [];
  },
  afterHits(action, s) {
    if (action.id === '千面魅影' && s.debuffs.has('缚罪标记'))
      return [{ type: 'debuff', source: '惩罚印记', replaces: '缚罪标记', seconds: 18 }];
    return [];
  },
  followUps(action, s) {
    const follow: FollowUp[] = [];
    if (s.debuffs.has('惩罚印记'))
      follow.push({
        source: '审判之雷',
        node: 7,
        damageType: 'resonanceSkill',
        damageId: s.sequence >= 3 ? 1302020043 : 1302020041,
        coordinated: true,
        cooldown: 1,
        ...(s.sequence >= 4 ? { buff: buff('前行的鼓舞', 'attackPercent', 0.2, 12, 'team') } : {}),
      });
    if (
      action &&
      appliesSinner(action) &&
      s.debuffs.has('缚罪标记') &&
      s.states.has('磁殛状态') &&
      s.resources.磁殛爆发次数.value > 0
    )
      follow.push({
        source: '磁殛爆发',
        node: 2,
        damageType: 'resonanceSkill',
        damageId: 1302020030,
        cost: { resource: '磁殛爆发次数', amount: 1 },
        gain: 审判值(5),
        ...(s.sequence >= 2 ? { extraGain: 审判值(5), resonance: 5 } : {}),
      });
    if (
      action &&
      (普攻.includes(action.id) || action.id === '切入') &&
      s.states.has('正义的践行') &&
      s.resources.疾霆昭彰次数.value > 0
    )
      follow.push({
        source: '疾霆昭彰',
        node: 7,
        damageType: 'resonanceSkill',
        attackMultiplier: 4.1959,
        cost: { resource: '疾霆昭彰次数', amount: 1 },
        gain: 审判值(10),
      });
    return follow;
  },
};
