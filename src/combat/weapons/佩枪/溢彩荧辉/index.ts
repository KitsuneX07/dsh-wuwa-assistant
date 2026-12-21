// Nanoka 3.8 zh/weapon/21030046.json. Static ATK is reconstructed by the panel.
export function 溢彩荧辉(rank: number) {
  const basic = [0.36, 0.45, 0.54, 0.63, 0.72][rank - 1];
  const team = [0.08, 0.1, 0.12, 0.14, 0.16][rank - 1];
  if (basic === undefined || team === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21030046,
    source: '溢彩荧辉',
    version: '1',
    dataVersion: '3.8',
    rank,
    effects: [
      { trigger: ['intro'], hitTypes: ['basic'], stat: 'basicBonus', value: basic, max: 1, seconds: 4 },
      {
        trigger: ['applyTuneShift'],
        tuneShiftCast: 'basicAttack',
        onTriggerBuffs: [
          {
            source: '溢彩荧辉·全队',
            scope: 'team',
            stat: 'damageBonus',
            value: team,
            maxStacks: 3,
            seconds: 30,
            uniqueTeam: true,
          },
        ],
      },
    ],
  } as const;
}
