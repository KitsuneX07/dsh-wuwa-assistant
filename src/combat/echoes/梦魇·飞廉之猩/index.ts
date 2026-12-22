// Nanoka 3.8 zh/echo/6000086.json; full contact of the summoned tree.
export function 梦魇飞廉之猩(level: number) {
  const multiplier = [9120, 10944, 12768, 14592, 16416][level - 1];
  const repeat = [1216, 1459, 1702, 1945, 2188][level - 1];
  if (multiplier === undefined || repeat === undefined) throw new RangeError('echo_level');
  return {
    id: 6000086,
    source: '梦魇·飞廉之猩',
    level,
    version: '1',
    dataVersion: '3.8',
    element: 'aero',
    damageId: 28001801,
    energy: 228,
    multiplier: multiplier / 10000,
    additionalHits: Array.from({ length: 5 }, () => ({ damageId: 28001802, energy: 30, multiplier: repeat / 10000 })),
    lead: [
      { stat: 'aeroBonus', value: 0.12 },
      { stat: 'heavyBonus', value: 0.12 },
    ],
    charges: 1,
    max: 1,
    recharge: 20,
  } as const;
}
