// Nanoka 3.8 zh/weapon/21050024.json param[0..2]
export function 奇幻变奏(rank: number) {
  const amount = [8, 10, 12, 14, 16][rank - 1];
  if (!amount || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  return {
    version: '1',
    id: 21050024,
    dataVersion: '3.8',
    source: '奇幻变奏',
    rank,
    trigger: ['resonanceSkill'],
    resource: 'concerto',
    amount,
    seconds: 20,
  } as const;
}
