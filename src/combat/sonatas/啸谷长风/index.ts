// Nanoka 3.8 sonata 4. The panel owns the two-piece bonus.
export function 啸谷长风(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 4,
    source: '啸谷长风',
    pieces,
    version: '1',
    dataVersion: '3.8',
    trigger: ['intro'],
    stat: 'aeroBonus',
    value: 0.3,
    max: 1,
    seconds: 15,
  } as const;
}
