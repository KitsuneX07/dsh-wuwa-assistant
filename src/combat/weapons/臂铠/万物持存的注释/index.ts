import type { Equipment } from '../../../engine/equipment.ts';

// Nanoka 3.8 zh/weapon/21040046.json. Permanent ATK is included in the panel.
export function 万物持存的注释(rank: number): NonNullable<Equipment['weapon']> {
  const liberation = [0.2, 0.25, 0.3, 0.35, 0.4][rank - 1];
  const ignore = [0.072, 0.084, 0.096, 0.108, 0.12][rank - 1];
  if (liberation === undefined || ignore === undefined) throw new RangeError('weapon_rank');
  const window = '万物持存的注释·变奏满层';
  return {
    id: 21040046,
    source: '万物持存的注释',
    rank,
    version: '1',
    dataVersion: '3.8',
    effects: [
      {
        key: '万物持存的注释·解放',
        trigger: ['intro', 'liberation'],
        stat: 'liberationBonus',
        value: liberation,
        seconds: 15,
      },
      { key: window, trigger: ['intro'], window: true, seconds: 3 },
      {
        key: '万物持存的注释·护盾',
        trigger: ['shield'],
        appliesTo: 'liberation',
        stat: 'defenseIgnore',
        value: ignore,
        max: 5,
        seconds: 7,
        interval: 0.5,
        fullStacksWhile: window,
      },
    ],
  };
}
