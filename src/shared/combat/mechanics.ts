// Pure helpers for character-mechanism rules. Runtime-independent so both Host code and tests can
// evaluate the same serialized definition without a database or browser.

import type {
  CombatCharacter,
  DamageEntry,
  EffectKind,
  MechanismAmount,
  MechanismCondition,
  MechanismDefinition,
  MechanismEquipmentBinding,
  MechanismInstance,
  MechanismParameterSpec,
  MechanismRef,
  MechanismScope,
  RebuildInput,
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

/** Echo skills require the lead slot, even when the same echo is equipped elsewhere. */
export function mechanismEquipmentMatchesBuild(
  rebuild: (Pick<RebuildInput, 'weapon' | 'sonataTiers'> & { echoes: { id: number; slot?: number }[] }) | undefined,
  equipment: MechanismEquipmentBinding,
): boolean {
  if (!rebuild) return false;
  if (equipment.kind === 'weapon') return rebuild.weapon?.id === equipment.id;
  if (equipment.kind === 'echo') return rebuild.echoes.some(echo => echo?.slot === 0 && echo.id === equipment.id);
  const pieces = equipment.pieces ?? 2;
  return rebuild.sonataTiers.some(tier => tier.setId === equipment.id && tier.pieces >= pieces);
}

/** Whether a rule applies to a character by declared character ids and/or equipment binding. */
export function mechanismAppliesToCharacter(
  character: Pick<CombatCharacter, 'id' | 'rebuild'>,
  definition: Pick<MechanismDefinition, 'characterIds' | 'equipment'>,
): boolean {
  if (definition.characterIds.length > 0 && !definition.characterIds.includes(character.id)) return false;
  if (definition.equipment) return mechanismEquipmentMatchesBuild(character.rebuild, definition.equipment);
  return definition.characterIds.length > 0;
}

/** Placeholder values recorded in a definition's notes, e.g. `{3}=2%，{4}=7，{5}=5%`. */
export function mechanismEvidenceValues(definition: Pick<MechanismDefinition, 'notes'>): Record<string, string> {
  const values: Record<string, string> = {};
  for (const match of (definition.notes ?? '').matchAll(/\{(\d+)\}\s*=\s*([^，,;；。]+)/g)) {
    const index = match[1];
    const value = match[2]?.trim();
    if (index && value && values[index] === undefined) values[index] = value;
  }
  return values;
}

/**
 * Substitute verified placeholder values into the original quote for display. The stored evidence
 * remains untouched so old snapshots keep their exact source text and references.
 */
export function readableMechanismEvidence(definition: Pick<MechanismDefinition, 'evidence' | 'notes'>): string {
  const values = mechanismEvidenceValues(definition);
  return definition.evidence.quote.replace(/\{(\d+)\}/g, (match, index: string) => values[index] ?? match);
}

/** Stored condition, or the legacy confirmed replay for snapshots written before conditions existed. */
export function mechanismConditionOf(instance: Pick<MechanismInstance, 'condition'>): MechanismCondition {
  return instance.condition ?? { status: 'confirmed', legacy: true };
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
  resonanceLevel?: number,
): { ok: true; value: number } | { ok: false; reason: string } {
  if (amount.formula === 'weaponRank') {
    if (resonanceLevel === undefined || !Number.isInteger(resonanceLevel) || resonanceLevel < 1 || resonanceLevel > 5)
      return { ok: false, reason: '缺少有效的武器谐振阶数' };
    const stacks = amount.parameter === undefined ? 1 : parameters[amount.parameter];
    const value = amount.values[resonanceLevel - 1] * stacks;
    return Number.isFinite(value) ? { ok: true, value } : { ok: false, reason: '武器数值或层数无效' };
  }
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

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function amountShapeProblem(value: unknown): string | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return 'operation amount 必须是对象';
  }
  const amount = value as Record<string, unknown>;
  if (!nonEmptyString(amount.formula)) return 'amount 需要字符串 formula';
  if (amount.formula === 'weaponRank') {
    if (!Array.isArray(amount.values) || amount.values.length !== 5 || !amount.values.every(finiteNumber))
      return 'weaponRank 需要五阶有限数值';
    return amount.parameter === undefined || nonEmptyString(amount.parameter) ? undefined : '层数参数名无效';
  }
  if (amount.formula === 'constant') {
    return finiteNumber(amount.value) ? undefined : 'constant amount 需要有限数字 value';
  }
  if (amount.formula === 'perStack') {
    if (!finiteNumber(amount.perStack)) return 'perStack amount 需要有限数字 perStack';
    return nonEmptyString(amount.parameter) ? undefined : 'perStack amount 需要非空字符串 parameter';
  }
  if (amount.formula === 'constantPlusPerStack') {
    if (!finiteNumber(amount.base)) return 'constantPlusPerStack amount 需要有限数字 base';
    if (!finiteNumber(amount.perStack)) return 'constantPlusPerStack amount 需要有限数字 perStack';
    return nonEmptyString(amount.parameter) ? undefined : 'constantPlusPerStack amount 需要非空字符串 parameter';
  }
  if (amount.formula === 'product') {
    if (!finiteNumber(amount.coefficient)) return 'product amount 需要有限数字 coefficient';
    if (!Array.isArray(amount.parameters) || amount.parameters.some(item => !nonEmptyString(item))) {
      return 'product amount 需要非空字符串数组 parameters';
    }
    return undefined;
  }
  if (amount.formula === 'linearCap') {
    for (const key of ['offset', 'perUnit', 'cap']) {
      if (!finiteNumber(amount[key])) return `linearCap amount 需要有限数字 ${key}`;
    }
    return nonEmptyString(amount.parameter) ? undefined : 'linearCap amount 需要非空字符串 parameter';
  }
  return `未知的 amount formula "${amount.formula}"`;
}

/**
 * Operations this kernel can evaluate. A definition that names another kind or carries a malformed
 * shape is reported as unsupported instead of throwing during discovery, review or settlement.
 */
export function supportedOperation(operation: unknown): { ok: true } | { ok: false; reason: string } {
  if (operation === null || typeof operation !== 'object' || Array.isArray(operation)) {
    return { ok: false, reason: '机制运算必须是对象' };
  }
  const op = operation as Record<string, unknown>;
  if (!nonEmptyString(op.id)) return { ok: false, reason: '机制运算缺少稳定 id' };
  if (!nonEmptyString(op.kind)) return { ok: false, reason: '机制运算缺少字符串 kind' };
  if (op.kind === 'damageEffect') {
    if (!nonEmptyString(op.effectKind) || !supportsEffectKind(op.effectKind)) {
      return { ok: false, reason: `未定义的伤害运算 "${String(op.effectKind)}"` };
    }
    const problem = amountShapeProblem(op.amount);
    return problem === undefined ? { ok: true } : { ok: false, reason: problem };
  }
  if (op.kind === 'statModifier') {
    if (!nonEmptyString(op.stat) || !isMechanismStatTarget(op.stat)) {
      return { ok: false, reason: `未定义的属性运算目标 "${String(op.stat)}"` };
    }
    const problem = amountShapeProblem(op.amount);
    return problem === undefined ? { ok: true } : { ok: false, reason: problem };
  }
  if (op.kind === 'attributeConversion') {
    if (op.fromStat !== 'critRate' || op.toStat !== 'critDmg') {
      return { ok: false, reason: '目前只定义“暴击率溢出转暴击伤害”一种属性转换' };
    }
    if (
      !finiteNumber(op.threshold) ||
      !finiteNumber(op.perPoint) ||
      !finiteNumber(op.cap) ||
      op.perPoint < 0 ||
      op.cap < 0
    ) {
      return { ok: false, reason: '属性转换的阈值、每点数值或上限不是有效数值' };
    }
    return { ok: true };
  }
  return { ok: false, reason: `未定义的机制运算 "${String(op.kind)}"` };
}

/** Player-facing text for a unit, used by discovery responses and issue details. */
export function mechanismUnitLabel(unit: string): string {
  if (unit === 'percent') return '百分比（百分点）';
  if (unit === 'points') return '点数';
  if (unit === 'count') return '层/次数';
  return unit;
}
