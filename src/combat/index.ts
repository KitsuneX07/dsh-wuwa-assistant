import { havocRover } from './characters/1_0/漂泊者-湮灭/index.ts';
import { startBattle } from './engine/battle.ts';
import type { BattleOptions } from './engine/model.ts';

export type { BattleOptions, BattleEvent, Input, Command, Blocked, Resource, Confidence } from './engine/model.ts';

export type { Estimate, UsedEstimate } from './engine/estimates.ts';
export { calculateDirectDamage, type DirectDamageInput } from './engine/damage.ts';
export { settleHavocRoverDamage, type HavocRoverDamageSetup } from './characters/1_0/漂泊者-湮灭/damage.ts';

const models = [havocRover];

export function createBattle(options: BattleOptions) {
  const model = models.find(model => model.id === options.character);
  if (!model) throw new RangeError('unknown_character');
  return startBattle(model, options);
}
