// Per-entry settlement: resolve effects for one damage entry, then apply the documented zones.
//
// The kernel settles a damage entry, not an operation and not a skill. Two entries of the same
// operation can carry different damage-type labels (Sanhua's 无明心音 has both heavy and skill
// damage), so every modifier is matched against the entry's own element and type.
//
// Unsupported input is never read as zero: an unknown damage type, a missing enemy resistance, an
// unsupported effect kind or an out-of-range effective resistance skips the entry and records the
// reason. Only entries that settle are summed into the report.

import { SUPPORTED_EFFECT_KINDS } from '../../shared/combat/contracts.ts';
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
import { DAMAGE_TYPE_BY_ID, DAMAGE_TYPE_STAT, ELEMENT_BY_ID } from '../../shared/combat/units.ts';
import type { DamageType, Element } from '../../shared/combat/units.ts';
import { mechanismDecisionsForEntry, resolveMechanismPlan } from './mechanisms.ts';
import type { MechanismSettlementContext } from './mechanisms.ts';

const SUPPORTED = new Set<string>(SUPPORTED_EFFECT_KINDS);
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
  const type = DAMAGE_TYPE_BY_ID[entry.damageType] ?? null;
  const decisions: ResolvedEffect[] = [];
  const active = new Set(snapshot.conditions);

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
    if (reason === undefined && !SUPPORTED.has(kind)) {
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
    if (reason === undefined && effect.unit !== 'percent') {
      reason = `effect unit is ${String(effect.unit)}, expected percent`;
      issues.push(issue('unit-anomaly', 'error', `effects.${effect.id}.unit`, reason, entry.id));
    }
    if (reason === undefined && !SOURCE_KINDS.has(String(effect.source?.kind))) {
      reason = `effect source kind "${String(effect.source?.kind)}" is not a declared basis`;
      issues.push(issue('invalid-source', 'error', `effects.${effect.id}.source.kind`, reason, entry.id));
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

function zoneForResistance(effectivePercent: number): number | undefined {
  // The measured public/Nanoka samples cover 0%..80%; negative resistance and >80% are reference
  // implementation branches without a verified sample and are reported as unsupported.
  if (effectivePercent < 0 || effectivePercent > 80) return undefined;
  return 1 - effectivePercent / 100;
}

interface AppliedMods {
  multiplierAdd: number;
  multiplierBoost: number;
  damageBonus: number;
  damageAmplify: number;
  vulnerability: number;
  resistanceReduction: number;
  defenseReduction: number | undefined;
  defenseEffectIds: string[];
  critDamageBonus: number;
}

function sumApplied(decisions: ResolvedEffect[]): AppliedMods {
  const mods: AppliedMods = {
    multiplierAdd: 0,
    multiplierBoost: 0,
    damageBonus: 0,
    damageAmplify: 0,
    vulnerability: 0,
    resistanceReduction: 0,
    defenseReduction: undefined,
    defenseEffectIds: [],
    critDamageBonus: 0,
  };
  for (const { effect, decision } of decisions) {
    if (!decision.applied) continue;
    const kind = decision.kind as SupportedEffectKind;
    switch (kind) {
      case 'multiplierAdd':
        mods.multiplierAdd += effect.value;
        break;
      case 'multiplierBoost':
        mods.multiplierBoost += effect.value;
        break;
      case 'damageBonus':
        mods.damageBonus += effect.value;
        break;
      case 'damageAmplify':
        mods.damageAmplify += effect.value;
        break;
      case 'vulnerability':
        mods.vulnerability += effect.value;
        break;
      case 'resistanceReduction':
        mods.resistanceReduction += effect.value;
        break;
      case 'defenseReduction':
        mods.defenseReduction = effect.value;
        mods.defenseEffectIds.push(effect.id);
        break;
      case 'critDamageBonus':
        mods.critDamageBonus += effect.value;
        break;
      default:
        break;
    }
  }
  return mods;
}

function skipped(
  entry: Partial<DamageEntry>,
  type: DamageType | null,
  element: Element | null,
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
    formula: entry.formula === 'direct' || entry.formula === 'triggered' ? entry.formula : 'invalid',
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
  const element = ELEMENT_BY_ID[entry.element] ?? null;
  const type = DAMAGE_TYPE_BY_ID[entry.damageType] ?? null;
  const entryPath = `entries.${typeof entry.id === 'string' ? entry.id : '<unknown>'}`;

  const formula = (entry as { formula?: unknown }).formula;
  if (formula !== 'direct' && formula !== 'triggered') {
    issues.push(
      issue(
        'unknown-formula',
        'error',
        `${entryPath}.formula`,
        `formula "${String(formula)}" is not direct or triggered`,
        typeof entry.id === 'string' ? entry.id : undefined,
      ),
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
  if (entry.element === 0) {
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
  const baseValue = effectiveStats[entry.baseStat];
  const baseGaps = character.build.gaps.filter(gap => gap.stat === entry.baseStat && gap.certainty === 'unknown');
  if (baseValue === undefined || !Number.isFinite(baseValue)) {
    issues.push(
      issue(
        'missing-input',
        'error',
        `characters.${character.id}.build.stats.${entry.baseStat}`,
        `base stat ${entry.baseStat} is not available`,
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
  const usedStats = new Set<string>([entry.baseStat, `elementDmg:${element}`, DAMAGE_TYPE_STAT[type]]);
  if (entry.canCrit) {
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
  if (character.build.limits.precision === 'display') {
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

  const mods = sumApplied(decisions);
  if (mods.defenseEffectIds.length > 1) {
    issues.push(
      issue(
        'duplicate-defense-reduction',
        'error',
        `entries.${entry.id}`,
        `more than one defense reduction reaches this entry (${mods.defenseEffectIds.join(', ')}); the stacking rule is not verified`,
        entry.id,
      ),
    );
    return skipped(entry, type, element, issues);
  }
  if (mods.defenseReduction !== undefined && (mods.defenseReduction < 0 || mods.defenseReduction > 100)) {
    issues.push(
      issue(
        'invalid-value',
        'error',
        `entries.${entry.id}.defenseReduction`,
        `defense reduction ${mods.defenseReduction} is outside 0..100`,
        entry.id,
      ),
    );
    return skipped(entry, type, element, issues);
  }

  const effectiveResistance = baseResistance - mods.resistanceReduction;
  const resistanceZone = zoneForResistance(effectiveResistance);
  if (resistanceZone === undefined) {
    issues.push(
      issue(
        'resistance-out-of-range',
        'error',
        `enemies.${enemy.id}.resistance.${element}`,
        `effective resistance ${effectiveResistance.toFixed(4)}% is outside the supported 0..80% band`,
        entry.id,
      ),
    );
    return skipped(entry, type, element, issues);
  }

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

  const panelBonus = resolveCharacterStatsBonus(effectiveStats, element, type);
  const damageBonus = 1 + (panelBonus + mods.damageBonus) / 100;
  const amplify = 1 + mods.damageAmplify / 100;
  const vulnerability = Math.max(0, 1 + mods.vulnerability / 100);
  const characterTerm = 800 + 8 * character.level;
  const enemyDefense = 800 + 8 * (enemy.level - 1);
  const effectiveDefense = enemyDefense * (1 - (mods.defenseReduction ?? 0) / 100);
  const defense = characterTerm / (characterTerm + effectiveDefense);

  const trace: TraceStep[] = [
    {
      step: 'multiplier',
      value: multiplierPercent,
      unit: 'percent',
      detail: 'resolved from the frozen rate table or a manual value',
    },
    { step: 'base', value: (baseValue * multiplier) / 100, unit: 'points', detail: `${entry.baseStat} x multiplier` },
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

  const raw = ((baseValue * multiplier) / 100) * damageBonus * amplify * vulnerability * resistanceZone * defense;
  trace.push({ step: 'raw-per-hit', value: raw, unit: 'points' });

  let critRate: number | undefined;
  let critDmg: number | undefined;
  if (entry.canCrit) {
    critRate = effectiveStats.critRate;
    critDmg = effectiveStats.critDmg;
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
    critRate = Math.min(100, Math.max(0, critRate));
    critDmg += mods.critDamageBonus;
    trace.push({ step: 'crit-rate', value: critRate, unit: 'percent', detail: 'clamped to 0..100' });
    trace.push({
      step: 'crit-damage',
      value: critDmg,
      unit: 'percent',
      ...(mods.critDamageBonus === 0 ? {} : { detail: `rule crit-damage +${mods.critDamageBonus}pp` }),
    });
  }

  // Per-hit rounding is the measured convention; the expectation weights the rounded endpoints and
  // is not rounded again.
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

  const zones: DamageZones = { damageBonus, amplify, vulnerability, resistance: resistanceZone, defense };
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
    baseStat: entry.baseStat,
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
    entry.formula,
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
