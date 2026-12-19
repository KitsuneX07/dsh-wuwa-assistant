import { startBattle, type TeamHooks } from './battle.ts';
import {
  isTargetCondition,
  modifierApplies,
  type BattleOptions,
  type Blocked,
  type CharacterModel,
  type Command,
  type BattleEvent,
  type Confidence,
  type DamageCategory,
  type ResourceKind,
  type Transfer,
} from './model.ts';

export type TeamMember = Omit<BattleOptions, 'active' | 'target'> & { energyRegen?: number };
/** The axis names how the handover happens. Nothing about the state decides it. */
export type SwapMode = 'normal' | 'intro';
export interface TeamStep {
  character: number;
  events: BattleEvent[];
}
export type TeamBlocked =
  | Blocked
  | { type: 'invalid_swap' }
  | { type: 'invalid_mode'; mode: unknown }
  | { type: 'unsupported_swap'; mode: SwapMode }
  | { type: 'use_swap' };

/** One resource change in call order, flattened for reading. Nothing here is aggregated. */
export interface LedgerEntry {
  character: number;
  /** 1-based index of the step inside the given list. */
  step: number;
  resource: string;
  kind: ResourceKind;
  source: string;
  amount: number;
  base?: number;
  efficiency?: number;
  nominal?: number;
  overflow?: number;
  origin?: number;
  before: number;
  after: number;
  confidence: Confidence;
}

/** Flatten the resource changes of a trace. Each character keeps its own entries, in the order they happened. */
export function readLedger(steps: readonly TeamStep[]): LedgerEntry[] {
  return steps.flatMap((step, index) =>
    step.events.flatMap(event =>
      event.type === 'resource'
        ? [
            {
              character: step.character,
              step: index + 1,
              resource: event.resource,
              kind: event.kind,
              source: event.source,
              amount: event.amount,
              ...(event.base === undefined ? {} : { base: event.base }),
              ...(event.efficiency === undefined ? {} : { efficiency: event.efficiency }),
              ...(event.nominal === undefined ? {} : { nominal: event.nominal }),
              ...(event.overflow === undefined ? {} : { overflow: event.overflow }),
              ...(event.origin === undefined ? {} : { origin: event.origin }),
              before: event.before.value,
              after: event.after.value,
              confidence: event.confidence,
            },
          ]
        : [],
    ),
  );
}

export function startTeam(members: readonly TeamMember[], lookup: (id: number) => { model: CharacterModel }) {
  if (members.length !== 3 || new Set(members.map(m => m.character)).size !== 3) throw new RangeError('invalid_team');
  let active = members[0].character;
  const shared: TeamStep[] = [];
  function share(source: number, amount: number, label: string) {
    for (const [character, unit] of party) {
      if (character === source) continue;
      const events = unit.energy.receive?.(amount / 2, label, source);
      if (events) shared.push({ character, events });
    }
  }
  const targetStates = [...new Set(members.flatMap(member => member.targetStates ?? []))];
  if (targetStates.some(name => !isTargetCondition(name))) throw new RangeError('invalid_target_state');
  const party = new Map(
    members.map(({ energyRegen = 1, ...options }) => {
      const id = options.character;
      const model = lookup(id).model;
      if (!Number.isFinite(energyRegen) || energyRegen <= 0) throw new RangeError('invalid_efficiency');
      const energy: TeamHooks = { efficiency: energyRegen, share: (amount, label) => share(id, amount, label) };
      return [
        id,
        {
          model,
          energy,
          equipment: structuredClone(options.equipment),
          received: new Map<string, Transfer>(),
          battle: startBattle(
            model,
            { ...options, active: id === active, ...(targetStates.length ? { targetStates } : {}) },
            energy,
          ),
        },
      ] as const;
    }),
  );
  function get(id: number) {
    const unit = party.get(id);
    if (!unit) throw new RangeError('unknown_member');
    return unit;
  }
  const observe = (id: number) => ({
    ...get(id).battle.observe(),
    received: structuredClone([...get(id).received.values()]),
    ...(coordinated.get(id) ? { coordinatedOutro: structuredClone(coordinated.get(id)) } : {}),
  });
  const trace: TeamStep[] = [];
  const coordinated = new Map<number, { owner: number; source: string; remaining: number; seconds: number }>();
  function hasTargetState(state: string) {
    return [...party.values()].every(unit => unit.battle.observe().debuffs.includes(state));
  }
  function record(id: number, events: BattleEvent[]) {
    addModifiers(id, events);
    trace.push({ character: id, events: structuredClone(events) }, ...shared.splice(0));
  }
  function perform(id: number, command: Command) {
    const result = get(id).battle.run([command]);
    if (!result.ok) return { ok: false as const, reason: result.reason };
    const events = result.events[0];
    record(id, events);
    const effect = coordinated.get(id);
    if (effect && events.some(e => e.type === 'hit' && e.damageType === 'heavy')) {
      const extra = get(effect.owner).battle.coordinatedHit();
      if (extra.length) {
        record(effect.owner, extra);
        if (--effect.remaining === 0) coordinated.delete(id);
      }
    }
    if (events.some(e => e.type === 'hit' || e.type === 'echoHit' || e.type === 'outroHit')) {
      for (const [owner, unit] of party)
        if (owner !== id) {
          const follow = unit.energy.allyHit?.('coordinatedCrit' in command ? command.coordinatedCrit : undefined);
          if (follow?.length) record(owner, follow);
        }
    }
    if (events.some(e => e.type === 'tuneBreak')) {
      for (const [owner, unit] of party)
        if (owner !== id) {
          const follow = unit.battle.receiveTuneBreak();
          if (follow.length) record(owner, follow);
        }
    }
    return { ok: true as const, events };
  }
  function addModifiers(id: number, events: BattleEvent[]) {
    const buffs = [...party].flatMap(([owner, unit]) =>
      owner === id
        ? []
        : unit.battle.observe().buffs.filter(b => b.scope === 'team' || (b.scope === 'active' && id === active)),
    );
    for (const event of events) {
      if (event.type !== 'hit' && event.type !== 'outroHit' && event.type !== 'echoHit') continue;
      const type: DamageCategory =
        event.type === 'hit' ? event.damageType : event.type === 'echoHit' ? 'echo' : 'outro';
      event.modifiers.push(...buffs.filter(b => modifierApplies(b.stat, type)));
      for (const effect of get(id).received.values()) {
        if (!effect.damageType || (event.type === 'hit' && effect.damageType === event.damageType))
          if (modifierApplies(effect.stat, type)) event.modifiers.push({ ...effect });
      }
    }
  }
  // An exit marked as the handover performs the outro; any other exit leaves the field plainly. The axis names one.
  function exitAction(id: number, mode: SwapMode) {
    const exits = get(id).model.actions.filter(action => action.input === 'swapOut');
    const candidates = exits.filter(action => (mode === 'intro') === (action.handover === true));
    const preferred = observe(id).inputs.swapOut;
    return candidates.find(action => action.id === preferred) ?? candidates[0];
  }
  function swap(to: number, mode: SwapMode) {
    // Callers reach this from plain JavaScript too: an unknown or missing mode is refused, never read as normal.
    if (mode !== 'normal' && mode !== 'intro')
      return { ok: false as const, reason: { type: 'invalid_mode', mode } as const };
    if (to === active || !party.has(to)) return { ok: false as const, reason: { type: 'invalid_swap' } as const };
    const exit = exitAction(active, mode);
    if (!exit) return { ok: false as const, reason: { type: 'unsupported_swap', mode } as const };
    const input = mode === 'intro' ? 'intro' : 'swapIn';
    const next = observe(to);
    const entry = next.inputs[input];
    const blocked = entry ? next.actions[entry] : ({ type: 'unknown_action' } as const);
    if (blocked) return { ok: false as const, reason: blocked };
    const leaving = get(active).battle.blocked(exit.id);
    if (leaving) return { ok: false as const, reason: leaving };
    const from = get(active);
    const exitResult = perform(active, { type: 'execute', action: exit.id });
    if (!exitResult.ok) return exitResult;
    for (const [key, effect] of from.received) if (effect.untilSwap) from.received.delete(key);
    if (mode === 'intro') {
      const follow = from.model.coordinatedOutro;
      if (follow) {
        for (const [recipient, current] of coordinated) if (current.owner === active) coordinated.delete(recipient);
        coordinated.set(to, { owner: active, source: follow.source, remaining: follow.count, seconds: follow.seconds });
      }
      const echo = from.equipment?.echo;
      const echoReady = echo && observe(active).equipment?.stacks[echo.source];
      const transfer = from.model.transfer;
      for (const effect of [
        ...(!transfer ? [] : 'source' in transfer ? [transfer] : transfer),
        from.equipment?.sonata?.transfer,
        from.equipment?.weapon?.transfer,
        echoReady ? echo?.transfer : undefined,
      ])
        if (effect) get(to).received.set(`${effect.source}/${effect.stat}`, effect);
    }
    active = to;
    return perform(to, { type: 'input', input });
  }
  function act(command: Command) {
    if (command.type === 'stateExpired') return expire(active, command.state);
    if (command.type === 'targetState') {
      if (!isTargetCondition(command.state))
        return { ok: false as const, reason: { type: 'unknown_target_state', state: command.state } as const };
      if (!command.active && !hasTargetState(command.state))
        return { ok: false as const, reason: { type: 'inactive_state' } as const };
      const events: BattleEvent[] = [];
      for (const id of party.keys()) {
        const result = perform(id, command);
        if (!result.ok) return { ok: false as const, reason: result.reason };
        events.push(...result.events);
      }
      return { ok: true as const, events };
    }
    const input =
      command.type === 'input'
        ? command.input
        : command.type === 'execute'
          ? get(active).model.actions.find(a => a.id === command.action)?.input
          : undefined;
    if (input === 'swapOut' || input === 'swapIn' || input === 'intro')
      return { ok: false as const, reason: { type: 'use_swap' } as const };
    return perform(active, command);
  }
  function expire(id: number, state: string) {
    if (isTargetCondition(state)) {
      if (!hasTargetState(state)) return { ok: false as const, reason: { type: 'inactive_state' } as const };
      const events: BattleEvent[] = [];
      for (const owner of party.keys()) {
        const result = perform(owner, { type: 'stateExpired', state });
        if (!result.ok) return { ok: false as const, reason: result.reason };
        events.push(...result.events);
      }
      return { ok: true as const, events };
    }
    const follow = coordinated.get(id);
    if (follow?.source === state) {
      coordinated.delete(id);
      const events: BattleEvent[] = [{ type: 'state', state, active: false }];
      trace.push({ character: id, events });
      return { ok: true as const, events };
    }
    const received = get(id).received;
    const expired = [...received].filter(([, effect]) => effect.source === state);
    if (expired.length) {
      for (const [key] of expired) received.delete(key);
      const events: BattleEvent[] = [{ type: 'state', state, active: false }];
      trace.push({ character: id, events });
      return { ok: true as const, events };
    }
    return perform(id, { type: 'stateExpired', state });
  }
  function ready(id: number, group: string) {
    return perform(id, { type: 'cooldownReady', group });
  }
  return {
    observe,
    swap,
    act,
    expire,
    ready,
    get active() {
      return active;
    },
    get trace() {
      return structuredClone(trace);
    },
  };
}
