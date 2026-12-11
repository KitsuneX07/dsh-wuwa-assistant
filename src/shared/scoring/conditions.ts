export type Expression = { op: string } & ({ sub: readonly Expression[] } | { key: string; value: unknown });
export type Condition = Expression & { choose: string };

export function chooseCalcFile(conditions: readonly Condition[], context: Record<string, unknown>): string | undefined {
  for (const condition of conditions) {
    try {
      if (matches(condition, context)) return condition.choose;
    } catch {
      // An invalid rule cannot prevent a later template from matching.
    }
  }
}

function matches(expression: Expression, context: Record<string, unknown>): boolean {
  const { op } = expression;
  if ('sub' in expression) {
    const { sub } = expression;
    if (op === '&&') return sub.every(child => matches(child, context));
    if (op === '||') return sub.some(child => matches(child, context));
    if (op === '!' && sub.length === 1) return !matches(sub[0], context);
  } else {
    const { key, value } = expression;
    const left = normalize(Object.hasOwn(context, key) ? context[key] : undefined);
    const right = normalize(value);

    if (op === '=') return equals(left, right);
    if (op === '!=') return !equals(left, right);
    if ((op === 'in' || op === '!in') && Array.isArray(right)) {
      const values = Array.isArray(left) ? left : [left];
      const contains = values.some(item => right.some(candidate => equals(item, candidate)));
      return op === 'in' ? contains : !contains;
    }
    if (
      (typeof left === 'number' && typeof right === 'number') ||
      (typeof left === 'string' && typeof right === 'string')
    ) {
      if (op === '<') return left < right;
      if (op === '>') return left > right;
      if (op === '<=') return left <= right;
      if (op === '>=') return left >= right;
    }
  }
  throw new Error(`Invalid condition operator or operands: ${op}`);
}

function normalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalize);
  if (typeof value !== 'string') return value;
  const text = value.trim().replace(/%$/, '');
  const number = Number(text);
  return text.trim() && Number.isFinite(number) ? number : value;
}

function equals(left: unknown, right: unknown): boolean {
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => equals(item, right[index]));
  }
  return left === right;
}
