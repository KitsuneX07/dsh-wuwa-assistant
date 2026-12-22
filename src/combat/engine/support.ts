import {
  modifierApplies,
  targetConditionMet,
  type Action,
  type BattleEvent,
  type BattleOptions,
  type CharacterModel,
  type DamageCategory,
  type Element,
  type Gain,
  type HackHit,
  type Modifier,
  type NegativeStatus,
  type RateScale,
  type RuptureResponse,
  type State,
  type TargetModifier,
  type Transfer,
  type TuneShift,
} from './model.ts';
import { resolveUnisonBonus } from './unison.ts';

interface BuffSpec extends Modifier {
  /** Suspend this effect when the named party field is absent, keeping its own lifetime. */
  whilePartyState?: string;
  /** Read the current beneficiary's stacks, including after an active-member change. */
  recipientUnison?: Transfer['recipientUnison'];
  maxStacks?: number;
  stacks?: number;
  /** Add once at the cap, even if subsequent applications refresh the duration. */
  maxStackBonus?: number;
  untilSwap?: boolean;
  scope: 'team' | 'self' | 'active' | 'recipient' | 'allies' | 'activeAllies';
  targetState?: string;
  /** An active-member buff keeps its remaining incoming hits across swaps. */
  hitsRemaining?: number;
  coordinatedOnly?: boolean;
  /** Restrict a team buff to the listed characters. */
  characters?: readonly number[];
  /** Same source and stat across the party use the strongest active value. */
  uniqueTeam?: boolean;
}
/** An untimed buff ends with its owner's state. Transferred buffs need their own duration. */
export type Buff = BuffSpec &
  (
    | { seconds: number; untilState?: string }
    | { seconds?: never; untilState: string; scope: Exclude<BuffSpec['scope'], 'recipient'> }
  );
/** Window combinations are derived from live equipment and cannot be granted as independent timers. */
export type ActiveBuff =
  | Buff
  | (BuffSpec & {
      seconds?: never;
      untilState?: never;
      scope: 'team';
      uniqueTeam: true;
      untilWindows: readonly string[];
    });
/** Snapshot the healer's efficiency when the heal is emitted, including off-field ticks. */
export type HealBuff = Buff & { scaleByTuneProgressEfficiency?: { cap: number } };

export function buffAppliesToOwner(buff: ActiveBuff, state: State) {
  return (
    buff.scope !== 'allies' &&
    buff.scope !== 'activeAllies' &&
    (buff.scope !== 'active' || state.active) &&
    (!buff.targetState || targetConditionMet(buff.targetState, state.debuffs))
  );
}
export interface Healing {
  source: string;
  /** Damage category of the healing action, retained by delayed and periodic heals. */
  damageType?: DamageCategory;
  target: 'team' | 'active' | 'next' | 'lowest' | number;
  attribute?: 'maxHp' | 'defense';
  node?: number;
  rates?: readonly (readonly [number, number])[];
  flat?: number;
  ratio?: number;
  /** Heal as a fraction of the target's max HP; takes precedence over attack scaling. */
  maxHpRatio?: number;
  bonus?: number;
  interval?: number;
  seconds?: number;
}
export type HealingTargets = (target: Healing['target']) => {
  character: number;
  hp: BattleOptions['hp'];
  receive: (amount: number) => number | undefined;
}[];
export type Shield = { source: string; seconds?: number; target?: 'team' } & (
  | { node?: never; ratio?: number; attribute?: 'maxHp'; flat?: number }
  | {
      attribute?: 'defense';
      node: number;
      rates: readonly (readonly [number, number])[];
      bonus?: number;
    }
);
export type ShieldDetails = Omit<Extract<BattleEvent, { type: 'shield' }>, 'type' | 'origin' | 'recipient'>;
export type ErosionOperation =
  | { stacks: number }
  | { convert: true }
  | { fill: true }
  | { resolve: true; consume: 0 | 1 }
  | { clear: true };
/** A shared target condition that survives hits and refreshes on reapplication. */
export interface PersistentTargetMark {
  source: string;
  seconds: number;
  statusAmplification?: number;
  /** Incoming damage increase shared by direct, tuning and abnormal damage. */
  vulnerability?: number;
  /** Read the applier's live stats and target conditions for each party member's direct hit. */
  modifiers?(owner: State): readonly { stat: 'damageBonus' | 'critDamage'; value: number }[];
  oncePerTarget?: {
    source: string;
    node: number;
    damageType: NonNullable<Action['damageType']>;
    amount: number;
    hpFloor: number;
  };
}
export interface EntryHealing {
  heal: Omit<Healing, 'target'>;
  periodic?: { state: string; count: number; interval: number; heal: Omit<Healing, 'target'> };
}
export interface OutroRelay {
  source: string;
  untilState: string;
  grant: { name: string; seconds: number };
}
export interface Support {
  /** Grant the owner's normal response stack without triggering a response. */
  unisonBuff?: boolean;
  clearUnisonBuffs?: boolean;
  /** Trigger a separate Electro Flare hit without spending stacks or resetting the tick. */
  electroFlareDamage?: number;
  /** One charge per member, spent immediately for the current member and on subsequent entries for others. */
  entryHealing?: EntryHealing;
  /** The current member's next Outro while the source state lasts grants a state until exit or expiry. */
  outroRelay?: OutroRelay;
  tuneShift?: TuneShift;
  /** Only refresh existing Strain interference when applying a Strain shift. */
  refreshStrain?: boolean;
  /** Extra Rupture hits do not require Interference and are not responses to Tune Break. */
  ruptureHits?: readonly RuptureResponse[];
  hackHits?: readonly HackHit[];
  /** A forced detonation uses the current stack limit, even if fewer stacks are present. */
  fusionBurst?: { consume: boolean; rateMultiplier?: number };
  targetMark?: PersistentTargetMark | readonly PersistentTargetMark[];
  /** Shared by all observers of this enemy. An untimed counter lasts until defeat. */
  targetCounters?: readonly {
    name: string;
    amount: number;
    max: number;
    oncePerTarget?: string;
    seconds?: number;
    /** Expire a single stack per explicit expiry, instead of refreshing the entire group. */
    independent?: boolean;
  }[];
  /** A direct change to the owner's supplied HP, without hit or healing triggers. */
  hpChange?:
    | { capRatio: number }
    | { restoreRatio: number }
    /** Check the fraction of max HP before spending a fraction of current HP. */
    | { currentHpLossRatio: number; skipBelowRatio?: number };
  ember?: { stacks: number } | { clear: true };
  /** Change the gauge cap before applying costs and gains in this effect. */
  resourceMax?: { resource: string; max: number };
  frazzle?: { stacks: number; preventDecay?: { source: string; seconds: number } };
  /** Process these operations in declaration order on the same target. */
  erosion?: ErosionOperation | readonly ErosionOperation[];
  erosionLimit?: { source: string; stacks: number; seconds?: number };
  havocBaneLimit?: { source: string; stacks: number; seconds: number };
  /** Consuming stacks is not an application. Filling to the current limit is one application. */
  havocBane?: 'fill' | { consume: number };
  erosionAtCap?: { source: string; seconds: number };
  /** Once after this hit's applications, consume ten Glacio Bite stacks if available, or clear Frostbind. */
  frostbind?: 'consume' | 'remove';
  /** Apply stacks directly, including any overflow into Electro Rage. */
  negativeStatus?: { name: Exclude<NegativeStatus, '光噪效应' | '风蚀效应'>; stacks: number };
  partyHitWindow?: {
    source: string;
    seconds: number;
    /** Granted to the actual status applier or damage dealer, including off field. */
    onStatus?: Pick<Support, 'states' | 'buffs'>;
  } & (
    | { erosionLimit: { source: string; seconds: number; stacks: number } }
    | { statusLimit: { source: string; seconds: number; stacks: number } }
  );
  targetModifiers?: readonly (TargetModifier & { seconds: number })[];
  removeTargetModifiers?: readonly string[];
  hits?: FollowUp[];
  shields?: readonly Shield[];
  /** Restart a periodic attack even if the same state is still present. */
  states?: { name: string; seconds?: number; resetTicks?: boolean }[];
  resonance?: number;
  resonanceSource?: string;
  gains?: readonly Gain[];
  costs?: readonly { resource: string; amount: number }[];
  removeStates?: readonly string[];
  cooldowns?: readonly { group: string; seconds: number; hitTiming?: boolean }[];
  /** Complete the active cooldown once, including one started by removing a state. */
  cooldownResets?: readonly string[];
  /** Reduce an active character cooldown. Unknown durations still require cooldownReady. */
  cooldownReductions?: readonly { group: string; seconds: number }[];
  staminaGain?: number;
  fillStamina?: boolean;
  damageReduction?: readonly { source: string; ratio: number; seconds?: number }[];
  buffs?: readonly Buff[];
  heals?: Healing[];
  periodicHealing?: readonly PeriodicHealing[];
  /** Named, fixed resonance ticks for the owner, independent of healing and equipment ticks. */
  periodicResonance?: readonly PeriodicResonance[];
}
interface Schedule {
  state: string;
  count: number;
  interval: number;
  untilState?: string;
}
export interface PeriodicResonance extends Schedule {
  source: string;
  resonance: number;
}
export interface PeriodicHealing extends Schedule {
  heal: Healing;
  activeStaminaGain?: number;
  buff?: Buff;
  /** Extra immediate heal of the active member, independent of the periodic tick count. */
  lowHp?: { source: string; threshold: number; missingHpRatio: number; cooldown: number };
}
interface FollowUpBase {
  element?: Element;
  /** Guaranteed by the move, independent of a coordinated-hit assumption. */
  critical?: boolean;
  preserveMarks?: readonly string[];
  countsAsFrazzle?: boolean;
  countsAsErosion?: boolean;
  attribute?: 'maxHp' | 'defense';
  rateBonus?: number;
  source: string;
  node: number;
  damageType: NonNullable<Action['damageType']>;
  heal?: Healing;
  consumeState?: string;
  buff?: Buff;
  cooldown?: number;
  coordinated?: boolean;
  modifiers?: readonly Modifier[];
  gain?: Gain;
  extraGain?: Gain;
  cost?: { resource: string; amount: number };
  resonance?: number;
}
export type FollowUp = FollowUpBase &
  (
    | {
        fixedDamage: number;
        damageId?: never;
        hitEnergy?: never;
        attackMultiplier?: never;
        baseEnergy?: never;
        echoLevel?: never;
        critical?: never;
      }
    | {
        damageId: number;
        /** Scales the skill-level rate after any additive rate bonus. */
        rateScale?: RateScale;
        hitEnergy?: boolean;
        attackMultiplier?: never;
        baseEnergy?: never;
        echoLevel?: never;
      }
    | { damageId?: never; hitEnergy?: never; attackMultiplier: number; baseEnergy?: number; echoLevel?: never }
    | { damageId: number; hitEnergy?: never; attackMultiplier: number; baseEnergy?: never; echoLevel: number }
  );
export interface CoordinatedAttack {
  group: string;
  cooldown: number;
  hits: FollowUp[];
}
export interface HealingStats {
  attack: number;
  baseAttack: number;
  defense?: number;
  baseDefense?: number;
  maxHp?: number;
  baseHp?: number;
  healingBonus: number;
  skillLevels: Partial<Record<number, number>>;
}

export function startSupport(
  state: State,
  hp: { current: number; max: number } | undefined,
  stats: HealingStats | undefined,
  grantShield: (shield: ShieldDetails, events: BattleEvent[], target?: Shield['target']) => void,
  low: CharacterModel['lowHpHealing'],
  gear: {
    onHeal: readonly HealBuff[];
    healed(events: BattleEvent[], damageType?: DamageCategory): void;
    windowBuffs(): ActiveBuff[];
  },
  externalModifiers: () => Modifier[],
  // Character damage modifiers may themselves read maxHp. Only query them for defense.
  defenseModifiers: () => Modifier[],
  healingTargets?: HealingTargets,
  teamUniqueBuffs?: () => ActiveBuff[],
  partyHasState?: (name: string) => boolean,
) {
  const buffs = new Map<string, Buff>();
  const periodic = new Map<string, PeriodicHealing | PeriodicResonance>();
  const allBuffs = () => [...buffs.values(), ...gear.windowBuffs()];
  function enabled(buff: ActiveBuff) {
    return !buff.whilePartyState || state.states.has(buff.whilePartyState) || partyHasState?.(buff.whilePartyState);
  }
  function modifiers(type?: DamageCategory, coordinated = false): Modifier[] {
    const local = allBuffs()
      .filter(b => enabled(b) && (!teamUniqueBuffs || !b.uniqueTeam) && buffAppliesToOwner(b, state))
      .map(b => resolveUnisonBonus(b, state.unisonStacks))
      .filter(b => b !== undefined);
    return [...local, ...(teamUniqueBuffs?.() ?? [])]
      .filter(b => b.stat !== 'energyRegen' && modifierApplies(b.stat, type) && (!b.coordinatedOnly || coordinated))
      .map(({ source, stat, value, tuneBoostByEfficiency }) => ({
        source,
        stat,
        value,
        ...(tuneBoostByEfficiency && { tuneBoostByEfficiency }),
      }));
  }
  function currentAttack() {
    if (!stats) return;
    let attack = stats.attack;
    for (const modifier of [...modifiers(), ...externalModifiers()]) {
      if (modifier.stat === 'attackPercent') attack += stats.baseAttack * modifier.value;
      if (modifier.stat === 'attackFlat') attack += modifier.value;
    }
    return attack;
  }
  function currentDefense() {
    const percent = [...modifiers(), ...externalModifiers(), ...defenseModifiers()].reduce(
      (sum, modifier) => sum + (modifier.stat === 'defPercent' ? modifier.value : 0),
      0,
    );
    return stats?.defense === undefined ? undefined : stats.defense + (stats.baseDefense ?? 0) * percent;
  }
  function currentMaxHp() {
    if (stats?.maxHp === undefined) return hp?.max;
    if (!stats.baseHp) return stats.maxHp;
    const percent = [...modifiers(), ...externalModifiers()].reduce(
      (sum, modifier) => sum + (modifier.stat === 'hpPercent' ? modifier.value : 0),
      0,
    );
    return stats.maxHp + stats.baseHp * percent;
  }
  function receiveHealing(amount: number) {
    if (!hp) return;
    const restored = Math.min(amount, hp.max - hp.current);
    hp.current += restored;
    return restored;
  }
  function emitHealing(
    heal: Omit<Healing, 'rates'>,
    calculate: (recipientHp: BattleOptions['hp']) => { amount?: number; lowBonus: number },
    events: BattleEvent[],
    level?: number,
  ) {
    // A schedule announcement is not a tick. Route each actual heal exactly once at emission.
    const immediate = !heal.interval && heal.target !== 'next';
    const targets = immediate ? healingTargets?.(heal.target) : undefined;
    const single = typeof heal.target === 'number' || heal.target === 'active' || heal.target === 'lowest';
    // Group events carry the common base amount. Per-recipient overrides use HP before this heal.
    const self = state.active || typeof heal.target === 'number';
    const { amount, lowBonus } = calculate(
      targets ? (single ? targets[0]?.hp : undefined) : immediate && self ? hp : undefined,
    );
    const recipients = targets?.map(({ character, hp, receive }) => {
      const result = calculate(hp);
      const restored = result.amount === undefined ? undefined : receive(result.amount);
      return { character, restored, ...(result.lowBonus || result.amount !== amount ? result : {}) };
    });
    const active = single ? recipients?.[0] : undefined;
    const restored =
      immediate && !recipients && self && amount !== undefined ? receiveHealing(amount) : active?.restored;
    events.push({
      type: 'healing',
      ...heal,
      level,
      amount,
      restored,
      lowBonus,
      ...(recipients && { recipients }),
      ...(typeof heal.target === 'number' && { recipient: heal.target }),
      ...(active && { recipient: active.character }),
    });
    if (immediate) gear.healed(events, heal.damageType);
    if (gear.onHeal.length && immediate) {
      const triggered = gear.onHeal.map(({ scaleByTuneProgressEfficiency: scale, ...buff }) =>
        scale ? { ...buff, value: Math.min(scale.cap, buff.value * state.tuneProgressEfficiency) } : buff,
      );
      apply({ buffs: triggered }, events);
    }
  }
  function apply(effect: Support, events: BattleEvent[]) {
    for (const schedule of [...(effect.periodicHealing ?? []), ...(effect.periodicResonance ?? [])]) {
      if (!schedule.count) continue;
      periodic.set(schedule.state, { ...schedule });
      events.push({ type: 'state', state: schedule.state, active: true, seconds: schedule.count * schedule.interval });
    }
    for (const buff of effect.buffs ?? []) {
      const key = `${buff.source}/${buff.stat}`;
      let applied = { ...buff };
      if (buff.maxStacks) {
        const stacks = Math.min(buff.maxStacks, (buffs.get(key)?.stacks ?? 0) + (buff.stacks ?? 1));
        const bonus = stacks === buff.maxStacks ? (buff.maxStackBonus ?? 0) : 0;
        applied = { ...buff, stacks, value: buff.value * stacks + bonus };
      }
      events.push({ ...applied, type: 'buff', refresh: buffs.has(key) });
      if (buff.scope !== 'recipient' || state.active) buffs.set(key, applied);
    }
    for (const shield of effect.shields ?? []) {
      if (shield.node === undefined) {
        const { target, ...details } = shield;
        const base =
          shield.ratio === undefined ? undefined : shield.attribute === 'maxHp' ? currentMaxHp() : currentAttack();
        if (base !== undefined && shield.ratio !== undefined)
          grantShield({ ...details, amount: base * shield.ratio + (shield.flat ?? 0) }, events, target);
        else grantShield(details, events, target);
        continue;
      }
      const level = stats?.skillLevels[shield.node];
      const rate = level && shield.rates[level - 1];
      const attack = shield.attribute === 'defense' ? currentDefense() : currentAttack();
      const bonus = 1 + (shield.bonus ?? 0);
      const ratio = rate ? (rate[1] / 100) * bonus : undefined;
      const amount = rate && attack !== undefined ? (rate[0] + (attack * rate[1]) / 100) * bonus : undefined;
      grantShield(
        {
          source: shield.source,
          ...(shield.attribute && { attribute: shield.attribute }),
          seconds: shield.seconds,
          level: level || undefined,
          ratio,
          flat: rate ? rate[0] * bonus : undefined,
          amount,
        },
        events,
        shield.target,
      );
    }
    for (const heal of effect.heals ?? []) {
      const level = heal.node && stats?.skillLevels[heal.node];
      const rate = level && heal.rates?.[level - 1];
      const { rates, ...details } = heal;
      const attribute =
        heal.attribute === 'defense' ? currentDefense() : heal.attribute === 'maxHp' ? currentMaxHp() : currentAttack();
      const ratio = rate ? rate[1] / 100 : heal.ratio;
      const eligible = low && ('sequence' in low ? state.sequence >= low.sequence : state.passives.has(low.passive));
      const healingBonus =
        (stats?.healingBonus ?? 0) +
        [...modifiers(), ...externalModifiers()].reduce((s, m) => (m.stat === 'healingBonus' ? s + m.value : s), 0);
      const base =
        attribute !== undefined && ratio !== undefined
          ? attribute * ratio + (rate ? rate[0] : (heal.flat ?? 0))
          : undefined;
      const maxHp = hp?.max ?? currentMaxHp();
      emitHealing(
        details,
        recipientHp => {
          const lowBonus =
            eligible && recipientHp && recipientHp.current < recipientHp.max * low.threshold ? low.bonus : 0;
          const max = recipientHp?.max ?? maxHp;
          const value = heal.maxHpRatio === undefined ? base : max === undefined ? undefined : max * heal.maxHpRatio;
          return {
            amount: value === undefined ? undefined : value * (1 + healingBonus + lowBonus + (heal.bonus ?? 0)),
            lowBonus,
          };
        },
        events,
        level,
      );
    }
  }
  return {
    apply,
    exit(events: BattleEvent[]) {
      const ended = new Set<string>();
      for (const [key, buff] of buffs) {
        if (!buff.untilSwap) continue;
        buffs.delete(key);
        ended.add(buff.source);
      }
      for (const state of ended) events.push({ type: 'state', state, active: false });
    },
    damageTaken(events: BattleEvent[]) {
      for (const [key, buff] of buffs) {
        if (buff.scope !== 'active' || buff.hitsRemaining === undefined) continue;
        const remaining = --buff.hitsRemaining;
        events.push({ type: 'buffHit', source: buff.source, stat: buff.stat, remaining });
        if (remaining === 0) {
          buffs.delete(key);
          events.push({ type: 'state', state: buff.source, active: false });
        }
      }
    },
    lowHpHeals: () => [...periodic.values()].flatMap(schedule => ('heal' in schedule ? (schedule.lowHp ?? []) : [])),
    healMissing(source: string, amount: number, events: BattleEvent[]) {
      emitHealing({ source, target: 'active' }, () => ({ amount, lowBonus: 0 }), events);
    },
    receiveHealing,
    currentMaxHp,
    periodic: (kind: 'heal' | 'resonance') =>
      [...periodic.values()]
        .filter(effect => kind in effect)
        .map(({ state, count, interval }) => ({ state, remaining: count, interval })),
    tick: (
      name: string,
      events: BattleEvent[],
      fixed: (amount: number, events: BattleEvent[], source: string) => void,
    ) => {
      const schedule = periodic.get(name);
      if (!schedule) return;
      if ('resonance' in schedule) fixed(schedule.resonance, events, `fixed:${schedule.source}`);
      else {
        apply({ heals: [schedule.heal] }, events);
        if (schedule.buff) apply({ buffs: [schedule.buff] }, events);
      }
      if (--schedule.count === 0) {
        periodic.delete(name);
        events.push({ type: 'state', state: name, active: false });
      }
      return 'heal' in schedule ? schedule.activeStaminaGain : undefined;
    },
    modifiers,
    expire: (id: string) => {
      let removed = periodic.delete(id);
      for (const [key, schedule] of periodic)
        if (schedule.untilState === id) {
          periodic.delete(key);
          removed = true;
        }
      for (const [key, buff] of buffs)
        if (buff.source === id || buff.untilState === id) {
          buffs.delete(key);
          removed = true;
        }
      return removed;
    },
    activeBuffs: () =>
      allBuffs()
        .filter(enabled)
        .map(b => ({ ...b })),
    observe: () => allBuffs().map(b => ({ ...b })),
  };
}
