// Nanoka 3.8 zh/weapon/21050076.json. Permanent ATK belongs to the panel.
export function 赝作的矮星(rank: number) {
  const liberation = [0.36, 0.45, 0.54, 0.63, 0.72][rank - 1];
  const attack = [0.24, 0.3, 0.36, 0.42, 0.48][rank - 1];
  if (liberation === undefined || attack === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21050076,
    rank,
    source: '赝作的矮星',
    version: '1',
    dataVersion: '3.8',
    trigger: ['applyNegativeStatus', 'applyTuneShift'],
    appliedStatus: '聚爆效应',
    appliedTuneShift: '集谐·偏移',
    stat: 'liberationBonus',
    value: liberation,
    seconds: 5,
    atMaxStatusBuff: { source: '赝作的矮星·攻击', stat: 'attackPercent', value: attack, seconds: 15 },
  } as const;
}
