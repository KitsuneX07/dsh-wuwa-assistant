// Nanoka 3.8 zh/echo/6000167.json. Core damage uses the skill description, without a damage ID.
export function 共鸣回响鸣式利维亚坦(level: number) {
  const rate = [7280, 8736, 10192, 11648, 13104][level - 1];
  if (rate === undefined) throw new RangeError('echo_level');
  const hit = { damageId: 28003301, multiplier: rate / 10000, energy: 91 };
  return {
    ...hit,
    id: 6000167,
    source: '共鸣回响·鸣式·利维亚坦',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'havoc',
    lead: [
      { stat: 'havocBonus', value: 0.12 },
      { stat: 'liberationBonus', value: 0.12 },
    ],
    additionalHits: [hit],
    activeDamageHit: {
      state: '坍缩核心',
      count: 8,
      seconds: 15,
      interval: 0.5,
      multiplier: 0.2457,
      targetMultiplier: { state: '虚湮效应', multiplier: 2 },
    },
    charges: 1,
    max: 1,
    recharge: 25,
  } as const;
}
