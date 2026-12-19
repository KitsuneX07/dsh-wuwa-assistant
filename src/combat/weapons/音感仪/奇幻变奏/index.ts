// Nanoka 3.8 zh/weapon/21050024.json. The static passive stays in the prepared panel.
// The conditional part only restored concerto energy, which the simulator no longer models, so this weapon
// contributes no combat effect here. Callers must not treat it as covering the panel's conditional effect.
export function 奇幻变奏(rank: number) {
  if (!Number.isInteger(rank) || rank < 1 || rank > 5) throw new RangeError('weapon_rank');
  return {
    version: '1',
    id: 21050024,
    dataVersion: '3.8',
    source: '奇幻变奏',
    rank,
  } as const;
}
