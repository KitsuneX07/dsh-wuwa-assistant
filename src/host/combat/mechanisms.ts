// Character-mechanism rules: plan resolution, discovery, edits, candidate review and audits.
//
// The module keeps three things separate:
//   - `mechanism-catalog.ts` holds reusable, verified definitions with Nanoka evidence.
//   - a snapshot's `mechanisms` plan embeds the definitions it uses, so it re-settles offline.
//   - instances hold only player values; definitions hold ranges, scope and operations.
//
// Settlement asks this module for a prepared context (extra effects, effective stats, decisions,
// issues), then keeps using the stage-2 per-entry formulas. See `settle.ts`.

import { MECHANISM_SCHEMA, MECHANISM_SCHEMA_VERSION } from '../../shared/combat/contracts.ts';
import type {
  CombatCharacter,
  CombatEffect,
  CombatIssue,
  CombatIssueCode,
  CombatSnapshot,
  DamageEntry,
  DamageParameterInspection,
  DamageMechanismView,
  DataSourceRef,
  EffectScope,
  MechanismAmount,
  MechanismAuditChange,
  MechanismAuditEntry,
  MechanismCatalogEntry,
  MechanismCondition,
  MechanismConditionStatus,
  MechanismDecision,
  MechanismDefinition,
  MechanismEquipmentBinding,
  MechanismInstance,
  MechanismOperation,
  MechanismParameterSpec,
  MechanismParameterView,
  MechanismPlan,
  MechanismRef,
  MechanismScope,
  MechanismTiming,
  MechanismVerification,
  PercentContributionStat,
  SupportedEffectKind,
} from '../../shared/combat/contracts.ts';
import { effectUnit, isCoefficientFormula, SUPPORTED_EFFECT_KINDS } from '../../shared/combat/contracts.ts';
import { evaluateMechanismEvents } from '../../shared/combat/events.ts';
import {
  evaluateMechanismAmount,
  mechanismConditionOf,
  mechanismDefinitionKey,
  mechanismEquipmentMatchesBuild,
  mechanismRef,
  mechanismScopeMatchesEntry,
  mechanismUnitLabel,
  resolveParameterName,
  supportedOperation,
} from '../../shared/combat/mechanics.ts';
import { damageTypeOf, DAMAGE_TYPE_STAT, ELEMENTS, ELEMENT_BY_ID } from '../../shared/combat/units.ts';
import type { MechanismEventHit } from '../../shared/combat/events.ts';
import { MECHANISM_CATALOG } from './mechanism-catalog.ts';

const PARAMETER_PATH = (index: number, id: string): string => `mechanisms.instances[${index}].parameters.${id}`;

function issue(
  code: CombatIssueCode,
  severity: CombatIssue['severity'],
  path: string,
  detail: string,
  entryId?: string,
): CombatIssue {
  const result: CombatIssue = { code, severity, path, detail };
  if (entryId !== undefined) result.entryId = entryId;
  return result;
}

function equipmentMismatch(character: CombatCharacter, definition: MechanismDefinition): string | undefined {
  const binding = definition.equipment;
  if (!binding) return undefined;
  if (character.rebuild && mechanismEquipmentMatchesBuild(character.rebuild, binding)) {
    if (usesWeaponRank(definition) && character.rebuild.weapon?.resonanceLevel === undefined)
      return `${definition.name} 需要确认武器谐振阶数`;
    return undefined;
  }
  if (!character.rebuild) {
    return `${definition.name} 需要可重建的装备信息以核对装备 ${binding.id}；当前角色没有装备重建数据`;
  }
  if (binding.kind === 'weapon') {
    const current = character.rebuild.weapon?.id;
    return `${definition.name} 需要装备武器 ${binding.id}，当前武器是 ${current ?? '无'}`;
  }
  if (binding.kind === 'echo') return `${definition.name} 需要首位装备声骸 ${binding.id}`;
  return `${definition.name} 需要合鸣套装 ${binding.id} 至少 ${binding.pieces ?? 2} 件`;
}

function usesWeaponRank(definition: MechanismDefinition): boolean {
  return definition.operations.some(op => op.kind !== 'attributeConversion' && op.amount.formula === 'weaponRank');
}

function invalidNextScope(scope: Record<string, unknown> | MechanismScope): boolean {
  return (
    scope.nextCharacter !== undefined &&
    (typeof scope.nextCharacter !== 'boolean' ||
      (scope.nextCharacter && (scope.selectedTargets !== true || scope.team === true)))
  );
}

function invalidTransfer(scope: MechanismScope, owner: number, targets: number[]): boolean {
  return scope.nextCharacter === true && (targets.length !== 1 || targets[0] === owner);
}

function applicabilityIssue(
  character: CombatCharacter,
  definition: MechanismDefinition,
  path: string,
): CombatIssue | undefined {
  if (definition.characterIds.length > 0) {
    if (!definition.characterIds.includes(character.id)) {
      return issue(
        'unknown-reference',
        'error',
        path,
        `${definition.name} 仅适用于角色 ${definition.characterIds.join(', ')}，不能附加到 ${character.id}`,
      );
    }
  } else if (!definition.equipment) {
    return issue('unknown-reference', 'error', path, `${definition.name} 未声明适用角色或装备`);
  }
  const mismatch = equipmentMismatch(character, definition);
  return mismatch === undefined ? undefined : issue('mechanism-equipment', 'error', path, mismatch);
}

export function emptyMechanismPlan(): MechanismPlan {
  return { schema: MECHANISM_SCHEMA, version: MECHANISM_SCHEMA_VERSION, definitions: [], instances: [] };
}

export function mechanismPlanOf(snapshot: CombatSnapshot): MechanismPlan {
  return snapshot.mechanisms ?? emptyMechanismPlan();
}

function planDefinitions(plan: MechanismPlan): Map<string, MechanismDefinition> {
  const map = new Map<string, MechanismDefinition>();
  for (const definition of plan.definitions) map.set(mechanismDefinitionKey(definition), definition);
  return map;
}

export function findMechanismDefinition(
  plan: MechanismPlan,
  id: string,
  version?: string,
): MechanismDefinition | undefined {
  if (version !== undefined) return planDefinitions(plan).get(`${id}@${version}`);
  const candidates = plan.definitions.filter(item => item.id === id);
  return candidates.length === 1 ? candidates[0] : undefined;
}

function definitionFor(instance: MechanismInstance, plan: MechanismPlan): MechanismDefinition | undefined {
  const key = `${instance.definitionId}@${instance.definitionVersion}`;
  return planDefinitions(plan).get(key);
}

/** Target characters for an instance: the whole party for team stat rules, else the scope/owner. */
export function mechanismTargets(
  snapshot: CombatSnapshot,
  definition: MechanismDefinition,
  ownerId: number,
  instance?: MechanismInstance,
): number[] {
  if (definition.scope.selectedTargets) {
    const declared = instance?.targetCharacterIds ?? [];
    const available = new Set(snapshot.characters.map(character => character.id));
    return declared.filter(id => available.has(id));
  }
  if (definition.scope.team) {
    const declared = definition.scope.characterIds;
    return declared !== undefined && declared.length > 0
      ? snapshot.characters.filter(character => declared.includes(character.id)).map(character => character.id)
      : snapshot.characters.map(character => character.id);
  }
  const scoped = definition.scope.characterIds;
  if (scoped !== undefined && scoped.length > 0) return [...scoped];
  return [ownerId];
}

/* ---------------------------------------------------------------------------------------------
 * Settlement context
 * ------------------------------------------------------------------------------------------- */

export interface MechanismSettlementOverride {
  parameters?: Record<string, number>;
  selectedEntryIds?: string[];
}

/**
 * Ephemeral settlement options. `assumeActive` and `overrides` are only produced by a temporary
 * trial; they are never written to a record and never confirm a condition.
 */
export interface MechanismSettlementOptions {
  assumeActive?: ReadonlySet<string>;
  overrides?: ReadonlyMap<string, MechanismSettlementOverride>;
  /** Instances already judged unconfirmed or stale on the full snapshot; per-round slices gate them. */
  inactive?: ReadonlySet<string>;
  /** Per-round slices skip dependency audits; the top-level plan audits the full snapshot once. */
  skipAudit?: boolean;
  /** Per-round slices suppress duplicate condition/stale issues. */
  quietStatus?: boolean;
  /** Ordered-event coverage for event-scoped, per-entry operations. */
  eventCoverage?: ReadonlyMap<string, ReadonlyMap<string, MechanismEventHit>>;
}

export interface MechanismSettlementContext {
  effects: CombatEffect[];
  /** Effective stats after rule modifiers and conversions; absent characters fall back to build. */
  stats: Map<number, Record<string, number>>;
  decisions: MechanismDecision[];
  issues: CombatIssue[];
  audits: MechanismAuditEntry[];
  /** Every prepared instance, including candidates that were not applied. */
  instances: { instance: MechanismInstance; definition: MechanismDefinition; eventEntryIds?: Set<string> }[];
}

interface PreparedInstance {
  index: number;
  resonanceLevel?: number;
  instance: MechanismInstance;
  definition: MechanismDefinition;
  parameters: Record<string, number>;
  targets: number[];
  selectedEntryIds: string[];
  operations: MechanismOperation[];
  conflictKeys: Map<string, string>;
  eventEntryIds?: Set<string>;
}

function sharedParameterConflicts(plan: MechanismPlan): { key: string; instanceIds: string[]; values: number[] }[] {
  const groups = new Map<string, { instanceId: string; value: number }[]>();
  for (const instance of plan.instances) {
    if (instance.enabled === false || instance.verification !== 'verified') continue;
    const definition = definitionFor(instance, plan);
    if (definition?.verification !== 'verified') continue;
    for (const spec of definition.parameters) {
      if (spec.sharedKey === undefined) continue;
      const values = groups.get(spec.sharedKey) ?? [];
      values.push({ instanceId: instance.id, value: instance.parameters?.[spec.id] ?? spec.default });
      groups.set(spec.sharedKey, values);
    }
  }
  return [...groups].flatMap(([key, values]) => {
    const unique = [...new Set(values.map(item => item.value))];
    return unique.length <= 1 ? [] : [{ key, instanceIds: values.map(item => item.instanceId), values: unique }];
  });
}

function emptyContext(): MechanismSettlementContext {
  return { effects: [], stats: new Map(), decisions: [], issues: [], audits: [], instances: [] };
}

function nameOf(character: CombatCharacter | undefined, id: number): string {
  return character?.name ?? String(id);
}

function validateParameters(
  instance: MechanismInstance,
  definition: MechanismDefinition,
  index: number,
  issues: CombatIssue[],
): Record<string, number> | undefined {
  const values: Record<string, number> = {};
  let ok = true;
  for (const spec of definition.parameters) {
    const raw = instance.parameters?.[spec.id] ?? spec.default;
    const validNumber = Number.isFinite(raw);
    const inRange = validNumber && raw >= spec.min && raw <= spec.max;
    const integerOk = spec.integer !== true || (validNumber && Number.isInteger(raw));
    if (!validNumber || !inRange || !integerOk) {
      ok = false;
      issues.push(
        issue(
          'mechanism-range',
          'error',
          PARAMETER_PATH(index, spec.id),
          `${definition.name} · ${spec.name} 的当前值 ${String(raw)} 不在允许范围 ${spec.min}–${spec.max}${
            spec.integer === true ? '（整数）' : ''
          } 内；保留原值并跳过该规则`,
        ),
      );
      continue;
    }
    values[spec.id] = raw;
  }
  for (const key of Object.keys(instance.parameters ?? {})) {
    if (definition.parameters.some(spec => spec.id === key)) continue;
    issues.push(
      issue(
        'mechanism-range',
        'error',
        PARAMETER_PATH(index, key),
        `${definition.name} 没有名为 "${key}" 的参数；保留原值并跳过该规则`,
      ),
    );
    ok = false;
  }
  return ok ? values : undefined;
}

function checkConditions(
  snapshot: CombatSnapshot,
  definition: MechanismDefinition,
  index: number,
  issues: CombatIssue[],
  eventTrigger?: string,
): boolean {
  const required = definition.requiresConditions ?? [];
  const missing = required.filter(condition => condition !== eventTrigger && !snapshot.conditions.includes(condition));
  if (missing.length === 0) return true;
  issues.push(
    issue(
      'condition-unmet',
      'error',
      `mechanisms.instances[${index}].requiresConditions`,
      `${definition.name} 需要玩家声明状态：${missing.join(', ')}`,
    ),
  );
  return false;
}

function selectedEntryCandidates(
  snapshot: CombatSnapshot,
  definition: MechanismDefinition,
  instance: MechanismInstance,
): DamageEntry[] {
  const targets = new Set(mechanismTargets(snapshot, definition, instance.characterId, instance));
  return snapshot.entries.filter(
    entry => targets.has(entry.ownerId) && mechanismScopeMatchesEntry(definition.scope, entry),
  );
}

function conditionDetail(name: string, condition: MechanismCondition): string {
  const status = condition.status === 'assumed' ? '推定' : condition.status === 'unknown' ? '未知' : '已确认';
  const statement = condition.statement === undefined ? '' : `；${condition.statement}`;
  return `${name} 的触发/覆盖条件为${status}${statement}；新方案默认只计入玩家已确认的增益`;
}

function prepareInstance(
  snapshot: CombatSnapshot,
  plan: MechanismPlan,
  index: number,
  issues: CombatIssue[],
  options: MechanismSettlementOptions = {},
): PreparedInstance | undefined {
  const instance = plan.instances[index];
  if (!instance || typeof instance !== 'object') {
    issues.push(issue('mechanism-unknown', 'error', `mechanisms.instances[${index}]`, '机制实例不是对象'));
    return undefined;
  }
  const definition = definitionFor(instance, plan);
  if (!definition) {
    issues.push(
      issue(
        'mechanism-unknown',
        'error',
        `mechanisms.instances[${index}].definitionId`,
        `快照内没有定义 ${instance.definitionId}@${instance.definitionVersion}`,
      ),
    );
    return undefined;
  }
  const eventEntries = options.eventCoverage?.get(instance.id);
  if (
    eventEntries === undefined &&
    definition.entrySelection === 'single-when-ambiguous' &&
    (instance.selectedEntryIds?.length ?? 0) === 0
  ) {
    const candidates = selectedEntryCandidates(snapshot, definition, instance);
    if (candidates.length > 1) {
      issues.push(
        issue(
          'mechanism-entry-selection',
          'assumption',
          `mechanisms.instances[${index}].selectedEntryIds`,
          `${definition.name} 有 ${candidates.length} 个范围内候选条目（${candidates.map(item => item.id).join(', ')}）；请确认受益条目，当前不推测时序`,
        ),
      );
    }
  }
  if (instance.enabled === false) return undefined;
  if (instance.verification === 'candidate' || definition.verification === 'candidate') {
    issues.push(
      issue(
        'mechanism-candidate',
        'assumption',
        `mechanisms.instances[${index}].verification`,
        `${definition.name} 仍是候选规则，经显式复核前不计入伤害`,
      ),
    );
    return undefined;
  }
  if (instance.verification === 'rejected' || definition.verification === 'rejected') {
    issues.push(
      issue(
        'mechanism-unsupported',
        'error',
        `mechanisms.instances[${index}].verification`,
        definition.unsupported?.reason ?? `${definition.name} 已被拒绝，不能参与结算`,
      ),
    );
    return undefined;
  }
  if (definition.unsupported) {
    issues.push(
      issue('mechanism-unsupported', 'error', `mechanisms.definitions.${definition.id}`, definition.unsupported.reason),
    );
    return undefined;
  }
  const character = snapshot.characters.find(item => item.id === instance.characterId);
  if (!character) {
    issues.push(
      issue(
        'unknown-reference',
        'error',
        `mechanisms.instances[${index}].characterId`,
        `角色 ${instance.characterId} 不在快照中`,
      ),
    );
    return undefined;
  }
  const applicability = applicabilityIssue(character, definition, `mechanisms.instances[${index}].characterId`);
  if (applicability) {
    issues.push(applicability);
    return undefined;
  }
  if (definition.requiresChain !== undefined) {
    const unlocked = character.chains ?? 0;
    if (unlocked < definition.requiresChain) {
      issues.push(
        issue(
          'mechanism-chain',
          'error',
          `mechanisms.instances[${index}]`,
          `${definition.name} 需要共鸣链 ${definition.requiresChain}，角色 ${nameOf(character, character.id)} 只解锁了 ${unlocked} 链`,
        ),
      );
      return undefined;
    }
  }
  if (definition.scope.selectedTargets) {
    const selected = instance.targetCharacterIds;
    const eventTargetAvailable = definition.scope.nextCharacter === true && (eventEntries?.size ?? 0) > 0;
    if ((!Array.isArray(selected) || selected.length === 0) && !eventTargetAvailable) {
      issues.push(
        issue(
          'mechanism-target',
          'error',
          `mechanisms.instances[${index}].targetCharacterIds`,
          `${definition.name} 需要先指定受益角色 targetCharacterIds`,
        ),
      );
      return undefined;
    }
    const known = new Set(snapshot.characters.map(character => character.id));
    if (
      Array.isArray(selected) &&
      selected.length > 0 &&
      (invalidTransfer(definition.scope, instance.characterId, selected) ||
        selected.some(id => !Number.isInteger(id) || !known.has(id)) ||
        new Set(selected).size !== selected.length)
    ) {
      issues.push(
        issue(
          'mechanism-target',
          'error',
          `mechanisms.instances[${index}].targetCharacterIds`,
          definition.scope.nextCharacter
            ? '只能选择一名其他登场角色'
            : `${definition.name} 的受益角色必须是快照中不重复的角色 ID：${selected.join(', ')}`,
        ),
      );
      return undefined;
    }
  } else if (instance.targetCharacterIds !== undefined && instance.targetCharacterIds.length > 0) {
    issues.push(
      issue(
        'mechanism-target',
        'error',
        `mechanisms.instances[${index}].targetCharacterIds`,
        `${definition.name} 未声明 selectedTargets，不能指定受益角色`,
      ),
    );
    return undefined;
  }
  const declaredTrigger =
    definition.timing?.trigger ??
    (definition.requiresConditions?.length === 1 ? definition.requiresConditions[0] : undefined);
  const manualTriggerDeclared = instance.condition?.status === 'confirmed' && instance.condition.basis === 'player';
  const eventTrigger =
    instance.coverageMode === 'ideal-flow' &&
    declaredTrigger !== undefined &&
    (eventEntries !== undefined || manualTriggerDeclared || options.assumeActive?.has(instance.id))
      ? declaredTrigger
      : undefined;
  if (!checkConditions(snapshot, definition, index, issues, eventTrigger)) return undefined;
  const parameters = validateParameters(instance, definition, index, issues);
  if (!parameters) return undefined;
  const targets = mechanismTargets(snapshot, definition, instance.characterId, instance);
  const scopedEntries = selectedEntryCandidates(snapshot, definition, instance);
  const requestedEntryIds = instance.selectedEntryIds ?? [];
  if (definition.entrySelection === 'explicit' && requestedEntryIds.length === 0) {
    if (scopedEntries.length)
      issues.push(
        issue(
          'mechanism-entry-selection',
          'assumption',
          `mechanisms.instances[${index}].selectedEntryIds`,
          `${definition.name} 尚未指定受益分段，未计入。候选条目：${scopedEntries.map(entry => entry.id).join(', ')}`,
        ),
      );
    return undefined;
  }
  if (requestedEntryIds.length > 0) {
    const allowed = new Set(scopedEntries.map(entry => entry.id));
    const outside = requestedEntryIds.filter(entryId => !allowed.has(entryId));
    if (outside.length > 0) {
      issues.push(
        issue(
          'mechanism-entry-selection',
          'error',
          `mechanisms.instances[${index}].selectedEntryIds`,
          `所选条目 ${outside.join(', ')} 不在 ${definition.name} 的定义范围内；选择与定义范围取交集`,
        ),
      );
      return undefined;
    }
    if (eventEntries === undefined && definition.operations.some(operation => operation.kind !== 'damageEffect')) {
      issues.push(
        issue(
          'mechanism-unsupported',
          'error',
          `mechanisms.instances[${index}].selectedEntryIds`,
          `${definition.name} 含属性修正/转换，当前内核不能按指定条目应用，已拒绝以免全局泄漏`,
        ),
      );
      return undefined;
    }
  }
  if (
    eventEntries === undefined &&
    definition.entrySelection === 'single-when-ambiguous' &&
    scopedEntries.length > 1 &&
    requestedEntryIds.length !== 1
  ) {
    if (requestedEntryIds.length > 0) {
      issues.push(
        issue(
          'mechanism-entry-selection',
          'error',
          `mechanisms.instances[${index}].selectedEntryIds`,
          `${definition.name} 有 ${scopedEntries.length} 个候选条目，单次触发必须恰好选择一个`,
        ),
      );
    }
    return undefined;
  }
  const selectedEntryIds =
    requestedEntryIds.length > 0
      ? requestedEntryIds
      : definition.scope.entryIds !== undefined && definition.scope.entryIds.length > 0
        ? scopedEntries.map(entry => entry.id)
        : [];
  for (const [operationIndex, operation] of definition.operations.entries()) {
    const operationPath = `mechanisms.instances[${index}].operations[${operationIndex}]`;
    const label = operationLabel(operation, operationIndex);
    const supported = supportedOperation(operation);
    if (!supported.ok) {
      issues.push(
        issue('mechanism-unsupported', 'error', operationPath, `${definition.name} · ${label}：${supported.reason}`),
      );
      return undefined;
    }
    if (operation.kind !== 'damageEffect') {
      const scope = definition.scope;
      const entryFilters = [
        scope.skillTypes,
        scope.skillNames,
        scope.skillIds,
        scope.damageTypes,
        scope.elements,
        scope.entryIds,
        scope.damageIds,
      ].some(items => (items?.length ?? 0) > 0);
      if (entryFilters) {
        issues.push(
          issue(
            'mechanism-unsupported',
            'error',
            operationPath,
            `${definition.name} 的属性修正/转换目前只能按角色或队伍生效；按技能、伤害类型或条目限定时需要先扩展逐条属性运算`,
          ),
        );
        return undefined;
      }
    }
  }
  const assumedActive = options.assumeActive?.has(instance.id) === true;
  if (!assumedActive && options.inactive?.has(instance.id)) return undefined;
  if (!assumedActive) {
    const condition = mechanismConditionOf(instance);
    if (condition.status !== 'confirmed') {
      if (!options.quietStatus) {
        issues.push(
          issue(
            'mechanism-condition',
            'assumption',
            `mechanisms.instances[${index}].condition`,
            conditionDetail(definition.name, condition),
          ),
        );
      }
      return undefined;
    }
    if (!options.skipAudit && instance.confirmedDependency !== undefined) {
      const audit = auditInstance(snapshot, instance, definition);
      if (audit.needsReconfirmation) {
        if (!options.quietStatus) {
          issues.push(
            issue(
              'mechanism-stale',
              'assumption',
              `mechanisms.instances[${index}].confirmedDependency`,
              staleDetail(definition.name, audit.changes),
            ),
          );
        }
        return undefined;
      }
    }
  }
  return {
    index,
    instance,
    definition,
    parameters,
    targets,
    selectedEntryIds,
    operations: definition.operations,
    conflictKeys: new Map(),
    resonanceLevel: definition.equipment?.kind === 'weapon' ? character.rebuild?.weapon?.resonanceLevel : undefined,
    ...(eventEntries === undefined ? {} : { eventEntryIds: new Set(eventEntries.keys()) }),
  };
}

function conflictKey(definition: MechanismDefinition, operation: MechanismOperation, targets: number[]): string {
  const targetKey = [...targets].sort((left, right) => left - right).join(',');
  if (operation.kind === 'damageEffect') {
    const scope = definition.scope;
    return [
      definition.family,
      'damage',
      operation.effectKind,
      targetKey,
      (scope.damageTypes ?? []).join(','),
      (scope.elements ?? []).join(','),
      (scope.skillTypes ?? []).join(','),
      (scope.skillNames ?? []).join(','),
      (scope.entryIds ?? []).join(','),
      (scope.damageIds ?? []).join(','),
    ].join('|');
  }
  if (operation.kind === 'statModifier') return [definition.family, 'stat', operation.stat, targetKey].join('|');
  return [definition.family, 'conversion', `${operation.fromStat}>${operation.toStat}`, targetKey].join('|');
}

function detectConflicts(prepared: PreparedInstance[], issues: CombatIssue[]): void {
  const groups = new Map<string, { instanceId: string; prepared: PreparedInstance; operationId: string }[]>();
  for (const item of prepared) {
    for (const operation of item.operations) {
      const key = conflictKey(item.definition, operation, item.targets);
      const list = groups.get(key) ?? [];
      list.push({ instanceId: item.instance.id, prepared: item, operationId: operation.id });
      groups.set(key, list);
    }
  }
  for (const [key, list] of groups) {
    const instanceIds = [...new Set(list.map(item => item.instanceId))];
    if (instanceIds.length < 2) continue;
    for (const item of list) {
      item.prepared.conflictKeys.set(item.operationId, key);
      item.prepared.operations = item.prepared.operations.filter(operation => operation.id !== item.operationId);
      issues.push(
        issue(
          'mechanism-conflict',
          'error',
          `mechanisms.instances[${item.prepared.index}].operations.${item.operationId}`,
          `${item.prepared.definition.name} 与同一目标的另一条规则重复计入（${instanceIds.join(', ')}）；两者都不结算`,
        ),
      );
    }
  }
}

function cloneStats(snapshot: CombatSnapshot): Map<number, Record<string, number>> {
  const map = new Map<number, Record<string, number>>();
  for (const character of snapshot.characters) map.set(character.id, { ...character.build.stats });
  return map;
}

function applyPercentBase(
  character: CombatCharacter,
  stats: Record<string, number>,
  base: 'atk' | 'hp' | 'def',
  percentPoints: number,
  added: Map<string, number>,
): { ok: true; detail: string } | { ok: false; reason: string } {
  const bases = character.build.bases?.[base];
  if (!bases) {
    return {
      ok: false,
      reason: `角色 ${nameOf(character, character.id)} 的 ${base} 没有白值/百分比/固定值拆分，无法应用 ${percentPoints}% 百分比加成`,
    };
  }
  const key = `${character.id}:${base}`;
  const cumulative = (added.get(key) ?? 0) + percentPoints;
  added.set(key, cumulative);
  const final = Math.floor(bases.white * (1 + (bases.percent + cumulative) / 100) + bases.flat);
  stats[base] = final;
  return {
    ok: true,
    detail: `${base} 白值 ${bases.white} × (1 + ${(bases.percent + cumulative).toFixed(2)}%) + ${bases.flat} = ${final}`,
  };
}

function applyStatModifier(
  character: CombatCharacter,
  stats: Record<string, number>,
  stat: PercentContributionStat,
  value: number,
  added: Map<string, number>,
): { ok: true; detail: string } | { ok: false; reason: string } {
  if (stat.endsWith('Pct')) {
    const base = stat.slice(0, -3);
    if (base !== 'atk' && base !== 'hp' && base !== 'def') {
      return { ok: false, reason: `未定义的百分比基值 "${base}"` };
    }
    return applyPercentBase(character, stats, base, value, added);
  }
  if (stat === 'allDmg') {
    stats.allDmg = (stats.allDmg ?? 0) + value;
    for (const element of ELEMENTS) {
      const key = `elementDmg:${element}`;
      stats[key] = (stats[key] ?? 0) + value;
    }
    return { ok: true, detail: `全属性伤害加成 +${value}pp` };
  }
  stats[stat] = (stats[stat] ?? 0) + value;
  return { ok: true, detail: `${stat} +${value}pp` };
}

function statAffectsEntry(stat: string, entry: DamageEntry): boolean {
  if (stat === 'breakBonus') return entry.formula === 'tune';
  if (isCoefficientFormula(entry.formula)) return false;
  if (stat === 'atkPct') return entry.baseStat === 'atk';
  if (stat === 'hpPct') return entry.baseStat === 'hp';
  if (stat === 'defPct') return entry.baseStat === 'def';
  if (stat === 'critRate' || stat === 'critDmg') return entry.canCrit;
  if (stat === 'allDmg') return true;
  if (stat.startsWith('elementDmg:')) return stat === `elementDmg:${ELEMENT_BY_ID[entry.element] ?? ''}`;
  const type = damageTypeOf(entry);
  return type !== undefined && DAMAGE_TYPE_STAT[type] === stat;
}

function effectScopes(scope: MechanismScope, targetIds: number[], selectedEntryIds: string[]): EffectScope[] {
  if (selectedEntryIds.length > 0) return selectedEntryIds.map(entryId => ({ kind: 'entry', entryId }));
  if (scope.entryIds !== undefined && scope.entryIds.length > 0) {
    return scope.entryIds.map(entryId => ({ kind: 'entry', entryId }));
  }
  return targetIds.map(characterId => {
    const skillFilters =
      (scope.skillTypes?.length ?? 0) > 0 ||
      (scope.skillNames?.length ?? 0) > 0 ||
      (scope.skillIds?.length ?? 0) > 0 ||
      (scope.damageIds?.length ?? 0) > 0;
    if (!skillFilters) return { kind: 'character', characterId };
    const skill: Extract<EffectScope, { kind: 'skill' }> = { kind: 'skill', characterId };
    if (scope.skillTypes !== undefined && scope.skillTypes.length > 0) skill.skillTypes = scope.skillTypes;
    if (scope.skillNames !== undefined && scope.skillNames.length > 0) skill.skillNames = scope.skillNames;
    if (scope.skillIds !== undefined && scope.skillIds.length > 0) skill.skillIds = scope.skillIds;
    return skill;
  });
}

function synthesizeEffects(prepared: PreparedInstance, issues: CombatIssue[]): CombatEffect[] {
  const effects: CombatEffect[] = [];
  for (const operation of prepared.operations) {
    if (operation.kind !== 'damageEffect') continue;
    const amount = evaluateMechanismAmount(operation.amount, prepared.parameters, prepared.resonanceLevel);
    if (!amount.ok) {
      issues.push(
        issue(
          'mechanism-range',
          'error',
          `mechanisms.instances[${prepared.index}].operations.${operation.id}`,
          `${prepared.definition.name}: ${amount.reason}`,
        ),
      );
      continue;
    }
    const scopes = effectScopes(prepared.definition.scope, prepared.targets, prepared.selectedEntryIds);
    for (const [scopeIndex, scope] of scopes.entries()) {
      const effect: CombatEffect = {
        id: `mechanism:${prepared.instance.id}:${operation.id}${scopeIndex === 0 ? '' : `:${scopeIndex}`}`,
        label: `${prepared.definition.name} · ${operation.id}`,
        kind: operation.effectKind,
        value: amount.value,
        unit: effectUnit(operation.effectKind),
        scope,
        source: prepared.instance.source,
        rule: mechanismRef(prepared.instance),
      };
      if (prepared.definition.scope.elements !== undefined && prepared.definition.scope.elements.length > 0) {
        effect.element = prepared.definition.scope.elements;
      }
      if (prepared.definition.scope.damageTypes !== undefined && prepared.definition.scope.damageTypes.length > 0) {
        effect.damageType = prepared.definition.scope.damageTypes;
      }
      if (prepared.definition.scope.damageIds !== undefined && prepared.definition.scope.damageIds.length > 0) {
        effect.damageIds = prepared.definition.scope.damageIds;
      }
      if (prepared.definition.requiresConditions !== undefined) {
        effect.requires = prepared.definition.requiresConditions;
      }
      effects.push(effect);
    }
  }
  return effects;
}

function statEffectKind(stat: string, entry: DamageEntry): SupportedEffectKind | undefined {
  if (stat === 'atkPct') return 'atkPercent';
  if (stat === 'hpPct') return 'hpPercent';
  if (stat === 'defPct') return 'defPercent';
  if (stat === 'critRate') return 'critRateBonus';
  if (stat === 'critDmg') return 'critDamageBonus';
  if (stat === 'breakBonus') return entry.formula === 'tune' ? 'tuneBreakBoost' : undefined;
  if (stat === 'allDmg' || stat.endsWith('Dmg') || stat.startsWith('elementDmg:')) return 'damageBonus';
  return undefined;
}

function synthesizeEventEffects(
  prepared: PreparedInstance,
  coverage: ReadonlyMap<string, MechanismEventHit>,
  allPrepared: PreparedInstance[],
  allCoverage: ReadonlyMap<string, ReadonlyMap<string, MechanismEventHit>> | undefined,
  stats: Map<number, Record<string, number>>,
  snapshot: CombatSnapshot,
  context: MechanismSettlementContext,
): CombatEffect[] {
  const effects: CombatEffect[] = [];
  const trigger =
    prepared.definition.timing?.trigger ??
    (prepared.definition.requiresConditions?.length === 1 ? prepared.definition.requiresConditions[0] : undefined);
  for (const [entryId, eventHit] of coverage) {
    const entry = snapshot.entries.find(item => item.id === entryId);
    if (!entry) continue;
    for (const operation of prepared.operations) {
      let kind: SupportedEffectKind | undefined;
      let value: number;
      let detail: string;
      if (operation.kind === 'damageEffect' || operation.kind === 'statModifier') {
        const amount = evaluateMechanismAmount(operation.amount, eventHit.parameters, prepared.resonanceLevel);
        if (!amount.ok) {
          context.issues.push(
            issue(
              'mechanism-range',
              'error',
              `mechanisms.instances.${prepared.instance.id}.operations.${operation.id}`,
              `${prepared.definition.name}: ${amount.reason}`,
              entryId,
            ),
          );
          continue;
        }
        value = amount.value;
        kind = operation.kind === 'damageEffect' ? operation.effectKind : statEffectKind(operation.stat, entry);
        if (operation.kind === 'statModifier' && !statAffectsEntry(operation.stat, entry)) continue;
        if (!kind) {
          addDecision(
            context,
            prepared,
            operation,
            false,
            value,
            `无法将 ${operation.kind === 'statModifier' ? operation.stat : operation.id} 限定到单条伤害`,
            entry.ownerId,
            entryId,
          );
          continue;
        }
        detail = `${prepared.definition.name} 根据有序事件按条目应用 ${value}${operation.kind === 'statModifier' ? `pp ${operation.stat}` : ''}`;
      } else {
        if (!entry.canCrit) continue;
        const baseStats = stats.get(entry.ownerId) ?? {};
        let source = baseStats[operation.fromStat] ?? 0;
        for (const candidate of allPrepared) {
          const candidateHit = allCoverage?.get(candidate.instance.id)?.get(entryId);
          if (!candidateHit || !candidate.targets.includes(entry.ownerId)) continue;
          for (const candidateOperation of candidate.operations) {
            if (candidateOperation.kind !== 'statModifier' || candidateOperation.stat !== operation.fromStat) continue;
            const amount = evaluateMechanismAmount(
              candidateOperation.amount,
              candidateHit.parameters,
              candidate.resonanceLevel,
            );
            if (amount.ok) source += amount.value;
          }
        }
        const surplus = Math.max(0, source - operation.threshold);
        value = Math.min(operation.cap, surplus * operation.perPoint);
        kind = 'critDamageBonus';
        detail = `${operation.fromStat} ${source.toFixed(2)}pp 高于 ${operation.threshold}pp 的部分 ${surplus.toFixed(2)}pp × ${operation.perPoint} = ${value.toFixed(2)}pp，上限 ${operation.cap}pp`;
      }
      addDecision(context, prepared, operation, true, value, detail, entry.ownerId, entryId);
      const effect: CombatEffect = {
        id: `mechanism:${prepared.instance.id}:${operation.id}:${entryId}`,
        label: `${prepared.definition.name} · ${operation.id}`,
        kind,
        value,
        unit: effectUnit(kind),
        scope: { kind: 'entry', entryId },
        ...((kind === 'damageAmplify' || kind === 'ignoreDefense') && prepared.definition.scope.damageTypes
          ? { damageType: prepared.definition.scope.damageTypes }
          : {}),
        source: prepared.instance.source,
        rule: mechanismRef(prepared.instance),
      };
      const otherConditions = (prepared.definition.requiresConditions ?? []).filter(item => item !== trigger);
      if (otherConditions.length > 0) effect.requires = otherConditions;
      effects.push(effect);
    }
  }
  return effects;
}

function addDecision(
  context: MechanismSettlementContext,
  prepared: PreparedInstance,
  operation: MechanismOperation,
  applied: boolean,
  value: number,
  detail: string,
  characterId?: number,
  entryId?: string,
): void {
  context.decisions.push({
    instanceId: prepared.instance.id,
    definitionId: prepared.definition.id,
    definitionVersion: prepared.definition.version,
    operationId: operation.id,
    kind: operation.kind,
    ...(characterId === undefined ? {} : { characterId }),
    ...(entryId === undefined ? {} : { entryId }),
    applied,
    value,
    detail,
  });
}

function effectivePlan(
  plan: MechanismPlan,
  overrides?: ReadonlyMap<string, MechanismSettlementOverride>,
): MechanismPlan {
  if (!overrides || overrides.size === 0) return plan;
  return {
    ...plan,
    instances: plan.instances.map(instance => {
      const override = overrides.get(instance.id);
      if (!override) return instance;
      const next = structuredClone(instance);
      if (override.parameters) next.parameters = { ...next.parameters, ...override.parameters };
      if (override.selectedEntryIds !== undefined) next.selectedEntryIds = [...override.selectedEntryIds];
      return next;
    }),
  };
}

/** Resolve a snapshot's mechanism plan into effects, effective stats, decisions and issues. */
export function resolveMechanismPlan(
  snapshot: CombatSnapshot,
  options: MechanismSettlementOptions = {},
): MechanismSettlementContext {
  const context = emptyContext();
  const rawPlan = snapshot.mechanisms;
  if (!rawPlan) return context;
  if (rawPlan.schema !== MECHANISM_SCHEMA || rawPlan.version !== MECHANISM_SCHEMA_VERSION) {
    context.issues.push(
      issue(
        'mechanism-version',
        'error',
        'mechanisms',
        `机制方案版本 ${String(rawPlan.schema)}@${String(rawPlan.version)} 不受支持`,
      ),
    );
    return context;
  }
  const plan = effectivePlan(rawPlan, options.overrides);
  const sharedConflicts = sharedParameterConflicts(plan);
  const blockedInstanceIds = new Set(sharedConflicts.flatMap(item => item.instanceIds));
  for (const conflict of sharedConflicts) {
    context.issues.push(
      issue(
        'mechanism-conflict',
        'error',
        'mechanisms.instances',
        `共享状态 ${conflict.key} 出现矛盾层数 ${conflict.values.join(' / ')}（${conflict.instanceIds.join(', ')}）；相关机制均不参与结算`,
      ),
    );
  }
  const prepared: PreparedInstance[] = [];
  for (const index of plan.instances.keys()) {
    if (blockedInstanceIds.has(plan.instances[index]?.id ?? '')) continue;
    const item = prepareInstance(snapshot, plan, index, context.issues, options);
    if (item) prepared.push(item);
  }
  const seen = new Set<string>();
  for (const item of prepared) {
    if (seen.has(item.instance.id)) {
      context.issues.push(
        issue(
          'mechanism-duplicate',
          'error',
          `mechanisms.instances[${item.index}].id`,
          `机制实例 id ${item.instance.id} 重复；重复项不结算`,
        ),
      );
      item.operations = [];
      continue;
    }
    seen.add(item.instance.id);
  }
  detectConflicts(prepared, context.issues);
  context.stats = cloneStats(snapshot);
  const addedPercent = new Map<string, number>();

  for (const item of prepared) {
    context.instances.push({
      instance: item.instance,
      definition: item.definition,
      ...(item.eventEntryIds === undefined ? {} : { eventEntryIds: item.eventEntryIds }),
    });
    if (options.eventCoverage?.has(item.instance.id)) continue;
    for (const operation of item.operations) {
      if (operation.kind !== 'statModifier') continue;
      const amount = evaluateMechanismAmount(operation.amount, item.parameters, item.resonanceLevel);
      if (!amount.ok) {
        context.issues.push(
          issue(
            'mechanism-range',
            'error',
            `mechanisms.instances[${item.index}].operations.${operation.id}`,
            `${item.definition.name}: ${amount.reason}`,
          ),
        );
        continue;
      }
      for (const target of item.targets) {
        const character = snapshot.characters.find(candidate => candidate.id === target);
        const stats = context.stats.get(target);
        if (!character || !stats) {
          addDecision(context, item, operation, false, amount.value, `目标角色 ${target} 不在快照中`);
          continue;
        }
        const applied = applyStatModifier(character, stats, operation.stat, amount.value, addedPercent);
        addDecision(
          context,
          item,
          operation,
          applied.ok,
          amount.value,
          applied.ok ? `${nameOf(character, target)}：${applied.detail}` : applied.reason,
          target,
        );
        if (!applied.ok) {
          context.issues.push(
            issue(
              'missing-input',
              'error',
              `mechanisms.instances[${item.index}].operations.${operation.id}`,
              applied.reason,
            ),
          );
        }
      }
    }
  }

  for (const item of prepared) {
    if (options.eventCoverage?.has(item.instance.id)) continue;
    for (const operation of item.operations) {
      if (operation.kind !== 'attributeConversion') continue;
      for (const target of item.targets) {
        const stats = context.stats.get(target);
        if (!stats) continue;
        const source = stats[operation.fromStat] ?? 0;
        const surplus = Math.max(0, source - operation.threshold);
        const gain = Math.min(operation.cap, surplus * operation.perPoint);
        stats[operation.toStat] = (stats[operation.toStat] ?? 0) + gain;
        addDecision(
          context,
          item,
          operation,
          true,
          gain,
          `${operation.fromStat} ${source.toFixed(2)}pp 高于 ${operation.threshold}pp 的部分 ${surplus.toFixed(
            2,
          )}pp × ${operation.perPoint} = ${gain.toFixed(2)}pp，上限 ${operation.cap}pp`,
          target,
        );
      }
    }
  }

  for (const item of prepared) {
    const eventEntries = options.eventCoverage?.get(item.instance.id);
    context.effects.push(
      ...(eventEntries
        ? synthesizeEventEffects(item, eventEntries, prepared, options.eventCoverage, context.stats, snapshot, context)
        : synthesizeEffects(item, context.issues)),
    );
    if (!options.skipAudit && !options.assumeActive?.has(item.instance.id)) {
      const audit = auditInstance(snapshot, item.instance, item.definition);
      if (audit.needsReconfirmation) context.audits.push(audit);
    }
  }
  return context;
}

/** Decisions that reach one entry, for attribution. Damage effects are attributed through effects. */
export function mechanismDecisionsForEntry(
  context: MechanismSettlementContext,
  entry: DamageEntry,
): MechanismDecision[] {
  const decisions: MechanismDecision[] = [];
  for (const item of context.instances) {
    const eventScoped = item.eventEntryIds !== undefined;
    if (
      (eventScoped && !item.eventEntryIds?.has(entry.id)) ||
      (!eventScoped &&
        !item.definition.scope.team &&
        !mechanismTargetsForEntry(item.definition, item.instance.characterId, item.instance).includes(entry.ownerId))
    )
      continue;
    for (const operation of item.definition.operations) {
      if (operation.kind === 'damageEffect') continue;
      if (operation.kind === 'attributeConversion') {
        if (!entry.canCrit) continue;
      } else if (!statAffectsEntry(operation.stat, entry)) {
        continue;
      }
      const decision = context.decisions.find(
        candidate =>
          candidate.instanceId === item.instance.id &&
          candidate.operationId === operation.id &&
          (candidate.entryId === undefined || candidate.entryId === entry.id) &&
          candidate.characterId === entry.ownerId,
      );
      if (decision) decisions.push(decision);
    }
  }
  return decisions;
}

function mechanismTargetsForEntry(
  definition: MechanismDefinition,
  ownerId: number,
  instance?: MechanismInstance,
): number[] {
  if (definition.scope.team) return [];
  if (definition.scope.selectedTargets) return instance?.targetCharacterIds ?? [];
  return definition.scope.characterIds ?? [ownerId];
}

/* ---------------------------------------------------------------------------------------------
 * Dependency digest and audit
 * ------------------------------------------------------------------------------------------- */

interface DependencyRoundOverride {
  roundId: string;
  parameters?: Record<string, number>;
  hitIds?: string[];
}

interface DependencySnapshot {
  resonanceLevel?: number;
  config: Record<string, { chains: number; stats: Record<string, number> }>;
  rotation: {
    id: string;
    hits: number;
    damageType: number;
    element: number;
    skillType: string;
    skillName?: string;
    skillId?: string;
  }[];
  state: string[];
  parameters: Record<string, number>;
  selectedEntryIds: string[];
  /** Present on new digests; older digests without it are compared as an empty list. */
  roundOverrides?: DependencyRoundOverride[];
}

function sortedNumbers(values: Record<string, number> | undefined): Record<string, number> {
  const sorted: Record<string, number> = {};
  for (const key of Object.keys(values ?? {}).sort()) {
    const value = values?.[key];
    if (typeof value === 'number') sorted[key] = value;
  }
  return sorted;
}

function roundOverridesFor(snapshot: CombatSnapshot, instance: MechanismInstance): DependencyRoundOverride[] {
  const overrides: DependencyRoundOverride[] = [];
  for (const round of snapshot.plan?.rounds ?? []) {
    const override = round.mechanismOverrides?.find(item => item.instanceId === instance.id);
    if (!override) continue;
    const parameters = override.parameters === undefined ? undefined : sortedNumbers(override.parameters);
    const hasParameters = parameters !== undefined && Object.keys(parameters).length > 0;
    const hasHitIds = override.hitIds !== undefined;
    if (!hasParameters && !hasHitIds) continue;
    overrides.push({
      roundId: round.id,
      ...(hasParameters ? { parameters } : {}),
      ...(hasHitIds ? { hitIds: [...(override.hitIds ?? [])].sort() } : {}),
    });
  }
  return overrides;
}

function dependencySnapshot(
  snapshot: CombatSnapshot,
  instance: MechanismInstance,
  definition: MechanismDefinition,
): DependencySnapshot {
  const targets = mechanismTargets(snapshot, definition, instance.characterId, instance);
  const config: DependencySnapshot['config'] = {};
  const targetSet = new Set(targets);
  for (const character of snapshot.characters) {
    if (!targetSet.has(character.id)) continue;
    const stats: Record<string, number> = {};
    for (const key of Object.keys(character.build.stats).sort()) {
      const value = character.build.stats[key];
      if (typeof value === 'number') stats[key] = value;
    }
    config[String(character.id)] = { chains: character.chains ?? 0, stats };
  }
  const rotation: DependencySnapshot['rotation'] = [];
  for (const entry of snapshot.entries) {
    if (!mechanismScopeMatchesEntry(definition.scope, entry)) continue;
    rotation.push({
      id: entry.id,
      hits: entry.hits,
      damageType: entry.damageType,
      element: entry.element,
      skillType: entry.skill.type,
      ...(entry.skill.name === undefined ? {} : { skillName: entry.skill.name }),
      ...(entry.skill.id === undefined ? {} : { skillId: entry.skill.id }),
    });
  }
  rotation.sort((left, right) => left.id.localeCompare(right.id));
  return {
    config,
    rotation,
    ...(usesWeaponRank(definition) && {
      resonanceLevel: snapshot.characters.find(c => c.id === instance.characterId)?.rebuild?.weapon?.resonanceLevel,
    }),
    state: [...snapshot.conditions].sort(),
    parameters: sortedNumbers(instance.parameters),
    selectedEntryIds: [...(instance.selectedEntryIds ?? [])].sort(),
    roundOverrides: roundOverridesFor(snapshot, instance),
  };
}

export function mechanismDependencyKey(
  snapshot: CombatSnapshot,
  instance: MechanismInstance,
  definition: MechanismDefinition,
): string {
  return JSON.stringify(dependencySnapshot(snapshot, instance, definition));
}

function auditInstance(
  snapshot: CombatSnapshot,
  instance: MechanismInstance,
  definition: MechanismDefinition,
): MechanismAuditEntry {
  const current = dependencySnapshot(snapshot, instance, definition);
  const audit: MechanismAuditEntry = {
    instanceId: instance.id,
    definitionId: definition.id,
    name: definition.name,
    needsReconfirmation: false,
    changes: [],
  };
  if (instance.confirmedDependency === undefined) return audit;
  let previous: DependencySnapshot;
  try {
    previous = JSON.parse(instance.confirmedDependency) as DependencySnapshot;
  } catch {
    audit.needsReconfirmation = true;
    audit.changes.push({ field: 'config', label: '已确认依赖', before: '（无法解析）', after: '需要重新确认' });
    return audit;
  }
  const push = (
    field: MechanismAuditEntry['changes'][number]['field'],
    label: string,
    before: unknown,
    after: unknown,
  ): void => {
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    audit.changes.push({
      field,
      label,
      before: typeof before === 'string' ? before : JSON.stringify(before),
      after: typeof after === 'string' ? after : JSON.stringify(after),
    });
  };
  push('config', '武器谐振阶数', previous.resonanceLevel, current.resonanceLevel);
  for (const [id, value] of Object.entries(current.config)) {
    const before = previous.config?.[id];
    if (!before) {
      push('config', `角色 ${id} 配置`, '未记录', value.chains);
      continue;
    }
    push('config', `角色 ${id} 共鸣链`, before.chains, value.chains);
    for (const key of new Set([...Object.keys(before.stats), ...Object.keys(value.stats)])) {
      push('config', `角色 ${id} ${key}`, before.stats[key], value.stats[key]);
    }
  }
  for (const id of Object.keys(previous.config ?? {})) {
    if (current.config[id] === undefined) push('config', `角色 ${id} 配置`, '在方案中', '已移除');
  }
  const beforeRotation = new Map((previous.rotation ?? []).map(item => [item.id, item]));
  const afterRotation = new Map(current.rotation.map(item => [item.id, item]));
  for (const [id, item] of afterRotation) {
    const before = beforeRotation.get(id);
    if (!before) {
      push('rotation', `命中 ${id}`, '未记录', `${item.hits} 次`);
      continue;
    }
    for (const key of ['hits', 'damageType', 'element', 'skillType', 'skillName', 'skillId'] as const) {
      push('rotation', `命中 ${id} 的 ${key}`, before[key], item[key]);
    }
  }
  for (const id of beforeRotation.keys()) {
    if (!afterRotation.has(id)) push('rotation', `命中 ${id}`, '在方案中', '已移除');
  }
  for (const condition of current.state) {
    if (!(previous.state ?? []).includes(condition)) push('state', `状态 ${condition}`, '未声明', '已声明');
  }
  for (const condition of previous.state ?? []) {
    if (!current.state.includes(condition)) push('state', `状态 ${condition}`, '已声明', '未声明');
  }
  for (const [key, value] of Object.entries(current.parameters)) {
    push('coverage', `参数 ${key}`, previous.parameters?.[key], value);
  }
  for (const [key, value] of Object.entries(previous.parameters ?? {})) {
    push('coverage', `参数 ${key}`, value, current.parameters[key]);
  }
  push('coverage', '明确选择的伤害条目', previous.selectedEntryIds ?? [], current.selectedEntryIds);
  const beforeOverrides = new Map((previous.roundOverrides ?? []).map(item => [item.roundId, item]));
  const afterOverrides = new Map((current.roundOverrides ?? []).map(item => [item.roundId, item]));
  for (const [roundId, item] of afterOverrides) {
    const before = beforeOverrides.get(roundId);
    if (!before) {
      if (item.parameters !== undefined) {
        push('coverage', `轮次 ${roundId} 参数覆盖`, '继承', item.parameters);
      }
      if (item.hitIds !== undefined) {
        push('coverage', `轮次 ${roundId} 命中覆盖`, '继承', item.hitIds);
      }
      continue;
    }
    const beforeParameters = sortedNumbers(before.parameters);
    const afterParameters = sortedNumbers(item.parameters);
    if (JSON.stringify(beforeParameters) !== JSON.stringify(afterParameters)) {
      push(
        'coverage',
        `轮次 ${roundId} 参数覆盖`,
        before.parameters === undefined ? '继承' : beforeParameters,
        item.parameters === undefined ? '继承' : afterParameters,
      );
    }
    const beforeHitIds = before.hitIds === undefined ? undefined : [...before.hitIds].sort();
    const afterHitIds = item.hitIds === undefined ? undefined : [...item.hitIds].sort();
    if (JSON.stringify(beforeHitIds) !== JSON.stringify(afterHitIds)) {
      push(
        'coverage',
        `轮次 ${roundId} 命中覆盖`,
        beforeHitIds === undefined ? '继承' : beforeHitIds,
        afterHitIds === undefined ? '继承' : afterHitIds,
      );
    }
  }
  for (const [roundId, before] of beforeOverrides) {
    if (afterOverrides.has(roundId)) continue;
    if (before.parameters !== undefined) {
      push('coverage', `轮次 ${roundId} 参数覆盖`, sortedNumbers(before.parameters), '继承');
    }
    if (before.hitIds !== undefined) {
      push('coverage', `轮次 ${roundId} 命中覆盖`, [...before.hitIds].sort(), '继承');
    }
  }
  audit.needsReconfirmation = audit.changes.length > 0;
  return audit;
}

export function auditMechanismState(snapshot: CombatSnapshot): MechanismAuditEntry[] {
  const plan = mechanismPlanOf(snapshot);
  const audits: MechanismAuditEntry[] = [];
  for (const instance of plan.instances) {
    const definition = definitionFor(instance, plan);
    if (!definition) continue;
    const audit = auditInstance(snapshot, instance, definition);
    if (audit.needsReconfirmation) audits.push(audit);
  }
  return audits;
}

export interface MechanismConditionStateView {
  condition: MechanismCondition;
  active: boolean;
  needsReconfirmation: boolean;
  changes: MechanismAuditChange[];
}

/** Effective trigger/coverage state of one instance, including legacy replay and stale detection. */
export function mechanismConditionState(
  snapshot: CombatSnapshot,
  instance: MechanismInstance,
  definition: MechanismDefinition,
): MechanismConditionStateView {
  const condition = mechanismConditionOf(instance);
  const audit = auditInstance(snapshot, instance, definition);
  const needsReconfirmation = condition.status === 'confirmed' && audit.needsReconfirmation;
  const owner = snapshot.characters.find(character => character.id === instance.characterId);
  const applicabilityReady =
    owner !== undefined && applicabilityIssue(owner, definition, 'mechanisms.instances') === undefined;
  const chainReady = definition.requiresChain === undefined || (owner?.chains ?? 0) >= definition.requiresChain;
  const eventHits =
    instance.coverageMode === 'ideal-flow' && snapshot.plan !== undefined && snapshot.mechanisms !== undefined
      ? evaluateMechanismEvents(
          snapshot.plan,
          snapshot.mechanisms,
          snapshot.entries,
          snapshot.conditions,
          new Map(),
          new Set(),
          snapshot.characters,
        ).hits.filter(hit => hit.instanceId === instance.id)
      : [];
  const eventDerived = eventHits.length > 0;
  const trigger =
    definition.timing?.trigger ??
    (definition.requiresConditions?.length === 1 ? definition.requiresConditions[0] : undefined);
  const manuallyConfirmed = condition.status === 'confirmed' && condition.basis === 'player';
  const conditionsReady = (definition.requiresConditions ?? []).every(
    conditionId =>
      snapshot.conditions.includes(conditionId) || (conditionId === trigger && (eventDerived || manuallyConfirmed)),
  );
  const targetsReady =
    definition.scope.selectedTargets !== true || (instance.targetCharacterIds?.length ?? 0) > 0 || eventDerived;
  const selectionReady = !(definition.entrySelection === 'explicit' && (instance.selectedEntryIds?.length ?? 0) === 0);
  const active =
    instance.enabled !== false &&
    instance.verification === 'verified' &&
    definition.verification === 'verified' &&
    definition.unsupported === undefined &&
    applicabilityReady &&
    chainReady &&
    conditionsReady &&
    targetsReady &&
    selectionReady &&
    (condition.status === 'confirmed' || eventDerived) &&
    !needsReconfirmation;
  return { condition, active, needsReconfirmation, changes: audit.changes };
}

function staleDetail(name: string, changes: MechanismAuditChange[]): string {
  return `${name} 的已确认条件已变化：${changes
    .map(change => `${change.field}:${change.label} ${change.before}→${change.after}`)
    .join('; ')}；请重新确认状态、次数或覆盖条件`;
}

function isEventDrivenInstance(instance: MechanismInstance): boolean {
  return (
    instance.coverageMode === 'ideal-flow' &&
    !(instance.condition?.status === 'confirmed' && instance.condition.basis === 'player')
  );
}

/** Top-level plan audit: emit condition/stale issues once and return instances the per-round slices must skip. */
export function auditMechanismPlan(
  snapshot: CombatSnapshot,
  options: MechanismSettlementOptions,
  issues: CombatIssue[],
): Set<string> {
  const inactive = new Set<string>();
  const plan = snapshot.mechanisms;
  if (!plan) return inactive;
  const effective = effectivePlan(plan, options.overrides);
  for (const [index, instance] of effective.instances.entries()) {
    if (instance.enabled === false) continue;
    const definition = definitionFor(instance, plan);
    if (!definition) continue;
    if (definition.verification !== 'verified' || instance.verification !== 'verified' || definition.unsupported) {
      continue;
    }
    if (isEventDrivenInstance(instance)) continue;
    if (options.assumeActive?.has(instance.id)) continue;
    const condition = mechanismConditionOf(instance);
    if (condition.status !== 'confirmed') {
      inactive.add(instance.id);
      issues.push(
        issue(
          'mechanism-condition',
          'assumption',
          `mechanisms.instances[${index}].condition`,
          conditionDetail(definition.name, condition),
        ),
      );
      continue;
    }
    if (options.skipAudit) continue;
    const audit = auditInstance(snapshot, instance, definition);
    if (audit.needsReconfirmation) {
      inactive.add(instance.id);
      issues.push(
        issue(
          'mechanism-stale',
          'assumption',
          `mechanisms.instances[${index}].confirmedDependency`,
          staleDetail(definition.name, audit.changes),
        ),
      );
    }
  }
  return inactive;
}

export interface SetMechanismConditionRequest {
  instanceId: string;
  status: MechanismConditionStatus;
  statement?: string;
  basis?: 'player' | 'agent';
  recordedAt?: string;
}

/** Record player confirmation, an explicit Agent assumption, or an unknown condition. */
export function setMechanismCondition(
  snapshot: CombatSnapshot,
  request: SetMechanismConditionRequest,
): MechanismEditResult {
  const plan = mechanismPlanOf(snapshot);
  const index = plan.instances.findIndex(item => item.id === request.instanceId);
  const instance = plan.instances[index];
  if (!instance) {
    return fail(snapshot, [
      issue('mechanism-unknown', 'error', 'mechanisms.instances', `机制实例 ${request.instanceId} 不在方案中`),
    ]);
  }
  const definition = definitionFor(instance, plan);
  if (!definition) {
    return fail(snapshot, [
      issue('mechanism-unknown', 'error', 'mechanisms.instances', `实例 ${request.instanceId} 的定义缺失`),
    ]);
  }
  const recordedAt = request.recordedAt ?? new Date().toISOString();
  const statement = request.statement?.trim();
  const path = `mechanisms.instances[${index}].condition`;
  if (request.status !== 'confirmed' && request.status !== 'assumed' && request.status !== 'unknown') {
    return fail(snapshot, [
      issue('invalid-value', 'error', `${path}.status`, `未知的条件状态 ${String(request.status)}`),
    ]);
  }
  if (request.status === 'confirmed' && request.basis !== 'player') {
    return fail(snapshot, [
      issue(
        'mechanism-condition',
        'error',
        `${path}.basis`,
        '只有玩家明确确认的条件才能标记为已确认（basis 必须为 player）',
      ),
    ]);
  }
  if (request.status === 'assumed' && request.basis !== 'agent' && request.basis !== 'player') {
    return fail(snapshot, [
      issue('mechanism-condition', 'error', `${path}.basis`, '推定条件必须标明来源（basis 必须为 player 或 agent）'),
    ]);
  }
  if (request.status !== 'unknown' && (statement === undefined || statement === '')) {
    return fail(snapshot, [
      issue('mechanism-condition', 'error', `${path}.statement`, '已确认或推定的条件需要记录具体声明内容'),
    ]);
  }
  if (request.basis !== undefined && request.basis !== 'player' && request.basis !== 'agent') {
    return fail(snapshot, [issue('invalid-value', 'error', `${path}.basis`, 'basis 只能是 player 或 agent')]);
  }
  if (!Number.isFinite(Date.parse(recordedAt))) {
    return fail(snapshot, [issue('invalid-value', 'error', `${path}.recordedAt`, 'recordedAt 必须是有效时间')]);
  }
  const next = structuredClone(snapshot);
  const nextPlan = mechanismPlanOf(next);
  const nextInstance = nextPlan.instances[index];
  if (!nextInstance) return fail(snapshot, [issue('mechanism-unknown', 'error', 'mechanisms.instances', '实例不存在')]);
  const condition: MechanismCondition = {
    status: request.status,
    ...(statement === undefined || statement === '' ? {} : { statement }),
    ...(request.basis === undefined ? {} : { basis: request.basis }),
    recordedAt,
  };
  nextInstance.condition = condition;
  if (request.status === 'confirmed') {
    nextInstance.confirmedDependency = mechanismDependencyKey(next, nextInstance, definition);
    nextInstance.confirmedAt = recordedAt;
  } else {
    delete nextInstance.confirmedDependency;
    delete nextInstance.confirmedAt;
  }
  next.mechanisms = nextPlan;
  return { ok: true, snapshot: next, issues: [] };
}

/** Confirm the currently displayed state, stacks, and scoped hit coverage after reviewing an audit. */
export function confirmMechanismState(
  snapshot: CombatSnapshot,
  instanceId: string,
  confirmedAt = new Date().toISOString(),
  statement = '玩家确认当前状态、次数与覆盖条件',
): MechanismEditResult {
  return setMechanismCondition(snapshot, {
    instanceId,
    status: 'confirmed',
    basis: 'player',
    statement,
    recordedAt: confirmedAt,
  });
}

/* ---------------------------------------------------------------------------------------------
 * Discovery and reverse lookup
 * ------------------------------------------------------------------------------------------- */

export interface MechanismQuery {
  character?: number | string;
  skill?: string;
  mechanism?: string;
  alias?: string;
  includeCandidates?: boolean;
}

function normalize(text: string): string {
  return text.trim().toLowerCase();
}

function characterMatches(definition: MechanismDefinition, query: number | string): string | undefined {
  if (typeof query === 'number') return definition.characterIds.includes(query) ? `角色 ${query}` : undefined;
  const text = normalize(query);
  if (definition.characterNames.some(name => normalize(name).includes(text))) return `角色 ${query}`;
  if (String(definition.characterIds).includes(text)) return `角色 ${query}`;
  return undefined;
}

function textMatches(values: string[], query: string): boolean {
  const text = normalize(query);
  return values.some(value => normalize(value).includes(text));
}

/** Find mechanisms by character, skill, mechanism name or alias. No internal field names needed. */
export function catalogMechanisms(query: MechanismQuery = {}, plan?: MechanismPlan): MechanismCatalogEntry[] {
  const current = plan ?? emptyMechanismPlan();
  const definitions = [...MECHANISM_CATALOG];
  for (const definition of current.definitions) {
    if (!definitions.some(item => mechanismDefinitionKey(item) === mechanismDefinitionKey(definition))) {
      definitions.push(definition);
    }
  }
  const entries: MechanismCatalogEntry[] = [];
  for (const definition of definitions) {
    if (!query.includeCandidates && definition.verification !== 'verified') continue;
    const matchedBy: string[] = [];
    if (query.character !== undefined) {
      const match = characterMatches(definition, query.character);
      if (!match) continue;
      matchedBy.push(match);
    }
    if (query.skill !== undefined) {
      const skillText = [
        ...(definition.scope.skillTypes ?? []),
        ...(definition.scope.skillNames ?? []),
        ...(definition.scope.skillIds ?? []),
      ];
      if (!textMatches(skillText, query.skill)) continue;
      matchedBy.push(`技能 ${query.skill}`);
    }
    if (query.mechanism !== undefined) {
      if (!textMatches([definition.name, definition.id, ...definition.aliases], query.mechanism)) continue;
      matchedBy.push(`机制 ${query.mechanism}`);
    }
    if (query.alias !== undefined) {
      if (!textMatches(definition.aliases, query.alias)) continue;
      matchedBy.push(`别名 ${query.alias}`);
    }
    entries.push({
      definition,
      matchedBy: matchedBy.length > 0 ? matchedBy : ['全部'],
      inPlan: current.definitions.some(item => mechanismDefinitionKey(item) === mechanismDefinitionKey(definition)),
      instantiated: current.instances.some(item => item.definitionId === definition.id),
      parameters: definition.parameters,
    });
  }
  return entries;
}

function effectiveStatsFor(
  snapshot: CombatSnapshot,
  context: MechanismSettlementContext,
  characterId: number,
): Record<string, number> {
  return context.stats.get(characterId) ?? snapshot.characters.find(item => item.id === characterId)?.build.stats ?? {};
}

function derivedParameterValue(
  snapshot: CombatSnapshot,
  context: MechanismSettlementContext,
  instance: MechanismInstance,
  definition: MechanismDefinition,
  spec: MechanismParameterSpec,
): number {
  const conversion = definition.operations.find(operation => operation.kind === 'attributeConversion');
  if (spec.source !== 'derived' || !conversion) {
    return instance.parameters[spec.id] ?? spec.default;
  }
  const stats = effectiveStatsFor(snapshot, context, instance.characterId);
  const source = stats[conversion.fromStat] ?? 0;
  const surplus = Math.max(0, source - conversion.threshold);
  return Math.min(spec.max, Math.min(conversion.cap, surplus * conversion.perPoint));
}

/** Entries inside one definition's scope, before any instance entry selection is applied. */
export function mechanismScopeEntryIds(
  snapshot: CombatSnapshot,
  definition: MechanismDefinition,
  ownerId: number,
  instance?: MechanismInstance,
): string[] {
  const targets = new Set(mechanismTargets(snapshot, definition, ownerId, instance));
  const ids: string[] = [];
  for (const entry of snapshot.entries) {
    if (!targets.has(entry.ownerId)) continue;
    if (operationsMatchEntry(definition, entry)) ids.push(entry.id);
  }
  return ids;
}

function affectedEntriesFor(
  snapshot: CombatSnapshot,
  instance: MechanismInstance,
  definition: MechanismDefinition,
): string[] {
  const ids = mechanismScopeEntryIds(snapshot, definition, instance.characterId, instance);
  return instance.selectedEntryIds === undefined
    ? ids
    : ids.filter(entryId => instance.selectedEntryIds?.includes(entryId));
}

function parameterViews(
  snapshot: CombatSnapshot,
  context: MechanismSettlementContext,
  instance: MechanismInstance,
  definition: MechanismDefinition,
): MechanismParameterView[] {
  const affectedEntries = affectedEntriesFor(snapshot, instance, definition);
  return definition.parameters.map(spec => {
    const current = derivedParameterValue(snapshot, context, instance, definition, spec);
    const view: MechanismParameterView = {
      parameterId: spec.id,
      name: spec.name,
      aliases: spec.aliases ?? [],
      unit: spec.unit,
      current,
      allowed: { min: spec.min, max: spec.max },
      source: spec.source,
      editable: spec.source === 'player',
      affectedEntries,
    };
    if (spec.source === 'derived') view.changeInstead = spec.derivedFrom ?? undefined;
    if (spec.integer === true) view.allowed = { ...view.allowed };
    return view;
  });
}

function instanceMatchesEntry(
  snapshot: CombatSnapshot,
  instance: MechanismInstance,
  definition: MechanismDefinition,
  entry: DamageEntry,
): boolean {
  const targets = mechanismTargets(snapshot, definition, instance.characterId, instance);
  if (!targets.includes(entry.ownerId)) return false;
  if (
    instance.selectedEntryIds !== undefined &&
    instance.selectedEntryIds.length > 0 &&
    !instance.selectedEntryIds.includes(entry.id)
  ) {
    return false;
  }
  return operationsMatchEntry(definition, entry);
}

function operationsMatchEntry(definition: MechanismDefinition, entry: DamageEntry): boolean {
  for (const operation of definition.operations) {
    if (operation.kind === 'damageEffect' && mechanismScopeMatchesEntry(definition.scope, entry)) return true;
    if (operation.kind === 'attributeConversion' && entry.canCrit) return true;
    if (operation.kind === 'statModifier' && statAffectsEntry(operation.stat, entry)) return true;
  }
  return false;
}

export type MechanismLookupResult<T> =
  | { ok: true; value: T; issues: CombatIssue[] }
  | { ok: false; issues: CombatIssue[] };

/** Entries one instance's declared operations can currently reach, before settlement. */
export function mechanismAffectedEntryIds(
  snapshot: CombatSnapshot,
  instance: MechanismInstance,
  definition: MechanismDefinition,
): string[] {
  return affectedEntriesFor(snapshot, instance, definition);
}

/** From one concrete damage entry back to the mechanisms and player-facing parameters it uses. */
export function inspectDamageParameters(
  snapshot: CombatSnapshot,
  entryId: string,
): MechanismLookupResult<DamageParameterInspection> {
  const entry = snapshot.entries.find(item => item.id === entryId);
  if (!entry) {
    return {
      ok: false,
      issues: [issue('unknown-reference', 'error', `entries.${entryId}`, `伤害条目 ${entryId} 不在方案中`)],
    };
  }
  const plan = mechanismPlanOf(snapshot);
  const eventCoverage = new Map<string, Map<string, MechanismEventHit>>();
  const eventIssues = snapshot.plan
    ? evaluateMechanismEvents(
        snapshot.plan,
        snapshot.mechanisms,
        snapshot.entries,
        snapshot.conditions,
        new Map(),
        new Set(),
        snapshot.characters,
      )
    : undefined;
  if (eventIssues && snapshot.plan) {
    const roundOverrides = new Map(
      snapshot.plan.rounds.map(round => [
        round.id,
        new Map((round.mechanismOverrides ?? []).map(override => [override.instanceId, override.hitIds])),
      ]),
    );
    for (const hit of eventIssues.hits) {
      if (hit.entryId !== entry.id) continue;
      const instance = plan.instances.find(item => item.id === hit.instanceId);
      const definition = instance ? definitionFor(instance, plan) : undefined;
      if (!instance || !definition || mechanismConditionState(snapshot, instance, definition).needsReconfirmation)
        continue;
      const selected = roundOverrides.get(hit.roundId)?.get(hit.instanceId);
      if (
        selected !== undefined &&
        !selected.includes(entry.id) &&
        !selected.includes(entry.attribution?.localHitId ?? '')
      ) {
        continue;
      }
      const coverage = eventCoverage.get(hit.instanceId) ?? new Map<string, MechanismEventHit>();
      coverage.set(entry.id, hit);
      eventCoverage.set(hit.instanceId, coverage);
    }
  }
  const context =
    eventCoverage.size === 0
      ? resolveMechanismPlan(snapshot)
      : resolveMechanismPlan(snapshot, {
          assumeActive: new Set(eventCoverage.keys()),
          eventCoverage,
        });
  const mechanisms: DamageMechanismView[] = [];
  for (const instance of plan.instances) {
    if (instance.enabled === false) continue;
    const definition = definitionFor(instance, plan);
    if (!definition) continue;
    const eventHit = eventCoverage.get(instance.id)?.get(entry.id);
    const eventTargetKnown =
      definition.scope.nextCharacter === true &&
      eventIssues?.activations.some(
        activation => activation.instanceId === instance.id && activation.targetCharacterId === entry.ownerId,
      ) === true;
    if (!eventHit && !eventTargetKnown && !instanceMatchesEntry(snapshot, instance, definition, entry)) continue;
    const state = mechanismConditionState(snapshot, instance, definition);
    mechanisms.push({
      instanceId: instance.id,
      definitionId: definition.id,
      definitionVersion: definition.version,
      name: definition.name,
      aliases: definition.aliases,
      verification: instance.verification,
      source: instance.source,
      selectedEntryIds: instance.selectedEntryIds ?? [],
      selectionRequired:
        (instance.selectedEntryIds?.length ?? 0) === 0 &&
        (definition.entrySelection === 'explicit' ||
          (definition.entrySelection === 'single-when-ambiguous' &&
            affectedEntriesFor(snapshot, instance, definition).length > 1)),
      condition: state.condition,
      active: instance.coverageMode === 'ideal-flow' ? eventHit !== undefined : state.active,
      needsReconfirmation: state.needsReconfirmation,
      parameters: parameterViews(snapshot, context, instance, definition).map(parameter => ({
        ...parameter,
        ...(eventHit === undefined ? {} : { affectedEntries: [...new Set([...parameter.affectedEntries, entry.id])] }),
        ...(eventHit?.parameters[parameter.parameterId] === undefined
          ? {}
          : { current: eventHit.parameters[parameter.parameterId] }),
      })),
    });
  }
  return {
    ok: true,
    issues: [...(eventIssues?.issues ?? []), ...context.issues],
    value: {
      entryId: entry.id,
      ownerId: entry.ownerId,
      skill: entry.skill,
      damageType: damageTypeOf(entry) ?? null,
      element: ELEMENT_BY_ID[entry.element] ?? null,
      mechanisms,
    },
  };
}

/* ---------------------------------------------------------------------------------------------
 * Edits: parameter values, instances, candidates, import/export
 * ------------------------------------------------------------------------------------------- */

export type MechanismEditResult =
  | { ok: true; snapshot: CombatSnapshot; issues: CombatIssue[] }
  | { ok: false; snapshot: CombatSnapshot; issues: CombatIssue[] };

function fail(snapshot: CombatSnapshot, issues: CombatIssue[]): MechanismEditResult {
  return { ok: false, snapshot, issues };
}

function characterByQuery(snapshot: CombatSnapshot, query: number | string): CombatCharacter | undefined {
  if (typeof query === 'number') return snapshot.characters.find(item => item.id === query);
  const text = normalize(query);
  return snapshot.characters.find(
    item => String(item.id) === text.trim() || (item.name !== undefined && normalize(item.name).includes(text)),
  );
}

function instanceMatchesMechanismQuery(definition: MechanismDefinition, query: string): boolean {
  return textMatches([definition.id, definition.name, ...definition.aliases], query);
}

export interface MechanismInstanceLookupRequest {
  mechanism: string;
  character?: number | string;
}

/** Resolve one mechanism instance by id, name, alias or definition id, optionally scoped to a character. */
export function findMechanismInstance(
  snapshot: CombatSnapshot,
  request: MechanismInstanceLookupRequest,
):
  | { ok: true; instance: MechanismInstance; definition: MechanismDefinition; index: number }
  | { ok: false; issues: CombatIssue[] } {
  const plan = mechanismPlanOf(snapshot);
  const byId = plan.instances.findIndex(item => item.id === request.mechanism);
  let characterId: number | undefined;
  if (request.character !== undefined) {
    const character = characterByQuery(snapshot, request.character);
    if (!character) {
      return {
        ok: false,
        issues: [issue('unknown-reference', 'error', 'characters', `找不到角色 ${String(request.character)}`)],
      };
    }
    characterId = character.id;
  }
  const candidates = plan.instances
    .map((instance, index) => ({ instance, index, definition: definitionFor(instance, plan) }))
    .filter(
      item =>
        item.definition !== undefined &&
        (item.instance.id === request.mechanism || instanceMatchesMechanismQuery(item.definition, request.mechanism)) &&
        (byId < 0 || item.index === byId) &&
        (characterId === undefined || item.instance.characterId === characterId),
    );
  if (candidates.length === 0) {
    return {
      ok: false,
      issues: [
        issue(
          'mechanism-unknown',
          'error',
          'mechanisms',
          `没有找到机制实例或规则 "${request.mechanism}"${characterId === undefined ? '' : `（角色 ${characterId}）`}`,
        ),
      ],
    };
  }
  if (candidates.length > 1) {
    return {
      ok: false,
      issues: [
        issue(
          'mechanism-conflict',
          'error',
          'mechanisms',
          `机制 "${request.mechanism}" 有多个实例（${candidates.map(item => item.instance.id).join(', ')}），请补充角色或实例 id`,
        ),
      ],
    };
  }
  const target = candidates[0] as { instance: MechanismInstance; definition: MechanismDefinition; index: number };
  return { ok: true, instance: target.instance, definition: target.definition, index: target.index };
}

export interface SetMechanismParameterRequest {
  entryId?: string;
  character?: number | string;
  /** Mechanism name, alias or id. */
  mechanism: string;
  /** Player-facing parameter name, alias or id. */
  parameter: string;
  value: number;
}

/**
 * Set one player-declared parameter through mechanism names. Out-of-range input returns the allowed
 * range and the unchanged snapshot; the caller never has to know an internal field name.
 */
export function setMechanismParameter(
  snapshot: CombatSnapshot,
  request: SetMechanismParameterRequest,
): MechanismEditResult {
  const plan = mechanismPlanOf(snapshot);
  const issues: CombatIssue[] = [];
  let candidates: { instance: MechanismInstance; definition: MechanismDefinition; index: number }[] = [];
  for (const [index, instance] of plan.instances.entries()) {
    const definition = definitionFor(instance, plan);
    if (!definition) continue;
    if (!instanceMatchesMechanismQuery(definition, request.mechanism)) continue;
    candidates.push({ instance, definition, index });
  }
  if (request.character !== undefined) {
    const character = characterByQuery(snapshot, request.character);
    if (!character) {
      return fail(snapshot, [
        issue('unknown-reference', 'error', 'characters', `找不到角色 ${String(request.character)}`),
      ]);
    }
    candidates = candidates.filter(item => item.instance.characterId === character.id);
  }
  if (request.entryId !== undefined) {
    const inspection = inspectDamageParameters(snapshot, request.entryId);
    if (!inspection.ok) return fail(snapshot, inspection.issues);
    const allowed = new Set(inspection.value.mechanisms.map(item => item.instanceId));
    candidates = candidates.filter(item => allowed.has(item.instance.id));
  }
  if (candidates.length === 0) {
    return fail(snapshot, [
      issue(
        'mechanism-unknown',
        'error',
        'mechanisms',
        `没有找到机制 "${request.mechanism}"${request.entryId === undefined ? '' : ` 作用于条目 ${request.entryId}`}`,
      ),
    ]);
  }
  if (candidates.length > 1) {
    return fail(snapshot, [
      issue(
        'mechanism-conflict',
        'error',
        'mechanisms',
        `机制 "${request.mechanism}" 有多个实例（${candidates.map(item => item.instance.id).join(', ')}），请补充角色或条目`,
      ),
    ]);
  }
  const target = candidates[0] as { instance: MechanismInstance; definition: MechanismDefinition; index: number };
  const spec = resolveParameterName(target.definition, request.parameter);
  if (!spec) {
    return fail(snapshot, [
      issue(
        'mechanism-unknown',
        'error',
        `mechanisms.instances[${target.index}].parameters`,
        `${target.definition.name} 没有参数 "${request.parameter}"；可用参数：${target.definition.parameters
          .map(item => item.name)
          .join('、')}`,
      ),
    ]);
  }
  if (spec.source === 'derived') {
    return fail(snapshot, [
      issue(
        'mechanism-derived',
        'error',
        PARAMETER_PATH(target.index, spec.id),
        `${spec.name} 由系统推导，不能直接设置；请修改${spec.derivedFrom ?? '输入参数'}`,
      ),
    ]);
  }
  const validNumber = Number.isFinite(request.value);
  const inRange = validNumber && request.value >= spec.min && request.value <= spec.max;
  const integerOk = spec.integer !== true || (validNumber && Number.isInteger(request.value));
  if (!validNumber || !inRange || !integerOk) {
    return fail(snapshot, [
      issue(
        'mechanism-range',
        'error',
        PARAMETER_PATH(target.index, spec.id),
        `${spec.name} 的输入 ${String(request.value)} 不在允许范围 ${spec.min}–${spec.max}${
          spec.integer === true ? '（整数）' : ''
        } 内；保留原值 ${target.instance.parameters[spec.id] ?? spec.default}`,
      ),
    ]);
  }
  if (spec.sharedKey !== undefined) {
    for (const sibling of plan.instances) {
      const siblingDefinition = definitionFor(sibling, plan);
      const siblingSpec = siblingDefinition?.parameters.find(item => item.sharedKey === spec.sharedKey);
      if (siblingSpec === undefined) continue;
      const withinSiblingRange = request.value >= siblingSpec.min && request.value <= siblingSpec.max;
      const siblingIntegerOk = siblingSpec.integer !== true || Number.isInteger(request.value);
      if (!withinSiblingRange || !siblingIntegerOk) {
        return fail(snapshot, [
          issue(
            'mechanism-range',
            'error',
            `mechanisms.instances.${sibling.id}.parameters.${siblingSpec.id}`,
            `共享层数 ${request.value} 不满足 ${siblingSpec.name} 的范围 ${siblingSpec.min}–${siblingSpec.max}；保留所有原值`,
          ),
        ]);
      }
    }
  }
  const next = structuredClone(snapshot);
  const nextPlan = mechanismPlanOf(next);
  const nextInstance = nextPlan.instances[target.index];
  if (!nextInstance) return fail(snapshot, [issue('mechanism-unknown', 'error', 'mechanisms', '机制实例不存在')]);
  nextInstance.parameters[spec.id] = request.value;
  if (spec.sharedKey !== undefined) {
    for (const sibling of nextPlan.instances) {
      if (sibling.id === nextInstance.id) continue;
      const siblingDefinition = definitionFor(sibling, nextPlan);
      const siblingSpec = siblingDefinition?.parameters.find(item => item.sharedKey === spec.sharedKey);
      if (siblingSpec !== undefined) sibling.parameters[siblingSpec.id] = request.value;
    }
  }
  // Editing a parameter never confirms a condition or refreshes a previous confirmation digest.
  return { ok: true, snapshot: next, issues };
}

export interface AddMechanismRequest {
  definitionId: string;
  version?: string;
  characterId: number;
  parameters?: Record<string, number>;
  instanceId?: string;
}

function definitionFromCatalogOrPlan(
  plan: MechanismPlan,
  id: string,
  version?: string,
): MechanismDefinition | undefined {
  return (
    findMechanismDefinition(plan, id, version) ??
    MECHANISM_CATALOG.find(item => item.id === id && (version === undefined || item.version === version))
  );
}

function upsertDefinition(plan: MechanismPlan, definition: MechanismDefinition, issues: CombatIssue[]): boolean {
  const existing = plan.definitions.find(item => item.id === definition.id && item.version === definition.version);
  if (existing) {
    if (JSON.stringify(existing) === JSON.stringify(definition)) return true;
    issues.push(
      issue(
        'mechanism-overwrite',
        'error',
        `mechanisms.definitions.${definition.id}@${definition.version}`,
        '同 id 同版本的定义内容不同；必须提升版本号，不能覆盖',
      ),
    );
    return false;
  }
  const verified = plan.definitions.find(item => item.id === definition.id && item.verification === 'verified');
  if (verified && definition.verification !== 'verified') {
    issues.push(
      issue(
        'mechanism-overwrite',
        'error',
        `mechanisms.definitions.${definition.id}`,
        `已有已验证定义 ${verified.id}@${verified.version}；候选规则不能覆盖已验证规则`,
      ),
    );
    return false;
  }
  plan.definitions.push(structuredClone(definition));
  return true;
}

/** Add a verified catalog/plan definition as an instance. Candidate rules go through the candidate API. */
export function addMechanism(snapshot: CombatSnapshot, request: AddMechanismRequest): MechanismEditResult {
  const plan = mechanismPlanOf(snapshot);
  const definition = definitionFromCatalogOrPlan(plan, request.definitionId, request.version);
  if (!definition) {
    return fail(snapshot, [
      issue('mechanism-unknown', 'error', 'mechanisms.definitions', `找不到机制定义 ${request.definitionId}`),
    ]);
  }
  if (definition.verification === 'rejected') {
    return fail(snapshot, [
      issue(
        'mechanism-unsupported',
        'error',
        `mechanisms.definitions.${definition.id}`,
        definition.unsupported?.reason ?? `${definition.name} 未通过复核，不能实例化`,
      ),
    ]);
  }
  if (definition.verification === 'candidate') {
    return fail(snapshot, [
      issue(
        'mechanism-candidate',
        'error',
        `mechanisms.definitions.${definition.id}`,
        `${definition.name} 仍是候选规则，请先用候选接口加入并显式复核`,
      ),
    ]);
  }
  const character = snapshot.characters.find(item => item.id === request.characterId);
  if (!character) {
    return fail(snapshot, [
      issue('unknown-reference', 'error', 'mechanisms.instances', `角色 ${request.characterId} 不在快照中`),
    ]);
  }
  const applicability = applicabilityIssue(character, definition, 'mechanisms.instances');
  if (applicability) return fail(snapshot, [applicability]);
  if (definition.requiresChain !== undefined && (character.chains ?? 0) < definition.requiresChain) {
    return fail(snapshot, [
      issue(
        'mechanism-chain',
        'error',
        'mechanisms.instances',
        `${definition.name} 需要共鸣链 ${definition.requiresChain}，当前只有 ${character.chains ?? 0} 链`,
      ),
    ]);
  }
  const next = structuredClone(snapshot);
  const nextPlan = mechanismPlanOf(next);
  const issues: CombatIssue[] = [];
  if (!upsertDefinition(nextPlan, definition, issues)) return fail(snapshot, issues);
  const id = request.instanceId ?? `${definition.id}:${request.characterId}`;
  if (nextPlan.instances.some(item => item.id === id)) {
    return fail(snapshot, [issue('mechanism-duplicate', 'error', 'mechanisms.instances', `机制实例 id ${id} 已存在`)]);
  }
  const parameters: Record<string, number> = {};
  for (const spec of definition.parameters) {
    const sharedValues =
      spec.sharedKey === undefined
        ? []
        : nextPlan.instances.flatMap(existing => {
            const existingDefinition = definitionFor(existing, nextPlan);
            const existingSpec = existingDefinition?.parameters.find(item => item.sharedKey === spec.sharedKey);
            return existingSpec === undefined ? [] : [existing.parameters[existingSpec.id] ?? existingSpec.default];
          });
    const firstSharedValue = sharedValues[0];
    if (sharedValues.some(value => value !== firstSharedValue)) {
      return fail(snapshot, [
        issue(
          'mechanism-conflict',
          'error',
          `mechanisms.instances.${id}.parameters.${spec.id}`,
          `共享状态 ${spec.sharedKey} 已有互相矛盾的值；先修复现有规则层数`,
        ),
      ]);
    }
    const requested = request.parameters?.[spec.id];
    if (firstSharedValue !== undefined && requested !== undefined && requested !== firstSharedValue) {
      return fail(snapshot, [
        issue(
          'mechanism-conflict',
          'error',
          `mechanisms.instances.${id}.parameters.${spec.id}`,
          `${spec.name} 与已有共享状态 ${spec.sharedKey} 不一致（当前 ${firstSharedValue}）；请编辑共享层数`,
        ),
      ]);
    }
    const value = requested ?? firstSharedValue ?? spec.default;
    if (
      !Number.isFinite(value) ||
      value < spec.min ||
      value > spec.max ||
      (spec.integer === true && !Number.isInteger(value))
    ) {
      return fail(snapshot, [
        issue(
          'mechanism-range',
          'error',
          `mechanisms.instances.${id}.parameters.${spec.id}`,
          `${spec.name} 的初值 ${String(value)} 不在允许范围 ${spec.min}–${spec.max}；未添加`,
        ),
      ]);
    }
    parameters[spec.id] = value;
  }
  const instance: MechanismInstance = {
    id,
    definitionId: definition.id,
    definitionVersion: definition.version,
    characterId: request.characterId,
    parameters,
    verification: 'verified',
    enabled: true,
    ...(definition.timing === undefined ? {} : { coverageMode: 'ideal-flow' as const }),
    source: structuredClone(definition.source),
    assumptions: [...definition.assumptions],
    condition: { status: 'unknown', basis: 'agent', recordedAt: new Date().toISOString() },
  };
  nextPlan.instances.push(instance);
  next.mechanisms = nextPlan;
  return { ok: true, snapshot: next, issues };
}

export interface SelectMechanismEntriesRequest {
  instanceId: string;
  entryIds: string[];
}

/** Select concrete hits for one mechanism instance, intersected with its definition scope. */
export function selectMechanismEntries(
  snapshot: CombatSnapshot,
  request: SelectMechanismEntriesRequest,
): MechanismEditResult {
  const plan = mechanismPlanOf(snapshot);
  const instance = plan.instances.find(item => item.id === request.instanceId);
  if (!instance) {
    return fail(snapshot, [
      issue('mechanism-unknown', 'error', 'mechanisms.instances', `机制实例 ${request.instanceId} 不在方案中`),
    ]);
  }
  const definition = definitionFor(instance, plan);
  if (!definition) {
    return fail(snapshot, [
      issue('mechanism-unknown', 'error', `mechanisms.instances.${request.instanceId}.definitionId`, '实例定义缺失'),
    ]);
  }
  if (request.entryIds.length > 0 && definition.operations.some(operation => operation.kind !== 'damageEffect')) {
    return fail(snapshot, [
      issue(
        'mechanism-unsupported',
        'error',
        `mechanisms.instances.${request.instanceId}.selectedEntryIds`,
        '条目级 statModifier/属性转换尚未实现，已拒绝选择以避免全局泄漏',
      ),
    ]);
  }
  const targets = new Set(mechanismTargets(snapshot, definition, instance.characterId, instance));
  const allowed = new Set(
    snapshot.entries
      .filter(entry => targets.has(entry.ownerId) && mechanismScopeMatchesEntry(definition.scope, entry))
      .map(entry => entry.id),
  );
  const duplicates = request.entryIds.filter((id, index) => request.entryIds.indexOf(id) !== index);
  const outside = request.entryIds.filter(id => !allowed.has(id));
  if (duplicates.length > 0 || outside.length > 0) {
    return fail(snapshot, [
      issue(
        'mechanism-entry-selection',
        'error',
        `mechanisms.instances.${request.instanceId}.selectedEntryIds`,
        `${duplicates.length > 0 ? `重复条目：${duplicates.join(', ')}。` : ''}${
          outside.length > 0 ? `范围外或不存在的条目：${outside.join(', ')}。` : ''
        }只接受定义范围内的唯一条目。`,
      ),
    ]);
  }
  if (definition.entrySelection === 'single-when-ambiguous' && allowed.size > 1 && request.entryIds.length !== 1) {
    return fail(snapshot, [
      issue(
        'mechanism-entry-selection',
        'assumption',
        `mechanisms.instances.${request.instanceId}.selectedEntryIds`,
        `${definition.name} 有 ${allowed.size} 个匹配条目；必须选择其中一个，不能猜测时间顺序`,
      ),
    ]);
  }
  const next = structuredClone(snapshot);
  const nextPlan = mechanismPlanOf(next);
  const nextInstance = nextPlan.instances.find(item => item.id === request.instanceId);
  if (!nextInstance) return fail(snapshot, [issue('mechanism-unknown', 'error', 'mechanisms.instances', '实例不存在')]);
  if (request.entryIds.length === 0) delete nextInstance.selectedEntryIds;
  else nextInstance.selectedEntryIds = [...request.entryIds];
  // Selecting segments is an Agent/player edit, not confirmation of the trigger/coverage condition.
  next.mechanisms = nextPlan;
  return { ok: true, snapshot: next, issues: [] };
}

export interface SetMechanismTargetsRequest {
  instanceId: string;
  targetCharacterIds: number[];
}

/** Choose the explicit beneficiary characters for a rule with `scope.selectedTargets`. */
export function setMechanismTargets(
  snapshot: CombatSnapshot,
  request: SetMechanismTargetsRequest,
): MechanismEditResult {
  const plan = mechanismPlanOf(snapshot);
  const instance = plan.instances.find(item => item.id === request.instanceId);
  if (!instance) {
    return fail(snapshot, [
      issue('mechanism-unknown', 'error', 'mechanisms.instances', `机制实例 ${request.instanceId} 不在方案中`),
    ]);
  }
  const definition = definitionFor(instance, plan);
  if (!definition) {
    return fail(snapshot, [
      issue('mechanism-unknown', 'error', `mechanisms.instances.${request.instanceId}.definitionId`, '实例定义缺失'),
    ]);
  }
  if (!definition.scope.selectedTargets) {
    return fail(snapshot, [
      issue(
        'mechanism-target',
        'error',
        `mechanisms.instances.${request.instanceId}.targetCharacterIds`,
        `${definition.name} 不接受显式受益角色选择`,
      ),
    ]);
  }
  if (!Array.isArray(request.targetCharacterIds) || request.targetCharacterIds.length === 0) {
    return fail(snapshot, [
      issue(
        'mechanism-target',
        'error',
        `mechanisms.instances.${request.instanceId}.targetCharacterIds`,
        '需要至少指定一个受益角色',
      ),
    ]);
  }
  const known = new Set(snapshot.characters.map(character => character.id));
  const unique = new Set(request.targetCharacterIds);
  if (
    request.targetCharacterIds.some(id => !Number.isInteger(id) || !known.has(id)) ||
    unique.size !== request.targetCharacterIds.length ||
    invalidTransfer(definition.scope, instance.characterId, request.targetCharacterIds)
  ) {
    return fail(snapshot, [
      issue(
        'mechanism-target',
        'error',
        `mechanisms.instances.${request.instanceId}.targetCharacterIds`,
        definition.scope.nextCharacter ? '只能选择一名其他登场角色' : '受益角色必须是快照中不重复的角色 ID',
      ),
    ]);
  }
  const next = structuredClone(snapshot);
  const nextPlan = mechanismPlanOf(next);
  const nextInstance = nextPlan.instances.find(item => item.id === request.instanceId);
  if (!nextInstance) return fail(snapshot, [issue('mechanism-unknown', 'error', 'mechanisms.instances', '实例不存在')]);
  nextInstance.targetCharacterIds = [...request.targetCharacterIds].sort((left, right) => left - right);
  next.mechanisms = nextPlan;
  return { ok: true, snapshot: next, issues: [] };
}

export function removeMechanism(snapshot: CombatSnapshot, instanceId: string): MechanismEditResult {
  const next = structuredClone(snapshot);
  const plan = mechanismPlanOf(next);
  const index = plan.instances.findIndex(item => item.id === instanceId);
  if (index < 0) {
    return fail(snapshot, [
      issue('mechanism-unknown', 'error', 'mechanisms.instances', `机制实例 ${instanceId} 不在方案中`),
    ]);
  }
  plan.instances.splice(index, 1);
  next.mechanisms = plan;
  return { ok: true, snapshot: next, issues: [] };
}

export interface CandidateInput {
  declaration: {
    id: string;
    version: string;
    name: string;
    aliases?: string[];
    kind: MechanismDefinition['kind'];
    characterIds: number[];
    characterNames?: string[];
    requiresChain?: number;
    equipment?: MechanismEquipmentBinding;
    timing?: MechanismTiming;
    requiresConditions?: string[];
    scope: MechanismScope;
    entrySelection?: MechanismDefinition['entrySelection'];
    parameters?: MechanismParameterSpec[];
    operations: MechanismOperation[];
    family: string;
    assumptions?: string[];
    notes?: string;
  };
  nanoka: {
    version: string;
    lang: string;
    fetchedAt?: string;
    ref: string;
    quote: string;
    param?: unknown;
    damageIds?: string[];
  };
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function operationLabel(value: unknown, index: number): string {
  const id = asRecord(value)?.id;
  return nonEmptyString(id) ? id : `operations[${index}]`;
}

function numbersIn(value: unknown, out: Set<number> = new Set()): Set<number> {
  if (typeof value === 'number' && Number.isFinite(value)) out.add(Math.abs(value));
  else if (typeof value === 'string') {
    for (const match of value.matchAll(/-?\d+(?:\.\d+)?/g)) out.add(Math.abs(Number(match[0])));
  } else if (Array.isArray(value)) {
    for (const item of value) numbersIn(item, out);
  } else if (value !== null && typeof value === 'object') {
    for (const item of Object.values(value)) numbersIn(item, out);
  }
  return out;
}

function operationNumbers(operation: unknown): number[] {
  const op = asRecord(operation);
  if (!op) return [];
  if (op.kind === 'attributeConversion') {
    return [op.threshold, op.perPoint, op.cap].filter(finiteNumber);
  }
  const amount = asRecord(op.amount);
  if (!amount) return [];
  if (amount.formula === 'weaponRank' && Array.isArray(amount.values)) return amount.values.filter(finiteNumber);
  const values =
    amount.formula === 'constant'
      ? [amount.value]
      : amount.formula === 'perStack'
        ? [amount.perStack]
        : amount.formula === 'product'
          ? [amount.coefficient]
          : amount.formula === 'linearCap'
            ? [amount.offset, amount.perUnit, amount.cap]
            : amount.formula === 'constantPlusPerStack'
              ? [amount.base, amount.perStack]
              : [];
  return values.filter(finiteNumber);
}

function validateCandidateAmount(value: unknown, path: string, issues: CombatIssue[]): boolean {
  const amount = asRecord(value);
  if (!amount) {
    issues.push(issue('missing-field', 'error', path, 'operation amount 必须是对象，含 formula 与对应字段'));
    return false;
  }
  let ok = true;
  const missing = (field: string, detail: string) => {
    ok = false;
    issues.push(issue('missing-field', 'error', `${path}.${field}`, detail));
  };
  const invalid = (field: string, detail: string) => {
    ok = false;
    issues.push(issue('invalid-value', 'error', `${path}.${field}`, detail));
  };
  if (!nonEmptyString(amount.formula)) {
    missing('formula', 'amount 需要字符串 formula');
    return false;
  }
  if (amount.formula === 'constant') {
    if (!finiteNumber(amount.value)) missing('value', 'constant amount 需要有限数字 value');
  } else if (amount.formula === 'weaponRank') {
    if (!Array.isArray(amount.values) || amount.values.length !== 5 || !amount.values.every(finiteNumber))
      invalid('values', '需要五阶有限数值');
    if (amount.parameter !== undefined && !nonEmptyString(amount.parameter)) invalid('parameter', '层数参数名无效');
  } else if (amount.formula === 'perStack') {
    if (!finiteNumber(amount.perStack)) missing('perStack', 'perStack amount 需要有限数字 perStack');
    if (!nonEmptyString(amount.parameter)) missing('parameter', 'perStack amount 需要非空字符串 parameter');
  } else if (amount.formula === 'constantPlusPerStack') {
    if (!finiteNumber(amount.base)) missing('base', 'constantPlusPerStack amount 需要有限数字 base');
    if (!finiteNumber(amount.perStack)) missing('perStack', 'constantPlusPerStack amount 需要有限数字 perStack');
    if (!nonEmptyString(amount.parameter)) missing('parameter', 'constantPlusPerStack amount 需要非空字符串 parameter');
  } else if (amount.formula === 'product') {
    if (!finiteNumber(amount.coefficient)) missing('coefficient', 'product amount 需要有限数字 coefficient');
    if (!Array.isArray(amount.parameters) || amount.parameters.some(item => !nonEmptyString(item))) {
      missing('parameters', 'product amount 需要非空字符串数组 parameters');
    }
  } else if (amount.formula === 'linearCap') {
    for (const key of ['offset', 'perUnit', 'cap']) {
      if (!finiteNumber(amount[key])) missing(key, `linearCap amount 需要有限数字 ${key}`);
    }
    if (!nonEmptyString(amount.parameter)) missing('parameter', 'linearCap amount 需要非空字符串 parameter');
  } else {
    invalid(
      'formula',
      `未知的 amount formula "${amount.formula}"；可用 constant/weaponRank/perStack/constantPlusPerStack/product/linearCap`,
    );
  }
  return ok;
}

function inspectCandidateOperation(
  value: unknown,
  index: number,
  path: string,
  issues: CombatIssue[],
): { label: string; operation?: MechanismOperation; unsupportedReason?: string } {
  const label = operationLabel(value, index);
  const record = asRecord(value);
  if (!record) {
    issues.push(issue('invalid-value', 'error', path, '机制运算必须是对象'));
    return { label };
  }
  let ok = true;
  const missing = (field: string, detail: string) => {
    ok = false;
    issues.push(issue('missing-field', 'error', `${path}.${field}`, detail));
  };
  if (!nonEmptyString(record.id)) missing('id', '机制运算需要稳定 id');
  if (!nonEmptyString(record.kind)) {
    missing('kind', '机制运算需要字符串 kind（damageEffect/statModifier/attributeConversion）');
    return { label };
  }
  const kind = record.kind;
  if (kind === 'damageEffect' || kind === 'statModifier') {
    if (kind === 'damageEffect') {
      if (!nonEmptyString(record.effectKind)) {
        missing('effectKind', 'damageEffect 需要字符串 effectKind，例如 damageBonus、multiplierBoost');
      }
    } else if (!nonEmptyString(record.stat)) {
      missing('stat', 'statModifier 需要字符串 stat，例如 atkPct、critRate、elementDmg:气动');
    }
    if (!validateCandidateAmount(record.amount, `${path}.amount`, issues)) ok = false;
  } else if (kind === 'attributeConversion') {
    if (!nonEmptyString(record.fromStat)) missing('fromStat', 'attributeConversion 需要字符串 fromStat');
    if (!nonEmptyString(record.toStat)) missing('toStat', 'attributeConversion 需要字符串 toStat');
    for (const key of ['threshold', 'perPoint', 'cap']) {
      if (!finiteNumber(record[key])) missing(key, `attributeConversion 需要有限数字 ${key}`);
    }
  } else {
    const reason = `未定义的机制运算 "${kind}"；伤害类请使用 kind:"damageEffect"、effectKind 与 amount:{formula,...}`;
    issues.push(issue('mechanism-unsupported', 'error', path, `${label}: ${reason}`));
    return { label, unsupportedReason: reason };
  }
  if (!ok) return { label };
  return { label, operation: record as unknown as MechanismOperation };
}

function validateCandidateParameters(value: unknown, issues: CombatIssue[]): void {
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    issues.push(issue('invalid-value', 'error', 'declaration.parameters', 'declaration.parameters 必须是数组'));
    return;
  }
  for (const [index, raw] of value.entries()) {
    const path = `declaration.parameters[${index}]`;
    const spec = asRecord(raw);
    if (!spec) {
      issues.push(issue('invalid-value', 'error', path, '参数定义必须是对象'));
      continue;
    }
    for (const key of ['id', 'name', 'description'] as const) {
      if (!nonEmptyString(spec[key])) {
        issues.push(issue('missing-field', 'error', `${path}.${key}`, `参数定义需要非空字符串 ${key}`));
      }
    }
    if (!nonEmptyString(spec.unit)) {
      issues.push(issue('missing-field', 'error', `${path}.unit`, '参数定义需要字符串 unit（percent/points/count）'));
    }
    for (const key of ['min', 'max', 'default'] as const) {
      if (!finiteNumber(spec[key])) {
        issues.push(issue('missing-field', 'error', `${path}.${key}`, `参数定义需要有限数字 ${key}`));
      }
    }
    if (spec.source !== 'player' && spec.source !== 'derived') {
      issues.push(issue('missing-field', 'error', `${path}.source`, '参数定义 source 只能是 player 或 derived'));
    }
  }
}

/**
 * Build a plan-local candidate from a Nanoka quote plus a structured declaration. The candidate is
 * recorded with its evidence and stays inert until `reviewMechanismCandidate` accepts it.
 */
export function createMechanismCandidate(input: CandidateInput): {
  ok: boolean;
  definition: MechanismDefinition;
  issues: CombatIssue[];
} {
  const issues: CombatIssue[] = [];
  const declarationRecord = asRecord(input?.declaration);
  const nanokaRecord = asRecord(input?.nanoka);
  if (!declarationRecord) issues.push(issue('missing-field', 'error', 'declaration', '候选规则需要 declaration 对象'));
  if (!nanokaRecord) issues.push(issue('missing-field', 'error', 'nanoka', '候选规则需要 nanoka 对象'));
  const declaration = (declarationRecord ?? {}) as unknown as CandidateInput['declaration'];
  const nanoka = (nanokaRecord ?? {}) as unknown as CandidateInput['nanoka'];
  const prefix = typeof declaration?.id === 'string' && declaration.id !== '' ? declaration.id : 'candidate';
  if (typeof declaration?.id !== 'string' || declaration.id.trim() === '') {
    issues.push(issue('missing-field', 'error', 'declaration.id', '候选规则需要稳定的 id'));
  }
  if (typeof declaration?.version !== 'string' || declaration.version.trim() === '') {
    issues.push(issue('missing-field', 'error', 'declaration.version', '候选规则需要语义版本 version'));
  }
  if (typeof declaration?.name !== 'string' || declaration.name.trim() === '') {
    issues.push(issue('missing-field', 'error', 'declaration.name', '候选规则需要可读名称 name'));
  }
  if (
    (!Array.isArray(declaration?.characterIds) || declaration.characterIds.length === 0) &&
    declaration?.equipment === undefined
  ) {
    issues.push(issue('missing-field', 'error', 'declaration.characterIds', '候选规则需要至少一个角色 ID 或装备绑定'));
  }
  if (!declaration?.scope || typeof declaration.scope !== 'object' || Array.isArray(declaration.scope)) {
    issues.push(issue('missing-field', 'error', 'declaration.scope', '候选规则需要作用域 scope 对象'));
  } else if (invalidNextScope(declaration.scope)) {
    issues.push(issue('schema', 'error', 'declaration.scope.nextCharacter', 'nextCharacter 需要显式选择一名受益角色'));
  }
  let timing: MechanismTiming | undefined;
  if (declaration?.timing !== undefined) {
    const raw = asRecord(declaration.timing);
    if (!raw) {
      issues.push(issue('schema', 'error', 'declaration.timing', '机制持续时间必须是对象'));
    } else {
      const durationSeconds = raw.durationSeconds;
      const trigger = raw.trigger;
      if (typeof durationSeconds !== 'number' || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
        issues.push(issue('schema', 'error', 'declaration.timing.durationSeconds', '持续时间必须是正数秒数'));
      }
      if (trigger !== undefined && (typeof trigger !== 'string' || trigger.trim() === '')) {
        issues.push(issue('schema', 'error', 'declaration.timing.trigger', '触发 ID 必须是非空字符串'));
      }
      if (
        typeof durationSeconds === 'number' &&
        Number.isFinite(durationSeconds) &&
        durationSeconds > 0 &&
        (trigger === undefined || (typeof trigger === 'string' && trigger.trim() !== ''))
      ) {
        timing = {
          durationSeconds,
          ...(typeof trigger === 'string' ? { trigger: trigger.trim() } : {}),
        };
      }
    }
  }
  let equipment: MechanismEquipmentBinding | undefined;
  if (declaration?.equipment !== undefined) {
    const raw = asRecord(declaration.equipment);
    if (!raw) {
      issues.push(issue('schema', 'error', 'declaration.equipment', '装备绑定必须是对象'));
    } else {
      const kind = raw.kind;
      const id = raw.id;
      const pieces = raw.pieces;
      if (kind !== 'weapon' && kind !== 'sonata' && kind !== 'echo') {
        issues.push(
          issue('schema', 'error', 'declaration.equipment.kind', '装备绑定 kind 必须是 weapon、echo 或 sonata'),
        );
      }
      if (!finiteNumber(id) || !Number.isInteger(id) || id <= 0) {
        issues.push(issue('schema', 'error', 'declaration.equipment.id', '装备绑定需要正整数 id'));
      }
      if (kind === 'sonata' && (!finiteNumber(pieces) || !Number.isInteger(pieces) || pieces <= 0)) {
        issues.push(issue('schema', 'error', 'declaration.equipment.pieces', '合鸣套装绑定需要正整数 pieces'));
      }
      if (kind !== 'sonata' && pieces !== undefined) {
        issues.push(issue('schema', 'error', 'declaration.equipment.pieces', '仅合鸣套装可声明 pieces'));
      }
      if (
        (kind === 'weapon' || kind === 'echo' || kind === 'sonata') &&
        finiteNumber(id) &&
        Math.floor(id) === id &&
        id > 0 &&
        (kind !== 'sonata' ? pieces === undefined : finiteNumber(pieces) && Math.floor(pieces) === pieces && pieces > 0)
      ) {
        equipment = kind !== 'sonata' ? { kind, id } : { kind, id, pieces: pieces as number };
      }
    }
  }
  if (typeof nanoka?.version !== 'string' || nanoka.version.trim() === '') {
    issues.push(issue('missing-field', 'error', 'nanoka.version', '候选规则需要 Nanoka 版本'));
  }
  if (typeof nanoka?.lang !== 'string' || nanoka.lang.trim() === '') {
    issues.push(issue('missing-field', 'error', 'nanoka.lang', '候选规则需要 Nanoka 语言'));
  }
  if (typeof nanoka?.ref !== 'string' || nanoka.ref.trim() === '') {
    issues.push(issue('missing-field', 'error', 'nanoka.ref', '候选规则需要 Nanoka 来源引用 ref'));
  }
  const quote = typeof nanoka?.quote === 'string' ? nanoka.quote.trim() : '';
  if (quote === '') {
    issues.push(issue('mechanism-evidence', 'error', `${prefix}.quote`, '候选规则必须保存 Nanoka 原文引用'));
  }
  const rawOperations = Array.isArray(declaration?.operations) ? declaration.operations : [];
  if (!Array.isArray(declaration?.operations) || rawOperations.length === 0) {
    issues.push(issue('missing-field', 'error', 'declaration.operations', '候选规则至少需要一个受支持的运算'));
  }
  const operations: MechanismOperation[] = [];
  const operationNumbersList: { path: string; numbers: number[] }[] = [];
  const operationIssues: string[] = [];
  for (const [index, raw] of rawOperations.entries()) {
    const path = `declaration.operations[${index}]`;
    const checked = inspectCandidateOperation(raw, index, path, issues);
    if (checked.unsupportedReason !== undefined) {
      operationIssues.push(`${checked.label}: ${checked.unsupportedReason}`);
      continue;
    }
    if (!checked.operation) continue;
    if (
      checked.operation.kind !== 'attributeConversion' &&
      checked.operation.amount.formula === 'weaponRank' &&
      equipment?.kind !== 'weapon'
    )
      issues.push(issue('schema', 'error', `${path}.amount.formula`, 'weaponRank 需要绑定武器'));
    const supported = supportedOperation(checked.operation);
    if (!supported.ok) {
      const detail = `${checked.label}: ${supported.reason}`;
      operationIssues.push(detail);
      issues.push(issue('mechanism-unsupported', 'error', path, detail));
    }
    operations.push(checked.operation);
    operationNumbersList.push({ path, numbers: operationNumbers(checked.operation) });
  }
  validateCandidateParameters(declaration?.parameters, issues);
  const evidenceNumbers = numbersIn(quote);
  for (const value of numbersIn(nanoka?.param)) evidenceNumbers.add(value);
  for (const entry of operationNumbersList) {
    for (const value of entry.numbers) {
      if (!evidenceNumbers.has(Math.abs(value))) {
        issues.push(
          issue(
            'mechanism-evidence',
            'error',
            entry.path,
            `数值 ${value} 没有出现在原文或 param 中；候选规则必须有依据`,
          ),
        );
      }
    }
  }
  const damageIds = Array.isArray(nanoka?.damageIds) ? nanoka.damageIds : [];
  if (damageIds.some(id => typeof id !== 'string' || id.trim() === '')) {
    issues.push(issue('mechanism-evidence', 'error', `${prefix}.damageIds`, '伤害 ID 必须是非空字符串'));
  }
  if (new Set(damageIds).size !== damageIds.length) {
    issues.push(issue('mechanism-evidence', 'error', `${prefix}.damageIds`, '伤害 ID 不得重复'));
  }
  const damageEffect = operations.some(operation => operation.kind === 'damageEffect');
  if (damageEffect && damageIds.length === 0) {
    issues.push(issue('mechanism-evidence', 'error', `${prefix}.damageIds`, '伤害类候选规则必须给出对应伤害 ID'));
  }
  const scopeDamageIds = Array.isArray(declaration?.scope?.damageIds)
    ? declaration.scope.damageIds.filter(id => typeof id === 'string')
    : [];
  if (damageEffect && scopeDamageIds.some(id => !damageIds.includes(id))) {
    issues.push(
      issue(
        'mechanism-evidence',
        'error',
        `${prefix}.scope.damageIds`,
        'scope.damageIds 必须全部列入 nanoka.damageIds 证据引用',
      ),
    );
  }
  const rejected = issues.some(item => item.code === 'mechanism-unsupported');
  const definition: MechanismDefinition = {
    id: declaration.id,
    version: declaration.version,
    name: declaration.name,
    aliases: Array.isArray(declaration.aliases) ? declaration.aliases : [],
    kind: declaration.kind,
    characterIds: Array.isArray(declaration.characterIds) ? declaration.characterIds : [],
    characterNames: Array.isArray(declaration.characterNames) ? declaration.characterNames : [],
    ...(equipment === undefined ? {} : { equipment }),
    ...(timing === undefined ? {} : { timing }),
    scope: declaration.scope,
    ...(declaration.entrySelection === undefined ? {} : { entrySelection: declaration.entrySelection }),
    parameters: Array.isArray(declaration.parameters) ? declaration.parameters : [],
    operations,
    family: declaration.family,
    source: {
      kind: 'nanoka',
      version: nanoka.version,
      lang: nanoka.lang,
      ...(nanoka.fetchedAt === undefined ? {} : { fetchedAt: nanoka.fetchedAt }),
      ref: nanoka.ref,
    },
    evidence: {
      quote,
      refs: [nanoka.ref, ...damageIds.map(id => `skill.damage/${id}`)],
      version: nanoka.version,
      lang: nanoka.lang,
      ...(nanoka.fetchedAt === undefined ? {} : { fetchedAt: nanoka.fetchedAt }),
    },
    assumptions: declaration.assumptions ?? [],
    verification: rejected ? 'rejected' : 'candidate',
    ...(rejected
      ? {
          unsupported: {
            reason: `当前内核无法表达：${operationIssues.join('；') || '存在未定义运算'}`,
            clause: quote,
          },
        }
      : {}),
    ...(declaration.notes === undefined ? {} : { notes: declaration.notes }),
  };
  if (input.declaration.requiresChain !== undefined) definition.requiresChain = input.declaration.requiresChain;
  if (input.declaration.requiresConditions !== undefined) {
    definition.requiresConditions = input.declaration.requiresConditions;
  }
  return { ok: !rejected && issues.length === 0, definition, issues };
}

export interface AddCandidateRequest {
  definition: MechanismDefinition;
  characterId: number;
  parameters?: Record<string, number>;
  instanceId?: string;
}

/** Add a candidate (or a rejected record) to a plan. Candidates never affect settlement. */
export function addMechanismCandidate(snapshot: CombatSnapshot, request: AddCandidateRequest): MechanismEditResult {
  const next = structuredClone(snapshot);
  const plan = mechanismPlanOf(next);
  const issues: CombatIssue[] = [];
  const definition = structuredClone(request.definition);
  if (definition.verification === 'verified') {
    return fail(snapshot, [
      issue(
        'mechanism-candidate',
        'error',
        `mechanisms.definitions.${definition.id}`,
        '该定义已经是已验证规则；请使用已验证规则接口',
      ),
    ]);
  }
  const existingVerified = plan.definitions.find(item => item.id === definition.id && item.verification === 'verified');
  if (existingVerified) {
    return fail(snapshot, [
      issue(
        'mechanism-overwrite',
        'error',
        `mechanisms.definitions.${definition.id}`,
        `已有已验证定义 ${existingVerified.id}@${existingVerified.version}；候选规则不能覆盖已验证规则`,
      ),
    ]);
  }
  if (!upsertDefinition(plan, definition, issues)) return fail(snapshot, issues);
  const id = request.instanceId ?? `${definition.id}:${request.characterId}`;
  if (plan.instances.some(item => item.id === id)) {
    return fail(snapshot, [issue('mechanism-duplicate', 'error', 'mechanisms.instances', `机制实例 id ${id} 已存在`)]);
  }
  const character = snapshot.characters.find(item => item.id === request.characterId);
  if (!character) {
    return fail(snapshot, [
      issue(
        'unknown-reference',
        'error',
        `mechanisms.instances.${id}.characterId`,
        `角色 ${request.characterId} 不在快照中`,
      ),
    ]);
  }
  const applicability = applicabilityIssue(character, definition, `mechanisms.instances.${id}.characterId`);
  if (applicability) return fail(snapshot, [applicability]);
  const parameters: Record<string, number> = {};
  for (const spec of definition.parameters) {
    const value = request.parameters?.[spec.id] ?? spec.default;
    if (
      !Number.isFinite(value) ||
      value < spec.min ||
      value > spec.max ||
      (spec.integer === true && !Number.isInteger(value))
    ) {
      return fail(snapshot, [
        issue(
          'mechanism-range',
          'error',
          `mechanisms.instances.${id}.parameters.${spec.id}`,
          `${spec.name} 的初值 ${String(value)} 不在允许范围 ${spec.min}–${spec.max}；未添加`,
        ),
      ]);
    }
    parameters[spec.id] = value;
  }
  const instance: MechanismInstance = {
    id,
    definitionId: definition.id,
    definitionVersion: definition.version,
    characterId: request.characterId,
    parameters,
    verification: definition.verification,
    enabled: true,
    source: structuredClone(definition.source),
    assumptions: [...definition.assumptions],
    condition: { status: 'unknown', basis: 'agent', recordedAt: new Date().toISOString() },
  };
  if (definition.evidence !== undefined) instance.evidence = structuredClone(definition.evidence);
  plan.instances.push(instance);
  next.mechanisms = plan;
  return { ok: true, snapshot: next, issues };
}

export interface ReviewRequest {
  reviewer: string;
  accept: boolean;
  notes?: string;
  reviewedAt?: string;
}

/** Explicit review. Accepting promotes both the plan definition and its instance to verified. */
export function reviewMechanismCandidate(
  snapshot: CombatSnapshot,
  instanceId: string,
  request: ReviewRequest,
): MechanismEditResult {
  const next = structuredClone(snapshot);
  const plan = mechanismPlanOf(next);
  const instance = plan.instances.find(item => item.id === instanceId);
  if (!instance) {
    return fail(snapshot, [
      issue('mechanism-unknown', 'error', 'mechanisms.instances', `机制实例 ${instanceId} 不在方案中`),
    ]);
  }
  const definition = definitionFor(instance, plan);
  if (!definition) {
    return fail(snapshot, [
      issue('mechanism-unknown', 'error', 'mechanisms.instances', `实例 ${instanceId} 的定义缺失`),
    ]);
  }
  if (definition.verification !== 'candidate') {
    return fail(snapshot, [
      issue(
        'mechanism-candidate',
        'error',
        `mechanisms.definitions.${definition.id}`,
        `${definition.name} 不是候选规则，无需复核`,
      ),
    ]);
  }
  if (!request.accept) {
    const review = {
      reviewer: request.reviewer,
      reviewedAt: request.reviewedAt ?? new Date().toISOString(),
      ...(request.notes === undefined ? {} : { notes: request.notes }),
    };
    const rejected = plan.definitions.find(item => item.id === definition.id && item.version === definition.version);
    if (rejected) {
      rejected.verification = 'rejected';
      rejected.review = review;
    }
    instance.verification = 'rejected';
    instance.review = review;
    next.mechanisms = plan;
    return { ok: true, snapshot: next, issues: [] };
  }
  const issues: CombatIssue[] = [];
  if (definition.evidence.quote.trim() === '') {
    issues.push(
      issue('mechanism-evidence', 'error', `mechanisms.definitions.${definition.id}`, '候选规则缺少原文引用'),
    );
  }
  for (const [operationIndex, operation] of definition.operations.entries()) {
    const supported = supportedOperation(operation);
    if (!supported.ok) {
      issues.push(
        issue(
          'mechanism-unsupported',
          'error',
          `mechanisms.definitions.${definition.id}.operations[${operationIndex}]`,
          `${operationLabel(operation, operationIndex)}：${supported.reason}`,
        ),
      );
    }
  }
  for (const spec of definition.parameters) {
    if (spec.min > spec.max) {
      issues.push(
        issue(
          'mechanism-range',
          'error',
          `mechanisms.definitions.${definition.id}.parameters.${spec.id}`,
          '参数下限大于上限',
        ),
      );
    }
  }
  if (issues.length > 0) return fail(snapshot, issues);
  const review = {
    reviewer: request.reviewer,
    reviewedAt: request.reviewedAt ?? new Date().toISOString(),
    ...(request.notes === undefined ? {} : { notes: request.notes }),
  };
  const stored = plan.definitions.find(item => item.id === definition.id && item.version === definition.version);
  if (!stored) {
    return fail(snapshot, [
      issue('mechanism-unknown', 'error', `mechanisms.definitions.${definition.id}`, '定义副本缺失'),
    ]);
  }
  stored.verification = 'verified';
  stored.review = review;
  instance.verification = 'verified';
  instance.review = review;
  // Reviewing the rule definition does not confirm the plan's trigger/coverage condition.
  next.mechanisms = plan;
  return { ok: true, snapshot: next, issues };
}

/** Verified definitions only; candidates and rejected records never cross a plan boundary. */
export function exportVerifiedMechanisms(plan: MechanismPlan): MechanismDefinition[] {
  return plan.definitions.filter(item => item.verification === 'verified').map(item => structuredClone(item));
}

export interface ImportMechanismsRequest {
  definitions: MechanismDefinition[];
  /** Cross-plan reuse needs the explicit review record, not only the verified flag. */
  requireReview?: boolean;
}

export function importVerifiedMechanisms(
  snapshot: CombatSnapshot,
  request: ImportMechanismsRequest,
): MechanismEditResult {
  const next = structuredClone(snapshot);
  const plan = mechanismPlanOf(next);
  const issues: CombatIssue[] = [];
  const requireReview = request.requireReview !== false;
  for (const definition of request.definitions) {
    if (definition.verification !== 'verified') {
      issues.push(
        issue(
          'mechanism-candidate',
          'error',
          `mechanisms.definitions.${definition.id}`,
          `${definition.name} 不是已验证规则，不能跨方案复用`,
        ),
      );
      continue;
    }
    if (requireReview && definition.review === undefined) {
      issues.push(
        issue(
          'mechanism-evidence',
          'error',
          `mechanisms.definitions.${definition.id}`,
          `${definition.name} 缺少显式复核记录，不能跨方案复用`,
        ),
      );
      continue;
    }
    const existing = plan.definitions.find(item => item.id === definition.id && item.version === definition.version);
    if (existing) {
      if (JSON.stringify(existing) !== JSON.stringify(definition)) {
        issues.push(
          issue(
            'mechanism-overwrite',
            'error',
            `mechanisms.definitions.${definition.id}`,
            `同 id 同版本的已有定义内容不同，不能覆盖`,
          ),
        );
      }
      continue;
    }
    const verifiedSameId = plan.definitions.find(item => item.id === definition.id && item.verification === 'verified');
    if (verifiedSameId) continue;
    plan.definitions.push(structuredClone(definition));
  }
  if (issues.some(item => item.severity === 'error')) return fail(snapshot, issues);
  next.mechanisms = plan;
  return { ok: true, snapshot: next, issues };
}

/* ---------------------------------------------------------------------------------------------
 * Semantic validation used by snapshot.ts
 * ------------------------------------------------------------------------------------------- */

export function validateMechanismPlan(
  plan: MechanismPlan,
  context: { characterIds: Set<number>; entryIds: Set<string>; conditions: string[] },
): CombatIssue[] {
  const issues: CombatIssue[] = [];
  if (!plan || typeof plan !== 'object') {
    return [issue('schema', 'error', 'mechanisms', '机制方案必须是对象')];
  }
  if (plan.schema !== MECHANISM_SCHEMA || plan.version !== MECHANISM_SCHEMA_VERSION) {
    issues.push(
      issue(
        'mechanism-version',
        'error',
        'mechanisms',
        `机制方案版本 ${String(plan.schema)}@${String(plan.version)} 不受支持`,
      ),
    );
  }
  if (!Array.isArray(plan.definitions) || !Array.isArray(plan.instances)) {
    issues.push(issue('schema', 'error', 'mechanisms', '机制方案需要 definitions 与 instances 数组'));
    return issues;
  }
  const keys = new Set<string>();
  for (const [index, definition] of plan.definitions.entries()) {
    const path = `mechanisms.definitions[${index}]`;
    if (typeof definition.id !== 'string' || typeof definition.version !== 'string') {
      issues.push(issue('missing-field', 'error', `${path}.id`, '机制定义需要 id 与 version'));
      continue;
    }
    const key = mechanismDefinitionKey(definition);
    if (keys.has(key)) issues.push(issue('duplicate-id', 'error', path, `机制定义 ${key} 重复`));
    keys.add(key);
    if (!Array.isArray(definition.parameters) || !Array.isArray(definition.operations)) {
      issues.push(issue('schema', 'error', path, '机制定义需要 parameters 与 operations 数组'));
      continue;
    }
    for (const [paramIndex, spec] of definition.parameters.entries()) {
      if (typeof spec.id !== 'string' || typeof spec.name !== 'string') {
        issues.push(issue('missing-field', 'error', `${path}.parameters[${paramIndex}]`, '参数需要 id 与 name'));
        continue;
      }
      if (!Number.isFinite(spec.min) || !Number.isFinite(spec.max) || spec.min > spec.max) {
        issues.push(issue('mechanism-range', 'error', `${path}.parameters.${spec.id}`, '参数范围无效'));
      }
      if (typeof spec.default !== 'number' || spec.default < spec.min || spec.default > spec.max) {
        issues.push(issue('mechanism-range', 'error', `${path}.parameters.${spec.id}`, '参数默认值不在范围内'));
      }
    }
    if (definition.verification === 'verified') {
      if (definition.evidence.quote.trim() === '') {
        issues.push(issue('mechanism-evidence', 'error', `${path}.evidence.quote`, '已验证规则必须有原文引用'));
      }
      for (const [operationIndex, operation] of definition.operations.entries()) {
        const supported = supportedOperation(operation);
        if (!supported.ok) {
          issues.push(
            issue(
              'mechanism-unsupported',
              'error',
              `${path}.operations[${operationIndex}]`,
              `${operationLabel(operation, operationIndex)}：${supported.reason}`,
            ),
          );
        }
      }
    }
  }
  const instanceIds = new Set<string>();
  for (const [index, instance] of plan.instances.entries()) {
    const path = `mechanisms.instances[${index}]`;
    if (typeof instance.id !== 'string' || instance.id === '') {
      issues.push(issue('missing-field', 'error', `${path}.id`, '机制实例需要稳定 id'));
      continue;
    }
    if (instanceIds.has(instance.id)) issues.push(issue('duplicate-id', 'error', `${path}.id`, '机制实例 id 重复'));
    instanceIds.add(instance.id);
    const definition = plan.definitions.find(
      item => item.id === instance.definitionId && item.version === instance.definitionVersion,
    );
    if (!definition) {
      issues.push(
        issue(
          'mechanism-unknown',
          'error',
          `${path}.definitionId`,
          `快照内没有定义 ${instance.definitionId}@${instance.definitionVersion}`,
        ),
      );
      continue;
    }
    if (!context.characterIds.has(instance.characterId)) {
      issues.push(
        issue('unknown-reference', 'error', `${path}.characterId`, `角色 ${instance.characterId} 不在快照中`),
      );
    }
    if (
      definition.requiresChain !== undefined &&
      (context.characterIds.has(instance.characterId) ?? false) &&
      definition.parameters.length === 0 &&
      definition.requiresChain > 6
    ) {
      issues.push(issue('mechanism-chain', 'error', `${path}`, '共鸣链要求只能在 0..6 之间'));
    }
    for (const spec of definition.parameters) {
      const value = instance.parameters?.[spec.id] ?? spec.default;
      if (
        !Number.isFinite(value) ||
        value < spec.min ||
        value > spec.max ||
        (spec.integer === true && !Number.isInteger(value))
      ) {
        issues.push(
          issue(
            'mechanism-range',
            'error',
            PARAMETER_PATH(index, spec.id),
            `${spec.name} 的当前值 ${String(value)} 不在允许范围 ${spec.min}–${spec.max} 内`,
          ),
        );
      }
    }
    const declared = instance.verification;
    if (declared !== definition.verification) {
      issues.push(
        issue(
          'mechanism-candidate',
          'error',
          `${path}.verification`,
          `实例状态 ${declared} 与定义状态 ${definition.verification} 不一致`,
        ),
      );
    }
    if (instance.condition !== undefined) {
      const condition = instance.condition as Partial<MechanismCondition>;
      if (condition.status !== 'confirmed' && condition.status !== 'assumed' && condition.status !== 'unknown') {
        issues.push(
          issue(
            'mechanism-condition',
            'error',
            `${path}.condition.status`,
            `未知的条件状态 ${String(condition.status)}`,
          ),
        );
      }
      if (condition.status === 'confirmed' && condition.basis !== undefined && condition.basis !== 'player') {
        issues.push(issue('mechanism-condition', 'error', `${path}.condition.basis`, '已确认条件必须由玩家确认'));
      }
      if (
        condition.status === 'assumed' &&
        condition.basis !== undefined &&
        condition.basis !== 'agent' &&
        condition.basis !== 'player'
      ) {
        issues.push(
          issue('mechanism-condition', 'error', `${path}.condition.basis`, '推定条件的来源只能是玩家或 Agent'),
        );
      }
      if (
        condition.status === 'confirmed' &&
        condition.basis === 'player' &&
        (condition.statement === undefined || condition.statement.trim() === '')
      ) {
        issues.push(
          issue('mechanism-condition', 'error', `${path}.condition.statement`, '已确认条件需要记录玩家声明内容'),
        );
      }
    }
  }
  return issues;
}

/** Structural checks for the deserialization boundary; values are validated separately. */
export function inspectMechanismPlan(input: unknown, path: string): CombatIssue[] {
  const issues: CombatIssue[] = [];
  const bad = (code: CombatIssueCode, detail: string, at = path): void => {
    issues.push(issue(code, 'error', at, detail));
  };
  const record = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === 'object' && !Array.isArray(value);
  const stringArray = (value: unknown, at: string): void => {
    if (!Array.isArray(value)) {
      bad('schema', '必须是字符串数组', at);
      return;
    }
    value.forEach((item, index) => {
      if (typeof item !== 'string') bad('schema', '成员必须是字符串', `${at}[${index}]`);
    });
  };
  if (!record(input)) {
    bad('schema', '机制方案必须是对象');
    return issues;
  }
  if (typeof input.schema !== 'string') bad('missing-field', '机制方案需要 schema 字符串', `${path}.schema`);
  if (typeof input.version !== 'number' || !Number.isInteger(input.version)) {
    bad('missing-field', '机制方案需要整数 version', `${path}.version`);
  }
  if (!Array.isArray(input.definitions)) bad('missing-field', '机制方案需要 definitions 数组', `${path}.definitions`);
  if (!Array.isArray(input.instances)) bad('missing-field', '机制方案需要 instances 数组', `${path}.instances`);

  if (Array.isArray(input.definitions)) {
    input.definitions.forEach((definition, index) => {
      const at = `${path}.definitions[${index}]`;
      if (!record(definition)) {
        bad('schema', '机制定义必须是对象', at);
        return;
      }
      for (const key of ['id', 'version', 'name', 'kind', 'family']) {
        if (typeof definition[key] !== 'string') bad('missing-field', `${key} 必须是字符串`, `${at}.${key}`);
      }
      for (const key of ['characterIds', 'characterNames', 'aliases', 'assumptions']) {
        if (!Array.isArray(definition[key])) bad('schema', `${key} 必须是数组`, `${at}.${key}`);
      }
      if (Array.isArray(definition.characterIds) && definition.characterIds.some(id => typeof id !== 'number')) {
        bad('schema', 'characterIds 必须是数字数组', `${at}.characterIds`);
      }
      for (const key of ['characterNames', 'aliases', 'assumptions']) {
        if (Array.isArray(definition[key]) && definition[key].some(item => typeof item !== 'string')) {
          bad('schema', `${key} 成员必须是字符串`, `${at}.${key}`);
        }
      }
      if (definition.requiresConditions !== undefined)
        stringArray(definition.requiresConditions, `${at}.requiresConditions`);
      if (definition.requiresChain !== undefined && typeof definition.requiresChain !== 'number') {
        bad('schema', 'requiresChain 必须是数字', `${at}.requiresChain`);
      }
      if (definition.timing !== undefined) {
        const timing = definition.timing;
        if (!record(timing)) {
          bad('schema', '机制持续时间必须是对象', `${at}.timing`);
        } else {
          if (
            typeof timing.durationSeconds !== 'number' ||
            !Number.isFinite(timing.durationSeconds) ||
            timing.durationSeconds <= 0
          ) {
            bad('schema', '持续时间必须是正数秒数', `${at}.timing.durationSeconds`);
          }
          if (timing.trigger !== undefined && (typeof timing.trigger !== 'string' || timing.trigger.trim() === '')) {
            bad('schema', '触发 ID 必须是非空字符串', `${at}.timing.trigger`);
          }
        }
      }
      if (definition.eventBehavior !== undefined) {
        const behavior = definition.eventBehavior;
        if (!record(behavior)) {
          bad('schema', 'eventBehavior 必须是对象', `${at}.eventBehavior`);
        } else {
          if (
            behavior.ownerModeForTrigger !== undefined &&
            (typeof behavior.ownerModeForTrigger !== 'string' || behavior.ownerModeForTrigger.trim() === '')
          ) {
            bad('schema', 'ownerModeForTrigger 必须是非空字符串', `${at}.eventBehavior.ownerModeForTrigger`);
          }
          if (behavior.initialParameters !== undefined) {
            if (!record(behavior.initialParameters)) {
              bad('schema', 'initialParameters 必须是对象', `${at}.eventBehavior.initialParameters`);
            } else {
              for (const [parameter, value] of Object.entries(behavior.initialParameters)) {
                if (typeof value !== 'number' || !Number.isFinite(value)) {
                  bad(
                    'schema',
                    'initialParameters 必须是有限数字',
                    `${at}.eventBehavior.initialParameters.${parameter}`,
                  );
                }
              }
            }
          }
          if (
            behavior.expiresOnOwnerModeChange !== undefined &&
            typeof behavior.expiresOnOwnerModeChange !== 'boolean'
          ) {
            bad('schema', 'expiresOnOwnerModeChange 必须是布尔值', `${at}.eventBehavior.expiresOnOwnerModeChange`);
          }
          for (const key of ['expiresOnTargetSwitch', 'persistsAcrossRounds', 'requiresExplicitMode']) {
            if (behavior[key] !== undefined && typeof behavior[key] !== 'boolean') {
              bad('schema', `${key} 必须是布尔值`, `${at}.eventBehavior.${key}`);
            }
          }
          if (behavior.retrigger !== undefined && behavior.retrigger !== 'reset' && behavior.retrigger !== 'stack') {
            bad('schema', 'retrigger 必须是 reset 或 stack', `${at}.eventBehavior.retrigger`);
          }
          if (
            behavior.maxCoveredSteps !== undefined &&
            (typeof behavior.maxCoveredSteps !== 'number' ||
              !Number.isInteger(behavior.maxCoveredSteps) ||
              behavior.maxCoveredSteps < 1)
          ) {
            bad('schema', 'maxCoveredSteps 必须是正整数', `${at}.eventBehavior.maxCoveredSteps`);
          }
          if (behavior.transitions !== undefined) {
            if (!Array.isArray(behavior.transitions)) {
              bad('schema', 'transitions 必须是数组', `${at}.eventBehavior.transitions`);
            } else {
              behavior.transitions.forEach((transition, transitionIndex) => {
                const transitionPath = `${at}.eventBehavior.transitions[${transitionIndex}]`;
                if (!record(transition)) {
                  bad('schema', 'transition 必须是对象', transitionPath);
                  return;
                }
                if (!record(transition.when) || !['cast', 'hit', 'apply'].includes(String(transition.when.kind))) {
                  bad('schema', 'when.kind 必须是 cast、hit 或 apply', `${transitionPath}.when`);
                } else {
                  const field = transition.when.kind === 'apply' ? 'effect' : 'trigger';
                  if (transition.when[field] !== undefined && typeof transition.when[field] !== 'string') {
                    bad('schema', `${field} 必须是字符串`, `${transitionPath}.when.${field}`);
                  }
                }
                if (
                  transition.actor !== undefined &&
                  !['owner', 'target', 'team', 'any'].includes(String(transition.actor))
                ) {
                  bad('schema', 'actor 必须是 owner、target、team 或 any', `${transitionPath}.actor`);
                }
                if (!Array.isArray(transition.changes)) {
                  bad('schema', 'changes 必须是数组', `${transitionPath}.changes`);
                } else {
                  transition.changes.forEach((change, changeIndex) => {
                    const changePath = `${transitionPath}.changes[${changeIndex}]`;
                    if (!record(change)) {
                      bad('schema', 'parameter change 必须是对象', changePath);
                      return;
                    }
                    if (typeof change.parameter !== 'string' || change.parameter.trim() === '') {
                      bad('schema', 'parameter 必须是非空字符串', `${changePath}.parameter`);
                    }
                    if (!['set', 'add', 'consume'].includes(String(change.action))) {
                      bad('schema', 'action 必须是 set、add 或 consume', `${changePath}.action`);
                    }
                    if (typeof change.value !== 'number' || !Number.isFinite(change.value)) {
                      bad('schema', 'value 必须是有限数字', `${changePath}.value`);
                    }
                  });
                }
              });
            }
          }
        }
      }
      if (definition.equipment !== undefined) {
        const equipment = definition.equipment;
        if (!record(equipment)) {
          bad('schema', '装备绑定必须是对象', `${at}.equipment`);
        } else {
          if (equipment.kind !== 'weapon' && equipment.kind !== 'sonata' && equipment.kind !== 'echo') {
            bad('schema', '装备绑定 kind 必须是 weapon、echo 或 sonata', `${at}.equipment.kind`);
          }
          if (typeof equipment.id !== 'number' || !Number.isInteger(equipment.id) || equipment.id <= 0) {
            bad('schema', '装备绑定需要正整数 id', `${at}.equipment.id`);
          }
          if (equipment.kind === 'sonata') {
            if (typeof equipment.pieces !== 'number' || !Number.isInteger(equipment.pieces) || equipment.pieces <= 0) {
              bad('schema', '合鸣套装绑定需要正整数 pieces', `${at}.equipment.pieces`);
            }
          } else if (equipment.pieces !== undefined) {
            bad('schema', '仅合鸣套装可声明 pieces', `${at}.equipment.pieces`);
          }
        }
      }
      if (!record(definition.scope)) {
        bad('schema', '机制定义 scope 必须是对象', `${at}.scope`);
      } else {
        const scope = definition.scope;
        for (const key of [
          'skillTypes',
          'skillNames',
          'skillIds',
          'damageTypes',
          'elements',
          'entryIds',
          'damageIds',
        ]) {
          if (scope[key] !== undefined) stringArray(scope[key], `${at}.scope.${key}`);
        }
        if (
          scope.characterIds !== undefined &&
          (!Array.isArray(scope.characterIds) || scope.characterIds.some(id => typeof id !== 'number'))
        ) {
          bad('schema', 'characterIds 必须是数字数组', `${at}.scope.characterIds`);
        }
        if (scope.team !== undefined && typeof scope.team !== 'boolean')
          bad('schema', 'team 必须是布尔值', `${at}.scope.team`);
        if (scope.selectedTargets !== undefined && typeof scope.selectedTargets !== 'boolean')
          bad('schema', 'selectedTargets 必须是布尔值', `${at}.scope.selectedTargets`);
        if (invalidNextScope(scope))
          bad('schema', 'nextCharacter 需要显式选择一名受益角色', `${at}.scope.nextCharacter`);
      }
      if (
        definition.entrySelection !== undefined &&
        definition.entrySelection !== 'single-when-ambiguous' &&
        definition.entrySelection !== 'explicit'
      ) {
        bad('schema', '未知的 entrySelection 策略', `${at}.entrySelection`);
      }
      if (definition.source === undefined || !record(definition.source) || typeof definition.source.kind !== 'string') {
        bad('missing-field', '机制定义 source {kind} 必须存在', `${at}.source`);
      }
      if (
        !record(definition.evidence) ||
        typeof definition.evidence.quote !== 'string' ||
        !Array.isArray(definition.evidence.refs)
      ) {
        bad('missing-field', '机制定义 evidence {quote, refs} 必须存在', `${at}.evidence`);
      } else if (definition.evidence.refs.some(ref => typeof ref !== 'string')) {
        bad('schema', 'evidence.refs 成员必须是字符串', `${at}.evidence.refs`);
      }
      if (!Array.isArray(definition.parameters)) {
        bad('missing-field', '机制定义需要 parameters 数组', `${at}.parameters`);
      } else {
        definition.parameters.forEach((parameter, parameterIndex) => {
          const parameterPath = `${at}.parameters[${parameterIndex}]`;
          if (!record(parameter)) {
            bad('schema', '机制参数必须是对象', parameterPath);
            return;
          }
          if (typeof parameter.id !== 'string') bad('missing-field', '参数 id 必须是字符串', `${parameterPath}.id`);
          if (typeof parameter.name !== 'string')
            bad('missing-field', '参数 name 必须是字符串', `${parameterPath}.name`);
          for (const key of ['min', 'max', 'default']) {
            if (typeof parameter[key] !== 'number')
              bad('missing-field', `参数 ${key} 必须是数字`, `${parameterPath}.${key}`);
          }
          if (parameter.aliases !== undefined) stringArray(parameter.aliases, `${parameterPath}.aliases`);
          if (parameter.sharedKey !== undefined && typeof parameter.sharedKey !== 'string') {
            bad('schema', 'sharedKey 必须是字符串', `${parameterPath}.sharedKey`);
          }
        });
      }
      if (!Array.isArray(definition.operations)) {
        bad('missing-field', '机制定义需要 operations 数组', `${at}.operations`);
      } else {
        definition.operations.forEach((operation, operationIndex) => {
          const operationPath = `${at}.operations[${operationIndex}]`;
          if (!record(operation)) {
            bad('schema', '机制 operation 必须是对象', operationPath);
            return;
          }
          if (typeof operation.id !== 'string')
            bad('missing-field', 'operation id 必须是字符串', `${operationPath}.id`);
          if (typeof operation.kind !== 'string') {
            bad('missing-field', 'operation kind 必须是字符串', `${operationPath}.kind`);
            return;
          }
          if (operation.kind === 'damageEffect' || operation.kind === 'statModifier') {
            if (operation.kind === 'damageEffect' && typeof operation.effectKind !== 'string') {
              bad('missing-field', 'damageEffect 需要 effectKind', `${operationPath}.effectKind`);
            }
            if (operation.kind === 'statModifier' && typeof operation.stat !== 'string') {
              bad('missing-field', 'statModifier 需要 stat', `${operationPath}.stat`);
            }
            if (!record(operation.amount)) {
              bad('missing-field', 'operation amount 必须是对象', `${operationPath}.amount`);
            } else {
              const amount = operation.amount;
              if (typeof amount.formula !== 'string') {
                bad('missing-field', 'amount formula 必须是字符串', `${operationPath}.amount.formula`);
              } else if (amount.formula === 'weaponRank') {
                if (!record(definition.equipment) || definition.equipment.kind !== 'weapon')
                  bad('schema', 'weaponRank 需要绑定武器', `${operationPath}.amount.formula`);
                if (!Array.isArray(amount.values) || amount.values.length !== 5 || !amount.values.every(finiteNumber))
                  bad('schema', '需要五阶有限数值', `${operationPath}.amount.values`);
                if (amount.parameter !== undefined && !nonEmptyString(amount.parameter))
                  bad('schema', '层数参数名无效', `${operationPath}.amount.parameter`);
              } else if (amount.formula === 'constant') {
                if (typeof amount.value !== 'number')
                  bad('missing-field', 'constant amount 需要 value', `${operationPath}.amount.value`);
              } else if (amount.formula === 'perStack') {
                if (typeof amount.perStack !== 'number')
                  bad('missing-field', 'perStack amount 需要 perStack', `${operationPath}.amount.perStack`);
                if (typeof amount.parameter !== 'string')
                  bad('missing-field', 'perStack amount 需要 parameter', `${operationPath}.amount.parameter`);
              } else if (amount.formula === 'product') {
                if (typeof amount.coefficient !== 'number')
                  bad('missing-field', 'product amount 需要 coefficient', `${operationPath}.amount.coefficient`);
                if (!Array.isArray(amount.parameters) || amount.parameters.some(item => typeof item !== 'string'))
                  bad(
                    'missing-field',
                    'product amount 需要 parameters 字符串数组',
                    `${operationPath}.amount.parameters`,
                  );
              } else if (amount.formula === 'linearCap') {
                for (const key of ['offset', 'perUnit', 'cap']) {
                  if (typeof amount[key] !== 'number')
                    bad('missing-field', `linearCap amount 需要 ${key}`, `${operationPath}.amount.${key}`);
                }
                if (typeof amount.parameter !== 'string')
                  bad('missing-field', 'linearCap amount 需要 parameter', `${operationPath}.amount.parameter`);
              } else if (amount.formula === 'constantPlusPerStack') {
                if (typeof amount.base !== 'number')
                  bad('missing-field', 'constantPlusPerStack 需要 base', `${operationPath}.amount.base`);
                if (typeof amount.perStack !== 'number')
                  bad('missing-field', 'constantPlusPerStack 需要 perStack', `${operationPath}.amount.perStack`);
                if (typeof amount.parameter !== 'string')
                  bad('missing-field', 'constantPlusPerStack 需要 parameter', `${operationPath}.amount.parameter`);
              }
            }
          } else if (operation.kind === 'attributeConversion') {
            for (const key of ['fromStat', 'toStat']) {
              if (typeof operation[key] !== 'string')
                bad('missing-field', `attributeConversion 需要 ${key}`, `${operationPath}.${key}`);
            }
            for (const key of ['threshold', 'perPoint', 'cap']) {
              if (typeof operation[key] !== 'number')
                bad('missing-field', `attributeConversion 需要数字 ${key}`, `${operationPath}.${key}`);
            }
          }
        });
      }
    });
  }
  if (Array.isArray(input.instances)) {
    input.instances.forEach((instance, index) => {
      const at = `${path}.instances[${index}]`;
      if (!record(instance)) {
        bad('schema', '机制实例必须是对象', at);
        return;
      }
      for (const key of ['id', 'definitionId', 'definitionVersion', 'verification']) {
        if (typeof instance[key] !== 'string') bad('missing-field', `实例 ${key} 必须是字符串`, `${at}.${key}`);
      }
      if (typeof instance.characterId !== 'number') bad('missing-field', '实例需要 characterId', `${at}.characterId`);
      if (instance.targetCharacterIds !== undefined) {
        if (
          !Array.isArray(instance.targetCharacterIds) ||
          instance.targetCharacterIds.some(id => typeof id !== 'number')
        ) {
          bad('schema', 'targetCharacterIds 必须是数字数组', `${at}.targetCharacterIds`);
        }
      }
      if (instance.parameters === undefined || !record(instance.parameters)) {
        bad('missing-field', '机制实例 parameters 必须是对象', `${at}.parameters`);
      }
      if (instance.enabled === undefined || typeof instance.enabled !== 'boolean')
        bad('missing-field', 'enabled 必须是布尔值', `${at}.enabled`);
      if (instance.coverageMode !== undefined && instance.coverageMode !== 'ideal-flow') {
        bad('schema', 'coverageMode 仅支持 ideal-flow', `${at}.coverageMode`);
      }
      if (instance.source === undefined || !record(instance.source) || typeof instance.source.kind !== 'string') {
        bad('missing-field', '实例 source 必须是带 kind 的对象', `${at}.source`);
      }
      if (!Array.isArray(instance.assumptions) || instance.assumptions.some(item => typeof item !== 'string')) {
        bad('schema', '实例 assumptions 必须是字符串数组', `${at}.assumptions`);
      }
      if (instance.selectedEntryIds !== undefined) stringArray(instance.selectedEntryIds, `${at}.selectedEntryIds`);
      if (instance.condition !== undefined) {
        const conditionPath = `${at}.condition`;
        if (!record(instance.condition)) {
          bad('schema', '实例 condition 必须是对象', conditionPath);
        } else {
          const condition = instance.condition;
          if (typeof condition.status !== 'string') {
            bad('missing-field', 'condition.status 必须是字符串', `${conditionPath}.status`);
          } else if (
            condition.status !== 'confirmed' &&
            condition.status !== 'assumed' &&
            condition.status !== 'unknown'
          ) {
            bad('schema', `未知的条件状态 ${condition.status}`, `${conditionPath}.status`);
          }
          if (condition.statement !== undefined && typeof condition.statement !== 'string') {
            bad('schema', 'condition.statement 必须是字符串', `${conditionPath}.statement`);
          }
          if (condition.basis !== undefined && condition.basis !== 'player' && condition.basis !== 'agent') {
            bad('schema', 'condition.basis 只能是 player 或 agent', `${conditionPath}.basis`);
          }
          if (condition.recordedAt !== undefined && typeof condition.recordedAt !== 'string') {
            bad('schema', 'condition.recordedAt 必须是字符串', `${conditionPath}.recordedAt`);
          }
        }
      }
    });
  }
  return issues;
}

/** Stable mechanism reference for an effect or result, used by tests and reports. */
export function mechanismRefOf(instance: MechanismInstance): MechanismRef {
  return mechanismRef(instance);
}

/** Human-readable list of the operations a mechanism definition declares. */
export function describeMechanism(definition: MechanismDefinition): string {
  const parts = definition.operations.map(operation => {
    if (operation.kind === 'damageEffect') return `伤害效果 ${operation.effectKind}`;
    if (operation.kind === 'statModifier') return `属性 ${operation.stat}`;
    return `属性转换 ${operation.fromStat}→${operation.toStat}`;
  });
  return `${definition.name}（${definition.kind}）：${parts.join('；')}；${
    definition.parameters.length === 0
      ? '无参数'
      : definition.parameters
          .map(spec => `${spec.name} ${spec.min}–${spec.max}${mechanismUnitLabel(spec.unit)}`)
          .join('；')
  }`;
}

/** Unit label used in issue details; kept here so callers never format a raw unit code. */
export function parameterUnitLabel(spec: MechanismParameterSpec): string {
  return mechanismUnitLabel(spec.unit);
}

/** Current derived value for a mechanism parameter, used by views and tests. */
export function currentMechanismParameter(
  snapshot: CombatSnapshot,
  instanceId: string,
  parameterName: string,
): number | undefined {
  const plan = mechanismPlanOf(snapshot);
  const instance = plan.instances.find(item => item.id === instanceId);
  if (!instance) return undefined;
  const definition = definitionFor(instance, plan);
  if (!definition) return undefined;
  const spec = resolveParameterName(definition, parameterName);
  if (!spec) return undefined;
  const context = resolveMechanismPlan(snapshot);
  return derivedParameterValue(snapshot, context, instance, definition, spec);
}

/** Verified catalog entries only; used by the skill walkthrough and tests. */
export function verifiedCatalog(): MechanismDefinition[] {
  return MECHANISM_CATALOG.filter(item => item.verification === 'verified').map(item => structuredClone(item));
}

export function definitionKey(definition: MechanismDefinition): string {
  return mechanismDefinitionKey(definition);
}

export function sourceLabel(source: DataSourceRef): string {
  return `${source.kind}${source.version === undefined ? '' : ` ${source.version}`}${source.ref === undefined ? '' : ` ${source.ref}`}`;
}

export function computeMechanismAmount(
  amount: MechanismAmount,
  parameters: Record<string, number>,
  resonanceLevel?: number,
): number | undefined {
  const result = evaluateMechanismAmount(amount, parameters, resonanceLevel);
  return result.ok ? result.value : undefined;
}

export function planHasDefinition(plan: MechanismPlan, definition: MechanismDefinition): boolean {
  return plan.definitions.some(item => mechanismDefinitionKey(item) === mechanismDefinitionKey(definition));
}

export function instanceVerificationOf(instance: MechanismInstance): MechanismVerification {
  return instance.verification;
}

export function isSupportedEffectKind(kind: string): kind is SupportedEffectKind {
  return (SUPPORTED_EFFECT_KINDS as readonly string[]).includes(kind);
}
