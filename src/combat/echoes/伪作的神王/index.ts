// Nanoka 3.8 zh/echo/6000121.json, four active hits and one automatic Intro hit.
export function 伪作的神王(level: number) {
  const rate = [3075, 3690, 4305, 4920, 5535][level - 1];
  const intro = [22500, 27000, 31500, 36000, 40500][level - 1];
  if (rate === undefined || intro === undefined) throw new RangeError('echo_level');
  const hit = { damageId: 28003101, multiplier: rate / 10000, energy: 76 };
  return {
    ...hit,
    id: 6000121,
    source: '伪作的神王',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'electro',
    lead: [
      { stat: 'electroBonus', value: 0.12 },
      { stat: 'heavyBonus', value: 0.12 },
    ],
    additionalHits: [hit, hit, hit],
    introHit: { damageId: 28003102, multiplier: intro / 10000, energy: 0 },
    charges: 2,
    max: 2,
    recharge: 8,
  } as const;
}
