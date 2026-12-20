// Nanoka 3.8 zh/sonata.json set 5. The panel owns the two-piece bonus.
export function 浮星祛暗(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 5,
    pieces,
    source: '浮星祛暗',
    version: '1',
    dataVersion: '3.8',
    trigger: ['intro'],
    stat: 'spectroBonus',
    value: 0.3,
    seconds: 15,
  } as const;
}
