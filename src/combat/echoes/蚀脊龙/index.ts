import { leadEchoEffects } from '../../../shared/effects/lead-echo-effects.ts';

// Nanoka 3.8 zh/echo/6000120.json.
export function 蚀脊龙(level: number) {
  const params = leadEchoEffects.find(e => e.id === 6000120)?.params[level - 1];
  if (!params || !Number.isInteger(level)) throw new RangeError('echo_level');
  const [multiplier, fusion, echo, recharge] = params.map(value =>
    value.endsWith('%') ? Number(value.slice(0, -1)) / 100 : Number(value),
  );
  if (params.length !== 4 || ![multiplier, fusion, echo, recharge].every(Number.isFinite))
    throw new RangeError('echo_params');
  return {
    id: 6000120,
    source: '蚀脊龙',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'fusion',
    damageId: 20009801,
    energy: 380,
    multiplier,
    lead: [
      { stat: 'fusionBonus', value: fusion },
      { stat: 'echoBonus', value: echo },
    ],
    charges: 1,
    max: 1,
    recharge,
  } as const;
}
