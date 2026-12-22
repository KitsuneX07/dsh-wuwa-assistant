// Nanoka 3.8 zh/sonata.json. The two-piece Electro bonus belongs to the panel.
export function 镜影流电之瞬(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 37,
    source: '镜影流电之瞬',
    pieces,
    version: '1',
    dataVersion: '3.8',
    effects: [
      {
        trigger: ['applyNegativeStatus'],
        appliedStatus: '电磁效应',
        window: true,
        stat: 'electroBonus',
        value: 0.1,
        seconds: 15,
        transferOnHandover: {
          preserveWindow: true,
          source: '镜影流电之瞬·延奏',
          stat: 'electroBonus',
          value: 0.25,
          seconds: 15,
        },
      },
    ],
  } as const;
}
