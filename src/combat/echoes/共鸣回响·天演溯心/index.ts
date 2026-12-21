// Nanoka 3.8 zh/echo/6000225.json. Wearer-specific hit sequence.
export function 共鸣回响天演溯心(level: number, character: number) {
  const xin = character === 1311;
  const first = (xin ? [456, 547, 638, 729, 820] : [1520, 1824, 2128, 2432, 2736])[level - 1];
  const last = (xin ? [12920, 15504, 18088, 20672, 23256] : [9120, 10944, 12768, 14592, 16416])[level - 1];
  if (first === undefined || last === undefined) throw new RangeError('echo_level');
  const hit = { damageId: xin ? 280045010 : 280045012, multiplier: first / 10000, energy: xin ? 11 : 38 };
  return {
    id: 6000225,
    source: '共鸣回响·天演溯心',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'electro',
    lead: [{ stat: 'electroBonus', value: 0.1 }],
    charges: 1,
    max: 1,
    recharge: 20,
    ...hit,
    additionalHits: [
      ...Array.from({ length: xin ? 4 : 3 }, () => ({ ...hit })),
      { damageId: xin ? 280045011 : 280045013, multiplier: last / 10000, energy: xin ? 323 : 228 },
    ],
    effects: [
      {
        key: '天演溯心·追加导电',
        trigger: ['applyNegativeStatus', 'gainUnison', 'respondUnison'],
        appliedStatus: '电磁效应',
        stat: 'electroBonus',
        value: 0.1,
        seconds: 30,
      },
    ],
  } as const;
}
