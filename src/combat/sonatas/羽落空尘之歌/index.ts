// Nanoka 3.8 set 33. The two-piece Energy Regen belongs to the panel.
export function 羽落空尘之歌(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 33,
    source: '羽落空尘之歌',
    version: '1',
    dataVersion: '3.8',
    pieces,
    effects: [
      {
        key: '玄翎之羽',
        trigger: ['applyNegativeStatus'],
        appliedStatus: '虚湮效应',
        stats: [
          { stat: 'critRate', value: 0.2 },
          { stat: 'heavyBonus', value: 0.35 },
        ],
        seconds: 15,
      },
      {
        key: '重明之羽',
        trigger: ['applyNegativeStatus'],
        appliedStatus: '霜渐效应',
        seconds: 10,
        onTriggerBuffs: [
          {
            source: '重明之羽',
            scope: 'team',
            stat: 'attackPercent',
            value: 0.1,
            scaleByEnergyRegen: { cap: 0.25 },
            seconds: 10,
          },
        ],
      },
    ],
  } as const;
}
