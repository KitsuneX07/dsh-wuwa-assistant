// Nanoka 3.8 zh/weapon/21010015.json. The static panel owns param[0] Energy Regen.
export function 浩境粼光(rank: number) {
  const value = [0.07, 0.0875, 0.105, 0.1225, 0.14][rank - 1];
  if (value === undefined || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  return {
    id: 21010015,
    source: '浩境粼光',
    version: '1',
    dataVersion: '3.8',
    rank,
    trigger: ['resonanceSkill'],
    stat: 'liberationBonus',
    value,
    max: 3,
    seconds: 12,
  } as const;
}
