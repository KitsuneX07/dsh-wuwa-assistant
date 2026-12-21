// Nanoka 3.8 zh/weapon/21040056.json; unconditional ATK is in the panel.
export function 白昼之脊(rank: number) {
  const value = [0.2, 0.25, 0.3, 0.35, 0.4][rank - 1];
  if (value === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21040056,
    source: '白昼之脊',
    rank,
    version: '1',
    dataVersion: '3.8',
    effects: [
      { key: '白昼之脊·衍射', hitTypes: ['basic'], stat: 'spectroBonus', value, max: 1, seconds: 4 },
      {
        key: '白昼之脊·集谐',
        trigger: ['applyTuneShift'],
        appliedTuneShift: '集谐·偏移',
        appliesTo: 'basic',
        stats: [
          { stat: 'amplification', value },
          { stat: 'defenseIgnore', value: value / 2 },
        ],
        max: 1,
        seconds: 6,
      },
    ],
  } as const;
}
