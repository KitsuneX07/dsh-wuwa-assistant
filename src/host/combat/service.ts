// Host combat-plan service shared by the agent tool and, later, the panel.
// Temporary trials never write the record or the personal roster. Committed edits require the
// revision the caller last read, and the whole batch becomes one undo.

import { createHash, randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import type {
  CombatIssue,
  CombatSnapshot,
  ContributionStat,
  EnemyState,
  StatContribution,
  WeaponBuildInput,
} from '../../shared/combat/contracts.ts';
import type { CombatComparison, PlanEdit, RoundPatch, ServiceFailure, TrialSpec } from '../../shared/combat/service.ts';
import { catalogMechanisms, inspectDamageParameters } from './mechanisms.ts';
import {
  addMechanism,
  addMechanismCandidate,
  createMechanismCandidate,
  removeMechanism,
  reviewMechanismCandidate,
  selectMechanismEntries,
  setMechanismParameter,
} from './mechanisms.ts';
import type { CandidateInput } from './mechanisms.ts';
import {
  assemblePlan,
  availableHits,
  personalFingerprint,
  rebuildCharacter,
  refreshPlanSkillLevels,
} from './assemble.ts';
import type { EditorRequest, EditorState } from '../../shared/combat/editor.ts';
import { inspectCombatPlan } from '../../shared/combat/plan.ts';
import type { AssembleInput } from './assemble.ts';
import { compareSettlements } from './compare.ts';
import { rebuildWithEquipment } from './build.ts';
import type { EchoBuildInput } from '../../shared/combat/contracts.ts';
import { effectUnit } from '../../shared/combat/contracts.ts';
import { replacePlanRound } from '../../shared/combat/plan.ts';
import { openNanokaLookup } from './nanoka-read.ts';
import type { NanokaLookup } from './nanoka-read.ts';
import { settle } from './index.ts';
import { createSnapshot, setConditions } from './snapshot.ts';
import { combatDirectory, isPlanId, readRecord, withRoleLock, writeRecord } from './record-store.ts';
import type { CombatRecord } from './record-store.ts';
import type { SavedRow } from '../snapshot.ts';

const HISTORY_LIMIT = 16;
const ISSUE_LIMIT = 8;
const TRACE_LIMIT = 24;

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
    steps: { id: string; hits: { id: string; entryId: string; hits: number; skill: string }[] }[];
  }[];
  assumptions: { id: string; text: string }[];
  mechanisms: { id: string; name: string; verification: string; characterId: number }[];
  history: {
    revision: number;
    at: string;
    note: string;
    personalFingerprint?: string;
    windowSeconds?: number;
    rounds: string[];
  }[];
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
  issues: { path: string; detail: string; severity: string }[];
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
    return {
      id: record.id,
      name: record.name,
      revision: record.revision,
      updatedAt: record.updatedAt,
      personalStale: fingerprintFor(role, record.baseline) !== record.personalFingerprint,
      ...(record.undo?.revision === record.revision ? { undoRevision: record.revision } : {}),
      team: record.baseline.characters.map(character => ({
        source: character.template ? 'template' : 'personal',
        template: character.template,
        id: character.id,
        ...(character.name === undefined ? {} : { name: character.name }),
      })),
      ...(plan?.timing.windowSeconds === undefined ? {} : { windowSeconds: plan.timing.windowSeconds }),
      rounds: (plan?.rounds ?? []).map(round => roundOutline(plan, round)),
      assumptions: plan?.assumptions ?? [],
      mechanisms: (record.baseline.mechanisms?.instances ?? []).map(instance => ({
        id: instance.id,
        name:
          record.baseline.mechanisms?.definitions.find(item => item.id === instance.definitionId)?.name ??
          instance.definitionId,
        verification: instance.verification,
        characterId: instance.characterId,
      })),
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
    const report = settle(record.baseline);
    const rotation = report.rotation;
    const issues = report.issues.slice(0, ISSUE_LIMIT).map(item => ({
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
        if (spec.weapon !== undefined || spec.echoes !== undefined) {
          const before = asRebuild(basis, spec.character);
          if (!before.ok) return before;
          basis = before.snapshot;
        }
        const modified = applyTrial(snapshot, spec);
        if (!modified.ok) return modified;
        snapshot = modified.snapshot;
      }
      for (const [index, raw] of draft.edits.entries()) {
        const input = asPlain(raw);
        if (
          !input ||
          !['set-parameter', 'select-entries', 'add-mechanism', 'remove-mechanism', 'set-conditions'].includes(
            String(input.op),
          )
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
    const extra =
      request.action === 'preview'
        ? {}
        : {
            options: availableHits(snapshot, role.rows, nanoka),
            rules: snapshot.characters.flatMap(c =>
              catalogMechanisms({ character: c.id }, snapshot.mechanisms).map(r => r.definition),
            ),
          };
    return {
      ok: true,
      notices: [],
      value: {
        ...extra,
        snapshot,
        report,
        comparison,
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

    read(role: CombatRole, planId: string): Result<PlanOutline> {
      const loaded = load(role, planId);
      if (!loaded.ok) return loaded;
      return { ok: true, value: outline(role, loaded.value), notices: [] };
    },

    create(
      role: CombatRole,
      input: Omit<AssembleInput, 'rows' | 'nanoka' | 'capturedAt' | 'retained'> & { id?: string; name?: string },
    ): Result<PlanOutline> {
      return locked(role, () => {
        const id = input.id ?? `plan-${randomUUID().slice(0, 8)}`;
        if (!isPlanId(id)) return fail('invalid', 'plan id is invalid', 'planId');
        if (readRecord(directory, role.roleKey, id)) return fail('conflict', `plan ${id} already exists`, 'planId');
        const assembled = assemblePlan({
          ...input,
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
          personalFingerprint: fingerprintFor(role, assembled.result.snapshot, true),
          characterIds: assembled.characterIds,
          baseline: assembled.result.snapshot,
          history: [],
        };
        writeRecord(directory, record);
        return { ok: true, value: outline(role, record), notices: assembled.notices };
      });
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
      const owner = loaded.value.baseline.characters.find(item => item.id === entry.ownerId);
      return {
        ok: true,
        notices:
          report.issues.length > ISSUE_LIMIT ? [`${report.issues.length - ISSUE_LIMIT} other issues were omitted`] : [],
        value: {
          entryId: entry.entryId,
          ownerId: entry.ownerId,
          skill: entry.skill,
          status: entry.status,
          hits: entry.hits,
          formula: entry.formula,
          baseStat: entry.baseStat,
          baseValue: entry.baseValue,
          multiplierPercent: entry.multiplierPercent,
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
      const mechanismPlan = plan?.ok ? plan.value.baseline.mechanisms : undefined;
      const found = catalogMechanisms(
        {
          ...(query.character === undefined ? {} : { character: query.character }),
          ...(query.skill === undefined ? {} : { skill: query.skill }),
          ...(query.mechanism === undefined ? {} : { mechanism: query.mechanism }),
          ...(query.alias === undefined ? {} : { alias: query.alias }),
          ...(query.includeCandidates === undefined ? {} : { includeCandidates: query.includeCandidates }),
        },
        mechanismPlan,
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
            quote: item.definition.evidence.quote.slice(0, 240),
          })),
          instances: (mechanismPlan?.instances ?? []).slice(0, 40).map(instance => ({
            id: instance.id,
            definitionId: instance.definitionId,
            version: instance.definitionVersion,
            verification: instance.verification,
            characterId: instance.characterId,
            enabled: instance.enabled,
            parameters: instance.parameters,
          })),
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
        const added = addMechanismCandidate(loaded.value.baseline, { definition: created.definition, characterId });
        if (!added.ok) return fail('invalid', 'the candidate was not added', 'candidate', added.issues);
        const frozen = freeze(added.snapshot);
        if (!frozen.ok) return fail('invalid', 'the plan snapshot was rejected', 'snapshot', frozen.issues);
        const saved = commit(role, loaded.value, revision, 'candidate', frozen.snapshot);
        if (!saved.ok) return saved;
        return {
          ok: true,
          value: summarize(saved.value, role),
          notices: [...saved.notices, 'candidate rules do not change damage until they are reviewed'],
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

    trial(
      role: CombatRole,
      planId: string,
      spec: TrialSpec,
    ): Result<{ summary: CombatSummary; comparison: CombatComparison }> {
      const loaded = load(role, planId);
      if (!loaded.ok) return loaded;
      const alternative = applyTrial(loaded.value.baseline, spec);
      if (!alternative.ok) return alternative;
      const equipment = spec.weapon !== undefined || spec.echoes !== undefined;
      const basisSnapshot = equipment
        ? asRebuild(loaded.value.baseline, spec.character)
        : { ok: true as const, snapshot: loaded.value.baseline };
      if (!basisSnapshot.ok) return basisSnapshot;
      const comparison = compareSettlements(
        { snapshot: basisSnapshot.snapshot, report: settle(basisSnapshot.snapshot) },
        { snapshot: alternative.snapshot, report: settle(alternative.snapshot) },
        equipment ? 'rebuild' : 'saved',
      );
      const summary = summarize({ ...loaded.value, baseline: alternative.snapshot }, role);
      const notices = ['this trial was not saved and did not change the baseline or the personal build'];
      if (spec.chains !== undefined)
        notices.push(
          'a chain trial changes only the chain count rules read; it does not remove bonuses already in the panel',
        );
      if (equipment)
        notices.push(
          'equipment gain compares two rebuilds of the frozen base, not the personal panel against a rebuild',
        );
      return { ok: true, value: { summary, comparison }, notices };
    },

    compare(role: CombatRole, planId: string, otherPlanId: string): Result<CombatComparison> {
      const left = load(role, planId);
      if (!left.ok) return left;
      const right = load(role, otherPlanId);
      if (!right.ok) return right;
      return {
        ok: true,
        notices: [],
        value: compareSettlements(
          { snapshot: left.value.baseline, report: settle(left.value.baseline) },
          { snapshot: right.value.baseline, report: settle(right.value.baseline) },
          'saved',
        ),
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

function freeze(
  snapshot: CombatSnapshot,
): { ok: true; snapshot: CombatSnapshot } | { ok: false; issues: CombatIssue[] } {
  const created = createSnapshot({
    provenance: snapshot.provenance,
    characters: snapshot.characters,
    enemies: snapshot.enemies,
    turns: snapshot.turns,
    conditions: snapshot.conditions,
    mechanisms: snapshot.mechanisms,
    plan: snapshot.plan,
  });
  if (!created.ok) return created;
  const errors = created.issues.filter(item => item.severity === 'error');
  if (errors.length > 0) return { ok: false, issues: errors };
  return { ok: true, snapshot: created.snapshot };
}

function applyEdit(
  snapshot: CombatSnapshot,
  edit: PlanEdit,
): { ok: true; snapshot: CombatSnapshot } | { ok: false; issues: CombatIssue[] } {
  if (edit.op === 'round') {
    const plan = snapshot.plan;
    if (!plan) return { ok: false, issues: [issue('missing-input', 'plan', 'the snapshot has no plan')] };
    const { op: _op, roundId, ...patch } = edit;
    const round = plan.rounds.find(item => item.id === roundId);
    if (!round) return { ok: false, issues: [issue('unknown-reference', `rounds.${roundId}`, 'round was not found')] };
    const nextRound = { ...structuredClone(round), ...clonePatch(patch) };
    if (patch.steps) {
      nextRound.steps = structuredClone(patch.steps);
      delete nextRound.templateId;
      delete nextRound.overrides;
    }
    return freeze({ ...snapshot, plan: replacePlanRound(plan, roundId, nextRound) });
  }
  if (edit.op === 'set-parameter') {
    const edited = setMechanismParameter(snapshot, edit);
    return edited.ok ? freeze(edited.snapshot) : { ok: false, issues: edited.issues };
  }
  if (edit.op === 'select-entries') {
    const edited = selectMechanismEntries(snapshot, { instanceId: edit.instanceId, entryIds: edit.entryIds });
    return edited.ok ? freeze(edited.snapshot) : { ok: false, issues: edited.issues };
  }
  if (edit.op === 'add-mechanism') {
    const edited = addMechanism(snapshot, edit);
    return edited.ok ? freeze(edited.snapshot) : { ok: false, issues: edited.issues };
  }
  if (edit.op === 'remove-mechanism') {
    const edited = removeMechanism(snapshot, edit.instanceId);
    return edited.ok ? freeze(edited.snapshot) : { ok: false, issues: edited.issues };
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
  if (edit.op === 'set-timing') {
    const plan = snapshot.plan;
    if (!plan) return { ok: false, issues: [issue('missing-input', 'plan', 'the snapshot has no plan')] };
    const next = structuredClone(plan);
    next.timing = { windowSeconds: edit.windowSeconds, windowSource: edit.windowSource };
    return freeze({ ...snapshot, plan: next });
  }
  if (edit.op === 'set-enemy') {
    const plan = snapshot.plan ? structuredClone(snapshot.plan) : undefined;
    if (plan) {
      plan.enemyIds = [edit.enemy.id];
      plan.assumptions = plan.assumptions.filter(item => item.id !== 'default-enemy');
    }
    return freeze({ ...snapshot, enemies: [edit.enemy], ...(plan === undefined ? {} : { plan }) });
  }
  return { ok: false, issues: [issue('invalid-value', 'op', 'unknown edit')] };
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

function applyTrial(
  snapshot: CombatSnapshot,
  spec: TrialSpec,
): { ok: true; snapshot: CombatSnapshot } | ServiceFailure {
  let next = structuredClone(snapshot);
  const character = resolveCharacter(next, spec.character);
  if (!character)
    return failure('invalid', `character ${String(spec.character)} is not on the plan`, 'trial.character');
  if (spec.weapon !== undefined || spec.echoes !== undefined) {
    if (!character.rebuild) {
      return failure(
        'missing-rebuild',
        'equipment trials need a frozen rebuild; this saved build does not have one',
        'trial',
      );
    }
    const weapon = spec.weapon === undefined ? undefined : spec.weapon === null ? null : weaponInput(spec.weapon);
    if (weapon && 'ok' in weapon) return weapon;
    const echoes = spec.echoes?.map(echo => ({
      id: echo.id,
      ...(echo.slot === undefined ? {} : { slot: echo.slot }),
      contributions: echo.contributions.map(part => contribution(part.stat, part.amount, part.unit)),
    }));
    const swapped = rebuildWithEquipment(character.rebuild, {
      ...(weapon === undefined ? {} : { weapon }),
      ...(echoes === undefined ? {} : { echoes: echoes satisfies EchoBuildInput[] }),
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
    const rebuilt = rebuildCharacter(character, swapped.rebuild);
    next = {
      ...next,
      characters: next.characters.map(item => (item.id === character.id ? rebuilt : item)),
    };
  }
  if (spec.chains !== undefined) {
    if (!Number.isInteger(spec.chains) || spec.chains < 0 || spec.chains > 6) {
      return failure('invalid', 'chains must be an integer from 0 to 6', 'trial.chains');
    }
    next = {
      ...next,
      characters: next.characters.map(item => (item.id === character.id ? { ...item, chains: spec.chains } : item)),
    };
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
  const frozen = spec.round || spec.plan ? { ok: true as const, snapshot: next } : freeze(next);
  if (!frozen.ok) return failure('invalid', 'the temporary snapshot was rejected', 'trial', frozen.issues);
  return frozen;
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
  const passive = input.passive;
  if (
    !passive ||
    passive.status === 'not-included' ||
    passive.status === 'missing' ||
    passive.status === 'unparseable'
  ) {
    return failure(
      'missing-input',
      'weapon trial needs a parsed passive; an unknown passive is not zero and is not a confirmed gain',
      'trial.weapon.passive',
    );
  }
  return {
    id: input.id,
    attack: input.attack,
    secondary: (input.secondary ?? []).map(part => contribution(part.stat, part.amount, part.unit)),
    passive: {
      status: passive.status,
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

function issue(code: CombatIssue['code'], path: string, detail: string): CombatIssue {
  return { code, severity: 'error', path, detail };
}

function failure(code: ServiceFailure['code'], detail: string, path: string, issues?: CombatIssue[]): ServiceFailure {
  return { ok: false, code, issues: issues ?? [issue('invalid-value', path, detail)], notices: [detail] };
}

function roundOutline(
  plan: NonNullable<CombatSnapshot['plan']> | undefined,
  round: NonNullable<CombatSnapshot['plan']>['rounds'][number],
) {
  const template = plan?.templates.find(item => item.id === round.templateId);
  const steps = round.steps ?? template?.steps ?? [];
  return {
    id: round.id,
    role: round.role,
    ...(round.templateId === undefined ? {} : { templateId: round.templateId }),
    ...(round.durationSeconds === undefined ? {} : { durationSeconds: round.durationSeconds }),
    effects: (round.effects ?? []).map(effect => `${effect.id}:${effect.kind}:${effect.value}`),
    steps: [...steps, ...(round.extraSteps ?? [])].map(step => ({
      id: step.id,
      hits: step.hits.map(hit => ({
        id: hit.id,
        entryId: `${round.id}::${hit.id}`,
        hits: hit.hits,
        skill: hit.skill.name ?? hit.skill.type,
      })),
    })),
  };
}

const EDIT_OPS = new Set([
  'round',
  'set-parameter',
  'select-entries',
  'add-mechanism',
  'remove-mechanism',
  'review',
  'set-conditions',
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
  if (Array.isArray(edit.steps)) patch.steps = edit.steps as Extract<PlanEdit, { op: 'round' }>['steps'];
  if (typeof edit.durationSeconds === 'number') patch.durationSeconds = edit.durationSeconds;
  if (edit.durationSource === 'stated' || edit.durationSource === 'measured')
    patch.durationSource = edit.durationSource;
  if (Array.isArray(edit.mechanismOverrides)) {
    patch.mechanismOverrides = edit.mechanismOverrides as Extract<PlanEdit, { op: 'round' }>['mechanismOverrides'];
  }
  return { ok: true, edit: patch };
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
