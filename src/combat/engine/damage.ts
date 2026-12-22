/** One direct hit. All rates are ratios, including total critical damage (220% = 2.2). */
export interface DirectDamageInput {
  level: number;
  attribute: number;
  multiplier: number;
  flat?: number;
  bonus?: number;
  amplification?: number;
  defenseReduction?: number;
  defenseIgnore?: number;
  /** Final factors for other independent zones (1.1 for +10%), already filtered for this hit. */
  independentMultipliers?: readonly number[];
  critRate: number;
  critDamage: number;
  enemyLevel: number;
  /** Effective resistance of the hit's element, after signed adjustments. */
  resistance: number;
}

export function calculateDirectDamage(input: DirectDamageInput) {
  const { level, attribute, multiplier, bonus = 0, critDamage, enemyLevel, resistance } = input;
  const { amplification = 0, defenseReduction = 0, defenseIgnore = 0 } = input;
  if (!Number.isSafeInteger(level) || level < 1 || !Number.isSafeInteger(enemyLevel) || enemyLevel < 1)
    throw new RangeError('invalid_level');
  if (!Number.isFinite(attribute) || attribute < 0 || !Number.isFinite(multiplier) || multiplier <= 0)
    throw new RangeError('invalid_base');
  if (!Number.isFinite(input.critRate) || !Number.isFinite(critDamage) || critDamage < 1)
    throw new RangeError('invalid_crit');
  if (!Number.isFinite(resistance)) throw new RangeError('invalid_resistance');
  if (![defenseReduction, defenseIgnore].every(rate => Number.isFinite(rate) && rate >= 0 && rate <= 1))
    throw new RangeError('invalid_defense_modifier');
  if (![bonus, amplification].every(rate => Number.isFinite(rate) && rate >= -1))
    throw new RangeError('invalid_damage_modifier');
  let independentMultiplier = 1;
  for (const factor of input.independentMultipliers ?? []) {
    if (!Number.isFinite(factor) || factor < 0) throw new RangeError('invalid_independent_multiplier');
    independentMultiplier *= factor;
  }

  const amplificationMultiplier = 1 + amplification;
  if (input.flat !== undefined && (!Number.isFinite(input.flat) || input.flat < 0))
    throw new RangeError('invalid_flat');
  const base = attribute * multiplier + (input.flat ?? 0);
  const bonusMultiplier = 1 + bonus;
  const characterTerm = 800 + 8 * level;
  const defense = 800 + 8 * (enemyLevel - 1);
  const effectiveDefense = defense * (1 - defenseReduction) * (1 - defenseIgnore);
  const defenseMultiplier = characterTerm / (characterTerm + effectiveDefense);
  const resistanceMultiplier =
    resistance < 0 ? 1 - resistance / 2 : resistance < 0.8 ? 1 - resistance : 1 / (5 * (resistance + 0.2));
  const critRate = Math.min(1, Math.max(0, input.critRate));
  const nonCrit =
    base * bonusMultiplier * amplificationMultiplier * defenseMultiplier * resistanceMultiplier * independentMultiplier;
  const crit = nonCrit * critDamage;
  const expected = (1 - critRate) * nonCrit + critRate * crit;
  if (!Number.isFinite(expected)) throw new RangeError('damage_overflow');
  return {
    base,
    bonusMultiplier,
    amplificationMultiplier,
    independentMultiplier,
    effectiveDefense,
    defenseMultiplier,
    resistanceMultiplier,
    critRate,
    nonCrit,
    crit,
    expected,
  };
}
