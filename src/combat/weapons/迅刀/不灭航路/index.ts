// Nanoka 3.8 zh/weapon/21020036.json. Static critical rate is applied by panel reconstruction.
export function 不灭航路(rank: number) {
  const value = [0.24, 0.3, 0.36, 0.42, 0.48][rank - 1];
  if (value === undefined || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  return {
    id: 21020036,
    rank,
    source: '不灭航路',
    version: '1',
    dataVersion: '3.8',
    effects: [
      { key: '不灭航路·解放', trigger: ['liberation'], stat: 'basicBonus', value, seconds: 10 },
      { key: '不灭航路·普攻', hitTypes: ['basic'], stat: 'basicBonus', value, seconds: 4 },
    ],
  } as const;
}
