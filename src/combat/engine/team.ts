import { startBattle, type TeamHooks } from './battle.ts';
import { createTarget } from './target.ts';
import type { Buff } from './support.ts';
import {
  FRAZZLE,
  isSkillAction,
  isTargetCondition,
  modifierApplies,
  type BattleOptions,
  type Blocked,
  type CharacterModel,
  type Command,
  type BattleEvent,
  type Confidence,
  type DamageCategory,
  type Element,
  type CoordinatedTrigger,
  type ResourceKind,
  type Transfer,
} from './model.ts';

export type TeamMember = Omit<BattleOptions, 'active' | 'target'>;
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

export function startTeam(
  members: readonly TeamMember[],
  lookup: (id: number) => { model: CharacterModel; element?: Element },
) {
  if (members.length !== 3 || new Set(members.map(m => m.character)).size !== 3) throw new RangeError('invalid_team');
  let active = members[0].character;
  const shared: TeamStep[] = [];
  function share(source: number, amount: number, label: string, confidence?: Confidence) {
    for (const [character, unit] of party) {
      if (character === source) continue;
      const events = unit.energy.receive?.(amount / 2, label, source, confidence);
      if (events) shared.push({ character, events });
    }
  }
  const targetStates = [...new Set(members.flatMap(member => member.targetStates ?? []))];
  if (targetStates.some(name => !isTargetCondition(name))) throw new RangeError('invalid_target_state');
  const enemy = createTarget('enemy', targetStates);
  const party = new Map(
    members.map(({ energyRegen = 1, ...options }) => {
      const id = options.character;
      const { model, element } = lookup(id);
      if (!Number.isFinite(energyRegen) || energyRegen <= 0) throw new RangeError('invalid_efficiency');
      const energy: TeamHooks = {
        enemy,
        efficiency: energyRegen,
        uniqueBuffs: () => teamBuffs(id).filter(buff => buff.uniqueTeam),
        energyBuffs: () => teamBuffs(id).reduce((sum, buff) => sum + (buff.stat === 'energyRegen' ? buff.value : 0), 0),
        healRecipients: (heal, amount) => {
          let recipients: number[] = [];
          if (heal.target === 'team') recipients = [...party.keys()];
          if (heal.target === 'active') recipients = [active];
          if (heal.target === 'lowest') {
            const knownHp = [...party].flatMap(([character, unit]) => {
              const hp = unit.battle.observe().hp;
              return hp ? [{ character, ratio: hp.current / hp.max }] : [];
            });
            knownHp.sort((a, b) => a.ratio - b.ratio);
            recipients = knownHp.slice(0, 1).map(member => member.character);
          }
          return recipients.map(character => ({ character, restored: get(character).battle.receiveHealing(amount) }));
        },
        supportModifiers: () => [
          ...teamBuffs(id).filter(buff => buff.stat !== 'energyRegen' && !buff.uniqueTeam && !buff.coordinatedOnly),
          ...[...get(id).received.values()].filter(effect => !effect.damageType),
        ],
        hitModifiers: type => hitModifiers(id, type),
        allyDamageTaken: () => {
          let applied = false;
          for (const [owner, unit] of party) {
            if (owner === id) continue;
            const events = unit.battle.receiveAllyDamageTaken();
            if (events.length) {
              for (const event of events) if (event.type === 'damageReduction') event.recipient = active;
              shared.push({ character: owner, events });
              applied = true;
            }
          }
          return applied;
        },
        share: (amount, label, confidence) => share(id, amount, label, confidence),
        activeDamage: () => {
          for (const [owner, unit] of party) {
            if (owner === id || !unit.model.onActiveDamage) continue;
            const events = unit.battle.receiveActiveDamage(id);
            if (events.length) shared.push({ character: owner, events });
          }
        },
        partyDamage: damage => {
          for (const [owner, unit] of party) {
            if (owner === id || !unit.model.onPartyDamage) continue;
            const events = unit.battle.receivePartyDamage(damage);
            if (events.length) shared.push({ character: owner, events });
          }
        },
        advancePartyDamage: elapsed => {
          for (const [owner, unit] of party) {
            if (owner === id || !unit.model.onPartyDamage) continue;
            const events = unit.battle.advancePartyDamage(elapsed);
            if (events.length) shared.push({ character: owner, events });
          }
        },
        timedEvents(events, offset, trigger, elapsed, critical) {
          record(id, events, offset);
          if (trigger) react(id, trigger, critical, elapsed, offset);
        },
      };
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
            element,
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
  // The same recipient can retain separate effects from different owners across swaps.
  const coordinated = new Map<number, { recipient: number; source: string; remaining: number; seconds: number }>();
  function observe(id: number) {
    const effects = [...coordinated].flatMap(([owner, { recipient, ...effect }]) =>
      recipient === id ? [{ owner, ...effect }] : [],
    );
    return {
      ...get(id).battle.observe(),
      received: structuredClone([...get(id).received.values()]),
      ...(effects.length > 0 && { coordinatedOutro: effects[0] }),
      ...(effects.length > 1 && { coordinatedOutros: effects }),
    };
  }
  const trace: TeamStep[] = [];
  function record(id: number, events: BattleEvent[], offset?: number) {
    addModifiers(id, events);
    if (offset !== undefined) for (const entry of shared) for (const event of entry.events) event.offsetMs = offset;
    trace.push({ character: id, events: structuredClone(events) }, ...shared.splice(0));
  }
  // Reactions do not dispatch new triggers. Snapshot the triggering hit first, so that
  // team buffs gained here only apply to subsequent hits.
  function react(id: number, trigger: CoordinatedTrigger, critical?: boolean, elapsed = 0, offset?: number) {
    for (const [owner, unit] of party) {
      if (owner === id) continue;
      const follow: BattleEvent[] = [];
      unit.battle.advanceIntervals(elapsed, follow);
      if (id === active && unit.model.coordinatedAttack)
        follow.push(...unit.battle.reactToActiveAttack(trigger, critical));
      if (trigger.type === 'hit') {
        const effect = coordinated.get(owner);
        const rule = unit.model.coordinatedOutro;
        const matches =
          rule?.trigger === 'skillHit' ? trigger.skillHit : trigger.damageType === (rule?.damageType ?? 'heavy');
        if (matches && effect?.recipient === id && id === active) {
          const extra = unit.battle.coordinatedHit();
          if (extra.length && --effect.remaining === 0) coordinated.delete(owner);
          follow.push(...extra);
        }
        follow.push(...(unit.energy.allyHit?.(critical) ?? []));
      }
      if (follow.length) {
        if (offset !== undefined) for (const event of follow) event.offsetMs = offset;
        record(owner, follow, offset);
      }
    }
  }
  function perform(id: number, command: Command) {
    if (command.type === 'periodicTick' && command.state === FRAZZLE && enemy.owner !== undefined) id = enemy.owner;
    const unit = get(id);
    const result = unit.battle.run([command]);
    if (!result.ok) return { ok: false as const, reason: result.reason };
    const events = result.events[0];
    for (const event of events) {
      if (event.type === 'buff' && event.scope === 'recipient') {
        event.recipient = active;
        if (id !== active) {
          const received = get(active).received;
          const key = `${event.source}/${event.stat}`;
          event.refresh = received.has(key);
          received.set(key, event);
        }
      }
      if (event.type === 'revival') {
        const recipient = get(event.character);
        const hp = recipient.battle.observe().hp;
        if (hp) recipient.battle.receiveHealing(hp.max);
      }
    }
    if (command.type === 'periodicTick') {
      for (const event of events) {
        if (event.type !== 'healing' || event.target !== 'active' || event.interval) continue;
        event.recipient = active;
        if (id !== active && event.amount !== undefined && event.attribute !== 'maxHp')
          event.restored = get(active).battle.receiveHealing(event.amount);
      }
    }
    const cast = events.find(event => event.type === 'cast');
    if (!cast?.hitTiming) {
      record(id, events);
      const critical = 'coordinatedCrit' in command ? command.coordinatedCrit : undefined;
      const skill =
        cast &&
        !cast.preparation &&
        unit.model.actions.some(action => action.id === cast.action && isSkillAction(action));
      if (skill && !cast.continuation) react(id, { type: 'skillCast' }, critical);
      const first = events.find(
        e => e.type === 'hit' || e.type === 'echoHit' || e.type === 'outroHit' || e.type === 'toolDamage',
      );
      if (first && !(first.type === 'hit' && first.coordinated))
        react(
          id,
          {
            type: 'hit',
            damageType: first.type === 'hit' ? first.damageType : undefined,
            skillHit: skill && events.some(e => e.type === 'hit' && e.action === cast.action),
          },
          critical,
        );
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
  function teamBuffs(id: number) {
    const buffs = [...party].flatMap(([owner, unit]) =>
      unit.battle
        .activeBuffs()
        .filter(
          b =>
            (owner !== id || b.uniqueTeam) &&
            (!b.characters || b.characters.includes(id)) &&
            (b.scope === 'team' || (b.scope === 'active' && id === active)),
        ),
    );
    const unique = new Map<string, Buff>();
    for (const buff of buffs) {
      if (!buff.uniqueTeam) continue;
      const key = `${buff.source}/${buff.stat}`;
      if ((unique.get(key)?.value ?? -Infinity) < buff.value) unique.set(key, buff);
    }
    return [...buffs.filter(buff => !buff.uniqueTeam), ...unique.values()];
  }
  function addModifiers(id: number, events: BattleEvent[]) {
    const buffs = teamBuffs(id);
    for (const event of events) {
      if (event.type !== 'hit' && event.type !== 'outroHit' && event.type !== 'echoHit') continue;
      if ('snapshot' in event && event.snapshot) continue;
      const type: DamageCategory =
        event.type === 'hit' ? event.damageType : event.type === 'echoHit' ? 'echo' : 'outro';
      event.modifiers.push(...hitModifiers(id, type, buffs));
    }
  }
  function hitModifiers(id: number, type: DamageCategory, buffs = teamBuffs(id)) {
    return [
      ...buffs.filter(buff => buff.stat !== 'energyRegen' && !buff.uniqueTeam && modifierApplies(buff.stat, type)),
      ...[...get(id).received.values()]
        .filter(effect => (!effect.damageType || effect.damageType === type) && modifierApplies(effect.stat, type))
        .map(effect => ({ ...effect })),
    ];
  }
  // An exit marked as the handover performs the outro; any other exit leaves the field plainly. The axis names one.
  function exitAction(id: number, mode: SwapMode) {
    const exits = get(id).model.actions.filter(action => action.input === 'swapOut');
    const candidates = exits.filter(action => (mode === 'intro') === (action.handover === true));
    const preferred = observe(id).inputs.swapOut;
    return candidates.find(action => action.id === preferred) ?? candidates[0];
  }
  function swap(to: number, mode: SwapMode, entryAction?: string) {
    // Callers reach this from plain JavaScript too: an unknown or missing mode is refused, never read as normal.
    if (mode !== 'normal' && mode !== 'intro')
      return { ok: false as const, reason: { type: 'invalid_mode', mode } as const };
    if (to === active || !party.has(to)) return { ok: false as const, reason: { type: 'invalid_swap' } as const };
    const exit = exitAction(active, mode);
    if (!exit) return { ok: false as const, reason: { type: 'unsupported_swap', mode } as const };
    const input = mode === 'intro' ? 'intro' : 'swapIn';
    const next = observe(to);
    // An axis can name an entry during a swap cancel. Battle checks the variant and its prerequisites.
    if (
      entryAction !== undefined &&
      (mode !== 'normal' ||
        !get(to).model.actions.some(a => a.id === entryAction && a.swap === 'in' && a.input === 'swapIn'))
    )
      return { ok: false as const, reason: { type: 'unsupported_swap', mode } as const };
    const entry = entryAction ?? next.inputs[input];
    const blocked = entry ? next.actions[entry] : ({ type: 'unknown_action' } as const);
    if (blocked) return { ok: false as const, reason: blocked };
    const leaving = get(active).battle.blocked(exit.id);
    if (leaving) return { ok: false as const, reason: leaving };
    const from = get(active);
    const exitResult = perform(active, { type: 'execute', action: exit.id });
    if (!exitResult.ok) return exitResult;
    for (const [key, effect] of from.received) if (effect.untilSwap) from.received.delete(key);
    if (mode === 'intro') {
      const tool = from.model.handoverTool;
      if (tool && observe(active).passives.includes(tool.passive)) record(to, get(to).battle.receiveTool(tool));
      const energy = from.model.handoverEnergy;
      if (energy && observe(active).passives.includes(energy.passive))
        record(to, get(to).battle.receiveFixed(energy.amount, `fixed:${energy.passive}`));
      const follow = exitResult.events.find(event => event.type === 'coordinatedOutro');
      if (follow) {
        coordinated.set(active, {
          recipient: to,
          source: follow.source,
          remaining: follow.count,
          seconds: follow.seconds,
        });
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
    if (mode === 'intro') {
      for (const [owner, unit] of party) {
        if (owner !== to && unit.model.onPartyIntro) perform(owner, { type: 'partyIntro' });
      }
    }
    return perform(to, entryAction === undefined ? { type: 'input', input } : { type: 'execute', action: entryAction });
  }
  function act(command: Command) {
    if (command.type === 'partyIntro') return { ok: false as const, reason: { type: 'use_swap' } as const };
    if ((command.type === 'periodicTick' || command.type === 'stateExpired') && command.state !== undefined) {
      const state = command.state;
      const fields = [...party].filter(
        ([, unit]) =>
          unit.equipment?.echo?.castPeriodic?.state === state && unit.battle.observe().states.includes(state),
      );
      // With two identical fields the caller must explicitly select the owner via tick or expire.
      if (fields.length > 1) return { ok: false as const, reason: { type: 'not_applicable' } as const };
      if (fields.length) return perform(fields[0][0], command);
    }
    if (command.type === 'stateExpired') return expire(active, command.state);
    if (command.type === 'pickup') {
      const owner = [...party].find(
        ([, unit]) => unit.model.pickup && unit.battle.observe().states.includes(command.state),
      );
      return owner ? perform(owner[0], command) : { ok: false as const, reason: { type: 'not_applicable' } as const };
    }
    if (command.type === 'allyDefeated') {
      if (!party.has(command.character)) return { ok: false as const, reason: { type: 'not_applicable' } as const };
      const owner = [...party].find(([id, unit]) => id !== command.character && unit.model.allyRevival);
      return owner ? perform(owner[0], command) : { ok: false as const, reason: { type: 'not_applicable' } as const };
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
    if (enemy.conditions.has(state)) return perform(id, { type: 'stateExpired', state });
    for (const [owner, follow] of coordinated) {
      if (follow.recipient !== id || follow.source !== state) continue;
      coordinated.delete(owner);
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
  function ready(id: number, group: string, count?: number) {
    return perform(id, { type: 'cooldownReady', group, ...(count !== undefined && { count }) });
  }
  return {
    observe,
    swap,
    act,
    expire,
    ready,
    tick: (id: number, state?: string, coordinatedCrit?: boolean) =>
      perform(id, { type: 'periodicTick', ...(state && { state }), ...(coordinatedCrit && { coordinatedCrit }) }),
    get active() {
      return active;
    },
    // Axes can consume only the new entries after each command.
    traceSince(index: number) {
      return structuredClone(trace.slice(index));
    },
    get trace() {
      return structuredClone(trace);
    },
  };
}
