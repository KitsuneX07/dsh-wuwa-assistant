// Nanoka 3.8 zh/weapon/21050016.json. The permanent elemental bonus comes from the panel.
export function 掣傀之手(rank: number) {
  const value = [0.12, 0.15, 0.18, 0.21, 0.24][rank - 1];
  if (value === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21050016,
    source: '掣傀之手',
    version: '1',
    dataVersion: '3.8',
    rank,
    hitType: 'resonanceSkill',
    value,
    offFieldBonus: value,
    max: 2,
    seconds: 5,
  } as const;
}
