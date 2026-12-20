// Nanoka 3.8 zh/echo/6000059.json. The continuous damage is attributed to the resonator.
export function 角(level: number) {
  if (!Number.isInteger(level) || level < 1 || level > 5) throw new RangeError('echo_level');
  const hit = (damageId: number, energy: number, rates: readonly number[]) => ({
    damageId,
    energy,
    multiplier: rates[level - 1] / 10000,
  });
  const 雷 = hit(280012003, 30, [1216, 1398, 1580, 1763, 1945]);
  const 盘旋 = hit(280012004, 76, [3040, 3496, 3952, 4408, 4864]);
  return {
    id: 6000059,
    source: '角',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'spectro',
    ...hit(280012002, 76, [3040, 3496, 3952, 4408, 4864]),
    additionalHits: [雷, 雷, 雷, 雷, 雷, 盘旋, 盘旋],
    buffsOnCast: [{ source: '光阴之祝', scope: 'self', stat: 'resonanceSkillBonus', value: 0.16, seconds: 15 }],
    skillHitPeriodic: {
      window: '光阴之祝',
      state: '角·持续伤害',
      count: 15,
      interval: 1,
      hit: {
        source: '角·持续伤害',
        node: 0,
        damageType: 'resonanceSkill',
        damageId: 28001202,
        echoLevel: level,
        attackMultiplier: [1000, 1150, 1300, 1450, 1600][level - 1] / 10000,
      },
    },
    lead: [],
    charges: 1,
    max: 1,
    recharge: 20,
  } as const;
}
