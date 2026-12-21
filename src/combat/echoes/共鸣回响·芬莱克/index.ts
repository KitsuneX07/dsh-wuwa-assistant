// Nanoka 3.8 zh/echo/6000116.json.
export function 共鸣回响芬莱克(level: number) {
  const rate = [15200, 18240, 21280, 24320, 27360][level - 1];
  if (rate === undefined) throw new RangeError('echo_level');
  return {
    id: 6000116,
    source: '共鸣回响·芬莱克',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'aero',
    damageId: 28003001,
    multiplier: rate / 10000,
    energy: 380,
    lead: [
      { stat: 'aeroBonus', value: 0.12 },
      { stat: 'heavyBonus', value: 0.12 },
    ],
    charges: 1,
    max: 1,
    recharge: 20,
  } as const;
}
