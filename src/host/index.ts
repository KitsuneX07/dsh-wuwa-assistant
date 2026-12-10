import { randomUUID } from 'node:crypto';
import { API_PATH, asRecord, CHARACTERS_PATH, MOBILE_NUMBER, PROOF_FIELDS, SMS_CODE } from '../shared/protocol.ts';
import type {
  CaptchaProof,
  CharactersResponse,
  CommunityAccount,
  ConnectionResponse,
  ConnectionView,
  DailyNote,
  Issue,
  Role,
} from '../shared/protocol.ts';
import { readDetails, readRoster } from './characters.ts';
import type { CharacterCollection } from './characters.ts';
import {
  KuroError,
  listRoles,
  normalizeToken,
  readAccount,
  readDaily,
  requestDataToken,
  sendSms,
  signIn,
} from './kuro.ts';
import type { KuroSession } from './kuro.ts';

export const inject = ['connection', 'credentials'];
const RECORD = 'ww-plugin/kuro-cn';
const CODE_WINDOW = 5 * 60_000;
const SMS_COOLDOWN = 60_000;
const DISCONNECTED = { connected: false } as const;

interface Grant extends KuroSession {
  account?: CommunityAccount;
  // Set once the account profile was fetched, or arrived complete from sign-in.
  accountComplete?: boolean;
  roles?: Role[];
  selected?: string;
}

interface PendingLogin {
  phone: string;
  deviceId: string;
  ticket: string;
}

type Disposer = () => void | Promise<void>;
type GrantRecord = { kind: 'grant'; payload: Grant };
type CredentialRecord = { kind: 'grant'; payload?: Grant } | { kind: 'api-key' };

export interface ConnectionRoute {
  path: string;
  methods: readonly ['POST'];
  requestBody: 'streaming';
  fetch(request: Request): Promise<Response>;
}

export interface HostContext {
  effect(setup: () => Disposer): void;
  connection: { fetch: { register(route: ConnectionRoute): Disposer } };
  credentials: {
    readRecord(key: string): Promise<CredentialRecord | undefined>;
    modifyRecord(key: string, edit: () => GrantRecord): Promise<unknown>;
    deleteRecord(key: string): Promise<unknown>;
  };
}

function json(value: ConnectionResponse | CharactersResponse, status = 200): Response {
  return Response.json(value, { status, headers: { 'cache-control': 'no-store' } });
}

async function readInput(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get('content-type')?.split(';', 1)[0] !== 'application/json' || !request.body) {
    throw new KuroError('invalid-input');
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 8192) {
        // The carrier drains the rest once the handler returns.
        void reader.cancel().catch(() => {});
        throw new KuroError('invalid-input');
      }
      text += decoder.decode(value, { stream: true });
    }
    const input = asRecord(JSON.parse(text + decoder.decode()));
    if (input) return input;
  } catch {
    request.signal.throwIfAborted();
  } finally {
    reader.releaseLock();
  }
  throw new KuroError('invalid-input');
}

function captchaProof(input: unknown): CaptchaProof {
  const proof = asRecord(input);
  if (!proof) throw new KuroError('invalid-input');
  const fields = PROOF_FIELDS.map(field => {
    const value = proof[field];
    if (typeof value !== 'string' || !value || value.length > 2048) throw new KuroError('invalid-input');
    return [field, value] as const;
  });
  return Object.fromEntries(fields) as CaptchaProof;
}

function issue(error: unknown): Issue {
  if (!(error instanceof KuroError)) return { code: 'host-failure' };
  const { code, upstreamCode, upstreamPath } = error;
  return { code, upstreamCode, upstreamPath };
}

export function apply(ctx: HostContext): void {
  const lifecycle = new AbortController();
  let pending: PendingLogin | undefined;
  let expiryTimer: NodeJS.Timeout | undefined;
  let lastSmsAt = Number.NEGATIVE_INFINITY;
  let busy = false;
  let charactersBusy = false;

  function clearPending() {
    clearTimeout(expiryTimer);
    expiryTimer = undefined;
    pending = undefined;
  }

  async function store(grant: Grant, signal: AbortSignal): Promise<void> {
    await ctx.credentials.modifyRecord(RECORD, () => {
      signal.throwIfAborted();
      return { kind: 'grant', payload: grant };
    });
  }

  async function currentGrant(): Promise<Grant | undefined> {
    const record = await ctx.credentials.readRecord(RECORD);
    return record?.kind === 'grant' ? record.payload : undefined;
  }

  async function refresh(grant: Grant | undefined, signal: AbortSignal, choose?: string): Promise<ConnectionView> {
    if (!grant) return DISCONNECTED;
    try {
      if (choose !== undefined && !grant.roles?.some(role => role.id === choose)) throw new KuroError('unknown-role');
      const legacy = grant.account as (CommunityAccount & { displayName?: string }) | undefined;
      if (legacy?.displayName !== undefined) {
        // Earlier builds stored a display name the account API does not provide reliably.
        const account = { ...legacy };
        delete account.displayName;
        grant = { ...grant, account };
        await store(grant, signal);
      }
      if (!grant.accountComplete) {
        const account = await readAccount(grant, signal, grant.account?.id).catch(error => {
          signal.throwIfAborted();
          if (error instanceof KuroError && error.code === 'login-expired') throw error;
          return undefined;
        });
        if (account) {
          // Keep what the sign-in response already provided when the profile omits it.
          grant = { ...grant, account: { ...grant.account, ...account }, accountComplete: true };
          await store(grant, signal);
        }
      }
      const roles = grant.roles?.length ? grant.roles : await listRoles(grant, signal);
      const selected = choose ?? grant.selected;
      const role = roles.find(item => item.id === selected) ?? (roles.length === 1 ? roles[0] : undefined);
      if (grant.selected !== role?.id) {
        // A data token belongs to one role; drop the old one without storing an undefined field.
        const next: Grant = { ...grant, roles };
        if (role) next.selected = role.id;
        else delete next.selected;
        delete next.dataToken;
        grant = next;
        await store(grant, signal);
      } else if (grant.roles !== roles) {
        grant = { ...grant, roles };
        await store(grant, signal);
      }
      if (!role) return { connected: true, roles, account: grant.account };
      if (!grant.dataToken) {
        grant = { ...grant, dataToken: await requestDataToken(grant, role, signal) };
        await store(grant, signal);
      }
      let daily: DailyNote;
      try {
        daily = await readDaily(grant, role, signal);
      } catch (error) {
        if (!(error instanceof KuroError) || error.code !== 'data-expired') throw error;
        grant = { ...grant, dataToken: await requestDataToken(grant, role, signal) };
        await store(grant, signal);
        daily = await readDaily(grant, role, signal);
      }
      return { connected: true, roles, selected: role.id, daily, account: grant.account };
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof KuroError && error.code === 'login-expired') {
        await ctx.credentials.deleteRecord(RECORD);
        return { ...DISCONNECTED, error: issue(error) };
      }
      return {
        connected: true,
        roles: grant.roles ?? [],
        selected: grant.selected,
        account: grant.account,
        error: issue(error),
      };
    }
  }

  async function charactersView(
    action: 'list' | 'update',
    ids: number[] | undefined,
    signal: AbortSignal,
  ): Promise<CharactersResponse> {
    let grant = await currentGrant();
    if (!grant) return DISCONNECTED;
    try {
      const roles = grant.roles?.length ? grant.roles : await listRoles(grant, signal);
      const previousSelected = grant.selected;
      const role = roles.find(item => item.id === previousSelected) ?? (roles.length === 1 ? roles[0] : undefined);
      if (grant.roles !== roles || grant.selected !== role?.id) {
        const next: Grant = { ...grant, roles };
        if (role) next.selected = role.id;
        else delete next.selected;
        if (next.selected !== previousSelected) delete next.dataToken;
        grant = next;
        await store(grant, signal);
      }
      if (!role) return { connected: true, roles, order: [], characters: [], failures: [] };
      if (!grant.dataToken) {
        grant = { ...grant, dataToken: await requestDataToken(grant, role, signal) };
        await store(grant, signal);
      }
      // A detail run only starts when the user asks for it; opening the list reads the roster alone.
      const collect = (session: Grant) =>
        action === 'list' ? readRoster(session, role, signal) : readDetails(session, role, ids, signal);
      let session: Grant = grant;
      let result: CharacterCollection;
      try {
        result = await collect(session);
      } catch (error) {
        if (!(error instanceof KuroError) || error.code !== 'data-expired') throw error;
        session = { ...session, dataToken: await requestDataToken(session, role, signal) };
        await store(session, signal);
        grant = session;
        result = await collect(session);
      }
      return {
        connected: true,
        roles,
        selected: role.id,
        order: result.order,
        characters: result.characters,
        failures: result.failures,
        fetchedAt: Date.now(),
      };
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof KuroError && error.code === 'login-expired') {
        await ctx.credentials.deleteRecord(RECORD);
        return { ...DISCONNECTED, error: issue(error) };
      }
      return {
        connected: true,
        roles: grant.roles ?? [],
        selected: grant.selected,
        order: [],
        characters: [],
        failures: [],
        error: issue(error),
      };
    }
  }

  async function operate(input: Record<string, unknown>, signal: AbortSignal): Promise<ConnectionResponse> {
    switch (input.action) {
      case 'send-code': {
        if (typeof input.phone !== 'string' || !MOBILE_NUMBER.test(input.phone)) throw new KuroError('invalid-input');
        if (Date.now() - lastSmsAt < SMS_COOLDOWN) throw new KuroError('rate-limit');
        const proof = captchaProof(input.proof);
        const deviceId = pending?.phone === input.phone ? pending.deviceId : randomUUID().toUpperCase();
        await sendSms(input.phone, proof, deviceId, signal);
        clearPending();
        lastSmsAt = Date.now();
        const ticket = randomUUID();
        pending = { phone: input.phone, deviceId, ticket };
        expiryTimer = setTimeout(clearPending, CODE_WINDOW).unref();
        return { ticket, resendIn: SMS_COOLDOWN };
      }
      case 'sign-in': {
        if (typeof input.code !== 'string' || !SMS_CODE.test(input.code)) throw new KuroError('invalid-input');
        if (!pending || input.ticket !== pending.ticket) throw new KuroError('sms-expired');
        const { phone, deviceId } = pending;
        const session = await signIn(phone, input.code, deviceId, signal);
        clearPending();
        const grant: Grant = {
          ...session,
          deviceId,
          accountComplete: Boolean(session.account?.avatarUrl),
        };
        await store(grant, signal);
        return refresh(grant, signal);
      }
      case 'token-login': {
        if (typeof input.token !== 'string') throw new KuroError('invalid-input');
        const token = normalizeToken(input.token);
        if (!token) throw new KuroError('invalid-input');
        const grant: Grant = { token, deviceId: randomUUID().toUpperCase() };
        // Probe before storing, so a dead token never replaces a working session.
        let roles: Role[];
        try {
          roles = await listRoles(grant, signal);
        } catch (error) {
          if (error instanceof KuroError && error.code === 'login-expired') {
            throw new KuroError('invalid-token', error.upstreamCode, error.upstreamPath);
          }
          throw error;
        }
        const session: Grant = { ...grant, roles };
        await store(session, signal);
        clearPending();
        return refresh(session, signal);
      }
      case 'refresh':
        return refresh(await currentGrant(), signal);
      case 'select-role':
        if (typeof input.role !== 'string' || !input.role) throw new KuroError('invalid-input');
        return refresh(await currentGrant(), signal, input.role);
      case 'disconnect':
        await ctx.credentials.deleteRecord(RECORD);
        clearPending();
        return DISCONNECTED;
      default:
        throw new KuroError('invalid-input');
    }
  }

  ctx.effect(() =>
    ctx.connection.fetch.register({
      path: API_PATH,
      methods: ['POST'],
      requestBody: 'streaming',
      async fetch(request) {
        const signal = AbortSignal.any([request.signal, lifecycle.signal]);
        try {
          const input = await readInput(request);
          signal.throwIfAborted();
          if (busy) throw new KuroError('busy');
          busy = true;
          try {
            return json(await operate(input, signal));
          } finally {
            busy = false;
          }
        } catch (error) {
          if (signal.aborted) return json({ error: { code: 'cancelled' } }, 408);
          const failure = issue(error);
          return json({ error: failure }, failure.code === 'busy' ? 409 : 400);
        }
      },
    }),
  );
  ctx.effect(() =>
    ctx.connection.fetch.register({
      path: CHARACTERS_PATH,
      methods: ['POST'],
      requestBody: 'streaming',
      async fetch(request) {
        const signal = AbortSignal.any([request.signal, lifecycle.signal]);
        try {
          const input = await readInput(request);
          signal.throwIfAborted();
          const action = input.action;
          if (action !== 'list' && action !== 'update') throw new KuroError('invalid-input');
          let ids: number[] | undefined;
          if (action === 'update' && input.ids !== undefined) {
            if (!Array.isArray(input.ids) || input.ids.some(id => typeof id !== 'number' || !Number.isInteger(id))) {
              throw new KuroError('invalid-input');
            }
            ids = input.ids as number[];
          }
          if (charactersBusy) throw new KuroError('busy');
          charactersBusy = true;
          try {
            return json(await charactersView(action, ids, signal));
          } finally {
            charactersBusy = false;
          }
        } catch (error) {
          if (signal.aborted) return json({ error: { code: 'cancelled' } }, 408);
          const failure = issue(error);
          return json({ error: failure }, failure.code === 'busy' ? 409 : 400);
        }
      },
    }),
  );
  ctx.effect(() => () => {
    lifecycle.abort();
    clearPending();
  });
}
