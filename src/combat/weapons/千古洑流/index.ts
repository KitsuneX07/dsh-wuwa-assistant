// Nanoka 3.8 zh/weapon/21020015.json, param[1..3]. The static panel owns param[0].
export function 千古洑流(rank: number) {
  const value = [0.06, 0.075, 0.09, 0.105, 0.12][rank - 1];
  if (value === undefined || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  return {
    id: 21020015,
    rank,
    source: '千古洑流',
    version: '1',
    dataVersion: '3.8',
    trigger: ['resonanceSkill'],
    stat: 'attackPercent',
    value,
    max: 2,
    seconds: 10,
  } as const;
}
