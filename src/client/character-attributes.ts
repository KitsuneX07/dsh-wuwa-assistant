import type { Character, CharacterAttribute } from '../shared/protocol.ts';

/** The six element damage bonus rows the API reports for every resonator. */
const elementDamage = new Set(['冷凝', '热熔', '导电', '气动', '衍射', '湮灭'].map(name => `${name}伤害加成`));

/**
 * The panel's attribute rows: every stat, except the element damage bonuses that do not match
 * the resonator's own element. The roster detail lists one row per element for everyone, so a
 * character shows six identical values that say nothing about them.
 */
export function panelAttributes(character: Pick<Character, 'element' | 'attributes'>): CharacterAttribute[] {
  const own = `${character.element.name}伤害加成`;
  return character.attributes.filter(attribute => !elementDamage.has(attribute.name) || attribute.name === own);
}
