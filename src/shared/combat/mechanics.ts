// Pure helpers for character-mechanism rules. Runtime-independent so both Host code and tests can
// evaluate the same serialized definition without a database or browser.

import type {
  DamageEntry,
  EffectKind,
  MechanismAmount,
  MechanismDefinition,
  MechanismInstance,
  MechanismOperation,
  MechanismParameterSpec,
  MechanismRef,
  MechanismScope,
} from './contracts.ts';
import { SUPPORTED_EFFECT_KINDS } from './contracts.ts';
import { damageTypeOf, ELEMENT_BY_ID } from './units.ts';

export const MECHANISM_OPERATION_KINDS = ['damageEffect', 'statModifier', 'attributeConversion'] as const;

/** Turn modifiers a mechanism is allowed to target. Anything else is not a defined operation. */
export const MECHANISM_STAT_TARGETS = new Set([
  'atkPct',
  'hpPct',
  'defPct',
  'critRate',
  'critDmg',
  'energyRegen',
  'healingBonus',
  'breakBonus',
  'offTuneRate',
  'allDmg',
  'basicDmg',
  'heavyDmg',
  'skillDmg',
  'liberationDmg',
  'introDmg',
  'outroDmg',
  'echoDmg',
]);

export function isMechanismDamageKind(kind: string): boolean {
  return (SUPPORTED_EFFECT_KINDS as readonly string[]).includes(kind);
}

export function isMechanismStatTarget(stat: string): boolean {
  return MECHANISM_STAT_TARGETS.has(stat) || stat.startsWith('elementDmg:');
}

export function mechanismDefinitionKey(definition: Pick<MechanismDefinition, 'id' | 'version'>): string {
  return `${definition.id}@${definition.version}`;
}

export function mechanismRef(instance: MechanismInstance): MechanismRef {
  return {
    instanceId: instance.id,
    definitionId: instance.definitionId,
    definitionVersion: instance.definitionVersion,
    verification: instance.verification,
  };
}

export function parameterSpec(definition: MechanismDefinition, id: string): MechanismParameterSpec | undefined {
  return definition.parameters.find(item => item.id === id);
}

export function resolveParameterName(
  definition: MechanismDefinition,
  name: string,
): MechanismParameterSpec | undefined {
  const text = String(name).trim();
  return definition.parameters.find(
    item => item.id === text || item.name === text || (item.aliases ?? []).includes(text),
  );
}

/** Evaluate one declared amount. A missing or non-finite stack value is rejected, not read as zero. */
export function evaluateMechanismAmount(
  amount: MechanismAmount,
  parameters: Record<string, number>,
): { ok: true; value: number } | { ok: false; reason: string } {
  if (amount.formula === 'constant') {
    return Number.isFinite(amount.value)
      ? { ok: true, value: amount.value }
      : { ok: false, reason: '常量不是有限数值' };
  }
  if (amount.formula === 'product') {
    let value = amount.coefficient;
    for (const parameter of amount.parameters) {
      const factor = parameters[parameter];
      if (factor === undefined || !Number.isFinite(factor)) {
        return { ok: false, reason: `乘积参数 "${parameter}" 缺失或不是数值` };
      }
      value *= factor;
    }
    return { ok: true, value };
  }
  const stack = parameters[amount.parameter];
  if (stack === undefined || !Number.isFinite(stack)) {
    return { ok: false, reason: `层数参数 "${amount.parameter}" 缺失或不是数值` };
  }
  if (amount.formula === 'linearCap') {
    return { ok: true, value: Math.min(amount.cap, Math.max(0, (stack - amount.offset) * amount.perUnit)) };
  }
  const value = amount.formula === 'perStack' ? amount.perStack * stack : amount.base + amount.perStack * stack;
  return Number.isFinite(value) ? { ok: true, value } : { ok: false, reason: '计算结果不是有限数值' };
}

/** True when an entry lies inside a mechanism's scope. An omitted or empty filter matches anything. */
export function mechanismScopeMatchesEntry(scope: MechanismScope, entry: DamageEntry): boolean {
  if (
    scope.characterIds !== undefined &&
    scope.characterIds.length > 0 &&
    !scope.characterIds.includes(entry.ownerId)
  ) {
    return false;
  }
  if (scope.skillTypes !== undefined && scope.skillTypes.length > 0 && !scope.skillTypes.includes(entry.skill.type))
    return false;
  if (
    scope.skillNames !== undefined &&
    scope.skillNames.length > 0 &&
    !scope.skillNames.includes(entry.skill.name ?? '')
  )
    return false;
  if (scope.skillIds !== undefined && scope.skillIds.length > 0 && !scope.skillIds.includes(entry.skill.id ?? ''))
    return false;
  if (scope.entryIds !== undefined && scope.entryIds.length > 0 && !scope.entryIds.includes(entry.id)) return false;
  if (scope.damageIds !== undefined && scope.damageIds.length > 0) {
    const damageId = entry.multiplier.kind === 'rate_lv' ? entry.multiplier.damageId : undefined;
    if (damageId === undefined || !scope.damageIds.includes(damageId)) return false;
  }
  const type = damageTypeOf(entry) ?? null;
  const element = ELEMENT_BY_ID[entry.element] ?? null;
  if (
    scope.damageTypes !== undefined &&
    scope.damageTypes.length > 0 &&
    (type === null || !scope.damageTypes.includes(type))
  ) {
    return false;
  }
  if (
    scope.elements !== undefined &&
    scope.elements.length > 0 &&
    (element === null || !scope.elements.includes(element))
  ) {
    return false;
  }
  return true;
}

export function supportsEffectKind(kind: EffectKind | string): boolean {
  return isMechanismDamageKind(String(kind));
}

/**
 * Operations this kernel can evaluate. A definition that names another kind stays in the plan as an
 * unsupported declaration and never yields damage.
 */
export function supportedOperation(operation: MechanismOperation): { ok: true } | { ok: false; reason: string } {
  if (operation.kind === 'damageEffect') {
    if (!supportsEffectKind(operation.effectKind)) {
      return { ok: false, reason: `未定义的伤害运算 "${String(operation.effectKind)}"` };
    }
    return { ok: true };
  }
  if (operation.kind === 'statModifier') {
    if (!isMechanismStatTarget(operation.stat)) {
      return { ok: false, reason: `未定义的属性运算目标 "${String(operation.stat)}"` };
    }
    return { ok: true };
  }
  if (operation.kind === 'attributeConversion') {
    if (operation.fromStat !== 'critRate' || operation.toStat !== 'critDmg') {
      return { ok: false, reason: '目前只定义“暴击率溢出转暴击伤害”一种属性转换' };
    }
    if (
      !Number.isFinite(operation.threshold) ||
      !Number.isFinite(operation.perPoint) ||
      !Number.isFinite(operation.cap) ||
      operation.perPoint < 0 ||
      operation.cap < 0
    ) {
      return { ok: false, reason: '属性转换的阈值、每点数值或上限不是有效数值' };
    }
    return { ok: true };
  }
  return { ok: false, reason: `未定义的机制运算 "${String((operation as { kind?: unknown }).kind)}"` };
}

/** Player-facing text for a unit, used by discovery responses and issue details. */
export function mechanismUnitLabel(unit: string): string {
  if (unit === 'percent') return '百分比（百分点）';
  if (unit === 'points') return '点数';
  if (unit === 'count') return '层/次数';
  return unit;
}
