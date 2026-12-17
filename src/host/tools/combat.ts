import { channel } from 'node:diagnostics_channel';
import { isDeepStrictEqual } from 'node:util';
import type { Credentials } from '../grant.ts';
import { createGrantStore } from '../grant.ts';
import { localSnapshot, readState } from '../development/store.ts';
import { readSnapshot } from '../snapshot.ts';
import { asRecord } from '../../shared/protocol.ts';
import { SUPPORTED_EFFECT_KINDS } from '../../shared/combat/contracts.ts';
import type { CombatRole, PlanOutline, PlanPreview } from '../combat/service.ts';
import { CYCLE_LIMIT, HIT_LIMIT } from '../combat/assemble.ts';
import { createCombatService, roleKeyFor } from '../combat/service.ts';
import type { NanokaLookup } from '../combat/nanoka-read.ts';
import type { GrowthRequest, TrialSpec } from '../../shared/combat/service.ts';
import type { PlanStateReport, SkillStateRow, StepStateSuggestionReport } from '../../shared/combat/state.ts';
import type { MechanismTimelineReport } from '../../shared/combat/timeline.ts';
import type { CandidateInput } from '../combat/mechanisms.ts';
import { MECHANISM_CATALOG } from '../combat/mechanism-catalog.ts';
import { templates } from '../combat/templates.ts';
import { mechanismEquipmentMatchesBuild } from '../../shared/combat/mechanics.ts';
import { fields, isTarget, output } from './common.ts';
import type { Text } from './common.ts';

const ACTIONS = [
  'list',
  'inspect',
  'moves',
  'validate',
  'sources',
  'read',
  'create',
  'save-as',
  'calculate',
  'state',
  'growth',
  'detail',
  'rules',
  'round',
  'batch',
  'review',
  'candidate',
  'trial',
  'compare',
  'undo',
  'refresh',
] as const;

type Action = (typeof ACTIONS)[number];

/** Effect kinds covered by catalog rules for this team cannot be hand-filled through the tool. */
function catalogEffectKinds(characters: (string | number)[]): Set<string> {
  const ids = new Set<number>();
  for (const character of characters) {
    if (typeof character === 'number') ids.add(character);
    else {
      const key = character.trim();
      if (/^\d+$/.test(key)) ids.add(Number(key));
      else {
        const found = [...templates.values()].find(template => template.name === key);
        if (found) ids.add(found.id);
      }
    }
  }
  const recipes = [...ids].map(id => templates.get(id)).filter(item => item !== undefined);
  const covered = MECHANISM_CATALOG.filter(definition => {
    const equipment = definition.equipment;
    if (!equipment) return definition.characterIds.some(id => ids.has(id));
    return recipes.some(
      recipe =>
        (!definition.characterIds.length || definition.characterIds.includes(recipe.id)) &&
        mechanismEquipmentMatchesBuild(
          { weapon: recipe.weapon, sonataTiers: recipe.tiers, echoes: recipe.slots },
          equipment,
        ),
    );
  });
  return new Set(
    covered.flatMap(definition =>
      definition.operations.flatMap(operation => (operation.kind === 'damageEffect' ? [operation.effectKind] : [])),
    ),
  );
}

function toolRejection(path: string, detail: string) {
  return {
    ok: false as const,
    code: 'mechanism-condition' as const,
    notices: [detail],
    issues: [{ code: 'mechanism-condition' as const, severity: 'error' as const, path, detail }],
  };
}

/**
 * Tool calls only carry an AbortSignal, not proof of player confirmation. Keep condition edits as
 * assumed/unknown and reject attempts to self-attest a player confirmation.
 */
function guardToolEdits(
  value: unknown,
  text: Text,
): { ok: true; edits: unknown } | { ok: false; failure: ReturnType<typeof toolRejection> } {
  if (!Array.isArray(value)) return { ok: true, edits: value };
  for (const [index, edit] of value.entries()) {
    const record = asRecord(edit);
    if (record?.op !== 'set-condition') continue;
    if (record.status === 'confirmed' || record.basis === 'player') {
      return { ok: false, failure: toolRejection(`edits[${index}]`, text.combatToolConfirm) };
    }
  }
  return { ok: true, edits: value };
}

function guardToolEffects(
  value: unknown,
  characters: (string | number)[],
  text: Text,
): { ok: true; effects: unknown } | { ok: false; failure: ReturnType<typeof toolRejection> } {
  if (!Array.isArray(value)) return { ok: true, effects: value };
  const blocked = catalogEffectKinds(characters);
  for (const [index, effect] of value.entries()) {
    const record = asRecord(effect);
    if (!record || typeof record.kind !== 'string') continue;
    if (blocked.has(record.kind)) {
      return {
        ok: false,
        failure: toolRejection(`effects[${index}].kind`, `${text.combatToolEffects} (${record.kind})`),
      };
    }
  }
  return { ok: true, effects: value };
}

export interface CombatToolOptions {
  home?: string;
  nanoka?: NanokaLookup;
}

export function combatTool(credentials: Credentials, text: Text, options: CombatToolOptions = {}) {
  const access = createGrantStore(credentials);
  const part = (cycle: boolean) => ({
    type: 'object',
    properties: {
      durationSeconds: { type: 'number', exclusiveMinimum: 0 },
      hits: { type: 'array', items: { type: 'object' }, minItems: 1, maxItems: HIT_LIMIT },
      ...(cycle ? { repeat: { type: 'integer', minimum: 1, maximum: CYCLE_LIMIT } } : {}),
    },
    required: cycle ? ['durationSeconds', 'hits', 'repeat'] : ['durationSeconds', 'hits'],
    additionalProperties: false,
  });
  const properties = {
    action: { type: 'string', enum: [...ACTIONS], description: text.combatAction },
    planId: { type: 'string', description: text.combatPlan },
    revision: { type: 'integer', minimum: 1, description: text.combatRevision },
    characters: {
      type: 'array',
      items: { oneOf: [{ type: 'string' }, { type: 'integer' }] },
      minItems: 3,
      maxItems: 3,
      uniqueItems: true,
      description: text.combatCharacters,
    },
    personalIds: {
      type: 'array',
      items: { type: 'integer' },
      uniqueItems: true,
      maxItems: 3,
      description: text.combatPersonal,
    },
    hits: { type: 'array', items: { type: 'object' }, maxItems: HIT_LIMIT, description: text.combatHits },
    rotation: {
      type: 'object',
      properties: { opener: part(false), cycle: part(true), finisher: part(false) },
      required: ['cycle'],
      additionalProperties: false,
      description: text.combatRotation,
    },
    effects: {
      type: 'array',
      items: { type: 'object', properties: { kind: { type: 'string', enum: [...SUPPORTED_EFFECT_KINDS] } } },
      description: text.combatEffects,
    },
    round: { type: 'object', description: text.combatRound },
    edits: { type: 'array', items: { type: 'object' }, minItems: 1, maxItems: 16, description: text.combatEdits },
    entryId: { type: 'string', description: text.combatEntry },
    query: { type: 'object', description: text.combatQuery },
    trial: { type: 'object', description: text.combatTrial },
    variants: { type: 'array', items: { type: 'object' }, description: text.combatVariants },
    compare: { type: 'string', description: text.combatCompare },
    confirm: { type: 'boolean', description: text.combatConfirm },
    candidate: { type: 'object', description: text.combatCandidate },
    review: { type: 'object', description: text.combatReview },
    name: { type: 'string', description: text.combatName },
    saveAs: { type: 'string', description: text.combatSaveAs },
    enemy: { type: 'object', description: text.combatEnemy },
    enemies: { type: 'array', items: { type: 'object' }, minItems: 1, description: text.combatEnemy },
    version: { type: 'string', description: text.combatVersion },
    lang: { type: 'string', description: text.combatLang },
  };
  return {
    name: 'wuwa_combat',
    description: text.combat,
    parameters: { type: 'object', properties, required: ['action'], additionalProperties: false },
    output: output(
      {
        ok: { type: 'boolean' },
        action: { type: 'string' },
        code: { type: 'string' },
        summary: { type: 'object' },
        plan: { type: 'object' },
        plans: { type: 'array', items: { type: 'object' } },
        rules: { type: 'object' },
        detail: { type: 'object' },
        comparison: { type: 'object' },
        assessment: { type: 'object' },
        trial: { type: 'object' },
        assumptions: { type: 'array', items: { type: 'object' } },
        affectedEntries: { type: 'array', items: { type: 'object' } },
      },
      ['ok', 'action'],
    ),
    async execute(raw: unknown, exec: { signal: AbortSignal }) {
      const args = fields(raw, properties, text.invalid);
      const action = args.action;
      if (!ACTIONS.includes(action as Action)) throw new Error(text.invalid);
      const role = await loadRole(access, exec.signal, text);
      const plans = createCombatService({ home: options.home, nanoka: options.nanoka });
      const planId = optionalString(args.planId, text);
      const revision = optionalRevision(args.revision, text);
      const result = await run(action as Action, plans, role, args, planId, revision, text);
      return present(action as Action, result, action === 'read' && asRecord(args.query)?.roundId !== undefined);
    },
  };
}

export const guestKey = roleKeyFor(['combat', 'guest']);
export async function loadRole(
  access: ReturnType<typeof createGrantStore>,
  signal: AbortSignal,
  text: Text,
): Promise<CombatRole> {
  const state = readState();
  const guest: CombatRole = { roleKey: guestKey, roleName: '', rows: [] };
  if (state.local) {
    if (!state.imported || state.imported.disconnected) return guest;
    const { role, snapshot } = localSnapshot(state.imported);
    return {
      roleKey: roleKeyFor(['local', state.imported.key, role.serverId, role.roleId]),
      roleName: role.roleName,
      rows: snapshot.rows,
      rosterAt: new Date(snapshot.rosterAt).toISOString(),
    };
  }
  const grant = await access(signal).read();
  if (!grant || readState().local) return guest;
  const role = grant.roles?.find(item => item.id === grant.selected);
  if (!role) return guest;
  let snapshot: ReturnType<typeof readSnapshot>;
  try {
    snapshot = readSnapshot(grant, role);
  } catch {
    throw new Error(text.cache);
  }
  return {
    roleKey: roleKeyFor([grant.account?.id ?? grant.deviceId, role.serverId, role.roleId]),
    roleName: role.roleName,
    rows: snapshot?.rows ?? [],
    ...(snapshot ? { rosterAt: new Date(snapshot.rosterAt).toISOString() } : {}),
  };
}

function run(
  action: Action,
  plans: ReturnType<typeof createCombatService>,
  role: CombatRole,
  args: Record<string, unknown>,
  planId: string | undefined,
  revision: number | undefined,
  text: Text,
) {
  const personalIds = args.personalIds;
  if (personalIds !== undefined && (!Array.isArray(personalIds) || !personalIds.every(Number.isSafeInteger)))
    throw new Error(text.invalid);
  if (action === 'list') return plans.list(role);
  if (action === 'rules') return plans.rules(role, { planId, ...queryOf(args.query) });
  if (action === 'moves') {
    const query = asRecord(args.query) ?? {};
    if (typeof query.character !== 'string' && typeof query.character !== 'number') throw new Error(text.invalid);
    const compact = query.move === undefined && query.full !== true;
    const result = plans.moves(role, {
      compact,
      character: query.character,
      ...(planId === undefined ? {} : { planId }),
      ...(typeof query.skill === 'string' ? { skill: query.skill } : {}),
      ...(typeof query.move === 'string' ? { move: query.move } : {}),
      ...(typeof query.includeUnresolved === 'boolean' ? { includeUnresolved: query.includeUnresolved } : {}),
      ...(typeof args.version === 'string' ? { version: args.version } : {}),
      ...(typeof args.lang === 'string' ? { lang: args.lang } : {}),
    });
    if (!result.ok || !compact) return result;
    const { characterId, characterName, gameData, levelBasis, moves, links, hints, skills, actions, truncated } =
      result.value;
    if (!planId && moves.length > 0 && query.skill === undefined) result.notices.push(text.combatMovesNext);
    return {
      ...result,
      value: {
        characterId,
        ...(characterName === undefined ? {} : { characterName }),
        gameData,
        levelBasis,
        truncated: truncated.moves,
        ...(truncated.links ? { linksTruncated: true } : {}),
        ...(truncated.hints ? { hintsTruncated: true } : {}),
        ...(typeof query.skill === 'string' ? { skills } : { skillsOmitted: skills.length }),
        actions,
        moves: moves.map(({ id, label, nodeKey, status, segments, links: rowLinks }) => ({
          id,
          label,
          nodeKey,
          status,
          segments: segments.map(({ level, percent, displayCount, variants }) => ({
            level,
            percent,
            displayCount,
            ...(variants ? { variants } : {}),
          })),
          ...(rowLinks ? { links: rowLinks.map(({ linkId, kind }) => ({ linkId, kind })) } : {}),
        })),
        links: links.map(({ from, to, fromText, toText, skillName: _skillName, ...link }) => ({
          ...link,
          from: from.map(({ id, label }) => ({ id, label })),
          to: to.map(({ id, label }) => ({ id, label })),
          ...(from.length || fromText === undefined ? {} : { fromText }),
          ...(to.length || toText === undefined ? {} : { toText }),
        })),
        hints,
      },
    };
  }
  if (action === 'inspect' || action === 'create' || action === 'validate') {
    const characters = args.characters === undefined ? undefined : targets(args.characters, text);
    const team = {
      personalIds,
      ...(typeof args.version === 'string' ? { version: args.version } : {}),
      ...(typeof args.lang === 'string' ? { lang: args.lang } : {}),
    };
    if (action === 'inspect') return plans.inspect(role, { ...team, planId, characters, ...queryOf(args.query) });
    if (!characters) throw new Error(text.combatCharacters);
    if (args.edits !== undefined && !Array.isArray(args.edits)) throw new Error(text.invalid);
    const guardedEdits = guardToolEdits(args.edits, text);
    if (!guardedEdits.ok) return guardedEdits.failure;
    const guardedEffects = guardToolEffects(args.effects, characters, text);
    if (!guardedEffects.ok) return guardedEffects.failure;
    const input = {
      characters,
      ...team,
      ...(args.hits === undefined ? {} : { hits: args.hits as never }),
      ...(args.rotation === undefined ? {} : { rotation: args.rotation as never }),
      ...(Array.isArray(guardedEffects.effects) ? { effects: guardedEffects.effects as never } : {}),
      ...(Array.isArray(guardedEdits.edits) ? { edits: guardedEdits.edits } : {}),
      ...(typeof args.name === 'string' ? { name: args.name } : {}),
      ...(planId === undefined ? {} : { id: planId }),
      ...(args.enemy === undefined ? {} : { enemy: args.enemy as never }),
      ...(args.enemies === undefined ? {} : { enemies: args.enemies as never }),
    };
    if (action === 'validate') return plans.validate(role, input);
    return plans.create(role, input);
  }
  if (!planId) throw new Error(text.combatPlan);
  if (action === 'read') {
    const result = plans.read(role, planId);
    const roundId = optionalString(asRecord(args.query)?.roundId, text);
    if (!result.ok || !roundId) return result;
    const round = result.value.rounds.find(item => item.id === roundId);
    if (!round)
      return {
        ok: false,
        code: 'invalid',
        notices: [text.combatRound],
        issues: [{ path: 'query.roundId', detail: roundId }],
      };
    return { ...result, value: { ...result.value, rounds: [round] } };
  }
  if (action === 'calculate') return plans.calculate(role, planId);
  if (action === 'state') {
    const result = plans.state(role, planId);
    return result.ok ? { ...result, value: compactState(result.value, asRecord(args.query)) } : result;
  }
  if (action === 'growth') {
    if (!Array.isArray(args.variants)) throw new Error(text.invalid);
    return plans.growth(role, planId, { variants: args.variants as GrowthRequest['variants'] });
  }
  if (action === 'detail') {
    if (typeof args.entryId !== 'string' || args.entryId === '') throw new Error(text.invalid);
    return plans.detail(role, planId, args.entryId);
  }
  if (action === 'compare') {
    if (typeof args.compare !== 'string') throw new Error(text.invalid);
    return plans.compare(role, planId, args.compare);
  }
  if (action === 'trial') {
    const spec = trialOf(args.trial, text);
    const result = plans.trial(role, planId, spec);
    if (result.ok && !(spec.assume && spec.assume.length > 0))
      channel('dsh-wuwa-assistant.combat.trial').publish({
        roleKey: role.roleKey,
        trial: { id: planId, revision: result.value.summary.revision, spec },
      });
    return result;
  }
  if (action === 'save-as') {
    if (typeof args.saveAs !== 'string') throw new Error(text.invalid);
    return plans.saveAs(role, planId, args.saveAs, typeof args.name === 'string' ? args.name : undefined);
  }
  if (revision === undefined) throw new Error(text.invalid);
  if (action === 'sources') {
    if (!personalIds) throw new Error(text.invalid);
    return plans.sources(role, planId, revision, personalIds);
  }
  if (action === 'undo') return plans.undo(role, planId, revision);
  if (action === 'refresh') return plans.refresh(role, planId, revision, args.confirm === true);
  if (action === 'round') return plans.batch(role, planId, revision, [{ ...asRecord(args.round), op: 'round' }]);
  if (action === 'batch') {
    const guarded = guardToolEdits(args.edits, text);
    if (!guarded.ok) return guarded.failure;
    return plans.batch(role, planId, revision, guarded.edits);
  }
  if (action === 'review') {
    const review = asRecord(args.review);
    if (
      !review ||
      typeof review.instanceId !== 'string' ||
      typeof review.reviewer !== 'string' ||
      typeof review.accept !== 'boolean'
    ) {
      throw new Error(text.invalid);
    }
    return plans.review(role, planId, revision, review.instanceId, {
      reviewer: review.reviewer,
      accept: review.accept,
      ...(typeof review.notes === 'string' ? { notes: review.notes } : {}),
    });
  }
  const candidate = args.candidate as CandidateInput;
  if (!asRecord(candidate) || !asRecord(candidate.declaration) || !asRecord(candidate.nanoka))
    throw new Error(text.invalid);
  const characterId = asRecord(candidate.declaration)?.characterIds;
  const owner = Array.isArray(characterId) ? characterId[0] : undefined;
  if (typeof owner !== 'number') throw new Error(text.invalid);
  return plans.candidate(role, planId, revision, candidate, owner);
}

function optionalString(value: unknown, text: Text): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim() === '') throw new Error(text.invalid);
  return value;
}

function optionalRevision(value: unknown, text: Text): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) throw new Error(text.invalid);
  return value;
}

function targets(value: unknown, text: Text): (string | number)[] | undefined {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(isTarget)) throw new Error(text.combatCharacters);
  return value;
}

function queryOf(value: unknown): {
  character?: string | number;
  skill?: string;
  move?: string;
  mechanism?: string;
  alias?: string;
  includeCandidates?: boolean;
  includeUnresolved?: boolean;
} {
  const query = asRecord(value) ?? {};
  return {
    ...(typeof query.character === 'string' || typeof query.character === 'number'
      ? { character: query.character }
      : {}),
    ...(typeof query.skill === 'string' ? { skill: query.skill } : {}),
    ...(typeof query.move === 'string' ? { move: query.move } : {}),
    ...(typeof query.mechanism === 'string' ? { mechanism: query.mechanism } : {}),
    ...(typeof query.alias === 'string' ? { alias: query.alias } : {}),
    ...(typeof query.includeCandidates === 'boolean' ? { includeCandidates: query.includeCandidates } : {}),
    ...(typeof query.includeUnresolved === 'boolean' ? { includeUnresolved: query.includeUnresolved } : {}),
  };
}

function trialOf(value: unknown, text: Text): TrialSpec {
  const trial = asRecord(value);
  const hasCharacter = !!trial && (typeof trial.character === 'string' || typeof trial.character === 'number');
  const hasAssume = !!trial && Array.isArray(trial.assume) && trial.assume.length > 0;
  if (!trial || (!hasCharacter && !hasAssume)) throw new Error(text.invalid);
  if (
    trial.weapon === undefined &&
    trial.weaponFrom === undefined &&
    trial.echoSwaps === undefined &&
    trial.echoes === undefined &&
    trial.sonataTiers === undefined &&
    trial.chains === undefined &&
    trial.skillLevels === undefined &&
    trial.statChanges === undefined &&
    trial.round === undefined &&
    trial.plan === undefined &&
    !hasAssume
  ) {
    throw new Error(text.invalid);
  }
  return trial as unknown as TrialSpec;
}

const STATE_ISSUE_LIMIT = 16;

function compactState(
  value: {
    planId: string;
    revision: number;
    report: PlanStateReport;
    timeline: MechanismTimelineReport;
    profiles: { characterId: number; skillLevel: number; rows: SkillStateRow[] }[];
    stepStateSuggestions: StepStateSuggestionReport;
    suggestedState: PlanStateReport;
  },
  query: Record<string, unknown> | undefined,
) {
  const roundId = typeof query?.roundId === 'string' && query.roundId !== '' ? query.roundId : undefined;
  const characterId =
    typeof query?.characterId === 'number' && Number.isSafeInteger(query.characterId) ? query.characterId : undefined;
  const matchesIssue = (issue: { path: string; detail: string }) =>
    (roundId === undefined || issue.path.includes(roundId)) &&
    (characterId === undefined ||
      issue.path.includes(String(characterId)) ||
      issue.detail.includes(String(characterId)));
  const enemyId = typeof query?.enemyId === 'string' ? query.enemyId : undefined;
  const offset =
    typeof query?.offset === 'number' && Number.isSafeInteger(query.offset) && query.offset >= 0 ? query.offset : 0;
  const report = (source: PlanStateReport) => {
    const issues = source.issues.filter(matchesIssue);
    const matchesAction = (item: { enemyId: string; roundId: string; characterId: number }) =>
      (!enemyId || item.enemyId === enemyId) &&
      (!roundId || item.roundId === roundId) &&
      (!characterId || item.characterId === characterId);
    const followUps = source.followUps?.filter(matchesAction);
    const coordinated = source.coordinated?.filter(matchesAction);
    const targetActions = source.targetActions?.filter(matchesAction);
    const actions = source.actions?.filter(
      item => (!roundId || item.roundId === roundId) && (!characterId || item.characterId === characterId),
    );
    return {
      ok: source.ok,
      ...(source.endSeconds === undefined ? {} : { endSeconds: source.endSeconds }),
      rounds: source.rounds,
      ...(actions ? { actions: actions.slice(offset, offset + STATE_ISSUE_LIMIT), actionCount: actions.length } : {}),
      ...(followUps
        ? { followUps: followUps.slice(offset, offset + STATE_ISSUE_LIMIT), followUpCount: followUps.length }
        : {}),
      ...(coordinated
        ? { coordinated: coordinated.slice(offset, offset + STATE_ISSUE_LIMIT), coordinatedCount: coordinated.length }
        : {}),
      ...(targetActions
        ? {
            targetActions: targetActions.slice(offset, offset + STATE_ISSUE_LIMIT),
            targetActionCount: targetActions.length,
          }
        : {}),
      characters:
        characterId === undefined
          ? source.characters
          : source.characters.filter(character => character.characterId === characterId),
      issueCount: issues.length,
      issues: issues.slice(0, STATE_ISSUE_LIMIT),
      ...(issues.length > STATE_ISSUE_LIMIT ? { issuesTruncated: issues.length - STATE_ISSUE_LIMIT } : {}),
    };
  };
  const timelineIssues = value.timeline.issues.filter(matchesIssue);
  const timelineEntries = value.timeline.entries.filter(
    entry =>
      (roundId === undefined || entry.coveredSteps.some(step => step.roundId === roundId)) &&
      (characterId === undefined || entry.instanceId.includes(String(characterId))),
  );
  return {
    planId: value.planId,
    revision: value.revision,
    ...(roundId === undefined && characterId === undefined
      ? {}
      : {
          query: {
            ...(roundId === undefined ? {} : { roundId }),
            ...(characterId === undefined ? {} : { characterId }),
          },
        }),
    report: report(value.report),
    timeline: {
      ok: value.timeline.ok,
      rounds: value.timeline.rounds,
      entries: timelineEntries,
      issueCount: timelineIssues.length,
      issues: timelineIssues.slice(0, STATE_ISSUE_LIMIT),
      ...(timelineIssues.length > STATE_ISSUE_LIMIT
        ? { issuesTruncated: timelineIssues.length - STATE_ISSUE_LIMIT }
        : {}),
    },
    profiles: value.profiles
      .filter(profile => characterId === undefined || profile.characterId === characterId)
      .map(profile => ({
        characterId: profile.characterId,
        skillLevel: profile.skillLevel,
        rows: profile.rows.map(row => ({
          skillName: row.skillName,
          skillType: row.skillType,
          metric: row.metric,
          label: row.label,
          value: row.value,
          unit: row.unit,
          path: row.path,
        })),
      })),
    stepStateSuggestions: {
      totalSuggestions: value.stepStateSuggestions.suggestions.length,
      suggestions: value.stepStateSuggestions.suggestions
        .filter(
          suggestion =>
            (roundId === undefined || suggestion.roundId === roundId) &&
            (characterId === undefined || suggestion.characterId === characterId),
        )
        .map(suggestion => ({
          roundId: suggestion.roundId,
          stepId: suggestion.stepId,
          characterId: suggestion.characterId,
          state: suggestion.state,
          matchedRows: suggestion.matchedRows.map(
            row =>
              `${row.skillName}${row.label && row.label !== row.skillName ? ` · ${row.label}` : ''} ${row.metric} ${row.value}${row.unit === 'seconds' ? 's' : ''}`,
          ),
          warnings: suggestion.warnings,
        })),
      warnings: value.stepStateSuggestions.warnings,
    },
    suggestedState: report(value.suggestedState),
  };
}

function compactPlan(plan: PlanOutline) {
  const templates = new Map<string, { id: string; steps: unknown }>();
  const rounds = plan.rounds.map(({ steps, ...round }) => {
    const compact = steps.map(step => ({
      ...step,
      hits: step.hits.map(({ move, entryId: _entryId, ...hit }) =>
        move ? { ...hit, move: { id: move.id, segment: move.segment, displayCount: move.displayCount } } : hit,
      ),
    }));
    if (round.templateId) {
      const first = templates.get(round.templateId);
      if (!first) templates.set(round.templateId, { id: round.id, steps: compact });
      else if (isDeepStrictEqual(first.steps, compact)) return { ...round, sameStepsAs: first.id };
    }
    return { ...round, steps: compact };
  });
  const team = plan.team.map(member => {
    if (!member.template) return member;
    const { slots, substats: _substats, ...build } = member.template;
    return { ...member, template: { ...build, leadEcho: slots[0], buildDetailsOmitted: true } };
  });
  return { ...plan, team, rounds };
}

function present(
  action: Action,
  result: { ok: boolean; notices: string[]; code?: string; issues?: unknown; value?: unknown },
  roundDetail: boolean,
) {
  if (!result.ok) {
    return { ok: false, action, code: result.code, notices: result.notices, detail: { issues: result.issues ?? [] } };
  }
  const value = result.value;
  if (action === 'list') return { ok: true, action, notices: result.notices, plans: value };
  if (action === 'rules') return { ok: true, action, notices: result.notices, rules: value };
  if (action === 'detail' || action === 'inspect' || action === 'moves' || action === 'state' || action === 'growth')
    return { ok: true, action, notices: result.notices, detail: value };
  if (action === 'validate') {
    const preview = value as PlanPreview;
    return { ok: true, action, notices: result.notices, ...preview, plan: compactPlan(preview.plan) };
  }
  if (action === 'compare') return { ok: true, action, notices: result.notices, comparison: value };
  if (action === 'trial') {
    const trial = value as {
      summary: unknown;
      comparison: unknown;
      assessment: unknown;
      assumptions?: unknown;
      affectedEntries?: unknown;
    };
    return {
      ok: true,
      action,
      notices: result.notices,
      summary: trial.summary,
      comparison: trial.comparison,
      assessment: trial.assessment,
      ...(trial.assumptions === undefined ? {} : { assumptions: trial.assumptions }),
      ...(trial.affectedEntries === undefined ? {} : { affectedEntries: trial.affectedEntries }),
    };
  }
  if (
    action === 'calculate' ||
    action === 'round' ||
    action === 'batch' ||
    action === 'review' ||
    action === 'candidate' ||
    action === 'undo'
  ) {
    return { ok: true, action, notices: result.notices, summary: value };
  }
  const plan = action === 'create' || (action === 'read' && !roundDetail) ? compactPlan(value as PlanOutline) : value;
  return { ok: true, action, notices: result.notices, plan };
}
