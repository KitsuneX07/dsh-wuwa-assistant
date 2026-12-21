// Nanoka 3.8 zh/weapon/21040066.json. The unconditional ATK is in the panel.
export function 昭日译注(rank: number) {
  const amplification = [0.32, 0.4, 0.48, 0.56, 0.64][rank - 1];
  const ignore = [0.1, 0.125, 0.15, 0.175, 0.2][rank - 1];
  if (amplification === undefined || ignore === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21040066,
    source: '昭日译注',
    rank,
    version: '1',
    dataVersion: '3.8',
    effects: [
      {
        key: '昭日译注·声骸',
        trigger: ['intro', 'echoCast'],
        stat: 'echoAmplification',
        value: amplification,
        seconds: 15,
      },
      { key: '昭日译注·气动', hitTypes: ['echo'], stat: 'aeroDefenseIgnore', value: ignore, seconds: 6 },
    ],
  } as const;
}
