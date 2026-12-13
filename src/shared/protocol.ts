export const API_PATH = '/api/dsh-wuwa-assistant/connection';
export const CHARACTERS_PATH = '/api/dsh-wuwa-assistant/characters';
export const SMS_CAPTCHA_ID = 'ec4aa4174277d822d73f2442a165a2cd';
export const PROOF_FIELDS = ['lot_number', 'captcha_output', 'pass_token', 'gen_time'] as const;
export const MOBILE_NUMBER = /^1[3-9]\d{9}$/;
export const SMS_CODE = /^\d{6}$/;

export type CaptchaProof = Record<(typeof PROOF_FIELDS)[number], string>;

export interface CommunityAccount {
  id: string;
  avatarUrl?: string;
}

export interface Role {
  id: string;
  roleId: string;
  serverId: string;
  roleName: string;
}

export interface Progress {
  current: number;
  total: number;
}

export interface DailyNote {
  hasSignIn?: boolean;
  energy: Progress;
  liveness: Progress;
}

export type IssueCode =
  | 'bad-data'
  | 'busy'
  | 'cancelled'
  | 'data-expired'
  | 'host-failure'
  | 'invalid-code'
  | 'invalid-input'
  | 'invalid-token'
  | 'login-expired'
  | 'not-loaded'
  | 'network'
  | 'newer-schema'
  | 'rate-limit'
  | 'sms-expired'
  | 'unknown-role'
  | 'upstream'
  | 'upstream-verification';

export interface Issue {
  code: IssueCode;
  upstreamCode?: number;
  upstreamPath?: string;
}

export interface CharacterStat {
  name: string;
  value: string;
  iconUrl?: string;
  valid?: boolean;
}

export interface CharacterAttribute extends CharacterStat {
  id?: number;
  sort?: number;
}

export interface CharacterWeapon {
  id: number;
  name: string;
  typeId: number;
  starLevel: number;
  level: number;
  breach?: number;
  resonanceLevel?: number;
  iconUrl?: string;
  effectName?: string;
  effectDescription?: string;
  mainStats: CharacterStat[];
}

export interface CharacterSkill {
  id?: number;
  type: string;
  name: string;
  level: number;
  iconUrl?: string;
}

export interface CharacterChain {
  order: number;
  name: string;
  description?: string;
  iconUrl?: string;
  unlocked: boolean;
}

export interface CharacterSonata {
  id: number;
  name: string;
  iconUrl?: string;
  pieces: number;
}

export interface CharacterEcho {
  id: number;
  name: string;
  /** Original equip slot, so first-slot skills survive empty slots in the roster. */
  slot?: number;
  iconUrl?: string;
  cost: number;
  quality: number;
  level: number;
  skillDescription?: string;
  sonata?: CharacterSonata;
  mainStats: CharacterStat[];
  subStats: CharacterStat[];
}

export interface CharacterEchoes {
  cost: number;
  items: CharacterEcho[];
}

/** An owned in-game resonator, distinct from a KuroBBS-bound game role. */
export interface Character {
  id: number;
  name: string;
  level: number;
  breach?: number;
  starLevel: number;
  element: { id: number; name: string };
  weaponType: { id: number; name: string };
  iconUrl?: string;
  portraitUrl?: string;
  chainUnlocked: number;
  totalSkillLevel?: number;
  attributes: CharacterAttribute[];
  weapon?: CharacterWeapon;
  skills: CharacterSkill[];
  /** Unlocked skill-tree positions from KuroBBS. Absent means unknown, [] means none. */
  skillBreakList?: string[];
  chains: CharacterChain[];
  echoes: CharacterEchoes;
}

export interface CharacterFailure {
  id: number;
  name: string;
  level?: number;
  portraitUrl?: string;
  error: Issue;
}

export interface CharactersView {
  connected: true;
  roles: Role[];
  selected?: string;
  /** Owned resonator ids in roster order, so rows keep their place across partial updates. */
  order: number[];
  characters: Character[];
  failures: CharacterFailure[];
  fetchedAt?: number;
  error?: Issue;
}

/** `list` reads the roster only; `update` fetches details, for every row or the given ids. */
export type CharactersRequest = { action: 'list' } | { action: 'update'; ids?: number[] };
export type CharactersResponse = CharactersView | { connected: false; error?: Issue } | { error: Issue };

export interface CheckInView {
  day: string;
  time?: string;
  done?: boolean;
  failure?: IssueCode;
}

/** KuroBBS uses the mainland calendar, regardless of the Host's time zone. */
export function checkInClock() {
  const iso = new Date(Date.now() + 8 * 3600_000).toISOString();
  return { day: iso.slice(0, 10), time: iso.slice(11, 16) };
}

export type ConnectionView =
  | { connected: false; error?: Issue }
  | {
      connected: true;
      account?: CommunityAccount;
      roles: Role[];
      selected?: string;
      daily?: DailyNote;
      checkIn?: CheckInView;
      error?: Issue;
    };

export type ConnectionRequest =
  | { action: 'send-code'; phone: string; proof: CaptchaProof }
  | { action: 'sign-in'; ticket: string; code: string }
  | { action: 'token-login'; token: string }
  | { action: 'select-role'; role: string }
  | { action: 'check-in' | 'check-in-status'; role: string }
  | { action: 'schedule-check-in'; role: string; time: string | null }
  | { action: 'refresh' | 'disconnect' };

export interface SmsTicket {
  ticket: string;
  resendIn: number;
}

export type ConnectionResponse = ConnectionView | SmsTicket | { error: Issue };

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
}
