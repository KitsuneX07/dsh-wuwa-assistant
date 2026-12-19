// Nanoka 3.8 zh/weapon/21020045.json. The static panel owns param[0] ATK.
export function 镭射切变(rank: number) {
  const value = [0.24, 0.27, 0.3, 0.33, 0.36][rank - 1];
  if (value === undefined || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  return {
    id: 21020045,
    source: '镭射切变',
    version: '1',
    dataVersion: '3.8',
    rank,
    onDamage: true,
    targetState: '集谐·干涉',
    stat: 'resonanceSkillBonus',
    value,
    max: 1,
    seconds: 3,
  } as const;
}
