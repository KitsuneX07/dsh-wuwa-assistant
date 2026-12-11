import type { CalcMap } from './index.ts';

export type StatColor = 's' | 'a' | 'b' | 'max';

/** Highest substat roll per stat, mirroring WWUID's calc_score_script.py. */
const maxSubStatValue: Readonly<Record<string, number>> = {
  攻击: 60,
  '攻击%': 11.6,
  生命: 580,
  '生命%': 11.6,
  防御: 70,
  '防御%': 14.7,
  暴击: 10.5,
  暴击伤害: 21,
  普攻伤害加成: 11.6,
  重击伤害加成: 11.6,
  共鸣技能伤害加成: 11.6,
  共鸣解放伤害加成: 11.6,
  技能伤害加成: 11.6,
  共鸣效率: 12.4,
};

export function echoStatColors(name: string, value: string, calcMap: CalcMap): { name?: StatColor; value?: StatColor } {
  const normalized = name.replace('百分比', '');
  const { grade } = calcMap;
  let tier: StatColor | undefined;
  if (grade?.valid_s?.includes(normalized)) tier = 's';
  else if (grade?.valid_a?.includes(normalized)) tier = 'a';
  else if (grade?.valid_b?.includes(normalized)) tier = 'b';
  if (!tier) return {};

  const numeric = Number(value.replace('%', '').trim());
  const isMax = [normalized, `${normalized}%`].some(key => maxSubStatValue[key] === numeric);
  return { name: tier, value: isMax ? 'max' : tier };
}
