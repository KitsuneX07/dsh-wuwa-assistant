import { startBattle, type TeamHooks } from './battle.ts';
import { resolveUnisonBonus, unisonRules } from './unison.ts';
import { createTarget } from './target.ts';
import type { ActiveBuff, Buff, OutroRelay } from './support.ts';
import {
  resolveTuning,
  isPeriodicStatus,
  isSkillAction,
  isTargetCondition,
  modifierApplies,
  targetConditionMet,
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
  hitIndex?: number;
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
  beforeMax?: number;
  afterMax?: number;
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
              ...(event.hitIndex === undefined ? {} : { hitIndex: event.hitIndex }),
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
              ...(event.before.max !== event.after.max && { beforeMax: event.before.max, afterMax: event.after.max }),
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
  let afterEntry: (() => void) | undefined;
  const shared: TeamStep[] = [];
  // Keep each observer's attack immediately after its triggering cast or status hit.
  const reactionsAfter = new WeakMap<BattleEvent, TeamStep[]>();
  // Each completed segment reacts once, before the next cast in the same replay step.
  const processedPrefix = new WeakMap<BattleEvent[], number>();
  const ranks = new Set(members.flatMap(m => (m.targetRank === undefined ? [] : [m.targetRank])));
  if (ranks.size > 1) throw new RangeError('invalid_target_rank');
  const [targetRank] = ranks;
  const maxHp = new Set(members.flatMap(m => (m.targetMaxHp === undefined ? [] : [m.targetMaxHp])));
  const ratios = new Set(members.flatMap(m => (m.targetHpRatio === undefined ? [] : [m.targetHpRatio])));
  if (maxHp.size > 1 || ratios.size > 1) throw new RangeError('invalid_target_hp');
  const [targetMaxHp] = maxHp;
  const [targetHpRatio] = ratios;
  const roster = members.map(member => lookup(member.character));
  const unison = unisonRules(roster.map(({ model }, i) => ({ model, options: members[i] })));
  let responding: number | undefined;
  const observesTarget = roster.some(unit => unit.model.onTargetEvent || unit.model.targetCooldownGroups);
  const biteOwner = roster.find(unit => unit.model.glacioBite)?.model.id;
  const electroOwners = roster.filter(unit => unit.model.electroFlare).map(unit => unit.model.id);
  const fusionOwners = roster.filter(unit => unit.model.fusionBurst).map(unit => unit.model.id);
  const glacioObservers = roster.filter(unit => unit.model.onActiveAllyGlacio).map(unit => unit.model.id);
  const creditFusionDefeat = roster.some(
    ({ model }, i) =>
      model.fusionDefeatMode !== undefined &&
      model.fusionDefeatMode === (members[i].resonanceMode ?? model.resonanceModes?.[0]),
  );
  const tuneObservers = roster.filter(unit => unit.model.onPartyTuneEvent).map(unit => unit.model.id);
  const relays = new Map<number, OutroRelay & { holder: number }>();
  const statusObservers = roster.filter(unit => unit.model.onPartyStatus).map(unit => unit.model.id);
  const partyElements = roster.flatMap(unit => (unit.element ? [unit.element] : []));
  function share(source: number, amount: number, label: string, confidence?: Confidence) {
    for (const [character, unit] of party) {
      if (character === source) continue;
      const events = unit.energy.receive?.(amount / 2, label, source, confidence);
      if (events) shared.push({ character, events });
    }
  }
  const targetStates = [...new Set(members.flatMap(member => member.targetStates ?? []))];
  if (members.filter(m => m.emberStacks !== undefined).length > 1) throw new RangeError('invalid_ember_stacks');
  if (targetStates.some(name => !isTargetCondition(name))) throw new RangeError('invalid_target_state');
  const enemy = createTarget(
    'enemy',
    targetStates,
    roster.map((unit, i) => resolveTuning(unit.model, members[i].resonanceMode)),
    biteOwner !== undefined,
  );
  const party = new Map(
    members.map(({ energyRegen = 1, ...options }, index) => {
      const id = options.character;
      const { model, element } = roster[index];
      if (!Number.isFinite(energyRegen) || energyRegen <= 0) throw new RangeError('invalid_efficiency');
      const energy: TeamHooks = {
        enemy,
        creditFusionDefeat,
        creditGlacioDefeat: () => [...party.values()].some(unit => unit.battle.creditGlacioDefeat()),
        activeAllyGlacio(after) {
          const reactions: TeamStep[] = [];
          for (const owner of glacioObservers) {
            if (owner === id) continue;
            const start = shared.length;
            const events = get(owner).battle.receiveActiveAllyGlacio(id);
            if (events.length) reactions.push({ character: owner, events }, ...shared.splice(start));
          }
          // Include earlier observer events (e.g. interval readiness) before the new costs and cooldown.
          if (reactions.length) reactionsAfter.set(after, [...shared.splice(0), ...reactions]);
        },
        unisonRules: unison,
        respondingToUnison: () => responding === id,
        closeAllyWindows(key) {
          for (const [owner, unit] of party) {
            if (owner === id) continue;
            const events: BattleEvent[] = [];
            if (unit.battle.closeEquipmentWindow(key, events)) shared.push({ character: owner, events });
          }
        },
        partyUnison(event) {
          for (const [owner, unit] of party) {
            if (owner === id || !unit.battle.observesUnison) continue;
            const events: BattleEvent[] = [];
            unit.battle.receiveUnison(event, events);
            if (events.length) shared.push({ character: owner, events });
          }
        },
        partyElements,
        members: members.map(m => m.character),
        activeId: () => active,
        hasState: name => [...party.values()].some(unit => unit.battle.hasState(name)),
        entry(after) {
          const reactions: TeamStep[] = [];
          for (const [owner, unit] of party) {
            if (owner === id) continue;
            const events = unit.battle.enterMember(id);
            if (events.length) reactions.push({ character: owner, events });
          }
          if (reactions.length) reactionsAfter.set(after, reactions);
        },
        partyStatus: statusObservers.length
          ? event =>
              statusObservers.flatMap(owner => (owner === id ? [] : (get(owner).battle.statusEffect(event) ?? [])))
          : undefined,
        relay(effect, events) {
          relays.set(id, { ...effect, holder: active });
          events.push({ type: 'outroRelay', source: effect.source, holder: active });
        },
        endRelay(name) {
          if (relays.get(id)?.untilState === name) relays.delete(id);
        },
        targetEvent: observesTarget
          ? event => {
              let reacted = false;
              for (const [owner, unit] of party) {
                if (
                  owner === id ||
                  !(unit.model.onTargetEvent || (event.type === 'defeat' && unit.model.targetCooldownGroups))
                )
                  continue;
                const events: BattleEvent[] = [];
                if (unit.battle.receiveTargetEvent(event, events)) reacted = true;
                if (events.length) shared.push({ character: owner, events });
              }
              return reacted;
            }
          : undefined,
        statusDamage(event) {
          const events: BattleEvent[] = [];
          get(event.source).battle.receiveStatusDamage(event, events);
          if (events.length) shared.push({ character: event.source, events });
        },
        allyCast(cast, after) {
          const reactions: TeamStep[] = [];
          for (const [owner, unit] of party) {
            if (owner === id || !unit.model.onAllyCast) continue;
            const start = shared.length;
            const events = unit.battle.receiveAllyCast(cast);
            if (events.length) reactions.push({ character: owner, events }, ...shared.splice(start));
          }
          if (reactions.length) reactionsAfter.set(after, [...(reactionsAfter.get(after) ?? []), ...reactions]);
        },
        allyHitEscape(reaction) {
          for (const [owner, unit] of party) {
            if (owner === id || !unit.model.onHitEscape) continue;
            const events: BattleEvent[] = [];
            const result = unit.battle.consumeHitEscape(events, reaction);
            if (!result) continue;
            if (events.length) shared.push({ character: owner, events });
            return result;
          }
        },
        partyCast(action, castInput) {
          const grants = [];
          for (const [owner, unit] of party) {
            if (owner === id || !unit.model.onPartyCast) continue;
            const grant = unit.battle.castGrant(id, action, castInput);
            if (grant) grants.push(grant);
          }
          return grants;
        },
        shieldAllies(shield) {
          for (const [owner, unit] of party) {
            if (owner === id) continue;
            const events: BattleEvent[] = [];
            unit.battle.receiveShield(shield, events, id);
            shared.push({ character: owner, events });
          }
        },
        shieldReceived(shield, after) {
          const reactions: TeamStep[] = [];
          for (const [owner, unit] of party) {
            if (owner === id || !unit.model.onShieldReceived) continue;
            const events: BattleEvent[] = [];
            unit.battle.observeShield(shield, events);
            if (events.length) reactions.push({ character: owner, events });
          }
          if (reactions.length) reactionsAfter.set(after, [...(reactionsAfter.get(after) ?? []), ...reactions]);
        },
        partyShield(shield) {
          const grants = [];
          for (const [owner, unit] of party) {
            if (owner === id || !unit.model.onPartyShield) continue;
            const grant = unit.battle.shieldGrant(shield);
            if (grant) grants.push(grant);
          }
          return grants;
        },
        activeStaminaGain(amount) {
          const events: BattleEvent[] = [];
          get(active).battle.receiveStamina(amount, events);
          if (events.length) shared.push({ character: active, events });
        },
        transferAllyStrain(event) {
          for (const [owner, unit] of party) {
            if (owner === id || !unit.model.tuning) continue;
            const events: BattleEvent[] = [];
            unit.battle.transferStrain(event, events);
            if (events.length) shared.push({ character: owner, events });
          }
        },
        partyTuneEvent(event) {
          if (event.type === 'shift') {
            for (const entry of get(event.origin).received.values()) {
              const upgrade = entry.effect.onTuneShift;
              if (upgrade?.shift === event.shift) entry.effect = { ...entry.effect, value: upgrade.value };
            }
          }
          const buffs: Buff[] = [];
          if (event.type === 'shift') {
            for (const [owner, unit] of party)
              if (owner !== id && unit.equipment) buffs.push(...unit.battle.equipmentStatusBuffs(event.shift));
          }
          for (const owner of tuneObservers) {
            if (owner === id) continue;
            const events: BattleEvent[] = [];
            buffs.push(...get(owner).battle.receiveTuneEvent(event, events));
            if (events.length) shared.push({ character: owner, events });
          }
          return buffs;
        },
        allyGlacioBite:
          biteOwner !== undefined && biteOwner !== id ? () => get(biteOwner).battle.glacioBite(id) : undefined,
        activeStatusBuffs: stat => get(active).battle.activeStatusBuffs(stat),
        allyElectroRule: electroOwners.length
          ? () => {
              for (const owner of electroOwners) {
                if (owner === id) continue;
                const rule = get(owner).battle.electroRule();
                if (rule) return rule;
              }
            }
          : undefined,
        convertAllyBurst: electroOwners.length
          ? (origin, added) => {
              for (const owner of electroOwners) {
                if (owner === id) continue;
                const events: BattleEvent[] = [];
                get(owner).battle.convertBurst(origin, added, events);
                if (events.length) shared.push({ character: owner, events });
              }
            }
          : undefined,
        refillAllyElectro: electroOwners.length
          ? () => {
              for (const owner of electroOwners) {
                if (owner === id) continue;
                const events: BattleEvent[] = [];
                get(owner).battle.refillElectro(events);
                if (events.length) shared.push({ character: owner, events });
              }
            }
          : undefined,
        allyFusionRule() {
          for (const owner of fusionOwners) {
            if (owner === id) continue;
            const rule = get(owner).battle.fusionRule();
            if (rule) return rule;
          }
        },
        refillAllyFusion() {
          for (const owner of fusionOwners) {
            if (owner === id) continue;
            const events: BattleEvent[] = [];
            get(owner).battle.refillFusion(events);
            if (events.length) shared.push({ character: owner, events });
          }
        },
        statusApplied(application, traceEvents) {
          const received = get(application.origin).received;
          for (const [key, { owner, effect }] of received) {
            const { onStatusApplied, ...waiting } = effect;
            if (!onStatusApplied) continue;
            received.delete(key);
            const grant = { ...waiting, ...onStatusApplied };
            const next = `${grant.source}/${grant.stat}`;
            const refresh = received.has(next);
            received.set(next, { owner, effect: grant });
            traceEvents.push(
              { type: 'state', state: waiting.source, active: false },
              { ...grant, type: 'buff', scope: 'recipient', recipient: application.origin, refresh },
            );
          }
          const after = traceEvents[traceEvents.length - 1];
          const buffs: Buff[] = [];
          for (const [character, unit] of party) {
            if (character === id) continue;
            buffs.push(...unit.battle.equipmentStatusBuffs(application.status));
            if (!unit.model.onPartyStatusApplied) continue;
            const events: BattleEvent[] = [];
            const start = shared.length;
            buffs.push(...unit.battle.receiveStatus(application, events));
            if (events.some(e => e.type === 'hit')) {
              reactionsAfter.set(after, [
                ...(reactionsAfter.get(after) ?? []),
                { character, events },
                ...shared.splice(start),
              ]);
            } else if (events.length) shared.push({ character, events });
          }
          return buffs;
        },
        convertFrazzle() {
          for (const [character, unit] of party) {
            if (!unit.model.frazzleConversion) continue;
            const events = unit.battle.convertFrazzle();
            if (events.length) shared.push({ character, events });
            break;
          }
        },
        automaticCast(command, events, land) {
          processEvents(id, command, events);
          const timed = events.some(e => e.type === 'cast' && e.hitTiming);
          afterEntry = () => processEvents(id, command, land(), timed);
        },
        beforeContinuation(command, events, root = events) {
          processEvents(id, command, events);
          processedPrefix.set(root, (processedPrefix.get(root) ?? 0) + events.length);
        },
        activeHp: () => get(active).battle.currentHp(),
        checkAllyHpTriggers: () => {
          for (const [owner, unit] of party) {
            if (owner === id) continue;
            const events = unit.battle.checkActiveHp();
            if (events.length) shared.push({ character: owner, events });
          }
        },
        efficiency: energyRegen,
        uniqueBuffs: () => teamBuffs(id).filter(buff => buff.uniqueTeam),
        energyBuffs: () => teamBuffs(id).reduce((sum, buff) => sum + (buff.stat === 'energyRegen' ? buff.value : 0), 0),
        healingTargets: target => {
          const members = typeof target === 'number' ? [target] : target === 'active' ? [active] : [...party.keys()];
          const targets = members.map(character => {
            const { battle } = get(character);
            return { character, hp: battle.currentHp(), receive: battle.receiveHealing };
          });
          if (target !== 'lowest') return targets;
          const ratio = ({ hp }: (typeof targets)[number]) => (hp ? hp.current / hp.max : Infinity);
          return targets
            .filter(t => t.hp && t.hp.current > 0)
            .sort((a, b) => ratio(a) - ratio(b))
            .slice(0, 1);
        },
        supportModifiers: () => [
          ...teamBuffs(id).filter(buff => buff.stat !== 'energyRegen' && !buff.uniqueTeam && !buff.coordinatedOnly),
          ...receivedEffects(id).filter(effect => !effect.damageType),
        ],
        hitModifiers: type => hitModifiers(id, type),
        prepareAllyProtection(trigger) {
          for (const [owner, unit] of party) {
            if (owner === id || !unit.model.onProtectionTrigger) continue;
            const apply = unit.battle.prepareProtection(trigger);
            if (!apply) continue;
            return () => {
              const events: BattleEvent[] = [];
              apply(events);
              if (events.length) shared.push({ character: owner, events });
            };
          }
        },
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
        activeDamage: triggerEcho => {
          for (const [owner, unit] of party) {
            if (owner === id || !(unit.model.onActiveDamage || (triggerEcho && unit.equipment?.echo?.activeDamageHit)))
              continue;
            const events = unit.battle.receiveActiveDamage(id, [], triggerEcho);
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
            if (owner === id) continue;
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
          received: new Map<string, { owner: number; effect: Transfer }>(),
          battle: startBattle(
            model,
            {
              ...options,
              ...(targetMaxHp !== undefined && { targetMaxHp }),
              ...(targetHpRatio !== undefined && { targetHpRatio }),
              ...(targetRank && { targetRank }),
              active: id === active,
              ...(targetStates.length ? { targetStates } : {}),
            },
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
  function receivedEffects(id: number, includeWaiting = false) {
    const { battle, received } = get(id);
    return [...received.values()].flatMap(({ effect }) => {
      if (!includeWaiting && effect.onStatusApplied) return [];
      const current = resolveUnisonBonus(effect, battle.currentUnisonStacks(), includeWaiting);
      return current ? [current] : [];
    });
  }
  function observe(id: number) {
    const pending = [...relays].flatMap(([owner, relay]) =>
      relay.holder === id ? [{ owner, source: relay.source, untilState: relay.untilState }] : [],
    );
    const effects = [...coordinated].flatMap(([owner, { recipient, ...effect }]) =>
      recipient === id ? [{ owner, ...effect }] : [],
    );
    return {
      ...get(id).battle.observe(),
      received: structuredClone(receivedEffects(id, true)),
      ...(pending.length && { outroRelays: pending }),
      ...(effects.length > 0 && { coordinatedOutro: effects[0] }),
      ...(effects.length > 1 && { coordinatedOutros: effects }),
    };
  }
  const trace: TeamStep[] = [];
  for (const [owner, unit] of party) {
    if (!unit.model.initialBuffs) continue;
    const events = unit.battle.record().openingEvents;
    if (events?.length) record(owner, events);
  }
  for (const owner of electroOwners) {
    const events: BattleEvent[] = [];
    get(owner).battle.refillElectro(events);
    if (events.length) record(owner, events);
  }
  for (const owner of fusionOwners) {
    const events: BattleEvent[] = [];
    get(owner).battle.refillFusion(events);
    if (events.length) record(owner, events);
  }
  function record(id: number, events: BattleEvent[], offset?: number) {
    if (offset !== undefined) for (const entry of shared) for (const event of entry.events) event.offsetMs = offset;
    appendTrace(id, events);
    for (const step of shared.splice(0)) appendTrace(step.character, step.events);
  }
  function appendTrace(id: number, events: BattleEvent[]) {
    // A detonation can belong to a different member. Keep its position before stack consumption.
    const copy = structuredClone(events);
    let start = 0;
    for (const [i, event] of copy.entries()) {
      if ((event.type === 'erosionDamage' || event.type === 'glacioChafeDamage') && event.source !== id) {
        if (start < i) trace.push({ character: id, events: copy.slice(start, i) });
        trace.push({ character: event.source, events: [event] });
        start = i + 1;
      }
      const reactions = reactionsAfter.get(events[i]);
      if (reactions) {
        if (start <= i) trace.push({ character: id, events: copy.slice(start, i + 1) });
        for (const step of reactions) {
          if (event.offsetMs !== undefined) for (const e of step.events) e.offsetMs = event.offsetMs;
          appendTrace(step.character, step.events);
        }
        start = i + 1;
      }
    }
    if (!start || start < copy.length) trace.push({ character: id, events: start ? copy.slice(start) : copy });
  }
  // Reactions do not dispatch new triggers. Snapshot the triggering hit first, so that
  // team buffs gained here only apply to subsequent hits.
  function react(id: number, trigger: CoordinatedTrigger, critical?: boolean, elapsed = 0, offset?: number) {
    if (get(active).battle.timeStop()) return;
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
    if (command.type === 'periodicTick' && isPeriodicStatus(command.state)) id = enemy.owner(command.state) ?? id;
    const unit = get(id);
    const stop = get(active).battle.timeStop();
    if (stop && id !== active) return { ok: false as const, reason: { type: 'pending_state', state: stop } as const };
    const result = unit.battle.run([command]);
    if (!result.ok) return { ok: false as const, reason: result.reason };
    const events = result.events[0];
    const start = processedPrefix.get(events) ?? 0;
    if (!start || start < events.length) processEvents(id, command, start ? events.slice(start) : events);
    const finisher = unit.model.dismissAlliesOnFinish;
    if (finisher && events.some(event => event.type === 'cast' && event.action === finisher)) {
      for (const [owner, ally] of party) {
        if (owner === id) continue;
        const dismissed = ally.battle.dismissPresence();
        if (dismissed.length) record(owner, dismissed);
      }
    }
    return { ok: true as const, events };
  }
  function processEvents(id: number, command: Command, events: BattleEvent[], timed = false) {
    const unit = get(id);
    for (const event of events) {
      if (event.type === 'buff' && event.scope === 'recipient') {
        event.recipient = active;
        if (id !== active) {
          const received = get(active).received;
          const key = `${event.source}/${event.stat}`;
          event.refresh = received.has(key);
          received.set(key, { owner: id, effect: event });
        }
      }
      if (event.type === 'revival') {
        const recipient = get(event.character);
        const hp = recipient.battle.observe().hp;
        if (hp) recipient.battle.receiveHealing(hp.max);
      }
    }
    const cast = events.find(event => event.type === 'cast');
    if (!timed && !cast?.hitTiming) {
      record(id, events);
      const critical = 'coordinatedCrit' in command ? command.coordinatedCrit : undefined;
      const skill =
        cast &&
        !cast.preparation &&
        unit.model.actions.some(action => action.id === cast.action && isSkillAction(action, cast.castInput));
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
    const tuneBreak = events.find(e => e.type === 'tuneBreak');
    if (tuneBreak) {
      for (const [owner, unit] of party)
        if (owner !== id) {
          const follow = unit.battle.receiveTuneBreak(tuneBreak);
          if (follow.length) record(owner, follow);
        }
    }
  }
  function teamBuffs(id: number) {
    const buffs = [...party].flatMap(([owner, unit]) =>
      unit.battle
        .activeBuffs()
        .filter(
          b =>
            (owner !== id || b.uniqueTeam) &&
            (!b.characters || b.characters.includes(id)) &&
            (!b.targetState || targetConditionMet(b.targetState, enemy.conditions)) &&
            (b.scope === 'team' ||
              (b.scope === 'allies' && owner !== id) ||
              (b.scope === 'active' && id === active) ||
              (b.scope === 'activeAllies' && owner !== id && id === active)),
        )
        .map(b => (b.recipientUnison ? resolveUnisonBonus(b, get(id).battle.currentUnisonStacks()) : b))
        .filter(b => b !== undefined),
    );
    const unique = new Map<string, ActiveBuff>();
    for (const buff of buffs) {
      if (!buff.uniqueTeam) continue;
      const key = `${buff.source}/${buff.stat}`;
      if ((unique.get(key)?.value ?? -Infinity) < buff.value) unique.set(key, buff);
    }
    return [...buffs.filter(buff => !buff.uniqueTeam), ...unique.values()];
  }
  // Read at hit emission. An incoming hit can end an ally's buff partway through an action.
  function hitModifiers(id: number, type: DamageCategory) {
    const buffs = teamBuffs(id);
    return [
      ...buffs.filter(buff => buff.stat !== 'energyRegen' && !buff.uniqueTeam && modifierApplies(buff.stat, type)),
      ...receivedEffects(id)
        .filter(effect => (!effect.damageType || effect.damageType === type) && modifierApplies(effect.stat, type))
        .map(effect => ({ ...effect })),
    ];
  }
  // An exit marked as the handover performs the outro; any other exit leaves the field plainly. The axis names one.
  function exitAction(id: number, mode: SwapMode) {
    const exits = get(id).model.actions.filter(action => action.input === 'swapOut');
    const candidates = exits.filter(action => (mode === 'intro') === (action.handover === true));
    const state = observe(id);
    const preferred = candidates.find(action => action.id === state.inputs.swapOut);
    if (mode === 'normal' || (preferred && state.actions[preferred.id] === null)) return preferred ?? candidates[0];
    // Keep a blocked candidate so swap can report its reason without mutating the party.
    return candidates.find(action => state.actions[action.id] === null) ?? preferred ?? candidates[0];
  }
  function swap(to: number, mode: SwapMode, entryAction?: string) {
    // Callers reach this from plain JavaScript too: an unknown or missing mode is refused, never read as normal.
    if (mode !== 'normal' && mode !== 'intro')
      return { ok: false as const, reason: { type: 'invalid_mode', mode } as const };
    if (to === active || !party.has(to)) return { ok: false as const, reason: { type: 'invalid_swap' } as const };
    if (mode === 'intro' && get(active).battle.hasState('同奏')) responding = to;
    try {
      return handover(to, mode, entryAction);
    } finally {
      responding = undefined;
    }
  }
  function handover(to: number, mode: SwapMode, entryAction?: string) {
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
    const exitCommand = { type: 'execute', action: exit.id } as const;
    const exitResult = perform(active, exitCommand);
    if (!exitResult.ok) return exitResult;
    for (const [owner, unit] of party) {
      if (owner === active || !unit.model.onAllySwapOut) continue;
      const events = unit.battle.receiveAllySwapOut(active);
      if (events.length) record(owner, events);
    }
    for (const [key, { owner, effect }] of from.received) {
      if (mode === 'intro' && effect.onHandoverGains?.length)
        record(owner, get(owner).battle.receiveHandoverGains(effect.source, effect.onHandoverGains, active));
      if (effect.untilSwap) from.received.delete(key);
    }
    if (mode === 'intro') {
      for (const [owner, relay] of relays) {
        if (relay.holder !== active) continue;
        relays.delete(owner);
        if (!get(owner).battle.hasState(relay.untilState)) continue;
        record(owner, [{ type: 'outroRelay', source: relay.source, holder: active, recipient: to }]);
        record(to, get(to).battle.receiveRelay(relay.grant));
      }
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
        ...exitResult.events.flatMap(event => (event.type === 'equipmentTransfer' ? [event.effect] : [])),
        from.equipment?.sonata?.transfer,
        from.equipment?.weapon?.transfer,
        echoReady ? echo?.transfer : undefined,
      ])
        if (effect && (effect.handoverAction === undefined || effect.handoverAction === exit.id)) {
          if (effect.resonanceMode !== undefined && effect.resonanceMode !== from.battle.resonanceMode) continue;
          const { recipientTuneBoost, ...grant } = effect;
          if (recipientTuneBoost) {
            const { perPoint, cap } = recipientTuneBoost;
            grant.value += Math.min(cap, get(to).battle.currentTuneBoost() * perPoint);
          }
          get(to).received.set(`${effect.source}/${effect.stat}`, { owner: active, effect: grant });
        }
    }
    active = to;
    if (mode === 'intro') {
      if (from.model.onHandover) {
        const events = from.battle.resolveHandover(exit.id);
        if (events.length) processEvents(from.model.id, exitCommand, events);
      }
      for (const [owner, unit] of party) {
        if (owner !== to && unit.model.onPartyIntro) perform(owner, { type: 'partyIntro' });
      }
    }
    const result = perform(
      to,
      entryAction === undefined ? { type: 'input', input } : { type: 'execute', action: entryAction },
    );
    const land = afterEntry;
    afterEntry = undefined;
    land?.();
    return result;
  }
  function act(command: Command) {
    if (command.type === 'defeat' && command.origin !== undefined) {
      if (!party.has(command.origin) || command.cause !== undefined)
        return { ok: false as const, reason: { type: 'not_applicable' } as const };
      return perform(command.origin, command);
    }
    if (command.type === 'combatState') {
      const stop = get(active).battle.timeStop();
      if (stop) return { ok: false as const, reason: { type: 'pending_state', state: stop } as const };
      const events: BattleEvent[] = [];
      for (const [owner, unit] of party) {
        const changes = unit.battle.receiveCombatState(command.inCombat);
        if (!changes.length) continue;
        record(owner, changes);
        events.push(...changes);
      }
      return events.length
        ? { ok: true as const, events }
        : { ok: false as const, reason: { type: 'not_applicable' } as const };
    }
    if (command.type === 'partyIntro') return { ok: false as const, reason: { type: 'use_swap' } as const };
    if ((command.type === 'periodicTick' || command.type === 'stateExpired') && command.state !== undefined) {
      const state = command.state;
      const fields = [...party].filter(
        ([, unit]) =>
          (unit.equipment?.echo?.castPeriodic?.state === state ||
            unit.equipment?.echo?.activeDamageHit?.state === state) &&
          unit.battle.observe().states.includes(state),
      );
      // With two identical fields the caller must explicitly select the owner via tick or expire.
      if (fields.length > 1) return { ok: false as const, reason: { type: 'not_applicable' } as const };
      if (fields.length) return perform(fields[0][0], command);
    }
    if (command.type === 'stateExpired') return expire(active, command.state);
    if (command.type === 'pickup') {
      const owner = [...party].find(
        ([, unit]) =>
          (unit.model.pickup || unit.equipment?.echo?.pickup === command.state) &&
          unit.battle.observe().states.includes(command.state),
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
    const stop = get(active).battle.timeStop();
    if (stop) return perform(id, { type: 'stateExpired', state });
    if (enemy.conditions.has(state) || enemy.hasWindow(state)) return perform(id, { type: 'stateExpired', state });
    for (const [owner, follow] of coordinated) {
      if (follow.recipient !== id || follow.source !== state) continue;
      coordinated.delete(owner);
      const events: BattleEvent[] = [{ type: 'state', state, active: false }];
      trace.push({ character: id, events });
      return { ok: true as const, events };
    }
    const received = get(id).received;
    const expired = [...received].filter(([, { effect }]) => effect.source === state);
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
