// Nanoka 3.8 zh/echo/6000160.json. All ten whirlpool hits and the finisher.
export function 海之女(level: number) {
  const small = [760, 912, 1064, 1216, 1368][level - 1];
  const large = [9120, 10944, 12768, 14592, 16416][level - 1];
  if (small === undefined || large === undefined) throw new RangeError('echo_level');
  const hit = { damageId: 28003201, multiplier: small / 10000, energy: 19 };
  return {
    ...hit,
    id: 6000160,
    source: '海之女',
    level,
    version: '1',
    dataVersion: '3.8',
    element: 'aero',
    lead: [
      { stat: 'aeroBonus', value: 0.12 },
      { stat: 'liberationBonus', value: 0.12 },
    ],
    additionalHits: [
      ...Array.from({ length: 9 }, () => hit),
      { damageId: 28003202, multiplier: large / 10000, energy: 228 },
    ],
    charges: 1,
    max: 1,
    recharge: 20,
  } as const;
}
