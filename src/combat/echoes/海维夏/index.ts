// Nanoka 3.8 zh/echo/6000189.json. No separate lead-only stat.
export function 海维夏(level: number) {
  const multiplier = [1520, 1824, 2128, 2432, 2736][level - 1];
  if (multiplier === undefined) throw new RangeError('echo_level');
  const hit = { damageId: 28003601, energy: 3, multiplier: multiplier / 10000 };
  return {
    ...hit,
    id: 6000189,
    source: '海维夏',
    version: '1',
    dataVersion: '3.8',
    level,
    lead: [],
    element: 'spectro',
    charges: 1,
    max: 1,
    recharge: 20,
    seconds: 15,
    transfer: { source: '海维夏', stat: 'damageBonus', value: 0.1, seconds: 15 },
    additionalHits: Array.from({ length: 9 }, () => hit),
  } as const;
}
