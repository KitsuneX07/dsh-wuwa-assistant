import { startSupport, type Buff, type FollowUp, type Healing, type Support } from './support.ts';
import { startEquipment } from './equipment.ts';
import { createEstimates } from './estimates.ts';
import {
  isTargetCondition,
  type CastCommand,
  type Assumption,
  type Command,
  type Confidence,
  type Action,
  type Blocked,
  type BattleEvent,
  type BattleOptions,
  type CharacterModel,
  type CoordinatedTrigger,
  type DamageCategory,
  type Element,
  type HitEffect,
  type HitTiming,
  type Gain,
  type Input,
  type Inputs,
  type Modifier,
  type PartyDamage,
  type PeriodicDamage,
  type Resource,
  type ResourceKind,
} from './model.ts';

type ReplayAssumption = (
  | Assumption
  | { type: 'coordinatedCrit' }
  | ({ type: 'hitTiming' } & Pick<CastCommand, 'hitOffsetsMs' | 'coordinatedGapMs'>)
) & { step: number };

function resolveTiming(action: Action, command: CastCommand): HitTiming | null | undefined {
  const timing = action.damageType && action.hitTiming;
  const offsets = command.hitOffsetsMs === undefined ? timing?.offsetsMs : command.hitOffsetsMs;
  const gap = command.coordinatedGapMs;
  if (offsets === undefined) return gap === undefined ? undefined : null;
  if (
    !Array.isArray(offsets) ||
    !offsets.length ||
    offsets.length !== action.hits.length ||
    (gap !== undefined && (!Number.isSafeInteger(gap) || gap < 0))
  )
    return null;
  let previous = 0;
  for (const value of offsets) {
    if (!Number.isSafeInteger(value) || value < previous) return null;
    previous = value;
  }
  return {
    ...(command.hitOffsetsMs === undefined && timing?.source ? { source: timing.source } : {}),
    confidence: command.hitOffsetsMs === undefined && timing ? timing.confidence : 'provided',
    offsetsMs: [...offsets],
    ...(gap === undefined ? {} : { gapMs: gap }),
  };
}

export interface TeamHooks {
  activeDamage?: () => void;
  partyDamage?: (damage: PartyDamage) => void;
  advancePartyDamage?: (elapsedMs: number) => void;
  timedEvents: (
    events: BattleEvent[],
    offsetMs: number,
    trigger?: CoordinatedTrigger,
    elapsedMs?: number,
    critical?: boolean,
  ) => void;
  allyDamageTaken?: () => boolean;
  allyHit?: (coordinatedCrit?: boolean) => BattleEvent[];
  efficiency: number;
  energyBuffs?: () => number;
  uniqueBuffs?: () => Buff[];
  healRecipients?: (heal: Healing, amount: number) => { character: number; restored?: number }[];
  supportModifiers?: () => Modifier[];
  hitModifiers?: (type: DamageCategory) => Modifier[];
  share: (hundredths: number, source: string, confidence?: Confidence) => void;
  receive?: (hundredths: number, source: string, origin: number, confidence?: Confidence) => BattleEvent[];
}
export function startBattle(model: CharacterModel, options: BattleOptions, team?: TeamHooks, element?: Element) {
  const estimates = createEstimates(model.actions);

  const hp = options.hp && { ...options.hp };
  if (hp && (!Number.isFinite(hp.current) || !Number.isFinite(hp.max) || hp.current <= 0 || hp.current > hp.max))
    throw new RangeError('invalid_hp');
  const initial = structuredClone(options);
  if (initial.energyRegen !== undefined && (!Number.isFinite(initial.energyRegen) || initial.energyRegen <= 0))
    throw new RangeError('invalid_efficiency');
  const gear = startEquipment(initial.equipment ?? {}, {
    isActive: () => state.active,
    hpRatio: () => (hp ? hp.current / hp.max : undefined),
    hasHp: () => hp !== undefined,
    fixed: (amount, source, events) => fixed(amount, events, `fixed:${source}`),
    heal: (ratio, source, events) =>
      support.apply({ heals: [{ source, target: 'active', maxHpRatio: ratio }] }, events),
  });
  const echo = initial.equipment?.echo;
  function echoBlocked(): Blocked | null {
    if (!state.active) return { type: 'off_field' };
    if (!echo?.airborne && model.airborne?.(state)) return { type: 'airborne' };
    const special = echo && model.check?.(echo.source, state);
    if (special) return special;
    return echo && !gear.charges ? { type: 'cooldown', group: echo.source } : null;
  }
  const steps: Command[] = [];
  function record() {
    const assumptions: ReplayAssumption[] = [];
    for (const [index, command] of steps.entries()) {
      const step = index + 1;
      if (command.type !== 'input' && command.type !== 'execute') {
        assumptions.push({ ...command, step });
        continue;
      }
      const { coordinatedCrit, hitOffsetsMs, coordinatedGapMs } = command;
      if (coordinatedCrit) assumptions.push({ type: 'coordinatedCrit', step });
      if (hitOffsetsMs || coordinatedGapMs !== undefined)
        assumptions.push({
          type: 'hitTiming',
          step,
          ...(hitOffsetsMs && { hitOffsetsMs }),
          ...(coordinatedGapMs === undefined ? {} : { coordinatedGapMs }),
        });
    }
    return structuredClone({
      initial,
      modelVersion: model.version,
      dataVersion: model.dataVersion,
      steps,
      assumptions,
      estimates: estimates.summary(),
    });
  }

  let stamina = options.stamina;
  if (stamina !== undefined && (!Number.isFinite(stamina) || stamina < 0)) throw new RangeError('invalid_stamina');
  const sequence = options.sequence ?? 0;
  if (!Number.isInteger(sequence) || sequence < 0 || sequence > 6) throw new RangeError('invalid_sequence');
  const limits = Object.fromEntries(
    Object.entries(model.resources).map(([name, max]) => [name, model.resourceMax?.(name, sequence) ?? max]),
  );
  for (const [name, value] of Object.entries(options.resources ?? {})) {
    if (!Object.hasOwn(model.resources, name) || !Number.isFinite(value) || value < 0 || value > limits[name]) {
      throw new RangeError('invalid_resource');
    }
  }
  const resources: Record<string, Resource> = {};
  for (const [name, max] of Object.entries(limits))
    resources[name] = {
      value: options.resources?.[name] ?? (model.recharges?.[name] ? max : 0),
      max,
      confidence: 'confirmed',
    };
  // Count known gains separately. An estimated full gauge is certain only once these alone reach the cap.
  const guaranteed = Object.fromEntries(Object.entries(resources).map(([name, gauge]) => [name, gauge.value]));
  const uncertainUpper = new Set<string>();
  const passives = new Set(options.passives);
  for (const name of passives) if (!model.passives.includes(name)) throw new RangeError('unknown_passive');
  const cooldowns = new Set<string>();
  const recharges = Object.entries(model.recharges ?? {});
  for (const group of options.cooldowns ?? []) {
    const equipmentCooldown = gear.knowsCooldownGroup(group);
    if (
      !equipmentCooldown &&
      !(passives.has(group) && model.passiveCooldowns.includes(group)) &&
      !model.actions.some(action => action.cooldown === group) &&
      !model.cooldownGroups?.includes(group) &&
      !recharges.some(([, spec]) => spec.group === group)
    )
      throw new RangeError('unknown_cooldown');
    if (equipmentCooldown) gear.startCooldown(group);
    else cooldowns.add(group);
  }
  for (const [name, { group }] of recharges) {
    const { value, max } = resources[name];
    if (!Number.isInteger(value) || (value === max && cooldowns.has(group))) throw new RangeError('invalid_charge');
    if (value < max) cooldowns.add(group);
  }
  const target = options.target ?? 'enemy';

  const targetStates = options.targetStates ?? [];
  if (!Array.isArray(targetStates) || targetStates.some(name => typeof name !== 'string' || !isTargetCondition(name)))
    throw new RangeError('invalid_target_state');
  const states = new Set(options.states);
  const debuffs = new Set<string>(targetStates);
  const { targetHpRatio } = options;
  if (targetHpRatio !== undefined && (!Number.isFinite(targetHpRatio) || targetHpRatio < 0 || targetHpRatio > 1))
    throw new RangeError('invalid_target_hp');
  const state = {
    targetHpRatio,
    get energyRegen() {
      return (team?.efficiency ?? initial.energyRegen ?? 1) + localEnergyRegen() + (team?.energyBuffs?.() ?? 0);
    },
    get hpRatio() {
      return hp ? hp.current / hp.max : undefined;
    },
    active: options.active ?? true,
    debuffs,
    resources,
    states,
    passives,
    cooldowns,
    sequence,
    previous: undefined as string | undefined,
  };
  const support = startSupport(
    state,
    hp,
    initial.healingStats,
    model.lowHpHealing,
    gear.onHeal,
    () => [
      ...(model.modifiers?.({}, state) ?? []).filter(m => m.stat === 'defPercent'),
      ...gear.modifiers(),
      ...(team?.supportModifiers?.() ?? []),
    ],
    team?.healRecipients,
    team?.uniqueBuffs,
  );
  if (!model.validInitialState(state)) throw new RangeError('invalid_state');
  const echoPeriodic = echo?.skillHitPeriodic;
  const periodicDamage: readonly PeriodicDamage[] = [
    ...(model.periodicDamage ?? []),
    ...(echoPeriodic ? [{ ...echoPeriodic, hit: () => echoPeriodic.hit }] : []),
  ];
  const ticks = new Map<string, number>();
  const tickCount = (effect: PeriodicDamage) => (typeof effect.count === 'number' ? effect.count : effect.count(state));
  const snapshots = new Map<string, DamageSnapshot>();
  interface DamageSnapshot {
    state: string;
    modifiers: Modifier[];
  }
  function check(action: Action, inputs: Inputs): Blocked | null {
    if (action.swap === 'in' && state.active) return { type: 'already_active' };
    if (action.swap !== 'in' && !state.active) return { type: 'off_field' };
    // 共鸣能量不设可用性检查：零共鸣也照常施放，消耗与标称值照常记录。
    const special = model.check?.(action.id, state);
    if (special && !(special.type === 'insufficient_resource' && special.resource === 'resonance')) return special;
    const current = inputs[action.input];
    if (!current) return { type: 'unknown_action' };
    if (current !== action.id && !action.explicitVariant) return { type: 'replaced', by: current };
    if (action.cooldown && cooldowns.has(action.cooldown)) return { type: 'cooldown', group: action.cooldown };
    for (const { resource, amount } of [...(action.cost ? [action.cost] : []), ...(action.additionalCosts ?? [])]) {
      const { value } = resources[resource];
      if (resource !== 'resonance' && value < amount)
        return { type: 'insufficient_resource', resource, current: value, required: amount };
    }
    if (action.staminaCost && stamina !== undefined && stamina < action.staminaCost) {
      return { type: 'insufficient_resource', resource: 'stamina', current: stamina, required: action.staminaCost };
    }
    return null;
  }

  function estimatedSelection(action: Action, reason: Blocked | null = null) {
    const resource = action.selectionResource;
    if (!resource || resources[resource].confidence !== 'estimated') return;
    if (!reason) return resource;
    if (reason.type === 'insufficient_resource' && reason.resource === resource) return resource;
    if (
      reason.type === 'replaced' &&
      model.actions.find(other => other.id === reason.by)?.selectionResource === resource
    )
      return resource;
  }

  function observe() {
    const inputs = model.resolve(state);
    const estimatedInputs: Partial<Record<Input, string>> = {};
    const actions = Object.fromEntries(
      model.actions.map(action => [action.id, check(model.adjustAction?.(action, state) ?? action, inputs)]),
    );
    if (echo) actions[echo.source] = echoBlocked();
    for (const action of model.actions) {
      if (actions[action.id]) continue;
      const resource = estimatedSelection(model.adjustAction?.(action, state) ?? action);
      if (resource) estimatedInputs[action.input] = resource;
    }
    return {
      ...(hp ? { hp: { ...hp } } : {}),
      ...(initial.equipment ? { equipment: gear.observe() } : {}),
      buffs: support.observe(),
      states: [...states],
      ...(periodicDamage.length && {
        periodicDamage: periodicDamage
          .filter(effect => states.has(effect.state))
          .map(effect => ({
            state: effect.state,
            remaining: tickCount(effect) - (ticks.get(effect.state) ?? 0),
            interval: effect.interval,
          })),
      }),
      ...(support.periodic().length && { periodicHealing: support.periodic() }),
      debuffs: [...debuffs],
      passives: [...passives],
      ...(stamina === undefined ? {} : { stamina }),
      active: state.active,
      sequence: state.sequence,
      unmodeledSequences: Array.from({ length: sequence }, (_, i) => i + 1).filter(
        level => !model.modeledSequences.includes(level),
      ),
      resources: structuredClone(resources),
      cooldowns: [...new Set([...cooldowns, ...gear.cooldowns])],
      inputs,
      estimatedInputs,
      actions,
    };
  }

  // Hit energy is in hundredths. Keep the supplied starting fraction until the energy is spent.
  const energyBase = { ...guaranteed };
  const energyGain: Record<string, number> = {};
  interface Credit {
    kind: ResourceKind;
    source: string;
    base?: number;
    efficiency?: number;
    origin?: number;
    confidence?: 'confirmed' | 'estimated';
  }
  function recover(resource: string, hundredths: number, events: BattleEvent[], credit: Credit) {
    if (!hundredths && credit.confidence !== 'estimated') return;
    const before = resources[resource];
    energyGain[resource] = (energyGain[resource] ?? 0) + hundredths;
    const total = energyBase[resource] * 100 + energyGain[resource];
    const value = Math.min(before.max, total / 100);
    const confidence = credit.confidence ?? 'confirmed';
    if (confidence === 'estimated') uncertainUpper.add(resource);
    else if (before.confidence === 'confirmed') guaranteed[resource] = value;
    else guaranteed[resource] = Math.min(before.max, guaranteed[resource] + hundredths / 100);
    if (guaranteed[resource] === before.max) uncertainUpper.delete(resource);
    const after: Resource = {
      ...before,
      value,
      confidence: guaranteed[resource] === value && !uncertainUpper.has(resource) ? 'confirmed' : 'estimated',
    };
    resources[resource] = after;
    events.push({
      type: 'resource',
      resource,
      amount: hundredths / 100,
      confidence,
      kind: credit.kind,
      source: credit.source,
      ...(credit.base === undefined ? {} : { base: credit.base }),
      ...(credit.efficiency === undefined ? {} : { efficiency: credit.efficiency }),
      ...(credit.origin === undefined ? {} : { origin: credit.origin }),
      // 本次入账被封顶丢弃的量，按事件计，不累计。
      overflow: Math.max(0, hundredths / 100 - (value - before.value)),
      before: { ...before },
      after: { ...after },
    });
  }

  function gain(
    id: string,
    trigger: 'cast' | 'hit' | 'state' | 'damageTaken' | 'cooldownReady',
    effect: Gain | undefined,
    events: BattleEvent[],
    condition?: string,
    origin?: number,
  ) {
    if (!effect) return;
    const { resource, estimate } = effect;
    const amount = effect.amount;
    const before = resources[resource];
    const confidence = estimate ? 'estimated' : 'confirmed';
    if (estimate) {
      if (trigger === 'cast' || trigger === 'hit')
        estimates.apply(id, trigger, resource, steps.length + 1, amount, condition);
      if (estimate.mayConsumeAll) guaranteed[resource] = 0;
      if (estimate.mayBeHigher) uncertainUpper.add(resource);
    } else guaranteed[resource] = Math.min(before.max, guaranteed[resource] + amount);
    const value = Math.min(before.max, before.value + amount);
    if (guaranteed[resource] === before.max) uncertainUpper.delete(resource);
    const after: Resource = {
      max: before.max,
      value,
      confidence: guaranteed[resource] === value && !uncertainUpper.has(resource) ? 'confirmed' : 'estimated',
    };
    resources[resource] = after;
    events.push({
      type: 'resource',
      resource,
      confidence,
      amount,
      kind: trigger === 'state' ? 'state' : 'gain',
      ...(origin === undefined ? {} : { origin }),
      source:
        trigger === 'state' ? `state:${id}` : trigger === 'damageTaken' ? 'gain:damageTaken' : `gain:${id}:${trigger}`,
      overflow: Math.max(0, before.value + amount - before.max),
      before: { ...before },
      after: { ...after },
    });
  }

  function spend(
    resource: string,
    amount: number,
    id: string,
    events: BattleEvent[],
    estimated = false,
    uncertainCost = false,
  ) {
    const before = resources[resource];
    // The gauge pays what it holds. Nothing is granted first and it never goes below zero; the declared
    // cost stays on the event so an interval between two casts can be reconstructed.
    const paid = Math.min(before.value, amount);
    const after: Resource = {
      ...before,
      value: before.value - paid,
      confidence: uncertainCost ? 'estimated' : paid === before.value ? 'confirmed' : before.confidence,
    };
    resources[resource] = after;
    if (uncertainCost) uncertainUpper.add(resource);
    else if (after.value === 0) uncertainUpper.delete(resource);
    guaranteed[resource] = uncertainCost ? 0 : Math.max(0, guaranteed[resource] - paid);
    energyBase[resource] = after.value;
    energyGain[resource] = 0;
    events.push({
      type: 'resource',
      resource,
      before: { ...before },
      after: { ...after },
      amount: paid === 0 ? 0 : -paid,
      nominal: amount,
      kind: 'cost',
      source: `cost:${id}`,
      confidence: estimated || (before.confidence === 'estimated' && paid < amount) ? 'estimated' : 'confirmed',
    });
    const recharge = model.recharges?.[resource];
    if (recharge && paid > 0 && !cooldowns.has(recharge.group)) startRecharge(recharge, events);
  }

  function startRecharge({ group, seconds }: { group: string; seconds: number }, events: BattleEvent[]) {
    cooldowns.add(group);
    events.push({ type: 'cooldown', group, seconds, active: true });
  }

  function applySupport(
    effect: Support | undefined,
    source: string,
    events: BattleEvent[],
    trigger: 'cast' | 'hit' | 'state' | 'damageTaken' = 'hit',
    origin?: number,
  ) {
    if (!effect) return;
    for (const reduction of effect.damageReduction ?? []) events.push({ type: 'damageReduction', ...reduction });
    for (const cost of effect.costs ?? []) spend(cost.resource, cost.amount, source, events);
    for (const credit of effect.gains ?? []) gain(source, trigger, credit, events, undefined, origin);
    for (const name of effect.removeStates ?? []) {
      if (!states.delete(name)) continue;
      support.expire(name);
      events.push({ type: 'state', state: name, active: false });
      stateEndCooldown(name, events);
    }
    for (const { name, seconds } of effect.states ?? []) {
      states.add(name);
      events.push({ type: 'state', state: name, active: true, seconds });
    }
    for (const { group, seconds } of effect.cooldowns ?? []) {
      cooldowns.add(group);
      events.push({ type: 'cooldown', group, active: true, seconds });
    }
    if (effect.staminaGain && stamina !== undefined) {
      const before = stamina;
      stamina += effect.staminaGain;
      events.push({ type: 'stamina', before, after: stamina });
    }
    if (effect.resonance) fixed(effect.resonance, events, `fixed:${effect.resonanceSource ?? source}`);
    support.apply(effect, events);
    const skillHeal = initial.equipment?.weapon?.onSkillHeal;
    if (
      skillHeal &&
      model.actions.some(action => action.id === source && action.input === 'resonanceSkill') &&
      effect.heals?.some(heal => !heal.interval)
    )
      support.apply({ buffs: [skillHeal] }, events);
    followUps(events, effect.hits);
  }

  function stateEndCooldown(name: string, events: BattleEvent[], natural = false) {
    const effect = model.stateEndCooldowns?.[name];
    if (!effect || cooldowns.has(effect.group)) return;
    cooldowns.add(effect.group);
    const seconds = natural ? (effect.expiry?.seconds ?? effect.seconds) : effect.seconds;
    events.push({ type: 'cooldown', group: effect.group, seconds, source: name, active: true });
  }

  function localEnergyRegen() {
    return support
      .observe()
      .reduce(
        (sum, buff) =>
          sum +
          (buff.stat === 'energyRegen' && (!buff.characters || buff.characters.includes(model.id)) ? buff.value : 0),
        0,
      );
  }
  function efficiency() {
    return team ? state.energyRegen : 1;
  }
  // Only hit energy scales with energy regen. Fixed recoveries stay untouched by it.
  function energy(amount: number, events: BattleEvent[], source: string, origin?: number, confidence?: Confidence) {
    const rate = efficiency();
    recover('resonance', amount * rate, events, {
      kind: 'hit',
      source,
      base: amount / 100,
      efficiency: rate,
      origin,
      confidence,
    });
  }
  function fixed(amount: number, events: BattleEvent[], source: string, estimated = false) {
    recover('resonance', amount * 100, events, {
      kind: 'fixed',
      source,
      base: amount,
      ...(estimated && { confidence: 'estimated' }),
    });
  }
  if (team)
    team.receive = (amount, source, origin, confidence) => {
      const events: BattleEvent[] = [];
      energy(amount, events, source, origin, confidence);
      return events;
    };
  function shareEnergy(amount: number, events: BattleEvent[], source: string, confidence?: Confidence) {
    energy(amount, events, source, model.id, confidence);
    if (amount || confidence === 'estimated') team?.share(amount, source, confidence);
  }
  function recoverHit(damageId: number, events: BattleEvent[]) {
    shareEnergy(model.hitEnergy[damageId], events, `hit:${damageId}`);
  }
  // Only intervals started by a known reaction can be advanced by hit spacing.
  // Initial cooldowns have no known remaining duration and require cooldownReady.
  const coordinatedRemaining = new Map<string, number>();
  const partyRemaining = new Map<string, number>();
  function startInterval(group: string, seconds: number, events: BattleEvent[], intervals = coordinatedRemaining) {
    cooldowns.add(group);
    intervals.set(group, Math.round(seconds * 1000));
    events.push({ type: 'cooldown', group, active: true, seconds });
  }
  function advanceIntervals(elapsedMs: number, events: BattleEvent[], intervals = coordinatedRemaining) {
    if (!elapsedMs) return;
    for (const [group, remaining] of intervals) {
      if (elapsedMs < remaining) intervals.set(group, remaining - elapsedMs);
      else {
        intervals.delete(group);
        if (cooldowns.delete(group)) events.push({ type: 'cooldown', group, active: false, source: 'hitTiming' });
      }
    }
  }
  function advancePartyDamage(elapsedMs: number, events: BattleEvent[] = []) {
    advanceIntervals(elapsedMs, events, partyRemaining);
    return events;
  }
  function advanceDamageSpacing(elapsedMs: number, events: BattleEvent[]) {
    if (!elapsedMs) return;
    advancePartyDamage(elapsedMs, events);
    team?.advancePartyDamage?.(elapsedMs);
  }
  function receivePartyDamage(damage: PartyDamage, events: BattleEvent[] = []) {
    for (const { group, seconds, gain: credit } of model.onPartyDamage?.(damage, state) ?? []) {
      if (cooldowns.has(group)) continue;
      gain(group, 'hit', credit, events, undefined, damage.origin);
      startInterval(group, seconds, events, partyRemaining);
    }
    return events;
  }
  function publishDamage(events: BattleEvent[], coordinated: boolean) {
    if (!element) return;
    const damage = { origin: model.id, element, coordinated };
    receivePartyDamage(damage, events);
    team?.partyDamage?.(damage);
  }
  function receiveActiveDamage(origin: number, events: BattleEvent[] = []) {
    applySupport(model.onActiveDamage?.(state), 'activeDamage', events, 'hit', origin);
    return events;
  }
  function afterDamage(type: DamageCategory, events: BattleEvent[], coordinated = false) {
    gear.hit(type, events, debuffs);
    const effect = model.onDamage?.(type, state);
    if (effect) support.apply(effect, events);
    if (type !== 'echo') publishDamage(events, coordinated);
    if (state.active && !coordinated) {
      receiveActiveDamage(model.id, events);
      team?.activeDamage?.();
    }
  }

  function snapshotDamage(effect: PeriodicDamage): DamageSnapshot {
    const hit = effect.hit(state);
    const type = 'outroMultiplier' in hit ? 'outro' : hit.damageType;
    return {
      state: effect.state,
      modifiers: [
        ...(model.modifiers?.(type === 'outro' ? {} : { node: hit.node, damageType: type }, state) ?? []),
        ...support.modifiers(type),
        ...gear.modifiers(type),
        ...(team?.hitModifiers?.(type) ?? []),
      ],
    };
  }

  function outroHit(
    source: string,
    node: number,
    attackMultiplier: number,
    events: BattleEvent[],
    modifiers: Modifier[],
    snapshot?: string,
    damageId?: number,
  ) {
    events.push({
      type: 'outroHit',
      source: model.id,
      action: source,
      target,
      node,
      rateSource: 'description',
      attackMultiplier,
      ...(damageId !== undefined && { damageId }),
      ...(snapshot && { snapshot }),
      modifiers,
    });
    afterDamage('outro', events);
  }

  function tickDamage(effect: PeriodicDamage, events: BattleEvent[]) {
    const hit = effect.hit(state);
    const snapshot = snapshots.get(effect.state);
    if ('outroMultiplier' in hit) {
      const modifiers = snapshot
        ? snapshot.modifiers.map(modifier => ({ ...modifier }))
        : [...(model.modifiers?.({}, state) ?? []), ...support.modifiers('outro'), ...gear.modifiers('outro')];
      outroHit(hit.source, hit.node, hit.outroMultiplier, events, modifiers, snapshot?.state);
    } else followUps(events, [hit], undefined, snapshot);
    ticks.set(effect.state, (ticks.get(effect.state) ?? 0) + 1);
  }

  function followUps(
    events: BattleEvent[],
    effects: FollowUp[] = [],
    coordinatedCrit?: boolean,
    snapshot?: DamageSnapshot,
  ) {
    for (const follow of effects) {
      if (follow.consumeState && states.delete(follow.consumeState))
        events.push({ type: 'state', state: follow.consumeState, active: false });
      const { source, node, damageType, damageId, heal, cooldown } = follow;
      if (cooldown && cooldowns.has(source)) continue;
      const critical = follow.coordinated && coordinatedCrit;
      events.push({
        type: 'hit',
        source: model.id,
        action: source,
        node,
        damageType,
        ...(follow.attribute && { attribute: follow.attribute }),
        ...(follow.rateBonus && { rateBonus: follow.rateBonus }),
        ...(follow.echoLevel !== undefined
          ? {
              damageId: follow.damageId,
              attackMultiplier: follow.attackMultiplier,
              rateSource: 'echo' as const,
              skillLevel: follow.echoLevel,
            }
          : damageId === undefined
            ? { attackMultiplier: follow.attackMultiplier, rateSource: 'description' as const }
            : { damageId }),
        ...(critical ? { critical: true as const } : {}),
        ...(follow.coordinated ? { coordinated: true as const } : {}),
        target,
        ...(snapshot && { snapshot: snapshot.state }),
        modifiers: snapshot
          ? [...snapshot.modifiers.map(modifier => ({ ...modifier })), ...(follow.modifiers ?? [])]
          : [
              ...(model.modifiers?.({ damageType, node }, state) ?? []),
              ...(follow.modifiers ?? []),
              ...support.modifiers(damageType, follow.coordinated),
              ...gear.modifiers(damageType, follow.coordinated),
            ],
      });
      afterDamage(damageType, events, follow.coordinated);
      gain(source, 'hit', follow.gain, events);
      gain(source, 'hit', follow.extraGain, events);
      if (follow.cost) spend(follow.cost.resource, follow.cost.amount, source, events);
      if (follow.resonance) fixed(follow.resonance, events, `fixed:${source}`);
      if (critical && gear.coordinatedCritBuff) support.apply({ buffs: [gear.coordinatedCritBuff] }, events);
      if (follow.buff) support.apply({ buffs: [follow.buff] }, events);
      if (heal) support.apply({ heals: [heal] }, events);
      if (follow.hitEnergy) recoverHit(follow.damageId, events);
      if (follow.baseEnergy !== undefined) shareEnergy(follow.baseEnergy, events, `hit:${source}`);
      if (cooldown) startInterval(source, cooldown, events);
    }
  }
  function reactToActiveAttack(trigger: CoordinatedTrigger, coordinatedCrit?: boolean) {
    const events: BattleEvent[] = [];
    const attack = model.coordinatedAttack?.(trigger, state);
    if (!attack || cooldowns.has(attack.group)) return events;
    followUps(events, attack.hits, coordinatedCrit);
    startInterval(attack.group, attack.cooldown, events);
    return events;
  }
  if (team) {
    team.allyHit = coordinatedCrit => {
      const events: BattleEvent[] = [];
      followUps(events, model.followUps?.(undefined, state), coordinatedCrit);
      return events;
    };
  }
  function applyHitEffects(effects: HitEffect[], action: Action, events: BattleEvent[]) {
    for (const effect of effects) {
      if (effect.type === 'debuff') {
        const { replaces, ...debuff } = effect;
        if (replaces && debuffs.delete(replaces)) events.push({ type: 'state', state: replaces, active: false });
        events.push({ ...debuff, target, refresh: debuffs.has(effect.source) });
        debuffs.add(effect.source);
      } else if (effect.type === 'heal') {
        if (hp) {
          const amount = (hp.max - hp.current) * effect.missingHpRatio;
          hp.current += amount;
          events.push({ ...effect, amount });
        } else events.push(effect);
      } else if (effect.type === 'additionalDamage') {
        events.push({ ...effect, target, damageIds: [...action.hits] });
      } else if (effect.type === 'energy') {
        cooldowns.add(effect.cooldown);
        events.push({ type: 'cooldown', group: effect.cooldown, active: true, source: effect.source });
        fixed(effect.amount, events, `fixed:${effect.source}`);
      }
    }
  }

  function holdBlocked(id: string | undefined, hold: number | undefined): Blocked | null {
    if (hold === undefined) return null;
    const action = model.actions.find(action => action.id === id);
    if (
      action?.damageType &&
      action.hold &&
      Number.isInteger(hold) &&
      hold >= action.hold.min &&
      hold <= action.hold.max
    )
      return null;
    if (
      echo?.hold &&
      id === echo.source &&
      Number.isInteger(hold) &&
      hold >= (echo.hold.replace ? (echo.hold.min ?? 1) : 0) &&
      hold <= (echo.hold.replace ? (echo.hold.max ?? 64) : 64)
    )
      return null;
    return { type: 'unknown_action' };
  }

  function cast(command: CastCommand, recordStep = true) {
    const hold = command.type === 'execute' ? command.holdHits : undefined;
    const inputs = model.resolve(state);
    const id = command.type === 'input' ? inputs[command.input] : command.action;
    const holdReason = holdBlocked(id, hold);
    if (holdReason) return { ok: false as const, reason: holdReason };
    if (echo && id === echo.source) {
      if (command.hitOffsetsMs !== undefined || command.coordinatedGapMs !== undefined)
        return { ok: false as const, reason: { type: 'invalid_hit_timing' } as const };
      const reason = echoBlocked();
      if (reason) return { ok: false as const, reason };
      const events: BattleEvent[] = [{ type: 'cast', action: id }];
      support.apply({ buffs: echo.buffsOnCast }, events);
      const recovery = model.echoCastEnergy;
      if (recovery && sequence >= recovery.sequence && !cooldowns.has(recovery.source)) {
        fixed(recovery.amount, events, `fixed:${recovery.source}`);
        cooldowns.add(recovery.source);
        events.push({ type: 'cooldown', group: recovery.source, active: true, seconds: recovery.seconds });
      }
      const held = echo.hold;
      const hits =
        hold !== undefined && held
          ? [
              ...(held.replace ? [] : [echo]),
              ...Array.from({ length: hold }, () => held.repeat),
              ...(held.replace ? [] : [held.finish]),
            ]
          : [echo, ...(echo.additionalHits ?? [])];
      if (!hits.length) gear.echoHit(events);
      for (const [i, hit] of hits.entries()) {
        events.push({
          type: 'echoHit',
          attribute: echo.attribute,
          element: echo.element,
          skillLevel: echo.level,
          source: model.id,
          target,
          action: id,
          damageId: hit.damageId,
          attackMultiplier: hit.multiplier,
          modifiers: [...(model.modifiers?.({}, state) ?? []), ...support.modifiers(), ...gear.modifiers('echo')],
        });
        shareEnergy(hit.energy, events, `echo:${echo.source}`);
        if (!i) {
          gear.echoHit(events);
          if (echo.firstHitResonance) fixed(echo.firstHitResonance, events, `fixed:${echo.source}`);
          support.apply({ buffs: echo.buffs }, events);
          followUps(events, model.followUps?.(undefined, state), command.coordinatedCrit);
        }
        afterDamage('echo', events);
      }
      if (hold === undefined) support.apply({ buffs: echo.buffsAfterCombo }, events);
      applySupport({ removeStates: model.clearStatesOnEcho }, id, events);
      state.previous = undefined;
      if (recordStep) steps.push({ ...command });
      return { ok: true as const, action: id, events };
    }
    const base = model.actions.find(action => action.id === id);
    let action = base && (model.adjustAction?.(base, state) ?? base);
    if (action?.damageType && action.hold && (hold !== undefined || action.hold.defaultHits !== undefined)) {
      const extra = Array<number>((hold ?? action.hold.defaultHits ?? action.hold.min) - action.hold.min).fill(
        action.hold.damageId,
      );
      const end = action.hits.length - (action.hold.finisherHits ?? 1);
      action = {
        ...action,
        hits: [...action.hits.slice(0, end), ...extra, ...action.hits.slice(end)],
        staminaCost: (action.staminaCost ?? 0) + extra.length * (action.staminaPerExtraHit ?? 0),
      };
    }
    if (!action) return { ok: false as const, reason: { type: 'unknown_action' } as const };
    const counter = action.counter ?? (state.previous === 'dodgeSuccess' && action.input === 'basicAttack');
    const reason = check(action, inputs);
    const estimatedResource = estimatedSelection(action, reason);
    const dependency = estimatedResource ? { estimatedResource } : {};
    if (reason) return { ok: false as const, reason, ...dependency };
    const hitTiming = resolveTiming(action, command);
    if (hitTiming === null) return { ok: false as const, reason: { type: 'invalid_hit_timing' } as const };
    const events: BattleEvent[] = [
      {
        type: 'cast',
        action: action.id,
        ...dependency,
        ...(action.continuation ? { continuation: true } : {}),
        ...(action.preparation ? { preparation: true } : {}),
        ...(hitTiming ? { hitTiming } : {}),
      },
    ];
    let sent = 0;
    let gap = hitTiming?.gapMs ?? 0;
    function notifyAttack(trigger: CoordinatedTrigger, elapsed: number, offset: number, start: number) {
      if (!hitTiming) return;
      for (let i = start; i < events.length; ++i) events[i].offsetMs = offset;
      team?.timedEvents(events.slice(sent), offset, trigger, elapsed, command.coordinatedCrit);
      sent = events.length;
    }
    if (action.swap === 'out')
      for (const name of model.clearDebuffsOnExit ?? [])
        if (debuffs.delete(name)) events.push({ type: 'state', state: name, active: false });
    if (!action.continuation && !action.preparation && !action.circuitCast)
      gear.cast(action.input, events, { counter });
    if (action.consumesConcerto) gear.cast('concertoConsumed', events);
    const scheduled = periodicDamage.find(effect => effect.snapshot && effect.state === action.enter);
    const beforeExit = scheduled && action.swap === 'out' ? snapshotDamage(scheduled) : undefined;
    if (action.handover) gear.handover(events);
    if (action.swap) {
      state.active = action.swap === 'in';
      events.push({ type: 'swap', active: state.active });
      if (action.swap === 'out') gear.exit(events);
    }
    if (action.staminaCost && stamina !== undefined) {
      const before = stamina;
      stamina -= action.staminaCost;
      events.push({ type: 'stamina', before, after: stamina });
    }
    for (const { resource, amount } of [...(action.cost ? [action.cost] : []), ...(action.additionalCosts ?? [])]) {
      spend(resource, amount, action.id, events, estimatedResource === resource);
    }
    if (action.cooldown) {
      cooldowns.add(action.cooldown);
      events.push({
        type: 'cooldown',
        group: action.cooldown,
        active: true,
        ...(action.cooldownSeconds !== undefined && { seconds: action.cooldownSeconds }),
      });
    }
    if (action.extraCooldown) {
      const { group, seconds } = action.extraCooldown;
      cooldowns.add(group);
      events.push({ type: 'cooldown', group, seconds, active: true });
    }
    gain(action.id, 'cast', action.gain, events);
    gain(action.id, 'cast', action.extraGain, events);
    if (action.castEnergy) {
      const { amount, source } = action.castEnergy;
      fixed(amount, events, `fixed:${source}`, estimatedResource !== undefined);
    }
    applySupport(model.onCast?.(action, state), action.id, events, 'cast');
    if (action.handover && model.coordinatedOutro) {
      const { source, seconds, cooldown, count, damageType = 'heavy' } = model.coordinatedOutro;
      events.push({ type: 'coordinatedOutro', source, seconds, cooldown, count, damageType });
    }
    if (action.input === 'resonanceSkill' && !action.continuation && !action.preparation && !action.circuitCast) {
      const start = events.length;
      advanceDamageSpacing(gap, events);
      advanceIntervals(gap, events);
      const trigger = { type: 'skillCast' } as const;
      events.push(...reactToActiveAttack(trigger, command.coordinatedCrit));
      notifyAttack(trigger, gap, 0, start);
      gap = 0;
    }
    if (action.outro) {
      const { node, count, attackMultiplier, damageId, extraHit } = action.outro;
      const hits = Array.from({ length: count }, () => ({ attackMultiplier, damageId }));
      if (extraHit) hits.push(extraHit);
      for (const hit of hits) {
        outroHit(
          action.id,
          node,
          hit.attackMultiplier,
          events,
          [
            ...(model.modifiers?.(action, state) ?? []),
            ...(action.modifiers ?? []),
            ...support.modifiers(action.damageType),
            ...gear.modifiers(action.damageType),
          ],
          undefined,
          hit.damageId,
        );
      }
    }
    if (action.damageType)
      for (const [index, damageId] of action.hits.entries()) {
        const start = events.length;
        const offset = hitTiming?.offsetsMs[index] ?? 0;
        const elapsed = index ? offset - (hitTiming?.offsetsMs[index - 1] ?? 0) : gap + offset;
        advanceDamageSpacing(elapsed, events);
        advanceIntervals(elapsed, events);
        const rateScale = model.hitRateScale?.(action, state);
        events.push({
          type: 'hit',
          source: model.id,
          target,
          action: action.id,
          node: action.node,
          damageId,
          ...(rateScale && { rateScale: rateScale.multiplier, rateScaleConfidence: rateScale.confidence }),
          ...(action.hitRateBonus?.[damageId] && { rateBonusByLevel: action.hitRateBonus[damageId] }),
          ...(action.attribute && { attribute: action.attribute }),
          ...(action.critical && { critical: true as const }),
          damageType: action.damageType,
          modifiers: [
            ...(model.modifiers?.(action, state) ?? []),
            ...(action.modifiers ?? []),
            ...support.modifiers(action.damageType),
            ...gear.modifiers(action.damageType, false, { counter }),
          ],
        });
        const energyScale = model.hitEnergyScale?.(action, state);
        if (energyScale) {
          shareEnergy(
            model.hitEnergy[damageId] * energyScale.multiplier,
            events,
            `hit:${damageId}`,
            energyScale.confidence,
          );
        } else recoverHit(damageId, events);
        gain(action.id, 'hit', action.gainPerHit, events);
        afterDamage(action.damageType, events);
        if (
          index === 0 &&
          action.damageType === 'resonanceSkill' &&
          echoPeriodic &&
          support.observe().some(buff => buff.source === echoPeriodic.window)
        ) {
          ticks.delete(echoPeriodic.state);
          const refresh = states.has(echoPeriodic.state);
          states.add(echoPeriodic.state);
          events.push({
            type: 'debuff',
            source: echoPeriodic.state,
            target,
            refresh,
            seconds: echoPeriodic.count * echoPeriodic.interval,
          });
        }
        if (index === 0 && action.incomingHit) {
          events.push({ type: 'damageTaken' });
          gear.damageTaken(events);
          applySupport(model.onDamageTaken?.(state), 'damageTaken', events, 'damageTaken');
          team?.allyDamageTaken?.();
        }
        let paid: number | undefined;
        if (action.costPerHit) {
          const { resource, amount, estimate } = action.costPerHit;
          paid = Math.min(resources[resource].value, amount);
          if (paid > 0) {
            if (estimate) estimates.apply(action.id, 'hitCost', resource, steps.length + 1, paid);
            spend(resource, amount, action.id, events, !!estimate, !!estimate);
          }
        }
        applySupport(model.onHit?.(action, state, index, paid), action.id, events);
        const trigger = { type: 'hit', damageType: action.damageType } as const;
        if (action.damageType === 'basic' || action.damageType === 'heavy')
          events.push(...reactToActiveAttack(trigger, command.coordinatedCrit));
        if (index === 0) {
          applyHitEffects(model.onFirstHit?.(action, state) ?? [], action, events);
          followUps(events, model.followUps?.(action, state), command.coordinatedCrit);
        } else if (hitTiming) {
          // Only repeat effects eligible for any allied hit, never first-hit or chain bonuses.
          followUps(events, model.followUps?.(undefined, state), command.coordinatedCrit);
        }
        notifyAttack(trigger, elapsed, offset, start);
      }
    const window = action.gainOnHitWhile;
    if (window && states.has(window.state)) gain(action.id, 'hit', window.gain, events, window.state);
    else gain(action.id, 'hit', action.gainOnHit, events);
    if (action.enter) {
      ticks.delete(action.enter);
      if (scheduled) snapshots.set(action.enter, beforeExit ?? snapshotDamage(scheduled));
      states.add(action.enter);
      events.push({
        type: 'state',
        state: action.enter,
        active: true,
        ...(action.seconds ? { seconds: action.seconds } : {}),
      });
      model.onEnter?.(action.enter, state, (group, source) => {
        if (cooldowns.delete(group)) events.push({ type: 'cooldown', group, active: false, source });
      });
    }

    if (action.hits.length) applyHitEffects(model.afterHits?.(action, state) ?? [], action, events);
    if (action.consumeState && states.delete(action.consumeState)) {
      events.push({ type: 'state', state: action.consumeState, active: false });
      stateEndCooldown(action.consumeState, events);
    }
    followUps(events, model.onComplete?.(action, state), command.coordinatedCrit);
    applySupport(model.onFinish?.(action, state), action.id, events);
    if (hitTiming && sent < events.length) {
      const end = hitTiming.offsetsMs[hitTiming.offsetsMs.length - 1];
      for (let i = sent; i < events.length; i++) events[i].offsetMs = end;
      team?.timedEvents(events.slice(sent), end);
    }
    state.previous = action.id;
    if (recordStep) steps.push(structuredClone(command));
    return { ok: true as const, action: action.id, events, ...dependency };
  }

  function assume(change: Assumption) {
    const events: BattleEvent[] = [];
    if (change.type === 'partyIntro') {
      if (state.active) return { ok: false as const, reason: { type: 'not_applicable' } as const };
      const effect = model.onPartyIntro?.(state);
      if (!effect) return { ok: false as const, reason: { type: 'not_applicable' } as const };
      events.push(change);
      applySupport(effect, 'partyIntro', events);
    } else if (change.type === 'lethalHit') {
      const guard = model.deathProtection;
      if (!state.active) return { ok: false as const, reason: { type: 'off_field' } as const };
      if (!guard || !passives.has(guard.source))
        return { ok: false as const, reason: { type: 'no_protection' } as const };
      const { source, ratio, seconds, cooldown } = guard;
      if (cooldowns.has(source)) return { ok: false as const, reason: { type: 'cooldown', group: source } as const };
      if (!hp || !Number.isFinite(change.remainingHp) || change.remainingHp <= 0 || change.remainingHp > hp.current)
        return { ok: false as const, reason: { type: 'invalid_hp' } as const };
      hp.current = change.remainingHp;
      const attack = support.currentAttack();
      states.add(source);
      cooldowns.add(source);
      events.push(
        { type: 'shield', source, seconds, ratio, amount: attack === undefined ? undefined : attack * ratio },
        { type: 'cooldown', group: source, active: true, seconds: cooldown },
      );
    } else if (change.type === 'tuneBreak') {
      if (!state.active) return { ok: false as const, reason: { type: 'off_field' } as const };
      events.push({ type: 'tuneBreak', source: model.id });
      gear.teamTuneBreak(events);
    } else if (change.type === 'dodgeSuccess') {
      if (!state.active) return { ok: false as const, reason: { type: 'off_field' } as const };
      state.previous = 'dodgeSuccess';
      events.push({ type: 'dodgeSuccess' });
      applySupport({ removeStates: model.clearStatesOnDodgeSuccess }, 'dodgeSuccess', events);
    } else if (change.type === 'sprint') {
      if (!state.active) return { ok: false as const, reason: { type: 'off_field' } as const };
      if (!gear.knowsSprint()) return { ok: false as const, reason: { type: 'not_applicable' } as const };
      events.push({ type: 'sprint' });
      gear.sprint(events);
    } else if (change.type === 'damageTaken') {
      if (!state.active) return { ok: false as const, reason: { type: 'off_field' } as const };
      const effect = model.onDamageTaken?.(state);
      const action = model.damageTakenAction?.(state);
      const ally = team?.allyDamageTaken?.();
      if (!gear.knowsDamageTaken() && !effect && !action && !ally)
        return { ok: false as const, reason: { type: 'not_applicable' } as const };
      events.push({ type: 'damageTaken' });
      gear.damageTaken(events);
      applySupport(effect, 'damageTaken', events, 'damageTaken');
      if (action) {
        const reaction = cast({ type: 'execute', action }, false);
        if (reaction.ok) events.push(...reaction.events);
      }
    } else if (change.type === 'defeat') {
      if (!state.active) return { ok: false as const, reason: { type: 'off_field' } as const };
      if (!gear.knowsDefeat()) return { ok: false as const, reason: { type: 'not_applicable' } as const };
      events.push({ type: 'defeat' });
      gear.defeat(events);
    } else if (change.type === 'pickup') {
      const effect = model.pickup?.(change.state, state);
      if (!effect || (!state.active && !team))
        return { ok: false as const, reason: { type: 'not_applicable' } as const };
      states.delete(change.state);
      events.push(change, { type: 'state', state: change.state, active: false });
      support.apply(effect, events);
    } else if (change.type === 'allyDefeated') {
      const revival = model.allyRevival;
      if (
        !team ||
        !revival ||
        sequence < revival.sequence ||
        change.character === model.id ||
        cooldowns.has(revival.source)
      )
        return { ok: false as const, reason: { type: 'not_applicable' } as const };
      cooldowns.add(revival.source);
      events.push(
        { type: 'revival', source: revival.source, character: change.character, ratio: 1 },
        { type: 'cooldown', group: revival.source, seconds: revival.cooldown, active: true },
      );
    } else if (
      change.type === 'periodicTick' &&
      change.state !== undefined &&
      change.state === model.delayedAttack?.state
    ) {
      const next = model.delayedAttack.tick(state);
      if (!next) return { ok: false as const, reason: { type: 'not_applicable' } as const };
      events.push(change);
      followUps(events, next.hits, change.coordinatedCrit);
      applySupport(next.effect, change.state, events);
    } else if (change.type === 'periodicTick') {
      const scheduled = periodicDamage.filter(
        effect =>
          (change.state === undefined || change.state === effect.state) &&
          states.has(effect.state) &&
          (ticks.get(effect.state) ?? 0) < tickCount(effect),
      );
      const healing = support.periodic().filter(effect => change.state === undefined || change.state === effect.state);
      if (scheduled.length + healing.length > 1 || (change.state !== undefined && !scheduled.length && !healing.length))
        return { ok: false as const, reason: { type: 'not_applicable' } as const };
      const periodic = model.onPeriodicTick?.(state);
      if (!scheduled.length && !healing.length && !periodic && !state.active)
        return { ok: false as const, reason: { type: 'off_field' } as const };
      if (!scheduled.length && !healing.length && !periodic && !gear.knowsPeriodic())
        return { ok: false as const, reason: { type: 'not_applicable' } as const };
      events.push(change);
      if (scheduled[0]) {
        const effect = scheduled[0];
        tickDamage(effect, events);
        if (effect.state === echoPeriodic?.state && ticks.get(effect.state) === tickCount(effect)) {
          states.delete(effect.state);
          ticks.delete(effect.state);
          events.push({ type: 'state', state: effect.state, active: false });
        }
      }
      if (healing[0]) support.tick(healing[0].state, events);
      // A named tick advances just that damage effect.
      if (change.state === undefined) {
        if (state.active) gear.tick(events);
        if (periodic) support.apply(periodic, events);
      }
    } else if (change.type === 'periodicReset') {
      if (!state.active) return { ok: false as const, reason: { type: 'off_field' } as const };
      if (!gear.knowsPeriodicReset()) return { ok: false as const, reason: { type: 'not_applicable' } as const };
      if (!gear.reset(events)) return { ok: false as const, reason: { type: 'not_applicable' } as const };
      events.unshift({ type: 'periodicReset' });
    } else if (change.type === 'cooldownReady') {
      if (!gear.recharge(change.group) && !gear.ready(change.group) && !cooldowns.delete(change.group))
        return { ok: false as const, reason: { type: 'not_on_cooldown' } as const };
      coordinatedRemaining.delete(change.group);
      partyRemaining.delete(change.group);
      events.push({ type: 'cooldown', group: change.group, active: false });
      const recharge = recharges.find(([, { group }]) => group === change.group);
      if (recharge) {
        const [resource, spec] = recharge;
        gain(change.group, 'cooldownReady', { resource, amount: 1 }, events);
        if (resources[resource].value < resources[resource].max) startRecharge(spec, events);
      }
    } else if (change.type === 'targetState') {
      if (!isTargetCondition(change.state))
        return { ok: false as const, reason: { type: 'unknown_target_state', state: change.state } as const };
      if (change.active) {
        const refresh = debuffs.has(change.state);
        debuffs.add(change.state);
        events.push({ type: 'debuff', source: change.state, target, refresh });
      } else {
        if (!debuffs.delete(change.state)) return { ok: false as const, reason: { type: 'inactive_state' } as const };
        events.push({ type: 'state', state: change.state, active: false });
      }
    } else {
      if (model.derivedStates?.includes(change.state))
        return { ok: false as const, reason: { type: 'not_applicable' } as const };
      const wasState = states.has(change.state);
      const expiryAction = wasState && model.expiryAction?.(change.state, state);
      if (expiryAction) {
        const reaction = cast({ type: 'execute', action: expiryAction }, false);
        if (!reaction.ok) return reaction;
        steps.push({ ...change });
        return { ok: true as const, events: reaction.events };
      }
      const scheduled = wasState && periodicDamage.find(effect => effect.state === change.state);
      if (scheduled) {
        if (scheduled.state !== echoPeriodic?.state)
          for (let i = ticks.get(scheduled.state) ?? 0; i < tickCount(scheduled); ++i) tickDamage(scheduled, events);
        ticks.delete(scheduled.state);
      }
      if (model.expiringResources?.includes(change.state) && resources[change.state].value > 0) {
        const before = resources[change.state];
        const after = { ...before, value: Math.max(0, before.value - 1) };
        if (after.value === 0) {
          after.confidence = 'confirmed';
          uncertainUpper.delete(change.state);
        }
        resources[change.state] = after;
        guaranteed[change.state] = Math.max(0, guaranteed[change.state] - 1);
        events.push({
          type: 'resource',
          resource: change.state,
          before,
          after,
          amount: after.value - before.value,
          kind: 'state',
          source: `state:${change.state}`,
          confidence: after.confidence,
        });
      } else if (
        !states.delete(change.state) &&
        !debuffs.delete(change.state) &&
        !support.expire(change.state) &&
        !gear.expire(change.state)
      )
        return { ok: false as const, reason: { type: 'inactive_state' } as const };
      if (wasState) support.expire(change.state);
      events.push({ type: 'state', state: change.state, active: false });
      stateEndCooldown(change.state, events, true);
      for (const [name, effect] of Object.entries(model.stateEndCooldowns ?? {})) {
        if (effect.expiry?.state !== change.state || !states.delete(name)) continue;
        events.push({ type: 'state', state: name, active: false });
        stateEndCooldown(name, events, true);
      }
      followUps(events, model.onExpiry?.(change.state, state), undefined, snapshots.get(change.state));
      snapshots.delete(change.state);
      applySupport(model.onExpiryEffect?.(change.state, state), change.state, events, 'state');
      const resource = model.exhaustOnExpiry?.[change.state];
      if (resource) {
        state.previous = undefined;
        const before = resources[resource];
        const after: Resource = { value: 0, max: before.max, confidence: 'confirmed' };
        guaranteed[resource] = 0;
        uncertainUpper.delete(resource);
        resources[resource] = after;
        events.push({
          type: 'resource',
          resource,
          confidence: before.confidence,
          amount: -before.value,
          kind: 'state',
          source: `state:${change.state}`,
          before: { ...before },
          after: { ...after },
        });
      }
    }
    steps.push({ ...change });
    return { ok: true as const, events };
  }

  function run(commands: readonly Command[]) {
    const events: BattleEvent[][] = [];
    for (const [index, command] of commands.entries()) {
      const result = command.type === 'execute' || command.type === 'input' ? cast(command) : assume(command);
      if (!result.ok)
        return {
          ...result,
          estimatedResource: 'estimatedResource' in result ? result.estimatedResource : undefined,
          step: index + 1,
          state: observe(),
          events,
          estimates: estimates.summary(),
        };
      events.push(result.events);
    }
    return { ok: true as const, state: observe(), events, estimates: estimates.summary() };
  }

  /** Blocked reason for a named action without casting it. Same rules as a cast. */
  function blocked(action: string): Blocked | null {
    const base = model.actions.find(candidate => candidate.id === action);
    const resolved = base && (model.adjustAction?.(base, state) ?? base);
    if (!resolved) return { type: 'unknown_action' };
    return check(resolved, model.resolve(state));
  }

  function coordinatedHit() {
    const effect = model.coordinatedOutro;
    if (!effect || cooldowns.has(effect.source)) return [];
    const events: BattleEvent[] = [
      {
        type: 'outroHit',
        damageId: effect.damageId?.(sequence),
        source: model.id,
        action: effect.source,
        target,
        node: effect.node,
        rateSource: 'description',
        attackMultiplier: effect.multiplier(sequence),
        modifiers: [...(model.modifiers?.({}, state) ?? []), ...support.modifiers(), ...gear.modifiers()],
      },
    ];
    startInterval(effect.source, effect.cooldown, events);
    gear.hit('outro', events, debuffs);
    publishDamage(events, effect.coordinated);
    const action = model.actions.find(action => action.id === effect.source);
    if (action) support.apply(model.onHit?.(action, state, 0) ?? {}, events);
    return events;
  }

  function receiveTuneBreak() {
    const events: BattleEvent[] = [];
    gear.teamTuneBreak(events);
    return events;
  }

  return {
    coordinatedHit,
    advanceIntervals,
    advancePartyDamage,
    reactToActiveAttack,
    receiveTuneBreak,
    receivePartyDamage,
    receiveActiveDamage,
    receiveFixed: (amount: number, source: string) => {
      const events: BattleEvent[] = [];
      fixed(amount, events, source);
      return events;
    },
    receiveAllyDamageTaken: () => {
      const effect = model.onDamageTaken?.(state);
      const events: BattleEvent[] = [];
      applySupport(effect, 'damageTaken', events, 'damageTaken');
      return events;
    },
    receiveHealing: support.receiveHealing,
    activeBuffs: support.observe,
    estimateCatalog: estimates.catalog,
    timingCatalog: () =>
      structuredClone(
        model.actions.flatMap(a => (a.damageType && a.hitTiming ? [{ action: a.id, ...a.hitTiming }] : [])),
      ),
    observe,
    blocked,
    record,
    run,
    input: (input: Input) => cast({ type: 'input', input }),
    execute: (action: string) => cast({ type: 'execute', action }),
    assumeDodgeSuccess: () => assume({ type: 'dodgeSuccess' }),
    assumeSprint: () => assume({ type: 'sprint' }),
    assumeDamageTaken: () => assume({ type: 'damageTaken' }),
    assumeDefeat: () => assume({ type: 'defeat' }),
    assumePeriodicTick: () => assume({ type: 'periodicTick' }),
    assumePeriodicReset: () => assume({ type: 'periodicReset' }),
    assumeStateExpired: (state: string) => assume({ type: 'stateExpired', state }),
    assumeCooldownReady: (group: string) => assume({ type: 'cooldownReady', group }),
    assumeTargetState: (state: string, active = true) => assume({ type: 'targetState', state, active }),
  };
}
