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
      element?: 'havoc';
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
  weapon?: (StackEffect | EquipmentModel) & { rank: number };
  sonata?: (StackEffect | (EquipmentModel & ({ onHeal: Buff } | { transfer: Transfer }))) & { pieces: number };
}

export function startEquipment(loadout: Equipment) {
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
  function cast(input: Input, events: BattleEvent[]) {
    for (const effect of effects) {
      if (!effect.trigger.includes(input)) continue;
      const count = Math.min((stacks.get(effect.source) ?? 0) + 1, effect.max);
      stacks.set(effect.source, count);
      events.push({ type: 'equipment', source: effect.source, stacks: count, seconds: effect.seconds });
    }
  }
  function modifiers(type?: Action['damageType'] | 'echo'): Modifier[] {
    const result: Modifier[] = effects.flatMap(({ source, stat, value }) => {
      const count = stacks.get(source);
      return count ? [{ source, stat, value: value * count }] : [];
    });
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
