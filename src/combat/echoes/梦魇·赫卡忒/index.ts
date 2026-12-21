// Nanoka 3.8 zh/echo/6000115.json, damage ID 28002901, three identical hits.
export function 梦魇赫卡忒(level: number) {
  const rate = [8466, 10159, 11852, 13545, 15238][level - 1];
  if (rate === undefined) throw new RangeError('echo_level');
  const hit = { damageId: 28002901, multiplier: rate / 10000, energy: 105 };
  return {
    ...hit,
    id: 6000115,
    source: '梦魇·赫卡忒',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'havoc',
    lead: [
      { stat: 'havocBonus', value: 0.12 },
      { stat: 'echoBonus', value: 0.2 },
    ],
    additionalHits: [hit, hit],
    charges: 1,
    max: 1,
    recharge: 25,
  } as const;
}
