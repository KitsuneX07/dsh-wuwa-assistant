import { leadEchoEffects } from '../../../shared/effects/lead-echo-effects.ts';

// Nanoka 3.8 zh/echo/6000091.json, the two damage IDs have independent energy values.
export function 梦魇燎照之骑(level: number) {
  const params = leadEchoEffects.find(e => e.id === 6000091)?.params[level - 1];
  if (!params || !Number.isInteger(level)) throw new RangeError('echo_level');
  const [multiplier, fusion, skill, ride, recharge] = params.map(v =>
    v.endsWith('%') ? Number(v.slice(0, -1)) / 100 : Number(v),
  );
  return {
    id: 6000091,
    source: '梦魇·燎照之骑',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'fusion',
    airborne: true,
    damageId: 28002301,
    energy: 562,
    multiplier,
    lead: [
      { stat: 'fusionBonus', value: fusion },
      { stat: 'resonanceSkillBonus', value: skill },
    ],
    charges: 1,
    max: 1,
    recharge,
    hold: { replace: true, max: 1, repeat: { damageId: 28002302, energy: 393, multiplier: ride } },
  } as const;
}
