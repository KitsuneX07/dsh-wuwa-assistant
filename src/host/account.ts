import { randomUUID } from 'node:crypto';
import { asRecord, MOBILE_NUMBER, PROOF_FIELDS, SMS_CODE } from '../shared/protocol.ts';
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
import { checkInView, runCheckIn } from './check-in.ts';
import { readDetails, readRoster } from './characters.ts';
import type { CharacterCollection } from './characters.ts';
import { saveSnapshot } from './snapshot.ts';
import { createGrantStore } from './grant.ts';
import type { Credentials, Grant, GrantAccess } from './grant.ts';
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

const CODE_WINDOW = 5 * 60_000;
const SMS_COOLDOWN = 60_000;
const DISCONNECTED = { connected: false } as const;

interface PendingLogin {
  phone: string;
  deviceId: string;
  ticket: string;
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

export function issue(error: unknown): Issue {
  if (!(error instanceof KuroError)) return { code: 'host-failure' };
  const { code, upstreamCode, upstreamPath } = error;
  return { code, upstreamCode, upstreamPath };
}

async function resolveRole(grant: Grant, signal: AbortSignal, choose?: string) {
  const roles = grant.roles?.length ? grant.roles : await listRoles(grant, signal);
  const selected = choose ?? grant.selected;
  const role = roles.find(item => item.id === selected) ?? (roles.length === 1 ? roles[0] : undefined);
  if (grant.roles === roles && grant.selected === role?.id) return { grant, roles, role };

  const next = { ...grant, roles };
  if (role) next.selected = role.id;
  else delete next.selected;
  if (grant.selected !== role?.id) {
    delete next.dataToken;
    delete next.checkIn;
  }
  return { grant: next, roles, role };
}

async function expireIfNeeded(access: GrantAccess, error: unknown): Promise<boolean> {
  access.assertCurrent();
  if (!(error instanceof KuroError) || error.code !== 'login-expired') return false;
  await access.expire();
  return true;
}

export function createAccount(credentials: Credentials) {
  const accessGrant = createGrantStore(credentials);
  let pending: PendingLogin | undefined;
  let expiryTimer: NodeJS.Timeout | undefined;
  let lastSmsAt = Number.NEGATIVE_INFINITY;

  function clearPending() {
    clearTimeout(expiryTimer);
    expiryTimer = undefined;
    pending = undefined;
  }

  async function refresh(
    access: GrantAccess,
    grant: Grant | undefined,
    signal: AbortSignal,
    choose?: string,
  ): Promise<ConnectionView> {
    if (!grant) return DISCONNECTED;
    try {
      if (choose !== undefined && !grant.roles?.some(role => role.id === choose)) throw new KuroError('unknown-role');
      const legacy = grant.account as (CommunityAccount & { displayName?: string }) | undefined;
      if (legacy?.displayName !== undefined) {
        const account = { ...legacy };
        delete account.displayName;
        grant = { ...grant, account };
        await access.save(grant);
      }
      if (!grant.accountComplete) {
        const account = await readAccount(grant, signal, grant.account?.id).catch(error => {
          signal.throwIfAborted();
          if (error instanceof KuroError && error.code === 'login-expired') throw error;
        });
        if (account) {
          // Keep what sign-in provided when the profile omits it.
          grant = { ...grant, account: { ...grant.account, ...account }, accountComplete: true };
          await access.save(grant);
        }
      }
      const binding = await resolveRole(grant, signal, choose);
      const { role, roles } = binding;
      if (binding.grant !== grant) {
        grant = binding.grant;
        await access.save(grant);
      }
      if (!role) {
        access.assertCurrent();
        return { connected: true, roles, account: grant.account };
      }
      if (!grant.dataToken) {
        grant = { ...grant, dataToken: await requestDataToken(grant, role, signal) };
        await access.save(grant);
      }
      let daily: DailyNote;
      try {
        daily = await readDaily(grant, role, signal);
      } catch (error) {
        if (!(error instanceof KuroError) || error.code !== 'data-expired') throw error;
        grant = { ...grant, dataToken: await requestDataToken(grant, role, signal) };
        await access.save(grant);
        daily = await readDaily(grant, role, signal);
      }
      access.assertCurrent();
      return {
        connected: true,
        roles,
        selected: role.id,
        daily,
        account: grant.account,
        checkIn: checkInView(grant, daily.hasSignIn),
      };
    } catch (error) {
      if (await expireIfNeeded(access, error)) return { ...DISCONNECTED, error: issue(error) };
      return {
        connected: true,
        roles: grant.roles ?? [],
        selected: grant.selected,
        account: grant.account,
        checkIn: checkInView(grant),
        error: issue(error),
      };
    }
  }

  async function characters(
    action: 'list' | 'update',
    ids: number[] | undefined,
    signal: AbortSignal,
  ): Promise<CharactersResponse> {
    const access = accessGrant(signal);
    let grant = await access.read();
    if (!grant) return DISCONNECTED;
    try {
      const binding = await resolveRole(grant, signal);
      const { role, roles } = binding;
      if (binding.grant !== grant) {
        grant = binding.grant;
        await access.save(grant);
      }
      if (!role) {
        access.assertCurrent();
        return { connected: true, roles, order: [], characters: [], failures: [] };
      }
      if (!grant.dataToken) {
        grant = { ...grant, dataToken: await requestDataToken(grant, role, signal) };
        await access.save(grant);
      }
      // Opening the list reads the roster alone.
      const collect = (session: Grant) =>
        action === 'list' ? readRoster(session, role, signal) : readDetails(session, role, ids, signal);
      let result: CharacterCollection;
      try {
        result = await collect(grant);
      } catch (error) {
        if (!(error instanceof KuroError) || error.code !== 'data-expired') throw error;
        access.assertCurrent();
        grant = { ...grant, dataToken: await requestDataToken(grant, role, signal) };
        await access.save(grant);
        result = await collect(grant);
      }
      access.assertCurrent();
      const fetchedAt = Date.now();
      saveSnapshot(grant, role, result, fetchedAt);
      return {
        connected: true,
        roles,
        selected: role.id,
        order: result.order,
        characters: result.characters,
        failures: result.failures,
        fetchedAt,
      };
    } catch (error) {
      if (await expireIfNeeded(access, error)) return { ...DISCONNECTED, error: issue(error) };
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

  async function checkIn(signal: AbortSignal, input?: Record<string, unknown>): Promise<ConnectionView> {
    const access = accessGrant(signal);
    const grant = await access.read();
    if (!grant) return DISCONNECTED;
    const roles = grant.roles ?? [];
    const role = roles.find(item => item.id === grant.selected);
    if (input && (!role || input.role !== role.id)) throw new KuroError('unknown-role');
    if (input?.action === 'schedule-check-in') {
      const time = input.time;
      const state = { ...grant.checkIn };
      if (time === null) delete state.time;
      else if (typeof time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) state.time = time;
      else throw new KuroError('invalid-input');
      grant.checkIn = state;
      await access.save(grant);
    }
    if (role && input?.action !== 'check-in-status') {
      try {
        await runCheckIn(access, grant, role, signal, input?.action === 'check-in');
      } catch (error) {
        if (await expireIfNeeded(access, error)) return { ...DISCONNECTED, error: issue(error) };
        throw error;
      }
    }
    return { connected: true, roles, selected: role?.id, account: grant.account, checkIn: checkInView(grant) };
  }

  async function operate(input: Record<string, unknown>, signal: AbortSignal): Promise<ConnectionResponse> {
    const access = accessGrant(signal);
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
        const grant: Grant = { ...session, deviceId, accountComplete: Boolean(session.account?.avatarUrl) };
        await access.replace(grant);
        return refresh(access, grant, signal);
      }
      case 'token-login': {
        if (typeof input.token !== 'string') throw new KuroError('invalid-input');
        const token = normalizeToken(input.token);
        if (!token) throw new KuroError('invalid-input');
        const grant: Grant = { token, deviceId: randomUUID().toUpperCase() };
        // Probe before storing, so a dead token cannot replace a working session.
        let roles: Role[];
        try {
          roles = await listRoles(grant, signal);
        } catch (error) {
          if (error instanceof KuroError && error.code === 'login-expired') {
            throw new KuroError('invalid-token', error.upstreamCode, error.upstreamPath);
          }
          throw error;
        }
        const session = { ...grant, roles };
        await access.replace(session);
        clearPending();
        return refresh(access, session, signal);
      }
      case 'check-in':
      case 'schedule-check-in':
      case 'check-in-status':
        return checkIn(signal, input);
      case 'refresh':
        return refresh(access, await access.read(), signal);
      case 'select-role':
        if (typeof input.role !== 'string' || !input.role) throw new KuroError('invalid-input');
        return refresh(access, await access.read(), signal, input.role);
      case 'disconnect':
        await access.replace();
        clearPending();
        return DISCONNECTED;
      default:
        throw new KuroError('invalid-input');
    }
  }

  return { operate, characters, checkIn, dispose: clearPending };
}
