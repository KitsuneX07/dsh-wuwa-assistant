import { FRAZZLE, type BattleEvent, type Modifier, type TargetModifier } from './model.ts';
import type { Support } from './support.ts';

/** One enemy per replay. Character-specific marks remain local to their owner. */
export function createTarget(target: string, initial: readonly string[]) {
  const conditions = new Set(initial);
  const modifiers = new Map<string, TargetModifier[]>();
  let stacks = 0;
  let owner: number | undefined;
  let level: number | undefined;
  let protection: string | undefined;

  function apply(name: string, events: BattleEvent[], seconds?: number) {
    const refresh = conditions.has(name);
    conditions.add(name);
    events.push({ type: 'debuff', target, source: name, refresh, ...(seconds !== undefined && { seconds }) });
  }

  function expire(name: string, events: BattleEvent[]) {
    if (!conditions.delete(name)) return false;
    if (name === FRAZZLE) {
      stacks = 0;
      owner = undefined;
      level = undefined;
    }
    if (name === protection) protection = undefined;
    modifiers.delete(name);
    events.push({ type: 'state', state: name, active: false });
    return true;
  }

  function addFrazzle(
    source: number,
    sourceLevel: number | undefined,
    action: string,
    effect: NonNullable<Support['frazzle']>,
    events: BattleEvent[],
  ) {
    const before = stacks;
    stacks = Math.min(10, before + effect.stacks);
    owner = source;
    if (sourceLevel !== undefined) level = Math.max(level ?? 0, sourceLevel);
    conditions.add(FRAZZLE);
    events.push({ type: 'frazzle', source, target, action, before, after: stacks });
    if (effect.preventDecay) {
      const { source: name, seconds } = effect.preventDecay;
      if (protection && protection !== name) expire(protection, events);
      protection = name;
      apply(name, events, seconds);
    }
  }

  function applyModifiers(effects: NonNullable<Support['targetModifiers']>, events: BattleEvent[]) {
    const applied = new Set<string>();
    for (const { seconds, ...modifier } of effects) {
      const { source } = modifier;
      if (!applied.has(source)) {
        apply(source, events, seconds);
        applied.add(source);
        modifiers.set(source, []);
      }
      modifiers.get(source)?.push(modifier);
    }
  }

  function removeModifiers(source: string, events: BattleEvent[]) {
    if (modifiers.has(source)) expire(source, events);
  }

  function tick(events: BattleEvent[]) {
    // A boolean condition alone supplies neither a stack count nor a damage owner.
    if (owner === undefined) return false;
    const active = Array.from(modifiers.values())
      .flat()
      .filter(m => m.stat !== 'havocResistance');
    const interval = active.reduce(
      (seconds, m) => (m.stat === 'frazzleAmplification' ? seconds * (m.nextIntervalMultiplier ?? 1) : seconds),
      3,
    );
    events.push({
      type: 'frazzleDamage',
      source: owner,
      target,
      stacks,
      ...(level !== undefined && { level }),
      modifiers: active.map(m => ({ ...m })),
      ...(protection || stacks > 1 ? { nextIntervalSeconds: interval } : {}),
    });
    const before = stacks;
    if (!protection) stacks--;
    events.push({ type: 'frazzle', action: FRAZZLE, source: owner, target, before, after: stacks });
    if (!stacks) expire(FRAZZLE, events);
    return true;
  }

  function currentModifiers(): Modifier[] {
    const result: Modifier[] = [];
    for (const group of modifiers.values())
      for (const modifier of group) if (modifier.stat !== 'frazzleAmplification') result.push({ ...modifier });
    return result;
  }
  return {
    apply,
    expire,
    addFrazzle,
    applyModifiers,
    removeModifiers,
    tick,
    currentModifiers,
    get conditions(): ReadonlySet<string> {
      return conditions;
    },
    get stacks() {
      return stacks;
    },
    get owner() {
      return owner;
    },
    get frazzle() {
      return owner === undefined ? undefined : { stacks, source: owner, preventDecay: protection !== undefined };
    },
  };
}
