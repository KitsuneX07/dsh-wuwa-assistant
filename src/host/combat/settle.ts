// Per-entry settlement: resolve effects for one damage entry, then apply the documented zones.
//
// The kernel settles a damage entry, not an operation and not a skill. Two entries of the same
// operation can carry different damage-type labels (Sanhua's 无明心音 has both heavy and skill
// damage), so every modifier is matched against the entry's own element and type.
//
// Unsupported input is never read as zero: an unknown damage type, a missing enemy resistance, an
// unsupported effect kind or a missing coefficient skips the entry and records the
// reason. Only entries that settle are summed into the report.

import {
  effectUnit,
  isCoefficientFormula,
  isDamageFormula,
  validTuneKind,
  SUPPORTED_EFFECT_KINDS,
} from '../../shared/combat/contracts.ts';
import type {
  CombatCharacter,
  CombatEffect,
  CombatIssue,
  CombatSnapshot,
  DamageEntry,
  DamageResult,
  DamageZones,
  EffectDecision,
  EnemyState,
  SupportedEffectKind,
  TraceStep,
} from '../../shared/combat/contracts.ts';
import { damageTypeOf, DAMAGE_TYPE_STAT, ELEMENT_BY_ID } from '../../shared/combat/units.ts';
import type { DamageType, Element } from '../../shared/combat/units.ts';
import { mechanismDecisionsForEntry, resolveMechanismPlan } from './mechanisms.ts';
import type { MechanismSettlementContext } from './mechanisms.ts';

const SUPPORTED = new Set<string>(SUPPORTED_EFFECT_KINDS);
const LEGACY_EFFECTS = new Set([
  'damageBonus',
  'damageAmplify',
  'vulnerability',
  'resistanceReduction',
  'defenseReduction',
  'multiplierAdd',
  'multiplierBoost',
  'critDamageBonus',
]);
function legacy(snapshot: CombatSnapshot): boolean {
  return /^0\.[0-3]\./.test(snapshot.kernel.version);
}
const SOURCE_KINDS = new Set(['nanoka', 'kurobbs', 'manual', 'rule']);

/** Stable skill reference used by grouping and merging; name keeps id-less entries apart. */
export function skillReference(skill: { type: string; name?: string; id?: string }): { key: string; label: string } {
  const type = skill.type || 'unknown';
  const id = skill.id?.trim();
  const name = skill.name?.trim();
  if (id) return { key: `id:${id}`, label: `${type}${name ? `: ${name}` : ''} [${id}]` };
  if (name) return { key: `name:${name}`, label: `${type}: ${name}` };
  return { key: `type:${type}`, label: type };
}

interface ResolvedEffect {
  effect: CombatEffect;
  decision: EffectDecision;
}

interface EntryContext {
  snapshot: CombatSnapshot;
  entry: DamageEntry;
  character: CombatCharacter | undefined;
  enemy: EnemyState | undefined;
  effects: CombatEffect[];
  issues: CombatIssue[];
}

function issue(
  code: CombatIssue['code'],
  severity: CombatIssue['severity'],
  path: string,
  detail: string,
  entryId?: string,
): CombatIssue {
  const result: CombatIssue = { code, severity, path, detail };
  if (entryId !== undefined) result.entryId = entryId;
  return result;
}

function scopeMatches(effect: CombatEffect, entry: DamageEntry): string | undefined {
  const scope = effect.scope;
  switch (scope.kind) {
    case 'global':
      return undefined;
    case 'character':
      return scope.characterId === entry.ownerId ? undefined : `scope is character ${scope.characterId}`;
    case 'skill': {
      if (scope.characterId !== undefined && scope.characterId !== entry.ownerId) {
        return `scope is character ${scope.characterId}`;
      }
      if (scope.skillType !== undefined && scope.skillType !== entry.skill.type) {
        return `scope is skill ${scope.skillType}`;
      }
      if (
        scope.skillTypes !== undefined &&
        scope.skillTypes.length > 0 &&
        !scope.skillTypes.includes(entry.skill.type)
      ) {
        return `scope is skill type ${scope.skillTypes.join('/')}`;
      }
      if (scope.skillId !== undefined && scope.skillId !== entry.skill.id) {
        return `scope is skill id ${scope.skillId}`;
      }
      if (scope.skillIds !== undefined && scope.skillIds.length > 0 && !scope.skillIds.includes(entry.skill.id ?? '')) {
        return `scope is skill id ${scope.skillIds.join('/')}`;
      }
      if (scope.skillName !== undefined && scope.skillName !== entry.skill.name) {
        return `scope is skill ${scope.skillName}`;
      }
      if (
        scope.skillNames !== undefined &&
        scope.skillNames.length > 0 &&
        !scope.skillNames.includes(entry.skill.name ?? '')
      ) {
        return `scope is skill ${scope.skillNames.join('/')}`;
      }
      if (effect.damageIds !== undefined && effect.damageIds.length > 0) {
        const damageId = entry.multiplier.kind === 'rate_lv' ? entry.multiplier.damageId : undefined;
        if (damageId === undefined || !effect.damageIds.includes(damageId)) {
          return `scope is Nanoka damage id ${effect.damageIds.join('/')}`;
        }
      }
      return undefined;
    }
    case 'entry':
      return scope.entryId === entry.id ? undefined : `scope is entry ${scope.entryId}`;
    case 'entries':
      return scope.entryIds.includes(entry.id) ? undefined : `scope is entries ${scope.entryIds.join('/')}`;
    default:
      return 'unknown scope';
  }
}

function matchingElement(effect: CombatEffect, element: Element | null): boolean {
  if (effect.element === undefined || effect.element.length === 0) return true;
  return element !== null && effect.element.includes(element);
}

function matchingType(effect: CombatEffect, type: DamageType | null): boolean {
  if (effect.damageType === undefined || effect.damageType.length === 0) return true;
  return type !== null && effect.damageType.includes(type);
}

/** Ask every effect whether it reaches this entry and why. */
function resolveEffects(context: EntryContext): ResolvedEffect[] {
  const { snapshot, entry, issues } = context;
  const element = ELEMENT_BY_ID[entry.element] ?? null;
  const type = damageTypeOf(entry) ?? null;
  const decisions: ResolvedEffect[] = [];
  const active = new Set(snapshot.conditions);
  const execution = snapshot.ruleset.version !== '1' && entry.formula === 'tune' && entry.element === 0;
  const coefficientEligibility = snapshot.ruleset.version === '3' && isCoefficientFormula(entry.formula);
  const statusEligibility = coefficientEligibility && entry.formula === 'effect';

  for (const effect of snapshotEffects(context)) {
    let reason = scopeMatches(effect, entry);
    if (reason === undefined && !matchingElement(effect, element)) {
      reason = `element filter does not include ${element ?? 'unknown'}`;
    }
    if (reason === undefined && !matchingType(effect, type)) {
      reason = `damage-type filter does not include ${type ?? 'unknown'}`;
    }
    if (reason === undefined && effect.requires) {
      const missing = effect.requires.filter(condition => !active.has(condition));
      if (missing.length > 0) reason = `condition not declared: ${missing.join(', ')}`;
    }
    const kind = String(effect.kind);
    if (reason === undefined && !(legacy(snapshot) ? LEGACY_EFFECTS : SUPPORTED).has(kind)) {
      reason = `unsupported effect kind "${kind}"`;
      issues.push(
        issue(
          'unsupported-effect',
          'error',
          `effects.${effect.id}`,
          `effect ${effect.id} (${kind}) reaches ${entry.id} but is not supported`,
          entry.id,
        ),
      );
    }
    if (reason === undefined && !Number.isFinite(effect.value)) {
      reason = `non-finite value ${effect.value}`;
      issues.push(issue('invalid-value', 'error', `effects.${effect.id}.value`, reason, entry.id));
    }
    const unit = effectUnit(kind);
    if (reason === undefined && unit === 'layers' && !Number.isInteger(effect.value)) {
      reason = `invalid ${unit} value`;
      issues.push(issue('invalid-value', 'error', `effects.${effect.id}.value`, reason, entry.id));
    }
    if (reason === undefined && effect.unit !== unit) {
      reason = `effect unit is ${String(effect.unit)}, expected ${unit}`;
      issues.push(issue('unit-anomaly', 'error', `effects.${effect.id}.unit`, reason, entry.id));
    }
    if (reason === undefined && !SOURCE_KINDS.has(String(effect.source?.kind))) {
      reason = `effect source kind "${String(effect.source?.kind)}" is not a declared basis`;
      issues.push(issue('invalid-source', 'error', `effects.${effect.id}.source.kind`, reason, entry.id));
    }
    if (reason === undefined) {
      if (kind === 'damageBonus' && isCoefficientFormula(entry.formula))
        reason = 'coefficient formula excludes damage bonus';
      if (kind === 'effectCoeff' && entry.formula !== 'effect') reason = 'requires effect damage';
      if (kind === 'tuneCoeff' && entry.formula !== 'tune') reason = 'requires tune damage';
      // Entry selection declares coverage. Only a matching coefficient-only damage filter denotes a dedicated effect.
      const dedicated = effect.damageType?.length === 1 && effect.damageType[0] === type;
      if (kind === 'damageAmplify' && (execution || coefficientEligibility) && !dedicated) {
        reason = `${execution ? 'execution' : entry.formula} excludes general damage amplification`;
      }
      if (statusEligibility && kind === 'ignoreDefense' && !dedicated)
        reason = 'effect excludes general defense ignore';
      if (statusEligibility && kind === 'tuneBreakBoost') reason = 'effect excludes tune break boost';
      if (!entry.canCrit && (kind === 'critRateBonus' || kind === 'critDamageBonus')) reason = 'hit cannot crit';
    }
    decisions.push({
      effect,
      decision: {
        effectId: effect.id,
        kind,
        value: effect.value,
        applied: reason === undefined,
        reason: reason ?? 'applied',
        ...(effect.rule === undefined ? {} : { rule: effect.rule }),
      },
    });
  }
  return decisions;
}

function multiplierOf(entry: DamageEntry, issues: CombatIssue[]): number | undefined {
  const multiplier = entry.multiplier;
  if (multiplier.kind === 'manual') {
    if (!Number.isFinite(multiplier.percent) || multiplier.percent < 0) {
      issues.push(
        issue(
          'invalid-multiplier',
          'error',
          `entries.${entry.id}.multiplier`,
          'manual multiplier is not a non-negative number',
          entry.id,
        ),
      );
      return undefined;
    }
    return multiplier.percent;
  }
  if (multiplier.kind === 'echo_param') {
    issues.push(
      issue(
        'multiplier-placeholder',
        'error',
        `entries.${entry.id}.multiplier`,
        'echo-skill multipliers live in `skill.param` text; the rate table is a placeholder and cannot be settled',
        entry.id,
      ),
    );
    return undefined;
  }
  if ((multiplier as { kind: string }).kind !== 'rate_lv') {
    issues.push(
      issue(
        'invalid-multiplier',
        'error',
        `entries.${entry.id}.multiplier.kind`,
        `unknown multiplier kind "${String((multiplier as { kind: string }).kind)}"`,
        entry.id,
      ),
    );
    return undefined;
  }
  const { values, index } = multiplier;
  if (!Array.isArray(values) || values.length === 0) {
    issues.push(
      issue('invalid-multiplier', 'error', `entries.${entry.id}.multiplier.values`, 'rate_lv array is empty', entry.id),
    );
    return undefined;
  }
  if (!Number.isInteger(index) || index < 0 || index >= values.length) {
    issues.push(
      issue(
        'invalid-multiplier',
        'error',
        `entries.${entry.id}.multiplier.index`,
        `skill level index ${index} is outside rate_lv[0..${values.length - 1}]`,
        entry.id,
      ),
    );
    return undefined;
  }
  const raw = values[index];
  if (raw === undefined || !Number.isFinite(raw) || raw < 0) {
    issues.push(
      issue(
        'invalid-multiplier',
        'error',
        `entries.${entry.id}.multiplier.values`,
        `invalid rate_lv value ${String(raw)}`,
        entry.id,
      ),
    );
    return undefined;
  }
  if (values.every(value => value === 0)) {
    issues.push(
      issue(
        'multiplier-placeholder',
        'error',
        `entries.${entry.id}.multiplier.values`,
        'rate_lv is all zeros (a placeholder); the real multiplier is not declared',
        entry.id,
      ),
    );
    return undefined;
  }
  return raw / 100;
}

function zoneForResistance(percent: number): number {
  if (percent < 0) return 1 - percent / 200;
  if (percent < 80) return 1 - percent / 100;
  return 20 / (percent + 20);
}

const neutralMods: Record<SupportedEffectKind, number> = {
  multiplierAdd: 0,
  multiplierBoost: 0,
  damageBonus: 0,
  damageAmplify: 0,
  vulnerability: 0,
  resistanceReduction: 0,
  defenseReduction: 0,
  critDamageBonus: 0,
  resistancePenetration: 0,
  ignoreDefense: 0,
  enemyDamageReduction: 0,
  damageReductionPenetration: 0,
  finalMultiplier: 0,
  specialBonus: 0,
  specialMultiplier: 1,
  tuneBreakBoost: 0,
  tuneStrainLayer: 0,
  unisonBoonLayer: 0,
  effectCoeff: 0,
  tuneCoeff: 0,
  critRateBonus: 0,
  atkPercent: 0,
  atkFlat: 0,
  hpPercent: 0,
  hpFlat: 0,
  defPercent: 0,
  defFlat: 0,
};

const STAT_ROWS = [
  ['atk', 'atkPercent', 'atkFlat'],
  ['hp', 'hpPercent', 'hpFlat'],
  ['def', 'defPercent', 'defFlat'],
] as const;

/**
 * Per-entry panel adjustment. `atk*`/`hp*`/`def*` effects only reach the entries their scope covers,
 * so the character's frozen panel is re-derived from its white/percent/flat components instead of
 * being shared by every hit. A mechanism-level override keeps its delta on top.
 */
function statAdjustedIn(
  character: CombatCharacter,
  stats: Record<string, number>,
  mods: Record<SupportedEffectKind, number>,
  entry: DamageEntry,
  issues: CombatIssue[],
): Record<string, number> | undefined {
  let next: Record<string, number> | undefined;
  for (const [stat, percentKind, flatKind] of STAT_ROWS) {
    const percent = mods[percentKind];
    const flat = mods[flatKind];
    if (percent === 0 && flat === 0) continue;
    const bases = character.build.bases?.[stat];
    if (!bases) {
      issues.push(
        issue(
          'missing-input',
          'error',
          `characters.${character.id}.build.bases.${stat}`,
          `${stat} percent/flat effects need the white, percent and flat components`,
          entry.id,
        ),
      );
      return undefined;
    }
    const override = (stats[stat] ?? 0) - (character.build.stats[stat] ?? 0);
    next = next ?? { ...stats };
    next[stat] = Math.floor(bases.white * (1 + (bases.percent + percent) / 100) + bases.flat + flat) + override;
  }
  return next ?? stats;
}

function sumApplied(decisions: ResolvedEffect[]) {
  const mods = { ...neutralMods };
  for (const { decision } of decisions) {
    if (!decision.applied) continue;
    const kind = decision.kind as SupportedEffectKind;
    if (kind === 'specialMultiplier') mods.specialMultiplier *= 1 + decision.value / 100;
    else mods[kind] += decision.value;
  }
  return mods;
}

function skipped(
  entry: Partial<DamageEntry>,
  type: DamageType | null,
  element: DamageResult['element'],
  issues: CombatIssue[],
): DamageResult {
  const skill: DamageResult['skill'] = { type: typeof entry.skill?.type === 'string' ? entry.skill.type : 'unknown' };
  if (entry.skill?.name !== undefined) skill.name = entry.skill.name;
  if (entry.skill?.id !== undefined) skill.id = entry.skill.id;
  const result: DamageResult = {
    entryId: typeof entry.id === 'string' ? entry.id : 'unknown-entry',
    ownerId: typeof entry.ownerId === 'number' ? entry.ownerId : 0,
    turnId: typeof entry.turnId === 'string' ? entry.turnId : '',
    skill,
    element,
    damageType: type,
    formula: isDamageFormula(entry.formula) ? entry.formula : 'invalid',
    status: 'skipped',
    hits: typeof entry.hits === 'number' ? entry.hits : 0,
    baseStat: entry.baseStat === 'hp' || entry.baseStat === 'def' ? entry.baseStat : 'atk',
    trace: [],
    effects: [],
    issues,
  };
  if (entry.source !== undefined) result.source = entry.source;
  if (entry.triggeredBy !== undefined) result.triggeredBy = entry.triggeredBy;
  return result;
}

/** A structurally unreadable entry still yields a located skipped row instead of throwing. */
function unreadableEntry(candidate: unknown, index: number, error: unknown): DamageResult {
  const entry = candidate && typeof candidate === 'object' ? (candidate as Partial<DamageEntry>) : {};
  const entryId = typeof entry.id === 'string' ? entry.id : `entries[${index}]`;
  const result = skipped(entry, null, null, [
    issue('schema', 'error', `entries[${index}]`, error instanceof Error ? error.message : String(error), entryId),
  ]);
  result.entryId = entryId;
  return result;
}

function resolveCharacterStatsBonus(stats: Record<string, number>, element: Element, type: DamageType): number {
  const elementRow = stats[`elementDmg:${element}`];
  const typeRow = stats[DAMAGE_TYPE_STAT[type]];
  return (elementRow ?? 0) + (typeRow ?? 0);
}

function snapshotEffects(context: EntryContext): CombatEffect[] {
  return context.effects;
}

/** Settle one damage entry against the declared enemy, effects and mechanism context. */
export function settleEntry(
  snapshot: CombatSnapshot,
  entry: DamageEntry,
  mechanismContext?: MechanismSettlementContext,
  knownEntryIds?: ReadonlySet<string>,
): DamageResult {
  if (!entry || typeof entry !== 'object') {
    return unreadableEntry(entry, 0, new Error('entry is not an object'));
  }
  const context = mechanismContext ?? resolveMechanismPlan(snapshot);
  const issues: CombatIssue[] = [];
  const character = snapshot.characters.find(item => item.id === entry.ownerId);
  const element = entry.formula === 'tune' && entry.element === 0 ? 'physical' : (ELEMENT_BY_ID[entry.element] ?? null);
  const type = damageTypeOf(entry) ?? null;
  const entryPath = `entries.${typeof entry.id === 'string' ? entry.id : '<unknown>'}`;

  const formula = (entry as { formula?: unknown }).formula;
  if (!isDamageFormula(formula) || (legacy(snapshot) && isCoefficientFormula(formula))) {
    issues.push(
      issue(
        'unknown-formula',
        'error',
        `${entryPath}.formula`,
        `unknown formula "${String(formula)}"`,
        typeof entry.id === 'string' ? entry.id : undefined,
      ),
    );
    return skipped(entry, type, element, issues);
  }
  if (!validTuneKind(entry)) {
    issues.push(
      issue('invalid-value', 'error', `${entryPath}.tuneKind`, 'tune kind conflicts with formula or element', entry.id),
    );
    return skipped(entry, type, element, issues);
  }
  if (typeof (entry as { canCrit?: unknown }).canCrit !== 'boolean') {
    issues.push(
      issue(
        'missing-field',
        'error',
        `${entryPath}.canCrit`,
        'canCrit must be declared as a boolean',
        typeof entry.id === 'string' ? entry.id : undefined,
      ),
    );
    return skipped(entry, type, element, issues);
  }
  if (!entry.source || !SOURCE_KINDS.has(String(entry.source.kind))) {
    issues.push(
      issue(
        'invalid-source',
        'error',
        `${entryPath}.source.kind`,
        `damage source kind "${String(entry.source?.kind)}" is not a declared basis`,
        typeof entry.id === 'string' ? entry.id : undefined,
      ),
    );
    return skipped(entry, type, element, issues);
  }
  if (!entry.skill || typeof entry.skill.type !== 'string') {
    issues.push(
      issue(
        'missing-field',
        'error',
        `${entryPath}.skill`,
        'skill reference is required',
        typeof entry.id === 'string' ? entry.id : undefined,
      ),
    );
    return skipped(entry, type, element, issues);
  }
  const triggeredById = entry.triggeredBy?.entryId;
  const knownIds =
    knownEntryIds ?? new Set(snapshot.entries.map(item => item?.id).filter(id => typeof id === 'string'));
  if (triggeredById !== undefined && !knownIds.has(triggeredById)) {
    issues.push(
      issue(
        'unknown-reference',
        'error',
        `${entryPath}.triggeredBy.entryId`,
        `triggered-by entry "${triggeredById}" is not in the snapshot`,
        entry.id,
      ),
    );
    return skipped(entry, type, element, issues);
  }

  if (!character) {
    issues.push(
      issue(
        'unknown-reference',
        'error',
        `entries.${entry.id}.ownerId`,
        `character ${entry.ownerId} is not in the snapshot`,
        entry.id,
      ),
    );
    return skipped(entry, type, element, issues);
  }
  if (entry.element === 0 && formula !== 'tune') {
    issues.push(
      issue(
        'unknown-element',
        'error',
        `entries.${entry.id}.element`,
        'element 0 is a non-damage row for character skills',
        entry.id,
      ),
    );
    return skipped(entry, type, element, issues);
  }
  if (element === null) {
    issues.push(
      issue(
        'unknown-element',
        'error',
        `entries.${entry.id}.element`,
        `element id ${entry.element} is not 1..6`,
        entry.id,
      ),
    );
    return skipped(entry, type, element, issues);
  }
  if (type === null) {
    issues.push(
      issue(
        'unknown-damage-type',
        'error',
        `entries.${entry.id}.damageType`,
        `damage type ${entry.damageType} has no verified mapping (12 and 14 are unsupported)`,
        entry.id,
      ),
    );
    return skipped(entry, type, element, issues);
  }
  if (!Number.isInteger(entry.hits) || entry.hits < 1) {
    issues.push(
      issue(
        'invalid-value',
        'error',
        `entries.${entry.id}.hits`,
        `hit count ${entry.hits} is not a positive integer`,
        entry.id,
      ),
    );
    return skipped(entry, type, element, issues);
  }

  const active = new Set(snapshot.conditions);
  const missingConditions = (entry.requires ?? []).filter(condition => !active.has(condition));
  if (missingConditions.length > 0) {
    issues.push(
      issue(
        'condition-unmet',
        'error',
        `entries.${entry.id}.requires`,
        `conditions not declared: ${missingConditions.join(', ')}`,
        entry.id,
      ),
    );
    return skipped(entry, type, element, issues);
  }

  const enemy =
    entry.enemyId === undefined
      ? snapshot.enemies.length === 1
        ? snapshot.enemies[0]
        : undefined
      : snapshot.enemies.find(item => item.id === entry.enemyId);
  if (!enemy) {
    issues.push(
      issue(
        'missing-input',
        'error',
        `entries.${entry.id}.enemyId`,
        entry.enemyId === undefined
          ? 'no unique enemy declared for this entry'
          : `enemy ${entry.enemyId} is not in the snapshot`,
        entry.id,
      ),
    );
    return skipped(entry, type, element, issues);
  }
  if (!Number.isFinite(enemy.level) || enemy.level < 1) {
    issues.push(
      issue('invalid-value', 'error', `enemies.${enemy.id}.level`, `enemy level ${enemy.level} is invalid`, entry.id),
    );
    return skipped(entry, type, element, issues);
  }

  const decisions = resolveEffects({
    snapshot,
    entry,
    character,
    enemy,
    effects: [...snapshot.effects, ...context.effects],
    issues,
  });
  if (issues.some(item => item.severity === 'error')) return skipped(entry, type, element, issues);

  const effectiveStats = context.stats.get(character.id) ?? character.build.stats;
  const ruleDecisions = mechanismDecisionsForEntry(context, entry);

  // A build gap on the base stat is a missing key input; a gap on any other stat is an assumption
  // that propagates to the result's completeness but does not stop an otherwise computable hit.
  const mods = sumApplied(decisions);
  const coefficient = isCoefficientFormula(formula);
  const baseStat = formula === 'effect' ? 'effectCoeff' : formula === 'tune' ? 'tuneCoeff' : entry.baseStat;
  const entryStats = statAdjustedIn(character, effectiveStats, mods, entry, issues);
  if (entryStats === undefined) return skipped(entry, type, element, issues);
  const baseValue =
    formula === 'effect'
      ? 3674 + mods.effectCoeff
      : formula === 'tune'
        ? enemy.tuneCoefficient === undefined
          ? undefined
          : enemy.tuneCoefficient + mods.tuneCoeff
        : entryStats[entry.baseStat];
  const baseGaps = character.build.gaps.filter(gap => gap.stat === baseStat && gap.certainty === 'unknown');
  if (baseValue === undefined || !Number.isFinite(baseValue)) {
    issues.push(
      issue(
        'missing-input',
        'error',
        formula === 'tune'
          ? `enemies.${enemy.id}.tuneCoefficient`
          : `characters.${character.id}.build.stats.${baseStat}`,
        `base stat ${baseStat} is not available`,
        entry.id,
      ),
    );
    return skipped(entry, type, element, issues);
  }
  if (baseGaps.length > 0) {
    for (const gap of baseGaps)
      issues.push(issue('build-gap', 'error', `characters.${character.id}.build`, gap.reason, entry.id));
    return skipped(entry, type, element, issues);
  }
  const stats = entryStats;
  const usedStats = new Set<string>(
    coefficient ? [] : [entry.baseStat, `elementDmg:${element}`, DAMAGE_TYPE_STAT[type]],
  );
  if (entry.canCrit && !coefficient) {
    usedStats.add('critRate');
    usedStats.add('critDmg');
  }
  for (const gap of character.build.gaps) {
    if (gap.certainty !== 'assumption') continue;
    if (gap.stat !== undefined && !usedStats.has(gap.stat)) continue;
    issues.push(
      issue('build-gap', 'assumption', `characters.${character.id}.build`, `${gap.origin}: ${gap.reason}`, entry.id),
    );
  }
  if (!coefficient && character.build.limits.precision === 'display') {
    issues.push(
      issue(
        'unit-anomaly',
        'assumption',
        `characters.${character.id}.build.limits`,
        'stats come from display strings; values carry display precision',
        entry.id,
      ),
    );
  }

  const multiplierPercent = multiplierOf(entry, issues);
  if (multiplierPercent === undefined) return skipped(entry, type, element, issues);

  const baseResistance = enemy.resistance[element];
  if (baseResistance === undefined || !Number.isFinite(baseResistance)) {
    issues.push(
      issue(
        'missing-input',
        'error',
        `enemies.${enemy.id}.resistance.${element}`,
        `resistance for ${element} is not declared`,
        entry.id,
      ),
    );
    return skipped(entry, type, element, issues);
  }

  const effectiveResistance = baseResistance - mods.resistanceReduction - mods.resistancePenetration;
  if (legacy(snapshot)) {
    if (mods.defenseReduction < 0 || mods.defenseReduction > 100)
      issues.push(
        issue('invalid-value', 'error', entryPath, 'legacy defense reduction must be within 0..100%', entry.id),
      );
    if (effectiveResistance < 0 || effectiveResistance > 80)
      issues.push(
        issue(
          'resistance-out-of-range',
          'error',
          `enemies.${enemy.id}.resistance`,
          'legacy kernel requires 0..80% resistance',
          entry.id,
        ),
      );
    if (decisions.filter(x => x.decision.applied && x.effect.kind === 'defenseReduction').length > 1)
      issues.push(
        issue(
          'duplicate-defense-reduction',
          'error',
          entryPath,
          'legacy kernel does not stack defense reduction',
          entry.id,
        ),
      );
    if (issues.some(item => item.severity === 'error')) return skipped(entry, type, element, issues);
  }
  const resistanceZone = zoneForResistance(effectiveResistance);
  const multiplier = (multiplierPercent + mods.multiplierAdd) * (1 + mods.multiplierBoost / 100);
  if (!Number.isFinite(multiplier) || multiplier < 0) {
    issues.push(
      issue(
        'invalid-multiplier',
        'error',
        `entries.${entry.id}.multiplier`,
        `resolved multiplier ${multiplier} is invalid`,
        entry.id,
      ),
    );
    return skipped(entry, type, element, issues);
  }

  const panelBonus = coefficient || element === 'physical' ? 0 : resolveCharacterStatsBonus(stats, element, type);
  const damageBonus = 1 + (panelBonus + mods.damageBonus) / 100;
  const amplify = 1 + mods.damageAmplify / 100;
  // Penetration is stored as a signed adjustment to enemy damage reduction.
  const reduction = (enemy.dmgReduction ?? 0) + mods.enemyDamageReduction + mods.damageReductionPenetration;
  const vulnerability = Math.max(0, 1 + (mods.vulnerability - reduction) / 100);
  const characterTerm = 800 + 8 * character.level;
  const enemyDefense = 800 + 8 * (enemy.level - 1);
  const effectiveDefense = Math.max(
    0,
    enemyDefense * (1 - mods.defenseReduction / 100) * (1 - mods.ignoreDefense / 100),
  );
  const defense = Math.max(0.01, characterTerm / (characterTerm + effectiveDefense));
  const boost = (formula === 'effect' ? 0 : (stats.breakBonus ?? 0)) + mods.tuneBreakBoost;
  if (
    (formula === 'tune' || (formula !== 'effect' && mods.tuneStrainLayer !== 0)) &&
    stats.breakBonus === undefined &&
    !decisions.some(d => d.decision.applied && d.effect.kind === 'tuneBreakBoost')
  ) {
    issues.push(
      issue(
        'missing-input',
        'assumption',
        `characters.${character.id}.build.stats.breakBonus`,
        'Tune Break Boost missing, assuming 0',
        entry.id,
      ),
    );
  }
  const tuneStrain = 1 + 0.0012 * boost * mods.tuneStrainLayer;
  const tuneBreak = coefficient ? 1 + boost / 100 : 1;
  const unison = 1 + 0.03 * mods.unisonBoonLayer;
  const finalMultiplier = 1 + mods.finalMultiplier / 100;
  const specialMultiplier = (1 + mods.specialBonus / 100) * mods.specialMultiplier;
  const scaled = (baseValue * multiplier) / 100;
  const damageBase = formula === 'effect' ? Math.round(scaled) : scaled;

  const trace: TraceStep[] = [
    {
      step: 'multiplier',
      value: multiplierPercent,
      unit: 'percent',
      detail: 'resolved from the frozen rate table or a manual value',
    },
    { step: 'base', value: damageBase, unit: 'points', detail: `${baseStat} ${baseValue} x ${multiplier}%` },
    {
      step: 'damage-bonus',
      value: damageBonus,
      unit: 'coefficient',
      detail: `panel ${panelBonus.toFixed(2)}pp + effects ${mods.damageBonus.toFixed(2)}pp`,
    },
    { step: 'amplify', value: amplify, unit: 'coefficient' },
    { step: 'vulnerability', value: vulnerability, unit: 'coefficient' },
    {
      step: 'resistance',
      value: resistanceZone,
      unit: 'coefficient',
      detail: `effective ${effectiveResistance.toFixed(4)}%`,
    },
    {
      step: 'defense',
      value: defense,
      unit: 'coefficient',
      detail: `character ${characterTerm} / enemy ${effectiveDefense.toFixed(2)}`,
    },
  ];

  const zones: DamageZones = {
    damageBonus,
    amplify,
    vulnerability,
    resistance: resistanceZone,
    defense,
    tuneStrain,
    tuneBreak,
    unison,
    finalMultiplier,
    specialMultiplier,
  };
  for (const step of ['tuneStrain', 'tuneBreak', 'unison', 'finalMultiplier', 'specialMultiplier'] as const) {
    trace.push({ step, value: zones[step], unit: 'coefficient' });
  }
  const raw =
    damageBase *
    damageBonus *
    amplify *
    vulnerability *
    resistanceZone *
    defense *
    tuneStrain *
    tuneBreak *
    unison *
    finalMultiplier *
    specialMultiplier;
  if (
    !Number.isFinite(raw) ||
    damageBase < 0 ||
    mods.tuneStrainLayer < 0 ||
    mods.unisonBoonLayer < 0 ||
    Object.values(zones).some(v => v < 0)
  ) {
    issues.push(
      issue('invalid-value', 'error', entryPath, 'invalid damage coefficient, layer count or multiplier', entry.id),
    );
    return skipped(entry, type, element, issues);
  }
  trace.push({ step: 'raw-per-hit', value: raw, unit: 'points' });

  let critRate: number | undefined;
  let critDmg: number | undefined;
  if (entry.canCrit) {
    critRate = coefficient ? 0 : stats.critRate;
    critDmg = coefficient ? 100 : stats.critDmg;
    if (critRate === undefined || !Number.isFinite(critRate)) {
      issues.push(
        issue(
          'missing-input',
          'error',
          `characters.${character.id}.build.stats.critRate`,
          'crit rate is not available',
          entry.id,
        ),
      );
      return skipped(entry, type, element, issues);
    }
    if (critDmg === undefined || !Number.isFinite(critDmg)) {
      issues.push(
        issue(
          'missing-input',
          'error',
          `characters.${character.id}.build.stats.critDmg`,
          'crit damage is not available',
          entry.id,
        ),
      );
      return skipped(entry, type, element, issues);
    }
    critRate = Math.min(100, Math.max(0, critRate + mods.critRateBonus));
    critDmg += mods.critDamageBonus;
    trace.push({ step: 'crit-rate', value: critRate, unit: 'percent', detail: 'clamped to 0..100' });
    trace.push({
      step: 'crit-damage',
      value: critDmg,
      unit: 'percent',
      ...(mods.critDamageBonus === 0 ? {} : { detail: `rule crit-damage +${mods.critDamageBonus}pp` }),
    });
  }

  // Ruleset 1 weights the rounded per-hit outcomes. In-game rounding order remains unverified.
  const nonCrit = Math.round(raw);
  const crit = critDmg === undefined ? null : Math.round((raw * critDmg) / 100);
  const expectedPerHit =
    crit === null || critRate === undefined ? nonCrit : (1 - critRate / 100) * nonCrit + (critRate / 100) * crit;
  trace.push({ step: 'non-crit', value: nonCrit, unit: 'points' });
  if (crit !== null) trace.push({ step: 'crit', value: crit, unit: 'points' });
  trace.push({
    step: 'expected-per-hit',
    value: expectedPerHit,
    unit: 'points',
    detail: 'weighted from rounded endpoints, not rounded',
  });

  const skill: DamageResult['skill'] = { type: entry.skill.type };
  if (entry.skill.name !== undefined) skill.name = entry.skill.name;
  if (entry.skill.id !== undefined) skill.id = entry.skill.id;
  const result: DamageResult = {
    entryId: entry.id,
    ownerId: entry.ownerId,
    turnId: entry.turnId,
    skill,
    element,
    damageType: type,
    formula: entry.formula,
    status: 'computed',
    hits: entry.hits,
    baseStat,
    baseValue,
    multiplierPercent,
    zones,
    perHit: { raw, nonCrit, crit, expected: expectedPerHit },
    total: {
      nonCrit: nonCrit * entry.hits,
      crit: crit === null ? null : crit * entry.hits,
      expected: expectedPerHit * entry.hits,
    },
    trace,
    effects: decisions.map(item => item.decision),
    ...(ruleDecisions.length === 0 ? {} : { mechanisms: ruleDecisions }),
    issues,
  };
  if (formula === 'tune' && snapshot.ruleset.version !== '1') {
    result.tuneKind = entry.tuneKind ?? (entry.element === 0 ? 'execution' : 'response');
  }
  if (entry.source !== undefined) result.source = entry.source;
  if (entry.triggeredBy !== undefined) result.triggeredBy = entry.triggeredBy;
  if (multiplierPercent !== undefined && entry.multiplier.kind === 'rate_lv')
    result.skillLevel = entry.multiplier.index + 1;

  // Settlement-identical hits may merge; anything that changes a zone or the label goes into the key.
  const applied = decisions
    .filter(item => item.decision.applied)
    .map(item => `${item.decision.effectId}:${item.decision.kind}:${item.decision.value}`)
    .sort();
  result.mergeKey = [
    entry.ownerId,
    entry.turnId,
    skillReference(entry.skill).key,
    element,
    type,
    result.tuneKind ?? entry.formula,
    entry.baseStat,
    entry.canCrit ? 'crit' : 'no-crit',
    multiplierPercent,
    enemy.id,
    applied.join(','),
    ruleDecisions
      .filter(item => item.applied)
      .map(item => `${item.instanceId}:${item.operationId}:${item.value}`)
      .sort()
      .join(','),
  ].join('|');
  return result;
}

/** Settle every entry in snapshot order. Skipped entries stay in the report with their reasons. */
export function settleSnapshot(
  snapshot: CombatSnapshot,
  mechanismContext?: MechanismSettlementContext,
  knownEntryIds?: ReadonlySet<string>,
): DamageResult[] {
  const context = mechanismContext ?? resolveMechanismPlan(snapshot);
  const entries = Array.isArray(snapshot.entries) ? snapshot.entries : [];
  return entries.map((entry, index) => {
    try {
      if (!entry || typeof entry !== 'object') throw new Error(`entries[${index}] is not an object`);
      return settleEntry(snapshot, entry, context, knownEntryIds);
    } catch (error) {
      return unreadableEntry(entry, index, error);
    }
  });
}
