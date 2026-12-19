// Nanoka 3.8 zh/weapon/21050015.json. The static panel owns param[0] Energy Regen.
export function 漪澜浮录(rank: number) {
  const value = [0.032, 0.04, 0.048, 0.056, 0.064][rank - 1];
  if (value === undefined || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  return {
    id: 21050015,
    source: '漪澜浮录',
    version: '1',
    dataVersion: '3.8',
    rank,
    hitTypes: ['basic'],
    stat: 'basicBonus',
    value,
    max: 5,
    seconds: 8,
    interval: 0.5,
  } as const;
}
