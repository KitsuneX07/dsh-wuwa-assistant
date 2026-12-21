// Nanoka 3.8 zh/echo/6000199.json.
export function 共鸣回响鸣式虚造神型(level: number) {
  const rate = [1216, 1459, 1702, 1945, 2188][level - 1];
  const finish = [9120, 10944, 12768, 14592, 16416][level - 1];
  if (rate === undefined || finish === undefined) throw new RangeError('echo_level');
  const hit = { damageId: 28003901, multiplier: rate / 10000, energy: 12 };
  return {
    ...hit,
    id: 6000199,
    source: '共鸣回响·鸣式·虚造神型',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'glacio',
    lead: [
      { stat: 'glacioBonus', value: 0.12 },
      { stat: 'liberationBonus', value: 0.12 },
    ],
    additionalHits: [hit, hit, hit, hit, { damageId: 28003902, multiplier: finish / 10000, energy: 136 }],
    charges: 1,
    max: 1,
    recharge: 20,
  } as const;
}
