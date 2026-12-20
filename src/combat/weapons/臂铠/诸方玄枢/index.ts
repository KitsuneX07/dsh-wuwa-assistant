// Nanoka 3.8. The static panel applies the all-element bonus.
export function 诸方玄枢(rank: number) {
  const value = [0.48, 0.6, 0.72, 0.84, 0.96][rank - 1];
  if (value === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21040016,
    rank,
    source: '诸方玄枢',
    version: '1',
    dataVersion: '3.8',
    trigger: ['liberation'],
    stat: 'liberationBonus',
    value,
    max: 1,
    seconds: 8,
    extend: { trigger: 'resonanceSkill', seconds: 5, max: 3 },
  } as const;
}
