// Pending mechanism views for the right-side combat panel: what still needs a player
// confirmation, where it applies in the rotation, and a comparable per-item estimate computed
// through the same assumption settlement path as `trial.assume`.

import type {
  CombatIssue,
  CombatReport,
  CombatSnapshot,
  DamageEntry,
  DamageResult,
  MechanismAuditChange,
  MechanismCondition,
  MechanismDefinition,
  MechanismInstance,
  PlanHit,
  PlanStep,
} from '../../shared/combat/contracts.ts';
import type {
  MechanismAssumptionInput,
  MechanismCandidateBlocker,
  MechanismCandidateView,
  MechanismGainPreview,
  PendingMechanismEstimate,
  PendingMechanismGap,
  PendingMechanismParameter,
  PendingMechanismView,
  PendingScopeEntry,
} from '../../shared/combat/service.ts';
import { readableMechanismEvidence } from '../../shared/combat/mechanics.ts';
import { roundSteps } from '../../shared/combat/plan.ts';
import { mechanismConditionState, mechanismPlanOf, mechanismScopeEntryIds } from './mechanisms.ts';
import { evaluateMechanismEvents } from '../../shared/combat/events.ts';

export type PendingEstimator = (
  input: MechanismAssumptionInput,
) => { ok: true; preview: MechanismGainPreview } | { ok: false };

interface HitMeta {
  hit: PlanHit;
  roundId: string;
  roundIndex: number;
  roundLabel?: string;
  stepId?: string;
  stepIndex?: number;
  stepLabel?: string;
}

function planHitIndex(snapshot: CombatSnapshot): Map<string, HitMeta> {
  const index = new Map<string, HitMeta>();
  const plan = snapshot.plan;
  if (!plan) return index;
  const templates = new Map(plan.templates.map(template => [template.id, template]));
  const roundIndex = new Map(plan.rounds.map((round, position) => [round.id, position + 1]));
  if (plan.mode === 'steps') {
    for (const round of plan.rounds) {
      const template = round.templateId === undefined ? undefined : templates.get(round.templateId);
      if (round.templateId !== undefined && template === undefined) continue;
      const position = roundIndex.get(round.id) ?? 1;
      for (const [stepPosition, step] of (roundSteps(round, template) as PlanStep[]).entries()) {
        for (const hit of step.hits) {
          const key = `${round.id}::${hit.id}`;
          if (index.has(key)) continue;
          index.set(key, {
            hit,
            roundId: round.id,
            roundIndex: position,
            ...(round.label === undefined ? {} : { roundLabel: round.label }),
            stepId: step.id,
            stepIndex: stepPosition + 1,
            ...(step.label === undefined ? {} : { stepLabel: step.label }),
          });
        }
      }
    }
  } else {
    for (const line of plan.summary ?? []) {
      const round = plan.rounds.find(item => item.id === line.roundId);
      if (!round) continue;
      const key = `${round.id}::${line.hit.id}`;
      if (index.has(key)) continue;
      index.set(key, {
        hit: line.hit,
        roundId: round.id,
        roundIndex: roundIndex.get(round.id) ?? 1,
        ...(round.label === undefined ? {} : { roundLabel: round.label }),
      });
    }
  }
  return index;
}

function scopeEntry(
  entry: DamageEntry,
  snapshot: CombatSnapshot,
  report: DamageResult | undefined,
  index: Map<string, HitMeta>,
  covered: boolean,
): PendingScopeEntry {
  const meta = index.get(entry.id);
  const hit = meta?.hit;
  const roundId = meta?.roundId ?? entry.attribution?.authorRoundId ?? entry.turnId ?? '';
  const planRoundPosition = snapshot.plan?.rounds.findIndex(item => item.id === roundId) ?? -1;
  const turnPosition = snapshot.turns.findIndex(item => item.id === roundId);
  const roundIndex =
    meta?.roundIndex ?? (planRoundPosition >= 0 ? planRoundPosition + 1 : turnPosition >= 0 ? turnPosition + 1 : 1);
  const turn = snapshot.turns.find(item => item.id === roundId);
  const roundLabel = meta?.roundLabel ?? snapshot.plan?.rounds.find(item => item.id === roundId)?.label ?? turn?.label;
  const owner = snapshot.characters.find(item => item.id === entry.ownerId);
  const damageId = entry.multiplier.kind === 'rate_lv' ? entry.multiplier.damageId : undefined;
  const move = hit?.move;
  const explicit = hit?.label ?? entry.label;
  const skillLabel = entry.skill.name ?? entry.skill.type;
  let key: string;
  let moveLabel: string;
  let segment: number;
  let segments: number;
  let segmentLabel: string;
  if (hit !== undefined && move !== undefined) {
    key = move.id;
    moveLabel = move.label;
    segment = move.segment + 1;
    segments = move.segments;
    segmentLabel = move.segments > 1 ? `#${move.segment + 1}` : '';
  } else if (meta?.stepId !== undefined || meta?.stepLabel !== undefined) {
    key = `step:${meta.stepId ?? meta.stepLabel}`;
    moveLabel = meta.stepLabel ?? meta.stepId ?? skillLabel;
    segment = 1;
    segments = 1;
    segmentLabel = explicit ?? skillLabel;
  } else {
    key = `summary:${entry.ownerId}:${skillLabel}`;
    moveLabel = skillLabel;
    segment = 1;
    segments = 1;
    segmentLabel = explicit ?? skillLabel;
  }
  return {
    entryId: entry.id,
    roundId,
    roundIndex,
    ...(roundLabel === undefined ? {} : { roundLabel }),
    ...(meta?.stepId === undefined ? {} : { stepId: meta.stepId }),
    ...(meta?.stepIndex === undefined ? {} : { stepIndex: meta.stepIndex }),
    ...(meta?.stepLabel === undefined ? {} : { stepLabel: meta.stepLabel }),
    ownerId: entry.ownerId,
    ...(owner?.name === undefined ? {} : { ownerName: owner.name }),
    skill: entry.skill,
    ...((hit?.label ?? entry.label) ? { label: hit?.label ?? entry.label } : {}),
    ...(damageId === undefined ? {} : { damageId }),
    ...(move === undefined ? {} : { move }),
    hits: entry.hits,
    expected: report?.total?.expected ?? 0,
    ...(report?.multiplierPercent === undefined ? {} : { multiplierPercent: report.multiplierPercent }),
    key,
    moveLabel,
    segment,
    segments,
    segmentLabel,
    covered,
  };
}

function parameterViews(
  instance: MechanismInstance,
  definition: MechanismDefinition,
  gaps: PendingMechanismGap[],
): PendingMechanismParameter[] {
  return definition.parameters.map(spec => {
    const configured = instance.parameters?.[spec.id] !== undefined;
    const current = instance.parameters?.[spec.id] ?? spec.default;
    const valid =
      Number.isFinite(current) &&
      current >= spec.min &&
      current <= spec.max &&
      (spec.integer !== true || Number.isInteger(current));
    const info = {
      parameterId: spec.id,
      parameterName: spec.name,
      min: spec.min,
      max: spec.max,
      integer: spec.integer === true,
      unit: spec.unit,
    };
    if (spec.source === 'player' && !configured) {
      gaps.push({
        kind: 'parameter',
        detail: `${definition.name} 的 ${spec.name} 尚未填写，请填写后再确认；范围 ${spec.min}–${spec.max}`,
        path: `mechanisms.instances.${instance.id}.parameters.${spec.id}`,
        ...info,
      });
    } else if (!valid) {
      gaps.push({
        kind: 'range',
        detail: `${definition.name} 的 ${spec.name} 当前值 ${String(current)} 不在允许范围 ${spec.min}–${spec.max} 内`,
        path: `mechanisms.instances.${instance.id}.parameters.${spec.id}`,
        ...info,
      });
    }
    return {
      id: spec.id,
      name: spec.name,
      aliases: spec.aliases ?? [],
      unit: spec.unit,
      current,
      configured,
      min: spec.min,
      max: spec.max,
      integer: spec.integer === true,
      source: spec.source,
      description: spec.description,
      ...(spec.sharedKey === undefined ? {} : { sharedKey: spec.sharedKey }),
    };
  });
}

function gapKinds(gaps: PendingMechanismGap[]): Set<PendingMechanismGap['kind']> {
  return new Set(gaps.map(gap => gap.kind));
}

export function buildPendingMechanisms(
  snapshot: CombatSnapshot,
  report: CombatReport,
  estimate?: PendingEstimator,
): PendingMechanismView[] {
  const plan = mechanismPlanOf(snapshot);
  if (plan.instances.length === 0) return [];
  const index = planHitIndex(snapshot);
  const results = new Map(report.entries.map(entry => [entry.entryId, entry]));
  const totalExpected = report.totals.expected;
  const pending: PendingMechanismView[] = [];
  const eventHits =
    snapshot.plan === undefined
      ? []
      : evaluateMechanismEvents(
          snapshot.plan,
          snapshot.mechanisms,
          snapshot.entries,
          snapshot.conditions,
          new Map(),
          new Set(),
          snapshot.characters,
        ).hits;

  for (const instance of plan.instances) {
    if (instance.enabled === false) continue;
    const definition = plan.definitions.find(
      item => item.id === instance.definitionId && item.version === instance.definitionVersion,
    );
    if (!definition || definition.verification === 'rejected' || instance.verification === 'rejected') continue;
    const state = mechanismConditionState(snapshot, instance, definition);
    if (state.active) continue;
    const condition: MechanismCondition = state.condition;
    const status = condition.status === 'confirmed' && state.needsReconfirmation ? 'stale' : condition.status;
    const character = snapshot.characters.find(item => item.id === instance.characterId);
    const instanceEventHits = eventHits.filter(hit => hit.instanceId === instance.id);
    const eventDerived = instanceEventHits.length > 0;
    const trigger =
      definition.timing?.trigger ??
      (definition.requiresConditions?.length === 1 ? definition.requiresConditions[0] : undefined);
    const gaps: PendingMechanismGap[] = [];

    if (instance.verification !== 'verified' || definition.verification !== 'verified') {
      gaps.push({
        kind: 'verification',
        detail:
          definition.verification === 'candidate' || instance.verification === 'candidate'
            ? `${definition.name} 仍是待复核规则，不会计入伤害；请先完成规则复核。`
            : `${definition.name} 未通过规则复核，不计入伤害。`,
        path: `mechanisms.instances.${instance.id}.verification`,
      });
    }
    if (definition.unsupported !== undefined) {
      gaps.push({
        kind: 'unsupported',
        detail: definition.unsupported.reason,
        path: `mechanisms.definitions.${definition.id}.unsupported`,
      });
    }
    if (definition.requiresChain !== undefined && (character?.chains ?? 0) < definition.requiresChain) {
      gaps.push({
        kind: 'chain',
        detail: `${definition.name} 需要共鸣链 ${definition.requiresChain}，当前只有 ${character?.chains ?? 0} 链`,
        path: `mechanisms.instances.${instance.id}`,
        chain: definition.requiresChain,
        currentChain: character?.chains ?? 0,
      });
    }
    for (const required of definition.requiresConditions ?? []) {
      if (
        snapshot.conditions.includes(required) ||
        (required === trigger && (eventDerived || (condition.status === 'confirmed' && condition.basis === 'player')))
      ) {
        continue;
      }
      gaps.push({
        kind: 'state',
        detail: `${definition.name} 还需要在配置中声明状态：${required}`,
        path: `conditions.${required}`,
        conditionId: required,
      });
    }
    if (
      definition.scope.selectedTargets &&
      (instance.targetCharacterIds?.length ?? 0) === 0 &&
      !(definition.scope.nextCharacter && eventDerived)
    ) {
      gaps.push({
        kind: 'selection',
        detail: `${definition.name} 需要指定受益角色`,
        path: `mechanisms.instances.${instance.id}.targetCharacterIds`,
      });
    }

    const parameters = parameterViews(instance, definition, gaps);

    const hasDamageEffect = definition.operations.some(operation => operation.kind === 'damageEffect');
    const selectable = hasDamageEffect && definition.operations.every(operation => operation.kind === 'damageEffect');
    const scopeEntryIds =
      eventDerived && definition.scope.nextCharacter
        ? [...new Set(instanceEventHits.map(hit => hit.entryId))]
        : mechanismScopeEntryIds(snapshot, definition, instance.characterId, instance);
    const rawSelected = instance.selectedEntryIds ?? [];
    const inScopeSelected = rawSelected.filter(entryId => scopeEntryIds.includes(entryId));
    const outside = rawSelected.filter(entryId => !scopeEntryIds.includes(entryId));
    const selectionRequired =
      definition.entrySelection === 'explicit' ||
      (definition.entrySelection === 'single-when-ambiguous' && scopeEntryIds.length > 1 && !eventDerived);
    if (outside.length > 0) {
      gaps.push({
        kind: 'selection',
        detail: `${definition.name} 的已选条目 ${outside.join(', ')} 不在定义范围内`,
        path: `mechanisms.instances.${instance.id}.selectedEntryIds`,
      });
    }
    if (!selectable && rawSelected.length > 0) {
      gaps.push({
        kind: 'unsupported',
        detail: `${definition.name} 含属性修正或转换，当前内核不能按条目限定；已拒绝以免影响整队。`,
        path: `mechanisms.instances.${instance.id}.selectedEntryIds`,
      });
    }
    if (definition.entrySelection === 'explicit' && rawSelected.length === 0) {
      gaps.push({
        kind: 'selection',
        detail: `${definition.name} 尚未选择受益分段，请选择轮次、招式和具体分段。`,
        path: `mechanisms.instances.${instance.id}.selectedEntryIds`,
      });
    } else if (
      definition.entrySelection === 'single-when-ambiguous' &&
      scopeEntryIds.length > 1 &&
      rawSelected.length !== 1
    ) {
      gaps.push({
        kind: 'selection',
        detail: `${definition.name} 有 ${scopeEntryIds.length} 个匹配分段，单次触发必须恰好选择一个。`,
        path: `mechanisms.instances.${instance.id}.selectedEntryIds`,
      });
    }

    let coveredEntryIds: string[];
    if (!selectable) coveredEntryIds = scopeEntryIds;
    else if (inScopeSelected.length > 0) {
      coveredEntryIds = scopeEntryIds.filter(entryId => inScopeSelected.includes(entryId));
    } else if (selectionRequired) coveredEntryIds = [];
    else coveredEntryIds = scopeEntryIds;

    const coveredSet = new Set(coveredEntryIds);
    const entries = scopeEntryIds
      .map(entryId => snapshot.entries.find(entry => entry.id === entryId))
      .filter((entry): entry is DamageEntry => entry !== undefined)
      .map(entry => scopeEntry(entry, snapshot, results.get(entry.id), index, coveredSet.has(entry.id)));
    // Non-move hits share one row per round + step; number them as that row's concrete segments.
    const nonMoveGroups = new Map<string, PendingScopeEntry[]>();
    for (const entry of entries) {
      if (entry.move !== undefined) continue;
      const groupKey = `${entry.roundId}::${entry.key}`;
      const group = nonMoveGroups.get(groupKey) ?? [];
      group.push(entry);
      nonMoveGroups.set(groupKey, group);
    }
    for (const group of nonMoveGroups.values()) {
      group.forEach((entry, position) => {
        entry.segment = position + 1;
        entry.segments = group.length;
      });
    }

    const coveredEntries = entries.filter(entry => entry.covered);
    const rounds = new Map<string, { id: string; index: number; label?: string; entries: number; hits: number }>();
    const moves = new Map<
      string,
      {
        key: string;
        label: string;
        entries: number;
        hits: number;
        segments: { entryId: string; roundId: string; label: string }[];
      }
    >();
    let coveredHits = 0;
    let coveredExpected = 0;
    for (const entry of coveredEntries) {
      coveredHits += entry.hits;
      coveredExpected += entry.expected;
      const round = rounds.get(entry.roundId) ?? {
        id: entry.roundId,
        index: entry.roundIndex,
        ...(entry.roundLabel === undefined ? {} : { label: entry.roundLabel }),
        entries: 0,
        hits: 0,
      };
      round.entries += 1;
      round.hits += entry.hits;
      rounds.set(entry.roundId, round);
      const move = moves.get(entry.key) ?? {
        key: entry.key,
        label: entry.moveLabel,
        entries: 0,
        hits: 0,
        segments: [],
      };
      move.entries += 1;
      move.hits += entry.hits;
      move.segments.push({ entryId: entry.entryId, roundId: entry.roundId, label: entry.segmentLabel });
      moves.set(entry.key, move);
    }

    const blocking = gapKinds(gaps);
    let estimateView: PendingMechanismEstimate | undefined;
    const estimationBlocked = ['verification', 'unsupported', 'chain', 'state', 'range', 'parameter', 'selection'].some(
      kind => blocking.has(kind as PendingMechanismGap['kind']),
    );
    if (
      estimate !== undefined &&
      !estimationBlocked &&
      definition.operations.length > 0 &&
      (!selectable || coveredEntryIds.length > 0)
    ) {
      const playerParameters = Object.fromEntries(
        parameters.filter(item => item.source === 'player').map(item => [item.id, item.current]),
      );
      const input: MechanismAssumptionInput = {
        mechanism: instance.id,
        character: instance.characterId,
        statement: 'pending-estimate',
        parameters: playerParameters,
        ...(selectable ? { selectedEntryIds: coveredEntryIds } : {}),
      };
      const result = estimate(input);
      if (result.ok) {
        const preview = result.preview;
        const baseline = preview.baseline.windowExpected ?? preview.baseline.expected;
        const trial = preview.trial.windowExpected ?? preview.trial.expected;
        estimateView = {
          comparable: preview.comparable,
          conclusion: preview.conclusion,
          ...(preview.reason === undefined ? {} : { reason: preview.reason }),
          baseline,
          trial,
          delta: preview.delta,
          percent: preview.percent,
          affectedEntries: preview.affectedEntries.length,
        };
      }
    }

    const changes: MechanismAuditChange[] = state.changes;
    pending.push({
      instanceId: instance.id,
      definitionId: definition.id,
      definitionVersion: definition.version,
      name: definition.name,
      aliases: definition.aliases,
      characterId: instance.characterId,
      ...(character?.name === undefined ? {} : { characterName: character.name }),
      verification: instance.verification,
      status,
      condition,
      changes,
      source: definition.source,
      evidence: definition.evidence,
      evidenceReadable: readableMechanismEvidence(definition),
      assumptions: definition.assumptions,
      parameters,
      selectable,
      ...(definition.entrySelection === undefined ? {} : { entrySelection: definition.entrySelection }),
      selectionRequired,
      scopeEntryIds,
      selectedEntryIds: inScopeSelected,
      coveredEntryIds,
      entries,
      coverage: {
        entries: coveredEntries.length,
        hits: coveredHits,
        expected: coveredExpected,
        share: totalExpected > 0 ? (coveredExpected * 100) / totalExpected : null,
        rounds: [...rounds.values()],
        moves: [...moves.values()],
      },
      gaps,
      ...(estimateView === undefined ? {} : { estimate: estimateView }),
    });
  }

  return sortPending(pending);
}

function rank(item: PendingMechanismView): number {
  const estimate = item.estimate;
  if (estimate === undefined) return 0;
  if (estimate.comparable && estimate.delta !== null) return estimate.delta > 0 ? 3 : 2;
  return 1;
}

/** Comparable positive gains first, then other estimates, then items with missing inputs. */
export function sortPending(items: PendingMechanismView[]): PendingMechanismView[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((left, right) => {
      const rankDelta = rank(right.item) - rank(left.item);
      if (rankDelta !== 0) return rankDelta;
      const leftDelta = left.item.estimate?.delta ?? null;
      const rightDelta = right.item.estimate?.delta ?? null;
      if (leftDelta !== null && rightDelta !== null && leftDelta !== rightDelta) return rightDelta - leftDelta;
      return left.index - right.index;
    })
    .map(entry => entry.item);
}

/** Plan-local candidates and rejected rules, with evidence, review record and review blockers. */
export function buildMechanismCandidates(snapshot: CombatSnapshot): MechanismCandidateView[] {
  const plan = mechanismPlanOf(snapshot);
  const views: MechanismCandidateView[] = [];
  for (const instance of plan.instances) {
    const definition = plan.definitions.find(
      item => item.id === instance.definitionId && item.version === instance.definitionVersion,
    );
    if (!definition) continue;
    if (definition.verification === 'verified' && instance.verification === 'verified') continue;
    const verification =
      definition.verification === 'rejected' || instance.verification === 'rejected'
        ? 'rejected'
        : definition.verification;
    const state = mechanismConditionState(snapshot, instance, definition);
    const blockers: MechanismCandidateBlocker[] = [];
    if (verification === 'candidate') blockers.push({ code: 'unreviewed' });
    else blockers.push({ code: 'rejected' });
    if (definition.unsupported !== undefined) {
      blockers.push({ code: 'unsupported', detail: definition.unsupported.reason });
    }
    if (definition.evidence.quote.trim() === '') blockers.push({ code: 'missing-evidence' });
    if (definition.parameters.some(spec => spec.min > spec.max)) blockers.push({ code: 'invalid-parameters' });
    const character = snapshot.characters.find(item => item.id === instance.characterId);
    views.push({
      instanceId: instance.id,
      definitionId: definition.id,
      definitionVersion: definition.version,
      name: definition.name,
      aliases: definition.aliases,
      characterId: instance.characterId,
      ...(character?.name === undefined ? {} : { characterName: character.name }),
      verification,
      condition: state.condition,
      active: state.active,
      source: definition.source,
      evidence: definition.evidence,
      evidenceReadable: readableMechanismEvidence(definition),
      assumptions: definition.assumptions,
      ...(definition.review === undefined && instance.review === undefined
        ? {}
        : { review: definition.review ?? instance.review }),
      ...(definition.unsupported === undefined ? {} : { unsupported: definition.unsupported }),
      blockers,
    });
  }
  return views;
}

/** Turn a narrow Host issue list into the compact gaps shown in the preview box. */
export function impactGaps(issues: CombatIssue[]): MechanismGainPreview['gaps'] {
  const seen = new Set<string>();
  const gaps: MechanismGainPreview['gaps'] = [];
  for (const issue of issues) {
    const key = `${issue.code}:${issue.path}:${issue.detail}`;
    if (seen.has(key)) continue;
    seen.add(key);
    gaps.push({
      code: issue.code,
      severity: issue.severity,
      path: issue.path,
      detail: issue.detail,
    });
  }
  return gaps;
}
