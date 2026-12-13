// Contracts for the combat-plan service. The Host implements them; a later panel can call the same
// operations. Nothing here touches the filesystem or the saved personal roster.

import type { CombatIssue, CombatPlan, CombatRound, EnemyState, PlanHit, TimingSource } from './contracts.ts';

export const COMBAT_RECORD_SCHEMA = 'dsh-wuwa-combat-record';
export const COMBAT_RECORD_VERSION = 1;

export interface CompactHit {
  status?: import('./status.ts').StatusInput;
  id: string;
  ownerId?: number;
  skillType?: string;
  skillName?: string;
  skillId?: string;
  /** Nanoka `skill.damage` id. The multiplier is frozen from the cache when this is set. */
  damageId?: string;
  /** Used when there is no cached damage row. Percentage points, not ten-thousandths. */
  multiplierPercent?: number;
  hits?: number;
  canCrit?: boolean;
  element?: number;
  damageType?: number;
  baseStat?: 'atk' | 'hp' | 'def';
  formula?: PlanHit['formula'];
}

export interface RoundPatch {
  label?: string;
  steps?: CombatRound['steps'];
  extraSteps?: CombatRound['extraSteps'];
  durationSeconds?: number;
  durationSource?: TimingSource;
  mechanismOverrides?: CombatRound['mechanismOverrides'];
}

export interface WeaponTrialInput {
  id: number;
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

/** An unsaved what-if. Applying it must not write the plan or the personal roster. */
export interface TrialSpec {
  character: number | string;
  weapon?: WeaponTrialInput | null;
  echoes?: EchoTrialInput[];
  sonataTiers?: SonataTrialInput[];
  chains?: number;
  round?: { roundId: string } & RoundPatch;
  plan?: CombatPlan;
}

export type PlanEdit =
  | ({ op: 'round'; roundId: string } & RoundPatch)
  | { op: 'set-parameter'; mechanism: string; parameter: string; value: number; character?: number | string }
  | { op: 'select-entries'; instanceId: string; entryIds: string[] }
  | {
      op: 'add-mechanism';
      definitionId: string;
      version?: string;
      characterId: number;
      parameters?: Record<string, number>;
    }
  | { op: 'remove-mechanism'; instanceId: string }
  | { op: 'review'; instanceId: string; reviewer: string; accept: boolean; notes?: string }
  | { op: 'set-conditions'; conditions: string[] }
  | { op: 'set-timing'; windowSeconds: number; windowSource: TimingSource }
  | { op: 'set-enemy'; enemy: EnemyState };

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
    characters: { id: string; label: string; expected: number }[];
    rounds: { id: string; label: string; expected: number }[];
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
