// Contracts for the combat-plan service. The Host implements them; a later panel can call the same
// operations. Nothing here touches the filesystem or the saved personal roster.

import type {
  CombatIssue,
  CombatPlan,
  CombatPlanState,
  CompactActionTrace,
  CombatRound,
  DataSourceRef,
  EnemyState,
  MechanismAuditChange,
  MechanismCondition,
  MechanismConditionStatus,
  MechanismDefinition,
  MechanismEvidence,
  MechanismParameterSource,
  MechanismUnit,
  MechanismVerification,
  MoveHitRef,
  PlanHit,
  PlanStepState,
  TimingSource,
} from './contracts.ts';

export const COMBAT_RECORD_SCHEMA = 'dsh-wuwa-combat-record';
export const COMBAT_RECORD_VERSION = 1;

export interface CompactHit {
  areaTargets?: string[][];
  cast?: CompactActionTrace['cast'];
  enemyId?: string;
  defeat?: boolean;
  /** Declared time from round start. Different times always start separate steps. */
  atSeconds?: number;
  /** Consecutive hits with the same label and time share one step. */
  step?: string;
  status?: import('./status.ts').StatusInput;
  id: string;
  ownerId?: number;
  /**
   * Named move row from the `moves` action: `move:<characterId>:<nodeKey>:<rowKey>` or the exact row
   * label. The damage id, element, damage type and skill name come from the matched Nanoka entry.
   */
  move?: string;
  /** Segment indexes of that row; omitted means every segment, one hit each. */
  segments?: number[];
  /**
   * Use the displayed `*N` of each segment as the hit count. This is a declared assumption: the
   * display count is not a proven in-combat hit count.
   */
  displayHits?: boolean;
  /** Explicitly choose one equal-curve candidate; required when the move segment is ambiguous. */
  damageId?: string;
  skillType?: string;
  skillName?: string;
  skillId?: string;
  /** Used when there is no cached damage row. Percentage points, not ten-thousandths. */
  multiplierPercent?: number;
  hits?: number;
  canCrit?: boolean;
  element?: number;
  damageType?: number;
  baseStat?: 'atk' | 'hp' | 'def';
  formula?: PlanHit['formula'];
  tuneKind?: PlanHit['tuneKind'];
  /**
   * No-damage/state action in the ordered flow: `outro`, `intro`/`switch`, `apply` or `mode`.
   * An action-only entry needs `ownerId` and produces no damage hit of its own.
   */
  action?: 'outro' | 'intro' | 'switch' | 'apply' | 'mode';
  /** Declare the owner's resonance mode at this entry (for example `共鸣模态·集谐` or `行狮`). */
  mode?: string;
  /** Effect applied by this entry; requires an apply action and an explicit basis. */
  effect?: string;
  /** Short evidence/source statement for a declared state action (required for `apply`). */
  basis?: string;
}

/** Query contract for the read-only move map of one resonator. */
export interface MoveQuery {
  /** Resonator id or name. */
  character: number | string;
  /** Only rows of this skill name or skill type. */
  skill?: string;
  /** Only this move row id or exact row label. */
  move?: string;
  /** Drop rows that still need a decision. Defaults to true. */
  includeUnresolved?: boolean;
}

export interface RoundPatch {
  hitCounts?: Record<string, number>;
  label?: string;
  steps?: CombatRound['steps'];
  extraSteps?: CombatRound['extraSteps'];
  durationSeconds?: number;
  durationSource?: TimingSource;
  mechanismOverrides?: CombatRound['mechanismOverrides'];
}

export interface WeaponTrialInput {
  id: number;
  resonanceLevel?: number;
  /** White attack. Omitted attack is missing data, not zero. */
  attack?: number;
  secondary?: { stat: string; amount: number; unit: 'points' | 'percent' }[];
  /** A parsed passive. `not-included`, `missing` and `unparseable` are not a confirmed gain. */
  passive?: {
    status: 'applied' | 'conditional-only' | 'no-effect' | 'unparseable' | 'missing' | 'not-included';
    contributions?: { stat: string; amount: number; unit: 'points' | 'percent' }[];
    reason?: string;
  };
}

export interface EchoTrialInput {
  id: number;
  slot?: number;
  contributions: { stat: string; amount: number; unit: 'points' | 'percent' }[];
}

export interface SonataTrialInput {
  setId: number;
  pieces: number;
  decision: 'static' | 'conditional';
  contributions: { stat: string; amount: number; unit: 'points' | 'percent' }[];
}

/** One explicit, unsaved assumption of an unconfirmed mechanism condition. */
export interface MechanismAssumptionInput {
  /** Instance id, definition id, mechanism name or alias. */
  mechanism: string;
  character?: number | string;
  /** The assumed trigger/coverage text; required so the trial can show what was assumed. */
  statement: string;
  /** Optional temporary numeric parameters, keyed by player-facing name, alias or id. */
  parameters?: Record<string, number>;
  /** Optional temporary covered entry ids inside the definition scope. */
  selectedEntryIds?: string[];
}

/** An unsaved what-if. Applying it must not write the plan or the personal roster. */
export interface SkillLevelTrialInput {
  /** Skill type (e.g. 共鸣技能) or exact skill name; at least one is required. */
  type?: string;
  name?: string;
  /** Skill level 1..20; the frozen rate table length is the upper bound. */
  level: number;
}

export interface StatChangeTrialInput {
  /** atkFlat or a final percentage stat such as critRate, skillDmg or elementDmg:热熔. */
  stat: string;
  /** Additive attack points for atkFlat, percentage points otherwise. */
  amount: number;
}

export interface PanelAudit {
  characterId: number;
  status: 'matched' | 'mismatch' | 'unavailable' | 'template';
  rows: {
    stat: string;
    panel: number | null;
    rebuilt: number | null;
    delta: number | null;
    min: number;
    max: number;
  }[];
  issues: string[];
}

export interface EchoSwap {
  slot: number;
  from?: { characterId: number; slot: number };
  echo?: EchoTrialInput & { cost: number; setId: number };
  changes?: StatChangeTrialInput[];
}

export interface EquipmentAssessment {
  availability: 'equipped' | 'hypothetical' | 'unverified';
  cost: { unit: string; amount: number } | null;
  audits: PanelAudit[];
  loadouts: {
    characterId: number;
    weaponId: number | null;
    leadId: number | null;
    cost: number | null;
    tiers: { setId: number; pieces: number }[];
  }[];
}

export interface TrialSpec {
  echoSwaps?: EchoSwap[];
  weaponFrom?: number;
  cost?: { unit: string; amount: number };
  character?: number | string;
  weapon?: WeaponTrialInput | null;
  echoes?: EchoTrialInput[];
  sonataTiers?: SonataTrialInput[];
  chains?: number;
  /** Temporarily shift frozen rate_lv indices for this character's matching hits. */
  skillLevels?: SkillLevelTrialInput[];
  /** Temporary deltas applied after any equipment rebuild. */
  statChanges?: StatChangeTrialInput[];
  round?: { roundId: string } & RoundPatch;
  plan?: CombatPlan;
  /** Assume unconfirmed conditions for the alternative side only; never saves or confirms them. */
  assume?: MechanismAssumptionInput[];
}

export interface PlanMechanismView {
  id: string;
  definitionId: string;
  definitionVersion: string;
  name: string;
  verification: string;
  characterId: number;
  enabled: boolean;
  parameters: Record<string, number>;
  selectedEntryIds: string[];
  targetCharacterIds?: number[];
  condition: MechanismCondition;
  /** Present when the Host created this instance from compact ordered moves/actions. */
  origin?: 'derived';
  /** Effective active state after condition, verification and dependency checks. */
  active: boolean;
  needsReconfirmation: boolean;
  /** Concrete fields that changed since the last player confirmation. */
  changes: MechanismAuditChange[];
}

export interface MechanismAssumptionView {
  instanceId: string;
  definitionId: string;
  definitionVersion: string;
  name: string;
  characterId: number;
  /** Condition recorded on the saved plan before the trial. */
  savedCondition: import('./contracts.ts').MechanismCondition;
  /** The assumption used only in this trial; status remains unconfirmed in the saved plan. */
  statement: string;
  parameters: Record<string, number>;
  selectedEntryIds: string[];
  /** Entries the rule's scope covers in this snapshot (before any change). */
  scopeEntryIds?: string[];
  /** Entries whose settled expected damage changed in this trial. */
  affectedEntries: string[];
}

/** One player-editable parameter of a pending mechanism, as shown under the panel total. */
export interface PendingMechanismParameter {
  id: string;
  name: string;
  aliases: string[];
  unit: MechanismUnit;
  current: number;
  /** False when the plan omitted the value and settlement would fall back to the default. */
  configured: boolean;
  min: number;
  max: number;
  integer: boolean;
  source: MechanismParameterSource;
  description: string;
  sharedKey?: string;
}

/** One entry inside a pending rule's definition scope, with rotation metadata for range selection. */
export interface PendingScopeEntry {
  entryId: string;
  roundId: string;
  /** One-based position in the plan's round order, so repeated template labels stay distinct. */
  roundIndex: number;
  roundLabel?: string;
  stepId?: string;
  /** One-based position of the step inside its round. */
  stepIndex?: number;
  stepLabel?: string;
  ownerId: number;
  ownerName?: string;
  skill: { type: string; name?: string; id?: string };
  label?: string;
  damageId?: string;
  move?: MoveHitRef;
  hits: number;
  expected: number;
  multiplierPercent?: number;
  /** Move row grouping key inside one round. */
  key: string;
  moveLabel: string;
  /** One-based segment index and total segments shown for this row. */
  segment: number;
  segments: number;
  segmentLabel: string;
  /** Present for entries the rule currently reaches, before any trial adjustment. */
  covered: boolean;
}

export interface PendingMechanismGap {
  kind: 'condition' | 'parameter' | 'range' | 'selection' | 'verification' | 'unsupported' | 'chain' | 'state';
  detail: string;
  path?: string;
  parameterId?: string;
  parameterName?: string;
  min?: number;
  max?: number;
  integer?: boolean;
  unit?: MechanismUnit;
  conditionId?: string;
  chain?: number;
  currentChain?: number;
}

export interface PendingMechanismEstimate {
  comparable: boolean;
  conclusion: CombatComparison['conclusion'];
  reason?: string;
  baseline: number;
  trial: number;
  delta: number | null;
  percent: number | null;
  affectedEntries: number;
}

/** Per-variant growth comparison; each trial is applied to a clone and never saved. */
export interface GrowthRequest {
  variants: GrowthVariant[];
}

export interface PendingMechanismView {
  instanceId: string;
  definitionId: string;
  definitionVersion: string;
  name: string;
  aliases: string[];
  characterId: number;
  characterName?: string;
  verification: MechanismVerification;
  /** Condition status, with `stale` when a previous player confirmation no longer matches. */
  status: MechanismConditionStatus | 'stale';
  condition: MechanismCondition;
  changes: MechanismAuditChange[];
  source: DataSourceRef;
  evidence: MechanismEvidence;
  /** Same evidence quote with verified placeholder values from notes substituted for display. */
  evidenceReadable: string;
  assumptions: string[];
  parameters: PendingMechanismParameter[];
  /** True when the kernel allows entry-level selection (damage-effect rules only). */
  selectable: boolean;
  entrySelection?: MechanismDefinition['entrySelection'];
  selectionRequired: boolean;
  scopeEntryIds: string[];
  selectedEntryIds: string[];
  coveredEntryIds: string[];
  entries: PendingScopeEntry[];
  coverage: {
    entries: number;
    hits: number;
    expected: number;
    share: number | null;
    rounds: { id: string; index: number; label?: string; entries: number; hits: number }[];
    moves: {
      key: string;
      label: string;
      entries: number;
      hits: number;
      segments: { entryId: string; roundId: string; label: string }[];
    }[];
  };
  gaps: PendingMechanismGap[];
  estimate?: PendingMechanismEstimate;
}

/** Single-item gain preview computed from the same settlement path as `trial.assume`. */
export interface MechanismGainPreview {
  instanceId: string;
  definitionId: string;
  definitionVersion: string;
  name: string;
  characterId: number;
  savedCondition: MechanismCondition;
  statement: string;
  parameters: Record<string, number>;
  selectedEntryIds: string[];
  baseline: CombatSide;
  trial: CombatSide;
  comparable: boolean;
  conclusion: CombatComparison['conclusion'];
  reason?: string;
  delta: number | null;
  percent: number | null;
  affectedEntries: AssumptionEntryDelta[];
  gaps: { code: string; severity?: string; path?: string; detail: string }[];
}

export interface MechanismCombinationMarginal {
  /** Trial with the other selected assumptions and the same baseline, before adding this item. */
  baseline: CombatSide;
  /** Combined trial with every selected assumption. */
  trial: CombatSide;
  comparable: boolean;
  conclusion: CombatComparison['conclusion'];
  reason?: string;
  /** Absolute expected-damage change from adding this item to the rest of the combination. */
  delta: number | null;
  percent: number | null;
  affectedEntries: AssumptionEntryDelta[];
  gaps: MechanismGainPreview['gaps'];
}

export interface MechanismCombinationItem {
  instanceId: string;
  definitionId: string;
  definitionVersion: string;
  name: string;
  characterId: number;
  statement: string;
  parameters: Record<string, number>;
  selectedEntryIds: string[];
  /** Single-item gain against the shared baseline. */
  solo: MechanismGainPreview;
  /** Absolute marginal contribution when added to the rest of the selected assumptions. */
  marginal: MechanismCombinationMarginal;
}

export interface MechanismCombinationConflict {
  kind: 'duplicate' | 'shared-key' | 'dependency' | 'range' | 'conflict';
  instanceIds: string[];
  detail: string;
  sharedKey?: string;
  parameterId?: string;
  blocking: boolean;
}

export interface MechanismCombinationPreview {
  items: MechanismCombinationItem[];
  baseline: CombatSide;
  trial: CombatSide;
  comparable: boolean;
  conclusion: CombatComparison['conclusion'];
  reason?: string;
  delta: number | null;
  percent: number | null;
  affectedEntries: AssumptionEntryDelta[];
  gaps: MechanismGainPreview['gaps'];
  conflicts: MechanismCombinationConflict[];
}

export interface MechanismCandidateBlocker {
  code: 'unreviewed' | 'rejected' | 'unsupported' | 'missing-evidence' | 'invalid-parameters';
  detail?: string;
}

export interface MechanismCandidateView {
  instanceId: string;
  definitionId: string;
  definitionVersion: string;
  name: string;
  aliases: string[];
  characterId: number;
  characterName?: string;
  verification: MechanismVerification;
  condition: MechanismCondition;
  active: boolean;
  source: DataSourceRef;
  evidence: MechanismEvidence;
  evidenceReadable: string;
  assumptions: string[];
  review?: import('./contracts.ts').MechanismReview;
  unsupported?: MechanismDefinition['unsupported'];
  blockers: MechanismCandidateBlocker[];
}

export interface AssumptionEntryDelta {
  entryId: string;
  ownerId: number;
  turnId: string;
  skill: { type: string; name?: string; id?: string };
  hits: number;
  excluded: number;
  assumed: number;
  delta: number;
}

export type PlanEdit =
  | ({ op: 'round'; roundId: string } & RoundPatch)
  | { op: 'set-parameter'; mechanism: string; parameter: string; value: number; character?: number | string }
  | { op: 'select-entries'; instanceId: string; entryIds: string[] }
  | { op: 'set-targets'; instanceId: string; targetCharacterIds: number[] }
  | {
      op: 'set-condition';
      instanceId: string;
      status: MechanismConditionStatus;
      statement?: string;
      basis?: 'player' | 'agent';
    }
  | {
      op: 'add-mechanism';
      definitionId: string;
      version?: string;
      characterId: number;
      parameters?: Record<string, number>;
    }
  | { op: 'remove-mechanism'; instanceId: string }
  | { op: 'set-enabled'; instanceId: string; enabled: boolean }
  | { op: 'review'; instanceId: string; reviewer: string; accept: boolean; notes?: string }
  | { op: 'set-conditions'; conditions: string[] }
  | { op: 'set-state-model'; state: CombatPlanState | null }
  | { op: 'set-step-state'; roundId: string; stepId: string; state: PlanStepState | null }
  | { op: 'set-timing'; windowSeconds: number; windowSource: TimingSource }
  | { op: 'set-enemy'; enemy: EnemyState };

/** One-based references to earlier independent trials, never to other combinations. */
export type GrowthVariant = { label?: string } & (
  | { trial: TrialSpec; combine?: never }
  | { combine: number[]; trial?: never }
);

export interface GrowthAssessment {
  equipment?: EquipmentAssessment;
  advice:
    | 'exclude'
    | 'compare-scenarios'
    | 'report-only'
    | 'sole-eligible-no-priority'
    | 'conditional-ranking'
    | 'ranking';
  scope: 'unavailable' | 'modeled-only' | 'fixed-plan' | 'window-only';
  chains: { characterId: number; from: number | null; to: number | null; modeled: number[]; missing: number[] }[];
  status: 'comparable' | 'conditional' | 'insufficient-evidence' | 'not-comparable';
  rankable: boolean;
  reasons: string[];
  assumptions: string[];
  gaps: string[];
}

export interface GrowthMarginal {
  variant: number;
  without: number | null;
  delta: number | null;
  percent: number | null;
}

export interface GrowthComparisonRow {
  assessment: GrowthAssessment;
  rank: number | null;
  rankGroup: 'single' | 'combination';
  rankAppliesTo: 'forward-only' | null;
  eligibleCount: number;
  combination?: { marginal: GrowthMarginal[]; interaction: number | null };
  basis: CombatComparison['basis'];
  gain: CombatComparison['gain'];
  label: string;
  conclusion: CombatComparison['conclusion'];
  comparable: boolean;
  reason?: string;
  baseline: number;
  alternative: number;
  delta: number | null;
  percent: number | null;
  dps: number | null;
  windowExpected: number | null;
  differences: number;
}

export interface GrowthReport {
  rebuiltCharacterIds: number[];
  personalStale: boolean;
  planId: string;
  revision: number;
  baseline: {
    expected: number;
    dps: number | null;
    windowExpected: number | null;
    completeness: string;
  };
  characters: { characterId: number; source: 'template' | 'personal' | 'unknown' }[];
  variants: GrowthComparisonRow[];
}

export interface CombatSide {
  label: string;
  expected: number;
  nonCrit: number;
  crit: number;
  hits: number;
  computed: number;
  skipped: number;
  dps: number | null;
  dpsReason?: string;
  windowExpected: number | null;
  windowSeconds: number | null;
  characters: { id: string; label: string; expected: number; hits: number }[];
  rounds: { id: string; label: string; expected: number; hits: number; dps: number | null }[];
  completeness: string;
  missing: string[];
}

export interface CombatDifference {
  kind: 'hit' | 'state' | 'coverage' | 'duration' | 'character' | 'round' | 'enemy';
  path: string;
  detail: string;
}

export interface WindowGroupGain {
  id: string;
  label: string;
  baseline: number;
  alternative: number;
  expected: number;
  percent: number | null;
  baselineHits: number;
  alternativeHits: number;
}

export interface WindowCoverage {
  entryId: string;
  ownerId: number;
  hits: number;
  applied: string[];
}

export interface WindowEntryGain {
  entryId: string;
  ownerId: number;
  turnId: string;
  skill: AssumptionEntryDelta['skill'];
  triggeredBy?: { entryId?: string; event?: string };
  baseline: number;
  alternative: number;
  delta: number;
  baselineHits: number;
  alternativeHits: number;
  kind: 'added' | 'removed' | 'changed';
  levelChange?: {
    direction: 'upgrade' | 'downgrade';
    lower: { level: number; multiplierPercent: number };
    higher: { level: number; multiplierPercent: number };
  };
  /** Observed inputs, not independent additive contributions. */
  changes: { field: string; before: number | null; after: number | null }[];
}

export interface CombatComparison {
  basis: 'saved' | 'rebuild';
  /** True for a fixed-rotation gain and for a different rotation in the same complete window. */
  comparable: boolean;
  conclusion: 'same-rotation-gain' | 'same-window-gain' | 'not-comparable';
  reason?: string;
  baseline: CombatSide;
  alternative: CombatSide;
  /** Present for both gain conclusions. Null when the window, enemy or settlement is not safe to rank. */
  gain: {
    expected: number;
    dps: number | null;
    windowExpected: number | null;
    forward: { from: number; to: number; delta: number; percent: number | null };
    reverse: { from: number; to: number; delta: number; percent: number | null };
    coverage: {
      baseline: { entries: WindowCoverage[]; omitted: number };
      alternative: 'same-as-baseline' | { entries: WindowCoverage[]; omitted: number };
    };
    /** Breakdowns and percentage use only entries inside the comparison window. */
    percent: number | null;
    characters: WindowGroupGain[];
    rounds: WindowGroupGain[];
    entries: WindowEntryGain[];
    entriesTruncated: number;
  } | null;
  /** Concrete cast, state, coverage, character and round differences. Empty for a fixed rotation. */
  differences: CombatDifference[];
  checks: {
    hits: { match: boolean; baseline: number; alternative: number };
    states: { match: boolean; changes: string[] };
    coverage: { match: boolean; changes: string[] };
    duration: { match: boolean; baselineWindow: number | null; alternativeWindow: number | null };
  };
}

export interface ServiceFailure {
  ok: false;
  code:
    | 'not-found'
    | 'stale-revision'
    | 'conflict'
    | 'busy'
    | 'bad-data'
    | 'invalid'
    | 'missing-input'
    | 'missing-rebuild'
    | 'no-undo';
  issues: CombatIssue[];
  notices: string[];
}
