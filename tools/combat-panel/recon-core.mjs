// Shared plumbing for the AFYG ⇄ kernel per-entry reconciliation.
//
// Two panels are compared per damage entry, and only one of them is the number damage actually reads:
// - AFYG: `computeWithCore(...)` returns the *core* panes (`damage.panel` / `damage.target`), i.e. the
//   folded per-entry panel **after** the compiled per-entry buffs wrote into it (element/type bonuses
//   are mounted as per-entry `bonusDmg` writes by `compile.ts`). `resolveEntry(...).panel` is the
//   pre-fold representation and must not be used for a difference.
// - kernel: `settleSnapshot` reports the resolved zones per entry; the input primitives behind them
//   are the frozen build (`character.build.stats` / `.bases`) plus the applied effect decisions.
//
// `deltasOf` turns one entry's two panels into the kernel effect values that make the kernel read the
// same primitives AFYG read. Everything here is read-only analysis.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build as esbuild } from 'esbuild';
import { settle } from '../../src/host/combat/index.ts';
import { createSnapshot } from '../../src/host/combat/snapshot.ts';
import { effectUnit } from '../../src/shared/combat/contracts.ts';
import { equip } from './xinsuoli-loadout.mjs';
import project from './fixtures/afyg-xinsuoli.json' with { type: 'json' };

export { project };

export function parts(ratio) {
  const body = ratio.replace(/生命$/, '');
  return body.split('+').map(text => {
    const [value, count] = text.split('*');
    return { value: Math.round(Number(value.replace('%', '')) * 100), count: count === undefined ? 1 : Number(count) };
  });
}

/** AFYG's own entry list for the project's damage blocks (one entry per ratio component). */
export function entriesOf(project) {
  const blocks = new Map(project.timeline.damageBlocks.map(block => [block.id, block]));
  const entries = [];
  const bindingHits = new Map();
  for (const binding of project.buffBindings) {
    const block = blocks.get(binding.damageBlock);
    if (binding.label.startsWith('nd|')) {
      const entry = block.nonDirectEntries[0];
      const ids = [`${block.id}-nd0`];
      bindingHits.set(binding.entry, ids);
      entries.push({
        id: ids[0],
        character: entry.responders[0],
        skillType: '谐度破坏',
        hitName: entry.name,
        displayName: entry.name,
        formula: 'tune',
        ratioValue: 1600,
        ratioUnit: '%',
        damageBaseType: '偏谐系数',
        damageElement: '物理',
        sourceTimelineBlockId: block.id,
        hits: 1,
        damageTypes: ['处决'],
      });
      continue;
    }
    const [skillType, rest] = binding.label.split('|');
    const hitName = rest.split('#')[0];
    const row = block.skillHits.findIndex(hit => hit.skillType === skillType && hit.hitName === hitName);
    const hit = block.skillHits[row];
    const ids = parts(hit.ratio).map((part, order) => `${block.id}-${row}-${order}`);
    bindingHits.set(binding.entry, ids);
    parts(hit.ratio).forEach((part, order) => {
      entries.push({
        id: ids[order],
        character: hit.character,
        skillType,
        hitName,
        displayName: hitName,
        formula: 'direct',
        ratioValue: part.value / 100,
        ratioUnit: '%',
        damageBaseType: hit.ratio.includes('生命') ? '生命' : '攻击',
        damageElement: hit.element,
        sourceTimelineBlockId: block.id,
        hits: part.count * hit.hits,
      });
    });
  }
  return { entries, bindingHits };
}

async function info(kind, name) {
  const url = `https://wuwa-afyg-share.200503.xyz/api/game/info/${kind}/${encodeURIComponent(name)}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  assert.ok(response.ok, `${url} ${response.status}`);
  return (await response.json()).info;
}

/** Bundle AFYG's facade so the toolbox side is exercised through its own compile + core. */
export async function loadAfyg() {
  const root = resolve('slop/wuwa-afyg-tool');
  const src = join(root, 'src');
  const built = await esbuild({
    stdin: {
      contents: "export { computeWithCore, computeAllViaCore } from '$lib/calc/compute-facade'",
      loader: 'ts',
      resolveDir: src,
    },
    tsconfigRaw: {},
    alias: {
      $lib: join(src, 'lib'),
      '$coconut-core': join(src, 'coconut-core'),
      '$coconut-config': join(src, 'coconut-config'),
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
  });
  return import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`);
}

/** AFYG's per-entry core damage objects, keyed by entry id. */
export async function afygDamages(computeWithCore, { keyByEntry = true } = {}) {
  const team = project.current.team;
  const [characters, weapons] = await Promise.all([
    Promise.all(team.map(slot => info('character', slot.character))),
    Promise.all(team.map(slot => info('weapon', slot.weapon))),
  ]);
  const { entries, bindingHits } = entriesOf(project);
  const bindings = keyByEntry
    ? Object.fromEntries(
        [...bindingHits].flatMap(([entry, ids]) => {
          const binding = project.buffBindings.find(item => item.entry === entry);
          return ids.map(id => [id, binding.buffs]);
        }),
      )
    : Object.fromEntries(
        project.buffBindings.map(binding => [`${binding.damageBlock}-${binding.label}`, binding.buffs]),
      );
  const { result } = computeWithCore({
    entries,
    buffs: project.buffDeclarations,
    bindings,
    config: { characters: team.map(slot => ({ echoes: slot.echoes })), enemy: project.enemy },
    team: team.map(slot => ({ ...slot, triggerSets: slot.sets })),
    charInfo: Object.fromEntries(team.map((slot, i) => [slot.character, characters[i]])),
    weaponInfo: Object.fromEntries(team.map((slot, i) => [slot.weapon, weapons[i]])),
    profile: project.current.conditionProfile,
  });
  return {
    entries,
    bindingHits,
    damages: new Map(result.damages.map(damage => [entries[damage.entryIndex].id, damage])),
  };
}

/** The frozen plan, re-equipped from the project's own echoes. */
export function restorePlan() {
  return equip(JSON.parse(readFileSync(new URL('./fixtures/xinsuoli-plan.json', import.meta.url), 'utf8')), project);
}

/** Build the snapshot for the given rounds (the plan-level effect list stays empty). */
export function planSnapshot(restored, rounds) {
  const built = createSnapshot({ ...restored, plan: { ...restored.plan, effects: [], rounds } });
  assert.ok(built.ok, JSON.stringify(built.issues));
  return built.snapshot;
}

/** Settle the plan with the given rounds. */
export function settlePlan(restored, rounds) {
  const report = settle(planSnapshot(restored, rounds));
  assert.ok(!report.blocked, JSON.stringify(report.issues));
  assert.deepEqual(report.reconciliation.skippedEntries, []);
  return report;
}

/** hitId → roundId, so a per-entry delta becomes a round-scoped effect. */
export function roundsByHit(restored) {
  const idToRound = new Map();
  for (const round of restored.plan.rounds)
    for (const step of round.steps ?? []) for (const hit of step.hits) idToRound.set(hit.id, round.id);
  return idToRound;
}

const MULTIPLY_KINDS = new Set(['specialMultiplier']);

/** Sum of the effect decisions a settled entry actually applied, per effect kind. */
export function appliedMods(entry) {
  const mods = {};
  for (const decision of entry.effects ?? []) {
    if (!decision.applied) continue;
    const kind = String(decision.kind);
    if (MULTIPLY_KINDS.has(kind)) {
      mods[kind] = (mods[kind] ?? 1) * (1 + decision.value / 100);
      continue;
    }
    mods[kind] = (mods[kind] ?? 0) + decision.value;
  }
  return mods;
}

const traceValue = (entry, step) => entry.trace.find(item => item.step === step)?.value;

/** Kernel-side view of one settled entry: build primitives, applied mods and resolved zones. */
export function kernelSide(report, restored) {
  const builds = new Map(restored.characters.map(character => [character.id, character.build]));
  const byHit = new Map();
  for (const entry of report.entries) {
    const build = builds.get(entry.ownerId);
    assert.ok(build, `no build for character ${entry.ownerId}`);
    byHit.set(entry.entryId.split('::').at(-1), {
      id: entry.entryId,
      entry,
      build,
      mods: appliedMods(entry),
      stats: build.stats,
      bases: build.bases,
      zones: entry.zones,
      critRate: traceValue(entry, 'crit-rate'),
      critDmg: traceValue(entry, 'crit-damage'),
    });
  }
  return byHit;
}

const STAT_KINDS = [
  ['atk', 'atkPercent', 'atkFlat', 'atkPct'],
  ['hp', 'hpPercent', 'hpFlat', 'hpPct'],
  ['def', 'defPercent', 'defFlat', 'defPct'],
];

const multiplierOf = (damage, id) => damage.multipliers?.find(zone => zone.id === id)?.value;

/**
 * Kernel effect values that make the kernel read AFYG's per-entry primitives.
 *
 * Each kind is derived from a primitive both engines expose, never from an inverted composite:
 * stat percentages/flats and element/type bonuses are read from AFYG's folded zones, the composite
 * zones (bonus/amplify/final/special) from the difference of resolved multipliers, and the
 * piecewise zones (resist/defense/vuln) from their own input terms so both formulas stay in play.
 */
export function deltasOf(kernel, damage) {
  const out = [];
  const add = (kind, value) => {
    if (!Number.isFinite(value) || Math.abs(value) < 5e-7) return;
    out.push({ kind, value, unit: effectUnit(kind) });
  };
  const entry = kernel.entry;
  const stats = kernel.stats;
  const mods = kernel.mods;
  const zones = kernel.zones ?? {};
  const theirs = damage.panel.zones;
  const formula = entry.formula;

  if (formula === 'direct' || formula === 'triggered') {
    for (const [stat, percentKind, flatKind, zoneId] of STAT_KINDS) {
      if (stat !== entry.baseStat) continue;
      const bases = kernel.bases[stat];
      if (!bases) continue;
      add(percentKind, (theirs[zoneId] ?? 0) - (bases.percent + (mods[percentKind] ?? 0)));
      add(flatKind, (theirs[flatKind] ?? 0) - (bases.flat + (mods[flatKind] ?? 0)));
    }
  }
  if (formula === 'tune') {
    const coefficient = (damage.target.scalars.coefficient ?? 0) + (damage.target.zones.enemyCoeff ?? 0);
    add('tuneCoeff', coefficient - entry.baseValue);
  }
  if (formula === 'effect') add('effectCoeff', (theirs.effectCoeff ?? 0) - entry.baseValue);

  if (kernel.critDmg !== undefined) {
    add('critRateBonus', (theirs.critRate ?? 0) - (stats.critRate ?? 0) - (mods.critRateBonus ?? 0));
    add('critDamageBonus', (theirs.critDmg ?? 0) - (stats.critDmg ?? 0) - (mods.critDamageBonus ?? 0));
  }

  add('damageBonus', (theirs.bonusDmg ?? 0) - 100 * (zones.damageBonus - 1));
  add('damageAmplify', 100 * ((multiplierOf(damage, 'deepen') ?? 1) - zones.amplify));
  add('vulnerability', 100 * ((multiplierOf(damage, 'vuln') ?? 1) - zones.vulnerability));
  add('resistanceReduction', (theirs.resDown ?? 0) - (mods.resistanceReduction ?? 0));
  add('resistancePenetration', (theirs.resPen ?? 0) - (mods.resistancePenetration ?? 0));
  add('defenseReduction', (theirs.defDown ?? 0) - (mods.defenseReduction ?? 0));
  add('ignoreDefense', (theirs.defPen ?? 0) - (mods.ignoreDefense ?? 0));
  add('damageReductionPenetration', (theirs.dmgRedPen ?? 0) - (mods.damageReductionPenetration ?? 0));
  add(
    'enemyDamageReduction',
    (damage.target.scalars.dmgReduction ?? 0) - (project.enemy.dmgReduction ?? 0) - (mods.enemyDamageReduction ?? 0),
  );
  add('finalMultiplier', 100 * ((multiplierOf(damage, 'final') ?? 1) - zones.finalMultiplier));
  add('specialBonus', (theirs.specialFinal1 ?? 0) - (mods.specialBonus ?? 0));
  add('specialMultiplier', 100 * ((theirs.specialFinal2 ?? 1) / (mods.specialMultiplier ?? 1) - 1));
  add('tuneBreakBoost', (theirs.tuneBreakBoost ?? 0) - (stats.breakBonus ?? 0) - (mods.tuneBreakBoost ?? 0));
  add('tuneStrainLayer', (damage.target.zones.tuneStrainLayer ?? 0) - (mods.tuneStrainLayer ?? 0));
  add('unisonBoonLayer', (theirs.unisonBoonLayer ?? 0) - (mods.unisonBoonLayer ?? 0));
  add('multiplierAdd', (theirs.extraRatio ?? 0) * entry.hits - (mods.multiplierAdd ?? 0));
  return out;
}

/** Group deltas into round-scoped effects so the plan stays a plan. `skip` removes kinds (leave-one-out). */
export function deltaEffects(deltas, idToRound, roundIds, skip) {
  const excluded = skip === undefined ? undefined : new Set(skip);
  const groups = new Map();
  for (const { entryId, kind, value, unit } of deltas) {
    if (excluded !== undefined && excluded.has(kind)) continue;
    if (Math.abs(value) < 5e-7) continue;
    const key = JSON.stringify([kind, unit, Number(value.toFixed(6))]);
    const record = groups.get(key) ?? { kind, unit, value: Number(value.toFixed(6)), hits: [] };
    record.hits.push(entryId);
    groups.set(key, record);
  }
  const byRound = new Map(roundIds.map(id => [id, []]));
  for (const [index, record] of [...groups.values()].entries()) {
    const perRound = new Map();
    for (const hitId of record.hits) perRound.set(idToRound.get(hitId), [...(perRound.get(idToRound.get(hitId)) ?? []), hitId]);
    for (const [roundId, hitIds] of perRound) {
      assert.ok(byRound.has(roundId), `unknown round ${roundId}`);
      byRound.get(roundId).push({
        id: `recon-${index}-${roundId}`,
        kind: record.kind,
        value: record.value,
        unit: record.unit,
        scope: { kind: 'hits', hitIds },
        source: { kind: 'manual', note: 'AFYG per-entry panel delta', version: '3.8', lang: 'zh' },
      });
    }
  }
  return byRound;
}
