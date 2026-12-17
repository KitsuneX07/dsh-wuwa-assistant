// Ordered, explicit rotation events resolve ideal-flow coverage without inferring seconds or
// front-field ownership from damage attribution.

import type {
  CombatCharacter,
  CombatIssue,
  CombatPlan,
  DamageEntry,
  MechanismDefinition,
  MechanismInstance,
  MechanismPlan,
  PlanEvent,
  PlanHit,
} from './contracts.ts';
import { mechanismEquipmentMatchesBuild, mechanismScopeMatchesEntry } from './mechanics.ts';
import { roundSteps } from './plan.ts';
import { isFollowUp } from './follow-ups.ts';
import { tracksTargets } from './contracts.ts';

export interface MechanismEventHit {
  instanceId: string;
  definitionId: string;
  entryId: string;
  roundId: string;
  authorRoundId: string;
  stepId: string;
  targetCharacterId: number;
  parameters: Record<string, number>;
}

export interface MechanismEventActivation {
  instanceId: string;
  definitionId: string;
  name: string;
  trigger: string;
  triggerRoundId: string;
  triggerStepId: string;
  targetCharacterId?: number;
  coveredEntryIds: string[];
}

export interface MechanismEventReport {
  issues: CombatIssue[];
  hits: MechanismEventHit[];
  activations: MechanismEventActivation[];
}

interface MutableActivation {
  trigger: string;
  triggerRoundId: string;
  triggerStepId: string;
  pending: boolean;
  active: boolean;
  targetIds: number[];
  parameters: Record<string, number>;
  hits: Map<string, MechanismEventHit>;
  coveredStepKeys: Set<string>;
}

function issue(path: string, detail: string): CombatIssue {
  return { code: 'mechanism-condition', severity: 'assumption', path, detail };
}

function triggerOf(definition: MechanismDefinition): string | undefined {
  return (
    definition.timing?.trigger ??
    (definition.requiresConditions?.length === 1 ? definition.requiresConditions[0] : undefined)
  );
}

function modeKey(mode: string): string {
  return mode.replace(/共鸣模态|共鸣回路|模态|状态|[·\s]/g, '');
}

function matchesEntry(definition: MechanismDefinition, entry: DamageEntry): boolean {
  return mechanismScopeMatchesEntry(definition.scope, entry);
}

export function mechanismEventReadinessIssue(
  instance: MechanismInstance,
  definition: MechanismDefinition,
  characters: readonly CombatCharacter[],
): string | undefined {
  if (characters.length === 0) return undefined;
  const owner = characters.find(character => character.id === instance.characterId);
  if (!owner) return `${definition.name} 的持有者不在当前快照中；未自动计入`;
  if (definition.characterIds.length > 0 && !definition.characterIds.includes(owner.id))
    return `${definition.name} 不适用于持有者 ${owner.id}；未自动计入`;
  if (definition.requiresChain !== undefined && (owner.chains ?? 0) < definition.requiresChain)
    return `${definition.name} 需要共鸣链 ${definition.requiresChain}，当前只有 ${owner.chains ?? 0} 链；未自动计入`;
  if (definition.equipment && !mechanismEquipmentMatchesBuild(owner.rebuild, definition.equipment))
    return `${definition.name} 的装备条件未满足；未自动计入`;
  if (
    definition.equipment?.kind === 'weapon' &&
    definition.operations.some(
      operation => operation.kind !== 'attributeConversion' && operation.amount.formula === 'weaponRank',
    ) &&
    owner.rebuild?.weapon?.resonanceLevel === undefined
  )
    return `${definition.name} 缺少武器谐振阶数；未自动计入`;
  return undefined;
}

function initialParameters(instance: MechanismInstance, definition: MechanismDefinition): Record<string, number> {
  const values: Record<string, number> = {};
  for (const parameter of definition.parameters)
    values[parameter.id] = instance.parameters?.[parameter.id] ?? parameter.default;
  Object.assign(values, definition.eventBehavior?.initialParameters);
  return values;
}

function transitionMatches(
  event: PlanEvent,
  transition: NonNullable<NonNullable<MechanismDefinition['eventBehavior']>['transitions']>[number],
): boolean {
  const when = transition.when;
  if (event.kind === 'apply') {
    return when.kind === 'apply' && (when.effect === undefined || event.effect === when.effect);
  }
  if (event.kind === 'cast') {
    return when.kind === 'cast' && (when.trigger === undefined || event.trigger === when.trigger);
  }
  if (event.kind === 'hit') {
    return when.kind === 'hit' && (when.trigger === undefined || event.trigger === when.trigger);
  }
  return false;
}

function updateParameters(
  parameters: Record<string, number>,
  definition: MechanismDefinition,
  changes: NonNullable<NonNullable<MechanismDefinition['eventBehavior']>['transitions']>[number]['changes'],
): boolean {
  const next = { ...parameters };
  for (const change of changes) {
    const spec = definition.parameters.find(item => item.id === change.parameter);
    const current = next[change.parameter];
    if (!spec || current === undefined || !Number.isFinite(current)) return false;
    const value =
      change.action === 'set'
        ? change.value
        : change.action === 'add'
          ? Math.min(spec.max, current + change.value)
          : Math.max(spec.min, current - change.value);
    if (!Number.isFinite(value) || value < spec.min || value > spec.max || (spec.integer && !Number.isInteger(value))) {
      return false;
    }
    next[change.parameter] = value;
  }
  Object.assign(parameters, next);
  return true;
}

function outputEntries(stepHits: PlanHit[], roundId: string, entries: ReadonlyMap<string, DamageEntry>): DamageEntry[] {
  return stepHits.flatMap(hit => {
    const entry = entries.get(`${roundId}::${hit.id}`);
    return entry === undefined ? [] : [entry];
  });
}

/** Resolve ideal-flow coverage from ordered declarations; time is deliberately diagnostic only. */
export function evaluateMechanismEvents(
  plan: CombatPlan,
  mechanismPlan: MechanismPlan | undefined,
  entries: readonly DamageEntry[],
  conditions: readonly string[] = [],
  selectionOverrides: ReadonlyMap<string, readonly string[]> = new Map(),
  manualInstanceIds: ReadonlySet<string> = new Set(),
  characters: readonly CombatCharacter[] = [],
): MechanismEventReport {
  const report: MechanismEventReport = { issues: [], hits: [], activations: [] };
  if (!mechanismPlan || plan.mode !== 'steps') return report;
  const definitions = new Map(
    mechanismPlan.definitions.map(definition => [`${definition.id}@${definition.version}`, definition]),
  );
  const entryMap = new Map(entries.map(entry => [entry.id, entry]));
  const coordinated = new Map<string, DamageEntry[]>();
  if (plan.state?.coordination)
    for (const entry of entries) {
      const step = entry.attribution?.stepId;
      if (!step || !entry.attribution?.coordination) continue;
      const list = coordinated.get(step) ?? [];
      list.push(entry);
      coordinated.set(step, list);
    }
  const followUps = plan.state?.lingyangFollowUp
    ? new Map(
        entries.filter(entry => isFollowUp(entry.triggeredBy?.event)).map(entry => [entry.triggeredBy?.entryId, entry]),
      )
    : undefined;
  const teamIds = plan.team.map(slot => slot.characterId);
  const templates = new Map(plan.templates.map(template => [template.id, template]));

  for (const instance of mechanismPlan.instances) {
    if (instance.enabled === false || instance.coverageMode !== 'ideal-flow') continue;
    if (instance.verification !== 'verified') continue;
    const definition = definitions.get(`${instance.definitionId}@${instance.definitionVersion}`);
    if (definition?.verification !== 'verified' || definition.unsupported) continue;
    const erosion =
      definition.id === 'cartethyia.blade.erosion' &&
      definition.version === '1.0.0' &&
      tracksTargets(plan.state?.actionResources);
    const lock =
      definition.id === 'qingxiao.heart-lock.deepen' &&
      ((definition.version === '3.0.0' && plan.state?.actionResources === 'v1') ||
        (definition.version === '4.0.0' && tracksTargets(plan.state?.actionResources)));
    if (erosion || lock) {
      if (
        instance.characterId !== (erosion ? 1409 : 1413) ||
        mechanismEventReadinessIssue(instance, definition, characters)
      )
        continue;
      for (const entry of entries) {
        const ref = entry.attribution;
        const layers = erosion ? Math.min(5, ref?.target?.aero ?? 0) : ref?.heartLock;
        if (!ref?.stepId || !layers || !matchesEntry(definition, entry)) continue;
        const round = plan.rounds.find(item => item.id === entry.turnId);
        const selections = [
          instance.selectedEntryIds,
          selectionOverrides.get(instance.id),
          round?.mechanismOverrides?.find(item => item.instanceId === instance.id)?.hitIds,
        ];
        if (selections.some(ids => ids && !ids.includes(entry.id) && !ids.includes(ref.localHitId))) continue;
        report.hits.push({
          instanceId: instance.id,
          definitionId: definition.id,
          entryId: entry.id,
          roundId: entry.turnId,
          authorRoundId: ref.authorRoundId,
          stepId: ref.stepId,
          targetCharacterId: entry.ownerId,
          parameters: { layers },
        });
      }
      continue;
    }
    if (!definition.timing) continue;
    const trigger = triggerOf(definition);
    const path = `mechanisms.instances.${instance.id}.events`;
    const readiness = mechanismEventReadinessIssue(instance, definition, characters);
    if (readiness) {
      report.issues.push(issue(path, readiness));
      continue;
    }
    if (
      (instance.condition?.status === 'confirmed' && instance.condition.basis === 'player') ||
      manualInstanceIds.has(instance.id)
    ) {
      continue;
    }
    if (trigger === undefined) {
      report.issues.push(issue(path, `${definition.name} 需要明确 timing.trigger 才能从事件推导覆盖`));
      continue;
    }
    const missingConditions = (definition.requiresConditions ?? []).filter(
      condition => condition !== trigger && !conditions.includes(condition),
    );
    if (missingConditions.length > 0) {
      report.issues.push(issue(path, `${definition.name} 缺少前提状态 ${missingConditions.join(', ')}；未自动计入`));
      continue;
    }
    const manualTargets = instance.targetCharacterIds;
    if (definition.scope.selectedTargets && !definition.scope.nextCharacter && !manualTargets?.length) {
      report.issues.push(issue(path, `${definition.name} 需要明确受益角色；未推测目标`));
      continue;
    }
    if (definition.entrySelection === 'explicit' && (instance.selectedEntryIds?.length ?? 0) === 0) {
      report.issues.push(issue(path, `${definition.name} 需要手动选择受益分段；没有自动扩展范围`));
      continue;
    }

    const generations: MutableActivation[] = [];
    let active: MutableActivation | undefined;
    let pending: MutableActivation | undefined;
    let ownerMode: string | undefined;
    let modeMismatchReported = false;
    const start = (roundId: string, stepId: string): void => {
      if (definition.eventBehavior?.retrigger === 'stack' && active?.active) return;
      const generation: MutableActivation = {
        trigger,
        triggerRoundId: roundId,
        triggerStepId: stepId,
        pending: definition.scope.nextCharacter === true,
        active: definition.scope.nextCharacter !== true,
        targetIds: definition.scope.nextCharacter
          ? []
          : definition.scope.selectedTargets
            ? [...(manualTargets ?? [])]
            : definition.scope.team
              ? [...teamIds]
              : definition.scope.characterIds?.length
                ? [...definition.scope.characterIds]
                : [instance.characterId],
        parameters: initialParameters(instance, definition),
        hits: new Map(),
        coveredStepKeys: new Set(),
      };
      generations.push(generation);
      active = generation.active ? generation : undefined;
      pending = generation.pending ? generation : undefined;
    };
    const startOnDeclaredTrigger = (roundId: string, stepId: string, eventTrigger: string, actorId?: number): void => {
      if (eventTrigger !== trigger || (actorId !== undefined && actorId !== instance.characterId)) return;
      const requiredMode = definition.eventBehavior?.ownerModeForTrigger;
      if (requiredMode && ownerMode === undefined && definition.eventBehavior?.requiresExplicitMode) {
        if (!modeMismatchReported) report.issues.push(issue(path, `${definition.name} 需要先声明${requiredMode}状态`));
        modeMismatchReported = true;
        return;
      }
      if (requiredMode !== undefined && ownerMode !== undefined && modeKey(ownerMode) !== modeKey(requiredMode)) {
        if (!modeMismatchReported) {
          report.issues.push(
            issue(path, `${definition.name} 的持有者触发时处于 ${ownerMode}，要求 ${requiredMode}；未自动计入`),
          );
          modeMismatchReported = true;
        }
        return;
      }
      start(roundId, stepId);
    };
    const recordEntry = (
      generation: MutableActivation | undefined,
      entry: DamageEntry,
      roundId: string,
      stepId: string,
    ): void => {
      if (!generation?.active) return;
      for (const targetId of generation.targetIds) {
        if (entry.ownerId !== targetId || !matchesEntry(definition, entry)) continue;
        const authorRoundId = entry.attribution?.authorRoundId ?? entry.turnId;
        generation.coveredStepKeys.add(`${roundId}::${stepId}`);
        generation.hits.set(entry.id, {
          instanceId: instance.id,
          definitionId: definition.id,
          entryId: entry.id,
          roundId: entry.turnId,
          authorRoundId,
          stepId,
          targetCharacterId: targetId,
          parameters: { ...generation.parameters },
        });
      }
    };
    const recordHit: typeof recordEntry = (generation, entry, roundId, stepId) => {
      recordEntry(generation, entry, roundId, stepId);
      const follow = followUps?.get(entry.id);
      if (follow) recordEntry(generation, follow, roundId, stepId);
    };
    const applyTransitions = (event: PlanEvent): void => {
      if (!active?.active) return;
      for (const transition of definition.eventBehavior?.transitions ?? []) {
        if (!transitionMatches(event, transition)) continue;
        const actorMatches =
          transition.actor === undefined ||
          transition.actor === 'any' ||
          (transition.actor === 'owner' && event.characterId === instance.characterId) ||
          (transition.actor === 'target' && active.targetIds.includes(event.characterId)) ||
          (transition.actor === 'team' && teamIds.includes(event.characterId));
        if (!actorMatches) continue;
        if (!updateParameters(active.parameters, definition, transition.changes)) {
          report.issues.push(issue(path, `${definition.name} 的事件状态变化缺少有效参数或超出已知范围；未应用该变化`));
        }
      }
    };
    const processEvent = (event: PlanEvent, roundId: string, stepId: string, stepHits: PlanHit[]): void => {
      if (event.kind === 'switch') {
        if (
          active &&
          definition.eventBehavior?.expiresOnTargetSwitch !== false &&
          definition.scope.nextCharacter &&
          !active.targetIds.includes(event.characterId)
        )
          active = undefined;
        if (pending) {
          if (event.characterId === instance.characterId) {
            report.issues.push(issue(path, `${definition.name} 不能转交给施放者自身`));
            pending = undefined;
            return;
          }
          const selected = instance.targetCharacterIds;
          if (selected && selected.length > 0 && !selected.includes(event.characterId)) {
            report.issues.push(
              issue(path, `${definition.name} 的手选受益角色与触发后的下一位登场角色不一致；本次未计入`),
            );
            pending = undefined;
            return;
          }
          pending.active = true;
          pending.pending = false;
          pending.targetIds = [event.characterId];
          active = pending;
          pending = undefined;
        }
        return;
      }
      if (event.kind === 'mode-change' && event.characterId === instance.characterId) {
        const previousMode = ownerMode;
        const sameMode =
          previousMode !== undefined && event.mode !== undefined && modeKey(previousMode) === modeKey(event.mode);
        ownerMode = event.mode;
        if (definition.eventBehavior?.expiresOnOwnerModeChange && !sameMode) {
          active = undefined;
          pending = undefined;
        }
        return;
      }
      if (event.kind === 'hit') {
        const selectedHits = outputEntries(
          stepHits.filter(hit => event.hitIds.includes(hit.id)),
          roundId,
          entryMap,
        );
        for (const entry of selectedHits) recordHit(active, entry, roundId, stepId);
      }
      if (event.kind === 'cast' || event.kind === 'hit') {
        if (event.trigger !== undefined) startOnDeclaredTrigger(roundId, stepId, event.trigger, event.characterId);
      }
      applyTransitions(event);
    };

    let foundTrigger = false;
    for (const [roundIndex, round] of plan.rounds.entries()) {
      if (roundIndex > 0 && definition.eventBehavior?.persistsAcrossRounds !== true) {
        if (active?.active || pending?.pending) {
          report.issues.push(
            issue(
              path,
              `${definition.name} 的自动事件状态在轮次 ${plan.rounds[roundIndex - 1]?.id ?? '?'} 结束；跨轮覆盖未声明，未按持续秒数延伸`,
            ),
          );
        }
        active = undefined;
        pending = undefined;
      }
      const template = round.templateId === undefined ? undefined : templates.get(round.templateId);
      for (const step of roundSteps(round, template)) {
        const stepKey = `${round.id}::${step.id}`;
        const attacks = coordinated.get(stepKey);
        if (attacks)
          for (const entry of attacks)
            if (entry.attribution?.coordination?.beforeStep) recordEntry(active, entry, round.id, step.id);
        const declaredActor = step.state?.characterId;
        const stepEvents = step.state?.events ?? [];
        const traces = step.state?.actions ?? [];
        const hasManualEvents = stepEvents.some(event => event.origin !== 'compact' && event.origin !== 'derived');
        const traceMode = traces.length > 0 && !hasManualEvents;
        const stepHitIds = new Set(step.hits.map(hit => hit.id));
        const staleTraceIds = new Set(
          traceMode ? traces.filter(trace => trace.hitIds?.some(id => !stepHitIds.has(id))).map(trace => trace.id) : [],
        );
        for (const eventTrigger of step.state?.triggers ?? []) {
          if (eventTrigger === trigger && declaredActor === instance.characterId) {
            foundTrigger = true;
            startOnDeclaredTrigger(round.id, step.id, eventTrigger, declaredActor);
          }
        }
        for (const event of stepEvents) {
          if (
            (event.kind === 'cast' || event.kind === 'hit') &&
            event.trigger === trigger &&
            event.characterId === instance.characterId &&
            !(event.traceId !== undefined && staleTraceIds.has(event.traceId))
          ) {
            foundTrigger = true;
          }
          if (!traceMode) processEvent(event, round.id, step.id, step.hits);
        }
        if (traceMode) {
          const tracesById = new Map(traces.map(trace => [trace.id, trace]));
          const eventsByTrace = new Map<string, PlanEvent[]>();
          const untracedEvents: PlanEvent[] = [];
          for (const event of stepEvents) {
            if (event.traceId !== undefined && tracesById.has(event.traceId)) {
              const list = eventsByTrace.get(event.traceId) ?? [];
              list.push(event);
              eventsByTrace.set(event.traceId, list);
            } else {
              untracedEvents.push(event);
            }
          }
          for (const event of untracedEvents) processEvent(event, round.id, step.id, step.hits);
          const processed = new Set<string>();
          const processHits = (hitIds: readonly string[]): void => {
            const selected = step.hits.filter(hit => hitIds.includes(hit.id) && !processed.has(hit.id));
            for (const entry of outputEntries(selected, round.id, entryMap)) {
              recordHit(active, entry, round.id, step.id);
            }
            for (const hit of selected) processed.add(hit.id);
          };
          for (const trace of traces) {
            if (staleTraceIds.has(trace.id)) continue;
            for (const event of eventsByTrace.get(trace.id) ?? []) {
              processEvent(event, round.id, step.id, step.hits);
            }
            if (trace.hitIds !== undefined && trace.hitIds.length > 0) processHits(trace.hitIds);
          }
          for (const entry of outputEntries(
            step.hits.filter(hit => !processed.has(hit.id)),
            round.id,
            entryMap,
          )) {
            recordHit(active, entry, round.id, step.id);
          }
        } else {
          const handled = new Set(stepEvents.flatMap(event => (event.kind === 'hit' ? event.hitIds : [])));
          for (const entry of outputEntries(
            step.hits.filter(hit => !handled.has(hit.id)),
            round.id,
            entryMap,
          )) {
            recordHit(active, entry, round.id, step.id);
          }
        }
        if (attacks)
          for (const entry of attacks)
            if (!entry.attribution?.coordination?.beforeStep) recordEntry(active, entry, round.id, step.id);
        const maxCoveredSteps = definition.eventBehavior?.maxCoveredSteps;
        if (maxCoveredSteps !== undefined) {
          for (const generation of generations) {
            if (
              generation.active &&
              generation.coveredStepKeys.has(stepKey) &&
              generation.coveredStepKeys.size >= maxCoveredSteps
            ) {
              generation.active = false;
              if (active === generation) active = undefined;
            }
          }
        }
      }
    }
    if (!foundTrigger) report.issues.push(issue(path, `${definition.name} 未声明触发事件 ${trigger}；未自动计入`));
    if (pending)
      report.issues.push(
        issue(path, `${definition.name} 已声明触发 ${trigger}，但没有后续切换/登场事件来确定下一位受益角色`),
      );

    for (const generation of generations) {
      const candidateHits = [...generation.hits.values()].filter(hit => {
        const entry = entryMap.get(hit.entryId);
        if (!entry) return false;
        const manuallySelected = instance.selectedEntryIds;
        if (
          manuallySelected !== undefined &&
          !manuallySelected.includes(entry.id) &&
          !manuallySelected.includes(entry.attribution?.localHitId ?? '')
        ) {
          return false;
        }
        const roundSelection = plan.rounds
          .find(round => round.id === hit.roundId)
          ?.mechanismOverrides?.find(override => override.instanceId === instance.id)?.hitIds;
        const selections = [selectionOverrides.get(instance.id), roundSelection].filter(
          (selected): selected is readonly string[] => selected !== undefined,
        );
        return selections.every(
          selected => selected.includes(entry.id) || selected.includes(entry.attribution?.localHitId ?? ''),
        );
      });
      if (
        definition.entrySelection === 'single-when-ambiguous' &&
        definition.eventBehavior?.maxCoveredSteps === undefined &&
        candidateHits.length > 1 &&
        (instance.selectedEntryIds?.length ?? 0) !== 1
      ) {
        report.issues.push(issue(path, `${definition.name} 有多个匹配条目，需手动选择唯一受益条目`));
        continue;
      }
      const covered = new Set(candidateHits.map(item => item.entryId));
      if (covered.size === 0) {
        report.issues.push(issue(path, `${definition.name} 的触发已声明，但规则范围与本次输出没有交集`));
        continue;
      }
      const targetCharacterId = generation.targetIds.length === 1 ? generation.targetIds[0] : undefined;
      report.activations.push({
        instanceId: instance.id,
        definitionId: definition.id,
        name: definition.name,
        trigger,
        triggerRoundId: generation.triggerRoundId,
        triggerStepId: generation.triggerStepId,
        ...(targetCharacterId === undefined ? {} : { targetCharacterId }),
        coveredEntryIds: [...covered],
      });
      report.hits.push(...candidateHits);
    }
  }
  return report;
}
