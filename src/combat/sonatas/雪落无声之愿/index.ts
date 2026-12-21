// Nanoka 3.8 set 30. The two-piece bonus belongs to the panel.
export function 雪落无声之愿(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 30,
    source: '雪落无声之愿',
    pieces,
    version: '1',
    dataVersion: '3.8',
    effects: [
      {
        key: '雪落无声之愿·冷凝',
        trigger: ['applyNegativeStatus'],
        appliedStatus: '霜渐效应',
        stat: 'glacioBonus',
        value: 0.1,
        seconds: 15,
      },
      {
        key: '落雪',
        trigger: ['applyNegativeStatus'],
        appliedStatus: '霜渐效应',
        window: true,
        seconds: 15,
        interval: 25,
        transferOnHandover: { source: '落雪', stat: 'glacioBonus', value: 0.25, seconds: 15 },
      },
      {
        key: '落雪·暴击',
        hitTypes: ['liberation'],
        consumeWindow: '落雪',
        stat: 'critRate',
        value: 0.25,
        seconds: 6,
        extend: { damageType: 'liberation', seconds: 4, max: 6, interval: { group: '落雪·延长', seconds: 0.5 } },
      },
    ],
  } as const;
}
