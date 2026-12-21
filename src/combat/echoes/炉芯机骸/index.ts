// Nanoka 3.8 zh/echo/6000190.json.
export function 炉芯机骸(level: number) {
  const multiplier = [1.95, 2.34, 2.73, 3.12, 3.51][level - 1];
  if (multiplier === undefined) throw new RangeError('echo_level');
  return {
    id: 6000190,
    source: '炉芯机骸',
    version: '1',
    dataVersion: '3.8',
    level,
    damageId: 28003401,
    multiplier,
    energy: 487,
    element: 'fusion',
    airborne: true,
    endsAirborne: false,
    lead: [{ stat: 'energyRegen', value: 0.1 }],
    charges: 1,
    max: 1,
    recharge: 20,
  } as const;
}
