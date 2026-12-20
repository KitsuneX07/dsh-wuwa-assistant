// Nanoka 3.8 zh/weapon/21040036.json. The panel owns the permanent attack bonus.
import type { Equipment } from '../../../engine/equipment.ts';

export function 焰光裁定(rank: number): NonNullable<Equipment['weapon']> {
  const defenseIgnore = [0.08, 0.1, 0.12, 0.14, 0.16][rank - 1];
  const frazzleAmplification = [0.5, 0.625, 0.75, 0.875, 1][rank - 1];
  if (defenseIgnore === undefined || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  return {
    id: 21040036,
    source: '焰光裁定',
    version: '1',
    dataVersion: '3.8',
    rank,
    trigger: ['basicAttack'],
    excludeCounter: true,
    stats: [
      { stat: 'defenseIgnore', value: defenseIgnore },
      { stat: 'frazzleAmplification', value: frazzleAmplification },
    ],
    seconds: 6,
  };
}
