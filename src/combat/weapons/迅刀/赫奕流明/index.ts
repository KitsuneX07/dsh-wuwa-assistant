// Nanoka 3.8 zh/weapon/21020016.json. The static panel applies param[0].
export function 赫奕流明(rank: number) {
  const value = [0.04, 0.05, 0.06, 0.07, 0.08][rank - 1];
  if (value === undefined || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  return {
    id: 21020016,
    rank,
    source: '赫奕流明',
    version: '1',
    dataVersion: '3.8',
    key: '灼羽',
    trigger: ['resonanceSkill'],
    castStacks: 5,
    onDamage: true,
    interval: 0.5,
    stat: 'resonanceSkillBonus',
    value,
    max: 14,
    fullStackSeconds: 12,
  } as const;
}
