// Nanoka 3.8 zh/echo/6000089.json.
export function 梦魇朔雷之鳞(level: number) {
  const rate = [22500, 27000, 31500, 36000, 40500][level - 1];
  if (rate === undefined) throw new RangeError('echo_level');
  return {
    id: 6000089,
    source: '梦魇·朔雷之鳞',
    version: '1',
    dataVersion: '3.8',
    level,
    element: 'electro',
    damageId: 28002101,
    multiplier: rate / 10000,
    energy: 562,
    lead: [
      { stat: 'electroBonus', value: 0.12 },
      { stat: 'resonanceSkillBonus', value: 0.12, damageType: 'resonanceSkill' },
    ],
    charges: 1,
    max: 1,
    recharge: 25,
  } as const;
}
