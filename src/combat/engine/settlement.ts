import { calculateDirectDamage, type DirectDamageInput } from './damage.ts';
import { modifierApplies, type BattleEvent, type Element } from './model.ts';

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
  typeBonus?: Partial<Record<Hit['damageType'] | 'outro' | 'echo', number>>;
  skillLevels: Partial<Record<number, number>>;
  enemy: {
    id: string;
    level: number;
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
const frazzleLevel = new Map([
  [10, 16],
  [50, 229],
  [80, 2005],
  [90, 3674],
]);

function statusBase(erosion: boolean, level: number, stacks: number, immediate = false) {
  if (erosion) {
    if (level !== 90) return;
    return 1104 * 1.5 * (stacks === 1 ? 1 : 2.5 * (stacks - 1));
  }
  const scale = frazzleLevel.get(level);
  if (scale !== undefined) {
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
        event.type !== 'frazzleDamage' &&
        event.type !== 'erosionDamage'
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
      if (event.type === 'frazzleDamage' || event.type === 'erosionDamage') {
        const erosion = event.type === 'erosionDamage';
        const level = event.level ?? setup.level;
        const base = statusBase(erosion, level, event.stacks, !erosion && event.immediate);
        const resistance = erosion ? setup.enemy.aeroResistance : setup.enemy.spectroResistance;
        if (base === undefined || resistance === undefined) {
          unresolved.push({
            step: index + 1,
            event,
            reason:
              base === undefined ? (erosion ? 'missing_erosion_level' : 'missing_frazzle_level') : 'missing_resistance',
          });
          continue;
        }
        const damage = calculateDirectDamage({
          level,
          enemyLevel: setup.enemy.level,
          attribute: base,
          multiplier: 1,
          critRate: 0,
          critDamage: 1,
          amplification: event.modifiers.reduce(
            (sum, m) => (m.stat === (erosion ? 'erosionAmplification' : 'frazzleAmplification') ? sum + m.value : sum),
            0,
          ),
          defenseReduction: setup.defenseReduction,
          resistance: event.modifiers.reduce(
            (value, m) => (m.stat === (erosion ? 'aeroResistance' : 'spectroResistance') ? value + m.value : value),
            resistance,
          ),
        });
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
      if (event.type === 'hit' && event.attackMultiplier === undefined) {
        skillLevel = setup.skillLevels[event.node];
        if (skillLevel === undefined) {
          unresolved.push({ step: index + 1, event, reason: 'missing_skill_level' });
          continue;
        }
        const rate = rates[event.node]?.[event.damageId]?.[skillLevel - 1];
        if (rate === undefined) {
          unresolved.push({ step: index + 1, event, skillLevel, reason: 'missing_rate' });
          continue;
        }
        multiplier =
          (rate / 10000 + (event.rateBonus ?? 0) + (event.rateBonusByLevel?.[skillLevel - 1] ?? 0)) *
          (event.rateScale ?? 1);
      } else {
        if (event.type === 'echoHit' || (event.type === 'hit' && event.rateSource === 'echo'))
          skillLevel = event.skillLevel;
        multiplier = event.attackMultiplier;
      }
      const element = event.type === 'hit' ? characterElement : (event.element ?? characterElement);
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
  element: Element,
  resistance: number,
): DirectDamageInput {
  const type = event.type === 'hit' ? event.damageType : event.type === 'echoHit' ? 'echo' : 'outro';
  let bonus = (setup[`${element}Bonus`] ?? 0) + (setup.typeBonus?.[type] ?? 0);
  const maxHpScale = event.type !== 'outroHit' && event.attribute === 'maxHp';
  const defenseScale = event.type !== 'outroHit' && event.attribute === 'defense';
  let attribute = defenseScale ? setup.defense : maxHpScale ? setup.maxHp : setup.attack;
  if (attribute === undefined) throw new RangeError(defenseScale ? 'missing_defense' : 'missing_max_hp');
  let critRate = event.type === 'hit' && event.critical ? 1 : setup.critRate;
  let critDamage = setup.critDamage;

  let amplification = setup.amplification;
  let independentMultipliers = setup.independentMultipliers;
  let defenseIgnore = setup.defenseIgnore;
  for (const modifier of event.modifiers) {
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
        defenseIgnore = (defenseIgnore ?? 0) + modifier.value;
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
        if (modifierApplies(modifier.stat, type)) bonus += modifier.value;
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
      case 'critDamage':
        critDamage += modifier.value;
        break;
      case 'critRate':
        critRate += modifier.value;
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
        if (defenseScale) {
          if (setup.baseDefense === undefined) throw new RangeError('missing_base_defense');
          attribute += setup.baseDefense * modifier.value;
        }
        break;
      case 'healingBonus':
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
      case 'spectroResistance':
        if (element === 'spectro') resistance += modifier.value;
        break;
      default:
        throw new RangeError('unsupported_modifier');
    }
  }
  return {
    level: setup.level,
    attribute,
    multiplier,
    bonus,
    critRate,
    critDamage,
    amplification,
    defenseReduction: setup.defenseReduction,
    defenseIgnore,
    independentMultipliers,
    enemyLevel: setup.enemy.level,
    resistance,
  };
}
