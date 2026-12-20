// Nanoka 3.8 zh/weapon/21010026.json. The panel owns the unconditional all-element bonus.
export function 时和岁稔(rank: number) {
  const value = [0.24, 0.3, 0.36, 0.42, 0.48][rank - 1];
  if (value === undefined || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  return {
    id: 21010026,
    source: '时和岁稔',
    version: '1',
    dataVersion: '3.8',
    rank,
    effects: [
      { key: '岁蕴', trigger: ['intro'], stat: 'resonanceSkillBonus', value, seconds: 12 },
      { key: '福泽', trigger: ['resonanceSkill'], stat: 'resonanceSkillBonus', value, seconds: 12 },
    ],
  } as const;
}
