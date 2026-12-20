// Nanoka 3.8 zh/echo/390080005.json, skill.damage[28000301].
export function 鸣钟之龟(level: number) {
  const rate = [9120, 10488, 11856, 13224, 14592][level - 1];
  if (rate === undefined || !Number.isInteger(level)) throw new RangeError('echo_level');
  return {
    id: 390080005,
    source: '鸣钟之龟',
    version: '1',
    dataVersion: '3.8',
    level,
    attribute: 'defense',
    element: 'glacio',
    damageId: 28000301,
    energy: 455,
    multiplier: rate / 10000,
    lead: [],
    charges: 1,
    max: 1,
    recharge: 20,
    buffs: [{ source: '鸣钟之盾', scope: 'active', stat: 'damageBonus', value: 0.1, seconds: 15, hitsRemaining: 3 }],
  } as const;
}
