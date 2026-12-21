// Nanoka 3.8 zh/echo/6000217.json.
export function 万囮牢朽躯(level: number) {
  const opening = [567, 680, 793, 907, 1020][level - 1];
  const collision = [20, 24, 29, 33, 37][level - 1];
  if (opening === undefined || collision === undefined) throw new RangeError('echo_level');
  return {
    id: 6000217,
    source: '万囮牢·朽躯',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'fusion',
    attribute: 'maxHp',
    multiplier: opening / 10000,
    damageId: 28004201,
    energy: 380,
    additionalHits: Array.from({ length: 19 }, () => ({
      damageId: 28004202,
      energy: 0,
      multiplier: collision / 10000,
    })),
    lead: [
      { stat: 'fusionBonus', value: 0.12 },
      { stat: 'heavyBonus', value: 0.12 },
    ],
    charges: 1,
    max: 1,
    recharge: 20,
  } as const;
}
