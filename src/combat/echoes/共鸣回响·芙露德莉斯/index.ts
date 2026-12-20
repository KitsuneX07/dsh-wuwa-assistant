import { leadEchoEffects } from '../../../shared/effects/lead-echo-effects.ts';

// Nanoka 3.8 zh/echo/6000106.json. Energy in hundredths.
export function 共鸣回响芙露德莉斯(level: number, character: number) {
  const params = leadEchoEffects.find(e => e.id === 6000106)?.params[level - 1];
  if (!params || !Number.isInteger(level)) throw new RangeError('echo_level');
  const [small, large, bonus, extra, recharge] = params.map(v =>
    v.endsWith('%') ? Number(v.slice(0, -1)) / 100 : Number(v),
  );
  return {
    id: 6000106,
    source: '共鸣回响·芙露德莉斯',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'aero',
    airborne: true,
    damageId: 28002601,
    energy: 38,
    multiplier: small,
    additionalHits: [
      ...Array.from({ length: 7 }, () => ({ damageId: 28002601, energy: 38, multiplier: small })),
      { damageId: 28002602, energy: 190, multiplier: large },
    ],
    lead: [{ stat: 'aeroBonus', value: bonus + ([1406, 1408, 1409].includes(character) ? extra : 0) }],
    charges: 1,
    max: 1,
    recharge,
  } as const;
}
