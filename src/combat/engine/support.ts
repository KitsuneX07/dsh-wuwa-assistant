import {
  modifierApplies,
  type Action,
  type BattleEvent,
  type CharacterModel,
  type DamageCategory,
  type Gain,
  type Modifier,
  type State,
} from './model.ts';

export interface Buff extends Modifier {
  maxStacks?: number;
  stacks?: number;
  seconds: number;
  scope: 'team' | 'self' | 'active';
  coordinatedOnly?: boolean;
  untilState?: string;
}
export interface Healing {
  source: string;
  target: 'team' | 'active' | 'next';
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
  source: string;
  node: number;
  rates: readonly (readonly [number, number])[];
  seconds: number;
  bonus?: number;
}
export interface Support {
  shields?: readonly Shield[];
  states?: { name: string; seconds: number }[];
  resonance?: number;
  buffs?: readonly Buff[];
  heals?: Healing[];
}
interface FollowUpBase {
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
    | { damageId: number; hitEnergy?: boolean; attackMultiplier?: never; baseEnergy?: never }
    | { damageId?: never; hitEnergy?: never; attackMultiplier: number; baseEnergy?: number }
  );
export interface CoordinatedAttack {
  group: string;
  cooldown: number;
  hits: FollowUp[];
}
export interface HealingStats {
  attack: number;
  baseAttack: number;
  healingBonus: number;
  skillLevels: Partial<Record<number, number>>;
}

export function startSupport(
  state: State,
  hp: { current: number; max: number } | undefined,
  stats?: HealingStats,
  low?: CharacterModel['lowHpHealing'],
  onHeal?: Buff,
  externalModifiers: () => Modifier[] = () => [],
) {
  const buffs = new Map<string, Buff>();
  function modifiers(type?: DamageCategory, coordinated = false): Modifier[] {
    return [...buffs.values()]
      .filter(
        b =>
          b.stat !== 'energyRegen' &&
          modifierApplies(b.stat, type) &&
          (b.scope !== 'active' || state.active) &&
          (!b.coordinatedOnly || coordinated),
      )
      .map(({ source, stat, value }) => ({ source, stat, value }));
  }
  function currentAttack() {
    const extra = [...modifiers(), ...externalModifiers()].reduce(
      (s, m) => (m.stat === 'attackPercent' ? s + m.value : s),
      0,
    );
    return stats && stats.attack + extra * stats.baseAttack;
  }
  function receiveHealing(amount: number) {
    if (!hp) return;
    const restored = Math.min(amount, hp.max - hp.current);
    hp.current += restored;
    return restored;
  }
  function apply(effect: Support, events: BattleEvent[]) {
    for (const buff of effect.buffs ?? []) {
      const key = `${buff.source}/${buff.stat}`;
      const value = buff.maxStacks
        ? Math.min(buff.value * buff.maxStacks, (buffs.get(key)?.value ?? 0) + buff.value * (buff.stacks ?? 1))
        : buff.value;
      events.push({ ...buff, value, type: 'buff', refresh: buffs.has(key) });
      buffs.set(key, { ...buff, value });
    }
    for (const shield of effect.shields ?? []) {
      const level = stats?.skillLevels[shield.node];
      const rate = level && shield.rates[level - 1];
      const attack = currentAttack();
      const bonus = 1 + (shield.bonus ?? 0);
      const ratio = rate ? (rate[1] / 100) * bonus : undefined;
      const amount = rate && attack !== undefined ? (rate[0] + (attack * rate[1]) / 100) * bonus : undefined;
      events.push({
        type: 'shield',
        source: shield.source,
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
      const attack = currentAttack();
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
      const amount =
        heal.maxHpRatio !== undefined
          ? hp && hp.max * heal.maxHpRatio * (1 + healingBonus + lowBonus + (heal.bonus ?? 0))
          : stats && attack !== undefined && ratio !== undefined
            ? (attack * ratio + (rate ? rate[0] : 0)) * (1 + healingBonus + lowBonus + (heal.bonus ?? 0))
            : undefined;
      let restored: number | undefined;
      if (amount !== undefined && hp && state.active && !heal.interval && heal.target !== 'next') {
        restored = receiveHealing(amount);
      }
      events.push({ type: 'healing', ...details, level, amount, restored, lowBonus });
      if (onHeal && !heal.interval) apply({ buffs: [onHeal] }, events);
    }
  }
  return {
    apply,
    receiveHealing,
    currentAttack,
    modifiers,
    expire: (id: string) => {
      let removed = false;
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
