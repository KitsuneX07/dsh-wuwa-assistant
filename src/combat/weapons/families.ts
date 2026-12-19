import type { EffectSpec, EffectStat } from '../engine/equipment.ts';
import type { Equipment } from '../engine/equipment.ts';
import type { Modifier } from '../engine/model.ts';

type Weapon = NonNullable<Equipment['weapon']>;
type Row = { stat: Modifier['stat']; values: readonly number[] };
type RawEffect = Omit<
  EffectSpec,
  'stats' | 'atMax' | 'resonance' | 'healRatio' | 'healOnDamageTaken' | 'stat' | 'value'
> & {
  stats?: readonly Row[];
  atMax?: readonly Row[];
  resonance?: readonly number[];
  healRatio?: readonly number[];
  healOnDamageTaken?: readonly number[];
};

function at<T>(values: readonly T[], rank: number): T {
  const value = values[rank - 1];
  if (value === undefined) throw new RangeError('weapon_rank');
  return value;
}
function statsAt(rows: readonly Row[], rank: number): EffectStat[] {
  return rows.map(({ stat, values }) => ({ stat, value: at(values, rank) }));
}
function effect(rank: number, raw: RawEffect): EffectSpec {
  const { stats, atMax, resonance, healRatio, healOnDamageTaken, ...rest } = raw;
  return {
    ...rest,
    ...(stats ? { stats: statsAt(stats, rank) } : {}),
    ...(atMax ? { atMax: statsAt(atMax, rank) } : {}),
    ...(resonance ? { resonance: at(resonance, rank) } : {}),
    ...(healRatio ? { healRatio: at(healRatio, rank) } : {}),
    ...(healOnDamageTaken ? { healOnDamageTaken: at(healOnDamageTaken, rank) } : {}),
  };
}
function weaponBase(id: number, source: string, rank: number) {
  if (!Number.isInteger(rank) || rank < 1 || rank > 5) throw new RangeError('weapon_rank');
  return { id, source, version: '1', dataVersion: '3.8', rank } as const;
}
function weapon(id: number, source: string, rank: number, effects?: readonly EffectSpec[]): Weapon {
  return { ...weaponBase(id, source, rank), ...(effects ? { effects } : {}) } as Weapon;
}

// 五把仅回复协奏能量的四星武器，沿用奇幻变奏口径：面板照算，保留 weapon_conditional，不实现协奏。
function concertoOnly(id: number, source: string, rank: number) {
  return weapon(id, source, rank);
}

// 变奏技能后自身属性提升。param 表各自保留实际差异。
function introBuff(id: number, source: string, rank: number, stats: readonly Row[]) {
  return weapon(id, source, rank, [effect(rank, { trigger: ['intro'], stats, max: 1, seconds: 15 })]);
}

// 施放共鸣技能：固定回复共鸣能量，攻击提升 16 秒，每 20 秒触发一次。
function skillEnergyAttack(id: number, source: string, rank: number) {
  return weapon(id, source, rank, [
    effect(rank, {
      trigger: ['resonanceSkill'],
      stats: [{ stat: 'attackPercent', values: [0.1, 0.125, 0.15, 0.175, 0.2] }],
      resonance: [6, 7, 8, 9, 10],
      max: 1,
      seconds: 16,
      interval: 20,
    }),
  ]);
}

// 对带【异常效应】目标造成伤害：攻击提升，每秒一次，叠四层，持续十秒。
function abnormalAttack(id: number, source: string, rank: number) {
  return weapon(id, source, rank, [
    effect(rank, {
      onDamage: true,
      targetState: '异常效应',
      stats: [{ stat: 'attackPercent', values: [0.04, 0.05, 0.06, 0.07, 0.08] }],
      max: 4,
      seconds: 10,
      interval: 1,
    }),
  ]);
}

// 施放共鸣解放：攻击与指定伤害类型提升 15 秒。
function liberationBuff(id: number, source: string, rank: number, second: Row) {
  return weapon(id, source, rank, [
    effect(rank, {
      trigger: ['liberation'],
      stats: [{ stat: 'attackPercent', values: [0.072, 0.111, 0.151, 0.19, 0.23] }, second],
      max: 1,
      seconds: 15,
    }),
  ]);
}

function castStack(
  id: number,
  source: string,
  rank: number,
  trigger: 'resonanceSkill' | 'liberation',
  stats: readonly Row[],
  max: number,
  seconds: number,
  extra: Omit<RawEffect, 'trigger' | 'stats' | 'max' | 'seconds'> = {},
) {
  return weapon(id, source, rank, [effect(rank, { trigger: [trigger], stats, max, seconds, ...extra })]);
}

function hitStack(
  id: number,
  source: string,
  rank: number,
  stats: readonly Row[],
  max: number,
  seconds: number,
  interval: number,
) {
  return weapon(id, source, rank, [effect(rank, { hitTypes: ['basic', 'heavy'], stats, max, seconds, interval })]);
}

const HEAL_LOW_HP = [0.05, 0.0625, 0.075, 0.0875, 0.1] as const;
const LOW_THRESHOLD = [0.4, 0.5, 0.6, 0.7, 0.8] as const;
const ATK_2_4 = [0.02, 0.025, 0.03, 0.035, 0.04] as const;

const builders: Record<number, (rank: number) => Weapon> = {
  21010024: rank => concertoOnly(21010024, '异响空灵', rank),
  21010034: rank => {
    const low = at(LOW_THRESHOLD, rank);
    return weapon(21010034, '重破刃-41型', rank, [
      effect(rank, {
        passive: true,
        hpAbove: 0.8,
        stats: [{ stat: 'attackPercent', values: [0.12, 0.15, 0.18, 0.21, 0.24] }],
      }),
      effect(rank, {
        hitTypes: ['basic', 'heavy'],
        hpBelow: low,
        healRatio: HEAL_LOW_HP,
        interval: 8,
      }),
    ]);
  },
  21010044: rank =>
    introBuff(21010044, '永夜长明', rank, [
      { stat: 'attackPercent', values: [0.08, 0.1, 0.12, 0.14, 0.16] },
      { stat: 'defPercent', values: [0.15, 0.1875, 0.225, 0.2625, 0.3] },
    ]),
  21010064: rank =>
    weapon(21010064, '东落', rank, [
      effect(rank, {
        trigger: ['resonanceSkill'],
        stats: [{ stat: 'attackPercent', values: [0.03, 0.0375, 0.045, 0.0525, 0.06] }],
        max: 4,
        seconds: 12,
        interval: 12,
        triggerStacks: 0,
        resetOnTrigger: true,
        window: true,
        resetAtMax: true,
        tick: { kind: 'window', amount: 1 },
      }),
    ]),
  21010074: rank =>
    hitStack(21010074, '纹秋', rank, [{ stat: 'attackPercent', values: [0.04, 0.062, 0.084, 0.106, 0.128] }], 5, 7, 1),
  21010084: rank => skillEnergyAttack(21010084, '凋亡频移', rank),
  21010094: rank => abnormalAttack(21010094, '容赦的沉思录', rank),
  21010104: rank =>
    liberationBuff(21010104, '金穹', rank, {
      stat: 'heavyBonus',
      values: [0.108, 0.167, 0.226, 0.286, 0.345],
    }),
  21020017: rank =>
    weapon(21020017, '心之锚', rank, [
      effect(rank, {
        onDamage: true,
        activeOnly: true,
        stats: [{ stat: 'attackPercent', values: ATK_2_4 }],
        max: 10,
        seconds: 3,
        interval: 1,
        atMax: [{ stat: 'critRate', values: [0.06, 0.075, 0.09, 0.105, 0.12] }],
        clearOnExit: true,
      }),
    ]),
  21020024: rank => concertoOnly(21020024, '行进序曲', rank),
  21020034: rank => {
    const low = at(LOW_THRESHOLD, rank);
    return weapon(21020034, '瞬斩刀-18型', rank, [
      effect(rank, {
        passive: true,
        hpBelow: low,
        stats: [{ stat: 'heavyBonus', values: [0.18, 0.225, 0.27, 0.315, 0.36] }],
      }),
      effect(rank, {
        hitTypes: ['heavy'],
        hpBelow: low,
        healRatio: HEAL_LOW_HP,
        interval: 8,
      }),
    ]);
  },
  21020044: rank =>
    introBuff(21020044, '不归孤军', rank, [{ stat: 'attackPercent', values: [0.15, 0.1875, 0.225, 0.2625, 0.3] }]),
  21020064: rank =>
    weapon(21020064, '西升', rank, [
      effect(rank, {
        trigger: ['swapIn', 'intro'],
        stats: [{ stat: 'attackPercent', values: ATK_2_4 }],
        max: 6,
        interval: 12,
        triggerStacks: 6,
        defeatStacks: 6,
        tick: { kind: 'remove', amount: 1 },
      }),
    ]),
  21020074: rank =>
    castStack(
      21020074,
      '飞景',
      rank,
      'resonanceSkill',
      [
        { stat: 'basicBonus', values: [0.2, 0.31, 0.42, 0.53, 0.64] },
        { stat: 'heavyBonus', values: [0.2, 0.31, 0.42, 0.53, 0.64] },
      ],
      1,
      10,
      { interval: 1 },
    ),
  21020084: rank => skillEnergyAttack(21020084, '永续坍缩', rank),
  21020094: rank => abnormalAttack(21020094, '风流的寓言诗', rank),
  21020104: rank =>
    liberationBuff(21020104, '翼锋', rank, {
      stat: 'liberationBonus',
      values: [0.108, 0.167, 0.226, 0.286, 0.345],
    }),
  21030024: rank => concertoOnly(21030024, '华彩乐段', rank),
  21030034: rank =>
    weapon(21030034, '穿击枪-26型', rank, [
      effect(rank, {
        stats: [{ stat: 'attackPercent', values: [0.06, 0.075, 0.09, 0.105, 0.12] }],
        max: 2,
        seconds: 8,
        tick: { kind: 'add', amount: 1 },
        consumeOnDamageTaken: 1,
        healOnDamageTaken: HEAL_LOW_HP,
      }),
    ]),
  21030044: rank =>
    introBuff(21030044, '无眠烈火', rank, [{ stat: 'resonanceSkillBonus', values: [0.2, 0.25, 0.3, 0.35, 0.4] }]),
  21030064: rank =>
    weapon(21030064, '飞逝', rank, [
      effect(rank, {
        trigger: ['dodge', 'sprint'],
        stats: [{ stat: 'attackPercent', values: [0.04, 0.05, 0.06, 0.07, 0.08] }],
        max: 3,
        seconds: 8,
      }),
    ]),
  21030074: rank =>
    hitStack(
      21030074,
      '奔雷',
      rank,
      [{ stat: 'resonanceSkillBonus', values: [0.07, 0.11, 0.15, 0.19, 0.23] }],
      3,
      10,
      1,
    ),
  21030084: rank => skillEnergyAttack(21030084, '悖论喷流', rank),
  21030094: rank => abnormalAttack(21030094, '叙别的罗曼史', rank),
  // Nanoka param[1] 仅有 4 个值；用户提供 3.8 网站 R5 截图确认满层 4 层，按确定值处理。
  21030104: rank =>
    hitStack(
      21030104,
      '阳焰',
      rank,
      [
        { stat: 'attackPercent', values: [0.022, 0.034, 0.047, 0.059, 0.072] },
        { stat: 'heavyBonus', values: [0.022, 0.034, 0.047, 0.059, 0.072] },
      ],
      4,
      7,
      1,
    ),
  21040024: rank => concertoOnly(21040024, '呼啸重音', rank),
  21040034: rank =>
    weapon(21040034, '钢影拳-21丁型', rank, [
      effect(rank, {
        trigger: ['dodge', 'sprint'],
        stats: [
          { stat: 'attackPercent', values: [0.08, 0.1, 0.12, 0.14, 0.16] },
          { stat: 'counterBonus', values: [0.5, 0.625, 0.75, 0.875, 1] },
        ],
        max: 1,
        seconds: 8,
      }),
      effect(rank, {
        onCounter: true,
        healRatio: HEAL_LOW_HP,
        interval: 6,
      }),
    ]),
  21040044: rank =>
    introBuff(21040044, '袍泽之固', rank, [{ stat: 'liberationBonus', values: [0.2, 0.25, 0.3, 0.35, 0.4] }]),
  21040064: rank =>
    weapon(21040064, '骇行', rank, [
      effect(rank, {
        trigger: ['liberation'],
        stats: [
          { stat: 'attackPercent', values: [0.03, 0.035, 0.04, 0.045, 0.05] },
          { stat: 'defPercent', values: [0.03, 0.035, 0.04, 0.045, 0.05] },
        ],
        max: 3,
        triggerStacks: 3,
        consumeOnDamageTaken: 1,
      }),
    ]),
  21040074: rank =>
    castStack(
      21040074,
      '金掌',
      rank,
      'resonanceSkill',
      [{ stat: 'liberationBonus', values: [0.18, 0.27, 0.36, 0.45, 0.54] }],
      1,
      15,
    ),
  21040084: rank => skillEnergyAttack(21040084, '尘云旋臂', rank),
  21040094: rank => abnormalAttack(21040094, '酩酊的英雄志', rank),
  21040104: rank =>
    liberationBuff(21040104, '凌空', rank, {
      stat: 'liberationBonus',
      values: [0.108, 0.167, 0.226, 0.286, 0.345],
    }),
  21050017: rank =>
    castStack(
      21050017,
      '渊海回声',
      rank,
      'liberation',
      [{ stat: 'healingBonus', values: [0.16, 0.2, 0.24, 0.28, 0.32] }],
      1,
      15,
    ),
  21050024: rank => concertoOnly(21050024, '奇幻变奏', rank),
  21050027: rank =>
    weapon(21050027, '大海的馈赠', rank, [
      effect(rank, {
        onDamage: true,
        targetState: '光噪效应',
        stats: [{ stat: 'spectroBonus', values: [0.06, 0.07, 0.08, 0.09, 0.1] }],
        max: 4,
        seconds: 6,
        interval: 1,
      }),
    ]),
  21050034: rank =>
    weapon(21050034, '鸣动仪-25型', rank, [
      effect(rank, {
        trigger: ['resonanceSkill'],
        hpBelow: 0.6,
        healRatio: HEAL_LOW_HP,
        interval: 8,
      }),
      effect(rank, {
        trigger: ['resonanceSkill'],
        hpAbove: 0.6,
        stats: [{ stat: 'attackPercent', values: [0.12, 0.15, 0.18, 0.21, 0.24] }],
        max: 1,
        seconds: 10,
      }),
    ]),
  21050044: rank =>
    introBuff(21050044, '今州守望', rank, [
      { stat: 'attackPercent', values: [0.08, 0.1, 0.12, 0.14, 0.16] },
      { stat: 'hpPercent', values: [0.1, 0.125, 0.15, 0.175, 0.2] },
    ]),
  21050064: rank =>
    hitStack(
      21050064,
      '异度',
      rank,
      [{ stat: 'healingBonus', values: [0.03, 0.0375, 0.045, 0.0525, 0.06] }],
      3,
      8,
      0.6,
    ),
  21050074: rank =>
    castStack(
      21050074,
      '清音',
      rank,
      'liberation',
      [{ stat: 'attackPercent', values: [0.15, 0.2325, 0.315, 0.3975, 0.48] }],
      1,
      15,
    ),
  21050084: rank => skillEnergyAttack(21050084, '核熔星盘', rank),
  21050094: rank => abnormalAttack(21050094, '虚饰的华尔兹', rank),
  21050104: rank =>
    castStack(
      21050104,
      '曜光',
      rank,
      'resonanceSkill',
      [
        { stat: 'attackPercent', values: [0.09, 0.139, 0.189, 0.238, 0.288] },
        { stat: 'basicBonus', values: [0.09, 0.139, 0.189, 0.238, 0.288] },
      ],
      1,
      10,
    ),
};

export const FOUR_STAR_COVERAGE = [
  [21010024, '异响空灵', 'concerto-only', false],
  [21010034, '重破刃-41型', 'low-hp', true],
  [21010044, '永夜长明', 'intro-buff', true],
  [21010064, '东落', 'timed', true],
  [21010074, '纹秋', 'basic-heavy-hit', true],
  [21010084, '凋亡频移', 'skill-energy-attack', true],
  [21010094, '容赦的沉思录', 'abnormal-effect', true],
  [21010104, '金穹', 'liberation-buff', true],
  [21020017, '心之锚', 'on-hit-stack', true],
  [21020024, '行进序曲', 'concerto-only', false],
  [21020034, '瞬斩刀-18型', 'low-hp', true],
  [21020044, '不归孤军', 'intro-buff', true],
  [21020064, '西升', 'timed', true],
  [21020074, '飞景', 'skill-cast-buff', true],
  [21020084, '永续坍缩', 'skill-energy-attack', true],
  [21020094, '风流的寓言诗', 'abnormal-effect', true],
  [21020104, '翼锋', 'liberation-buff', true],
  [21030024, '华彩乐段', 'concerto-only', false],
  [21030034, '穿击枪-26型', 'timed', true],
  [21030044, '无眠烈火', 'intro-buff', true],
  [21030064, '飞逝', 'dodge-sprint', true],
  [21030074, '奔雷', 'basic-heavy-hit', true],
  [21030084, '悖论喷流', 'skill-energy-attack', true],
  [21030094, '叙别的罗曼史', 'abnormal-effect', true],
  [21030104, '阳焰', 'basic-heavy-hit', true],
  [21040024, '呼啸重音', 'concerto-only', false],
  [21040034, '钢影拳-21丁型', 'dodge-sprint', true],
  [21040044, '袍泽之固', 'intro-buff', true],
  [21040064, '骇行', 'liberation-stack', true],
  [21040074, '金掌', 'skill-cast-buff', true],
  [21040084, '尘云旋臂', 'skill-energy-attack', true],
  [21040094, '酩酊的英雄志', 'abnormal-effect', true],
  [21040104, '凌空', 'liberation-buff', true],
  [21050017, '渊海回声', 'liberation-buff', true],
  [21050024, '奇幻变奏', 'concerto-only', false],
  [21050027, '大海的馈赠', 'spectro-condition', true],
  [21050034, '鸣动仪-25型', 'hp-branch', true],
  [21050044, '今州守望', 'intro-buff', true],
  [21050064, '异度', 'basic-heavy-hit', true],
  [21050074, '清音', 'liberation-buff', true],
  [21050084, '核熔星盘', 'skill-energy-attack', true],
  [21050094, '虚饰的华尔兹', 'abnormal-effect', true],
  [21050104, '曜光', 'skill-cast-buff', true],
] as const;
export const FOUR_STAR_CONCERTO_ONLY = [21010024, 21020024, 21030024, 21040024, 21050024] as const;
const concerto = new Set<number>(FOUR_STAR_CONCERTO_ONLY);
export const FOUR_STAR_WEAPON_IDS = Object.keys(builders).map(Number);

export function fourStarWeapon(id: number, rank: number): Weapon {
  const build = builders[id];
  if (!build) throw new RangeError('unknown_weapon');
  return build(rank);
}
export function modeledFourStarWeapon(id: number, rank: number): Weapon | undefined {
  if (concerto.has(id)) return;
  const build = builders[id];
  return build?.(rank);
}
