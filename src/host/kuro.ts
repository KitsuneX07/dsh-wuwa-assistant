import { asRecord, SMS_CAPTCHA_ID } from '../shared/protocol.ts';
import type { CaptchaProof, CommunityAccount, DailyNote, IssueCode, Progress, Role } from '../shared/protocol.ts';

const ORIGIN = 'https://api.kurobbs.com';
const GAME_ID = '3';

export interface KuroSession {
  token: string;
  deviceId: string;
  dataToken?: string;
}

export class KuroError extends Error {
  readonly code: IssueCode;
  readonly upstreamCode?: number;

  constructor(code: IssueCode, upstreamCode?: number) {
    super(code);
    this.code = code;
    this.upstreamCode = upstreamCode;
  }
}

async function post(
  path: string,
  fields: Record<string, string>,
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<unknown> {
  try {
    const response = await fetch(new URL(path, ORIGIN), {
      method: 'POST',
      headers,
      body: new URLSearchParams(fields),
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
    });
    if (response.status === 429) throw new KuroError('rate-limit');
    if (!response.ok && ![400, 401, 403].includes(response.status)) throw new KuroError('upstream');
    const envelope = asRecord(await response.json().catch(() => null));
    if (!envelope) throw new KuroError('upstream');
    const { code, msg, success } = envelope;
    let { data } = envelope;
    if (typeof data === 'string') {
      try {
        data = JSON.parse(data);
      } catch {
        /* Keep the provider's scalar data. */
      }
    }
    const upstreamCode =
      typeof code === 'number' ? code : typeof code === 'string' && /^\d+$/.test(code) ? Number(code) : undefined;
    if (
      upstreamCode === 220 ||
      (typeof msg === 'string' && ['重新登录', '登录已过期', '登录已过期，请重新登录'].includes(msg))
    ) {
      throw new KuroError('login-expired', upstreamCode);
    }
    if (upstreamCode === 10903 || msg === '数据令牌已失效') throw new KuroError('data-expired', upstreamCode);
    if (upstreamCode === 130 || upstreamCode === 132) throw new KuroError('invalid-code', upstreamCode);
    if (upstreamCode === 270 || asRecord(data)?.geeTest === true)
      throw new KuroError('upstream-verification', upstreamCode);
    if (typeof msg === 'string' && msg.includes('操作频繁')) throw new KuroError('rate-limit', upstreamCode);
    if (!response.ok || success === false || (success !== true && upstreamCode !== 0 && upstreamCode !== 200)) {
      throw new KuroError('upstream', upstreamCode);
    }
    return data;
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof KuroError) throw error;
    throw new KuroError('network');
  }
}

function appHeaders(deviceId: string) {
  return {
    source: 'ios',
    devCode: deviceId,
    version: '3.7.0',
    'User-Agent':
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) KuroGameBox/3.7.0',
  };
}

export async function sendSms(
  phone: string,
  proof: CaptchaProof,
  deviceId: string,
  signal: AbortSignal,
): Promise<void> {
  const geeTestData = JSON.stringify({ ...proof, captcha_id: SMS_CAPTCHA_ID });
  await post('/user/getSmsCodeForH5', { mobile: phone, geeTestData }, { source: 'h5', devCode: deviceId }, signal);
}

function communityId(value: unknown): string | undefined {
  if (typeof value === 'string' && /^\d+$/.test(value)) return value;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return String(value);
}

function communityAccount(data: Record<string, unknown> | undefined): CommunityAccount | undefined {
  const id = communityId(data?.userId);
  if (!id) return;
  const account: CommunityAccount = { id };
  const url = typeof data?.headUrl === 'string' ? URL.parse(data.headUrl) : null;
  if (url?.protocol === 'https:' && url.hostname.endsWith('.kurobbs.com') && !url.username && !url.password) {
    account.avatarUrl = url.href;
  }
  return account;
}

export async function signIn(
  phone: string,
  code: string,
  deviceId: string,
  signal: AbortSignal,
): Promise<{ token: string; account?: CommunityAccount }> {
  const data = asRecord(
    await post('/user/sdkLogin', { mobile: phone, code, devCode: deviceId }, appHeaders(deviceId), signal),
  );
  const token = data?.token;
  if (typeof token !== 'string' || !token) throw new KuroError('bad-data');
  const account = communityAccount(data);
  return account ? { token, account } : { token };
}

function tokenAccountId(token: string): string | undefined {
  const payload = token.split('.')[1];
  if (!payload) return;
  try {
    // Older grants only stored the token. Use its account ID to look up the authenticated profile.
    return communityId(asRecord(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')))?.userId);
  } catch {
    return;
  }
}

export async function readAccount(
  { token, deviceId }: KuroSession,
  signal: AbortSignal,
  knownId?: string,
): Promise<CommunityAccount | undefined> {
  const id = communityId(knownId) ?? tokenAccountId(token);
  if (!id) return;
  const data = asRecord(await post('/user/mineV2', { otherUserId: id }, { ...appHeaders(deviceId), token }, signal));
  const account = communityAccount(asRecord(data?.mine));
  if (account?.id === id) return account;
}

export async function listRoles({ token, deviceId }: KuroSession, signal: AbortSignal): Promise<Role[]> {
  const data = await post('/gamer/role/list', { gameId: GAME_ID }, { ...appHeaders(deviceId), token }, signal);
  if (!Array.isArray(data)) throw new KuroError('bad-data');
  const roles = new Map<string, Role>();
  for (const value of data) {
    const role = asRecord(value);
    if (!role || String(role.gameId) !== GAME_ID) continue;
    const { serverId, roleId, roleName } = role;
    if (
      typeof serverId !== 'string' ||
      !serverId ||
      typeof roleId !== 'string' ||
      !roleId ||
      typeof roleName !== 'string'
    ) {
      throw new KuroError('bad-data');
    }
    const id = `${serverId}/${roleId}`;
    roles.set(id, { id, serverId, roleId, roleName });
  }
  return [...roles.values()];
}

export async function requestDataToken(
  { token, deviceId }: KuroSession,
  { roleId, serverId }: Role,
  signal: AbortSignal,
): Promise<string> {
  const data = await post(
    '/aki/roleBox/requestToken',
    { roleId, serverId },
    {
      ...appHeaders(deviceId),
      token,
      did: deviceId,
    },
    signal,
  );
  const accessToken = asRecord(data)?.accessToken;
  if (typeof accessToken !== 'string' || !accessToken) throw new KuroError('bad-data');
  return accessToken;
}

function progress(value: unknown): Progress {
  const { cur, total } = asRecord(value) ?? {};
  if (
    typeof cur !== 'number' ||
    typeof total !== 'number' ||
    !Number.isFinite(cur) ||
    !Number.isFinite(total) ||
    cur < 0 ||
    total < 0
  ) {
    throw new KuroError('bad-data');
  }
  return { current: cur, total };
}

export async function readDaily(
  { token, deviceId, dataToken }: KuroSession,
  { roleId, serverId }: Role,
  signal: AbortSignal,
): Promise<DailyNote> {
  const data = asRecord(
    await post(
      '/gamer/widget/game3/refresh',
      {
        type: '1',
        sizeType: '2',
        gameId: GAME_ID,
        serverId,
        roleId,
      },
      { ...appHeaders(deviceId), token, did: deviceId, 'b-at': dataToken ?? '' },
      signal,
    ),
  );
  if (data?.roleId != null && String(data.roleId) !== roleId) throw new KuroError('bad-data');
  if (data?.serverId != null && data.serverId !== serverId) throw new KuroError('bad-data');
  return {
    energy: progress(data?.energyData),
    liveness: progress(data?.livenessData),
  };
}
