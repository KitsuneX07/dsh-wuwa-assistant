import type { CharacterEcho } from '../protocol.ts';
import { leadEchoEffects } from './lead-echo-effects.ts';
import { paramPercent } from './param-percent.ts';
import type { CharacterContext, EchoStatBonus, EchoStatBonusKey } from './types.ts';

interface LeadRule {
  key: EchoStatBonusKey;
  /** Element damage only matches the resonator's own element. */
  element?: string;
  /** Index into the first parameter row of the effect text. */
  param: number;
  /** Exact roster names that must be using the echo; absent means any resonator. */
  characters?: readonly string[];
}

/**
 * Always-on part of each first-slot echo skill, keyed by echo id.
 *
 * Only an always-on stat boost belongs here. Character-specific extras, triggered extras, and
 * damage categories outside the stat keys are left out, so nothing conditional is treated as a
 * permanent stat. The rules stay reference data for a future display.
 */
const leadRules: Record<number, readonly LeadRule[]> = {
  6000076: [{ key: 'elementDmg', element: '冷凝', param: 1 }],
  6000080: [{ key: 'elementDmg', element: '导电', param: 1 }],
  6000082: [
    { key: 'elementDmg', element: '湮灭', param: 1 },
    { key: 'basicDmg', param: 2 },
  ],
  6000083: [
    { key: 'elementDmg', element: '冷凝', param: 2 },
    { key: 'resonanceSkillDmg', param: 3 },
  ],
  6000084: [
    { key: 'elementDmg', element: '热熔', param: 1 },
    { key: 'basicDmg', param: 2 },
  ],
  6000086: [
    { key: 'elementDmg', element: '气动', param: 2 },
    { key: 'heavyDmg', param: 3 },
  ],
  6000087: [
    { key: 'elementDmg', element: '湮灭', param: 1 },
    { key: 'heavyDmg', param: 2 },
  ],
  6000088: [
    { key: 'elementDmg', element: '导电', param: 1 },
    { key: 'resonanceLiberationDmg', param: 2 },
  ],
  6000089: [
    { key: 'elementDmg', element: '导电', param: 1 },
    { key: 'resonanceSkillDmg', param: 2 },
  ],
  6000090: [
    { key: 'elementDmg', element: '湮灭', param: 1 },
    { key: 'basicDmg', param: 2 },
  ],
  6000091: [
    { key: 'elementDmg', element: '热熔', param: 1 },
    { key: 'resonanceSkillDmg', param: 2 },
  ],
  6000092: [{ key: 'elementDmg', element: '衍射', param: 2 }],
  6000104: [
    { key: 'elementDmg', element: '衍射', param: 2 },
    { key: 'heavyDmg', param: 3 },
  ],
  6000105: [{ key: 'elementDmg', element: '冷凝', param: 1 }],
  6000106: [
    { key: 'elementDmg', element: '气动', param: 2 },
    { key: 'elementDmg', element: '气动', param: 3, characters: ['漂泊者·气动', '卡提希娅'] },
  ],
  6000112: [
    { key: 'elementDmg', element: '气动', param: 2 },
    { key: 'resonanceLiberationDmg', param: 3 },
  ],
  6000113: [
    { key: 'elementDmg', element: '冷凝', param: 2 },
    { key: 'elementDmg', element: '气动', param: 3 },
  ],
  6000114: [
    { key: 'elementDmg', element: '热熔', param: 2 },
    { key: 'resonanceLiberationDmg', param: 3 },
  ],
  6000115: [{ key: 'elementDmg', element: '湮灭', param: 1 }],
  6000116: [
    { key: 'elementDmg', element: '气动', param: 1 },
    { key: 'heavyDmg', param: 2 },
  ],
  6000120: [{ key: 'elementDmg', element: '热熔', param: 1 }],
  6000121: [
    { key: 'elementDmg', element: '导电', param: 1 },
    { key: 'heavyDmg', param: 2 },
  ],
  6000160: [
    { key: 'elementDmg', element: '气动', param: 2 },
    { key: 'resonanceLiberationDmg', param: 3 },
  ],
  6000167: [
    { key: 'elementDmg', element: '湮灭', param: 6 },
    { key: 'resonanceLiberationDmg', param: 7 },
  ],
  6000179: [
    { key: 'elementDmg', element: '衍射', param: 6 },
    { key: 'basicDmg', param: 7 },
  ],
  6000180: [
    { key: 'elementDmg', element: '导电', param: 6 },
    { key: 'basicDmg', param: 7 },
  ],
  6000190: [{ key: 'energyRegen', param: 1 }],
  6000191: [{ key: 'resonanceLiberationDmg', param: 2, characters: ['爱弥斯'] }],
  6000192: [{ key: 'elementDmg', element: '气动', param: 1 }],
  6000199: [
    { key: 'elementDmg', element: '冷凝', param: 2 },
    { key: 'resonanceLiberationDmg', param: 3 },
  ],
  6000201: [{ key: 'critRate', param: 4, characters: ['露西', '丽贝卡'] }],
  6000216: [{ key: 'healingBonus', param: 2 }],
  6000217: [
    { key: 'elementDmg', element: '热熔', param: 2 },
    { key: 'heavyDmg', param: 3 },
  ],
  6000218: [
    { key: 'elementDmg', element: '湮灭', param: 2 },
    { key: 'heavyDmg', param: 3 },
  ],
  6000221: [{ key: 'elementDmg', element: '气动', param: 1 }],
  6000223: [{ key: 'energyRegen', param: 1 }],
  6000225: [{ key: 'elementDmg', element: '导电', param: 4 }],
};

/**
 * Permanent bonuses from the echo skill in the first slot. Echoes after the first never grant
 * their first-slot text, so only the echo whose original slot is zero is read. A saved roster
 * from before slots were stored has no slot; when it still holds all five echoes there was no
 * empty slot, so its saved order is the original slot order. A shorter saved roster cannot
 * prove which slot was first and gets no lead bonus until it is refreshed.
 */
export function leadEcho(items: readonly CharacterEcho[]) {
  return (
    items.find(item => item.slot === 0) ??
    (items.length === 5 && items.every(item => item.slot === undefined) ? items[0] : undefined)
  );
}
export function leadEffect(items: readonly CharacterEcho[]) {
  const lead = leadEcho(items);
  if (!lead) return;
  // The game id is the stable key; a saved echo whose id differs from the catalog can still be
  // matched by its exact name, so a naming/id mismatch never silently drops a lead effect.
  return (
    leadEchoEffects.find(candidate => candidate.id === lead.id) ??
    leadEchoEffects.find(candidate => candidate.name === lead.name)
  );
}

export function pairedEcho(id: number, items: readonly CharacterEcho[]) {
  const other = id === 6000179 ? 6000180 : id === 6000180 ? 6000179 : undefined;
  if (!other) return false;
  const name = leadEchoEffects.find(e => e.id === other)?.name;
  return items.some(item => item.id === other || item.name === name);
}

export function permanentLeadBonuses(
  items: readonly CharacterEcho[],
  element: string,
  character?: CharacterContext,
): EchoStatBonus[] {
  const effect = leadEffect(items);
  if (!effect) return [];
  const rules = leadRules[effect.id];
  if (!rules) return [];

  const bonuses: EchoStatBonus[] = [];
  for (const rule of rules) {
    const required = effect.id === 6000180 && rule.element && pairedEcho(effect.id, items) ? '衍射' : rule.element;
    if (required && required !== element) continue;
    if (rule.characters && (!character?.name || !rule.characters.includes(character.name))) continue;
    const amount = paramPercent(effect.params[0]?.[rule.param]);
    if (amount !== undefined) bonuses.push({ key: rule.key, amount });
  }
  return bonuses;
}
