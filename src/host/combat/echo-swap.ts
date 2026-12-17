// Explicit echo swaps and contribution deltas with a fresh sonata-tier recomputation.
//
// Evidence for the rules enforced here:
// - Echo cost is 1, 3 or 4 and a loadout of up to five echoes totals at most 12 points
//   (`src/host/tools/score.ts` restricts echo cost to [1, 3, 4]; `templates.generated.json`
//   totals 12 across five slots).
// - Sonata pieces follow `src/client/effects/sonata-bonuses.ts` and
//   `test/sonata-bonuses.test.ts`: every equipped echo counts, including duplicate echo kinds;
//   each set counts independently; thresholds may be 1, 2, 3 or 5
//   (`dev-docs/combat/combat-data-and-formulas.md` §2.4).
// - Tiers and their contributions are read only from the frozen `rebuild.sonataCatalog`
//   (which contains inactive tiers too). Missing evidence is reported as an error instead of
//   inventing a tier or contribution.

import type {
  ContributionStat,
  EchoBuildInput,
  RebuildInput,
  SonataTierBuildInput,
  StatContribution,
} from '../../shared/combat/contracts.ts';
import type { EchoSwap } from '../../shared/combat/service.ts';
import { equipmentStatUnit } from './build.ts';

const ECHO_SLOTS = 5;
const MAX_ECHO_COST = 12;
const LEGAL_ECHO_COSTS = new Set([1, 3, 4]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSlot(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < ECHO_SLOTS;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function isEchoCost(value: unknown): value is number {
  return typeof value === 'number' && LEGAL_ECHO_COSTS.has(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

interface CheckedContribution {
  stat: ContributionStat;
  amount: number;
  unit: 'points' | 'percent';
}

function checkContribution(
  part: unknown,
  path: string,
): { ok: true; value: CheckedContribution } | { ok: false; error: string } {
  if (!isRecord(part)) return { ok: false, error: `${path} must be an object` };
  if (typeof part.stat !== 'string' || part.stat === '') {
    return { ok: false, error: `${path}.stat must be a stat key` };
  }
  const unit = equipmentStatUnit(part.stat);
  if (!unit) return { ok: false, error: `${path}.stat "${part.stat}" is not an equipment stat` };
  if (part.unit !== unit) return { ok: false, error: `${path}.unit must be "${unit}" for ${part.stat}` };
  if (!isFiniteNumber(part.amount)) return { ok: false, error: `${path}.amount must be a finite number` };
  if (part.amount < 0) return { ok: false, error: `${path}.amount cannot be negative` };
  return { ok: true, value: { stat: part.stat as ContributionStat, amount: part.amount, unit } };
}

function cloneEcho(echo: EchoBuildInput): EchoBuildInput {
  return { ...echo, contributions: echo.contributions.map(part => ({ ...part })) };
}

function cloneTier(tier: SonataTierBuildInput): SonataTierBuildInput {
  return { ...tier, contributions: tier.contributions.map(part => ({ ...part })) };
}

function applyChanges(
  echo: EchoBuildInput,
  changes: NonNullable<EchoSwap['changes']>,
  slot: number,
  path: string,
): { ok: true; echo: EchoBuildInput } | { ok: false; error: string } {
  if (!Array.isArray(changes) || changes.length === 0) {
    return { ok: false, error: `${path} must be a non-empty array` };
  }
  if (!Array.isArray(echo.contributions)) {
    return { ok: false, error: `echo in slot ${slot} has no contributions array` };
  }
  const contributions: StatContribution[] = echo.contributions.map(part => ({ ...part }));
  for (const [index, change] of changes.entries()) {
    const changePath = `${path}[${index}]`;
    if (!isRecord(change)) return { ok: false, error: `${changePath} must be an object` };
    if (typeof change.stat !== 'string' || change.stat === '') {
      return { ok: false, error: `${changePath}.stat must be a stat key` };
    }
    const unit = equipmentStatUnit(change.stat);
    if (!unit) return { ok: false, error: `${changePath}.stat "${change.stat}" is not an equipment stat` };
    if (!isFiniteNumber(change.amount)) {
      return { ok: false, error: `${changePath}.amount must be a finite number` };
    }
    const delta = change.amount;
    // Prefer a non-lead line when duplicate stats exist: the caller strips/recomputes lead lines
    // after this call, so a delta must survive on the regular contribution.
    const matches = contributions.filter(part => part.stat === change.stat);
    const target =
      matches.find(part => !(typeof part.origin === 'string' && part.origin.includes(':lead:'))) ?? matches[0];
    if (target) {
      if (target.unit !== unit) {
        return { ok: false, error: `${changePath}.stat ${change.stat} requires unit "${unit}"` };
      }
      if (!isFiniteNumber(target.amount)) {
        return { ok: false, error: `echo in slot ${slot}: contribution ${change.stat} has a non-finite amount` };
      }
      const next = target.amount + delta;
      if (!Number.isFinite(next)) {
        return { ok: false, error: `${changePath}.amount makes ${change.stat} non-finite` };
      }
      if (next < 0) {
        return { ok: false, error: `${changePath}.amount would make ${change.stat} negative (${next})` };
      }
      const targetIndex = contributions.indexOf(target);
      if (targetIndex >= 0) {
        const existing = contributions[targetIndex] as StatContribution;
        contributions[targetIndex] = { ...existing, amount: next };
      }
    } else {
      if (delta < 0) {
        return { ok: false, error: `${changePath}.amount would make ${change.stat} negative` };
      }
      if (delta > 0) {
        contributions.push({
          stat: change.stat as ContributionStat,
          amount: delta,
          unit,
          origin: `trial:echo:${slot}:${change.stat}`,
          confidence: 'stated',
        });
      }
    }
  }
  return { ok: true, echo: { ...echo, contributions } };
}

/**
 * Apply explicit echo replacements/changes by slot and recompute sonata tiers from the frozen
 * catalogue. `from` is resolved upstream into `echo`; this function rejects an unresolved
 * `from` field. Inputs are never mutated and the result shares no contribution objects with them.
 */
export function swapEchoes(
  rebuild: RebuildInput,
  swaps: EchoSwap[],
): { echoes: EchoBuildInput[]; sonataTiers: SonataTierBuildInput[] } | { error: string } {
  if (!Array.isArray(swaps) || swaps.length === 0) {
    return { error: 'echo swaps must be a non-empty array' };
  }
  if (!rebuild || !isRecord(rebuild) || !Array.isArray(rebuild.echoes)) {
    return { error: 'rebuild.echoes must be an array' };
  }

  const result: EchoBuildInput[] = [];
  const indexBySlot = new Map<number, number>();
  for (const [index, raw] of rebuild.echoes.entries()) {
    if (!isRecord(raw)) return { error: `rebuild.echoes[${index}] must be an object` };
    if (!Array.isArray(raw.contributions)) {
      return { error: `rebuild.echoes[${index}].contributions must be an array` };
    }
    const echo = raw;
    if (echo.slot !== undefined) {
      if (!isSlot(echo.slot)) return { error: `rebuild.echoes[${index}].slot must be an integer from 0 to 4` };
      if (indexBySlot.has(echo.slot)) {
        return { error: `rebuild.echoes has conflicting echoes in slot ${echo.slot}` };
      }
      indexBySlot.set(echo.slot, index);
    }
    result.push(cloneEcho(echo));
  }
  if (result.length > ECHO_SLOTS) {
    return { error: `rebuild.echoes has more than ${ECHO_SLOTS} echoes` };
  }

  const swapSlots = new Set<number>();
  for (const [index, swap] of swaps.entries()) {
    const path = `swap[${index}]`;
    if (!isRecord(swap)) return { error: `${path} must be an object` };
    const payload = swap as EchoSwap;
    if (!isSlot(payload.slot)) {
      return { error: `${path}.slot must be an integer from 0 to 4` };
    }
    if (swapSlots.has(payload.slot)) return { error: `${path}.slot duplicates slot ${payload.slot}` };
    swapSlots.add(payload.slot);

    const provided = [
      payload.from === undefined ? undefined : 'from',
      payload.echo === undefined ? undefined : 'echo',
      payload.changes === undefined ? undefined : 'changes',
    ].filter((kind): kind is string => kind !== undefined);
    if (provided.length !== 1) {
      return { error: `${path} must provide exactly one of from, echo or changes` };
    }
    if (payload.from !== undefined) {
      return { error: `${path}.from must be resolved into a concrete echo before swapping` };
    }

    if (payload.echo !== undefined) {
      const candidate = payload.echo;
      if (!isRecord(candidate)) return { error: `${path}.echo must be an object` };
      if (!isPositiveInteger(candidate.id)) {
        return { error: `${path}.echo.id must be a positive integer` };
      }
      if (!isEchoCost(candidate.cost)) {
        return { error: `${path}.echo.cost must be 1, 3 or 4` };
      }
      if (!isPositiveInteger(candidate.setId)) {
        return { error: `${path}.echo.setId must be a positive integer` };
      }
      if (candidate.slot !== undefined) {
        if (!isSlot(candidate.slot)) {
          return { error: `${path}.echo.slot must be an integer from 0 to 4` };
        }
        if (candidate.slot !== payload.slot) {
          return { error: `${path}.echo.slot ${candidate.slot} conflicts with target slot ${payload.slot}` };
        }
      }
      if (!Array.isArray(candidate.contributions)) {
        return { error: `${path}.echo.contributions must be an array` };
      }
      const contributions: StatContribution[] = [];
      for (const [partIndex, part] of candidate.contributions.entries()) {
        const checked = checkContribution(part, `${path}.echo.contributions[${partIndex}]`);
        if (!checked.ok) return { error: checked.error };
        contributions.push({
          stat: checked.value.stat,
          amount: checked.value.amount,
          unit: checked.value.unit,
          // Fresh origin for the target slot: never keep the source slot's origin (from mapping).
          origin: `echo:${payload.slot}`,
          confidence: 'stated',
        });
      }
      const nextEcho: EchoBuildInput = {
        id: candidate.id,
        slot: payload.slot,
        cost: candidate.cost,
        setId: candidate.setId,
        contributions,
      };
      const existingIndex = indexBySlot.get(payload.slot);
      if (existingIndex === undefined) {
        if (result.length >= ECHO_SLOTS) {
          return { error: `${path}.echo cannot be added: a loadout holds at most ${ECHO_SLOTS} echoes` };
        }
        indexBySlot.set(payload.slot, result.length);
        result.push(nextEcho);
      } else {
        result[existingIndex] = nextEcho;
      }
      continue;
    }

    const changes = payload.changes;
    if (changes === undefined) return { error: `${path} must provide echo or changes` };
    if (!Array.isArray(changes) || changes.length === 0) {
      return { error: `${path}.changes must be a non-empty array` };
    }
    const targetIndex = indexBySlot.get(payload.slot);
    if (targetIndex === undefined) {
      return { error: `${path} has no echo in slot ${payload.slot} to change` };
    }
    const updated = applyChanges(result[targetIndex], changes, payload.slot, `${path}.changes`);
    if (!updated.ok) return { error: updated.error };
    result[targetIndex] = updated.echo;
  }

  // Validate the final loadout's metadata and total cost.
  let totalCost = 0;
  for (const [index, echo] of result.entries()) {
    const slotLabel = echo.slot === undefined ? `index ${index}` : `slot ${echo.slot}`;
    if (!isPositiveInteger(echo.id)) return { error: `echo in ${slotLabel}: id must be a positive integer` };
    if (!isEchoCost(echo.cost)) return { error: `echo in ${slotLabel}: cost metadata must be 1, 3 or 4` };
    if (!isPositiveInteger(echo.setId)) return { error: `echo in ${slotLabel}: setId metadata is missing` };
    if (!Array.isArray(echo.contributions)) return { error: `echo in ${slotLabel}: contributions must be an array` };
    totalCost += echo.cost;
  }
  if (totalCost > MAX_ECHO_COST) {
    return { error: `total echo cost ${totalCost} exceeds the cap ${MAX_ECHO_COST}` };
  }

  // Recompute sonata tiers from the frozen catalogue; every equipped echo counts once, including
  // duplicate echo kinds, and each set counts independently.
  const catalog = rebuild.sonataCatalog;
  if (!Array.isArray(catalog)) {
    return { error: 'rebuild.sonataCatalog is missing; sonata tiers cannot be recomputed' };
  }
  const tierKeys = new Set<string>();
  const catalogSets = new Set<number>();
  for (const [index, raw] of catalog.entries()) {
    const path = `sonataCatalog[${index}]`;
    if (!isRecord(raw)) return { error: `${path} must be an object` };
    if (!isPositiveInteger(raw.setId)) return { error: `${path}.setId must be a positive integer` };
    if (!isPositiveInteger(raw.pieces)) return { error: `${path}.pieces must be a positive integer` };
    if (raw.decision !== 'static' && raw.decision !== 'conditional') {
      return { error: `${path}.decision must be "static" or "conditional"` };
    }
    if (!Array.isArray(raw.contributions)) return { error: `${path}.contributions must be an array` };
    const key = `${raw.setId}:${raw.pieces}`;
    if (tierKeys.has(key)) return { error: `${path} duplicates sonata tier ${key}` };
    tierKeys.add(key);
    catalogSets.add(raw.setId);
    for (const [partIndex, part] of raw.contributions.entries()) {
      const checked = checkContribution(part, `${path}.contributions[${partIndex}]`);
      if (!checked.ok) return { error: checked.error };
    }
  }

  const counts = new Map<number, number>();
  for (const echo of result) {
    counts.set(echo.setId as number, (counts.get(echo.setId as number) ?? 0) + 1);
  }
  for (const setId of counts.keys()) {
    if (!catalogSets.has(setId)) {
      return { error: `sonataCatalog has no tier evidence for equipped set ${setId}` };
    }
  }

  const sonataTiers: SonataTierBuildInput[] = [];
  for (const tier of catalog) {
    const equipped = counts.get(tier.setId) ?? 0;
    if (equipped >= tier.pieces) sonataTiers.push(cloneTier(tier));
  }

  return { echoes: result, sonataTiers };
}
