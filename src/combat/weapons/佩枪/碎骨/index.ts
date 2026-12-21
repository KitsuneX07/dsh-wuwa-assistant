// Nanoka 3.8 zh/weapon/21030066.json. The permanent attack bonus belongs to the panel.
export function 碎骨(rank: number) {
  const intro = [0.24, 0.3, 0.36, 0.42, 0.48][rank - 1];
  const shift = [0.12, 0.15, 0.18, 0.21, 0.24][rank - 1];
  if (intro === undefined || shift === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21030066,
    source: '碎骨',
    rank,
    version: '1',
    dataVersion: '3.8',
    effects: [
      { key: '碎骨·变奏', trigger: ['intro'], stat: 'basicBonus', value: intro, seconds: 14 },
      {
        key: '碎骨·骇破',
        trigger: ['applyTuneShift'],
        appliedTuneShift: '骇破·偏移',
        stat: 'basicBonus',
        value: shift,
        seconds: 14,
        onTriggerBuffs: [
          { source: '碎骨·全队', scope: 'team', stat: 'attackPercent', value: intro, seconds: 30, uniqueTeam: true },
        ],
      },
    ],
  } as const;
}
