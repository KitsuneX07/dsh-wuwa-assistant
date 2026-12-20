import type { Equipment } from '../../../engine/equipment.ts';

// Nanoka 3.8 zh/weapon/21030026.json. Permanent attack belongs to the panel.
export function 林间的咏叹调(rank: number): NonNullable<Equipment['weapon']> {
  const bonus = [0.24, 0.3, 0.36, 0.42, 0.48][rank - 1];
  const resistance = [0.1, 0.115, 0.13, 0.145, 0.16][rank - 1];
  if (bonus === undefined || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  return {
    id: 21030026,
    source: '林间的咏叹调',
    version: '1',
    dataVersion: '3.8',
    rank,
    effects: [
      { key: '林间的咏叹调·气动', trigger: ['applyErosion'], stat: 'aeroBonus', value: bonus, seconds: 10 },
      {
        key: '林间的咏叹调·减抗',
        onDamage: true,
        targetState: '风蚀效应',
        onHitTargetModifiers: [
          { source: '林间的咏叹调·减抗', stat: 'aeroResistance', value: -resistance, seconds: 20 },
        ],
      },
    ],
  };
}
