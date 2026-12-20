import { leadEchoEffects } from '../../../shared/effects/lead-echo-effects.ts';

// Nanoka 3.8 zh/echo/6000114.json. The second hit lands after the opening attack.
export function 荣耀狮像(level: number) {
  const params = leadEchoEffects.find(e => e.id === 6000114)?.params[level - 1];
  if (!params || !Number.isInteger(level)) throw new RangeError('echo_level');
  const [first, second, fusion, liberation, recharge] = params.map(value =>
    value.endsWith('%') ? Number(value.slice(0, -1)) / 100 : Number(value),
  );
  if (params.length !== 5 || ![first, second, fusion, liberation, recharge].every(Number.isFinite))
    throw new RangeError('echo_params');
  return {
    id: 6000114,
    source: '荣耀狮像',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'fusion',
    airborne: true,
    damageId: 28002801,
    multiplier: first,
    energy: 114,
    lead: [
      { stat: 'fusionBonus', value: fusion },
      { stat: 'liberationBonus', value: liberation },
    ],
    charges: 1,
    max: 1,
    recharge,
    castPeriodic: { state: '荣光之戟', count: 1, tickHit: { damageId: 28002802, multiplier: second, energy: 266 } },
  } as const;
}
