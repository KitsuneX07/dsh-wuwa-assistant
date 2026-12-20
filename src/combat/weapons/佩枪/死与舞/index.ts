// Nanoka 3.8 zh/weapon/21030016.json. The panel owns the permanent attack bonus.
export function 死与舞(rank: number) {
  const value = [0.48, 0.6, 0.72, 0.84, 0.96][rank - 1];
  if (value === undefined || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  return {
    id: 21030016,
    source: '死与舞',
    version: '1',
    dataVersion: '3.8',
    rank,
    trigger: ['intro', 'liberation'],
    stat: 'resonanceSkillBonus',
    value,
    seconds: 5,
  } as const;
}
