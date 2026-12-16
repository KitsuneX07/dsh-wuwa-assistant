// Step-timeline coverage for event-driven ideal flows and legacy duration windows.
// Missing events or time inputs are reported; seconds are never inferred.

import type {
  CombatCharacter,
  CombatIssue,
  CombatPlan,
  DamageEntry,
  MechanismDefinition,
  MechanismPlan,
  PlanStep,
} from './contracts.ts';
import { evaluateMechanismEvents, mechanismEventReadinessIssue } from './events.ts';
import { mechanismScopeMatchesEntry } from './mechanics.ts';
import { roundSteps } from './plan.ts';

export interface TimelineCoveredStep {
  roundId: string;
  stepId: string;
  hitIds: string[];
  absoluteSeconds?: number;
}

export interface MechanismTimelineWindow {
  triggerRoundId: string;
  triggerStepId: string;
  startSeconds?: number;
  endSeconds?: number;
  coveredSteps: TimelineCoveredStep[];
  coveredEntryIds?: string[];
}

export interface MechanismTimelineEntry {
  instanceId: string;
  definitionId: string;
  name: string;
  trigger?: string;
  durationSeconds: number;
  windows: MechanismTimelineWindow[];
  coveredSteps: TimelineCoveredStep[];
  /** Filled from the rule's selected scope entries and computed event or legacy time coverage. */
  coveredEntryIds?: string[];
  uncoveredEntryIds?: string[];
}

export interface MechanismTimelineReport {
  ok: boolean;
  issues: CombatIssue[];
  entries: MechanismTimelineEntry[];
  rounds: { roundId: string; startSeconds?: number; endSeconds?: number }[];
}

interface ClockStep {
  roundId: string;
  step: PlanStep;
  absoluteSeconds?: number;
}

function issue(
  code: CombatIssue['code'],
  severity: CombatIssue['severity'],
  path: string,
  detail: string,
): CombatIssue {
  return { code, severity, path, detail };
}

function usableDuration(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function manuallyCoveredEntries(
  plan: CombatPlan,
  instance: MechanismPlan['instances'][number],
  definition: MechanismDefinition,
  entries: readonly DamageEntry[],
): DamageEntry[] {
  const scope = definition.scope;
  const targets = scope.selectedTargets
    ? (instance.targetCharacterIds ?? [])
    : scope.team
      ? plan.team.map(slot => slot.characterId)
      : scope.characterIds?.length
        ? scope.characterIds
        : [instance.characterId];
  const selected = instance.selectedEntryIds;
  return entries.filter(entry => {
    if (!targets.includes(entry.ownerId) || !mechanismScopeMatchesEntry(scope, entry)) return false;
    if (
      selected !== undefined &&
      !selected.includes(entry.id) &&
      !selected.includes(entry.attribution?.localHitId ?? '')
    )
      return false;
    const roundSelection = plan.rounds
      .find(round => round.id === entry.turnId)
      ?.mechanismOverrides?.find(item => item.instanceId === instance.id)?.hitIds;
    return (
      roundSelection === undefined ||
      roundSelection.includes(entry.id) ||
      roundSelection.includes(entry.attribution?.localHitId ?? '')
    );
  });
}

/** Compute trigger windows for mechanism instances whose definition carries `timing`. */
export function evaluateMechanismTimeline(
  plan: CombatPlan,
  mechanismPlan?: MechanismPlan,
  damageEntries: readonly DamageEntry[] = [],
  conditions: readonly string[] = [],
  characters: readonly CombatCharacter[] = [],
): MechanismTimelineReport {
  const issues: CombatIssue[] = [];
  const eventReport = evaluateMechanismEvents(
    plan,
    mechanismPlan,
    damageEntries,
    conditions,
    new Map(),
    new Set(),
    characters,
  );
  issues.push(...eventReport.issues);
  const damageEntryById = new Map(damageEntries.map(item => [item.id, item]));
  const eligibleEventEntryIds = new Set(
    eventReport.hits
      .filter(hit => {
        const override = plan.rounds
          .find(round => round.id === hit.roundId)
          ?.mechanismOverrides?.find(item => item.instanceId === hit.instanceId);
        if (override?.hitIds === undefined) return true;
        const entry = damageEntryById.get(hit.entryId);
        return (
          entry !== undefined &&
          (override.hitIds.includes(entry.id) || override.hitIds.includes(entry.attribution?.localHitId ?? ''))
        );
      })
      .map(hit => hit.entryId),
  );
  const templates = new Map(plan.templates.map(template => [template.id, template]));
  const clockSteps: ClockStep[] = [];
  const rounds: MechanismTimelineReport['rounds'] = [];
  let roundStart: number | undefined = 0;

  for (const round of plan.rounds) {
    const duration = usableDuration(round.durationSeconds) ? round.durationSeconds : undefined;
    const end = roundStart !== undefined && duration !== undefined ? roundStart + duration : undefined;
    rounds.push({
      roundId: round.id,
      ...(roundStart === undefined ? {} : { startSeconds: roundStart }),
      ...(end === undefined ? {} : { endSeconds: end }),
    });
    const template = round.templateId === undefined ? undefined : templates.get(round.templateId);
    for (const step of roundSteps(round, template)) {
      let absoluteSeconds: number | undefined;
      const relative = step.state?.atSeconds;
      if (relative !== undefined) {
        if (typeof relative !== 'number' || !Number.isFinite(relative) || relative < 0) {
          issues.push(
            issue(
              'state-timing',
              'error',
              `plan.rounds.${round.id}.steps.${step.id}.state.atSeconds`,
              'atSeconds 必须是非负有限秒数',
            ),
          );
        } else if (roundStart !== undefined) {
          absoluteSeconds = roundStart + relative;
        }
      }
      clockSteps.push({ roundId: round.id, step, ...(absoluteSeconds === undefined ? {} : { absoluteSeconds }) });
    }
    if (roundStart !== undefined && duration !== undefined) roundStart += duration;
    else roundStart = undefined;
  }

  const definitions = new Map<string, MechanismDefinition>();
  for (const definition of mechanismPlan?.definitions ?? []) {
    definitions.set(`${definition.id}@${definition.version}`, definition);
  }

  const entries: MechanismTimelineEntry[] = [];
  for (const instance of mechanismPlan?.instances ?? []) {
    if (instance.enabled === false) continue;
    const definition = definitions.get(`${instance.definitionId}@${instance.definitionVersion}`);
    const timing = definition?.timing;
    if (!definition || !timing) continue;
    const trigger =
      timing.trigger ??
      (definition.requiresConditions !== undefined && definition.requiresConditions.length === 1
        ? definition.requiresConditions[0]
        : undefined);
    if (trigger === undefined) {
      issues.push(
        issue(
          'state-timing',
          'error',
          `mechanisms.instances.${instance.id}.timing`,
          `${definition.name} 需要 timing.trigger 或唯一的 requiresConditions 来确定触发 ID`,
        ),
      );
      entries.push({
        instanceId: instance.id,
        definitionId: definition.id,
        name: definition.name,
        durationSeconds: timing.durationSeconds,
        windows: [],
        coveredSteps: [],
      });
      continue;
    }
    const manualCoverage = instance.condition?.status === 'confirmed' && instance.condition.basis === 'player';
    const readiness = mechanismEventReadinessIssue(instance, definition, characters);
    if (readiness !== undefined) {
      const path = `mechanisms.instances.${instance.id}.events`;
      if (!issues.some(item => item.path === path))
        issues.push(issue('mechanism-condition', 'assumption', path, readiness));
      entries.push({
        instanceId: instance.id,
        definitionId: definition.id,
        name: definition.name,
        trigger,
        durationSeconds: timing.durationSeconds,
        windows: [],
        coveredSteps: [],
        coveredEntryIds: [],
      });
      continue;
    }
    const eventDriven = instance.coverageMode === 'ideal-flow' && !manualCoverage;
    if (instance.coverageMode === 'ideal-flow' && manualCoverage) {
      const covered = manuallyCoveredEntries(plan, instance, definition, damageEntries);
      const stepOrder = new Map(clockSteps.map((item, index) => [`${item.roundId}::${item.step.id}`, index]));
      const coveredByStep = new Map<string, TimelineCoveredStep>();
      for (const entry of covered) {
        const roundId = entry.attribution?.authorRoundId ?? entry.turnId;
        const stepId = entry.attribution?.stepId;
        if (!stepId) continue;
        const key = `${roundId}::${stepId}`;
        const prior = coveredByStep.get(key);
        const hitId = entry.attribution?.localHitId ?? entry.id;
        if (prior) {
          if (!prior.hitIds.includes(hitId)) prior.hitIds.push(hitId);
        } else {
          coveredByStep.set(key, { roundId, stepId, hitIds: [hitId] });
        }
      }
      const coveredSteps = [...coveredByStep.values()].sort(
        (left, right) =>
          (stepOrder.get(`${left.roundId}::${left.stepId}`) ?? Number.MAX_SAFE_INTEGER) -
          (stepOrder.get(`${right.roundId}::${right.stepId}`) ?? Number.MAX_SAFE_INTEGER),
      );
      entries.push({
        instanceId: instance.id,
        definitionId: definition.id,
        name: definition.name,
        trigger,
        durationSeconds: timing.durationSeconds,
        windows: [],
        coveredSteps,
        coveredEntryIds: covered.map(entry => entry.id),
      });
      continue;
    }
    if (eventDriven) {
      const activations = eventReport.activations.filter(
        item => item.instanceId === instance.id && item.coveredEntryIds.some(id => eligibleEventEntryIds.has(id)),
      );
      const stepOrder = new Map(clockSteps.map((item, index) => [`${item.roundId}::${item.step.id}`, index]));
      const windows = activations.map(activation => {
        const activationEntryIds = activation.coveredEntryIds.filter(entryId => eligibleEventEntryIds.has(entryId));
        const triggerStep = clockSteps.find(
          item => item.roundId === activation.triggerRoundId && item.step.id === activation.triggerStepId,
        );
        const covered = new Map<string, TimelineCoveredStep>();
        for (const entryId of activationEntryIds) {
          const damageEntry = damageEntryById.get(entryId);
          const stepId = damageEntry?.attribution?.stepId;
          const roundId = damageEntry?.turnId;
          if (!damageEntry || !stepId || !roundId) continue;
          const key = `${roundId}::${stepId}`;
          const item = clockSteps.find(candidate => candidate.roundId === roundId && candidate.step.id === stepId);
          const hitId = damageEntry.attribution?.localHitId ?? damageEntry.id;
          const prior = covered.get(key);
          if (prior) {
            if (!prior.hitIds.includes(hitId)) prior.hitIds.push(hitId);
          } else {
            covered.set(key, {
              roundId,
              stepId,
              hitIds: [hitId],
              ...(item?.absoluteSeconds === undefined ? {} : { absoluteSeconds: item.absoluteSeconds }),
            });
          }
        }
        const coveredSteps = [...covered.values()].sort(
          (left, right) =>
            (stepOrder.get(`${left.roundId}::${left.stepId}`) ?? Number.MAX_SAFE_INTEGER) -
            (stepOrder.get(`${right.roundId}::${right.stepId}`) ?? Number.MAX_SAFE_INTEGER),
        );
        return {
          triggerRoundId: activation.triggerRoundId,
          triggerStepId: activation.triggerStepId,
          ...(triggerStep?.absoluteSeconds === undefined
            ? {}
            : {
                startSeconds: triggerStep.absoluteSeconds,
                endSeconds: triggerStep.absoluteSeconds + timing.durationSeconds,
              }),
          coveredSteps,
          coveredEntryIds: activationEntryIds,
        };
      });
      const coveredMap = new Map<string, TimelineCoveredStep>();
      for (const window of windows) {
        for (const step of window.coveredSteps) coveredMap.set(`${step.roundId}::${step.stepId}`, step);
      }
      const coveredSteps = [...coveredMap.values()].sort(
        (left, right) =>
          (stepOrder.get(`${left.roundId}::${left.stepId}`) ?? Number.MAX_SAFE_INTEGER) -
          (stepOrder.get(`${right.roundId}::${right.stepId}`) ?? Number.MAX_SAFE_INTEGER),
      );
      const coveredEntryIds = [...new Set(windows.flatMap(window => window.coveredEntryIds ?? []))];
      entries.push({
        instanceId: instance.id,
        definitionId: definition.id,
        name: definition.name,
        trigger,
        durationSeconds: timing.durationSeconds,
        windows,
        coveredSteps,
        coveredEntryIds,
      });
      if (
        coveredEntryIds.length > 0 &&
        !(instance.condition?.status === 'confirmed' && instance.condition.basis === 'player')
      ) {
        issues.push(
          issue(
            'mechanism-condition',
            'assumption',
            `mechanisms.instances.${instance.id}.events`,
            `${definition.name} 按有序步骤事件推导理想流程，计入 ${coveredEntryIds.length} 个范围内条目；${timing.durationSeconds} 秒只作资料与诊断，不裁剪覆盖`,
          ),
        );
      }
      continue;
    }
    const triggerSteps = clockSteps.filter(item => item.step.state?.triggers?.includes(trigger));
    if (triggerSteps.length === 0) {
      issues.push(
        issue(
          'state-timing',
          'assumption',
          'plan.rounds',
          `${definition.name} 需要触发 ${trigger}，但计划步骤未声明该触发器`,
        ),
      );
    }
    const missingClockSteps = clockSteps.filter(
      item => item.step.state?.atSeconds !== undefined && item.absoluteSeconds === undefined,
    );
    if (triggerSteps.length > 0 && missingClockSteps.length > 0) {
      const sample = missingClockSteps
        .slice(0, 3)
        .map(item => `${item.roundId}.${item.step.id}`)
        .join(', ');
      issues.push(
        issue(
          'state-timing',
          'assumption',
          'plan.rounds',
          `${definition.name} 的覆盖窗口无法计算部分步骤时间：${sample}${missingClockSteps.length > 3 ? ' 等' : ''}`,
        ),
      );
    }
    const windows: MechanismTimelineWindow[] = [];
    const coveredMap = new Map<string, TimelineCoveredStep>();
    for (const triggerStep of triggerSteps) {
      if (triggerStep.absoluteSeconds === undefined) {
        issues.push(
          issue(
            'state-timing',
            'assumption',
            `plan.rounds.${triggerStep.roundId}.steps.${triggerStep.step.id}.state.atSeconds`,
            `${definition.name} 的触发步骤 ${triggerStep.step.id} 缺少可计算时间，无法推导覆盖窗口`,
          ),
        );
        windows.push({
          triggerRoundId: triggerStep.roundId,
          triggerStepId: triggerStep.step.id,
          coveredSteps: [],
        });
        continue;
      }
      const start = triggerStep.absoluteSeconds;
      const finish = start + timing.durationSeconds;
      const covered: TimelineCoveredStep[] = [];
      for (const candidate of clockSteps) {
        if (candidate.absoluteSeconds === undefined) continue;
        if (candidate.absoluteSeconds + 1e-9 < start || candidate.absoluteSeconds > finish + 1e-9) continue;
        const coveredStep: TimelineCoveredStep = {
          roundId: candidate.roundId,
          stepId: candidate.step.id,
          hitIds: candidate.step.hits.map(hit => hit.id),
          absoluteSeconds: candidate.absoluteSeconds,
        };
        covered.push(coveredStep);
        coveredMap.set(`${candidate.roundId}::${candidate.step.id}`, coveredStep);
      }
      windows.push({
        triggerRoundId: triggerStep.roundId,
        triggerStepId: triggerStep.step.id,
        startSeconds: start,
        endSeconds: finish,
        coveredSteps: covered,
      });
    }
    const coveredSteps = [...coveredMap.values()].sort((left, right) => {
      const timeDifference = (left.absoluteSeconds ?? 0) - (right.absoluteSeconds ?? 0);
      return timeDifference !== 0
        ? timeDifference
        : `${left.roundId}.${left.stepId}`.localeCompare(`${right.roundId}.${right.stepId}`);
    });
    entries.push({
      instanceId: instance.id,
      definitionId: definition.id,
      name: definition.name,
      trigger,
      durationSeconds: timing.durationSeconds,
      windows,
      coveredSteps,
    });
  }

  return {
    ok: !issues.some(item => item.severity === 'error'),
    issues,
    entries,
    rounds,
  };
}
