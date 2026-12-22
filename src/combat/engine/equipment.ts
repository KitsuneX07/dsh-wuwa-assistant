import type { ActiveBuff, Buff, FollowUp, HealBuff, Support } from './support.ts';
import {
  EROSION,
  FRAZZLE,
  modifierApplies,
  targetConditionMet,
  type Action,
  type BattleEvent,
  type DamageCategory,
  type Element,
  type Input,
  type Modifier,
  type NegativeStatus,
  type Transfer,
  type TuneShift,
} from './model.ts';

export interface EffectStat {
  stat: Modifier['stat'];
  value: number;
  /** False grants this stat once while at least one stack is active. */
  perStack?: boolean;
  /** Restrict this stat without narrowing sibling or per-stack bonuses. */
  appliesTo?: DamageCategory;
}
export type Trigger =
  | Input
  | 'sprint'
  | 'concertoConsumed'
  | 'gainUnison'
  | 'respondUnison'
  | 'echoCast'
  | 'shield'
  | 'heal'
  | 'applyNegativeStatus'
  | 'applyTuneShift'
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
  /** Only match heals from this category of action. */
  healDamageType?: DamageCategory;
  /** While this window is open, grant a separate bonus to each member gaining or responding to Unison. */
  onPartyUnison?: Modifier & { seconds?: number };
  /** Restrict the wearer's status application trigger to a particular negative status. */
  appliedStatus?: NegativeStatus;
  /** Only restrict the shift branch of an effect that can also accept negative statuses. */
  appliedTuneShift?: TuneShift;
  /** Filter a once-per-cast shift application by cast category, independent of hit type. */
  tuneShiftCast?: Input;
  /** Reward the actual applier at full stacks. Unfiltered effects accept negative statuses only. */
  atMaxStatusBuff?: Modifier & { seconds: number };
  /** Grant scoped buffs only after all trigger conditions and cooldown checks pass. */
  onTriggerBuffs?: readonly (Buff & {
    /** Multiply value by the wearer's effective Energy Regen ratio once at trigger time. */
    scaleByEnergyRegen?: { cap: number };
  })[];
  /** All named windows must be open. Each expires independently. */
  requiresWindow?: string | readonly string[];
  /** Require and consume a named window only when this effect successfully triggers. */
  consumeWindow?: string;
  /** Close an opposing window if present, without requiring it for activation. */
  closeWindow?: { key: string; scope: 'self' | 'team' };
  /** On concertoConsumed, require a known positive spend strictly below this amount. */
  concertoBelow?: number;
  /** Spend the window by default. A persistent window can grant on each qualifying Outro until expiry. */
  transferOnHandover?: Transfer & { preserveWindow?: boolean };
  /** Treat this effect as capped while the named window is open, without changing actual stacks. */
  fullStacksWhile?: string;
  /** One stack per cast name. At cap, refreshAtMax lets any cast renew the duration. */
  distinctCasts?: boolean | 'refreshAtMax';
  /** Extend the existing duration without refreshing or starting an absent buff. */
  extend?: ({ trigger: Trigger; damageType?: never } | { damageType: DamageCategory; trigger?: never }) & {
    seconds: number;
    max: number;
    /** Independent of the opener. Starts after a successful extension. */
    interval?: { group: string; seconds: number };
  };
  onExtendBuffs?: readonly Buff[];
  /** Each stack has a stable expiry key. At cap, refresh the oldest stack. */
  independentStacks?: boolean;
  hitTypes?: readonly NonNullable<Action['damageType']>[];
  /** Restrict the granted stats to this damage category, independently of the trigger. */
  appliesTo?: DamageCategory;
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
  /** Current resonance energy, independent of the character's cap. */
  zeroResonance?: boolean;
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
  /** Only this trigger checks and starts the interval. */
  intervalTrigger?: Trigger;
  /** Advance this trigger interval with explicit hit spacing as well as cooldownReady. */
  hitTiming?: boolean;
  /** A second counter with the same gains, cap, expiry and exit rule, spent separately. */
  pairedStackKey?: string;
  /** Spend up to max from a counter on the same item and replace this effect with the amount spent. */
  consumeStacksFrom?: string;
  /** Casts add to the same gauge without using the hit interval. */
  castStacks?: number;
  /** At cap this replaces seconds (if any). Further triggers do not refresh it. */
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
  /** Snapshot full stacks before a matching cast. Only its primary hits receive this bonus. */
  atMaxOnCast?: { input: Input; stat: Modifier['stat']; value: number };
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
  /** Live, non-stacking party modifier. Each named window keeps its own lifetime. */
  windowBuff?: Modifier & {
    windows: readonly [string, ...string[]];
    /** Reopen all windows on the next Outro after each has triggered on field. */
    refreshOnHandover?: boolean;
  };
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
  flat?: number;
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
  onHeal?: HealBuff;
  coordinatedBonus?: number;
  coordinatedCritBuff?: Buff;
}
export interface Equipment {
  echo?: EquipmentModel &
    EchoAttack & {
      level: number;
      physical?: true;
      castOnly?: true;
      onCastSupport?: Support;
      onHitSupport?: Support;
      concertoPerHit?: number;
      delayedHeal?: { state: string; seconds: number; ratio: number };
      airborneAttack?: { bonus: number; landing: readonly EchoHit[] };
      pickup?: string;
      counter?: { hits: readonly EchoHit[]; concerto?: number; cooldownReduction?: number };
      specialCounter?: { hits: readonly EchoHit[]; support?: Support };
      heldSequence?: { opening: EchoHit; repeat: EchoHit; max: number };
      attribute?: 'maxHp' | 'defense';
      element?: Element;
      airborne?: boolean;
      targetMultiplier?: { state: string; multiplier: number };
      /** Each matching cast adds one stack. At max restore one use and replace the next opening hit. */
      empowerment?: { key: string; trigger: Input; max: number; hit: EchoAttack };
      firstHitResonance?: number;
      coordinatedBonus?: number;
      additionalHits?: readonly EchoHit[];
      /** Opens after the cast's hits. Trigger on active party damage or the wearer's own application. */
      activeDamageHit?: {
        state: string;
        count: number;
        seconds: number;
        interval: number;
      } & (
        | { appliedStatus?: never; multiplier: number; targetMultiplier?: { state: string; multiplier: number } }
        | (EchoHit & { appliedStatus?: NegativeStatus; targetMultiplier?: never })
      );
      /** Automatic summon on Intro entry, independent of the active skill and its charges. */
      introHit?: EchoHit;
      /** Additional hits of the active cast classified as the wearer's Outro damage. */
      outroDamage?: readonly EchoHit[];
      /** Automatic summon on Outro, independent of the active skill. */
      outroHit?: EchoHit & { element: Element };
      recast?: { state: string; hit: EchoHit };
      alternate?: EchoAttack & {
        source: string;
        additionalHits?: readonly EchoHit[];
        hold?: { repeat: EchoHit; replace: true; min?: number; max?: number };
      };
      rhythm?: { basic: number; skill: number; key: string; seconds: number; max: number; value: number };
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
      buffsAfterHit?: { index: number; buffs: readonly Buff[] };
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
    onHeal?: HealBuff;
    onActionCast?: { characters: readonly number[]; actions: readonly string[]; buff: Buff };
    onSkillHeal?: Buff;
    onOutroTargetModifiers?: Support['targetModifiers'];
  };
  sonata?: SonataModel;
}
interface EquipmentHooks {
  closeAllyWindows: (key: string) => void;
  erosionStacks: () => number;
  applyBuffs: (buffs: readonly Buff[], events: BattleEvent[]) => void;
  applyTargetModifiers: (effects: NonNullable<Support['targetModifiers']>, events: BattleEvent[]) => void;
  isActive: () => boolean;
  energyRegen: () => number;
  resonance: () => number | undefined;
  hpRatio: () => number | undefined;
  hasHp: () => boolean;
  fixed: (amount: number, source: string, events: BattleEvent[]) => void;
  heal: (ratio: number, source: string, events: BattleEvent[]) => void;
}
interface CastContext {
  healDamageType?: DamageCategory;
  concerto?: number;
  tuneShift?: TuneShift;
  tuneShiftCast?: Input;
  /** Shared by all shift applications of the same cast. Independent ticks have no cast. */
  triggeredShiftKeys?: Set<string>;
  status?: NegativeStatus;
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
  if (item.effects) {
    const specs = item.effects.flatMap(effect => single(effect) ?? []);
    for (const effect of specs) {
      const key = effect.consumeStacksFrom;
      if (key && !specs.some(other => other !== effect && (other.key === key || other.pairedStackKey === key)))
        throw new RangeError('unknown_equipment_counter');
    }
    return specs;
  }
  const effect = single(item);
  return effect ? [effect] : [];
}

function effectItems({ weapon, sonata, echo }: Equipment) {
  // The Echo's own max and seconds describe its active skill.
  return [weapon, sonata, echo?.effects ? echo : undefined];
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
  const items = effectItems(loadout);
  for (const item of items) {
    if (!item) continue;
    if (isHitStack(item)) {
      hitStacks.push(item);
      continue;
    }
    effects.push(...normalize(item, item.source));
  }
  const stacks = new Map<string, number>();
  const windows = new Set<string>();
  const windowRules = items.flatMap(item => {
    const buff = item?.windowBuff;
    if (!buff) return [];
    const openers = buff.windows.map(key => {
      const opener = effects.find(effect => effect.source === item.source && effect.key === key && effect.window);
      if (!opener) throw new RangeError('unknown_equipment_window');
      return opener;
    });
    return [{ buff, openers, qualified: new Set<string>() }];
  });
  const unisonBonuses = new Map<string, Buff>();
  const observers = effects.filter(effect => effect.onPartyUnison);
  function partyUnison(origin: number, events: BattleEvent[]) {
    for (const { key, onPartyUnison: bonus } of observers) {
      if (!bonus || !windows.has(key)) continue;
      const source = `${bonus.source}·${origin}`;
      const grant: Buff = { ...bonus, source, scope: 'team', characters: [origin], uniqueTeam: true, untilState: key };
      events.push({ ...grant, type: 'buff', recipient: origin, refresh: unisonBonuses.has(source) });
      unisonBonuses.set(source, grant);
    }
  }
  function closeWindow(key: string) {
    if (!windows.delete(key)) return false;
    for (const [source, buff] of unisonBonuses) if (buff.untilState === key) unisonBonuses.delete(source);
    return true;
  }
  function windowBuffs(): ActiveBuff[] {
    const grants = windowRules.flatMap<ActiveBuff>(({ buff }) =>
      buff.windows.every(key => windows.has(key))
        ? [
            {
              source: buff.source,
              stat: buff.stat,
              value: buff.value,
              scope: 'team',
              uniqueTeam: true,
              untilWindows: buff.windows,
            },
          ]
        : [],
    );
    return [...grants, ...unisonBonuses.values()];
  }
  function openWindow(effect: NormalizedEffect, events: BattleEvent[]) {
    windows.add(effect.key);
    if (!stateful(effect)) events.push({ type: 'state', state: effect.key, active: true, seconds: effect.seconds });
  }
  const extensions = new Map<string, number>();
  const stackKeys = new Map<string, string[]>();
  const castSources = new Map<string, Set<string>>();
  const cooldownGroups = new Set<string>();
  const intervalTimers = new Map<string, number>();
  function startInterval(group: string, seconds: number, events: BattleEvent[], hitTiming = false) {
    cooldownGroups.add(group);
    if (hitTiming) intervalTimers.set(group, Math.round(seconds * 1000));
    events.push({ type: 'cooldown', group, active: true, seconds });
  }
  function ready(group: string) {
    intervalTimers.delete(group);
    return cooldownGroups.delete(group);
  }
  function advanceIntervals(elapsedMs: number, events: BattleEvent[]) {
    for (const [group, remaining] of intervalTimers) {
      if (elapsedMs < remaining) intervalTimers.set(group, remaining - elapsedMs);
      else {
        ready(group);
        events.push({ type: 'cooldown', group, active: false, source: 'hitTiming' });
      }
    }
  }
  const stateful = (effect: NormalizedEffect) =>
    !!effect.pairedStackKey ||
    !!effect.distinctCasts ||
    effect.stats.length > 0 ||
    effect.atMax.length > 0 ||
    !!effect.atMaxOnCast;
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
    if (effect.zeroResonance && hooks?.resonance?.() !== 0) return false;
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
  function windowsOpen({ requiresWindow }: NormalizedEffect) {
    if (requiresWindow === undefined) return true;
    return typeof requiresWindow === 'string'
      ? windows.has(requiresWindow)
      : requiresWindow.every(key => windows.has(key));
  }
  function closeEffect(key: string) {
    const stacked = stacks.delete(key);
    const open = closeWindow(key);
    extensions.delete(key);
    stackKeys.delete(key);
    castSources.delete(key);
    return stacked || open;
  }
  function consumeWindow(key: string, events: BattleEvent[]) {
    if (!windows.has(key)) return false;
    closeEffect(key);
    events.push({ type: 'state', state: key, active: false });
    return true;
  }
  function trigger(effect: NormalizedEffect, events: BattleEvent[], input?: Trigger, source?: string) {
    if (!windowsOpen(effect)) return false;
    const sources = castSources.get(effect.key);
    const atMax = stacks.get(effect.key) === effect.max;
    if (effect.distinctCasts && (!source || (atMax ? effect.distinctCasts !== 'refreshAtMax' : sources?.has(source))))
      return false;
    const castStacks = input === undefined ? undefined : effect.castStacks;
    const timed = effect.intervalTrigger === undefined || effect.intervalTrigger === input;
    const interval = timed && castStacks === undefined && !sources ? effect.interval : undefined;
    if (interval !== undefined && cooldownGroups.has(effect.key)) return false;
    if (effect.fullStackSeconds !== undefined && stacks.get(effect.key) === effect.max) return false;
    if (effect.healRatio !== undefined && !hasHp()) return false;
    if (!conditionMet(effect)) return false;
    const from = effect.consumeStacksFrom;
    const available = from ? (stacks.get(from) ?? 0) : 0;
    if (from && !available) return false;
    if (effect.consumeWindow && !consumeWindow(effect.consumeWindow, events)) return false;
    if (effect.closeWindow) {
      const { key, scope } = effect.closeWindow;
      consumeWindow(key, events);
      if (scope === 'team') hooks?.closeAllyWindows?.(key);
    }
    const add = from ? Math.min(available, effect.max) : (castStacks ?? effect.triggerStacks ?? 1);
    if (from) {
      // Spending does not renew the remaining counter's duration.
      setStacks({ ...effect, key: from, seconds: undefined }, available - add, events);
    }
    if (stateful(effect)) {
      if (effect.resetOnTrigger) {
        const had = stacks.has(effect.key);
        stacks.delete(effect.key);
        if (had) events.push(equipmentEvent(effect, 0));
      }
      if (add !== 0) {
        const before = from ? 0 : (stacks.get(effect.key) ?? 0);
        const count = Math.min(before + add, effect.max);
        stacks.set(effect.key, count);
        if (effect.distinctCasts && source && !atMax)
          castSources.set(effect.key, (sources ?? new Set<string>()).add(source));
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
        const paired = effect.pairedStackKey;
        if (paired) {
          const next = Math.min((stacks.get(paired) ?? 0) + add, effect.max);
          setStacks({ ...effect, key: paired }, next, events);
        }
      }
    }
    if (effect.window) {
      openWindow(effect, events);
      if (isActive())
        for (const rule of windowRules) {
          if (rule.buff.refreshOnHandover && rule.openers.includes(effect)) rule.qualified.add(effect.key);
        }
    }
    if (effect.resonance !== undefined) fixed(effect.resonance, effect.source, events);
    if (effect.onTriggerBuffs) {
      const buffs = effect.onTriggerBuffs.map(({ scaleByEnergyRegen, ...buff }) =>
        scaleByEnergyRegen
          ? { ...buff, value: Math.min(scaleByEnergyRegen.cap, buff.value * (hooks?.energyRegen?.() ?? 1)) }
          : buff,
      );
      hooks?.applyBuffs?.(buffs, events);
    }
    if (effect.healRatio !== undefined) heal(effect.healRatio, effect.source, events);
    if (interval !== undefined) startInterval(effect.key, interval, events, effect.hitTiming);
    return true;
  }
  function extend(effect: NormalizedEffect, events: BattleEvent[]) {
    const extension = effect.extend;
    const count = extensions.get(effect.key);
    const activeStacks = stacks.get(effect.key);
    if (!extension || activeStacks === undefined || count === undefined || count >= extension.max) return;
    const interval = extension.interval;
    if (interval && cooldownGroups.has(interval.group)) return;
    extensions.set(effect.key, count + 1);
    events.push({
      ...equipmentEvent(effect, activeStacks),
      seconds: (effect.seconds ?? 0) + (count + 1) * extension.seconds,
      extensionSeconds: extension.seconds,
    });
    if (interval) startInterval(interval.group, interval.seconds, events, true);
    if (effect.onExtendBuffs) hooks?.applyBuffs?.(effect.onExtendBuffs, events);
  }
  function cast(input: Trigger, events: BattleEvent[], context: CastContext = {}) {
    if (echo?.rhythm && (input === 'basicAttack' || input === 'resonanceSkill')) {
      const { key, seconds, max } = echo.rhythm;
      const count = Math.min(
        max,
        (stacks.get(key) ?? 0) + (input === 'basicAttack' ? echo.rhythm.basic : echo.rhythm.skill),
      );
      stacks.set(key, count);
      events.push({ type: 'equipment', source: echo.source, key, stacks: count, seconds });
    }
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
        if (
          input === 'concertoConsumed' &&
          effect.concertoBelow !== undefined &&
          !(context.concerto && context.concerto > 0 && context.concerto < effect.concertoBelow)
        )
          continue;
        if (input === 'heal' && effect.healDamageType && effect.healDamageType !== context.healDamageType) continue;
        if (input === 'applyTuneShift') {
          if (effect.appliedTuneShift && effect.appliedTuneShift !== context.tuneShift) continue;
          if (effect.tuneShiftCast && effect.tuneShiftCast !== context.tuneShiftCast) continue;
          if (context.triggeredShiftKeys?.has(effect.key)) continue;
        }
        if (context.status && effect.appliedStatus && context.status !== effect.appliedStatus) continue;
        const applied = context.status && effect.trigger?.includes('applyNegativeStatus');
        const matched =
          ((applied || effect.trigger?.includes(input)) && !(effect.excludeCounter && context.counter)) ||
          (effect.onCounter === true && context.counter === true);
        if (matched && trigger(effect, events, input, context.source)) context.triggeredShiftKeys?.add(effect.key);
        else if (effect.extend?.trigger === input) extend(effect, events);
      }
    });
  }
  function sprint(events: BattleEvent[]) {
    withHpSnapshot(() => {
      for (const effect of effects) if (effect.trigger?.includes('sprint')) trigger(effect, events, 'sprint');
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
        const matches = effect.hitTypes?.includes(type as NonNullable<Action['damageType']>) || effect.onDamage;
        const opens =
          matches &&
          (effect.minFrazzleStacks === undefined ||
            Math.max(frazzleStacks, effect.includeEmbers ? emberStacks : 0) >= effect.minFrazzleStacks) &&
          (!effect.targetState || (debuffs && targetConditionMet(effect.targetState, debuffs))) &&
          trigger(effect, events);
        if (opens) {
          if (effect.onHitTargetModifiers && type !== 'tool')
            hooks?.applyTargetModifiers?.(effect.onHitTargetModifiers, events);
        } else if (effect.extend?.damageType === type) extend(effect, events);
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
        closeWindow(effect.key);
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
  function handover(events: BattleEvent[], action: string) {
    for (const { openers, qualified } of windowRules) {
      if (!openers.every(opener => qualified.has(opener.key))) continue;
      qualified.clear();
      for (const opener of openers) openWindow(opener, events);
    }
    for (const effect of effects) {
      const transfer = effect.transferOnHandover;
      if (transfer && (!transfer.handoverAction || transfer.handoverAction === action)) {
        const { preserveWindow, ...grant } = transfer;
        if (preserveWindow ? windows.has(effect.key) : consumeWindow(effect.key, events))
          events.push({ type: 'equipmentTransfer', effect: grant });
      }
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
      if (effect.pairedStackKey && stacks.has(effect.pairedStackKey))
        setStacks({ ...effect, key: effect.pairedStackKey }, 0, events);
      if (!stacks.has(effect.key) && !windows.has(effect.key)) continue;
      if (closeWindow(effect.key)) {
        if (!stateful(effect)) events.push({ type: 'state', state: effect.key, active: false });
        else if (!stacks.has(effect.key)) events.push(equipmentEvent(effect, 0));
      }
      if (stacks.has(effect.key)) setStacks(effect, 0, events);
    }
  }
  function stackCount(effect: NormalizedEffect) {
    return effect.fullStacksWhile && windows.has(effect.fullStacksWhile) ? effect.max : stacks.get(effect.key);
  }
  function castModifiers(input: Input, type: DamageCategory): Modifier[] {
    const result: Modifier[] = [];
    for (const effect of effects) {
      const bonus = effect.atMaxOnCast;
      if (!bonus || bonus.input !== input || !modifierApplies(bonus.stat, type)) continue;
      if (effect.appliesTo && effect.appliesTo !== type) continue;
      if (effect.field && (effect.field === 'active') !== isActive()) continue;
      if (stackCount(effect) !== effect.max) continue;
      result.push({ source: effect.source, stat: bonus.stat, value: bonus.value });
    }
    return result;
  }
  function modifiers(type?: DamageCategory, coordinated = false, context: ModifierContext = {}): Modifier[] {
    const result: Modifier[] = [];
    const applies = ({ stat, appliesTo }: EffectStat) =>
      (!appliesTo || appliesTo === type) && modifierApplies(stat, type) && (stat !== 'counterBonus' || context.counter);
    for (const effect of effects) {
      if (effect.appliesTo && effect.appliesTo !== type) continue;
      if (effect.minErosionStacks !== undefined && (hooks?.erosionStacks?.() ?? 0) < effect.minErosionStacks) continue;
      if (effect.passive) {
        if (!windowsOpen(effect)) continue;
        if (!conditionMet(effect)) continue;
        for (const bonus of effect.stats)
          if (applies(bonus)) result.push({ source: effect.source, stat: bonus.stat, value: bonus.value });
        continue;
      }
      if (!stateful(effect)) continue;
      if (effect.field && (effect.field === 'active') !== isActive()) continue;
      const count = stackCount(effect);
      if (!count) continue;
      for (const bonus of effect.stats)
        if (applies(bonus))
          result.push({
            source: effect.source,
            stat: bonus.stat,
            value: bonus.perStack === false ? bonus.value : bonus.value * count,
          });
      if (count >= effect.max)
        for (const bonus of effect.atMax)
          if (applies(bonus)) result.push({ source: effect.source, stat: bonus.stat, value: bonus.value });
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
        if (stat !== 'energyRegen' && (!damageType || damageType === type)) result.push({ source, stat, value });
      if (type === 'echo' && echo.bonus && stacks.has(source))
        result.push({ source, stat: 'damageBonus', value: echo.bonus });
    }
    return result.filter(m => modifierApplies(m.stat, type));
  }
  function expire(name: string) {
    if (unisonBonuses.get(name)?.seconds !== undefined) return unisonBonuses.delete(name);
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
      if (
        effect.key === name ||
        (effect.pairedStackKey === name && stacks.has(name)) ||
        (effect.source === name && name !== echo?.source)
      ) {
        if (
          effect.seconds === undefined &&
          effect.fullStackSeconds !== undefined &&
          stacks.get(effect.key) !== effect.max
        )
          continue;
        if (closeEffect(effect.key)) removed = true;
        if (effect.pairedStackKey && closeEffect(effect.pairedStackKey)) removed = true;
      }
    }
    for (const hitStack of hitStacks)
      if ((hitStack.source === name || hitStack.key === name) && stacks.delete(hitStack.source)) removed = true;
    if (name === echo?.rhythm?.key && stacks.delete(name)) removed = true;
    if (name === echo?.source && stacks.delete(name)) removed = true;
    return removed;
  }
  let handlingHeal = false;
  function healed(events: BattleEvent[], healDamageType?: DamageCategory) {
    if (handlingHeal) return;
    handlingHeal = true;
    try {
      cast('heal', events, { healDamageType });
    } finally {
      handlingHeal = false;
    }
  }
  const knowsCooldownGroup = (group: string) =>
    effects.some(
      effect => (effect.interval !== undefined && effect.key === group) || effect.extend?.interval?.group === group,
    );
  return {
    cast,
    castModifiers,
    // Read the permanent bonus without evaluating effects conditioned on current energy regen.
    leadEnergyRegen:
      echo?.lead.reduce((sum, m) => sum + (m.stat === 'energyRegen' && !m.damageType ? m.value : 0), 0) ?? 0,
    applyStatus(status: NegativeStatus, events: BattleEvent[]) {
      const input = status === FRAZZLE ? 'applyFrazzle' : status === EROSION ? 'applyErosion' : 'applyNegativeStatus';
      cast(input, events, { status });
    },
    statusBuffs(application: NegativeStatus | TuneShift): Buff[] {
      return effects.flatMap(effect => {
        if (!effect.atMaxStatusBuff || stackCount(effect) !== effect.max || !windowsOpen(effect)) return [];
        if (application === '震谐·偏移' || application === '集谐·偏移' || application === '骇破·偏移') {
          if (effect.appliedTuneShift !== application) return [];
        } else if (effect.appliedStatus || effect.appliedTuneShift) {
          if (effect.appliedStatus !== application) return [];
        }
        return [{ ...effect.atMaxStatusBuff, scope: 'self' as const }];
      });
    },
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
    windowBuffs,
    partyUnison,
    observesUnison: observers.length > 0,
    closeWindow: consumeWindow,
    healed,
    onHeal: [loadout.weapon?.onHeal, loadout.sonata?.onHeal].filter(buff => buff !== undefined),
    castBuff(character: number, action: string) {
      const rule = loadout.weapon?.onActionCast;
      if (rule?.characters.includes(character) && rule.actions.includes(action)) return rule.buff;
    },
    modifiers,
    recharge,
    echoHit,
    rhythmBonus() {
      const rhythm = echo?.rhythm;
      const count = rhythm && stacks.get(rhythm.key);
      return rhythm && count ? [{ source: rhythm.key, stat: 'damageBonus' as const, value: rhythm.value * count }] : [];
    },
    finishEcho(events: BattleEvent[]) {
      if (echo?.rhythm && stacks.delete(echo.rhythm.key))
        events.push({ type: 'equipment', source: echo.source, key: echo.rhythm.key, stacks: 0 });
    },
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
    ready,
    advanceIntervals,
    expire,
    observe: () => ({
      ...(echo ? { charges } : {}),
      stacks: Object.fromEntries(stacks),
      ...(stackKeys.size
        ? { stackKeys: Object.fromEntries([...stackKeys].map(([key, keys]) => [key, [...keys]])) }
        : {}),
      ...(windows.size ? { windows: [...windows] } : {}),
      ...(windowRules.some(r => r.qualified.size) && { handoverWindows: windowRules.flatMap(r => [...r.qualified]) }),
      ...(castSources.size
        ? { castSources: Object.fromEntries([...castSources].map(([key, sources]) => [key, [...sources]])) }
        : {}),
      ...(cooldownGroups.size ? { cooldowns: [...cooldownGroups] } : {}),
    }),
  };
}

export function equipmentNeedsHp(loadout: Equipment) {
  if (loadout.echo?.onHitSupport?.hpChange) return true;
  const needsHp = (spec: EffectSpec) =>
    spec.hpAbove !== undefined ||
    spec.hpBelow !== undefined ||
    spec.healRatio !== undefined ||
    spec.healOnDamageTaken !== undefined;
  for (const item of effectItems(loadout)) {
    if (!item) continue;
    const specs = item.effects ?? [item];
    if (specs.some(needsHp)) return true;
  }
  return false;
}
