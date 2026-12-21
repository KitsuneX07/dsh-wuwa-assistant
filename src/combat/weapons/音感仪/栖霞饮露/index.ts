import type { Equipment } from '../../../engine/equipment.ts';

// Nanoka 3.8 zh/weapon/21050096.json. Permanent HP belongs to the panel.
export function 栖霞饮露(rank: number): NonNullable<Equipment['weapon']> {
  const attack = [0.2, 0.25, 0.3, 0.35, 0.4][rank - 1];
  if (attack === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21050096,
    rank,
    source: '栖霞饮露',
    version: '1',
    dataVersion: '3.8',
    effects: [
      { key: '染雪色', trigger: ['applyNegativeStatus'], appliedStatus: '霜渐效应', window: true, seconds: 6 },
      { key: '生漪', trigger: ['heal'], window: true, seconds: 6 },
    ],
    windowBuff: {
      source: '栖霞饮露',
      stat: 'attackPercent',
      value: attack,
      windows: ['染雪色', '生漪'],
      refreshOnHandover: true,
    },
  };
}
