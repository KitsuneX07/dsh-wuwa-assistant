// Static panel audit: compare the saved personal panel with the equipment rebuild.
//
// The audit is row-driven by what the panel actually displays. Rebuilds always carry zero rows for
// every element and may omit optional buckets; auditing those absent zero rows as if they were
// panel rows would invent mismatches. Key basic rows (hp/atk/def/crit/...) are the exception: a
// panel without them cannot be compared reliably, so their absence is reported as an issue. Rows
// the rebuild carries but the panel does not display are never treated as missing panel rows.
//
// Tolerance follows dev-docs/combat/combat-panel-reconstruction.md and the experiment's
// compare.mjs interval model:
//   percent row  [-Σ inputError, 0.1pp + Σ inputError]
//   points row   [-Σ inputError, 1pt + Σ inputError]
//   absolute row [-(1 + Σ inputError), +(1 + Σ inputError)]
// Σ inputError is gathered from the rebuild's own contributions: raw Nanoka values carry no error,
// values read from display strings carry half a display step (0.05pp / 0.5pt), and a percentage
// error on an absolute row is multiplied by that row's white value.

import type { CharacterBuild, CombatCharacter, StatContribution } from '../../shared/combat/contracts.ts';
import type { PanelAudit } from '../../shared/combat/service.ts';
import { statUnit } from '../../shared/combat/units.ts';
import { buildFromRebuild } from './build.ts';

const KEY_BASICS = ['hp', 'atk', 'def', 'critRate', 'critDmg', 'energyRegen'] as const;
const QUANTUM = 1e-9;

type AuditRow = PanelAudit['rows'][number];

function round6(value: number): number {
  return Number(value.toFixed(6)) || 0;
}

function finiteValue(value: number | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function percentileError(contributions: StatContribution[], stat: string): number {
  const keys = stat.startsWith('elementDmg:') ? new Set([stat, 'allDmg']) : new Set([stat]);
  let error = 0;
  for (const contribution of contributions) {
    if (keys.has(contribution.stat)) error += contribution.resolution ?? 0;
  }
  return error;
}

function absoluteError(build: CharacterBuild, contributions: StatContribution[], stat: string): number {
  const base = stat === 'hp' || stat === 'atk' || stat === 'def' ? build.bases?.[stat] : undefined;
  const white = Math.abs(base?.white ?? 0);
  const percentKey = `${stat}Pct`;
  const flatKey = `${stat}Flat`;
  let error = 0;
  for (const contribution of contributions) {
    const resolution = contribution.resolution ?? 0;
    if (resolution === 0) continue;
    if (contribution.stat === percentKey) error += (white * resolution) / 100;
    else if (contribution.stat === flatKey) error += resolution;
  }
  return error;
}

/** Summed half-step error of every rebuild input that carries display precision. */
function inputError(build: CharacterBuild, stat: string): number {
  if (statUnit(stat) === 'absolute') return absoluteError(build, build.contributions, stat);
  return percentileError(build.contributions, stat);
}

/** Accepted delta interval (`rebuilt - panel`) for one row in its own unit. */
function tolerance(build: CharacterBuild, stat: string): { min: number; max: number } {
  const unit = statUnit(stat);
  const error = round6(inputError(build, stat));
  if (unit === 'absolute') {
    const bound = round6(1 + error);
    return { min: -bound, max: bound };
  }
  const step = unit === 'points' ? 1 : 0.1;
  return { min: round6(-error), max: round6(step + error) };
}

function makeRow(build: CharacterBuild, stat: string, panel: number | null, rebuilt: number | null): AuditRow {
  const { min, max } = tolerance(build, stat);
  const delta = panel === null || rebuilt === null ? null : round6(rebuilt - panel);
  return { stat, panel, rebuilt, delta, min, max };
}

export function auditPanel(character: CombatCharacter): PanelAudit {
  const characterId = character.id;
  if (character.template) {
    return {
      characterId,
      status: 'template',
      rows: [],
      issues: ['template build has no personal panel to audit'],
    };
  }
  if (!character.rebuild) {
    return {
      characterId,
      status: 'unavailable',
      rows: [],
      issues: ['no frozen rebuild input; the personal panel cannot be reconstructed'],
    };
  }
  if (character.build.mode !== 'panel') {
    return {
      characterId,
      status: 'unavailable',
      rows: [],
      issues: [`personal panel unavailable: build mode is ${character.build.mode}`],
    };
  }

  const panelBuild = character.build;
  const rebuiltBuild = buildFromRebuild(character.rebuild);
  const rows: AuditRow[] = [];
  const issues: string[] = [];
  const seen = new Set<string>();

  // Rows the panel actually displays are compared as-is.
  for (const stat of Object.keys(panelBuild.stats)) {
    const panel = finiteValue(panelBuild.stats[stat]);
    if (panel === null) continue;
    const rebuilt = finiteValue(rebuiltBuild.stats[stat]);
    const row = makeRow(rebuiltBuild, stat, panel, rebuilt);
    rows.push(row);
    seen.add(stat);
    if (rebuilt === null) {
      issues.push(`missing rebuilt value for panel row: ${stat} (panel ${panel})`);
      continue;
    }
    const delta = row.delta as number;
    if (delta < row.min - QUANTUM || delta > row.max + QUANTUM) {
      issues.push(
        `row ${stat} beyond tolerance: panel ${panel}, rebuilt ${rebuilt}, delta ${delta}, allowed [${row.min}, ${row.max}]`,
      );
    }
  }

  // Missing key basic rows are reported even though they are not panel rows.
  for (const stat of KEY_BASICS) {
    if (seen.has(stat)) continue;
    const rebuilt = finiteValue(rebuiltBuild.stats[stat]);
    rows.push(makeRow(rebuiltBuild, stat, null, rebuilt));
    issues.push(`missing panel basic row: ${stat}`);
    if (rebuilt === null) issues.push(`missing rebuilt value for basic stat: ${stat}`);
    seen.add(stat);
  }

  return {
    characterId,
    status: issues.length === 0 ? 'matched' : 'mismatch',
    rows,
    issues,
  };
}
