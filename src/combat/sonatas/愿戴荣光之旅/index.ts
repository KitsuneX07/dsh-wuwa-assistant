// Nanoka 3.8 set 17. The two-piece Aero bonus belongs to the panel.
export function 愿戴荣光之旅(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 17,
    source: '愿戴荣光之旅',
    version: '1',
    dataVersion: '3.8',
    pieces,
    effects: [
      {
        onDamage: true,
        targetState: '风蚀效应',
        stats: [
          { stat: 'critRate', value: 0.1 },
          { stat: 'aeroBonus', value: 0.3 },
        ],
        seconds: 10,
      },
    ],
  } as const;
}
