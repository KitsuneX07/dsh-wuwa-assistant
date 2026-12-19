import { startSupport } from './support.ts';
import { startEquipment } from './equipment.ts';
import { createEstimates } from './estimates.ts';
import type {
  CastCommand,
  Assumption,
  Command,
  Action,
  Blocked,
  BattleEvent,
  BattleOptions,
  CharacterModel,
  Input,
  Inputs,
  Resource,
} from './model.ts';

export function startBattle(model: CharacterModel, options: BattleOptions) {
  const estimates = createEstimates(model.actions);

  const hp = options.hp && { ...options.hp };
  if (hp && (!Number.isFinite(hp.current) || !Number.isFinite(hp.max) || hp.current <= 0 || hp.current > hp.max))
    throw new RangeError('invalid_hp');
  const initial = structuredClone(options);
  const gear = startEquipment(initial.equipment ?? {});
  const echo = initial.equipment?.echo;
  function echoBlocked(): Blocked | null {
    if (!state.active) return { type: 'off_field' };
    if (model.airborne?.(state)) return { type: 'airborne' };
    return echo && !gear.charges ? { type: 'cooldown', group: echo.source } : null;
  }
  const steps: Command[] = [];
  function record() {
    const assumptions = steps.flatMap((step, index) =>
      step.type !== 'input' && step.type !== 'execute' ? [{ ...step, step: index + 1 }] : [],
    );
    return structuredClone({
      initial,
      modelVersion: model.version,
      dataVersion: model.dataVersion,
      steps,
      assumptions,
      estimates: estimates.summary(),
    });
  }

  let stamina = options.stamina;
  if (stamina !== undefined && (!Number.isFinite(stamina) || stamina < 0)) throw new RangeError('invalid_stamina');
  const sequence = options.sequence ?? 0;
  if (!Number.isInteger(sequence) || sequence < 0 || sequence > 6) throw new RangeError('invalid_sequence');
  for (const [name, value] of Object.entries(options.resources ?? {})) {
    if (
      !Object.hasOwn(model.resources, name) ||
      !Number.isFinite(value) ||
      value < 0 ||
      value > model.resources[name]
    ) {
      throw new RangeError('invalid_resource');
    }
  }
  const resources: Record<string, Resource> = {};
  for (const [name, max] of Object.entries(model.resources))
    resources[name] = { value: options.resources?.[name] ?? 0, max, confidence: 'confirmed' };
  // Count known gains separately. An estimated full gauge is certain only once these alone reach the cap.
  const guaranteed = Object.fromEntries(Object.entries(resources).map(([name, gauge]) => [name, gauge.value]));
  const passives = new Set(options.passives);
  for (const name of passives) if (!model.passives.includes(name)) throw new RangeError('unknown_passive');
  const cooldowns = new Set(options.cooldowns);
  for (const group of cooldowns) {
    if (
      group !== gear.gain?.source &&
      !(passives.has(group) && model.passiveCooldowns.includes(group)) &&
      !model.actions.some(action => action.cooldown === group)
    )
      throw new RangeError('unknown_cooldown');
  }
  const target = options.target ?? 'enemy';

  const states = new Set(options.states);
  const debuffs = new Set<string>();
  const state = {
    active: options.active ?? true,
    debuffs,
    resources,
    states,
    passives,
    cooldowns,
    sequence,
    previous: undefined as string | undefined,
  };
  const support = startSupport(state, hp, initial.healingStats, model.lowHpHealing, gear.onHeal);
  if (!model.validInitialState(state)) throw new RangeError('invalid_state');
  function check(action: Action, inputs: Inputs): Blocked | null {
    if (action.swap === 'in' && state.active) return { type: 'already_active' };
    if (action.swap !== 'in' && !state.active) return { type: 'off_field' };
    const special = model.check?.(action.id, state);
    if (special) return special;
    const current = inputs[action.input];
    if (!current) return { type: 'unknown_action' };
    if (current !== action.id) return { type: 'replaced', by: current };
    if (action.cooldown && cooldowns.has(action.cooldown)) return { type: 'cooldown', group: action.cooldown };
    if (action.cost) {
      const { resource, amount } = action.cost;
      const { value } = resources[resource];
      if (value < amount) return { type: 'insufficient_resource', resource, current: value, required: amount };
    }
    if (action.staminaCost && stamina !== undefined && stamina < action.staminaCost) {
      return { type: 'insufficient_resource', resource: 'stamina', current: stamina, required: action.staminaCost };
    }
    return null;
  }

  function estimatedSelection(action: Action, reason: Blocked | null = null) {
    const resource = action.selectionResource;
    if (!resource || resources[resource].confidence !== 'estimated') return;
    if (!reason) return resource;
    if (reason.type === 'insufficient_resource' && reason.resource === resource) return resource;
    if (
      reason.type === 'replaced' &&
      model.actions.find(other => other.id === reason.by)?.selectionResource === resource
    )
      return resource;
  }

  function observe() {
    const inputs = model.resolve(state);
    const estimatedInputs: Partial<Record<Input, string>> = {};
    const actions = Object.fromEntries(model.actions.map(action => [action.id, check(action, inputs)]));
    if (echo) actions[echo.source] = echoBlocked();
    for (const action of model.actions) {
      if (actions[action.id]) continue;
      const resource = estimatedSelection(action);
      if (resource) estimatedInputs[action.input] = resource;
    }
    return {
      ...(hp ? { hp: { ...hp } } : {}),
      ...(initial.equipment ? { equipment: gear.observe() } : {}),
      buffs: support.observe(),
      states: [...states],
      debuffs: [...debuffs],
      passives: [...passives],
      ...(stamina === undefined ? {} : { stamina }),
      active: state.active,
      sequence: state.sequence,
      unmodeledSequences: Array.from({ length: sequence }, (_, i) => i + 1).filter(
        level => !model.modeledSequences.includes(level),
      ),
      resources: structuredClone(resources),
      cooldowns: [...cooldowns],
      inputs,
      estimatedInputs,
      actions,
    };
  }

  // Hit energy is in hundredths. Keep the supplied starting fraction until the energy is spent.
  const energyBase = { ...guaranteed };
  const energyGain: Record<string, number> = {};
  function recover(resource: string, hundredths: number, events: BattleEvent[]) {
    if (!hundredths) return;
    const before = resources[resource];
    energyGain[resource] = (energyGain[resource] ?? 0) + hundredths;
    const value = Math.min(before.max, (energyBase[resource] * 100 + energyGain[resource]) / 100);
    const after = { ...before, value };
    guaranteed[resource] = value;
    resources[resource] = after;
    events.push({
      type: 'resource',
      resource,
      amount: hundredths / 100,
      confidence: 'confirmed',
      before: { ...before },
      after: { ...after },
    });
  }

  function gain(action: Action, trigger: 'cast' | 'hit', events: BattleEvent[]) {
    const effect = trigger === 'cast' ? action.gain : action.gainOnHit;
    if (!effect) return;
    const { resource, estimate } = effect;
    const amount = effect.amount;
    const before = resources[resource];
    const confidence = estimate ? 'estimated' : 'confirmed';
    if (estimate) estimates.apply(action.id, trigger, steps.length + 1, amount);
    else guaranteed[resource] = Math.min(before.max, guaranteed[resource] + amount);
    const value = Math.min(before.max, before.value + amount);
    const after: Resource = {
      max: before.max,
      value,
      confidence: guaranteed[resource] === value ? 'confirmed' : 'estimated',
    };
    resources[resource] = after;
    events.push({ type: 'resource', resource, confidence, amount, before: { ...before }, after: { ...after } });
  }

  function followUps(events: BattleEvent[], action?: Action) {
    for (const follow of model.followUps?.(action, state) ?? []) {
      const { source, node, damageType, damageId, heal, cooldown } = follow;
      if (cooldown && cooldowns.has(source)) continue;
      events.push({
        type: 'hit',
        source: model.id,
        action: source,
        node,
        damageType,
        damageId,
        target,
        modifiers: [
          ...(model.modifiers?.({ damageType, node }, state) ?? []),
          ...support.modifiers(),
          ...gear.modifiers(damageType),
        ],
      });
      support.apply({ heals: [heal] }, events);
      if (cooldown) {
        cooldowns.add(source);
        events.push({ type: 'cooldown', group: source, active: true, seconds: cooldown });
      }
    }
  }
  function cast(command: CastCommand) {
    const inputs = model.resolve(state);
    const id = command.type === 'input' ? inputs[command.input] : command.action;
    const hold = command.type === 'execute' ? command.holdHits : undefined;
    if (hold !== undefined && (!echo?.hold || id !== echo.source || !Number.isInteger(hold) || hold < 0 || hold > 64))
      return { ok: false as const, reason: { type: 'unknown_action' } as const };
    if (echo && id === echo.source) {
      const reason = echoBlocked();
      if (reason) return { ok: false as const, reason };
      const events: BattleEvent[] = [{ type: 'cast', action: id }];
      const held = echo.hold;
      const hits = [
        echo,
        ...(hold !== undefined && held ? [...Array.from({ length: hold }, () => held.repeat), held.finish] : []),
      ];
      for (const [i, hit] of hits.entries()) {
        events.push({
          type: 'echoHit',
          attribute: echo.attribute,
          skillLevel: echo.level,
          source: model.id,
          target,
          action: id,
          damageId: hit.damageId,
          attackMultiplier: hit.multiplier,
          modifiers: [
            ...(model.modifiers?.({}, state) ?? []),
            ...support.modifiers(),
            ...gear.modifiers('echo'),
          ].filter(m => echo.attribute !== 'maxHp' || m.stat !== 'attackPercent'),
        });
        recover('resonance', hit.energy, events);
        if (!i) {
          gear.echoHit(events);
          support.apply({ buffs: echo.buffs }, events);
          followUps(events);
        }
      }
      state.previous = undefined;
      steps.push({ ...command });
      return { ok: true as const, action: id, events };
    }
    const base = model.actions.find(action => action.id === id);
    const action = base && (model.adjustAction?.(base, state) ?? base);
    if (!action) return { ok: false as const, reason: { type: 'unknown_action' } as const };
    const reason = check(action, inputs);
    const estimatedResource = estimatedSelection(action, reason);
    const dependency = estimatedResource ? { estimatedResource } : {};
    if (reason) return { ok: false as const, reason, ...dependency };
    const events: BattleEvent[] = [{ type: 'cast', action: action.id, ...dependency }];
    gear.cast(action.input, events);
    if (action.swap) {
      state.active = action.swap === 'in';
      events.push({ type: 'swap', active: state.active });
    }
    if (action.staminaCost && stamina !== undefined) {
      const before = stamina;
      stamina -= action.staminaCost;
      events.push({ type: 'stamina', before, after: stamina });
    }
    if (action.cost) {
      const { resource, amount } = action.cost;
      const before = resources[resource];
      const after: Resource = { ...before, value: before.value - amount, confidence: 'confirmed' };
      resources[resource] = after;
      guaranteed[resource] = after.value;
      energyBase[resource] = after.value;
      energyGain[resource] = 0;
      events.push({
        type: 'resource',
        resource,
        before: { ...before },
        after: { ...after },
        amount: -amount,
        confidence: 'confirmed',
      });
    }
    if (action.cooldown) {
      cooldowns.add(action.cooldown);
      events.push({ type: 'cooldown', group: action.cooldown, active: true });
    }
    gain(action, 'cast', events);
    if (action.concerto) recover('concerto', action.concerto * 100, events);
    const proc = gear.gain;
    if (proc?.trigger.includes(action.input) && !cooldowns.has(proc.source)) {
      recover(proc.resource, proc.amount * 100, events);
      cooldowns.add(proc.source);
      events.push({ type: 'cooldown', group: proc.source, active: true, seconds: proc.seconds });
    }
    if (model.onCast) support.apply(model.onCast(action, state), events);
    if (action.outro) {
      const { node, count, attackMultiplier } = action.outro;
      for (let i = 0; i < count; i++)
        events.push({
          type: 'outroHit',
          source: model.id,
          action: action.id,
          target,
          node,
          rateSource: 'description',
          attackMultiplier,
          modifiers: [
            ...(model.modifiers?.(action, state) ?? []),
            ...support.modifiers(),
            ...gear.modifiers(action.damageType),
          ],
        });
    }
    if (action.damageType)
      for (const [index, damageId] of action.hits.entries()) {
        events.push({
          type: 'hit',
          source: model.id,
          target,
          action: action.id,
          node: action.node,
          damageId,
          damageType: action.damageType,
          modifiers: [
            ...(model.modifiers?.(action, state) ?? []),
            ...support.modifiers(),
            ...gear.modifiers(action.damageType),
          ],
        });
        const [resonance, concerto] = model.hitEnergy[damageId];
        recover('resonance', resonance, events);
        recover('concerto', concerto, events);
        if (index === 0) followUps(events, action);
      }
    gain(action, 'hit', events);
    if (action.enter) {
      states.add(action.enter);
      events.push({ type: 'state', state: action.enter, active: true });
      model.onEnter?.(action.enter, state, (group, source) => {
        if (cooldowns.delete(group)) events.push({ type: 'cooldown', group, active: false, source });
      });
    }

    if (action.hits.length)
      for (const effect of model.afterHits?.(action, state) ?? []) {
        if (effect.type === 'debuff') {
          events.push({ ...effect, target, refresh: debuffs.has(effect.source) });
          debuffs.add(effect.source);
        } else if (effect.type === 'heal') {
          if (hp) {
            const amount = (hp.max - hp.current) * effect.missingHpRatio;
            hp.current += amount;
            events.push({ ...effect, amount });
          } else events.push(effect);
        } else if (effect.type === 'additionalDamage') {
          events.push({ ...effect, target, damageIds: [...action.hits] });
        } else if (effect.type === 'energy') {
          cooldowns.add(effect.cooldown);
          events.push({ type: 'cooldown', group: effect.cooldown, active: true, source: effect.source });
          recover('resonance', effect.amount * 100, events);
        }
      }
    state.previous = action.id;
    steps.push({ ...command });
    return { ok: true as const, action: action.id, events, ...dependency };
  }

  function assume(change: Assumption) {
    const events: BattleEvent[] = [];
    if (change.type === 'lethalHit') {
      const guard = model.deathProtection;
      if (!state.active) return { ok: false as const, reason: { type: 'off_field' } as const };
      if (!guard || !passives.has(guard.source))
        return { ok: false as const, reason: { type: 'no_protection' } as const };
      const { source, ratio, seconds, cooldown } = guard;
      if (cooldowns.has(source)) return { ok: false as const, reason: { type: 'cooldown', group: source } as const };
      if (!hp || !Number.isFinite(change.remainingHp) || change.remainingHp <= 0 || change.remainingHp > hp.current)
        return { ok: false as const, reason: { type: 'invalid_hp' } as const };
      hp.current = change.remainingHp;
      const attack = support.currentAttack();
      states.add(source);
      cooldowns.add(source);
      events.push(
        { type: 'shield', source, seconds, ratio, amount: attack === undefined ? undefined : attack * ratio },
        { type: 'cooldown', group: source, active: true, seconds: cooldown },
      );
    } else if (change.type === 'dodgeSuccess') {
      if (!state.active) return { ok: false as const, reason: { type: 'off_field' } as const };
      state.previous = 'dodgeSuccess';
      events.push({ type: 'dodgeSuccess' });
    } else if (change.type === 'cooldownReady') {
      if (!gear.recharge(change.group) && !cooldowns.delete(change.group))
        return { ok: false as const, reason: { type: 'not_on_cooldown' } as const };
      events.push({ type: 'cooldown', group: change.group, active: false });
    } else {
      if (
        !states.delete(change.state) &&
        !debuffs.delete(change.state) &&
        !support.expire(change.state) &&
        !gear.expire(change.state)
      )
        return { ok: false as const, reason: { type: 'inactive_state' } as const };
      events.push({ type: 'state', state: change.state, active: false });
      const resource = model.exhaustOnExpiry?.[change.state];
      if (resource) {
        state.previous = undefined;
        const before = resources[resource];
        const after: Resource = { value: 0, max: before.max, confidence: 'confirmed' };
        guaranteed[resource] = 0;
        resources[resource] = after;
        events.push({
          type: 'resource',
          resource,
          confidence: before.confidence,
          amount: -before.value,
          before: { ...before },
          after: { ...after },
        });
      }
    }
    steps.push({ ...change });
    return { ok: true as const, events };
  }

  function run(commands: readonly Command[]) {
    const events: BattleEvent[][] = [];
    for (const [index, command] of commands.entries()) {
      const result = command.type === 'execute' || command.type === 'input' ? cast(command) : assume(command);
      if (!result.ok)
        return {
          ...result,
          estimatedResource: 'estimatedResource' in result ? result.estimatedResource : undefined,
          step: index + 1,
          state: observe(),
          events,
          estimates: estimates.summary(),
        };
      events.push(result.events);
    }
    return { ok: true as const, state: observe(), events, estimates: estimates.summary() };
  }

  return {
    estimateCatalog: estimates.catalog,
    observe,
    record,
    run,
    input: (input: Input) => cast({ type: 'input', input }),
    execute: (action: string) => cast({ type: 'execute', action }),
    assumeDodgeSuccess: () => assume({ type: 'dodgeSuccess' }),
    assumeStateExpired: (state: string) => assume({ type: 'stateExpired', state }),
    assumeCooldownReady: (group: string) => assume({ type: 'cooldownReady', group }),
  };
}
