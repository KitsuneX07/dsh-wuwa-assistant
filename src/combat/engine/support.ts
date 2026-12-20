import {
  modifierApplies,
  targetConditionMet,
  type Action,
  type BattleEvent,
  type CharacterModel,
  type DamageCategory,
  type Gain,
  type Modifier,
  type NegativeStatus,
  type RateScale,
  type State,
  type TargetModifier,
} from './model.ts';

interface BuffSpec extends Modifier {
  maxStacks?: number;
  stacks?: number;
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
export function buffAppliesToOwner(buff: Buff, state: State) {
  return (
    buff.scope !== 'allies' &&
    buff.scope !== 'activeAllies' &&
    (buff.scope !== 'active' || state.active) &&
    (!buff.targetState || targetConditionMet(buff.targetState, state.debuffs))
  );
}
export interface Healing {
  source: string;
  target: 'team' | 'active' | 'next' | 'lowest';
  attribute?: 'maxHp' | 'defense';
  node?: number;
  rates?: readonly (readonly [number, number])[];
  ratio?: number;
  /** Heal as a fraction of the target's max HP; takes precedence over attack scaling. */
  maxHpRatio?: number;
  bonus?: number;
  interval?: number;
  seconds?: number;
}
export interface Shield {
  attribute?: 'defense';
  source: string;
  node: number;
  rates: readonly (readonly [number, number])[];
  seconds: number;
  bonus?: number;
}
export type ErosionOperation =
  | { stacks: number }
  | { convert: true }
  | { fill: true }
  | { resolve: true; consume: 0 | 1 }
  | { clear: true };
export interface Support {
  /** A direct change to the owner's supplied HP, without hit or healing triggers. */
  hpChange?: { capRatio: number } | { restoreRatio: number };
  ember?: { stacks: number } | { clear: true };
  /** Change the gauge cap before applying costs and gains in this effect. */
  resourceMax?: { resource: string; max: number };
  frazzle?: { stacks: number; preventDecay?: { source: string; seconds: number } };
  /** Process these operations in declaration order on the same target. */
  erosion?: ErosionOperation | readonly ErosionOperation[];
  erosionLimit?: { source: string; stacks: number; seconds?: number };
  erosionAtCap?: { source: string; seconds: number };
  /** Status layers without a built-in damage model. */
  negativeStatus?: { name: Exclude<NegativeStatus, '光噪效应' | '风蚀效应'>; stacks: number };
  partyHitWindow?: {
    source: string;
    seconds: number;
    erosionLimit: { source: string; seconds: number; stacks: number };
  };
  targetModifiers?: readonly (TargetModifier & { seconds: number })[];
  removeTargetModifiers?: readonly string[];
  hits?: FollowUp[];
  shields?: readonly Shield[];
  states?: { name: string; seconds?: number }[];
  resonance?: number;
  resonanceSource?: string;
  gains?: readonly Gain[];
  costs?: readonly { resource: string; amount: number }[];
  removeStates?: readonly string[];
  cooldowns?: readonly { group: string; seconds: number }[];
  /** Complete the active cooldown once, including one started by removing a state. */
  cooldownResets?: readonly string[];
  /** Reduce an active character cooldown. Unknown durations still require cooldownReady. */
  cooldownReductions?: readonly { group: string; seconds: number }[];
  staminaGain?: number;
  damageReduction?: readonly { source: string; ratio: number }[];
  buffs?: readonly Buff[];
  heals?: Healing[];
  periodicHealing?: readonly PeriodicHealing[];
}
export interface PeriodicHealing {
  state: string;
  count: number;
  interval: number;
  heal: Healing;
  buff?: Buff;
  untilState?: string;
  /** Extra immediate heal of the active member, independent of the periodic tick count. */
  lowHp?: { source: string; threshold: number; missingHpRatio: number; cooldown: number };
}
interface FollowUpBase {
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
  stats?: HealingStats,
  low?: CharacterModel['lowHpHealing'],
  onHeal: readonly Buff[] = [],
  externalModifiers: () => Modifier[] = () => [],
  healRecipients?: (heal: Healing, amount?: number) => { character: number; restored?: number }[],
  teamUniqueBuffs?: () => Buff[],
) {
  const buffs = new Map<string, Buff>();
  const periodic = new Map<string, PeriodicHealing>();
  function modifiers(type?: DamageCategory, coordinated = false): Modifier[] {
    const local = [...buffs.values()].filter(b => (!teamUniqueBuffs || !b.uniqueTeam) && buffAppliesToOwner(b, state));
    return [...local, ...(teamUniqueBuffs?.() ?? [])]
      .filter(b => b.stat !== 'energyRegen' && modifierApplies(b.stat, type) && (!b.coordinatedOnly || coordinated))
      .map(({ source, stat, value }) => ({ source, stat, value }));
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
    const percent = [...modifiers(), ...externalModifiers()].reduce(
      (sum, modifier) => sum + (modifier.stat === 'defPercent' ? modifier.value : 0),
      0,
    );
    return stats?.defense === undefined ? undefined : stats.defense + (stats.baseDefense ?? 0) * percent;
  }
  function currentMaxHp() {
    const percent = [...modifiers(), ...externalModifiers()].reduce(
      (sum, modifier) => sum + (modifier.stat === 'hpPercent' ? modifier.value : 0),
      0,
    );
    return stats?.maxHp === undefined ? hp?.max : stats.maxHp + (stats.baseHp ?? 0) * percent;
  }
  function receiveHealing(amount: number) {
    if (!hp) return;
    const restored = Math.min(amount, hp.max - hp.current);
    hp.current += restored;
    return restored;
  }
  function emitHealing(
    heal: Omit<Healing, 'rates'>,
    amount: number | undefined,
    events: BattleEvent[],
    level?: number,
    lowBonus = 0,
  ) {
    // A schedule announcement is not a tick. Route each actual heal exactly once at emission.
    const immediate = !heal.interval && heal.target !== 'next';
    const recipients = immediate ? healRecipients?.(heal, amount) : undefined;
    const active = heal.target === 'active' ? recipients?.[0] : undefined;
    const restored =
      immediate && !recipients && state.active && amount !== undefined ? receiveHealing(amount) : active?.restored;
    events.push({
      type: 'healing',
      ...heal,
      level,
      amount,
      restored,
      lowBonus,
      ...(recipients && { recipients }),
      ...(active && { recipient: active.character }),
    });
    if (onHeal.length && !heal.interval) apply({ buffs: onHeal }, events);
  }
  function apply(effect: Support, events: BattleEvent[]) {
    for (const schedule of effect.periodicHealing ?? []) {
      if (!schedule.count) continue;
      periodic.set(schedule.state, { ...schedule });
      events.push({ type: 'state', state: schedule.state, active: true, seconds: schedule.count * schedule.interval });
    }
    for (const buff of effect.buffs ?? []) {
      const key = `${buff.source}/${buff.stat}`;
      const value = buff.maxStacks
        ? Math.min(buff.value * buff.maxStacks, (buffs.get(key)?.value ?? 0) + buff.value * (buff.stacks ?? 1))
        : buff.value;
      events.push({ ...buff, value, type: 'buff', refresh: buffs.has(key) });
      if (buff.scope !== 'recipient' || state.active) buffs.set(key, { ...buff, value });
    }
    for (const shield of effect.shields ?? []) {
      const level = stats?.skillLevels[shield.node];
      const rate = level && shield.rates[level - 1];
      const attack = shield.attribute === 'defense' ? currentDefense() : currentAttack();
      const bonus = 1 + (shield.bonus ?? 0);
      const ratio = rate ? (rate[1] / 100) * bonus : undefined;
      const amount = rate && attack !== undefined ? (rate[0] + (attack * rate[1]) / 100) * bonus : undefined;
      events.push({
        type: 'shield',
        source: shield.source,
        ...(shield.attribute && { attribute: shield.attribute }),
        seconds: shield.seconds,
        level: level || undefined,
        ratio,
        flat: rate ? rate[0] * bonus : undefined,
        amount,
      });
    }
    for (const heal of effect.heals ?? []) {
      const level = heal.node && stats?.skillLevels[heal.node];
      const rate = level && heal.rates?.[level - 1];
      const { rates, ...details } = heal;
      const attribute =
        heal.attribute === 'defense' ? currentDefense() : heal.attribute === 'maxHp' ? currentMaxHp() : currentAttack();
      const ratio = rate ? rate[1] / 100 : heal.ratio;
      const lowBonus =
        low &&
        state.sequence >= low.sequence &&
        hp &&
        state.active &&
        !heal.interval &&
        hp.current < hp.max * low.threshold
          ? low.bonus
          : 0;
      const healingBonus =
        (stats?.healingBonus ?? 0) +
        [...modifiers(), ...externalModifiers()].reduce((s, m) => (m.stat === 'healingBonus' ? s + m.value : s), 0);
      const maxHp = hp?.max ?? currentMaxHp();
      const amount =
        heal.maxHpRatio !== undefined
          ? maxHp === undefined
            ? undefined
            : maxHp * heal.maxHpRatio * (1 + healingBonus + lowBonus + (heal.bonus ?? 0))
          : attribute !== undefined && ratio !== undefined
            ? (attribute * ratio + (rate ? rate[0] : 0)) * (1 + healingBonus + lowBonus + (heal.bonus ?? 0))
            : undefined;
      emitHealing(details, amount, events, level, lowBonus);
    }
  }
  return {
    apply,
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
    lowHpHeals: () => [...periodic.values()].flatMap(schedule => schedule.lowHp ?? []),
    healMissing(source: string, amount: number, events: BattleEvent[]) {
      emitHealing({ source, target: 'active' }, amount, events);
    },
    receiveHealing,
    currentAttack,
    periodic: () => [...periodic.values()].map(({ state, count, interval }) => ({ state, remaining: count, interval })),
    tick: (name: string, events: BattleEvent[]) => {
      const schedule = periodic.get(name);
      if (!schedule) return;
      apply({ heals: [schedule.heal] }, events);
      if (schedule.buff) apply({ buffs: [schedule.buff] }, events);
      if (--schedule.count === 0) {
        periodic.delete(name);
        events.push({ type: 'state', state: name, active: false });
      }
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
    observe: () => [...buffs.values()].map(b => ({ ...b })),
  };
}
