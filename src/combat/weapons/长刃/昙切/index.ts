import type { Equipment } from '../../../engine/equipment.ts';

// Nanoka 3.8 zh/weapon/21010056.json. Permanent ATK belongs to panel reconstruction.
export function 昙切(rank: number): NonNullable<Equipment['weapon']> {
  const bonus = [0.08, 0.1, 0.12, 0.14, 0.16][rank - 1];
  if (bonus === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21010056,
    source: '昙切',
    rank,
    version: '1',
    dataVersion: '3.8',
    effects: [
      {
        key: '昙切·共鸣解放',
        trigger: ['intro', 'applyNegativeStatus'],
        stat: 'liberationBonus',
        value: bonus,
        max: 3,
        seconds: 15,
        atMaxStatusBuff: { source: '昙切·全属性', stat: 'damageBonus', value: bonus * 3, seconds: 15 },
      },
    ],
  };
}
