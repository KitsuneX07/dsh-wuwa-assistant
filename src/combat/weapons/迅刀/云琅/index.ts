// Nanoka 3.8 zh/weapon/21020106.json. Permanent ATK belongs to the panel.
export function 云琅(rank: number) {
  const bonus = [0.112, 0.14, 0.168, 0.196, 0.224][rank - 1];
  const ignore = [0.1, 0.125, 0.15, 0.175, 0.2][rank - 1];
  if (bonus === undefined || ignore === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21020106,
    source: '云琅',
    version: '1',
    dataVersion: '3.8',
    rank,
    key: '却邪',
    trigger: ['applyTuneShift'],
    appliedTuneShift: '集谐·偏移',
    stat: 'aeroBonus',
    value: bonus,
    interval: 0.5,
    max: 5,
    seconds: 2,
    fullStackSeconds: 30,
    atMax: [{ stat: 'aeroDefenseIgnore', value: ignore }],
  } as const;
}
