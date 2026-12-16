// Public entry point for the combat kernel.

import type { CombatReport, CombatSnapshot, CombatIssue } from '../../shared/combat/contracts.ts';
import { settleCombatPlan } from './plan.ts';
import { buildReport, blockedReport } from './report.ts';
import { checkCompatibility, createSnapshot, inspectSnapshotStructure, validateSnapshot } from './snapshot.ts';
import type { SnapshotDraft } from './snapshot.ts';
import type { MechanismSettlementOptions } from './mechanisms.ts';

export * from '../../shared/combat/contracts.ts';
export * from '../../shared/combat/units.ts';
export * from '../../shared/combat/mechanics.ts';
export * from './adapters.ts';
export * from './build.ts';
export * from './report.ts';
export * from './settle.ts';
export * from './snapshot.ts';
export * from './mechanism-catalog.ts';
export * from './mechanisms.ts';
export * from '../../shared/combat/plan.ts';
export * from '../../shared/combat/events.ts';
export * from '../../shared/combat/timeline.ts';
export * from './plan.ts';

/** Validate and settle a snapshot. Blocking structure/version issues never produce damage. */
export function settle(snapshot: CombatSnapshot, options: MechanismSettlementOptions = {}): CombatReport {
  try {
    const structural = inspectSnapshotStructure(snapshot);
    if (structural.length > 0) return blockedReport(snapshot, structural);
    const compatibility = checkCompatibility(snapshot);
    if (compatibility.some(item => item.severity === 'error')) return blockedReport(snapshot, compatibility);
    if (snapshot.plan !== undefined) return settleCombatPlan(snapshot, compatibility, options);
    return buildReport(snapshot, [...compatibility, ...validateSnapshot(snapshot)], options);
  } catch (error) {
    return blockedReport(snapshot, [
      {
        code: 'schema',
        severity: 'error',
        path: 'snapshot',
        detail: error instanceof Error ? error.message : String(error),
      },
    ]);
  }
}

export type SnapshotSettlement =
  | { ok: true; snapshot: CombatSnapshot; report: CombatReport; issues: CombatIssue[] }
  | { ok: false; issues: CombatIssue[] };

/** Create a snapshot and settle it in one step, for try-outs and tests. */
export function createAndSettle(draft: SnapshotDraft): SnapshotSettlement {
  const result = createSnapshot(draft);
  if (!result.ok) return { ok: false, issues: result.issues };
  return { ok: true, snapshot: result.snapshot, report: settle(result.snapshot), issues: result.issues };
}
