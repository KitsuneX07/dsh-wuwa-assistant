// Unit and stat vocabulary for combat inputs.
//
// Upstream data mixes three unit conventions and the kernel must never guess which one a value
// belongs to. Everything that enters a combat snapshot passes through this module once, and the
// snapshot stores the normalized amount with an explicit unit. After that point no engine re-reads
// an upstream display string or ten-thousandth field.
//
//   1. KuroBBS display string: "587" is absolute, "24.3%" is a percentage.
//   2. Nanoka weapon element: `is_ratio` (0.081 = 8.1%), `is_percent` (4860 = 48.6%), plain (47).
//   3. Nanoka text parameter: already formatted, e.g. "12%".
//   4. Nanoka `rate_lv` / resistances: ten-thousandths (2450 = 24.50%, 1000 = 10%).
//
// The experiment under `tools/combat-panel/lib/units.mjs` re-exports the parsing and stat-naming
// helpers from here, so there is one implementation instead of two.

export const ELEMENTS = ['冷凝', '热熔', '导电', '气动', '衍射', '湮灭'] as const;
export type Element = (typeof ELEMENTS)[number];

/** Character/damage element ids. `0` means physical for echoes and non-damage for character skills. */
export const ELEMENT_BY_ID: Record<number, Element | undefined> = {
  1: '冷凝',
  2: '热熔',
  3: '导电',
  4: '气动',
  5: '衍射',
  6: '湮灭',
};

export const ELEMENT_ID: Record<Element, number> = {
  冷凝: 1,
  热熔: 2,
  导电: 3,
  气动: 4,
  衍射: 5,
  湮灭: 6,
};

export const DAMAGE_TYPES = [
  'basic',
  'heavy',
  'skill',
  'liberation',
  'intro',
  'outro',
  'echo',
  'effect',
  'tune',
] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];

/**
 * Nanoka `skill.damage[].type` to a canonical damage type.
 * `0普攻 1重击 2共鸣解放 3变奏 4共鸣技能 5声骸 7延奏` have text evidence; everything else
 * (notably `12` and `14`) is left undefined so it cannot be silently settled as a known type.
 */
export const DAMAGE_TYPE_BY_ID: Record<number, DamageType | undefined> = {
  0: 'basic',
  1: 'heavy',
  2: 'liberation',
  3: 'intro',
  4: 'skill',
  5: 'echo',
  7: 'outro',
};

// Coefficient formulas have their own filters. Do not assign them unverified Nanoka type ids.
export function damageTypeOf(hit: { formula: string; damageType: number }): DamageType | undefined {
  return hit.formula === 'tune' || hit.formula === 'effect' ? hit.formula : DAMAGE_TYPE_BY_ID[hit.damageType];
}

export const DAMAGE_TYPE_LABEL: Record<DamageType, string> = {
  basic: '普攻',
  heavy: '重击',
  skill: '共鸣技能',
  liberation: '共鸣解放',
  intro: '变奏技能',
  outro: '延奏技能',
  echo: '声骸技能',
  effect: '效应伤害',
  tune: '处决',
};

/** Panel/stat key for a damage-type bonus. */
export const DAMAGE_TYPE_STAT: Record<DamageType, string> = {
  basic: 'basicDmg',
  heavy: 'heavyDmg',
  skill: 'skillDmg',
  liberation: 'liberationDmg',
  intro: 'introDmg',
  outro: 'outroDmg',
  echo: 'echoDmg',
  effect: 'effectDmg',
  tune: 'tuneDmg',
};

export type Unit = 'points' | 'percent';

export interface DisplayValue {
  amount: number;
  unit: Unit;
  /** Display half-step of the source string: 0.05pp / 0.5 points, or 0 for raw Nanoka values. */
  resolution: number;
}

export type ParseResult<T> = { ok: true; value: T } | { ok: false; reason: string };

const DISPLAY_PERCENT_HALF_STEP = 0.05;
const DISPLAY_ABSOLUTE_HALF_STEP = 0.5;

function finite(value: unknown): number | undefined {
  const amount = typeof value === 'string' ? Number(value) : value;
  return typeof amount === 'number' && Number.isFinite(amount) ? amount : undefined;
}

/** Damage-type bonus rows; the panel shows one row per damage type that has a source. */
const DAMAGE_TYPE_KEYS: Record<string, string> = {
  普攻: 'basicDmg',
  重击: 'heavyDmg',
  共鸣技能: 'skillDmg',
  共鸣解放: 'liberationDmg',
  变奏技能: 'introDmg',
  延奏技能: 'outroDmg',
  声骸技能: 'echoDmg',
  声骸: 'echoDmg',
};

/** Plain percentage rows. */
const PERCENT_KEYS: Record<string, string> = {
  暴击: 'critRate',
  暴击率: 'critRate',
  暴击伤害: 'critDmg',
  共鸣效率: 'energyRegen',
  治疗效果: 'healingBonus',
  偏谐值累积效率: 'offTuneRate',
};

/** Flat rows that use the display unit of the stat itself (absolute points, not percent). */
const ABSOLUTE_KEYS: Record<string, string> = {
  生命值: 'hp',
  生命: 'hp',
  攻击: 'atk',
  防御: 'def',
  谐度破坏增幅: 'breakBonus',
};

/** Percent contributions to an absolute stat, keyed by the stat they scale. */
const ABSOLUTE_STATS = new Set(['hp', 'atk', 'def']);

/**
 * Panel row label to stat key. The element rows are resolved against the resonator's own element
 * by the caller because a sheet may list six element rows at once.
 */
export const PANEL_STATS: Record<string, string> = {
  生命: 'hp',
  攻击: 'atk',
  防御: 'def',
  暴击: 'critRate',
  暴击伤害: 'critDmg',
  共鸣效率: 'energyRegen',
  偏谐值累积效率: 'offTuneRate',
  治疗效果加成: 'healingBonus',
  谐度破坏增幅: 'breakBonus',
  普攻伤害加成: 'basicDmg',
  重击伤害加成: 'heavyDmg',
  共鸣技能伤害加成: 'skillDmg',
  共鸣解放伤害加成: 'liberationDmg',
};

/** How a stat's residuals are written in reports: absolute points, percentage points, or points. */
export const STAT_UNITS: Record<string, 'absolute' | 'percent' | 'points'> = {
  hp: 'absolute',
  atk: 'absolute',
  def: 'absolute',
  breakBonus: 'points',
};

export function statUnit(stat: string): 'absolute' | 'percent' | 'points' {
  return STAT_UNITS[stat] ?? 'percent';
}

export function isElementStat(stat: string): boolean {
  return stat.startsWith('elementDmg:');
}

export function elementRowStat(name: string): string | null {
  const match = /^(冷凝|热熔|导电|气动|衍射|湮灭)伤害加成$/.exec(name);
  return match ? `elementDmg:${match[1]}` : null;
}

/**
 * Strip markup and whitespace but keep `{n}` placeholders numbered, so an effect clause can still be
 * tied to the parameter slot it belongs to. `plainText` collapses the numbers afterwards; reading a
 * slot index from already-collapsed text would silently always pick slot 0.
 */
export function stripMarkup(text: unknown): string {
  if (typeof text !== 'string') return '';
  return text
    .replace(/<[^>]+>/g, '')
    .replace(/\r?\n/g, '')
    .replace(/\s+/g, '');
}

/** Strip tags and normalize placeholders, for comparing a filled description to a panel. */
export function plainText(text: unknown): string {
  return stripMarkup(text).replace(/\{[^}]*\}/g, '{0}');
}

/** "24.3%" -> { amount: 24.3, unit: 'percent' }; "587" -> { amount: 587, unit: 'points' }. */
export function parseDisplay(value: string): { amount: number; percent: boolean } {
  if (typeof value !== 'string') throw new TypeError(`display value must be a string: ${typeof value}`);
  const text = value.trim();
  if (text === '') throw new TypeError('display value is empty');
  if (text.endsWith('%')) {
    const amount = Number(text.slice(0, -1));
    if (!Number.isFinite(amount)) throw new TypeError(`display value is not a number: ${value}`);
    return { amount, percent: true };
  }
  const amount = Number(text);
  if (!Number.isFinite(amount)) throw new TypeError(`display value is not a number: ${value}`);
  return { amount, percent: false };
}

/**
 * Safe display-string reader for snapshot construction. A malformed string is reported instead of
 * producing NaN, and the unit is derived from the `%` suffix rather than from the stat name.
 */
export function readDisplayValue(raw: unknown): ParseResult<DisplayValue> {
  if (typeof raw !== 'string') return { ok: false, reason: `display value must be a string, got ${typeof raw}` };
  const text = raw.trim();
  if (text === '') return { ok: false, reason: 'display value is empty' };
  const percent = text.endsWith('%');
  const body = percent ? text.slice(0, -1) : text;
  const amount = finite(body);
  if (amount === undefined) return { ok: false, reason: `display value is not a number: "${raw}"` };
  return {
    ok: true,
    value: {
      amount,
      unit: percent ? 'percent' : 'points',
      resolution: percent ? DISPLAY_PERCENT_HALF_STEP : DISPLAY_ABSOLUTE_HALF_STEP,
    },
  };
}

/**
 * Nanoka weapon stats carry one of three unit conventions on each element.
 * `is_ratio` values are fractions, `is_percent` values are ten-thousandths, the rest are plain.
 */
export function parseNanokaElement(element: { value?: unknown; is_ratio?: unknown; is_percent?: unknown }): {
  amount: number;
  percent: boolean;
} {
  const value = finite(element.value);
  if (value === undefined) throw new TypeError(`Nanoka element value is not a number: ${String(element.value)}`);
  if (element.is_ratio) return { amount: value * 100, percent: true };
  if (element.is_percent) return { amount: value / 100, percent: true };
  return { amount: value, percent: false };
}

export function readNanokaElement(element: {
  value?: unknown;
  is_ratio?: unknown;
  is_percent?: unknown;
}): ParseResult<{ amount: number; unit: Unit }> {
  const value = finite(element.value);
  if (value === undefined)
    return { ok: false, reason: `Nanoka element value is not a number: ${String(element.value)}` };
  if (value < 0) return { ok: false, reason: `Nanoka element value is negative: ${value}` };
  if (element.is_ratio) return { ok: true, value: { amount: value * 100, unit: 'percent' } };
  if (element.is_percent) return { ok: true, value: { amount: value / 100, unit: 'percent' } };
  return { ok: true, value: { amount: value, unit: 'points' } };
}

/** "12%" -> 12; a value without a percent sign is not a percentage source. */
export function parseTextPercent(text: string | undefined): number | undefined {
  if (typeof text !== 'string') return undefined;
  const trimmed = text.trim();
  if (!trimmed.endsWith('%')) return undefined;
  const amount = Number(trimmed.slice(0, -1));
  return Number.isFinite(amount) ? amount : undefined;
}

export function readTextPercent(text: unknown): ParseResult<number> {
  if (typeof text !== 'string') return { ok: false, reason: `text parameter must be a string, got ${typeof text}` };
  const amount = parseTextPercent(text);
  if (amount === undefined) return { ok: false, reason: `text parameter is not a percentage: "${text}"` };
  if (amount < 0) return { ok: false, reason: `text percentage is negative: "${text}"` };
  return { ok: true, value: amount };
}

/** Nanoka `rate_lv` / resistance units are ten-thousandths: 2450 -> 24.5, 1000 -> 10. */
export function tenThousandthsToPercent(raw: unknown): ParseResult<number> {
  const amount = finite(raw);
  if (amount === undefined) return { ok: false, reason: `not a finite ten-thousandth value: ${String(raw)}` };
  if (amount < 0) return { ok: false, reason: `negative ten-thousandth value: ${amount}` };
  return { ok: true, value: amount / 100 };
}

/** Canonical stat key for a game display name; undefined for names this kernel does not model. */
export function canonicalStat(name: string): string | undefined {
  const text = String(name).trim();
  if (/^全属性(伤害)?(加成)?$/.test(text)) return 'allDmg';
  // Strip the suffix first so that "暴击伤害加成" is still crit damage; only then treat a trailing
  // "伤害" as the damage-type/element suffix ("冷凝伤害", "共鸣技能伤害").
  const stripped = text.replace(/加成$/, '');
  if (stripped === '暴击伤害') return 'critDmg';
  const bare = stripped.replace(/伤害$/, '').replace(/属性/g, '');
  if ((ELEMENTS as readonly string[]).includes(bare)) return `elementDmg:${bare}`;
  if (DAMAGE_TYPE_KEYS[bare]) return DAMAGE_TYPE_KEYS[bare];
  return PERCENT_KEYS[bare] ?? ABSOLUTE_KEYS[bare];
}

/** Same as canonicalStat but also accepts a bare element name ("冷凝") and damage-type labels. */
export function canonicalStatLoose(name: string): string | undefined {
  const text = String(name).trim();
  if ((ELEMENTS as readonly string[]).includes(text)) return `elementDmg:${text}`;
  const direct = canonicalStat(text);
  if (direct !== undefined) return direct;
  const label = (Object.keys(DAMAGE_TYPE_LABEL) as DamageType[]).find(type => DAMAGE_TYPE_LABEL[type] === text);
  return label === undefined ? undefined : DAMAGE_TYPE_STAT[label];
}

/**
 * Bucket key for one contribution: absolute stats split into `hpFlat`/`hpPct` style keys so the
 * flat part is added after the percentage part instead of being scaled by it.
 * Returns undefined when the name is not modelled or the unit cannot belong to that stat.
 */
export function contributionKey(name: string, percent: boolean): string | undefined {
  const stat = canonicalStat(name);
  if (stat === undefined) return undefined;
  if (ABSOLUTE_STATS.has(stat)) return `${stat}${percent ? 'Pct' : 'Flat'}`;
  if (stat === 'breakBonus') return percent ? undefined : 'breakBonus';
  return percent ? stat : undefined;
}

/** A clause that only states a flat stat increase, e.g. "攻击提升12%". */
const STATIC_CLAUSE = new RegExp(
  `^(${[
    '全属性伤害加成',
    '攻击',
    '生命',
    '防御',
    '共鸣效率',
    '暴击伤害',
    '暴击率',
    '暴击',
    '治疗效果',
    '普攻伤害加成',
    '重击伤害加成',
    '共鸣技能伤害加成',
    '共鸣解放伤害加成',
  ].join('|')})提升(\\d+(?:\\.\\d+)?%)$`,
);

/** Nanoka numbers passive slots first, then resonance ranks. Missing ranks have no inferred value. */
export function weaponStatSlot(name: string, param: unknown, slot: number, rank: number | undefined) {
  const column = Array.isArray(param) ? param[slot] : undefined;
  const amount = Array.isArray(column) && rank !== undefined ? parseTextPercent(column[rank - 1]) : undefined;
  const keys: string[] = [];
  for (const part of name.split('和')) {
    const key = contributionKey(part, true);
    if (key === undefined) return { keys: [], amount };
    keys.push(key);
  }
  return { keys, amount };
}

/** A clause that only states a flat stat increase, e.g. "攻击提升{0}" with a numbered slot. */
export const SLOT_CLAUSE = /^(.+?)提升\{(\d)\}$/;

/** A clause that states a percentage directly, e.g. "攻击提升12%". */
export const PERCENT_CLAUSE = /^(.+?)提升(\d+(?:\.\d+)?)$/;

/** Wording that only appears when a clause is conditional, timed, stacked or triggered. */
export const CONDITION_MARKERS = [
  '施放',
  '造成',
  '获得',
  '命中',
  '附加',
  '处于',
  '每',
  '后',
  '时',
  '若',
  '可叠',
  '持续',
  '切换',
  '触发',
  '使用',
  '提供',
  '期间',
  '目标',
  '战斗',
];

/** Static sonata tier clauses: "冷凝伤害提升10%" or "共鸣效率提升{0}". */
const STATIC_SONATA_TIER = /^(.+?)提升(\{0\}|\d+(?:\.\d+)?%)$/;

/**
 * Classify one sonata tier. Only a plain single-stat clause counts as static; everything that
 * triggers, stacks, times out or applies to a damage type stays conditional.
 */
export function staticSonataTier(desc: unknown, param?: unknown): { key: string; amount: number } | undefined {
  const text = String(desc ?? '').trim();
  const match = STATIC_SONATA_TIER.exec(text);
  if (!match) return undefined;
  let amount = match[2] as string;
  if (amount === '{0}') amount = String(Array.isArray(param) ? (param[0] ?? '') : '');
  if (!amount.endsWith('%')) return undefined;
  const key = contributionKey(match[1] as string, true);
  if (key === undefined) return undefined;
  return { key, amount: Number(amount.slice(0, -1)) };
}

/** Fill `{0}..{9}` from a Nanoka parameter list so a description can be read clause by clause. */
export function fillPlaceholders(text: unknown, param: unknown): string {
  if (typeof text !== 'string') return '';
  return text.replace(/\{(\d+)\}/g, (match, index) => {
    const value = Array.isArray(param) ? param[Number(index)] : undefined;
    return value === undefined ? match : String(value);
  });
}

/**
 * The leading, condition-free clauses of a game description, read as always-on stat bonuses.
 *
 * This is a text reading, not structured data: every value it returns is reported as assumed. A
 * conditional clause ends the scan, so nothing triggered, timed or stacked is included.
 */
export function staticClausesFromText(text: unknown): { key: string; amount: number }[] {
  const out: { key: string; amount: number }[] = [];
  for (const raw of plainText(text).split(/[。；]/)) {
    const clause = raw.replace(/[，,]$/, '');
    if (clause === '') continue;
    if (CONDITION_MARKERS.some(marker => clause.includes(marker))) break;
    const match = STATIC_CLAUSE.exec(clause);
    if (!match) break;
    const key = contributionKey(match[1] as string, true);
    const amount = parseTextPercent(match[2]);
    if (key === undefined || amount === undefined) break;
    out.push({ key, amount });
  }
  return out;
}
