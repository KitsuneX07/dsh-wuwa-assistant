// Nanoka 3.8 zh/sonata.json. The panel owns the two-piece Fusion bonus.
export function 长路启航之星(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 27,
    pieces,
    version: '1',
    dataVersion: '3.8',
    source: '长路启航之星',
    effects: [
      {
        trigger: ['applyTuneShift', 'applyNegativeStatus'],
        appliedTuneShift: '震谐·偏移',
        appliedStatus: '聚爆效应',
        stats: [
          { stat: 'critRate', value: 0.2 },
          { stat: 'fusionBonus', value: 0.2 },
        ],
        max: 1,
        seconds: 8,
      },
    ],
  } as const;
}
