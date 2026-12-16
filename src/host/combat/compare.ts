// Compare two settled plans.
// A fixed rotation can report an equipment gain. A different rotation in the same clear window can
// report the window total, together with the hit, state, coverage and cast differences.
// A missing window, a different enemy, or an incomplete settlement never gets a gain.

import type { CombatPlan, CombatReport, CombatSnapshot, EnemyState } from '../../shared/combat/contracts.ts';
import type { CombatComparison, CombatDifference, CombatSide } from '../../shared/combat/service.ts';
import { evaluateMechanismTimeline } from '../../shared/combat/timeline.ts';

const CHANGE_LIMIT = 24;

export function compareSettlements(
  baseline: { snapshot: CombatSnapshot; report: CombatReport },
  alternative: { snapshot: CombatSnapshot; report: CombatReport },
  basis: CombatComparison['basis'],
): CombatComparison {
  const left = sideOf('baseline', baseline.snapshot, baseline.report);
  const right = sideOf('alternative', alternative.snapshot, alternative.report);
  const hitChanges = lineDiff(hitLines(baseline.report), hitLines(alternative.report));
  const stateChanges = lineDiff(stateKeys(baseline.snapshot), stateKeys(alternative.snapshot));
  const structuralCoverageChanges = lineDiff(coverageKeys(baseline.snapshot), coverageKeys(alternative.snapshot));
  const appliedCoverageChanges = lineDiff(
    appliedCoverageLines(baseline.report),
    appliedCoverageLines(alternative.report),
  );
  const coverageChanges = [...structuralCoverageChanges, ...appliedCoverageChanges];
  const durationChanges = lineDiff(durationLines(baseline.snapshot), durationLines(alternative.snapshot));
  const checks = {
    hits: { match: hitChanges.length === 0, baseline: left.hits, alternative: right.hits },
    states: { match: stateChanges.length === 0, changes: stateChanges },
    coverage: { match: coverageChanges.length === 0, changes: coverageChanges },
    duration: {
      match: left.windowSeconds !== null && left.windowSeconds === right.windowSeconds,
      baselineWindow: left.windowSeconds,
      alternativeWindow: right.windowSeconds,
    },
  };
  const structuralDifferences = [
    ...hitChanges.map(detail => difference('hit', 'hits', detail)),
    ...stateChanges.map(detail => difference('state', 'state', detail)),
    ...structuralCoverageChanges.map(detail => difference('coverage', 'coverage', detail)),
    ...durationChanges.map(detail => difference('duration', 'duration', detail)),
    ...characterDiffs(baseline.snapshot, alternative.snapshot),
    ...roundDiffs(baseline.snapshot.plan, alternative.snapshot.plan),
    ...enemyDiffs(baseline.snapshot, alternative.snapshot),
  ];
  const rotationChanged = structuralDifferences.length > 0;
  const differences = [
    ...structuralDifferences,
    ...(rotationChanged ? appliedCoverageChanges.map(detail => difference('coverage', 'coverage', detail)) : []),
  ].slice(0, CHANGE_LIMIT);
  const windowClear = checks.duration.match && left.dps !== null && right.dps !== null;
  const enemiesMatch = enemyKey(baseline.snapshot) === enemyKey(alternative.snapshot);
  const settlementClear = settlementReady(baseline.report) && settlementReady(alternative.report);
  let conclusion: CombatComparison['conclusion'] = 'not-comparable';
  let reason: string | undefined;
  if (!windowClear) {
    reason = left.dps === null || right.dps === null ? 'duration-unknown-or-window-unresolved' : 'duration-differs';
  } else if (!enemiesMatch) {
    reason = 'enemy-differs';
  } else if (!settlementClear) {
    reason = 'incomplete-settlement';
  } else if (!rotationChanged) {
    conclusion = 'same-rotation-gain';
  } else {
    conclusion = 'same-window-gain';
    reason = 'rotation-differs';
  }
  const comparable = conclusion !== 'not-comparable';
  return {
    basis,
    comparable,
    conclusion,
    ...(reason === undefined ? {} : { reason }),
    baseline: left,
    alternative: right,
    gain: comparable
      ? {
          expected: right.expected - left.expected,
          dps: right.dps !== null && left.dps !== null ? right.dps - left.dps : null,
          windowExpected:
            right.windowExpected !== null && left.windowExpected !== null
              ? right.windowExpected - left.windowExpected
              : null,
          characters: right.characters.map(item => ({
            id: item.id,
            label: item.label,
            expected: item.expected - (left.characters.find(other => other.id === item.id)?.expected ?? 0),
          })),
          rounds: right.rounds.map(item => ({
            id: item.id,
            label: item.label,
            expected: item.expected - (left.rounds.find(other => other.id === item.id)?.expected ?? 0),
          })),
        }
      : null,
    differences,
    checks,
  };
}

function settlementReady(report: CombatReport): boolean {
  return !report.blocked && report.completeness !== 'partial' && report.totals.skipped === 0;
}

function sideOf(label: string, snapshot: CombatSnapshot, report: CombatReport): CombatSide {
  const rotation = report.rotation;
  const missing = report.issues
    .filter(item => item.severity === 'error')
    .slice(0, 8)
    .map(item => `${item.path}: ${item.detail}`);
  return {
    label,
    expected: report.totals.expected,
    nonCrit: report.totals.nonCrit,
    crit: report.totals.crit,
    hits: report.totals.hits,
    computed: report.totals.computed,
    skipped: report.totals.skipped,
    dps: rotation?.dps ?? null,
    ...(rotation?.dpsReason === undefined ? {} : { dpsReason: rotation.dpsReason }),
    windowExpected: rotation?.included?.expected ?? null,
    windowSeconds: usableWindow(snapshot),
    characters: report.characters.map(item => ({
      id: item.key,
      label: item.label,
      expected: item.summary.expected,
      hits: item.summary.hits,
    })),
    rounds: report.turns.map(item => ({
      id: item.key,
      label: item.label,
      expected: item.summary.expected,
      hits: item.summary.hits,
      dps: rotation?.rounds.find(round => round.id === item.key)?.dps ?? null,
    })),
    completeness: report.completeness,
    missing,
  };
}

function usableWindow(snapshot: CombatSnapshot): number | null {
  const timing = snapshot.plan?.timing;
  if (!timing || timing.windowSource === undefined || timing.windowSeconds === undefined) return null;
  if (timing.windowSource !== 'stated' && timing.windowSource !== 'measured') return null;
  return timing.windowSeconds > 0 ? timing.windowSeconds : null;
}

function hitLines(report: CombatReport): string[] {
  return report.entries
    .map(
      item =>
        `${item.entryId}|hits=${item.hits}|skill=${item.skill.id ?? item.skill.name ?? ''}|type=${item.damageType ?? ''}|${item.formula}|${item.baseStat}|${item.multiplierPercent}|${item.status}`,
    )
    .sort();
}

function stateKeys(snapshot: CombatSnapshot): string[] {
  const conditions = [...snapshot.conditions].sort();
  const parameters = (snapshot.mechanisms?.instances ?? [])
    .map(instance => {
      const entries = Object.entries(instance.parameters)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, value]) => `${key}=${value}`)
        .join(',');
      const selected = (instance.selectedEntryIds ?? []).slice().sort().join(',');
      const targets = (instance.targetCharacterIds ?? []).slice().sort().join(',');
      const confirmation = instance.condition?.status ?? 'legacy';
      return `${instance.id}[${instance.verification}/${confirmation}]{${entries}} selected=${selected} targets=${targets}`;
    })
    .sort();
  const targets = snapshot.entries.flatMap(entry => {
    const target = entry.attribution?.target;
    return target
      ? [
          `target:${entry.id}:${target.enemyId} aero=${target.aero ?? '-'}/${target.aeroMax ?? '-'} heartLock=${target.heartLock ?? '-'}`,
        ]
      : entry.enemyId
        ? [`target:${entry.id}:${entry.enemyId}`]
        : [];
  });
  return [...conditions.map(item => `condition:${item}`), ...parameters.map(item => `state:${item}`), ...targets];
}

function appliedCoverageLines(report: CombatReport): string[] {
  const coverage = new Map<string, { entries: Set<string>; rounds: Set<string>; hits: number; expected: number }>();
  for (const entry of report.entries) {
    if (entry.status !== 'computed') continue;
    const keys = new Set<string>();
    for (const effect of entry.effects) {
      if (!effect.applied) continue;
      if (effect.rule !== undefined) {
        keys.add(`rule:${effect.rule.instanceId}|${effect.rule.definitionId}@${effect.rule.definitionVersion}`);
      } else {
        keys.add(`effect:${effect.effectId}:${effect.kind}:${effect.value}`);
      }
    }
    for (const decision of entry.mechanisms ?? []) {
      if (!decision.applied) continue;
      keys.add(`rule:${decision.instanceId}|${decision.definitionId}@${decision.definitionVersion}`);
    }
    for (const key of keys) {
      let item = coverage.get(key);
      if (!item) {
        item = { entries: new Set<string>(), rounds: new Set<string>(), hits: 0, expected: 0 };
        coverage.set(key, item);
      }
      item.entries.add(entry.entryId);
      item.rounds.add(entry.turnId);
      item.hits += entry.hits;
      item.expected += entry.total?.expected ?? 0;
    }
  }
  return [...coverage.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(
      ([key, item]) =>
        `applied:${key}:entries=${item.entries.size},hits=${item.hits},expected=${item.expected.toFixed(2)},rounds=${[
          ...item.rounds,
        ]
          .sort()
          .join('|')}`,
    );
}

function coverageKeys(snapshot: CombatSnapshot): string[] {
  const effects = (snapshot.plan?.effects ?? []).map(
    effect => `effect:${effect.id}:${effect.kind}:${effect.value}:${JSON.stringify(effect.scope)}`,
  );
  const rounds = (snapshot.plan?.rounds ?? []).flatMap(round =>
    (round.effects ?? []).map(
      effect =>
        `round-effect:${round.id}:${effect.id}:${effect.kind}:${effect.value}:${JSON.stringify(effect.scope ?? null)}`,
    ),
  );
  const mechanisms = (snapshot.mechanisms?.instances ?? []).map(instance => {
    const definition = snapshot.mechanisms?.definitions.find(
      item => item.id === instance.definitionId && item.version === instance.definitionVersion,
    );
    const operation = definition?.operations.map(item => `${item.kind}:${item.id}`).join(',') ?? '';
    return `rule:${instance.definitionId}@${instance.definitionVersion}:${instance.enabled === false ? 'off' : 'on'}:${operation}`;
  });
  const state = snapshot.plan?.state === undefined ? [] : [`state-model:${JSON.stringify(snapshot.plan.state)}`];
  const timelineLines =
    snapshot.plan === undefined
      ? []
      : evaluateMechanismTimeline(
          snapshot.plan,
          snapshot.mechanisms,
          snapshot.entries,
          snapshot.conditions,
          snapshot.characters,
        ).entries.map(
          item =>
            `timeline:${item.instanceId}:${item.trigger ?? ''}:${item.durationSeconds}:${item.coveredSteps
              .map(step => `${step.roundId}.${step.stepId}`)
              .join('|')}`,
        );
  return [...effects, ...rounds, ...mechanisms, ...state, ...timelineLines].sort();
}

function durationLines(snapshot: CombatSnapshot): string[] {
  const window = snapshot.plan?.timing;
  return [
    `window:${window?.windowSeconds ?? ''}:${window?.windowSource ?? ''}`,
    ...(snapshot.plan?.rounds ?? []).map(
      round => `round:${round.id}:${round.durationSeconds ?? ''}:${round.durationSource ?? ''}`,
    ),
  ];
}

function characterDiffs(left: CombatSnapshot, right: CombatSnapshot): CombatDifference[] {
  const before = new Map(left.characters.map(item => [String(item.id), item.name ?? String(item.id)]));
  const after = new Map(right.characters.map(item => [String(item.id), item.name ?? String(item.id)]));
  return [
    ...[...before.keys()]
      .filter(id => !after.has(id))
      .map(id => difference('character', `characters.${id}`, `- ${before.get(id)}`)),
    ...[...after.keys()]
      .filter(id => !before.has(id))
      .map(id => difference('character', `characters.${id}`, `+ ${after.get(id)}`)),
  ];
}

function roundDiffs(left: CombatPlan | undefined, right: CombatPlan | undefined): CombatDifference[] {
  const out: CombatDifference[] = [];
  const ids = [
    ...new Set([...(left?.rounds ?? []).map(item => item.id), ...(right?.rounds ?? []).map(item => item.id)]),
  ];
  for (const id of ids) {
    const before = left?.rounds.find(item => item.id === id);
    const after = right?.rounds.find(item => item.id === id);
    const path = `rounds.${id}`;
    if (!before || !after) {
      out.push(difference('round', path, before ? `- ${id}` : `+ ${id}`));
      continue;
    }
    if ((before.templateId ?? '') !== (after.templateId ?? '')) {
      out.push(
        difference(
          'round',
          `${path}.templateId`,
          `${before.templateId ?? '(none)'} -> ${after.templateId ?? '(none)'}`,
        ),
      );
    }
    const beforeHits = stepSummary(before);
    const afterHits = stepSummary(after);
    if (beforeHits !== afterHits) out.push(difference('round', `${path}.steps`, `${beforeHits} -> ${afterHits}`));
    const beforeEffects = (before.effects ?? []).map(effect => `${effect.id}:${effect.kind}:${effect.value}`).join(',');
    const afterEffects = (after.effects ?? []).map(effect => `${effect.id}:${effect.kind}:${effect.value}`).join(',');
    if (beforeEffects !== afterEffects) {
      out.push(difference('round', `${path}.effects`, `${beforeEffects || '(none)'} -> ${afterEffects || '(none)'}`));
    }
    const beforeOverrides = JSON.stringify(before.mechanismOverrides ?? []);
    const afterOverrides = JSON.stringify(after.mechanismOverrides ?? []);
    if (beforeOverrides !== afterOverrides) {
      out.push(difference('round', `${path}.mechanismOverrides`, `${beforeOverrides} -> ${afterOverrides}`));
    }
  }
  return out;
}

function stepSummary(round: NonNullable<CombatPlan['rounds']>[number]): string {
  const steps = [...(round.steps ?? []), ...(round.extraSteps ?? [])];
  return steps.map(step => `${step.id}[${step.hits.map(hit => `${hit.id}x${hit.hits}`).join(',')}]`).join(' ');
}

function enemyDiffs(left: CombatSnapshot, right: CombatSnapshot): CombatDifference[] {
  if (enemyKey(left) === enemyKey(right)) return [];
  return [difference('enemy', 'enemies', `${enemyLabel(left.enemies)} -> ${enemyLabel(right.enemies)}`)];
}

function enemyKey(snapshot: CombatSnapshot): string {
  return snapshot.enemies.map(enemyLabel).sort().join('\n');
}

function enemyLabel(enemies: EnemyState[] | EnemyState): string {
  const list = Array.isArray(enemies) ? enemies : [enemies];
  return list
    .map(
      enemy =>
        `${enemy.id}|level=${enemy.level}|reduction=${enemy.dmgReduction ?? 0}|tune=${enemy.tuneCoefficient ?? ''}|${JSON.stringify(enemy.resistance)}`,
    )
    .join(',');
}

function difference(kind: CombatDifference['kind'], path: string, detail: string): CombatDifference {
  return { kind, path, detail };
}

function lineDiff(left: string[], right: string[]): string[] {
  const before = new Set(left);
  const after = new Set(right);
  return [
    ...left.filter(item => !after.has(item)).map(item => `- ${item}`),
    ...right.filter(item => !before.has(item)).map(item => `+ ${item}`),
  ].slice(0, CHANGE_LIMIT);
}
