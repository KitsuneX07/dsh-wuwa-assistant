// Nanoka 3.8 zh/sonata.json set 18. The two-piece bonus belongs to the panel.
export function 奔狼燎原之焰(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 18,
    source: '奔狼燎原之焰',
    version: '1',
    dataVersion: '3.8',
    pieces,
    effects: [
      {
        trigger: ['liberation'],
        onTriggerBuffs: [
          { source: '奔狼燎原之焰', scope: 'team', stat: 'fusionBonus', value: 0.15, seconds: 35, uniqueTeam: true },
          { source: '奔狼燎原之焰', scope: 'self', stat: 'liberationBonus', value: 0.2, seconds: 35 },
        ],
      },
    ],
  } as const;
}
