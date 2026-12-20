import { leadEchoEffects } from '../../../shared/effects/lead-echo-effects.ts';

// Nanoka 3.8 zh/echo/6000092.json skill.damage[28002401], energy in hundredths.
export function 梦魇哀声鸷(level: number) {
  const params = leadEchoEffects.find(e => e.id === 6000092)?.params[level - 1];
  if (!params || !Number.isInteger(level)) throw new RangeError('echo_level');
  const [multiplier, bonus, spectro, recharge] = params.map(v =>
    v.endsWith('%') ? Number(v.slice(0, -1)) / 100 : Number(v),
  );
  return {
    id: 6000092,
    source: '梦魇·哀声鸷',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'spectro',
    damageId: 28002401,
    energy: 380,
    multiplier,
    targetMultiplier: { state: '光噪效应', multiplier: 1 + bonus },
    lead: [{ stat: 'spectroBonus', value: spectro }],
    charges: 1,
    max: 1,
    recharge,
  } as const;
}
