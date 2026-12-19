import { calculateDirectDamage, type DirectDamageInput } from '../../../engine/damage.ts';
import type { BattleEvent } from '../../../engine/model.ts';
import { rates } from './rates.ts';

export interface HavocRoverDamageSetup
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
  havocBonus?: number;
  typeBonus?: Partial<Record<Hit['damageType'] | 'outro' | 'echo', number>>;
  skillLevels: Partial<Record<number, number>>;
  enemy: { id: string; level: number; havocResistance: number };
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

export function settleHavocRoverDamage(events: readonly (readonly BattleEvent[])[], setup: HavocRoverDamageSetup) {
  const hits: SettledHit[] = [];
  const additional = [];
  let subtotalExpected = 0;
  const unresolved = [];
  for (const [index, step] of events.entries()) {
    const firstHit = hits.length;
    for (const event of step) {
      if (event.type === 'additionalDamage') {
        // 五链引用本段每次命中的结算结果。重复 ID 也要保留，不再套用乘区。
        const base = hits.slice(firstHit);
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
      if (event.type !== 'hit' && event.type !== 'outroHit' && event.type !== 'echoHit') continue;
      if (event.target !== setup.enemy.id || event.source !== 1604) {
        unresolved.push({
          step: index + 1,
          event,
          reason: event.source !== 1604 ? 'source_mismatch' : 'target_mismatch',
        });
        continue;
      }
      let skillLevel: number | undefined;
      let multiplier: number;
      if (event.type === 'hit') {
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
        multiplier = rate / 10000;
      } else {
        if (event.type === 'echoHit') skillLevel = event.skillLevel;
        multiplier = event.attackMultiplier;
      }
      const input = prepareHit(event, multiplier, setup);
      const damage = calculateDirectDamage(input);
      hits.push({ step: index + 1, event, skillLevel, input, damage });
      subtotalExpected += damage.expected;
    }
  }
  return { hits, additional, subtotalExpected, unresolved, totalExpected: unresolved.length ? null : subtotalExpected };
}

function prepareHit(event: DirectHit, multiplier: number, setup: HavocRoverDamageSetup): DirectDamageInput {
  const type = event.type === 'hit' ? event.damageType : event.type === 'echoHit' ? 'echo' : 'outro';
  let bonus = (setup.havocBonus ?? 0) + (setup.typeBonus?.[type] ?? 0);
  let attribute = setup.attack;
  let critRate = setup.critRate;
  let resistance = setup.enemy.havocResistance;
  for (const modifier of event.modifiers) {
    switch (modifier.stat) {
      case 'attackPercent':
        if (setup.baseAttack === undefined) throw new RangeError('missing_base_attack');
        attribute += setup.baseAttack * modifier.value;
        break;
      case 'damageBonus':
      case 'havocBonus':
      case 'resonanceSkillBonus':
        bonus += modifier.value;
        break;
      case 'critRate':
        critRate += modifier.value;
        break;
      case 'havocResistance':
        resistance += modifier.value;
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
    critDamage: setup.critDamage,
    amplification: setup.amplification,
    defenseReduction: setup.defenseReduction,
    defenseIgnore: setup.defenseIgnore,
    independentMultipliers: setup.independentMultipliers,
    enemyLevel: setup.enemy.level,
    resistance,
  };
}
