// Nanoka 3.8 zh/echo/6000052.json. Held flames replace the dive.
export function 无常凶鹭(level: number) {
  if (!Number.isInteger(level) || level < 1 || level > 5) throw new RangeError('echo_level');
  return {
    version: '1',
    id: 6000052,
    source: '无常凶鹭',
    dataVersion: '3.8',
    level,
    charges: 1,
    max: 1,
    recharge: 20,
    lead: [],
    element: 'havoc',
    firstHitResonance: 10,
    seconds: 15,
    transfer: { source: '无常凶鹭', stat: 'damageBonus', value: 0.12, seconds: 15 },
    damageId: 28001002,
    energy: 485,
    multiplier: [19410, 22321, 25233, 28144, 31056][level - 1] / 10000,
    hold: {
      replace: true,
      repeat: { damageId: 28001001, energy: 87, multiplier: [3483, 4005, 4527, 5050, 5572][level - 1] / 10000 },
    },
  } as const;
}
