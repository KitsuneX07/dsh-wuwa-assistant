// Nanoka 3.8 zh/echo/6000085.json.
export function 赫卡忒(level: number) {
  const rate = [2533, 3040, 3546, 4053, 4559][level - 1];
  if (rate === undefined) throw new RangeError('echo_level');
  const hit = { damageId: 28001601, multiplier: rate / 10000, energy: 63 };
  return {
    ...hit,
    id: 6000085,
    source: '赫卡忒',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'havoc',
    lead: [],
    coordinatedBonus: 0.4,
    charges: 1,
    max: 1,
    recharge: 20,
    // One sweep models one contact per servant. Supply holdHits for a recorded total.
    additionalHits: [hit, hit],
    hold: { repeat: hit, min: 0, replace: true },
  } as const;
}
