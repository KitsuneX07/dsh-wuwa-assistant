import { leadEchoEffects } from '../../../shared/effects/lead-echo-effects.ts';

// Nanoka 3.8 zh/echo/6000084.json. Five-second field. Japanese Wiki echoskill records up to 11 hits at about 0.5s intervals.
export function 叹息古龙(level: number) {
  const params = leadEchoEffects.find(e => e.id === 6000084)?.params[level - 1];
  if (!params || !Number.isInteger(level)) throw new RangeError('echo_level');
  const [multiplier, fusion, basic, recharge] = params.map(v =>
    v.endsWith('%') ? Number(v.slice(0, -1)) / 100 : Number(v),
  );
  if (params.length !== 4 || ![multiplier, fusion, basic, recharge].every(Number.isFinite))
    throw new RangeError('echo_params');
  return {
    id: 6000084,
    source: '叹息古龙',
    version: '1',
    dataVersion: '3.8',
    level,
    airborne: true,
    damageId: 28001501,
    element: 'fusion',
    energy: 51,
    multiplier,
    lead: [
      { stat: 'fusionBonus', value: fusion },
      { stat: 'basicBonus', value: basic },
    ],
    charges: 1,
    recharge,
    max: 1,
    castPeriodic: { state: '悲恸领域', count: 11, interval: 0.5, seconds: 5 },
  } as const;
}
