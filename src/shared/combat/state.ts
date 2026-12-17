// Explicit state ledger for rotation sustainability checks.
// Nothing here derives costs, gains, durations or cooldowns from game text; declarations come from
// the plan and missing inputs are reported with paths instead of being guessed as zero.

import type { CombatCharacter, CombatIssue, CombatPlan, PlanStep, PlanStepState } from './contracts.ts';
import { tracksTargets } from './contracts.ts';
import { roundSteps } from './plan.ts';
import { lingyangLedger, type FollowUp } from './follow-ups.ts';
import { targetLedger, type TargetAction } from './targets.ts';
import { coordinationLedger, type CoordinatedAttack } from './coordination.ts';

const rhythmRows: Record<string, string> = {
  '1407601001': 'move:1407:6:1',
  '1407004010': 'move:1407:1:4',
  '1407004020': 'move:1407:1:4',
  '1407004030': 'move:1407:1:4',
  '1407004040': 'move:1407:1:4',
  '1407010010': 'move:1407:1:5',
  '1407103010': 'move:1407:7:1',
  '1407103011': 'move:1407:7:1',
};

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
  followUps?: FollowUp[];
  coordinated?: CoordinatedAttack[];
  actions?: ActionBalance[];
  targetActions?: TargetAction[];
  ok: boolean;
  issues: CombatIssue[];
  rounds: PlanStateRoundSummary[];
  characters: PlanStateCharacterSummary[];
  endSeconds?: number;
}

interface ActionBalance {
  roundId: string;
  stepId: string;
  actionId: string;
  characterId: number;
  resource: string;
  before?: number;
  spent: number;
  after?: number;
  entryIds: string[];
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
export function evaluatePlanState(plan: CombatPlan, members: readonly CombatCharacter[] = []): PlanStateReport {
  const actions: ActionBalance[] = [];
  const ordered = plan.state?.actionResources !== undefined;
  const multi = tracksTargets(plan.state?.actionResources);
  const rhythm = plan.state?.actionResources === 'v3';
  const chains = (id: number) => members.find(member => member.id === id)?.chains ?? 0;
  const lockChain = ordered && chains(1413) >= 2;
  const invalidCount = (resource: string, value: number) =>
    ordered &&
    (resource === '黯核' ||
      resource === '心识锁定' ||
      (multi && resource === '凝识') ||
      (rhythm && resource === '音律')) &&
    !Number.isInteger(value);
  let clearMind = false;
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
    if (!usableAmount(limit.max) || invalidCount(limit.resource, limit.max)) {
      issues.push(issue('state-resource', 'error', `${path}.max`, `资源 ${limit.resource} 的上限必须是非负有限数字`));
      continue;
    }
    if (limits.has(limit.resource)) {
      issues.push(issue('state-resource', 'error', path, `资源 ${limit.resource} 的上限重复声明`));
      continue;
    }
    limits.set(limit.resource, limit.max);
  }

  if (ordered) {
    if (teamSet.has(1211)) limits.set('黯核', Math.min(limits.get('黯核') ?? Infinity, chains(1211) >= 3 ? 5 : 3));
    if (teamSet.has(1413)) limits.set('心识锁定', Math.min(limits.get('心识锁定') ?? Infinity, lockChain ? 25 : 15));
  }

  if (multi && teamSet.has(1413)) limits.set('凝识', lockChain ? 25 : 15);
  if (rhythm && teamSet.has(1407)) {
    if (limits.has('音律') && limits.get('音律') !== 3)
      issues.push(issue('state-resource', 'error', 'plan.state.limits', '夏空音律上限固定为 3 格'));
    limits.set('音律', 3);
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
      if (!usableAmount(amount) || invalidCount(resource, amount)) {
        issues.push(
          issue('state-resource', 'error', field, `资源 ${resource} 的初始值必须是非负有限数字，层数需为整数`),
        );
        continue;
      }
      if (rhythm && resource === '音律' && (entry.characterId !== 1407 || amount > 3)) {
        issues.push(issue('state-resource', 'error', field, '音律只适用于夏空，初值为 0–3 格'));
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

  const targets = multi ? targetLedger(plan, chains, resources, issues) : undefined;
  const generatedHits = new Map<string, import('./contracts.ts').PlanHit>();
  const coordination = coordinationLedger(plan, chains, issues, attack => {
    const id = attack.entryId.slice(attack.roundId.length + 2);
    targets?.apply(
      { id, characterId: attack.characterId, action: 'skill', enemyId: attack.enemyId, hitIds: [id] },
      generatedHits,
      attack.roundId,
      attack.stepId,
      `plan.rounds.${attack.roundId}.steps.${attack.stepId}.${id}`,
    );
  });
  const follow = plan.state?.lingyangFollowUp ? lingyangLedger(plan.state.lingyangFollowUp, issues) : undefined;
  if (follow && !teamSet.has(1104))
    issues.push(issue('state-resource', 'error', 'plan.state.lingyangFollowUp', '凌阳 1104 不在队伍中'));
  const templates = new Map(plan.templates.map(template => [template.id, template]));
  const summaries: PlanStateRoundSummary[] = [];
  let roundStart: number | undefined = 0;
  let endSeconds: number | undefined = 0;

  const applyGain = (characterId: number, resource: string, amount: number, path: string, source: string): void => {
    const ledger = resources.get(characterId);
    if (!ledger) return;
    if (!usableAmount(amount) || invalidCount(resource, amount)) {
      issues.push(
        issue(
          'state-resource',
          'error',
          path,
          `角色 ${characterId} 的资源 ${resource} 变化量必须是非负有限数字，层数需为整数`,
        ),
      );
      return;
    }
    if (amount === 0) return;
    let current = ledger.get(resource);
    if (current === undefined) {
      if (ordered && (resource === '黯核' || resource === '心识锁定')) {
        issues.push(
          issue('state-resource', 'assumption', path, `角色 ${characterId} 的 ${resource} 初值未知，获得后余额仍未知`),
        );
        return;
      }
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
    if (coordination && (roundEnd === undefined || !steps.length))
      issues.push(issue('state-resource', 'error', `plan.rounds.${round.id}`, '协同轮次需要时长和动作'));
    for (const step of steps) {
      const state = step.state;
      const basePath = `plan.rounds.${round.id}.steps.${step.id}.state`;
      if (coordination && !state?.actions?.length && step.hits.length)
        issues.push(issue('state-resource', 'error', basePath, '协同伤害需要有序动作'));
      if (!state) continue;
      const relativeTime = state.atSeconds;
      if (relativeTime !== undefined && (typeof relativeTime !== 'number' || !usableAmount(relativeTime))) {
        issues.push(issue('state-timing', 'error', `${basePath}.atSeconds`, 'atSeconds 必须是非负有限秒数'));
      }
      const validRelative = usableAmount(relativeTime) ? relativeTime : undefined;
      const absoluteTime = validRelative !== undefined && start !== undefined ? start + validRelative : undefined;
      if (coordination && state.actions?.length) {
        if (duration !== undefined && validRelative !== undefined && validRelative >= duration)
          issues.push(issue('state-resource', 'error', basePath, '协同动作时间须早于本轮结束'));
        coordination.advance(round.id, step.id, absoluteTime, basePath);
      }
      if (follow && validRelative !== undefined && duration !== undefined && validRelative > duration)
        issues.push(issue('state-resource', 'error', `${basePath}.atSeconds`, '动作时间超出轮次时长'));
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

      if (
        rhythm &&
        teamSet.has(1407) &&
        (state.teamGain?.音律 || (actor === 1407 && (state.spend?.音律 || state.gain?.音律)))
      ) {
        issues.push(issue('state-resource', 'error', basePath, '夏空音律按施放自动收支，不能重复声明步骤收支'));
        continue;
      }

      if (actor !== undefined && state.spend) {
        const ledger = resources.get(actor) as Map<string, number>;
        for (const [resource, amount] of Object.entries(state.spend)) {
          const path = `${basePath}.spend.${resource}`;
          if (!usableAmount(amount) || invalidCount(resource, amount)) {
            issues.push(
              issue('state-resource', 'error', path, `资源 ${resource} 的消耗必须是非负有限数字，层数需为整数`),
            );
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

      if (ordered) {
        const hits = new Map(step.hits.map(hit => [hit.id, hit]));
        const seen = new Set<string>();
        for (const [index, action] of (state.actions ?? []).entries()) {
          const path = `${basePath}.actions[${index}]`;
          const owner = action.characterId;
          const ids = action.hitIds ?? [];
          if (
            !teamSet.has(owner) ||
            ids.some(id => hits.get(id)?.ownerId !== owner || seen.has(id)) ||
            new Set(ids).size !== ids.length
          ) {
            issues.push(issue('state-resource', 'error', path, '动作角色或命中归属不符，命中不能重复使用'));
            continue;
          }
          for (const id of ids) seen.add(id);
          const move = action.moveId;
          if (move && (!ids.length || ids.some(id => hits.get(id)?.move?.id !== move))) {
            issues.push(issue('state-resource', 'error', path, '动作招式与所引用的命中不匹配'));
            continue;
          }
          if (owner === 1211 && move === 'move:1211:2:5' && actor === owner && state.spend?.黯核) {
            issues.push(issue('state-resource', 'error', path, '放逐第二段自动耗尽黯核，不能重复声明步骤消耗'));
            continue;
          }
          follow?.apply(
            action,
            hits,
            round.id,
            step.id,
            path,
            absoluteTime,
            action.enemyId ?? hits.get(ids[0])?.enemyId ?? (plan.enemyIds?.length === 1 ? plan.enemyIds[0] : undefined),
          );
          const record = (
            characterId: number,
            resource: string,
            before: number | undefined,
            spent: number,
            after: number | undefined,
          ) => {
            if (after !== undefined) resources.get(characterId)?.set(resource, after);
            actions.push({
              roundId: round.id,
              stepId: step.id,
              actionId: action.id,
              characterId,
              resource,
              ...(before === undefined ? {} : { before }),
              spent,
              ...(after === undefined ? {} : { after }),
              entryIds: owner === characterId ? ids.map(id => `${round.id}::${id}`) : [],
            });
          };
          // Nanoka 3.8/zh character/1211 skill_trees.2, .6, .7 and chains.3.
          if (
            owner === 1211 &&
            move &&
            ['move:1211:6:1', 'move:1211:6:2', 'move:1211:2:4', 'move:1211:2:5'].includes(move)
          ) {
            const before = resources.get(owner)?.get('黯核');
            const max = limits.get('黯核') as number;
            if (move.startsWith('move:1211:6:')) {
              if (before === undefined)
                issues.push(issue('state-resource', 'assumption', path, '黯核初值未知，变奏获得 1 枚后余额仍未知'));
              record(owner, '黯核', before, 0, before === undefined ? undefined : Math.min(max, before + 1));
            } else if (before === 0) {
              issues.push(issue('state-resource', 'error', path, '黯核不足，放逐至少需要 1 枚'));
            } else if (move === 'move:1211:2:5') {
              const hit = hits.get(ids[0]);
              const chosen =
                hit?.multiplier.kind === 'rate_lv' && !hit.coreVariants ? hit.multiplier.damageId : undefined;
              const explicit = chosen?.match(/^121110521([1-5])0$/)?.[1];
              const spent = before ?? Number(explicit);
              if (
                ids.length !== 1 ||
                hit?.move?.id !== move ||
                !Number.isInteger(spent) ||
                spent < 1 ||
                spent > max ||
                (!hit.coreVariants && Number(explicit) !== spent)
              ) {
                issues.push(
                  issue(
                    'state-resource',
                    'error',
                    path,
                    `放逐第二段黯核余额 ${before ?? '未知'}，无法匹配手选 ${chosen ?? '未指定'}，上限 ${max}`,
                  ),
                );
                continue;
              }
              if (before === undefined)
                issues.push(issue('state-resource', 'assumption', path, `黯核初值未知，按手选消耗 ${spent} 枚`));
              record(owner, '黯核', before, spent, 0);
            }
          }
          // Nanoka 3.8 zh character/1407 skill_trees.7 and chains.3. Aimed shots are not replaced.
          let targetAction = action;
          if (rhythm && owner === 1407) {
            const rowOf = (id: string) => {
              const m = hits.get(id)?.multiplier;
              return m?.kind === 'rate_lv' && m.damageId ? rhythmRows[m.damageId] : undefined;
            };
            const row = move ?? rowOf(ids[0]);
            const intro = row === 'move:1407:6:1' || (action.action === 'intro' && !ids.length);
            const fourth = row === 'move:1407:1:4';
            const heavy = row === 'move:1407:1:5';
            const quartet = row === 'move:1407:7:1';
            const tracked = intro || fourth || heavy || quartet;
            if (
              ids.some(id => {
                const actual = rowOf(id);
                return actual !== row && (actual !== undefined || tracked);
              })
            ) {
              issues.push(
                issue(
                  'state-resource',
                  'error',
                  path,
                  `夏空 1407 动作 ${action.id} 的招式和伤害条目不一致，不能合并基础与替换招式`,
                ),
              );
              continue;
            }
            if (tracked) {
              const before = resources.get(owner)?.get('音律');
              if (before === undefined || (heavy && before === 3) || (quartet && before !== 3)) {
                const reason =
                  before === undefined
                    ? '请声明音律初值（0–3 格）'
                    : heavy
                      ? '音律已满，普通重击须替换为四拍重奏（move:1407:7:1）'
                      : `音律 ${before}/3，四拍重奏需要 3 格，请用普通重击（move:1407:1:5）`;
                issues.push(issue('state-resource', 'error', path, `夏空 1407 动作 ${action.id}：${reason}`));
                continue;
              }
              const gain = intro ? 1 : fourth ? (chains(owner) >= 3 ? 2 : 1) : 0;
              record(owner, '音律', before, quartet ? 3 : 0, quartet ? 0 : Math.min(3, before + gain));
              if (!move && row) targetAction = { ...action, moveId: row };
            }
          }
          if (targets) {
            targets.apply(targetAction, hits, round.id, step.id, path);
            coordination?.apply(targetAction, hits, path);
            continue;
          }
          // Single-target only. No implicit battle entry, elapsed time or enemy-class bonuses.
          if (!teamSet.has(1413)) continue;
          if (owner === 1413 && action.mode !== undefined) clearMind = action.mode === '天心空明';
          if (owner === 1413 && move === 'move:1413:3:18') clearMind = true;
          const heavy = owner === 1413 && move === 'move:1413:1:5' && clearMind;
          const interference = action.action === 'apply' && action.effect === '集谐·干涉';
          if (heavy || interference || (owner === 1413 && ids.length)) {
            const before = resources.get(1413)?.get('心识锁定');
            const gain = heavy ? (lockChain ? 6 : 3) : interference ? 1 : 0;
            const after = before === undefined ? undefined : Math.min(limits.get('心识锁定') as number, before + gain);
            if (before === undefined)
              issues.push(issue('state-resource', 'assumption', path, '心识锁定初值未知，不计加深'));
            if (heavy) issues.push(issue('state-assumption', 'assumption', path, '假定重击·弦剑施放附层先于本次命中'));
            record(1413, '心识锁定', before, 0, after);
          }
          if (owner === 1413 && move === 'move:1413:7:29') clearMind = false;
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
    if (roundEnd !== undefined) coordination?.flush(roundEnd);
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
    ...(ordered ? { actions } : {}),
    ...(follow ? { followUps: follow.followUps } : {}),
    ...(coordination ? { coordinated: coordination.attacks } : {}),
    ...(targets ? { targetActions: targets.actions } : {}),
    issues,
    rounds: summaries,
    characters,
    ...(endSeconds === undefined ? {} : { endSeconds }),
  };
}
