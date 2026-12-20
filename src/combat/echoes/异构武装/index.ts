// Nanoka 3.8 zh/echo/6000083.json; six liberation casts charge the Strike Capacitor:
// https://wikiwiki.jp/w-w/ゼノコロッサス#echoskill
export function 异构武装(level: number) {
  const rate = [22500, 27000, 31500, 36000, 40500][level - 1];
  if (rate === undefined) throw new RangeError('echo_level');
  return {
    id: 6000083,
    source: '异构武装',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'glacio',
    damageId: 28001401,
    multiplier: rate / 10000,
    energy: 562,
    airborne: true,
    endsAirborne: true,
    empowerment: {
      key: '强袭功率',
      trigger: 'liberation',
      max: 6,
      hit: { damageId: 28001402, multiplier: rate / 10000, energy: 562, endsAirborne: false },
    },
    lead: [
      { stat: 'glacioBonus', value: 0.12 },
      { stat: 'resonanceSkillBonus', value: 0.12, damageType: 'resonanceSkill' },
    ],
    charges: 1,
    max: 1,
    recharge: 25,
  } as const;
}
