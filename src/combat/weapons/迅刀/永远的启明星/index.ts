// Nanoka 3.8 zh/weapon/21020076.json. The static all-element bonus belongs to the panel.
export function 永远的启明星(rank: number) {
  const defense = [0.32, 0.4, 0.48, 0.56, 0.64][rank - 1];
  const resistance = [0.1, 0.15, 0.2, 0.25, 0.3][rank - 1];
  if (defense === undefined || resistance === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21020076,
    source: '永远的启明星',
    version: '1',
    dataVersion: '3.8',
    rank,
    effects: [
      {
        trigger: ['applyTuneShift', 'applyNegativeStatus'],
        appliedTuneShift: '震谐·偏移',
        appliedStatus: '聚爆效应',
        appliesTo: 'liberation',
        stats: [
          { stat: 'defenseIgnore', value: defense },
          { stat: 'fusionResistance', value: -resistance },
        ],
        max: 1,
        seconds: 8,
      },
    ],
  } as const;
}
