// Nanoka 3.8 zh/echo/6000192.json.
export function 无铭探索者(level: number) {
  const rate = [15200, 18240, 21280, 24320, 27360][level - 1];
  if (rate === undefined) throw new RangeError('echo_level');
  return {
    id: 6000192,
    source: '无铭探索者',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'aero',
    lead: [
      { stat: 'aeroBonus', value: 0.12 },
      { stat: 'echoBonus', value: 0.2 },
    ],
    charges: 1,
    max: 1,
    recharge: 20,
    damageId: 28003801,
    multiplier: rate / 10000,
    energy: 380,
  } as const;
}
