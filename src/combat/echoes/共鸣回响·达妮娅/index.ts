// Nanoka 3.8 zh/echo/6000200.json. The Echo has no permanent lead bonus.
export function 共鸣回响达妮娅(level: number) {
  const rate = [15200, 18240, 21280, 24320, 27360][level - 1];
  if (rate === undefined) throw new RangeError('echo_level');
  return {
    id: 6000200,
    source: '共鸣回响·达妮娅',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'fusion',
    lead: [],
    charges: 1,
    max: 1,
    recharge: 20,
    damageId: 28004001,
    multiplier: rate / 10000,
    energy: 380,
    seconds: 15,
    transfer: { source: '共鸣回响·达妮娅', stat: 'fusionBonus', value: 0.12, seconds: 15 },
  } as const;
}
