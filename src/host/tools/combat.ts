import { channel } from 'node:diagnostics_channel';
import type { Credentials } from '../grant.ts';
import { createGrantStore } from '../grant.ts';
import { localSnapshot, readState } from '../development/store.ts';
import { readSnapshot } from '../snapshot.ts';
import { asRecord } from '../../shared/protocol.ts';
import { SUPPORTED_EFFECT_KINDS } from '../../shared/combat/contracts.ts';
import type { CombatRole } from '../combat/service.ts';
import { createCombatService, roleKeyFor } from '../combat/service.ts';
import type { NanokaLookup } from '../combat/nanoka-read.ts';
import type { RoundPatch, TrialSpec } from '../../shared/combat/service.ts';
import type { CandidateInput } from '../combat/mechanisms.ts';
import { fields, isTarget, output } from './common.ts';
import type { Text } from './common.ts';

const ACTIONS = [
  'list',
  'sources',
  'read',
  'create',
  'save-as',
  'calculate',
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

export interface CombatToolOptions {
  home?: string;
  nanoka?: NanokaLookup;
}

export function combatTool(credentials: Credentials, text: Text, options: CombatToolOptions = {}) {
  const access = createGrantStore(credentials);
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
    hits: { type: 'array', items: { type: 'object' }, maxItems: 12, description: text.combatHits },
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
    compare: { type: 'string', description: text.combatCompare },
    confirm: { type: 'boolean', description: text.combatConfirm },
    candidate: { type: 'object', description: text.combatCandidate },
    review: { type: 'object', description: text.combatReview },
    name: { type: 'string', description: text.combatName },
    saveAs: { type: 'string', description: text.combatSaveAs },
    enemy: { type: 'object', description: text.combatEnemy },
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
        trial: { type: 'object' },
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
      return present(action as Action, result);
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
  if (action === 'create') {
    const characters = targets(args.characters, text);
    if (!characters) throw new Error(text.invalid);
    return plans.create(role, {
      characters,
      personalIds,
      ...(Array.isArray(args.hits) ? { hits: args.hits as never } : {}),
      ...(Array.isArray(args.effects) ? { effects: args.effects as never } : {}),
      ...(typeof args.name === 'string' ? { name: args.name } : {}),
      ...(planId === undefined ? {} : { id: planId }),
      ...(typeof args.version === 'string' ? { version: args.version } : {}),
      ...(typeof args.lang === 'string' ? { lang: args.lang } : {}),
      ...(args.enemy === undefined ? {} : { enemy: args.enemy as never }),
    });
  }
  if (!planId) throw new Error(text.invalid);
  if (action === 'read') return plans.read(role, planId);
  if (action === 'calculate') return plans.calculate(role, planId);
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
    if (result.ok)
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
  if (action === 'round') return plans.round(role, planId, revision, roundIdOf(args.round, text), patchOf(args.round));
  if (action === 'batch') return plans.batch(role, planId, revision, args.edits);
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
  if (!Array.isArray(value) || value.length !== 3 || !value.every(isTarget)) throw new Error(text.invalid);
  return value;
}

function queryOf(value: unknown): {
  character?: string | number;
  skill?: string;
  mechanism?: string;
  alias?: string;
  includeCandidates?: boolean;
} {
  const query = asRecord(value) ?? {};
  return {
    ...(typeof query.character === 'string' || typeof query.character === 'number'
      ? { character: query.character }
      : {}),
    ...(typeof query.skill === 'string' ? { skill: query.skill } : {}),
    ...(typeof query.mechanism === 'string' ? { mechanism: query.mechanism } : {}),
    ...(typeof query.alias === 'string' ? { alias: query.alias } : {}),
    ...(typeof query.includeCandidates === 'boolean' ? { includeCandidates: query.includeCandidates } : {}),
  };
}

function roundIdOf(value: unknown, text: Text): string {
  const round = asRecord(value);
  if (!round || typeof round.roundId !== 'string') throw new Error(text.invalid);
  return round.roundId;
}

function patchOf(value: unknown): RoundPatch {
  const round = asRecord(value) ?? {};
  return {
    ...(typeof round.label === 'string' ? { label: round.label } : {}),
    ...(Array.isArray(round.steps) ? { steps: round.steps as RoundPatch['steps'] } : {}),
    ...(typeof round.durationSeconds === 'number' ? { durationSeconds: round.durationSeconds } : {}),
    ...(round.durationSource === 'stated' || round.durationSource === 'measured'
      ? { durationSource: round.durationSource }
      : {}),
    ...(Array.isArray(round.mechanismOverrides)
      ? { mechanismOverrides: round.mechanismOverrides as RoundPatch['mechanismOverrides'] }
      : {}),
  };
}

function trialOf(value: unknown, text: Text): TrialSpec {
  const trial = asRecord(value);
  if (!trial || (typeof trial.character !== 'string' && typeof trial.character !== 'number'))
    throw new Error(text.invalid);
  if (
    trial.weapon === undefined &&
    trial.echoes === undefined &&
    trial.chains === undefined &&
    trial.round === undefined &&
    trial.plan === undefined
  ) {
    throw new Error(text.invalid);
  }
  return trial as unknown as TrialSpec;
}

function present(
  action: Action,
  result: { ok: boolean; notices: string[]; code?: string; issues?: unknown; value?: unknown },
) {
  if (!result.ok) {
    return { ok: false, action, code: result.code, notices: result.notices, detail: { issues: result.issues ?? [] } };
  }
  const value = result.value;
  if (action === 'list') return { ok: true, action, notices: result.notices, plans: value };
  if (action === 'rules') return { ok: true, action, notices: result.notices, rules: value };
  if (action === 'detail') return { ok: true, action, notices: result.notices, detail: value };
  if (action === 'compare') return { ok: true, action, notices: result.notices, comparison: value };
  if (action === 'trial') {
    const trial = value as { summary: unknown; comparison: unknown };
    return { ok: true, action, notices: result.notices, summary: trial.summary, comparison: trial.comparison };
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
  return { ok: true, action, notices: result.notices, plan: value };
}
