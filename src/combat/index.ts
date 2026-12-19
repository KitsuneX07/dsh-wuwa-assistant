import { rates as verinaRates } from './characters/1_0/维里奈/data.ts';
import { rates as roverRates } from './characters/1_0/漂泊者-湮灭/rates.ts';
import { settleDamage, type DamageSetup } from './engine/settlement.ts';
import { verina } from './characters/1_0/维里奈/index.ts';
import { havocRover } from './characters/1_0/漂泊者-湮灭/index.ts';
import { startBattle } from './engine/battle.ts';
import type { BattleOptions, BattleEvent } from './engine/model.ts';

export type { BattleOptions, BattleEvent, Input, Command, Blocked, Resource, Confidence } from './engine/model.ts';

export type { Estimate, UsedEstimate } from './engine/estimates.ts';
export { calculateDirectDamage, type DirectDamageInput } from './engine/damage.ts';
export { settleHavocRoverDamage, type HavocRoverDamageSetup } from './characters/1_0/漂泊者-湮灭/damage.ts';

export type { DamageSetup };
const models = [
  { model: havocRover, rates: roverRates, element: 'havoc' },
  { model: verina, rates: verinaRates, element: 'spectro' },
] as const;
function lookup(character: number) {
  const entry = models.find(({ model }) => model.id === character);
  if (!entry) throw new RangeError('unknown_character');
  return entry;
}
export function settleCharacterDamage(
  character: number,
  events: readonly (readonly BattleEvent[])[],
  setup: DamageSetup,
) {
  const { rates, element } = lookup(character);
  if (
    (setup.enemy.havocResistance !== undefined) !== (element === 'havoc') ||
    (setup.enemy.spectroResistance !== undefined) !== (element === 'spectro')
  )
    throw new RangeError('invalid_resistance');
  return settleDamage(character, rates, events, setup);
}

export function createBattle(options: BattleOptions) {
  return startBattle(lookup(options.character).model, options);
}
export { 千古洑流 } from './weapons/千古洑流/index.ts';
export { 梦魇无冠者 } from './echoes/梦魇·无冠者/index.ts';
export { 沉日劫明 } from './sonatas/沉日劫明/index.ts';
export { 奇幻变奏 } from './weapons/奇幻变奏/index.ts';
export { 隐世回光 } from './sonatas/隐世回光/index.ts';
export { 无归的谬误 } from './echoes/无归的谬误/index.ts';
