// Nanoka 3.8 zh/sonata.json, 13. The two-piece bonus comes from the panel.
export function 高天共奏之曲(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 13,
    source: '高天共奏之曲',
    version: '1',
    dataVersion: '3.8',
    pieces,
    coordinatedBonus: 0.8,
    coordinatedCritBuff: { source: '高天共奏之曲', stat: 'attackPercent', value: 0.2, scope: 'active', seconds: 4 },
  } as const;
}
