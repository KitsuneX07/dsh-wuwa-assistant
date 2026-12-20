import type { Equipment } from '../../../engine/equipment.ts';

// Nanoka 3.8 zh/weapon/21010036.json. The permanent attack increase belongs to the panel.
export function 焰痕(rank: number): NonNullable<Equipment['weapon']> {
  const bonus = [0.24, 0.3, 0.36, 0.42, 0.48][rank - 1];
  if (bonus === undefined || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  return {
    id: 21010036,
    source: '焰痕',
    version: '1',
    dataVersion: '3.8',
    rank,
    effects: [
      {
        key: '焰痕·共鸣解放',
        trigger: ['intro', 'liberation'],
        stat: 'liberationBonus',
        value: bonus,
        seconds: 6,
        extend: { damageType: 'heavy', seconds: 4, max: 1 },
        onExtendBuffs: [
          { source: '焰痕·热熔', scope: 'team', stat: 'fusionBonus', value: bonus, seconds: 30, uniqueTeam: true },
        ],
      },
    ],
  };
}
