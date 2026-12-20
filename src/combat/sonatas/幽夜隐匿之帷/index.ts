// Nanoka 3.8 zh/sonata.json set 12. The panel owns the two-piece Havoc bonus.
export function 幽夜隐匿之帷(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 12,
    source: '幽夜隐匿之帷',
    version: '1',
    dataVersion: '3.8',
    pieces,
    outro: { element: 'havoc', attackMultiplier: 4.8 },
    transfer: { source: '幽夜隐匿之帷', stat: 'havocBonus', value: 0.15, seconds: 15 },
  } as const;
}
