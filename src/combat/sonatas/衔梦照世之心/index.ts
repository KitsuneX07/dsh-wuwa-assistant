// Nanoka 3.8 zh/sonata.json set 36. Two-piece Electro bonus is in the panel.
export function 衔梦照世之心(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 36,
    source: '衔梦照世之心',
    version: '1',
    dataVersion: '3.8',
    pieces,
    effects: [
      {
        trigger: ['applyNegativeStatus', 'gainUnison', 'respondUnison'],
        appliedStatus: '电磁效应',
        stats: [
          { stat: 'critRate', value: 0.15 },
          { stat: 'electroBonus', value: 0.225 },
        ],
        seconds: 30,
      },
    ],
  } as const;
}
