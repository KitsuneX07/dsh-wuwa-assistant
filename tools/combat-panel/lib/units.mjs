// Stat vocabulary and unit parsing for the panel reconstruction experiment.
//
// Three unit systems appear in the inputs and must never be mixed:
//   1. KuroBBS display strings: "587" is an absolute value, "24.3%" is a percentage.
//   2. Nanoka weapon element stats: `is_ratio` (0.081 = 8.1%) and `is_percent` (4860 = 48.6%).
//   3. Nanoka text parameters: already-formatted strings such as "12%".
// `parseDisplay` covers (1); `parseNanokaElement` covers (2); `parseTextPercent` covers (3).

export const ELEMENTS = ['冷凝', '热熔', '导电', '气动', '衍射', '湮灭'];

/** Damage-type bonus rows; the panel shows one row per damage type that has a source. */
const DAMAGE_TYPE_KEYS = {
  普攻: 'basicDmg',
  重击: 'heavyDmg',
  共鸣技能: 'skillDmg',
  共鸣解放: 'liberationDmg',
  变奏技能: 'introDmg',
  延奏技能: 'outroDmg',
};

/** Plain percentage rows. */
const PERCENT_KEYS = {
  暴击: 'critRate',
  暴击率: 'critRate',
  暴击伤害: 'critDmg',
  共鸣效率: 'energyRegen',
  治疗效果: 'healingBonus',
  偏谐值累积效率: 'offTuneRate',
};

/** Flat rows that use the display unit of the stat itself (absolute points, not percent). */
const ABSOLUTE_KEYS = {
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
export const PANEL_STATS = {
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
export const STAT_UNITS = {
  hp: 'absolute',
  atk: 'absolute',
  def: 'absolute',
  breakBonus: 'points',
};

export function statUnit(stat) {
  return STAT_UNITS[stat] ?? 'percent';
}

export function isElementStat(stat) {
  return typeof stat === 'string' && stat.startsWith('elementDmg:');
}

export function elementRowStat(name) {
  const match = /^(冷凝|热熔|导电|气动|衍射|湮灭)伤害加成$/.exec(name);
  return match ? `elementDmg:${match[1]}` : null;
}

/**
 * Strip markup and whitespace but keep `{n}` placeholders numbered, so an effect clause can still be
 * tied to the parameter slot it belongs to. `plainText` collapses the numbers afterwards; reading a
 * slot index from already-collapsed text would silently always pick slot 0.
 */
export function stripMarkup(text) {
  if (typeof text !== 'string') return '';
  return text
    .replace(/<[^>]+>/g, '')
    .replace(/\r?\n/g, '')
    .replace(/\s+/g, '');
}

/** Strip tags and normalize placeholders, for comparing a filled description to a panel. */
export function plainText(text) {
  return stripMarkup(text).replace(/\{[^}]*\}/g, '{0}');
}

/** "24.3%" -> { amount: 24.3, percent: true }; "587" -> { amount: 587, percent: false }. */
export function parseDisplay(value) {
  if (typeof value !== 'string') throw new TypeError(`display value must be a string: ${typeof value}`);
  const text = value.trim();
  if (text === '') throw new TypeError('display value is empty');
  if (text.endsWith('%')) return { amount: Number(text.slice(0, -1)), percent: true };
  return { amount: Number(text), percent: false };
}

/**
 * Nanoka weapon stats carry one of three unit conventions on each element.
 * `is_ratio` values are fractions, `is_percent` values are ten-thousandths, the rest are plain.
 */
export function parseNanokaElement(element) {
  const value = Number(element.value);
  if (element.is_ratio) return { amount: value * 100, percent: true };
  if (element.is_percent) return { amount: value / 100, percent: true };
  return { amount: value, percent: false };
}

/** "12%" -> 12; a value without a percent sign is not a percentage source. */
export function parseTextPercent(text) {
  if (typeof text !== 'string') return undefined;
  const trimmed = text.trim();
  if (!trimmed.endsWith('%')) return undefined;
  const amount = Number(trimmed.slice(0, -1));
  return Number.isFinite(amount) ? amount : undefined;
}

/**
 * Canonical stat key for a game display name.
 *
 * Handles the several spellings that appear across panel rows, echo stats, weapon stats, sonata
 * tiers and skill-tree nodes ("冷凝伤害加成", "冷凝伤害", "湮灭属性伤害", "治疗效果加成", …).
 * Returns undefined for names this experiment does not model.
 */
export function canonicalStat(name) {
  const text = String(name).trim();
  if (/^全属性(伤害)?(加成)?$/.test(text)) return 'allDmg';
  // Strip the suffix first so that "暴击伤害加成" is still crit damage; only then treat a trailing
  // "伤害" as the damage-type/element suffix ("冷凝伤害", "共鸣技能伤害").
  const stripped = text.replace(/加成$/, '');
  if (stripped === '暴击伤害') return 'critDmg';
  const bare = stripped.replace(/伤害$/, '').replace(/属性/g, '');
  if (ELEMENTS.includes(bare)) return `elementDmg:${bare}`;
  if (DAMAGE_TYPE_KEYS[bare]) return DAMAGE_TYPE_KEYS[bare];
  return PERCENT_KEYS[bare] ?? ABSOLUTE_KEYS[bare];
}

/**
 * Bucket key for one contribution: absolute stats split into `hpFlat`/`hpPct` style keys so the
 * flat part is added after the percentage part instead of being scaled by it.
 */
export function contributionKey(name, percent) {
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

/** Fill `{0}..{9}` from a Nanoka parameter list so a description can be read clause by clause. */
export function fillPlaceholders(text, param) {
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
export function staticClausesFromText(text) {
  const out = [];
  for (const raw of plainText(text).split(/[。；]/)) {
    const clause = raw.replace(/[，,]$/, '');
    if (clause === '') continue;
    if (CONDITION_MARKERS.some(marker => clause.includes(marker))) break;
    const match = STATIC_CLAUSE.exec(clause);
    if (!match) break;
    const key = contributionKey(match[1], true);
    const amount = parseTextPercent(match[2]);
    if (key === undefined || amount === undefined) break;
    out.push({ key, amount });
  }
  return out;
}
