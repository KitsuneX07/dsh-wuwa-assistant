// Nanoka 3.8 zh/sonata.json, 20.
export function 荣斗铸锋之冠(pieces: number) {
  if (pieces < 3) return;
  return {
    id: 20,
    source: '荣斗铸锋之冠',
    version: '1',
    dataVersion: '3.8',
    pieces,
    trigger: ['shield'],
    max: 5,
    seconds: 4,
    interval: 0.5,
    stats: [
      { stat: 'attackPercent', value: 0.06 },
      { stat: 'critDamage', value: 0.04 },
    ],
  } as const;
}
