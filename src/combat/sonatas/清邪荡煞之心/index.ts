// Nanoka 3.8 zh/sonata.json set 34. The panel owns the two-piece Aero bonus.
export function 清邪荡煞之心(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 34,
    source: '清邪荡煞之心',
    version: '1',
    dataVersion: '3.8',
    pieces,
    effects: [
      {
        trigger: ['applyTuneShift'],
        appliedTuneShift: '集谐·偏移',
        stats: [
          { stat: 'critDamage', value: 0.2 },
          { stat: 'aeroBonus', value: 0.3 },
        ],
        seconds: 15,
      },
    ],
  } as const;
}
