import {
  ELECTRO_FLARE,
  FUSION_BURST,
  HAVOC_BANE,
  GLACIO_CHAFE,
  GLACIO_BITE,
  FROSTBIND,
  type FixedCrit,
  type ElectroFlareRule,
  periodicStatuses,
  type PeriodicStatus,
  EMBER,
  EROSION,
  FRAZZLE,
  NEGATIVE_STATUSES,
  TUNE_SHIFTS,
  TUNE_INTERFERENCES,
  type TuneBreak,
  type StrainApplication,
  type Tuning,
  type ActionBase,
  type BattleEvent,
  type BattleOptions,
  type Modifier,
  type NegativeStatus,
  type State,
  type TargetMark,
  type TargetStack,
  type TargetModifier,
} from './model.ts';
import type { ErosionOperation, FollowUp, Support, PersistentTargetMark } from './support.ts';

const erosionSeconds = 15;
const emberLimit = 60;
const burst = '电磁爆发';
const stackNames = [...NEGATIVE_STATUSES, burst, GLACIO_BITE] as const;
const baseLimit = (name: string) => (name === EROSION || name === HAVOC_BANE ? 3 : 10);

/** One enemy per replay. Direct-hit marks are shared across party members. */
export function createTarget(
  target: string,
  initial: readonly string[],
  tuning: readonly (Tuning | undefined)[] = [],
  convertGlacio = false,
) {
  const conditions = new Set(initial);
  if (conditions.has(GLACIO_BITE) && convertGlacio) conditions.add(GLACIO_CHAFE);
  for (const pair of [TUNE_SHIFTS, TUNE_INTERFERENCES]) {
    if (pair.filter(name => conditions.has(name)).length > 1) throw new RangeError('invalid_target_state');
  }
  const strainLimit = 1 + tuning.filter(member => member?.strain).length;
  let strainStacks = conditions.has('集谐·干涉') ? 1 : 0;
  let progress: number | undefined;
  const shift = () => TUNE_SHIFTS.find(name => conditions.has(name));
  const recovering = () => conditions.has('震谐·干涉') || conditions.has('骇破·干涉') || conditions.has('偏谐恢复');
  const hasTuneState = () => !!shift() || recovering() || strainStacks > 0 || !!progress;
  const tracksTune = () => tuning.some(Boolean) || progress !== undefined || hasTuneState();
  function advanceTune(source: number, amount: number, events: BattleEvent[]) {
    if (recovering() || !Number.isFinite(amount) || amount <= 0 || amount > 100 || progress === 100) return false;
    const before = progress ?? 0;
    progress = Math.min(100, before + amount);
    events.push({ type: 'tuneProgress', source, before, after: progress });
    return true;
  }
  function addStrain(
    event: TuneBreak,
    source: number,
    amount: number,
    kind: StrainApplication['kind'],
    events: BattleEvent[],
  ) {
    const before = strainStacks;
    strainStacks = Math.min(strainLimit, before + amount);
    event.strainApplications ??= [];
    event.strainApplications.push({ source, kind, amount, before, after: strainStacks });
    if (kind !== 'conversion')
      events.push({ type: 'strainTransfer', source, target, before, after: strainStacks, amount });
  }
  function convertShift(event: TuneBreak, events: BattleEvent[]) {
    const name = shift();
    // Only an explicitly measured gauge requires another measurement for the next break.
    if (progress !== undefined) progress = 0;
    if (name) {
      expire(name, events);
      event.interference = name === '骇破·偏移' ? '骇破·干涉' : name === '震谐·偏移' ? '震谐·干涉' : '集谐·干涉';
      const strain = name === '集谐·偏移';
      if (strain) addStrain(event, event.source, 1, 'conversion', events);
      event.stacks = strain ? strainStacks : 1;
      apply(event.interference, events, strain ? 30 : 8);
    }
    if (!event.interference || event.interference === '集谐·干涉') apply('偏谐恢复', events, 8);
  }
  const modifiers = new Map<string, TargetModifier[]>();
  const marks = new Map<string, { applier: number; mark: TargetMark }>();
  const statuses = new Map<string, { stacks: number; source: number; level?: number }>();
  const windows = new Map<string, NonNullable<Support['partyHitWindow']>>();
  const persistent = new Map<string, { mark: PersistentTargetMark; owner: State }>();
  const triggered = new Set<string>();
  const counters = new Map<string, number>();
  const timedCounters = new Map<string, { source: number; independent: boolean }>();
  const used = new Set<string>();
  function claimOnce(source: number, key: string) {
    const id = `${source}/${key}`;
    if (used.has(id)) return false;
    used.add(id);
    return true;
  }
  function addCounters(source: number, changes: NonNullable<Support['targetCounters']>, events: BattleEvent[]) {
    for (const { name, amount, max, seconds, oncePerTarget, independent } of changes) {
      if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isSafeInteger(max) || max < 1)
        throw new RangeError('invalid_target_counter');
      if (!amount || (oncePerTarget && !claimOnce(source, oncePerTarget))) continue;
      const before = counters.get(name) ?? 0;
      const after = Math.min(max, before + amount);
      counters.set(name, after);
      if (seconds !== undefined) timedCounters.set(name, { source, independent: !!independent });
      events.push({
        type: 'targetCounter',
        source,
        name,
        before,
        after,
        ...(seconds !== undefined && { seconds }),
        ...(oncePerTarget && { oncePerTarget }),
      });
    }
  }
  const statusLimits = new Map<string, { stacks: number; status?: TargetStack }>();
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
        !stackNames.some(status => status === name) ||
        statuses.has(name) ||
        (name === GLACIO_BITE && !convertGlacio) ||
        !Number.isSafeInteger(stacks) ||
        stacks < 1 ||
        stacks > baseLimit(name)
      )
        throw new RangeError('invalid_target_stacks');
      if (convertGlacio && name === GLACIO_CHAFE) continue;
      if (name === GLACIO_BITE) conditions.add(GLACIO_CHAFE);
      statuses.set(name, { stacks, source, level });
      conditions.add(name);
    }
  }

  function stackLimit(name: TargetStack) {
    let limit = baseLimit(name);
    if (name === EROSION) for (const bonus of limits.values()) limit += bonus;
    const family = name === burst ? ELECTRO_FLARE : name === GLACIO_BITE ? GLACIO_CHAFE : name;
    for (const bonus of statusLimits.values()) if (!bonus.status || bonus.status === family) limit += bonus.stacks;
    return limit;
  }
  const erosionLimit = () => stackLimit(EROSION);

  function markTarget(marks: NonNullable<Support['targetMark']>, owner: State, events: BattleEvent[]) {
    const hits: NonNullable<PersistentTargetMark['oncePerTarget']>[] = [];
    for (const mark of 'source' in marks ? [marks] : marks) {
      persistent.set(mark.source, { mark, owner });
      apply(mark.source, events, mark.seconds);
      if (!mark.oncePerTarget || triggered.has(mark.source)) continue;
      triggered.add(mark.source);
      hits.push(mark.oncePerTarget);
    }
    return hits;
  }

  function markModifiers(): Modifier[] {
    const result: Modifier[] = [];
    for (const { mark, owner } of persistent.values()) {
      for (const modifier of mark.modifiers?.(owner) ?? []) result.push({ source: mark.source, ...modifier });
    }
    return result;
  }

  let electroMark: string | undefined;
  function setElectroMark(name: string | undefined, events: BattleEvent[]) {
    if (electroMark && electroMark !== name) expire(electroMark, events);
    electroMark = name;
    if (name) apply(name, events);
  }
  function defeat(events: BattleEvent[]) {
    setElectroMark(undefined, events);
    for (const name of [...TUNE_SHIFTS, ...TUNE_INTERFERENCES, '偏谐恢复'])
      if (conditions.has(name)) expire(name, events);
    if (progress !== undefined) progress = 0;
    triggered.clear();
    used.clear();
    for (const name of counters.keys()) events.push({ type: 'state', state: name, active: false });
    counters.clear();
    timedCounters.clear();
    for (const name of persistent.keys()) expire(name, events);
    for (const name of marks.keys()) expire(name, events);
    for (const name of [...stackNames, FROSTBIND]) if (conditions.has(name)) expire(name, events);
    for (const name of statusLimits.keys()) expire(name, events);
  }

  function apply(name: string, events: BattleEvent[], seconds?: number) {
    for (const pair of [TUNE_SHIFTS, TUNE_INTERFERENCES]) {
      if (!pair.some(key => key === name)) continue;
      for (const key of pair) if (key !== name && conditions.has(key)) expire(key, events);
    }
    if (name === '集谐·干涉' && !strainStacks) strainStacks = 1;
    if (name === GLACIO_BITE && convertGlacio) conditions.add(GLACIO_CHAFE);
    const refresh = conditions.has(name);
    conditions.add(name);
    events.push({ type: 'debuff', target, source: name, refresh, ...(seconds !== undefined && { seconds }) });
  }

  function expire(name: string, events: BattleEvent[]) {
    const timer = timedCounters.get(name);
    if (timer) {
      const before = counters.get(name) ?? 0;
      const after = timer.independent ? Math.max(0, before - 1) : 0;
      events.push({ type: 'targetCounter', source: timer.source, name, before, after });
      if (after) counters.set(name, after);
      else {
        counters.delete(name);
        timedCounters.delete(name);
        events.push({ type: 'state', state: name, active: false });
      }
      return true;
    }
    if (convertGlacio && name === GLACIO_CHAFE && conditions.has(GLACIO_BITE)) name = GLACIO_BITE;
    if (convertGlacio && name === GLACIO_BITE && conditions.has(name)) conditions.delete(GLACIO_CHAFE);
    if (name === EMBER && ember) {
      const { source, stacks } = ember;
      events.push({ type: 'ember', source, target, action: EMBER, before: stacks, after: stacks - 1 });
      if (--ember.stacks) return true;
      ember = undefined;
    }
    if (!windows.delete(name) && !conditions.delete(name)) return false;
    if (name === electroMark) electroMark = undefined;
    if (name === '集谐·干涉') strainStacks = 0;
    persistent.delete(name);
    const entry = marks.get(name);
    if (entry) {
      marks.delete(name);
      if (entry.mark.protection) expire(entry.mark.protection.source, events);
    }
    statuses.delete(name);
    if (name === ELECTRO_FLARE && conditions.has(burst)) expire(burst, events);
    atCap.delete(name);
    const all = statusLimits.delete(name);
    if (all) {
      for (const key of stackNames) {
        if (key === EROSION) continue;
        const current = statuses.get(key);
        const after = stackLimit(key);
        if (!current || current.stacks <= after) continue;
        events.push({
          type: 'statusLimit',
          target,
          status: key,
          source: current.source,
          before: current.stacks,
          after,
        });
        current.stacks = after;
      }
    }
    if (limits.delete(name) || all) {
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

  function consumeMarks(attacker: number, events: BattleEvent[], reapplying?: string, preserve?: readonly string[]) {
    const hits: FollowUp[] = [];
    for (const [name, { applier, mark }] of marks) {
      if (preserve?.includes(name)) continue;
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
    const stacks = Math.min(stackLimit(FRAZZLE), before + effect.stacks);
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
    windows.set(effect.source, effect);
    events.push({ type: 'state', state: effect.source, active: true, seconds: effect.seconds });
  }

  function extendErosionLimit(
    { source, stacks, seconds }: NonNullable<Support['erosionLimit']>,
    events: BattleEvent[],
  ) {
    limits.set(source, stacks);
    apply(source, events, seconds);
  }

  function extendStatusLimit(
    status: NegativeStatus,
    { source, stacks, seconds }: NonNullable<Support['havocBaneLimit']>,
    events: BattleEvent[],
  ) {
    statusLimits.set(source, { stacks, status });
    apply(source, events, seconds);
  }

  function consumeHavocBane(source: number, action: string, count: number, events: BattleEvent[]) {
    if (!Number.isSafeInteger(count) || count < 1) throw new RangeError('invalid_target_stacks');
    const status = statuses.get(HAVOC_BANE);
    if (!status) return;
    const before = status.stacks;
    status.stacks = Math.max(0, before - count);
    events.push({ type: 'havocBaneConsumed', source, target, action, before, after: status.stacks });
    if (!status.stacks) expire(HAVOC_BANE, events);
  }

  function onHit(events: BattleEvent[]) {
    for (const effect of windows.values()) {
      if ('erosionLimit' in effect) extendErosionLimit(effect.erosionLimit, events);
      else {
        const { source, stacks, seconds } = effect.statusLimit;
        statusLimits.set(source, { stacks });
        apply(source, events, seconds);
      }
    }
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
    const key = name === GLACIO_CHAFE && convertGlacio ? GLACIO_BITE : name;
    const before = statuses.get(key)?.stacks ?? 0;
    const after = Math.min(stackLimit(key), before + stacks);
    statuses.set(key, { source, level, stacks: after });
    apply(key, events, key === GLACIO_BITE ? 15 : undefined);
    events.push({
      type: 'statusApplied',
      status: name,
      source,
      target,
      action,
      before,
      after,
      ...(key === GLACIO_BITE && { convertedTo: GLACIO_BITE }),
    });
    if (name === ELECTRO_FLARE && before + stacks > after) {
      const prior = statuses.get(burst)?.stacks ?? 0;
      const count = Math.min(stackLimit(burst), prior + before + stacks - after);
      statuses.set(burst, { source, level, stacks: count });
      apply(burst, events);
      events.push({ type: 'electroBurst', source, target, action, before: prior, after: count });
    }
    return true;
  }

  function frostbind(
    source: number,
    action: string,
    operation: NonNullable<Support['frostbind']>,
    events: BattleEvent[],
  ) {
    if (operation === 'remove') {
      expire(FROSTBIND, events);
      return;
    }
    const entry = statuses.get(GLACIO_BITE);
    if (!entry || entry.stacks < 10) return;
    const before = entry.stacks;
    entry.stacks -= 10;
    events.push({ type: 'frostbind', source, action, target, before, after: entry.stacks });
    if (!entry.stacks) expire(GLACIO_BITE, events);
    apply(FROSTBIND, events, 2);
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
        const key = name === GLACIO_CHAFE && convertGlacio ? GLACIO_BITE : name;
        const stacks = statuses.get(key)?.stacks ?? 0;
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

  function targetBonuses(
    amplification?:
      | (typeof periodicStatuses)[PeriodicStatus]['amplification']
      | 'fusionBurstAmplification'
      | 'glacioChafeAmplification',
  ) {
    const result: TargetModifier[] = [];
    for (const { mark } of persistent.values())
      if (mark.vulnerability) result.push({ source: mark.source, stat: 'vulnerability', value: mark.vulnerability });
    const stacks = statuses.get(HAVOC_BANE)?.stacks;
    if (stacks) result.push({ source: HAVOC_BANE, stat: 'defenseReduction', value: stacks * 0.02 });
    if (amplification)
      for (const {
        mark: { source, statusAmplification },
      } of persistent.values()) {
        if (statusAmplification) result.push({ source, stat: amplification, value: statusAmplification });
      }
    return result;
  }

  function detonateFusion(
    source: number,
    level: number | undefined,
    action: string,
    events: BattleEvent[],
    { consume, rateMultiplier = 1 }: NonNullable<Support['fusionBurst']>,
    fixedCrit?: FixedCrit,
    limit = stackLimit(FUSION_BURST),
  ) {
    events.push({
      type: 'fusionBurstDamage',
      source,
      target,
      action,
      level,
      stacks: limit,
      rateMultiplier,
      ...(fixedCrit && { fixedCrit: { ...fixedCrit } }),
      modifiers: statusModifiers(FUSION_BURST),
    });
    if (consume) expire(FUSION_BURST, events);
  }

  function statusModifiers(name: PeriodicStatus | typeof FUSION_BURST | typeof GLACIO_CHAFE) {
    const { amplification, resistance } =
      name === FUSION_BURST
        ? ({ amplification: 'fusionBurstAmplification', resistance: 'fusionResistance' } as const)
        : name === GLACIO_CHAFE
          ? ({ amplification: 'glacioChafeAmplification', resistance: 'glacioResistance' } as const)
          : periodicStatuses[name];
    return Array.from(modifiers.values())
      .flat()
      .filter(m => m.stat === resistance || m.stat === amplification || m.stat === 'vulnerability')
      .map(m => ({ ...m }))
      .concat(targetBonuses(amplification));
  }

  function consumeBurst(source: number, action: string, events: BattleEvent[]) {
    const before = statuses.get(burst)?.stacks ?? 0;
    if (before) {
      events.push({ type: 'electroBurst', source, target, action, before, after: 0 });
      expire(burst, events);
    }
    return before;
  }

  function triggerElectro(
    source: number,
    level: number | undefined,
    action: string,
    rateMultiplier: number,
    events: BattleEvent[],
    fixedCrit?: FixedCrit,
  ) {
    const status = statuses.get(ELECTRO_FLARE);
    if (!status || !(rateMultiplier > 0)) return;
    events.push({
      type: 'electroFlareDamage',
      source,
      level,
      target,
      action,
      immediate: true,
      rateMultiplier,
      stacks: status.stacks,
      rageStacks: 0,
      modifiers: statusModifiers(ELECTRO_FLARE),
      ...(fixedCrit && { fixedCrit }),
    });
  }

  function tick(name: PeriodicStatus, events: BattleEvent[], rule?: ElectroFlareRule) {
    // A boolean condition alone supplies neither a stack count nor a damage owner.
    const status = statuses.get(name);
    if (!status) return false;
    const { stacks, source, level } = status;
    const { amplification, seconds } = periodicStatuses[name];
    const active = statusModifiers(name);
    const interval = active.reduce<number>(
      (seconds, m) => (m.stat === amplification ? seconds * (m.nextIntervalMultiplier ?? 1) : seconds),
      seconds,
    );
    const snapshot = {
      source,
      target,
      stacks,
      ...(level !== undefined && { level }),
      modifiers: active,
      ...(name === EROSION || (name === FRAZZLE && protection) || stacks > 1 ? { nextIntervalSeconds: interval } : {}),
    };
    if (name === ELECTRO_FLARE) {
      const rageStacks = statuses.get(burst)?.stacks ?? 0;
      events.push({
        type: 'electroFlareDamage',
        ...snapshot,
        rageStacks,
        ...(rule?.fixedCrit && { fixedCrit: rule.fixedCrit }),
        ...(rule?.preserve && { nextIntervalSeconds: interval }),
      });
      consumeBurst(source, name, events);
      if (!rule?.preserve) status.stacks = Math.floor(stacks / 2);
      events.push({ type: 'electroFlare', action: name, source, target, before: stacks, after: status.stacks });
      if (!status.stacks) expire(name, events);
      return true;
    }
    events.push({ type: periodicStatuses[name].type, ...snapshot });
    if (name === EROSION) return true;
    if (!protection) status.stacks--;
    events.push({ type: 'frazzle', action: FRAZZLE, source, target, before: stacks, after: status.stacks });
    if (!status.stacks) expire(FRAZZLE, events);
    return true;
  }

  function currentModifiers(tags?: Pick<ActionBase, 'countsAsFrazzle' | 'countsAsErosion'>): Modifier[] {
    const bonuses = targetBonuses(
      tags?.countsAsErosion ? 'erosionAmplification' : tags?.countsAsFrazzle ? 'frazzleAmplification' : undefined,
    );
    const result: Modifier[] = [];
    for (const group of [bonuses, ...modifiers.values()])
      for (const modifier of group)
        if (
          modifier.stat !== 'electroFlareAmplification' &&
          modifier.stat !== 'fusionBurstAmplification' &&
          modifier.stat !== 'glacioChafeAmplification' &&
          (modifier.stat !== 'erosionAmplification' || tags?.countsAsErosion) &&
          (modifier.stat !== 'frazzleAmplification' || tags?.countsAsFrazzle)
        )
          result.push({ ...modifier });
    return result;
  }
  return {
    advanceTune,
    hasTuneState,
    tracksTune,
    canBreak: () => !recovering() && (progress === undefined || progress === 100),
    convertShift,
    addStrain,
    claimOnce,
    addCounters,
    counters: counters as ReadonlyMap<string, number>,
    hasCounters: () => counters.size > 0 || used.size > 0,
    strainStacks: () => strainStacks,
    apply,
    markTarget,
    markModifiers,
    hasPersistentMarks: () => persistent.size > 0,
    defeat,
    statusGrants: () => [...windows.values()].flatMap(window => window.onStatus ?? []),
    seed,
    openWindow,
    onHit,
    operateErosion,
    extendErosionLimit,
    extendStatusLimit,
    consumeHavocBane,
    openAtCap,
    addStatus,
    consumeBurst,
    setElectroMark,
    triggerElectro,
    stackLimit,
    detonateFusion,
    convertGlacio,
    frostbind,
    statusModifiers,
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
    hasWindow: (name: string) => windows.has(name) || timedCounters.has(name),
    owner: (name: string) => statuses.get(name)?.source,
    stacks: (name: string) => (name === EMBER ? ember?.stacks : statuses.get(name)?.stacks) ?? 0,
    erosionLimit,
    observe() {
      const light = statuses.get(FRAZZLE);
      const wind = statuses.get(EROSION);
      const others = [...statuses].filter(([name]) => name !== FRAZZLE && name !== EROSION);
      return {
        ...(tracksTune() && { tuning: { progress, recovering: recovering(), strainStacks, strainLimit } }),
        ...(counters.size && { targetCounters: Object.fromEntries(counters) }),
        ...(ember && { ember: { ...ember } }),
        ...(light && {
          frazzle: { stacks: light.stacks, source: light.source, preventDecay: protection !== undefined },
        }),
        ...(wind && { erosion: { stacks: wind.stacks, source: wind.source, limit: erosionLimit() } }),
        ...(limits.size && { erosionLimit: erosionLimit() }),
        ...(statusLimits.size && {
          erosionLimit: erosionLimit(),
          statusLimits: Object.fromEntries(
            stackNames.filter(name => name !== GLACIO_BITE || convertGlacio).map(name => [name, stackLimit(name)]),
          ),
        }),
        ...(windows.size && { partyHitWindows: [...windows.keys()] }),
        ...(others.length && {
          targetStacks: Object.fromEntries(others.map(([name, status]) => [name, { ...status }])),
        }),
      };
    },
  };
}
