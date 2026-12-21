// Nanoka 3.8 zh/echo/6000191.json.
export function 辛吉勒姆(level: number, character: number) {
  const first = [3800, 4560, 5320, 6080, 6840][level - 1];
  const second = [11400, 13680, 15960, 18240, 20520][level - 1];
  if (first === undefined || second === undefined) throw new RangeError('echo_level');
  return {
    id: 6000191,
    source: '辛吉勒姆',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'fusion',
    damageId: 28003701,
    multiplier: first / 10000,
    energy: 23,
    additionalHits: [{ damageId: 28003702, multiplier: second / 10000, energy: 213 }],
    charges: 1,
    max: 1,
    recharge: 20,
    lead: character === 1210 ? [{ stat: 'liberationBonus' as const, value: 0.25 }] : [],
  } as const;
}
