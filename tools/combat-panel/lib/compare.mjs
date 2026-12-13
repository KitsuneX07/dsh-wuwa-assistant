// Compare a reconstructed panel against the KuroBBS sheet.
//
// Residuals stay in their own unit: percentage points for percentage rows, absolute points for
// life/attack/defence, points for the break bonus. Absolute and percentage errors are never mixed.
//
// The accepted interval for a row is derived from what is actually known about every input:
//   * the panel itself is displayed truncated (integers for absolute rows, one decimal for
//     percentages), so a correct reconstruction may sit up to one display step above the panel and
//     never below it;
//   * an input read from a display string (echo stats, and the weapon main stats on the export
//     basis) carries half a display step of error; raw Nanoka numbers carry none.
// Two display models are kept so the truncation reading can be compared with ordinary rounding
// instead of being assumed. Neither model widens the interval to make a row fit.

import { PANEL_STATS, elementRowStat, statUnit } from './units.mjs';

/** Display step of the panel: integers for absolute rows, one decimal for percentages. */
const PANEL_ABSOLUTE_STEP = 1;
const PANEL_PERCENT_STEP = 0.1;
const PANEL_POINTS_STEP = 1;
const NEGLIGIBLE = 1e-9;
const QUANTUM = 1e-9;

export const DISPLAY_MODELS = {
  /** The panel truncates the displayed value (measured on this sample). */
  truncate: { lowerOffset: 0, upperOffset: 1 },
  /** The panel rounds the displayed value to its last digit (the alternative reading). */
  round: { lowerOffset: -0.5, upperOffset: 0.5 },
};

function statSources(primary, stat) {
  const unit = statUnit(stat);
  if (unit !== 'absolute') {
    // An element row carries the element sources plus the whole all-damage total, and a damage-type
    // row is its own bucket; both must be inspected together or an assumption can hide behind them.
    const extra = stat.startsWith('elementDmg:') ? ['allDmg'] : [];
    return primary.sources.filter((source) => source.stat === stat || extra.includes(source.stat));
  }
  return primary.sources.filter((source) => source.stat === `${stat}Pct` || source.stat === `${stat}Flat`);
}

/** Summed error contributed by every input that was itself read from a display string. */
export function inputError(primary, stat) {
  const unit = statUnit(stat);
  const sources = statSources(primary, stat);
  if (unit === 'absolute') {
    const base = primary.values[`${stat}Base`];
    const white = Math.abs(base?.white ?? 0);
    const percent = Math.abs(base?.percent ?? 0);
    // The white value itself can be display-rounded (the export's integer weapon attack).
    const whiteSource = stat === 'atk' ? primary.sources.find((source) => source.stat === 'weaponAttack') : undefined;
    const whiteError = (whiteSource?.resolution ?? 0) * (1 + percent / 100);
    return (
      whiteError +
      sources.reduce(
        (sum, source) =>
          sum + (source.stat.endsWith('Pct') ? (white * (source.resolution ?? 0)) / 100 : source.resolution ?? 0),
        0,
      )
    );
  }
  return sources.reduce((sum, source) => sum + (source.resolution ?? 0), 0);
}

/**
 * Accepted residual interval for one row.
 * @param model one of DISPLAY_MODELS
 */
export function rowInterval(primary, stat, model = 'truncate') {
  const unit = statUnit(stat);
  const step = unit === 'absolute' ? PANEL_ABSOLUTE_STEP : unit === 'points' ? PANEL_POINTS_STEP : PANEL_PERCENT_STEP;
  const shifts = DISPLAY_MODELS[model] ?? DISPLAY_MODELS.truncate;
  const error = Number(inputError(primary, stat).toFixed(6));
  // Absolute rows are already floored by the rounding rule, so the panel step enters as a symmetric
  // one-step allowance; percentage rows are compared as they are, so the step enters asymmetrically.
  if (unit === 'absolute') {
    return { unit, lower: -(step + error), upper: step + error, model };
  }
  return {
    unit,
    lower: Number((shifts.lowerOffset * step - error).toFixed(6)),
    upper: Number((shifts.upperOffset * step + error).toFixed(6)),
    model,
  };
}

function classify(residual, interval) {
  if (Math.abs(residual) <= NEGLIGIBLE) return 'exact';
  if (residual >= interval.lower - QUANTUM && residual <= interval.upper + QUANTUM) return 'within';
  return 'beyond';
}

/**
 * Rows for one character.
 * @param input.character the resonator descriptor (element decides which rows exist)
 * @param input.panel     KuroBBS `attributes`
 * @param input.primary   reconstruction used for the numeric comparison
 * @param input.bracket   `{ none, all }` reconstructions, used to name the node activation cause
 * @param input.displayModel `truncate` (default) or `round`
 */
export function compareCharacter({ character, panel, primary, bracket, displayModel = 'truncate' }) {
  const rows = [];
  const gapOrigin = (gap) => `${gap.origin}${gap.reason ? `(${gap.reason})` : ''}`;
  // Every element row is compared, not only the resonator's own: an all-damage bonus shows up on
  // all six, and summing them would multiply the value.
  for (const entry of panel) {
    const stat = PANEL_STATS[entry.name] ?? elementRowStat(entry.name);
    if (stat === undefined) {
      rows.push({ name: entry.name, stat: undefined, numeric: 'unmodeled', flags: ['unmodeled'] });
      continue;
    }
    const element = stat.startsWith('elementDmg:') ? stat.slice('elementDmg:'.length) : undefined;
    const predicted = element === undefined ? primary.values[stat] : primary.values.elementStats?.[element];
    const value = Number(String(entry.value).replace('%', ''));
    if (!Number.isFinite(predicted) || !Number.isFinite(value)) {
      rows.push({ name: entry.name, stat, unit: statUnit(stat), numeric: 'unmodeled', flags: ['unmodeled'] });
      continue;
    }
    const residual = predicted - value;
    // A flag looks at every bucket the row is assembled from: absolute rows come from `<stat>Pct` and
    // `<stat>Flat`, element rows also inherit the all-damage total.
    const assumedOrigins = [
      ...new Set(
        statSources(primary, stat)
          .filter((source) => source.confidence === 'assumed')
          .map((source) => source.origin)
          .concat(
            primary.gaps
              .filter((gap) => gap.certainty === 'assumption' && (gap.stat === undefined || gap.stat === stat))
              .map(gapOrigin),
          ),
      ),
    ].sort();
    const unknownGaps = [
      ...new Set(
        primary.gaps
          .filter((gap) => gap.certainty !== 'assumption' && (gap.stat === undefined || gap.stat === stat))
          .map(gapOrigin),
      ),
    ].sort();
    const flags = [];
    if (assumedOrigins.length > 0) flags.push('assumed-source');
    if (unknownGaps.length > 0) flags.push('unknown-source');
    const interval = rowInterval(primary, stat, displayModel);
    const row = {
      name: entry.name,
      stat,
      unit: interval.unit,
      predicted,
      panel: value,
      residual,
      tolerance: Math.max(Math.abs(interval.lower), Math.abs(interval.upper)),
      interval,
      numeric: undefined,
      flags,
      assumedOrigins,
      unknownGaps,
      cause: undefined,
    };
    row.numeric = classify(residual, interval);
    // The same row under the alternative display reading, so the report can say which rows depend on
    // truncation instead of leaving that choice implicit.
    row.alternates = { round: classify(residual, rowInterval(primary, stat, 'round')) };
    if (row.numeric === 'beyond') row.cause = attributeCause(row, bracket) ?? assumedCause(row, primary);
    rows.push(row);
  }
  return rows;
}

function attributeCause(row, bracket) {
  if (!bracket) return undefined;
  const none = elementValue(bracket.none, row.stat);
  const all = elementValue(bracket.all, row.stat);
  const delta = all - none;
  if (Math.abs(delta) <= NEGLIGIBLE) return undefined;
  // Compare the residual with the node contribution: the primary run either added it or did not.
  const added = bracket.primaryIncludesNodes === true;
  const withinTolerance = (value) => value >= row.interval.lower - QUANTUM && value <= row.interval.upper + QUANTUM;
  if (added && withinTolerance(row.residual - delta)) {
    return {
      code: 'attribute-nodes-inactive',
      amount: delta,
      detail: `残差 ${format(row.residual, row.unit)} 等于属性节点合计 ${format(delta, row.unit)}：若这些节点未激活即可解释`,
    };
  }
  if (!added && withinTolerance(row.residual + delta)) {
    return {
      code: 'attribute-nodes-active',
      amount: delta,
      detail: `残差 ${format(row.residual, row.unit)} 与属性节点合计 ${format(delta, row.unit)} 相反：若这些节点已激活即可解释`,
    };
  }
  return undefined;
}

function assumedCause(row, primary) {
  const assumed = statSources(primary, row.stat).filter((source) => source.confidence === 'assumed');
  const total = assumed.reduce((sum, source) => sum + source.amount, 0);
  if (assumed.length > 0 && Math.abs(row.residual + total) <= row.tolerance) {
    return {
      code: 'assumed-clause-not-in-panel',
      amount: total,
      detail: `残差与假设来源合计 ${format(total, row.unit)} 相反：可能是条件分句被误读为常驻，也可能另有来源`,
    };
  }
  return undefined;
}

function elementValue(reconstruction, stat) {
  if (stat === undefined) return 0;
  if (stat.startsWith('elementDmg:')) {
    return reconstruction.values.elementStats?.[stat.slice('elementDmg:'.length)] ?? 0;
  }
  return reconstruction.values[stat] ?? 0;
}

export function format(residual, unit) {
  // Floating-point dust must not print as a signed residual of zero.
  const value = Math.abs(residual) <= 1e-9 ? 0 : residual;
  const sign = value > 0 ? '+' : '';
  const digits = unit === 'percent' ? 'pp' : '';
  return `${sign}${value.toFixed(2)}${digits}`;
}

/** "÷" interval for the report; the numbers are the accepted residual range, not a tolerance to tune. */
export function formatInterval(interval) {
  return `[${interval.lower.toFixed(2)}, ${interval.upper.toFixed(2)}]`;
}

/** Aggregate counts and residual magnitudes, split by unit so nothing is added across units. */
export function summarizeRows(rows) {
  const summary = {
    rows: rows.length,
    exact: 0,
    within: 0,
    beyond: 0,
    unmodeled: 0,
    assumed: 0,
    unknownSource: 0,
    /** Rows whose every contribution is stated data: no assumption, no unknown source. */
    strict: { rows: 0, exact: 0, within: 0, beyond: 0 },
    byUnit: {},
    byStat: {},
  };
  for (const row of rows) {
    if (row.numeric === 'unmodeled') {
      summary.unmodeled += 1;
      continue;
    }
    summary[row.numeric] += 1;
    const assumedFlag = row.flags.includes('assumed-source');
    const unknownFlag = row.flags.includes('unknown-source');
    if (assumedFlag) summary.assumed += 1;
    if (unknownFlag) summary.unknownSource += 1;
    if (!assumedFlag && !unknownFlag) {
      summary.strict.rows += 1;
      summary.strict[row.numeric] += 1;
    }
    const unit = (summary.byUnit[row.unit] ??= {
      rows: 0,
      exact: 0,
      within: 0,
      beyond: 0,
      residuals: [],
    });
    unit.rows += 1;
    unit[row.numeric] += 1;
    unit.residuals.push(Math.abs(row.residual));
    const stat = (summary.byStat[row.name] ??= {
      rows: 0,
      exact: 0,
      within: 0,
      beyond: 0,
      maxAbs: 0,
      unit: row.unit,
    });
    stat.rows += 1;
    stat[row.numeric] += 1;
    stat.maxAbs = Math.max(stat.maxAbs, Math.abs(row.residual));
  }
  for (const unit of Object.values(summary.byUnit)) {
    unit.residuals.sort((left, right) => left - right);
    unit.median = unit.residuals[Math.floor(unit.residuals.length / 2)] ?? 0;
    unit.max = unit.residuals.at(-1) ?? 0;
    delete unit.residuals;
  }
  return summary;
}

/** Absolute-residual buckets per unit; percent and absolute edges differ, so nothing is mixed. */
export const BUCKET_EDGES = {
  percent: [1e-9, PANEL_PERCENT_STEP, 0.5, 1],
  absolute: [1e-9, 1, 5, 20],
  points: [1e-9, PANEL_POINTS_STEP, 5],
};

export function residualBuckets(rows) {
  const buckets = {};
  for (const row of rows) {
    if (row.numeric === 'unmodeled') continue;
    const edges = BUCKET_EDGES[row.unit];
    const counts = (buckets[row.unit] ??= edges.map(() => 0).concat(0));
    const magnitude = Math.abs(row.residual);
    const index = edges.findIndex((edge) => magnitude <= edge);
    counts[index === -1 ? edges.length : index] += 1;
  }
  return buckets;
}
