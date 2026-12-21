// Nanoka 3.8 zh/sonata.json, 22.
export function 焚羽猎魔之影(pieces: number) {
  if (pieces < 3) return;
  const heavy = '焚羽猎魔之影·重击暴击';
  const echo = '焚羽猎魔之影·声骸暴击';
  return {
    id: 22,
    source: '焚羽猎魔之影',
    version: '1',
    dataVersion: '3.8',
    pieces,
    effects: [
      { key: heavy, hitTypes: ['echo'], appliesTo: 'heavy', stat: 'critRate', value: 0.2, seconds: 6, window: true },
      { key: echo, hitTypes: ['heavy'], appliesTo: 'echo', stat: 'critRate', value: 0.2, seconds: 6, window: true },
      { key: '焚羽猎魔之影·热熔', passive: true, requiresWindow: [heavy, echo], stat: 'fusionBonus', value: 0.16 },
    ],
  } as const;
}
