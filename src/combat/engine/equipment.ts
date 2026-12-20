import type { Buff, FollowUp, Support } from './support.ts';
import {
  modifierApplies,
  targetConditionMet,
  type Action,
  type BattleEvent,
  type DamageCategory,
  type Element,
  type Input,
  type Modifier,
  type Transfer,
} from './model.ts';

export interface EffectStat {
  stat: Modifier['stat'];
  value: number;
  /** False grants this stat once while at least one stack is active. */
  perStack?: boolean;
}
export type Trigger =
  | Input
  | 'sprint'
  | 'concertoConsumed'
  | 'echoCast'
  | 'applyFrazzle'
  | 'applyErosion'
  | 'applyEmber';
export interface PeriodicSpec {
  kind: 'add' | 'remove' | 'window';
  amount: number;
}
export interface EffectSpec {
  /** State key for effect expiry when one item declares several independent effects. */
  key?: string;
  trigger?: readonly Trigger[];
  /** Grant scoped buffs only after all trigger conditions and cooldown checks pass. */
  onTriggerBuffs?: readonly Buff[];
  /** Requires a separate effect's active window, with its own expiry. */
  requiresWindow?: string;
  /** One stack per cast name. The interval gates the first stack, and full stacks never refresh. */
  distinctCasts?: boolean;
  /** Extend the existing duration without refreshing or starting an absent buff. */
  extend?: ({ trigger: Trigger; damageType?: never } | { damageType: DamageCategory; trigger?: never }) & {
    seconds: number;
    max: number;
  };
  onExtendBuffs?: readonly Buff[];
  /** Each stack has a stable expiry key. At cap, refresh the oldest stack. */
  independentStacks?: boolean;
  hitTypes?: readonly NonNullable<Action['damageType']>[];
  onDamage?: boolean;
  targetState?: string;
  /** Apply to the shared target after the qualifying attack, independent of wearer buffs. */
  onHitTargetModifiers?: Support['targetModifiers'];
  minFrazzleStacks?: number;
  /** Checked when reading a modifier, independently of when its window opened. */
  minErosionStacks?: number;
  /** Only explicitly eligible effects count embers toward their Frazzle threshold. */
  includeEmbers?: boolean;
  teamTuneBreak?: boolean;
  /** Only while the equipped character is on field. */
  activeOnly?: boolean;
  /** Current HP must be strictly above/below this fraction of max HP. */
  hpAbove?: number;
  hpBelow?: number;
  /** Inclusive threshold on effective Energy Regen, expressed as a ratio. */
  energyRegenAtLeast?: number;
  /** Always-on conditional stats, e.g. a passive gated by current HP. */
  passive?: boolean;
  /** Trigger on a dodge counter cast. */
  onCounter?: boolean;
  /** A dodge counter using the basic attack input does not count as this effect's cast. */
  excludeCounter?: boolean;
  stat?: Modifier['stat'];
  value?: number;
  stats?: readonly EffectStat[];
  max?: number;
  seconds?: number;
  /** Explicit trigger interval in seconds; 1 trigger per interval. */
  interval?: number;
  /** Casts add to the same gauge without using the hit interval. */
  castStacks?: number;
  /** An expiry window opens only on reaching the cap. Further triggers do not refresh it. */
  fullStackSeconds?: number;
  /** Stacks added per trigger; defaults to 1 and may be 0 for a window opener. */
  triggerStacks?: number;
  /** Reset existing stacks when the trigger starts a new window. */
  resetOnTrigger?: boolean;
  /** Open an independently tracked window on trigger; tick kind window only advances while open. */
  window?: boolean;
  /** Explicit periodic reset only applies while the window is open at max stacks. */
  resetAtMax?: boolean;
  /** Extra stats while at max stacks. */
  atMax?: readonly EffectStat[];
  /** Clear all stacks when the character leaves the field. */
  clearOnExit?: boolean;
  /** Stacks persist but their modifiers only apply in this field position. */
  field?: 'active' | 'inactive';
  /** On an explicit Outro, consume a full stack gauge and activate this effect. */
  handoverFrom?: string;
  /** Fixed resonance energy credited on trigger; never scaled by Energy Regen. */
  resonance?: number;
  /** Healing credited on trigger as a fraction of max HP. */
  healRatio?: number;
  /** Consume stacks when the character takes damage. */
  consumeOnDamageTaken?: number;
  /** Healing credited when stacks are consumed by taking damage. */
  healOnDamageTaken?: number;
  /** Stacks granted when the active character defeats a target. */
  defeatStacks?: number;
  /** Behaviour of one explicit periodic tick assumption. */
  tick?: PeriodicSpec;
}
interface EquipmentModel extends EffectSpec {
  transfer?: Transfer;
  version: string;
  id: number;
  source: string;
  dataVersion: string;
  effects?: readonly EffectSpec[];
}
interface HitStackEffect extends EquipmentModel {
  hitType: NonNullable<Action['damageType']>;
  value: number;
  offFieldBonus: number;
  max: number;
  seconds: number;
}
export interface EchoHit {
  damageId: number;
  energy: number;
  multiplier: number;
}
interface EchoAttack extends EchoHit {
  endsAirborne?: boolean;
}
type NormalizedEffect = EffectSpec & {
  key: string;
  source: string;
  stats: readonly EffectStat[];
  atMax: readonly EffectStat[];
  max: number;
};
interface SonataModel extends EquipmentModel {
  pieces: number;
  outro?: { element: Element; attackMultiplier: number };
  onHeal?: Buff;
  coordinatedBonus?: number;
  coordinatedCritBuff?: Buff;
}
export interface Equipment {
  echo?: EquipmentModel &
    EchoAttack & {
      level: number;
      attribute?: 'maxHp' | 'defense';
      element?: Element;
      airborne?: boolean;
      targetMultiplier?: { state: string; multiplier: number };
      /** Each matching cast adds one stack. At max restore one use and replace the next opening hit. */
      empowerment?: { key: string; trigger: Input; max: number; hit: EchoAttack };
      firstHitResonance?: number;
      coordinatedBonus?: number;
      additionalHits?: readonly EchoHit[];
      hold?:
        | { repeat: EchoHit; finish: EchoHit; replace?: false }
        | { repeat: EchoHit; replace: true; min?: number; max?: number };
      buffs?: readonly Buff[];
      buffsOnCast?: readonly Buff[];
      /** With tickHit, the opening lands on cast and each tick uses its own hit.
       * Otherwise the opening is dealt once per explicit tick, never on cast. */
      castPeriodic?: { state: string; count: number; interval?: number; seconds?: number; tickHit?: EchoHit };
      skillHitPeriodic?: {
        window: string;
        state: string;
        count: number;
        interval: number;
        hit: FollowUp;
      };
      buffsAfterCombo?: readonly Buff[];
      lead: readonly { stat: Modifier['stat']; value: number; damageType?: Action['damageType'] }[];
      charges: number;
      recharge: number;
      max: number;
      bonus?: number;
      seconds?: number;
    };
  weapon?: (EquipmentModel | HitStackEffect) & {
    rank: number;
    onHeal?: Buff;
    onActionCast?: { characters: readonly number[]; actions: readonly string[]; buff: Buff };
    onSkillHeal?: Buff;
    onOutroTargetModifiers?: Support['targetModifiers'];
  };
  sonata?: SonataModel;
}
interface EquipmentHooks {
  erosionStacks: () => number;
  applyBuffs: (buffs: readonly Buff[], events: BattleEvent[]) => void;
  applyTargetModifiers: (effects: NonNullable<Support['targetModifiers']>, events: BattleEvent[]) => void;
  isActive: () => boolean;
  energyRegen: () => number;
  hpRatio: () => number | undefined;
  hasHp: () => boolean;
  fixed: (amount: number, source: string, events: BattleEvent[]) => void;
  heal: (ratio: number, source: string, events: BattleEvent[]) => void;
}
interface CastContext {
  counter?: boolean;
  source?: string;
}
interface ModifierContext {
  counter?: boolean;
}

function isHitStack(item: EquipmentModel | HitStackEffect): item is HitStackEffect {
  return 'hitType' in item;
}

function hasSpec(spec: EffectSpec) {
  return (
    spec.trigger !== undefined ||
    spec.hitTypes !== undefined ||
    spec.onDamage !== undefined ||
    spec.teamTuneBreak !== undefined ||
    spec.onCounter !== undefined ||
    spec.passive !== undefined ||
    spec.resonance !== undefined ||
    spec.healRatio !== undefined ||
    spec.consumeOnDamageTaken !== undefined ||
    spec.healOnDamageTaken !== undefined ||
    spec.defeatStacks !== undefined ||
    spec.window !== undefined ||
    spec.resetAtMax !== undefined ||
    spec.tick !== undefined ||
    spec.stat !== undefined ||
    spec.value !== undefined ||
    spec.stats !== undefined
  );
}

function normalize(item: EquipmentModel, source: string): NormalizedEffect[] {
  function single(spec: EffectSpec): NormalizedEffect | undefined {
    if (!hasSpec(spec)) return;
    const { stats: listed, stat, value, max, key, atMax, ...rest } = spec;
    const stats = listed ? [...listed] : stat && value !== undefined ? [{ stat, value }] : [];
    const peak = atMax ? [...atMax] : [];
    return {
      ...rest,
      key: key ?? source,
      source,
      stats,
      atMax: peak,
      max: max ?? 1,
    };
  }
  if (item.effects) return item.effects.flatMap(effect => single(effect) ?? []);
  const effect = single(item);
  return effect ? [effect] : [];
}

export function startEquipment(loadout: Equipment, hooks?: Partial<EquipmentHooks>) {
  const isActive = hooks?.isActive ?? (() => true);
  const hpRatio = hooks?.hpRatio ?? (() => undefined);
  const hasHp = hooks?.hasHp ?? (() => hpRatio() !== undefined);
  const fixed = hooks?.fixed ?? (() => {});
  const heal = hooks?.heal ?? (() => {});
  const { echo } = loadout;
  const empowerment = echo?.empowerment;
  let charges = echo?.charges ?? 0;
  function recharge(group: string) {
    if (!echo || group !== echo.source || charges >= echo.max) return false;
    charges++;
    return true;
  }
  function echoHit(events: BattleEvent[]) {
    if (!echo || !charges) throw new RangeError('echo_unavailable');
    charges--;
    if (empowerment && stacks.get(empowerment.key) === empowerment.max) {
      stacks.delete(empowerment.key);
      events.push({ type: 'equipment', source: echo.source, key: empowerment.key, stacks: 0 });
    }
    if (!echo.seconds) return;
    stacks.set(echo.source, 1);
    events.push({ type: 'equipment', source: echo.source, stacks: 1, seconds: echo.seconds });
  }
  const effects: NormalizedEffect[] = [];
  const hitStacks: HitStackEffect[] = [];
  for (const item of [loadout.weapon, loadout.sonata]) {
    if (!item) continue;
    if (isHitStack(item)) {
      hitStacks.push(item);
      continue;
    }
    effects.push(...normalize(item, item.source));
  }
  const stacks = new Map<string, number>();
  const windows = new Set<string>();
  const extensions = new Map<string, number>();
  const stackKeys = new Map<string, string[]>();
  const castSources = new Map<string, Set<string>>();
  const cooldownGroups = new Set<string>();
  const stateful = (effect: NormalizedEffect) => effect.stats.length > 0 || effect.atMax.length > 0;
  let hpSnapshot: number | undefined | null = null;
  function withHpSnapshot<T>(run: () => T): T {
    if (hpSnapshot !== null) return run();
    hpSnapshot = hpRatio();
    try {
      return run();
    } finally {
      hpSnapshot = null;
    }
  }
  function currentHpRatio() {
    return hpSnapshot !== null ? hpSnapshot : hpRatio();
  }
  function conditionMet(effect: NormalizedEffect) {
    if (effect.activeOnly && !isActive()) return false;
    if (effect.energyRegenAtLeast !== undefined && (hooks?.energyRegen?.() ?? 1) < effect.energyRegenAtLeast)
      return false;
    const ratio = currentHpRatio();
    if (effect.hpAbove !== undefined && !(ratio !== undefined && ratio > effect.hpAbove)) return false;
    if (effect.hpBelow !== undefined && !(ratio !== undefined && ratio < effect.hpBelow)) return false;
    return true;
  }
  function equipmentEvent(effect: NormalizedEffect, count: number): Extract<BattleEvent, { type: 'equipment' }> {
    return {
      type: 'equipment',
      source: effect.source,
      ...(effect.key === effect.source ? {} : { key: effect.key }),
      stacks: count,
      ...(effect.seconds === undefined ? {} : { seconds: effect.seconds }),
    };
  }
  function setStacks(effect: NormalizedEffect, count: number, events: BattleEvent[]) {
    if (count > 0) stacks.set(effect.key, count);
    else {
      stacks.delete(effect.key);
      castSources.delete(effect.key);
    }
    events.push(equipmentEvent(effect, count));
  }
  function trigger(effect: NormalizedEffect, events: BattleEvent[], castStacks?: number, source?: string) {
    if (effect.requiresWindow && !windows.has(effect.requiresWindow)) return false;
    const sources = castSources.get(effect.key);
    if (effect.distinctCasts && (!source || sources?.has(source) || stacks.get(effect.key) === effect.max))
      return false;
    const interval = castStacks === undefined && !sources ? effect.interval : undefined;
    if (interval !== undefined && cooldownGroups.has(effect.key)) return false;
    if (effect.fullStackSeconds !== undefined && stacks.get(effect.key) === effect.max) return false;
    if (effect.healRatio !== undefined && !hasHp()) return false;
    if (!conditionMet(effect)) return false;
    const add = castStacks ?? effect.triggerStacks ?? 1;
    if (stateful(effect)) {
      if (effect.resetOnTrigger) {
        const had = stacks.has(effect.key);
        stacks.delete(effect.key);
        if (had) events.push(equipmentEvent(effect, 0));
      }
      if (add !== 0) {
        const before = stacks.get(effect.key) ?? 0;
        const count = Math.min(before + add, effect.max);
        stacks.set(effect.key, count);
        if (effect.distinctCasts && source) castSources.set(effect.key, (sources ?? new Set<string>()).add(source));
        const event = equipmentEvent(effect, count);
        if (count === effect.max && effect.fullStackSeconds !== undefined) event.seconds = effect.fullStackSeconds;
        if (effect.extend) extensions.set(effect.key, 0);
        if (effect.independentStacks) {
          const keys = stackKeys.get(effect.key) ?? [];
          const key =
            keys.length >= effect.max
              ? keys.shift()
              : Array.from({ length: effect.max }, (_, i) => `${effect.key}:${i + 1}`).find(key => !keys.includes(key));
          if (key === undefined) throw new RangeError('invalid_stack_count');
          keys.push(key);
          stackKeys.set(effect.key, keys);
          event.key = key;
        }
        events.push(event);
      }
    }
    if (effect.window) {
      windows.add(effect.key);
      if (!stateful(effect)) events.push({ type: 'state', state: effect.key, active: true, seconds: effect.seconds });
    }
    if (effect.resonance !== undefined) fixed(effect.resonance, effect.source, events);
    if (effect.onTriggerBuffs) hooks?.applyBuffs?.(effect.onTriggerBuffs, events);
    if (effect.healRatio !== undefined) heal(effect.healRatio, effect.source, events);
    if (interval !== undefined) {
      cooldownGroups.add(effect.key);
      events.push({ type: 'cooldown', group: effect.key, active: true, seconds: interval });
    }
    return true;
  }
  function extend(effect: NormalizedEffect, events: BattleEvent[]) {
    const extension = effect.extend;
    const count = extensions.get(effect.key);
    const activeStacks = stacks.get(effect.key);
    if (!extension || activeStacks === undefined || count === undefined || count >= extension.max) return;
    extensions.set(effect.key, count + 1);
    events.push({
      ...equipmentEvent(effect, activeStacks),
      seconds: (effect.seconds ?? 0) + (count + 1) * extension.seconds,
      extensionSeconds: extension.seconds,
    });
    if (effect.onExtendBuffs) hooks?.applyBuffs?.(effect.onExtendBuffs, events);
  }
  function cast(input: Trigger, events: BattleEvent[], context: CastContext = {}) {
    if (echo && empowerment?.trigger === input) {
      const { key, max } = empowerment;
      const count = stacks.get(key) ?? 0;
      if (count < max) {
        stacks.set(key, count + 1);
        events.push({ type: 'equipment', source: echo.source, key, stacks: count + 1 });
        if (count + 1 === max && recharge(echo.source))
          events.push({ type: 'cooldown', group: echo.source, active: false, source: key });
      }
    }
    withHpSnapshot(() => {
      for (const effect of effects) {
        const matched =
          (effect.trigger?.includes(input) === true && !(effect.excludeCounter && context.counter)) ||
          (effect.onCounter === true && context.counter === true);
        if (matched) trigger(effect, events, effect.castStacks, context.source);
        if (effect.extend?.trigger === input) extend(effect, events);
      }
    });
  }
  function sprint(events: BattleEvent[]) {
    withHpSnapshot(() => {
      for (const effect of effects) if (effect.trigger?.includes('sprint')) trigger(effect, events);
    });
  }
  function hit(
    type: DamageCategory,
    events: BattleEvent[],
    debuffs?: ReadonlySet<string>,
    frazzleStacks = 0,
    emberStacks = 0,
  ) {
    withHpSnapshot(() => {
      for (const hitStack of hitStacks)
        if (type === hitStack.hitType) {
          const count = Math.min((stacks.get(hitStack.source) ?? 0) + 1, hitStack.max);
          stacks.set(hitStack.source, count);
          events.push({ type: 'equipment', source: hitStack.source, stacks: count, seconds: hitStack.seconds });
        }
      for (const effect of effects) {
        if (effect.extend?.damageType === type) extend(effect, events);
        if (
          effect.minFrazzleStacks !== undefined &&
          Math.max(frazzleStacks, effect.includeEmbers ? emberStacks : 0) < effect.minFrazzleStacks
        )
          continue;
        const typed = effect.hitTypes?.includes(type as NonNullable<Action['damageType']>) ?? false;
        if (!typed && !effect.onDamage) continue;
        if (effect.targetState && (!debuffs || !targetConditionMet(effect.targetState, debuffs))) continue;
        if (!trigger(effect, events)) continue;
        if (effect.onHitTargetModifiers && type !== 'tool')
          hooks?.applyTargetModifiers?.(effect.onHitTargetModifiers, events);
      }
    });
  }
  function teamTuneBreak(events: BattleEvent[]) {
    withHpSnapshot(() => {
      for (const effect of effects) if (effect.teamTuneBreak) trigger(effect, events);
    });
  }
  function damageTaken(events: BattleEvent[]) {
    withHpSnapshot(() => {
      for (const effect of effects) {
        if (effect.consumeOnDamageTaken === undefined && effect.healOnDamageTaken === undefined) continue;
        if (effect.healOnDamageTaken !== undefined && !hasHp()) continue;
        const count = stacks.get(effect.key) ?? 0;
        if (!count) continue;
        const next = Math.max(0, count - (effect.consumeOnDamageTaken ?? 1));
        setStacks(effect, next, events);
        if (effect.healOnDamageTaken !== undefined) heal(effect.healOnDamageTaken, effect.source, events);
      }
    });
  }
  function defeat(events: BattleEvent[]) {
    withHpSnapshot(() => {
      for (const effect of effects) {
        if (effect.defeatStacks === undefined || !conditionMet(effect)) continue;
        const count = Math.min((stacks.get(effect.key) ?? 0) + effect.defeatStacks, effect.max);
        setStacks(effect, count, events);
      }
    });
  }
  function reset(events: BattleEvent[]) {
    let changed = false;
    withHpSnapshot(() => {
      for (const effect of effects) {
        if (!effect.resetAtMax || !windows.has(effect.key) || (stacks.get(effect.key) ?? 0) < effect.max) continue;
        stacks.delete(effect.key);
        windows.delete(effect.key);
        events.push(equipmentEvent(effect, 0));
        changed = true;
      }
    });
    return changed;
  }
  function tick(events: BattleEvent[]) {
    withHpSnapshot(() => {
      for (const effect of effects) {
        if (!effect.tick) continue;
        const current = stacks.get(effect.key) ?? 0;
        if (effect.tick.kind === 'add') {
          const count = Math.min(current + effect.tick.amount, effect.max);
          setStacks(effect, count, events);
        } else if (effect.tick.kind === 'remove') {
          if (!current) continue;
          setStacks(effect, Math.max(0, current - effect.tick.amount), events);
        } else if (effect.tick.kind === 'window') {
          if (!windows.has(effect.key) || current >= effect.max) continue;
          setStacks(effect, Math.min(current + effect.tick.amount, effect.max), events);
        }
      }
    });
  }
  function handover(events: BattleEvent[]) {
    for (const effect of effects) {
      if (!effect.handoverFrom) continue;
      const from = effects.find(candidate => candidate.key === effect.handoverFrom);
      if (!from || (stacks.get(from.key) ?? 0) < from.max) continue;
      setStacks(from, 0, events);
      setStacks(effect, 1, events);
    }
  }
  function exit(events: BattleEvent[]) {
    for (const effect of effects) {
      if (!effect.clearOnExit) continue;
      if (!stacks.has(effect.key) && !windows.has(effect.key)) continue;
      if (windows.delete(effect.key)) {
        if (!stateful(effect)) events.push({ type: 'state', state: effect.key, active: false });
        else if (!stacks.has(effect.key)) events.push(equipmentEvent(effect, 0));
      }
      if (stacks.has(effect.key)) setStacks(effect, 0, events);
    }
  }
  function modifiers(type?: DamageCategory, coordinated = false, context: ModifierContext = {}): Modifier[] {
    const result: Modifier[] = [];
    for (const effect of effects) {
      if (effect.minErosionStacks !== undefined && (hooks?.erosionStacks?.() ?? 0) < effect.minErosionStacks) continue;
      if (effect.passive) {
        if (effect.requiresWindow && !windows.has(effect.requiresWindow)) continue;
        if (!conditionMet(effect)) continue;
        for (const { stat, value } of effect.stats)
          if (modifierApplies(stat, type) && (stat !== 'counterBonus' || context.counter))
            result.push({ source: effect.source, stat, value });
        continue;
      }
      if (!stateful(effect)) continue;
      if (effect.field && (effect.field === 'active') !== isActive()) continue;
      const count = stacks.get(effect.key);
      if (!count) continue;
      for (const { stat, value, perStack } of effect.stats)
        if (modifierApplies(stat, type) && (stat !== 'counterBonus' || context.counter))
          result.push({ source: effect.source, stat, value: perStack === false ? value : value * count });
      if (count >= effect.max)
        for (const { stat, value } of effect.atMax)
          if (modifierApplies(stat, type) && (stat !== 'counterBonus' || context.counter))
            result.push({ source: effect.source, stat, value });
    }
    for (const hitStack of hitStacks) {
      const count = stacks.get(hitStack.source);
      const value = (count ?? 0) * (hitStack.value + (isActive() ? 0 : hitStack.offFieldBonus));
      if (value) result.push({ source: hitStack.source, stat: 'attackPercent', value });
    }
    const sonata = loadout.sonata;
    if (coordinated && sonata?.coordinatedBonus !== undefined)
      result.push({ source: sonata.source, stat: 'damageBonus', value: sonata.coordinatedBonus });
    if (echo) {
      const { source } = echo;
      if (coordinated && echo.coordinatedBonus !== undefined)
        result.push({ source, stat: 'damageBonus', value: echo.coordinatedBonus });
      for (const { stat, value, damageType } of echo.lead)
        if (!damageType || damageType === type) result.push({ source, stat, value });
      if (type === 'echo' && echo.bonus && stacks.has(source))
        result.push({ source, stat: 'damageBonus', value: echo.bonus });
    }
    return result.filter(m => modifierApplies(m.stat, type));
  }
  function expire(name: string) {
    let removed = false;
    for (const effect of effects) {
      const keys = stackKeys.get(effect.key);
      if (keys?.includes(name)) {
        keys.splice(keys.indexOf(name), 1);
        if (keys.length) stacks.set(effect.key, keys.length);
        else {
          stacks.delete(effect.key);
          stackKeys.delete(effect.key);
        }
        removed = true;
        continue;
      }
      if (effect.key === name || effect.source === name) {
        if (effect.fullStackSeconds !== undefined && stacks.get(effect.key) !== effect.max) continue;
        if (stacks.delete(effect.key)) removed = true;
        if (windows.delete(effect.key)) removed = true;
        extensions.delete(effect.key);
        stackKeys.delete(effect.key);
        castSources.delete(effect.key);
      }
    }
    for (const hitStack of hitStacks)
      if ((hitStack.source === name || hitStack.key === name) && stacks.delete(hitStack.source)) removed = true;
    if (name === echo?.source && stacks.delete(name)) removed = true;
    return removed;
  }
  const knowsCooldownGroup = (group: string) =>
    effects.some(effect => effect.interval !== undefined && effect.key === group);
  return {
    cast,
    hit,
    sprint,
    damageTaken,
    defeat,
    tick,
    reset,
    exit,
    handover,
    teamTuneBreak,
    coordinatedCritBuff: loadout.sonata?.coordinatedCritBuff,
    onHeal: [loadout.weapon?.onHeal, loadout.sonata?.onHeal].filter(buff => buff !== undefined),
    castBuff(character: number, action: string) {
      const rule = loadout.weapon?.onActionCast;
      if (rule?.characters.includes(character) && rule.actions.includes(action)) return rule.buff;
    },
    modifiers,
    recharge,
    echoHit,
    get empoweredHit() {
      return empowerment && stacks.get(empowerment.key) === empowerment.max ? empowerment.hit : undefined;
    },
    knowsCooldownGroup,
    knowsSprint: () => effects.some(effect => effect.trigger?.includes('sprint')),
    knowsDamageTaken: () =>
      effects.some(effect => effect.consumeOnDamageTaken !== undefined || effect.healOnDamageTaken !== undefined),
    knowsDefeat: () => effects.some(effect => effect.defeatStacks !== undefined),
    knowsPeriodic: () => effects.some(effect => effect.tick !== undefined),
    knowsPeriodicReset: () => effects.some(effect => effect.resetAtMax === true),
    get charges() {
      return charges;
    },
    get cooldowns() {
      return [...cooldownGroups];
    },
    startCooldown: (group: string) => cooldownGroups.add(group),
    ready: (group: string) => cooldownGroups.delete(group),
    expire,
    observe: () => ({
      ...(echo ? { charges } : {}),
      stacks: Object.fromEntries(stacks),
      ...(stackKeys.size
        ? { stackKeys: Object.fromEntries([...stackKeys].map(([key, keys]) => [key, [...keys]])) }
        : {}),
      ...(windows.size ? { windows: [...windows] } : {}),
      ...(castSources.size
        ? { castSources: Object.fromEntries([...castSources].map(([key, sources]) => [key, [...sources]])) }
        : {}),
      ...(cooldownGroups.size ? { cooldowns: [...cooldownGroups] } : {}),
    }),
  };
}

export function equipmentNeedsHp(loadout: Equipment) {
  const needsHp = (spec: EffectSpec) =>
    spec.hpAbove !== undefined ||
    spec.hpBelow !== undefined ||
    spec.healRatio !== undefined ||
    spec.healOnDamageTaken !== undefined;
  for (const item of [loadout.weapon, loadout.sonata]) {
    if (!item) continue;
    const specs = item.effects ?? [item];
    if (specs.some(needsHp)) return true;
  }
  return false;
}
