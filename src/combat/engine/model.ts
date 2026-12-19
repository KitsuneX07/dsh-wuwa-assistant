import type { Buff, Healing, HealingStats, Support, FollowUp } from './support.ts';
import type { Equipment } from './equipment.ts';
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
  equipment?: Equipment;
  healingStats?: HealingStats;
  active?: boolean;
  sequence?: number;
  hp?: { current: number; max: number };
  passives?: readonly string[];
  states?: readonly string[];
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
export type Inputs = Record<Exclude<Input, 'land'>, string> & { land?: string };

export interface Gain {
  resource: string;
  amount: number;
  estimate?: {
    source: string;
    method:
      | 'subtract_followups'
      | 'split_combo_total'
      | 'similar_basic'
      | 'similar_heavy'
      | 'provisional_circuit'
      | 'yinlin_counter';
  };
}

export type Blocked =
  | { type: 'off_field' | 'already_active' }
  | { type: 'airborne' | 'grounded' }
  | { type: 'cooldown'; group: string }
  | { type: 'pending_state'; state: string }
  | { type: 'unknown_action' }
  | { type: 'replaced'; by: string }
  | { type: 'insufficient_resource'; resource: string; current: number; required: number };

export interface State {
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

export interface ActionBase {
  id: string;
  input: Input;
  outro?: { node: number; count: number; attackMultiplier: number };
  /** This exit performs the outro handover. The axis names it; nothing about the state decides it. */
  handover?: boolean;
  swap?: 'in' | 'out';
  cooldown?: string;
  staminaCost?: number;
  cost?: { resource: string; amount: number };
  extraCooldown?: { group: string; seconds: number };
  additionalCosts?: readonly { resource: string; amount: number }[];
  modifiers?: readonly Modifier[];
  explicitVariant?: boolean;
  selectionResource?: string;
  enter?: string;
  seconds?: number;
  consumeState?: string;
  gainOnHit?: Gain;
  gainPerHit?: Omit<Gain, 'estimate'>;
  gain?: Gain;
  extraGain?: Gain;
}
export type Action = ActionBase &
  (
    | {
        node: number;
        damageType: 'resonanceSkill' | 'heavy' | 'basic' | 'liberation' | 'intro';
        hits: readonly number[];
      }
    | { node?: never; damageType?: never; hits: readonly [] }
  );

export interface Modifier {
  source: string;
  stat:
    | 'electroBonus'
    | 'electroAmplification'
    | 'energyRegen'
    | 'amplification'
    | 'aeroBonus'
    | 'heavyBonus'
    | 'spectroBonus'
    | 'damageBonus'
    | 'attackPercent'
    | 'resonanceSkillBonus'
    | 'havocBonus'
    | 'critDamage'
    | 'critRate'
    | 'havocResistance';
  value: number;
}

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
export interface CharacterModel {
  transfer?: Transfer | readonly Transfer[];
  passives: readonly string[];
  passiveCooldowns: readonly string[];
  deathProtection?: { source: string; ratio: number; seconds: number; cooldown: number };
  lowHpHealing?: { sequence: number; threshold: number; bonus: number };
  coordinatedOutro?: {
    source: string;
    seconds: number;
    cooldown: number;
    count: number;
    node: number;
    multiplier: (sequence: number) => number;
    damageId?: (sequence: number) => number;
  };
  cooldownGroups?: readonly string[];
  onHit?(action: Action, state: State, index: number): Support;
  onFirstHit?(action: Action, state: State): HitEffect[];
  clearDebuffsOnExit?: readonly string[];
  stateEndCooldowns?: Record<string, { group: string; seconds: number; expiry?: { state: string; seconds: number } }>;
  onCast?(action: Action, state: State): Support;
  expiringResources?: readonly string[];
  onExpiry?(name: string, state: State): FollowUp[];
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

export type Assumption =
  | { type: 'lethalHit'; remainingHp: number }
  | { type: 'dodgeSuccess' }
  | { type: 'stateExpired'; state: string }
  | { type: 'cooldownReady'; group: string };
export type CastCommand = ({ type: 'execute'; action: string; holdHits?: number } | { type: 'input'; input: Input }) & {
  coordinatedCrit?: boolean;
};
export type Command = Assumption | CastCommand;

export type BattleEvent =
  | { type: 'shield'; source: string; amount?: number; ratio: number; seconds: number }
  | (Buff & { type: 'buff'; refresh: boolean })
  | (Omit<Healing, 'rates'> & { type: 'healing'; level?: number; amount?: number; restored?: number; lowBonus: number })
  | {
      type: 'echoHit';
      attribute?: 'maxHp';
      element?: 'havoc' | 'electro';
      skillLevel: number;
      source: number;
      target: string;
      action: string;
      damageId: number;
      attackMultiplier: number;
      modifiers: Modifier[];
    }
  | { type: 'equipment'; source: string; stacks: number; seconds: number }
  | {
      type: 'outroHit';
      damageId?: number;
      source: number;
      action: string;
      target: string;
      node: number;
      rateSource: 'description';
      attackMultiplier: number;
      modifiers: Modifier[];
    }
  | { type: 'coordinatedOutro'; source: string; seconds: number; cooldown: number; count: number; damageType: 'heavy' }
  | { type: 'swap'; active: boolean }
  | { type: 'debuff'; seconds?: number; source: string; target: string; refresh: boolean }
  | { type: 'heal'; source: string; missingHpRatio: number; amount?: number }
  | { type: 'additionalDamage'; source: string; ratio: number; target: string; damageIds: readonly number[] }
  | { type: 'dodgeSuccess' }
  | { type: 'stamina'; before: number; after: number }
  | { type: 'cast'; action: string; estimatedResource?: string }
  | { type: 'cooldown'; group: string; active: boolean; seconds?: number; source?: string }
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
      /** `hit:<damageId>`, `echo:<name>`, `fixed:<name>`, `gain:<action>:<trigger>`, `cost:<action>` or `state:<name>`. */
      source: string;
      /** Raw amount credited to this gauge before efficiency. */
      base?: number;
      /** Multiplier applied to `base`. Only `hit` gains carry one. */
      efficiency?: number;
      /** Declared cost of the action, whatever the gauge could pay. */
      nominal?: number;
      /** Credit discarded by the cap. */
      overflow?: number;
      /** Character whose hit produced a shared gain. */
      origin?: number;
    }
  | ({
      type: 'hit';
      source: number;
      target: string;
      action: string;
      node: number;
      critical?: true;
      damageType: NonNullable<Action['damageType']>;
      modifiers: Modifier[];
    } & (
      | { damageId: number; attackMultiplier?: never }
      | { damageId?: never; attackMultiplier: number; rateSource: 'description' }
    ));
