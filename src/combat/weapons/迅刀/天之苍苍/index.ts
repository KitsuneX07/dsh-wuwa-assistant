// Nanoka 3.8 zh/weapon/21020096.json. Permanent all-element bonus belongs to the panel.
export function 天之苍苍(rank: number) {
  const amplification = [0.36, 0.45, 0.54, 0.63, 0.72][rank - 1];
  const defense = [0.12, 0.15, 0.18, 0.21, 0.24][rank - 1];
  if (amplification === undefined || defense === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21020096,
    source: '天之苍苍',
    version: '1',
    dataVersion: '3.8',
    rank,
    effects: [
      {
        key: '千仞无枝',
        trigger: ['applyNegativeStatus'],
        appliedStatus: '虚湮效应',
        appliesTo: 'heavy',
        stat: 'heavyAmplification',
        value: amplification,
        seconds: 8,
        window: true,
      },
      {
        key: '千仞无枝·无视防御',
        requiresWindow: '千仞无枝',
        passive: true,
        appliesTo: 'heavy',
        stat: 'defenseIgnore',
        value: defense,
      },
    ],
  } as const;
}
