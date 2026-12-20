import type { Action, CharacterModel, State } from '../../../engine/model.ts';
import type { Buff } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const video = 'https://www.bilibili.com/video/BV1hFydY4Edm/?t=157';
const normalNames = [...'一二三四五'].map(n => `普攻第${n}段`);
const lanceNames = [...'一二三'].map(n => `破阵之枪第${n}段`);
const repeat = (id: number, count: number) => Array<number>(count).fill(id);
const circuit = (amount: number) => ({ resource: '破阵值', amount });
const estimated = (amount: number) => ({
  ...circuit(amount),
  estimate: { source: video, method: 'provisional_circuit' as const },
});
const normal = (
  id: string,
  hits: number[],
  amount: number,
  {
    input = 'basicAttack',
    damageType = 'basic',
    ...extra
  }: Partial<Pick<Action, 'input' | 'damageType' | 'staminaCost' | 'explicitVariant'>> = {},
): Action => ({ id, input, node: 1, damageType, hits, gainOnHit: estimated(amount), ...extra });
// Nanoka lists three equally weighted IDs per segment; exact per-ID repetition is provisional.
// Approximate contact frames in the 30 fps training clip, shared by the three variants.
const lanceTiming = {
  offsetsMs: [0, 4, 7, 11, 15, 23, 28, 31].map(frame => Math.round((frame * 1000) / 30)),
  confidence: 'estimated',
  source: 'https://www.bilibili.com/video/BV1hFydY4Edm/?t=357',
} as const;
const lances: Action[] = [
  [1404301001, 1404301002, 1404301009],
  [1404301003, 1404301004, 1404301008],
  [1404301005, 1404301006, 1404301007],
].map(([first, second, last], i) => ({
  id: lanceNames[i],
  input: 'basicAttack',
  node: 3,
  damageType: 'heavy',
  hitTiming: lanceTiming,
  hits: [...repeat(first, 3), ...repeat(second, 4), last],
}));
const skill: Action = {
  id: '枪扫风定',
  input: 'resonanceSkill',
  node: 2,
  damageType: 'resonanceSkill',
  hits: [1404200001, 1404200001, 1404200002, 1404200002],
  cooldown: 'resonanceSkill',
  selectionResource: '破阵值',
};
const liberation = {
  input: 'liberation',
  cooldown: 'liberation',
  cost: { resource: 'resonance', amount: 125 },
  enter: '破阵状态',
  seconds: 10,
  selectionResource: '破阵值',
} as const;
const airSkill = '空中枪扫风定';
const airSkillEnhanced = '空中枪扫风定·强化';
const airborne = (s: State) =>
  ['起跳', '攻其不备', '凌空击', '长空不坠', airSkill, airSkillEnhanced].includes(s.previous ?? '');
const actions: Action[] = [
  normal(normalNames[0], [1404001001], 3),
  normal(normalNames[1], [1404002001], 2),
  normal(normalNames[2], [...repeat(1404003004, 4), 1404003005], 6),
  normal(normalNames[3], [1404004001, 1404004002], 5),
  normal(normalNames[4], [1404005001, 1404005002, ...repeat(1404005003, 4), 1404005004, 1404005005, 1404005006], 16),
  normal('重击', [...repeat(1404100001, 5), 1404100002], 5, {
    input: 'heavyAttack',
    damageType: 'heavy',
    staminaCost: 25,
  }),
  normal('凌空击', [1404100004], 4, { input: 'heavyAttack', damageType: 'heavy', explicitVariant: true }),
  normal('潜渊斩', [1404100003], 3, { input: 'heavyAttack', damageType: 'heavy', explicitVariant: true }),
  normal('空中攻击', [1404100006], 1, { staminaCost: 30 }),
  normal('空中攻击追击', [1404100007], 6),
  normal('长空不坠', [1404100005], 3),
  normal('闪避反击', [1404009001, 1404009002], 9),
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '切入', input: 'swapIn', swap: 'in', hits: [] },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: '克己', input: 'swapOut', swap: 'out', explicitVariant: true, handover: true, hits: [] },
  {
    id: '攻其不备',
    input: 'intro',
    swap: 'in',
    node: 6,
    damageType: 'intro',
    hits: [1404009008],
    gainOnHit: circuit(30),
  },
  skill,
  { ...skill, id: '枪扫风定·强化' },
  { ...skill, id: airSkill },
  { ...skill, id: airSkillEnhanced },
  { ...liberation, id: '苍躣八荒·谋定', hits: [] },
  {
    ...liberation,
    id: '苍躣八荒·后动',
    node: 7,
    damageType: 'heavy',
    hits: [1404302001, 1404302002, 1404302003],
    additionalCosts: [circuit(30)],
  },
  ...lances,
];
const buff = (
  source: string,
  stat: Buff['stat'],
  value: number,
  seconds: number,
  scope: Buff['scope'] = 'self',
): Buff => ({ source, stat, value, seconds, scope });
const enhanced = (s: State) => s.states.has('破阵状态') || s.resources.破阵值.value >= 30;
function nextBasic(s: State) {
  const { previous } = s;
  if (s.states.has('破阵状态')) return lanceNames[(lanceNames.indexOf(previous ?? '') + 1) % 3];
  if (previous === '起跳' || previous === '攻其不备' || previous === '长空不坠') return '空中攻击';
  if (previous === '凌空击' || previous === airSkill || previous === airSkillEnhanced) return '长空不坠';
  if (previous === '空中攻击') return '空中攻击追击';
  if (previous === '重击') return '潜渊斩';
  if (previous === 'dodgeSuccess') return '闪避反击';
  return normalNames[(normalNames.indexOf(previous ?? '') + 1) % 5];
}

export const jiyan: CharacterModel = {
  id: 1404,
  version: '2',
  dataVersion: '3.8',
  actions,
  hitEnergy,
  resources: { 破阵值: 60, resonance: 125, 锐意之势: 2 },
  expiringResources: ['破阵值'],
  passives: ['垂天平澜', '蕴风集流'],
  passiveCooldowns: [],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  cooldownGroups: ['resonanceSkill2', '通变', '克己'],
  coordinatedOutro: {
    coordinated: true,
    source: '克己',
    seconds: 8,
    cooldown: 1,
    count: 2,
    node: 8,
    damageId: sequence => (sequence >= 5 ? 1404009015 : 1404009014),
    multiplier: sequence => (sequence >= 5 ? 4.334 : 3.134),
  },
  validInitialState: ({ states, sequence, resources }) =>
    [...states].every(s => s === '破阵状态') && (sequence >= 6 || resources.锐意之势.value === 0),
  resolve(s) {
    return {
      basicAttack: nextBasic(s),
      heavyAttack: s.states.has('破阵状态') ? nextBasic(s) : s.previous === '重击' ? '凌空击' : '重击',
      resonanceSkill:
        airborne(s) && !s.states.has('破阵状态')
          ? enhanced(s)
            ? airSkillEnhanced
            : airSkill
          : enhanced(s)
            ? '枪扫风定·强化'
            : '枪扫风定',
      liberation: s.resources.破阵值.value >= 30 ? '苍躣八荒·后动' : '苍躣八荒·谋定',
      intro: '攻其不备',
      swapIn: '切入',
      swapOut: '切出',
      jump: '起跳',
      land: '落地',
      dodge: '闪避',
    };
  },
  airborne,
  check(id, s) {
    if (id === '起跳' && airborne(s)) return { type: 'airborne' };
    if (id === '落地' && !airborne(s)) return { type: 'grounded' };
    if ((id === '重击' || id === '苍躣八荒·谋定') && airborne(s)) return { type: 'airborne' };
    if (id === '凌空击' || id === '潜渊斩') {
      if (s.previous !== '重击' || s.states.has('破阵状态')) return { type: 'replaced', by: nextBasic(s) };
    }
  },
  adjustAction(action, s) {
    if (action.input === 'resonanceSkill' && s.states.has('破阵状态'))
      action = { ...action, selectionResource: undefined };
    if (action.id === '枪扫风定·强化' || action.id === airSkillEnhanced) {
      action = {
        ...action,
        selectionResource: s.states.has('破阵状态') ? undefined : '破阵值',
        modifiers: [{ source: '苍龙破阵', stat: 'resonanceSkillBonus', value: 0.2 }],
        additionalCosts: s.states.has('破阵状态') ? [] : [circuit(s.sequence >= 1 ? 15 : 30)],
      };
    }
    if (s.sequence >= 1 && action.input === 'resonanceSkill' && s.cooldowns.has('resonanceSkill'))
      action = { ...action, cooldown: 'resonanceSkill2' };
    if (s.sequence >= 2 && action.input === 'intro' && !s.cooldowns.has('通变'))
      action = { ...action, gain: circuit(30), extraCooldown: { group: '通变', seconds: 15 } };
    if (s.sequence >= 6) {
      if (action.id === '苍躣八荒·后动' && action.damageType) {
        const stacks = s.resources.锐意之势.value;
        action = {
          ...action,
          additionalCosts: [...(action.additionalCosts ?? []), { resource: '锐意之势', amount: stacks }],
          hits:
            stacks === 2
              ? [1404302021, 1404302022, 1404302023]
              : stacks === 1
                ? [1404302011, 1404302012, 1404302013]
                : action.hits,
        };
      } else if (action.damageType === 'heavy' || action.input === 'intro' || action.input === 'resonanceSkill') {
        action = {
          ...action,
          gain: action.gain ?? { resource: '锐意之势', amount: 1 },
          ...(action.gain ? { extraGain: { resource: '锐意之势', amount: 1 } } : {}),
        };
      }
    }
    return action;
  },
  onCast(action, s) {
    const buffs: Buff[] = [];
    if (action.input === 'intro' && s.passives.has('垂天平澜')) buffs.push(buff('垂天平澜', 'attackPercent', 0.1, 15));
    if (action.extraCooldown?.group === '通变') buffs.push(buff('通变', 'attackPercent', 0.28, 15));
    if (s.sequence >= 3 && ['intro', 'liberation', 'resonanceSkill'].includes(action.input)) {
      buffs.push(buff('观势', 'critRate', 0.16, 8), buff('观势', 'critDamage', 0.32, 8));
    }
    if (s.sequence >= 4 && action.input === 'liberation') buffs.push(buff('奇正', 'heavyBonus', 0.25, 30, 'team'));
    return { buffs };
  },
  onHit(action, s) {
    const buffs: Buff[] = [];
    if (s.passives.has('蕴风集流')) buffs.push(buff('蕴风集流', 'critDamage', 0.12, 8));
    if (s.sequence >= 5)
      buffs.push({
        ...buff('明断', 'attackPercent', 0.03, 8),
        maxStacks: 15,
        stacks: action.input === 'intro' ? 15 : 1,
      });
    return { buffs };
  },
};
