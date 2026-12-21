// Nanoka 3.8 set 29. The two-piece Aero bonus belongs to the panel.
export function 听唤语义之愿(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 29,
    source: '听唤语义之愿',
    pieces,
    version: '1',
    dataVersion: '3.8',
    effects: [
      { hitTypes: ['echo'], window: true, stat: 'aeroBonus', value: 0.15, seconds: 5 },
      {
        key: '听唤语义之愿·声骸',
        passive: true,
        requiresWindow: '听唤语义之愿',
        appliesTo: 'echo',
        stat: 'critRate',
        value: 0.2,
      },
    ],
  } as const;
}
