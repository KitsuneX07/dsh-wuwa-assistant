// The two-piece energy regen is included in the prepared panel.
export function 轻云出月(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 8,
    pieces,
    version: '1',
    dataVersion: '3.8',
    source: '轻云出月',
    transfer: { source: '轻云出月', stat: 'attackPercent', value: 0.225, seconds: 15 },
  } as const;
}
