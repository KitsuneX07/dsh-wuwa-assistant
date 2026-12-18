// Host combat-plan service shared by the agent tool and, later, the panel.
// Temporary trials never write the record or the personal roster. Committed edits require the
// revision the caller last read, and the whole batch becomes one undo.

import { createHash, randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tracksTargets } from '../../shared/combat/contracts.ts';
import type {
  CombatIssue,
  CombatPlan,
  CombatPlanState,
  CombatReport,
  CombatRound,
  CombatSnapshot,
  CombatCharacter,
  CompactActionTrace,
  EffectUnit,
  MechanismDefinition,
  MechanismInstance,
  MoveHitRef,
  PlanHit,
  PlanStep,
  PlanStepState,
  ContributionStat,
  EnemyState,
  StatContribution,
  WeaponBuildInput,
} from '../../shared/combat/contracts.ts';
import type {
  AssumptionEntryDelta,
  CombatComparison,
  GrowthComparisonRow,
  GrowthAssessment,
  GrowthReport,
  GrowthRequest,
  MechanismAssumptionInput,
  MechanismAssumptionView,
  MechanismCandidateView,
  MechanismCombinationConflict,
  MechanismCombinationPreview,
  MechanismGainPreview,
  MoveQuery,
  PlanEdit,
  PlanMechanismView,
  RoundPatch,
  ServiceFailure,
  TrialSpec,
} from '../../shared/combat/service.ts';
import { ELEMENTS } from '../../shared/combat/units.ts';
import {
  catalogMechanisms,
  findMechanismInstance,
  inspectDamageParameters,
  mechanismAffectedEntryIds,
  mechanismConditionState,
  mechanismPlanOf,
  mechanismScopeEntryIds,
} from './mechanisms.ts';
import type { MechanismSettlementOptions, MechanismSettlementOverride } from './mechanisms.ts';
import {
  addMechanism,
  addMechanismCandidate,
  createMechanismCandidate,
  removeMechanism,
  reviewMechanismCandidate,
  selectMechanismEntries,
  setMechanismCondition,
  setMechanismParameter,
  setMechanismTargets,
} from './mechanisms.ts';
import type { CandidateInput } from './mechanisms.ts';
import {
  assemblePlan,
  availableHits,
  freezeCoordination,
  inspectTeam,
  personalFingerprint,
  rebuildCharacter,
  refreshPlanSkillLevels,
} from './assemble.ts';
import type { EditorRequest, EditorState } from '../../shared/combat/editor.ts';
import { inspectCombatPlan, planAssumptions, roundSteps } from '../../shared/combat/plan.ts';
import type { AssembleInput, TeamInspection } from './assemble.ts';
import { compareSettlements } from './compare.ts';
import { assessGrowth, combineTrials, rankGrowth } from './growth.ts';
import { equipmentOwners, exchanges, hasEquipment, replaceSlots } from './equipment.ts';
import { auditPanel } from './panel-audit.ts';
import { equipmentStatUnit, rebuildWithEquipment } from './build.ts';
import type { EchoBuildInput } from '../../shared/combat/contracts.ts';
import { effectUnit } from '../../shared/combat/contracts.ts';
import { openNanokaLookup } from './nanoka-read.ts';
import type { NanokaLookup } from './nanoka-read.ts';
import { loadMatchedMoveTree, MOVE_LIMIT, MOVE_ORPHAN_LIMIT, moveCatalogView } from './moves.ts';
import type { MoveCatalog } from './moves.ts';
import { templates, templateVersion } from './templates.ts';
import { settle } from './index.ts';
import { buildMechanismCandidates, buildPendingMechanisms, impactGaps } from './pending.ts';
import type { PendingEstimator } from './pending.ts';
import { createSnapshot, setConditions } from './snapshot.ts';
import {
  mechanismAppliesToCharacter,
  mechanismConditionOf,
  resolveParameterName,
} from '../../shared/combat/mechanics.ts';
import { applyStepStateSuggestions, evaluatePlanState, setPlanStepState } from '../../shared/combat/state.ts';
import type { PlanStateReport, SkillStateRow, StepStateSuggestionReport } from '../../shared/combat/state.ts';
import { evaluateMechanismTimeline } from '../../shared/combat/timeline.ts';
import type { MechanismTimelineReport } from '../../shared/combat/timeline.ts';
import { extractSkillStateProfile, suggestStepStates } from './skill-state.ts';
import { combatDirectory, isPlanId, readRecord, withRoleLock, writeRecord } from './record-store.ts';
import { deriveMechanismFlow, recordMechanismSuppression } from './derive.ts';
import type { CombatRecord } from './record-store.ts';
import type { SavedRow } from '../snapshot.ts';

const HISTORY_LIMIT = 16;
const ISSUE_LIMIT = 8;
const TRACE_LIMIT = 24;
const PREVIEW_ENTRY_LIMIT = 16;
const PREVIEW_EFFECT_LIMIT = 16;

export interface CombatRole {
  roleKey: string;
  roleName: string;
  rows: SavedRow[];
  rosterAt?: string;
}

export interface CombatServiceOptions {
  directory?: string;
  home?: string;
  now?: () => Date;
  nanoka?: NanokaLookup;
}

export interface PlanOutline {
  enemies?: CombatSnapshot['enemies'];
  id: string;
  name: string;
  revision: number;
  updatedAt: string;
  personalStale: boolean;
  undoRevision?: number;
  team: {
    id: number;
    name?: string;
    source: 'template' | 'personal';
    template?: import('../../shared/combat/contracts.ts').TemplateBuild;
  }[];
  windowSeconds?: number;
  rounds: {
    id: string;
    role: string;
    templateId?: string;
    durationSeconds?: number;
    effects: string[];
    steps: {
      id: string;
      label?: string;
      atSeconds?: number;
      actions?: CompactActionTrace[];
      hits: {
        enemyId?: string;
        id: string;
        entryId: string;
        hits: number;
        skill: string;
        ownerId: number;
        damageId?: string;
        label?: string;
        multiplierPercent?: number;
        move?: MoveHitRef;
      }[];
    }[];
  }[];
  assumptions: { id: string; text: string }[];
  mechanisms: PlanMechanismView[];
  /** Candidate/rejected rules with evidence, review record and blockers, when any exist. */
  candidates?: MechanismCandidateView[];
  history: {
    revision: number;
    at: string;
    note: string;
    personalFingerprint?: string;
    windowSeconds?: number;
    rounds: string[];
  }[];
}

interface PreviewBonus {
  instanceId?: string;
  effectId?: string;
  kind: string;
  value: number;
  unit: EffectUnit;
}

interface PreviewSource {
  name: string;
  ref?: string;
  version: string;
  lang: string;
  refs: string[];
  quote: string;
  evidenceTruncated?: boolean;
  coverageMode?: MechanismInstance['coverageMode'];
  trigger?: string;
  expiresOnTargetSwitch?: boolean;
}

export interface PlanPreview {
  plan: PlanOutline;
  summary: CombatSummary;
  detail: {
    entryCount: number;
    entriesTruncated?: number;
    entries: {
      entryId: string;
      actionId?: string;
      ownerId: number;
      hits: number;
      status: 'computed' | 'skipped';
      expected: number | null;
      applied: PreviewBonus[];
      appliedTruncated?: number;
      issues?: CombatIssue[];
      issuesTruncated?: number;
    }[];
    sources: Record<string, PreviewSource>;
  };
}

export type CreatePlanInput = Omit<AssembleInput, 'rows' | 'nanoka' | 'capturedAt' | 'retained'> & {
  id?: string;
  name?: string;
  /** Optional mechanism/condition edits applied atomically to the new snapshot before saving. */
  edits?: unknown;
};

export interface CombatTrialResult {
  assessment: GrowthAssessment;
  summary: CombatSummary;
  comparison: CombatComparison;
  assumptions?: MechanismAssumptionView[];
  affectedEntries?: AssumptionEntryDelta[];
}

export interface CombatSummary {
  planId: string;
  revision: number;
  name: string;
  personalStale: boolean;
  blocked: boolean;
  completeness: string;
  expected: number;
  nonCrit: number;
  crit: number;
  hits: number;
  computed: number;
  skipped: number;
  dps: number | null;
  dpsReason?: string;
  windowSeconds?: number;
  windowExpected: number | null;
  characters: { id: string; label: string; expected: number; hits: number }[];
  rounds: { id: string; label: string; expected: number; hits: number; dps: number | null }[];
  issues: { code: string; path: string; detail: string; severity: string }[];
  issueCount: number;
  gaps: { path: string; detail: string }[];
}

type Ok<T> = { ok: true; value: T; notices: string[] };
type Result<T> = Ok<T> | ServiceFailure;

function personalMembers(snapshot: CombatSnapshot) {
  return snapshot.characters.filter(c => !c.template).map(c => c.id);
}

function fingerprintFor(role: CombatRole, snapshot: CombatSnapshot, frozen = false) {
  const ids = personalMembers(snapshot);
  if (!ids.length || snapshot.characters.some(c => !c.template && !c.personalBuild))
    return personalFingerprint(role.rows, ids);
  const hashes = snapshot.characters.flatMap(c =>
    c.personalBuild ? [frozen ? c.personalBuild.fingerprint : personalFingerprint(role.rows, [c.id])] : [],
  );
  return roleKeyFor(hashes);
}

export function createCombatService(options: CombatServiceOptions = {}) {
  const directory = options.directory ?? combatDirectory(options.home);
  const now = options.now ?? (() => new Date());
  const nanoka = options.nanoka ?? openNanokaLookup({ home: options.home });

  function stamp(): string {
    return now().toISOString();
  }

  function skillProfiles(snapshot: CombatSnapshot) {
    const gameData = snapshot.provenance.gameData;
    return snapshot.characters.flatMap(character => {
      const cached = nanoka.character(character.id);
      if (!cached) return [];
      if (gameData.version !== 'unversioned' && cached.version !== gameData.version) return [];
      if (cached.lang !== gameData.lang) return [];
      const skillLevel = character.template?.skillLevel ?? 10;
      const profile = extractSkillStateProfile(cached.data, skillLevel);
      return [{ characterId: character.id, skillLevel: profile.skillLevel, rows: profile.rows }];
    });
  }

  function planStateDetails(snapshot: CombatSnapshot) {
    const plan = snapshot.plan;
    if (!plan) return undefined;
    const profiles = skillProfiles(snapshot);
    const stepStateSuggestions = suggestStepStates(plan, profiles);
    return {
      profiles,
      report: evaluatePlanState(plan, snapshot.characters),
      stepStateSuggestions,
      suggestedState: evaluatePlanState(
        applyStepStateSuggestions(plan, stepStateSuggestions.suggestions),
        snapshot.characters,
      ),
      timeline: timelineWithEntryCoverage(
        snapshot,
        evaluateMechanismTimeline(
          plan,
          snapshot.mechanisms,
          snapshot.entries,
          snapshot.conditions,
          snapshot.characters,
        ),
      ),
    };
  }

  function fail(code: ServiceFailure['code'], detail: string, path = 'plan', issues?: CombatIssue[]): ServiceFailure {
    return {
      ok: false,
      code,
      issues: issues ?? [
        { code: code === 'stale-revision' ? 'invalid-value' : 'missing-input', severity: 'error', path, detail },
      ],
      notices: [detail],
    };
  }

  function stale(expected: number, actual: number): ServiceFailure {
    return fail('stale-revision', `revision ${expected} is stale; current revision is ${actual}`, 'revision');
  }

  function locked<T>(role: CombatRole, body: () => Result<T>): Result<T> {
    try {
      return withRoleLock(directory, role.roleKey, body);
    } catch (error) {
      if (error instanceof Error && error.message === 'busy')
        return fail('busy', 'another combat-plan write is in progress');
      throw error;
    }
  }

  function load(role: CombatRole, planId: string): Result<CombatRecord> {
    if (!isPlanId(planId)) return fail('invalid', 'plan id is invalid', 'planId');
    try {
      const record = readRecord(directory, role.roleKey, planId);
      if (!record || record.roleKey !== role.roleKey)
        return fail('not-found', `plan ${planId} was not found`, 'planId');
      return { ok: true, value: record, notices: [] };
    } catch {
      return fail('bad-data', `plan ${planId} could not be read`, 'planId');
    }
  }

  function commit(
    _role: CombatRole,
    record: CombatRecord,
    revision: number,
    note: string,
    baseline: CombatSnapshot,
    fingerprint = record.personalFingerprint,
    name = record.name,
  ): Result<CombatRecord> {
    if (record.revision !== revision) return stale(revision, record.revision);
    const next: CombatRecord = {
      ...record,
      name,
      characterIds: baseline.characters.map(item => item.id),
      revision: record.revision + 1,
      updatedAt: stamp(),
      personalFingerprint: fingerprint,
      baseline,
      undo: {
        revision: record.revision + 1,
        name: record.name,
        baseline: record.baseline,
        personalFingerprint: record.personalFingerprint,
        note,
      },
      history: [
        ...record.history,
        {
          revision: record.revision,
          at: record.updatedAt,
          note,
          personalFingerprint: record.personalFingerprint,
          baseline: record.baseline,
        },
      ].slice(-HISTORY_LIMIT),
    };
    writeRecord(directory, next);
    return { ok: true, value: next, notices: [note] };
  }

  function outline(role: CombatRole, record: CombatRecord): PlanOutline {
    const plan = record.baseline.plan;
    const resolved = plan?.state?.actionResources
      ? new Map(record.baseline.entries.map(entry => [entry.id, entry]))
      : undefined;
    return {
      id: record.id,
      name: record.name,
      revision: record.revision,
      updatedAt: record.updatedAt,
      personalStale: fingerprintFor(role, record.baseline) !== record.personalFingerprint,
      ...(record.undo?.revision === record.revision ? { undoRevision: record.revision } : {}),
      team: record.baseline.characters.map(character => ({
        source: character.template ? 'template' : 'personal',
        ...(character.template && { template: character.template }),
        id: character.id,
        ...(character.name === undefined ? {} : { name: character.name }),
      })),
      ...(plan?.timing.windowSeconds === undefined ? {} : { windowSeconds: plan.timing.windowSeconds }),
      ...(tracksTargets(plan?.state?.actionResources) || record.baseline.enemies.length > 1
        ? { enemies: record.baseline.enemies }
        : {}),
      rounds: (plan?.rounds ?? []).map(round => roundOutline(plan, round, resolved)),
      assumptions: plan ? planAssumptions(plan) : [],
      mechanisms: mechanismViews(record.baseline),
      ...(() => {
        const candidates = buildMechanismCandidates(record.baseline);
        return candidates.length === 0 ? {} : { candidates };
      })(),
      history: record.history.map(item => ({
        revision: item.revision,
        at: item.at,
        note: item.note,
        ...(item.personalFingerprint === undefined ? {} : { personalFingerprint: item.personalFingerprint }),
        ...(item.baseline?.plan?.timing.windowSeconds === undefined
          ? {}
          : { windowSeconds: item.baseline.plan.timing.windowSeconds }),
        rounds: item.baseline?.plan?.rounds.map(round => round.id) ?? [],
      })),
    };
  }

  function summarize(record: CombatRecord, role: CombatRole): CombatSummary {
    return summarizeSnapshot(record, role, settle(record.baseline));
  }

  function summarizeSnapshot(record: CombatRecord, role: CombatRole, report: ReturnType<typeof settle>): CombatSummary {
    const rotation = report.rotation;
    const issues = report.issues.slice(0, ISSUE_LIMIT).map(item => ({
      code: item.code,
      path: item.path,
      detail: item.detail,
      severity: item.severity,
    }));
    return {
      planId: record.id,
      revision: record.revision,
      name: record.name,
      personalStale: fingerprintFor(role, record.baseline) !== record.personalFingerprint,
      blocked: report.blocked,
      completeness: report.completeness,
      expected: report.totals.expected,
      nonCrit: report.totals.nonCrit,
      crit: report.totals.crit,
      hits: report.totals.hits,
      computed: report.totals.computed,
      skipped: report.totals.skipped,
      dps: rotation?.dps ?? null,
      ...(rotation?.dpsReason === undefined ? {} : { dpsReason: rotation.dpsReason }),
      ...(rotation?.windowSeconds === undefined ? {} : { windowSeconds: rotation.windowSeconds }),
      windowExpected: rotation?.included?.expected ?? null,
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
      issues,
      issueCount: report.issues.length,
      gaps: report.issues
        .filter(item => item.code === 'build-gap' || item.code === 'missing-input' || item.code === 'condition-unmet')
        .slice(0, ISSUE_LIMIT)
        .map(item => ({ path: item.path, detail: item.detail })),
    };
  }

  /** Shared by create and validate so a preflight uses exactly the same input checks. */
  function buildCreatePlan(role: CombatRole, input: CreatePlanInput, id: string): Result<CombatSnapshot> {
    const { id: _id, name: _name, edits, ...assembly } = input;
    const parsed = edits === undefined ? undefined : parsePlanEdits(edits);
    if (parsed && !parsed.ok)
      return fail('invalid', 'the plan edits were rejected and nothing was saved', 'edits', parsed.issues);
    const first = parsed?.edits[0];
    const assembled = assemblePlan({
      ...assembly,
      ...(first?.op === 'set-state-model' && first.state?.actionResources ? { state: first.state } : {}),
      rows: role.rows,
      planId: id,
      capturedAt: role.rosterAt,
      nanoka,
    });
    if (!assembled.result.ok) {
      return {
        ok: false,
        code: 'missing-input',
        issues: assembled.result.issues,
        notices: assembled.notices.length > 0 ? assembled.notices : ['the plan could not be created'],
      };
    }
    const errors = assembled.result.issues.filter(item => item.severity === 'error');
    if (errors.length > 0) return fail('invalid', 'the plan snapshot was rejected', 'snapshot', errors);
    let snapshot = assembled.result.snapshot;
    if (parsed) {
      for (const [index, edit] of parsed.edits.entries()) {
        if (index === 0 && edit.op === 'set-state-model' && edit.state?.actionResources) continue;
        const applied = applyEdit(snapshot, edit);
        if (!applied.ok) {
          return fail(
            'invalid',
            `edit ${index + 1} was rejected; nothing was saved`,
            `edits[${index}]`,
            applied.issues.map(item => ({ ...item, path: `edits[${index}].${item.path}` })),
          );
        }
        snapshot = applied.snapshot;
      }
    }
    const frozen = freeze(snapshot);
    if (!frozen.ok) return fail('invalid', 'the plan snapshot was rejected', 'snapshot', frozen.issues);
    return {
      ok: true,
      value: frozen.snapshot,
      notices: [...assembled.notices, ...frozen.notices],
    };
  }

  function previewRecord(role: CombatRole, snapshot: CombatSnapshot, id: string, name: string): CombatRecord {
    return {
      schema: 'dsh-wuwa-combat-record',
      version: 1,
      id,
      name,
      roleKey: role.roleKey,
      roleName: role.roleName,
      revision: 0,
      createdAt: stamp(),
      updatedAt: stamp(),
      personalFingerprint: fingerprintFor(role, snapshot, true),
      characterIds: snapshot.characters.map(item => item.id),
      baseline: snapshot,
      history: [],
    };
  }

  function editor(
    role: CombatRole,
    request: Extract<EditorRequest, { action: 'open' | 'prepare' | 'download' | 'save' | 'copy' | 'preview' }>,
  ): Result<EditorState> {
    const draft = 'draft' in request ? request.draft : undefined;
    const id = draft ? draft.id : 'id' in request ? request.id : undefined;
    const loaded = id ? load(role, id) : undefined;
    if (loaded && !loaded.ok) return loaded;
    let record = loaded?.value;
    if (record && draft && record.revision !== draft.revision) return stale(draft.revision ?? 0, record.revision);
    const team = (draft ? draft.team : 'team' in request ? request.team : undefined) ?? record?.characterIds;
    if (!team) return fail('invalid', 'missing team', 'team');
    const priorPersonal = record ? personalMembers(record.baseline) : [];
    const personalIds =
      draft?.personalIds ??
      ('personalIds' in request ? request.personalIds : undefined) ??
      priorPersonal.filter(id => team.includes(id));
    if (
      !Array.isArray(personalIds) ||
      new Set(personalIds).size !== personalIds.length ||
      personalIds.some(id => !team.includes(id))
    )
      return fail('invalid', 'invalid personal selection', 'personalIds');
    const switched = team.filter(id => personalIds.includes(id) !== priorPersonal.includes(id));
    const changed = !record || team.join() !== record.characterIds.join() || switched.length > 0;
    let snapshot: CombatSnapshot;
    if (changed) {
      const assembled = assemblePlan(
        {
          rows: role.rows,
          characters: team,
          personalIds,
          retained: record?.baseline.characters,
          version:
            record?.baseline.provenance.gameData.version === 'unversioned'
              ? undefined
              : record?.baseline.provenance.gameData.version,
          lang: record?.baseline.provenance.gameData.lang,
          nanoka,
          capturedAt: role.rosterAt,
          enemy: record?.baseline.enemies[0],
          planId: id,
        },
        true,
      );
      if (!assembled.result.ok) return fail('missing-input', 'missing team data', 'team', assembled.result.issues);
      snapshot = assembled.result.snapshot;
      if (record?.baseline.plan && snapshot.plan) {
        const prior = record.baseline;
        const next = {
          ...prior,
          provenance: snapshot.provenance,
          characters: snapshot.characters,
          plan: { ...structuredClone(record.baseline.plan), team: snapshot.plan.team },
        };
        refreshPlanSkillLevels(next, role.rows, switched);
        const rebuilt = freeze(next);
        if (!rebuilt.ok)
          return fail('invalid', 'remove dependent actions before replacing a member', 'team', rebuilt.issues);
        snapshot = rebuilt.snapshot;
      }
    } else if (record) snapshot = record.baseline;
    else return fail('invalid', 'missing record');
    const initial = snapshot;
    let basis = initial;
    if (draft) {
      if (!Array.isArray(draft.trials) || !Array.isArray(draft.edits) || typeof draft.name !== 'string')
        return fail('invalid', 'invalid draft');
      const issues = inspectCombatPlan(draft.plan);
      if (issues.length) return fail('invalid', 'invalid plan', 'plan', issues);
      if (
        !snapshot.plan ||
        draft.plan.team.map(slot => slot.characterId).join() !== team.join() ||
        draft.plan.timing.windowSeconds !== snapshot.plan.timing.windowSeconds
      )
        return fail('invalid', 'team or timing mismatch', 'plan');
      const updated = {
        ...snapshot,
        plan: { ...structuredClone(draft.plan), id: snapshot.plan.id, timing: snapshot.plan.timing },
      };
      if (!record || switched.length) refreshPlanSkillLevels(updated, role.rows, record ? switched : team);
      const next = freeze(updated);
      if (!next.ok) return fail('invalid', 'invalid rotation', 'plan', next.issues);
      snapshot = next.snapshot;
      for (const spec of draft.trials) {
        if (!spec || spec.plan || spec.round) return fail('invalid', 'edit rotation through plan', 'trials');
        if (hasEquipment(spec)) {
          const owner = spec.character === undefined ? undefined : resolveCharacter(basis, spec.character);
          if (!owner) return fail('invalid', 'trial.character is required for equipment trials', 'trials');
          for (const id of equipmentOwners(spec, owner.id)) {
            const before = asRebuild(basis, id);
            if (!before.ok) return before;
            basis = before.snapshot;
          }
        }
        const modified = applyTrials(snapshot, [spec]);
        if (!modified.ok) return modified;
        snapshot = modified.snapshot;
      }
      for (const [index, raw] of draft.edits.entries()) {
        const input = asPlain(raw);
        if (
          !input ||
          ![
            'set-parameter',
            'select-entries',
            'set-targets',
            'add-mechanism',
            'remove-mechanism',
            'review',
            'set-conditions',
            'set-state-model',
            'set-step-state',
            'set-condition',
          ].includes(String(input.op))
        )
          return fail('invalid', 'invalid rule edit', 'edits');
        const parsed = parseEdit(input, `edits[${index}]`);
        if (!parsed.ok) return fail('invalid', 'invalid rule edit', 'edits', parsed.issues);
        const modified = applyEdit(snapshot, parsed.edit);
        if (!modified.ok) return fail('invalid', 'invalid change', 'edits', modified.issues);
        snapshot = modified.snapshot;
      }
    }
    const report = settle(snapshot);
    const name = draft?.name.trim() ?? record?.name ?? '';
    const saving = request.action === 'save' || request.action === 'copy';
    if (saving && draft) {
      if (!name || report.blocked || team.length !== 3 || new Set(team).size !== 3)
        return fail('invalid', 'invalid draft', 'plan', report.issues);
      const legacyStale =
        record &&
        snapshot.characters.some(c => !c.template && !c.personalBuild) &&
        fingerprintFor(role, record.baseline) !== record.personalFingerprint;
      const fingerprint =
        changed && !legacyStale ? fingerprintFor(role, snapshot, true) : (record?.personalFingerprint ?? '');
      if (record && request.action === 'save') {
        const saved = commit(role, record, record.revision, 'panel', snapshot, fingerprint, name);
        if (!saved.ok) return saved;
        record = saved.value;
      } else {
        const newId = `plan-${randomUUID()}`;
        if (snapshot.plan) snapshot.plan.id = newId;
        if (report.rotation) report.rotation.planId = newId;
        record = {
          schema: 'dsh-wuwa-combat-record',
          version: 1,
          id: newId,
          name,
          roleKey: role.roleKey,
          roleName: role.roleName,
          revision: 1,
          createdAt: stamp(),
          updatedAt: stamp(),
          personalFingerprint: fingerprint,
          characterIds: team,
          baseline: snapshot,
          history: [],
        };
        writeRecord(directory, record);
      }
    }
    let comparison: CombatComparison | undefined;
    if (request.action === 'preview' && record) {
      if (request.compare) {
        const other = load(role, request.compare);
        if (!other.ok) return other;
        comparison = compareSettlements(
          { snapshot, report },
          { snapshot: other.value.baseline, report: settle(other.value.baseline) },
          'saved',
        );
      } else
        comparison = compareSettlements(
          { snapshot: basis, report: settle(basis) },
          { snapshot, report },
          basis === initial ? 'saved' : 'rebuild',
        );
    }
    const allRules =
      request.action === 'preview' ? [] : catalogMechanisms({}, snapshot.mechanisms).map(r => r.definition);
    const extra =
      request.action === 'preview'
        ? {}
        : {
            options: availableHits(snapshot, role.rows, nanoka),
            rules: snapshot.characters.flatMap(c => allRules.filter(d => mechanismAppliesToCharacter(c, d))),
          };
    const pendingEstimator: PendingEstimator = input => {
      const result = previewAssumptionGain(snapshot, report, [input]);
      return result.ok ? result : { ok: false };
    };
    const pending = buildPendingMechanisms(snapshot, report, pendingEstimator);
    const gainPreview =
      request.action === 'preview' && Array.isArray(request.assume) && request.assume.length > 0
        ? previewAssumptionGain(snapshot, report, request.assume).preview
        : undefined;
    const combinationPreview =
      request.action === 'preview' && Array.isArray(request.combination) && request.combination.length > 0
        ? previewCombinationGain(snapshot, report, request.combination).preview
        : undefined;
    const planState = planStateDetails(snapshot);
    return {
      ok: true,
      notices: [],
      value: {
        ...extra,
        snapshot,
        report,
        comparison,
        ...(planState === undefined
          ? {}
          : {
              state: planState.report,
              timeline: planState.timeline,
              stepStateSuggestions: planState.stepStateSuggestions,
              suggestedState: planState.suggestedState,
            }),
        mechanisms: mechanismViews(snapshot),
        pending,
        candidates: buildMechanismCandidates(snapshot),
        ...(gainPreview === undefined ? {} : { gainPreview }),
        ...(combinationPreview === undefined ? {} : { combinationPreview }),
        name,
        id: record?.id,
        revision: record?.revision,
        stale: !!record && record.personalFingerprint !== fingerprintFor(role, record.baseline),
        canUndo: !!record?.undo,
        history: record?.history.map(({ revision, at }) => ({ revision, at })) ?? [],
      },
    };
  }

  return {
    editor(role: CombatRole, request: Parameters<typeof editor>[1]) {
      return request.action === 'save' || request.action === 'copy'
        ? locked(role, () => editor(role, request))
        : editor(role, request);
    },
    list(role: CombatRole): Result<PlanOutline[]> {
      let names: string[] = [];
      try {
        names = readdirSync(join(directory, role.roleKey));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      const plans: PlanOutline[] = [];
      for (const name of names) {
        if (!name.endsWith('.json')) continue;
        const loaded = load(role, name.slice(0, -'.json'.length));
        if (!loaded.ok) continue;
        plans.push(outline(role, loaded.value));
      }
      plans.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
      return { ok: true, value: plans, notices: [] };
    },

    inspect(
      role: CombatRole,
      input: {
        planId?: string;
        characters?: (string | number)[];
        personalIds?: number[];
        version?: string;
        lang?: string;
        character?: string | number;
        skill?: string;
      },
    ): Result<TeamInspection & { revision?: number; personalStale?: boolean }> {
      const { planId, characters, personalIds, version, lang } = input;
      let snapshot: CombatSnapshot;
      let record: CombatRecord | undefined;
      let notices: string[] = [];
      if (planId) {
        if (characters || personalIds || version || lang)
          return fail('invalid', 'planId uses the frozen team and version', 'planId');
        const loaded = load(role, planId);
        if (!loaded.ok) return loaded;
        record = loaded.value;
        snapshot = record.baseline;
      } else {
        if (!characters) return fail('missing-input', 'supply characters or planId', 'characters');
        const preview = assemblePlan({ characters, personalIds, version, lang, rows: role.rows, nanoka }, true);
        if (!preview.result.ok) return fail('missing-input', 'missing team data', 'characters', preview.result.issues);
        snapshot = preview.result.snapshot;
        notices = preview.notices;
      }
      const owner = input.character === undefined ? undefined : resolveCharacter(snapshot, input.character);
      if (input.character !== undefined && !owner)
        return fail('invalid', 'character is not on the team', 'query.character');
      return {
        ok: true,
        notices,
        value: {
          ...(record && {
            revision: record.revision,
            personalStale: fingerprintFor(role, snapshot) !== record.personalFingerprint,
          }),
          ...inspectTeam(snapshot, role.rows, nanoka, owner?.id, input.skill),
        },
      };
    },

    moves(
      role: CombatRole,
      query: MoveQuery & { planId?: string; version?: string; lang?: string; compact?: boolean },
    ): Result<MoveCatalog> {
      let frozen: CombatSnapshot | undefined;
      if (query.planId) {
        const loaded = load(role, query.planId);
        if (!loaded.ok) return loaded;
        frozen = loaded.value.baseline;
      }
      const version = frozen?.provenance.gameData.version ?? query.version ?? templateVersion;
      const lang = frozen?.provenance.gameData.lang ?? query.lang ?? 'zh';
      if (version === 'unversioned')
        return fail('missing-input', 'the move map needs a game-data version; pass version', 'version');
      let characterId: number;
      let characterName: string | undefined;
      if (frozen) {
        const member = resolveCharacter(frozen, query.character);
        if (!member) return fail('not-found', 'character is not on the frozen team', 'query.character');
        characterId = member.id;
        characterName = member.name;
      } else {
        const key = String(query.character).trim();
        if (/^\d+$/.test(key)) {
          characterId = Number(key);
        } else {
          const matches = [...templates.values()].filter(item => item.name === key);
          if (matches.length > 1) return fail('invalid', 'name is ambiguous; use the numeric id', 'query.character');
          const found = matches[0] ?? role.rows.find(item => item.name === key);
          if (!found) return fail('not-found', `no resonator named ${key}`, 'query.character');
          characterId = found.id;
        }
        characterName = templates.get(characterId)?.name ?? role.rows.find(item => item.id === characterId)?.name;
      }
      const loaded = loadMatchedMoveTree(nanoka, {
        characterId,
        ...(characterName === undefined ? {} : { characterName }),
        version,
        lang,
      });
      if (!loaded.ok)
        return {
          ok: false,
          code: loaded.code === 'missing-cache' ? 'missing-input' : 'invalid',
          issues: loaded.issues,
          notices: [loaded.issues[0]?.detail ?? 'the move map is unavailable'],
        };
      const member = frozen?.characters.find(item => item.id === characterId);
      const value = moveCatalogView(loaded.value, {
        gameData: { kind: 'nanoka', version, lang },
        ...(member ? { levelFor: (skill: { type: string; name?: string }) => skillLevelFor(member, skill) } : {}),
        ...(query.skill === undefined ? {} : { skill: query.skill }),
        ...(query.move === undefined ? {} : { move: query.move }),
        ...(query.includeUnresolved === undefined ? {} : { includeUnresolved: query.includeUnresolved }),
      });
      const notices: string[] = [];
      if (value.truncated.moves)
        notices.push(`the move list was truncated at ${MOVE_LIMIT} rows; narrow the query with skill or move`);
      if (!query.compact && value.truncated.unreachable)
        notices.push(
          `only the first ${MOVE_ORPHAN_LIMIT} entries without a displayed row are listed; they need a manual damageId`,
        );
      if (value.truncated.links)
        notices.push('move links were truncated; query a specific move or skill to see its links');
      if (value.truncated.hints)
        notices.push('move link hints were truncated; query a specific skill to see its unresolved text');
      if (value.hints.length > 0 && !query.compact)
        notices.push(
          'some trigger/enhancement sentences did not resolve to rows; read hints/checklist instead of guessing a move',
        );
      if (value.moves.length === 0) notices.push('no damage row matched the query');
      if (member === undefined)
        notices.push(
          "multipliers use skill level 10 and levelBasis 'default' until a plan freezes this character's level",
        );
      return { ok: true, value, notices };
    },

    read(role: CombatRole, planId: string): Result<PlanOutline> {
      const loaded = load(role, planId);
      if (!loaded.ok) return loaded;
      return { ok: true, value: outline(role, loaded.value), notices: [] };
    },

    state(
      role: CombatRole,
      planId: string,
    ): Result<{
      planId: string;
      revision: number;
      report: PlanStateReport;
      timeline: MechanismTimelineReport;
      profiles: { characterId: number; skillLevel: number; rows: SkillStateRow[] }[];
      stepStateSuggestions: StepStateSuggestionReport;
      suggestedState: PlanStateReport;
    }> {
      const loaded = load(role, planId);
      if (!loaded.ok) return loaded;
      const snapshot = loaded.value.baseline;
      if (!snapshot.plan) return fail('missing-input', 'plan has no plan data', 'planId');
      const details = planStateDetails(snapshot);
      if (!details) return fail('missing-input', 'plan has no plan data', 'planId');
      return {
        ok: true,
        notices: [],
        value: {
          planId,
          revision: loaded.value.revision,
          report: details.report,
          timeline: details.timeline,
          profiles: details.profiles,
          stepStateSuggestions: details.stepStateSuggestions,
          suggestedState: details.suggestedState,
        },
      };
    },

    create(role: CombatRole, input: CreatePlanInput): Result<PlanOutline> {
      return locked(role, () => {
        const id = input.id ?? `plan-${randomUUID().slice(0, 8)}`;
        if (!isPlanId(id)) return fail('invalid', 'plan id is invalid', 'planId');
        if (readRecord(directory, role.roleKey, id)) return fail('conflict', `plan ${id} already exists`, 'planId');
        const built = buildCreatePlan(role, input, id);
        if (!built.ok) return built;
        const snapshot = built.value;
        const record: CombatRecord = {
          schema: 'dsh-wuwa-combat-record',
          version: 1,
          id,
          name: input.name?.trim() || id,
          roleKey: role.roleKey,
          roleName: role.roleName,
          revision: 1,
          createdAt: stamp(),
          updatedAt: stamp(),
          personalFingerprint: fingerprintFor(role, snapshot, true),
          characterIds: snapshot.characters.map(item => item.id),
          baseline: snapshot,
          history: [],
        };
        writeRecord(directory, record);
        return { ok: true, value: outline(role, record), notices: built.notices };
      });
    },

    /** Non-persistent preflight with the same validation path as create; never writes a record. */
    validate(role: CombatRole, input: CreatePlanInput): Result<PlanPreview> {
      const id = input.id ?? `plan-${randomUUID().slice(0, 8)}`;
      if (!isPlanId(id)) return fail('invalid', 'plan id is invalid', 'planId');
      if (readRecord(directory, role.roleKey, id)) return fail('conflict', `plan ${id} already exists`, 'planId');
      const built = buildCreatePlan(role, input, id);
      if (!built.ok) return built;
      const snapshot = built.value;
      const report = settle(snapshot);
      const record = previewRecord(role, snapshot, id, input.name?.trim() || id);
      const plan = outline(role, record);
      const summary = summarizeSnapshot(record, role, report);
      const gaps = plan.assumptions
        .filter(item => item.id.startsWith('auto-mechanism-gap:'))
        .map(item => ({ path: item.id, detail: item.text }));
      summary.gaps = [...gaps, ...summary.gaps].slice(0, ISSUE_LIMIT);
      return {
        ok: true,
        value: { plan, summary, detail: previewDetail(plan, snapshot, report) },
        notices: [...built.notices, 'validation only: no plan was saved'],
      };
    },

    saveAs(role: CombatRole, planId: string, newId: string, name?: string): Result<PlanOutline> {
      return locked(role, () => {
        if (!isPlanId(newId)) return fail('invalid', 'plan id is invalid', 'planId');
        const loaded = load(role, planId);
        if (!loaded.ok) return loaded;
        if (readRecord(directory, role.roleKey, newId))
          return fail('conflict', `plan ${newId} already exists`, 'planId');
        const copy: CombatRecord = {
          ...structuredClone(loaded.value),
          id: newId,
          name: name?.trim() || `${loaded.value.name} copy`,
          revision: 1,
          createdAt: stamp(),
          updatedAt: stamp(),
          history: [],
          undo: undefined,
        };
        if (copy.baseline.plan) copy.baseline.plan.id = newId;
        writeRecord(directory, copy);
        return { ok: true, value: outline(role, copy), notices: [`saved as ${newId}`] };
      });
    },

    calculate(role: CombatRole, planId: string): Result<CombatSummary> {
      const loaded = load(role, planId);
      if (!loaded.ok) return loaded;
      const summary = summarize(loaded.value, role);
      const notices = summary.personalStale
        ? ['saved resonator data changed after this plan was confirmed; the baseline was not updated']
        : [];
      return { ok: true, value: summary, notices };
    },

    detail(role: CombatRole, planId: string, entryId: string): Result<Record<string, unknown>> {
      const loaded = load(role, planId);
      if (!loaded.ok) return loaded;
      const report = settle(loaded.value.baseline);
      const entry = report.entries.find(item => item.entryId === entryId);
      if (!entry) return fail('not-found', `entry ${entryId} is not in the settled plan`, 'entryId');
      const parameters = inspectDamageParameters(loaded.value.baseline, entryId);
      const target = loaded.value.baseline.entries.find(item => item.id === entryId)?.attribution?.target;
      const owner = loaded.value.baseline.characters.find(item => item.id === entry.ownerId);
      return {
        ok: true,
        notices:
          report.issues.length > ISSUE_LIMIT ? [`${report.issues.length - ISSUE_LIMIT} other issues were omitted`] : [],
        value: {
          entryId: entry.entryId,
          ownerId: entry.ownerId,
          skill: entry.skill,
          ...(target ? { target } : {}),
          status: entry.status,
          hits: entry.hits,
          formula: entry.formula,
          ...(entry.tuneKind === undefined ? {} : { tuneKind: entry.tuneKind }),
          ...(entry.triggeredBy ? { triggeredBy: entry.triggeredBy } : {}),
          baseStat: entry.baseStat,
          baseValue: entry.baseValue ?? null,
          multiplierPercent: entry.multiplierPercent ?? null,
          zones: entry.zones ?? null,
          perHit: entry.perHit ?? null,
          total: entry.total ?? null,
          trace: entry.trace.slice(0, TRACE_LIMIT),
          traceOmitted: Math.max(0, entry.trace.length - TRACE_LIMIT),
          effects: entry.effects.slice(0, 16).map(item => ({
            id: item.effectId,
            kind: item.kind,
            unit: effectUnit(item.kind),
            value: item.value,
            applied: item.applied,
            reason: item.reason,
          })),
          mechanisms: (entry.mechanisms ?? []).slice(0, 16).map(item => ({
            id: item.instanceId,
            definitionId: item.definitionId,
            applied: item.applied,
            value: item.value,
            detail: item.detail,
          })),
          parameters: parameters.ok ? parameters.value : null,
          issues: entry.issues.slice(0, ISSUE_LIMIT),
          gaps: (owner?.build.gaps ?? [])
            .slice(0, ISSUE_LIMIT)
            .map(item => ({ origin: item.origin, reason: item.reason })),
        },
      };
    },

    rules(
      role: CombatRole,
      query: {
        planId?: string;
        character?: number | string;
        skill?: string;
        mechanism?: string;
        alias?: string;
        includeCandidates?: boolean;
      },
    ): Result<Record<string, unknown>> {
      const plan = query.planId ? load(role, query.planId) : undefined;
      if (plan && !plan.ok) return plan;
      const baseline = plan?.ok ? plan.value.baseline : undefined;
      const mechanismPlan = baseline?.mechanisms;
      const baseQuery = {
        ...(query.skill === undefined ? {} : { skill: query.skill }),
        ...(query.mechanism === undefined ? {} : { mechanism: query.mechanism }),
        ...(query.alias === undefined ? {} : { alias: query.alias }),
        ...(query.includeCandidates === undefined ? {} : { includeCandidates: query.includeCandidates }),
      };
      let targetCharacter: CombatCharacter | undefined;
      if (baseline && query.character !== undefined) {
        const key = query.character;
        if (typeof key === 'number') targetCharacter = baseline.characters.find(c => c.id === key);
        else {
          const text = key.trim();
          targetCharacter = /^\d+$/.test(text)
            ? baseline.characters.find(c => c.id === Number(text))
            : baseline.characters.find(c => c.name === text || templates.get(c.id)?.name === text);
        }
      }
      const found = (
        targetCharacter
          ? catalogMechanisms(baseQuery, mechanismPlan).filter(item =>
              mechanismAppliesToCharacter(targetCharacter, item.definition),
            )
          : catalogMechanisms(
              {
                ...baseQuery,
                ...(query.character === undefined ? {} : { character: query.character }),
              },
              mechanismPlan,
            )
      ).slice(0, 20);
      return {
        ok: true,
        notices: found.length === 20 ? ['rule list truncated at 20; narrow the query'] : [],
        value: {
          rules: found.map(item => ({
            id: item.definition.id,
            version: item.definition.version,
            name: item.definition.name,
            aliases: item.definition.aliases,
            verification: item.definition.verification,
            characterIds: item.definition.characterIds,
            ...(item.definition.equipment === undefined ? {} : { equipment: item.definition.equipment }),
            inPlan: item.inPlan,
            instantiated: item.instantiated,
            parameters: item.parameters.map(spec => ({
              id: spec.id,
              name: spec.name,
              aliases: spec.aliases ?? [],
              min: spec.min,
              max: spec.max,
              unit: spec.unit,
              source: spec.source,
              default: spec.default,
            })),
            ...(item.definition.scope.selectedTargets ? { selectedTargets: true } : {}),
            ...(item.definition.scope.nextCharacter ? { nextCharacter: true } : {}),
            ...(item.definition.requiresConditions && { requiresConditions: item.definition.requiresConditions }),
            ...(item.definition.requiresChain && { requiresChain: item.definition.requiresChain }),
            ...(item.definition.timing && { timing: item.definition.timing }),
            ...(item.definition.eventBehavior && { eventBehavior: item.definition.eventBehavior }),
            ...(item.definition.notes && { notes: item.definition.notes }),
            ...(item.definition.entrySelection && {
              entrySelection: item.definition.entrySelection,
              damageIds: item.definition.scope.damageIds ?? [],
            }),
            quote: item.definition.evidence.quote.slice(0, 240),
          })),
          instances: (mechanismPlan?.instances ?? []).slice(0, 40).map(instance => {
            const definition = mechanismPlan?.definitions.find(
              item => item.id === instance.definitionId && item.version === instance.definitionVersion,
            );
            const state =
              baseline && definition
                ? mechanismConditionState(baseline, instance, definition)
                : {
                    condition: mechanismConditionOf(instance),
                    active: false,
                    needsReconfirmation: false,
                  };
            return {
              id: instance.id,
              definitionId: instance.definitionId,
              version: instance.definitionVersion,
              verification: instance.verification,
              characterId: instance.characterId,
              enabled: instance.enabled,
              parameters: instance.parameters,
              selectedEntryIds: instance.selectedEntryIds ?? [],
              ...(instance.targetCharacterIds === undefined
                ? {}
                : { targetCharacterIds: [...instance.targetCharacterIds] }),
              condition: state.condition,
              ...(instance.origin === 'derived' ? { origin: 'derived' } : {}),
              active: state.active,
              needsReconfirmation: state.needsReconfirmation,
            };
          }),
        },
      };
    },

    round(
      role: CombatRole,
      planId: string,
      revision: number,
      roundId: string,
      patch: RoundPatch,
    ): Result<CombatSummary> {
      return this.batch(role, planId, revision, [{ op: 'round', roundId, ...patch }]);
    },

    batch(role: CombatRole, planId: string, revision: number, edits: unknown): Result<CombatSummary> {
      const parsed = parsePlanEdits(edits);
      if (!parsed.ok) {
        return {
          ok: false,
          code: 'invalid',
          issues: parsed.issues,
          notices: ['the batch was rejected before it was saved'],
        };
      }
      return locked(role, () => {
        const loaded = load(role, planId);
        if (!loaded.ok) return loaded;
        if (loaded.value.revision !== revision) return stale(revision, loaded.value.revision);
        let snapshot = loaded.value.baseline;
        for (const [index, edit] of parsed.edits.entries()) {
          const applied = applyEdit(snapshot, edit);
          if (!applied.ok) {
            return fail(
              'invalid',
              `edit ${index + 1} was rejected; nothing was saved`,
              `edits[${index}]`,
              applied.issues,
            );
          }
          snapshot = applied.snapshot;
        }
        const saved = commit(
          role,
          loaded.value,
          revision,
          `batch:${parsed.edits.map(item => item.op).join(',')}`,
          snapshot,
        );
        if (!saved.ok) return saved;
        return { ok: true, value: summarize(saved.value, role), notices: saved.notices };
      });
    },

    review(
      role: CombatRole,
      planId: string,
      revision: number,
      instanceId: string,
      review: { reviewer: string; accept: boolean; notes?: string },
    ): Result<CombatSummary> {
      return this.batch(role, planId, revision, [{ op: 'review', instanceId, ...review }]);
    },

    candidate(
      role: CombatRole,
      planId: string,
      revision: number,
      input: CandidateInput,
      characterId: number,
    ): Result<CombatSummary> {
      const created = createMechanismCandidate(input);
      if (!created.ok)
        return fail('invalid', 'the candidate was rejected and was not saved', 'candidate', created.issues);
      return locked(role, () => {
        const loaded = load(role, planId);
        if (!loaded.ok) return loaded;
        if (loaded.value.revision !== revision) return stale(revision, loaded.value.revision);
        const issues: CombatIssue[] = [];
        const version = loaded.value.baseline.provenance.gameData.version;
        const lang = loaded.value.baseline.provenance.gameData.lang;
        if (version !== 'unversioned' && input.nanoka.version !== version) {
          issues.push(
            issue(
              'mechanism-evidence',
              'candidate.nanoka.version',
              `candidate Nanoka version ${input.nanoka.version} does not match the plan's frozen data version ${version}`,
            ),
          );
        }
        if (input.nanoka.lang !== lang) {
          issues.push(
            issue(
              'mechanism-evidence',
              'candidate.nanoka.lang',
              `candidate Nanoka language ${input.nanoka.lang} does not match the plan's frozen language ${lang}`,
            ),
          );
        }
        if (!loaded.value.baseline.characters.some(character => character.id === characterId)) {
          issues.push(
            issue(
              'unknown-reference',
              'candidate.declaration.characterIds',
              `character ${characterId} is not on the frozen team; candidates in this plan must belong to a team member`,
            ),
          );
        }
        const notices: string[] = [];
        const cached = nanoka.character(characterId);
        if (cached && cached.version === input.nanoka.version && cached.lang === input.nanoka.lang) {
          const known = damageIdsInDetail(cached.data);
          for (const damageId of input.nanoka.damageIds ?? []) {
            if (known.has(damageId)) continue;
            issues.push(
              issue(
                'mechanism-evidence',
                'candidate.nanoka.damageIds',
                `damage id ${damageId} is not declared by Nanoka ${cached.version}/${cached.lang} character ${characterId}`,
              ),
            );
          }
        } else {
          notices.push(
            `the exact Nanoka ${input.nanoka.version}/${input.nanoka.lang} character ${characterId} detail is not cached; damage ids were not checked against the local cache`,
          );
        }
        if (issues.length > 0) return fail('invalid', issues[0].detail, 'candidate', issues);
        const added = addMechanismCandidate(loaded.value.baseline, { definition: created.definition, characterId });
        if (!added.ok) return fail('invalid', 'the candidate was not added', 'candidate', added.issues);
        const frozen = freeze(added.snapshot);
        if (!frozen.ok) return fail('invalid', 'the plan snapshot was rejected', 'snapshot', frozen.issues);
        const saved = commit(role, loaded.value, revision, 'candidate', frozen.snapshot);
        if (!saved.ok) return saved;
        return {
          ok: true,
          value: summarize(saved.value, role),
          notices: [
            ...saved.notices,
            ...notices,
            'candidate rules do not change damage until they are reviewed; read the plan to see verification=candidate, condition=unknown and active=false',
          ],
        };
      });
    },

    undo(role: CombatRole, planId: string, revision: number): Result<CombatSummary> {
      return locked(role, () => {
        const loaded = load(role, planId);
        if (!loaded.ok) return loaded;
        if (loaded.value.revision !== revision) return stale(revision, loaded.value.revision);
        const undo = loaded.value.undo;
        if (!undo || undo.revision !== loaded.value.revision)
          return fail('no-undo', 'there is no single undo for this revision', 'revision');
        const next: CombatRecord = {
          ...loaded.value,
          revision: loaded.value.revision + 1,
          updatedAt: stamp(),
          personalFingerprint: undo.personalFingerprint ?? loaded.value.personalFingerprint,
          baseline: undo.baseline,
          name: undo.name ?? loaded.value.name,
          characterIds: undo.baseline.characters.map(item => item.id),
          undo: undefined,
          history: [
            ...loaded.value.history,
            {
              revision: loaded.value.revision,
              at: loaded.value.updatedAt,
              note: `undo:${undo.note}`,
              personalFingerprint: loaded.value.personalFingerprint,
              baseline: loaded.value.baseline,
            },
          ].slice(-HISTORY_LIMIT),
        };
        writeRecord(directory, next);
        return { ok: true, value: summarize(next, role), notices: [`undid ${undo.note}`] };
      });
    },

    trial(role: CombatRole, planId: string, spec: TrialSpec): Result<CombatTrialResult> {
      const loaded = load(role, planId);
      if (!loaded.ok) return loaded;
      const evaluated = runTrialComparison(
        loaded.value.baseline,
        spec,
        fingerprintFor(role, loaded.value.baseline) !== loaded.value.personalFingerprint,
      );
      if (!evaluated.ok) return evaluated;
      const { comparison, withoutAssumptions, withAssumptions, preparedAssumptions, equipment } = evaluated.value;
      const summary = summarizeSnapshot(loaded.value, role, withAssumptions);
      const notices = ['this trial was not saved and did not change the baseline or the personal build'];
      let assumptions: MechanismAssumptionView[] | undefined;
      let affectedEntries: AssumptionEntryDelta[] | undefined;
      if (preparedAssumptions?.ok) {
        affectedEntries = assumptionDeltas(withoutAssumptions, withAssumptions);
        const changed = new Set(affectedEntries.map(item => item.entryId));
        assumptions = preparedAssumptions.views.map(view => ({
          ...view,
          affectedEntries:
            affectedEntries
              ?.filter(item => view.scopeEntryIds === undefined || view.scopeEntryIds.includes(item.entryId))
              .map(item => item.entryId) ?? [],
        }));
        notices.push(
          'explicit assumption trial only: the condition remains unconfirmed in the saved plan; confirmation state, revision and personal build are unchanged',
        );
        if (preparedAssumptions.options?.assumeActive && changed.size === 0)
          notices.push('the assumed condition changed no settled entry');
      }
      if (spec.chains !== undefined)
        notices.push(
          'a chain trial changes only the chain count rules read; it does not remove bonuses already in the panel',
        );
      if (spec.skillLevels !== undefined && spec.skillLevels.length > 0)
        notices.push(
          'a skill-level trial shifts only frozen rate_lv indices for matching hits; manual multipliers and other bonuses are unchanged',
        );
      if (spec.statChanges !== undefined && spec.statChanges.length > 0)
        notices.push(
          'stat changes apply only to the temporary build. atkFlat adds attack points without changing white attack. Other supported changes add percentage points.',
        );
      if (equipment)
        notices.push(
          'equipment gain compares two rebuilds of the frozen base, not the personal panel against a rebuild',
        );
      if (spec.weapon !== undefined) {
        if (spec.weapon === null) {
          notices.push('the trial removed the weapon; its white attack and passive are no longer counted');
        } else if (spec.weapon.passive?.status === 'applied') {
          notices.push(
            `weapon passive counted as static contributions (${spec.weapon.passive.contributions?.length ?? 0}); only always-on clauses belong in applied, while triggered/timed/stacked clauses are excluded`,
          );
        } else if (spec.weapon.passive?.status === 'conditional-only') {
          notices.push(
            'weapon passive is conditional-only and is excluded from this static rebuild trial; only weapon white attack and secondary stats are compared',
          );
        } else if (spec.weapon.passive?.status === 'no-effect') {
          notices.push('weapon passive declared no static effect and contributes nothing to this trial');
        }
      }
      return {
        ok: true,
        value: {
          summary,
          comparison,
          assessment: evaluated.value.assessment,
          ...(assumptions === undefined ? {} : { assumptions }),
          ...(affectedEntries === undefined ? {} : { affectedEntries }),
        },
        notices,
      };
    },

    growth(role: CombatRole, planId: string, request: GrowthRequest): Result<GrowthReport> {
      const loaded = load(role, planId);
      if (!loaded.ok) return loaded;
      if (!request || !Array.isArray(request.variants) || request.variants.length < 1 || request.variants.length > 16) {
        return failure('invalid', 'variants must contain 1 to 16 trial entries', 'variants');
      }
      let snapshot = loaded.value.baseline;
      const personalStale = fingerprintFor(role, snapshot) !== loaded.value.personalFingerprint;
      const rebuild = new Set<number>();
      const trials = new Map<number, TrialSpec>();
      for (const [index, variant] of request.variants.entries()) {
        const path = `variants[${index}]`;
        if (!variant || (variant.trial !== undefined) === (variant.combine !== undefined))
          return failure('invalid', 'provide either trial or combine', path);
        if (variant.combine !== undefined) {
          const ids = variant.combine;
          if (
            !Array.isArray(ids) ||
            ids.length < 2 ||
            new Set(ids).size !== ids.length ||
            ids.some(id => !trials.has(id))
          )
            return failure(
              'invalid',
              'combine needs distinct one-based indices of earlier independent trials',
              `${path}.combine`,
            );
          continue;
        }
        const trial = variant.trial;
        if (
          !trial ||
          !asPlain(trial) ||
          !(
            hasEquipment(trial) ||
            trial.chains !== undefined ||
            trial.skillLevels?.length ||
            trial.statChanges?.length ||
            trial.round ||
            trial.plan ||
            trial.assume?.length
          )
        )
          return failure('invalid', 'each trial needs a change', `${path}.trial`);
        if (trial.sonataTiers !== undefined && trial.echoes === undefined)
          return failure('invalid', 'include the echo loadout when changing sonata tiers', `${path}.trial.sonataTiers`);
        const owner = trial.character === undefined ? undefined : resolveCharacter(snapshot, trial.character);
        if (owner && hasEquipment(trial)) for (const id of equipmentOwners(trial, owner.id)) rebuild.add(id);
        trials.set(index + 1, owner ? { ...trial, character: owner.id } : trial);
      }
      const audits = snapshot.characters.filter(c => rebuild.has(c.id)).map(auditPanel);
      // Every subset, including one with the equipment upgrade removed, starts from the same build.
      for (const id of rebuild) {
        const rebuilt = asRebuild(snapshot, id);
        if (!rebuilt.ok) return rebuilt;
        snapshot = rebuilt.snapshot;
      }
      const baselineReport = settle(snapshot);
      const baselineRotation = baselineReport.rotation;
      const variants: GrowthComparisonRow[] = [];
      const cache = new Map<string, GrowthComparisonRow>();
      function evaluate(ids: number[], index: number): Result<GrowthComparisonRow> {
        const key = ids.join(',');
        const cached = cache.get(key);
        if (cached) return { ok: true, value: cached, notices: [] };
        const parts = ids.map(id => trials.get(id) as TrialSpec);
        const specs = ids.length === 1 ? parts : combineTrials(parts);
        if (typeof specs === 'string') return failure('invalid', specs, `variants[${index}].combine`);
        const result = runTrialComparison(snapshot, specs[0], personalStale, {
          baselineReport,
          rebuilt: rebuild.size > 0,
          additional: specs.slice(1),
          audits,
          parts,
        });
        if (!result.ok)
          return failure(
            result.code,
            `variant ${index + 1} was rejected: ${result.notices[0] ?? 'invalid trial'}`,
            `variants[${index}]`,
            result.issues,
          );
        const { comparison, assessment } = result.value;
        const row: GrowthComparisonRow = {
          label: `variant ${index + 1}`,
          basis: comparison.basis,
          assessment,
          rank: null,
          rankGroup: ids.length > 1 ? 'combination' : 'single',
          rankAppliesTo: null,
          eligibleCount: 0,
          gain: comparison.gain,
          conclusion: comparison.conclusion,
          comparable: comparison.comparable,
          ...(comparison.reason === undefined ? {} : { reason: comparison.reason }),
          baseline: comparison.baseline.windowExpected ?? comparison.baseline.expected,
          alternative: comparison.alternative.windowExpected ?? comparison.alternative.expected,
          delta: comparison.gain?.windowExpected ?? null,
          percent: comparison.gain?.percent ?? null,
          dps: comparison.alternative.dps,
          windowExpected: comparison.alternative.windowExpected,
          differences: comparison.differences.length,
        };
        cache.set(key, row);
        return { ok: true, value: row, notices: [] };
      }
      for (const [index, variant] of request.variants.entries()) {
        const ids = variant.combine ? [...variant.combine].sort((a, b) => a - b) : [index + 1];
        const result = evaluate(ids, index);
        if (!result.ok) return result;
        const row = {
          ...result.value,
          label: (typeof variant.label === 'string' && variant.label.trim()) || `variant ${index + 1}`,
        };
        if (variant.combine) {
          const marginal = [];
          let sum = 0;
          let complete = true;
          for (const id of ids) {
            const subset = evaluate(
              ids.filter(other => other !== id),
              index,
            );
            if (!subset.ok) return subset;
            const solo = variants[id - 1];
            if (!solo.comparable) complete = false;
            sum += solo.delta ?? 0;
            const without = subset.value.comparable ? subset.value.windowExpected : null;
            const delta =
              row.comparable && without !== null && row.windowExpected !== null ? row.windowExpected - without : null;
            marginal.push({
              variant: id,
              without,
              delta,
              percent: delta !== null && without ? (delta / without) * 100 : null,
            });
            if ((!subset.value.assessment.rankable || !solo.assessment.rankable) && row.assessment.rankable) {
              row.assessment = {
                ...row.assessment,
                rankable: false,
                advice: 'report-only',
                reasons: [...row.assessment.reasons, 'component-not-rankable'],
              };
            }
          }
          row.combination = { marginal, interaction: complete && row.delta !== null ? row.delta - sum : null };
        }
        variants.push(row);
      }
      rankGrowth(variants);
      return {
        ok: true,
        notices: ['growth variants are temporary trials; nothing was saved and the baseline is unchanged'],
        value: {
          planId: loaded.value.id,
          revision: loaded.value.revision,
          personalStale,
          rebuiltCharacterIds: [...rebuild],
          baseline: {
            expected: baselineReport.totals.expected,
            dps: baselineRotation?.dps ?? null,
            windowExpected: baselineRotation?.included?.expected ?? null,
            completeness: baselineReport.completeness,
          },
          characters: snapshot.characters.map(character => ({
            characterId: character.id,
            source: character.personalBuild ? 'personal' : character.template ? 'template' : 'unknown',
          })),
          variants,
        },
      };
    },

    compare(
      role: CombatRole,
      planId: string,
      otherPlanId: string,
    ): Result<CombatComparison & { assessment: GrowthAssessment }> {
      const left = load(role, planId);
      if (!left.ok) return left;
      const right = load(role, otherPlanId);
      if (!right.ok) return right;
      const before = { snapshot: left.value.baseline, report: settle(left.value.baseline) };
      const after = { snapshot: right.value.baseline, report: settle(right.value.baseline) };
      const comparison = compareSettlements(before, after, 'saved');
      const stale = [left.value, right.value].some(
        record => fingerprintFor(role, record.baseline) !== record.personalFingerprint,
      );
      return {
        ok: true,
        notices: [],
        value: { ...comparison, assessment: assessGrowth(before, after, comparison, [], stale) },
      };
    },

    sources(role: CombatRole, planId: string, revision: number, personalIds: number[]): Result<PlanOutline> {
      return locked(role, () => {
        const loaded = load(role, planId);
        if (!loaded.ok) return loaded;
        const { baseline, characterIds, name } = loaded.value;
        if (!baseline.plan) return fail('invalid', 'missing plan');
        const saved = editor(role, {
          action: 'save',
          draft: {
            id: planId,
            name,
            team: characterIds,
            personalIds,
            revision,
            plan: baseline.plan,
            edits: [],
            trials: [],
          },
        });
        if (!saved.ok) return saved;
        const updated = load(role, planId);
        return updated.ok ? { ok: true, value: outline(role, updated.value), notices: [] } : updated;
      });
    },
    refresh(role: CombatRole, planId: string, revision: number, confirm: boolean): Result<PlanOutline> {
      return locked(role, () => {
        const loaded = load(role, planId);
        if (!loaded.ok) return loaded;
        const personalIds = personalMembers(loaded.value.baseline);
        const fingerprint = fingerprintFor(role, loaded.value.baseline);
        if (fingerprint === loaded.value.personalFingerprint) {
          return { ok: true, value: outline(role, loaded.value), notices: ['saved resonator data matches this plan'] };
        }
        if (!confirm) {
          return {
            ok: true,
            value: outline(role, loaded.value),
            notices: [
              'saved resonator data changed; pass confirm to update this plan, otherwise the baseline stays as it is',
            ],
          };
        }
        if (loaded.value.revision !== revision) return stale(revision, loaded.value.revision);
        const refreshed = assemblePlan(
          {
            rows: role.rows,
            characters: loaded.value.characterIds,
            personalIds,
            retained: loaded.value.baseline.characters.filter(c => c.template),
            enemy: loaded.value.baseline.enemies[0],
            version: loaded.value.baseline.provenance.gameData.version,
            lang: loaded.value.baseline.provenance.gameData.lang,
            source: loaded.value.baseline.plan?.timing.windowSource,
            planId: loaded.value.baseline.plan?.id,
            capturedAt: role.rosterAt,
            nanoka,
          },
          true,
        );
        if (!refreshed.result.ok)
          return fail(
            'missing-input',
            'the refreshed build could not be assembled',
            'characters',
            refreshed.result.issues,
          );
        const snapshot = refreshed.result.snapshot;
        snapshot.conditions = structuredClone(loaded.value.baseline.conditions);
        if (loaded.value.baseline.plan) snapshot.plan = structuredClone(loaded.value.baseline.plan);
        if (loaded.value.baseline.mechanisms) snapshot.mechanisms = structuredClone(loaded.value.baseline.mechanisms);
        refreshPlanSkillLevels(snapshot, role.rows, personalIds);
        const frozen = freeze(snapshot);
        if (!frozen.ok) return fail('invalid', 'the refreshed snapshot was rejected', 'snapshot', frozen.issues);
        const saved = commit(
          role,
          loaded.value,
          revision,
          'refresh-personal',
          frozen.snapshot,
          fingerprintFor(role, frozen.snapshot, true),
        );
        if (!saved.ok) return saved;
        return {
          ok: true,
          value: outline(role, saved.value),
          notices: ['the plan now uses the confirmed resonator data'],
        };
      });
    },
  };
}

export function roleKeyFor(parts: readonly string[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

/** Use the settled decisions, never the instance's active flag, to explain individual hits. */
function previewDetail(plan: PlanOutline, snapshot: CombatSnapshot, report: CombatReport): PlanPreview['detail'] {
  const rows = report.entries.slice(0, PREVIEW_ENTRY_LIMIT);
  const rounds = new Set(rows.map(row => row.turnId));
  const actionByEntry = new Map<string, string>();
  for (const round of plan.rounds) {
    if (!rounds.has(round.id)) continue;
    for (const step of round.steps) {
      for (const action of step.actions ?? []) {
        for (const id of action.hitIds ?? []) actionByEntry.set(`${round.id}::${id}`, action.id);
      }
    }
  }
  const used = new Set<string>();
  const entries = rows.map(entry => {
    const prefix = `${entry.turnId}::`;
    const applied: PreviewBonus[] = [];
    let count = 0;
    for (const effect of entry.effects) {
      if (!effect.applied) continue;
      count++;
      if (count > PREVIEW_EFFECT_LIMIT) continue;
      const instanceId = effect.rule?.instanceId.slice(prefix.length);
      if (instanceId) used.add(instanceId);
      applied.push({
        ...(instanceId ? { instanceId } : { effectId: effect.effectId }),
        kind: effect.kind,
        value: effect.value,
        unit: effectUnit(effect.kind),
      });
    }
    // Event-scoped stat operations already materialized as effects on this entry.
    for (const decision of entry.mechanisms ?? []) {
      if (!decision.applied || decision.entryId !== undefined) continue;
      count++;
      if (count > PREVIEW_EFFECT_LIMIT) continue;
      const instanceId = decision.instanceId.slice(prefix.length);
      used.add(instanceId);
      const operation = snapshot.mechanisms?.definitions
        .find(d => d.id === decision.definitionId && d.version === decision.definitionVersion)
        ?.operations.find(op => op.id === decision.operationId);
      const kind =
        operation?.kind === 'statModifier'
          ? operation.stat
          : operation?.kind === 'attributeConversion'
            ? operation.toStat
            : decision.kind;
      applied.push({ instanceId, kind, value: decision.value, unit: 'percent' });
    }
    const actionId =
      actionByEntry.get(entry.entryId) ??
      (entry.triggeredBy?.entryId ? actionByEntry.get(entry.triggeredBy.entryId) : undefined);
    return {
      entryId: entry.entryId,
      ...(actionId === undefined ? {} : { actionId }),
      ownerId: entry.ownerId,
      hits: entry.hits,
      status: entry.status,
      expected: entry.total?.expected ?? null,
      applied,
      ...(count > applied.length ? { appliedTruncated: count - applied.length } : {}),
      ...(entry.issues.length ? { issues: entry.issues.slice(0, ISSUE_LIMIT) } : {}),
      ...(entry.issues.length > ISSUE_LIMIT ? { issuesTruncated: entry.issues.length - ISSUE_LIMIT } : {}),
    };
  });
  const sources: Record<string, PreviewSource> = {};
  for (const instance of snapshot.mechanisms?.instances ?? []) {
    if (!used.has(instance.id)) continue;
    const definition = snapshot.mechanisms?.definitions.find(
      d => d.id === instance.definitionId && d.version === instance.definitionVersion,
    );
    if (!definition) continue;
    const { quote, refs, version, lang } = definition.evidence;
    const conditions = definition.requiresConditions;
    const trigger = definition.timing?.trigger ?? (conditions?.length === 1 ? conditions[0] : undefined);
    const expiresOnTargetSwitch = definition.eventBehavior?.expiresOnTargetSwitch;
    sources[instance.id] = {
      name: definition.name,
      ...(definition.source.ref === undefined ? {} : { ref: definition.source.ref }),
      version,
      lang,
      refs: refs.slice(0, 4),
      quote: quote.slice(0, 240),
      ...(quote.length > 240 || refs.length > 4 ? { evidenceTruncated: true } : {}),
      ...(instance.coverageMode === undefined ? {} : { coverageMode: instance.coverageMode }),
      ...(trigger === undefined ? {} : { trigger }),
      ...(expiresOnTargetSwitch === undefined ? {} : { expiresOnTargetSwitch }),
    };
  }
  return {
    entryCount: report.entries.length,
    entries,
    ...(report.entries.length > entries.length ? { entriesTruncated: report.entries.length - entries.length } : {}),
    sources,
  };
}

/** Effective mechanism condition state for read/add/editor views. */
function mechanismViews(snapshot: CombatSnapshot): PlanMechanismView[] {
  const plan = snapshot.mechanisms;
  return (plan?.instances ?? []).map(instance => {
    const definition = plan?.definitions.find(
      item => item.id === instance.definitionId && item.version === instance.definitionVersion,
    );
    const state = definition
      ? mechanismConditionState(snapshot, instance, definition)
      : {
          condition: mechanismConditionOf(instance),
          active: false,
          needsReconfirmation: false,
          changes: [],
        };
    return {
      id: instance.id,
      definitionId: instance.definitionId,
      definitionVersion: instance.definitionVersion,
      name: definition?.name ?? instance.definitionId,
      verification: instance.verification,
      characterId: instance.characterId,
      enabled: instance.enabled !== false,
      parameters: instance.parameters,
      selectedEntryIds: instance.selectedEntryIds ?? [],
      ...(instance.targetCharacterIds === undefined ? {} : { targetCharacterIds: [...instance.targetCharacterIds] }),
      condition: state.condition,
      ...(instance.origin === 'derived' ? { origin: 'derived' as const } : {}),
      active: state.active,
      needsReconfirmation: state.needsReconfirmation,
      changes: state.changes,
    };
  });
}

function freeze(
  snapshot: CombatSnapshot,
): { ok: true; snapshot: CombatSnapshot; notices: string[] } | { ok: false; issues: CombatIssue[] } {
  const preflight = createSnapshot({
    provenance: snapshot.provenance,
    characters: snapshot.characters,
    enemies: snapshot.enemies,
    turns: snapshot.turns,
    conditions: snapshot.conditions,
    mechanisms: snapshot.mechanisms,
    plan: snapshot.plan,
  });
  if (!preflight.ok) return preflight;
  const preflightErrors = preflight.issues.filter(item => item.severity === 'error');
  if (preflightErrors.length > 0) return { ok: false, issues: preflightErrors };
  const result = deriveMechanismFlow(preflight.snapshot);
  const derived = result.snapshot;
  const notices = result.notices;
  const created = createSnapshot({
    provenance: derived.provenance,
    characters: derived.characters,
    enemies: derived.enemies,
    turns: derived.turns,
    conditions: derived.conditions,
    mechanisms: derived.mechanisms,
    plan: derived.plan,
  });
  if (!created.ok) return created;
  const errors = created.issues.filter(item => item.severity === 'error');
  if (errors.length > 0) return { ok: false, issues: errors };
  return { ok: true, snapshot: created.snapshot, notices };
}

function applyEdit(
  snapshot: CombatSnapshot,
  edit: PlanEdit,
): { ok: true; snapshot: CombatSnapshot } | { ok: false; issues: CombatIssue[] } {
  if (edit.op === 'round') {
    const plan = snapshot.plan;
    if (!plan) return { ok: false, issues: [issue('missing-input', 'plan', 'the snapshot has no plan')] };
    const { op: _op, roundId, ...patch } = edit;
    const next = structuredClone(plan);
    const nextRound = next.rounds.find(item => item.id === roundId);
    if (!nextRound)
      return { ok: false, issues: [issue('unknown-reference', `rounds.${roundId}`, 'round was not found')] };
    Object.assign(nextRound, clonePatch(patch));
    if (patch.steps) {
      nextRound.steps = structuredClone(patch.steps);
      delete nextRound.templateId;
      delete nextRound.overrides;
    }
    if (patch.hitCounts !== undefined) {
      if (patch.steps || patch.extraSteps)
        return {
          ok: false,
          issues: [issue('invalid-value', 'hitCounts', 'cannot replace steps and edit counts together')],
        };
      const problem = updateHitCounts(next, nextRound, patch.hitCounts);
      if (problem) return { ok: false, issues: [problem] };
    }
    return freeze({ ...snapshot, plan: next });
  }
  if (edit.op === 'set-parameter') {
    const edited = setMechanismParameter(snapshot, edit);
    return edited.ok ? freeze(edited.snapshot) : { ok: false, issues: edited.issues };
  }
  if (edit.op === 'select-entries') {
    const edited = selectMechanismEntries(snapshot, { instanceId: edit.instanceId, entryIds: edit.entryIds });
    return edited.ok ? freeze(edited.snapshot) : { ok: false, issues: edited.issues };
  }
  if (edit.op === 'set-targets') {
    const edited = setMechanismTargets(snapshot, {
      instanceId: edit.instanceId,
      targetCharacterIds: edit.targetCharacterIds,
    });
    return edited.ok ? freeze(edited.snapshot) : { ok: false, issues: edited.issues };
  }
  if (edit.op === 'set-condition') {
    const edited = setMechanismCondition(snapshot, edit);
    return edited.ok ? freeze(edited.snapshot) : { ok: false, issues: edited.issues };
  }
  if (edit.op === 'add-mechanism') {
    const edited = addMechanism(snapshot, edit);
    return edited.ok ? freeze(edited.snapshot) : { ok: false, issues: edited.issues };
  }
  if (edit.op === 'remove-mechanism') {
    const removed = snapshot.mechanisms?.instances.find(item => item.id === edit.instanceId);
    const edited = removeMechanism(snapshot, edit.instanceId);
    if (!edited.ok) return { ok: false, issues: edited.issues };
    return freeze(removed ? recordMechanismSuppression(edited.snapshot, removed) : edited.snapshot);
  }
  if (edit.op === 'set-enabled') {
    const next = structuredClone(snapshot);
    const instance = next.mechanisms?.instances.find(item => item.id === edit.instanceId);
    if (!instance) {
      return {
        ok: false,
        issues: [issue('mechanism-unknown', 'mechanisms.instances', `机制实例 ${edit.instanceId} 不在方案中`)],
      };
    }
    instance.enabled = edit.enabled;
    return freeze(next);
  }
  if (edit.op === 'review') {
    const edited = reviewMechanismCandidate(snapshot, edit.instanceId, {
      reviewer: edit.reviewer,
      accept: edit.accept,
      ...(edit.notes === undefined ? {} : { notes: edit.notes }),
    });
    return edited.ok ? freeze(edited.snapshot) : { ok: false, issues: edited.issues };
  }
  if (edit.op === 'set-conditions') {
    const edited = setConditions(snapshot, edit.conditions);
    return edited.ok ? freeze(edited.snapshot) : { ok: false, issues: edited.issues };
  }
  if (edit.op === 'set-state-model') {
    if (!snapshot.plan) return { ok: false, issues: [issue('missing-input', 'plan', 'the snapshot has no plan')] };
    const next = structuredClone(snapshot.plan);
    if (edit.state === null) delete next.state;
    else next.state = structuredClone(edit.state);
    if (!next.state?.coordination) delete next.coordinationSources;
    else if (!next.coordinationSources) freezeCoordination(next, snapshot.characters, snapshot.provenance.gameData);
    return freeze({ ...snapshot, plan: next });
  }
  if (edit.op === 'set-step-state') {
    if (!snapshot.plan) return { ok: false, issues: [issue('missing-input', 'plan', 'the snapshot has no plan')] };
    const changed = setPlanStepState(snapshot.plan, edit.roundId, edit.stepId, edit.state);
    if (!changed.ok) {
      return {
        ok: false,
        issues: [issue('unknown-reference', `rounds.${edit.roundId}.steps.${edit.stepId}`, changed.detail)],
      };
    }
    return freeze({ ...snapshot, plan: changed.plan });
  }
  if (edit.op === 'set-timing') {
    const plan = snapshot.plan;
    if (!plan) return { ok: false, issues: [issue('missing-input', 'plan', 'the snapshot has no plan')] };
    const next = structuredClone(plan);
    next.timing = { windowSeconds: edit.windowSeconds, windowSource: edit.windowSource };
    return freeze({ ...snapshot, plan: next });
  }
  if (edit.op === 'set-enemy') {
    const plan = snapshot.plan ? structuredClone(snapshot.plan) : undefined;
    if (snapshot.enemies.length > 1) {
      if (!snapshot.enemies.some(enemy => enemy.id === edit.enemy.id))
        return { ok: false, issues: [issue('unknown-reference', 'enemy.id', 'enemy is not in this plan')] };
      return freeze({
        ...snapshot,
        enemies: snapshot.enemies.map(enemy => (enemy.id === edit.enemy.id ? edit.enemy : enemy)),
      });
    }
    if (plan) {
      plan.enemyIds = [edit.enemy.id];
      plan.assumptions = plan.assumptions.filter(item => item.id !== 'default-enemy');
    }
    return freeze({ ...snapshot, enemies: [edit.enemy], ...(plan === undefined ? {} : { plan }) });
  }
  return { ok: false, issues: [issue('invalid-value', 'op', 'unknown edit')] };
}

function updateHitCounts(plan: CombatPlan, round: CombatRound, counts: Record<string, number>) {
  if (!asPlain(counts) || !Object.keys(counts).length)
    return issue('invalid-value', 'hitCounts', 'supply hit IDs and positive integer counts');
  const pending = new Map(Object.entries(counts));
  for (const [id, count] of pending) {
    if (!Number.isSafeInteger(count) || count < 1)
      return issue('invalid-value', `hitCounts.${id}`, 'expected a positive integer');
  }
  function update(hit: PlanHit) {
    const count = pending.get(hit.id);
    if (count === undefined) return;
    hit.hits = count;
    pending.delete(hit.id);
  }
  if (plan.mode === 'summary') {
    for (const line of plan.summary ?? []) if (line.roundId === round.id) update(line.hit);
  } else {
    const template = plan.templates.find(t => t.id === round.templateId);
    for (const step of roundSteps(round, template)) {
      if (!step.hits.some(hit => pending.has(hit.id))) continue;
      let hits = step.hits;
      if (template?.steps.some(source => source.id === step.id)) {
        round.overrides ??= [];
        let override = round.overrides.find(item => item.stepId === step.id);
        if (!override) {
          override = { stepId: step.id };
          round.overrides.push(override);
        }
        override.hits ??= structuredClone(hits);
        hits = override.hits;
      }
      hits.forEach(update);
    }
  }
  if (pending.size)
    return issue(
      'unknown-reference',
      `hitCounts.${pending.keys().next().value}`,
      `use the local hit id from read for ${round.id}`,
    );
  return undefined;
}

function clonePatch(patch: RoundPatch): RoundPatch {
  const next: RoundPatch = {};
  if (patch.label !== undefined) next.label = patch.label;
  if (patch.extraSteps !== undefined) next.extraSteps = structuredClone(patch.extraSteps);
  if (patch.durationSeconds !== undefined) next.durationSeconds = patch.durationSeconds;
  if (patch.durationSource !== undefined) next.durationSource = patch.durationSource;
  if (patch.mechanismOverrides !== undefined) next.mechanismOverrides = structuredClone(patch.mechanismOverrides);
  return next;
}

type TrialAssumptionsResult =
  | { ok: true; options: MechanismSettlementOptions; views: MechanismAssumptionView[] }
  | ServiceFailure;

/** Validate unconfirmed-condition assumptions on a scratch copy; never mutates the saved snapshot. */
function prepareTrialAssumptions(snapshot: CombatSnapshot, inputs: MechanismAssumptionInput[]): TrialAssumptionsResult {
  if (!Array.isArray(inputs)) return failure('invalid', 'assume must be an array', 'trial.assume');
  const base = structuredClone(snapshot);
  let scratch = structuredClone(snapshot);
  const active = new Set<string>();
  const views: MechanismAssumptionView[] = [];
  for (const [index, raw] of inputs.entries()) {
    const at = `trial.assume[${index}]`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return failure('invalid', 'each assumption must be an object', at);
    }
    if (typeof raw.mechanism !== 'string' || raw.mechanism.trim() === '') {
      return failure('invalid', 'mechanism is required for an assumption', `${at}.mechanism`);
    }
    if (typeof raw.statement !== 'string' || raw.statement.trim() === '') {
      return failure('invalid', 'statement is required so the assumed condition is explicit', `${at}.statement`);
    }
    if (raw.character !== undefined && typeof raw.character !== 'string' && typeof raw.character !== 'number') {
      return failure('invalid', 'character must be a name or numeric id', `${at}.character`);
    }
    const found = findMechanismInstance(scratch, {
      mechanism: raw.mechanism,
      ...(raw.character === undefined ? {} : { character: raw.character }),
    });
    if (!found.ok) {
      const first = found.issues[0];
      return failure(
        first?.code === 'mechanism-conflict' ? 'conflict' : 'invalid',
        first?.detail ?? 'no mechanism matched the assumption',
        `${at}.mechanism`,
        found.issues.map(item => ({ ...item, path: `${at}.mechanism` })),
      );
    }
    const { instance, definition } = found;
    if (instance.enabled === false) {
      return failure('invalid', `${definition.name} 已停用，不能试算生效`, at);
    }
    if (
      definition.verification !== 'verified' ||
      instance.verification !== 'verified' ||
      definition.unsupported !== undefined
    ) {
      const detail =
        definition.unsupported?.reason ?? `${definition.name} 尚未通过规则复核；未审核规则不能借假设试算生效`;
      return failure('invalid', detail, at, [
        {
          code: definition.unsupported ? 'mechanism-unsupported' : 'mechanism-candidate',
          severity: 'error',
          path: at,
          detail,
        },
      ]);
    }
    const savedInstance = mechanismPlanOf(base).instances.find(item => item.id === instance.id) ?? instance;
    if (raw.parameters !== undefined) {
      if (!raw.parameters || typeof raw.parameters !== 'object' || Array.isArray(raw.parameters)) {
        return failure('invalid', 'parameters must be an object of parameter names to numbers', `${at}.parameters`);
      }
      for (const [key, value] of Object.entries(raw.parameters)) {
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          return failure('invalid', `${key} must be a finite number`, `${at}.parameters.${key}`);
        }
        const edited = setMechanismParameter(scratch, {
          character: instance.characterId,
          mechanism: definition.id,
          parameter: key,
          value,
        });
        if (!edited.ok) {
          return failure(
            'invalid',
            edited.issues[0]?.detail ?? `${key} was rejected`,
            `${at}.parameters.${key}`,
            edited.issues.map(item => ({ ...item, path: `${at}.parameters.${key}` })),
          );
        }
        scratch = edited.snapshot;
      }
    }
    if (raw.selectedEntryIds !== undefined) {
      if (!Array.isArray(raw.selectedEntryIds) || raw.selectedEntryIds.some(item => typeof item !== 'string')) {
        return failure('invalid', 'selectedEntryIds must be a string array', `${at}.selectedEntryIds`);
      }
      const selected = selectMechanismEntries(scratch, {
        instanceId: instance.id,
        entryIds: [...raw.selectedEntryIds],
      });
      if (!selected.ok) {
        return failure(
          'invalid',
          selected.issues[0]?.detail ?? 'entry selection was rejected',
          `${at}.selectedEntryIds`,
          selected.issues.map(item => ({ ...item, path: `${at}.selectedEntryIds` })),
        );
      }
      scratch = selected.snapshot;
    }
    const effective = mechanismPlanOf(scratch).instances.find(item => item.id === instance.id) ?? instance;
    active.add(instance.id);
    views.push({
      instanceId: instance.id,
      definitionId: definition.id,
      definitionVersion: definition.version,
      name: definition.name,
      characterId: instance.characterId,
      savedCondition: mechanismConditionOf(savedInstance),
      statement: raw.statement.trim(),
      parameters: { ...effective.parameters },
      selectedEntryIds: [...(effective.selectedEntryIds ?? [])],
      scopeEntryIds: mechanismAffectedEntryIds(scratch, effective, definition),
      affectedEntries: [],
    });
  }
  const basePlan = mechanismPlanOf(base);
  const scratchPlan = mechanismPlanOf(scratch);
  for (const view of views) {
    const effective = scratchPlan.instances.find(item => item.id === view.instanceId);
    if (!effective) continue;
    view.parameters = { ...effective.parameters };
    view.selectedEntryIds = [...(effective.selectedEntryIds ?? [])];
  }
  const overrides = new Map<string, MechanismSettlementOverride>();
  for (const instance of scratchPlan.instances) {
    const before = basePlan.instances.find(item => item.id === instance.id);
    if (!before) continue;
    const parametersChanged = JSON.stringify(before.parameters) !== JSON.stringify(instance.parameters);
    const selectionChanged =
      JSON.stringify(before.selectedEntryIds ?? []) !== JSON.stringify(instance.selectedEntryIds ?? []);
    if (!parametersChanged && !selectionChanged) continue;
    overrides.set(instance.id, {
      ...(parametersChanged ? { parameters: { ...instance.parameters } } : {}),
      ...(selectionChanged ? { selectedEntryIds: [...(instance.selectedEntryIds ?? [])] } : {}),
    });
  }
  return {
    ok: true,
    options: { assumeActive: active, ...(overrides.size === 0 ? {} : { overrides }) },
    views,
  };
}

interface AssumptionSetEvaluation {
  ok: boolean;
  views: MechanismAssumptionView[];
  trialReport: CombatReport;
  comparison: CombatComparison;
  affectedEntries: AssumptionEntryDelta[];
  gaps: MechanismGainPreview['gaps'];
  comparable: boolean;
  reason?: string;
}

/** Settle and compare one validated assumption set through the same path as `trial.assume`. */
function evaluateAssumptionSet(
  snapshot: CombatSnapshot,
  baselineReport: CombatReport,
  inputs: MechanismAssumptionInput[],
): AssumptionSetEvaluation {
  const prepared = prepareTrialAssumptions(snapshot, inputs);
  if (!prepared.ok) {
    const comparison = compareSettlements(
      { snapshot, report: baselineReport },
      { snapshot, report: baselineReport },
      'saved',
    );
    return {
      ok: false,
      views: [],
      trialReport: baselineReport,
      comparison,
      affectedEntries: [],
      gaps: impactGaps(prepared.issues),
      comparable: false,
      reason: 'assumption-rejected',
    };
  }
  const trialReport = settle(snapshot, prepared.options);
  const comparison = compareSettlements(
    { snapshot, report: baselineReport },
    { snapshot, report: trialReport },
    'saved',
  );
  const affectedEntries = assumptionDeltas(baselineReport, trialReport);
  const plan = mechanismPlanOf(snapshot);
  const indices = new Set(
    prepared.views
      .map(view => plan.instances.findIndex(item => item.id === view.instanceId))
      .filter(index => index >= 0),
  );
  const relevant = new Set([
    'mechanism-condition',
    'mechanism-entry-selection',
    'mechanism-range',
    'mechanism-unsupported',
    'mechanism-candidate',
    'mechanism-chain',
    'mechanism-conflict',
    'condition-unmet',
    'missing-input',
    'build-gap',
    'plan-window',
    'plan-duration',
  ]);
  const issues = [
    ...baselineReport.issues.filter(item => item.severity === 'error'),
    ...trialReport.issues.filter(item => {
      if (item.severity === 'error') return true;
      if (!relevant.has(item.code)) return false;
      if (
        [...indices].some(
          index =>
            item.path.includes(`mechanisms.instances[${index}]`) || item.path.includes(`mechanisms.instances.${index}`),
        )
      )
        return true;
      return prepared.views.some(view => item.detail.includes(view.name));
    }),
  ];
  const gaps = impactGaps(issues);
  const incomplete = gaps.some(gap =>
    [
      'mechanism-entry-selection',
      'mechanism-range',
      'mechanism-candidate',
      'mechanism-unsupported',
      'mechanism-chain',
      'mechanism-conflict',
      'condition-unmet',
    ].includes(gap.code),
  );
  const comparable = comparison.comparable && !incomplete;
  const reason = comparable ? comparison.reason : incomplete ? 'assumption-incomplete' : comparison.reason;
  return {
    ok: true,
    views: prepared.views,
    trialReport,
    comparison,
    affectedEntries,
    gaps,
    comparable,
    ...(reason === undefined ? {} : { reason }),
  };
}

/**
 * Compute one unsaved single-item assumption preview on top of the draft baseline. Uses the same
 * validation and delta path as `trial.assume`; failures stay in the preview gaps instead of writing.
 */
function previewAssumptionGain(
  snapshot: CombatSnapshot,
  baselineReport: CombatReport,
  raw: unknown,
): { ok: true; preview: MechanismGainPreview } | { ok: false; preview: MechanismGainPreview } {
  const inputs = Array.isArray(raw) ? (raw as MechanismAssumptionInput[]) : [];
  const first = inputs[0];
  let instance: MechanismInstance | undefined;
  let definition: MechanismDefinition | undefined;
  if (first && typeof first === 'object' && typeof first.mechanism === 'string') {
    const found = findMechanismInstance(snapshot, {
      mechanism: first.mechanism,
      ...(first.character === undefined ? {} : { character: first.character }),
    });
    if (found.ok) {
      instance = found.instance;
      definition = found.definition;
    }
  }
  const meta = {
    instanceId: instance?.id ?? (first && typeof first.mechanism === 'string' ? first.mechanism : ''),
    definitionId: definition?.id ?? '',
    definitionVersion: definition?.version ?? '',
    name: definition?.name ?? (first && typeof first.mechanism === 'string' ? first.mechanism : ''),
    characterId: instance?.characterId ?? 0,
    savedCondition: instance ? mechanismConditionOf(instance) : { status: 'unknown' as const },
    statement: first && typeof first.statement === 'string' ? first.statement : '',
    parameters: first?.parameters && typeof first.parameters === 'object' ? { ...first.parameters } : {},
    selectedEntryIds: first && Array.isArray(first.selectedEntryIds) ? [...first.selectedEntryIds] : [],
  };
  const failed = (issues: CombatIssue[]): { ok: false; preview: MechanismGainPreview } => {
    const comparison = compareSettlements(
      { snapshot, report: baselineReport },
      { snapshot, report: baselineReport },
      'saved',
    );
    return {
      ok: false,
      preview: {
        ...meta,
        baseline: comparison.baseline,
        trial: comparison.alternative,
        comparable: false,
        conclusion: 'not-comparable',
        reason: 'assumption-rejected',
        delta: null,
        percent: null,
        affectedEntries: [],
        gaps: impactGaps(issues),
      },
    };
  };
  if (!Array.isArray(raw) || raw.length !== 1) {
    return failed([issue('invalid-value', 'trial.assume', 'single-item preview expects exactly one assumption')]);
  }
  const evaluated = evaluateAssumptionSet(snapshot, baselineReport, inputs);
  const view = evaluated.views[0];
  if (!view) {
    return failed(
      evaluated.gaps.length > 0
        ? evaluated.gaps.map(gap => ({
            code: gap.code as CombatIssue['code'],
            severity: (gap.severity as CombatIssue['severity']) ?? 'error',
            path: gap.path ?? 'trial.assume',
            detail: gap.detail,
          }))
        : [issue('invalid-value', 'trial.assume', 'no mechanism matched the preview')],
    );
  }
  const comparison = evaluated.comparison;
  const baseline = comparison.baseline.windowExpected ?? comparison.baseline.expected;
  const trial = comparison.alternative.windowExpected ?? comparison.alternative.expected;
  const comparable = evaluated.comparable;
  const reason = evaluated.reason;
  return {
    ok: true,
    preview: {
      ...meta,
      definitionId: view.definitionId,
      definitionVersion: view.definitionVersion,
      name: view.name,
      statement: view.statement,
      parameters: { ...view.parameters },
      selectedEntryIds: [...view.selectedEntryIds],
      baseline: comparison.baseline,
      trial: comparison.alternative,
      comparable,
      conclusion: comparable ? comparison.conclusion : 'not-comparable',
      ...(reason === undefined ? {} : { reason }),
      delta: comparable ? trial - baseline : null,
      percent: comparable && baseline !== 0 ? ((trial - baseline) * 100) / baseline : null,
      affectedEntries: evaluated.affectedEntries,
      gaps: evaluated.gaps,
    },
  };
}

/**
 * Combine several assumptions on the same baseline. Conflicts are reported explicitly instead of
 * silently ignoring or double-counting an item; every marginal is measured against the same
 * baseline with the other selected assumptions already active.
 */
function previewCombinationGain(
  snapshot: CombatSnapshot,
  baselineReport: CombatReport,
  raw: unknown,
): { ok: boolean; preview: MechanismCombinationPreview } {
  const inputs = Array.isArray(raw) ? (raw as MechanismAssumptionInput[]) : [];
  const conflictMap = new Map<string, MechanismCombinationConflict>();
  function addConflict(conflict: MechanismCombinationConflict) {
    const key = `${conflict.kind}:${conflict.instanceIds.join(',')}:${conflict.sharedKey ?? ''}:${conflict.detail}`;
    if (!conflictMap.has(key)) conflictMap.set(key, conflict);
  }
  if (!Array.isArray(raw) || raw.length === 0) {
    const comparison = compareSettlements(
      { snapshot, report: baselineReport },
      { snapshot, report: baselineReport },
      'saved',
    );
    return {
      ok: false,
      preview: {
        items: [],
        baseline: comparison.baseline,
        trial: comparison.alternative,
        comparable: false,
        conclusion: 'not-comparable',
        reason: 'assumption-rejected',
        delta: null,
        percent: null,
        affectedEntries: [],
        gaps: [{ code: 'invalid-value', detail: 'combination preview expects at least one assumption' }],
        conflicts: [],
      },
    };
  }
  const soloPreviews = inputs.map(input => previewAssumptionGain(snapshot, baselineReport, [input]).preview);
  const resolved = inputs.map(input => {
    if (!input || typeof input !== 'object' || typeof input.mechanism !== 'string') return undefined;
    const found = findMechanismInstance(snapshot, {
      mechanism: input.mechanism,
      ...(input.character === undefined ? {} : { character: input.character }),
    });
    return found.ok ? { instance: found.instance, definition: found.definition } : undefined;
  });
  const byInstance = new Map<string, string[]>();
  const byDefinition = new Map<string, string[]>();
  for (const item of resolved) {
    if (!item) continue;
    const instanceIds = byInstance.get(item.instance.id) ?? [];
    instanceIds.push(item.instance.id);
    byInstance.set(item.instance.id, instanceIds);
    const definitions = byDefinition.get(item.definition.id) ?? [];
    if (!definitions.includes(item.instance.id)) definitions.push(item.instance.id);
    byDefinition.set(item.definition.id, definitions);
  }
  for (const [instanceId, ids] of byInstance) {
    if (ids.length < 2) continue;
    const item = resolved.find(entry => entry?.instance.id === instanceId);
    addConflict({
      kind: 'duplicate',
      instanceIds: [...new Set(ids)],
      detail: `同一机制 ${item?.definition.name ?? instanceId} 被选择了多次，不能重复计入`,
      blocking: true,
    });
  }
  for (const [definitionId, instanceIds] of byDefinition) {
    if (instanceIds.length < 2) continue;
    addConflict({
      kind: 'duplicate',
      instanceIds,
      detail: `同一规则 ${definitionId} 存在多个实例（${instanceIds.join(', ')}），不能重复计入`,
      blocking: true,
    });
  }
  const sharedValues = new Map<string, { instanceId: string; parameterId: string; value: number }[]>();
  for (const [index, input] of inputs.entries()) {
    const item = resolved[index];
    if (!item || !input || typeof input !== 'object' || !input.parameters) continue;
    if (typeof input.parameters !== 'object' || Array.isArray(input.parameters)) continue;
    for (const [key, value] of Object.entries(input.parameters)) {
      if (typeof value !== 'number' || !Number.isFinite(value)) continue;
      const spec = resolveParameterName(item.definition, key);
      if (spec?.sharedKey === undefined) continue;
      const list = sharedValues.get(spec.sharedKey) ?? [];
      list.push({ instanceId: item.instance.id, parameterId: spec.id, value });
      sharedValues.set(spec.sharedKey, list);
    }
  }
  for (const [sharedKey, entries] of sharedValues) {
    const values = [...new Set(entries.map(item => item.value))];
    if (values.length <= 1) continue;
    addConflict({
      kind: 'shared-key',
      instanceIds: [...new Set(entries.map(item => item.instanceId))],
      detail: `共享参数 ${sharedKey} 的假设值不一致：${values.join(' / ')}；请统一后再试算`,
      sharedKey,
      parameterId: entries[0]?.parameterId ?? '',
      blocking: true,
    });
  }
  const full = evaluateAssumptionSet(snapshot, baselineReport, inputs);
  for (const [index, solo] of soloPreviews.entries()) {
    const instanceId = solo.instanceId || resolved[index]?.instance.id || '';
    for (const gap of solo.gaps) {
      if (['mechanism-chain', 'condition-unmet', 'mechanism-candidate', 'mechanism-unsupported'].includes(gap.code)) {
        addConflict({ kind: 'dependency', instanceIds: [instanceId], detail: gap.detail, blocking: true });
      } else if (['mechanism-entry-selection', 'mechanism-range'].includes(gap.code)) {
        addConflict({ kind: 'range', instanceIds: [instanceId], detail: gap.detail, blocking: true });
      }
    }
  }
  for (const gap of full.gaps) {
    if (gap.code === 'mechanism-conflict') {
      addConflict({
        kind: 'conflict',
        instanceIds: [...new Set(resolved.flatMap(item => (item ? [item.instance.id] : [])))],
        detail: gap.detail,
        blocking: true,
      });
    }
  }
  const conflicts = [...conflictMap.values()];
  const conflictBlocking = conflicts.some(item => item.blocking);
  const comparable = full.comparable && !conflictBlocking;
  const reason = conflictBlocking ? 'assumption-conflict' : full.reason;
  const baseTotal = full.comparison.baseline.windowExpected ?? full.comparison.baseline.expected;
  const fullTotal = full.comparison.alternative.windowExpected ?? full.comparison.alternative.expected;
  const items = soloPreviews.map((solo, index) => {
    const fullView = full.views[index];
    const meta = {
      instanceId: solo.instanceId,
      definitionId: solo.definitionId,
      definitionVersion: solo.definitionVersion,
      name: solo.name,
      characterId: solo.characterId,
      statement: solo.statement,
      parameters: { ...(fullView?.parameters ?? solo.parameters) },
      selectedEntryIds: [...(fullView?.selectedEntryIds ?? solo.selectedEntryIds)],
    };
    if (!comparable) {
      return {
        ...meta,
        solo,
        marginal: {
          baseline: full.comparison.baseline,
          trial: full.comparison.alternative,
          comparable: false,
          conclusion: 'not-comparable' as const,
          ...(reason === undefined ? {} : { reason }),
          delta: null,
          percent: null,
          affectedEntries: [],
          gaps: full.gaps,
        },
      };
    }
    const subsetInputs = inputs.filter((_, position) => position !== index);
    let subset: AssumptionSetEvaluation;
    if (subsetInputs.length === 0) {
      const comparison = compareSettlements(
        { snapshot, report: baselineReport },
        { snapshot, report: baselineReport },
        'saved',
      );
      subset = {
        ok: true,
        views: [],
        trialReport: baselineReport,
        comparison,
        affectedEntries: [],
        gaps: [],
        comparable: comparison.comparable,
        ...(comparison.reason === undefined ? {} : { reason: comparison.reason }),
      };
    } else {
      subset = evaluateAssumptionSet(snapshot, baselineReport, subsetInputs);
    }
    const withoutTotal = subset.comparison.alternative.windowExpected ?? subset.comparison.alternative.expected;
    const delta = fullTotal - withoutTotal;
    const percent = withoutTotal !== 0 ? (delta * 100) / withoutTotal : null;
    const marginalComparable = subset.comparable;
    const marginalReason = marginalComparable ? undefined : (subset.reason ?? full.reason);
    return {
      ...meta,
      solo,
      marginal: {
        baseline: subset.comparison.alternative,
        trial: full.comparison.alternative,
        comparable: marginalComparable,
        conclusion: marginalComparable ? full.comparison.conclusion : ('not-comparable' as const),
        ...(marginalReason === undefined ? {} : { reason: marginalReason }),
        delta: marginalComparable ? delta : null,
        percent: marginalComparable ? percent : null,
        affectedEntries: marginalComparable ? assumptionDeltas(subset.trialReport, full.trialReport) : [],
        gaps: subset.gaps,
      },
    };
  });
  return {
    ok: full.ok,
    preview: {
      items,
      baseline: full.comparison.baseline,
      trial: full.comparison.alternative,
      comparable,
      conclusion: comparable ? full.comparison.conclusion : 'not-comparable',
      ...(reason === undefined ? {} : { reason }),
      delta: comparable ? fullTotal - baseTotal : null,
      percent: comparable && baseTotal !== 0 ? ((fullTotal - baseTotal) * 100) / baseTotal : null,
      affectedEntries: comparable ? full.affectedEntries : [],
      gaps: full.gaps,
      conflicts,
    },
  };
}

function assumptionDeltas(before: CombatReport, after: CombatReport): AssumptionEntryDelta[] {
  const excluded = new Map(before.entries.map(entry => [entry.entryId, entry.total?.expected ?? 0]));
  const deltas: AssumptionEntryDelta[] = [];
  for (const entry of after.entries) {
    const left = excluded.get(entry.entryId) ?? 0;
    const right = entry.total?.expected ?? 0;
    const delta = right - left;
    if (Math.abs(delta) <= 1e-9) continue;
    deltas.push({
      entryId: entry.entryId,
      ownerId: entry.ownerId,
      turnId: entry.turnId,
      skill: entry.skill,
      hits: entry.hits,
      excluded: left,
      assumed: right,
      delta,
    });
  }
  return deltas;
}

function runTrialComparison(
  snapshot: CombatSnapshot,
  spec: TrialSpec,
  stale: boolean,
  batch?: {
    baselineReport: CombatReport;
    rebuilt: boolean;
    additional: TrialSpec[];
    audits: ReturnType<typeof auditPanel>[];
    parts: TrialSpec[];
  },
): Result<{
  assessment: GrowthAssessment;
  alternative: CombatSnapshot;
  comparison: CombatComparison;
  withoutAssumptions: ReturnType<typeof settle>;
  withAssumptions: ReturnType<typeof settle>;
  preparedAssumptions?: TrialAssumptionsResult;
  equipment: boolean;
}> {
  const specs = [spec, ...(batch?.additional ?? [])];
  const parts = batch?.parts ?? specs;
  for (const { cost } of parts)
    if (
      cost !== undefined &&
      (!cost || typeof cost.unit !== 'string' || !cost.unit.trim() || !Number.isFinite(cost.amount) || cost.amount < 0)
    )
      return failure('invalid', 'cost requires a unit and a nonnegative amount', 'trial.cost');
  const alternative = applyTrials(snapshot, specs);
  if (!alternative.ok) return alternative;
  const equipment = specs.some(hasEquipment);
  const audits = batch?.audits ?? [];
  const assume = spec.assume ?? [];
  const preparedAssumptions = assume.length > 0 ? prepareTrialAssumptions(alternative.snapshot, assume) : undefined;
  if (preparedAssumptions && !preparedAssumptions.ok) return preparedAssumptions;
  const withoutAssumptions = settle(alternative.snapshot);
  const withAssumptions = preparedAssumptions?.options
    ? settle(alternative.snapshot, preparedAssumptions.options)
    : withoutAssumptions;
  let left: { snapshot: CombatSnapshot; report: ReturnType<typeof settle> };
  let right: { snapshot: CombatSnapshot; report: ReturnType<typeof settle> };
  const basis: CombatComparison['basis'] = equipment || batch?.rebuilt ? 'rebuild' : 'saved';
  if (preparedAssumptions?.ok) {
    // Counted-versus-excluded delta for the explicit assumption on the same rotation and window.
    left = { snapshot: alternative.snapshot, report: withoutAssumptions };
    right = { snapshot: alternative.snapshot, report: withAssumptions };
  } else {
    let basisSnapshot = snapshot;
    if (equipment && !batch) {
      const owner = resolveCharacter(snapshot, spec.character as number | string);
      if (!owner) return failure('invalid', 'unknown equipment recipient', 'trial.character');
      for (const id of equipmentOwners(spec, owner.id)) {
        const rebuilt = asRebuild(basisSnapshot, id);
        if (!rebuilt.ok) return rebuilt;
        basisSnapshot = rebuilt.snapshot;
        const original = snapshot.characters.find(c => c.id === id);
        if (original) audits.push(auditPanel(original));
      }
    }
    left = {
      snapshot: basisSnapshot,
      report: batch?.baselineReport ?? settle(basisSnapshot),
    };
    right = { snapshot: alternative.snapshot, report: withoutAssumptions };
  }
  const comparison = compareSettlements(left, right, basis);
  return {
    ok: true,
    notices: [],
    value: {
      alternative: alternative.snapshot,
      comparison,
      assessment: assessGrowth(left, right, comparison, parts, stale, audits),
      withoutAssumptions,
      withAssumptions,
      ...(preparedAssumptions === undefined ? {} : { preparedAssumptions }),
      equipment,
    },
  };
}

function timelineWithEntryCoverage(
  snapshot: CombatSnapshot,
  timeline: MechanismTimelineReport,
): MechanismTimelineReport {
  const mechanismPlan = snapshot.mechanisms;
  if (!mechanismPlan || snapshot.plan === undefined) return timeline;
  const instances = new Map(mechanismPlan.instances.map(instance => [instance.id, instance]));
  return {
    ...timeline,
    entries: timeline.entries.map(entry => {
      const instance = instances.get(entry.instanceId);
      if (!instance) return entry;
      const definition = mechanismPlan.definitions.find(
        item => item.id === instance.definitionId && item.version === instance.definitionVersion,
      );
      if (!definition) return entry;
      const scoped =
        instance.coverageMode === 'ideal-flow' && entry.coveredEntryIds !== undefined
          ? [...new Set(entry.coveredEntryIds)]
          : mechanismScopeEntryIds(snapshot, definition, instance.characterId, instance);
      const selected =
        instance.selectedEntryIds === undefined
          ? scoped
          : scoped.filter(entryId => instance.selectedEntryIds?.includes(entryId));
      const covered = new Set(entry.coveredEntryIds ?? []);
      if (entry.coveredEntryIds === undefined) {
        for (const step of entry.coveredSteps) {
          for (const hitId of step.hitIds) covered.add(`${step.roundId}::${hitId}`);
        }
      }
      return {
        ...entry,
        coveredEntryIds: selected.filter(entryId => covered.has(entryId)),
        uncoveredEntryIds: selected.filter(entryId => !covered.has(entryId)),
      };
    }),
  };
}

function applyTrials(
  snapshot: CombatSnapshot,
  specs: TrialSpec[],
): { ok: true; snapshot: CombatSnapshot } | ServiceFailure {
  const expanded = exchanges(snapshot, specs);
  if (typeof expanded === 'string') return failure('invalid', expanded, 'trial');
  let next = structuredClone(snapshot);
  for (const spec of expanded) {
    const applied = applyTrial(next, spec, snapshot);
    if (!applied.ok) return applied;
    next = applied.snapshot;
  }
  return { ok: true, snapshot: next };
}

function applyTrial(
  next: CombatSnapshot,
  spec: TrialSpec,
  original: CombatSnapshot,
): { ok: true; snapshot: CombatSnapshot } | ServiceFailure {
  const needsCharacter =
    hasEquipment(spec) ||
    spec.chains !== undefined ||
    (spec.skillLevels !== undefined && spec.skillLevels.length > 0) ||
    (spec.statChanges !== undefined && spec.statChanges.length > 0);
  let character = spec.character === undefined ? undefined : resolveCharacter(next, spec.character);
  if (spec.character !== undefined && !character)
    return failure('invalid', `character ${String(spec.character)} is not on the plan`, 'trial.character');
  if (needsCharacter && !character)
    return failure(
      'missing-input',
      'trial.character is required for equipment, chain, stat or skill-level trials',
      'trial.character',
    );
  if (hasEquipment(spec)) {
    if (!character) return failure('missing-input', 'trial.character is required', 'trial.character');
    if (!character.rebuild) {
      return failure(
        'missing-rebuild',
        'equipment trials need a frozen rebuild; this saved build does not have one',
        'trial',
      );
    }
    const weapon =
      spec.weaponFrom !== undefined
        ? original.characters.find(c => c.id === spec.weaponFrom)?.rebuild?.weapon
        : spec.weapon === undefined
          ? undefined
          : spec.weapon === null
            ? null
            : weaponInput(spec.weapon);
    if (weapon && 'ok' in weapon) return weapon;
    const echoes = spec.echoes?.map(echo => ({
      id: echo.id,
      ...(echo.slot === undefined ? {} : { slot: echo.slot }),
      contributions: echo.contributions.map(part => contribution(part.stat, part.amount, part.unit)),
    }));
    const slots = spec.echoSwaps ? replaceSlots(character, character.rebuild, spec.echoSwaps) : undefined;
    if (slots && 'error' in slots) return failure('invalid', slots.error, 'trial.echoSwaps');
    const swapped = rebuildWithEquipment(character.rebuild, {
      ...(weapon === undefined ? {} : { weapon }),
      ...(echoes === undefined ? {} : { echoes: echoes satisfies EchoBuildInput[] }),
      ...slots,
      ...(spec.sonataTiers === undefined
        ? {}
        : {
            sonataTiers: spec.sonataTiers.map(tier => ({
              ...tier,
              contributions: tier.contributions.map(part => contribution(part.stat, part.amount, part.unit)),
            })),
          }),
    });
    if (!swapped.rebuild) return failure('invalid', 'the equipment trial was rejected', 'trial', swapped.issues);
    const index = next.characters.indexOf(character);
    character = rebuildCharacter(character, swapped.rebuild);
    next.characters[index] = character;
  }
  if (spec.chains !== undefined) {
    if (!character) return failure('missing-input', 'trial.character is required', 'trial.character');
    if (!Number.isInteger(spec.chains) || spec.chains < 0 || spec.chains > 6) {
      return failure('invalid', 'chains must be an integer from 0 to 6', 'trial.chains');
    }
    character.chains = spec.chains;
  }
  if (spec.statChanges !== undefined && spec.statChanges.length > 0) {
    if (!character) return failure('missing-input', 'trial.character is required', 'trial.character');
    const error = applyTrialStatChanges(character, spec.statChanges);
    if (error) return error;
  }
  if (spec.round) {
    const edited = applyEdit(next, { op: 'round', ...spec.round });
    if (!edited.ok) return failure('invalid', 'the temporary round edit was rejected', 'trial.round', edited.issues);
    next = edited.snapshot;
  }
  if (spec.plan) {
    const edited = freeze({ ...next, plan: spec.plan });
    if (!edited.ok) return failure('invalid', 'the temporary plan was rejected', 'trial.plan', edited.issues);
    next = edited.snapshot;
  }
  if (spec.skillLevels !== undefined && spec.skillLevels.length > 0) {
    if (!character) return failure('missing-input', 'trial.character is required', 'trial.character');
    if (!next.plan) {
      return failure('missing-input', 'skill-level trials need a saved rotation plan', 'trial.skillLevels');
    }
    const applied = applySkillLevelTrial(next.plan, character.id, spec.skillLevels);
    if (applied) return applied;
  }
  const frozen = spec.round || spec.plan ? { ok: true as const, snapshot: next } : freeze(next);
  if (!frozen.ok) return failure('invalid', 'the temporary snapshot was rejected', 'trial', frozen.issues);
  return frozen;
}

const TRIAL_PERCENT_STATS: Record<string, true> = {
  critRate: true,
  critDmg: true,
  energyRegen: true,
  healingBonus: true,
  breakBonus: true,
  offTuneRate: true,
  basicDmg: true,
  heavyDmg: true,
  skillDmg: true,
  liberationDmg: true,
  introDmg: true,
  outroDmg: true,
  echoDmg: true,
  effectDmg: true,
  tuneDmg: true,
};

function isTrialPercentStat(stat: string): boolean {
  if (TRIAL_PERCENT_STATS[stat] === true) return true;
  if (!stat.startsWith('elementDmg:')) return false;
  return (ELEMENTS as readonly string[]).includes(stat.slice('elementDmg:'.length));
}

function applyTrialStatChanges(
  character: CombatCharacter,
  changes: NonNullable<TrialSpec['statChanges']>,
): ServiceFailure | undefined {
  const { build } = character;
  for (const [index, change] of changes.entries()) {
    const path = `trial.statChanges[${index}]`;
    const flatAttack = change?.stat === 'atkFlat';
    if (!flatAttack && (typeof change?.stat !== 'string' || !isTrialPercentStat(change.stat))) {
      return failure('invalid', 'use atkFlat for attack points or a supported percentage stat', `${path}.stat`);
    }
    if (!Number.isFinite(change.amount)) {
      return failure('invalid', 'stat change amount must be finite', `${path}.amount`);
    }
    const key = flatAttack ? 'atk' : change.stat;
    if (flatAttack && build.stats.atk === undefined) {
      return failure('missing-input', 'atkFlat needs a known attack value', `${path}.stat`);
    }
    const previous = build.stats[key] ?? 0;
    let nextValue = previous + change.amount;
    const attack = flatAttack ? build.bases?.atk : undefined;
    if (attack) {
      // Keep the same flat component and rounding when a timed modifier recomputes attack.
      attack.flat += change.amount;
      nextValue = Math.floor(attack.white * (1 + attack.percent / 100) + attack.flat);
    }
    if (nextValue < 0) {
      return failure('invalid', `stat ${key} cannot become negative`, `${path}.amount`);
    }
    build.stats[key] = nextValue;
    build.contributions.push({
      stat: change.stat as ContributionStat,
      amount: change.amount,
      unit: flatAttack ? 'points' : 'percent',
      origin: `trial:stat:${change.stat}`,
      confidence: 'stated',
    });
  }
}

function applySkillLevelTrial(
  plan: NonNullable<CombatSnapshot['plan']>,
  characterId: number,
  entries: NonNullable<TrialSpec['skillLevels']>,
): ServiceFailure | undefined {
  const hits: PlanHit[] = [];
  if (plan.coordinationSources) hits.push(...plan.coordinationSources);
  for (const line of plan.summary ?? []) hits.push(line.hit);
  const collect = (steps: PlanStep[] | undefined) => {
    for (const step of steps ?? []) hits.push(...step.hits);
  };
  for (const template of plan.templates) collect(template.steps);
  for (const round of plan.rounds) {
    collect(round.steps);
    collect(round.extraSteps);
    for (const override of round.overrides ?? []) {
      if (override.hits !== undefined) hits.push(...override.hits);
    }
  }
  for (const [index, entry] of entries.entries()) {
    const path = `trial.skillLevels[${index}]`;
    if (!entry || typeof entry !== 'object') {
      return failure('invalid', 'skill level trial entry must be an object', path);
    }
    const hasType = entry.type !== undefined;
    const hasName = entry.name !== undefined;
    if (!hasType && !hasName) {
      return failure('invalid', 'skill level trial needs a non-empty type or name', path);
    }
    if (entry.type !== undefined && (typeof entry.type !== 'string' || entry.type.trim() === '')) {
      return failure('invalid', 'skill type must be a non-empty string', `${path}.type`);
    }
    if (entry.name !== undefined && (typeof entry.name !== 'string' || entry.name.trim() === '')) {
      return failure('invalid', 'skill name must be a non-empty string', `${path}.name`);
    }
    if (!Number.isInteger(entry.level) || entry.level < 1 || entry.level > 20) {
      return failure('invalid', 'skill level must be an integer from 1 to 20', `${path}.level`);
    }
    const type = entry.type?.trim();
    const name = entry.name?.trim();
    for (const hit of hits) {
      if (hit.ownerId !== characterId || hit.multiplier.kind !== 'rate_lv') continue;
      if (type !== undefined && hit.skill.type !== type) continue;
      if (name !== undefined && hit.skill.name !== name) continue;
      if (entry.level > hit.multiplier.values.length) {
        return failure(
          'invalid',
          `skill level ${entry.level} exceeds the frozen rate table length ${hit.multiplier.values.length}`,
          `${path}.level`,
        );
      }
      hit.multiplier.index = entry.level - 1;
    }
  }
  return undefined;
}

function weaponInput(input: NonNullable<TrialSpec['weapon']> & object): WeaponBuildInput | ServiceFailure {
  if (!input || typeof input !== 'object' || !Number.isInteger(input.id)) {
    return failure('invalid', 'weapon id is invalid', 'trial.weapon.id');
  }
  if (typeof input.attack !== 'number' || !Number.isFinite(input.attack)) {
    return failure(
      'missing-input',
      'weapon trial needs a numeric attack; a missing attack is not zero',
      'trial.weapon.attack',
    );
  }
  const rank = input.resonanceLevel;
  if (rank !== undefined && (!Number.isInteger(rank) || rank < 1 || rank > 5)) {
    return failure('invalid', 'weapon resonance level must be 1–5', 'trial.weapon.resonanceLevel');
  }
  const passive = input.passive;
  if (
    !passive ||
    (passive.status !== 'applied' && passive.status !== 'conditional-only' && passive.status !== 'no-effect')
  ) {
    return failure(
      'missing-input',
      'weapon trial needs a parsed passive; an unknown passive is not zero and is not a confirmed gain',
      'trial.weapon.passive',
    );
  }
  if (passive.status === 'applied' && (!Array.isArray(passive.contributions) || !passive.contributions.length)) {
    return failure('missing-input', 'applied passives need stat contributions', 'trial.weapon.passive.contributions');
  }
  if (passive.status !== 'applied' && Array.isArray(passive.contributions) && passive.contributions.length > 0) {
    return failure(
      'invalid',
      'conditional-only or no-effect passives are excluded from a static rebuild; omit their contributions',
      'trial.weapon.passive.contributions',
    );
  }
  for (const [path, parts] of [
    ['trial.weapon.secondary', input.secondary],
    ['trial.weapon.passive.contributions', passive.contributions],
  ] as const) {
    if (parts === undefined) continue;
    if (!Array.isArray(parts)) return failure('invalid', 'expected an array of stat contributions', path);
    for (const [index, part] of parts.entries()) {
      const unit = equipmentStatUnit(part?.stat);
      if (!unit) return failure('invalid', `unknown equipment stat ${part?.stat}`, `${path}[${index}].stat`);
      if (part.unit !== unit) return failure('invalid', `${part.stat} requires ${unit}`, `${path}[${index}].unit`);
      if (!Number.isFinite(part.amount))
        return failure('invalid', 'expected a finite amount', `${path}[${index}].amount`);
    }
  }
  return {
    id: input.id,
    attack: input.attack,
    ...(rank === undefined ? {} : { resonanceLevel: rank }),
    secondary: (input.secondary ?? []).map(part => contribution(part.stat, part.amount, part.unit)),
    passive: {
      status: passive.status,
      ...(passive.status === 'no-effect' ? { declaredNoEffect: true as const } : {}),
      contributions: (passive.contributions ?? []).map(part => contribution(part.stat, part.amount, part.unit)),
      affectedStats: [],
      ...(passive.reason === undefined ? {} : { reason: passive.reason }),
    },
  };
}

function contribution(stat: string, amount: number, unit: 'points' | 'percent'): StatContribution {
  return { stat: stat as ContributionStat, amount, unit, origin: 'temporary', confidence: 'stated' };
}

function asRebuild(
  snapshot: CombatSnapshot,
  query: number | string,
): { ok: true; snapshot: CombatSnapshot } | ServiceFailure {
  const character = resolveCharacter(snapshot, query);
  if (!character?.rebuild)
    return failure(
      'missing-rebuild',
      'equipment trials need a frozen rebuild; this saved build does not have one',
      'trial',
    );
  const rebuilt = rebuildCharacter(character, character.rebuild);
  const frozen = freeze({
    ...snapshot,
    characters: snapshot.characters.map(item => (item.id === character.id ? rebuilt : item)),
  });
  return frozen.ok ? frozen : failure('invalid', 'the rebuild baseline was rejected', 'trial', frozen.issues);
}

function resolveCharacter(snapshot: CombatSnapshot, query: number | string) {
  const key = String(query).trim();
  return snapshot.characters.find(item => String(item.id) === key || item.name === key);
}

/** Same skill level the frozen plan will freeze a rate_lv index with. */
function skillLevelFor(character: CombatCharacter, skill: { type: string; name?: string }): number {
  if (character.template) return character.template.skillLevel;
  const entry = character.personalBuild?.skills.find(
    item => item.type === skill.type || (skill.name !== undefined && item.name === skill.name),
  );
  return entry && Number.isInteger(entry.level) && entry.level > 0 ? entry.level : 1;
}

function issue(code: CombatIssue['code'], path: string, detail: string): CombatIssue {
  return { code, severity: 'error', path, detail };
}

function failure(code: ServiceFailure['code'], detail: string, path: string, issues?: CombatIssue[]): ServiceFailure {
  return { ok: false, code, issues: issues ?? [issue('invalid-value', path, detail)], notices: [detail] };
}

function roundOutline(
  plan: NonNullable<CombatSnapshot['plan']> | undefined,
  round: NonNullable<CombatSnapshot['plan']>['rounds'][number],
  resolved?: ReadonlyMap<string, CombatSnapshot['entries'][number]>,
) {
  const template = plan?.templates.find(item => item.id === round.templateId);
  const steps: Pick<PlanStep, 'id' | 'label' | 'hits' | 'state'>[] =
    plan?.mode === 'summary'
      ? [
          {
            id: 'summary',
            label: round.label,
            hits: (plan.summary ?? []).filter(line => line.roundId === round.id).map(line => line.hit),
          },
        ]
      : roundSteps(round, template);
  return {
    id: round.id,
    role: round.role,
    ...(round.templateId === undefined ? {} : { templateId: round.templateId }),
    ...(round.durationSeconds === undefined ? {} : { durationSeconds: round.durationSeconds }),
    effects: (round.effects ?? []).map(effect => `${effect.id}:${effect.kind}:${effect.value}`),
    steps: steps.map(step => ({
      id: step.id,
      ...(step.label === undefined ? {} : { label: step.label }),
      ...(step.state?.atSeconds === undefined ? {} : { atSeconds: step.state.atSeconds }),
      ...(step.state?.actions?.length ? { actions: step.state.actions } : {}),
      hits: step.hits.map(original => {
        const entry = resolved?.get(`${round.id}::${original.id}`);
        const hit =
          original.coreVariants && original.move && entry?.multiplier.kind === 'rate_lv' && entry.multiplier.damageId
            ? {
                ...original,
                multiplier: entry.multiplier,
                move: { ...original.move, damageId: entry.multiplier.damageId },
              }
            : original;
        return {
          id: hit.id,
          ownerId: hit.ownerId,
          ...(hit.multiplier.kind === 'rate_lv'
            ? {
                damageId: hit.multiplier.damageId,
                multiplierPercent: (hit.multiplier.values[hit.multiplier.index] ?? 0) / 100,
              }
            : hit.multiplier.kind === 'manual'
              ? { multiplierPercent: hit.multiplier.percent }
              : {}),
          entryId: `${round.id}::${hit.id}`,
          hits: hit.hits,
          ...((entry?.enemyId ?? hit.enemyId) === undefined ? {} : { enemyId: entry?.enemyId ?? hit.enemyId }),
          skill: hit.skill.name ?? hit.skill.type,
          ...(hit.label === undefined ? {} : { label: hit.label }),
          ...(hit.move === undefined ? {} : { move: hit.move }),
        };
      }),
    })),
  };
}

const EDIT_OPS = new Set([
  'round',
  'set-parameter',
  'select-entries',
  'set-targets',
  'set-condition',
  'add-mechanism',
  'remove-mechanism',
  'set-enabled',
  'review',
  'set-conditions',
  'set-state-model',
  'set-step-state',
  'set-timing',
  'set-enemy',
]);

export function parsePlanEdits(value: unknown): { ok: true; edits: PlanEdit[] } | { ok: false; issues: CombatIssue[] } {
  if (!Array.isArray(value) || value.length < 1 || value.length > 16) {
    return { ok: false, issues: [issue('invalid-value', 'edits', 'a batch needs 1 to 16 edits')] };
  }
  const issues: CombatIssue[] = [];
  const edits: PlanEdit[] = [];
  for (const [index, item] of value.entries()) {
    const path = `edits[${index}]`;
    const edit = asPlain(item);
    if (!edit || typeof edit.op !== 'string' || !EDIT_OPS.has(edit.op)) {
      issues.push(issue('invalid-value', `${path}.op`, 'unknown edit'));
      continue;
    }
    const parsed = parseEdit(edit, path);
    if (!parsed.ok) issues.push(...parsed.issues);
    else edits.push(parsed.edit);
  }
  return issues.length > 0 ? { ok: false, issues } : { ok: true, edits };
}

function parseEdit(
  edit: Record<string, unknown>,
  path: string,
): { ok: true; edit: PlanEdit } | { ok: false; issues: CombatIssue[] } {
  if (edit.op === 'round') return parseRound(edit, path);
  if (edit.op === 'set-parameter') {
    if (typeof edit.mechanism !== 'string' || typeof edit.parameter !== 'string' || typeof edit.value !== 'number') {
      return {
        ok: false,
        issues: [issue('invalid-value', path, 'set-parameter needs mechanism, parameter and value')],
      };
    }
    return {
      ok: true,
      edit: {
        op: 'set-parameter',
        mechanism: edit.mechanism,
        parameter: edit.parameter,
        value: edit.value,
        ...(typeof edit.character === 'string' || typeof edit.character === 'number'
          ? { character: edit.character }
          : {}),
      },
    };
  }
  if (edit.op === 'select-entries') {
    if (typeof edit.instanceId !== 'string' || !stringArray(edit.entryIds)) {
      return {
        ok: false,
        issues: [issue('invalid-value', `${path}.entryIds`, 'select-entries needs instanceId and entryIds')],
      };
    }
    return { ok: true, edit: { op: 'select-entries', instanceId: edit.instanceId, entryIds: edit.entryIds } };
  }
  if (edit.op === 'set-targets') {
    if (
      typeof edit.instanceId !== 'string' ||
      !Array.isArray(edit.targetCharacterIds) ||
      !edit.targetCharacterIds.every((id): id is number => typeof id === 'number' && Number.isInteger(id))
    ) {
      return {
        ok: false,
        issues: [
          issue('invalid-value', `${path}.targetCharacterIds`, 'set-targets needs instanceId and character ids'),
        ],
      };
    }
    return {
      ok: true,
      edit: {
        op: 'set-targets',
        instanceId: edit.instanceId,
        targetCharacterIds: edit.targetCharacterIds,
      },
    };
  }
  if (edit.op === 'set-condition') {
    if (
      typeof edit.instanceId !== 'string' ||
      (edit.status !== 'confirmed' && edit.status !== 'assumed' && edit.status !== 'unknown') ||
      (edit.basis !== undefined && edit.basis !== 'player' && edit.basis !== 'agent') ||
      (edit.statement !== undefined && typeof edit.statement !== 'string')
    ) {
      return {
        ok: false,
        issues: [
          issue(
            'invalid-value',
            path,
            'set-condition needs instanceId, status (confirmed|assumed|unknown) and optional statement/basis',
          ),
        ],
      };
    }
    return {
      ok: true,
      edit: {
        op: 'set-condition',
        instanceId: edit.instanceId,
        status: edit.status,
        ...(typeof edit.statement === 'string' ? { statement: edit.statement } : {}),
        ...(edit.basis === undefined ? {} : { basis: edit.basis }),
      },
    };
  }
  if (edit.op === 'add-mechanism') {
    if (typeof edit.definitionId !== 'string' || typeof edit.characterId !== 'number') {
      return { ok: false, issues: [issue('invalid-value', path, 'add-mechanism needs definitionId and characterId')] };
    }
    return {
      ok: true,
      edit: {
        op: 'add-mechanism',
        definitionId: edit.definitionId,
        characterId: edit.characterId,
        ...(typeof edit.version === 'string' ? { version: edit.version } : {}),
        ...(numberRecord(edit.parameters) ? { parameters: edit.parameters } : {}),
      },
    };
  }
  if (edit.op === 'remove-mechanism') {
    if (typeof edit.instanceId !== 'string') {
      return { ok: false, issues: [issue('invalid-value', `${path}.instanceId`, 'remove-mechanism needs instanceId')] };
    }
    return { ok: true, edit: { op: 'remove-mechanism', instanceId: edit.instanceId } };
  }
  if (edit.op === 'set-enabled') {
    if (typeof edit.instanceId !== 'string' || typeof edit.enabled !== 'boolean') {
      return {
        ok: false,
        issues: [issue('invalid-value', path, 'set-enabled needs instanceId and boolean enabled')],
      };
    }
    return { ok: true, edit: { op: 'set-enabled', instanceId: edit.instanceId, enabled: edit.enabled } };
  }
  if (edit.op === 'review') {
    if (typeof edit.instanceId !== 'string' || typeof edit.reviewer !== 'string' || typeof edit.accept !== 'boolean') {
      return { ok: false, issues: [issue('invalid-value', path, 'review needs instanceId, reviewer and accept')] };
    }
    return {
      ok: true,
      edit: {
        op: 'review',
        instanceId: edit.instanceId,
        reviewer: edit.reviewer,
        accept: edit.accept,
        ...(typeof edit.notes === 'string' ? { notes: edit.notes } : {}),
      },
    };
  }
  if (edit.op === 'set-conditions') {
    if (!stringArray(edit.conditions)) {
      return { ok: false, issues: [issue('invalid-value', `${path}.conditions`, 'conditions must be strings')] };
    }
    return { ok: true, edit: { op: 'set-conditions', conditions: edit.conditions } };
  }
  if (edit.op === 'set-state-model') {
    if (edit.state !== null && !asPlain(edit.state)) {
      return {
        ok: false,
        issues: [issue('invalid-value', `${path}.state`, 'set-state-model needs a state object or null')],
      };
    }
    return {
      ok: true,
      edit: {
        op: 'set-state-model',
        state: edit.state === null ? null : (edit.state as unknown as CombatPlanState),
      },
    };
  }
  if (edit.op === 'set-step-state') {
    if (typeof edit.roundId !== 'string' || typeof edit.stepId !== 'string') {
      return {
        ok: false,
        issues: [issue('invalid-value', `${path}.roundId`, 'set-step-state needs roundId and stepId')],
      };
    }
    if (edit.state !== null && !asPlain(edit.state)) {
      return {
        ok: false,
        issues: [issue('invalid-value', `${path}.state`, 'set-step-state needs a step state object or null')],
      };
    }
    return {
      ok: true,
      edit: {
        op: 'set-step-state',
        roundId: edit.roundId,
        stepId: edit.stepId,
        state: edit.state === null ? null : (edit.state as unknown as PlanStepState),
      },
    };
  }
  if (edit.op === 'set-timing') {
    if (
      typeof edit.windowSeconds !== 'number' ||
      (edit.windowSource !== 'stated' && edit.windowSource !== 'measured')
    ) {
      return {
        ok: false,
        issues: [issue('invalid-value', `${path}.windowSeconds`, 'set-timing needs windowSeconds and windowSource')],
      };
    }
    return { ok: true, edit: { op: 'set-timing', windowSeconds: edit.windowSeconds, windowSource: edit.windowSource } };
  }
  const enemy = asPlain(edit.enemy);
  if (!enemy || typeof enemy.id !== 'string' || typeof enemy.level !== 'number' || !asPlain(enemy.resistance)) {
    return { ok: false, issues: [issue('invalid-value', `${path}.enemy`, 'set-enemy needs id, level and resistance')] };
  }
  return { ok: true, edit: { op: 'set-enemy', enemy: enemy as unknown as EnemyState } };
}

function parseRound(
  edit: Record<string, unknown>,
  path: string,
): { ok: true; edit: PlanEdit } | { ok: false; issues: CombatIssue[] } {
  if (typeof edit.roundId !== 'string') {
    return { ok: false, issues: [issue('invalid-value', `${path}.roundId`, 'round id is required')] };
  }
  if (edit.steps !== undefined && !Array.isArray(edit.steps)) {
    return { ok: false, issues: [issue('invalid-value', `${path}.steps`, 'steps must be an array')] };
  }
  if (Array.isArray(edit.steps)) {
    for (const [index, step] of edit.steps.entries()) {
      const record = asPlain(step);
      if (!record || typeof record.id !== 'string' || !Array.isArray(record.hits)) {
        return {
          ok: false,
          issues: [issue('invalid-value', `${path}.steps[${index}]`, 'a step needs an id and hits')],
        };
      }
    }
  }
  const patch: Extract<PlanEdit, { op: 'round' }> = { op: 'round', roundId: edit.roundId };
  if (typeof edit.label === 'string') patch.label = edit.label;
  if (edit.hitCounts !== undefined) {
    if (!numberRecord(edit.hitCounts))
      return {
        ok: false,
        issues: [issue('invalid-value', `${path}.hitCounts`, 'expected a map of hit IDs to counts')],
      };
    patch.hitCounts = edit.hitCounts;
  }
  if (Array.isArray(edit.steps)) patch.steps = edit.steps as Extract<PlanEdit, { op: 'round' }>['steps'];
  if (typeof edit.durationSeconds === 'number') patch.durationSeconds = edit.durationSeconds;
  if (edit.durationSource === 'stated' || edit.durationSource === 'measured')
    patch.durationSource = edit.durationSource;
  if (Array.isArray(edit.mechanismOverrides)) {
    patch.mechanismOverrides = edit.mechanismOverrides as Extract<PlanEdit, { op: 'round' }>['mechanismOverrides'];
  }
  return { ok: true, edit: patch };
}

function damageIdsInDetail(data: unknown): Set<string> {
  const ids = new Set<string>();
  const collect = (skill: Record<string, unknown> | undefined) => {
    const damage = skill?.damage;
    if (Array.isArray(damage)) {
      for (const item of damage) {
        const id = asPlain(item)?.id;
        if (typeof id === 'string' || typeof id === 'number') ids.add(String(id));
      }
      return;
    }
    for (const id of Object.keys(asPlain(damage) ?? {})) ids.add(id);
  };
  const root = asPlain(data);
  const trees = asPlain(root?.skill_trees);
  if (trees) {
    for (const rawNode of Object.values(trees)) collect(asPlain(asPlain(rawNode)?.skill));
  }
  if (root?.skill) collect(asPlain(root.skill));
  return ids;
}

function asPlain(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function stringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string');
}

function numberRecord(value: unknown): value is Record<string, number> {
  const record = asPlain(value);
  return record !== undefined && Object.values(record).every(item => typeof item === 'number');
}
