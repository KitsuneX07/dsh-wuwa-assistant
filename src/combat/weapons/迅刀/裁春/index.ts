// Nanoka 3.8 zh/weapon/21020026.json. Static attack is applied by panel reconstruction.
export function 裁春(rank: number) {
  const value = [0.1, 0.125, 0.15, 0.175, 0.2][rank - 1];
  if (value === undefined || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  return {
    id: 21020026,
    rank,
    source: '裁春',
    version: '1',
    dataVersion: '3.8',
    effects: [
      { key: '裁春·普攻', hitTypes: ['basic'], stat: 'basicBonus', value, max: 3, seconds: 14, interval: 1 },
      {
        key: '裁春·消耗',
        trigger: ['concertoConsumed'],
        stat: 'basicBonus',
        value: value * 4,
        seconds: 10,
        interval: 1,
        clearOnExit: true,
      },
    ],
  } as const;
}
