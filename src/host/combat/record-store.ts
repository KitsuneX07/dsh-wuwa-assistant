// Plan records live under the DSH home, next to the roster cache, and nowhere else.
// Writes are atomic and serialized with a lock file so a stale revision cannot overwrite a newer one.

import { randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { COMBAT_RECORD_SCHEMA, COMBAT_RECORD_VERSION } from '../../shared/combat/service.ts';
import type { CombatSnapshot } from '../../shared/combat/contracts.ts';

export interface RevisionNote {
  revision: number;
  at: string;
  note: string;
  /** Fingerprint the baseline was confirmed against. */
  personalFingerprint: string;
  /** The plan, rules and panel at this revision. Undo restores this, not only the note. */
  baseline: CombatSnapshot;
}

export interface CombatRecord {
  schema: typeof COMBAT_RECORD_SCHEMA;
  version: number;
  id: string;
  name: string;
  roleKey: string;
  roleName: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  /** Hash of the personal rows this baseline was confirmed against. */
  personalFingerprint: string;
  characterIds: number[];
  baseline: CombatSnapshot;
  history: RevisionNote[];
  /** The baseline replaced by the last committed edit. One undo, then it is gone. */
  undo?: { revision: number; name?: string; baseline: CombatSnapshot; personalFingerprint: string; note: string };
}

export function combatDirectory(home?: string): string {
  const configured = home ?? process.env.DSH_HOME?.trim() ?? process.env.DSH_PROFILE_DIR?.trim();
  const root = configured ? configured : join(homedir(), '.dsh');
  return join(root, 'dsh-wuwa-assistant', 'combat');
}

export function isPlanId(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value);
}

function recordPath(directory: string, roleKey: string, planId: string): string {
  if (!isPlanId(planId) || !/^[a-f0-9]{64}$/.test(roleKey)) throw new Error('invalid plan path');
  return join(directory, roleKey, `${planId}.json`);
}

export function readRecord(directory: string, roleKey: string, planId: string): CombatRecord | undefined {
  let raw: string;
  try {
    raw = readFileSync(recordPath(directory, roleKey, planId), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  return parseRecord(raw);
}

export function parseRecord(raw: string): CombatRecord {
  const value = JSON.parse(raw) as CombatRecord;
  if (value?.schema !== COMBAT_RECORD_SCHEMA || value.version !== COMBAT_RECORD_VERSION) {
    throw new Error('bad-record');
  }
  if (typeof value.id !== 'string' || typeof value.revision !== 'number' || !value.baseline) {
    throw new Error('bad-record');
  }
  return value;
}

export function writeRecord(directory: string, record: CombatRecord): void {
  const file = recordPath(directory, record.roleKey, record.id);
  const temp = `${file}.${randomUUID()}`;
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  try {
    writeFileSync(temp, JSON.stringify(record), { mode: 0o600 });
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
}

function sleep(ms: number): void {
  const buffer = new SharedArrayBuffer(4);
  Atomics.wait(new Int32Array(buffer), 0, 0, ms);
}

/** Run `body` while holding the role lock. A lock older than 15s is treated as abandoned. */
export function withRoleLock<T>(directory: string, roleKey: string, body: () => T): T {
  if (!/^[a-f0-9]{64}$/.test(roleKey)) throw new Error('invalid plan path');
  const lock = join(directory, roleKey, '.lock');
  mkdirSync(dirname(lock), { recursive: true, mode: 0o700 });
  const started = Date.now();
  for (;;) {
    try {
      const fd = openSync(lock, 'wx', 0o600);
      try {
        return body();
      } finally {
        closeSync(fd);
        rmSync(lock, { force: true });
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      try {
        if (Date.now() - statSync(lock).mtimeMs > 15_000) rmSync(lock, { force: true });
      } catch {
        // Another writer removed or replaced the lock.
      }
      if (Date.now() - started > 5_000) throw new Error('busy');
      sleep(20);
    }
  }
}
