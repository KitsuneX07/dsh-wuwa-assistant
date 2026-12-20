// Nanoka 3.8 zh/echo/390080007.json. The hit table retains the skill's unrounded rates.
export function 燎照之骑(level: number) {
  const first = [15150, 17422, 19695, 21967, 24240][level - 1];
  const later = [17675, 20326, 22977, 25628, 28280][level - 1];
  if (first === undefined || later === undefined) throw new RangeError('echo_level');
  const slash = { energy: 441, multiplier: later / 10000 };
  return {
    id: 390080007,
    source: '燎照之骑',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'fusion',
    charges: 1,
    max: 1,
    recharge: 20,
    lead: [],
    damageId: 28000201,
    energy: 378,
    multiplier: first / 10000,
    additionalHits: [
      { ...slash, damageId: 28000202 },
      { ...slash, damageId: 28000203 },
    ],
    hold: { replace: true, max: 1, repeat: { ...slash, damageId: 28000266 } },
    buffsAfterCombo: [
      { source: '燎照之骑', stat: 'fusionBonus', value: 0.12, seconds: 15, scope: 'self' },
      { source: '燎照之骑', stat: 'basicBonus', value: 0.12, seconds: 15, scope: 'self' },
    ],
  } as const;
}
