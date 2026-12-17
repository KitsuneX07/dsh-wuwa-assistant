import type { CombatReport, CombatSnapshot } from '../../shared/combat/contracts.ts';
import type {
  CombatComparison,
  GrowthAssessment,
  GrowthComparisonRow,
  PanelAudit,
  TrialSpec,
} from '../../shared/combat/service.ts';

import { hasEquipment, loadout } from './equipment.ts';

// Merge by owner before rebuilding. Otherwise a later swap could overwrite an earlier stat change.
export function combineTrials(trials: TrialSpec[]): TrialSpec[] | string {
  const owners = new Map<number, TrialSpec>();
  for (const trial of trials) {
    if (typeof trial.character !== 'number' || trial.plan || trial.round || trial.assume?.length)
      return 'combine requires character upgrades without rotation edits or assumptions';
    const current = owners.get(trial.character) ?? { character: trial.character };
    for (const key of ['weapon', 'weaponFrom', 'echoes', 'chains'] as const) {
      if (trial[key] !== undefined && current[key] !== undefined) return `conflicting ${key} for ${trial.character}`;
    }
    const skillLevels = [...(current.skillLevels ?? [])];
    for (const level of trial.skillLevels ?? []) {
      if (
        skillLevels.some(
          other =>
            (!level.type || !other.type || level.type === other.type) &&
            (!level.name || !other.name || level.name === other.name),
        )
      )
        return `overlapping skill levels for ${trial.character}`;
      skillLevels.push(level);
    }
    owners.set(trial.character, {
      ...current,
      ...trial,
      ...((current.echoSwaps || trial.echoSwaps) && {
        echoSwaps: [...(current.echoSwaps ?? []), ...(trial.echoSwaps ?? [])],
      }),
      skillLevels,
      statChanges: [...(current.statChanges ?? []), ...(trial.statChanges ?? [])],
    });
  }
  return [...owners.values()];
}

type Side = { snapshot: CombatSnapshot; report: CombatReport };

// A catalog match alone says nothing about whether the frozen plan uses that rule.
function chainEvidence({ snapshot, report }: Side, id: number, node: number): boolean {
  const rules = snapshot.mechanisms;
  if (
    rules?.instances.some(
      instance =>
        instance.characterId === id &&
        instance.enabled &&
        instance.verification === 'verified' &&
        rules.definitions.some(
          def =>
            def.id === instance.definitionId &&
            def.version === instance.definitionVersion &&
            def.requiresChain === node,
        ) &&
        report.entries.some(entry => entry.mechanisms?.some(m => m.instanceId === instance.id && m.applied)),
    )
  )
    return true;
  const state = snapshot.plan?.state;
  const config = state?.coordination;
  if (!state?.actionResources) return false;
  if (id === 1204 && config?.mortefi) return node === 1 || node === 4 || node === 5;
  if (id === 1105 && config?.zhezhi !== undefined) return node === 2 || node === 5;
  if (id === 1305 && config?.xiangliYao) return node === 5;
  return (
    (id === 1413 && node === 2) ||
    (id === 1211 && node === 3) ||
    (id === 1407 && node === 3 && state.actionResources === 'v3') ||
    (id === 1409 && node === 6 && state.actionResources !== 'v1')
  );
}

function evidence(side: Side) {
  const assumptions = new Set<string>();
  const gaps = new Set<string>();
  for (const issue of side.report.issues) {
    if (issue.severity === 'info') continue;
    const missing =
      issue.severity === 'error' ||
      [
        'mechanism-candidate',
        'mechanism-stale',
        'mechanism-unsupported',
        'mechanism-evidence',
        'mechanism-condition',
        'missing-input',
      ].includes(issue.code);
    (missing ? gaps : assumptions).add(`${issue.code}: ${issue.detail}`);
  }
  for (const item of side.snapshot.plan?.assumptions ?? []) {
    if (item.id === 'declared-timing') continue;
    if (item.id.startsWith('auto-mechanism-gap:')) assumptions.add(`${item.id}: ${item.text}`);
    else assumptions.add(item.text);
  }
  for (const member of side.snapshot.characters) {
    if (member.template) assumptions.add(`template:${member.id}`);
  }
  return { assumptions, gaps };
}

export function assessGrowth(
  left: Side,
  right: Side,
  comparison: CombatComparison,
  trials: TrialSpec[],
  stale: boolean,
  audits: PanelAudit[] = [],
): GrowthAssessment {
  const before = evidence(left);
  const after = evidence(right);
  const assumptions = new Set([...before.assumptions, ...after.assumptions]);
  const gaps = new Set([...before.gaps, ...after.gaps]);
  const reasons = new Set<string>();
  const chains: GrowthAssessment['chains'] = [];
  if (comparison.reason) reasons.add(comparison.reason);
  if (stale) gaps.add('personal-build-stale');
  for (const audit of audits)
    if (audit.status === 'mismatch' || audit.status === 'unavailable')
      gaps.add(`panel-${audit.status}:${audit.characterId}`);
  const unit = trials[0]?.cost?.unit.trim();
  const cost =
    unit && trials.every(t => t.cost?.unit.trim() === unit)
      ? { unit, amount: trials.reduce((sum, t) => sum + (t.cost?.amount ?? 0), 0) }
      : null;
  const owned =
    trials.length > 0 &&
    trials.every(
      t =>
        hasEquipment(t) &&
        t.weapon === undefined &&
        t.echoes === undefined &&
        !t.echoSwaps?.some(s => !s.from) &&
        t.chains === undefined &&
        !t.statChanges?.length &&
        !t.skillLevels?.length &&
        !t.assume?.length &&
        !t.plan &&
        !t.round,
    );
  if (
    before.assumptions.size !== after.assumptions.size ||
    [...before.assumptions].some(item => !after.assumptions.has(item))
  )
    reasons.add('assumptions-differ');
  for (const owner of left.snapshot.characters) {
    const next = right.snapshot.characters.find(c => c.id === owner.id);
    if (!next) continue;
    if (!!owner.template !== !!next.template || owner.build.mode !== next.build.mode)
      reasons.add('build-source-differs');
    if (owner.chains === next.chains) continue;
    const modeled: number[] = [];
    const missing: number[] = [];
    chains.push({ characterId: owner.id, from: owner.chains ?? null, to: next.chains ?? null, modeled, missing });
    if (!comparison.gain?.windowExpected) reasons.add('no-observed-chain-gain');
    if (owner.chains === undefined || next.chains === undefined) {
      gaps.add(`unknown-chain:${owner.id}`);
      continue;
    }
    const higher = next.chains > owner.chains ? right : left;
    for (let node = Math.min(owner.chains, next.chains) + 1; node <= Math.max(owner.chains, next.chains); node++) {
      if (chainEvidence(higher, owner.id, node)) {
        modeled.push(node);
        assumptions.add(`modeled-chain-only:${owner.id}:${node}`);
      } else {
        missing.push(node);
        gaps.add(`unverified-chain:${owner.id}:${node}`);
      }
    }
  }
  for (const trial of trials) {
    if (trial.assume?.length) {
      reasons.add('assumption-only');
      for (const item of trial.assume) assumptions.add(item.statement);
    }
    if (trial.character === undefined) continue;
    const key = String(trial.character).trim();
    const owner = left.snapshot.characters.find(c => String(c.id) === key || c.name === key);
    if (!owner) continue;
    for (const level of trial.skillLevels ?? []) {
      const matches = (e: { ownerId: number; skill: { type: string; name?: string } }) =>
        e.ownerId === owner.id &&
        (!level.type || e.skill.type === level.type.trim()) &&
        (!level.name || e.skill.name === level.name.trim());
      const source = right.snapshot.plan?.coordinationSources?.some(matches);
      if (
        !right.snapshot.entries.some(
          e =>
            matches(e) &&
            (e.multiplier.kind === 'rate_lv' || (source && e.triggeredBy?.event?.startsWith('coordination.'))),
        )
      )
        gaps.add(`no-rate-lv:${owner.id}:${level.type ?? ''}:${level.name ?? ''}`);
    }
    if (trial.sonataTiers?.some(tier => tier.decision === 'conditional')) reasons.add('conditional-equipment');
    if (trial.weapon?.passive?.status === 'conditional-only') {
      assumptions.add(`conditional-weapon:${trial.weapon.id}`);
      reasons.add('conditional-equipment');
    }
  }
  if (gaps.size) reasons.add('evidence-gap');
  const status = !comparison.comparable
    ? 'not-comparable'
    : gaps.size
      ? 'insufficient-evidence'
      : assumptions.size ||
          reasons.size ||
          left.report.completeness === 'estimated' ||
          right.report.completeness === 'estimated'
        ? 'conditional'
        : 'comparable';
  const rankable = comparison.conclusion === 'same-rotation-gain' && !reasons.size;
  const scenario = comparison.conclusion === 'same-window-gain';
  return {
    status,
    rankable,
    chains,
    ...(trials.some(t => hasEquipment(t) || t.cost !== undefined) && !trials.some(t => t.assume?.length)
      ? {
          equipment: {
            availability: owned ? (stale ? ('unverified' as const) : ('equipped' as const)) : ('hypothetical' as const),
            cost,
            audits,
            loadouts: right.snapshot.characters.filter(c => audits.some(a => a.characterId === c.id)).map(loadout),
          },
        }
      : {}),
    scope: !comparison.comparable
      ? 'unavailable'
      : scenario
        ? 'window-only'
        : chains.length || gaps.size
          ? 'modeled-only'
          : 'fixed-plan',
    advice: !comparison.comparable
      ? 'exclude'
      : scenario
        ? 'compare-scenarios'
        : !rankable
          ? 'report-only'
          : status === 'conditional'
            ? 'conditional-ranking'
            : 'ranking',
    reasons: [...reasons],
    assumptions: [...assumptions],
    gaps: [...gaps],
  };
}

export function rankGrowth(rows: GrowthComparisonRow[]) {
  // Independent upgrades and packages answer different questions. Keep input order and give ties the same rank.
  for (const kind of ['single', 'combination']) {
    const group = rows.filter(row => row.rankGroup === kind);
    const eligible = group.filter(row => row.assessment.rankable && row.delta !== null);
    for (const row of group) row.eligibleCount = eligible.length;
    eligible.sort((a, b) => (b.delta ?? 0) - (a.delta ?? 0));
    for (const [i, row] of eligible.entries()) {
      row.rank = i && eligible[i - 1].delta === row.delta ? eligible[i - 1].rank : i + 1;
      row.rankAppliesTo = 'forward-only';
      if (eligible.length === 1) row.assessment.advice = 'sole-eligible-no-priority';
    }
  }
}
