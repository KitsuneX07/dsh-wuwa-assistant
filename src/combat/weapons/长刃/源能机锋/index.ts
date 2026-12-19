// Nanoka 3.8 zh/weapon/21010045.json. The static panel owns param[0] ATK.
export function 源能机锋(rank: number) {
  const value = [0.24, 0.27, 0.3, 0.33, 0.36][rank - 1];
  if (value === undefined || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  return {
    id: 21010045,
    source: '源能机锋',
    version: '1',
    dataVersion: '3.8',
    rank,
    onDamage: true,
    targetState: '集谐·干涉',
    stat: 'liberationBonus',
    value,
    max: 1,
    seconds: 3,
  } as const;
}
