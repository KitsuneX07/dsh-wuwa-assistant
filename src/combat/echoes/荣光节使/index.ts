import { leadEchoEffects } from '../../../shared/effects/lead-echo-effects.ts';

// Nanoka 3.8 zh/echo/6000104.json. Energy in hundredths.
export function 荣光节使(level: number) {
  const params = leadEchoEffects.find(e => e.id === 6000104)?.params[level - 1];
  if (!params || !Number.isInteger(level)) throw new RangeError('echo_level');
  const [multiplier, extra, spectro, heavy, recharge] = params.map(v =>
    v.endsWith('%') ? Number(v.slice(0, -1)) / 100 : Number(v),
  );
  return {
    id: 6000104,
    source: '荣光节使',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'spectro',
    damageId: 20008801,
    energy: 165,
    multiplier,
    additionalHits: Array.from({ length: 4 }, () => ({ damageId: 20008802, energy: 82, multiplier: extra })),
    lead: [
      { stat: 'spectroBonus', value: spectro },
      { stat: 'heavyBonus', value: heavy },
    ],
    charges: 1,
    max: 1,
    recharge,
  } as const;
}
