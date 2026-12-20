// Nanoka 3.8 zh/weapon/21040026.json. Attack percent is already included in the panel.
export function 悲喜剧(rank: number) {
  const value = [0.48, 0.6, 0.72, 0.84, 0.96][rank - 1];
  if (value === undefined || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  return {
    id: 21040026,
    source: '悲喜剧',
    version: '1',
    dataVersion: '3.8',
    rank,
    trigger: ['basicAttack', 'intro'],
    stat: 'heavyBonus',
    value,
    seconds: 3,
  } as const;
}
