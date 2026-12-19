// Nanoka 3.8 zh/weapon/21040045.json. The static panel owns param[0] ATK.
export function 脉冲协臂(rank: number) {
  const value = [0.06, 0.067, 0.075, 0.082, 0.09][rank - 1];
  if (value === undefined || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  return {
    id: 21040045,
    source: '脉冲协臂',
    version: '1',
    dataVersion: '3.8',
    rank,
    onDamage: true,
    targetState: '集谐·干涉',
    stat: 'basicBonus',
    value,
    max: 4,
    seconds: 3,
    interval: 0.5,
  } as const;
}
