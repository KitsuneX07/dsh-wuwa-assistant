// Nanoka 3.8 zh/sonata.json set 11. The panel owns the two-piece Spectro bonus.
export function 此间永驻之光(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 11,
    source: '此间永驻之光',
    version: '1',
    dataVersion: '3.8',
    pieces,
    effects: [
      { key: '此间永驻之光·暴击', trigger: ['applyFrazzle', 'applyEmber'], stat: 'critRate', value: 0.2, seconds: 15 },
      {
        key: '此间永驻之光·衍射',
        onDamage: true,
        minFrazzleStacks: 10,
        includeEmbers: true,
        stat: 'spectroBonus',
        value: 0.15,
        seconds: 15,
      },
    ],
  } as const;
}
