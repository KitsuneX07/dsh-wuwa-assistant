// Nanoka 3.8 zh/weapon/21030015.json. The static panel owns param[0] Energy Regen.
// The outro bonus is transferred to the next resonator entering through team intro handover.
export function 停驻之烟(rank: number) {
  const value = [0.1, 0.125, 0.15, 0.175, 0.2][rank - 1];
  if (value === undefined || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  return {
    id: 21030015,
    source: '停驻之烟',
    version: '1',
    dataVersion: '3.8',
    rank,
    transfer: { source: '停驻之烟', stat: 'attackPercent', value, seconds: 14 },
  } as const;
}
