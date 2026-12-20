import type { Buff, Healing, HealingStats, Support, FollowUp, CoordinatedAttack } from './support.ts';
import type { Equipment } from './equipment.ts';
/** Target-side conditions the equipment layer can reference explicitly. */
export const FRAZZLE = '光噪效应';
export const TARGET_CONDITIONS = ['集谐·干涉', '异常效应', FRAZZLE] as const;
export function isTargetCondition(state: string) {
  return (TARGET_CONDITIONS as readonly string[]).includes(state);
}
const TARGET_IMPLICATIONS: Record<string, readonly string[]> = {
  异常效应: ['光噪效应'],
};
/** A required target condition also matches conditions that imply it (光噪效应 implies 异常效应). */
export function targetConditionMet(required: string, active: ReadonlySet<string>) {
  if (active.has(required)) return true;
  return (TARGET_IMPLICATIONS[required] ?? []).some(state => active.has(state));
}

export type Input =
  | 'basicAttack'
  | 'resonanceSkill'
  | 'heavyAttack'
  | 'liberation'
  | 'dodge'
  | 'jump'
  | 'land'
  | 'swapIn'
  | 'swapOut'
  | 'intro';
export interface BattleOptions {
  character: number;
  /** Used when more than one character contributes to a target's Spectro Frazzle. */
  level?: number;
  equipment?: Equipment;
  healingStats?: HealingStats;
  /** Static panel critical rate as a ratio, before temporary modifiers. */
  critRate?: number;
  /** Static resonance efficiency as a ratio, before temporary combat buffs. */
  energyRegen?: number;
  active?: boolean;
  sequence?: number;
  hp?: { current: number; max: number };
  passives?: readonly string[];
  states?: readonly string[];
  /** Explicit enemy conditions; existing characters do not apply these. */
  targetStates?: readonly string[];
  cooldowns?: readonly string[];
  target?: string;
  targetHpRatio?: number;
  /** Explicit stamina budget. Leave unset to exclude stamina checks. */
  stamina?: number;
  resources?: Record<string, number>;
}

export type Confidence = 'confirmed' | 'estimated';
export interface Resource {
  value: number;
  max: number;
  confidence: Confidence;
}
/**
 * How a resource change came about.
 * `hit` gains scale with energy regen, `fixed` gains do not, `gain` is a declared circuit gain,
 * `cost` is a deduction and `state` is an expiry-driven change.
 */
export type ResourceKind = 'hit' | 'fixed' | 'gain' | 'cost' | 'state';
export type Inputs = Record<Exclude<Input, 'land'>, string> & {
  land?: string;
};

export interface Gain {
  resource: string;
  amount: number;
  estimate?: {
    source: string;
    /** This estimate may be lower than the actual gain, including a provisional zero. */
    mayBeHigher?: boolean;
    /** The alternative to this gain would consume the entire existing gauge. */
    mayConsumeAll?: boolean;
    method:
      | 'subtract_followups'
      | 'split_combo_total'
      | 'similar_basic'
      | 'similar_heavy'
      | 'provisional_circuit'
      | 'yinlin_counter'
      | 'gauge_reading'
      | 'encore_gauge'
      | 'baizhi_nonbasic'
      | 'shorekeeper_swap'
      | 'shorekeeper_full_plunge'
      | 'camellya_pollen';
  };
}

export type Blocked =
  | { type: 'invalid_hit_timing' }
  | { type: 'off_field' | 'already_active' }
  | { type: 'not_applicable' }
  | { type: 'airborne' | 'grounded' }
  | { type: 'cooldown'; group: string }
  | { type: 'pending_state'; state: string }
  | { type: 'unknown_action' }
  | { type: 'unknown_target_state'; state: string }
  | { type: 'replaced'; by: string }
  | { type: 'insufficient_resource'; resource: string; current: number; required: number };

export interface State {
  readonly frazzleStacks: number;
  readonly critRate: number;
  readonly hpRatio?: number;
  readonly energyRegen?: number;
  targetHpRatio?: number;
  sequence: number;
  active: boolean;
  previous?: string;
  passives: ReadonlySet<string>;
  cooldowns: ReadonlySet<string>;
  debuffs: ReadonlySet<string>;
  states: ReadonlySet<string>;
  resources: Record<string, Resource>;
}

export interface HitTiming {
  offsetsMs: readonly number[];
  confidence: Confidence | 'provided';
  source?: string;
  gapMs?: number;
}

export type Element = 'fusion' | 'electro' | 'aero' | 'glacio' | 'spectro' | 'havoc';
export interface PartyDamage {
  origin: number;
  element: Element;
  coordinated: boolean;
}

export interface ActionBase {
  id: string;
  input: Input;
  outro?: {
    node: number;
    count: number;
    attackMultiplier: number;
    damageId?: number;
    extraHit?: { attackMultiplier: number; damageId: number };
  };
  /** Dodge counter action, independent of its damage type. */
  counter?: boolean;
  /** All direct hits of this action are guaranteed critical hits. */
  critical?: boolean;
  /** This exit performs the outro handover. The axis names it; nothing about the state decides it. */
  handover?: boolean;
  swap?: 'in' | 'out';
  cooldown?: string;
  cooldownSeconds?: number;
  staminaCost?: number;
  /** Charging may continue after spending the remaining stamina. */
  staminaCostAllowExhaustion?: boolean;
  staminaPerExtraHit?: number;
  cost?: { resource: string; amount: number };
  extraCooldown?: { group: string; seconds: number };
  castEnergy?: { source: string; amount: number };
  additionalCosts?: readonly { resource: string; amount: number }[];
  modifiers?: readonly Modifier[];
  explicitVariant?: boolean;
  /** This explicit variant includes an incoming hit after its first primary hit. */
  incomingHit?: boolean;
  /** A continuation of a held skill whose cast effects have already fired. */
  continuation?: boolean;
  /** Input prepares a skill without casting it. */
  preparation?: boolean;
  selectionResource?: string;
  enter?: string;
  seconds?: number;
  consumeState?: string;
  gainOnHit?: Gain;
  gainOnHitWhile?: { state: string; gain: Gain };
  /** Deduct up to the available gauge on each hit. */
  costPerHit?: Gain;
  /** The input selects a circuit action instead of casting a resonance skill. */
  circuitCast?: boolean;
  /** Explicit circuit action spends concerto, which is otherwise outside simulation. */
  consumesConcerto?: boolean;
  gainPerHit?: Omit<Gain, 'estimate'>;
  gain?: Gain;
  extraGain?: Gain;
}
export type Action = ActionBase &
  (
    | {
        node: number;
        attribute?: 'maxHp' | 'defense';
        damageType: 'resonanceSkill' | 'heavy' | 'basic' | 'liberation' | 'intro';
        hits: readonly number[];
        hitRateBonus?: Readonly<Record<number, readonly number[]>>;
        hitTiming?: HitTiming;
        /** Number of repeated channel hits, including those already present before the finisher. */
        hold?: { min: number; max: number; damageId: number; finisherHits?: number; defaultHits?: number };
      }
    | { node?: never; damageType?: never; hits: readonly [] }
  );

export interface Modifier {
  source: string;
  stat:
    | 'electroBonus'
    | 'fusionBonus'
    | 'glacioBonus'
    | 'electroAmplification'
    | 'fusionAmplification'
    | 'glacioAmplification'
    | 'havocAmplification'
    | 'defenseIgnore'
    | 'energyRegen'
    | 'amplification'
    | 'aeroBonus'
    | 'heavyBonus'
    | 'spectroBonus'
    | 'basicBonus'
    | 'damageBonus'
    | 'attackPercent'
    | 'attackFlat'
    | 'resonanceSkillBonus'
    | 'liberationBonus'
    | 'havocBonus'
    | 'critDamage'
    | 'critRate'
    | 'havocResistance'
    | 'spectroResistance'
    | 'defPercent'
    | 'hpPercent'
    | 'healingBonus'
    | 'counterBonus';
  value: number;
}

/** The interval change applies to the next tick and never advances a clock. */
export type TargetModifier =
  | (Modifier & { stat: 'spectroResistance' | 'havocResistance' })
  | { source: string; stat: 'frazzleAmplification'; value: number; nextIntervalMultiplier?: number };

export type HitEffect =
  | { type: 'debuff'; seconds?: number; source: string; replaces?: string }
  | { type: 'heal'; source: string; missingHpRatio: number }
  | { type: 'additionalDamage'; source: string; ratio: number }
  | { type: 'energy'; source: string; amount: number; cooldown: string };

export interface Transfer extends Modifier {
  seconds: number;
  damageType?: Action['damageType'];
  untilSwap?: boolean;
}
export type CoordinatedTrigger =
  | { type: 'skillCast' }
  | { type: 'hit'; damageType: Action['damageType']; skillHit?: boolean };

/** A skill landing is distinct from an attack merely classified as skill damage. */
export function isSkillAction(action: Action) {
  return action.input === 'resonanceSkill' && !action.preparation && !action.circuitCast;
}
export interface PeriodicDamage {
  state: string;
  count: number | ((state: State) => number);
  interval?: number;
  snapshot?: boolean;
  hit(state: State): FollowUp | { source: string; node: number; outroMultiplier: number };
}
export interface CharacterModel {
  /** A one-use exploration tool granted to the next Intro recipient until expiry or exit. */
  handoverTool?: { passive: string; action: string; seconds: number; element: Element; damage: number };
  /** Observes a successful Intro by another party member. */
  onPartyIntro?(state: State): Support | undefined;
  onPartyDamage?(damage: PartyDamage, state: State): { group: string; seconds: number; gain: Gain }[];
  /** A direct hit by the active party member may arm delayed coordinated damage. */
  onActiveDamage?(state: State): Support | undefined;
  /** A named explicit tick may emit delayed damage after a qualifying active hit. */
  delayedAttack?: { state: string; tick(state: State): { hits: FollowUp[]; effect: Support } | undefined };
  /** Fixed energy credited to the next Intro recipient when this passive is unlocked. */
  handoverEnergy?: { passive: string; amount: number };
  coordinatedAttack?(trigger: CoordinatedTrigger, state: State): CoordinatedAttack | undefined;
  echoCastEnergy?: { source: string; sequence: number; amount: number; seconds: number };
  transfer?: Transfer | readonly Transfer[];
  passives: readonly string[];
  passiveCooldowns: readonly string[];
  deathProtection?: { source: string; ratio: number; seconds: number; cooldown: number };
  lowHpHealing?: { sequence: number; threshold: number; bonus: number };
  coordinatedOutro?: {
    /** Whether the outgoing hit qualifies for coordinated attack effects. */
    coordinated: boolean;
    sequenceMin?: number;
    trigger?: 'skillHit';
    /** The recipient's triggering damage category when no explicit trigger is supplied. */
    damageType?: 'heavy' | 'basic';
    /** An outgoing attack with its own category uses the regular follow-up hit path. */
    hitDamageType?: NonNullable<Action['damageType']>;
    source: string;
    seconds: number;
    cooldown: number;
    count: number;
    node: number;
    multiplier: (sequence: number) => number;
    damageId?: (sequence: number) => number;
  };
  cooldownGroups?: readonly string[];
  /** Start full. Each declared cooldown interval restores the specified amount (one by default). */
  recharges?: Record<string, { group: string; seconds: number; amount?: number }>;
  clearStatesOnEcho?: readonly string[];
  onEchoFinish?(airborne: boolean, state: State): Support | undefined;
  clearStatesOnDodgeSuccess?: readonly string[];
  onDodgeSuccess?(state: State): Support | undefined;
  onTuneBreak?(state: State): Support | undefined;
  onDamageTaken?(state: State): Support | undefined;
  damageTakenAction?(state: State): string | undefined;
  expiryAction?(name: string, state: State): string | undefined;
  /** State markers whose lifetime is controlled by another state or action. */
  derivedStates?: readonly string[];
  onExpiryEffect?(name: string, state: State): Support | undefined;
  hitRateScale?(action: Action, state: State): { multiplier: number; confidence: Confidence } | undefined;
  hitEnergyScale?(action: Action, state: State): { multiplier: number; confidence: Confidence } | undefined;
  onHit?(action: Action, state: State, index: number, costPaid?: number): Support;
  onDamage?(type: DamageCategory, state: State): Support;
  onFirstHit?(action: Action, state: State): HitEffect[];
  clearDebuffsOnExit?: readonly string[];
  stateEndCooldowns?: Record<string, { group: string; seconds: number; expiry?: { state: string; seconds: number } }>;
  onCast?(action: Action, state: State): Support;
  expiringResources?: readonly string[];
  onExpiry?(name: string, state: State): FollowUp[];
  pickup?(name: string, state: State): Support | undefined;
  allyRevival?: { source: string; sequence: number; cooldown: number };
  onPeriodicTick?(state: State): Support | undefined;
  periodicDamage?: readonly PeriodicDamage[];
  onFinish?(action: Action, state: State): Support;
  onComplete?(action: Action, state: State): FollowUp[];
  followUps?(action: Action | undefined, state: State): FollowUp[];
  afterHits?(action: Action, state: State): HitEffect[];
  id: number;
  version: string;
  dataVersion: string;
  /** Resonance energy in hundredths per damage ID. */
  hitEnergy: Record<number, number>;
  modeledSequences: readonly number[];
  resources: Record<string, number>;
  /** Sequence-dependent gauge limits override the default maximum. */
  resourceMax?(resource: string, sequence: number): number | undefined;
  actions: readonly Action[];
  validInitialState(state: State): boolean;
  modifiers?(action: Pick<Action, 'damageType' | 'node'>, state: State): Modifier[];
  exhaustOnExpiry?: Record<string, string>;
  onEnter?(name: string, state: State, reset: (group: string, source: string) => void): void;
  airborne?(state: State): boolean;
  adjustAction?(action: Action, state: State): Action;
  resolve(state: State): Inputs;
  check?(action: string, state: State): Blocked | undefined;
}

export type DamageCategory = NonNullable<Action['damageType']> | 'echo' | 'outro' | 'tool';

/** Type-specific damage bonuses only apply to their declared damage category. */
export function modifierApplies(stat: Modifier['stat'], type?: DamageCategory) {
  switch (stat) {
    case 'basicBonus':
      return type === 'basic';
    case 'heavyBonus':
      return type === 'heavy';
    case 'resonanceSkillBonus':
      return type === 'resonanceSkill';
    case 'liberationBonus':
      return type === 'liberation';
    default:
      return true;
  }
}

export type Assumption =
  | { type: 'partyIntro' }
  | { type: 'tuneBreak' }
  | { type: 'lethalHit'; remainingHp: number }
  | { type: 'dodgeSuccess' }
  | { type: 'sprint' }
  | { type: 'damageTaken' }
  | { type: 'defeat' }
  | { type: 'pickup'; state: string }
  | { type: 'allyDefeated'; character: number }
  | { type: 'periodicTick'; state?: string; coordinatedCrit?: boolean }
  | { type: 'periodicReset' }
  | { type: 'stateExpired'; state: string }
  | { type: 'cooldownReady'; group: string; count?: number }
  | { type: 'targetState'; state: string; active: boolean };
export type CastCommand = ({ type: 'execute'; action: string; holdHits?: number } | { type: 'input'; input: Input }) & {
  coordinatedCrit?: boolean;
  /** Offsets of primary hits from this cast. Only coordinated cooldowns advance. */
  hitOffsetsMs?: readonly number[];
  /** Explicit gap from the previous hit to this timed cast. */
  coordinatedGapMs?: number;
};
export type Command = Assumption | CastCommand;

export type BattleEvent = EventDetails & { offsetMs?: number };
type EventDetails =
  | {
      type: 'shield';
      source: string;
      attribute?: 'defense';
      amount?: number;
      ratio?: number;
      flat?: number;
      level?: number;
      seconds: number;
    }
  | { type: 'damageReduction'; source: string; ratio: number; recipient?: number }
  | (Buff & { type: 'buff'; refresh: boolean; recipient?: number })
  | (Omit<Healing, 'rates'> & {
      type: 'healing';
      level?: number;
      amount?: number;
      restored?: number;
      recipient?: number;
      recipients?: { character: number; restored?: number }[];
      lowBonus: number;
    })
  | {
      type: 'echoHit';
      attribute?: 'maxHp' | 'defense';
      element?: Element;
      skillLevel: number;
      source: number;
      target: string;
      action: string;
      damageId: number;
      attackMultiplier: number;
      modifiers: Modifier[];
    }
  | { type: 'equipment'; source: string; stacks: number; seconds?: number; extensionSeconds?: number; key?: string }
  | ({
      type: 'outroHit';
      damageId?: number;
      source: number;
      action: string;
      target: string;
      attackMultiplier: number;
      modifiers: Modifier[];
      snapshot?: string;
    } & (
      | { rateSource: 'description'; node: number; element?: never }
      | { rateSource: 'equipment'; node?: never; element: Element }
    ))
  | {
      type: 'coordinatedOutro';
      source: string;
      seconds: number;
      cooldown: number;
      count: number;
      damageType?: 'heavy' | 'basic';
      trigger?: 'skillHit';
      hitDamageType?: NonNullable<Action['damageType']>;
    }
  | { type: 'swap'; active: boolean }
  | { type: 'debuff'; seconds?: number; source: string; target: string; refresh: boolean }
  | { type: 'frazzle'; source: number; target: string; before: number; after: number; action: string }
  | {
      type: 'frazzleDamage';
      source: number;
      target: string;
      stacks: number;
      level?: number;
      modifiers: TargetModifier[];
      nextIntervalSeconds?: number;
    }
  | { type: 'heal'; source: string; missingHpRatio: number; amount?: number }
  | { type: 'additionalDamage'; source: string; ratio: number; target: string; damageIds: readonly number[] }
  | { type: 'toolDamage'; source: number; action: string; target: string; element: Element; amount: number }
  | { type: 'dodgeSuccess' }
  | { type: 'sprint' }
  | { type: 'damageTaken' }
  | { type: 'defeat' }
  | { type: 'pickup'; state: string }
  | { type: 'revival'; source: string; character: number; ratio: number }
  | { type: 'periodicTick' }
  | { type: 'partyIntro' }
  | { type: 'periodicReset' }
  | { type: 'tuneBreak'; source: number }
  | { type: 'stamina'; before: number; after: number }
  | {
      type: 'cast';
      action: string;
      echoCast?: true;
      estimatedResource?: string;
      hitTiming?: HitTiming;
      continuation?: boolean;
      preparation?: boolean;
    }
  | { type: 'cooldown'; group: string; active: boolean; seconds?: number; source?: string }
  | { type: 'cooldownReduction'; group: string; seconds: number; source: string }
  | { type: 'state'; state: string; active: boolean; seconds?: number }
  | {
      type: 'resource';
      resource: string;
      before: Resource;
      after: Resource;
      confidence: Confidence;
      /** Credit before the cap for gains, actual deduction for costs. */
      amount: number;
      kind: ResourceKind;
      /** `hit:<damageId>`, `echo:<name>`, `fixed:<name>`, `gain:<action>:<trigger>`, `gain:damageTaken`, `gain:dodgeSuccess`, `cost:<action>` or `state:<name>`. */
      source: string;
      /** Raw amount credited to this gauge before efficiency. */
      base?: number;
      /** Multiplier applied to `base`. Only `hit` gains carry one. */
      efficiency?: number;
      /** Declared cost of the action, whatever the gauge could pay. */
      nominal?: number;
      /** Credit discarded by the cap. */
      overflow?: number;
      /** Character whose hit produced this party resource gain. */
      origin?: number;
    }
  | ({
      type: 'hit';
      source: number;
      target: string;
      action: string;
      node: number;
      critical?: true;
      coordinated?: true;
      attribute?: 'maxHp' | 'defense';
      rateScale?: number;
      rateScaleConfidence?: Confidence;
      rateBonus?: number;
      rateBonusByLevel?: readonly number[];
      damageType: NonNullable<Action['damageType']>;
      modifiers: Modifier[];
      snapshot?: string;
    } & (
      | { damageId: number; attackMultiplier?: never }
      | { damageId?: never; attackMultiplier: number; rateSource: 'description' }
      | { damageId: number; attackMultiplier: number; rateSource: 'echo'; skillLevel: number }
    ));
