// Nanoka 3.8 zh/weapon/21050066.json. Permanent ATK is included in the panel.
export function 幽冥的忘忧章(rank: number) {
  const bonus = [0.32, 0.4, 0.48, 0.56, 0.64][rank - 1];
  if (bonus === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21050066,
    rank,
    source: '幽冥的忘忧章',
    version: '1',
    dataVersion: '3.8',
    hitTypes: ['echo'],
    seconds: 12,
    stats: [
      { stat: 'resonanceSkillBonus', value: bonus },
      { stat: 'echoAmplification', value: bonus },
      { stat: 'defenseIgnore', value: bonus / 4 },
    ],
  } as const;
}
