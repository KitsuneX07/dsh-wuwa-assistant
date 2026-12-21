// Nanoka 3.8 zh/weapon/21030056.json. Permanent ATK belongs to the panel.
export function 蜃影(rank: number) {
  const spectro = [0.2, 0.25, 0.3, 0.35, 0.4][rank - 1];
  const heavy = [0.3, 0.375, 0.45, 0.525, 0.6][rank - 1];
  const ignore = [0.1, 0.125, 0.15, 0.175, 0.2][rank - 1];
  if (spectro === undefined || heavy === undefined || ignore === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21030056,
    rank,
    source: '蜃影',
    version: '1',
    dataVersion: '3.8',
    effects: [
      { key: '蜃影·衍射', trigger: ['resonanceSkill'], stat: 'spectroBonus', value: spectro, max: 2, seconds: 14 },
      {
        key: '蜃影·骇破',
        trigger: ['applyTuneShift'],
        appliedTuneShift: '骇破·偏移',
        appliesTo: 'heavy',
        stats: [
          { stat: 'amplification', value: heavy },
          { stat: 'defenseIgnore', value: ignore },
        ],
        seconds: 14,
      },
    ],
  } as const;
}
