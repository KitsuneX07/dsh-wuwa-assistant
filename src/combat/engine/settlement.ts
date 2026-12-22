import { calculateDirectDamage, type DirectDamageInput } from './damage.ts';
import {
  ELECTRO_FLARE,
  EROSION,
  FRAZZLE,
  isElementDefenseIgnore,
  isStatusDamage,
  periodicStatuses,
  modifierApplies,
  type BattleEvent,
  type Element,
  type StatusDamage,
} from './model.ts';

export interface DamageSetup
  extends Pick<
    DirectDamageInput,
    | 'level'
    | 'critRate'
    | 'critDamage'
    | 'amplification'
    | 'defenseReduction'
    | 'defenseIgnore'
    | 'independentMultipliers'
  > {
  attack: number;
  baseAttack?: number;
  defense?: number;
  baseDefense?: number;
  aeroBonus?: number;
  fusionBonus?: number;
  electroBonus?: number;
  glacioBonus?: number;
  havocBonus?: number;
  spectroBonus?: number;
  maxHp?: number;
  /** Static panel base HP before percent and flat bonuses, used to apply dynamic hpPercent modifiers. */
  baseHp?: number;
  typeBonus?: Partial<Record<Hit['damageType'] | 'outro', number>>;
  skillLevels: Partial<Record<number, number>>;
  enemy: {
    id: string;
    level: number;
    physicalResistance?: number;
    tuneResistance?: number;
    aeroResistance?: number;
    fusionResistance?: number;
    electroResistance?: number;
    glacioResistance?: number;
    havocResistance?: number;
    spectroResistance?: number;
  };
}

type Hit = Extract<BattleEvent, { type: 'hit' }>;
type DirectHit = Hit | Extract<BattleEvent, { type: 'outroHit' | 'echoHit' }>;
type SettledHit = {
  step: number;
  event: DirectHit;
  skillLevel?: number;
  input: DirectDamageInput;
  damage: ReturnType<typeof calculateDirectDamage>;
};

// Empirical breakpoints only. See dev-docs/combat/direct-damage.md for the estimate.
const statusLevel = new Map([
  [10, 16],
  [50, 229],
  [80, 2005],
  [90, 3674],
]);
// Empirical enemy-rank coefficients. Tune Break itself uses a level-based rate.
const tuneBase = { common: 716, elite: 2149, overlord: 10027, calamity: 10027 };

function withVulnerability(
  modifiers: readonly { stat: string; value: number }[],
  factors?: readonly number[],
  extra = 0,
) {
  const value = modifiers.reduce((sum, m) => (m.stat === 'vulnerability' ? sum + m.value : sum), extra);
  return value ? [...(factors ?? []), 1 + value] : factors;
}

// Lv90 attacker, Lv100 target with 20% resistance. Undo defense and resistance once.
const fusionBase = (10030 / 0.8) * ((1520 + 1592) / 1520);
const statusRules = {
  fusionBurstDamage: {
    resistance: 'fusionResistance',
    amplification: 'fusionBurstAmplification',
    missingLevel: 'missing_fusion_burst_level',
  },
  glacioChafeDamage: {
    resistance: 'glacioResistance',
    amplification: 'glacioChafeAmplification',
    missingLevel: 'missing_glacio_chafe_level',
  },
  erosionDamage: { ...periodicStatuses[EROSION], missingLevel: 'missing_erosion_level' },
  frazzleDamage: { ...periodicStatuses[FRAZZLE], missingLevel: 'missing_frazzle_level' },
  electroFlareDamage: { ...periodicStatuses[ELECTRO_FLARE], missingLevel: 'missing_electro_flare_level' },
} as const;

// Glacio Chafe multipliers in ten-thousandths. Above ten, each three extra stacks add one full cap's damage.
const chafeRates = [2450, 4442, 6434, 8426, 10417, 12409, 14401, 16393, 18385, 20377];
function statusBase(event: StatusDamage, level: number) {
  const { type, stacks, immediate } = event;
  if (type === 'glacioChafeDamage') {
    const scale = statusLevel.get(level);
    if (scale === undefined) return;
    const count = event.bite ? event.limit : stacks;
    const rate = count <= 10 ? chafeRates[count - 1] : 20377 + (count - 10) * 6792;
    return scale * (event.extraRate ?? rate / 10000);
  }
  if (type === 'fusionBurstDamage') {
    if (level !== 90) return;
    return fusionBase * (1 + (stacks - 10) / 3);
  }
  if (type === 'erosionDamage') {
    if (level !== 90) return;
    return 1104 * 1.5 * (stacks === 1 ? 1 : 2.5 * (stacks - 1));
  }
  const scale = statusLevel.get(level);
  if (scale !== undefined) {
    if (type === 'electroFlareDamage') {
      const rate = 0.4 + 0.325 * (Math.min(stacks, 10) - 1);
      return scale * 1.25078 * rate * (1 + Math.max(0, stacks - 10) / 3);
    }
    const count = immediate ? stacks : 1;
    const totalStacks = immediate ? (stacks * (stacks + 1)) / 2 : stacks;
    return (208 * count + 896 * totalStacks) * (scale / 3674);
  }
}

export function settleDamage(
  source: number,
  rates: Record<number, Record<number, readonly number[]>>,
  events: readonly (readonly BattleEvent[])[],
  setup: DamageSetup,
  characterElement: Element,
) {
  const hits: SettledHit[] = [];
  const additional = [];
  let subtotalExpected = 0;
  const unresolved = [];
  let timedStart: number | undefined;
  for (const [index, step] of events.entries()) {
    const firstHit = hits.length;
    for (const event of step) {
      // Timed team casts span several trace entries, with ally reactions between hits.
      if (event.type === 'cast') timedStart = event.hitTiming ? hits.length : undefined;
      if (event.type === 'additionalDamage') {
        // 五链引用本段每次命中的结算结果。重复 ID 也要保留，不再套用乘区。
        const base = hits.slice(event.offsetMs === undefined ? firstHit : (timedStart ?? firstHit));
        if (
          base.length !== event.damageIds.length ||
          base.some(
            ({ event: hit }, i) =>
              hit.type !== 'hit' || hit.target !== event.target || hit.damageId !== event.damageIds[i],
          )
        ) {
          unresolved.push({ step: index + 1, event, reason: 'incomplete_base_hits' });
          continue;
        }
        const expected = base.reduce((sum, hit) => sum + hit.damage.expected, 0) * event.ratio;
        additional.push({ step: index + 1, event, expected });
        subtotalExpected += expected;
        continue;
      }
      if (
        event.type !== 'hit' &&
        event.type !== 'outroHit' &&
        event.type !== 'echoHit' &&
        event.type !== 'toolDamage' &&
        event.type !== 'tuneBreakDamage' &&
        event.type !== 'tuneRuptureDamage' &&
        event.type !== 'tuneHackDamage' &&
        !isStatusDamage(event)
      )
        continue;
      if (event.target !== setup.enemy.id || event.source !== source) {
        unresolved.push({
          step: index + 1,
          event,
          reason: event.source !== source ? 'source_mismatch' : 'target_mismatch',
        });
        continue;
      }
      if (event.type === 'toolDamage') {
        additional.push({ step: index + 1, event, expected: event.amount });
        subtotalExpected += event.amount;
        continue;
      }
      if (event.type === 'tuneBreakDamage' || event.type === 'tuneRuptureDamage' || event.type === 'tuneHackDamage') {
        const skill = event.type !== 'tuneBreakDamage';
        const hack = event.type === 'tuneHackDamage';
        const skillLevel = skill ? setup.skillLevels[event.node] : undefined;
        const rate = skill
          ? skillLevel && rates[event.node]?.[event.damageId]?.[skillLevel - 1]
          : setup.level === 90
            ? 160000
            : undefined;
        const stat = skill ? (`${characterElement}Resistance` as const) : 'tuneResistance';
        const resistance = skill ? setup.enemy[stat] : (setup.enemy.tuneResistance ?? 0.1);
        if (rate === undefined || resistance === undefined) {
          unresolved.push({
            step: index + 1,
            event,
            reason:
              resistance === undefined
                ? 'missing_resistance'
                : !skill
                  ? 'missing_tune_break_level'
                  : skillLevel === undefined
                    ? 'missing_skill_level'
                    : 'missing_rate',
          });
          continue;
        }
        const damage = calculateDirectDamage({
          level: setup.level,
          enemyLevel: setup.enemy.level,
          attribute: tuneBase[event.rank],
          multiplier:
            (rate / 10000) *
            (skill ? (event.rateMultiplier ?? 1) : 1) *
            (hack ? event.modifiers.reduce((sum, m) => (m.stat === 'hackRateBonus' ? sum + m.value : sum), 1) : 1),
          critRate: skill ? (event.fixedCrit?.critRate ?? 0) : 0,
          critDamage: skill ? (event.fixedCrit?.critDamage ?? 1) : 1,
          independentMultipliers: withVulnerability(event.modifiers, undefined, hack ? event.vulnerability : 0),
          amplification: event.boost / 100,
          defenseIgnore: Math.min(
            1,
            event.modifiers.reduce(
              (sum, m) =>
                m.stat === 'defenseIgnore' || (skill && m.stat === `${characterElement}DefenseIgnore`)
                  ? sum + m.value
                  : sum,
              setup.defenseIgnore ?? 0,
            ),
          ),
          defenseReduction: Math.min(
            1,
            event.modifiers.reduce(
              (sum, m) => (m.stat === 'defenseReduction' ? sum + m.value : sum),
              setup.defenseReduction ?? 0,
            ),
          ),
          resistance: event.modifiers.reduce((sum, m) => (m.stat === stat ? sum + m.value : sum), resistance),
        });
        additional.push({
          step: index + 1,
          event,
          skillLevel,
          expected: damage.expected,
          confidence: 'estimated' as const,
          damage,
        });
        subtotalExpected += damage.expected;
        continue;
      }
      if (isStatusDamage(event)) {
        const rule = statusRules[event.type];
        const level = event.level ?? setup.level;
        const base = statusBase(event, level);
        const resistance = setup.enemy[rule.resistance];
        if (base === undefined || resistance === undefined) {
          unresolved.push({
            step: index + 1,
            event,
            reason: base === undefined ? rule.missingLevel : 'missing_resistance',
          });
          continue;
        }
        const scaled = event.type === 'fusionBurstDamage' || event.type === 'electroFlareDamage' ? event : undefined;
        const damage = calculateDirectDamage({
          level,
          enemyLevel: setup.enemy.level,
          attribute: base,
          multiplier: scaled?.rateMultiplier ?? 1,
          critRate: scaled?.fixedCrit?.critRate ?? 0,
          critDamage: scaled?.fixedCrit?.critDamage ?? 1,
          amplification: event.modifiers.reduce((sum, m) => (m.stat === rule.amplification ? sum + m.value : sum), 0),
          defenseReduction: event.modifiers.reduce(
            (value, m) => (m.stat === 'defenseReduction' ? Math.min(1, (value ?? 0) + m.value) : value),
            setup.defenseReduction,
          ),
          independentMultipliers: withVulnerability(
            event.modifiers,
            event.type === 'glacioChafeDamage' && event.finalMultiplier !== undefined
              ? [event.finalMultiplier]
              : undefined,
          ),
          defenseIgnore:
            event.type === 'glacioChafeDamage'
              ? 0
              : event.modifiers.reduce(
                  (value, m) => (m.stat === 'defenseIgnore' ? Math.min(1, (value ?? 0) + m.value) : value),
                  setup.defenseIgnore,
                ),
          resistance: event.modifiers.reduce(
            (value, m) => (m.stat === rule.resistance ? value + m.value : value),
            resistance,
          ),
        });
        if (event.type === 'electroFlareDamage' && event.rageStacks > 0) {
          unresolved.push({
            step: index + 1,
            event,
            reason: 'missing_electro_rage_multiplier',
            expectedWithoutRage: damage.expected,
          });
          continue;
        }
        additional.push({
          step: index + 1,
          event,
          expected: damage.expected,
          confidence: 'estimated' as const,
          damage,
        });
        subtotalExpected += damage.expected;
        continue;
      }
      let skillLevel: number | undefined;
      let multiplier: number;
      if (event.type === 'hit' && 'fixedDamage' in event) {
        // Preserve a direct hit in the ledger with neutral factors and no skill-table lookup.
        const input: DirectDamageInput = {
          level: setup.level,
          enemyLevel: setup.enemy.level,
          attribute: event.fixedDamage,
          multiplier: 1,
          critRate: 0,
          critDamage: 1,
          defenseIgnore: 1,
          resistance: 0,
        };
        const damage = calculateDirectDamage(input);
        hits.push({ step: index + 1, event, input, damage });
        subtotalExpected += damage.expected;
        continue;
      }
      if (event.type === 'hit' && event.attackMultiplier === undefined) {
        skillLevel = setup.skillLevels[event.node];
        const table = rates[event.node]?.[event.damageId];
        // Outros have no upgrade slot. Read a constant row without attributing a level to the build.
        if (
          skillLevel === undefined &&
          (event.node !== 8 || event.rateBonusByLevel || table?.some(value => value !== table[0]))
        ) {
          unresolved.push({ step: index + 1, event, reason: 'missing_skill_level' });
          continue;
        }
        const rateIndex = skillLevel === undefined ? 0 : skillLevel - 1;
        const rate = table?.[rateIndex];
        if (rate === undefined) {
          unresolved.push({ step: index + 1, event, skillLevel, reason: 'missing_rate' });
          continue;
        }
        multiplier =
          (rate / 10000 + (event.rateBonus ?? 0) + (event.rateBonusByLevel?.[rateIndex] ?? 0)) * (event.rateScale ?? 1);
      } else {
        if (event.type === 'echoHit' || (event.type === 'hit' && event.rateSource === 'echo'))
          skillLevel = event.skillLevel;
        multiplier = event.attackMultiplier;
      }
      const element = event.type === 'echoHit' && event.physical ? 'physical' : (event.element ?? characterElement);
      const resistance = setup.enemy[`${element}Resistance`];
      if (resistance === undefined) {
        unresolved.push({ step: index + 1, event, reason: 'missing_resistance' });
        continue;
      }
      const input = prepareHit(event, multiplier, setup, element, resistance);
      const damage = calculateDirectDamage(input);
      hits.push({ step: index + 1, event, skillLevel, input, damage });
      subtotalExpected += damage.expected;
    }
  }
  return { hits, additional, subtotalExpected, unresolved, totalExpected: unresolved.length ? null : subtotalExpected };
}

function prepareHit(
  event: DirectHit,
  multiplier: number,
  setup: DamageSetup,
  element: Element | 'physical',
  resistance: number,
): DirectDamageInput {
  const type = event.type === 'hit' ? event.damageType : event.type === 'echoHit' ? 'echo' : 'outro';
  let typeBonus = setup.typeBonus?.[type] ?? 0;
  let bonus = element === 'physical' ? 0 : (setup[`${element}Bonus`] ?? 0);
  let typeBonusIncrease = 0;
  const maxHpScale = event.type !== 'outroHit' && event.attribute === 'maxHp';
  const defenseScale = event.type !== 'outroHit' && event.attribute === 'defense';
  const fixedDefense = event.type === 'echoHit' ? event.fixedDefense : undefined;
  let attribute = defenseScale ? (fixedDefense ?? setup.defense) : maxHpScale ? setup.maxHp : setup.attack;
  if (attribute === undefined) throw new RangeError(defenseScale ? 'missing_defense' : 'missing_max_hp');
  let critRate = setup.critRate;
  const conversions = [];
  let critDamage = setup.critDamage;

  let amplification = setup.amplification;
  let independentMultipliers = setup.independentMultipliers;
  let defenseIgnore = setup.defenseIgnore;
  let defenseReduction = setup.defenseReduction;
  for (const modifier of event.modifiers) {
    if (isElementDefenseIgnore(modifier.stat)) {
      if (modifier.stat === `${element}DefenseIgnore`)
        defenseIgnore = Math.min(1, (defenseIgnore ?? 0) + modifier.value);
      continue;
    }
    switch (modifier.stat) {
      case 'attackFlat':
        if (!maxHpScale && !defenseScale) attribute += modifier.value;
        break;
      case 'attackPercent':
        if (maxHpScale || defenseScale) break;
        if (setup.baseAttack === undefined) throw new RangeError('missing_base_attack');
        attribute += setup.baseAttack * modifier.value;
        break;
      case 'amplification':
        amplification = (amplification ?? 0) + modifier.value;
        break;
      case 'heavyAmplification':
      case 'echoAmplification':
        if (modifierApplies(modifier.stat, type)) amplification = (amplification ?? 0) + modifier.value;
        break;
      case 'independentMultiplier':
        independentMultipliers = [...(independentMultipliers ?? []), modifier.value];
        break;
      case 'frazzleAmplification':
        if (event.type !== 'echoHit' && event.countsAsFrazzle) amplification = (amplification ?? 0) + modifier.value;
        break;
      case 'erosionAmplification':
        if (event.type !== 'echoHit' && event.countsAsErosion) amplification = (amplification ?? 0) + modifier.value;
        break;
      case 'spectroAmplification':
      case 'electroAmplification':
      case 'aeroAmplification':
      case 'glacioAmplification':
      case 'fusionAmplification':
      case 'havocAmplification':
        if (modifier.stat === `${element}Amplification`) amplification = (amplification ?? 0) + modifier.value;
        break;
      case 'defenseIgnore':
        defenseIgnore = Math.min(1, (defenseIgnore ?? 0) + modifier.value);
        break;
      case 'defenseReduction':
        defenseReduction = Math.min(1, (defenseReduction ?? 0) + modifier.value);
        break;
      case 'electroBonus':
        if (element === 'electro') bonus += modifier.value;
        break;
      case 'glacioBonus':
        if (element === 'glacio') bonus += modifier.value;
        break;
      case 'fusionBonus':
        if (element === 'fusion') bonus += modifier.value;
        break;
      case 'aeroBonus':
        if (element === 'aero') bonus += modifier.value;
        break;
      case 'basicBonus':
      case 'heavyBonus':
      case 'resonanceSkillBonus':
      case 'liberationBonus':
      case 'echoBonus':
        if (modifierApplies(modifier.stat, type)) typeBonus += modifier.value;
        break;
      case 'basicBonusIncrease':
        if (modifierApplies(modifier.stat, type)) typeBonusIncrease += modifier.value;
        break;
      case 'spectroBonus':
        if (element === 'spectro') bonus += modifier.value;
        break;
      case 'havocBonus':
        if (element === 'havoc') bonus += modifier.value;
        break;
      case 'damageBonus':
        bonus += modifier.value;
        break;
      case 'echoCritRate':
        if (modifierApplies(modifier.stat, type)) critRate += modifier.value;
        break;
      case 'echoCritDamage':
        if (modifierApplies(modifier.stat, type)) critDamage += modifier.value;
        break;
      case 'critDamage':
        critDamage += modifier.value;
        break;
      case 'critRate':
        critRate += modifier.value;
        break;
      case 'critRateOverflow':
        conversions.push(modifier);
        break;
      case 'counterBonus':
        bonus += modifier.value;
        break;
      case 'hpPercent':
        if (maxHpScale) {
          if (setup.baseHp === undefined) throw new RangeError('missing_base_hp');
          attribute += setup.baseHp * modifier.value;
        }
        break;
      case 'defPercent':
        if (defenseScale && fixedDefense === undefined) {
          if (setup.baseDefense === undefined) throw new RangeError('missing_base_defense');
          attribute += setup.baseDefense * modifier.value;
        }
        break;
      case 'vulnerability':
      case 'hackRateBonus':
      case 'electroFlareAmplification':
      case 'glacioChafeAmplification':
      case 'healingBonus':
      case 'tuneBoost':
      case 'tuneProgressEfficiency':
        break;
      case 'glacioResistance':
        if (element === 'glacio') resistance += modifier.value;
        break;
      case 'havocResistance':
        if (element === 'havoc') resistance += modifier.value;
        break;
      case 'fusionResistance':
        if (element === 'fusion') resistance += modifier.value;
        break;
      case 'aeroResistance':
        if (element === 'aero') resistance += modifier.value;
        break;
      case 'electroResistance':
        if (element === 'electro') resistance += modifier.value;
        break;
      case 'spectroResistance':
        if (element === 'spectro') resistance += modifier.value;
        break;
      default:
        throw new RangeError('unsupported_modifier');
    }
  }
  for (const { threshold, value, cap } of conversions)
    critDamage += Math.min(cap, Math.max(0, critRate - threshold) * value);
  return {
    level: setup.level,
    attribute,
    ...(event.type === 'echoHit' && event.flat !== undefined && { flat: event.flat }),
    multiplier,
    bonus: bonus + typeBonus * (1 + typeBonusIncrease),
    critRate: event.type === 'hit' && event.critical ? 1 : critRate,
    critDamage,
    amplification,
    defenseReduction,
    defenseIgnore,
    independentMultipliers: withVulnerability(event.modifiers, independentMultipliers),
    enemyLevel: setup.enemy.level,
    resistance,
  };
}
