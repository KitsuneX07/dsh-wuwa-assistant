// Settle a schema-3 combat plan by expanding it and reusing the stage-2 entry kernel.
//
// Each round is settled with its own mechanism parameters so a one-round override cannot leak into
// another round or into the template. Background hits are settled once, on their declared round.

import type {
  CombatIssue,
  CombatPlan,
  CombatReport,
  CombatRound,
  CombatSnapshot,
  CombatSummary,
  DamageResult,
  MechanismInstance,
  MechanismPlan,
  RotationHitView,
  RotationReport,
  RotationRoundView,
  RotationStepView,
} from '../../shared/combat/contracts.ts';
import { classifyPlacement, expandCombatPlan, planAssumptions } from '../../shared/combat/plan.ts';
import type { PlanExpansion } from '../../shared/combat/plan.ts';
import { evaluateMechanismEvents } from '../../shared/combat/events.ts';
import type { MechanismEventHit } from '../../shared/combat/events.ts';
import { auditMechanismPlan, resolveMechanismPlan } from './mechanisms.ts';
import type { MechanismSettlementOptions } from './mechanisms.ts';
import { blockedReport, emptySummary, reportFromResults } from './report.ts';
import { createSnapshot } from './snapshot.ts';
import type { SnapshotDraft, SnapshotResult } from './snapshot.ts';
import { settleSnapshot } from './settle.ts';

function issue(
  code: CombatIssue['code'],
  severity: CombatIssue['severity'],
  path: string,
  detail: string,
): CombatIssue {
  return { code, severity, path, detail };
}

function take(results: DamageResult[]): CombatSummary {
  const summary = emptySummary();
  for (const result of results) {
    summary.entries += 1;
    if (result.status !== 'computed' || !result.total) {
      summary.skipped += 1;
      continue;
    }
    summary.computed += 1;
    summary.hits += result.hits;
    summary.nonCrit += result.total.nonCrit;
    summary.crit += result.total.crit ?? 0;
    summary.expected += result.total.expected;
  }
  return summary;
}

interface RoundMechanisms {
  plan?: MechanismPlan;
  eventCoverage: ReadonlyMap<string, ReadonlyMap<string, MechanismEventHit>>;
  eventActive: Set<string>;
}

function isEventDriven(instance: MechanismInstance, options: MechanismSettlementOptions = {}): boolean {
  return (
    instance.coverageMode === 'ideal-flow' &&
    !(instance.condition?.status === 'confirmed' && instance.condition.basis === 'player') &&
    !options.assumeActive?.has(instance.id)
  );
}

function remapSelection(ids: string[], roundId: string, entries: CombatSnapshot['entries']): string[] {
  return ids.flatMap(id =>
    entries
      .filter(entry => entry.turnId === roundId && (entry.attribution?.localHitId === id || entry.id === id))
      .map(entry => entry.id),
  );
}

function mechanismsForRound(
  plan: MechanismPlan | undefined,
  round: CombatRound,
  entries: CombatSnapshot['entries'],
  options: MechanismSettlementOptions = {},
  eventHits: readonly MechanismEventHit[] = [],
  inactive: ReadonlySet<string> = new Set(),
): RoundMechanisms {
  const eventCoverage = new Map<string, ReadonlyMap<string, MechanismEventHit>>();
  const eventActive = new Set<string>();
  if (!plan) return { eventCoverage, eventActive };
  const instances = plan.instances.map(instance => {
    const clone = structuredClone(instance);
    clone.id = `${round.id}::${instance.id}`;
    const settlement = options.overrides?.get(instance.id);
    if (settlement?.parameters) clone.parameters = { ...clone.parameters, ...settlement.parameters };
    const override = round.mechanismOverrides?.find(item => item.instanceId === instance.id);
    if (override?.parameters) clone.parameters = { ...clone.parameters, ...override.parameters };
    if (isEventDriven(instance, options)) {
      const selections = [instance.selectedEntryIds, settlement?.selectedEntryIds, override?.hitIds].filter(
        (ids): ids is string[] => ids !== undefined,
      );
      let selected: string[] | undefined;
      if (selections.length > 0) {
        selected = remapSelection(selections[0] ?? [], round.id, entries);
        for (const ids of selections.slice(1)) {
          const allowed = new Set(remapSelection(ids, round.id, entries));
          selected = selected.filter(id => allowed.has(id));
        }
        selected = [...new Set(selected)];
        if (selected.length === 0) clone.enabled = false;
        else clone.selectedEntryIds = selected;
      }
      const allowed = selected === undefined ? undefined : new Set(selected);
      const hits = new Map<string, MechanismEventHit>();
      for (const hit of eventHits) {
        if (hit.instanceId !== instance.id || hit.roundId !== round.id || (allowed && !allowed.has(hit.entryId)))
          continue;
        hits.set(hit.entryId, {
          ...hit,
          parameters: { ...hit.parameters, ...settlement?.parameters, ...override?.parameters },
        });
      }
      if (hits.size > 0 && clone.enabled !== false && !inactive.has(instance.id)) {
        eventCoverage.set(clone.id, hits);
        eventActive.add(clone.id);
      } else {
        clone.enabled = false;
      }
      return clone;
    }
    const hasSettlementSelection = settlement?.selectedEntryIds !== undefined;
    const hasRoundSelection = override?.hitIds !== undefined;
    const selected = hasRoundSelection
      ? override?.hitIds
      : hasSettlementSelection
        ? settlement?.selectedEntryIds
        : instance.selectedEntryIds;
    if (hasRoundSelection || hasSettlementSelection) {
      if (selected !== undefined && selected.length > 0) {
        const remapped = selected.flatMap(id =>
          entries
            .filter(entry => entry.turnId === round.id && (entry.attribution?.localHitId === id || entry.id === id))
            .map(entry => entry.id),
        );
        if (remapped.length === 0) clone.enabled = false;
        else clone.selectedEntryIds = [...new Set(remapped)];
      } else {
        delete clone.selectedEntryIds;
      }
    } else if (selected !== undefined && selected.length > 0) {
      const remapped = remapSelection(selected, round.id, entries);
      if (remapped.length === 0) clone.enabled = false;
      else clone.selectedEntryIds = [...new Set(remapped)];
    }
    return clone;
  });
  return { plan: { ...plan, instances }, eventCoverage, eventActive };
}

function auditMechanisms(snapshot: CombatSnapshot, entries: CombatSnapshot['entries'], issues: CombatIssue[]): void {
  const instances = snapshot.mechanisms?.instances ?? [];
  for (const [index, instance] of instances.entries()) {
    for (const id of instance.selectedEntryIds ?? []) {
      const found = entries.some(entry => entry.id === id || entry.attribution?.localHitId === id);
      if (!found) {
        issues.push(
          issue(
            'unknown-reference',
            'error',
            `mechanisms.instances[${index}].selectedEntryIds`,
            `entry ${id} is not in the expanded plan`,
          ),
        );
      }
    }
  }
  for (const round of snapshot.plan?.rounds ?? []) {
    for (const [index, override] of (round.mechanismOverrides ?? []).entries()) {
      if (!instances.some(instance => instance.id === override.instanceId)) {
        issues.push(
          issue(
            'unknown-reference',
            'error',
            `plan.rounds.${round.id}.mechanismOverrides[${index}].instanceId`,
            `mechanism ${override.instanceId} is not in the snapshot`,
          ),
        );
      }
      for (const id of override.hitIds ?? []) {
        const found = entries.some(
          entry => entry.turnId === round.id && (entry.attribution?.localHitId === id || entry.id === id),
        );
        if (!found) {
          issues.push(
            issue(
              'unknown-reference',
              'error',
              `plan.rounds.${round.id}.mechanismOverrides[${index}].hitIds`,
              `hit ${id} is not on round ${round.id}`,
            ),
          );
        }
      }
    }
  }
}

function rotationOf(plan: CombatPlan, expansion: PlanExpansion, results: DamageResult[]): RotationReport {
  const byId = new Map(results.map(result => [result.entryId, result]));
  const hits: RotationHitView[] = expansion.entries.map(entry => {
    const timing = expansion.timings.find(item => item.id === entry.turnId);
    const placement = classifyPlacement(
      entry.attribution?.inWindow,
      timing,
      expansion.windowUsable,
      plan.timing.windowSeconds,
    );
    return {
      entryId: entry.id,
      settlementRoundId: entry.turnId,
      authorRoundId: entry.attribution?.authorRoundId ?? entry.turnId,
      ...(entry.attribution?.stepId === undefined ? {} : { stepId: entry.attribution.stepId }),
      background: entry.attribution?.background === true,
      placement,
      ...(byId.get(entry.id)?.total === undefined ? {} : { expected: byId.get(entry.id)?.total?.expected }),
    };
  });
  const resultsFor = (selected: RotationHitView[]): DamageResult[] =>
    selected.flatMap(hit => {
      const result = byId.get(hit.entryId);
      return result === undefined ? [] : [result];
    });
  const includedHits = hits.filter(hit => hit.placement === 'inside');
  const unresolved = hits.some(hit => hit.placement === 'unresolved');
  let dps: number | null = null;
  let dpsReason: RotationReport['dpsReason'];
  if (!expansion.windowUsable || plan.timing.windowSeconds === undefined) {
    dpsReason = plan.timing.windowSeconds === undefined ? 'duration-unknown' : 'window-invalid';
  } else if (unresolved) {
    dpsReason = 'window-boundary';
  } else {
    dps = take(resultsFor(includedHits)).expected / plan.timing.windowSeconds;
  }
  const triggerStepOf = (entryId: string): string | undefined => {
    const entry = expansion.entries.find(item => item.id === entryId);
    const triggerId = entry?.triggeredBy?.entryId;
    if (triggerId === undefined) return undefined;
    return expansion.entries.find(item => item.id === triggerId)?.attribution?.stepId;
  };
  const steps: RotationStepView[] = expansion.steps.map(step => {
    const owned = hits.filter(hit => hit.stepId === step.id);
    const triggered = hits.filter(hit => triggerStepOf(hit.entryId) === step.id);
    return {
      id: step.id,
      roundId: step.roundId,
      ...(step.templateId === undefined ? {} : { templateId: step.templateId }),
      ...(step.templateStepId === undefined ? {} : { templateStepId: step.templateStepId }),
      kind: step.kind,
      ...(step.label === undefined ? {} : { label: step.label }),
      ...(step.note === undefined ? {} : { note: step.note }),
      entryIds: owned.map(hit => hit.entryId),
      settledEntryIds: owned.filter(hit => !hit.background).map(hit => hit.entryId),
      backgroundEntryIds: owned.filter(hit => hit.background).map(hit => hit.entryId),
      triggeredEntryIds: triggered.map(hit => hit.entryId),
      triggered: take(resultsFor(triggered)),
    };
  });
  const rounds: RotationRoundView[] = plan.rounds.map(round => {
    const timing = expansion.timings.find(item => item.id === round.id);
    const settling = hits.filter(hit => hit.settlementRoundId === round.id);
    const duration = timing?.durationUsable === true ? timing.duration : undefined;
    return {
      id: round.id,
      ...(round.label === undefined ? {} : { label: round.label }),
      role: round.role,
      ...(round.templateId === undefined ? {} : { templateId: round.templateId }),
      ...(duration === undefined ? {} : { durationSeconds: duration }),
      ...(timing?.durationSource === undefined || duration === undefined
        ? {}
        : { durationSource: timing.durationSource }),
      dps: duration === undefined ? null : take(resultsFor(settling)).expected / duration,
      steps: steps.filter(step => step.roundId === round.id),
    };
  });
  return {
    planId: plan.id,
    mode: plan.mode,
    ...(plan.timing.windowSeconds === undefined ? {} : { windowSeconds: plan.timing.windowSeconds }),
    ...(plan.timing.windowSource === undefined ? {} : { windowSource: plan.timing.windowSource }),
    assumptions: planAssumptions(plan),
    team: plan.team,
    stageConditions: plan.stageConditions,
    damage: take(results),
    included: expansion.windowUsable ? take(resultsFor(includedHits)) : null,
    excluded: take(resultsFor(hits.filter(hit => hit.placement === 'outside'))),
    unresolved: take(resultsFor(hits.filter(hit => hit.placement === 'unresolved'))),
    dps,
    ...(dpsReason === undefined ? {} : { dpsReason }),
    rounds,
    steps,
    hits,
  };
}

/** Expand the plan and settle each round separately. Schema 1 and 2 snapshots never reach here. */
export function settleCombatPlan(
  snapshot: CombatSnapshot,
  priorIssues: CombatIssue[] = [],
  options: MechanismSettlementOptions = {},
): CombatReport {
  const plan = snapshot.plan;
  if (!plan) return reportFromResults(snapshot, [], priorIssues);
  const expansion = expandCombatPlan(plan, {
    characters: snapshot.characters,
    gameData: snapshot.provenance.gameData,
    characterIds: new Set(snapshot.characters.map(character => character.id)),
    enemyIds: new Set(snapshot.enemies.map(enemy => enemy.id)),
  });
  if (expansion.issues.some(item => item.code === 'state-resource' && item.severity === 'error'))
    return blockedReport(snapshot, [...priorIssues, ...expansion.issues]);
  const declared = snapshot.effects.filter(effect => effect.origin !== 'plan');
  const reporting: CombatSnapshot = {
    ...snapshot,
    entries: expansion.entries,
    effects: [...declared, ...expansion.effects],
    turns: expansion.turns,
    conditions: [...new Set([...snapshot.conditions, ...expansion.conditions])],
  };
  const issues = [...priorIssues, ...expansion.issues];
  const knownEntries = new Set(expansion.entries.map(entry => entry.id));
  for (const entry of expansion.entries) {
    const triggerId = entry.triggeredBy?.entryId;
    if (triggerId !== undefined && !knownEntries.has(triggerId)) {
      issues.push(
        issue(
          'unknown-reference',
          'error',
          `entries.${entry.id}.triggeredBy.entryId`,
          `entry ${triggerId} is not in the expanded plan`,
        ),
      );
    }
  }
  auditMechanisms(snapshot, expansion.entries, issues);
  const selectionOverrides = new Map(
    [...(options.overrides ?? [])].flatMap(([id, override]) =>
      override.selectedEntryIds === undefined ? [] : [[id, override.selectedEntryIds] as const],
    ),
  );
  const eventReport = evaluateMechanismEvents(
    plan,
    snapshot.mechanisms,
    expansion.entries,
    reporting.conditions,
    selectionOverrides,
    options.assumeActive,
    snapshot.characters,
  );
  issues.push(...eventReport.issues);
  const inactive = auditMechanismPlan(reporting, options, issues);
  const eventCoverageCounts = new Map<string, number>();
  const results: DamageResult[] = [];
  for (const round of plan.rounds) {
    const roundEntries = expansion.entries.filter(entry => entry.turnId === round.id);
    const roundMechanisms = mechanismsForRound(
      snapshot.mechanisms,
      round,
      expansion.entries,
      options,
      eventReport.hits,
      inactive,
    );
    const slice: CombatSnapshot = {
      ...reporting,
      entries: roundEntries,
      plan: undefined,
      mechanisms: roundMechanisms.plan,
    };
    const roundAssumed = new Set([...(options.assumeActive ?? []).values()].map(id => `${round.id}::${id}`));
    for (const id of roundMechanisms.eventActive) roundAssumed.add(id);
    const roundInactive = new Set([...inactive].map(id => `${round.id}::${id}`));
    const context = resolveMechanismPlan(slice, {
      ...(roundAssumed.size === 0 ? {} : { assumeActive: roundAssumed }),
      ...(roundMechanisms.eventCoverage.size === 0 ? {} : { eventCoverage: roundMechanisms.eventCoverage }),
      ...(roundInactive.size === 0 ? {} : { inactive: roundInactive }),
      skipAudit: true,
      quietStatus: true,
    });
    issues.push(...context.issues);
    const settledRound = settleSnapshot(slice, context, knownEntries);
    results.push(...settledRound);
    const settledById = new Map(settledRound.map(result => [result.entryId, result]));
    for (const [roundInstanceId, hits] of roundMechanisms.eventCoverage) {
      const instanceId = roundInstanceId.slice(`${round.id}::`.length);
      const appliedCount = [...hits.keys()].filter(entryId => {
        const result = settledById.get(entryId);
        return (
          result?.mechanisms?.some(decision => decision.instanceId === roundInstanceId && decision.applied) ||
          result?.effects.some(decision => decision.rule?.instanceId === roundInstanceId && decision.applied)
        );
      }).length;
      eventCoverageCounts.set(instanceId, (eventCoverageCounts.get(instanceId) ?? 0) + appliedCount);
    }
  }
  for (const [instanceId, count] of eventCoverageCounts) {
    const instance = snapshot.mechanisms?.instances.find(item => item.id === instanceId);
    if (count === 0 || (instance?.condition?.status === 'confirmed' && instance.condition.basis === 'player')) continue;
    const definition = snapshot.mechanisms?.definitions.find(
      item => item.id === instance?.definitionId && item.version === instance.definitionVersion,
    );
    if (!definition) continue;
    issues.push(
      issue(
        'mechanism-condition',
        'assumption',
        `mechanisms.instances.${instanceId}.events`,
        definition.timing
          ? `${definition.name} 按有序步骤事件推导理想流程，计入 ${count} 个范围内条目；${definition.timing.durationSeconds} 秒只作资料与诊断，不裁剪覆盖`
          : `${definition.name} 按动作账本逐击读取，计入 ${count} 个范围内条目`,
      ),
    );
  }
  const report = reportFromResults(reporting, results, issues);
  report.turns = plan.rounds.map(round => ({
    key: round.id,
    label: round.label ?? round.id,
    summary: take(results.filter(result => result.turnId === round.id)),
  }));
  const turnSum = report.turns.reduce((sum, turn) => sum + turn.summary.expected, 0);
  report.reconciliation = {
    globalExpected: report.totals.expected,
    turnSumExpected: turnSum,
    matches: Math.abs(report.totals.expected - turnSum) < 1e-6,
    skippedEntries: results.filter(result => result.status !== 'computed').map(result => result.entryId),
  };
  report.rotation = rotationOf(plan, expansion, results);
  return report;
}

/** Replace the plan and rebuild the expanded snapshot. The input snapshot is not mutated. */
export function withCombatPlan(snapshot: CombatSnapshot, plan: CombatPlan): SnapshotResult {
  const retired = new Set((snapshot.plan?.stageConditions ?? []).map(condition => condition.id));
  const draft: SnapshotDraft = {
    provenance: snapshot.provenance,
    characters: snapshot.characters,
    enemies: snapshot.enemies,
    effects: snapshot.effects.filter(effect => effect.origin !== 'plan'),
    turns: snapshot.turns,
    conditions: snapshot.conditions.filter(condition => !retired.has(condition)),
    ...(snapshot.mechanisms === undefined ? {} : { mechanisms: snapshot.mechanisms }),
    kernel: snapshot.kernel,
    ruleset: snapshot.ruleset,
    schemaVersion: 3,
    plan,
  };
  return createSnapshot(draft);
}
