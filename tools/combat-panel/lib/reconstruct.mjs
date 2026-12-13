// Panel reconstruction: base stats + declared equipment + the skill-tree nodes the account actually
// unlocked, with every contribution kept as a named source so a residual can be attributed later.
//
// The reconstruction never reads a panel value. `character`/`nanoka`/`weaponDetail`/`echoes`/
// `sonataTiers` are the declared inputs; the panel is only passed to the comparison step.

import { contributionKey, parseDisplay, staticClausesFromText } from './units.mjs';

/** Static sonata tier clauses: "冷凝伤害提升10%" or "共鸣效率提升{0}". */
const STATIC_TIER = /^(.+?)提升(\{0\}|\d+(?:\.\d+)?%)$/;

/**
 * The ten skill-tree positions the KuroBBS export records in `skillBreakList`. Every developed
 * character in the sample carries exactly this set, so the codes are positions in the tree, not
 * values; an empty list means no node was unlocked.
 */
export const BREAK_POSITIONS = ['2-1', '2-2', '2-3', '2-4', '2-5', '3-1', '3-2', '3-3', '3-4', '3-5'];

/** Attribute nodes (`node_type = 4`) a resonator can have; the 固有技能 nodes sit beside them. */
const ATTRIBUTE_NODES_PER_CHARACTER = 8;
const INHERENT_NODES_PER_CHARACTER = BREAK_POSITIONS.length - ATTRIBUTE_NODES_PER_CHARACTER;

/**
 * Read the raw position codes without guessing which code is which node.
 *
 * `complete` and `none` are resolved states: the whole position set is present, or none is. For a
 * strict subset the codes say how many positions are unlocked but not which ones, and no sample in
 * the export shows a partial tree — so the attribute-node contribution stays unknown, bounded by how
 * many of the ten positions can be attribute nodes. The slot-to-node table is *not* guessed.
 */
export function resolveBreakList(list) {
  if (!Array.isArray(list)) {
    return {
      state: 'unrecorded',
      codes: [],
      attributeNodes: 'unknown',
      reason: 'no skillBreakList field in this snapshot (older export shape)',
    };
  }
  const codes = list.map((code) => String(code));
  const known = new Set(BREAK_POSITIONS);
  const unknownCodes = [...new Set(codes.filter((code) => !known.has(code)))].sort();
  if (unknownCodes.length > 0) {
    return {
      state: 'unknown-codes',
      codes,
      unknownCodes,
      attributeNodes: 'unknown',
      reason: `position codes outside the observed set: ${unknownCodes.join(', ')}`,
    };
  }
  const distinct = new Set(codes);
  if (distinct.size === 0) {
    return { state: 'none', codes, attributeNodes: 'none' };
  }
  if (distinct.size === known.size) {
    return { state: 'complete', codes, attributeNodes: 'all' };
  }
  const active = distinct.size;
  return {
    state: 'partial',
    codes,
    active,
    attributeNodes: 'unknown',
    bounds: {
      minAttributeNodes: Math.max(0, active - INHERENT_NODES_PER_CHARACTER),
      maxAttributeNodes: Math.min(active, ATTRIBUTE_NODES_PER_CHARACTER),
    },
    reason: `${active}/${BREAK_POSITIONS.length} positions unlocked; which of them carry attribute nodes is not recorded`,
  };
}

/**
 * Rounding rules tried for absolute stats. The panel is an integer, but which step truncates is not
 * documented, so the experiment measures each rule instead of assuming one.
 */
export const ROUNDING_RULES = ['float', 'floor-total', 'floor-per-source', 'round-per-source'];

function applyRounding(rule, white, percentSources, percent, flat) {
  const per = (sources, fn) =>
    sources.reduce((sum, source) => sum + fn((white * source.amount) / 100), 0);
  switch (rule) {
    case 'floor-total':
      return Math.floor(white * (1 + percent / 100) + flat);
    case 'floor-per-source':
      return Math.floor(white + per(percentSources, Math.floor) + flat);
    case 'round-per-source':
      return Math.floor(white + per(percentSources, Math.round) + flat);
    default:
      return white * (1 + percent / 100) + flat;
  }
}

/**
 * Classify one sonata tier. Only a plain single-stat clause counts as static; everything that
 * triggers, stacks, times out or applies to a damage type stays conditional.
 */
export function sonataTierBonus(desc, param) {
  const text = String(desc ?? '').trim();
  const match = STATIC_TIER.exec(text);
  if (!match) return undefined;
  let amount = match[2];
  if (amount === '{0}') amount = String(param?.[0] ?? '');
  if (!amount.endsWith('%')) return undefined;
  const key = contributionKey(match[1], true);
  if (key === undefined) return undefined;
  return { key, amount: Number(amount.slice(0, -1)) };
}

/** Display half-step of a stat read from a KuroBBS display string: 0.1 point, or 1 whole point. */
const DISPLAY_PERCENT_HALF_STEP = 0.05;
const DISPLAY_ABSOLUTE_HALF_STEP = 0.5;

/**
 * @param input.character  { id, level, breach, element, skillBreakList }
 * @param input.nanoka     { base, attributeNodes, weakness }
 * @param input.weapon     KuroBBS weapon data (localized display main stats and passive text)
 * @param input.weaponDetail resolved Nanoka weapon detail (white attack, secondary, passive reading)
 * @param input.echoes     KuroBBS echo list (main + sub stats, sonata id and piece count)
 * @param input.sonataTiers { [setId]: { [pieces]: { desc, param } } }
 * @param input.options    {
 *   nodeActivation: 'auto'|'none'|'all',   // auto reads skillBreakList
 *   weaponStats:    'auto'|'nanoka'|'export',
 *   weaponPassive:  'auto'|'nanoka'|'text'|'none',
 *   echoFilter:     'all'|'valid-only',
 *   rounding:       one of ROUNDING_RULES,
 * }
 */
export function reconstructPanel(input) {
  const { character, nanoka, echoes = [], sonataTiers = {}, options = {} } = input;
  const nodeActivation = options.nodeActivation ?? 'auto';
  const sources = [];
  const gaps = [];
  const notes = [];

  const add = (stat, amount, origin, confidence = 'stated', resolution = 0) => {
    if (stat === undefined || !Number.isFinite(amount)) return;
    sources.push({ stat, amount, origin, confidence, resolution });
  };

  // Base rows. Crit rate, crit damage and energy regen are 5/150/100 before any source.
  add('critRate', 5, 'base', 'stated');
  add('critDmg', 150, 'base', 'stated');
  add('energyRegen', 100, 'base', 'stated');

  if (!nanoka?.base) {
    // A missing character sheet makes every base-derived absolute stat unknown: record one gap per
    // affected stat so the flag travels only to the rows that actually depend on it.
    for (const stat of ['hp', 'atk', 'def']) {
      gaps.push({
        stat,
        origin: 'nanoka:stats',
        certainty: 'unknown',
        reason: `no stats[${character.breach}][${character.level}]`,
      });
    }
  }
  const weakness = nanoka?.weakness ?? {};
  if (weakness.breakRatio !== undefined) {
    add('offTuneRate', weakness.breakRatio / 100, 'nanoka:stats_weakness', 'stated');
  } else {
    gaps.push({ stat: 'offTuneRate', origin: 'nanoka:stats_weakness', certainty: 'unknown', reason: 'no break_weakness_ratio' });
  }
  if (weakness.mastery !== undefined) {
    add('breakBonus', weakness.mastery, 'nanoka:stats_weakness', 'stated');
  } else {
    gaps.push({ stat: 'breakBonus', origin: 'nanoka:stats_weakness', certainty: 'unknown', reason: 'no weakness_mastery' });
  }

  // Breakthrough attribute nodes. Which positions the account unlocked is stated data in
  // `skillBreakList`; an explicit override turns the contributions back into an assumption.
  const nodes = nanoka?.attributeNodes ?? [];
  const breakList = nodeActivation === 'auto' ? resolveBreakList(character.skillBreakList) : undefined;
  const resolvedNodes = nodeActivation === 'all' ? 'all' : nodeActivation === 'none' ? 'none' : breakList.attributeNodes;
  const nodeConfidence = nodeActivation === 'auto' ? 'stated' : 'assumed';
  const activeNodes = resolvedNodes === 'all' ? nodes : [];
  for (const node of activeNodes) {
    const amount = Number(String(node.param).replace('%', ''));
    add(contributionKey(node.name.replace('提升', ''), true), amount, `node:${node.id}`, nodeConfidence);
  }
  if (resolvedNodes === 'unknown') {
    const reason =
      breakList?.reason ??
      (nodeActivation === 'auto' ? 'skillBreakList not recorded' : 'attribute-node activation forced to unknown');
    gaps.push({
      stat: undefined,
      origin: 'skill:break-list',
      certainty: 'unknown',
      reason: `${reason}${breakList?.bounds ? `（属性节点数 ${breakList.bounds.minAttributeNodes}–${breakList.bounds.maxAttributeNodes}）` : ''}`,
    });
  }

  // Weapon: the white attack is part of the attack base, the rest are bonuses.
  const weapon = input.weapon ?? {};
  const weaponDetail = input.weaponDetail;
  const statsSource =
    (options.weaponStats ?? 'auto') === 'auto' ? (weaponDetail ? 'nanoka' : 'export') : (options.weaponStats ?? 'auto');
  let weaponAttack;
  if (statsSource === 'nanoka' && weaponDetail?.attack !== undefined) {
    weaponAttack = weaponDetail.attack;
    add('weaponAttack', weaponAttack, 'nanoka:weapon-stats', 'stated');
    for (const part of weaponDetail.secondary ?? []) {
      add(contributionKey(part.name, part.percent), part.amount, 'nanoka:weapon-stats', 'stated');
    }
  } else {
    const mainStats = weapon.mainStats ?? [];
    if (mainStats.length === 0) gaps.push({ stat: 'atk', origin: 'weapon:mainStats', certainty: 'unknown', reason: 'no weapon main stats' });
    for (const stat of mainStats) {
      const { amount, percent } = parseDisplay(stat.value);
      const key = contributionKey(stat.name, percent);
      const resolution = percent ? DISPLAY_PERCENT_HALF_STEP : DISPLAY_ABSOLUTE_HALF_STEP;
      if (key === 'atkFlat' && weaponAttack === undefined) {
        weaponAttack = amount;
        add('weaponAttack', amount, 'kurobbs:weapon-main', 'stated', resolution);
        continue;
      }
      add(key, amount, 'kurobbs:weapon-main', 'stated', resolution);
    }
  }
  if (weaponAttack === undefined) {
    weaponAttack = 0;
    gaps.push({ stat: 'atk', origin: 'weapon:attack', certainty: 'unknown', reason: 'white attack unknown' });
  }

  // Weapon passive: structured parameters first, localized text only as an explicit fallback.
  const passiveMode = (options.weaponPassive ?? 'auto') === 'auto' ? (weaponDetail ? 'nanoka' : 'text') : options.weaponPassive;
  const passive = weaponDetail?.passive;
  if (passiveMode === 'nanoka' && passive) {
    if (passive.status === 'applied') {
      for (const clause of passive.clauses) add(clause.key, clause.amount, `nanoka:${clause.origin}`, 'stated');
    } else {
      // A passive with no always-on clause contributes nothing to a static panel. That reading is
      // assumption A1, and it is attached only to the rows the wording could have touched, so a
      // concerto-energy refund does not taint the crit rows it cannot reach.
      const affected = passive.affectedStats ?? [];
      const conditional = passive.status === 'conditional-only';
      const certainty = conditional ? 'assumption' : 'unknown';
      const origin = conditional ? 'weapon:passive:conditional-only' : 'weapon:passive';
      const reason = conditional
        ? 'all clauses are triggered, timed or stacked; the static panel is read as excluding them (A1)'
        : `${passive.status}: ${passive.reason}`;
      if (affected.length === 0) {
        // The wording names no panel stat at all (a concerto-energy refund, say): no row depends on it.
        notes.push({ kind: 'weapon-passive-unaffected', status: passive.status });
      }
      for (const stat of affected) {
        gaps.push({ stat: stat === '*' ? undefined : stat, origin, certainty, reason });
      }
    }
  } else if (passiveMode === 'nanoka') {
    gaps.push({ stat: undefined, origin: 'weapon:passive', certainty: 'unknown', reason: 'no Nanoka weapon snapshot for this id' });
  } else if (passiveMode === 'text') {
    const clauses = staticClausesFromText(weapon.effectDescription);
    if (clauses.length === 0) {
      gaps.push({
        stat: undefined,
        origin: 'weapon:passive',
        certainty: 'unknown',
        reason: 'no condition-free clause in the localized text',
      });
    }
    for (const clause of clauses) add(clause.key, clause.amount, 'kurobbs:weapon-passive-text', 'assumed');
  } else if (passiveMode === 'none') {
    gaps.push({ stat: undefined, origin: 'weapon:passive', certainty: 'assumption', reason: 'passive deliberately not applied' });
  }

  // Echoes: every main and sub stat counts; the `valid` flag is not a filter (measured, not assumed).
  // Their values come from display strings, so each carries a 0.1/1 display half-step.
  const echoFilter = options.echoFilter ?? 'all';
  for (const echo of echoes) {
    for (const stat of [...(echo.mainStats ?? []), ...(echo.subStats ?? [])]) {
      if (echoFilter === 'valid-only' && stat.valid === false) continue;
      const { amount, percent } = parseDisplay(stat.value);
      add(
        contributionKey(stat.name, percent),
        amount,
        `echo:${echo.slot ?? '?'}`,
        'stated',
        percent ? DISPLAY_PERCENT_HALF_STEP : DISPLAY_ABSOLUTE_HALF_STEP,
      );
    }
  }

  // Sonata tiers reached by the equipped pieces in each set.
  const pieces = new Map();
  for (const echo of echoes) {
    const id = echo.sonata?.id;
    if (id === undefined) continue;
    pieces.set(Number(id), (pieces.get(Number(id)) ?? 0) + 1);
  }
  const tiers = [];
  for (const [setId, count] of [...pieces].sort((left, right) => left[0] - right[0])) {
    const set = sonataTiers[setId];
    if (!set) {
      gaps.push({ stat: undefined, origin: `sonata:${setId}`, certainty: 'unknown', reason: 'set not in the Nanoka sonata table' });
      continue;
    }
    for (const [threshold, tier] of Object.entries(set).sort((left, right) => Number(left[0]) - Number(right[0]))) {
      if (Number(threshold) > count) continue;
      const bonus = sonataTierBonus(tier.desc, tier.param);
      tiers.push({
        setId,
        pieces: Number(threshold),
        desc: String(tier.desc),
        decision: bonus ? 'static' : 'conditional',
      });
      if (bonus) add(bonus.key, bonus.amount, `sonata:${setId}:${threshold}`, 'stated');
    }
  }

  // Aggregate. Percentage sources scale the base; flat sources are added afterwards. The panel is an
  // integer, and flooring the final value fits the sample best (see ROUNDING_RULES); every other
  // rule stays available so the choice can be re-measured instead of assumed.
  const totals = new Map();
  for (const source of sources) totals.set(source.stat, (totals.get(source.stat) ?? 0) + source.amount);
  const rounding = options.rounding ?? 'floor-total';
  const base = nanoka?.base;
  const values = {};
  for (const [stat, field] of [
    ['hp', 'hp'],
    ['atk', 'atk'],
    ['def', 'def'],
  ]) {
    const percentSources = sources.filter((source) => source.stat === `${stat}Pct`);
    const percent = percentSources.reduce((sum, source) => sum + source.amount, 0);
    const flatSources = sources.filter((source) => source.stat === `${stat}Flat`);
    const flat = flatSources.reduce((sum, source) => sum + source.amount, 0);
    const white = (base?.[field] ?? 0) + (stat === 'atk' ? weaponAttack : 0);
    values[stat] = applyRounding(rounding, white, percentSources, percent, flat);
    values[`${stat}Base`] = { white, percent, flat, rounding };
  }
  for (const stat of [
    'critRate',
    'critDmg',
    'energyRegen',
    'offTuneRate',
    'breakBonus',
    'healingBonus',
    'basicDmg',
    'heavyDmg',
    'skillDmg',
    'liberationDmg',
    'introDmg',
    'outroDmg',
    'allDmg',
  ]) {
    values[stat] = totals.get(stat) ?? 0;
  }

  // Every element row is the same all-damage total plus that element's own sources, which is why
  // the panel can list six element rows with identical values.
  const elementStats = {};
  for (const element of ['冷凝', '热熔', '导电', '气动', '衍射', '湮灭']) {
    elementStats[element] = (totals.get(`elementDmg:${element}`) ?? 0) + values.allDmg;
  }
  values.elementStats = elementStats;
  values.elementDmg = elementStats[character.element] ?? values.allDmg;

  notes.push({ kind: 'weapon-stats', mode: statsSource });
  notes.push({ kind: 'weapon-passive', mode: passiveMode, status: passiveMode === 'nanoka' ? passive?.status : undefined });
  notes.push({
    kind: 'node-activation',
    mode: nodeActivation,
    breakList: breakList?.state,
    attributeNodes: resolvedNodes,
    applied: activeNodes.length,
    available: nodes.length,
  });

  return {
    values,
    sources,
    gaps,
    notes,
    sonataTiers: tiers,
    weaponStatsSource: statsSource,
    weaponPassive: { mode: passiveMode, status: passiveMode === 'nanoka' ? passive?.status : undefined },
    breakList,
    attributeNodes: { state: resolvedNodes, applied: activeNodes.length, available: nodes.length },
  };
}
