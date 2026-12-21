// Nanoka 3.8 zh/echo/6000221.json.
export function 天傀劫煞(level: number) {
  const multiplier = [22500, 27000, 31500, 36000, 40500][level - 1];
  if (multiplier === undefined) throw new RangeError('echo_level');
  return {
    id: 6000221,
    source: '天傀劫煞',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'aero',
    multiplier: multiplier / 10000,
    energy: 562,
    damageId: 28004401,
    lead: [{ stat: 'aeroBonus', value: 0.1 }],
    charges: 1,
    max: 1,
    recharge: 25,
    effects: [
      {
        key: '天傀劫煞·集谐',
        trigger: ['applyTuneShift'],
        appliedTuneShift: '集谐·偏移',
        stat: 'aeroBonus',
        value: 0.1,
        seconds: 15,
      },
    ],
  } as const;
}
