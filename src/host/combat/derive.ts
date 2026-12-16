// Ordered compact-move derivation: turn natural move/action declarations into the ordered
// events and verified catalog instances used by the stage-12 ideal-flow settlement.

import type {
  CombatCharacter,
  CombatPlan,
  CombatSnapshot,
  CompactActionTrace,
  MechanismDefinition,
  MechanismInstance,
  MechanismPlan,
  MechanismSuppression,
  PlanEvent,
  PlanStep,
} from '../../shared/combat/contracts.ts';
import { MECHANISM_SCHEMA, MECHANISM_SCHEMA_VERSION, tracksTargets } from '../../shared/combat/contracts.ts';
import { mechanismEquipmentMatchesBuild, mechanismScopeMatchesEntry } from '../../shared/combat/mechanics.ts';
import { roundSteps } from '../../shared/combat/plan.ts';
import { MECHANISM_CATALOG } from './mechanism-catalog.ts';
import { normalizeCompactEffect } from './compact.ts';

const bladeErosion: MechanismDefinition = {
  id: 'cartethyia.blade.erosion',
  version: '1.0.0',
  name: '看潮怒风哮之刃风蚀加深',
  aliases: ['风蚀加深', '看潮怒风哮之刃'],
  kind: 'resonance-liberation',
  characterIds: [1409],
  characterNames: ['卡提希娅'],
  scope: { characterIds: [1409], damageIds: ['140900002'] },
  parameters: [
    {
      id: 'layers',
      name: '计入风蚀层数',
      unit: 'count',
      min: 0,
      max: 5,
      default: 0,
      source: 'derived',
      derivedFrom: '目标初始风蚀和动作顺序',
      description: '命中前目标实际风蚀层数，至多计入 5 层。',
    },
  ],
  operations: [
    {
      id: 'per-layer',
      kind: 'damageEffect',
      effectKind: 'damageAmplify',
      amount: { formula: 'perStack', perStack: 20, parameter: 'layers' },
    },
  ],
  family: 'cartethyia.blade.erosion',
  source: { kind: 'nanoka', version: '3.8', lang: 'zh', ref: 'character/1409' },
  evidence: {
    quote:
      '造成伤害时目标每拥有1层【风蚀效应】，对目标造成的伤害加深20%，至多5层，命中后会清空目标拥有的【风蚀效应】。',
    refs: ['skill_trees.3.skill.desc', 'skill.damage/140900002', 'chains.6'],
    version: '3.8',
    lang: 'zh',
  },
  assumptions: ['按施放动作读取命中前的风蚀，不推算期间的周期结算。'],
  verification: 'verified',
};
interface AutoBinding {
  definitionId: string;
  definitionVersion: string;
  trigger: 'outro' | 'move' | 'apply';
  /** Exact displayed move row ids from the pinned Nanoka 3.8 zh detail. */
  moveIds?: string[];
  /** Exact skill names when the rule names a whole skill rather than one row. */
  skillNames?: string[];
  effects?: string[];
  /** Short evidence-based summary shown in the derived assumption. */
  summary: string;
}

/**
 * Small, evidence-backed binding set. Every entry is pinned to a reviewed definition version;
 * a catalog version change deliberately stops auto-derivation instead of silently reinterpreting it.
 */
const AUTO_BINDINGS: readonly AutoBinding[] = [
  {
    definitionId: 'daniya.outro.all-damage',
    definitionVersion: '3.2.0',
    trigger: 'outro',
    summary: '达妮娅在共鸣模态·集谐下施放延奏后，下一位登场角色获得全伤害加深',
  },
  {
    definitionId: 'character.1105.chain3.atkPct',
    definitionVersion: '1.1.0',
    trigger: 'move',
    skillNames: ['以形写神'],
    moveIds: ['move:1105:2:1', 'move:1105:2:2', 'move:1105:2:3', 'move:1105:7:3', 'move:1105:7:4'],
    summary: '折枝施放以形写神、神来之笔或极意·神来之笔时叠加攻击提升',
  },
  {
    definitionId: 'character.1104.chain6.basic',
    definitionVersion: '1.1.0',
    trigger: 'move',
    moveIds: ['move:1104:7:5'],
    summary: '凌阳在行狮状态下施放飞身式·翻山越涧后强化下一次普攻',
  },
  {
    definitionId: 'sonata.34.piece5',
    definitionVersion: '1.0.0',
    trigger: 'apply',
    effects: ['集谐·偏移'],
    summary: '清邪荡煞之心五件套：佩戴者为敌人附加集谐·偏移后获得暴击伤害与气动加成',
  },
  {
    definitionId: 'echo.6000221.offset',
    definitionVersion: '1.0.0',
    trigger: 'apply',
    effects: ['集谐·偏移'],
    summary: '首位声骸天傀劫煞：佩戴者为目标附加集谐·偏移后获得额外气动加成',
  },
  {
    definitionId: 'sonata.28.piece5.self',
    definitionVersion: '1.0.0',
    trigger: 'apply',
    effects: ['聚爆效应'],
    summary: '斑驳粉饰之沫五件套：佩戴者为敌人添加聚爆效应后获得热熔加成',
  },
  {
    definitionId: 'weapon.21050076.liberation-bonus',
    definitionVersion: '2.0.0',
    trigger: 'apply',
    effects: ['聚爆效应', '集谐·偏移'],
    summary: '武器在佩戴者附加聚爆效应或集谐·偏移后提升共鸣解放伤害',
  },
  {
    definitionId: 'weapon.21020106.offset-stack-bonus',
    definitionVersion: '3.0.0',
    trigger: 'apply',
    effects: ['集谐·偏移'],
    summary: '云琅（却邪）：佩戴者明确附加集谐·偏移后逐次叠加气动伤害加成（每次 1 层，最多 5 层）',
  },
];

export function isAutoBindableDefinition(definitionId: string): boolean {
  return AUTO_BINDINGS.some(binding => binding.definitionId === definitionId);
}

export interface MechanismDerivationResult {
  snapshot: CombatSnapshot;
  notices: string[];
  changed: boolean;
}

interface StepRef {
  step: PlanStep;
  path: string;
}

interface StepInfo extends StepRef {
  manual: boolean;
  traces: CompactActionTrace[];
}

interface TraceRef {
  info: StepInfo;
  trace: CompactActionTrace;
  traceIndex: number;
}

function collectAllSteps(plan: CombatPlan): StepRef[] {
  const out: StepRef[] = [];
  for (const [templateIndex, template] of plan.templates.entries()) {
    for (const [stepIndex, step] of template.steps.entries()) {
      out.push({ step, path: `plan.templates[${templateIndex}].steps[${stepIndex}]` });
    }
  }
  for (const [roundIndex, round] of plan.rounds.entries()) {
    for (const [stepIndex, step] of (round.steps ?? []).entries()) {
      out.push({ step, path: `plan.rounds[${roundIndex}].steps[${stepIndex}]` });
    }
    for (const [stepIndex, step] of (round.extraSteps ?? []).entries()) {
      out.push({ step, path: `plan.rounds[${roundIndex}].extraSteps[${stepIndex}]` });
    }
  }
  return out;
}

function collectSteps(plan: CombatPlan): StepRef[] {
  const out: StepRef[] = [];
  const usedTemplates = new Set(
    plan.rounds.map(round => round.templateId).filter((id): id is string => id !== undefined),
  );
  for (const [templateIndex, template] of plan.templates.entries()) {
    if (!usedTemplates.has(template.id)) continue;
    for (const [stepIndex, step] of template.steps.entries()) {
      out.push({ step, path: `plan.templates[${templateIndex}].steps[${stepIndex}]` });
    }
  }
  for (const [roundIndex, round] of plan.rounds.entries()) {
    for (const [stepIndex, step] of (round.steps ?? []).entries()) {
      out.push({ step, path: `plan.rounds[${roundIndex}].steps[${stepIndex}]` });
    }
    for (const [stepIndex, step] of (round.extraSteps ?? []).entries()) {
      out.push({ step, path: `plan.rounds[${roundIndex}].extraSteps[${stepIndex}]` });
    }
  }
  return out;
}

function fallbackTraces(hits: PlanStep['hits']): CompactActionTrace[] {
  const traces: CompactActionTrace[] = [];
  let current: CompactActionTrace | undefined;
  const flush = () => {
    if (current) traces.push(current);
    current = undefined;
  };
  for (const hit of hits) {
    if (!hit.move) {
      flush();
      traces.push({
        id: `auto:${hit.id}`,
        action: hit.skill.type === '变奏技能' ? 'intro' : 'skill',
        characterId: hit.ownerId,
        skill: hit.skill,
        hitIds: [hit.id],
      });
      continue;
    }
    if (!current || current.moveId !== hit.move.id || current.characterId !== hit.ownerId) {
      flush();
      current = {
        id: `auto:${hit.id}`,
        action: hit.move.skill.type === '变奏技能' ? 'intro' : 'skill',
        characterId: hit.ownerId,
        moveId: hit.move.id,
        skill: hit.move.skill,
        hitIds: [hit.id],
      };
      continue;
    }
    current.hitIds?.push(hit.id);
  }
  flush();
  return traces;
}

function modeKey(mode: string): string {
  return mode.replace(/共鸣模态|共鸣回路|模态|状态|[·\s]/g, '');
}

function sanitizeTraces(step: PlanStep, traces: CompactActionTrace[]): CompactActionTrace[] {
  const hitById = new Map(step.hits.map(hit => [hit.id, hit]));
  const kept: CompactActionTrace[] = [];
  const seenHitIds = new Set<string>();
  for (const trace of traces) {
    if (trace.hitIds === undefined || trace.hitIds.length === 0) {
      kept.push(trace);
      continue;
    }
    let valid = true;
    const remaining: string[] = [];
    for (const id of trace.hitIds) {
      const hit = hitById.get(id);
      if (!hit || (trace.moveId ?? undefined) !== (hit.move?.id ?? undefined) || seenHitIds.has(id)) {
        valid = false;
        break;
      }
      remaining.push(id);
    }
    if (!valid) continue;
    for (const id of remaining) seenHitIds.add(id);
    kept.push({ ...trace, hitIds: remaining });
  }
  const covered = new Set(kept.flatMap(trace => trace.hitIds ?? []));
  const uncovered = step.hits.filter(hit => !covered.has(hit.id));
  if (uncovered.length > 0) kept.push(...fallbackTraces(uncovered));
  return kept;
}

function traceMatches(binding: AutoBinding, trace: CompactActionTrace): boolean {
  if (binding.trigger === 'outro') return trace.action === 'outro';
  if (binding.trigger === 'apply') {
    if (trace.action !== 'apply' || !trace.effect || !trace.basis?.trim()) return false;
    const effect = normalizeCompactEffect(trace.effect);
    return (binding.effects ?? []).some(item => normalizeCompactEffect(item) === effect);
  }
  return (
    (trace.moveId !== undefined && (binding.moveIds ?? []).includes(trace.moveId)) ||
    (trace.skill?.name !== undefined && (binding.skillNames ?? []).includes(trace.skill.name))
  );
}

function traceEvidence(trace: CompactActionTrace): string {
  if (trace.basis?.trim()) return trace.basis.trim();
  if (trace.action === 'apply' && trace.effect) return `声明施加${normalizeCompactEffect(trace.effect)}`;
  if (trace.action === 'outro') return '声明施放延奏技能';
  if (trace.moveId) return `声明招式 ${trace.moveId}`;
  return '声明对应招式';
}

function triggerOfDefinition(definition: MechanismDefinition): string | undefined {
  return (
    definition.timing?.trigger ??
    (definition.requiresConditions?.length === 1 ? definition.requiresConditions[0] : undefined)
  );
}

function ownerMatches(definition: MechanismDefinition, owner: CombatCharacter): boolean {
  if (definition.characterIds.length > 0 && !definition.characterIds.includes(owner.id)) return false;
  if (definition.equipment && !mechanismEquipmentMatchesBuild(owner.rebuild, definition.equipment)) return false;
  return definition.characterIds.length > 0 || definition.equipment !== undefined;
}

function definitionSupportsDerivation(definition: MechanismDefinition, trigger: string | undefined): boolean {
  return (
    definition.verification === 'verified' &&
    definition.unsupported === undefined &&
    definition.timing !== undefined &&
    trigger !== undefined
  );
}

function planSuppressionKey(definitionId: string, characterId: number): string {
  return `${definitionId}:${characterId}`;
}

function suppressionSet(plan: MechanismPlan | undefined): Set<string> {
  return new Set((plan?.suppressions ?? []).map(item => planSuppressionKey(item.definitionId, item.characterId)));
}

/** Record an explicit removal so later reconciliation cannot resurrect the derived rule. */
export function recordMechanismSuppression(
  snapshot: CombatSnapshot,
  instance: Pick<MechanismInstance, 'definitionId' | 'definitionVersion' | 'characterId' | 'origin'>,
): CombatSnapshot {
  const next = structuredClone(snapshot);
  const plan = next.mechanisms;
  if (!plan) return next;
  if (instance.origin !== 'derived' && !isAutoBindableDefinition(instance.definitionId)) return next;
  const suppressions: MechanismSuppression[] = plan.suppressions ?? [];
  if (
    suppressions.some(item => item.definitionId === instance.definitionId && item.characterId === instance.characterId)
  ) {
    return next;
  }
  plan.suppressions = [
    ...suppressions,
    {
      definitionId: instance.definitionId,
      characterId: instance.characterId,
      reason: 'removed-explicitly',
    },
  ];
  return next;
}

/** Reconcile compact move/action flows with verified catalog rules. Idempotent. */
export function deriveMechanismFlow(snapshot: CombatSnapshot): MechanismDerivationResult {
  const plan = snapshot.plan;
  if (!plan) return { snapshot, notices: [], changed: false };
  const allStepRefs = collectAllSteps(plan);
  const laterSteps = collectSteps(plan);
  const existingPlan = snapshot.mechanisms;
  const hadTraces = laterSteps.some(ref => (ref.step.state?.actions?.length ?? 0) > 0);
  const hadDerived = existingPlan?.instances.some(instance => instance.origin === 'derived') ?? false;
  const hadGenerated = allStepRefs.some(ref =>
    (ref.step.state?.events ?? []).some(event => event.origin === 'compact' || event.origin === 'derived'),
  );
  if (!hadTraces && !hadDerived && !hadGenerated) {
    return { snapshot, notices: [], changed: false };
  }

  const next = structuredClone(snapshot);
  const nextPlan = next.plan as CombatPlan;
  const activeStepObjects = new Set(collectSteps(nextPlan).map(ref => ref.step));
  for (const ref of collectAllSteps(nextPlan)) {
    if (activeStepObjects.has(ref.step)) continue;
    const state = ref.step.state;
    if (state?.events === undefined) continue;
    const manual = state.events.filter(event => event.origin !== 'compact' && event.origin !== 'derived');
    if (manual.length > 0) state.events = manual;
    else delete state.events;
  }
  const stepInfos: StepInfo[] = [];
  for (const ref of collectSteps(nextPlan)) {
    const state = ref.step.state;
    const existingEvents = state?.events ?? [];
    const manualEvents = existingEvents.filter(event => event.origin !== 'compact' && event.origin !== 'derived');
    const manual = manualEvents.length > 0;
    if (state?.events !== undefined) {
      if (manual) state.events = manualEvents;
      else delete state.events;
    }
    const existingTraces = state?.actions ?? [];
    let traces = manual ? existingTraces : sanitizeTraces(ref.step, existingTraces);
    if (traces.length === 0 && !manual && ref.step.hits.length > 0) {
      traces = fallbackTraces(ref.step.hits);
    }
    if (!manual) {
      if (traces.length > 0) ref.step.state = { ...(ref.step.state ?? {}), actions: traces };
      else if (ref.step.state?.actions !== undefined) delete ref.step.state.actions;
    }
    stepInfos.push({ ...ref, manual, traces });
  }

  const traceRefs: TraceRef[] = stepInfos.flatMap(info =>
    info.manual ? [] : info.traces.map((trace, traceIndex) => ({ info, trace, traceIndex })),
  );
  const triggers = new Map<StepInfo, Map<number, PlanEvent[]>>();
  const addTrigger = (ref: TraceRef, trigger: string, characterId: number): void => {
    let byTrace = triggers.get(ref.info);
    if (!byTrace) {
      byTrace = new Map();
      triggers.set(ref.info, byTrace);
    }
    const list = byTrace.get(ref.traceIndex) ?? [];
    list.push({ kind: 'cast', characterId, trigger, origin: 'derived', traceId: ref.trace.id });
    byTrace.set(ref.traceIndex, list);
  };

  const stepInfoByStep = new Map(stepInfos.map(info => [info.step, info]));
  const modeAtTrace = new Map<CompactActionTrace, (string | undefined)[]>();
  const currentMode = new Map<number, string | undefined>();
  for (const round of nextPlan.rounds) {
    const template =
      round.templateId === undefined
        ? undefined
        : nextPlan.templates.find(candidate => candidate.id === round.templateId);
    for (const effectiveStep of roundSteps(round, template)) {
      const info =
        stepInfoByStep.get(effectiveStep) ??
        stepInfos.find(
          candidate => candidate.step.id === effectiveStep.id && candidate.step.state === effectiveStep.state,
        );
      for (const event of effectiveStep.state?.events ?? []) {
        if (event.kind !== 'mode-change') continue;
        if (event.origin === 'compact' || event.origin === 'derived') continue;
        currentMode.set(event.characterId, event.mode);
      }
      if (!info || info.manual) continue;
      for (const trace of info.traces) {
        if (trace.mode !== undefined) currentMode.set(trace.characterId, trace.mode);
        const list = modeAtTrace.get(trace) ?? [];
        list.push(currentMode.get(trace.characterId));
        modeAtTrace.set(trace, list);
      }
    }
  }

  const existingDerived = new Map(
    (existingPlan?.instances ?? [])
      .filter(instance => instance.origin === 'derived')
      .map(instance => [instance.id, instance]),
  );
  const suppressed = suppressionSet(existingPlan);
  const derivedById = new Map<string, MechanismInstance>();
  const requiredDefinitions = new Map<string, MechanismDefinition>();
  const autoAssumptions: { id: string; text: string }[] = [];
  const notices: string[] = [];
  const gaps = new Map<string, string>();

  for (const binding of AUTO_BINDINGS) {
    const definition = MECHANISM_CATALOG.find(
      item => item.id === binding.definitionId && item.version === binding.definitionVersion,
    );
    if (!definition) continue;
    const trigger = triggerOfDefinition(definition);
    if (!definitionSupportsDerivation(definition, trigger)) continue;
    const owners = next.characters.filter(owner => ownerMatches(definition, owner));
    for (const owner of owners) {
      const key = planSuppressionKey(definition.id, owner.id);
      if (suppressed.has(key)) continue;
      let occurrences = traceRefs.filter(ref => ref.trace.characterId === owner.id && traceMatches(binding, ref.trace));
      if (occurrences.length === 0) continue;
      const manualInstance = (existingPlan?.instances ?? []).find(
        instance =>
          instance.origin !== 'derived' && instance.definitionId === definition.id && instance.characterId === owner.id,
      );
      if (manualInstance) {
        if (manualInstance.enabled === false || manualInstance.coverageMode !== 'ideal-flow') continue;
        if (manualInstance.condition?.status === 'confirmed' && manualInstance.condition.basis === 'player') continue;
        for (const ref of occurrences) addTrigger(ref, trigger as string, owner.id);
        continue;
      }
      if (definition.requiresChain !== undefined && (owner.chains ?? 0) < definition.requiresChain) {
        const gapId = `auto-mechanism-gap:${definition.id}:${owner.id}`;
        const text = `${definition.name} 需要共鸣链 ${definition.requiresChain}，${owner.name ?? owner.id} 当前只有 ${owner.chains ?? 0} 链；未自动计入`;
        gaps.set(gapId, text);
        continue;
      }
      if (definition.equipment && !mechanismEquipmentMatchesBuild(owner.rebuild, definition.equipment)) continue;
      const requiredMode = definition.eventBehavior?.ownerModeForTrigger;
      if (requiredMode !== undefined) {
        const validOccurrences: TraceRef[] = [];
        const invalidOccurrences: TraceRef[] = [];
        const invalidObservations: (string | undefined)[] = [];
        for (const ref of occurrences) {
          const observed = modeAtTrace.get(ref.trace) ?? [];
          const values = observed.length > 0 ? observed : [undefined];
          if (values.some(mode => mode !== undefined && modeKey(mode) === modeKey(requiredMode))) {
            validOccurrences.push(ref);
          } else {
            invalidOccurrences.push(ref);
            invalidObservations.push(...values);
          }
        }
        if (validOccurrences.length === 0) {
          const gapId = `auto-mechanism-gap:${definition.id}:${owner.id}`;
          const definedModes = [...new Set(invalidObservations.filter((mode): mode is string => mode !== undefined))];
          const missing = invalidObservations.some(mode => mode === undefined);
          const text =
            definedModes.length > 0 && !missing
              ? `${definition.name} 当前持有者模态为 ${definedModes.join(' / ')}，要求 ${requiredMode}；不适用，未自动计入`
              : definedModes.length > 0
                ? `${definition.name} 缺少明确可用的 ${requiredMode} 模态声明（观测到 ${definedModes.join(' / ')}）；未自动计入`
                : `${definition.name} 缺少模态声明：需要先声明 ${requiredMode}；未自动计入`;
          gaps.set(gapId, text);
          continue;
        }
        if (invalidOccurrences.length > 0) {
          const definedModes = [...new Set(invalidObservations.filter((mode): mode is string => mode !== undefined))];
          gaps.set(
            `auto-mechanism-gap:${definition.id}:${owner.id}:mode`,
            `${definition.name} 的部分触发步骤缺少 ${requiredMode} 或处于其他模态${definedModes.length > 0 ? `（${definedModes.join(' / ')}）` : ''}；这些步骤未按触发计入`,
          );
        }
        occurrences = validOccurrences;
      }
      const id = `${definition.id}:${owner.id}`;
      const collision = (existingPlan?.instances ?? []).find(
        instance => instance.id === id && instance.origin !== 'derived',
      );
      if (collision) continue;
      const evidence = [...new Set(occurrences.map(ref => traceEvidence(ref.trace)))].join('；');
      const statement = `有序招式与明确假设自动推定：${binding.summary}${evidence ? `（${evidence}）` : ''}`;
      const note = `自动推定：${binding.summary}${evidence ? `（${evidence}）` : ''}；持续秒数仅作资料与诊断，不裁剪理想覆盖。`;
      const previous = existingDerived.get(id);
      const initial = definition.eventBehavior?.initialParameters ?? {};
      const parameters: Record<string, number> = {};
      for (const spec of definition.parameters) {
        const previousValue = previous?.parameters?.[spec.id];
        parameters[spec.id] =
          typeof previousValue === 'number' && Number.isFinite(previousValue)
            ? previousValue
            : (initial[spec.id] ?? spec.default);
      }
      const instance: MechanismInstance = {
        id,
        definitionId: definition.id,
        definitionVersion: definition.version,
        characterId: owner.id,
        ...(previous?.targetCharacterIds === undefined ? {} : { targetCharacterIds: [...previous.targetCharacterIds] }),
        ...(previous?.selectedEntryIds === undefined ? {} : { selectedEntryIds: [...previous.selectedEntryIds] }),
        parameters,
        verification: definition.verification,
        enabled: previous ? previous.enabled !== false : true,
        coverageMode: 'ideal-flow',
        source: structuredClone(definition.source),
        assumptions: [note, ...definition.assumptions],
        condition: previous?.condition
          ? structuredClone(previous.condition)
          : { status: 'assumed', basis: 'agent', statement },
        origin: 'derived',
      };
      derivedById.set(id, instance);
      requiredDefinitions.set(`${definition.id}@${definition.version}`, definition);
      autoAssumptions.push({ id: `auto-mechanism:${id}`, text: `${definition.name}：${note}` });
      notices.push(`自动推定 ${definition.name}（${owner.name ?? owner.id}）：${statement}`);
      if (instance.enabled !== false) {
        for (const ref of occurrences) addTrigger(ref, trigger as string, owner.id);
      }
    }
  }
  const multi = tracksTargets(nextPlan.state?.actionResources);
  if (nextPlan.state?.actionResources) {
    const base = MECHANISM_CATALOG.find(item => item.id === 'qingxiao.heart-lock.deepen' && item.version === '2.0.0');
    const owner = next.characters.find(item => item.id === 1413);
    if (
      base &&
      owner &&
      !suppressed.has(planSuppressionKey(base.id, owner.id)) &&
      !existingPlan?.instances.some(item => item.definitionId === base.id && item.origin !== 'derived') &&
      next.entries.some(
        entry => entry.attribution?.heartLock !== undefined && mechanismScopeMatchesEntry(base.scope, entry),
      )
    ) {
      const id = `${base.id}:${owner.id}`;
      const previous = existingDerived.get(id);
      const statement = multi
        ? '心识锁定按目标逐击读取，凝识在伤害后附加。'
        : '单目标心识锁定按动作顺序读取，天心空明下假定重击·弦剑先附层再命中。';
      const definition: MechanismDefinition = {
        ...base,
        version: multi ? '4.0.0' : '3.0.0',
        parameters: base.parameters.map(parameter => ({
          ...parameter,
          max: 25,
          source: 'derived',
          derivedFrom: '初始心识锁定和动作顺序',
          description: '命中时的心识锁定层数，通常上限 15，二链起 25。',
        })),
        assumptions: [statement, ...base.assumptions.filter(text => !text.includes('层数由玩家声明'))],
        evidence: {
          ...base.evidence,
          refs: [
            ...base.evidence.refs,
            'skill_trees.7.skill.param[1,2,6]',
            'chains.2.param[1,3]',
            ...(multi ? ['skill_trees.4.skill.desc', 'skill_trees.4.skill.param[0,1,4,5]', 'chains.2.param[2]'] : []),
          ],
        },
        notes: '沿用 2.0.0 的基础伤害条目和每层加深公式。',
      };
      requiredDefinitions.set(`${base.id}@${definition.version}`, definition);
      derivedById.set(id, {
        id,
        definitionId: base.id,
        definitionVersion: definition.version,
        characterId: owner.id,
        parameters: { layers: 0 },
        verification: 'verified',
        enabled: previous?.enabled !== false,
        ...(previous?.selectedEntryIds ? { selectedEntryIds: previous.selectedEntryIds } : {}),
        coverageMode: 'ideal-flow',
        source: base.source,
        assumptions: definition.assumptions,
        condition: { status: 'assumed', basis: 'agent', statement },
        origin: 'derived',
      });
      autoAssumptions.push({ id: `auto-mechanism:${id}`, text: statement });
    }
  }
  if (
    multi &&
    next.entries.some(
      entry =>
        entry.ownerId === 1409 &&
        entry.attribution?.target?.aero !== undefined &&
        entry.multiplier.kind === 'rate_lv' &&
        entry.multiplier.damageId === '140900002',
    )
  ) {
    const rule = bladeErosion;
    const id = `${rule.id}:1409`;
    const previous = existingDerived.get(id);
    if (
      !suppressed.has(planSuppressionKey(rule.id, 1409)) &&
      !existingPlan?.instances.some(item => item.definitionId === rule.id && item.origin !== 'derived')
    ) {
      requiredDefinitions.set(`${rule.id}@${rule.version}`, rule);
      derivedById.set(id, {
        id,
        definitionId: rule.id,
        definitionVersion: rule.version,
        characterId: 1409,
        parameters: { layers: 0 },
        verification: 'verified',
        enabled: previous?.enabled !== false,
        ...(previous?.selectedEntryIds ? { selectedEntryIds: previous.selectedEntryIds } : {}),
        coverageMode: 'ideal-flow',
        source: rule.source,
        assumptions: rule.assumptions,
        condition: { status: 'assumed', basis: 'agent', statement: rule.assumptions[0] },
        origin: 'derived',
      });
      autoAssumptions.push({ id: `auto-mechanism:${id}`, text: rule.assumptions[0] });
    }
  }
  for (const [id, text] of gaps) {
    autoAssumptions.push({ id, text });
    notices.push(text);
  }

  const basePlan: MechanismPlan = existingPlan
    ? structuredClone(existingPlan)
    : { schema: MECHANISM_SCHEMA, version: MECHANISM_SCHEMA_VERSION, definitions: [], instances: [] };
  const definitions = basePlan.definitions;
  for (const definition of requiredDefinitions.values()) {
    if (definitions.some(item => item.id === definition.id && item.version === definition.version)) continue;
    definitions.push(structuredClone(definition));
  }
  const mergedInstances: MechanismInstance[] = [];
  const placed = new Set<string>();
  for (const instance of basePlan.instances) {
    if (instance.origin !== 'derived') {
      mergedInstances.push(instance);
      continue;
    }
    const replacement = derivedById.get(instance.id);
    if (replacement && !placed.has(replacement.id)) {
      mergedInstances.push(replacement);
      placed.add(replacement.id);
    }
  }
  for (const [id, instance] of derivedById) {
    if (placed.has(id)) continue;
    mergedInstances.push(instance);
    placed.add(id);
  }
  const suppressions = basePlan.suppressions;
  next.mechanisms = {
    schema: basePlan.schema ?? MECHANISM_SCHEMA,
    version: basePlan.version ?? MECHANISM_SCHEMA_VERSION,
    definitions,
    instances: mergedInstances,
    ...(suppressions && suppressions.length > 0 ? { suppressions } : {}),
  };

  for (const info of stepInfos) {
    if (info.manual) continue;
    const events: PlanEvent[] = [];
    for (const [traceIndex, trace] of info.traces.entries()) {
      if (trace.mode !== undefined) {
        events.push({
          kind: 'mode-change',
          characterId: trace.characterId,
          mode: trace.mode,
          origin: 'compact',
          traceId: trace.id,
        });
      }
      if (trace.action === 'apply' && trace.effect !== undefined) {
        events.push({
          kind: 'apply',
          characterId: trace.characterId,
          effect: normalizeCompactEffect(trace.effect),
          origin: 'compact',
          traceId: trace.id,
        });
      } else if (trace.action === 'intro' || trace.action === 'switch') {
        events.push({ kind: 'switch', characterId: trace.characterId, origin: 'compact', traceId: trace.id });
      }
      events.push(...(triggers.get(info)?.get(traceIndex) ?? []));
    }
    if (events.length > 0) {
      info.step.state = { ...(info.step.state ?? {}), events };
    } else if (info.step.state?.events !== undefined) {
      delete info.step.state.events;
    }
  }

  const keptAssumptions = (nextPlan.assumptions ?? []).filter(item => !item.id.startsWith('auto-mechanism'));
  nextPlan.assumptions = [...keptAssumptions, ...autoAssumptions];
  return { snapshot: next, notices, changed: true };
}
