// Compare two settled plans.
// A fixed rotation can report an equipment gain. A different rotation in the same clear window can
// report the window total, together with the hit, state, coverage and cast differences.
// A missing window, a different enemy, or an incomplete settlement never gets a gain.

import { isDeepStrictEqual } from 'node:util';
import type {
  CombatPlan,
  CombatReport,
  CombatSnapshot,
  DamageResult,
  EnemyState,
  PlanHit,
} from '../../shared/combat/contracts.ts';
import { roundSteps } from '../../shared/combat/plan.ts';
import type {
  CombatComparison,
  CombatDifference,
  CombatSide,
  WindowCoverage,
  WindowEntryGain,
  WindowGroupGain,
} from '../../shared/combat/service.ts';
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
  const from = left.windowExpected;
  const to = right.windowExpected;
  const windowClear = checks.duration.match && left.dps !== null && right.dps !== null && from !== null && to !== null;
  const enemiesMatch = enemyKey(baseline.snapshot) === enemyKey(alternative.snapshot);
  const settlementClear = settlementReady(baseline.report) && settlementReady(alternative.report);
  // Compare player inputs separately from hit counts and coverage produced by the build.
  const rotationChanged =
    baseline.snapshot !== alternative.snapshot &&
    !isDeepStrictEqual(rotationInputs(baseline.snapshot), rotationInputs(alternative.snapshot));
  const differences =
    rotationChanged || !checks.duration.match || !enemiesMatch
      ? [
          ...(enemiesMatch
            ? []
            : [
                difference(
                  'enemy',
                  'enemies',
                  `${enemyLabel(baseline.snapshot.enemies)} -> ${enemyLabel(alternative.snapshot.enemies)}`,
                ),
              ]),
          ...characterDiffs(baseline.snapshot, alternative.snapshot),
          ...roundDiffs(baseline.snapshot.plan, alternative.snapshot.plan),
          ...durationChanges.map(detail => difference('duration', 'duration', detail)),
          ...hitChanges.map(detail => difference('hit', 'hits', detail)),
          ...stateChanges.map(detail => difference('state', 'state', detail)),
          ...coverageChanges.map(detail => difference('coverage', 'coverage', detail)),
        ].slice(0, CHANGE_LIMIT)
      : [];
  if (rotationChanged && !differences.length) differences.push(difference('round', 'plan', 'rotation-inputs-changed'));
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
  const forward = comparable && from !== null && to !== null ? direction(from, to) : null;
  return {
    basis,
    comparable,
    conclusion,
    ...(reason === undefined ? {} : { reason }),
    baseline: left,
    alternative: right,
    gain: forward
      ? {
          expected: right.expected - left.expected,
          dps: right.dps !== null && left.dps !== null ? right.dps - left.dps : null,
          windowExpected: forward.delta,
          percent: forward.percent,
          forward,
          reverse: direction(forward.to, forward.from),
          ...windowGains(baseline.report, alternative.report),
        }
      : null,
    differences,
    checks,
  };
}

function direction(from: number, to: number) {
  const delta = to - from;
  return { from, to, delta, percent: from === 0 ? null : (delta / from) * 100 };
}

function windowCoverage(entries: Map<string, DamageResult>) {
  const rows: WindowCoverage[] = [];
  for (const entry of entries.values()) {
    if (rows.length === CHANGE_LIMIT) break;
    const applied = new Set<string>();
    for (const effect of entry.effects) {
      if (effect.applied) applied.add(effect.rule?.instanceId ?? effect.effectId);
    }
    for (const rule of entry.mechanisms ?? []) {
      if (rule.applied) applied.add(rule.instanceId);
    }
    rows.push({ entryId: entry.entryId, ownerId: entry.ownerId, hits: entry.hits, applied: [...applied] });
  }
  return { entries: rows, omitted: entries.size - rows.length };
}

function windowGains(before: CombatReport, after: CombatReport) {
  const characters = new Map<string, WindowGroupGain>();
  const rounds = new Map<string, WindowGroupGain>();
  function collect(report: CombatReport, side: 'baseline' | 'alternative') {
    for (const [groups, rows] of [
      [characters, report.characters],
      [rounds, report.turns],
    ] as const) {
      for (const { key: id, label } of rows) {
        if (!groups.has(id))
          groups.set(id, {
            id,
            label,
            baseline: 0,
            alternative: 0,
            expected: 0,
            percent: null,
            baselineHits: 0,
            alternativeHits: 0,
          });
      }
    }
    const outside = report.rotation?.excluded.entries
      ? new Set(report.rotation.hits.filter(hit => hit.placement === 'outside').map(hit => hit.entryId))
      : undefined;
    const entries = new Map<string, DamageResult>();
    for (const entry of report.entries) {
      if (outside?.has(entry.entryId)) continue;
      for (const group of [characters.get(String(entry.ownerId)), rounds.get(entry.turnId)]) {
        if (!group) continue;
        group[side] += entry.total?.expected ?? 0;
        group[side === 'baseline' ? 'baselineHits' : 'alternativeHits'] += entry.hits;
      }
      entries.set(entry.entryId, entry);
    }
    return entries;
  }
  const left = collect(before, 'baseline');
  const right = collect(after, 'alternative');
  const baseline = windowCoverage(left);
  const alternative = windowCoverage(right);
  const coverage: NonNullable<CombatComparison['gain']>['coverage'] = {
    baseline,
    alternative: !baseline.omitted && isDeepStrictEqual(baseline, alternative) ? 'same-as-baseline' : alternative,
  };
  const entries: WindowEntryGain[] = [];
  let entriesTruncated = 0;
  function record(entry: DamageResult, a?: DamageResult, b?: DamageResult) {
    const baseline = a?.total?.expected ?? 0;
    const alternative = b?.total?.expected ?? 0;
    if (
      a &&
      b &&
      baseline === alternative &&
      a.hits === b.hits &&
      a.multiplierPercent === b.multiplierPercent &&
      a.skillLevel === b.skillLevel
    )
      return;
    if (entries.length >= CHANGE_LIMIT) {
      entriesTruncated++;
      return;
    }
    const changes: WindowEntryGain['changes'] = [];
    function change(field: string, before?: number, after?: number) {
      if (before !== after) changes.push({ field, before: before ?? null, after: after ?? null });
    }
    change('multiplierPercent', a?.multiplierPercent, b?.multiplierPercent);
    if (a && b) {
      change(a.baseStat, a.baseValue, b.baseValue);
      for (const field of Object.keys(a.zones ?? {}) as (keyof NonNullable<DamageResult['zones']>)[]) {
        change(field, a.zones?.[field], b.zones?.[field]);
      }
      for (const field of ['crit-rate', 'crit-damage']) {
        change(field, a.trace.find(t => t.step === field)?.value, b.trace.find(t => t.step === field)?.value);
      }
    }
    let levelChange: WindowEntryGain['levelChange'];
    if (
      a?.skillLevel !== undefined &&
      b?.skillLevel !== undefined &&
      a.skillLevel !== b.skillLevel &&
      a.multiplierPercent !== undefined &&
      b.multiplierPercent !== undefined
    ) {
      const start = { level: a.skillLevel, multiplierPercent: a.multiplierPercent };
      const end = { level: b.skillLevel, multiplierPercent: b.multiplierPercent };
      levelChange =
        start.level < end.level
          ? { direction: 'upgrade', lower: start, higher: end }
          : { direction: 'downgrade', lower: end, higher: start };
    }
    entries.push({
      entryId: entry.entryId,
      ...(levelChange && { levelChange }),
      ownerId: entry.ownerId,
      turnId: entry.turnId,
      skill: entry.skill,
      ...(entry.triggeredBy ? { triggeredBy: entry.triggeredBy } : {}),
      baseline,
      alternative,
      delta: alternative - baseline,
      baselineHits: a?.hits ?? 0,
      alternativeHits: b?.hits ?? 0,
      kind: !a ? 'added' : !b ? 'removed' : 'changed',
      changes,
    });
  }
  for (const [id, a] of left) {
    const b = right.get(id);
    if (
      b &&
      a.ownerId === b.ownerId &&
      a.turnId === b.turnId &&
      isDeepStrictEqual(a.skill, b.skill) &&
      a.baseStat === b.baseStat
    ) {
      record(b, a, b);
      right.delete(id);
    } else record(a, a);
  }
  for (const b of right.values()) record(b, undefined, b);
  function totals(groups: Map<string, WindowGroupGain>) {
    for (const row of groups.values()) {
      row.expected = row.alternative - row.baseline;
      if (row.baseline !== 0) row.percent = (row.expected / row.baseline) * 100;
    }
    return [...groups.values()];
  }
  return { characters: totals(characters), rounds: totals(rounds), entries, entriesTruncated, coverage };
}

function authoredHit(hit: PlanHit) {
  const rate = hit.multiplier;
  return {
    id: hit.id,
    owner: hit.ownerId,
    enemy: hit.enemyId,
    skill: hit.skill,
    move: hit.move,
    formula: hit.formula,
    tuneKind: hit.tuneKind,
    trigger: hit.triggeredBy,
    element: hit.element,
    type: hit.damageType,
    base: hit.baseStat,
    hits: hit.hits,
    crit: hit.canCrit,
    requires: hit.requires,
    round: hit.settleRoundId,
    inWindow: hit.inWindow,
    // A skill upgrade selects another index of the same frozen curve. Manual rates are player inputs.
    rate: rate.kind === 'rate_lv' ? { damageId: rate.damageId, field: rate.field, values: rate.values } : rate,
  };
}

function rotationInputs(snapshot: CombatSnapshot) {
  const plan = snapshot.plan;
  if (!plan) return undefined;
  return {
    team: plan.team.map(slot => slot.characterId),
    mode: plan.mode,
    conditions: snapshot.conditions,
    state: plan.state,
    stage: plan.stageConditions,
    effects: plan.effects,
    manual:
      snapshot.mechanisms?.instances
        .filter(item => item.origin !== 'derived')
        .map(item => [
          item.id,
          item.definitionId,
          item.definitionVersion,
          item.characterId,
          item.enabled,
          item.parameters,
          item.selectedEntryIds,
          item.targetCharacterIds,
          item.condition?.status,
        ]) ?? [],
    suppressions: snapshot.mechanisms?.suppressions ?? [],
    summary: plan.mode === 'summary' ? plan.summary?.map(line => [line.roundId, authoredHit(line.hit)]) : undefined,
    rounds: plan.rounds.map(round => {
      const template = plan.templates.find(item => item.id === round.templateId);
      return {
        id: round.id,
        role: round.role,
        duration: round.durationSeconds,
        inWindow: round.inWindow,
        effects: round.effects,
        templateEffects: template?.effects,
        overrides: round.mechanismOverrides,
        steps:
          plan.mode === 'steps'
            ? roundSteps(round, template).map(step => ({
                id: step.id,
                kind: step.kind,
                state: step.state && {
                  ...step.state,
                  events: step.state.events?.filter(event => event.origin !== 'derived') ?? [],
                },
                inWindow: step.inWindow,
                hits: step.hits.map(authoredHit),
              }))
            : undefined,
      };
    }),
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
        `${item.entryId}|hits=${item.hits}|skill=${item.skill.id ?? item.skill.name ?? ''}|type=${item.damageType ?? ''}|${item.tuneKind ?? item.formula}|${item.baseStat}|${item.multiplierPercent}|${item.status}`,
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
