// Nanoka 3.8 set 26. The two-piece bonus belongs to the panel.
export function 流金溯真之式(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 26,
    source: '流金溯真之式',
    version: '1',
    dataVersion: '3.8',
    pieces,
    hitTypes: ['basic'],
    stat: 'spectroBonus',
    value: 0.1,
    max: 3,
    seconds: 5,
    atMaxOnCast: { input: 'liberation', stat: 'basicBonus', value: 0.4 },
  } as const;
}
