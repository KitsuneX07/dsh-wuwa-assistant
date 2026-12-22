import type { Buff, Healing, HealingStats, Support, FollowUp, CoordinatedAttack } from './support.ts';
import type { Equipment } from './equipment.ts';
/** Target-side conditions the equipment layer can reference explicitly. */
export const FRAZZLE = '光噪效应';
/** A character-specific target stack. It is neither Frazzle nor a negative status. */
export const EMBER = '烈阳余烬';
export const EROSION = '风蚀效应';
export const FUSION_BURST = '聚爆效应';
export const ELECTRO_FLARE = '电磁效应';
export const GLACIO_CHAFE = '霜渐效应';
export const GLACIO_BITE = '霜冻效应';
export const FROSTBIND = '霜结';
export const HAVOC_BANE = '虚湮效应';
export const NEGATIVE_STATUSES = [FRAZZLE, EROSION, HAVOC_BANE, FUSION_BURST, GLACIO_CHAFE, ELECTRO_FLARE] as const;
export const periodicStatuses = {
  [FRAZZLE]: {
    type: 'frazzleDamage',
    amplification: 'frazzleAmplification',
    resistance: 'spectroResistance',
    seconds: 3,
  },
  [EROSION]: { type: 'erosionDamage', amplification: 'erosionAmplification', resistance: 'aeroResistance', seconds: 3 },
  [ELECTRO_FLARE]: {
    type: 'electroFlareDamage',
    amplification: 'electroFlareAmplification',
    resistance: 'electroResistance',
    seconds: 5,
  },
} as const;
export type PeriodicStatus = keyof typeof periodicStatuses;
export function isPeriodicStatus(state?: string): state is PeriodicStatus {
  return state !== undefined && Object.hasOwn(periodicStatuses, state);
}
export type NegativeStatus = (typeof NEGATIVE_STATUSES)[number];
export type TargetStack = NegativeStatus | '电磁爆发' | typeof GLACIO_BITE;
export const DEFEAT_CAUSES = ['fusionBurst', 'glacioChafe', 'frazzle', 'erosion', 'electroFlare', 'other'] as const;
export type DefeatCause = (typeof DEFEAT_CAUSES)[number];
export type TargetTrigger =
  | { type: 'hit' | 'lockTarget'; origin: number }
  | { type: 'statusDamage'; origin: number; damageType: StatusDamage['type'] }
  | { type: 'defeat'; origin?: number; cause?: DefeatCause };
export type TargetEvent = TargetTrigger & {
  /** Whether the owner is on field when this event resolves, including periodic damage. */
  originActive: boolean;
  /** Action or follow-up name, absent for natural status ticks. */
  source?: string;
  originStates: ReadonlySet<string>;
  /** Only primary action hits carry an action and a zero-based index. */
  action?: Action;
  index?: number;
  coordinated?: boolean;
};
export interface PartyStatus {
  type: 'applied' | 'damage' | 'consumed';
  status: NegativeStatus | '电磁爆发';
  /** Applier, actual damage owner or consumer, respectively. */
  origin: number;
  originStates: ReadonlySet<string>;
  /** Actual stacks spent, only for consumption. */
  count?: number;
}
export interface PartyStatusEffect {
  limit?: { source: string; stacks: number; seconds: number };
  originBuffs?: readonly Buff[];
}
export interface UnisonRule {
  /** Each name adds one to the party cap and grants a separate 30s stack per response. */
  extraSources?: readonly string[];
  /** Relative increase to the party's 3% per stack. */
  bonus?: number;
}
export type UnisonEvent = { type: 'gained' | 'responded'; origin: number };
export interface ElectroFlareRule {
  preserve?: boolean;
  fixedCrit?: FixedCrit;
  /** Consume all Electro Rage on a real addition and grant this resource per added stack. */
  conversion?: { resource: string; source: string };
  /** If ready, mark on field entry or an empty target. Fill marked targets, otherwise seed empty ones. */
  refill?: { source: string; mark: string; ready: boolean; cap: number };
}
export interface StatusApplication {
  /** Actual Electro Flare and overflow stacks added, after caps. */
  added?: number;
  burstAdded?: number;
  origin: number;
  originActive: boolean;
  action: string;
  status: NegativeStatus;
  converted: boolean;
}
export const TUNE_SHIFTS = ['震谐·偏移', '集谐·偏移', '骇破·偏移'] as const;
export const TUNE_INTERFERENCES = ['震谐·干涉', '集谐·干涉', '骇破·干涉'] as const;
export type TuneShift = (typeof TUNE_SHIFTS)[number];
export type TuneInterference = (typeof TUNE_INTERFERENCES)[number];
export interface StrainApplication {
  source: number;
  kind: 'conversion' | 'bonus' | 'transfer';
  amount: number;
  before: number;
  after: number;
}
export type TuneBreak = {
  type: 'tuneBreak';
  source: number;
  interference?: TuneInterference;
  stacks?: number;
  /** Each application is one entry, even when granting several stacks or refreshing at cap. */
  strainApplications?: StrainApplication[];
};
export interface FixedCrit {
  critRate: number;
  critDamage: number;
}
export interface RuptureResponse {
  action: string;
  node: number;
  damageId: number;
  rateMultiplier?: number;
  fixedCrit?: FixedCrit;
}
export interface HackHit extends RuptureResponse {
  /** Only this attacker's Hack hit receives this extra vulnerability. */
  vulnerability?: number;
}
export type PartyTuneEvent = { origin: number; originActive: boolean } & (
  | { type: 'shift'; shift: TuneShift }
  | { type: 'rupture'; response: boolean; action: string }
);
export interface GlacioBiteRule {
  amplification?: number;
  /** Independent abnormal multiplier for the converter's extra hit, irrespective of the target's cap. */
  extraRate?: number;
  finalMultiplier?: number;
}
export interface FusionBurstRule {
  threshold: number;
  refillAction?: string;
  fixedCrit?: FixedCrit;
}
type PartyApplicationEffect = Pick<Support, 'buffs' | 'gains' | 'costs' | 'states' | 'removeStates' | 'cooldowns'> & {
  /** Apply to the actual origin, including a party member attacking off field. */
  originBuffs?: readonly Buff[];
};
type PartyTuneEffect = PartyApplicationEffect & {
  /** Percentage points, independent of efficiency. Only a real increase starts the interval. */
  tuneProgress?: { amount: number; group: string; seconds: number };
};
export interface Tuning {
  baseBoost: number;
  /** Final damage gain per point of boost per stack. Each responder raises the team's limit by one. */
  strain?: number | ((state: State) => number);
  /** The first positive grant per owner and enemy, independent of cooldowns. */
  firstStrainOnBreak?(state: State): number;
  /** Effective stacks for this responder's damage only. Never raises the shared cap. */
  extraStrain?: { sequenceMin: number; stacks: number };
  /** Add stacks after a Strain conversion, before party observers read the final count. */
  strainOnBreak?: { sequenceMin: number; stacks: number; group: string; seconds: number };
  /** Spend a passive's saved gauge on the next Strain conversion, even if it overflows. */
  strainTransfer?: { passive: string; resource: string; seconds: number };
  /** Resolve at interference entry using the responding member's own state. */
  rupture?: RuptureResponse | ((state: State) => RuptureResponse | undefined);
  hack?(state: State): readonly HackHit[];
}
export function resolveTuning(model: CharacterModel, mode = model.resonanceModes?.[0]) {
  return typeof model.tuning === 'function' ? model.tuning(mode) : model.tuning;
}

export const TARGET_CONDITIONS = [
  ...TUNE_INTERFERENCES,
  ...TUNE_SHIFTS,
  '异常效应',
  ...NEGATIVE_STATUSES,
  GLACIO_BITE,
  FROSTBIND,
] as const;
export function isTargetCondition(state: string) {
  return (TARGET_CONDITIONS as readonly string[]).includes(state);
}
const TARGET_IMPLICATIONS: Record<string, readonly string[]> = {
  异常效应: [...NEGATIVE_STATUSES, GLACIO_BITE],
  [GLACIO_CHAFE]: [GLACIO_BITE],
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
export const TARGET_RANKS = ['common', 'elite', 'overlord', 'calamity'] as const;
export type TargetRank = (typeof TARGET_RANKS)[number];
export interface BattleOptions {
  character: number;
  /** Fixed for the whole replay, including off-field and out-of-combat steps. */
  resonanceMode?: string;
  /** Used when more than one character contributes to a target's Spectro Frazzle. */
  level?: number;
  equipment?: Equipment;
  healingStats?: HealingStats;
  /** Static panel critical rate as a ratio, before temporary modifiers. */
  critRate?: number;
  /** Static Tune Break Boost, in points. */
  tuneBoost?: number;
  /** Base accumulation efficiency as a ratio. Measured tuneProgress already includes this factor. */
  tuneProgressEfficiency?: number;
  /** Panel resonance efficiency as a ratio, excluding modeled passives, lead echo and combat buffs. */
  energyRegen?: number;
  active?: boolean;
  sequence?: number;
  hp?: { current: number; max: number };
  passives?: readonly string[];
  states?: readonly string[];
  /** Boolean conditions alone never supply stacks for conversion or periodic damage. */
  targetStates?: readonly string[];
  /** Initial stacks are attributed to this member. Declare each status on only one member. */
  targetStacks?: Partial<Record<TargetStack, number>>;
  /** Existing embers on the shared target, 0–60. Initialization never triggers an application. */
  emberStacks?: number;
  cooldowns?: readonly string[];
  target?: string;
  targetRank?: TargetRank;
  targetHpRatio?: number;
  /** Target HP snapshot at the capped hit, independent of damage settlement. */
  targetMaxHp?: number;
  /** Initial stamina budget. Leave both fields unset to exclude stamina checks. */
  stamina?: number;
  /** Optional cap for explicit recoveries. Defaults to the starting budget for full refills only. */
  staminaMax?: number;
  resources?: Record<string, number>;
}

export type Confidence = 'confirmed' | 'estimated';
export interface RateScale {
  multiplier: number;
  confidence: Confidence;
}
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
      | 'periodic_rate'
      | 'encore_gauge'
      | 'baizhi_nonbasic'
      | 'shorekeeper_swap'
      | 'shorekeeper_full_plunge'
      | 'camellya_pollen';
  };
}

type HitGains = Readonly<Record<number, Gain | readonly Gain[]>>;

export function gainList(entry: Gain | readonly Gain[]): readonly Gain[] {
  return 'resource' in entry ? [entry] : entry;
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
  readonly resonanceMode?: string;
  readonly tuneBoost: number;
  readonly tuneProgressEfficiency: number;
  readonly strainStacks: number;
  readonly targetCounters: ReadonlyMap<string, number>;
  readonly partyElements: readonly Element[];
  readonly targetRank: TargetRank;
  readonly unisonStacks: number;
  readonly respondingToUnison: boolean;
  readonly electroFlareStacks: number;
  readonly electroFlareLimit: number;
  readonly fusionBurstStacks: number;
  readonly glacioBiteStacks: number;
  readonly emberStacks: number;
  readonly frazzleStacks: number;
  readonly erosionStacks: number;
  readonly erosionLimit: number;
  readonly havocBaneStacks: number;
  readonly havocBaneLimit: number;
  readonly critRate: number;
  readonly hpRatio?: number;
  /** Panel plus live HP buffs, or explicit HP budget maximum without a panel. */
  readonly maxHp?: number;
  /** Remaining explicit budget. Only zero means exhausted. */
  readonly stamina?: number;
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

export interface PartyShield {
  origin: number;
  recipient: number;
  recipientState: State;
  source: string;
}
export interface ShieldGrant {
  buff: Buff;
  /** The trigger interval belongs to the shield recipient. */
  cooldown?: { group: string; seconds: number };
}

export interface ActionBase {
  /** Direct damage retaining its original type while also receiving Frazzle amplification. */
  countsAsFrazzle?: boolean;
  countsAsErosion?: boolean;
  id: string;
  input: Input;
  /** Override the cast category without changing the player's input or damage type. */
  castInput?: Input;
  /** Also counts as casting an Echo skill without spending an equipped Echo charge. */
  echoCast?: boolean;
  outro?: {
    node: number;
    count: number;
    attackMultiplier: number;
    damageId?: number;
    extraHit?: { attackMultiplier: number; damageId: number };
  };
  /** Completing this action counts as a successful dodge, even while airborne. */
  dodgeSuccess?: boolean;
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
  /** Explicit cost for equipment triggers, without maintaining a concerto balance. */
  consumesConcerto?: number | ((state: State) => number);
  gainPerHit?: Omit<Gain, 'estimate'>;
  gain?: Gain;
  extraGain?: Gain;
}
/** A per-point rate bonus requires payment before damage. Post-hit costs affect subsequent hits. */
export type HitCost = Gain & { requiresState?: string } & (
    | { timing?: 'before'; rateBonusPerPoint?: readonly number[] }
    | { timing: 'after'; rateBonusPerPoint?: never }
  );
export type Action = ActionBase &
  (
    | {
        node: number;
        attribute?: 'maxHp' | 'defense';
        damageType: 'resonanceSkill' | 'heavy' | 'basic' | 'liberation' | 'intro' | 'echo';
        /** Overrides the owner's element. Indexed overrides take precedence for mixed actions. */
        element?: Element;
        hitElements?: Readonly<Record<number, Element>>;
        /** These target marks survive each hit without triggering. */
        preserveMarks?: readonly string[];
        /** One fixed hit with no damage-table ID. Leave hits empty. */
        fixedDamage?: number;
        hits: readonly number[];
        /** Zero-based gains in resource order, one entry per resource. Listed indices override gainPerHit. */
        hitGains?: HitGains;
        /** While active, only the listed indices override the regular hit gains. */
        hitGainsWhile?: { state: string; gains: HitGains };
        /** Zero-based indices override costPerHit. Defaults to before damage, with bonuses added before rateScale. */
        hitCosts?: Readonly<Record<number, HitCost>>;
        hitRateBonus?: Readonly<Record<number, readonly number[]>>;
        hitTiming?: HitTiming;
        /** Keep hit offsets and reactions, but advance timers only for the gap preceding this cast. */
        freezeTimers?: true;
        /** Number of repeated channel hits, including those already present before the finisher. */
        hold?: {
          min: number;
          max: number;
          damageId: number;
          finisherHits?: number;
          defaultHits?: number;
          /** Resolve this input after the last hit if channeling depleted the supplied stamina budget. */
          onExhaustion?: Input;
        };
      }
    | { node?: never; damageType?: never; hits: readonly [] }
  );

export function actionHitCount(action: Action) {
  if (!action.damageType || action.fixedDamage === undefined) return action.hits.length;
  if (action.hits.length || action.hold || !Number.isFinite(action.fixedDamage) || action.fixedDamage < 0)
    throw new RangeError('invalid_fixed_damage');
  return 1;
}

export interface Modifier {
  source: string;
  stat:
    | 'electroBonus'
    | 'fusionBonus'
    | 'glacioBonus'
    | 'electroAmplification'
    | 'aeroAmplification'
    | 'fusionAmplification'
    | 'glacioAmplification'
    | 'spectroAmplification'
    | 'frazzleAmplification'
    | 'glacioChafeAmplification'
    | 'electroFlareAmplification'
    | 'erosionAmplification'
    | 'echoAmplification'
    | 'echoCritRate'
    | 'echoCritDamage'
    | 'heavyAmplification'
    | 'havocAmplification'
    | 'defenseIgnore'
    | `${Element}DefenseIgnore`
    | 'defenseReduction'
    | 'energyRegen'
    | 'hackRateBonus'
    | 'vulnerability'
    | 'amplification'
    /** Final factor, e.g. 1.4 for a separate 40% increase. */
    | 'independentMultiplier'
    | 'aeroBonus'
    | 'heavyBonus'
    | 'spectroBonus'
    | 'basicBonus'
    /** Relative increase of all basic damage bonuses, including the static panel. */
    | 'basicBonusIncrease'
    | 'damageBonus'
    | 'attackPercent'
    | 'attackFlat'
    | 'resonanceSkillBonus'
    | 'liberationBonus'
    | 'echoBonus'
    | 'havocBonus'
    | 'critDamage'
    | 'critRate'
    | 'havocResistance'
    | 'glacioResistance'
    | 'fusionResistance'
    | 'aeroResistance'
    | 'electroResistance'
    | 'spectroResistance'
    | 'defPercent'
    | 'hpPercent'
    | 'healingBonus'
    | 'tuneBoost'
    | 'tuneProgressEfficiency'
    | 'counterBonus';
  value: number;
  /** Extra Tune Break Boost for each full efficiency step above the threshold. */
  tuneBoostByEfficiency?: { threshold: number; step: number; perStep: number; cap: number };
}

export function isElementDefenseIgnore(stat: HitModifier['stat']): stat is `${Element}DefenseIgnore` {
  return stat.endsWith('DefenseIgnore');
}

/** Convert excess critical rate to critical damage before clamping probability. All units are ratios. */
export type HitModifier =
  | Modifier
  | {
      source: string;
      stat: 'critRateOverflow';
      threshold: number;
      value: number;
      cap: number;
    };

/** The interval change applies to the next tick and never advances a clock. */
export type TargetModifier =
  | (Modifier & {
      stat:
        | 'spectroResistance'
        | 'glacioResistance'
        | 'fusionResistance'
        | 'havocResistance'
        | 'aeroResistance'
        | 'electroResistance'
        | 'defenseReduction'
        | 'vulnerability'
        | 'defenseIgnore'
        | `${Element}DefenseIgnore`;
    })
  | ({ source: string; value: number; nextIntervalMultiplier?: number } & (
      | { stat: 'frazzleAmplification' }
      | { stat: 'erosionAmplification' }
      | { stat: 'electroFlareAmplification' }
      | { stat: 'fusionBurstAmplification' }
      | { stat: 'glacioChafeAmplification' }
    ));

export type HitEffect =
  | { type: 'debuff'; seconds?: number; source: string; replaces?: string }
  | { type: 'heal'; source: string; missingHpRatio: number }
  | { type: 'additionalDamage'; source: string; ratio: number }
  | { type: 'energy'; source: string; amount: number; cooldown: string };

export interface Transfer extends Modifier {
  /** Add to the base value using the recipient's live Unison stacks, capped independently per effect. */
  recipientUnison?: { perStack: number; maxStacks: number };
  /** The recipient's first negative status application replaces this waiting window with the named modifier. */
  onStatusApplied?: { source: string; seconds: number };
  /** Restrict this handover to the giver's fixed mode. */
  resonanceMode?: string;
  /** Replace the value without restarting the handover window. */
  onTuneShift?: { shift: TuneShift; value: number };
  /** Add a capped contribution from the recipient's Tune Break Boost at handover. */
  recipientTuneBoost?: { perPoint: number; cap: number };
  /** Limit this transfer to the named Outro when a character has multiple handovers. */
  handoverAction?: string;
  seconds: number;
  damageType?: Action['damageType'];
  untilSwap?: boolean;
  /** Credit the original giver when the recipient performs an Outro while this transfer is live. */
  onHandoverGains?: readonly Gain[];
}
export type CoordinatedTrigger =
  | { type: 'skillCast' }
  | { type: 'hit'; damageType: Action['damageType']; skillHit?: boolean };

/** A skill landing is distinct from an attack merely classified as skill damage. */
export function isSkillAction(action: Action, castInput = action.castInput ?? action.input) {
  return castInput === 'resonanceSkill' && !action.preparation && !action.circuitCast;
}
export interface PeriodicDamage {
  state: string;
  count: number | ((state: State) => number);
  interval?: number | ((state: State) => number);
  /** Runs once after each successful scheduled hit, including remaining hits resolved on expiry. */
  afterTick?(state: State, index: number): Support | undefined;
  snapshot?: boolean;
  hit(state: State): FollowUp | { source: string; node: number; outroMultiplier: number };
}
/** One named periodicTick advances one interval. The model decides when the clock can run. */
export type PeriodicResource = {
  state: string;
  interval: number;
  enabled(state: State): boolean;
  afterTick?(state: State): Support | undefined;
} & (
  | { gain: Gain; cost?: never; resonance?: never }
  | { cost: Gain; gain?: never; resonance?: never }
  /** Fixed resonance for the owner, without efficiency or party sharing. */
  | { resonance: number; source?: string; gain?: never; cost?: never }
  /** Explicit on-field budget only. The final tick spends up to the remaining stamina. */
  | {
      staminaCost: number;
      /** Non-swap action ID cast after the last tick, in the same replay step. */
      onExhaustion?: string;
    }
);
/** A named tick resolves the selected hits, then applies their effects. */
export interface DelayedAttack {
  state: string;
  tick(state: State):
    | { hits: FollowUp[]; effect: Support }
    /** Resume a declared action at this zero-based hit, without casting or finishing it again. */
    | { action: string; fromHit: number; effect: Support }
    | undefined;
}
/** A direct hit consumes the mark. Only the applier deals the follow-up. */
export interface TargetMark {
  source: string;
  seconds: number;
  hit: FollowUp;
  /** Until explicit expiry, the applier must reapply the mark to trigger it. */
  protection?: { source: string; seconds: number };
}
/** The action is the equipped Echo name, tool name or actual character move, independent of damage type. */
export type AllyCast = { origin: number; action: string } & (
  | { castInput: Input; echoCast?: 'character' }
  | { castInput: 'echoCast'; echoCast: 'equipment' | 'tool' }
);
export type EchoCast = { action: string; echoCast: NonNullable<AllyCast['echoCast']> };
export type CastGrant = { source: string } & ({ gain: Gain } | { shieldSeconds: number });
export interface CharacterModel {
  /** Mutually exclusive starting configurations. The first mode is the default. */
  resonanceModes?: readonly [string, ...string[]];
  /** While active, retain modifiers and resolve direct attacks without advancing timers or triggering reactions. */
  timeStopState?: string;
  /** After this action resolves, dismiss allies who are still performing off field. */
  dismissAlliesOnFinish?: string;
  /** State whose off-field expiry effect ends the owner's lingering performance. */
  offFieldPresence?: string;
  /** A one-use exploration tool granted to the next Intro recipient until expiry or exit. */
  handoverTool?: { passive: string; action: string; seconds: number; element: Element; damage: number };
  /** Observes a successful Intro by another party member. */
  onPartyIntro?(state: State): Support | undefined;
  /** End the observer's windows and spend their stacks before the next member enters. */
  onAllySwapOut?(origin: number, state: State): Pick<Support, 'removeStates' | 'costs'> | undefined;
  /** Outgoing member only, after the Outro transfer and before the incoming Intro. */
  onHandover?(state: State): Support | undefined;
  /** Apply to the observer when another member casts, before the caster's first hit. */
  onAllyCast?(cast: AllyCast, state: State): Support | undefined;
  /** While this state is active, suppress stamina gains, including those supplied by teammates. */
  staminaRecoveryBlockedBy?: string;
  /** Party transition including off-field members. Track the transition independently of passive cooldowns. */
  onCombatState?(
    inCombat: boolean,
    state: State,
  ):
    | (Pick<Support, 'states' | 'removeStates' | 'gains' | 'cooldowns' | 'cooldownResets' | 'buffs'> & {
        source?: string;
      })
    | undefined;
  /** A qualifying sprint, with its duration supplied implicitly by the axis. */
  onSprint?(state: State): Support | undefined;
  /** Return the owner's charge consumption to escape an active member's hit reaction. */
  onHitEscape?(state: State, reaction?: HitReaction): (Support & { dodgeOnEscape?: boolean }) | undefined;
  /** Credit the casting party member, using the passive owner's state. */
  onPartyCast?(cast: { origin: number; action: string; castInput: Input }, state: State): CastGrant | undefined;
  /** Observe each shield, including one's own. The grant applies to the recipient immediately. */
  onPartyShield?(shield: PartyShield, state: State): ShieldGrant | undefined;
  /** Once per actual recipient, including self. Changes belong to the observer, even off field. */
  onShieldReceived?(
    shield: PartyShield,
    state: State,
  ): (Pick<Support, 'gains' | 'states' | 'removeStates' | 'cooldowns' | 'buffs'> & { source?: string }) | undefined;
  /** Post-event effects on the specific status and its origin, including the observer itself. */
  onPartyStatus?(event: PartyStatus, state: State): PartyStatusEffect | undefined;
  /** Includes the owner. Initial and boolean target conditions do not count. */
  onPartyStatusApplied?(
    application: StatusApplication,
    state: State,
  ): (PartyApplicationEffect & Pick<Support, 'hits'>) | undefined;
  /** Observe actual applications and each Rupture hit, including the owner's. */
  onPartyTuneEvent?(event: PartyTuneEvent, state: State): PartyTuneEffect | undefined;
  /** Only responders receive Unison stacks. The rule is fixed at team construction. */
  unison?(s: Pick<State, 'sequence' | 'resonanceMode' | 'passives'>): UnisonRule | undefined;
  onPartyUnison?(
    event: UnisonEvent,
    state: State,
  ): Pick<Support, 'gains' | 'states' | 'removeStates' | 'buffs' | 'cooldowns'> | undefined;
  electroFlare?(s: State): ElectroFlareRule | undefined;
  /** A party-wide override while the owner's combat mode is active. */
  fusionBurst?(state: State): FusionBurstRule | undefined;
  /** In this mode, attribute a Fusion Burst kill to the active member. */
  fusionDefeatMode?: string;
  /** Re-evaluate the observer's window on each explicit Glacio Chafe defeat. */
  creditGlacioDefeat?(state: State): boolean;
  /** After each active ally's Glacio Chafe damage, spend and start intervals before reapplying. */
  onActiveAllyGlacio?(
    origin: number,
    state: State,
  ): (Pick<Support, 'costs' | 'cooldowns' | 'removeStates'> & { source: string; stacks: number }) | undefined;
  /** Replaces party Glacio Chafe while in the roster. Snapshot before notifying observers of each application. */
  glacioBite?(origin: number, state: State): GlacioBiteRule;
  onPartyDamage?(damage: PartyDamage, state: State): { group: string; seconds: number; gain: Gain }[];
  /** A direct hit by the active party member may arm delayed coordinated damage. */
  onActiveDamage?(state: State): Support | undefined;
  delayedAttack?: DelayedAttack | readonly DelayedAttack[];
  /** Fixed energy credited to the next Intro recipient when this passive is unlocked. */
  handoverEnergy?: { passive: string; amount: number };
  coordinatedAttack?(trigger: CoordinatedTrigger, state: State): CoordinatedAttack | undefined;
  echoCastEnergy?: { source: string; sequence: number; amount: number; seconds: number };
  transfer?: Transfer | readonly Transfer[];
  passives: readonly string[];
  /** Permanent bonus supplied by an unlocked character passive, including before the first swap-in. */
  passiveEnergyRegen?: { passive: string; value: number };
  passiveCooldowns: readonly string[];
  /** Override the defense used by defense-scaling Echo hits, even under percentage buffs. */
  fixedDefense?: number;
  deathProtection?: {
    source: string;
    ratio: number;
    seconds: number;
    cooldown: number;
    sequence?: number;
    attribute?: 'maxHp';
  };
  lowHpHealing?: { threshold: number; bonus: number } & ({ sequence: number } | { passive: string });
  /** One shared cooldown for an immediate heal of the lowest-HP party member while the state lasts. */
  lowHpRescue?: {
    state: string;
    source: string;
    threshold: number;
    cooldown: number;
    consumeState?: boolean;
  } & ({ sequence: number } | { passive: string }) &
    ({ flat: number; ratio: number } | { maxHpRatio: number });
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
  /** These intervals belong to one target and end on its defeat. */
  targetCooldownGroups?: readonly string[];
  /** Start full. Each declared cooldown interval restores the specified amount (one by default). */
  recharges?: Record<string, { group: string; seconds: number | ((sequence: number) => number); amount?: number }>;
  clearStatesOnEcho?: readonly string[];
  /** The caster receives the same action name and Echo origin kind as allied observers. */
  onEchoCast?(state: State, cast: EchoCast): Support | undefined;
  onEchoFinish?(airborne: boolean, state: State): Support | undefined;
  /** Only gate explicit assumptions. A successful escape action has already paid its cost. */
  canAssumeDodgeSuccess?(state: State): boolean;
  clearStatesOnDodgeSuccess?: readonly string[];
  onDodgeSuccess?(state: State): Support | undefined;
  tuning?: Tuning | ((mode: string | undefined) => Tuning);
  onTuneBreak?(state: State): Support | undefined;
  onPartyTuneBreak?(event: TuneBreak, state: State): Support | undefined;
  onDamageTaken?(state: State): Support | undefined;
  /** An explicit protection proc on the active member. Return undefined if the owner cannot supply it. */
  onProtectionTrigger?(trigger: ProtectionTrigger, state: State): Support | undefined;
  /** Validate the explicit reaction before damage. An automatic escape prevents its effects. */
  onHitReaction?(reaction: HitReaction, state: State): Support | undefined;
  /** Direct kills default to the active member unless the team identifies the damage owner. */
  onDefeat?(state: State): Support | undefined;
  /** Shared target events include the owner and off-field party members. */
  onTargetEvent?(event: TargetEvent, state: State): Support | undefined;
  damageTakenAction?(state: State): string | undefined;
  /** Cast before either kind of exit, then resolve hits off field after the next member enters. */
  actionOnExit?(state: State): string | undefined;
  expiryAction?(name: string, state: State): string | undefined;
  /** State markers whose lifetime is controlled by another state or action. */
  derivedStates?: readonly string[];
  /** Additional derived markers named at runtime, e.g. one per observed ally action. */
  isDerivedState?(name: string): boolean;
  onExpiryEffect?(name: string, state: State): Support | undefined;
  hitRateScale?(action: Action, state: State): RateScale | undefined;
  hitEnergyScale?(action: Action, state: State): { multiplier: number; confidence: Confidence } | undefined;
  /** Added to the owner's efficiency for this hit only. Sharing still uses the unmodified base energy. */
  hitEnergyRegen?(action: Action, state: State, index: number): number;
  onHit?(action: Action, state: State, index: number, costPaid?: number): Support;
  markOnHit?(action: Action, state: State, index: number): TargetMark | undefined;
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
  periodicResources?: readonly PeriodicResource[];
  periodicDamage?: readonly PeriodicDamage[];
  onFinish?(action: Action, state: State): Support;
  /** Up to two distinct legal non-swap actions after a player input. Cycles are invalid. */
  actionAfterFinish?(action: Action, state: State): string | undefined;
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
  /** Opening values, including for off-field members. Explicit replay values take precedence. */
  initialResources?(
    context: Pick<State, 'passives' | 'sequence' | 'states' | 'resonanceMode'>,
  ): Record<string, number> | undefined;
  /** Restore buffs implied by a validated opening state, without replaying casts or transfers. */
  initialBuffs?(
    state: Pick<State, 'passives' | 'sequence' | 'states' | 'resonanceMode' | 'resources' | 'active'>,
  ): readonly Buff[];
  /** Resolve caps before validating opening values, using the same unlocked passives as initialResources. */
  resourceMax?(
    resource: string,
    sequence: number,
    states: ReadonlySet<string>,
    resonanceMode: string | undefined,
    passives: ReadonlySet<string>,
  ): number | undefined;
  /** Converts party Frazzle applications to embers even while off field. */
  frazzleConversion?: { resource: string; perStack: number };
  actions: readonly Action[];
  validInitialState(state: State): boolean;
  modifiers?(action: Pick<Action, 'damageType' | 'node'> & { id?: string }, state: State): HitModifier[];
  exhaustOnExpiry?: Record<string, string>;
  onEnter?(name: string, state: State, reset: (group: string, source: string) => void): void;
  airborne?(state: State): boolean;
  adjustAction?(action: Action, state: State): Action;
  /** Resolve the current hit before paying its cost. Keep the original cast and hit index. */
  adjustHit?(
    action: Extract<Action, { damageType: string }>,
    state: State,
    index: number,
  ):
    | {
        damageId: number;
        damageType: NonNullable<Action['damageType']>;
        gainScale?: { resource: string; multiplier: number };
      }
    | undefined;
  resolve(state: State): Inputs;
  check?(action: string, state: State): Blocked | undefined;
}

export type DamageCategory = NonNullable<Action['damageType']> | 'outro' | 'tool';

/** Type-specific damage bonuses only apply to their declared damage category. */
export function modifierApplies(stat: Modifier['stat'], type?: DamageCategory) {
  switch (stat) {
    case 'hackRateBonus':
    case 'electroFlareAmplification':
    case 'glacioChafeAmplification':
      return type === undefined;
    case 'basicBonus':
    case 'basicBonusIncrease':
      return type === 'basic';
    case 'heavyBonus':
    case 'heavyAmplification':
      return type === 'heavy';
    case 'resonanceSkillBonus':
      return type === 'resonanceSkill';
    case 'liberationBonus':
      return type === 'liberation';
    case 'echoBonus':
    case 'echoAmplification':
    case 'echoCritRate':
    case 'echoCritDamage':
      return type === 'echo';
    default:
      return true;
  }
}

export type HitReaction = 'knockup' | 'interrupted';
export type ProtectionTrigger = 'damageCap' | 'lethal';
type DamageTaken = {
  type: 'damageTaken';
  remainingHp?: number;
  reaction?: HitReaction;
  /** Observed outcome, independent of the optional post-hit HP. */
  protection?: ProtectionTrigger;
};
export type Assumption =
  | { type: 'lockTarget' }
  | { type: 'partyIntro' }
  | { type: 'tuneBreak' }
  | { type: 'tuneProgress'; amount: number }
  | { type: 'lethalHit'; remainingHp: number }
  | { type: 'dodgeSuccess' }
  | { type: 'sprint' }
  | DamageTaken
  | { type: 'defeat'; cause?: DefeatCause; origin?: number }
  | { type: 'combatState'; inCombat: boolean }
  | { type: 'pickup'; state: string }
  | { type: 'allyDefeated'; character: number }
  | { type: 'periodicTick'; state?: string; coordinatedCrit?: boolean }
  | { type: 'periodicReset' }
  | { type: 'stateExpired'; state: string }
  | { type: 'cooldownReady'; group: string; count?: number }
  | { type: 'targetState'; state: string; active: boolean };
export type CastCommand = (
  | { type: 'execute'; action: string; holdHits?: number; echoCondition?: 'counter' | 'specialCounter' }
  | { type: 'input'; input: Input }
) & {
  coordinatedCrit?: boolean;
  /** Offsets from cast start. Interval timers pause during actions marked freezeTimers. */
  hitOffsetsMs?: readonly number[];
  /** Explicit gap from the previous hit to this timed cast. */
  coordinatedGapMs?: number;
};
export type Command = Assumption | CastCommand;

export type BattleEvent = EventDetails & { offsetMs?: number };
export type StatusDamage = Extract<
  BattleEvent,
  { type: (typeof periodicStatuses)[PeriodicStatus]['type'] | 'fusionBurstDamage' | 'glacioChafeDamage' }
>;
export function isStatusDamage(event: BattleEvent): event is StatusDamage {
  return (
    event.type === 'fusionBurstDamage' ||
    event.type === 'glacioChafeDamage' ||
    event.type === 'frazzleDamage' ||
    event.type === 'erosionDamage' ||
    event.type === 'electroFlareDamage'
  );
}
type EventDetails =
  | { type: 'unison'; action: 'gained' | 'consumed' | 'responded'; origin: number }
  | { type: 'entryHealing'; source: string; recipient: number; remaining: number }
  | { type: 'outroRelay'; source: string; holder: number; recipient?: number }
  | {
      type: 'targetCounter';
      source: number;
      name: string;
      before: number;
      after: number;
      seconds?: number;
      oncePerTarget?: string;
    }
  | { type: 'statusConsumed'; status: PartyStatus['status']; source: number; count: number }
  | { type: 'lockTarget' }
  | { type: 'statusLimit'; status: TargetStack; source: number; target: string; before: number; after: number }
  | { type: 'electroBurst'; source: number; target: string; action: string; before: number; after: number }
  | { type: 'electroFlare'; source: number; target: string; action: string; before: number; after: number }
  | {
      type: 'shield';
      source: string;
      origin: number;
      recipient: number;
      attribute?: 'defense' | 'maxHp';
      amount?: number;
      ratio?: number;
      flat?: number;
      level?: number;
      seconds?: number;
    }
  | { type: 'damageReduction'; source: string; ratio: number; recipient?: number; seconds?: number }
  | (Buff & { type: 'buff'; refresh: boolean; recipient?: number })
  | { type: 'buffHit'; source: string; stat: Modifier['stat']; remaining: number }
  | (Omit<Healing, 'rates'> & {
      type: 'healing';
      level?: number;
      amount?: number;
      restored?: number;
      recipient?: number;
      recipients?: { character: number; restored?: number; amount?: number; lowBonus?: number }[];
      lowBonus: number;
    })
  | ({
      type: 'echoHit';
      physical?: true;
      flat?: number;
      attribute?: 'maxHp' | 'defense';
      fixedDefense?: number;
      element?: Element;
      skillLevel: number;
      source: number;
      target: string;
      action: string;
      attackMultiplier: number;
      modifiers: HitModifier[];
    } & ({ damageId: number; rateSource?: never } | { damageId?: never; rateSource: 'description' }))
  | { type: 'concertoGain'; source: string; amount: number }
  | { type: 'equipmentTransfer'; effect: Transfer }
  | { type: 'equipment'; source: string; stacks: number; seconds?: number; extensionSeconds?: number; key?: string }
  | ({
      type: 'outroHit';
      countsAsFrazzle?: true;
      countsAsErosion?: true;
      damageId?: number;
      source: number;
      action: string;
      target: string;
      attackMultiplier: number;
      modifiers: HitModifier[];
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
  | { type: 'havocBaneConsumed'; source: number; target: string; action: string; before: number; after: number }
  | { type: 'frostbind'; source: number; target: string; action: string; before: number; after: number }
  | { type: 'frazzle'; source: number; target: string; before: number; after: number; action: string }
  | { type: 'ember'; source: number; target: string; before: number; after: number; action: string; seconds?: number }
  | { type: 'erosion'; source: number; target: string; before: number; after: number; action: string; limit: number }
  | {
      type: 'statusApplied';
      convertedTo?: typeof GLACIO_BITE;
      status: NegativeStatus;
      source: number;
      target: string;
      action: string;
      before: number;
      after: number;
    }
  | {
      type: 'conversion';
      source: number;
      target: string;
      action: string;
      removed: Partial<Record<NegativeStatus, number>>;
    }
  | ((
      | {
          type: 'glacioChafeDamage';
          action: string;
          bite: boolean;
          limit: number;
          extraRate?: number;
          finalMultiplier?: number;
        }
      | { type: 'frazzleDamage' }
      | { type: 'erosionDamage' }
      | {
          type: 'electroFlareDamage';
          rageStacks: number;
          action?: string;
          rateMultiplier?: number;
          fixedCrit?: FixedCrit;
        }
      | { type: 'fusionBurstDamage'; action: string; rateMultiplier: number; fixedCrit?: FixedCrit }
    ) & {
      immediate?: true;
      origin?: number;
      source: number;
      target: string;
      stacks: number;
      level?: number;
      modifiers: TargetModifier[];
      nextIntervalSeconds?: number;
    })
  | { type: 'heal'; source: string; missingHpRatio: number; amount?: number }
  | { type: 'hpChange'; source: string; before: number; after: number; max: number }
  | { type: 'additionalDamage'; source: string; ratio: number; target: string; damageIds: readonly number[] }
  | { type: 'toolDamage'; source: number; action: string; target: string; element: Element; amount: number }
  | { type: 'dodgeSuccess' }
  | { type: 'sprint' }
  | DamageTaken
  | { type: 'defeat'; cause?: DefeatCause; creditedTo?: number }
  | { type: 'pickup'; state: string }
  | { type: 'revival'; source: string; character: number; ratio: number }
  | { type: 'periodicTick' }
  | { type: 'partyIntro' }
  | { type: 'periodicReset' }
  | TuneBreak
  | { type: 'tuneProgress'; source: number; before: number; after: number }
  | { type: 'strainTransfer'; source: number; target: string; before: number; after: number; amount: number }
  | ((
      | { type: 'tuneBreakDamage' }
      | ({ type: 'tuneRuptureDamage' } & RuptureResponse)
      | ({ type: 'tuneHackDamage'; response: boolean } & HackHit)
    ) & {
      source: number;
      target: string;
      rank: TargetRank;
      boost: number;
      modifiers: Modifier[];
    })
  | { type: 'stamina'; before: number; after: number }
  | {
      type: 'cast';
      action: string;
      castInput?: Input;
      echoCast?: true;
      estimatedResource?: string;
      hitTiming?: HitTiming;
      freezeTimers?: true;
      continuation?: boolean;
      preparation?: boolean;
    }
  | { type: 'cooldown'; group: string; active: boolean; seconds?: number; source?: string }
  | { type: 'cooldownReduction'; group: string; seconds: number; source: string }
  | { type: 'state'; state: string; active: boolean; seconds?: number }
  | {
      type: 'resource';
      resource: string;
      hitIndex?: number;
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
      element?: Element;
      countsAsFrazzle?: true;
      countsAsErosion?: true;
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
      modifiers: HitModifier[];
      snapshot?: string;
    } & (
      | { damageId: number; attackMultiplier?: never }
      | {
          damageId?: never;
          attackMultiplier?: never;
          rateSource: 'fixed';
          fixedDamage: number;
          assumedFullDamage?: true;
        }
      | { damageId?: never; attackMultiplier: number; rateSource: 'description' }
      | { damageId: number; attackMultiplier: number; rateSource: 'echo'; skillLevel: number }
    ));
