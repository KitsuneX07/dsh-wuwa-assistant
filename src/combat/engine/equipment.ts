import type { Action, BattleEvent, Input, Modifier } from './model.ts';

interface EquipmentModel {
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

export interface Equipment {
  echo?: EquipmentModel & {
    level: number;
    damageId: number;
    energy: number;
    multiplier: number;
    lead: readonly { stat: Modifier['stat']; value: number; damageType?: Action['damageType'] }[];
    charges: number;
    recharge: number;
    max: number;
    bonus: number;
    seconds: number;
  };
  weapon?: StackEffect & { rank: number };
  sonata?: StackEffect & { pieces: number };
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
    stacks.set(echo.source, 1);
    events.push({ type: 'equipment', source: echo.source, stacks: 1, seconds: echo.seconds });
  }
  const effects = [loadout.weapon, loadout.sonata].filter(effect => effect !== undefined);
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
      if (type === 'echo' && stacks.has(source)) result.push({ source, stat: 'damageBonus', value: echo.bonus });
    }
    return result;
  }
  return {
    cast,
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
