// Nanoka 3.8 zh/weapon/21050045.json. The static panel owns param[0] ATK.
export function 玻色星仪(rank: number) {
  const value = [0.12, 0.135, 0.15, 0.165, 0.18][rank - 1];
  if (value === undefined || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  return {
    id: 21050045,
    source: '玻色星仪',
    version: '1',
    dataVersion: '3.8',
    rank,
    teamTuneBreak: true,
    stats: [
      { stat: 'attackPercent', value },
      { stat: 'basicBonus', value },
    ],
    max: 1,
    seconds: 14,
  } as const;
}
