import type { CombatPlan, CombatSnapshot, CombatReport, MechanismDefinition, PlanHit } from './contracts.ts';
import type {
  CombatComparison,
  MechanismAssumptionInput,
  MechanismCandidateView,
  MechanismCombinationPreview,
  MechanismGainPreview,
  PendingMechanismView,
  PlanEdit,
  PlanMechanismView,
  TrialSpec,
} from './service.ts';
import type { PlanStateReport, StepStateSuggestionReport } from './state.ts';
import type { MechanismTimelineReport } from './timeline.ts';
export const COMBAT_PATH = '/api/dsh-wuwa-assistant/combat';
export const COMBAT_TAB = 'wuthering-waves-combat';
export interface Library {
  roleKey: string;
  roster: { id: number; name: string; level?: number; ready: boolean; template: boolean }[];
  guest: boolean;
  plans: { id: string; name: string; revision: number; personalStale: boolean }[];
  trial?: { id: string; revision: number; spec: TrialSpec };
}
export interface CombatDraft {
  id?: string;
  revision?: number;
  name: string;
  team: number[];
  personalIds?: number[];
  plan: CombatPlan;
  edits: PlanEdit[];
  trials: TrialSpec[];
}
export interface EditorState {
  snapshot: CombatSnapshot;
  report: CombatReport;
  comparison?: CombatComparison;
  options?: PlanHit[];
  rules?: MechanismDefinition[];
  mechanisms?: PlanMechanismView[];
  /** Unconfirmed/assumed/stale rules concentrated under the panel total. */
  pending?: PendingMechanismView[];
  /** Unsaved single-item gain preview for the active assumption, when requested. */
  gainPreview?: MechanismGainPreview;
  /** Unsaved combined trial for multiple selected assumptions, when requested. */
  combinationPreview?: MechanismCombinationPreview;
  /** Plan-local candidate rules awaiting review or already rejected. */
  candidates?: MechanismCandidateView[];
  /** Explicit resource/cooldown ledger check for the current plan. */
  state?: PlanStateReport;
  /** Step-state declarations suggested from cached skill rows; never applied automatically. */
  stepStateSuggestions?: StepStateSuggestionReport;
  /** Ledger evaluation after hypothetically applying all step-state suggestions. */
  suggestedState?: PlanStateReport;
  /** Trigger/duration coverage windows for mechanisms with declared timing. */
  timeline?: MechanismTimelineReport;
  id?: string;
  name: string;
  revision?: number;
  stale: boolean;
  canUndo: boolean;
  history: { revision: number; at: string }[];
}
export type EditorRequest =
  | { action: 'library' }
  | { action: 'open' | 'prepare' | 'download'; id?: string; team?: number[]; personalIds?: number[] }
  | {
      action: 'preview';
      draft: CombatDraft;
      compare?: string;
      /** One temporary assumption for the single-item preview; never written by preview. */
      assume?: MechanismAssumptionInput[];
      /** One or more assumptions combined on the same baseline; never written by preview. */
      combination?: MechanismAssumptionInput[];
    }
  | { action: 'save' | 'copy'; draft: CombatDraft; compare?: string }
  | { action: 'undo' | 'refresh'; id: string; revision: number };
