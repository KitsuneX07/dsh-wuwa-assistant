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
export const COMBAT_KERNEL_VERSION = '0.2.0';
export const COMBAT_RULESET_ID = 'dsh-wuwa-combat-rules';
export const COMBAT_RULESET_VERSION = '1';

/** Snapshot schema versions this build can read: 1 is the stage-2 shape without mechanisms. */
export const SUPPORTED_SCHEMA_VERSIONS = [1, 2] as const;

/** Minimum kernel version each schema needs. Schema 2 snapshots carry mechanism rules and must not
 * be settled by a kernel that would ignore them. */
export const SCHEMA_KERNEL_MIN: Record<number, string> = { 1: '0.1.0', 2: '0.2.0' };

export const MECHANISM_SCHEMA = 'dsh-wuwa-combat-mechanisms';
export const MECHANISM_SCHEMA_VERSION = 1;

/** Kernel major versions whose snapshots and arithmetic are interchangeable. */
export const SUPPORTED_KERNEL_MAJOR = 0;
/** Ruleset versions this kernel can settle. An unknown ruleset is rejected, not coerced. */
export const SUPPORTED_RULESET_VERSIONS = ['1'] as const;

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
  /** White attack, part of the attack base rather than a percentage source. */
  attack?: number;
  secondary: StatContribution[];
  passive: {
    status: WeaponPassiveStatus;
    contributions: StatContribution[];
    /** Panel rows the passive wording could touch; used to attach a conditional-only assumption. */
    affectedStats: string[];
    reason?: string;
  };
}

export interface EchoBuildInput {
  id: number;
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
}

export interface CombatCharacter {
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

export type EffectKind =
  | 'damageBonus'
  | 'damageAmplify'
  | 'vulnerability'
  | 'resistanceReduction'
  | 'defenseReduction'
  | 'multiplierAdd'
  | 'multiplierBoost'
  | 'critDamageBonus'
  // Accepted by validation so the caller gets a reason, never settled:
  | 'resistancePenetration'
  | 'ignoreDefense'
  | 'flatDamage'
  | 'effectDamage'
  | 'finalMultiplier'
  | 'specialMultiplier'
  | 'damageReduction'
  | 'enemyDamageReduction';

export const SUPPORTED_EFFECT_KINDS = [
  'damageBonus',
  'damageAmplify',
  'vulnerability',
  'resistanceReduction',
  'defenseReduction',
  'multiplierAdd',
  'multiplierBoost',
  'critDamageBonus',
] as const satisfies readonly EffectKind[];

export type SupportedEffectKind = (typeof SUPPORTED_EFFECT_KINDS)[number];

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
  | { kind: 'entry'; entryId: string };

/** One declared modifier. `value` is always percentage points of the named kind. */
export interface CombatEffect {
  id: string;
  label?: string;
  kind: EffectKind | string;
  value: number;
  unit: 'percent';
  scope: EffectScope;
  element?: Element[];
  damageType?: DamageType[];
  damageIds?: string[];
  requires?: string[];
  condition?: string;
  source: DataSourceRef;
  /** Set when the effect was materialized from a character-mechanism rule. */
  rule?: MechanismRef;
}

/* ---------------------------------------------------------------------------------------------
 * Character mechanics as serializable data.
 *
 * A `MechanismDefinition` is the reusable rule: stable id + version, applicability, parameter specs,
 * the limited operation vocabulary, source and evidence. A `MechanismInstance` is one activation in
 * a plan: parameter values, the owning character and the confirmation state. Definitions are copied
 * into the snapshot so a serialized plan can be re-settled without this code library.
 * ------------------------------------------------------------------------------------------- */

export type MechanismKind = 'resonance-chain' | 'outro-skill' | 'inherent-skill' | 'weapon' | 'sonata';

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
  skillTypes?: string[];
  skillNames?: string[];
  skillIds?: string[];
  damageTypes?: DamageType[];
  elements?: Element[];
  entryIds?: string[];
  /** Stable Nanoka `skill.damage` IDs, matched against a frozen rate source. */
  damageIds?: string[];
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
  | { formula: 'constant'; value: number }
  | { formula: 'perStack'; perStack: number; parameter: string }
  | { formula: 'constantPlusPerStack'; base: number; perStack: number; parameter: string };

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
  /** Player-declared states this rule needs. */
  requiresConditions?: string[];
  scope: MechanismScope;
  /** A triggered rule may need one explicit hit selected from its otherwise matching scope. */
  entrySelection?: 'single-when-ambiguous';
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

export interface MechanismInstance {
  id: string;
  definitionId: string;
  definitionVersion: string;
  characterId: number;
  /** Player-confirmed hit entries; these are intersected with the definition's scope. */
  selectedEntryIds?: string[];
  parameters: Record<string, number>;
  verification: MechanismVerification;
  enabled: boolean;
  /** Evidence copy for plan-local candidates; verified instances keep the definition copy. */
  evidence?: MechanismEvidence;
  source: DataSourceRef;
  assumptions: string[];
  /** Dependency digest confirmed by the player; settlement warns when it no longer matches. */
  confirmedDependency?: string;
  confirmedAt?: string;
  review?: MechanismReview;
  notes?: string;
}

export interface MechanismPlan {
  schema: typeof MECHANISM_SCHEMA;
  version: number;
  /** Definitions copied into the plan; keyed by id + version at lookup time. */
  definitions: MechanismDefinition[];
  instances: MechanismInstance[];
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
  formula: 'direct' | 'triggered';
  /** For triggered damage: the entry/event that caused this independent settlement. */
  triggeredBy?: { entryId?: string; event?: string };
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
}

export interface CombatTurn {
  id: string;
  label?: string;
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
  /** Character-mechanism rules. Present on schema 2; schema 1 snapshots omit it. */
  mechanisms?: MechanismPlan;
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
  | 'mechanism-stale'
  | 'mechanism-evidence'
  | 'mechanism-overwrite'
  | 'mechanism-derived'
  | 'mechanism-entry-selection';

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
  element: Element | null;
  damageType: DamageType | null;
  formula: 'direct' | 'triggered' | 'invalid';
  status: 'computed' | 'skipped';
  hits: number;
  baseStat: 'atk' | 'hp' | 'def';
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
}
