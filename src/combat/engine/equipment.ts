import type { Buff } from './support.ts';
import type { Action, BattleEvent, Input, Modifier, Transfer } from './model.ts';

interface EquipmentModel {
  transfer?: Transfer;
  version: string;
  id: number;
  source: string;
  dataVersion: string;
}
interface StackEffect extends EquipmentModel {
  trigger: readonly Input[];
  stat: Modifier['stat'];
  value: number;
  max: number;
  seconds: number;
}

interface HitStackEffect extends EquipmentModel {
  hitType: NonNullable<Action['damageType']>;
  value: number;
  offFieldBonus: number;
  max: number;
  seconds: number;
}

interface EchoHit {
  damageId: number;
  energy: number;
  multiplier: number;
}
export interface Equipment {
  echo?: EquipmentModel &
    EchoHit & {
      level: number;
      attribute?: 'maxHp';
      element?: 'havoc' | 'electro';
      firstHitResonance?: number;
      additionalHits?: readonly EchoHit[];
      hold?: { repeat: EchoHit; finish: EchoHit; replace?: false } | { repeat: EchoHit; replace: true };
      buffs?: readonly Buff[];
      lead: readonly { stat: Modifier['stat']; value: number; damageType?: Action['damageType'] }[];
      charges: number;
      recharge: number;
      max: number;
      bonus?: number;
      seconds?: number;
    };
  weapon?: (StackEffect | HitStackEffect | EquipmentModel) & { rank: number };
  sonata?: (
    | StackEffect
    | (EquipmentModel &
        ({ onHeal: Buff } | { transfer: Transfer } | { coordinatedBonus: number; coordinatedCritBuff: Buff }))
  ) & { pieces: number };
}

export function startEquipment(loadout: Equipment, isActive: () => boolean = () => true) {
  const { echo } = loadout;
  let charges = echo?.charges ?? 0;
  function recharge(group: string) {
    if (!echo || group !== echo.source || charges >= echo.max) return false;
    charges++;
    return true;
  }
  function echoHit(events: BattleEvent[]) {
    if (!echo || !charges) throw new RangeError('echo_unavailable');
    charges--;
    if (!echo.seconds) return;
    stacks.set(echo.source, 1);
    events.push({ type: 'equipment', source: echo.source, stacks: 1, seconds: echo.seconds });
  }
  const effects: StackEffect[] = [];
  for (const item of [loadout.weapon, loadout.sonata]) if (item && 'stat' in item) effects.push(item);
  const onHeal = loadout.sonata && 'onHeal' in loadout.sonata ? loadout.sonata.onHeal : undefined;
  const stacks = new Map<string, number>();
  function stack({ source, max, seconds }: Pick<StackEffect, 'source' | 'max' | 'seconds'>, events: BattleEvent[]) {
    const count = Math.min((stacks.get(source) ?? 0) + 1, max);
    stacks.set(source, count);
    events.push({ type: 'equipment', source, stacks: count, seconds });
  }
  function cast(input: Input, events: BattleEvent[]) {
    for (const effect of effects) if (effect.trigger.includes(input)) stack(effect, events);
  }
  const hitStack = loadout.weapon && 'hitType' in loadout.weapon ? loadout.weapon : undefined;
  function hit(type: Action['damageType'], events: BattleEvent[]) {
    if (hitStack && type === hitStack.hitType) stack(hitStack, events);
  }
  function modifiers(type?: Action['damageType'] | 'echo', coordinated = false): Modifier[] {
    const result: Modifier[] = effects.flatMap(({ source, stat, value }) => {
      const count = stacks.get(source);
      return count ? [{ source, stat, value: value * count }] : [];
    });
    if (hitStack) {
      const count = stacks.get(hitStack.source);
      const value = (count ?? 0) * (hitStack.value + (isActive() ? 0 : hitStack.offFieldBonus));
      if (value) result.push({ source: hitStack.source, stat: 'attackPercent', value });
    }
    const sonata = loadout.sonata;
    if (coordinated && sonata && 'coordinatedBonus' in sonata)
      result.push({ source: sonata.source, stat: 'damageBonus', value: sonata.coordinatedBonus });
    if (echo) {
      const { source } = echo;
      for (const { stat, value, damageType } of echo.lead)
        if (!damageType || damageType === type) result.push({ source, stat, value });
      if (type === 'echo' && echo.bonus && stacks.has(source))
        result.push({ source, stat: 'damageBonus', value: echo.bonus });
    }
    return result.filter(m => m.stat !== 'heavyBonus' || type === 'heavy');
  }
  return {
    cast,
    hit,
    coordinatedCritBuff:
      loadout.sonata && 'coordinatedCritBuff' in loadout.sonata ? loadout.sonata.coordinatedCritBuff : undefined,
    onHeal,
    modifiers,
    recharge,
    echoHit,
    get charges() {
      return charges;
    },
    expire: (name: string) => stacks.delete(name),
    observe: () => ({ ...(echo ? { charges } : {}), stacks: Object.fromEntries(stacks) }),
  };
}
