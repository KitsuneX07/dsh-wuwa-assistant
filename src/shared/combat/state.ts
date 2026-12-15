// Explicit state ledger for rotation sustainability checks.
// Nothing here derives costs, gains, durations or cooldowns from game text; declarations come from
// the plan and missing inputs are reported with paths instead of being guessed as zero.

import type { CombatIssue, CombatPlan, PlanStep, PlanStepState } from './contracts.ts';
import { roundSteps } from './plan.ts';

export type SkillStateMetric = 'cooldown' | 'energyCost' | 'concertoGain';

export interface SkillStateRow {
  skillKey: string;
  skillName: string;
  skillType: string;
  metric: SkillStateMetric;
  label: string;
  value: number;
  unit: 'seconds' | 'points';
  rowKey: string;
  levelIndex: number;
  path: string;
}

export interface SkillStateProfile {
  characterId?: number;
  skillLevel: number;
  rows: SkillStateRow[];
}

export interface StepStateSuggestion {
  roundId: string;
  stepId: string;
  characterId: number;
  state: PlanStepState;
  matchedRows: SkillStateRow[];
  warnings: string[];
}

export interface StepStateSuggestionReport {
  suggestions: StepStateSuggestion[];
  warnings: string[];
}

export interface PlanStateStepChange {
  roundId: string;
  stepId: string;
  state: PlanStepState | null;
}

/** Set or clear one step's declaration, using a round override for template steps. */
export function setPlanStepState(
  plan: CombatPlan,
  roundId: string,
  stepId: string,
  state: PlanStepState | null,
): { ok: true; plan: CombatPlan } | { ok: false; detail: string } {
  const next = structuredClone(plan);
  const round = next.rounds.find(item => item.id === roundId);
  if (!round) return { ok: false, detail: `round ${roundId} was not found` };
  if (round.templateId !== undefined) {
    const template = next.templates.find(item => item.id === round.templateId);
    if (!template) return { ok: false, detail: `template ${round.templateId} was not found` };
    if (template.steps.some(item => item.id === stepId)) {
      const overrides = round.overrides ?? [];
      let override = overrides.find(item => item.stepId === stepId);
      if (!override) {
        override = { stepId };
        overrides.push(override);
      }
      if (state === null) delete override.state;
      else override.state = structuredClone(state);
      const kept = overrides.filter(item => Object.keys(item).length > 1);
      if (kept.length === 0) delete round.overrides;
      else round.overrides = kept;
      return { ok: true, plan: next };
    }
    const extra = round.extraSteps?.find(item => item.id === stepId);
    if (!extra) return { ok: false, detail: `step ${stepId} was not found in round ${roundId}` };
    if (state === null) delete extra.state;
    else extra.state = structuredClone(state);
    return { ok: true, plan: next };
  }
  const direct = round.steps?.find(item => item.id === stepId) ?? round.extraSteps?.find(item => item.id === stepId);
  if (!direct) return { ok: false, detail: `step ${stepId} was not found in round ${roundId}` };
  if (state === null) delete direct.state;
  else direct.state = structuredClone(state);
  return { ok: true, plan: next };
}

/** Apply step-state suggestions to a clone; never mutates the input plan. */
export function applyStepStateSuggestions(
  plan: CombatPlan,
  suggestions: readonly Pick<StepStateSuggestion, 'roundId' | 'stepId' | 'state'>[],
): CombatPlan {
  let next = plan;
  for (const suggestion of suggestions) {
    const changed = setPlanStepState(next, suggestion.roundId, suggestion.stepId, suggestion.state);
    if (changed.ok) next = changed.plan;
  }
  return next;
}

export interface PlanStateResourceSummary {
  resource: string;
  value?: number;
  max?: number;
}

export interface PlanStateCooldownSummary {
  key: string;
  readyAt?: number;
  remainingSeconds?: number;
}

export interface PlanStateCharacterSummary {
  characterId: number;
  resources: PlanStateResourceSummary[];
  cooldowns: PlanStateCooldownSummary[];
}

export interface PlanStateRoundSummary {
  roundId: string;
  startSeconds?: number;
  endSeconds?: number;
}

export interface PlanStateReport {
  ok: boolean;
  issues: CombatIssue[];
  rounds: PlanStateRoundSummary[];
  characters: PlanStateCharacterSummary[];
  endSeconds?: number;
}

function issue(
  code: CombatIssue['code'],
  severity: CombatIssue['severity'],
  path: string,
  detail: string,
): CombatIssue {
  return { code, severity, path, detail };
}

function usableAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function usableDuration(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** Evaluate declared resources and cooldowns across rounds and steps. */
export function evaluatePlanState(plan: CombatPlan): PlanStateReport {
  const issues: CombatIssue[] = [];
  const teamIds: number[] = [];
  const teamSet = new Set<number>();
  for (const slot of plan.team) {
    if (!Number.isInteger(slot.characterId)) continue;
    if (!teamSet.has(slot.characterId)) {
      teamSet.add(slot.characterId);
      teamIds.push(slot.characterId);
    }
  }

  const resources = new Map<number, Map<string, number>>();
  const cooldowns = new Map<number, Map<string, { readyAt?: number }>>();
  for (const id of teamIds) {
    resources.set(id, new Map());
    cooldowns.set(id, new Map());
  }

  const limits = new Map<string, number>();
  for (const [index, limit] of (plan.state?.limits ?? []).entries()) {
    const path = `plan.state.limits[${index}]`;
    if (typeof limit.resource !== 'string' || limit.resource.trim() === '') {
      issues.push(issue('state-resource', 'error', `${path}.resource`, '资源上限需要非空资源名'));
      continue;
    }
    if (!usableAmount(limit.max)) {
      issues.push(issue('state-resource', 'error', `${path}.max`, `资源 ${limit.resource} 的上限必须是非负有限数字`));
      continue;
    }
    if (limits.has(limit.resource)) {
      issues.push(issue('state-resource', 'error', path, `资源 ${limit.resource} 的上限重复声明`));
      continue;
    }
    limits.set(limit.resource, limit.max);
  }

  for (const [index, entry] of (plan.state?.initialResources ?? []).entries()) {
    const path = `plan.state.initialResources[${index}]`;
    if (!teamSet.has(entry.characterId)) {
      issues.push(
        issue(
          'state-resource',
          'error',
          `${path}.characterId`,
          `角色 ${entry.characterId} 不在队伍中，不能声明初始资源`,
        ),
      );
      continue;
    }
    const ledger = resources.get(entry.characterId) as Map<string, number>;
    for (const [resource, amount] of Object.entries(entry.resources ?? {})) {
      const field = `${path}.resources.${resource}`;
      if (typeof resource !== 'string' || resource.trim() === '') {
        issues.push(issue('state-resource', 'error', field, '资源名不能为空'));
        continue;
      }
      if (!usableAmount(amount)) {
        issues.push(issue('state-resource', 'error', field, `资源 ${resource} 的初始值必须是非负有限数字`));
        continue;
      }
      if (ledger.has(resource)) {
        issues.push(issue('state-resource', 'error', field, `角色 ${entry.characterId} 的资源 ${resource} 重复声明`));
        continue;
      }
      const max = limits.get(resource);
      if (max !== undefined && amount > max) {
        issues.push(
          issue(
            'state-resource',
            'assumption',
            field,
            `角色 ${entry.characterId} 的资源 ${resource} 初始值 ${amount} 超过上限 ${max}，按上限记录`,
          ),
        );
        ledger.set(resource, max);
      } else {
        ledger.set(resource, amount);
      }
    }
  }

  for (const [index, text] of (plan.state?.assumptions ?? []).entries()) {
    issues.push(issue('state-assumption', 'assumption', `plan.state.assumptions[${index}]`, text));
  }

  const templates = new Map(plan.templates.map(template => [template.id, template]));
  const summaries: PlanStateRoundSummary[] = [];
  let roundStart: number | undefined = 0;
  let endSeconds: number | undefined = 0;

  const applyGain = (characterId: number, resource: string, amount: number, path: string, source: string): void => {
    const ledger = resources.get(characterId);
    if (!ledger) return;
    if (!usableAmount(amount)) {
      issues.push(
        issue('state-resource', 'error', path, `角色 ${characterId} 的资源 ${resource} 变化量必须是非负有限数字`),
      );
      return;
    }
    if (amount === 0) return;
    let current = ledger.get(resource);
    if (current === undefined) {
      issues.push(
        issue(
          'state-resource',
          'assumption',
          path,
          `角色 ${characterId} 未声明资源 ${resource} 的初始值，按 0 起算后获得 ${source}`,
        ),
      );
      current = 0;
    }
    let next = current + amount;
    const max = limits.get(resource);
    if (max !== undefined && next > max) {
      issues.push(
        issue('state-resource', 'info', path, `角色 ${characterId} 的资源 ${resource} 超过上限 ${max}，按上限记录`),
      );
      next = max;
    }
    ledger.set(resource, next);
  };

  for (const round of plan.rounds) {
    const duration = usableDuration(round.durationSeconds) ? round.durationSeconds : undefined;
    const start = roundStart;
    const roundEnd = start !== undefined && duration !== undefined ? start + duration : undefined;
    summaries.push({
      roundId: round.id,
      ...(start === undefined ? {} : { startSeconds: start }),
      ...(roundEnd === undefined ? {} : { endSeconds: roundEnd }),
    });
    const template = round.templateId === undefined ? undefined : templates.get(round.templateId);
    const steps: PlanStep[] = roundSteps(round, template);
    for (const step of steps) {
      const state = step.state;
      if (!state) continue;
      const basePath = `plan.rounds.${round.id}.steps.${step.id}.state`;
      const relativeTime = state.atSeconds;
      if (relativeTime !== undefined && (typeof relativeTime !== 'number' || !usableAmount(relativeTime))) {
        issues.push(issue('state-timing', 'error', `${basePath}.atSeconds`, 'atSeconds 必须是非负有限秒数'));
      }
      const validRelative = usableAmount(relativeTime) ? relativeTime : undefined;
      const absoluteTime = validRelative !== undefined && start !== undefined ? start + validRelative : undefined;
      const needsActor =
        state.spend !== undefined ||
        state.gain !== undefined ||
        (state.cooldowns !== undefined && state.cooldowns.length > 0);
      const actorId = state.characterId ?? step.hits[0]?.ownerId;
      let actor: number | undefined;
      if (state.characterId !== undefined && !teamSet.has(state.characterId)) {
        issues.push(
          issue('state-resource', 'error', `${basePath}.characterId`, `角色 ${state.characterId} 不在队伍中`),
        );
      } else if (needsActor) {
        if (actorId === undefined) {
          issues.push(
            issue(
              'state-resource',
              'error',
              `${basePath}.characterId`,
              `步骤 ${step.id} 声明了资源或冷却，但没有角色 ID 也没有可推断的命中所有者`,
            ),
          );
        } else if (!teamSet.has(actorId)) {
          issues.push(issue('state-resource', 'error', `${basePath}.characterId`, `角色 ${actorId} 不在队伍中`));
        } else {
          actor = actorId;
        }
      }

      if (actor !== undefined && state.spend) {
        const ledger = resources.get(actor) as Map<string, number>;
        for (const [resource, amount] of Object.entries(state.spend)) {
          const path = `${basePath}.spend.${resource}`;
          if (!usableAmount(amount)) {
            issues.push(issue('state-resource', 'error', path, `资源 ${resource} 的消耗必须是非负有限数字`));
            continue;
          }
          if (amount === 0) continue;
          const current = ledger.get(resource);
          if (current === undefined) {
            issues.push(
              issue(
                'state-resource',
                'error',
                path,
                `角色 ${actor} 未声明资源 ${resource} 的初始值，无法确认消耗 ${amount}`,
              ),
            );
            continue;
          }
          if (current < amount) {
            issues.push(
              issue(
                'state-resource',
                'error',
                path,
                `角色 ${actor} 的 ${resource} 不足：需要 ${amount}，当前 ${current}`,
              ),
            );
            continue;
          }
          ledger.set(resource, current - amount);
        }
      }

      if (actor !== undefined && state.cooldowns) {
        const ledger = cooldowns.get(actor) as Map<string, { readyAt?: number }>;
        for (const [index, cooldown] of state.cooldowns.entries()) {
          const path = `${basePath}.cooldowns[${index}]`;
          if (typeof cooldown.key !== 'string' || cooldown.key.trim() === '') {
            issues.push(issue('state-cooldown', 'error', `${path}.key`, '冷却需要非空 key'));
            continue;
          }
          if (!usableDuration(cooldown.seconds)) {
            issues.push(issue('state-cooldown', 'error', `${path}.seconds`, '冷却秒数必须是正数'));
            continue;
          }
          const existing = ledger.get(cooldown.key);
          if (existing) {
            if (existing.readyAt !== undefined && absoluteTime !== undefined) {
              if (absoluteTime + 1e-9 < existing.readyAt) {
                issues.push(
                  issue(
                    'state-cooldown',
                    'error',
                    `${path}.key`,
                    `角色 ${actor} 的冷却 ${cooldown.key} 尚未就绪：剩余 ${(existing.readyAt - absoluteTime).toFixed(2)} 秒`,
                  ),
                );
              }
            } else {
              issues.push(
                issue(
                  'state-timing',
                  'assumption',
                  path,
                  `无法验证角色 ${actor} 的冷却 ${cooldown.key} 是否就绪：需要步骤 atSeconds 与前置轮次时长`,
                ),
              );
            }
          }
          ledger.set(cooldown.key, absoluteTime === undefined ? {} : { readyAt: absoluteTime + cooldown.seconds });
        }
      }

      if (actor !== undefined && state.gain) {
        for (const [resource, amount] of Object.entries(state.gain)) {
          applyGain(actor, resource, amount, `${basePath}.gain.${resource}`, ` ${amount}`);
        }
      }
      if (state.teamGain) {
        for (const [resource, amount] of Object.entries(state.teamGain)) {
          for (const characterId of teamIds) {
            applyGain(characterId, resource, amount, `${basePath}.teamGain.${resource}`, ` ${amount}`);
          }
        }
      }
      for (const [index, text] of (state.assumptions ?? []).entries()) {
        if (typeof text !== 'string' || text.trim() === '') {
          issues.push(
            issue('state-assumption', 'error', `${basePath}.assumptions[${index}]`, '状态假设必须是非空字符串'),
          );
        } else {
          issues.push(issue('state-assumption', 'assumption', `${basePath}.assumptions[${index}]`, text));
        }
      }
    }
    if (roundStart !== undefined && duration !== undefined) {
      roundStart += duration;
      endSeconds = roundStart;
    } else {
      roundStart = undefined;
      endSeconds = undefined;
    }
  }

  const characters: PlanStateCharacterSummary[] = teamIds.map(characterId => {
    const resourceLedger = resources.get(characterId) as Map<string, number>;
    const cooldownLedger = cooldowns.get(characterId) as Map<string, { readyAt?: number }>;
    return {
      characterId,
      resources: [...resourceLedger.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([resource, value]) => ({
          resource,
          value,
          ...(limits.has(resource) ? { max: limits.get(resource) } : {}),
        })),
      cooldowns: [...cooldownLedger.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, cooldown]) => ({
          key,
          ...(cooldown.readyAt === undefined ? {} : { readyAt: cooldown.readyAt }),
          ...(cooldown.readyAt !== undefined && endSeconds !== undefined
            ? { remainingSeconds: Math.max(0, cooldown.readyAt - endSeconds) }
            : {}),
        })),
    };
  });

  return {
    ok: !issues.some(item => item.severity === 'error'),
    issues,
    rounds: summaries,
    characters,
    ...(endSeconds === undefined ? {} : { endSeconds }),
  };
}
