import type { BattleEvent, BattleOptions } from './model.ts';
import type { EntryHealing, Healing } from './support.ts';

/** Each healer owns its charges. A named tick advances all injured recipients of that healer once. */
export function createEntryHealing(
  members: readonly number[],
  hp: (id: number) => BattleOptions['hp'],
  emit: (heal: Healing, events: BattleEvent[]) => void,
) {
  const waiting = new Map<string, { effect: EntryHealing; recipients: Set<number> }>();
  const periodic = new Map<string, Map<number, NonNullable<EntryHealing['periodic']>>>();
  function enter(recipient: number, events: BattleEvent[]) {
    for (const [source, { effect, recipients }] of waiting) {
      if (!recipients.delete(recipient)) continue;
      if (!recipients.size) waiting.delete(source);
      events.push({ type: 'entryHealing', source, recipient, remaining: 0 });
      emit({ ...effect.heal, target: recipient }, events);
      if (!effect.periodic) continue;
      const { state, count } = effect.periodic;
      const group = periodic.get(state) ?? new Map();
      periodic.set(state, group);
      group.set(recipient, { ...effect.periodic });
      events.push({ type: 'entryHealing', source: state, recipient, remaining: count });
    }
  }
  function grant(effect: EntryHealing, active: number | undefined, events: BattleEvent[]) {
    const source = effect.heal.source;
    waiting.set(source, { effect, recipients: new Set(members) });
    for (const recipient of members) events.push({ type: 'entryHealing', source, recipient, remaining: 1 });
    if (active !== undefined) enter(active, events);
  }
  function tick(state: string, events: BattleEvent[]) {
    const group = periodic.get(state);
    if (!group) return false;
    for (const [recipient, schedule] of group) {
      const life = hp(recipient);
      if (!life || life.current >= life.max) continue;
      const remaining = --schedule.count;
      if (!remaining) group.delete(recipient);
      events.push({ type: 'entryHealing', source: state, recipient, remaining });
      emit({ ...schedule.heal, target: recipient }, events);
    }
    if (!group.size) periodic.delete(state);
    return true;
  }
  return {
    enter,
    grant,
    tick,
    has: (state: string) => periodic.has(state),
    observe: () => [
      ...[...waiting].flatMap(([source, { recipients }]) =>
        [...recipients].map(recipient => ({ source, recipient, remaining: 1 })),
      ),
      ...[...periodic].flatMap(([source, group]) =>
        [...group].map(([recipient, { count, interval }]) => ({ source, recipient, remaining: count, interval })),
      ),
    ],
  };
}
