import type { CombatPlan, CombatSnapshot, CombatReport, MechanismDefinition, PlanHit } from './contracts.ts';
import type { CombatComparison, PlanEdit, TrialSpec } from './service.ts';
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
  | { action: 'preview' | 'save' | 'copy'; draft: CombatDraft; compare?: string }
  | { action: 'undo' | 'refresh'; id: string; revision: number };
