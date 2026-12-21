import { actionHitCount, gainList, type Action, type Gain, type PeriodicResource } from './model.ts';

type Trigger = 'cast' | 'hit' | 'hitCost' | 'periodicGain' | 'periodicCost';

function definition(action: Action, trigger: Trigger, gain: Gain, state?: string, hitIndex?: number) {
  if (!gain.estimate) return;
  return {
    confidence: 'estimated' as const,
    action: action.id,
    trigger,
    resource: gain.resource,
    amount: gain.amount,
    ...(trigger === 'hit' || hitIndex !== undefined ? { fullHits: actionHitCount(action) } : {}),
    ...(hitIndex === undefined ? {} : { hitIndex }),
    ...gain.estimate,
    ...(state ? { state } : {}),
  };
}

export type Estimate = NonNullable<ReturnType<typeof definition>> & { interval?: number };
export type UsedEstimate = Estimate & { uses: { step: number; amount: number }[] };

export function createEstimates(actions: readonly Action[], periodicResources: readonly PeriodicResource[] = []) {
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
    if (action.damageType) {
      for (const [index, cost] of Object.entries(action.hitCosts ?? {})) {
        const item = definition(action, 'hitCost', cost, cost.requiresState, Number(index));
        if (item) catalog.push(item);
      }
      for (const group of [{ gains: action.hitGains, state: undefined }, action.hitGainsWhile]) {
        if (!group?.gains) continue;
        for (const [index, entry] of Object.entries(group.gains)) {
          for (const gain of gainList(entry)) {
            const item = definition(action, 'hit', gain, group.state, Number(index));
            if (item) catalog.push(item);
          }
        }
      }
    }
    if (action.gainOnHitWhile) {
      const { state, gain } = action.gainOnHitWhile;
      const item = definition(action, 'hit', gain, state);
      if (item) catalog.push(item);
    }
  }

  for (const tick of periodicResources) {
    if ('staminaCost' in tick || tick.resonance !== undefined) continue;
    const { resource, amount, estimate } = tick.gain ?? tick.cost;
    if (!estimate) continue;
    catalog.push({
      confidence: 'estimated',
      action: tick.state,
      trigger: tick.gain ? 'periodicGain' : 'periodicCost',
      interval: tick.interval,
      resource,
      amount,
      ...estimate,
    });
  }
  const used = new Map<Estimate, UsedEstimate>();
  function apply(
    action: string,
    trigger: Trigger,
    resource: string,
    step: number,
    amount: number,
    state?: string,
    hitIndex?: number,
  ) {
    const entry = catalog.find(
      item =>
        item.action === action &&
        item.trigger === trigger &&
        item.resource === resource &&
        item.state === state &&
        item.hitIndex === hitIndex,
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
