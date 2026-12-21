// Nanoka 3.8 zh/sonata.json, 19.
export function 失序彼岸之梦(pieces: number) {
  if (pieces < 3) return;
  return {
    id: 19,
    source: '失序彼岸之梦',
    version: '1',
    dataVersion: '3.8',
    pieces,
    passive: true,
    zeroResonance: true,
    stats: [
      { stat: 'critRate', value: 0.2 },
      { stat: 'echoBonus', value: 0.35 },
    ],
  } as const;
}
