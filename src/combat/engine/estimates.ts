import type { Action, Gain } from './model.ts';

type Trigger = 'cast' | 'hit' | 'hitCost';

function definition(action: Action, trigger: Trigger, gain: Gain, state?: string) {
  if (!gain.estimate) return;
  return {
    confidence: 'estimated' as const,
    action: action.id,
    trigger,
    resource: gain.resource,
    amount: gain.amount,
    ...(trigger === 'hit' ? { fullHits: action.hits.length } : {}),
    ...gain.estimate,
    ...(state ? { state } : {}),
  };
}

export type Estimate = NonNullable<ReturnType<typeof definition>>;
export type UsedEstimate = Estimate & { uses: { step: number; amount: number }[] };

export function createEstimates(actions: readonly Action[]) {
  const catalog: Estimate[] = [];
  for (const action of actions) {
    for (const trigger of ['cast', 'hit'] as const) {
      const gain = trigger === 'cast' ? action.gain : action.gainOnHit;
      const item = gain && definition(action, trigger, gain);
      if (item) catalog.push(item);
    }
    if (action.costPerHit) {
      const item = definition(action, 'hitCost', action.costPerHit);
      if (item) catalog.push(item);
    }
    if (action.gainOnHitWhile) {
      const { state, gain } = action.gainOnHitWhile;
      const item = definition(action, 'hit', gain, state);
      if (item) catalog.push(item);
    }
  }

  const used = new Map<Estimate, UsedEstimate>();
  function apply(action: string, trigger: Trigger, resource: string, step: number, amount: number, state?: string) {
    const entry = catalog.find(
      item => item.action === action && item.trigger === trigger && item.resource === resource && item.state === state,
    );
    if (!entry) return;
    const summary = used.get(entry) ?? { ...entry, uses: [] };
    summary.uses.push({ step, amount });
    used.set(entry, summary);
  }
  return {
    apply,
    catalog: () => structuredClone(catalog),
    summary: () => structuredClone([...used.values()]),
  };
}
