export { selectCalcMap } from './calc-maps.ts';
export { echoStatColors } from './stat-colors.ts';
export type { StatColor } from './stat-colors.ts';

const levels = ['c', 'b', 'a', 's', 'ss', 'sss'] as const;
const costIndices = { 1: 0, 3: 1, 4: 2 } as const;
const skillDamageNames = ['普攻伤害加成', '重击伤害加成', '共鸣技能伤害加成', '共鸣解放伤害加成'];
const elements = new Set(['冷凝', '热熔', '导电', '气动', '衍射', '湮灭']);

export type EchoProp = { attributeName: string; attributeValue: string };
export type Grade = (typeof levels)[number];
export type EchoCost = keyof typeof costIndices;
type Weights = Readonly<Record<string, number>>;

export interface CalcMap {
  readonly name: string;
  readonly main_props: Readonly<Record<EchoCost, Weights>>;
  readonly sub_props: Weights;
  readonly skill_weight?: readonly number[];
  readonly score_max: readonly number[];
  readonly props_grade: readonly (readonly number[])[];
  readonly total_grade: readonly number[];
  readonly grade?: {
    readonly valid_s?: readonly string[];
    readonly valid_a?: readonly string[];
    readonly valid_b?: readonly string[];
  };
}

export function scoreEcho({
  cost,
  props,
  calcMap,
  element,
  onContribution,
}: {
  cost: EchoCost;
  props: readonly EchoProp[];
  calcMap: CalcMap;
  element?: string;
  onContribution?: (prop: EchoProp, score: number) => void;
}): { score: number; percent: number; level: Grade } {
  const costIndex = costIndices[cost];
  const points = props.reduce((sum, prop, index) => {
    const weights = index < 2 ? calcMap.main_props[cost] : calcMap.sub_props;
    const points = propertyScore(prop, weights, calcMap.skill_weight, element);
    onContribution?.(prop, (points / calcMap.score_max[costIndex]) * 50);
    return sum + points;
  }, 0);
  const percent = points / calcMap.score_max[costIndex];
  const score = Math.floor(percent * 50 * 100) / 100;
  return { score, percent, level: levelFor(percent, calcMap.props_grade[costIndex]) };
}

function propertyScore(
  { attributeName, attributeValue }: EchoProp,
  weights: Weights,
  skillWeights: readonly number[] | undefined,
  element: string | undefined,
): number {
  const value = Number(attributeValue.replace('%', ''));
  const skillIndex = skillDamageNames.indexOf(attributeName);
  if (skillIndex !== -1) return weight(weights, '技能伤害加成') * (skillWeights?.[skillIndex] ?? 0) * value;

  const propElement = attributeName.slice(0, 2);
  if (elements.has(propElement)) {
    return !element || element === propElement ? weight(weights, '属性伤害加成') * value : 0;
  }

  const hasPercentKey =
    (attributeName === '攻击' || attributeName === '生命' || attributeName === '防御') && attributeValue.includes('%');
  const key = hasPercentKey ? `${attributeName}%` : attributeName;
  return weight(weights, key) * value;
}

function weight(weights: Weights, key: string): number {
  return Object.hasOwn(weights, key) ? weights[key] : 0;
}

export function totalGrade(score: number, calcMap: CalcMap): Grade {
  return levelFor(score / 250, calcMap.total_grade);
}

function levelFor(percent: number, thresholds: readonly number[]): Grade {
  for (let index = levels.length - 1; index > 0; index--) {
    if (percent >= thresholds[index]) return levels[index];
  }
  return 'c';
}
