import {
  buffAppliesToOwner,
  startSupport,
  type ActiveBuff,
  type Buff,
  type FollowUp,
  type HealingTargets,
  type ShieldDetails,
  type Support,
} from './support.ts';
import { startEquipment, type EchoHit } from './equipment.ts';
import { createEntryHealing } from './entry-healing.ts';
import { unisonRules, trackUnison } from './unison.ts';
import { createTarget } from './target.ts';
import { createEstimates } from './estimates.ts';
import {
  resolveTuning,
  isElementDefenseIgnore,
  isPeriodicStatus,
  isStatusDamage,
  type StatusDamage,
  type TuneBreak,
  EMBER,
  EROSION,
  FRAZZLE,
  TARGET_RANKS,
  actionHitCount,
  gainList,
  isSkillAction,
  isTargetCondition,
  targetConditionMet,
  type CastCommand,
  type CastGrant,
  type Assumption,
  type Command,
  type Confidence,
  type Action,
  type ActionBase,
  type AllyCast,
  type StatusApplication,
  type PartyStatus,
  type UnisonEvent,
  type PartyStatusEffect,
  type NegativeStatus,
  ELECTRO_FLARE,
  type PartyTuneEvent,
  type FusionBurstRule,
  type ElectroFlareRule,
  type RuptureResponse,
  FUSION_BURST,
  HAVOC_BANE,
  GLACIO_CHAFE,
  GLACIO_BITE,
  FROSTBIND,
  type GlacioBiteRule,
  type Blocked,
  type BattleEvent,
  type BattleOptions,
  type CharacterModel,
  type CoordinatedTrigger,
  type DamageCategory,
  type EchoCast,
  type Element,
  NEGATIVE_STATUSES,
  type HitEffect,
  type HitReaction,
  type HackHit,
  type HitCost,
  type HitModifier,
  type HitTiming,
  type Gain,
  type Input,
  type Inputs,
  type Modifier,
  type PartyDamage,
  type PartyShield,
  type ProtectionTrigger,
  type ShieldGrant,
  type PeriodicDamage,
  type PeriodicResource,
  type RateScale,
  type Resource,
  type ResourceKind,
  type TargetMark,
  type TargetEvent,
  type TargetTrigger,
} from './model.ts';

type ReplayAssumption = (
  | Assumption
  | { type: 'coordinatedCrit' }
  | { type: 'echoCondition'; condition: 'counter' | 'specialCounter' }
  | ({ type: 'hitTiming' } & Pick<CastCommand, 'hitOffsetsMs' | 'coordinatedGapMs'>)
) & { step: number };

function rateFields(scale?: RateScale) {
  return scale && { rateScale: scale.multiplier, rateScaleConfidence: scale.confidence };
}

function resolveTiming(action: Action, command: CastCommand): HitTiming | null | undefined {
  const timing = action.damageType && action.hitTiming;
  const offsets = command.hitOffsetsMs === undefined ? timing?.offsetsMs : command.hitOffsetsMs;
  const gap = command.coordinatedGapMs;
  if (offsets === undefined) return gap === undefined ? undefined : null;
  if (
    !Array.isArray(offsets) ||
    !offsets.length ||
    offsets.length !== actionHitCount(action) ||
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

type BiteSnapshot = GlacioBiteRule & { owner: number; level?: number };
type ActiveStatusStat = 'glacioChafeAmplification' | 'electroFlareAmplification';

export interface TeamHooks {
  unisonRules?: ReturnType<typeof unisonRules>;
  respondingToUnison?: () => boolean;
  partyUnison?: (event: UnisonEvent | { type: 'buff'; origin: number }) => void;
  allyGlacioBite?: () => BiteSnapshot | undefined;
  activeStatusBuffs?: (stat: ActiveStatusStat) => Modifier[];
  closeAllyWindows?: (key: string) => void;
  targetEvent?: (event: TargetEvent) => boolean;
  statusDamage?: (event: StatusDamage) => void;
  partyElements?: readonly Element[];
  members?: readonly number[];
  activeId?: () => number;
  hasState?: (name: string) => boolean;
  entry?: (after: BattleEvent) => void;
  partyStatus?: (event: PartyStatus) => PartyStatusEffect[];
  relay?: (effect: NonNullable<Support['outroRelay']>, events: BattleEvent[]) => void;
  endRelay?: (name: string) => void;
  allyCast?: (cast: AllyCast, after: BattleEvent) => void;
  allyHitEscape?: (reaction?: HitReaction) => 'guard' | 'escape' | undefined;
  partyCast?: (action: string, castInput: Input) => (CastGrant & { origin: number })[];
  shieldAllies?: (shield: ShieldDetails) => void;
  partyShield?: (shield: PartyShield) => ShieldGrant[];
  shieldReceived?: (shield: PartyShield, after: BattleEvent) => void;
  activeStaminaGain?: (amount: number) => void;
  statusApplied?: (application: StatusApplication, events: BattleEvent[]) => Buff[];
  partyTuneEvent?: (event: PartyTuneEvent) => Buff[];
  transferAllyStrain?: (event: TuneBreak) => void;
  creditFusionDefeat?: boolean;
  creditGlacioDefeat?: () => boolean;
  activeAllyGlacio?: (after: BattleEvent) => void;
  allyElectroRule?: () => ElectroFlareRule | undefined;
  convertAllyBurst?: (origin: number, added: number) => void;
  refillAllyElectro?: () => void;
  allyFusionRule?: () => FusionBurstRule | undefined;
  refillAllyFusion?: () => void;
  convertFrazzle?: () => void;
  enemy?: ReturnType<typeof createTarget>;
  automaticCast?: (command: CastCommand, events: BattleEvent[], land: () => BattleEvent[]) => void;
  beforeContinuation?: (command: Command, events: BattleEvent[], root?: BattleEvent[]) => void;
  activeHp?: () => BattleOptions['hp'];
  checkAllyHpTriggers?: () => void;
  activeDamage?: (triggerEcho: boolean) => void;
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
  prepareAllyProtection?: (trigger: ProtectionTrigger) => (() => void) | undefined;
  allyHit?: (coordinatedCrit?: boolean) => BattleEvent[];
  efficiency: number;
  energyBuffs?: () => number;
  uniqueBuffs?: () => ActiveBuff[];
  healingTargets?: HealingTargets;
  supportModifiers?: () => Modifier[];
  hitModifiers?: (type: DamageCategory) => Modifier[];
  share: (hundredths: number, source: string, confidence?: Confidence) => void;
  receive?: (hundredths: number, source: string, origin: number, confidence?: Confidence) => BattleEvent[];
}
export function startBattle(model: CharacterModel, options: BattleOptions, team?: TeamHooks, element?: Element) {
  const estimates = createEstimates(model.actions, model.periodicResources);

  const hp = options.hp && { ...options.hp };
  if (hp && (!Number.isFinite(hp.current) || !Number.isFinite(hp.max) || hp.current <= 0 || hp.current > hp.max))
    throw new RangeError('invalid_hp');
  const initial = structuredClone(options);
  if (initial.level !== undefined && (!Number.isSafeInteger(initial.level) || initial.level < 1))
    throw new RangeError('invalid_level');
  if (initial.critRate !== undefined && !Number.isFinite(initial.critRate)) throw new RangeError('invalid_crit');
  if (initial.energyRegen !== undefined && (!Number.isFinite(initial.energyRegen) || initial.energyRegen <= 0))
    throw new RangeError('invalid_efficiency');
  const gear = startEquipment(initial.equipment ?? {}, {
    erosionStacks: () => state.erosionStacks,
    applyBuffs: (buffs, events) => support.apply({ buffs }, events),
    closeAllyWindows: team?.closeAllyWindows,
    applyTargetModifiers: (effects, events) => enemy.applyModifiers(effects, events),
    isActive: () => state.active,
    energyRegen: () => state.energyRegen,
    resonance: () => state.resources.resonance?.value,
    hpRatio: () => (hp ? hp.current / hp.max : undefined),
    hasHp: () => hp !== undefined,
    fixed: (amount, source, events) => fixed(amount, events, `fixed:${source}`),
    heal: (ratio, source, events) =>
      support.apply({ heals: [{ source, target: 'active', maxHpRatio: ratio }] }, events),
  });
  const echo = initial.equipment?.echo;
  let alternate = false;
  function currentEcho() {
    return alternate ? echo?.alternate : echo;
  }
  function timeStop() {
    const name = model.timeStopState;
    return name && state.active && states.has(name) ? name : undefined;
  }
  function toolBlocked(): Blocked | null {
    if (!state.active) return { type: 'off_field' };
    const stop = timeStop();
    return stop ? { type: 'pending_state', state: stop } : null;
  }
  function echoBlocked(): Blocked | null {
    const blocked = toolBlocked();
    if (blocked) return blocked;
    if (!echo?.airborne && model.airborne?.(state)) return { type: 'airborne' };
    const special = echo && model.check?.(echo.source, state);
    if (special) return special;
    return echo && !gear.charges && !(echo.recast && states.has(echo.recast.state))
      ? { type: 'cooldown', group: echo.source }
      : null;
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
      if (command.type === 'execute' && command.echoCondition)
        assumptions.push({ type: 'echoCondition', condition: command.echoCondition, step });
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
      ...(openingEvents.length && { openingEvents }),
      modelVersion: model.version,
      dataVersion: model.dataVersion,
      steps,
      assumptions,
      estimates: estimates.summary(),
    });
  }

  const { staminaMax } = initial;
  let stamina = initial.stamina ?? staminaMax;
  if (staminaMax !== undefined && (!Number.isFinite(staminaMax) || staminaMax <= 0 || (stamina ?? 0) > staminaMax))
    throw new RangeError('invalid_stamina');
  if (stamina !== undefined && (!Number.isFinite(stamina) || stamina < 0)) throw new RangeError('invalid_stamina');
  const sequence = options.sequence ?? 0;
  if (!Number.isInteger(sequence) || sequence < 0 || sequence > 6) throw new RangeError('invalid_sequence');
  const coordinatedOutro = sequence >= (model.coordinatedOutro?.sequenceMin ?? 0) ? model.coordinatedOutro : undefined;
  const states = new Set(options.states);
  const resonanceMode = initial.resonanceMode === undefined ? model.resonanceModes?.[0] : initial.resonanceMode;
  if (resonanceMode !== undefined) {
    if (!model.resonanceModes?.includes(resonanceMode)) throw new RangeError('invalid_resonance_mode');
    // Store the resolved choice so replay does not depend on a later change of default.
    initial.resonanceMode = resonanceMode;
  }
  const passives = new Set(options.passives);
  for (const name of passives) if (!model.passives.includes(name)) throw new RangeError('unknown_passive');
  const rescue = model.lowHpRescue;
  const unlockedRescue =
    rescue && ('passive' in rescue ? passives.has(rescue.passive) : sequence >= rescue.sequence) ? rescue : undefined;
  const passiveRegen = model.passiveEnergyRegen;
  const baseEnergyRegen =
    (team?.efficiency ?? initial.energyRegen ?? 1) +
    (passiveRegen && passives.has(passiveRegen.passive) ? passiveRegen.value : 0) +
    gear.leadEnergyRegen;
  const opening = model.initialResources?.({ passives, sequence, states, resonanceMode });
  if (opening) initial.resources = { ...opening, ...initial.resources };
  const limits = Object.fromEntries(
    Object.entries(model.resources).map(([name, max]) => [
      name,
      model.resourceMax?.(name, sequence, states, resonanceMode, passives) ?? max,
    ]),
  );
  for (const [name, value] of Object.entries(initial.resources ?? {})) {
    if (!Object.hasOwn(model.resources, name) || !Number.isFinite(value) || value < 0 || value > limits[name]) {
      throw new RangeError('invalid_resource');
    }
  }
  const resources: Record<string, Resource> = {};
  for (const [name, max] of Object.entries(limits))
    resources[name] = {
      value: initial.resources?.[name] ?? (model.recharges?.[name] ? max : 0),
      max,
      confidence: 'confirmed',
    };
  // Count known gains separately. An estimated full gauge is certain only once these alone reach the cap.
  const guaranteed = Object.fromEntries(Object.entries(resources).map(([name, gauge]) => [name, gauge.value]));
  const uncertainUpper = new Set<string>();
  const cooldowns = new Set<string>();
  // No clock: reductions can prove a cooldown has ended, but cannot infer elapsed time.
  const cooldownUpperMs = new Map<string, number>();
  // Only these two kinds of interval can also advance with explicit hit spacing.
  const coordinatedRemaining = new Map<string, number>();
  const partyRemaining = new Map<string, number>();
  const durations = [cooldownUpperMs, coordinatedRemaining, partyRemaining];
  const rechargeByResource = Object.fromEntries(
    Object.entries(model.recharges ?? {}).map(([name, spec]) => {
      const seconds = typeof spec.seconds === 'function' ? spec.seconds(sequence) : spec.seconds;
      if (!Number.isFinite(seconds) || seconds <= 0) throw new RangeError('invalid_charge');
      return [name, { ...spec, seconds }] as const;
    }),
  );
  const recharges = Object.entries(rechargeByResource);
  for (const group of options.cooldowns ?? []) {
    const equipmentCooldown = gear.knowsCooldownGroup(group);
    if (
      !equipmentCooldown &&
      !(passives.has(group) && model.passiveCooldowns.includes(group)) &&
      !model.actions.some(action => action.cooldown === group) &&
      !model.cooldownGroups?.includes(group) &&
      !model.targetCooldownGroups?.includes(group) &&
      unlockedRescue?.source !== group &&
      !recharges.some(([, spec]) => spec.group === group)
    )
      throw new RangeError('unknown_cooldown');
    if (equipmentCooldown) gear.startCooldown(group);
    else cooldowns.add(group);
  }
  for (const [name, { group, amount = 1 }] of recharges) {
    const { value, max } = resources[name];
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new RangeError('invalid_charge');
    if (!Number.isInteger(value) || (value === max && cooldowns.has(group))) throw new RangeError('invalid_charge');
    if (value < max) cooldowns.add(group);
  }
  const target = options.target ?? 'enemy';
  const targetRank = initial.targetRank ?? 'overlord';
  if (!TARGET_RANKS.includes(targetRank)) throw new RangeError('invalid_target_rank');

  const targetStates = options.targetStates ?? [];
  if (!Array.isArray(targetStates) || targetStates.some(name => typeof name !== 'string' || !isTargetCondition(name)))
    throw new RangeError('invalid_target_state');
  let tool: CharacterModel['handoverTool'];
  const tuning = resolveTuning(model, resonanceMode);
  const enemy = team?.enemy ?? createTarget(target, targetStates, [tuning], !!model.glacioBite);
  const baseBoost = initial.tuneBoost ?? tuning?.baseBoost ?? 0;
  if (!Number.isFinite(baseBoost) || baseBoost < 0) throw new RangeError('invalid_tune_boost');
  const baseTuneEfficiency = initial.tuneProgressEfficiency ?? 1;
  if (!Number.isFinite(baseTuneEfficiency) || baseTuneEfficiency < 0) throw new RangeError('invalid_tune_efficiency');
  function tuneStat(stat: 'tuneBoost' | 'tuneProgressEfficiency') {
    const mods: Modifier[] = [...support.modifiers(), ...gear.modifiers(), ...(team?.supportModifiers?.() ?? [])];
    // Use this recipient's modifiers once, without querying another derived state getter.
    const efficiency = mods.reduce(
      (sum, m) => (m.stat === 'tuneProgressEfficiency' ? sum + m.value : sum),
      baseTuneEfficiency,
    );
    if (stat === 'tuneProgressEfficiency') return efficiency;
    let boost = baseBoost;
    for (const m of mods) {
      if (m.stat !== 'tuneBoost') continue;
      boost += m.value;
      const scale = m.tuneBoostByEfficiency;
      if (!scale) continue;
      const steps = Math.floor(Math.max(0, efficiency - scale.threshold) / scale.step + 1e-9);
      boost += Math.min(scale.cap, steps * scale.perStep);
    }
    return boost;
  }
  enemy.seed(model.id, initial);
  const debuffs = new Set<string>();
  const { targetHpRatio, targetMaxHp } = options;
  if (targetMaxHp !== undefined && (!Number.isFinite(targetMaxHp) || targetMaxHp <= 0))
    throw new RangeError('invalid_target_hp');
  if (targetHpRatio !== undefined && (!Number.isFinite(targetHpRatio) || targetHpRatio < 0 || targetHpRatio > 1))
    throw new RangeError('invalid_target_hp');
  const unison = trackUnison(model.id, team?.unisonRules ?? unisonRules([{ model, options: initial }]));
  const state = {
    get unisonStacks() {
      return unison.count();
    },
    get respondingToUnison() {
      return unison.eligible && !!team?.respondingToUnison?.();
    },
    get electroFlareStacks() {
      return enemy.stacks(ELECTRO_FLARE);
    },
    get electroFlareLimit() {
      return enemy.stackLimit(ELECTRO_FLARE);
    },
    get resonanceMode() {
      return resonanceMode;
    },
    partyElements: team?.partyElements ?? (element ? [element] : []),
    targetRank,
    targetHpRatio,
    targetCounters: enemy.counters,
    get strainStacks() {
      return enemy.strainStacks();
    },
    get tuneBoost(): number {
      return tuneStat('tuneBoost');
    },
    get tuneProgressEfficiency(): number {
      return tuneStat('tuneProgressEfficiency');
    },
    get critRate(): number {
      const modifiers = [
        ...(model.modifiers?.({}, state) ?? []),
        ...support.modifiers(),
        ...gear.modifiers(),
        ...(team?.supportModifiers?.() ?? []),
      ];
      return modifiers.reduce(
        (rate, modifier) => rate + (modifier.stat === 'critRate' ? modifier.value : 0),
        initial.critRate ?? 0,
      );
    },
    get energyRegen() {
      return baseEnergyRegen + localEnergyRegen() + (team?.energyBuffs?.() ?? 0);
    },
    get stamina() {
      return stamina;
    },
    get maxHp(): number | undefined {
      return support.currentMaxHp();
    },
    get hpRatio() {
      return hp ? hp.current / hp.max : undefined;
    },
    active: options.active ?? true,
    get debuffs() {
      return debuffs.size ? new Set([...enemy.conditions, ...debuffs]) : enemy.conditions;
    },
    get frazzleStacks() {
      return enemy.stacks(FRAZZLE);
    },
    get glacioBiteStacks() {
      return enemy.stacks(GLACIO_BITE);
    },
    get fusionBurstStacks() {
      return enemy.stacks(FUSION_BURST);
    },
    get emberStacks() {
      return enemy.stacks(EMBER);
    },
    get havocBaneStacks() {
      return enemy.stacks(HAVOC_BANE);
    },
    get havocBaneLimit() {
      return enemy.stackLimit(HAVOC_BANE);
    },
    get erosionStacks() {
      return enemy.stacks(EROSION);
    },
    get erosionLimit() {
      return enemy.erosionLimit();
    },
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
    (shield, events, target) => {
      receiveShield(shield, events);
      if (target === 'team') team?.shieldAllies?.(shield);
    },
    model.lowHpHealing,
    gear,
    () => [...gear.modifiers(), ...(team?.supportModifiers?.() ?? [])],
    () =>
      (model.modifiers?.({}, state) ?? []).filter(
        (m): m is Modifier & { stat: 'defPercent' } => m.stat === 'defPercent',
      ),
    team?.healingTargets,
    team?.uniqueBuffs,
    team?.hasState,
  );
  const entryHealing = createEntryHealing(
    team?.members ?? [model.id],
    id => (id === model.id ? hp : team?.healingTargets?.(id)[0]?.hp),
    (heal, events) => support.apply({ heals: [heal] }, events),
  );
  const untilExit = new Set<string>();
  if (!model.validInitialState(state)) throw new RangeError('invalid_state');
  const echoPeriodic = echo?.skillHitPeriodic;
  const activeDamageHit = echo?.activeDamageHit;
  let remainingEchoHits = 0;
  let pickupRecipient: number | undefined;
  function openActiveEcho(events: BattleEvent[], recipient?: number) {
    if (!activeDamageHit) return;
    pickupRecipient = recipient;
    remainingEchoHits = activeDamageHit.count;
    states.add(activeDamageHit.state);
    events.push({ type: 'state', state: activeDamageHit.state, active: true, seconds: activeDamageHit.seconds });
  }
  const field = echo?.castPeriodic;
  type ScheduledDamage = PeriodicDamage | NonNullable<typeof field>;
  const periodicDamage: readonly ScheduledDamage[] = [
    ...(field ? [field] : []),
    ...(model.periodicDamage ?? []),
    ...(echoPeriodic ? [{ ...echoPeriodic, hit: () => echoPeriodic.hit }] : []),
  ];
  const ticks = new Map<string, number>();
  const delayed = model.delayedAttack ?? [];
  const delayedAttacks = 'state' in delayed ? [delayed] : delayed;
  const tickCount = (effect: ScheduledDamage) =>
    typeof effect.count === 'number' ? effect.count : effect.count(state);
  const snapshots = new Map<string, DamageSnapshot>();
  interface DamageSnapshot {
    state: string;
    modifiers: HitModifier[];
  }
  function resolveAction(id: string | undefined) {
    if (id === undefined) return;
    const base = model.actions.find(action => action.id === id);
    return base && (model.adjustAction?.(base, state) ?? base);
  }
  function check(action: Action, inputs: Inputs): Blocked | null {
    if (action.swap === 'in' && state.active) return { type: 'already_active' };
    if (action.swap !== 'in' && !state.active) return { type: 'off_field' };
    // 共鸣能量不设可用性检查：零共鸣也照常施放，消耗与标称值照常记录。
    if (action.swap === 'out' && !action.handover && states.has('同奏')) {
      const replacement = model.actions.find(a => a.handover);
      if (replacement) return { type: 'replaced', by: replacement.id };
    }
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
    if (
      action.staminaCost &&
      !action.staminaCostAllowExhaustion &&
      stamina !== undefined &&
      stamina < action.staminaCost
    ) {
      return { type: 'insufficient_resource', resource: 'stamina', current: stamina, required: action.staminaCost };
    }
    if (action.swap === 'out') {
      const pending = model.actionOnExit?.(state);
      if (pending) {
        const next = resolveAction(pending);
        if (!next || next.swap) return { type: 'unknown_action' };
        return check(next, inputs);
      }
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
    const entryHeals = entryHealing.observe();
    const periodicHealing = support.periodic('heal');
    const periodicResonance = support.periodic('resonance');
    const estimatedInputs: Partial<Record<Input, string>> = {};
    const actions = Object.fromEntries(
      model.actions.map(action => [action.id, check(model.adjustAction?.(action, state) ?? action, inputs)]),
    );
    if (echo) actions[echo.source] = echoBlocked();
    if (tool) actions[tool.action] = toolBlocked();
    // Several buttons can resolve to one action. Explicit variants may share a button without being selected.
    for (const input of Object.keys(inputs) as Input[]) {
      const id = inputs[input];
      if (!id || actions[id] !== null) continue;
      const action = resolveAction(id);
      const resource = action && estimatedSelection(action);
      if (resource) estimatedInputs[input] = resource;
    }
    return {
      ...(hp ? { hp: { ...hp } } : {}),
      ...(model.resonanceModes && { resonanceMode, resonanceModes: [...model.resonanceModes] }),
      ...(initial.equipment
        ? {
            equipment: {
              ...gear.observe(),
              ...(echo?.alternate && { nextEcho: alternate ? echo.alternate.source : echo.source }),
            },
          }
        : {}),
      ...unison.observe(),
      buffs: support.observe(),
      states: [...states],
      ...(activeDamageHit &&
        remainingEchoHits > 0 && {
          activeDamageHit: {
            state: activeDamageHit.state,
            remaining: remainingEchoHits,
            ...(pickupRecipient !== undefined && { recipient: pickupRecipient }),
            interval: activeDamageHit.interval,
          },
        }),
      ...(periodicDamage.length && {
        periodicDamage: periodicDamage
          .filter(effect => states.has(effect.state))
          .map(effect => ({
            state: effect.state,
            remaining: tickCount(effect) - (ticks.get(effect.state) ?? 0),
            interval: typeof effect.interval === 'function' ? effect.interval(state) : effect.interval,
          })),
      }),
      ...(entryHeals.length && { entryHealing: entryHeals }),
      ...(periodicHealing.length && { periodicHealing }),
      ...(periodicResonance.length && { periodicResonance }),
      ...(model.periodicResources && {
        periodicResources: model.periodicResources
          .filter(periodicResourceEnabled)
          .map(({ state, interval }) => ({ state, interval })),
      }),
      debuffs: [...state.debuffs],
      ...enemy.observe(),
      ...(enemy.tracksTune() && { tuneBoost: state.tuneBoost, tuneProgressEfficiency: state.tuneProgressEfficiency }),
      passives: [...passives],
      ...(stamina === undefined ? {} : { stamina }),
      ...(staminaMax === undefined ? {} : { staminaMax }),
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

  type SupportTrigger = 'cast' | 'hit' | 'state' | 'damageTaken' | 'dodgeSuccess' | 'shield';
  function gain(
    id: string,
    trigger: SupportTrigger | 'cooldownReady' | 'periodicGain',
    effect: Gain | undefined,
    events: BattleEvent[],
    { condition, origin, hitIndex }: { condition?: string; origin?: number; hitIndex?: number } = {},
  ) {
    if (!effect) return;
    const { resource, estimate } = effect;
    const amount = effect.amount;
    const before = resources[resource];
    const confidence = estimate ? 'estimated' : 'confirmed';
    if (estimate) {
      if (trigger === 'cast' || trigger === 'hit' || trigger === 'periodicGain')
        estimates.apply(id, trigger, resource, steps.length + 1, amount, condition, hitIndex);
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
      ...(hitIndex === undefined ? {} : { hitIndex }),
      ...(origin === undefined ? {} : { origin }),
      source:
        trigger === 'state'
          ? `state:${id}`
          : trigger === 'damageTaken' || trigger === 'dodgeSuccess'
            ? `gain:${trigger}`
            : `gain:${id}:${trigger}`,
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
    {
      estimated = false,
      uncertainCost = false,
      hitIndex,
    }: {
      estimated?: boolean;
      uncertainCost?: boolean;
      hitIndex?: number;
    } = {},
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
      ...(hitIndex === undefined ? {} : { hitIndex }),
      source: `cost:${id}`,
      confidence: estimated || (before.confidence === 'estimated' && paid < amount) ? 'estimated' : 'confirmed',
    });
    const recharge = rechargeByResource[resource];
    if (recharge && paid > 0 && !cooldowns.has(recharge.group)) startCooldown(recharge.group, recharge.seconds, events);
    return paid;
  }

  function startCooldown(
    group: string,
    seconds: number | undefined,
    events: BattleEvent[],
    source?: string,
    timer = cooldownUpperMs,
  ) {
    cooldowns.add(group);
    for (const current of durations) current.delete(group);
    if (seconds !== undefined) timer.set(group, Math.round(seconds * 1000));
    events.push({
      type: 'cooldown',
      group,
      active: true,
      ...(seconds !== undefined && { seconds }),
      ...(source && { source }),
    });
  }

  function finishCooldown(group: string, events: BattleEvent[], source?: string) {
    cooldowns.delete(group);
    for (const current of durations) current.delete(group);
    events.push({ type: 'cooldown', group, active: false, ...(source && { source }) });
    if (group === unlockedRescue?.source) checkRescue(events);
    const recharge = recharges.find(([, spec]) => spec.group === group);
    if (recharge) {
      const [resource, spec] = recharge;
      gain(group, 'cooldownReady', { resource, amount: spec.amount ?? 1 }, events);
      if (resources[resource].value < resources[resource].max) startCooldown(group, spec.seconds, events);
    }
  }

  function checkRescue(events: BattleEvent[]) {
    const rule = unlockedRescue;
    if (!rule || !states.has(rule.state) || cooldowns.has(rule.source)) return;
    const recipient = team ? team.healingTargets?.('lowest')[0]?.hp : state.active ? hp : undefined;
    if (!recipient || recipient.current <= 0 || recipient.current >= recipient.max * rule.threshold) return;
    const amount = 'maxHpRatio' in rule ? { maxHpRatio: rule.maxHpRatio } : { flat: rule.flat, ratio: rule.ratio };
    support.apply({ heals: [{ source: rule.source, target: 'lowest', ...amount }] }, events);
    if (rule.consumeState && removeState(rule.state)) events.push({ type: 'state', state: rule.state, active: false });
    startCooldown(rule.source, rule.cooldown, events);
  }

  function checkActiveHp(events: BattleEvent[] = []) {
    checkRescue(events);
    for (const rule of support.lowHpHeals()) {
      if (cooldowns.has(rule.source)) continue;
      const targetHp = state.active ? hp : team?.activeHp?.();
      if (!targetHp || targetHp.current >= targetHp.max * rule.threshold) continue;
      support.healMissing(rule.source, (targetHp.max - targetHp.current) * rule.missingHpRatio, events);
      startCooldown(rule.source, rule.cooldown, events);
    }
    return events;
  }

  function convertFrazzle(events: BattleEvent[] = []) {
    const rule = model.frazzleConversion;
    if (!rule) return events;
    const origin = enemy.owner(FRAZZLE);
    const start = events.length;
    const stacks = enemy.convertFrazzle(model.id, initial.level, events);
    if (stacks) {
      resolveStatusDamage(events, start);
      publishStatus('consumed', FRAZZLE, events, stacks);
      gear.cast('applyEmber', events);
      gain(EMBER, 'hit', { resource: rule.resource, amount: stacks * rule.perStack }, events, { origin });
    }
    return events;
  }

  function setResourceMax(resource: string, max: number, source: string, events: BattleEvent[]) {
    const before = resources[resource];
    if (before.max === max) return;
    const value = Math.min(max, before.value);
    guaranteed[resource] = Math.min(max, guaranteed[resource]);
    if (guaranteed[resource] === max) uncertainUpper.delete(resource);
    const after: Resource = {
      max,
      value,
      confidence: guaranteed[resource] === value && !uncertainUpper.has(resource) ? 'confirmed' : 'estimated',
    };
    resources[resource] = after;
    energyBase[resource] = value;
    energyGain[resource] = 0;
    events.push({
      type: 'resource',
      kind: 'state',
      resource,
      source: `state:${source}`,
      before: { ...before },
      after: { ...after },
      amount: value - before.value,
      confidence: after.confidence,
    });
  }

  function shieldGrant(shield: PartyShield) {
    return model.onPartyShield?.(shield, state);
  }
  function observeShield(shield: PartyShield, events: BattleEvent[]) {
    const effect = model.onShieldReceived?.(shield, state);
    if (effect) applySupport(effect, effect.source ?? shield.source, events, 'shield', shield.recipient);
  }
  function receiveShield(shield: ShieldDetails, events: BattleEvent[], origin = model.id) {
    events.push({ ...shield, type: 'shield', origin, recipient: model.id });
    gear.cast('shield', events, { source: shield.source });
    const received = { source: shield.source, origin, recipient: model.id, recipientState: state };
    const own = shieldGrant(received);
    const grants = team?.partyShield?.(received) ?? [];
    if (own) grants.unshift(own);
    for (const { buff, cooldown } of grants) {
      if (cooldown && cooldowns.has(cooldown.group)) continue;
      support.apply({ buffs: [buff] }, events);
      if (cooldown) startCooldown(cooldown.group, cooldown.seconds, events);
    }
    observeShield(received, events);
    team?.shieldReceived?.(received, events[events.length - 1]);
  }
  function applyCastGrant(grant: CastGrant & { origin: number }, events: BattleEvent[]) {
    if ('gain' in grant) gain(grant.source, 'cast', grant.gain, events, { origin: grant.origin });
    else receiveShield({ source: grant.source, seconds: grant.shieldSeconds }, events, grant.origin);
  }
  function castGrant(origin: number, action: string, castInput: Input) {
    const effect = model.onPartyCast?.({ origin, action, castInput }, state);
    if (effect) return { ...effect, origin: model.id };
  }
  function receiveAllyCast(cast: AllyCast) {
    const events: BattleEvent[] = [];
    applySupport(model.onAllyCast?.(cast, state), cast.action, events, 'cast', cast.origin);
    return events;
  }
  function dodgeSuccess(events: BattleEvent[]) {
    state.previous = 'dodgeSuccess';
    events.push({ type: 'dodgeSuccess' });
    applySupport({ removeStates: model.clearStatesOnDodgeSuccess }, 'dodgeSuccess', events);
    applySupport(model.onDodgeSuccess?.(state), 'dodgeSuccess', events, 'dodgeSuccess');
  }
  // Check the owner's state before committing any damage, then resolve the proc after the hit.
  function prepareProtection(trigger: ProtectionTrigger) {
    const effect = model.onProtectionTrigger?.(trigger, state);
    if (effect) return (events: BattleEvent[]) => applySupport(effect, 'damageTaken', events, 'damageTaken');
  }
  function consumeHitEscape(events: BattleEvent[], reaction?: HitReaction) {
    const effect = model.onHitEscape?.(state, reaction);
    if (!effect) return;
    applySupport(effect, 'damageTaken', events, 'damageTaken');
    return effect.dodgeOnEscape === false ? ('guard' as const) : ('escape' as const);
  }
  function escapeHit(events: BattleEvent[], reaction?: HitReaction) {
    if (!state.active) return;
    const airborne = model.airborne?.(state) ?? state.previous === '起跳';
    const result = consumeHitEscape(events, reaction) ?? team?.allyHitEscape?.(reaction);
    if (result === 'escape') return airborne ? 'airborne' : 'grounded';
    return result;
  }
  function receiveTuneEvent(event: PartyTuneEvent, events: BattleEvent[]) {
    const effect = model.onPartyTuneEvent?.(event, state);
    if (!effect) return [];
    const progress = effect.tuneProgress;
    if (progress && !cooldowns.has(progress.group) && enemy.advanceTune(model.id, progress.amount, events))
      startInterval(progress.group, progress.seconds, events, partyRemaining);
    applySupport(effect, event.type === 'shift' ? event.shift : event.action, events, 'hit', event.origin);
    return effect.originBuffs ?? [];
  }
  function publishTuneEvent(event: PartyTuneEvent, events: BattleEvent[]) {
    const buffs = [...receiveTuneEvent(event, events), ...(team?.partyTuneEvent?.(event) ?? [])];
    if (event.type === 'shift') buffs.push(...gear.statusBuffs(event.shift));
    grantApplierBuffs(buffs, events);
  }
  function ruptureHit(hit: RuptureResponse, response: boolean, events: BattleEvent[]) {
    events.push({ type: 'tuneRuptureDamage', ...hit, ...tuneSnapshot() });
    publishTuneEvent(
      { type: 'rupture', action: hit.action, response, origin: model.id, originActive: state.active },
      events,
    );
  }
  function hackHit(hit: HackHit, response: boolean, events: BattleEvent[]) {
    events.push({ type: 'tuneHackDamage', ...hit, response, ...tuneSnapshot(true) });
  }
  function receiveUnison(event: UnisonEvent | { type: 'buff'; origin: number }, events: BattleEvent[]) {
    if (event.type !== 'gained') unison.grant(event.origin, event.type === 'responded', events);
    if (event.type !== 'buff') {
      if (!timeStop()) gear.partyUnison(event.origin, events);
      applySupport(model.onPartyUnison?.(event, state), '同奏', events, 'state', event.origin);
    }
  }
  function publishUnison(type: UnisonEvent['type'] | 'buff', events: BattleEvent[]) {
    const event = { type, origin: model.id };
    if (type !== 'buff') {
      events.push({ type: 'unison', action: type, origin: model.id });
      if (!timeStop()) gear.cast(type === 'gained' ? 'gainUnison' : 'respondUnison', events);
    }
    receiveUnison(event, events);
    team?.partyUnison?.(event);
  }
  function receiveStatus(application: StatusApplication, events: BattleEvent[]) {
    const effect = model.onPartyStatusApplied?.(application, state);
    if (effect) applySupport(effect, application.action, events, 'hit', application.origin);
    return effect?.originBuffs ?? [];
  }
  function publishStatus(
    type: PartyStatus['type'],
    status: PartyStatus['status'],
    events: BattleEvent[],
    count?: number,
  ) {
    if (!model.onPartyStatus && !team?.partyStatus) return;
    if (type === 'consumed') {
      if (!count) return;
      events.push({ type: 'statusConsumed', source: model.id, status, count });
    }
    const event: PartyStatus = { type, status, origin: model.id, originStates: new Set(states), count };
    const grants: Buff[] = [];
    for (const effect of [model.onPartyStatus?.(event, state), ...(team?.partyStatus?.(event) ?? [])]) {
      if (effect?.limit && status !== '电磁爆发') {
        const before = state.electroFlareLimit;
        enemy.extendStatusLimit(status, effect.limit, events);
        if (state.electroFlareLimit > before) maintainElectro(events);
      }
      if (effect?.originBuffs) grants.push(...effect.originBuffs);
    }
    grantApplierBuffs(grants, events);
  }
  function statusApplied(
    status: StatusApplication['status'],
    action: string,
    events: BattleEvent[],
    converted = false,
    amounts?: Pick<StatusApplication, 'added' | 'burstAdded'>,
  ) {
    const application = { status, action, origin: model.id, originActive: state.active, converted, ...amounts };
    publishStatus('applied', status, events);
    grantStatusEffects(events);
    const local = receiveStatus(application, events);
    // Check the cap after stacking. A simultaneous grant from multiple wearers applies only once.
    grantApplierBuffs(
      [...local, ...gear.statusBuffs(status), ...(team?.statusApplied?.(application, events) ?? [])],
      events,
    );
    if (activeDamageHit?.appliedStatus === status) triggerEchoHit(events);
  }
  function grantApplierBuffs(grants: Buff[], events: BattleEvent[]) {
    if (grants.length) {
      const strongest = new Map<string, Buff>();
      for (const buff of grants) {
        const key = `${buff.source}/${buff.stat}`;
        if ((strongest.get(key)?.value ?? -Infinity) < buff.value) strongest.set(key, buff);
      }
      support.apply({ buffs: [...strongest.values()] }, events);
    }
  }
  function glacioBite(origin: number): BiteSnapshot | undefined {
    if (!model.glacioBite) return;
    return { owner: model.id, level: initial.level, ...model.glacioBite(origin, state) };
  }
  function frontlineBuffs(stat: ActiveStatusStat) {
    return team?.activeStatusBuffs?.(stat) ?? (state.active ? activeStatusBuffs(stat) : []);
  }
  function activeStatusBuffs(stat: ActiveStatusStat) {
    const strongest = new Map<string, Modifier>();
    for (const m of [...gear.modifiers(), ...support.modifiers()]) {
      if (m.stat !== stat) continue;
      if ((strongest.get(m.source)?.value ?? -Infinity) < m.value) strongest.set(m.source, m);
    }
    return [...strongest.values()];
  }
  function applyGlacio(action: string, count: number, events: BattleEvent[]) {
    if (!Number.isSafeInteger(count) || count < 0) throw new RangeError('invalid_target_stacks');
    for (let i = 0; i < count; i++) {
      enemy.addStatus(model.id, initial.level, action, { name: GLACIO_CHAFE, stacks: 1 }, events);
      gear.applyStatus(GLACIO_CHAFE, events);
      // This application can unlock a new tier, starting with the next application.
      const rule = glacioBite(model.id) ?? team?.allyGlacioBite?.();
      const key = rule ? GLACIO_BITE : GLACIO_CHAFE;
      const stacks = enemy.stacks(key);
      const limit = enemy.stackLimit(key);
      statusApplied(GLACIO_CHAFE, action, events, enemy.convertGlacio);
      const modifiers = enemy.statusModifiers(GLACIO_CHAFE);
      if (rule?.amplification)
        modifiers.push({ source: GLACIO_BITE, stat: 'glacioChafeAmplification', value: rule.amplification });
      for (const { source, value } of frontlineBuffs('glacioChafeAmplification'))
        modifiers.push({ source, stat: 'glacioChafeAmplification', value });
      const hit = {
        type: 'glacioChafeDamage' as const,
        action,
        target,
        origin: model.id,
        bite: !!rule,
        stacks,
        limit,
        ...(rule?.finalMultiplier !== undefined && { finalMultiplier: rule.finalMultiplier }),
      };
      const start = events.length;
      events.push({ ...hit, source: model.id, level: initial.level, modifiers });
      if (rule?.extraRate)
        events.push({
          ...hit,
          source: rule.owner,
          level: rule.level,
          extraRate: rule.extraRate,
          modifiers: [...modifiers],
        });
      resolveStatusDamage(events, start);
      if (!rule && stacks === limit) {
        enemy.expire(GLACIO_CHAFE, events);
        publishStatus('consumed', GLACIO_CHAFE, events, stacks);
      }
      if (state.active) team?.activeAllyGlacio?.(events[events.length - 1]);
    }
  }
  function electroRule() {
    return model.electroFlare?.(state);
  }
  function partyElectro() {
    return electroRule() ?? team?.allyElectroRule?.();
  }
  function convertBurst(origin: number, added: number, events: BattleEvent[]) {
    const conversion = electroRule()?.conversion;
    if (!conversion || !added) return;
    const count = enemy.consumeBurst(model.id, conversion.source, events);
    if (!count) return;
    gain(conversion.source, 'hit', { resource: conversion.resource, amount: added }, events, { origin });
    publishStatus('consumed', '电磁爆发', events, count);
  }
  let refilling = false;
  let refillActive = false;
  function refillElectro(events: BattleEvent[]) {
    if (refilling) return;
    const rule = electroRule()?.refill;
    const entering = !refillActive && !!rule;
    refillActive = !!rule;
    if (!rule) {
      enemy.setElectroMark(undefined, events);
      return;
    }
    const before = state.electroFlareStacks;
    if ((entering || !before) && rule.ready && !enemy.conditions.has(rule.mark))
      enemy.setElectroMark(rule.mark, events);
    const marked = enemy.conditions.has(rule.mark);
    const desired = marked ? Math.min(rule.cap, state.electroFlareLimit) : 1;
    if (before >= desired) return;
    refilling = true;
    try {
      applyNegative({ name: ELECTRO_FLARE, stacks: desired - before }, rule.source, events);
      // The application itself can open a new limit (e.g. a party field).
      const extra = marked ? Math.min(rule.cap, state.electroFlareLimit) - state.electroFlareStacks : 0;
      if (extra > 0) applyNegative({ name: ELECTRO_FLARE, stacks: extra }, rule.source, events);
    } finally {
      refilling = false;
    }
  }
  function maintainElectro(events: BattleEvent[]) {
    if (model.electroFlare) refillElectro(events);
    team?.refillAllyElectro?.();
  }
  function fusionRule() {
    return model.fusionBurst?.(state);
  }
  function refillFusion(events: BattleEvent[]) {
    const action = fusionRule()?.refillAction;
    if (!action || state.fusionBurstStacks) return;
    enemy.addStatus(model.id, initial.level, action, { name: FUSION_BURST, stacks: 1 }, events);
    gear.applyStatus(FUSION_BURST, events);
    statusApplied(FUSION_BURST, action, events);
  }
  function maintainFusion(events: BattleEvent[]) {
    if (state.fusionBurstStacks) return;
    refillFusion(events);
    if (!state.fusionBurstStacks) team?.refillAllyFusion?.();
  }
  function detonateFusion(
    action: string,
    effect: NonNullable<Support['fusionBurst']>,
    events: BattleEvent[],
    limit?: number,
  ) {
    const spent = effect.consume ? state.fusionBurstStacks : 0;
    const rule = fusionRule() ?? team?.allyFusionRule?.();
    const start = events.length;
    enemy.detonateFusion(model.id, initial.level, action, events, effect, rule?.fixedCrit, limit);
    resolveStatusDamage(events, start);
    if (spent) publishStatus('consumed', FUSION_BURST, events, spent);
    if (effect.consume) maintainFusion(events);
  }
  function grantStatusEffects(events: BattleEvent[]) {
    for (const grant of enemy.statusGrants()) applySupport(grant, 'status', events);
  }
  function receiveTargetEvent(event: TargetEvent, events: BattleEvent[]) {
    let cleared = false;
    if (event.type === 'defeat') {
      for (const group of model.targetCooldownGroups ?? []) {
        if (!cooldowns.has(group)) continue;
        finishCooldown(group, events, 'defeat');
        cleared = true;
      }
    }
    const effect = model.onTargetEvent?.(event, state);
    if (!effect) return cleared;
    const source = event.action?.id ?? event.type;
    // An observer hit may immediately revisit the same target mark. Arm its interval first.
    if (effect.negativeStatus && effect.cooldowns?.length) {
      const { cooldowns, ...rest } = effect;
      applySupport({ cooldowns }, source, events, 'hit', event.origin);
      applySupport(rest, source, events, 'hit', event.origin);
    } else applySupport(effect, source, events, 'hit', event.origin);
    return true;
  }
  function publishTargetEvent(
    trigger: TargetTrigger,
    events: BattleEvent[],
    hit?: Pick<TargetEvent, 'action' | 'index' | 'coordinated' | 'source'>,
  ) {
    if (!model.onTargetEvent && !team?.targetEvent && !(trigger.type === 'defeat' && model.targetCooldownGroups))
      return false;
    const event = {
      ...trigger,
      originActive: trigger.origin !== undefined && state.active,
      originStates: new Set(trigger.origin === undefined ? [] : states),
      ...hit,
    };
    const local = receiveTargetEvent(event, events);
    return team?.targetEvent?.(event) || local;
  }
  function receiveStatusDamage(event: StatusDamage, events: BattleEvent[]) {
    if (event.type !== 'glacioChafeDamage') {
      for (const modifier of support.modifiers()) {
        if (modifier.stat === 'defenseIgnore') event.modifiers.push({ ...modifier, stat: 'defenseIgnore' });
      }
    }
    const statuses: Record<StatusDamage['type'], NegativeStatus> = {
      erosionDamage: EROSION,
      frazzleDamage: FRAZZLE,
      glacioChafeDamage: GLACIO_CHAFE,
      fusionBurstDamage: FUSION_BURST,
      electroFlareDamage: ELECTRO_FLARE,
    };
    if (event.type === 'electroFlareDamage') {
      for (const { source, value } of frontlineBuffs('electroFlareAmplification'))
        event.modifiers.push({ source, stat: 'electroFlareAmplification', value });
    }
    publishStatus('damage', statuses[event.type], events);
    if (event.type === 'electroFlareDamage' && event.rageStacks)
      publishStatus('consumed', '电磁爆发', events, event.rageStacks);
    publishTargetEvent({ type: 'statusDamage', origin: model.id, damageType: event.type }, events, {
      source: 'action' in event ? event.action : undefined,
    });
    grantStatusEffects(events);
  }
  function resolveStatusDamage(events: BattleEvent[], start: number) {
    for (const event of events.slice(start)) {
      if (!isStatusDamage(event)) continue;
      if (event.source === model.id) receiveStatusDamage(event, events);
      else team?.statusDamage?.(event);
    }
  }
  function removeState(name: string) {
    if (!states.delete(name)) return false;
    team?.endRelay?.(name);
    untilExit.delete(name);
    support.expire(name);
    return true;
  }

  function periodicResourceEnabled(tick: PeriodicResource) {
    if ('staminaCost' in tick && (!state.active || stamina === undefined || stamina <= 0)) return false;
    return tick.enabled(state);
  }

  function spendStamina(amount: number, events: BattleEvent[]) {
    if (stamina === undefined) return false;
    const before = stamina;
    stamina -= Math.min(stamina, amount);
    events.push({ type: 'stamina', before, after: stamina });
    return before > 0 && stamina === 0;
  }

  function receiveStamina(amount: number, events: BattleEvent[]) {
    if (stamina === undefined || (model.staminaRecoveryBlockedBy && states.has(model.staminaRecoveryBlockedBy))) return;
    const before = stamina;
    stamina = Math.min(staminaMax ?? Infinity, stamina + amount);
    if (stamina === before) return;
    events.push({ type: 'stamina', before, after: stamina });
  }

  // A cast can apply a shift on several hits. Delayed fields have no casting action.
  type ShiftCast = { input: Input; triggered?: Set<string> };
  function applyNegative(negative: NonNullable<Support['negativeStatus']>, source: string, events: BattleEvent[]) {
    if (negative.name === GLACIO_CHAFE) return applyGlacio(source, negative.stacks, events);
    const electro = negative.name === ELECTRO_FLARE;
    const before = electro ? state.electroFlareStacks : 0;
    const prior = electro ? enemy.stacks('电磁爆发') : 0;
    if (!enemy.addStatus(model.id, initial.level, source, negative, events)) return;
    const amounts = electro
      ? { added: state.electroFlareStacks - before, burstAdded: enemy.stacks('电磁爆发') - prior }
      : undefined;
    if (amounts?.burstAdded) {
      convertBurst(model.id, amounts.burstAdded, events);
      team?.convertAllyBurst?.(model.id, amounts.burstAdded);
    }
    gear.applyStatus(negative.name, events);
    const limit = enemy.stackLimit(negative.name);
    statusApplied(negative.name, source, events, false, amounts);
    if (negative.name === FUSION_BURST) {
      const rule = fusionRule() ?? team?.allyFusionRule?.();
      if (state.fusionBurstStacks >= Math.min(rule?.threshold ?? Infinity, limit))
        detonateFusion(source, { consume: true }, events, limit);
    }
  }

  function applySupport(
    effect: Support | undefined,
    source: string,
    events: BattleEvent[],
    trigger: SupportTrigger = 'hit',
    origin?: number,
    shiftCast?: ShiftCast,
  ) {
    if (!effect) return;
    if (hp && effect.hpChange) {
      const change = effect.hpChange;
      const before = hp.current;
      if ('capRatio' in change) hp.current = Math.min(before, hp.max * change.capRatio);
      else if ('restoreRatio' in change) hp.current = Math.min(hp.max, before + hp.max * change.restoreRatio);
      else if (before >= hp.max * (change.skipBelowRatio ?? 0)) hp.current = before * (1 - change.currentHpLossRatio);
      if (hp.current !== before) events.push({ type: 'hpChange', source, before, after: hp.current, max: hp.max });
      if (hp.current < before) {
        checkActiveHp(events);
        team?.checkAllyHpTriggers?.();
      }
    }
    if (effect.targetCounters) enemy.addCounters(model.id, effect.targetCounters, events);
    if (effect.resourceMax) setResourceMax(effect.resourceMax.resource, effect.resourceMax.max, source, events);
    const markHits = effect.targetMark && enemy.markTarget(effect.targetMark, state, events);
    if (effect.frazzle && effect.frazzle.stacks > 0) {
      enemy.addFrazzle(model.id, initial.level, source, effect.frazzle, events);
      gear.applyStatus(FRAZZLE, events);
      if (model.frazzleConversion) convertFrazzle(events);
      else team?.convertFrazzle?.();
      statusApplied(FRAZZLE, source, events, !state.frazzleStacks);
    }
    if (effect.ember) {
      enemy.changeEmber(model.id, source, effect.ember, events);
      if ('stacks' in effect.ember) gear.cast('applyEmber', events);
    }
    if (effect.partyHitWindow) enemy.openWindow(effect.partyHitWindow, events);
    if (effect.erosionLimit) enemy.extendErosionLimit(effect.erosionLimit, events);
    if (effect.erosionAtCap) enemy.openAtCap(effect.erosionAtCap, events);
    if (effect.havocBaneLimit) enemy.extendStatusLimit(HAVOC_BANE, effect.havocBaneLimit, events);
    if (effect.havocBane && effect.havocBane !== 'fill') {
      const before = state.havocBaneStacks;
      enemy.consumeHavocBane(model.id, source, effect.havocBane.consume, events);
      publishStatus('consumed', HAVOC_BANE, events, before - state.havocBaneStacks);
    }
    if (effect.havocBane === 'fill') applyNegative({ name: HAVOC_BANE, stacks: state.havocBaneLimit }, source, events);
    // For an entry that both starts a field and adds stacks, observe the empty target first.
    const fieldApplication = effect.negativeStatus?.name === ELECTRO_FLARE && effect.states && model.electroFlare;
    if (effect.negativeStatus && !fieldApplication) applyNegative(effect.negativeStatus, source, events);
    if (effect.frostbind) {
      const before = state.glacioBiteStacks;
      enemy.frostbind(model.id, source, effect.frostbind, events);
      publishStatus('consumed', GLACIO_CHAFE, events, before - state.glacioBiteStacks);
    }
    if (effect.erosion) {
      const operations = 'length' in effect.erosion ? effect.erosion : [effect.erosion];
      for (const operation of operations) {
        const start = events.length;
        const before = state.erosionStacks;
        const applied = enemy.operateErosion(model.id, initial.level, source, operation, events);
        const spent = before - state.erosionStacks;
        const conversion = 'convert' in operation ? events.slice(start).find(e => e.type === 'conversion') : undefined;
        resolveStatusDamage(events, start);
        if (spent > 0) publishStatus('consumed', EROSION, events, spent);
        if (conversion)
          for (const status of NEGATIVE_STATUSES) {
            if (conversion.removed[status]) publishStatus('consumed', status, events, conversion.removed[status]);
          }
        if (!applied) continue;
        gear.applyStatus(EROSION, events);
        statusApplied(EROSION, source, events, 'convert' in operation);
      }
    }
    for (const name of effect.removeTargetModifiers ?? []) enemy.removeModifiers(name, events);
    if (effect.targetModifiers) enemy.applyModifiers(effect.targetModifiers, events);
    if (effect.tuneShift) {
      enemy.apply(effect.tuneShift, events, 25);
      if (effect.refreshStrain && effect.tuneShift === '集谐·偏移' && enemy.strainStacks())
        enemy.apply('集谐·干涉', events, 30);
      if (!timeStop()) {
        if (shiftCast) shiftCast.triggered ??= new Set();
        gear.cast('applyTuneShift', events, {
          source,
          tuneShift: effect.tuneShift,
          tuneShiftCast: shiftCast?.input,
          triggeredShiftKeys: shiftCast?.triggered,
        });
      }
      publishTuneEvent(
        { type: 'shift', shift: effect.tuneShift, origin: model.id, originActive: state.active },
        events,
      );
    }
    for (const reduction of effect.damageReduction ?? []) events.push({ type: 'damageReduction', ...reduction });
    for (const cost of effect.costs ?? []) spend(cost.resource, cost.amount, source, events);
    for (const credit of effect.gains ?? []) gain(source, trigger, credit, events, { origin });
    for (const name of effect.removeStates ?? []) {
      if (!removeState(name)) continue;
      events.push({ type: 'state', state: name, active: false });
      stateEndCooldown(name, events);
    }
    for (const { name, seconds, resetTicks } of effect.states ?? []) {
      if (resetTicks) {
        ticks.delete(name);
        const scheduled = model.periodicDamage?.find(effect => effect.snapshot && effect.state === name);
        if (scheduled) snapshots.set(name, snapshotDamage(scheduled));
      }
      const gained = name === '同奏' && !states.has(name);
      states.add(name);
      events.push({ type: 'state', state: name, active: true, seconds });
      if (gained) publishUnison('gained', events);
    }
    if (effect.clearUnisonBuffs) unison.clear(events);
    if (effect.unisonBuff && unison.eligible) publishUnison('buff', events);
    for (const { group, seconds, hitTiming } of effect.cooldowns ?? [])
      startCooldown(group, seconds, events, undefined, hitTiming ? partyRemaining : undefined);
    for (const group of effect.cooldownResets ?? []) {
      if (cooldowns.has(group)) finishCooldown(group, events, source);
    }
    for (const { group, seconds } of effect.cooldownReductions ?? []) {
      if (!cooldowns.has(group) || !(seconds > 0)) continue;
      events.push({ type: 'cooldownReduction', group, seconds, source });
      const timer = durations.find(current => current.has(group));
      if (timer) advanceCooldown(timer, group, Math.round(seconds * 1000), events, source);
    }
    if (effect.fillStamina && stamina !== undefined)
      receiveStamina(Math.max(0, (staminaMax ?? initial.stamina ?? stamina) - stamina), events);
    else if (effect.staminaGain) receiveStamina(effect.staminaGain, events);
    if (effect.resonance) fixed(effect.resonance, events, `fixed:${effect.resonanceSource ?? source}`);
    support.apply(effect, events);
    if (effect.entryHealing)
      entryHealing.grant(effect.entryHealing, team?.activeId?.() ?? (state.active ? model.id : undefined), events);
    if (effect.outroRelay) team?.relay?.(effect.outroRelay, events);
    for (const hit of effect.ruptureHits ?? []) ruptureHit(hit, false, events);
    for (const hit of effect.hackHits ?? []) hackHit(hit, false, events);
    if (effect.fusionBurst) detonateFusion(source, effect.fusionBurst, events);
    if (effect.electroFlareDamage) {
      const start = events.length;
      enemy.triggerElectro(
        model.id,
        initial.level,
        source,
        effect.electroFlareDamage,
        events,
        partyElectro()?.fixedCrit,
      );
      resolveStatusDamage(events, start);
    }
    if (model.electroFlare && (effect.states || effect.removeStates)) refillElectro(events);
    if (fieldApplication && effect.negativeStatus) applyNegative(effect.negativeStatus, source, events);
    if (unlockedRescue && effect.states?.some(s => s.name === unlockedRescue.state)) checkRescue(events);
    if (effect.periodicHealing?.some(schedule => schedule.lowHp)) checkActiveHp(events);
    const skillHeal = initial.equipment?.weapon?.onSkillHeal;
    if (
      skillHeal &&
      model.actions.some(action => action.id === source && (action.castInput ?? action.input) === 'resonanceSkill') &&
      effect.heals?.some(heal => !heal.interval)
    )
      support.apply({ buffs: [skillHeal] }, events);
    for (const hit of markHits ?? []) {
      const ratio = targetHpRatio ?? 1;
      const available =
        ratio <= hit.hpFloor
          ? 0
          : targetMaxHp === undefined
            ? Infinity
            : targetMaxHp * ratio - targetMaxHp * hit.hpFloor;
      if (available > 0) {
        events.push({
          type: 'hit',
          source: model.id,
          target,
          action: hit.source,
          node: hit.node,
          damageType: hit.damageType,
          rateSource: 'fixed',
          element,
          modifiers: [],
          fixedDamage: Math.min(hit.amount, available),
          ...(targetMaxHp === undefined && { assumedFullDamage: true as const }),
        });
        afterDamage(hit.damageType, events, { source: hit.source });
      }
    }
    followUps(events, effect.hits);
  }

  function stateEndCooldown(name: string, events: BattleEvent[], natural = false) {
    const effect = model.stateEndCooldowns?.[name];
    if (!effect || cooldowns.has(effect.group)) return;
    const seconds = natural ? (effect.expiry?.seconds ?? effect.seconds) : effect.seconds;
    startCooldown(effect.group, seconds, events, name);
  }

  function localEnergyRegen(): number {
    return support
      .activeBuffs()
      .reduce(
        (sum, buff) =>
          sum +
          (buff.stat === 'energyRegen' &&
          buffAppliesToOwner(buff, state) &&
          (!buff.characters || buff.characters.includes(model.id))
            ? buff.value
            : 0),
        0,
      );
  }
  // Only hit energy scales with energy regen. Fixed recoveries stay untouched by it.
  function energy(
    amount: number,
    events: BattleEvent[],
    source: string,
    origin?: number,
    confidence?: Confidence,
    extraEfficiency = 0,
  ) {
    const rate = state.energyRegen + extraEfficiency;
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
  function shareEnergy(
    amount: number,
    events: BattleEvent[],
    source: string,
    confidence?: Confidence,
    extraEfficiency = 0,
  ) {
    energy(amount, events, source, model.id, confidence, extraEfficiency);
    if (amount || confidence === 'estimated') team?.share(amount, source, confidence);
  }
  function recoverHit(damageId: number, events: BattleEvent[]) {
    shareEnergy(model.hitEnergy[damageId], events, `hit:${damageId}`);
  }
  function advanceCooldown(
    timer: Map<string, number>,
    group: string,
    elapsedMs: number,
    events: BattleEvent[],
    source: string,
  ) {
    const remaining = timer.get(group);
    if (remaining === undefined) return;
    if (elapsedMs < remaining) timer.set(group, remaining - elapsedMs);
    else finishCooldown(group, events, source);
  }
  function startInterval(group: string, seconds: number, events: BattleEvent[], intervals = coordinatedRemaining) {
    startCooldown(group, seconds, events, undefined, intervals);
  }
  function advanceIntervals(elapsedMs: number, events: BattleEvent[], intervals = coordinatedRemaining) {
    if (!elapsedMs) return;
    for (const group of intervals.keys()) advanceCooldown(intervals, group, elapsedMs, events, 'hitTiming');
  }
  function advancePartyDamage(elapsedMs: number, events: BattleEvent[] = []) {
    advanceIntervals(elapsedMs, events, partyRemaining);
    gear.advanceIntervals(elapsedMs, events);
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
      gain(group, 'hit', credit, events, { origin: damage.origin });
      startInterval(group, seconds, events, partyRemaining);
    }
    return events;
  }
  function publishDamage(events: BattleEvent[], coordinated: boolean, damageElement = element) {
    if (!damageElement) return;
    const damage = { origin: model.id, element: damageElement, coordinated };
    receivePartyDamage(damage, events);
    team?.partyDamage?.(damage);
  }
  function endActiveEcho(events: BattleEvent[]) {
    if (!activeDamageHit) return;
    const { state: name } = activeDamageHit;
    remainingEchoHits = 0;
    pickupRecipient = undefined;
    if (cooldowns.has(name)) finishCooldown(name, events);
    if (removeState(name)) events.push({ type: 'state', state: name, active: false });
  }
  function triggerEchoHit(events: BattleEvent[]) {
    if (!activeDamageHit || !remainingEchoHits || cooldowns.has(activeDamageHit.state)) return;
    // A hit may immediately apply another status through a mark.
    if (--remainingEchoHits === 0) endActiveEcho(events);
    else if (activeDamageHit.interval > 0)
      startInterval(activeDamageHit.state, activeDamageHit.interval, events, partyRemaining);
    emitEchoHit(events, activeDamageHit);
    afterDamage('echo', events, { triggerEcho: false, source: activeDamageHit.state });
  }
  function receiveActiveDamage(origin: number, events: BattleEvent[] = [], triggerEcho = true) {
    applySupport(model.onActiveDamage?.(state), 'activeDamage', events, 'hit', origin);
    if (triggerEcho && !activeDamageHit?.appliedStatus && (pickupRecipient === undefined || pickupRecipient === origin))
      triggerEchoHit(events);
    return events;
  }
  function afterDamage(
    type: DamageCategory,
    events: BattleEvent[],
    {
      coordinated = false,
      damageElement = element,
      action,
      source = action?.id ?? (type === 'echo' ? echo?.source : undefined),
      index,
      status,
      triggerEcho = type !== 'tool',
      mark,
      preserveMarks,
    }: {
      coordinated?: boolean;
      damageElement?: Element;
      action?: Action;
      source?: string;
      index?: number;
      status?: Pick<ActionBase, 'countsAsFrazzle' | 'countsAsErosion'>;
      triggerEcho?: boolean;
      mark?: TargetMark;
      preserveMarks?: readonly string[];
    } = {},
  ) {
    if (timeStop()) return;
    gear.hit(type, events, state.debuffs, state.frazzleStacks, state.emberStacks);
    if (type !== 'tool') {
      enemy.onHit(events);
      maintainElectro(events);
      publishTargetEvent({ type: 'hit', origin: model.id }, events, { action, index, coordinated, source });
      if (status?.countsAsErosion || status?.countsAsFrazzle) {
        grantStatusEffects(events);
        if (status.countsAsErosion) publishStatus('damage', EROSION, events);
        if (status.countsAsFrazzle) publishStatus('damage', FRAZZLE, events);
      }
    }
    const effect = model.onDamage?.(type, state);
    if (effect) applySupport(effect, type, events);
    if (type !== 'echo') publishDamage(events, coordinated, damageElement);
    if (!coordinated && type !== 'tool') {
      // Resolve the old mark before arming the new one, including on a reapplication hit.
      followUps(events, enemy.consumeMarks(model.id, events, mark?.source, preserveMarks));
      if (mark) enemy.applyMark(model.id, mark, events);
    }
    if (state.active && !coordinated) {
      receiveActiveDamage(model.id, events, triggerEcho);
      team?.activeDamage?.(triggerEcho);
    }
  }

  function targetModifiers(tags?: Pick<ActionBase, 'countsAsFrazzle' | 'countsAsErosion'>) {
    const modifiers = [...enemy.currentModifiers(tags), ...enemy.markModifiers(), ...unison.modifier()];
    const rate = typeof tuning?.strain === 'function' ? tuning.strain(state) : tuning?.strain;
    if (rate && state.strainStacks) {
      const extra = tuning?.extraStrain;
      const stacks = state.strainStacks + (extra && sequence >= extra.sequenceMin ? extra.stacks : 0);
      modifiers.push({
        source: '集谐·干涉',
        stat: 'independentMultiplier',
        value: 1 + rate * stacks * state.tuneBoost,
      });
    }
    return modifiers;
  }

  function snapshotDamage(effect: PeriodicDamage): DamageSnapshot {
    const hit = effect.hit(state);
    const type = 'outroMultiplier' in hit ? 'outro' : hit.damageType;
    return {
      state: effect.state,
      modifiers: [
        ...(model.modifiers?.(
          type === 'outro' ? { id: hit.source } : { id: hit.source, node: hit.node, damageType: type },
          state,
        ) ?? []),
        ...support.modifiers(type),
        ...gear.modifiers(type),
        ...(team?.hitModifiers?.(type) ?? []),
      ],
    };
  }

  function outroHit(
    source: string,
    origin: { node: number } | { element: Element },
    attackMultiplier: number,
    events: BattleEvent[],
    modifiers: HitModifier[],
    snapshot?: string,
    damageId?: number,
    tags?: Pick<ActionBase, 'countsAsFrazzle' | 'countsAsErosion'>,
  ) {
    events.push({
      type: 'outroHit',
      ...(tags?.countsAsFrazzle && { countsAsFrazzle: true as const }),
      ...(tags?.countsAsErosion && { countsAsErosion: true as const }),
      source: model.id,
      action: source,
      target,
      ...('node' in origin
        ? { node: origin.node, rateSource: 'description' as const }
        : { element: origin.element, rateSource: 'equipment' as const }),
      attackMultiplier,
      ...(damageId !== undefined && { damageId }),
      ...(snapshot && { snapshot }),
      modifiers: [...modifiers, ...targetModifiers(tags), ...(snapshot ? [] : (team?.hitModifiers?.('outro') ?? []))],
    });
    afterDamage('outro', events, {
      source,
      damageElement: 'element' in origin ? origin.element : element,
      status: tags,
    });
  }

  function emitEchoHit(
    events: BattleEvent[],
    hit?: EchoHit | NonNullable<typeof activeDamageHit>,
    element = echo?.element,
    activeCast = false,
  ) {
    if (!echo) throw new RangeError('echo_unavailable');
    hit ??= echo;
    const condition = 'state' in hit ? hit.targetMultiplier : echo.targetMultiplier;
    events.push({
      type: 'echoHit',
      ...(echo.physical && { physical: true as const }),
      ...('flat' in hit && { flat: hit.flat }),
      attribute: echo.attribute,
      ...(echo.attribute === 'defense' && model.fixedDefense !== undefined && { fixedDefense: model.fixedDefense }),
      element,
      skillLevel: echo.level,
      source: model.id,
      target,
      action: 'state' in hit ? hit.state : echo.source,
      ...('damageId' in hit ? { damageId: hit.damageId } : { rateSource: 'description' as const }),
      attackMultiplier:
        hit.multiplier * (condition && targetConditionMet(condition.state, state.debuffs) ? condition.multiplier : 1),
      modifiers: [
        ...(model.modifiers?.({ damageType: 'echo' }, state) ?? []),
        ...support.modifiers('echo'),
        ...gear.modifiers('echo'),
        ...(activeCast ? gear.rhythmBonus() : []),
        ...targetModifiers(),
        ...(team?.hitModifiers?.('echo') ?? []),
      ],
    });
    if ('energy' in hit) shareEnergy(hit.energy, events, `echo:${echo.source}`);
  }

  function tickDamage(effect: ScheduledDamage, events: BattleEvent[]) {
    if (!('hit' in effect)) {
      emitEchoHit(events, effect.tickHit);
      afterDamage('echo', events);
    } else {
      tickCharacterDamage(effect, events);
    }
    ticks.set(effect.state, (ticks.get(effect.state) ?? 0) + 1);
  }

  function tickCharacterDamage(effect: PeriodicDamage, events: BattleEvent[]) {
    const hit = effect.hit(state);
    const snapshot = snapshots.get(effect.state);
    if ('outroMultiplier' in hit) {
      const modifiers = snapshot
        ? snapshot.modifiers.map(modifier => ({ ...modifier }))
        : [...(model.modifiers?.({}, state) ?? []), ...support.modifiers('outro'), ...gear.modifiers('outro')];
      outroHit(hit.source, { node: hit.node }, hit.outroMultiplier, events, modifiers, snapshot?.state);
    } else {
      if (hit.cooldown && cooldowns.has(hit.source)) return;
      followUps(events, [hit], undefined, snapshot);
    }
    applySupport(effect.afterTick?.(state, ticks.get(effect.state) ?? 0), hit.source, events);
  }

  function followUps(
    events: BattleEvent[],
    effects: FollowUp[] = [],
    coordinatedCrit?: boolean,
    snapshot?: DamageSnapshot,
  ) {
    for (const follow of effects) {
      if (follow.consumeState && removeState(follow.consumeState))
        events.push({ type: 'state', state: follow.consumeState, active: false });
      const { source, node, damageType, damageId, heal, cooldown } = follow;
      if (cooldown && cooldowns.has(source)) continue;
      const critical = follow.critical || (follow.coordinated && coordinatedCrit);
      if ('fixedDamage' in follow) {
        if (!Number.isFinite(follow.fixedDamage) || follow.fixedDamage < 0)
          throw new RangeError('invalid_fixed_damage');
        events.push({
          type: 'hit',
          source: model.id,
          action: source,
          node,
          damageType,
          target,
          element: follow.element ?? element,
          rateSource: 'fixed',
          fixedDamage: follow.fixedDamage,
          modifiers: [],
          ...(follow.coordinated && { coordinated: true as const }),
        });
      } else
        events.push({
          type: 'hit',
          source: model.id,
          action: source,
          node,
          damageType,
          ...(follow.element && { element: follow.element }),
          ...(follow.attribute && { attribute: follow.attribute }),
          ...(follow.countsAsFrazzle && { countsAsFrazzle: true as const }),
          ...(follow.countsAsErosion && { countsAsErosion: true as const }),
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
              : { damageId, ...rateFields(follow.rateScale) }),
          ...(critical ? { critical: true as const } : {}),
          ...(follow.coordinated ? { coordinated: true as const } : {}),
          target,
          ...(snapshot && { snapshot: snapshot.state }),
          modifiers: snapshot
            ? [
                ...snapshot.modifiers.map(modifier => ({ ...modifier })),
                ...(follow.modifiers ?? []),
                ...targetModifiers(follow),
              ]
            : [
                ...(model.modifiers?.({ id: source, damageType, node }, state) ?? []),
                ...(follow.modifiers ?? []),
                ...support.modifiers(damageType, follow.coordinated),
                ...gear.modifiers(damageType, follow.coordinated),
                ...targetModifiers(follow),
                ...(team?.hitModifiers?.(damageType) ?? []),
              ],
        });
      afterDamage(damageType, events, {
        source,
        damageElement: follow.element,
        coordinated: follow.coordinated,
        preserveMarks: follow.preserveMarks,
        status: follow,
      });
      gain(source, 'hit', follow.gain, events);
      gain(source, 'hit', follow.extraGain, events);
      if (follow.cost) spend(follow.cost.resource, follow.cost.amount, source, events);
      if (follow.resonance) fixed(follow.resonance, events, `fixed:${source}`);
      if (critical && follow.coordinated && gear.coordinatedCritBuff)
        support.apply({ buffs: [gear.coordinatedCritBuff] }, events);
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
        startCooldown(effect.cooldown, undefined, events, effect.source);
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
      echo?.heldSequence &&
      id === echo.source &&
      Number.isInteger(hold) &&
      hold >= 1 &&
      hold <= echo.heldSequence.max
    )
      return null;
    const held = currentEcho()?.hold;
    if (
      held &&
      id === echo?.source &&
      Number.isInteger(hold) &&
      hold >= (held.replace ? (held.min ?? 1) : 0) &&
      hold <= (held.replace ? (held.max ?? 64) : 64)
    )
      return null;
    return { type: 'unknown_action' };
  }

  function receiveTool(grant: NonNullable<CharacterModel['handoverTool']>): BattleEvent[] {
    tool = grant;
    states.add(grant.action);
    return [{ type: 'state', state: grant.action, active: true, seconds: grant.seconds }];
  }

  function removeTool(events: BattleEvent[]) {
    if (!tool) return;
    removeState(tool.action);
    events.push({ type: 'state', state: tool.action, active: false });
    tool = undefined;
  }

  function onEchoCast(source: string, events: BattleEvent[], kind: EchoCast['echoCast']) {
    gear.cast('echoCast', events, { source });
    applySupport(model.onEchoCast?.(state, { action: source, echoCast: kind }), source, events, 'cast');
    const recovery = model.echoCastEnergy;
    if (recovery && sequence >= recovery.sequence && !cooldowns.has(recovery.source)) {
      fixed(recovery.amount, events, `fixed:${recovery.source}`);
      startCooldown(recovery.source, recovery.seconds, events);
    }
    // Character moves also have a normal cast input. Notify once, after their own cast effects below.
    if (kind !== 'character')
      team?.allyCast?.(
        { origin: model.id, action: source, castInput: 'echoCast', echoCast: kind },
        events[events.length - 1],
      );
  }

  function payHitCost(action: string, cost: HitCost, events: BattleEvent[], index?: number) {
    const { resource, amount, estimate, requiresState } = cost;
    if (requiresState && !states.has(requiresState)) return;
    if ((index === undefined || cost.timing === 'after') && (!amount || !resources[resource].value)) return 0;
    const paid = spend(resource, amount, action, events, {
      estimated: !!estimate,
      uncertainCost: !!estimate,
      hitIndex: index,
    });
    if (estimate) estimates.apply(action, 'hitCost', resource, steps.length + 1, paid, requiresState, index);
    return paid;
  }

  function resolveActionHit(
    castAction: Extract<Action, { damageType: string }>,
    index: number,
    events: BattleEvent[],
    counter: boolean,
    coordinatedCrit?: boolean,
    timed = false,
    shiftCast?: ShiftCast,
  ) {
    const override = castAction.fixedDamage === undefined ? model.adjustHit?.(castAction, state, index) : undefined;
    const action = override
      ? {
          ...castAction,
          damageType: override.damageType,
          hits: castAction.hits.map((id, i) => (i === index ? override.damageId : id)),
        }
      : castAction;
    const damageId = action.hits[index];
    const cost = action.hitCosts?.[index];
    let paid: number | undefined;
    let rateBonusByLevel = action.hitRateBonus?.[damageId];
    if (cost && cost.timing !== 'after') {
      paid = payHitCost(action.id, cost, events, index);
      if (paid && cost.rateBonusPerPoint) {
        const amount = paid;
        const base = rateBonusByLevel;
        rateBonusByLevel = cost.rateBonusPerPoint.map((rate, i) => (base?.[i] ?? 0) + amount * rate);
      }
    }
    const damageElement = action.hitElements?.[index] ?? action.element;
    const identity = {
      type: 'hit' as const,
      ...(damageElement && { element: damageElement }),
      source: model.id,
      target,
      action: action.id,
      node: action.node,
      damageType: action.damageType,
    };
    if (action.fixedDamage !== undefined) {
      events.push({
        ...identity,
        rateSource: 'fixed',
        fixedDamage: action.fixedDamage,
        element: damageElement ?? element,
        modifiers: [],
      });
    } else {
      events.push({
        ...identity,
        damageId,
        ...rateFields(model.hitRateScale?.(action, state)),
        ...(rateBonusByLevel && { rateBonusByLevel }),
        ...(action.attribute && { attribute: action.attribute }),
        ...(action.critical && { critical: true as const }),
        ...(action.countsAsFrazzle && { countsAsFrazzle: true as const }),
        ...(action.countsAsErosion && { countsAsErosion: true as const }),
        modifiers: [
          ...(model.modifiers?.(action, state) ?? []),
          ...(action.modifiers ?? []),
          ...support.modifiers(action.damageType),
          ...gear.modifiers(action.damageType, false, { counter }),
          ...targetModifiers(action),
          ...(team?.hitModifiers?.(action.damageType) ?? []),
        ],
      });
      const energyScale = model.hitEnergyScale?.(action, state);
      shareEnergy(
        model.hitEnergy[damageId] * (energyScale?.multiplier ?? 1),
        events,
        `hit:${damageId}`,
        energyScale?.confidence,
        model.hitEnergyRegen?.(action, state, index),
      );
    }
    const window = action.hitGainsWhile;
    const boosted = window && states.has(window.state) ? window.gains[index] : undefined;
    const entry = boosted ?? action.hitGains?.[index];
    const scale = override?.gainScale;
    for (const credit of entry ? gainList(entry) : action.gainPerHit ? [action.gainPerHit] : []) {
      const actual =
        scale?.resource === credit.resource ? { ...credit, amount: credit.amount * scale.multiplier } : credit;
      gain(
        action.id,
        'hit',
        actual,
        events,
        entry ? { hitIndex: index, condition: boosted ? window?.state : undefined } : undefined,
      );
    }
    afterDamage(action.damageType, events, {
      damageElement,
      action,
      index,
      status: action,
      mark: model.markOnHit?.(action, state, index),
      preserveMarks: action.preserveMarks,
    });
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
      support.damageTaken(events);
      checkActiveHp(events);
      gear.damageTaken(events);
      applySupport(model.onDamageTaken?.(state), 'damageTaken', events, 'damageTaken');
      team?.allyDamageTaken?.();
      if (escapeHit(events) === 'grounded') dodgeSuccess(events);
    }
    if (cost?.timing === 'after') paid = payHitCost(action.id, cost, events, index);
    else if (!cost && action.costPerHit) paid = payHitCost(action.id, action.costPerHit, events);
    const trigger = { type: 'hit', damageType: action.damageType, skillHit: isSkillAction(action) } as const;
    if (timeStop()) return trigger;
    applySupport(model.onHit?.(action, state, index, paid), action.id, events, 'hit', undefined, shiftCast);
    if (action.damageType === 'basic' || action.damageType === 'heavy')
      events.push(...reactToActiveAttack(trigger, coordinatedCrit));
    if (index === 0) {
      applyHitEffects(model.onFirstHit?.(action, state) ?? [], action, events);
      followUps(events, model.followUps?.(action, state), coordinatedCrit);
    } else if (timed) {
      // Only repeat effects eligible for any allied hit, never first-hit or chain bonuses.
      followUps(events, model.followUps?.(undefined, state), coordinatedCrit);
    }
    return trigger;
  }

  type CastResult =
    | { ok: true; action: string; events: BattleEvent[]; estimatedResource?: string }
    | { ok: false; reason: Blocked; estimatedResource?: string };
  function resolveHandover(source: string, events: BattleEvent[] = []) {
    applySupport(model.onHandover?.(state), source, events, 'cast');
    return events;
  }

  function appendAutomatic(
    automatic: string,
    command: CastCommand | Extract<Assumption, { type: 'periodicTick' }>,
    events: BattleEvent[],
    previous: readonly string[],
    root = events,
  ) {
    if (previous.length > 2 || previous.includes(automatic) || !model.actions.some(a => a.id === automatic && !a.swap))
      throw new RangeError('invalid_finish_action');
    team?.beforeContinuation?.(command, events, root);
    const next = cast(
      { type: 'execute', action: automatic, coordinatedCrit: command.coordinatedCrit },
      false,
      undefined,
      { root, previous },
    );
    if (!next.ok) throw new RangeError('invalid_finish_action');
    events.push(...next.events);
  }

  function cast(
    command: CastCommand,
    recordStep = true,
    defer?: (events: BattleEvent[], land: () => BattleEvent[]) => void,
    chain?: { root: BattleEvent[]; previous: readonly string[] },
  ): CastResult {
    const hold = command.type === 'execute' ? command.holdHits : undefined;
    const inputs = model.resolve(state);
    const id = command.type === 'input' ? inputs[command.input] : command.action;
    const condition = command.type === 'execute' ? command.echoCondition : undefined;
    if (condition !== undefined && (!echo || id !== echo.source || !echo[condition]))
      return { ok: false, reason: { type: 'not_applicable' } };
    const holdReason = holdBlocked(id, hold);
    if (holdReason) return { ok: false as const, reason: holdReason };
    if (tool && id === tool.action) {
      const reason = toolBlocked();
      if (reason) return { ok: false as const, reason };
      if (command.hitOffsetsMs !== undefined || command.coordinatedGapMs !== undefined)
        return { ok: false as const, reason: { type: 'invalid_hit_timing' } as const };
      const { damage, element } = tool;
      const events: BattleEvent[] = [{ type: 'cast', action: id, echoCast: true }];
      removeTool(events);
      onEchoCast(id, events, 'tool');
      events.push({ type: 'toolDamage', source: model.id, target, action: id, element, amount: damage });
      afterDamage('tool', events, { damageElement: element });
      if (recordStep) steps.push({ ...command });
      return { ok: true as const, action: id, events };
    }
    if (echo && id === echo.source) {
      if (command.hitOffsetsMs !== undefined || command.coordinatedGapMs !== undefined)
        return { ok: false as const, reason: { type: 'invalid_hit_timing' } as const };
      const reason = echoBlocked();
      if (reason) return { ok: false as const, reason };
      const events: BattleEvent[] = [{ type: 'cast', action: id, echoCast: true }];
      const aerial = model.airborne?.(state) ? echo.airborneAttack : undefined;
      const counter = condition === 'counter' ? echo.counter : undefined;
      const special = condition === 'specialCounter' ? echo.specialCounter : undefined;
      if (remainingEchoHits) endActiveEcho(events);
      support.apply({ buffs: echo.buffsOnCast }, events);
      onEchoCast(id, events, 'equipment');
      if (echo.onCastSupport) applySupport(echo.onCastSupport, id, events, 'cast');
      if (special?.support) applySupport(special.support, id, events, 'cast');
      const form = currentEcho() ?? echo;
      const held = form.hold;
      const recast = echo.recast && states.has(echo.recast.state);
      const opening = gear.empoweredHit ?? form;
      if (echo.recast) {
        const { state } = echo.recast;
        if (recast) removeState(state);
        else states.add(state);
        events.push({ type: 'state', state, active: !recast });
      }

      if (field) {
        ticks.delete(field.state);
        states.add(field.state);
        events.push({ type: 'state', state: field.state, active: true, seconds: field.seconds });
      }
      let hits: readonly EchoHit[];
      if (counter || special) hits = counter?.hits ?? special?.hits ?? [];
      else if (echo.castOnly || (field && !field.tickHit)) hits = [];
      else if (hold !== undefined && echo.heldSequence)
        hits = [echo.heldSequence.opening, ...Array<EchoHit>(hold).fill(echo.heldSequence.repeat)];
      else if (hold !== undefined && held)
        hits = [
          ...(held.replace ? [] : [opening]),
          ...Array.from({ length: hold }, () => held.repeat),
          ...(held.replace ? [] : [held.finish]),
        ];
      else if (recast && echo.recast) hits = [echo.recast.hit];
      else hits = [opening, ...(form.additionalHits ?? [])];
      if (aerial)
        hits = [...hits.map(hit => ({ ...hit, multiplier: hit.multiplier * (1 + aerial.bonus) })), ...aerial.landing];
      if (!hits.length) gear.echoHit(events);
      for (const [i, hit] of hits.entries()) {
        emitEchoHit(events, hit, echo.element, true);
        if (!i) {
          if (!recast) gear.echoHit(events);
          if (echo.firstHitResonance) fixed(echo.firstHitResonance, events, `fixed:${echo.source}`);
          support.apply({ buffs: echo.buffs }, events);
          followUps(events, model.followUps?.(undefined, state), command.coordinatedCrit);
        }
        afterDamage('echo', events);
        const concerto = echo.concertoPerHit ?? counter?.concerto;
        if (concerto) events.push({ type: 'concertoGain', source: id, amount: concerto });
        if (echo.buffsAfterHit?.index === i) support.apply({ buffs: echo.buffsAfterHit.buffs }, events);
      }
      if (counter?.cooldownReduction)
        events.push({ type: 'cooldownReduction', group: id, source: id, seconds: counter.cooldownReduction });
      if (hits.length && echo.onHitSupport) applySupport(echo.onHitSupport, id, events, 'hit');
      if (hits.length && echo.delayedHeal) {
        states.add(echo.delayedHeal.state);
        events.push({ type: 'state', state: echo.delayedHeal.state, active: true, seconds: echo.delayedHeal.seconds });
      }
      if (echo.element)
        for (const hit of echo.outroDamage ?? []) {
          outroHit(
            echo.source,
            { element: echo.element },
            hit.multiplier,
            events,
            [...(model.modifiers?.({}, state) ?? []), ...support.modifiers('outro'), ...gear.modifiers('outro')],
            undefined,
            hit.damageId,
          );
          if (hit.energy) shareEnergy(hit.energy, events, `echo:${echo.source}`);
        }
      gear.finishEcho(events);
      if (echo.alternate) alternate = !alternate;
      if (echo.pickup) {
        states.add(echo.pickup);
        events.push({ type: 'state', state: echo.pickup, active: true });
      } else openActiveEcho(events);
      if (hold === undefined || !held?.replace) support.apply({ buffs: echo.buffsAfterCombo }, events);
      applySupport({ removeStates: model.clearStatesOnEcho }, id, events);
      if (opening.endsAirborne !== undefined)
        applySupport(model.onEchoFinish?.(opening.endsAirborne, state), id, events);
      state.previous = undefined;
      if (recordStep) steps.push({ ...command });
      return { ok: true as const, action: id, events };
    }
    let action = resolveAction(id);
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
    const castInput = action.castInput ?? action.input;
    const reason = check(action, inputs);
    const estimatedResource = estimatedSelection(action, reason);
    const dependency = estimatedResource ? { estimatedResource } : {};
    if (reason) return { ok: false as const, reason, ...dependency };
    const hitTiming = resolveTiming(action, command);
    if (hitTiming === null) return { ok: false as const, reason: { type: 'invalid_hit_timing' } as const };
    // Validate the requested exit before spending resources on its automatic action.
    const pending = action.swap === 'out' && model.actionOnExit?.(state);
    let preceding: BattleEvent[] = [];
    let afterExit: (() => BattleEvent[]) | undefined;
    if (pending) {
      const automatic: CastCommand = { type: 'execute', action: pending, coordinatedCrit: command.coordinatedCrit };
      const result = cast(automatic, false, (events, land) => {
        if (team?.automaticCast) team.automaticCast(automatic, events, land);
        else {
          preceding = events;
          afterExit = land;
        }
      });
      if (!result.ok) return result;
    }
    const casting = !action.continuation && !action.preparation;
    const echoCast = casting && action.echoCast;
    const freezeTimers = action.damageType && action.freezeTimers;
    const events: BattleEvent[] = [
      {
        type: 'cast',
        action: action.id,
        ...dependency,
        ...(action.castInput && { castInput }),
        ...(echoCast ? { echoCast: true } : {}),
        ...(action.continuation ? { continuation: true } : {}),
        ...(action.preparation ? { preparation: true } : {}),
        ...(hitTiming ? { hitTiming } : {}),
        ...(freezeTimers && { freezeTimers }),
      },
    ];
    let sent = 0;
    let gap = hitTiming?.gapMs ?? 0;
    // The preceding gap can end existing intervals, never ones started by this cast.
    // Ally coordinated attacks receive the gap once at their first trigger via notifyAttack.
    if (gap && !timeStop()) {
      advanceDamageSpacing(gap, events);
      advanceIntervals(gap, events);
    }
    function notifyAttack(
      events: BattleEvent[],
      trigger: CoordinatedTrigger,
      elapsed: number,
      offset: number,
      start: number,
    ) {
      if (!hitTiming) return;
      for (let i = start; i < events.length; ++i) events[i].offsetMs = offset;
      team?.timedEvents(events.slice(sent), offset, trigger, elapsed, command.coordinatedCrit);
      sent = events.length;
    }
    if (action.swap === 'out')
      for (const name of model.clearDebuffsOnExit ?? [])
        if (debuffs.delete(name)) events.push({ type: 'state', state: name, active: false });
    // An Intro is already an on-field cast for equipment triggers.
    if (action.swap === 'in') state.active = true;
    const triggerGear = casting && !timeStop();
    const shiftCast = triggerGear ? { input: castInput } : undefined;
    if (triggerGear && !action.circuitCast) {
      if (action.damageType) {
        const bonuses = gear.castModifiers(castInput, action.damageType);
        if (bonuses.length) action = { ...action, modifiers: [...(action.modifiers ?? []), ...bonuses] };
      }
      gear.cast(castInput, events, { counter, source: action.id });
    }
    const castBuff = triggerGear && gear.castBuff(model.id, action.id);
    if (castBuff) support.apply({ buffs: [castBuff] }, events);
    if (echoCast) onEchoCast(action.id, events, 'character');
    const spendUnison = action.handover && states.has('同奏');
    if (action.consumesConcerto && !spendUnison) {
      const concerto =
        typeof action.consumesConcerto === 'function' ? action.consumesConcerto(state) : action.consumesConcerto;
      if (concerto > 0) gear.cast('concertoConsumed', events, { concerto, source: action.id });
    }
    const scheduled = model.periodicDamage?.find(effect => effect.snapshot && effect.state === action.enter);
    const beforeExit = scheduled && action.swap === 'out' ? snapshotDamage(scheduled) : undefined;
    if (action.handover) {
      gear.handover(events, action.id);
      const effects = initial.equipment?.weapon?.onOutroTargetModifiers;
      if (effects) enemy.applyModifiers(effects, events);
    }
    if (action.swap) {
      if (action.swap === 'out') state.active = false;
      events.push({ type: 'swap', active: state.active });
      if (action.swap === 'out') {
        removeTool(events);
        support.exit(events);
        gear.exit(events);
        for (const name of untilExit) {
          if (removeState(name)) events.push({ type: 'state', state: name, active: false });
        }
      } else {
        entryHealing.enter(model.id, events);
        team?.entry?.(events[events.length - 1]);
        checkActiveHp(events);
        team?.checkAllyHpTriggers?.();
      }
    }
    const exhausted = action.staminaCost ? spendStamina(action.staminaCost, events) : false;
    for (const { resource, amount } of [...(action.cost ? [action.cost] : []), ...(action.additionalCosts ?? [])]) {
      spend(resource, amount, action.id, events, { estimated: estimatedResource === resource });
    }
    if (action.cooldown) startCooldown(action.cooldown, action.cooldownSeconds, events);
    if (action.extraCooldown) {
      const { group, seconds } = action.extraCooldown;
      startCooldown(group, seconds, events);
    }
    gain(action.id, 'cast', action.gain, events);
    gain(action.id, 'cast', action.extraGain, events);
    if (action.castEnergy) {
      const { amount, source } = action.castEnergy;
      fixed(amount, events, `fixed:${source}`, estimatedResource !== undefined);
    }
    applySupport(model.onCast?.(action, state), action.id, events, 'cast', undefined, shiftCast);
    maintainFusion(events);
    if (casting && !timeStop()) {
      const own = castGrant(model.id, action.id, castInput);
      if (own) applyCastGrant(own, events);
      for (const grant of team?.partyCast?.(action.id, castInput) ?? []) applyCastGrant(grant, events);
      team?.allyCast?.(
        { origin: model.id, action: action.id, castInput, ...(echoCast && { echoCast: 'character' as const }) },
        events[events.length - 1],
      );
    }
    if (action.handover && coordinatedOutro) {
      const { source, seconds, cooldown, count, damageType = 'heavy', trigger, hitDamageType } = coordinatedOutro;
      events.push({
        type: 'coordinatedOutro',
        source,
        seconds,
        cooldown,
        count,
        ...(trigger ? { trigger } : { damageType }),
        ...(hitDamageType && { hitDamageType }),
      });
    }
    if (isSkillAction(action) && !action.continuation && !timeStop()) {
      const start = events.length;
      const trigger = { type: 'skillCast' } as const;
      events.push(...reactToActiveAttack(trigger, command.coordinatedCrit));
      notifyAttack(events, trigger, gap, 0, start);
      gap = 0;
    }
    if (action.outro) {
      const { node, count, attackMultiplier, damageId, extraHit } = action.outro;
      const hits = Array.from({ length: count }, () => ({ attackMultiplier, damageId }));
      if (extraHit) hits.push(extraHit);
      for (const hit of hits) {
        outroHit(
          action.id,
          { node },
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
          action,
        );
      }
    }
    const sonata = initial.equipment?.sonata;
    if (action.handover && echo?.outroHit) {
      emitEchoHit(events, echo.outroHit, echo.outroHit.element);
      afterDamage('echo', events);
    }
    if (action.handover && sonata?.outro) {
      outroHit(sonata.source, { element: sonata.outro.element }, sonata.outro.attackMultiplier, events, [
        ...(model.modifiers?.({}, state) ?? []),
        ...support.modifiers('outro'),
        ...gear.modifiers('outro'),
      ]);
    }
    // Automatic actions spend on field. Resolve their hits with the post-swap state.
    const finish = (events: BattleEvent[]) => {
      const hitCount = actionHitCount(action);
      if (action.damageType)
        for (let index = 0; index < hitCount; ++index) {
          const start = events.length;
          const offset = hitTiming?.offsetsMs[index] ?? 0;
          const spacing = freezeTimers ? 0 : offset - (hitTiming?.offsetsMs[index - 1] ?? 0);
          const elapsed = index === 0 ? gap + spacing : spacing;
          if (!freezeTimers && !timeStop()) {
            advanceDamageSpacing(spacing, events);
            advanceIntervals(spacing, events);
          }
          const trigger = resolveActionHit(
            action,
            index,
            events,
            counter,
            command.coordinatedCrit,
            !!hitTiming,
            shiftCast,
          );
          notifyAttack(events, trigger, elapsed, offset, start);
        }
      const window = action.gainOnHitWhile;
      if (window && states.has(window.state)) gain(action.id, 'hit', window.gain, events, { condition: window.state });
      else gain(action.id, 'hit', action.gainOnHit, events);
      if (action.enter) {
        ticks.delete(action.enter);
        if (scheduled) snapshots.set(action.enter, beforeExit ?? snapshotDamage(scheduled));
        const gained = action.enter === '同奏' && !states.has(action.enter);
        states.add(action.enter);
        events.push({
          type: 'state',
          state: action.enter,
          active: true,
          ...(action.seconds ? { seconds: action.seconds } : {}),
        });
        if (gained) publishUnison('gained', events);
        model.onEnter?.(action.enter, state, (group, source) => {
          if (cooldowns.has(group)) finishCooldown(group, events, source);
        });
        if (action.enter === unlockedRescue?.state) checkRescue(events);
      }

      if (hitCount && !timeStop()) applyHitEffects(model.afterHits?.(action, state) ?? [], action, events);
      if (spendUnison) {
        events.push({ type: 'unison', action: 'consumed', origin: model.id });
        if (action.consumeState !== '同奏' && removeState('同奏'))
          events.push({ type: 'state', state: '同奏', active: false });
      }
      if (action.consumeState && removeState(action.consumeState)) {
        events.push({ type: 'state', state: action.consumeState, active: false });
        stateEndCooldown(action.consumeState, events);
      }
      if (!timeStop()) followUps(events, model.onComplete?.(action, state), command.coordinatedCrit);
      applySupport(model.onFinish?.(action, state), action.id, events, 'hit', undefined, shiftCast);
      if (casting && action.swap === 'in' && castInput === 'intro' && state.respondingToUnison)
        publishUnison('responded', events);
      if (casting && action.swap === 'in' && castInput === 'intro' && echo?.introHit) {
        emitEchoHit(events, echo.introHit);
        afterDamage('echo', events);
      }
      if (hitTiming && sent < events.length) {
        const end = hitTiming.offsetsMs[hitTiming.offsetsMs.length - 1];
        for (let i = sent; i < events.length; i++) events[i].offsetMs = end;
        team?.timedEvents(events.slice(sent), end);
      }
    };
    if (defer) {
      defer(events, () => {
        const hits: BattleEvent[] = [];
        sent = 0;
        finish(hits);
        return hits;
      });
      return { ok: true, action: action.id, events, ...dependency };
    }
    finish(events);
    // Team swaps resolve this after retiring the outgoing member's transfers.
    if (!team && action.handover) resolveHandover(action.id, events);
    if (afterExit) events.push(...afterExit());
    const escaped = action.incomingHit && events.some(e => e.type === 'dodgeSuccess');
    if (action.dodgeSuccess && !escaped) dodgeSuccess(events);
    else state.previous = escaped ? 'dodgeSuccess' : action.id;
    // The final hit can change forms. Resolve the landing from the resulting state in the same replay step.
    const automatic = (recordStep || chain) && !action.swap ? model.actionAfterFinish?.(action, state) : undefined;
    if (automatic !== undefined) {
      appendAutomatic(automatic, command, events, [...(chain?.previous ?? []), action.id], chain?.root);
    } else if (recordStep && exhausted && stamina === 0 && action.damageType && action.hold?.onExhaustion) {
      team?.beforeContinuation?.(command, events);
      const next = cast(
        { type: 'input', input: action.hold.onExhaustion, coordinatedCrit: command.coordinatedCrit },
        false,
      );
      if (next.ok) events.push(...next.events);
    }
    maintainFusion(events);
    maintainElectro(events);
    if (recordStep) steps.push(structuredClone(command));
    if (preceding.length) events.unshift(...preceding);
    return { ok: true as const, action: action.id, events, ...dependency };
  }

  function receiveCombatState(inCombat: boolean) {
    const events: BattleEvent[] = [];
    const change = model.onCombatState?.(inCombat, state);
    if (!change) return events;
    applySupport(change, change.source ?? 'combatState', events, 'state');
    if (inCombat) refillFusion(events);
    return events;
  }

  function assume(change: Assumption) {
    const stop = timeStop();
    if (stop && change.type !== 'dodgeSuccess' && !(change.type === 'stateExpired' && change.state === stop))
      return { ok: false as const, reason: { type: 'pending_state', state: stop } as const };
    const events: BattleEvent[] = [];
    const pending =
      change.type === 'periodicTick' && change.state !== undefined
        ? delayedAttacks.find(attack => attack.state === change.state)
        : undefined;
    if (change.type === 'combatState') {
      events.push(...receiveCombatState(change.inCombat));
      if (!events.length) return { ok: false as const, reason: { type: 'not_applicable' } as const };
    } else if (change.type === 'partyIntro') {
      if (state.active) return { ok: false as const, reason: { type: 'not_applicable' } as const };
      const effect = model.onPartyIntro?.(state);
      if (!effect) return { ok: false as const, reason: { type: 'not_applicable' } as const };
      events.push(change);
      applySupport(effect, 'partyIntro', events);
    } else if (change.type === 'lethalHit') {
      const guard = model.deathProtection;
      if (!state.active) return { ok: false as const, reason: { type: 'off_field' } as const };
      if (!guard || (guard.sequence === undefined ? !passives.has(guard.source) : sequence < guard.sequence))
        return { ok: false as const, reason: { type: 'no_protection' } as const };
      const { source, ratio, seconds, cooldown } = guard;
      if (cooldowns.has(source)) return { ok: false as const, reason: { type: 'cooldown', group: source } as const };
      if (!hp || !Number.isFinite(change.remainingHp) || change.remainingHp <= 0 || change.remainingHp > hp.current)
        return { ok: false as const, reason: { type: 'invalid_hp' } as const };
      hp.current = change.remainingHp;
      states.add(source);
      support.apply(
        { shields: [{ source, seconds, ratio, ...(guard.attribute && { attribute: guard.attribute }) }] },
        events,
      );
      startCooldown(source, cooldown, events);
      checkActiveHp(events);
      team?.checkAllyHpTriggers?.();
    } else if (change.type === 'tuneProgress') {
      if (!state.active) return { ok: false as const, reason: { type: 'off_field' } as const };
      if (!enemy.advanceTune(model.id, change.amount, events))
        return { ok: false as const, reason: { type: 'not_applicable' } as const };
    } else if (change.type === 'tuneBreak') {
      if (!state.active) return { ok: false as const, reason: { type: 'off_field' } as const };
      if (!enemy.canBreak()) return { ok: false as const, reason: { type: 'not_applicable' } as const };
      const event: TuneBreak = { type: 'tuneBreak', source: model.id };
      events.push(event);
      if (enemy.tracksTune()) {
        events.push({ type: 'tuneBreakDamage', ...tuneSnapshot() });
        enemy.convertShift(event, events);
        if (event.interference === '集谐·干涉') {
          transferStrain(event, events);
          team?.transferAllyStrain?.(event);
          event.stacks = state.strainStacks;
        }
      }
      events.push(...receiveTuneBreak(event));
      applySupport(model.onTuneBreak?.(state), 'tuneBreak', events, 'state');
    } else if (change.type === 'dodgeSuccess') {
      if (!state.active) return { ok: false as const, reason: { type: 'off_field' } as const };
      if (model.canAssumeDodgeSuccess?.(state) === false)
        return { ok: false as const, reason: { type: 'not_applicable' } as const };
      dodgeSuccess(events);
    } else if (change.type === 'sprint') {
      if (!state.active) return { ok: false as const, reason: { type: 'off_field' } as const };
      const effect = model.onSprint?.(state);
      if (!gear.knowsSprint() && !effect) return { ok: false as const, reason: { type: 'not_applicable' } as const };
      events.push({ type: 'sprint' });
      gear.sprint(events);
      applySupport(effect, 'sprint', events, 'state');
    } else if (change.type === 'damageTaken') {
      if (!state.active) return { ok: false as const, reason: { type: 'off_field' } as const };
      const hitReaction = change.reaction && model.onHitReaction?.(change.reaction, state);
      if (change.reaction !== undefined && !hitReaction)
        return { ok: false as const, reason: { type: 'not_applicable' } as const };
      const { remainingHp, protection } = change;
      const protect =
        protection === undefined
          ? undefined
          : (prepareProtection(protection) ?? team?.prepareAllyProtection?.(protection));
      if (protection !== undefined && !protect)
        return { ok: false as const, reason: { type: 'not_applicable' } as const };
      if (remainingHp !== undefined) {
        if (!hp || !Number.isFinite(remainingHp) || remainingHp <= 0 || remainingHp > hp.current)
          return { ok: false as const, reason: { type: 'invalid_hp' } as const };
        hp.current = remainingHp;
      }
      const effect = model.onDamageTaken?.(state);
      const action = model.damageTakenAction?.(state);
      events.push(change);
      support.damageTaken(events);
      checkActiveHp(events);
      const ally = team?.allyDamageTaken?.();
      const escaped = escapeHit(events, change.reaction);
      if (
        remainingHp === undefined &&
        events.length === 1 &&
        !gear.knowsDamageTaken() &&
        !hitReaction &&
        !protect &&
        !effect &&
        !action &&
        !ally &&
        !escaped
      )
        return { ok: false as const, reason: { type: 'not_applicable' } as const };
      gear.damageTaken(events);
      applySupport(effect, 'damageTaken', events, 'damageTaken');
      if (!escaped && hitReaction) applySupport(hitReaction, 'damageTaken', events, 'damageTaken');
      protect?.(events);
      if (action) {
        const reaction = cast({ type: 'execute', action }, false);
        if (reaction.ok) events.push(...reaction.events);
      }
      if (escaped === 'grounded') dodgeSuccess(events);
    } else if (change.type === 'lockTarget') {
      if (!state.active) return { ok: false as const, reason: { type: 'off_field' } as const };
      events.push(change);
      if (!publishTargetEvent({ type: 'lockTarget', origin: model.id }, events))
        return { ok: false as const, reason: { type: 'not_applicable' } as const };
    } else if (change.type === 'defeat') {
      if (change.origin !== undefined && (change.cause !== undefined || change.origin !== model.id))
        return { ok: false as const, reason: { type: 'not_applicable' } as const };
      if (!state.active && !(team && change.origin === model.id))
        return { ok: false as const, reason: { type: 'off_field' } as const };
      const credit =
        change.cause === undefined ||
        (change.cause === 'glacioChafe' &&
          (team?.creditGlacioDefeat?.() ?? model.creditGlacioDefeat?.(state) ?? false)) ||
        (change.cause === 'fusionBurst' &&
          (team?.creditFusionDefeat ??
            (model.fusionDefeatMode !== undefined && model.fusionDefeatMode === resonanceMode)));
      const effect = credit ? model.onDefeat?.(state) : undefined;
      events.push(
        change.cause
          ? { type: 'defeat', cause: change.cause, ...(credit && { creditedTo: model.id }) }
          : { type: 'defeat', ...(change.origin !== undefined && { creditedTo: model.id }) },
      );
      const reacted = publishTargetEvent({ ...change, origin: credit ? model.id : undefined }, events);
      if (
        !change.cause &&
        !gear.knowsDefeat() &&
        !effect &&
        !reacted &&
        !enemy.hasTuneState() &&
        !enemy.hasPersistentMarks() &&
        !enemy.hasCounters() &&
        !enemy.conditions.has(ELECTRO_FLARE) &&
        !enemy.conditions.has(HAVOC_BANE) &&
        !enemy.conditions.has(GLACIO_CHAFE) &&
        !enemy.conditions.has(FROSTBIND)
      )
        return { ok: false as const, reason: { type: 'not_applicable' } as const };
      if (credit) gear.defeat(events);
      applySupport(effect, 'defeat', events, 'state');
      enemy.defeat(events);
    } else if (change.type === 'pickup' && echo?.pickup === change.state) {
      if ((!state.active && !team) || !removeState(change.state))
        return { ok: false as const, reason: { type: 'not_applicable' as const } };
      events.push(change, { type: 'state', state: change.state, active: false });
      openActiveEcho(events, team?.activeId?.() ?? model.id);
    } else if (change.type === 'pickup') {
      const effect = model.pickup?.(change.state, state);
      if (!effect || (!state.active && !team))
        return { ok: false as const, reason: { type: 'not_applicable' } as const };
      removeState(change.state);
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
      events.push({ type: 'revival', source: revival.source, character: change.character, ratio: 1 });
      startCooldown(revival.source, revival.cooldown, events);
    } else if (change.type === 'periodicTick' && isPeriodicStatus(change.state)) {
      events.push(change);
      if (!enemy.tick(change.state, events, change.state === ELECTRO_FLARE ? partyElectro() : undefined))
        return { ok: false as const, reason: { type: 'not_applicable' } as const };
      resolveStatusDamage(events, 1);
    } else if (change.type === 'periodicTick' && pending) {
      const next = pending.tick(state);
      if (!next) return { ok: false as const, reason: { type: 'not_applicable' } as const };
      events.push(change);
      if ('action' in next) {
        const action = resolveAction(next.action);
        if (
          !action?.damageType ||
          !Number.isInteger(next.fromHit) ||
          next.fromHit < 0 ||
          next.fromHit >= actionHitCount(action)
        )
          return { ok: false as const, reason: { type: 'not_applicable' } as const };
        for (let i = next.fromHit; i < actionHitCount(action); ++i)
          resolveActionHit(action, i, events, action.counter ?? false, change.coordinatedCrit);
      } else followUps(events, next.hits, change.coordinatedCrit);
      applySupport(next.effect, pending.state, events);
    } else if (change.type === 'periodicTick') {
      const scheduled = periodicDamage.filter(
        effect =>
          (change.state === undefined || change.state === effect.state) &&
          states.has(effect.state) &&
          (ticks.get(effect.state) ?? 0) < tickCount(effect),
      );
      // Fixed energy has a separate cadence. An unnamed equipment or healing tick never advances it.
      const pulses =
        change.state === undefined
          ? support.periodic('heal')
          : [...support.periodic('heal'), ...support.periodic('resonance')].filter(
              effect => change.state === effect.state,
            );
      const resourceTicks =
        change.state === undefined
          ? []
          : (model.periodicResources?.filter(tick => tick.state === change.state && periodicResourceEnabled(tick)) ??
            []);
      const entryTick = change.state !== undefined && entryHealing.has(change.state);
      const selected = scheduled.length + pulses.length + resourceTicks.length + Number(entryTick);
      if (selected > 1 || (change.state !== undefined && !selected))
        return { ok: false as const, reason: { type: 'not_applicable' } as const };
      const periodic = change.state === undefined ? model.onPeriodicTick?.(state) : undefined;
      if (!selected && !periodic && !state.active)
        return { ok: false as const, reason: { type: 'off_field' } as const };
      if (!selected && !periodic && !gear.knowsPeriodic())
        return { ok: false as const, reason: { type: 'not_applicable' } as const };
      events.push(change);
      if (entryTick && change.state !== undefined) entryHealing.tick(change.state, events);
      const tick = resourceTicks[0];
      if (tick) {
        let automatic: string | undefined;
        if ('staminaCost' in tick) {
          if (spendStamina(tick.staminaCost, events)) automatic = tick.onExhaustion;
        } else if (tick.resonance !== undefined) fixed(tick.resonance, events, `fixed:${tick.source ?? tick.state}`);
        else if (tick.gain) gain(tick.state, 'periodicGain', tick.gain, events);
        else {
          const { resource, amount, estimate } = tick.cost;
          const paid = spend(resource, amount, tick.state, events, {
            estimated: !!estimate,
            uncertainCost: !!estimate,
          });
          if (estimate) estimates.apply(tick.state, 'periodicCost', resource, steps.length + 1, paid);
        }
        applySupport(tick.afterTick?.(state), tick.state, events, 'state');
        if (automatic !== undefined && stamina === 0) appendAutomatic(automatic, change, events, []);
      }
      if (scheduled[0]) {
        const effect = scheduled[0];
        tickDamage(effect, events);
        if (
          (effect === field || effect.state === echoPeriodic?.state) &&
          ticks.get(effect.state) === tickCount(effect)
        ) {
          removeState(effect.state);
          ticks.delete(effect.state);
          events.push({ type: 'state', state: effect.state, active: false });
        }
      }
      if (pulses[0]) {
        const amount = support.tick(pulses[0].state, events, fixed);
        if (amount && state.active) receiveStamina(amount, events);
        else if (amount) team?.activeStaminaGain?.(amount);
      }
      // A named tick advances only the selected effect.
      if (change.state === undefined) {
        if (state.active) gear.tick(events);
        applySupport(periodic, 'periodicTick', events, 'state');
      }
    } else if (change.type === 'periodicReset') {
      if (!state.active) return { ok: false as const, reason: { type: 'off_field' } as const };
      if (!gear.knowsPeriodicReset()) return { ok: false as const, reason: { type: 'not_applicable' } as const };
      if (!gear.reset(events)) return { ok: false as const, reason: { type: 'not_applicable' } as const };
      events.unshift({ type: 'periodicReset' });
    } else if (change.type === 'cooldownReady') {
      const { group, count = 1 } = change;
      if (!Number.isSafeInteger(count) || count < 1)
        return { ok: false as const, reason: { type: 'not_applicable' } as const };
      if (count > 1) {
        // Validate the entire batch before the first resource or cooldown mutation.
        const recharge = recharges.find(([, spec]) => spec.group === group);
        if (!recharge) return { ok: false as const, reason: { type: 'not_applicable' } as const };
        const [resource, spec] = recharge;
        const { value, max } = resources[resource];
        if (count > Math.ceil((max - value) / (spec.amount ?? 1)))
          return { ok: false as const, reason: { type: 'not_applicable' } as const };
      }
      if (count === 1 && (gear.recharge(group) || gear.ready(group))) {
        if (echo?.recast && group === echo.source && removeState(echo.recast.state))
          events.push({ type: 'state', state: echo.recast.state, active: false });
        events.push({ type: 'cooldown', group: change.group, active: false });
      } else if (cooldowns.has(group)) {
        for (let i = 0; i < count; i++) finishCooldown(group, events);
      } else return { ok: false as const, reason: { type: 'not_on_cooldown' } as const };
    } else if (change.type === 'stateExpired' && echo?.delayedHeal?.state === change.state) {
      if (!removeState(change.state)) return { ok: false as const, reason: { type: 'inactive_state' as const } };
      events.push({ type: 'state', state: change.state, active: false });
      applySupport(
        { heals: [{ source: echo.source, target: model.id, maxHpRatio: echo.delayedHeal.ratio, damageType: 'echo' }] },
        echo.source,
        events,
        'state',
      );
    } else if (change.type === 'stateExpired' && activeDamageHit?.state === change.state && remainingEchoHits) {
      endActiveEcho(events);
    } else if (change.type === 'stateExpired' && tool?.action === change.state) {
      removeTool(events);
    } else if (
      change.type === 'stateExpired' &&
      (enemy.conditions.has(change.state) || enemy.hasWindow(change.state))
    ) {
      enemy.expire(change.state, events);
    } else if (change.type === 'targetState') {
      if (!isTargetCondition(change.state))
        return { ok: false as const, reason: { type: 'unknown_target_state', state: change.state } as const };
      if (change.active) enemy.apply(change.state, events);
      else if (!enemy.expire(change.state, events))
        return { ok: false as const, reason: { type: 'inactive_state' } as const };
    } else {
      if (model.derivedStates?.includes(change.state) || model.isDerivedState?.(change.state))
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
        if (scheduled !== field && scheduled.state !== echoPeriodic?.state)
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
      } else if (!unison.expire(change.state) && !removeState(change.state) && !debuffs.delete(change.state)) {
        // A scoped buff and its equipment stack history can share a single expiry key.
        const expiredBuff = support.expire(change.state);
        if (!gear.expire(change.state) && !expiredBuff)
          return { ok: false as const, reason: { type: 'inactive_state' } as const };
      }
      events.push({ type: 'state', state: change.state, active: false });
      stateEndCooldown(change.state, events, true);
      for (const [name, effect] of Object.entries(model.stateEndCooldowns ?? {})) {
        if (effect.expiry?.state !== change.state || !removeState(name)) continue;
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
    maintainFusion(events);
    maintainElectro(events);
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
    if (tool?.action === action) return toolBlocked();
    const resolved = resolveAction(action);
    if (!resolved) return { type: 'unknown_action' };
    return check(resolved, model.resolve(state));
  }

  function coordinatedHit() {
    const effect = coordinatedOutro;
    if (!effect || cooldowns.has(effect.source)) return [];
    if (effect.hitDamageType) {
      const events: BattleEvent[] = [];
      followUps(events, [
        {
          source: effect.source,
          node: effect.node,
          damageType: effect.hitDamageType,
          attackMultiplier: effect.multiplier(sequence),
          cooldown: effect.cooldown,
          coordinated: effect.coordinated,
        },
      ]);
      return events;
    }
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
        modifiers: [
          ...(model.modifiers?.({}, state) ?? []),
          ...support.modifiers(),
          ...gear.modifiers(),
          ...targetModifiers(),
          ...(team?.hitModifiers?.('outro') ?? []),
        ],
      },
    ];
    startInterval(effect.source, effect.cooldown, events);
    gear.hit('outro', events, state.debuffs, state.frazzleStacks, state.emberStacks);
    enemy.onHit(events);
    maintainElectro(events);
    publishDamage(events, effect.coordinated);
    if (!effect.coordinated) followUps(events, enemy.consumeMarks(model.id, events));
    const action = model.actions.find(action => action.id === effect.source);
    if (action) support.apply(model.onHit?.(action, state, 0) ?? {}, events);
    return events;
  }

  function tuneSnapshot(hack = false) {
    const applicable = [
      ...(model.modifiers?.({}, state) ?? []),
      ...support.modifiers(),
      ...gear.modifiers(),
      ...(team?.supportModifiers?.() ?? []),
    ].filter(
      (m): m is Modifier =>
        m.stat === 'defenseIgnore' ||
        m.stat === 'defenseReduction' ||
        isElementDefenseIgnore(m.stat) ||
        (hack && m.stat === 'hackRateBonus'),
    );
    return {
      source: model.id,
      target,
      rank: targetRank,
      boost: state.tuneBoost,
      modifiers: [...enemy.currentModifiers(), ...applicable],
    };
  }
  function transferStrain(event: TuneBreak, events: BattleEvent[]) {
    const first = tuning?.firstStrainOnBreak?.(state) ?? 0;
    if (first > 0 && enemy.claimOnce(model.id, 'firstStrainOnBreak'))
      enemy.addStrain(event, model.id, first, 'bonus', events);
    const extra = tuning?.strainOnBreak;
    if (extra && sequence >= extra.sequenceMin && !cooldowns.has(extra.group)) {
      enemy.addStrain(event, model.id, extra.stacks, 'bonus', events);
      startInterval(extra.group, extra.seconds, events, partyRemaining);
    }
    const rule = tuning?.strainTransfer;
    if (!rule || !passives.has(rule.passive) || cooldowns.has(rule.passive)) return;
    const amount = resources[rule.resource].value;
    if (!amount) return;
    spend(rule.resource, amount, rule.passive, events);
    enemy.addStrain(event, model.id, amount, 'transfer', events);
    startCooldown(rule.passive, rule.seconds, events);
  }
  function receiveTuneBreak(event: TuneBreak) {
    const events: BattleEvent[] = [];
    if (event.interference === '震谐·干涉') {
      const rupture = tuning?.rupture;
      const response = typeof rupture === 'function' ? rupture(state) : rupture;
      if (response) ruptureHit(response, true, events);
    }
    if (event.interference === '骇破·干涉') {
      for (const hit of tuning?.hack?.(state) ?? []) hackHit(hit, true, events);
    }
    gear.teamTuneBreak(events);
    applySupport(model.onPartyTuneBreak?.(event, state), 'tuneBreak', events, 'state', event.source);
    return events;
  }

  const openingEvents: BattleEvent[] = [];
  const buffs = model.initialBuffs?.({ passives, sequence, states, resonanceMode, resources, active: state.active });
  if (buffs?.length) {
    if (buffs.some(b => b.scope === 'recipient' || (b.untilState !== undefined && !states.has(b.untilState))))
      throw new RangeError('invalid_initial_buff');
    support.apply({ buffs }, openingEvents);
  }
  // Party refills run after every member has restored their opening buffs and target stacks.
  if (!team) {
    refillFusion(openingEvents);
    refillElectro(openingEvents);
  }
  return {
    glacioBite,
    activeStatusBuffs,
    closeEquipmentWindow: gear.closeWindow,
    fusionRule,
    refillFusion,
    electroRule,
    convertBurst,
    refillElectro,
    receiveTuneEvent,
    receiveUnison,
    observesUnison: gear.observesUnison || !!model.onPartyUnison || unison.eligible,
    timeStop,
    receiveCombatState,
    dismissPresence() {
      const name = model.offFieldPresence;
      const events: BattleEvent[] = [];
      if (state.active || !name || !states.has(name)) return events;
      applySupport({ removeStates: [name] }, name, events, 'state');
      applySupport(model.onExpiryEffect?.(name, state), name, events, 'state');
      return events;
    },
    coordinatedHit,
    receiveShield,
    observeShield,
    shieldGrant,
    receiveStamina,
    convertFrazzle,
    castGrant,
    receiveStatus,
    creditGlacioDefeat: () => model.creditGlacioDefeat?.(state) ?? false,
    receiveActiveAllyGlacio(origin: number) {
      const events: BattleEvent[] = [];
      if (state.active) return events;
      const effect = model.onActiveAllyGlacio?.(origin, state);
      if (!effect) return events;
      applySupport(effect, effect.source, events, 'hit', origin);
      applyGlacio(effect.source, effect.stacks, events);
      return events;
    },
    equipmentStatusBuffs: gear.statusBuffs,
    receiveTargetEvent,
    receiveStatusDamage,
    advanceIntervals,
    advancePartyDamage,
    reactToActiveAttack,
    receiveTuneBreak,
    transferStrain,
    receiveTool,
    receivePartyDamage,
    receiveActiveDamage,
    receiveHandoverGains(source: string, gains: readonly Gain[], origin: number) {
      const events: BattleEvent[] = [];
      for (const credit of gains) gain(source, 'cast', credit, events, { origin });
      return events;
    },
    receiveFixed: (amount: number, source: string) => {
      const events: BattleEvent[] = [];
      fixed(amount, events, source);
      return events;
    },
    receiveAllyCast,
    receiveAllySwapOut(origin: number) {
      const events: BattleEvent[] = [];
      applySupport(model.onAllySwapOut?.(origin, state), 'swapOut', events, 'state', origin);
      return events;
    },
    resolveHandover,
    consumeHitEscape,
    prepareProtection,
    receiveAllyDamageTaken: () => {
      const effect = model.onDamageTaken?.(state);
      const events: BattleEvent[] = [];
      support.damageTaken(events);
      checkActiveHp(events);
      applySupport(effect, 'damageTaken', events, 'damageTaken');
      return events;
    },
    receiveHealing: support.receiveHealing,
    currentHp: () => hp && { ...hp },
    resonanceMode,
    currentUnisonStacks: unison.count,
    currentTuneBoost: () => state.tuneBoost,
    checkActiveHp,
    hasState: (name: string) => states.has(name),
    enterMember(id: number) {
      const events: BattleEvent[] = [];
      entryHealing.enter(id, events);
      return events;
    },
    receiveRelay(grant: { name: string; seconds: number }) {
      const events: BattleEvent[] = [];
      untilExit.add(grant.name);
      applySupport({ states: [grant] }, grant.name, events);
      return events;
    },
    statusEffect: (event: PartyStatus) => model.onPartyStatus?.(event, state),
    activeBuffs: support.activeBuffs,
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
    assumeCooldownReady: (group: string, count?: number) =>
      assume({ type: 'cooldownReady', group, ...(count !== undefined && { count }) }),
    assumeTargetState: (state: string, active = true) => assume({ type: 'targetState', state, active }),
  };
}
