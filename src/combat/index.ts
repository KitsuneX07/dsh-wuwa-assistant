import { prepareTemplate } from './builds/templates.ts';
export { prepareTemplate };
import { yinlin } from './characters/1_0/吟霖/index.ts';
import { rates as yinlinRates } from './characters/1_0/吟霖/data.ts';
import { jiyan } from './characters/1_0/忌炎/index.ts';
import { rates as jiyanRates } from './characters/1_0/忌炎/data.ts';
import { sanhua } from './characters/1_0/散华/index.ts';
import { rates as sanhuaRates } from './characters/1_0/散华/data.ts';
import { rates as verinaRates } from './characters/1_0/维里奈/data.ts';
import { rates as roverRates } from './characters/1_0/漂泊者-湮灭/rates.ts';
import { settleDamage, type DamageSetup } from './engine/settlement.ts';
import { verina } from './characters/1_0/维里奈/index.ts';
import { havocRover } from './characters/1_0/漂泊者-湮灭/index.ts';
import { startBattle } from './engine/battle.ts';
import type { BattleOptions, BattleEvent } from './engine/model.ts';
export { TARGET_CONDITIONS } from './engine/model.ts';
export { equipmentNeedsHp } from './engine/equipment.ts';

export type {
  BattleOptions,
  BattleEvent,
  Input,
  Command,
  Blocked,
  Resource,
  ResourceKind,
  Confidence,
} from './engine/model.ts';

export type { Estimate, UsedEstimate } from './engine/estimates.ts';
export { calculateDirectDamage, type DirectDamageInput } from './engine/damage.ts';
export { settleHavocRoverDamage, type HavocRoverDamageSetup } from './characters/1_0/漂泊者-湮灭/damage.ts';

export type { DamageSetup };
const models = [
  { model: yinlin, rates: yinlinRates, element: 'electro' },
  { model: jiyan, rates: jiyanRates, element: 'aero' },
  { model: sanhua, rates: sanhuaRates, element: 'glacio' },
  { model: havocRover, rates: roverRates, element: 'havoc' },
  { model: verina, rates: verinaRates, element: 'spectro' },
] as const;
function lookup(character: number) {
  const entry = models.find(({ model }) => model.id === character);
  if (!entry) throw new RangeError('unknown_character');
  return entry;
}
// Sanhua can also land Havoc hits with her lead Echo. Resolve missing Echo resistance per hit.
export function validResistances(character: number, enemy: Partial<DamageSetup['enemy']>) {
  const { element } = lookup(character);
  if (enemy[`${element}Resistance`] === undefined) return false;
  if (element !== 'electro' && enemy.electroResistance !== undefined) return false;
  if (element !== 'aero' && enemy.aeroResistance !== undefined) return false;
  if (element !== 'glacio' && enemy.glacioResistance !== undefined) return false;
  if (element !== 'spectro' && enemy.spectroResistance !== undefined) return false;
  return element === 'havoc' || element === 'glacio' || enemy.havocResistance === undefined;
}
export function settleCharacterDamage(
  character: number,
  events: readonly (readonly BattleEvent[])[],
  setup: DamageSetup | undefined = prepareTemplate(character)?.setup,
) {
  const { rates, element } = lookup(character);
  if (!setup) throw new RangeError('missing_build');
  if (!validResistances(character, setup.enemy)) throw new RangeError('invalid_resistance');
  return settleDamage(character, rates, events, setup, element);
}

// Explicit build inputs are complete overrides. Never mix saved or test equipment with a template.
function defaultBuild(options: BattleOptions) {
  if (
    options.sequence !== undefined ||
    options.passives !== undefined ||
    options.equipment !== undefined ||
    options.healingStats !== undefined
  )
    return;
  return prepareTemplate(options.character);
}
function withBuild(options: BattleOptions, build: ReturnType<typeof prepareTemplate>) {
  if (!build) return options;
  const { sequence, passives, equipment, healingStats } = build;
  return { ...options, sequence, passives, equipment, healingStats };
}
export function createBattle(options: BattleOptions) {
  return startBattle(lookup(options.character).model, withBuild(options, defaultBuild(options)));
}
export { 千古洑流 } from './weapons/迅刀/千古洑流/index.ts';
export { 源能机锋 } from './weapons/长刃/源能机锋/index.ts';
export { 浩境粼光 } from './weapons/长刃/浩境粼光/index.ts';
export { 镭射切变 } from './weapons/迅刀/镭射切变/index.ts';
export { 相位涟漪 } from './weapons/佩枪/相位涟漪/index.ts';
export { 停驻之烟 } from './weapons/佩枪/停驻之烟/index.ts';
export { 擎渊怒涛 } from './weapons/臂铠/擎渊怒涛/index.ts';
export { 脉冲协臂 } from './weapons/臂铠/脉冲协臂/index.ts';
export { 玻色星仪 } from './weapons/音感仪/玻色星仪/index.ts';
export { 漪澜浮录 } from './weapons/音感仪/漪澜浮录/index.ts';
export { 梦魇无冠者 } from './echoes/梦魇·无冠者/index.ts';
export { 沉日劫明 } from './sonatas/沉日劫明/index.ts';
export { 奇幻变奏 } from './weapons/音感仪/奇幻变奏/index.ts';
export { 隐世回光 } from './sonatas/隐世回光/index.ts';
export { 无归的谬误 } from './echoes/无归的谬误/index.ts';
export { 无常凶鹭 } from './echoes/无常凶鹭/index.ts';

import {
  startTeam,
  readLedger,
  type TeamMember,
  type SwapMode,
  type TeamStep,
  type LedgerEntry,
} from './engine/team.ts';
export type { TeamMember, SwapMode, TeamStep, LedgerEntry };
export { readLedger };
export function createTeam(...args: [members: readonly TeamMember[]]) {
  // 已删除的严格模式与诊断选项不再被静默忽略。
  if (args.length > 1) throw new RangeError('unsupported_options');
  if (args.length !== 1) throw new RangeError('invalid_team');
  const members = args[0].map(member => {
    const build = defaultBuild(member);
    if (!build) return member;
    return { ...withBuild(member, build), energyRegen: member.energyRegen ?? build.panel.stats.共鸣效率 / 100 };
  });
  return startTeam(members, lookup);
}
export { 轻云出月 } from './sonatas/轻云出月/index.ts';
