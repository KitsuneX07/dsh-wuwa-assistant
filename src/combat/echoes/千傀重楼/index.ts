// Nanoka 3.8 zh/echo/6000218.json.
export function 千傀重楼(level: number) {
  const opening = [6080, 7296, 8512, 9728, 10944][level - 1];
  const sword = [2280, 2736, 3192, 3648, 4104][level - 1];
  if (opening === undefined || sword === undefined) throw new RangeError('echo_level');
  return {
    id: 6000218,
    source: '千傀重楼',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'havoc',
    multiplier: opening / 10000,
    damageId: 28004303,
    energy: 152,
    lead: [
      { stat: 'havocBonus', value: 0.12 },
      { stat: 'heavyBonus', value: 0.12 },
    ],
    charges: 1,
    max: 1,
    recharge: 20,
    activeDamageHit: {
      state: '千忆剑声',
      count: 4,
      seconds: 15,
      interval: 1,
      appliedStatus: '虚湮效应',
      damageId: 28004301,
      multiplier: sword / 10000,
      energy: 57,
    },
  } as const;
}
