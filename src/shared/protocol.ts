export const API_PATH = '/api/ww-plugin/connection';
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
  | 'login-expired'
  | 'network'
  | 'rate-limit'
  | 'sms-expired'
  | 'unknown-role'
  | 'upstream'
  | 'upstream-verification';

export interface Issue {
  code: IssueCode;
  upstreamCode?: number;
}

export type ConnectionView =
  | { connected: false; error?: Issue }
  | {
      connected: true;
      account?: CommunityAccount;
      roles: Role[];
      selected?: string;
      daily?: DailyNote;
      error?: Issue;
    };

export type ConnectionRequest =
  | { action: 'send-code'; phone: string; proof: CaptchaProof }
  | { action: 'sign-in'; ticket: string; code: string }
  | { action: 'select-role'; role: string }
  | { action: 'refresh' | 'disconnect' };

export interface SmsTicket {
  ticket: string;
  resendIn: number;
}

export type ConnectionResponse = ConnectionView | SmsTicket | { error: Issue };

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
}
