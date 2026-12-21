// Nanoka 3.8 zh/weapon/21020086.json. Static attack belongs to the panel.
export function 灼霜(rank: number) {
  const glacio = [0.28, 0.35, 0.42, 0.49, 0.56][rank - 1];
  const defense = [0.1, 0.125, 0.15, 0.175, 0.2][rank - 1];
  const chafe = [0.2, 0.25, 0.3, 0.35, 0.4][rank - 1];
  if (glacio === undefined || defense === undefined || chafe === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21020086,
    source: '灼霜',
    version: '1',
    dataVersion: '3.8',
    rank,
    effects: [
      {
        key: '再无我',
        trigger: ['applyNegativeStatus'],
        appliedStatus: '霜渐效应',
        window: true,
        seconds: 6,
        interval: 0.1,
        stat: 'glacioAmplification',
        value: glacio,
      },
      {
        key: '再无我·解放',
        passive: true,
        requiresWindow: '再无我',
        appliesTo: 'liberation',
        stat: 'defenseIgnore',
        value: defense,
      },
      {
        key: '再无我·霜渐',
        passive: true,
        requiresWindow: '再无我',
        activeOnly: true,
        stat: 'glacioChafeAmplification',
        value: chafe,
      },
    ],
  } as const;
}
