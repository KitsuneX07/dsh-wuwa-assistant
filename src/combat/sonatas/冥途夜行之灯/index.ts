// Nanoka 3.8 zh/sonata.json, 35. The two-piece HP bonus belongs to the panel.
export function 冥途夜行之灯(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 35,
    source: '冥途夜行之灯',
    version: '1',
    dataVersion: '3.8',
    pieces,
    trigger: ['shield'],
    max: 4,
    seconds: 5,
    interval: 0.5,
    hitTiming: true,
    stat: 'critRate',
    value: 0.05,
    atMax: [{ stat: 'fusionBonus', value: 0.15 }],
  } as const;
}
