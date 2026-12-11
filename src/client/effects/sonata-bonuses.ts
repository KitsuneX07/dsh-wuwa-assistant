import type { CharacterEcho } from '../../shared/protocol.ts';
import { paramPercent } from './param-percent.ts';
import { sonataEffects } from './sonata-effects.ts';
import type { CharacterContext, EchoStatBonus, EchoStatBonusKey, SonataEffectSet, SonataTierEffect } from './types.ts';

export interface ActiveSonataTier {
  set: SonataEffectSet;
  /** Equipped echoes in this set; every entry counts, including duplicate echo kinds. */
  pieceCount: number;
  tier: SonataTierEffect;
}

interface PermanentRule {
  pieces: number;
  key: EchoStatBonusKey;
  /** Element damage only matches the resonator's own element. */
  element?: string;
  /** Index into the tier's parameters; the first one by default. */
  param?: number;
  /** Character fact a permanent rule can depend on. */
  condition?: 'zeroMaxEnergy' | 'resonanceEfficiencyAtLeast250';
}

/**
 * The always-on part of each sonata effect, keyed by set id.
 *
 * Only a plain always-on bonus belongs here. Triggered or stateful text (using a skill, holding a
 * shield, a condition on the enemy, a temporary stack) stays in the generated effect data but
 * gets no rule, so no conditional bonus is treated as permanent. Every
 * two-piece tier is a plain stat bonus; the five-piece tier of set 14 is the one five-piece
 * entry with a passive part, its attack bonus before the resonance-efficiency condition.
 */
const permanentRules: Record<number, readonly PermanentRule[]> = {
  1: [{ pieces: 2, key: 'elementDmg', element: '冷凝' }],
  2: [{ pieces: 2, key: 'elementDmg', element: '热熔' }],
  3: [{ pieces: 2, key: 'elementDmg', element: '导电' }],
  4: [{ pieces: 2, key: 'elementDmg', element: '气动' }],
  5: [{ pieces: 2, key: 'elementDmg', element: '衍射' }],
  6: [{ pieces: 2, key: 'elementDmg', element: '湮灭' }],
  7: [{ pieces: 2, key: 'healingBonus' }],
  8: [{ pieces: 2, key: 'energyRegen' }],
  9: [{ pieces: 2, key: 'atkPercent' }],
  10: [{ pieces: 2, key: 'resonanceSkillDmg' }],
  11: [{ pieces: 2, key: 'elementDmg', element: '衍射' }],
  12: [{ pieces: 2, key: 'elementDmg', element: '湮灭' }],
  13: [{ pieces: 2, key: 'energyRegen' }],
  14: [
    { pieces: 2, key: 'energyRegen' },
    { pieces: 5, key: 'atkPercent' },
    { pieces: 5, key: 'elementDmg', param: 2, condition: 'resonanceEfficiencyAtLeast250' },
  ],
  16: [{ pieces: 2, key: 'elementDmg', element: '气动' }],
  17: [{ pieces: 2, key: 'elementDmg', element: '气动' }],
  18: [{ pieces: 2, key: 'elementDmg', element: '热熔' }],
  19: [{ pieces: 3, key: 'critRate', param: 1, condition: 'zeroMaxEnergy' }],
  24: [{ pieces: 2, key: 'elementDmg', element: '衍射' }],
  25: [{ pieces: 2, key: 'healingBonus' }],
  26: [{ pieces: 2, key: 'elementDmg', element: '衍射' }],
  27: [{ pieces: 2, key: 'elementDmg', element: '热熔' }],
  28: [{ pieces: 2, key: 'elementDmg', element: '热熔' }],
  29: [{ pieces: 2, key: 'elementDmg', element: '气动' }],
  30: [{ pieces: 2, key: 'elementDmg', element: '冷凝' }],
  31: [{ pieces: 2, key: 'atkPercent' }],
  33: [{ pieces: 2, key: 'energyRegen' }],
  34: [{ pieces: 2, key: 'elementDmg', element: '气动' }],
  35: [{ pieces: 2, key: 'hpPercent' }],
  36: [{ pieces: 2, key: 'elementDmg', element: '导电' }],
  37: [{ pieces: 2, key: 'elementDmg', element: '导电' }],
  38: [{ pieces: 2, key: 'healingBonus' }],
};

/**
 * Resonators whose resonance-energy cap is always zero: 弗洛洛 (1608) and 洛瑟菈 (1109).
 * Only these can treat a set's "resonance energy is 0" condition as permanent; other
 * characters can charge energy.
 */
const zeroMaxEnergyCharacters = new Set([1109, 1608]);

/**
 * Every sonata tier unlocked by the equipped echoes, one entry per threshold. Every equipped
 * echo counts, so two copies of the same echo add two pieces; different sets count
 * independently, which keeps 5-piece, 3+2, and 1+2+2 builds correct.
 */
export function activeSonataTiers(items: readonly CharacterEcho[]): ActiveSonataTier[] {
  const counts = new Map<number, { set: SonataEffectSet; pieceCount: number }>();
  for (const item of items) {
    const sonata = item.sonata;
    if (!sonata) continue;
    const set = sonataEffects.find(candidate => candidate.id === sonata.id);
    if (!set) continue;
    const entry = counts.get(set.id);
    if (entry) entry.pieceCount += 1;
    else counts.set(set.id, { set, pieceCount: 1 });
  }

  const active: ActiveSonataTier[] = [];
  for (const { set, pieceCount } of counts.values()) {
    for (const tier of set.tiers) {
      if (tier.pieces <= pieceCount) active.push({ set, pieceCount, tier });
    }
  }
  return active;
}

/**
 * Percentage bonuses from active tiers that are always on. Values come from the generated
 * effect data; the rule table supplies the judgment about what is permanent.
 * @param character - the viewed resonator's facts, needed for character-specific conditions.
 */
export function permanentSonataBonuses(
  items: readonly CharacterEcho[],
  element: string,
  character?: CharacterContext,
): EchoStatBonus[] {
  const bonuses: EchoStatBonus[] = [];
  for (const { set, tier } of activeSonataTiers(items)) {
    const rules = permanentRules[set.id];
    if (!rules) continue;
    for (const rule of rules) {
      if (rule.pieces !== tier.pieces) continue;
      if (rule.element && rule.element !== element) continue;
      if (
        rule.condition === 'zeroMaxEnergy' &&
        !(character?.id !== undefined && zeroMaxEnergyCharacters.has(character.id))
      ) {
        continue;
      }
      if (rule.condition === 'resonanceEfficiencyAtLeast250' && !((character?.resonanceEfficiency ?? 0) >= 250)) {
        continue;
      }
      const amount = paramPercent(tier.params[rule.param ?? 0]);
      if (amount !== undefined) bonuses.push({ key: rule.key, amount });
    }
  }
  return bonuses;
}
