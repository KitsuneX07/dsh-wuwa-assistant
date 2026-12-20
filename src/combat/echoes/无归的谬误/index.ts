// Nanoka 3.8 zh/echo/6000060.json skill.damage. Use rate_lv before description rounding.
export function 无归的谬误(level: number) {
  if (!Number.isInteger(level) || level < 1 || level > 5) throw new RangeError('echo_level');
  const hit = (damageId: number, energy: number, rates: number[]) => ({
    damageId,
    energy,
    multiplier: rates[level - 1] / 10000,
  });
  return {
    version: '1',
    id: 6000060,
    source: '无归的谬误',
    dataVersion: '3.8',
    level,
    charges: 1,
    max: 1,
    recharge: 20,
    lead: [],
    attribute: 'maxHp',
    airborne: true,
    element: 'spectro',
    ...hit(280013010, 304, [991, 1139, 1288, 1436, 1585]),
    hold: {
      repeat: hit(280013020, 30, [99, 113, 128, 143, 158]),
      finish: hit(280013030, 380, [1239, 1424, 1610, 1796, 1982]),
    },
    buffs: [
      { source: '无归的谬误', scope: 'team', stat: 'attackPercent', value: 0.1, seconds: 20 },
      { source: '无归的谬误', scope: 'self', stat: 'energyRegen', value: 0.1, seconds: 20 },
    ],
  } as const;
}
