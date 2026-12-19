import { settleDamage, type DamageSetup } from '../../../engine/settlement.ts';
import type { BattleEvent } from '../../../engine/model.ts';
import { rates } from './rates.ts';
export type HavocRoverDamageSetup = DamageSetup & { enemy: { havocResistance: number } };
export function settleHavocRoverDamage(events: readonly (readonly BattleEvent[])[], setup: HavocRoverDamageSetup) {
  return settleDamage(1604, rates, events, setup, 'havoc');
}
