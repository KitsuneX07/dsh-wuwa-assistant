import generated from './weights.generated.json' with { type: 'json' };
import { chooseCalcFile } from './conditions.ts';
import type { Condition } from './conditions.ts';
import type { CalcMap } from './index.ts';

interface GeneratedWeights {
  characters: Record<string, { name: string }>;
  default: Record<string, unknown>;
  weights: Record<string, Record<string, unknown>>;
}

const data = generated as unknown as GeneratedWeights;
const characters = data.characters;
const weights = data.weights;
const defaultCalc = data.default['calc.json'] as CalcMap;

export function scoringId(target: string): string | undefined {
  if (Object.hasOwn(characters, target)) return target;
  return Object.keys(characters).find(id => characters[id].name === target);
}

export function scoringConditions(roleId: string): Condition[] | undefined {
  const files = weights[characters[roleId]?.name];
  return (files?.['condition-user.json'] ?? files?.['condition.json']) as Condition[] | undefined;
}

export function isGenericScheme(map: CalcMap) {
  return map === defaultCalc;
}

export function selectCalcMap(roleId: string, context: Record<string, unknown> = {}): CalcMap {
  const name = characters[roleId]?.name;
  const files = name ? weights[name] : undefined;
  if (!files) return defaultCalc;

  const conditions = scoringConditions(roleId);
  if (Array.isArray(conditions)) {
    const chosen = chooseCalcFile(conditions, context);
    if (chosen && Object.hasOwn(files, chosen)) return files[chosen] as CalcMap;
  }

  return (files['calc.json'] ?? defaultCalc) as CalcMap;
}
