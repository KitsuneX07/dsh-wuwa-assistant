// Nanoka 3.8 zh/weapon/21010016.json. The panel owns all-element damage bonus.
export function 苍鳞千嶂(rank: number) {
  const value = [0.24, 0.3, 0.36, 0.42, 0.48][rank - 1];
  if (value === undefined || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  return {
    id: 21010016,
    source: '苍鳞千嶂',
    rank,
    version: '1',
    dataVersion: '3.8',
    trigger: ['intro', 'liberation'],
    stat: 'heavyBonus',
    value,
    max: 2,
    seconds: 14,
  } as const;
}
