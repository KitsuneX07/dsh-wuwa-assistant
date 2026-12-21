// Nanoka 3.8 zh/echo/6000223.json.
export function 解形煞(level: number) {
  const rate = [15200, 18240, 21280, 24320, 27360][level - 1];
  if (rate === undefined) throw new RangeError('echo_level');
  return {
    id: 6000223,
    source: '解形煞',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'fusion',
    lead: [{ stat: 'energyRegen', value: 0.1 }],
    charges: 1,
    max: 1,
    recharge: 20,
    damageId: 20015301,
    multiplier: rate / 10000,
    energy: 380,
  } as const;
}
