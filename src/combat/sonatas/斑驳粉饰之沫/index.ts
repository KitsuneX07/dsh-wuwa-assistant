// Nanoka 3.8 zh/sonata.json. The two-piece Fusion bonus belongs to the panel.
export function 斑驳粉饰之沫(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 28,
    source: '斑驳粉饰之沫',
    pieces,
    version: '1',
    dataVersion: '3.8',
    effects: [
      {
        trigger: ['applyNegativeStatus'],
        appliedStatus: '聚爆效应',
        window: true,
        stat: 'fusionBonus',
        value: 0.1,
        seconds: 15,
        transferOnHandover: {
          preserveWindow: true,
          source: '斑驳粉饰之沫·延奏',
          stat: 'fusionBonus',
          value: 0.25,
          seconds: 15,
        },
      },
    ],
  } as const;
}
