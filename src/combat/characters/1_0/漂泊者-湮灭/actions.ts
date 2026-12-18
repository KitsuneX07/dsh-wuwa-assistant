import type { Action } from '../../../engine/model.ts';

// 03:27–03:41 supports about 30 per chain. The distribution is estimated.
const normalGains = [5, 5, 5, 7, 8];
const video = 'https://www.bilibili.com/video/BV1SE4m1R7QM/';
const normal = [
  [1604001001],
  [1604002001, 1604002002],
  [1604003001],
  [1604003002, 1604003003, 1604003005],
  [1604003006, 1604003007],
];
const enhanced = [
  [1604001010],
  [1604002010],
  [1604003004],
  [1604003010, 1604003010, 1604003010, 1604003011],
  [1604003012, 1604003012, 1604003012, 1604003012, 1604004010],
];

function basics(prefix: string, node: number, segments: number[][]): Action[] {
  return segments.map((hits, index) => ({
    id: `${prefix}普攻第${'一二三四五'[index]}段`,
    input: 'basicAttack',
    node,
    damageType: 'basic',
    hits,
    gainOnHit:
      node === 1
        ? {
            resource: '暗流',
            amount: normalGains[index],
            estimate: { source: `${video}?t=207`, method: 'split_combo_total' },
          }
        : undefined,
  }));
}

const standard = basics('', 1, normal);
const surge = basics('强化', 7, enhanced);

export function isEnhancedBasic(action: Action) {
  return surge.includes(action);
}

export function nextBasic(darkSurge: boolean, previous?: string) {
  if (previous === '起跳') return darkSurge ? '强化空中攻击' : '空中攻击';
  if (previous === 'dodgeSuccess') return darkSurge ? '强化闪避反击' : '闪避反击';
  if (darkSurge && previous === '强化重击') return '鸣刃';
  if (darkSurge && previous === '鸣刃') return '强化普攻第三段';
  if (!darkSurge && previous === '重击') return '普攻第四段';
  const chain = darkSurge ? surge : standard;
  const index = chain.findIndex(action => action.id === previous);
  return chain[(index + 1) % chain.length].id;
}

// IDs follow Nanoka 3.8 skill nodes. The list describes full contact, not animation timing.
export const actions: Action[] = [
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '切入', input: 'swapIn', swap: 'in', hits: [] },
  {
    id: '唤声',
    input: 'swapOut',
    swap: 'out',
    hits: [],
    cost: { resource: 'concerto', amount: 100 },
    outro: { node: 8, count: 3, attackMultiplier: 1.433 },
  },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  {
    id: '化刹',
    input: 'intro',
    swap: 'in',
    concerto: 10,
    gain: { resource: '暗流', amount: 30 },
    node: 6,
    damageType: 'intro',
    hits: [1604009003],
  },
  ...standard,
  {
    id: '临渊死寂',
    concerto: 20,
    input: 'liberation',
    cooldown: 'liberation',
    cost: { resource: 'resonance', amount: 125 },
    node: 3,
    damageType: 'liberation',
    hits: [1604007004],
  },
  ...surge,
  {
    id: '鸣刃',
    input: 'basicAttack',
    node: 7,
    damageType: 'heavy',
    hits: [1604007002, 1604007007, 1604007008, 1604007010, 1604007011],
  },
  {
    id: '重击',
    selectionResource: '暗流',
    staminaCost: 25,
    // 02:32–02:35: heavy attack + basic 4 + basic 5 ≈ 28. Subtract 7 and 8.
    gainOnHit: { resource: '暗流', amount: 13, estimate: { source: `${video}?t=152`, method: 'subtract_followups' } },
    input: 'heavyAttack',
    node: 1,
    damageType: 'heavy',
    hits: [1604007001],
  },
  {
    id: '空中攻击',
    input: 'basicAttack',
    node: 1,
    staminaCost: 30,
    damageType: 'basic',
    hits: [1604006001],
    gainOnHit: { resource: '暗流', amount: 5, estimate: { source: '普攻第一段', method: 'similar_basic' } },
  },
  { id: '强化空中攻击', input: 'basicAttack', node: 7, staminaCost: 30, damageType: 'basic', hits: [1604006002] },
  {
    id: '闪避反击',
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    hits: [1604009001],
    gainOnHit: { resource: '暗流', amount: 13, estimate: { source: '重击', method: 'similar_heavy' } },
  },
  { id: '强化闪避反击', input: 'basicAttack', node: 7, damageType: 'basic', hits: [1604009002] },
  { id: '强化重击', staminaCost: 25, input: 'heavyAttack', node: 7, damageType: 'heavy', hits: [1604007101] },
  // 开发者采纳配队网的 40 点，作为模型确定值。
  {
    id: '破命',
    concerto: 15,
    gain: { resource: '暗流', amount: 40 },
    input: 'resonanceSkill',
    cooldown: 'resonanceSkill',
    node: 7,
    damageType: 'resonanceSkill',
    hits: [1604004011, 1604004012, 1604005010, 1604005010, 1604005010, 1604005010],
  },
  {
    id: '灭音',
    selectionResource: '暗流',
    enter: '暗涌',
    input: 'heavyAttack',
    node: 7,
    damageType: 'heavy',
    hits: [1604007003],
  },
  {
    id: '行刃',
    concerto: 15,
    input: 'resonanceSkill',
    cooldown: 'resonanceSkill',
    gain: { resource: '暗流', amount: 40 },
    node: 2,
    damageType: 'resonanceSkill',
    hits: [1604005001, 1604005002],
  },
];
