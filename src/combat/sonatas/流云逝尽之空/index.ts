// Nanoka 3.8 zh/sonata.json set 16. The two-piece bonus belongs to the panel.
export function 流云逝尽之空(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 16,
    source: '流云逝尽之空',
    version: '1',
    dataVersion: '3.8',
    pieces,
    effects: [
      {
        trigger: ['applyErosion'],
        onTriggerBuffs: [
          { source: '流云逝尽之空', stat: 'aeroBonus', value: 0.15, scope: 'team', seconds: 20, uniqueTeam: true },
          {
            source: '流云逝尽之空·自身',
            stat: 'aeroBonus',
            value: 0.15,
            scope: 'self',
            seconds: 20,
            untilState: '流云逝尽之空',
          },
        ],
      },
    ],
  } as const;
}
