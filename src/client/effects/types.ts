/**
 * Static effect data for equipped echoes.
 *
 * The effect text and parameters are the game's own data as Nanoka serves it for
 * `EFFECT_DATA_VERSION`. They stay reference data: a rule that applies an effect lives
 * separately, so a reader can tell what the game says from what a rule counts.
 */

/** One effect tier of a sonata set; `desc` keeps the game's `{n}` placeholders. */
export interface SonataTierEffect {
  pieces: number;
  desc: string;
  params: readonly string[];
}

/** One sonata set and every piece threshold it defines. */
export interface SonataEffectSet {
  id: number;
  name: string;
  tiers: readonly SonataTierEffect[];
}

/** A phantom's skill text, kept only when the skill grants a first-slot effect. */
export interface LeadEchoEffect {
  id: number;
  name: string;
  /** Sonata set ids this echo can belong to; one equipped echo uses exactly one of them. */
  groups: readonly number[];
  desc: string;
  simpleDesc?: string;
  /** Parameter rows per skill level; `desc` refers to the first row's entries. */
  params: readonly (readonly string[])[];
}

/** Character facts that a shared effect rule may depend on. */
export interface CharacterContext {
  id?: number;
  name?: string;
  /** Total resonance efficiency from the character sheet, in percentage points. */
  resonanceEfficiency?: number;
}

/** A percentage-point bonus outside the echo substats, such as an always-on sonata effect. */
export type EchoStatBonusKey =
  | 'hpPercent'
  | 'atkPercent'
  | 'defPercent'
  | 'energyRegen'
  | 'critRate'
  | 'critDmg'
  | 'elementDmg'
  | 'healingBonus'
  | 'basicDmg'
  | 'heavyDmg'
  | 'resonanceSkillDmg'
  | 'resonanceLiberationDmg';

export interface EchoStatBonus {
  key: EchoStatBonusKey;
  amount: number;
}

/** Nanoka data version the effect text and parameters were copied from. */
export const EFFECT_DATA_VERSION = '3.8';

export const SONATA_EFFECT_SOURCE = `https://static.nanoka.cc/ww/${EFFECT_DATA_VERSION}/zh/sonata.json`;

/** One file per echo; `{id}` is the echo's numeric id, such as `6000115`. */
export const LEAD_ECHO_EFFECT_SOURCE = `https://static.nanoka.cc/ww/${EFFECT_DATA_VERSION}/zh/echo/{id}.json`;
