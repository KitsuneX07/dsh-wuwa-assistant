// Combat-plan expansion. Pure and serializable: the same plan always yields the same entries.
//
// Duration never comes from step counts, animation length, or UI position. A window or round
// duration is used only when the player set a positive number and named its source (`stated` or
// `measured`). Template-local step and hit ids are remapped per round so a later edit to one round
// cannot alias another round or the template itself.

import type {
  CombatCharacter,
  CombatEffect,
  CombatIssue,
  CombatPlan,
  CombatRound,
  CombatTurn,
  DamageEntry,
  EntryAttribution,
  PlanEffect,
  PlanHit,
  PlanStep,
  RotationTemplate,
  StageCondition,
  TimingSource,
} from './contracts.ts';
import { COMBAT_PLAN_SCHEMA, COMBAT_PLAN_VERSION, effectUnit, tracksTargets } from './contracts.ts';
import { damageTypeOf, ELEMENT_BY_ID } from './units.ts';
import { evaluatePlanState } from './state.ts';
import { followUpHit, isFollowUp } from './follow-ups.ts';
import { coordinatedHit } from './coordination.ts';
import zh from '../../../locale/zh.json' with { type: 'json' };

export const STANDARD_WINDOW_SECONDS = 120;
export const STANDARD_ROUND_SECONDS = 30;

const WINDOW_EPSILON = 1e-6;
const ROLES = new Set(['opener', 'cycle', 'finisher', 'custom']);
const STEP_KINDS = new Set(['combo', 'event', 'note']);
const SOURCES = new Set<TimingSource>(['stated', 'measured']);

export interface RoundTiming {
  id: string;
  index: number;
  duration?: number;
  durationSource?: TimingSource;
  durationUsable: boolean;
  start?: number;
  end?: number;
  placeable: boolean;
  explicitWindow?: boolean;
}

export interface ExpandedStep {
  id: string;
  roundId: string;
  templateId?: string;
  templateStepId?: string;
  kind: PlanStep['kind'];
  label?: string;
  note?: string;
  entryIds: string[];
}

export interface PlanExpansion {
  entries: DamageEntry[];
  effects: CombatEffect[];
  turns: CombatTurn[];
  conditions: string[];
  steps: ExpandedStep[];
  timings: RoundTiming[];
  /** True when `windowSeconds` may be used as a denominator. */
  windowUsable: boolean;
  issues: CombatIssue[];
}

export interface PlanContext {
  characters?: readonly CombatCharacter[];
  gameData?: { version: string; lang: string };
  characterIds: ReadonlySet<number>;
  enemyIds: ReadonlySet<string>;
}

interface AuthoredHit {
  hit: PlanHit;
  authorRoundId: string;
  step?: ExpandedStep;
  templateId?: string;
  explicitWindow?: boolean;
}

function issue(
  code: CombatIssue['code'],
  severity: CombatIssue['severity'],
  path: string,
  detail: string,
): CombatIssue {
  return { code, severity, path, detail };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function usableDuration(seconds: unknown, source: unknown): seconds is number {
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 && SOURCES.has(source as TimingSource);
}

/** Older snapshots baked the default 4×30s into the note even after a timing edit. */
export function planAssumptions(plan: CombatPlan, timing = zh.messages.cbDeclaredTiming): CombatPlan['assumptions'] {
  return plan.assumptions.map(item =>
    item.id === 'declared-timing'
      ? {
          ...item,
          text: timing
            .replace('{window}', String(plan.timing.windowSeconds ?? '?'))
            .replace('{rounds}', plan.rounds.map(r => r.durationSeconds ?? '?').join(' / ')),
        }
      : item,
  );
}

/** 120-second window, four 30-second rounds: a special opener, two shared cycles, and a finisher. */
export function standardFourRoundPlan(input: {
  id?: string;
  team: CombatPlan['team'];
  opener: PlanStep[];
  cycle: RotationTemplate;
  finisher: PlanStep[];
  source?: TimingSource;
  effects?: PlanEffect[];
  assumptions?: CombatPlan['assumptions'];
  stageConditions?: StageCondition[];
  enemyIds?: string[];
}): CombatPlan {
  const source = input.source ?? 'stated';
  const round = (
    id: string,
    label: string,
    role: CombatRound['role'],
    body: Pick<CombatRound, 'templateId' | 'steps'>,
  ): CombatRound => ({
    id,
    label,
    role,
    ...body,
    durationSeconds: STANDARD_ROUND_SECONDS,
    durationSource: source,
  });
  return {
    id: input.id ?? 'standard-120',
    schema: COMBAT_PLAN_SCHEMA,
    version: COMBAT_PLAN_VERSION,
    mode: 'steps',
    team: input.team,
    ...(input.enemyIds === undefined ? {} : { enemyIds: input.enemyIds }),
    stageConditions: input.stageConditions ?? [],
    assumptions: input.assumptions ?? [],
    timing: { windowSeconds: STANDARD_WINDOW_SECONDS, windowSource: source },
    templates: [input.cycle],
    rounds: [
      round('round-1', '首轮', 'opener', { steps: input.opener }),
      round('round-2', '循环', 'cycle', { templateId: input.cycle.id }),
      round('round-3', '循环', 'cycle', { templateId: input.cycle.id }),
      round('round-4', '收尾', 'finisher', { steps: input.finisher }),
    ],
    effects: input.effects ?? [],
  };
}

/** Copy the plan and replace one round. The template objects on the original plan are not aliased. */
export function replacePlanRound(plan: CombatPlan, roundId: string, round: CombatRound): CombatPlan {
  const next = structuredClone(plan);
  const index = next.rounds.findIndex(item => item.id === roundId);
  if (index < 0) return next;
  next.rounds[index] = structuredClone(round);
  return next;
}

export function inspectCombatPlan(input: unknown, path = 'plan'): CombatIssue[] {
  const issues: CombatIssue[] = [];
  const bad = (detail: string, at = path, code: CombatIssue['code'] = 'schema'): void => {
    issues.push(issue(code, 'error', at, detail));
  };
  if (!isRecord(input)) {
    bad('combat plan must be an object');
    return issues;
  }
  if (input.schema !== COMBAT_PLAN_SCHEMA) bad(`expected plan schema ${COMBAT_PLAN_SCHEMA}`);
  if (input.version !== COMBAT_PLAN_VERSION) bad(`plan version ${String(input.version)} is not supported`);
  if (input.mode !== 'summary' && input.mode !== 'steps') bad('plan mode must be summary or steps', `${path}.mode`);
  if (typeof input.id !== 'string' || input.id === '') bad('plan id is required', `${path}.id`, 'missing-field');
  if (!Array.isArray(input.team)) bad('team must be an array', `${path}.team`);
  if (!Array.isArray(input.rounds)) bad('rounds must be an array', `${path}.rounds`);
  if (!Array.isArray(input.templates)) bad('templates must be an array', `${path}.templates`);
  if (!Array.isArray(input.effects)) bad('effects must be an array', `${path}.effects`);
  if (!Array.isArray(input.assumptions)) bad('assumptions must be an array', `${path}.assumptions`);
  if (!Array.isArray(input.stageConditions)) bad('stageConditions must be an array', `${path}.stageConditions`);
  if (!isRecord(input.timing)) bad('timing must be an object', `${path}.timing`, 'missing-field');
  if (input.summary !== undefined && !Array.isArray(input.summary)) bad('summary must be an array', `${path}.summary`);
  if (input.enemyIds !== undefined && !Array.isArray(input.enemyIds))
    bad('enemyIds must be an array', `${path}.enemyIds`);
  else if (Array.isArray(input.enemyIds)) {
    input.enemyIds.forEach((enemyId, index) => {
      if (typeof enemyId !== 'string') bad('enemy id must be a string', `${path}.enemyIds[${index}]`);
    });
  }
  inspectPlanNodes(input, path, bad);
  return issues;
}

function inspectPlanNodes(
  input: Record<string, unknown>,
  path: string,
  bad: (detail: string, at?: string, code?: CombatIssue['code']) => void,
): void {
  const teamIds = new Set<number>(
    Array.isArray(input.team)
      ? input.team.flatMap(slot => (isRecord(slot) && typeof slot.characterId === 'number' ? [slot.characterId] : []))
      : [],
  );
  const objectAt = (value: unknown, at: string, label: string): value is Record<string, unknown> => {
    if (!isRecord(value)) {
      bad(`${label} must be an object`, at);
      return false;
    }
    return true;
  };
  const arrayAt = (value: unknown, at: string, label: string): value is unknown[] => {
    if (!Array.isArray(value)) {
      bad(`${label} must be an array`, at, 'missing-field');
      return false;
    }
    return true;
  };
  const inspectResourceMap = (value: unknown, at: string, label: string): void => {
    if (!objectAt(value, at, label)) return;
    for (const [resource, amount] of Object.entries(value)) {
      if (resource.trim() === '') bad('resource name must not be empty', `${at}.<name>`, 'missing-field');
      if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) {
        bad(`${label} values must be non-negative finite numbers`, `${at}.${resource}`, 'invalid-value');
      }
    }
  };
  const inspectStepState = (value: unknown, at: string): void => {
    if (!objectAt(value, at, 'step state')) return;
    if (value.atSeconds !== undefined) {
      if (typeof value.atSeconds !== 'number' || !Number.isFinite(value.atSeconds) || value.atSeconds < 0) {
        bad('atSeconds must be a non-negative finite number', `${at}.atSeconds`, 'invalid-value');
      }
    }
    if (value.characterId !== undefined && typeof value.characterId !== 'number') {
      bad('characterId must be a number', `${at}.characterId`, 'missing-field');
    }
    if (value.spend !== undefined) inspectResourceMap(value.spend, `${at}.spend`, 'spend');
    if (value.gain !== undefined) inspectResourceMap(value.gain, `${at}.gain`, 'gain');
    if (value.teamGain !== undefined) inspectResourceMap(value.teamGain, `${at}.teamGain`, 'teamGain');
    if (value.cooldowns !== undefined) {
      if (!arrayAt(value.cooldowns, `${at}.cooldowns`, 'cooldowns')) return;
      value.cooldowns.forEach((cooldown, index) => {
        const cooldownPath = `${at}.cooldowns[${index}]`;
        if (!objectAt(cooldown, cooldownPath, 'cooldown')) return;
        if (typeof cooldown.key !== 'string' || cooldown.key.trim() === '') {
          bad('cooldown key is required', `${cooldownPath}.key`, 'missing-field');
        }
        if (typeof cooldown.seconds !== 'number' || !Number.isFinite(cooldown.seconds) || cooldown.seconds <= 0) {
          bad('cooldown seconds must be a positive number', `${cooldownPath}.seconds`, 'invalid-value');
        }
      });
    }
    if (value.triggers !== undefined) {
      if (!Array.isArray(value.triggers) || value.triggers.some(item => typeof item !== 'string')) {
        bad('step triggers must be a string array', `${at}.triggers`, 'invalid-value');
      }
    }
    if (value.events !== undefined) {
      if (!Array.isArray(value.events)) {
        bad('step events must be an array', `${at}.events`, 'invalid-value');
      } else {
        value.events.forEach((event, index) => {
          const eventPath = `${at}.events[${index}]`;
          if (!objectAt(event, eventPath, 'plan event')) return;
          if (!['switch', 'cast', 'hit', 'apply', 'mode-change'].includes(String(event.kind))) {
            bad('unknown plan event kind', `${eventPath}.kind`, 'invalid-value');
          }
          if (typeof event.characterId !== 'number' || !Number.isInteger(event.characterId)) {
            bad('plan event needs an integer characterId', `${eventPath}.characterId`, 'invalid-value');
          } else if (teamIds.size > 0 && !teamIds.has(event.characterId)) {
            bad('plan event characterId must be on the team', `${eventPath}.characterId`, 'unknown-reference');
          }
          if (
            (event.kind === 'cast' || event.kind === 'hit') &&
            typeof event.trigger !== 'undefined' &&
            typeof event.trigger !== 'string'
          ) {
            bad('event trigger must be a string', `${eventPath}.trigger`, 'invalid-value');
          }
          if (event.kind === 'cast' && (typeof event.trigger !== 'string' || event.trigger.trim() === '')) {
            bad('cast event needs a non-empty trigger', `${eventPath}.trigger`, 'missing-field');
          }
          if (event.kind === 'hit') {
            if (
              !Array.isArray(event.hitIds) ||
              event.hitIds.length === 0 ||
              event.hitIds.some(id => typeof id !== 'string')
            ) {
              bad('hit event needs one or more hitIds', `${eventPath}.hitIds`, 'invalid-value');
            }
          }
          if (event.kind === 'apply' && (typeof event.effect !== 'string' || event.effect.trim() === '')) {
            bad('apply event needs a non-empty effect', `${eventPath}.effect`, 'missing-field');
          }
          if (event.kind === 'mode-change' && event.mode !== undefined && typeof event.mode !== 'string') {
            bad('mode must be a string', `${eventPath}.mode`, 'invalid-value');
          }
          if (event.origin !== undefined && event.origin !== 'compact' && event.origin !== 'derived') {
            bad('event origin must be compact or derived', `${eventPath}.origin`, 'invalid-value');
          }
          if (event.traceId !== undefined && (typeof event.traceId !== 'string' || event.traceId.trim() === '')) {
            bad('event traceId must be a non-empty string', `${eventPath}.traceId`, 'invalid-value');
          }
        });
      }
    }
    if (value.actions !== undefined) {
      if (!Array.isArray(value.actions)) {
        bad('step actions must be an array', `${at}.actions`, 'invalid-value');
      } else {
        const seenActionIds = new Set<string>();
        value.actions.forEach((action, index) => {
          const actionPath = `${at}.actions[${index}]`;
          if (!objectAt(action, actionPath, 'compact action')) return;
          if (typeof action.id !== 'string' || action.id === '') {
            bad('compact action id is required', `${actionPath}.id`, 'missing-field');
          } else if (seenActionIds.has(action.id)) {
            bad('compact action ids must be unique within one step', `${actionPath}.id`, 'duplicate-id');
          } else {
            seenActionIds.add(action.id);
          }
          if (
            action.cast !== undefined &&
            (action.action !== 'skill' ||
              typeof action.cast !== 'string' ||
              !['basic', 'heavy', 'skill', 'liberation', 'other'].includes(action.cast))
          )
            bad('invalid cast declaration', `${actionPath}.cast`, 'invalid-value');
          if (
            action.areaTargets !== undefined &&
            (action.characterId !== 1203 ||
              action.action !== 'outro' ||
              !Array.isArray(action.areaTargets) ||
              ![3, 4].includes(action.areaTargets.length) ||
              action.areaTargets.some(
                group =>
                  !Array.isArray(group) ||
                  new Set(group).size !== group.length ||
                  group.some(
                    id => typeof id !== 'string' || !Array.isArray(input.enemyIds) || !input.enemyIds.includes(id),
                  ),
              ))
          )
            bad(
              'areaTargets needs 3 or 4 lists of distinct enemy IDs on Encore outro',
              `${actionPath}.areaTargets`,
              'invalid-value',
            );
          const kinds = ['skill', 'outro', 'intro', 'switch', 'apply', 'mode'];
          if (typeof action.action !== 'string' || !kinds.includes(action.action)) {
            bad('unknown compact action kind', `${actionPath}.action`, 'invalid-value');
          }
          if (typeof action.characterId !== 'number' || !Number.isInteger(action.characterId)) {
            bad('compact action needs an integer characterId', `${actionPath}.characterId`, 'invalid-value');
          }
          if (action.defeat !== undefined && typeof action.defeat !== 'boolean')
            bad('defeat must be boolean', `${actionPath}.defeat`, 'invalid-value');
          for (const key of ['mode', 'effect', 'basis', 'moveId', 'enemyId'] as const) {
            if (action[key] !== undefined && typeof action[key] !== 'string') {
              bad(`${key} must be a string`, `${actionPath}.${key}`, 'invalid-value');
            }
          }
          if (action.skill !== undefined) {
            if (!objectAt(action.skill, `${actionPath}.skill`, 'skill') || typeof action.skill.type !== 'string') {
              bad('compact action skill needs a string type', `${actionPath}.skill`, 'invalid-value');
            }
          }
          if (action.hitIds !== undefined) {
            if (!Array.isArray(action.hitIds) || action.hitIds.some(id => typeof id !== 'string')) {
              bad('compact action hitIds must be a string array', `${actionPath}.hitIds`, 'invalid-value');
            }
          }
        });
      }
    }
    if (value.assumptions !== undefined) {
      if (!Array.isArray(value.assumptions) || value.assumptions.some(item => typeof item !== 'string')) {
        bad('step state assumptions must be a string array', `${at}.assumptions`, 'invalid-value');
      }
    }
  };
  const inspectPlanState = (value: unknown, at: string): void => {
    if (!objectAt(value, at, 'plan state')) return;
    const c = value.coordination;
    if (
      c !== undefined &&
      (!isRecord(c) ||
        value.actionResources !== 'v3' ||
        c.version !== 'v1' ||
        typeof c.frontId !== 'number' ||
        !teamIds.has(c.frontId) ||
        (c.mortefi !== undefined && c.mortefi !== 'shared' && c.mortefi !== 'separate') ||
        [c.zhezhi, c.suoming].some(delay => delay !== undefined && delay !== 0 && delay !== 1))
    )
      bad(
        'coordination requires v3, version v1, team frontId, shared/separate mortefi or 0/1 summon delays',
        `${at}.coordination`,
        'invalid-value',
      );
    if (isRecord(c))
      for (const [key, owner] of [
        ['encore', 1203],
        ['xiangliYao', 1305],
      ] as const) {
        const assumption = c[key];
        if (
          assumption !== undefined &&
          (!teamIds.has(owner) ||
            !isRecord(assumption) ||
            assumption.damageType !== 7 ||
            typeof assumption.canCrit !== 'boolean')
        )
          bad(
            `expected team member ${owner}, damageType 7 and explicit canCrit for the outro estimate`,
            `${at}.coordination.${key}`,
            'invalid-value',
          );
      }
    if (
      value.lingyangFollowUp !== undefined &&
      (value.actionResources === undefined ||
        (value.lingyangFollowUp !== 'per-hit-v1' && value.lingyangFollowUp !== 'full-move-v1'))
    )
      bad(
        'lingyangFollowUp requires actionResources and per-hit-v1 or full-move-v1',
        `${at}.lingyangFollowUp`,
        'invalid-value',
      );
    if (value.actionResources !== undefined && value.actionResources !== 'v1' && !tracksTargets(value.actionResources))
      bad('unsupported action resource version', `${at}.actionResources`, 'invalid-value');
    if (
      value.bladeFill !== undefined &&
      (!tracksTargets(value.actionResources) || (value.bladeFill !== 'before' && value.bladeFill !== 'after'))
    )
      bad('bladeFill requires v2 or v3 and must be before or after', `${at}.bladeFill`, 'invalid-value');
    if (value.initialTargets !== undefined) {
      if (!tracksTargets(value.actionResources))
        bad('initialTargets requires v2 or v3', `${at}.actionResources`, 'invalid-value');
      if (!arrayAt(value.initialTargets, `${at}.initialTargets`, 'initialTargets')) return;
      value.initialTargets.forEach((target, index) => {
        const path = `${at}.initialTargets[${index}]`;
        if (!objectAt(target, path, 'target')) return;
        if (typeof target.enemyId !== 'string' || !target.enemyId.trim())
          bad('missing enemyId', `${path}.enemyId`, 'missing-field');
        for (const key of ['aero', 'aeroMax', 'heartLock'] as const) {
          const count = target[key];
          if (
            count !== undefined &&
            (typeof count !== 'number' || !Number.isSafeInteger(count) || count < (key === 'aeroMax' ? 1 : 0))
          )
            bad('invalid target count', `${path}.${key}`, 'invalid-value');
        }
        if (target.transferred !== undefined && typeof target.transferred !== 'boolean')
          bad('transferred must be boolean', `${path}.transferred`, 'invalid-value');
      });
    }
    if (value.initialResources !== undefined) {
      if (!arrayAt(value.initialResources, `${at}.initialResources`, 'initialResources')) return;
      value.initialResources.forEach((entry, index) => {
        const entryPath = `${at}.initialResources[${index}]`;
        if (!objectAt(entry, entryPath, 'initial resources')) return;
        if (typeof entry.characterId !== 'number') {
          bad('characterId must be a number', `${entryPath}.characterId`, 'missing-field');
        }
        if (!objectAt(entry.resources, `${entryPath}.resources`, 'resources')) return;
        for (const [resource, amount] of Object.entries(entry.resources)) {
          if (resource.trim() === '')
            bad('resource name must not be empty', `${entryPath}.resources.<name>`, 'missing-field');
          if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) {
            bad(
              'resource initial values must be non-negative finite numbers',
              `${entryPath}.resources.${resource}`,
              'invalid-value',
            );
          }
        }
      });
    }
    if (value.limits !== undefined) {
      if (!arrayAt(value.limits, `${at}.limits`, 'limits')) return;
      value.limits.forEach((limit, index) => {
        const limitPath = `${at}.limits[${index}]`;
        if (!objectAt(limit, limitPath, 'limit')) return;
        if (typeof limit.resource !== 'string' || limit.resource.trim() === '') {
          bad('resource name is required', `${limitPath}.resource`, 'missing-field');
        }
        if (typeof limit.max !== 'number' || !Number.isFinite(limit.max) || limit.max < 0) {
          bad('resource max must be a non-negative finite number', `${limitPath}.max`, 'invalid-value');
        }
      });
    }
    if (value.assumptions !== undefined) {
      if (!Array.isArray(value.assumptions) || value.assumptions.some(item => typeof item !== 'string')) {
        bad('plan state assumptions must be a string array', `${at}.assumptions`, 'invalid-value');
      }
    }
  };
  const inspectHit = (hit: unknown, at: string): void => {
    if (!objectAt(hit, at, 'hit')) return;
    if (typeof hit.id !== 'string' || hit.id === '') bad('hit id is required', `${at}.id`, 'missing-field');
    if (typeof hit.ownerId !== 'number') bad('hit ownerId must be a number', `${at}.ownerId`, 'missing-field');
    if (!isRecord(hit.skill) || typeof hit.skill.type !== 'string') {
      bad('hit skill {type} is required', `${at}.skill`, 'missing-field');
    }
    if (!isRecord(hit.multiplier)) bad('hit multiplier is required', `${at}.multiplier`, 'missing-field');
    if (
      hit.coreVariants !== undefined &&
      (!Array.isArray(hit.coreVariants) ||
        hit.coreVariants.length !== 5 ||
        hit.coreVariants.some(
          (variant, index) =>
            !isRecord(variant) ||
            variant.damageId !== `121110521${index + 1}0` ||
            !Array.isArray(variant.values) ||
            !variant.values.length ||
            !variant.values.every(Number.isFinite),
        ))
    )
      bad('invalid frozen core variants', `${at}.coreVariants`, 'invalid-value');
    if (!isRecord(hit.source)) bad('hit source is required', `${at}.source`, 'missing-field');
    if (hit.triggeredBy !== undefined && !isRecord(hit.triggeredBy))
      bad('triggeredBy must be an object', `${at}.triggeredBy`);
  };
  const inspectEventHits = (state: unknown, hits: unknown, at: string): void => {
    if (!isRecord(state) || !Array.isArray(state.events) || !Array.isArray(hits)) return;
    const owners = new Map(hits.filter(isRecord).map(hit => [hit.id, hit.ownerId]));
    const seen = new Set<string>();
    state.events.forEach((event, eventIndex) => {
      if (!isRecord(event) || event.kind !== 'hit' || !Array.isArray(event.hitIds)) return;
      for (const [hitIndex, id] of event.hitIds.entries()) {
        if (typeof id !== 'string') continue;
        const ref = `${at}.state.events[${eventIndex}].hitIds[${hitIndex}]`;
        if (!owners.has(id)) bad(`event hitId ${id} is not a hit in this step`, ref, 'unknown-reference');
        else if (owners.get(id) !== event.characterId)
          bad('hit owner must match event characterId', ref, 'invalid-value');
        else if (seen.has(id)) bad('a hit can only be ordered once', ref, 'invalid-value');
        else seen.add(id);
      }
    });
  };
  const inspectStep = (step: unknown, at: string): void => {
    if (!objectAt(step, at, 'step')) return;
    if (typeof step.id !== 'string' || step.id === '') bad('step id is required', `${at}.id`, 'missing-field');
    if (typeof step.kind !== 'string') bad('step kind is required', `${at}.kind`, 'missing-field');
    if (!arrayAt(step.hits, `${at}.hits`, 'hits')) return;
    step.hits.forEach((hit, index) => {
      inspectHit(hit, `${at}.hits[${index}]`);
    });
    if (step.state !== undefined) {
      inspectStepState(step.state, `${at}.state`);
      inspectEventHits(step.state, step.hits, at);
    }
  };
  const inspectEffect = (effect: unknown, at: string): void => {
    if (!objectAt(effect, at, 'effect')) return;
    if (typeof effect.id !== 'string' || effect.id === '') bad('effect id is required', `${at}.id`, 'missing-field');
    if (typeof effect.kind !== 'string') bad('effect kind is required', `${at}.kind`, 'missing-field');
    if (typeof effect.value !== 'number') bad('effect value must be a number', `${at}.value`, 'missing-field');
    if (typeof effect.kind === 'string' && effect.unit !== effectUnit(effect.kind))
      bad('invalid effect unit', `${at}.unit`, 'unit-anomaly');
    if (effect.unit === 'layers' && (!Number.isInteger(effect.value) || Number(effect.value) < 0))
      bad('layers must be a non-negative integer', `${at}.value`);
    const scope = effect.scope;
    if (!isRecord(scope)) bad('effect scope is required', `${at}.scope`, 'missing-field');
    else if (!['global', 'round-interval', 'step-interval', 'step', 'hits'].includes(String(scope.kind)))
      bad(
        'unknown scope; use scope.kind=global with characterIds on the effect to filter owners',
        `${at}.scope.kind`,
        'invalid-value',
      );
    else if (
      scope.kind === 'hits' &&
      (!Array.isArray(scope.hitIds) || !scope.hitIds.every(id => typeof id === 'string'))
    )
      bad('hits scope requires an array of hit IDs', `${at}.scope.hitIds`, 'invalid-value');
    if (!isRecord(effect.source)) bad('effect source is required', `${at}.source`, 'missing-field');
  };
  const inspectEffects = (effects: unknown, at: string): void => {
    if (!arrayAt(effects, at, 'effects')) return;
    effects.forEach((effect, index) => {
      inspectEffect(effect, `${at}[${index}]`);
    });
  };
  const inspectSteps = (steps: unknown, at: string): void => {
    if (!arrayAt(steps, at, 'steps')) return;
    steps.forEach((step, index) => {
      inspectStep(step, `${at}[${index}]`);
    });
  };

  if (input.state !== undefined) inspectPlanState(input.state, `${path}.state`);
  if (
    input.coordinationSources !== undefined &&
    arrayAt(input.coordinationSources, `${path}.coordinationSources`, 'coordination sources')
  )
    input.coordinationSources.forEach((hit, i) => {
      inspectHit(hit, `${path}.coordinationSources[${i}]`);
    });
  if (Array.isArray(input.team)) {
    input.team.forEach((slot, index) => {
      const at = `${path}.team[${index}]`;
      if (!objectAt(slot, at, 'team slot')) return;
      if (typeof slot.id !== 'string') bad('team slot id is required', `${at}.id`, 'missing-field');
      if (typeof slot.characterId !== 'number')
        bad('characterId must be a number', `${at}.characterId`, 'missing-field');
    });
  }
  if (Array.isArray(input.assumptions)) {
    input.assumptions.forEach((item, index) => {
      const at = `${path}.assumptions[${index}]`;
      if (!objectAt(item, at, 'assumption')) return;
      if (typeof item.id !== 'string') bad('assumption id is required', `${at}.id`, 'missing-field');
      if (typeof item.text !== 'string') bad('assumption text is required', `${at}.text`, 'missing-field');
    });
  }
  if (Array.isArray(input.stageConditions)) {
    input.stageConditions.forEach((item, index) => {
      const at = `${path}.stageConditions[${index}]`;
      if (!objectAt(item, at, 'stage condition')) return;
      if (typeof item.id !== 'string') bad('stage condition id is required', `${at}.id`, 'missing-field');
      if (typeof item.text !== 'string') bad('stage condition text is required', `${at}.text`, 'missing-field');
    });
  }
  if (Array.isArray(input.templates)) {
    input.templates.forEach((template, index) => {
      const at = `${path}.templates[${index}]`;
      if (!objectAt(template, at, 'template')) return;
      if (typeof template.id !== 'string') bad('template id is required', `${at}.id`, 'missing-field');
      inspectSteps(template.steps, `${at}.steps`);
      if (template.effects !== undefined) inspectEffects(template.effects, `${at}.effects`);
    });
  }
  if (Array.isArray(input.effects)) inspectEffects(input.effects, `${path}.effects`);
  if (Array.isArray(input.rounds)) {
    input.rounds.forEach((round, index) => {
      const at = `${path}.rounds[${index}]`;
      if (!objectAt(round, at, 'round')) return;
      if (typeof round.id !== 'string') bad('round id is required', `${at}.id`, 'missing-field');
      if (typeof round.role !== 'string') bad('round role is required', `${at}.role`, 'missing-field');
      if (round.steps !== undefined) inspectSteps(round.steps, `${at}.steps`);
      if (round.extraSteps !== undefined) inspectSteps(round.extraSteps, `${at}.extraSteps`);
      if (round.effects !== undefined) inspectEffects(round.effects, `${at}.effects`);
      if (round.overrides !== undefined) {
        if (!arrayAt(round.overrides, `${at}.overrides`, 'overrides')) return;
        round.overrides.forEach((override, overrideIndex) => {
          const overridePath = `${at}.overrides[${overrideIndex}]`;
          if (!objectAt(override, overridePath, 'override')) return;
          if (typeof override.stepId !== 'string')
            bad('override stepId is required', `${overridePath}.stepId`, 'missing-field');
          if (override.hits !== undefined) {
            if (!arrayAt(override.hits, `${overridePath}.hits`, 'hits')) return;
            override.hits.forEach((hit, hitIndex) => {
              inspectHit(hit, `${overridePath}.hits[${hitIndex}]`);
            });
          }
          if (override.state !== undefined) inspectStepState(override.state, `${overridePath}.state`);
          if (override.omit !== true && Array.isArray(input.templates)) {
            const template = input.templates.find(item => isRecord(item) && item.id === round.templateId);
            const step = Array.isArray(template?.steps)
              ? template.steps.find((item: unknown) => isRecord(item) && item.id === override.stepId)
              : undefined;
            if (step) inspectEventHits(override.state ?? step.state, override.hits ?? step.hits, overridePath);
          }
        });
      }
      if (round.mechanismOverrides !== undefined) {
        if (!arrayAt(round.mechanismOverrides, `${at}.mechanismOverrides`, 'mechanism overrides')) return;
        round.mechanismOverrides.forEach((override, overrideIndex) => {
          const overridePath = `${at}.mechanismOverrides[${overrideIndex}]`;
          if (!objectAt(override, overridePath, 'mechanism override')) return;
          if (typeof override.instanceId !== 'string') {
            bad('instanceId is required', `${overridePath}.instanceId`, 'missing-field');
          }
        });
      }
    });
  }
  if (Array.isArray(input.summary)) {
    input.summary.forEach((line, index) => {
      const at = `${path}.summary[${index}]`;
      if (!objectAt(line, at, 'summary line')) return;
      if (typeof line.roundId !== 'string') bad('summary roundId is required', `${at}.roundId`, 'missing-field');
      inspectHit(line.hit, `${at}.hit`);
    });
  }
}

function pushId(seen: Set<string>, id: string, path: string, issues: CombatIssue[]): boolean {
  if (seen.has(id)) {
    issues.push(issue('duplicate-id', 'error', path, `duplicate id ${id}`));
    return false;
  }
  seen.add(id);
  return true;
}

function durationIssue(path: string, seconds: unknown, source: unknown, issues: CombatIssue[]): void {
  if (seconds === undefined && source === undefined) return;
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    issues.push(issue('plan-duration', 'error', path, 'duration must be a positive number supplied by the player'));
    return;
  }
  if (!SOURCES.has(source as TimingSource)) {
    issues.push(
      issue(
        'plan-duration',
        'error',
        `${path}Source`,
        'a duration needs source "stated" or "measured"; it is not inferred from inputs',
      ),
    );
  }
}

function applyOverride(step: PlanStep, round: CombatRound): PlanStep | undefined {
  const override = round.overrides?.find(item => item.stepId === step.id);
  if (!override) return step;
  if (override.omit === true) return undefined;
  return {
    ...step,
    ...(override.label === undefined ? {} : { label: override.label }),
    ...(override.note === undefined ? {} : { note: override.note }),
    ...(override.inWindow === undefined ? {} : { inWindow: override.inWindow }),
    ...(override.state === undefined ? {} : { state: override.state }),
    hits: override.hits ?? step.hits,
  };
}

/** The visible order and hit IDs must agree across settlement, inspection and local edits. */
export function roundSteps(round: CombatRound, template?: RotationTemplate): PlanStep[] {
  const steps: PlanStep[] = [];
  for (const step of template?.steps ?? round.steps ?? []) {
    const next = template ? applyOverride(step, round) : step;
    if (next) steps.push(next);
  }
  if (round.extraSteps) steps.push(...round.extraSteps);
  return steps;
}

export function expandCombatPlan(plan: CombatPlan, context: PlanContext): PlanExpansion {
  const issues: CombatIssue[] = [];
  const entries: DamageEntry[] = [];
  const steps: ExpandedStep[] = [];
  const authored: AuthoredHit[] = [];
  const templateIds = new Set<string>();
  const roundIds = new Set<string>();
  const templates = new Map<string, RotationTemplate>();

  if (plan.schema !== COMBAT_PLAN_SCHEMA || plan.version !== COMBAT_PLAN_VERSION) {
    issues.push(issue('schema', 'error', 'plan', 'combat plan schema or version is not supported'));
  }
  if (plan.team.length === 0) {
    issues.push(issue('missing-field', 'error', 'plan.team', 'a combat plan needs at least one team slot'));
  }
  const teamIds = new Set<string>();
  const teamCharacters = new Set<number>();
  for (const [index, slot] of plan.team.entries()) {
    const path = `plan.team[${index}]`;
    if (typeof slot.id !== 'string' || !pushId(teamIds, slot.id, `${path}.id`, issues)) continue;
    if (!context.characterIds.has(slot.characterId)) {
      issues.push(
        issue(
          'unknown-reference',
          'error',
          `${path}.characterId`,
          `character ${slot.characterId} is not in the snapshot`,
        ),
      );
    }
    teamCharacters.add(slot.characterId);
  }

  for (const [index, template] of plan.templates.entries()) {
    if (!pushId(templateIds, template.id, `plan.templates[${index}].id`, issues)) continue;
    templates.set(template.id, template);
    const stepIds = new Set<string>();
    const hitIds = new Set<string>();
    for (const [stepIndex, step] of template.steps.entries()) {
      const path = `plan.templates[${index}].steps[${stepIndex}]`;
      if (!STEP_KINDS.has(step.kind)) issues.push(issue('invalid-value', 'error', `${path}.kind`, 'unknown step kind'));
      if (!pushId(stepIds, step.id, `${path}.id`, issues)) continue;
      for (const [hitIndex, hit] of step.hits.entries()) {
        pushId(hitIds, hit.id, `${path}.hits[${hitIndex}].id`, issues);
      }
    }
  }

  for (const [index, round] of plan.rounds.entries()) {
    const path = `plan.rounds[${index}]`;
    if (!pushId(roundIds, round.id, `${path}.id`, issues)) continue;
    if (!ROLES.has(round.role)) issues.push(issue('invalid-value', 'error', `${path}.role`, 'unknown round role'));
    durationIssue(`${path}.durationSeconds`, round.durationSeconds, round.durationSource, issues);
    if (round.templateId !== undefined && round.steps !== undefined) {
      issues.push(issue('invalid-value', 'error', path, 'a round uses either a template or its own steps, not both'));
    }
    if (round.templateId !== undefined && !templates.has(round.templateId)) {
      issues.push(
        issue('unknown-reference', 'error', `${path}.templateId`, `template ${round.templateId} is not in the plan`),
      );
    }
    for (const [overrideIndex, override] of (round.overrides ?? []).entries()) {
      const template = round.templateId === undefined ? undefined : templates.get(round.templateId);
      const sourceSteps = template?.steps ?? round.steps ?? [];
      if (!sourceSteps.some(step => step.id === override.stepId)) {
        issues.push(
          issue(
            'unknown-reference',
            'error',
            `${path}.overrides[${overrideIndex}].stepId`,
            `step ${override.stepId} is not on round ${round.id}`,
          ),
        );
      }
    }
  }

  durationIssue('plan.timing.windowSeconds', plan.timing.windowSeconds, plan.timing.windowSource, issues);
  const windowUsable = usableDuration(plan.timing.windowSeconds, plan.timing.windowSource);
  if (plan.timing.windowSeconds === undefined && plan.timing.windowSource === undefined) {
    issues.push(
      issue('plan-duration', 'info', 'plan.timing.windowSeconds', '战斗窗口未知，只给出全局伤害，不计算全局 DPS'),
    );
  }

  const timings = roundTimings(plan);
  const ledger = plan.state?.actionResources ? evaluatePlanState(plan, context.characters) : undefined;
  const followUps = ledger?.followUps && new Map(ledger.followUps.map(item => [item.triggerEntryId, item]));
  const coordinated = ledger?.coordinated;
  let nextAttack = 0;
  const allowedEnemies = plan.enemyIds === undefined ? context.enemyIds : new Set(plan.enemyIds);
  for (const [index, enemyId] of (plan.enemyIds ?? []).entries()) {
    if (!context.enemyIds.has(enemyId)) {
      issues.push(
        issue('unknown-reference', 'error', `plan.enemyIds[${index}]`, `enemy ${enemyId} is not in the snapshot`),
      );
    }
  }

  if (plan.mode === 'steps') {
    for (const round of plan.rounds) {
      if (!roundIds.has(round.id)) continue;
      const template = round.templateId === undefined ? undefined : templates.get(round.templateId);
      if (round.templateId !== undefined && round.steps !== undefined) continue;
      if (round.templateId !== undefined && template === undefined) continue;
      const localSteps = new Set<string>();
      for (const step of roundSteps(round, template)) {
        if (localSteps.has(step.id)) {
          issues.push(
            issue('duplicate-id', 'error', `plan.rounds.${round.id}.steps.${step.id}`, `duplicate step ${step.id}`),
          );
          continue;
        }
        localSteps.add(step.id);
        const expanded = expandStep(round, step, template?.id, steps);
        const append = (hit: PlanHit) =>
          considerHit(
            hit,
            round,
            expanded,
            step,
            template?.id,
            roundIds,
            teamCharacters,
            allowedEnemies,
            authored,
            entries,
            issues,
          );
        const appendAttacks = (before: boolean) => {
          while (coordinated && nextAttack < coordinated.length) {
            const attack = coordinated[nextAttack];
            if (attack.roundId !== round.id || attack.stepId !== step.id || attack.beforeStep !== before) break;
            nextAttack++;
            const source = plan.coordinationSources?.find(h => h.ownerId === attack.characterId);
            const generated = coordinatedHit(source, attack);
            if (generated) {
              append(generated);
              const entry = entries.at(-1);
              if (entry?.id === attack.entryId && entry.attribution)
                entry.attribution.coordination = {
                  seconds: attack.seconds,
                  actionId: attack.actionId,
                  beforeStep: attack.beforeStep,
                };
            }
          }
        };
        if (coordinated) appendAttacks(true);
        for (const hit of step.hits) {
          append(hit);
          const follow = followUps?.get(`${round.id}::${hit.id}`);
          if (follow) append(followUpHit(hit, follow));
        }
        if (coordinated) appendAttacks(false);
      }
    }
  } else {
    for (const [index, line] of (plan.summary ?? []).entries()) {
      if (!roundIds.has(line.roundId)) {
        issues.push(
          issue(
            'unknown-reference',
            'error',
            `plan.summary[${index}].roundId`,
            `round ${line.roundId} is not in the plan`,
          ),
        );
        continue;
      }
      const round = plan.rounds.find(item => item.id === line.roundId);
      if (!round) continue;
      considerHit(
        line.hit,
        round,
        undefined,
        undefined,
        undefined,
        roundIds,
        teamCharacters,
        allowedEnemies,
        authored,
        entries,
        issues,
      );
    }
  }

  if (ledger && plan.state?.actionResources) {
    if (
      context.gameData?.version !== '3.8' ||
      context.gameData.lang !== 'zh' ||
      (plan.state.actionResources === 'v1'
        ? allowedEnemies.size !== 1
        : !plan.enemyIds?.length || allowedEnemies.size !== plan.enemyIds.length) ||
      plan.mode !== 'steps'
    ) {
      issues.push(
        issue(
          'state-resource',
          'error',
          'plan.state.actionResources',
          '动作账本需要 Nanoka 3.8/zh 步骤方案及唯一敌人 ID，v1 仅支持单目标',
        ),
      );
    }
    issues.push(...ledger.issues.filter(item => item.code === 'state-resource' || item.code === 'state-assumption'));
    const balances = new Map(ledger.actions?.flatMap(action => action.entryIds.map(id => [id, action] as const)));
    const targets = new Map(
      ledger.targetActions?.flatMap(action => action.hits.map(hit => [hit.entryId, hit.layers] as const)),
    );
    for (const [index, entry] of entries.entries()) {
      const { hit } = authored[index];
      const balance = balances.get(entry.id);
      const target = isFollowUp(hit.triggeredBy?.event)
        ? targets.get(`${authored[index].authorRoundId}::${hit.triggeredBy?.hitId}`)
        : targets.get(entry.id);
      if (target && entry.attribution) {
        entry.enemyId = target.enemyId;
        entry.attribution.target = target;
        if (target.heartLock !== undefined) entry.attribution.heartLock = target.heartLock;
      } else if (tracksTargets(plan.state.actionResources))
        issues.push(issue('state-resource', 'error', `entries.${entry.id}`, '命中缺少目标动作记录'));
      if (balance?.resource === '心识锁定' && balance.after !== undefined && entry.attribution)
        entry.attribution.heartLock = balance.after;
      if (hit.move?.id !== 'move:1211:2:5' && !hit.coreVariants) continue;
      if (!balance?.spent || balance.resource !== '黯核' || hit.multiplier.kind !== 'rate_lv') {
        issues.push(issue('state-resource', 'error', `entries.${entry.id}`, '放逐第二段缺少有效的黯核消耗记录'));
        continue;
      }
      const variant = hit.coreVariants?.[balance.spent - 1];
      if (!variant) continue;
      entry.multiplier = { ...hit.multiplier, ...variant };
      entry.skill = { ...hit.skill, id: variant.damageId };
      entry.source = { ...hit.source, ref: `skill.damage/${variant.damageId}` };
    }
  } else if (authored.some(item => item.hit.coreVariants)) {
    issues.push(issue('state-resource', 'error', 'plan.state.actionResources', '自动放逐变体需要动作账本'));
  }

  resolveTriggers(authored, entries, issues);
  const effects = materializeEffects(plan, templates, authored, issues);
  const turns: CombatTurn[] = plan.rounds
    .filter(round => roundIds.has(round.id))
    .map(round => ({
      id: round.id,
      ...(round.label === undefined ? {} : { label: round.label }),
    }));
  const conditions = plan.stageConditions.map(condition => condition.id);

  for (const timing of timings) {
    if (!windowUsable || !timing.placeable || timing.start === undefined || timing.end === undefined) continue;
    const windowEnd = plan.timing.windowSeconds ?? 0;
    const straddles = timing.start < windowEnd - WINDOW_EPSILON && timing.end > windowEnd + WINDOW_EPSILON;
    if (!straddles) continue;
    const settling = authored.filter(item => {
      const settlement = item.hit.settleRoundId ?? item.authorRoundId;
      return settlement === timing.id && item.explicitWindow === undefined;
    });
    if (settling.length === 0) continue;
    issues.push(
      issue(
        'plan-window',
        'info',
        `plan.rounds.${timing.id}`,
        `轮次 ${timing.id} 跨越战斗窗口，无法确定哪些伤害落在窗口内；请补充收尾安排。`,
      ),
    );
  }

  return { entries, effects, turns, conditions, steps, timings, windowUsable, issues };
}

function expandStep(
  round: CombatRound,
  step: PlanStep,
  templateId: string | undefined,
  steps: ExpandedStep[],
): ExpandedStep {
  const expanded: ExpandedStep = {
    id: `${round.id}::${step.id}`,
    roundId: round.id,
    templateStepId: step.id,
    ...(templateId === undefined ? {} : { templateId }),
    kind: step.kind,
    ...(step.label === undefined ? {} : { label: step.label }),
    ...(step.note === undefined ? {} : { note: step.note }),
    entryIds: [],
  };
  steps.push(expanded);
  return expanded;
}

function considerHit(
  hit: PlanHit,
  round: CombatRound,
  step: ExpandedStep | undefined,
  sourceStep: PlanStep | undefined,
  templateId: string | undefined,
  roundIds: Set<string>,
  teamCharacters: Set<number>,
  allowedEnemies: ReadonlySet<string>,
  authored: AuthoredHit[],
  entries: DamageEntry[],
  issues: CombatIssue[],
): void {
  const path = `plan.rounds.${round.id}.hits.${hit.id}`;
  if (!teamCharacters.has(hit.ownerId)) {
    issues.push(issue('unknown-reference', 'error', `${path}.ownerId`, `character ${hit.ownerId} is not on the team`));
    return;
  }
  if (hit.enemyId !== undefined && !allowedEnemies.has(hit.enemyId)) {
    issues.push(issue('unknown-reference', 'error', `${path}.enemyId`, `enemy ${hit.enemyId} is not in the plan`));
    return;
  }
  const settlementRound = hit.settleRoundId ?? round.id;
  if (!roundIds.has(settlementRound)) {
    issues.push(
      issue('unknown-reference', 'error', `${path}.settleRoundId`, `round ${settlementRound} is not in the plan`),
    );
    return;
  }
  const explicit = hit.inWindow ?? sourceStep?.inWindow ?? round.inWindow;
  const background = settlementRound !== round.id;
  const attribution: EntryAttribution = {
    localHitId: hit.id,
    authorRoundId: round.id,
    ...(step === undefined ? {} : { stepId: step.id }),
    ...(templateId === undefined ? {} : { templateId }),
    ...(step?.templateStepId === undefined ? {} : { templateStepId: step.templateStepId }),
    ...(explicit === undefined ? {} : { inWindow: explicit }),
    ...(background ? { background: true } : {}),
  };
  const entryId = `${round.id}::${hit.id}`;
  if (entries.some(item => item.id === entryId)) {
    issues.push(issue('duplicate-id', 'error', path, `duplicate hit ${hit.id} on round ${round.id}`));
    return;
  }
  const entry: DamageEntry = {
    id: entryId,
    ...(hit.label === undefined ? {} : { label: hit.label }),
    ownerId: hit.ownerId,
    turnId: settlementRound,
    ...(hit.enemyId === undefined ? {} : { enemyId: hit.enemyId }),
    skill: hit.skill,
    formula: hit.formula,
    ...(hit.tuneKind === undefined ? {} : { tuneKind: hit.tuneKind }),
    ...(hit.triggeredBy?.event === undefined ? {} : { triggeredBy: { event: hit.triggeredBy.event } }),
    element: hit.element,
    damageType: hit.damageType,
    baseStat: hit.baseStat,
    multiplier: hit.multiplier,
    hits: hit.hits,
    canCrit: hit.canCrit,
    ...(hit.requires === undefined ? {} : { requires: hit.requires }),
    source: hit.source,
    attribution,
  };
  entries.push(entry);
  if (step) step.entryIds.push(entryId);
  authored.push({
    hit,
    authorRoundId: round.id,
    ...(step === undefined ? {} : { step }),
    ...(templateId === undefined ? {} : { templateId }),
    ...(explicit === undefined ? {} : { explicitWindow: explicit }),
  });
}

function resolveTriggers(authored: AuthoredHit[], entries: DamageEntry[], issues: CombatIssue[]): void {
  for (const item of authored) {
    const hitId = item.hit.triggeredBy?.hitId;
    if (hitId === undefined) continue;
    const entry = entries.find(
      candidate =>
        candidate.attribution?.localHitId === item.hit.id && candidate.attribution.authorRoundId === item.authorRoundId,
    );
    if (!entry) continue;
    const sameRound = entries.find(
      candidate =>
        candidate.attribution?.localHitId === hitId && candidate.attribution.authorRoundId === item.authorRoundId,
    );
    const anywhere = entries.filter(candidate => candidate.attribution?.localHitId === hitId || candidate.id === hitId);
    const target = sameRound ?? (anywhere.length === 1 ? anywhere[0] : undefined);
    if (!target) {
      issues.push(
        issue(
          'unknown-reference',
          'error',
          `plan.rounds.${item.authorRoundId}.hits.${item.hit.id}.triggeredBy`,
          anywhere.length > 1 ? `hit ${hitId} is ambiguous; name the round` : `hit ${hitId} is not in the plan`,
        ),
      );
      continue;
    }
    entry.triggeredBy = {
      entryId: target.id,
      ...(item.hit.triggeredBy?.event === undefined ? {} : { event: item.hit.triggeredBy.event }),
    };
  }
}

function roundTimings(plan: CombatPlan): RoundTiming[] {
  let cursor = 0;
  let blocked = false;
  return plan.rounds.map((round, index) => {
    const usable = usableDuration(round.durationSeconds, round.durationSource);
    if (!usable) blocked = true;
    const timing: RoundTiming = {
      id: round.id,
      index,
      ...(usable ? { duration: round.durationSeconds, durationSource: round.durationSource } : {}),
      durationUsable: usable,
      placeable: usable && !blocked,
      ...(round.inWindow === undefined ? {} : { explicitWindow: round.inWindow }),
    };
    if (timing.placeable && usable) {
      timing.start = cursor;
      timing.end = cursor + (round.durationSeconds as number);
      cursor = timing.end;
    } else if (!usable) {
      blocked = true;
    }
    return timing;
  });
}

interface EffectSite {
  effect: PlanEffect;
  path: string;
  templateId?: string;
  roundId?: string;
}

function materializeEffects(
  plan: CombatPlan,
  templates: Map<string, RotationTemplate>,
  authored: AuthoredHit[],
  issues: CombatIssue[],
): CombatEffect[] {
  const sites: EffectSite[] = [];
  for (const [index, effect] of plan.effects.entries()) {
    sites.push({ effect, path: `plan.effects[${index}]` });
  }
  for (const template of templates.values()) {
    for (const [index, effect] of (template.effects ?? []).entries()) {
      sites.push({ effect, path: `plan.templates.${template.id}.effects[${index}]`, templateId: template.id });
    }
  }
  for (const round of plan.rounds) {
    for (const [index, effect] of (round.effects ?? []).entries()) {
      sites.push({ effect, path: `plan.rounds.${round.id}.effects[${index}]`, roundId: round.id });
    }
  }
  const effects: CombatEffect[] = [];
  const ids = new Set<string>();
  for (const site of sites) {
    const rounds = targetRounds(plan, site, issues);
    let scoped = 0;
    for (const round of rounds) {
      const inScope = authored.filter(item => item.authorRoundId === round.id && scopeMatchesHit(item, site, plan));
      scoped += inScope.length;
      const matches = inScope.filter(item => filtersMatch(item, site.effect));
      if (matches.length === 0) continue;
      const id = effectId(site, round.id);
      if (ids.has(id)) {
        issues.push(issue('duplicate-id', 'error', site.path, `duplicate effect ${site.effect.id}`));
        continue;
      }
      ids.add(id);
      effects.push(
        toCombatEffect(
          site.effect,
          id,
          matches.map(item => entryIdOf(item)),
        ),
      );
    }
    if (scoped === 0) reportUnmatchedScope(site, plan, issues);
  }
  return effects;
}

function entryIdOf(item: AuthoredHit): string {
  return `${item.authorRoundId}::${item.hit.id}`;
}

function effectId(site: EffectSite, roundId: string): string {
  const scope = site.effect.scope;
  const template = site.templateId ?? ('templateId' in scope ? scope.templateId : undefined);
  return ['plan', roundId, template, site.effect.id].filter(part => part !== undefined && part !== '').join('::');
}

function targetRounds(plan: CombatPlan, site: EffectSite, issues: CombatIssue[]): CombatRound[] {
  if (site.roundId !== undefined) {
    const round = plan.rounds.find(item => item.id === site.roundId);
    return round ? [round] : [];
  }
  const scope = site.effect.scope;
  if (scope.kind === 'round-interval') {
    const from = plan.rounds.findIndex(item => item.id === scope.fromRoundId);
    const to = plan.rounds.findIndex(item => item.id === scope.toRoundId);
    if (from < 0 || to < 0 || from > to) {
      issues.push(
        issue('unknown-reference', 'error', `${site.path}.scope`, 'round interval does not match the plan order'),
      );
      return [];
    }
    return plan.rounds.slice(from, to + 1);
  }
  const templateId = site.templateId ?? ('templateId' in scope ? scope.templateId : undefined);
  if (templateId !== undefined) {
    const rounds = plan.rounds.filter(item => item.templateId === templateId);
    if (rounds.length === 0) {
      issues.push(
        issue('unknown-reference', 'error', `${site.path}.scope.templateId`, `template ${templateId} is not used`),
      );
    }
    return rounds;
  }
  if (scope.kind === 'global') return plan.rounds;
  if (plan.mode === 'summary' && scope.kind === 'hits') return plan.rounds;
  if (scope.kind === 'step' || scope.kind === 'step-interval' || scope.kind === 'hits') {
    issues.push(
      issue('unknown-reference', 'error', `${site.path}.scope`, 'step or hit scope needs a template or a round'),
    );
  }
  return [];
}

function filtersMatch(item: AuthoredHit, effect: PlanEffect): boolean {
  if (
    effect.characterIds !== undefined &&
    effect.characterIds.length > 0 &&
    !effect.characterIds.includes(item.hit.ownerId)
  ) {
    return false;
  }
  if (effect.damageTypes !== undefined && effect.damageTypes.length > 0) {
    const type = damageTypeOf(item.hit);
    if (type === undefined || !effect.damageTypes.includes(type)) return false;
  }
  if (effect.elements !== undefined && effect.elements.length > 0) {
    const element = ELEMENT_BY_ID[item.hit.element];
    if (element === undefined || !effect.elements.includes(element)) return false;
  }
  return true;
}

function reportUnmatchedScope(site: EffectSite, plan: CombatPlan, issues: CombatIssue[]): void {
  const scope = site.effect.scope;
  if (scope.kind === 'global' || scope.kind === 'round-interval') return;
  if (scope.kind === 'hits') {
    if (scope.hitIds.length === 0) {
      issues.push(issue('invalid-value', 'error', `${site.path}.scope.hitIds`, 'hit scope needs at least one hit id'));
      return;
    }
    const known = new Set(planHitIds(plan, site));
    const missing = scope.hitIds.filter(id => !known.has(id));
    if (missing.length > 0) {
      issues.push(
        issue(
          'unknown-reference',
          'error',
          `${site.path}.scope.hitIds`,
          `hit ${missing.join(', ')} is not in the plan`,
        ),
      );
    }
    return;
  }
  if (scope.kind === 'step' || scope.kind === 'step-interval') {
    const ids = new Set(stepsFor(site, plan).map(step => step.id));
    const referenced = scope.kind === 'step' ? [scope.stepId] : [scope.fromStepId, scope.toStepId];
    if (referenced.some(id => !ids.has(id))) {
      issues.push(
        issue('unknown-reference', 'error', `${site.path}.scope`, 'step scope does not match a template or round'),
      );
    }
  }
}

function planHitIds(plan: CombatPlan, site: EffectSite): string[] {
  const ids: string[] = [];
  for (const step of stepsFor(site, plan)) for (const hit of step.hits) ids.push(hit.id);
  if (site.roundId !== undefined) {
    const round = plan.rounds.find(item => item.id === site.roundId);
    for (const step of round?.extraSteps ?? []) for (const hit of step.hits) ids.push(hit.id);
    for (const override of round?.overrides ?? []) for (const hit of override.hits ?? []) ids.push(hit.id);
  }
  for (const line of plan.summary ?? []) ids.push(line.hit.id);
  return ids;
}

function scopeMatchesHit(item: AuthoredHit, site: EffectSite, plan: CombatPlan): boolean {
  const scope = site.effect.scope;
  if (scope.kind === 'global' || scope.kind === 'round-interval') return true;
  const steps = stepsFor(site, plan);
  if (scope.kind === 'step') return item.step?.templateStepId === scope.stepId;
  if (scope.kind === 'step-interval') {
    const from = steps.findIndex(step => step.id === scope.fromStepId);
    const to = steps.findIndex(step => step.id === scope.toStepId);
    if (from < 0 || to < 0 || from > to) return false;
    const allowed = new Set(steps.slice(from, to + 1).map(step => step.id));
    return item.step?.templateStepId !== undefined && allowed.has(item.step.templateStepId);
  }
  if (scope.kind === 'hits') return scope.hitIds.includes(item.hit.id);
  return false;
}

function stepsFor(site: EffectSite, plan: CombatPlan): PlanStep[] {
  const templateId = site.templateId ?? ('templateId' in site.effect.scope ? site.effect.scope.templateId : undefined);
  if (templateId !== undefined) return plan.templates.find(template => template.id === templateId)?.steps ?? [];
  if (site.roundId !== undefined) {
    const round = plan.rounds.find(candidate => candidate.id === site.roundId);
    const template =
      round?.templateId === undefined ? undefined : plan.templates.find(item => item.id === round.templateId);
    return [...(template?.steps ?? round?.steps ?? []), ...(round?.extraSteps ?? [])];
  }
  return [];
}

function toCombatEffect(effect: PlanEffect, id: string, entryIds: string[]): CombatEffect {
  return {
    id,
    ...(effect.label === undefined ? {} : { label: effect.label }),
    kind: effect.kind,
    value: effect.value,
    unit: effect.unit,
    scope: { kind: 'entries', entryIds },
    ...(effect.elements === undefined ? {} : { element: effect.elements }),
    ...(effect.damageTypes === undefined ? {} : { damageType: effect.damageTypes }),
    ...(effect.requires === undefined ? {} : { requires: effect.requires }),
    ...(effect.condition === undefined ? {} : { condition: effect.condition }),
    source: effect.source,
    origin: 'plan',
  };
}

export function classifyPlacement(
  explicit: boolean | undefined,
  timing: RoundTiming | undefined,
  windowUsable: boolean,
  windowSeconds: number | undefined,
): 'inside' | 'outside' | 'unresolved' | 'unwindowed' {
  if (!windowUsable || windowSeconds === undefined) return 'unwindowed';
  if (timing?.placeable && timing.start !== undefined && timing.end !== undefined) {
    if (timing.end <= windowSeconds + WINDOW_EPSILON) return 'inside';
    if (timing.start >= windowSeconds - WINDOW_EPSILON) return 'outside';
    if (explicit === true) return 'inside';
    if (explicit === false) return 'outside';
    return 'unresolved';
  }
  if (explicit === true) return 'inside';
  if (explicit === false) return 'outside';
  return 'unresolved';
}
