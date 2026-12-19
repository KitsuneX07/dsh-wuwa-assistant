// Nanoka 3.8 zh/weapon/21030045.json. The static panel owns param[0] ATK.
export function 相位涟漪(rank: number) {
  const value = [0.2, 0.225, 0.25, 0.275, 0.3][rank - 1];
  if (value === undefined || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  return {
    id: 21030045,
    source: '相位涟漪',
    version: '1',
    dataVersion: '3.8',
    rank,
    teamTuneBreak: true,
    stat: 'damageBonus',
    value,
    max: 1,
    seconds: 14,
  } as const;
}
