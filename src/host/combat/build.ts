// Character builds: personal panel, equipment rebuild, manual stats.
//
// Two rules keep the stages separate:
//   1. A panel build copies the final `roleAttributeList` rows and adds nothing. The panel is already
//      an aggregate of base, weapon, echo and unlocked attribute nodes, so adding equipment again
//      would double-count it.
//   2. An equipment build starts from Nanoka base stats plus the actual weapon/echoes/sonata tiers
//      and never reads the panel. That is the reconstruction measured in
//      dev-docs/combat/combat-data-and-formulas.md#静态面板复算.
//
// `stats.elementDmg:<element>` is the final element row (element sources + all-attribute sources),
// exactly as the panel displays it. `stats.allDmg` is informational and is never added again by the
// settlement, so the six identical element rows cannot be counted six times.

import type {
  BuildGap,
  CharacterBuild,
  CombatCharacter,
  CombatIssue,
  ContributionStat,
  EchoBuildInput,
  NodeActivation,
  RebuildInput,
  StatContribution,
  WeaponBuildInput,
  WeaponPassiveStatus,
} from '../../shared/combat/contracts.ts';
import { ELEMENTS, canonicalStat, readDisplayValue } from '../../shared/combat/units.ts';
import type { Element } from '../../shared/combat/units.ts';

export interface PanelRow {
  name: string;
  value: string;
  valid?: boolean;
}

export interface PanelBuildInput {
  id: number;
  level: number;
  element: Element;
  attributes: PanelRow[];
  name?: string;
}

export interface ManualBuildInput {
  stats: Record<string, number>;
  contributions?: StatContribution[];
  notes?: string[];
}

const PERCENT_PANEL_KEYS = new Set([
  'critRate',
  'critDmg',
  'energyRegen',
  'healingBonus',
  'offTuneRate',
  'allDmg',
  'basicDmg',
  'heavyDmg',
  'skillDmg',
  'liberationDmg',
  'introDmg',
  'outroDmg',
  'echoDmg',
]);

export function equipmentStatUnit(stat: string): StatContribution['unit'] | undefined {
  if (stat === 'breakBonus' || /^(hp|atk|def)Flat$/.test(stat)) return 'points';
  if (PERCENT_PANEL_KEYS.has(stat) || /^(hp|atk|def)Pct$/.test(stat)) return 'percent';
  if (ELEMENTS.some(element => stat === `elementDmg:${element}`)) return 'percent';
  return undefined;
}

function isPercentStat(stat: string): boolean {
  return PERCENT_PANEL_KEYS.has(stat) || stat.startsWith('elementDmg:');
}

function isElementStat(stat: string): stat is `elementDmg:${Element}` {
  return stat.startsWith('elementDmg:');
}

function unknownGap(stat: string | undefined, origin: string, reason: string): BuildGap {
  return { ...(stat === undefined ? {} : { stat }), origin, certainty: 'unknown', reason };
}

function assumptionGap(stat: string | undefined, origin: string, reason: string): BuildGap {
  return { ...(stat === undefined ? {} : { stat }), origin, certainty: 'assumption', reason };
}

/** Attribute-node positions KuroBBS records in `skillBreakList`; resolved states only. */
const BREAK_POSITIONS = ['2-1', '2-2', '2-3', '2-4', '2-5', '3-1', '3-2', '3-3', '3-4', '3-5'];
const ATTRIBUTE_NODES = 8;

export interface BreakResolution {
  state: NodeActivation;
  active: string[];
  bounds?: { min: number; max: number };
  reason?: string;
}

/**
 * Read `skillBreakList` without guessing the slot-to-node table. A full set means every attribute
 * node is active, an empty set means none, and anything else is unknown but bounded.
 */
export function resolveBreakList(list: unknown): BreakResolution {
  if (!Array.isArray(list)) {
    return {
      state: 'unrecorded',
      active: [],
      reason: 'no skillBreakList field in this snapshot (older export shape)',
    };
  }
  const codes = list.map(code => String(code));
  const known = new Set(BREAK_POSITIONS);
  const unknown = [...new Set(codes.filter(code => !known.has(code)))].sort();
  if (unknown.length > 0) {
    return {
      state: 'unknown-codes',
      active: [],
      reason: `position codes outside the observed set: ${unknown.join(', ')}`,
    };
  }
  const distinct = new Set(codes);
  if (distinct.size === 0) return { state: 'none', active: [] };
  if (distinct.size === known.size) return { state: 'complete', active: [...known] };
  const active = distinct.size;
  return {
    state: 'partial',
    active: [],
    bounds: {
      min: Math.max(0, active - (BREAK_POSITIONS.length - ATTRIBUTE_NODES)),
      max: Math.min(active, ATTRIBUTE_NODES),
    },
    reason: `${active}/${BREAK_POSITIONS.length} positions unlocked; which of them carry attribute nodes is not recorded`,
  };
}

/** Copy the personal panel rows verbatim; equipment and nodes are already inside them. */
export function buildFromPanel(input: PanelBuildInput): CharacterBuild {
  const stats: Record<string, number> = {};
  const contributions: StatContribution[] = [];
  const gaps: BuildGap[] = [];
  const notes: string[] = [];
  const seen = new Set<string>();

  for (const row of input.attributes) {
    const key = canonicalStat(row.name);
    if (key === undefined) {
      gaps.push(unknownGap(undefined, `panel:${row.name}`, `panel row "${row.name}" has no modelled stat`));
      continue;
    }
    const parsed = readDisplayValue(row.value);
    if (!parsed.ok) {
      gaps.push(unknownGap(key, `panel:${row.name}`, parsed.reason));
      continue;
    }
    const { amount, unit, resolution } = parsed.value;
    if (isElementStat(key) && key !== `elementDmg:${input.element}`) {
      // The panel lists six identical element rows when an all-attribute bonus exists. Only the
      // resonator's own element row belongs to its damage; summing the six would multiply it by six.
      notes.push(`ignored panel element row ${row.name}`);
      continue;
    }
    if (isPercentStat(key)) {
      if (unit !== 'percent') {
        gaps.push(unknownGap(key, `panel:${row.name}`, `percentage row carries a point value: "${row.value}"`));
        continue;
      }
      if (key !== `elementDmg:${input.element}` && seen.has(key)) {
        gaps.push(unknownGap(key, `panel:${row.name}`, `duplicate panel row for ${key}`));
        continue;
      }
      seen.add(key);
      stats[key] = amount;
      contributions.push({
        stat: key as ContributionStat,
        amount,
        unit,
        origin: `panel:${row.name}`,
        confidence: 'stated',
        resolution,
      });
      continue;
    }
    // hp / atk / def / breakBonus are point rows and are used as final values.
    if (unit !== 'points') {
      gaps.push(unknownGap(key, `panel:${row.name}`, `absolute row carries a percentage value: "${row.value}"`));
      continue;
    }
    stats[key] = amount;
    contributions.push({
      stat: key as ContributionStat,
      amount,
      unit,
      origin: `panel:${row.name}`,
      confidence: 'stated',
      resolution,
    });
  }

  for (const stat of ['hp', 'atk', 'def']) {
    if (stats[stat] === undefined) gaps.push(unknownGap(stat, 'panel', `panel has no ${stat} row`));
  }
  // A panel that only lists an all-attribute row still contributes it to the resonator's element.
  if (stats[`elementDmg:${input.element}`] === undefined && stats.allDmg !== undefined) {
    stats[`elementDmg:${input.element}`] = stats.allDmg;
    notes.push('element row derived from the all-attribute panel row');
  }
  if (stats.critRate === undefined) notes.push('panel has no crit-rate row; treated as 0 unless an effect supplies it');

  return {
    mode: 'panel',
    stats,
    contributions,
    gaps,
    limits: { precision: 'display', nodeActivation: 'not-applicable', notes },
  };
}

function contributionBase(stat: string): { base: string; kind: 'pct' | 'flat' } | undefined {
  if (stat.endsWith('Pct')) return { base: stat.slice(0, -3), kind: 'pct' };
  if (stat.endsWith('Flat')) return { base: stat.slice(0, -4), kind: 'flat' };
  return undefined;
}

/** Accumulate one declared contribution, rejecting a unit that cannot belong to its stat. */
function accumulate(
  contribution: StatContribution,
  pct: Map<string, number>,
  flat: Map<string, number>,
  percent: Map<string, number>,
  points: Map<string, number>,
  gaps: BuildGap[],
): void {
  if (!Number.isFinite(contribution.amount)) {
    gaps.push(unknownGap(contribution.stat, contribution.origin, `non-finite amount: ${contribution.amount}`));
    return;
  }
  const bucket = contributionBase(contribution.stat);
  if (bucket) {
    if (bucket.kind === 'pct' && contribution.unit !== 'percent') {
      gaps.push(unknownGap(contribution.stat, contribution.origin, 'percentage contribution carries points'));
      return;
    }
    if (bucket.kind === 'flat' && contribution.unit !== 'points') {
      gaps.push(unknownGap(contribution.stat, contribution.origin, 'point contribution carries a percentage'));
      return;
    }
    const target = bucket.kind === 'pct' ? pct : flat;
    target.set(bucket.base, (target.get(bucket.base) ?? 0) + contribution.amount);
    return;
  }
  if (contribution.stat === 'breakBonus') {
    if (contribution.unit !== 'points') {
      gaps.push(unknownGap(contribution.stat, contribution.origin, 'break bonus must be plain points'));
      return;
    }
    points.set('breakBonus', (points.get('breakBonus') ?? 0) + contribution.amount);
    return;
  }
  if (isPercentStat(contribution.stat)) {
    if (contribution.unit !== 'percent') {
      gaps.push(unknownGap(contribution.stat, contribution.origin, 'percentage stat carries points'));
      return;
    }
    percent.set(contribution.stat, (percent.get(contribution.stat) ?? 0) + contribution.amount);
    return;
  }
  gaps.push(
    unknownGap(contribution.stat, contribution.origin, `contribution target "${contribution.stat}" is not modelled`),
  );
}

function passiveGaps(weapon: WeaponBuildInput | null, gaps: BuildGap[]): WeaponPassiveStatusSummary {
  if (!weapon) {
    gaps.push(unknownGap('atk', 'weapon', 'no weapon snapshot; white attack unknown'));
    return { status: 'missing' };
  }
  const passive = weapon.passive;
  if (passive.status === 'applied' || (passive.status === 'no-effect' && passive.declaredNoEffect))
    return { status: passive.status };
  const affected = passive.affectedStats.length > 0 ? passive.affectedStats : [undefined];
  if (passive.status === 'not-included') {
    gaps.push(unknownGap(undefined, 'weapon:passive', 'weapon passive deliberately not included'));
    return { status: 'not-included' };
  }
  const certainty = passive.status === 'conditional-only' ? 'assumption' : 'unknown';
  const reason =
    passive.status === 'conditional-only'
      ? 'all clauses are triggered, timed or stacked; the static build excludes them'
      : (passive.reason ?? `${passive.status}: passive reading is unresolved`);
  for (const stat of affected) {
    gaps.push({
      stat,
      origin: `weapon:passive:${passive.status}`,
      certainty,
      reason,
    });
  }
  return { status: passive.status };
}

interface WeaponPassiveStatusSummary {
  status: WeaponPassiveStatus;
}

/** Rebuild from Nanoka base values and the declared equipment. The personal panel is not an input. */
export function buildFromRebuild(input: RebuildInput): CharacterBuild {
  const stats: Record<string, number> = {};
  const bases: NonNullable<CharacterBuild['bases']> = {};
  const contributions: StatContribution[] = [];
  const gaps: BuildGap[] = [];
  const notes: string[] = [];
  const pct = new Map<string, number>();
  const flat = new Map<string, number>();
  const percent = new Map<string, number>();
  const points = new Map<string, number>();

  const activeNodes = input.nodeState === 'complete' ? input.nodes : [];
  if (input.nodeState === 'partial' || input.nodeState === 'unknown-codes' || input.nodeState === 'unrecorded') {
    const bounds = input.nodeBounds;
    gaps.push({
      ...unknownGap(
        undefined,
        'skill:break-list',
        `${input.nodeState}; attribute-node contribution unknown${bounds ? ` (nodes ${bounds.min}–${bounds.max})` : ''}`,
      ),
      bounds,
    });
  }
  for (const node of activeNodes) {
    contributions.push(node);
    accumulate(node, pct, flat, percent, points, gaps);
  }

  const weapon = input.weapon;
  const passiveSummary = passiveGaps(weapon, gaps);
  if (weapon) {
    if (weapon.attack === undefined) {
      gaps.push(unknownGap('atk', 'weapon:attack', 'weapon white attack missing'));
    }
    for (const part of weapon.secondary) {
      contributions.push(part);
      accumulate(part, pct, flat, percent, points, gaps);
    }
    if (weapon.passive.status === 'applied') {
      for (const part of weapon.passive.contributions) {
        contributions.push(part);
        accumulate(part, pct, flat, percent, points, gaps);
      }
    }
  }

  for (const echo of input.echoes) {
    for (const part of echo.contributions) {
      contributions.push(part);
      accumulate(part, pct, flat, percent, points, gaps);
    }
  }

  for (const tier of input.sonataTiers) {
    if (tier.decision === 'static') {
      for (const part of tier.contributions) {
        contributions.push(part);
        accumulate(part, pct, flat, percent, points, gaps);
      }
    } else {
      gaps.push(
        assumptionGap(
          undefined,
          `sonata:${tier.setId}:${tier.pieces}`,
          `sonata tier ${tier.setId}/${tier.pieces} is conditional`,
        ),
      );
    }
  }

  // Base rows. Crit rate, crit damage and energy regen are 5/150/100 before any source.
  for (const [stat, amount] of [
    ['critRate', 5],
    ['critDmg', 150],
    ['energyRegen', 100],
  ] as const) {
    percent.set(stat, (percent.get(stat) ?? 0) + amount);
    contributions.push({ stat, amount, unit: 'percent', origin: 'base', confidence: 'stated' });
  }
  if (input.weakness?.offTuneRate !== undefined) {
    percent.set('offTuneRate', (percent.get('offTuneRate') ?? 0) + input.weakness.offTuneRate);
    contributions.push({
      stat: 'offTuneRate',
      amount: input.weakness.offTuneRate,
      unit: 'percent',
      origin: 'nanoka:stats_weakness',
      confidence: 'stated',
    });
  } else {
    gaps.push(unknownGap('offTuneRate', 'nanoka:stats_weakness', 'no break_weakness_ratio'));
  }
  if (input.weakness?.breakBonus !== undefined) {
    points.set('breakBonus', (points.get('breakBonus') ?? 0) + input.weakness.breakBonus);
    contributions.push({
      stat: 'breakBonus',
      amount: input.weakness.breakBonus,
      unit: 'points',
      origin: 'nanoka:stats_weakness',
      confidence: 'stated',
    });
  } else {
    gaps.push(unknownGap('breakBonus', 'nanoka:stats_weakness', 'no weakness_mastery'));
  }

  // Absolute rows: white value x (1 + percent) + flat, floored as one final value.
  for (const stat of ['hp', 'atk', 'def'] as const) {
    const base = input.base[stat];
    if (base === undefined || !Number.isFinite(base)) {
      gaps.push(unknownGap(stat, 'nanoka:base', `base ${stat} missing for the declared level/ascension`));
      continue;
    }
    const white = base + (stat === 'atk' ? (weapon?.attack ?? 0) : 0);
    if (stat === 'atk' && weapon?.attack === undefined) {
      // The base alone is not the white value; reporting it would silently understate attack.
      continue;
    }
    const percentTotal = pct.get(stat) ?? 0;
    const flatTotal = flat.get(stat) ?? 0;
    stats[stat] = Math.floor(white * (1 + percentTotal / 100) + flatTotal);
    bases[stat] = { white, percent: percentTotal, flat: flatTotal };
  }

  for (const [stat, amount] of percent) stats[stat] = amount;
  for (const [stat, amount] of points) stats[stat] = amount;

  // Every element row is its own sources plus the all-attribute sources, matching the panel shape.
  const allDmg = percent.get('allDmg') ?? 0;
  stats.allDmg = allDmg;
  for (const element of ELEMENTS) {
    stats[`elementDmg:${element}`] = (percent.get(`elementDmg:${element}`) ?? 0) + allDmg;
  }

  const precision = contributions.some(part => (part.resolution ?? 0) > 0) ? 'display' : 'raw';
  return {
    mode: 'rebuild',
    stats,
    bases,
    contributions,
    gaps,
    limits: {
      precision,
      nodeActivation: input.nodeState,
      nodeBounds: input.nodeBounds,
      weaponPassive: passiveSummary.status,
      echoes: input.echoes.length,
      sonataTiers: input.sonataTiers.map(tier => ({
        setId: tier.setId,
        pieces: tier.pieces,
        decision: tier.decision,
      })),
      notes,
    },
  };
}

/** Fully manual stats. Every value is used as declared; no hidden defaults are injected. */
export function buildFromManual(input: ManualBuildInput): CharacterBuild {
  const stats: Record<string, number> = {};
  const contributions: StatContribution[] = [];
  const gaps: BuildGap[] = [];
  for (const [key, amount] of Object.entries(input.stats)) {
    if (!Number.isFinite(amount)) {
      gaps.push(unknownGap(key, 'manual', `non-finite manual value: ${amount}`));
      continue;
    }
    const known = key === 'hp' || key === 'atk' || key === 'def' || key === 'breakBonus' || isPercentStat(key);
    if (!known) {
      gaps.push(unknownGap(key, 'manual', `manual stat "${key}" is not modelled`));
      continue;
    }
    stats[key] = amount;
    contributions.push({
      stat: key as ContributionStat,
      amount,
      unit: key === 'hp' || key === 'atk' || key === 'def' || key === 'breakBonus' ? 'points' : 'percent',
      origin: 'manual',
      confidence: 'stated',
    });
  }
  for (const extra of input.contributions ?? []) contributions.push(extra);
  // Manual stats keep the same invariant as the rebuild: the element row is the final value. If the
  // caller declares only an all-attribute bonus, mirror it to each element row instead of ignoring it.
  if (stats.allDmg !== undefined) {
    for (const element of ELEMENTS) {
      if (stats[`elementDmg:${element}`] === undefined) {
        stats[`elementDmg:${element}`] = stats.allDmg;
        contributions.push({
          stat: `elementDmg:${element}`,
          amount: stats.allDmg,
          unit: 'percent',
          origin: 'manual:allDmg',
          confidence: 'stated',
        });
      }
    }
  }
  return {
    mode: 'manual',
    stats,
    contributions,
    gaps,
    limits: {
      precision: 'raw',
      nodeActivation: 'not-applicable',
      weaponPassive: 'not-included',
      notes: input.notes ?? ['manual stats'],
    },
  };
}

/** Compose a character row around a build. */
export function characterFromBuild(
  input: { id: number; name?: string; level: number; element: Element },
  build: CharacterBuild,
  rebuild?: RebuildInput,
): CombatCharacter {
  const character: CombatCharacter = {
    id: input.id,
    level: input.level,
    element: input.element,
    build,
  };
  if (input.name !== undefined) character.name = input.name;
  if (rebuild !== undefined) character.rebuild = rebuild;
  return character;
}

/**
 * Immutable stat override, used for temporary try-outs. The original build is not modified; the
 * returned build records the override as its own contribution so the provenance stays visible.
 */
export function withBuildStats(
  build: CharacterBuild,
  stats: Record<string, number>,
  origin = 'temporary',
): CharacterBuild {
  const nextStats = { ...build.stats };
  const contributions = [...build.contributions];
  for (const [key, amount] of Object.entries(stats)) {
    if (!Number.isFinite(amount)) continue;
    nextStats[key] = amount;
    contributions.push({
      stat: key as ContributionStat,
      amount,
      unit: key === 'hp' || key === 'atk' || key === 'def' || key === 'breakBonus' ? 'points' : 'percent',
      origin,
      confidence: 'stated',
    });
  }
  return { ...build, stats: nextStats, contributions };
}

/** Immutable equipment swap that re-runs the equipment build from the same base and nodes. */
export type EquipmentSwap = {
  weapon?: WeaponBuildInput | null;
  echoes?: EchoBuildInput[];
  sonataTiers?: RebuildInput['sonataTiers'];
};

export interface EquipmentSwapResult {
  rebuild?: RebuildInput;
  issues: CombatIssue[];
}

/**
 * Immutable equipment swap that re-runs the equipment build from the same base and nodes.
 *
 * Sonata tiers belong to the echo set, so replacing the echoes must not inherit the old tiers:
 *   - an empty echo list clears the tiers;
 *   - a non-empty echo list requires the caller to supply the new tiers (this module has no set
 *     catalogue to derive them from), otherwise it returns a located gap;
 *   - a weapon-only change keeps both echoes and tiers.
 */
export function rebuildWithEquipment(
  rebuild: RebuildInput,
  equipment: EquipmentSwap,
  pathPrefix = 'rebuild',
): EquipmentSwapResult {
  const issues: CombatIssue[] = [];
  const weapon = equipment.weapon === undefined ? rebuild.weapon : equipment.weapon;
  let echoes = rebuild.echoes;
  let sonataTiers = rebuild.sonataTiers;

  if (equipment.echoes !== undefined) {
    echoes = equipment.echoes;
    if (equipment.echoes.length === 0) {
      if (equipment.sonataTiers !== undefined && equipment.sonataTiers.length > 0) {
        issues.push({
          code: 'invalid-value',
          severity: 'error',
          path: `${pathPrefix}.sonataTiers`,
          detail: 'sonata tiers cannot remain when the echo list is empty',
        });
      }
      sonataTiers = [];
    } else if (equipment.sonataTiers === undefined) {
      issues.push({
        code: 'missing-input',
        severity: 'error',
        path: `${pathPrefix}.sonataTiers`,
        detail: 'new echoes require explicit sonata tiers; they cannot be derived from the echo rows',
      });
    } else {
      sonataTiers = equipment.sonataTiers;
    }
  } else if (equipment.sonataTiers !== undefined) {
    sonataTiers = equipment.sonataTiers;
  }

  if (issues.some(item => item.severity === 'error')) return { issues };
  return {
    rebuild: { ...rebuild, weapon, echoes, sonataTiers },
    issues,
  };
}
