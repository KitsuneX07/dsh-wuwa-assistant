// Nanoka 3.8 zh/echo/6000201.json. Wearer-specific versions.
export function 共鸣回响梦魇亚当重锤(level: number, character = 1511) {
  if (character !== 1511 && character !== 1308) {
    const rate = [570, 684, 798, 912, 1026][level - 1];
    if (rate === undefined) throw new RangeError('echo_level');
    const hit = { damageId: 28004103, multiplier: rate / 10000, energy: 14 };
    return {
      id: 6000201,
      source: '共鸣回响·梦魇亚当·重锤',
      version: '1',
      dataVersion: '3.8',
      level,
      physical: true,
      lead: [],
      charges: 1,
      max: 1,
      recharge: 20,
      ...hit,
      additionalHits: Array(15).fill(hit),
    } as const;
  }
  const rebecca = character === 1308;
  const rate = (rebecca ? [950, 1140, 1330, 1520, 1710] : [15200, 18240, 21280, 24320, 27360])[level - 1];
  if (rate === undefined) throw new RangeError('echo_level');
  return {
    id: 6000201,
    source: '共鸣回响·梦魇亚当·重锤',
    version: '1',
    dataVersion: '3.8',
    level,
    element: rebecca ? ('electro' as const) : ('spectro' as const),
    lead: [{ stat: 'critRate', value: 0.15 }],
    charges: 1,
    max: 1,
    recharge: 20,
    damageId: rebecca ? 28004102 : 28004101,
    multiplier: rate / 10000,
    energy: rebecca ? 23 : 380,
    ...(rebecca && {
      additionalHits: Array.from({ length: 15 }, () => ({ damageId: 28004102, multiplier: rate / 10000, energy: 23 })),
    }),
  } as const;
}
