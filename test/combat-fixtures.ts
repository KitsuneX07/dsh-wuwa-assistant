// Desensitized fixtures for the combat kernel tests. Every number here is either a documented
// worked example (dev-docs/combat/combat-data-and-formulas.md) or a synthetic value that makes one
// rounding step visible. No account, capture or private cache data is used.

import type {
  CombatEffect,
  CombatSnapshot,
  DamageEntry,
  EnemyState,
  RebuildInput,
} from '../src/shared/combat/contracts.ts';
import { buildFromManual, characterFromBuild } from '../src/host/combat/build.ts';
import { createSnapshot } from '../src/host/combat/snapshot.ts';
import type { SnapshotDraft } from '../src/host/combat/snapshot.ts';

export const GAME_DATA = { kind: 'nanoka' as const, version: '3.8', lang: 'zh' };
export const PERSONAL = { kind: 'kurobbs' as const, fetchedAt: '2026-12-13T08:24:57.797Z' };

export const enemy90: EnemyState = {
  id: 'enemy-90',
  label: 'synthetic level 90',
  level: 90,
  resistance: { 冷凝: 10, 热熔: 10, 导电: 10, 气动: 10, 衍射: 10, 湮灭: 10 },
};

export function enemyWith(resistance: EnemyState['resistance'], level = 90): EnemyState {
  return { id: `enemy-${level}`, level, resistance };
}

/** The shared environment from the fixed examples: level 90 vs level 90, 10% resistance. */
export function exampleCharacter(id = 1001, stats: Record<string, number> = {}): SnapshotDraft['characters'][number] {
  const build = buildFromManual({
    stats: {
      atk: 2000,
      hp: 20000,
      def: 2000,
      critRate: 60,
      critDmg: 220,
      energyRegen: 100,
      'elementDmg:冷凝': 40,
      skillDmg: 30,
      basicDmg: 30,
      ...stats,
    },
  });
  return characterFromBuild({ id, name: `synthetic-${id}`, level: 90, element: '冷凝' }, build);
}

export function sanhuaCharacter(): SnapshotDraft['characters'][number] {
  const build = buildFromManual({
    stats: {
      atk: 2000,
      hp: 20000,
      def: 2000,
      critRate: 0,
      critDmg: 150,
      'elementDmg:冷凝': 40,
    },
  });
  return characterFromBuild({ id: 1102, name: 'synthetic-sanhua', level: 90, element: '冷凝' }, build);
}

export function entry(partial: Partial<DamageEntry> & Pick<DamageEntry, 'id' | 'ownerId' | 'damageType'>): DamageEntry {
  return {
    turnId: 'turn-1',
    skill: { type: '共鸣技能', name: 'synthetic skill' },
    formula: 'direct',
    element: 1,
    baseStat: 'atk',
    multiplier: { kind: 'manual', percent: 100 },
    hits: 1,
    canCrit: true,
    source: { kind: 'manual', note: 'test fixture' },
    ...partial,
  };
}

export function effect(partial: Partial<CombatEffect> & Pick<CombatEffect, 'id' | 'kind' | 'value'>): CombatEffect {
  return {
    unit: 'percent',
    scope: { kind: 'global' },
    source: { kind: 'rule', note: 'test fixture' },
    ...partial,
  };
}

export interface DraftOptions {
  characters?: SnapshotDraft['characters'];
  entries?: DamageEntry[];
  effects?: CombatEffect[];
  enemies?: EnemyState[];
  turns?: SnapshotDraft['turns'];
  conditions?: string[];
  personal?: SnapshotDraft['provenance']['personal'];
}

export function draft(options: DraftOptions = {}): SnapshotDraft {
  return {
    provenance: { gameData: GAME_DATA, personal: options.personal ?? PERSONAL },
    characters: options.characters ?? [exampleCharacter()],
    enemies: options.enemies ?? [enemy90],
    entries: options.entries ?? [],
    effects: options.effects ?? [],
    turns: options.turns ?? [{ id: 'turn-1', label: 'round 1' }],
    conditions: options.conditions ?? [],
  };
}

/** Self-contained rebuild input used by the re-equip tests: base + one node + weapon + echo. */
export function rebuildInput(overrides: Partial<RebuildInput> = {}): RebuildInput {
  return {
    base: { hp: 10000, atk: 1000, def: 500 },
    element: '冷凝',
    nodeState: 'complete',
    nodes: [
      { stat: 'atkPct', amount: 20, unit: 'percent', origin: 'node:test', confidence: 'stated' },
      { stat: 'elementDmg:冷凝', amount: 10, unit: 'percent', origin: 'node:test', confidence: 'stated' },
    ],
    weapon: {
      id: 21000001,
      attack: 500,
      secondary: [
        { stat: 'critRate', amount: 24.3, unit: 'percent', origin: 'nanoka:weapon-stats', confidence: 'stated' },
      ],
      passive: {
        status: 'applied',
        contributions: [
          { stat: 'energyRegen', amount: 25.6, unit: 'percent', origin: 'weapon-effect:param0', confidence: 'stated' },
        ],
        affectedStats: [],
      },
    },
    echoes: [
      {
        id: 390000001,
        slot: 0,
        contributions: [
          { stat: 'critDmg', amount: 22, unit: 'percent', origin: 'echo:0', confidence: 'stated', resolution: 0.05 },
        ],
      },
    ],
    sonataTiers: [],
    weakness: { offTuneRate: 100, breakBonus: 0 },
    ...overrides,
  };
}

/** A serialized snapshot for tests that only need a stable input. */
export function snapshotReportInput(options: DraftOptions = {}): CombatSnapshot {
  const created = createSnapshot(draft(options));
  if (!created.ok) throw new Error(created.issues.map(item => item.detail).join('; '));
  return created.snapshot;
}
