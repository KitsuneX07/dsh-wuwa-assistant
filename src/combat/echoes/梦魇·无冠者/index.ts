import { leadEchoEffects } from '../../../shared/effects/lead-echo-effects.ts';

// Nanoka 3.8 zh/echo/6000090.json skill.damage[28002201], energy in hundredths.
export function 梦魇无冠者(level: number) {
  const params = leadEchoEffects.find(e => e.id === 6000090)?.params[level - 1];
  if (!params || !Number.isInteger(level)) throw new RangeError('echo_level');
  const [multiplier, havoc, basic, charges, recharge, max, bonus, seconds] = params.map(v =>
    v.endsWith('%') ? Number(v.slice(0, -1)) / 100 : Number(v),
  );
  if (params.length !== 8 || ![multiplier, havoc, basic, charges, recharge, max, bonus, seconds].every(Number.isFinite))
    throw new RangeError('echo_params');
  return {
    id: 6000090,
    source: '梦魇·无冠者',
    version: '1',
    dataVersion: '3.8',
    level,
    airborne: true,
    damageId: 28002201,
    energy: 367,
    multiplier,
    lead: [
      { stat: 'havocBonus', value: havoc },
      { stat: 'damageBonus', damageType: 'basic', value: basic },
    ] as const,
    charges,
    recharge,
    max,
    bonus,
    seconds,
  };
}
