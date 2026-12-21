// Nanoka 3.8 zh/sonata.json set 25. The two-piece healing bonus belongs to the panel.
export function 星构寻辉之环(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 25,
    source: '星构寻辉之环',
    version: '1',
    dataVersion: '3.8',
    pieces,
    onHeal: {
      source: '星构寻辉之环',
      stat: 'attackPercent',
      scope: 'team',
      value: 0.2,
      scaleByTuneProgressEfficiency: { cap: 0.25 },
      seconds: 4,
      uniqueTeam: true,
    },
  } as const;
}
