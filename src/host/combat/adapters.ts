// Adapters from the declared upstream shapes (KuroBBS export / Nanoka details) into snapshot input.
//
// They do not fetch anything. The caller supplies the already-fetched Nanoka character/weapon/sonata
// data and the personal build; this module converts units once and records where each value came
// from. Unknown stat names, unparseable values and unsupported multiplier sources become issues
// instead of zeroes.

import type {
  BuildGap,
  CombatIssue,
  DamageEntry,
  EchoBuildInput,
  RebuildInput,
  SonataTierBuildInput,
  StatContribution,
  WeaponBuildInput,
} from '../../shared/combat/contracts.ts';
import {
  CONDITION_MARKERS,
  PERCENT_CLAUSE,
  SLOT_CLAUSE,
  canonicalStat,
  contributionKey,
  parseTextPercent,
  readDisplayValue,
  readNanokaElement,
  readTextPercent,
  staticSonataTier,
  stripMarkup,
} from '../../shared/combat/units.ts';
import type { Element } from '../../shared/combat/units.ts';

export interface AdapterResult<T> {
  value?: T;
  issues: CombatIssue[];
}

function issue(
  code: CombatIssue['code'],
  severity: CombatIssue['severity'],
  path: string,
  detail: string,
): CombatIssue {
  return { code, severity, path, detail };
}

export interface NanokaElement {
  name?: unknown;
  value?: unknown;
  is_ratio?: unknown;
  is_percent?: unknown;
}

export interface NanokaCharacterDetail {
  id?: unknown;
  stats?: Record<string, Record<string, { life?: unknown; atk?: unknown; def?: unknown }>>;
  skill_trees?: Record<string, { node_type?: unknown; skill?: { name?: unknown; param?: unknown; type?: unknown } }>;
  stats_weakness?: { break_weakness_ratio?: unknown; weakness_mastery?: unknown };
}

export interface NanokaWeaponDetail {
  id?: unknown;
  stats?: Record<string, Record<string, NanokaElement[]>>;
  effect?: unknown;
  param?: unknown;
}

function number(value: unknown): number | undefined {
  const amount = typeof value === 'string' ? Number(value) : value;
  return typeof amount === 'number' && Number.isFinite(amount) ? amount : undefined;
}

export function nanokaBaseStats(
  detail: NanokaCharacterDetail | undefined,
  breach: number,
  level: number,
): { hp?: number; atk?: number; def?: number } {
  const row = detail?.stats?.[String(breach)]?.[String(level)];
  if (!row) return {};
  const result: { hp?: number; atk?: number; def?: number } = {};
  const hp = number(row.life);
  const atk = number(row.atk);
  const def = number(row.def);
  if (hp !== undefined) result.hp = hp;
  if (atk !== undefined) result.atk = atk;
  if (def !== undefined) result.def = def;
  return result;
}

/** Attribute nodes (`node_type = 4`): the values the skill tree can add to the panel. */
export function nanokaAttributeNodes(detail: NanokaCharacterDetail | undefined): AdapterResult<StatContribution[]> {
  const contributions: StatContribution[] = [];
  const issues: CombatIssue[] = [];
  for (const [id, node] of Object.entries(detail?.skill_trees ?? {})) {
    if (Number(node.node_type) !== 4) continue;
    const name = String(node.skill?.name ?? '').replace(/提升$/, '');
    const key = contributionKey(name, true);
    const percent = readTextPercent(Array.isArray(node.skill?.param) ? node.skill.param[0] : undefined);
    if (key === undefined) {
      issues.push(
        issue(
          'unknown-stat',
          'error',
          `nanoka.skill_trees.${id}.skill.name`,
          `attribute node "${name}" is not modelled`,
        ),
      );
      continue;
    }
    if (!percent.ok) {
      issues.push(issue('unit-anomaly', 'error', `nanoka.skill_trees.${id}.skill.param`, percent.reason));
      continue;
    }
    contributions.push({
      stat: key as StatContribution['stat'],
      amount: percent.value,
      unit: 'percent',
      origin: `node:${id}`,
      confidence: 'stated',
    });
  }
  return { value: contributions, issues };
}

/** `stats_weakness` rows, normalized: rate is ten-thousandths, mastery is plain points. */
export function nanokaWeakness(detail: NanokaCharacterDetail | undefined): {
  offTuneRate?: number;
  breakBonus?: number;
} {
  const weak = detail?.stats_weakness ?? {};
  const result: { offTuneRate?: number; breakBonus?: number } = {};
  const ratio = number(weak.break_weakness_ratio);
  const mastery = number(weak.weakness_mastery);
  if (ratio !== undefined) result.offTuneRate = ratio / 100;
  if (mastery !== undefined) result.breakBonus = mastery;
  return result;
}

/** Effect clauses in document order, markup removed and `{n}` slots kept. */
export function effectClauses(effect: unknown): string[] {
  return String(effect ?? '')
    .split('。')
    .map(raw => stripMarkup(raw).replace(/[，,；;]$/, ''))
    .filter(clause => clause !== '');
}

/** Panel rows a description could push, read backwards from each 提升/加深. */
function statsInClauses(clauses: string[]): string[] {
  const keys = new Set<string>();
  let mentionsBonus = false;
  for (const clause of clauses) {
    for (const match of clause.matchAll(/提升|加深/g)) {
      mentionsBonus = true;
      const before = clause.slice(0, match.index);
      for (const piece of before.split(/[，。；：、和与及使层]/)) {
        for (let length = Math.min(piece.length, 12); length >= 2; length -= 1) {
          const key = canonicalStat(piece.slice(piece.length - length));
          if (key !== undefined) {
            keys.add(key);
            break;
          }
        }
      }
    }
  }
  if (keys.size === 0) return mentionsBonus ? ['*'] : [];
  return [...keys].sort();
}

/** A literal percentage clause, e.g. "攻击提升15%". */
const PERCENT_CLAUSE_WITH_UNIT = /^(.+?)提升(\d+(?:\.\d+)?)%$/;

function slotAmount(param: unknown, slot: number, refinement: number): number | undefined {
  const column = Array.isArray(param) ? param[slot] : undefined;
  if (!Array.isArray(column)) return undefined;
  const index = Math.min(Math.max(refinement, 1), column.length) - 1;
  return parseTextPercent(column[index]);
}

/**
 * Weapon passive resolution: applied / conditional-only / unparseable / no-effect.
 * The static build applies only an always-on clause; conditional clauses are an assumption (A1),
 * not a data gap, and unparseable clauses stay unknown.
 */
export function resolveWeaponPassive(
  detail: NanokaWeaponDetail | undefined,
  refinement: number,
): WeaponBuildInput['passive'] {
  const clauses = effectClauses(detail?.effect);
  if (clauses.length === 0) {
    return { status: 'no-effect', contributions: [], affectedStats: [], reason: 'no passive text in the snapshot' };
  }
  const applied: StatContribution[] = [];
  let stopper: { clause: string; kind: 'conditional' | 'unparseable'; why?: string } | undefined;
  for (const clause of clauses) {
    if (CONDITION_MARKERS.some(marker => clause.includes(marker))) {
      stopper = { clause, kind: 'conditional' };
      break;
    }
    const slot = SLOT_CLAUSE.exec(clause);
    if (slot) {
      const key = contributionKey(slot[1] as string, true);
      const amount = slotAmount(detail?.param, Number(slot[2]), refinement);
      if (key !== undefined && amount !== undefined) {
        applied.push({
          stat: key as StatContribution['stat'],
          amount,
          unit: 'percent',
          origin: `weapon-effect:param${slot[2]}`,
          confidence: 'stated',
        });
        continue;
      }
      stopper = { clause, kind: 'unparseable', why: key === undefined ? 'stat not modelled' : 'parameter slot empty' };
      break;
    }
    const percentWithUnit = PERCENT_CLAUSE_WITH_UNIT.exec(clause);
    if (percentWithUnit) {
      const key = contributionKey(percentWithUnit[1] as string, true);
      const amount = Number(percentWithUnit[2]);
      if (key !== undefined && Number.isFinite(amount)) {
        applied.push({
          stat: key as StatContribution['stat'],
          amount,
          unit: 'percent',
          origin: 'weapon-effect:literal',
          confidence: 'stated',
        });
        continue;
      }
      stopper = { clause, kind: 'unparseable', why: 'stat not modelled' };
      break;
    }
    const percent = PERCENT_CLAUSE.exec(clause);
    if (percent) {
      const key = contributionKey(percent[1] as string, true);
      const amount = parseTextPercent(`${percent[2]}%`);
      if (key !== undefined && amount !== undefined) {
        applied.push({
          stat: key as StatContribution['stat'],
          amount,
          unit: 'percent',
          origin: 'weapon-effect:literal',
          confidence: 'stated',
        });
        continue;
      }
      stopper = { clause, kind: 'unparseable', why: 'stat not modelled' };
      break;
    }
    stopper = { clause, kind: 'unparseable', why: 'clause does not state a stat increase' };
    break;
  }
  if (applied.length > 0) {
    return { status: 'applied', contributions: applied, affectedStats: [] };
  }
  const affectedStats = statsInClauses(clauses);
  if (stopper?.kind === 'conditional') {
    return {
      status: 'conditional-only',
      contributions: [],
      affectedStats,
      reason: 'every clause is triggered, timed or stacked',
    };
  }
  if (stopper?.kind === 'unparseable') {
    return {
      status: 'unparseable',
      contributions: [],
      affectedStats,
      reason: `${stopper.why ?? 'clause shape'} in "${stopper.clause}"`,
    };
  }
  return { status: 'no-effect', contributions: [], affectedStats, reason: 'no always-on clause and no stat wording' };
}

/** Resolve one weapon at a declared ascension, level and refinement. */
export function weaponInputFromNanoka(
  detail: NanokaWeaponDetail | undefined,
  options: { level: number; breach: number; resonanceLevel: number },
): AdapterResult<WeaponBuildInput> {
  const issues: CombatIssue[] = [];
  if (!detail) {
    issues.push(issue('missing-input', 'error', 'nanoka.weapon', 'no weapon detail for the equipped weapon'));
    return { issues };
  }
  const stats = detail.stats?.[String(options.breach)]?.[String(options.level)];
  if (!Array.isArray(stats)) {
    issues.push(
      issue(
        'missing-input',
        'error',
        'nanoka.weapon.stats',
        `no stats for ascension ${options.breach} / level ${options.level}`,
      ),
    );
    return { issues };
  }
  const id = number(detail.id);
  if (id === undefined) {
    issues.push(issue('missing-field', 'error', 'nanoka.weapon.id', 'weapon id is missing'));
    return { issues };
  }
  let attack: number | undefined;
  const secondary: StatContribution[] = [];
  for (const element of stats) {
    const name = String(element.name ?? '');
    const parsed = readNanokaElement(element);
    if (!parsed.ok) {
      issues.push(issue('unit-anomaly', 'error', `nanoka.weapon.stats.${name}`, parsed.reason));
      continue;
    }
    if (name === '攻击' && parsed.value.unit === 'points' && attack === undefined) {
      attack = parsed.value.amount;
      continue;
    }
    const key = contributionKey(name, parsed.value.unit === 'percent');
    if (key === undefined) {
      issues.push(
        issue('unknown-stat', 'error', `nanoka.weapon.stats.${name}`, `weapon stat "${name}" is not modelled`),
      );
      continue;
    }
    secondary.push({
      stat: key as StatContribution['stat'],
      amount: parsed.value.amount,
      unit: parsed.value.unit,
      origin: 'nanoka:weapon-stats',
      confidence: 'stated',
    });
  }
  if (attack === undefined) {
    issues.push(issue('missing-input', 'error', 'nanoka.weapon.attack', 'white attack is missing'));
  }
  const weapon: WeaponBuildInput = {
    id,
    secondary,
    passive: resolveWeaponPassive(detail, options.resonanceLevel),
  };
  if (attack !== undefined) weapon.attack = attack;
  return { value: weapon, issues };
}

export interface CharacterStatLike {
  name: string;
  value: string;
  valid?: boolean;
}

export interface CharacterEchoLike {
  id: number;
  slot?: number;
  mainStats: CharacterStatLike[];
  subStats: CharacterStatLike[];
}

/** Echo rows from the personal build. `valid` is deliberately not a filter (measured A3). */
export function echoInputsFromCharacter(items: CharacterEchoLike[]): AdapterResult<EchoBuildInput[]> {
  const echoes: EchoBuildInput[] = [];
  const issues: CombatIssue[] = [];
  for (const echo of items) {
    const contributions: StatContribution[] = [];
    for (const stat of [...echo.mainStats, ...echo.subStats]) {
      const parsed = readDisplayValue(stat.value);
      if (!parsed.ok) {
        issues.push(issue('unit-anomaly', 'error', `echo.${echo.id}.${stat.name}`, parsed.reason));
        continue;
      }
      const key = contributionKey(stat.name, parsed.value.unit === 'percent');
      if (key === undefined) {
        issues.push(
          issue('unknown-stat', 'error', `echo.${echo.id}.${stat.name}`, `echo stat "${stat.name}" is not modelled`),
        );
        continue;
      }
      contributions.push({
        stat: key as StatContribution['stat'],
        amount: parsed.value.amount,
        unit: parsed.value.unit,
        origin: `echo:${echo.slot ?? echo.id}`,
        confidence: 'stated',
        resolution: parsed.value.resolution,
      });
    }
    const entry: EchoBuildInput = { id: echo.id, contributions };
    if (echo.slot !== undefined) entry.slot = echo.slot;
    echoes.push(entry);
  }
  return { value: echoes, issues };
}

export type SonataTierTable = Record<string, Record<string, { desc?: unknown; param?: unknown }>>;

/** Reached sonata tiers from the declared set table. */
export function sonataTierInputs(
  tiers: SonataTierTable,
  equippedPieces: Map<number, number>,
): AdapterResult<SonataTierBuildInput[]> {
  const out: SonataTierBuildInput[] = [];
  const issues: CombatIssue[] = [];
  for (const [setId, table] of Object.entries(tiers)) {
    const pieces = equippedPieces.get(Number(setId)) ?? 0;
    const entries = Object.entries(table).sort((left, right) => Number(left[0]) - Number(right[0]));
    for (const [threshold, tier] of entries) {
      if (Number(threshold) > pieces) continue;
      const bonus = staticSonataTier(tier.desc, tier.param);
      const contributions: StatContribution[] = [];
      if (bonus) {
        contributions.push({
          stat: bonus.key as StatContribution['stat'],
          amount: bonus.amount,
          unit: 'percent',
          origin: `sonata:${setId}:${threshold}`,
          confidence: 'stated',
        });
      }
      out.push({
        setId: Number(setId),
        pieces: Number(threshold),
        decision: bonus ? 'static' : 'conditional',
        contributions,
        ...(typeof tier.desc === 'string' ? { desc: tier.desc } : {}),
      });
      if (!bonus && typeof tier.desc === 'string' && canonicalStat(tier.desc) !== undefined) {
        issues.push(
          issue(
            'unit-anomaly',
            'assumption',
            `sonata.${setId}.${threshold}`,
            'tier text mentions a stat but is not a plain static clause; kept conditional',
          ),
        );
      }
    }
  }
  return { value: out, issues };
}

/** Assemble the replayable rebuild input for one character from declared sources. */
export function equipmentRebuildInput(input: {
  base: { hp?: number; atk?: number; def?: number };
  weakness?: { offTuneRate?: number; breakBonus?: number };
  element: Element;
  nodes: StatContribution[];
  nodeState: RebuildInput['nodeState'];
  nodeBounds?: { min: number; max: number };
  weapon: WeaponBuildInput | null;
  echoes: EchoBuildInput[];
  sonataTiers: SonataTierBuildInput[];
}): RebuildInput {
  return {
    base: input.base,
    element: input.element,
    nodes: input.nodes,
    nodeState: input.nodeState,
    weapon: input.weapon,
    echoes: input.echoes,
    sonataTiers: input.sonataTiers,
    ...(input.weakness === undefined ? {} : { weakness: input.weakness }),
    ...(input.nodeBounds === undefined ? {} : { nodeBounds: input.nodeBounds }),
  };
}

const BASE_STAT_BY_PROPERTY: Record<string, DamageEntry['baseStat'] | undefined> = {
  攻击: 'atk',
  生命: 'hp',
  防御: 'def',
};

export interface NanokaDamageRecord {
  id?: unknown;
  element?: unknown;
  type?: unknown;
  related_property?: unknown;
  rate_lv?: unknown;
}

/**
 * One damage entry from a Nanoka `skill.damage[]` record. Hit count, conditions and the skill level
 * are explicit caller inputs: the display text's `*N` is not parsed.
 */
export function damageEntryFromNanoka(
  record: NanokaDamageRecord,
  options: {
    id: string;
    ownerId: number;
    turnId: string;
    skill: DamageEntry['skill'];
    skillLevel: number;
    hits: number;
    canCrit: boolean;
    formula?: DamageEntry['formula'];
    triggeredBy?: DamageEntry['triggeredBy'];
    requires?: string[];
    baseStat?: DamageEntry['baseStat'];
    echoSkill?: boolean;
    paramText?: string;
    gameData: { version: string; lang: string };
    fetchedAt?: string;
  },
): AdapterResult<DamageEntry> {
  const issues: CombatIssue[] = [];
  const property = String(record.related_property ?? '');
  const baseStat = options.baseStat ?? BASE_STAT_BY_PROPERTY[property];
  if (baseStat === undefined) {
    issues.push(
      issue(
        'unknown-stat',
        'error',
        `skill.damage.${String(record.id)}.related_property`,
        `multiplier base "${property || '(missing)'}" is not atk/hp/def`,
      ),
    );
    return { issues };
  }
  const element = number(record.element);
  const damageType = number(record.type);
  if (element === undefined) {
    issues.push(issue('unknown-element', 'error', `skill.damage.${String(record.id)}.element`, 'element is missing'));
    return { issues };
  }
  if (damageType === undefined) {
    issues.push(
      issue('unknown-damage-type', 'error', `skill.damage.${String(record.id)}.type`, 'damage type is missing'),
    );
    return { issues };
  }
  const multiplier: DamageEntry['multiplier'] | undefined = options.echoSkill
    ? { kind: 'echo_param', ...(options.paramText === undefined ? {} : { paramText: options.paramText }) }
    : (() => {
        const rateLv = Array.isArray(record.rate_lv)
          ? record.rate_lv.map(value => number(value) ?? Number.NaN)
          : undefined;
        if (!rateLv || rateLv.length === 0) {
          issues.push(
            issue('invalid-multiplier', 'error', `skill.damage.${String(record.id)}.rate_lv`, 'rate_lv is missing'),
          );
          return undefined;
        }
        return { kind: 'rate_lv' as const, values: rateLv, index: options.skillLevel - 1, damageId: String(record.id) };
      })();
  if (multiplier === undefined) return { issues };
  const entry: DamageEntry = {
    id: options.id,
    ownerId: options.ownerId,
    turnId: options.turnId,
    skill: options.skill,
    formula: options.formula ?? 'direct',
    element,
    damageType,
    baseStat,
    multiplier,
    hits: options.hits,
    canCrit: options.canCrit,
    source: {
      kind: 'nanoka',
      version: options.gameData.version,
      lang: options.gameData.lang,
      fetchedAt: options.fetchedAt,
      ref: `skill.damage/${String(record.id)}`,
    },
  };
  if (options.triggeredBy !== undefined) entry.triggeredBy = options.triggeredBy;
  if (options.requires !== undefined) entry.requires = options.requires;
  return { value: entry, issues };
}

export function gapToIssue(gap: BuildGap, path: string): CombatIssue {
  return issue('build-gap', gap.certainty === 'unknown' ? 'error' : 'assumption', path, `${gap.origin}: ${gap.reason}`);
}
