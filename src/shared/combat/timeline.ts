// Step-timeline coverage for declared mechanism durations.
// Durations and triggers are explicit metadata; missing time inputs are reported, never inferred.

import type { CombatIssue, CombatPlan, MechanismDefinition, MechanismPlan, PlanStep } from './contracts.ts';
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
}

export interface MechanismTimelineEntry {
  instanceId: string;
  definitionId: string;
  name: string;
  trigger?: string;
  durationSeconds: number;
  windows: MechanismTimelineWindow[];
  coveredSteps: TimelineCoveredStep[];
  /** Host views fill these from the rule's selected scope entries and timed hit window. */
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

/** Compute trigger windows for mechanism instances whose definition carries `timing`. */
export function evaluateMechanismTimeline(plan: CombatPlan, mechanismPlan?: MechanismPlan): MechanismTimelineReport {
  const issues: CombatIssue[] = [];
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
