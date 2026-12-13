import { randomUUID } from 'node:crypto';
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
  readonly upstreamPath?: string;

  constructor(code: IssueCode, upstreamCode?: number, upstreamPath?: string) {
    super(code);
    this.code = code;
    this.upstreamCode = upstreamCode;
    this.upstreamPath = upstreamPath;
  }
}

async function send(
  url: URL,
  body: URLSearchParams | undefined,
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<unknown> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body,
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
      throw new KuroError('login-expired', upstreamCode, url.pathname);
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

function post(
  path: string,
  fields: Record<string, string>,
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<unknown> {
  return send(new URL(path, ORIGIN), new URLSearchParams(fields), headers, signal);
}

/** Role-box routes read their arguments from the query string, not a form body. */
function postQuery(
  path: string,
  fields: Record<string, string>,
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<unknown> {
  const url = new URL(path, ORIGIN);
  for (const [key, value] of Object.entries(fields)) url.searchParams.set(key, value);
  return send(url, undefined, headers, signal);
}

export function httpsUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const url = URL.parse(value);
  if (
    url?.protocol === 'https:' &&
    !url.username &&
    !url.password &&
    (url.hostname === 'kurobbs.com' || url.hostname.endsWith('.kurobbs.com'))
  ) {
    return url.href;
  }
}

const GAME_BOX_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)  KuroGameBox/3.0.3';

function appHeaders(deviceId: string) {
  return {
    source: 'ios',
    devCode: deviceId,
    version: '3.7.0',
    'User-Agent':
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) KuroGameBox/3.7.0',
  };
}

let publicIp = '';
/** The role-box client identifies itself with "<public IP>, <UA>", falling back to a random devCode. */
async function akiDevCode(): Promise<string> {
  if (!publicIp) {
    try {
      const response = await fetch(new URL('https://event.kurobbs.com/event/ip'), {
        signal: AbortSignal.timeout(4000),
      });
      const text = (await response.text()).trim();
      if (/^[0-9a-fA-F.:]+$/.test(text)) publicIp = text;
    } catch {
      // A failed lookup only costs the fingerprint, never the request.
    }
  }
  return publicIp ? `${publicIp}, ${GAME_BOX_UA}` : randomUUID().replace(/-/g, '').toUpperCase();
}

/** Role-box routes carry the device id and data token; the account token makes them fail. */
function akiHeaders(did: string, dataToken: string): Promise<Record<string, string>> {
  return akiDevCode().then(devCode => ({
    source: 'ios',
    did,
    'b-at': dataToken,
    devCode,
    accept: 'application/json, text/plain, */*',
    'accept-language': 'zh-CN,zh;q=0.9',
    'User-Agent': GAME_BOX_UA,
  }));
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
  const avatarUrl = httpsUrl(data?.headUrl);
  if (avatarUrl) account.avatarUrl = avatarUrl;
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

const TOKEN_RUN = /[A-Za-z0-9._~+/=-]+/g;
const KEYED_TOKEN = /token["'\]\s]*[:=]\s*["']?([^"'\s,}]+)/i;
const INVISIBLE = /[\u200b-\u200d\ufeff]/g;

/**
 * Extracts the token from whatever the user pasted: a bare token, `token=…`, `token: …`, a JSON snippet,
 * or `Bearer …`. Takes the longest run of token characters so key names and surrounding prose drop out.
 */
export function normalizeToken(raw: string): string {
  const text = raw.replace(INVISIBLE, '').trim();
  if (!text) return '';
  const candidate = (KEYED_TOKEN.exec(text)?.[1] ?? text).replace(/^bearer\s+/i, '').trim();
  let longest = '';
  for (const run of candidate.match(TOKEN_RUN) ?? []) if (run.length > longest.length) longest = run;
  return longest;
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
    { ...appHeaders(deviceId), token, did: deviceId },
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

function roleBoxHeaders({ deviceId, dataToken }: KuroSession): Promise<Record<string, string>> {
  return akiHeaders(deviceId, dataToken ?? '');
}

export async function fetchCharacterList(
  session: KuroSession,
  { roleId, serverId }: Role,
  signal: AbortSignal,
): Promise<Record<string, unknown>[]> {
  const data = asRecord(
    await postQuery(
      '/aki/roleBox/akiBox/roleData',
      { gameId: GAME_ID, serverId, roleId },
      await roleBoxHeaders(session),
      signal,
    ),
  );
  const list = data?.roleList;
  if (!Array.isArray(list)) throw new KuroError('bad-data');
  return list.map(value => {
    const entry = asRecord(value);
    if (!entry) throw new KuroError('bad-data');
    return entry;
  });
}

export async function fetchCharacterDetail(
  session: KuroSession,
  { roleId, serverId }: Role,
  characterId: string,
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  const data = asRecord(
    await postQuery(
      '/aki/roleBox/akiBox/getRoleDetail',
      {
        gameId: GAME_ID,
        serverId,
        roleId,
        id: characterId,
        channelId: '19',
        countryCode: '1',
      },
      await roleBoxHeaders(session),
      signal,
    ),
  );
  if (!data) throw new KuroError('bad-data');
  return data;
}

export async function fetchSkillBreaks(
  { token, deviceId, dataToken }: KuroSession,
  { roleId, serverId }: Role,
  ids: number[],
  signal: AbortSignal,
): Promise<Map<number, string[]>> {
  const data = await post(
    '/aki/calculator/roleCultivateStatus',
    { serverId, roleId, ids: ids.join(',') },
    { ...appHeaders(deviceId), token, did: deviceId, 'b-at': dataToken ?? '' },
    signal,
  );
  const nodes = new Map<number, string[]>();
  if (!Array.isArray(data)) return nodes;
  for (const item of data) {
    const row = asRecord(item);
    const list = row?.skillBreakList;
    if (Array.isArray(list) && list.every(value => typeof value === 'string' && /^\d+-\d+$/.test(value))) {
      nodes.set(Number(row?.roleId), list);
    }
  }
  return nodes;
}

export async function checkInGame(
  { token, deviceId, dataToken }: KuroSession,
  { roleId, serverId }: Role,
  day: string,
  signal: AbortSignal,
  assertCurrent: () => void,
): Promise<void> {
  const headers = { ...appHeaders(''), token, did: deviceId, 'b-at': dataToken ?? '' };
  const fields = { gameId: GAME_ID, serverId, roleId };
  const status = asRecord(await post('/encourage/signIn/initSignInV2', fields, headers, signal));
  if (status?.isSigIn === true) return;
  if (status?.isSigIn !== false) throw new KuroError('bad-data');
  assertCurrent();
  try {
    await post('/encourage/signIn/v2', { ...fields, reqMonth: day.slice(5, 7) }, headers, signal);
  } catch (error) {
    if (!(error instanceof KuroError && error.upstreamCode === 1511)) throw error;
  }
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
    hasSignIn: typeof data?.hasSignIn === 'boolean' ? data.hasSignIn : undefined,
    energy: progress(data?.energyData),
    liveness: progress(data?.livenessData),
  };
}
