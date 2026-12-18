// Serializable contracts for the offline combat kernel.
//
// A snapshot is self-contained: after `createSnapshot` it embeds the resolved character stats, the
// frozen multipliers and every declared effect, so `settle(snapshot)` needs no database, network or
// upstream cache. Versions are separate fields on purpose:
//   - `schema` / `schemaVersion`: the shape of this file.
//   - `kernel`: the arithmetic implementation.
//   - `ruleset`: the match/rounding/completeness rules.
//   - `provenance.gameData`: the Nanoka game-data version and language.
//   - `provenance.personal`: when the personal KuroBBS capture was taken.
// Mixing a game-data version with a capture timestamp is exactly what this file prevents.

import type { DamageType, Element, Unit } from './units.ts';

export const COMBAT_SCHEMA = 'dsh-wuwa-combat-snapshot';
export const COMBAT_SCHEMA_VERSION = 2;
export const COMBAT_KERNEL_ID = 'dsh-wuwa-combat-kernel';
export const COMBAT_KERNEL_VERSION = '0.4.0';
export const COMBAT_RULESET_ID = 'dsh-wuwa-combat-rules';
export const COMBAT_RULESET_VERSION = '3';

/** Snapshot schema versions this build can read. 1 has no mechanisms; 2 adds them; 3 adds a plan. */
export const SUPPORTED_SCHEMA_VERSIONS = [1, 2, 3] as const;

/** Minimum kernel version each schema needs. A snapshot must not be settled by a kernel that would
 * ignore fields it carries. */
export const SCHEMA_KERNEL_MIN: Record<number, string> = { 1: '0.1.0', 2: '0.2.0', 3: '0.3.0' };

export const MECHANISM_SCHEMA = 'dsh-wuwa-combat-mechanisms';
export const MECHANISM_SCHEMA_VERSION = 1;

/** Kernel major versions whose snapshots and arithmetic are interchangeable. */
export const SUPPORTED_KERNEL_MAJOR = 0;
/** Ruleset versions this kernel can settle. An unknown ruleset is rejected, not coerced. */
export const SUPPORTED_RULESET_VERSIONS = ['1', '2', COMBAT_RULESET_VERSION] as const;

export type SourceKind = 'nanoka' | 'kurobbs' | 'manual' | 'rule';

export interface DataSourceRef {
  kind: SourceKind;
  /** Game-data version for `nanoka`; never a capture time. */
  version?: string;
  lang?: string;
  /** Capture time for personal data, or fetch time for one upstream file. */
  fetchedAt?: string;
  /** Stable upstream identifier, e.g. `character/1102` or `skill.damage/1102020011`. */
  ref?: string;
  note?: string;
}

export interface GameDataRef extends DataSourceRef {
  kind: 'nanoka';
  version: string;
  lang: string;
}

export interface PersonalDataRef extends DataSourceRef {
  kind: 'kurobbs' | 'manual';
}

export type Confidence = 'stated' | 'assumed' | 'unknown';

/** `hp`/`atk`/`def` are final resolved rows (panel or manual mode), not scalable contributions. */
export type AbsoluteContributionStat =
  | 'hp'
  | 'atk'
  | 'def'
  | 'hpPct'
  | 'hpFlat'
  | 'atkPct'
  | 'atkFlat'
  | 'defPct'
  | 'defFlat';

export type PercentContributionStat =
  | 'critRate'
  | 'critDmg'
  | 'energyRegen'
  | 'healingBonus'
  | 'breakBonus'
  | 'offTuneRate'
  | 'allDmg'
  | 'basicDmg'
  | 'heavyDmg'
  | 'skillDmg'
  | 'liberationDmg'
  | 'introDmg'
  | 'outroDmg'
  | 'echoDmg'
  | 'atkPct'
  | 'hpPct'
  | 'defPct'
  | `elementDmg:${Element}`;

export type ContributionStat = AbsoluteContributionStat | PercentContributionStat;

/** One value that went into a character's stats, with the origin kept for tracing. */
export interface StatContribution {
  stat: ContributionStat;
  amount: number;
  unit: Unit;
  origin: string;
  confidence: Confidence;
  /** Display half-step of the source, 0 for raw values. */
  resolution?: number;
  source?: DataSourceRef;
}

/** A value the build could not obtain, or obtained only under a declared assumption. */
export interface BuildGap {
  stat?: string;
  origin: string;
  certainty: 'assumption' | 'unknown';
  reason: string;
  bounds?: { min: number; max: number };
}

export type NodeActivation = 'complete' | 'none' | 'partial' | 'unknown-codes' | 'unrecorded' | 'not-applicable';

export type WeaponPassiveStatus =
  | 'applied'
  | 'conditional-only'
  | 'unparseable'
  | 'no-effect'
  | 'missing'
  | 'not-included';

export interface BuildLimits {
  precision: 'raw' | 'display' | 'mixed';
  nodeActivation: NodeActivation;
  nodeBounds?: { min: number; max: number };
  weaponPassive?: WeaponPassiveStatus;
  echoes?: number;
  sonataTiers?: { setId: number; pieces: number; decision: 'static' | 'conditional' }[];
  notes?: string[];
}

export interface CharacterBuild {
  mode: 'panel' | 'rebuild' | 'manual';
  /** Final resolved values in kernel units: hp/atk/def are points, every other key is percent. */
  stats: Record<string, number>;
  /** White/percent/flat components of each absolute row, kept so a residual can be attributed. */
  bases?: Partial<Record<'hp' | 'atk' | 'def', { white: number; percent: number; flat: number }>>;
  contributions: StatContribution[];
  gaps: BuildGap[];
  limits: BuildLimits;
}

export interface WeaponBuildInput {
  id: number;
  /** Absent in older snapshots and when the equipped rank is unknown. */
  resonanceLevel?: number;
  /** White attack, part of the attack base rather than a percentage source. */
  attack?: number;
  secondary: StatContribution[];
  passive: {
    status: WeaponPassiveStatus;
    /** The trial explicitly declares no effect. Missing upstream text is inconclusive. */
    declaredNoEffect?: true;
    contributions: StatContribution[];
    /** Panel rows the passive wording could touch; used to attach a conditional-only assumption. */
    affectedStats: string[];
    reason?: string;
  };
}

export interface EchoBuildInput {
  id: number;
  cost?: number;
  setId?: number;
  slot?: number;
  contributions: StatContribution[];
}

export interface SonataTierBuildInput {
  setId: number;
  pieces: number;
  decision: 'static' | 'conditional';
  contributions: StatContribution[];
  desc?: string;
}

/**
 * Everything needed to rebuild one character from base + equipment without the personal panel.
 * `nodes` holds only the attribute nodes that are actually applied; `nodeState` says whether that
 * is complete, none, or unknown, so a partial tree cannot masquerade as a full one.
 */
export interface RebuildInput {
  base: { hp?: number; atk?: number; def?: number };
  /** Base rows that only exist in `stats_weakness`, already normalized to percent/points. */
  weakness?: { offTuneRate?: number; breakBonus?: number };
  element: Element;
  nodes: StatContribution[];
  nodeState: NodeActivation;
  nodeBounds?: { min: number; max: number };
  weapon: WeaponBuildInput | null;
  echoes: EchoBuildInput[];
  sonataTiers: SonataTierBuildInput[];
  sonataCatalog?: SonataTierBuildInput[];
  weaponType?: number;
}

export interface TemplateBuild {
  version: string;
  gameVersion: string;
  skillLevel: number;
  weaponName: string;
  weaponLevel: number;
  resonanceLevel: number;
  sets: string[];
  slots: { id: number; name: string; cost: number; setId: number }[];
  substats: { stat: ContributionStat; count: number; value: number }[];
}

export interface CombatCharacter {
  /** Absent on personal builds, including plans saved before templates existed. */
  template?: TemplateBuild;
  personalBuild?: { fingerprint: string; skills: { type: string; name: string; level: number }[] };
  id: number;
  name?: string;
  level: number;
  element: Element;
  build: CharacterBuild;
  /** Unlocked resonance-chain nodes, 0..6. Mechanism rules that require a chain node read this. */
  chains?: number;
  /** Present for equipment builds; lets a temporary re-equip replay the same base and nodes. */
  rebuild?: RebuildInput;
}

export const SUPPORTED_EFFECT_KINDS = [
  'damageBonus',
  'damageAmplify',
  'vulnerability',
  'resistanceReduction',
  'defenseReduction',
  'multiplierAdd',
  'multiplierBoost',
  'critDamageBonus',
  'resistancePenetration',
  'ignoreDefense',
  'enemyDamageReduction',
  'damageReductionPenetration',
  'finalMultiplier',
  'specialBonus',
  'specialMultiplier',
  'tuneBreakBoost',
  'tuneStrainLayer',
  'unisonBoonLayer',
  'effectCoeff',
  'tuneCoeff',
  'critRateBonus',
  'atkPercent',
  'atkFlat',
  'hpPercent',
  'hpFlat',
  'defPercent',
  'defFlat',
] as const;

export type SupportedEffectKind = (typeof SUPPORTED_EFFECT_KINDS)[number];
export type EffectKind = SupportedEffectKind | 'flatDamage' | 'effectDamage' | 'damageReduction';
export function effectUnit(kind: string) {
  switch (kind) {
    case 'tuneStrainLayer':
    case 'unisonBoonLayer':
      return 'layers';
    case 'effectCoeff':
    case 'tuneCoeff':
    case 'tuneBreakBoost':
    case 'atkFlat':
    case 'hpFlat':
    case 'defFlat':
      return 'points';
    default:
      return 'percent';
  }
}
export type EffectUnit = ReturnType<typeof effectUnit>;
export function isCoefficientFormula(formula: unknown): formula is 'effect' | 'tune' {
  return formula === 'effect' || formula === 'tune';
}
export function isDamageFormula(formula: unknown): formula is DamageEntry['formula'] {
  return formula === 'direct' || formula === 'triggered' || isCoefficientFormula(formula);
}
export const BOSS_TUNE_COEFFICIENT = 10027.001;

/** Physical tune hits are executions. Elemental hits default to responses unless declared additional. */
export function validTuneKind(hit: Pick<DamageEntry, 'formula' | 'element' | 'tuneKind'>): boolean {
  if (hit.tuneKind === undefined) return true;
  if (hit.formula !== 'tune') return false;
  return hit.element === 0
    ? hit.tuneKind === 'execution'
    : hit.tuneKind === 'response' || hit.tuneKind === 'additional';
}

export type EffectScope =
  | { kind: 'global' }
  | { kind: 'character'; characterId: number }
  | {
      kind: 'skill';
      characterId?: number;
      skillType?: string;
      skillTypes?: string[];
      skillId?: string;
      skillIds?: string[];
      skillName?: string;
      skillNames?: string[];
    }
  | { kind: 'entry'; entryId: string }
  | { kind: 'entries'; entryIds: string[] };

/** Each declared modifier carries the unit required by its kind. */
export interface CombatEffect {
  id: string;
  label?: string;
  kind: EffectKind | string;
  value: number;
  unit: EffectUnit;
  scope: EffectScope;
  element?: Element[];
  damageType?: DamageType[];
  damageIds?: string[];
  requires?: string[];
  condition?: string;
  source: DataSourceRef;
  /** Set when the effect was materialized from a character-mechanism rule. */
  rule?: MechanismRef;
  /** Plan expansion marks the effects it generated so a later edit can drop them. */
  origin?: 'plan' | 'declared';
}

/* ---------------------------------------------------------------------------------------------
 * Character mechanics as serializable data.
 *
 * A `MechanismDefinition` is the reusable rule: stable id + version, applicability, parameter specs,
 * the limited operation vocabulary, source and evidence. A `MechanismInstance` is one activation in
 * a plan: parameter values, the owning character and the confirmation state. Definitions are copied
 * into the snapshot so a serialized plan can be re-settled without this code library.
 * ------------------------------------------------------------------------------------------- */

export type MechanismKind =
  | 'resonance-chain'
  | 'resonance-circuit'
  | 'resonance-liberation'
  | 'outro-skill'
  | 'inherent-skill'
  | 'tune-break'
  | 'weapon'
  | 'echo'
  | 'sonata';

export type MechanismVerification = 'verified' | 'candidate' | 'rejected';

/** Player-declared inputs are editable; derived values are computed and cannot be set directly. */
export type MechanismParameterSource = 'player' | 'derived';

export type MechanismUnit = Unit | 'count';

export interface MechanismParameterSpec {
  id: string;
  /** Player-facing name used by the Agent interface; never an internal code field. */
  name: string;
  aliases?: string[];
  unit: MechanismUnit;
  min: number;
  max: number;
  integer?: boolean;
  default: number;
  source: MechanismParameterSource;
  description: string;
  /** For a derived parameter, the player-facing parameter that must be changed instead. */
  derivedFrom?: string;
  /** Plan-local shared state key; rules that read the same in-game stack count use one value. */
  sharedKey?: string;
}

/** Entry matching. Omitted fields mean `any`; an empty array also means `any`. */
export interface MechanismScope {
  characterIds?: number[];
  /** Stat modifiers reach every character in the snapshot (team buffs); damage effects stay filtered. */
  team?: boolean;
  /** Target one or more beneficiaries declared on the instance (`targetCharacterIds`). */
  selectedTargets?: boolean;
  /** A transfer to exactly one party member other than the source. */
  nextCharacter?: boolean;
  skillTypes?: string[];
  skillNames?: string[];
  skillIds?: string[];
  damageTypes?: DamageType[];
  elements?: Element[];
  entryIds?: string[];
  /** Stable Nanoka `skill.damage` IDs, matched against a frozen rate source. */
  damageIds?: string[];
}

/** Equipment source required for a rule to apply to its wearer. */
export interface MechanismEquipmentBinding {
  kind: 'weapon' | 'sonata' | 'echo';
  /** Nanoka weapon, lead echo or sonata set id. */
  id: number;
  /** Required equipped pieces for sonata rules (for example 2 or 5). */
  pieces?: number;
}

/** Optional declared activation window for a mechanism rule. */
export interface MechanismTiming {
  /** Trigger/condition id; defaults to the sole `requiresConditions` entry when omitted. */
  trigger?: string;
  durationSeconds: number;
}

export type PlanEvent =
  | { kind: 'switch'; characterId: number; origin?: 'compact' | 'derived'; traceId?: string }
  | { kind: 'cast'; characterId: number; trigger: string; origin?: 'compact' | 'derived'; traceId?: string }
  | {
      kind: 'hit';
      characterId: number;
      hitIds: string[];
      trigger?: string;
      origin?: 'compact' | 'derived';
      traceId?: string;
    }
  | { kind: 'apply'; characterId: number; effect: string; origin?: 'compact' | 'derived'; traceId?: string }
  | { kind: 'mode-change'; characterId: number; mode?: string; origin?: 'compact' | 'derived'; traceId?: string };

export interface MechanismEventTransition {
  when: { kind: 'cast'; trigger?: string } | { kind: 'hit'; trigger?: string } | { kind: 'apply'; effect?: string };
  actor?: 'owner' | 'target' | 'team' | 'any';
  changes: { parameter: string; action: 'set' | 'add' | 'consume'; value: number }[];
}

export interface MechanismEventBehavior {
  initialParameters?: Record<string, number>;
  /** A mode-specific trigger may itself declare this mode unless separate evidence is required. */
  ownerModeForTrigger?: string;
  requiresExplicitMode?: boolean;
  expiresOnOwnerModeChange?: boolean;
  expiresOnTargetSwitch?: boolean;
  /** Event-derived state ends at the authored round boundary unless the evidence says it carries farther. */
  persistsAcrossRounds?: boolean;
  /** Repeated triggers either refresh state or retain it for stacking transitions. */
  retrigger?: 'reset' | 'stack';
  /** Number of eligible output steps before this activation is consumed. */
  maxCoveredSteps?: number;
  transitions?: MechanismEventTransition[];
}

export interface MechanismEvidence {
  /** Original Nanoka clause with markup removed; never a paraphrase. */
  quote: string;
  /** Stable upstream references, e.g. `skill.damage/1306301001` or `chains.2`. */
  refs: string[];
  version: string;
  lang: string;
  fetchedAt?: string;
}

/** Numeric formulas the kernel accepts. Anything else is an unsupported mechanism. */
export type MechanismAmount =
  | { formula: 'weaponRank'; values: number[]; parameter?: string }
  | { formula: 'constant'; value: number }
  | { formula: 'perStack'; perStack: number; parameter: string }
  | { formula: 'constantPlusPerStack'; base: number; perStack: number; parameter: string }
  | { formula: 'product'; coefficient: number; parameters: string[] }
  | { formula: 'linearCap'; offset: number; perUnit: number; parameter: string; cap: number };

export type MechanismOperation =
  | {
      id: string;
      kind: 'damageEffect';
      effectKind: SupportedEffectKind;
      amount: MechanismAmount;
    }
  | {
      id: string;
      kind: 'statModifier';
      stat: PercentContributionStat;
      amount: MechanismAmount;
    }
  | {
      id: string;
      kind: 'attributeConversion';
      fromStat: 'critRate';
      toStat: 'critDmg';
      /** Surplus above this percentage-point threshold is converted. */
      threshold: number;
      perPoint: number;
      cap: number;
    };

export interface MechanismReview {
  reviewer: string;
  reviewedAt: string;
  notes?: string;
}

export interface MechanismDefinition {
  id: string;
  /** Version of this rule's semantics. An instance pins both id and version. */
  version: string;
  name: string;
  aliases: string[];
  kind: MechanismKind;
  characterIds: number[];
  characterNames: string[];
  /** Resonance-chain node this rule needs; checked against `CombatCharacter.chains`. */
  requiresChain?: number;
  /** Equipment binding checked against the wearer's rebuild input when present. */
  equipment?: MechanismEquipmentBinding;
  /** Declared trigger window used by timeline coverage reports. */
  timing?: MechanismTiming;
  /** State changes supported by ordered plan events. */
  eventBehavior?: MechanismEventBehavior;
  /** Player-declared states this rule needs. */
  requiresConditions?: string[];
  scope: MechanismScope;
  /** A multi-segment trigger can require explicit coverage even for a single eligible entry. */
  entrySelection?: 'single-when-ambiguous' | 'explicit';
  parameters: MechanismParameterSpec[];
  operations: MechanismOperation[];
  /** Groups rules that buff the same target; duplicate instances in one family conflict. */
  family: string;
  source: DataSourceRef;
  evidence: MechanismEvidence;
  assumptions: string[];
  verification: MechanismVerification;
  review?: MechanismReview;
  /** Declared but not expressible with the current operation vocabulary. */
  unsupported?: { reason: string; clause: string };
  notes?: string;
}

export type MechanismConditionStatus = 'confirmed' | 'assumed' | 'unknown';

/**
 * Trigger/coverage state for one applied rule. Rule verification and Agent edits are separate:
 * only a player-confirmed condition is counted in a new plan by default.
 */
export interface MechanismCondition {
  status: MechanismConditionStatus;
  /** What the player or Agent declared, kept so a saved plan can be traced back. */
  statement?: string;
  /** Who supplied the basis. `confirmed` requires the player; `assumed` is an Agent inference. */
  basis?: 'player' | 'agent';
  recordedAt?: string;
  /** Set only in read views when an older snapshot predates condition tracking. */
  legacy?: boolean;
}

export interface MechanismInstance {
  id: string;
  definitionId: string;
  definitionVersion: string;
  characterId: number;
  /** Explicit beneficiaries for rules whose scope uses `selectedTargets`. */
  targetCharacterIds?: number[];
  /** Player-confirmed hit entries; these are intersected with the definition's scope. */
  selectedEntryIds?: string[];
  parameters: Record<string, number>;
  verification: MechanismVerification;
  enabled: boolean;
  /** New timed instances use ordered events and ideal-flow coverage, saved for offline replay. */
  coverageMode?: 'ideal-flow';
  /** Evidence copy for plan-local candidates; verified instances keep the definition copy. */
  evidence?: MechanismEvidence;
  source: DataSourceRef;
  assumptions: string[];
  /** Trigger/coverage state. Missing on old snapshots, which are replayed as confirmed. */
  condition?: MechanismCondition;
  /** Auto-derived from ordered compact moves/actions; manual instances omit this field. */
  origin?: 'derived';
  /** Dependency digest for a player confirmation; it is never refreshed by Agent edits. */
  confirmedDependency?: string;
  confirmedAt?: string;
  review?: MechanismReview;
  notes?: string;
}

export interface MechanismSuppression {
  definitionId: string;
  version?: string;
  characterId: number;
  reason?: string;
}

export interface MechanismPlan {
  schema: typeof MECHANISM_SCHEMA;
  version: number;
  /** Definitions copied into the plan; keyed by id + version at lookup time. */
  definitions: MechanismDefinition[];
  instances: MechanismInstance[];
  /** Explicit removals that must not be resurrected by later auto-derivation. */
  suppressions?: MechanismSuppression[];
}

export interface MechanismRef {
  instanceId: string;
  definitionId: string;
  definitionVersion: string;
  verification: MechanismVerification;
}

/** One rule decision attached to a damage entry, kept for attribution. */
export interface MechanismDecision {
  instanceId: string;
  definitionId: string;
  definitionVersion: string;
  operationId: string;
  kind: MechanismOperation['kind'];
  characterId?: number;
  entryId?: string;
  applied: boolean;
  value: number;
  detail: string;
}

export interface MechanismCatalogEntry {
  definition: MechanismDefinition;
  /** Why this entry matched the query. */
  matchedBy: string[];
  /** True when the definition is already copied into the plan being queried. */
  inPlan: boolean;
  instantiated: boolean;
  parameters: MechanismParameterSpec[];
}

export interface MechanismParameterView {
  parameterId: string;
  name: string;
  aliases: string[];
  unit: MechanismUnit;
  current: number;
  allowed: { min: number; max: number };
  source: MechanismParameterSource;
  editable: boolean;
  /** Player-facing parameter to change instead, for derived values. */
  changeInstead?: string;
  affectedEntries: string[];
}

export interface DamageMechanismView {
  instanceId: string;
  definitionId: string;
  definitionVersion: string;
  name: string;
  aliases: string[];
  verification: MechanismVerification;
  source: DataSourceRef;
  selectedEntryIds: string[];
  selectionRequired: boolean;
  /** Current trigger/coverage state; old snapshots show legacy confirmed. */
  condition: MechanismCondition;
  /** True only when the rule is active and its confirmation dependency is current. */
  active: boolean;
  needsReconfirmation: boolean;
  parameters: MechanismParameterView[];
}

export interface DamageParameterInspection {
  entryId: string;
  ownerId: number;
  skill: { type: string; name?: string; id?: string };
  damageType: DamageType | null;
  element: Element | null;
  mechanisms: DamageMechanismView[];
}

export type MechanismAuditField = 'config' | 'rotation' | 'state' | 'coverage';

export interface MechanismAuditChange {
  field: MechanismAuditField;
  label: string;
  before: string;
  after: string;
}

export interface MechanismAuditEntry {
  instanceId: string;
  definitionId: string;
  name: string;
  needsReconfirmation: boolean;
  changes: MechanismAuditChange[];
}

export type MultiplierSource =
  | {
      kind: 'rate_lv';
      /** Frozen `rate_lv` array in ten-thousandths; never re-read from Nanoka after snapshotting. */
      values: number[];
      /** Index into `values` (skill level - 1). */
      index: number;
      damageId?: string;
      field?: string;
    }
  | { kind: 'manual'; percent: number }
  /** Echo skill multipliers live in `skill.param` text; the placeholder array is not a multiplier. */
  | { kind: 'echo_param'; paramText?: string };

export interface DamageEntry {
  id: string;
  label?: string;
  ownerId: number;
  turnId: string;
  /** Enemy to settle against; defaults to the only declared enemy. */
  enemyId?: string;
  skill: { type: string; name?: string; id?: string };
  formula: 'direct' | 'triggered' | 'effect' | 'tune';
  tuneKind?: 'execution' | 'response' | 'additional';
  /** For triggered damage: the entry/event that caused this independent settlement. */
  triggeredBy?: { entryId?: string; event?: string };
  /** Set when a combat plan expanded this entry. Settlement still uses `turnId` as the round. */
  attribution?: EntryAttribution;
  /** Nanoka element id 1..6. `0` is non-damage for character skills and must be rejected. */
  element: number;
  /** Nanoka `skill.damage[].type` number; mapped through DAMAGE_TYPE_BY_ID. */
  damageType: number;
  baseStat: 'atk' | 'hp' | 'def';
  multiplier: MultiplierSource;
  hits: number;
  canCrit: boolean;
  requires?: string[];
  source: DataSourceRef;
}

export interface EnemyState {
  id: string;
  label?: string;
  level: number;
  /** Per-element resistance in percentage points (10 = 10%). `physical` is accepted for `0`. */
  resistance: Partial<Record<Element | 'physical', number>>;
  dmgReduction?: number;
  tuneCoefficient?: number;
}

export interface CombatTurn {
  id: string;
  label?: string;
}

/** Where an expanded plan hit sits in the rotation. Damage is counted on `turnId` only. */
export interface EntryAttribution {
  coordination?: { seconds: number; actionId: string; beforeStep: boolean };
  target?: TargetLayers;
  heartLock?: number;
  /** Stable id of the hit inside its template or summary line, before round remapping. */
  localHitId: string;
  /** Round whose steps authored the hit. Background damage can differ from the settlement round. */
  authorRoundId: string;
  stepId?: string;
  templateId?: string;
  templateStepId?: string;
  /** Player-declared window flag. Absent means the kernel must not invent one. */
  inWindow?: boolean;
  background?: boolean;
}

export const COMBAT_PLAN_SCHEMA = 'dsh-wuwa-combat-plan';
export const COMBAT_PLAN_VERSION = 1;

export type PlanMode = 'summary' | 'steps';
export type TimingSource = 'stated' | 'measured';
export type RoundRole = 'opener' | 'cycle' | 'finisher' | 'custom';
export type PlanStepKind = 'combo' | 'event' | 'note';

export interface TeamSlot {
  id: string;
  characterId: number;
  label?: string;
}

export interface PlanAssumption {
  id: string;
  text: string;
}

export interface StageCondition {
  id: string;
  text: string;
}

/** Duration is only present when the player stated it or measured it. Nothing is inferred. */
export interface CombatTiming {
  windowSeconds?: number;
  windowSource?: TimingSource;
}

/**
 * How a plan hit was taken from a named move row on the stage-8 move map. Kept on the hit so a
 * reopened plan still shows which row and segment produced the multiplier, without re-reading Nanoka.
 */
export interface MoveHitRef {
  /** Move row id from the `moves` action: `move:<characterId>:<nodeKey>:<rowKey>`. */
  id: string;
  /** The displayed row name, e.g. `普攻·幻灭之形第二段伤害`. */
  label: string;
  /** Parent skill of the row. It distinguishes same-named rows across skills and characters. */
  skill: { type: string; name?: string; id?: string };
  /** Zero-based segment index inside the row, and how many segments the row displays. */
  segment: number;
  segments: number;
  /** Displayed `*N` for this segment. Reported only; never used as a hit count by itself. */
  displayCount: number;
  resolution: 'damage-id' | 'duplicate' | 'chosen';
  damageId: string;
  /** How `hits` was obtained: declared, taken from the display count as an assumption, or one. */
  hitCountSource: 'declared' | 'display-count' | 'single';
  /** Equal-curve ids kept when the damage id itself is not unique. */
  candidates?: string[];
}

/** One damage line inside a step or a summary. `settleRoundId` moves settlement without a second copy. */
export interface PlanHit {
  id: string;
  label?: string;
  ownerId: number;
  enemyId?: string;
  skill: DamageEntry['skill'];
  formula: DamageEntry['formula'];
  tuneKind?: DamageEntry['tuneKind'];
  triggeredBy?: { hitId?: string; event?: string };
  element: number;
  damageType: number;
  baseStat: 'atk' | 'hp' | 'def';
  multiplier: MultiplierSource;
  hits: number;
  canCrit: boolean;
  requires?: string[];
  source: DataSourceRef;
  /** Present when the hit was created from a named move row. */
  move?: MoveHitRef;
  /** Frozen alternatives for a resource-selected move. Explicit choices keep their original multiplier. */
  coreVariants?: { damageId: string; values: number[] }[];
  /** Settlement round. Defaults to the round that authors this hit. */
  settleRoundId?: string;
  /** Declared only to split a window boundary. */
  inWindow?: boolean;
}

/** Optional explicit state changes declared on one step; never inferred from skill text. */
export interface PlanStepState {
  /** Seconds from the round start; required to verify cooldown readiness. */
  atSeconds?: number;
  /** Character whose resources and cooldowns this step uses; defaults to the first hit owner. */
  characterId?: number;
  /** Resource amounts consumed by the acting character before gains. */
  spend?: Record<string, number>;
  /** Resource amounts gained by the acting character. */
  gain?: Record<string, number>;
  /** Resource amounts gained by every team member. */
  teamGain?: Record<string, number>;
  /** Cooldowns started by the acting character; reusing a still-active key is reported. */
  cooldowns?: PlanStateCooldown[];
  /** Condition/trigger ids activated at this step (matched against mechanism timing). */
  triggers?: string[];
  /** Ordered, explicit combat events. Damage hits not named here occur after these events. */
  events?: PlanEvent[];
  /** Compact move/action declarations kept so ordered events can be re-derived after edits. */
  actions?: CompactActionTrace[];
  /** Explicit notes about state that could not be derived. */
  assumptions?: string[];
}

/** One authored compact move/action entry, kept for ordered-event derivation and display. */
export interface CompactActionTrace {
  /** Enemies within Encore's 3 m field at +1.5, +3, +4.5 and optionally +6 seconds. */
  areaTargets?: string[][];
  cast?: 'basic' | 'heavy' | 'skill' | 'liberation' | 'other';
  enemyId?: string;
  defeat?: boolean;
  id: string;
  action: 'skill' | 'outro' | 'intro' | 'switch' | 'apply' | 'mode';
  characterId: number;
  mode?: string;
  effect?: string;
  basis?: string;
  moveId?: string;
  skill?: { type: string; name?: string; id?: string };
  /** Local step hit ids produced by this action (one action can expand to several segments). */
  hitIds?: string[];
}

export interface PlanStateCooldown {
  key: string;
  seconds: number;
}

export interface PlanStep {
  id: string;
  kind: PlanStepKind;
  label?: string;
  note?: string;
  hits: PlanHit[];
  inWindow?: boolean;
  state?: PlanStepState;
}

/** Explicit initial resource ledger; missing resources stay unknown instead of becoming zero. */
export interface PlanStateCharacterResources {
  characterId: number;
  resources: Record<string, number>;
}

export interface PlanStateLimit {
  resource: string;
  max: number;
}

export function tracksTargets(version: unknown): version is 'v2' | 'v3' {
  return version === 'v2' || version === 'v3';
}

export interface TargetLayers {
  enemyId: string;
  aero?: number;
  aeroMax?: number;
  heartLock?: number;
  transferred?: boolean;
}

export interface OutroAssumption {
  damageType: 7;
  canCrit: boolean;
}

export interface CombatPlanState {
  /** Nanoka 3.8 zh ordered action rules. Absent on legacy plans. */
  actionResources?: 'v1' | 'v2' | 'v3';
  /** Declares the inherent skill unlocked and the assumed basis of its 150% follow-up. */
  lingyangFollowUp?: 'per-hit-v1' | 'full-move-v1';
  coordination?: {
    version: 'v1';
    frontId: number;
    mortefi?: 'shared' | 'separate';
    zhezhi?: 0 | 1;
    suoming?: 0 | 1;
    encore?: OutroAssumption;
    xiangliYao?: OutroAssumption;
  };
  initialTargets?: TargetLayers[];
  bladeFill?: 'before' | 'after';
  initialResources?: PlanStateCharacterResources[];
  limits?: PlanStateLimit[];
  /** Explicit declarations for state the plan cannot derive. */
  assumptions?: string[];
}

export type PlanEffectScope =
  | { kind: 'global' }
  | { kind: 'round-interval'; fromRoundId: string; toRoundId: string }
  | { kind: 'step-interval'; fromStepId: string; toStepId: string; templateId?: string }
  | { kind: 'step'; stepId: string; templateId?: string }
  | { kind: 'hits'; hitIds: string[]; templateId?: string };

/** A modifier authored on a plan, template, or round. Filters apply before entry scopes are frozen. */
export interface PlanEffect {
  id: string;
  label?: string;
  kind: EffectKind | string;
  value: number;
  unit: EffectUnit;
  scope: PlanEffectScope;
  characterIds?: number[];
  damageTypes?: DamageType[];
  elements?: Element[];
  requires?: string[];
  condition?: string;
  source: DataSourceRef;
}

export interface RotationTemplate {
  id: string;
  label?: string;
  steps: PlanStep[];
  effects?: PlanEffect[];
}

export interface RoundOverride {
  stepId: string;
  hits?: PlanHit[];
  omit?: boolean;
  label?: string;
  note?: string;
  inWindow?: boolean;
  /** Replaces the step's state declaration for this round only. */
  state?: PlanStepState;
}

export interface MechanismRoundOverride {
  instanceId: string;
  parameters?: Record<string, number>;
  /** Template-local or expanded hit ids. Replaces the instance selection for this round only. */
  hitIds?: string[];
}

export interface CombatRound {
  id: string;
  label?: string;
  role: RoundRole;
  templateId?: string;
  /** Independent steps. Do not set this together with `templateId`. */
  steps?: PlanStep[];
  /** Appended after the template or independent steps. Not part of the template. */
  extraSteps?: PlanStep[];
  overrides?: RoundOverride[];
  effects?: PlanEffect[];
  durationSeconds?: number;
  durationSource?: TimingSource;
  /** Declares the whole round inside or outside the window when placement is otherwise unclear. */
  inWindow?: boolean;
  mechanismOverrides?: MechanismRoundOverride[];
}

export interface SummaryLine {
  roundId: string;
  hit: PlanHit;
}

export interface CombatPlan {
  id: string;
  schema: typeof COMBAT_PLAN_SCHEMA;
  version: number;
  mode: PlanMode;
  team: TeamSlot[];
  /** Enemy ids this plan may hit. Omit to allow every enemy on the snapshot. */
  enemyIds?: string[];
  stageConditions: StageCondition[];
  assumptions: PlanAssumption[];
  timing: CombatTiming;
  templates: RotationTemplate[];
  rounds: CombatRound[];
  effects: PlanEffect[];
  /** Frozen Nanoka liberation rows, never counted as authored casts. */
  coordinationSources?: PlanHit[];
  /** Optional declared resource/cooldown ledger inputs. */
  state?: CombatPlanState;
  /** Used only when `mode` is `summary`. Ignored in steps mode so the two cannot double count. */
  summary?: SummaryLine[];
}

export type WindowPlacement = 'inside' | 'outside' | 'unresolved' | 'unwindowed';

export interface RotationHitView {
  entryId: string;
  settlementRoundId: string;
  authorRoundId: string;
  stepId?: string;
  background: boolean;
  placement: WindowPlacement;
  expected?: number;
}

export interface RotationStepView {
  id: string;
  roundId: string;
  templateId?: string;
  templateStepId?: string;
  kind: PlanStepKind;
  label?: string;
  note?: string;
  /** Hits authored on this step, including background damage displayed here. */
  entryIds: string[];
  /** Authored here and settled on this same round. */
  settledEntryIds: string[];
  /** Authored here but settled on another round. Their damage is not added again. */
  backgroundEntryIds: string[];
  /** Hits whose trigger reference points at a hit authored on this step. */
  triggeredEntryIds: string[];
  /** Damage of `triggeredEntryIds`. A view only; round and global totals do not add it again. */
  triggered: CombatSummary;
}

export interface RotationRoundView {
  id: string;
  label?: string;
  role: RoundRole;
  templateId?: string;
  durationSeconds?: number;
  durationSource?: TimingSource;
  /** Full damage settled in this round divided by its declared duration. Null when that duration is missing. The combat window does not change it. */
  dps: number | null;
  steps: RotationStepView[];
}

export interface RotationReport {
  planId: string;
  mode: PlanMode;
  windowSeconds?: number;
  windowSource?: TimingSource;
  assumptions: PlanAssumption[];
  team: TeamSlot[];
  stageConditions: StageCondition[];
  /** Full declared rotation, including damage outside the window. */
  damage: CombatSummary;
  /** Null when no usable window was declared. */
  included: CombatSummary | null;
  excluded: CombatSummary;
  unresolved: CombatSummary;
  /** Null when the window is missing or any damage sits on an unclear boundary. */
  dps: number | null;
  dpsReason?: 'duration-unknown' | 'window-boundary' | 'window-invalid';
  rounds: RotationRoundView[];
  steps: RotationStepView[];
  hits: RotationHitView[];
}

export interface CombatSnapshot {
  schema: typeof COMBAT_SCHEMA;
  schemaVersion: number;
  kernel: { id: string; version: string };
  ruleset: { id: string; version: string };
  provenance: {
    gameData: GameDataRef;
    personal: PersonalDataRef | null;
    generatedAt: string;
  };
  characters: CombatCharacter[];
  enemies: EnemyState[];
  effects: CombatEffect[];
  entries: DamageEntry[];
  turns: CombatTurn[];
  /** Player-declared states that effects and entries can require. */
  conditions: string[];
  /** Character-mechanism rules. Present on schema 2 and 3; schema 1 snapshots omit it. */
  mechanisms?: MechanismPlan;
  /** Rotation source of truth on schema 3. Settlement re-expands it and does not trust stale entries. */
  plan?: CombatPlan;
}

export type IssueSeverity = 'error' | 'assumption' | 'info';

export type CombatIssueCode =
  | 'schema'
  | 'kernel-version'
  | 'ruleset-version'
  | 'missing-field'
  | 'invalid-value'
  | 'duplicate-id'
  | 'unknown-reference'
  | 'unknown-element'
  | 'unknown-damage-type'
  | 'unknown-stat'
  | 'unit-anomaly'
  | 'missing-input'
  | 'condition-unmet'
  | 'unsupported-effect'
  | 'resistance-out-of-range'
  | 'duplicate-defense-reduction'
  | 'multiplier-placeholder'
  | 'invalid-multiplier'
  | 'unknown-formula'
  | 'invalid-source'
  | 'turn-mismatch'
  | 'build-gap'
  | 'mechanism-unknown'
  | 'mechanism-version'
  | 'mechanism-candidate'
  | 'mechanism-unsupported'
  | 'mechanism-range'
  | 'mechanism-conflict'
  | 'mechanism-duplicate'
  | 'mechanism-chain'
  | 'mechanism-equipment'
  | 'mechanism-target'
  | 'mechanism-stale'
  | 'state-resource'
  | 'state-cooldown'
  | 'state-timing'
  | 'state-assumption'
  | 'mechanism-evidence'
  | 'mechanism-overwrite'
  | 'mechanism-derived'
  | 'mechanism-entry-selection'
  | 'mechanism-condition'
  | 'plan-duration'
  | 'plan-window';

export interface CombatIssue {
  code: CombatIssueCode;
  severity: IssueSeverity;
  /** Location inside the snapshot, e.g. `entries[2].damageType`. */
  path: string;
  detail: string;
  entryId?: string;
}

export interface EffectDecision {
  effectId: string;
  kind: string;
  value: number;
  applied: boolean;
  reason: string;
  rule?: MechanismRef;
}

/** Trace values are either measured quantities or pure coefficients (zones such as 1.70). */
export type TraceUnit = Unit | 'coefficient';

export interface TraceStep {
  step: string;
  value: number;
  unit: TraceUnit;
  detail?: string;
}

export interface DamagePerHit {
  raw: number;
  nonCrit: number;
  crit: number | null;
  expected: number;
}

export interface DamageTotal {
  nonCrit: number;
  crit: number | null;
  expected: number;
}

export interface DamageZones {
  damageBonus: number;
  amplify: number;
  vulnerability: number;
  resistance: number;
  defense: number;
  tuneStrain: number;
  tuneBreak: number;
  unison: number;
  finalMultiplier: number;
  specialMultiplier: number;
}

export interface DamageResult {
  entryId: string;
  ownerId: number;
  turnId: string;
  /** Stable skill reference kept in the result; an id is retained when the entry declares one. */
  skill: { type: string; name?: string; id?: string };
  /** Declared upstream basis for this damage entry, kept for tracing. */
  source?: DataSourceRef;
  triggeredBy?: DamageEntry['triggeredBy'];
  element: Element | 'physical' | null;
  damageType: DamageType | null;
  formula: DamageEntry['formula'] | 'invalid';
  tuneKind?: DamageEntry['tuneKind'];
  status: 'computed' | 'skipped';
  hits: number;
  baseStat: DamageEntry['baseStat'] | 'effectCoeff' | 'tuneCoeff';
  baseValue?: number;
  multiplierPercent?: number;
  zones?: DamageZones;
  perHit?: DamagePerHit;
  total?: DamageTotal;
  trace: TraceStep[];
  effects: EffectDecision[];
  /** Rule decisions (stat modifiers, conversions and damage effects) that reached this entry. */
  mechanisms?: MechanismDecision[];
  issues: CombatIssue[];
  mergeKey?: string;
  skillLevel?: number;
}

export interface CombatSummary {
  entries: number;
  computed: number;
  skipped: number;
  hits: number;
  nonCrit: number;
  crit: number;
  expected: number;
}

export interface SummaryGroup {
  key: string;
  label: string;
  summary: CombatSummary;
}

export interface MergeGroup {
  key: string;
  entryIds: string[];
  hits: number;
  nonCrit: number;
  crit: number;
  expected: number;
}

export type Completeness = 'complete' | 'estimated' | 'partial';

export interface CombatReport {
  /** True when versions or structure make the snapshot unreadable; no entry is settled. */
  blocked: boolean;
  versions: {
    schema: { id: string; version: number };
    kernel: { id: string; version: string };
    ruleset: { id: string; version: string };
    gameData: { version: string; lang: string; fetchedAt?: string };
    personal: { kind: string; capturedAt?: string } | null;
  };
  completeness: Completeness;
  totals: CombatSummary;
  turns: SummaryGroup[];
  characters: SummaryGroup[];
  skills: SummaryGroup[];
  damageTypes: SummaryGroup[];
  entries: DamageResult[];
  merges: MergeGroup[];
  issues: CombatIssue[];
  reconciliation: {
    globalExpected: number;
    turnSumExpected: number;
    matches: boolean;
    skippedEntries: string[];
  };
  /** Present only when the snapshot carries a combat plan. */
  rotation?: RotationReport;
}
