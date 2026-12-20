// Nanoka 3.8 zh/weapon/21050026.json. Permanent attack is included in the panel.
import type { Equipment } from '../../../engine/equipment.ts';

export function 琼枝冰绡(rank: number): NonNullable<Equipment['weapon']> {
  const value = [0.12, 0.15, 0.18, 0.21, 0.24][rank - 1];
  if (value === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21050026,
    source: '琼枝冰绡',
    version: '1',
    dataVersion: '3.8',
    rank,
    effects: [
      {
        key: '琼枝冰绡·在场',
        trigger: ['resonanceSkill'],
        stat: 'basicBonus',
        value,
        max: 3,
        seconds: 6,
        field: 'active',
      },
      {
        key: '琼枝冰绡·后台',
        handoverFrom: '琼枝冰绡·在场',
        stat: 'basicBonus',
        value: [0.52, 0.65, 0.78, 0.91, 1.04][rank - 1],
        seconds: 27,
        field: 'inactive',
      },
    ],
  };
}
