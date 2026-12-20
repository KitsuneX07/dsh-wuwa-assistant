import {
  EMBER,
  EROSION,
  FRAZZLE,
  NEGATIVE_STATUSES,
  type ActionBase,
  type BattleEvent,
  type BattleOptions,
  type Modifier,
  type NegativeStatus,
  type TargetMark,
  type TargetModifier,
} from './model.ts';
import type { ErosionOperation, FollowUp, Support } from './support.ts';

const erosionSeconds = 15;
const emberLimit = 60;
const baseLimit = (name: string) => (name === EROSION || name === '虚湮效应' ? 3 : 10);

/** One enemy per replay. Direct-hit marks are shared across party members. */
export function createTarget(target: string, initial: readonly string[]) {
  const conditions = new Set(initial);
  const modifiers = new Map<string, TargetModifier[]>();
  const marks = new Map<string, { applier: number; mark: TargetMark }>();
  const statuses = new Map<string, { stacks: number; source: number; level?: number }>();
  const windows = new Map<string, NonNullable<Support['partyHitWindow']>['erosionLimit']>();
  const limits = new Map<string, number>();
  const atCap = new Set<string>();
  let protection: string | undefined;
  let ember: { source: number; stacks: number } | undefined;

  function seed(source: number, { level, targetStacks: initialStacks, emberStacks }: BattleOptions) {
    if (emberStacks !== undefined) {
      if (!Number.isSafeInteger(emberStacks) || emberStacks < 0 || emberStacks > emberLimit)
        throw new RangeError('invalid_ember_stacks');
      if (emberStacks > 0) {
        ember = { source, stacks: emberStacks };
        conditions.add(EMBER);
      }
    }
    if (initialStacks === undefined) return;
    if (!initialStacks || typeof initialStacks !== 'object' || Array.isArray(initialStacks))
      throw new RangeError('invalid_target_stacks');
    for (const [name, stacks] of Object.entries(initialStacks)) {
      if (
        !NEGATIVE_STATUSES.some(status => status === name) ||
        statuses.has(name) ||
        !Number.isSafeInteger(stacks) ||
        stacks < 1 ||
        stacks > baseLimit(name)
      )
        throw new RangeError('invalid_target_stacks');
      statuses.set(name, { stacks, source, level });
      conditions.add(name);
    }
  }

  function erosionLimit() {
    let limit = baseLimit(EROSION);
    for (const bonus of limits.values()) limit += bonus;
    return limit;
  }

  function apply(name: string, events: BattleEvent[], seconds?: number) {
    const refresh = conditions.has(name);
    conditions.add(name);
    events.push({ type: 'debuff', target, source: name, refresh, ...(seconds !== undefined && { seconds }) });
  }

  function expire(name: string, events: BattleEvent[]) {
    if (name === EMBER && ember) {
      const { source, stacks } = ember;
      events.push({ type: 'ember', source, target, action: EMBER, before: stacks, after: stacks - 1 });
      if (--ember.stacks) return true;
      ember = undefined;
    }
    if (!windows.delete(name) && !conditions.delete(name)) return false;
    const entry = marks.get(name);
    if (entry) {
      marks.delete(name);
      if (entry.mark.protection) expire(entry.mark.protection.source, events);
    }
    statuses.delete(name);
    atCap.delete(name);
    if (limits.delete(name)) {
      const status = statuses.get(EROSION);
      const limit = erosionLimit();
      if (status && status.stacks > limit) {
        events.push({
          type: 'erosion',
          target,
          action: name,
          source: status.source,
          before: status.stacks,
          after: limit,
          limit,
        });
        status.stacks = limit;
        // Losing excess stacks renews the duration, without a new application or damage tick.
        apply(EROSION, events, erosionSeconds);
      }
    }
    if (name === protection) protection = undefined;
    modifiers.delete(name);
    events.push({ type: 'state', state: name, active: false });
    return true;
  }

  function applyMark(applier: number, mark: TargetMark, events: BattleEvent[]) {
    marks.set(mark.source, { applier, mark });
    apply(mark.source, events, mark.seconds);
    if (mark.protection) apply(mark.protection.source, events, mark.protection.seconds);
  }

  function consumeMarks(attacker: number, events: BattleEvent[], reapplying?: string) {
    const hits: FollowUp[] = [];
    for (const [name, { applier, mark }] of marks) {
      if (applier === attacker) {
        if (mark.protection && conditions.has(mark.protection.source) && reapplying !== name) continue;
        hits.push(mark.hit);
      }
      expire(name, events);
    }
    return hits;
  }

  function addFrazzle(
    source: number,
    sourceLevel: number | undefined,
    action: string,
    effect: NonNullable<Support['frazzle']>,
    events: BattleEvent[],
  ) {
    const current = statuses.get(FRAZZLE);
    const before = current?.stacks ?? 0;
    const stacks = Math.min(10, before + effect.stacks);
    const level = sourceLevel === undefined ? current?.level : Math.max(current?.level ?? 0, sourceLevel);
    statuses.set(FRAZZLE, { stacks, source, level });
    conditions.add(FRAZZLE);
    events.push({ type: 'frazzle', source, target, action, before, after: stacks });
    if (effect.preventDecay) {
      const { source: name, seconds } = effect.preventDecay;
      if (protection && protection !== name) expire(protection, events);
      protection = name;
      apply(name, events, seconds);
    }
  }

  function changeEmber(source: number, action: string, effect: NonNullable<Support['ember']>, events: BattleEvent[]) {
    const before = ember?.stacks ?? 0;
    if ('clear' in effect) {
      if (!before) return;
      ember = undefined;
      events.push({ type: 'ember', source, target, action, before, after: 0 });
      expire(EMBER, events);
      return;
    }
    const after = Math.min(emberLimit, before + effect.stacks);
    ember = { source, stacks: after };
    conditions.add(EMBER);
    events.push({ type: 'ember', source, target, action, before, after, seconds: 6 });
  }

  function convertFrazzle(source: number, level: number | undefined, events: BattleEvent[]) {
    const current = statuses.get(FRAZZLE);
    if (!current) return 0;
    const { stacks, source: origin } = current;
    // Collapse all N through 1 ticks into a single damage event, ignoring decay protection.
    events.push({
      type: 'frazzleDamage',
      immediate: true,
      source,
      origin,
      target,
      stacks,
      ...(level !== undefined && { level }),
      modifiers: statusModifiers(FRAZZLE),
    });
    events.push({ type: 'frazzle', source: origin, target, action: EMBER, before: stacks, after: 0 });
    expire(FRAZZLE, events);
    changeEmber(source, FRAZZLE, { stacks }, events);
    return stacks;
  }

  function openWindow(effect: NonNullable<Support['partyHitWindow']>, events: BattleEvent[]) {
    windows.set(effect.source, effect.erosionLimit);
    events.push({ type: 'state', state: effect.source, active: true, seconds: effect.seconds });
  }

  function extendErosionLimit(
    { source, stacks, seconds }: NonNullable<Support['erosionLimit']>,
    events: BattleEvent[],
  ) {
    limits.set(source, stacks);
    apply(source, events, seconds);
  }

  function onHit(events: BattleEvent[]) {
    for (const effect of windows.values()) extendErosionLimit(effect, events);
  }

  function openAtCap({ source, seconds }: NonNullable<Support['erosionAtCap']>, events: BattleEvent[]) {
    atCap.add(source);
    apply(source, events, seconds);
  }

  function addStatus(
    source: number,
    level: number | undefined,
    action: string,
    { name, stacks }: NonNullable<Support['negativeStatus']>,
    events: BattleEvent[],
  ) {
    if (stacks <= 0) return false;
    const before = statuses.get(name)?.stacks ?? 0;
    const after = Math.min(baseLimit(name), before + stacks);
    statuses.set(name, { source, level, stacks: after });
    apply(name, events);
    events.push({ type: 'statusApplied', status: name, source, target, action, before, after });
    return true;
  }

  function resolveErosion(origin: number, action: string, consume: 0 | 1, events: BattleEvent[]) {
    const status = statuses.get(EROSION);
    if (!status) return;
    const { source, level, stacks } = status;
    events.push({
      type: 'erosionDamage',
      immediate: true,
      origin,
      source,
      target,
      stacks,
      ...(level !== undefined && { level }),
      modifiers: statusModifiers(EROSION),
    });
    if (consume) reduceErosion(origin, action, stacks - 1, events);
  }

  function reduceErosion(source: number, action: string, after: number, events: BattleEvent[]) {
    const status = statuses.get(EROSION);
    if (status) {
      events.push({ type: 'erosion', target, source, action, before: status.stacks, after, limit: erosionLimit() });
      status.stacks = after;
    }
    if (!after) expire(EROSION, events);
  }

  function operateErosion(
    source: number,
    level: number | undefined,
    action: string,
    effect: ErosionOperation,
    events: BattleEvent[],
  ) {
    if ('resolve' in effect) {
      resolveErosion(source, action, effect.consume, events);
      return false;
    }
    if ('clear' in effect) {
      reduceErosion(source, action, 0, events);
      return false;
    }
    const before = statuses.get(EROSION)?.stacks ?? 0;
    const limit = erosionLimit();
    let count = 0;
    if ('convert' in effect) {
      const removed: Partial<Record<NegativeStatus, number>> = {};
      for (const name of NEGATIVE_STATUSES) {
        if (name === EROSION || !conditions.has(name)) continue;
        const stacks = statuses.get(name)?.stacks ?? 0;
        removed[name] = stacks;
        count += stacks;
        expire(name, events);
      }
      if (Object.keys(removed).length) events.push({ type: 'conversion', source, target, action, removed });
    } else count = 'fill' in effect ? limit - before : effect.stacks;
    if (count <= 0) return false;
    const after = Math.min(limit, before + count);
    statuses.set(EROSION, { source, stacks: after, level });
    apply(EROSION, events, erosionSeconds);
    events.push({ type: 'erosion', target, source, action, before, after, limit });
    // One extra detonation per overflowing application. Filling to the cap never overflows.
    if (atCap.size && before + count > limit) resolveErosion(source, action, 0, events);
    return true;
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

  function statusModifiers(name: typeof EROSION | typeof FRAZZLE) {
    const amplification = name === EROSION ? 'erosionAmplification' : 'frazzleAmplification';
    const resistance = name === EROSION ? 'aeroResistance' : 'spectroResistance';
    return Array.from(modifiers.values())
      .flat()
      .filter(m => m.stat === resistance || m.stat === amplification)
      .map(m => ({ ...m }));
  }

  function tick(name: typeof EROSION | typeof FRAZZLE, events: BattleEvent[]) {
    // A boolean condition alone supplies neither a stack count nor a damage owner.
    const status = statuses.get(name);
    if (!status) return false;
    const { stacks, source, level } = status;
    const amplification = name === EROSION ? 'erosionAmplification' : 'frazzleAmplification';
    const active = statusModifiers(name);
    const interval = active.reduce(
      (seconds, m) => (m.stat === amplification ? seconds * (m.nextIntervalMultiplier ?? 1) : seconds),
      3,
    );
    events.push({
      type: name === EROSION ? 'erosionDamage' : 'frazzleDamage',
      source,
      target,
      stacks,
      ...(level !== undefined && { level }),
      modifiers: active,
      ...(name === EROSION || protection || stacks > 1 ? { nextIntervalSeconds: interval } : {}),
    });
    if (name === EROSION) return true;
    if (!protection) status.stacks--;
    events.push({ type: 'frazzle', action: FRAZZLE, source, target, before: stacks, after: status.stacks });
    if (!status.stacks) expire(FRAZZLE, events);
    return true;
  }

  function currentModifiers(tags?: Pick<ActionBase, 'countsAsFrazzle' | 'countsAsErosion'>): Modifier[] {
    const result: Modifier[] = [];
    for (const group of modifiers.values())
      for (const modifier of group)
        if (
          (modifier.stat !== 'erosionAmplification' || tags?.countsAsErosion) &&
          (modifier.stat !== 'frazzleAmplification' || tags?.countsAsFrazzle)
        )
          result.push({ ...modifier });
    return result;
  }
  return {
    apply,
    seed,
    openWindow,
    onHit,
    operateErosion,
    extendErosionLimit,
    openAtCap,
    addStatus,
    expire,
    applyMark,
    consumeMarks,
    addFrazzle,
    convertFrazzle,
    changeEmber,
    applyModifiers,
    removeModifiers,
    tick,
    currentModifiers,
    get conditions(): ReadonlySet<string> {
      return conditions;
    },
    hasWindow: (name: string) => windows.has(name),
    owner: (name: string) => statuses.get(name)?.source,
    stacks: (name: string) => (name === EMBER ? ember?.stacks : statuses.get(name)?.stacks) ?? 0,
    erosionLimit,
    observe() {
      const light = statuses.get(FRAZZLE);
      const wind = statuses.get(EROSION);
      const others = [...statuses].filter(([name]) => name !== FRAZZLE && name !== EROSION);
      return {
        ...(ember && { ember: { ...ember } }),
        ...(light && {
          frazzle: { stacks: light.stacks, source: light.source, preventDecay: protection !== undefined },
        }),
        ...(wind && { erosion: { stacks: wind.stacks, source: wind.source, limit: erosionLimit() } }),
        ...(limits.size && { erosionLimit: erosionLimit() }),
        ...(windows.size && { partyHitWindows: [...windows.keys()] }),
        ...(others.length && {
          targetStacks: Object.fromEntries(others.map(([name, status]) => [name, { ...status }])),
        }),
      };
    },
  };
}
