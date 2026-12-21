// Nanoka 3.8 zh/echo/6000216.json.
export function 封庭械囿(level: number) {
  const multiplier = [13200, 15840, 18480, 21120, 23760][level - 1];
  if (multiplier === undefined) throw new RangeError('echo_level');
  return {
    id: 6000216,
    source: '封庭械囿',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'glacio',
    multiplier: multiplier / 10000,
    energy: 330,
    damageId: 20014901,
    lead: [{ stat: 'healingBonus', value: 0.1 }],
    charges: 1,
    max: 1,
    recharge: 20,
  } as const;
}
