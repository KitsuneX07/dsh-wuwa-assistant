// Nanoka 3.8 zh/sonata.json, 23.
export function 命理崩毁之弦(pieces: number) {
  if (pieces < 3) return;
  return {
    id: 23,
    source: '命理崩毁之弦',
    version: '1',
    dataVersion: '3.8',
    pieces,
    trigger: ['applyNegativeStatus'],
    appliedStatus: '虚湮效应',
    seconds: 5,
    stats: [
      { stat: 'attackPercent', value: 0.2 },
      { stat: 'liberationBonus', value: 0.3 },
    ],
  } as const;
}
