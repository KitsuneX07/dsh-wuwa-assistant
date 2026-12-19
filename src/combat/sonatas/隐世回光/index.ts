// Nanoka 3.8 zh/sonata.json set 7. The two-piece healing bonus is already in the panel.
export function 隐世回光(pieces: number) {
  if (pieces < 5) return;
  return {
    version: '1',
    id: 7,
    dataVersion: '3.8',
    source: '隐世回光',
    pieces,
    onHeal: { source: '隐世回光', scope: 'team', stat: 'attackPercent', value: 0.15, seconds: 30 },
  } as const;
}
