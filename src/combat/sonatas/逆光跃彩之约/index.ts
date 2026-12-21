// Nanoka 3.8 zh/sonata.json. The panel owns the two-piece Spectro bonus.
export function 逆光跃彩之约(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 24,
    pieces,
    version: '1',
    dataVersion: '3.8',
    source: '逆光跃彩之约',
    transfer: {
      source: '逆光跃彩之约',
      stat: 'attackPercent',
      value: 0.15,
      recipientTuneBoost: { perPoint: 0.003, cap: 0.15 },
      seconds: 15,
      untilSwap: true,
    },
  } as const;
}
