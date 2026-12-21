// Nanoka 3.8 zh/sonata.json, 21.
export function 息界同调之律(pieces: number) {
  if (pieces < 3) return;
  return {
    id: 21,
    source: '息界同调之律',
    version: '1',
    dataVersion: '3.8',
    pieces,
    effects: [
      {
        key: '息界同调之律·重击',
        trigger: ['echoCast'],
        stat: 'heavyBonus',
        value: 0.3,
        seconds: 4,
      },
      {
        key: '息界同调之律·全队声骸',
        trigger: ['echoCast'],
        distinctCasts: 'refreshAtMax',
        max: 4,
        seconds: 30,
        onTriggerBuffs: [
          { source: '息界同调之律·全队声骸', stat: 'echoBonus', value: 0.04, maxStacks: 4, seconds: 30, scope: 'team' },
        ],
      },
    ],
  } as const;
}
