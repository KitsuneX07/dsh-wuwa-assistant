// Nanoka 3.8 zh/weapon/21050046.json. Permanent ATK is included in the panel.
import type { Equipment } from '../../../engine/equipment.ts';

export function 和光回唱(rank: number): NonNullable<Equipment['weapon']> {
  const value = [0.14, 0.175, 0.21, 0.245, 0.28][rank - 1];
  const amplification = [0.3, 0.375, 0.45, 0.525, 0.6][rank - 1];
  if (value === undefined || amplification === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21050046,
    source: '和光回唱',
    version: '1',
    dataVersion: '3.8',
    rank,
    onDamage: true,
    targetState: '光噪效应',
    stats: [
      { stat: 'basicBonus', value },
      { stat: 'heavyBonus', value },
    ],
    max: 3,
    seconds: 6,
    onOutroTargetModifiers: [
      { source: '和光回唱·光噪加深', stat: 'frazzleAmplification', value: amplification, seconds: 30 },
    ],
  };
}
