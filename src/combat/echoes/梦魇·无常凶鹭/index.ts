// Nanoka 3.8 zh/echo/6000087.json. Ten repetitions of one damage ID.
export function 梦魇无常凶鹭(level: number) {
  const rate = [2250, 2700, 3150, 3600, 4050][level - 1];
  if (rate === undefined) throw new RangeError('echo_level');
  const hit = { damageId: 28001901, multiplier: rate / 10000, energy: 56 };
  return {
    ...hit,
    id: 6000087,
    source: '梦魇·无常凶鹭',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'havoc',
    lead: [
      { stat: 'havocBonus', value: 0.12 },
      { stat: 'heavyBonus', value: 0.12, damageType: 'heavy' },
    ],
    additionalHits: Array.from({ length: 9 }, () => hit),
    charges: 1,
    max: 1,
    recharge: 25,
  } as const;
}
