// Nanoka 3.8 zh/weapon/21010066.json. Permanent DEF is reconstructed in the panel.
export function 宙算仪轨(rank: number) {
  const bonus = [0.2, 0.25, 0.3, 0.35, 0.4][rank - 1];
  if (bonus === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21010066,
    rank,
    source: '宙算仪轨',
    version: '1',
    dataVersion: '3.8',
    onHeal: { source: '宙算仪轨', stat: 'critDamage', value: bonus, seconds: 4, scope: 'team', uniqueTeam: true },
  } as const;
}
