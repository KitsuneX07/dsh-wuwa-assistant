import type { Equipment } from '../../../engine/equipment.ts';

// Nanoka 3.8 zh/weapon/21010076.json.
export function 千般渡(rank: number): NonNullable<Equipment['weapon']> {
  const damage = [0.12, 0.15, 0.18, 0.21, 0.24][rank - 1];
  const critDamage = [0.04, 0.05, 0.06, 0.07, 0.08][rank - 1];
  const ignore = [0.15, 0.175, 0.2, 0.225, 0.25][rank - 1];
  if (damage === undefined || critDamage === undefined || ignore === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21010076,
    source: '千般渡',
    rank,
    version: '1',
    dataVersion: '3.8',
    effects: [
      {
        key: '千般渡·承天',
        pairedStackKey: '千般渡·载物',
        trigger: ['intro', 'shield'],
        activeOnly: true,
        interval: 0.5,
        hitTiming: true,
        intervalTrigger: 'shield',
        max: 6,
        seconds: 7,
        clearOnExit: true,
        stat: 'critDamage',
        value: critDamage,
        atMax: [{ stat: 'critRate', value: damage, appliesTo: 'heavy' }],
      },
      {
        key: '千般渡·无视防御',
        trigger: ['heavyAttack'],
        consumeStacksFrom: '千般渡·载物',
        max: 2,
        seconds: 2,
        appliesTo: 'heavy',
        stat: 'defenseIgnore',
        value: ignore,
      },
    ],
  };
}
