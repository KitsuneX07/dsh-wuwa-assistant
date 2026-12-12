import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Character, IssueCode, Role } from '../shared/protocol.ts';
import type { CharacterCollection } from './characters.ts';
import type { Grant } from './grant.ts';
import { publicAsset } from './development/public-asset.ts';

export interface SavedRow {
  id: number;
  name: string;
  level?: number;
  character?: Character;
  portraitUrl?: string;
  updatedAt?: number;
  issue?: IssueCode;
}

export interface Snapshot {
  rosterAt: number;
  rows: SavedRow[];
}

function snapshotPath(grant: Grant, role: Role) {
  const home = process.env.DSH_HOME?.trim() || join(homedir(), '.dsh');
  // A profile can be unavailable after token login. Never share such records across sessions.
  const key = JSON.stringify([
    grant.account?.id,
    grant.account?.id ? null : grant.deviceId,
    role.serverId,
    role.roleId,
  ]);
  return join(home, 'cache', 'wuwa-characters', `${createHash('sha256').update(key).digest('hex')}.json`);
}

export function readSnapshot(
  grant: Grant,
  role: Role,
  reviver?: (key: string, value: unknown) => unknown,
): Snapshot | undefined {
  try {
    return JSON.parse(readFileSync(snapshotPath(grant, role), 'utf8'), reviver);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' || error instanceof SyntaxError) return;
    throw error;
  }
}

/** Only the Web account route writes. A partial update changes timestamps only for successful details. */
export function saveSnapshot(grant: Grant, role: Role, result: CharacterCollection, rosterAt: number) {
  const file = snapshotPath(grant, role);
  const temp = `${file}.${randomUUID()}`;
  try {
    const previous = new Map(readSnapshot(grant, role)?.rows.map(row => [row.id, row]));
    const details = new Map(result.characters.map(item => [item.id, item]));
    const failures = new Map(result.failures.map(item => [item.id, item.error.code]));
    const rows = result.roster.map(({ id, name, level, portraitUrl }): SavedRow => {
      const character = details.get(id);
      if (character) return { id, name, level, character, updatedAt: rosterAt };
      const saved = previous.get(id);
      const failure = failures.get(id);
      const issue = failure && failure !== 'not-loaded' ? failure : saved?.issue;
      return { ...saved, id, name, level, portraitUrl: portraitUrl ?? saved?.portraitUrl, issue };
    });
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const json = JSON.stringify({ rosterAt, rows }, (key, value) => (key.endsWith('Url') ? publicAsset(value) : value));
    writeFileSync(temp, json, { mode: 0o600 });
    renameSync(temp, file);
  } catch (error) {
    // A read-only cache directory must not turn a successful Web update into a failed request.
    if ((error as NodeJS.ErrnoException).syscall === 'rename') rmSync(temp, { force: true });
    console.warn('[wuwa-assistant] snapshot', (error as NodeJS.ErrnoException).code);
  }
}
