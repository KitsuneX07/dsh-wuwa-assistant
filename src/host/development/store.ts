import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { DevelopmentFile, DevelopmentStatus, ExportRole } from '../../shared/development.ts';
import type { CharactersView, ConnectionView, Role } from '../../shared/protocol.ts';
import { KuroError } from '../kuro.ts';
import type { Snapshot } from '../snapshot.ts';

export interface DevelopmentState {
  enabled: boolean;
  local: boolean;
  imported?: {
    fileName: string;
    key: string;
    source: DevelopmentFile;
    working: DevelopmentFile['data'];
    disconnected: boolean;
  };
}

function path() {
  const root = process.env.DSH_PROFILE_DIR || process.env.DSH_HOME || join(homedir(), '.dsh');
  return join(root, 'dsh-wuwa-assistant', 'development.json');
}

export function readState(reviver?: (key: string, value: unknown) => unknown): DevelopmentState {
  let raw: string;
  try {
    raw = readFileSync(path(), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { enabled: false, local: false };
    throw error;
  }
  const state: DevelopmentState = JSON.parse(raw, reviver);
  if (
    typeof state.enabled !== 'boolean' ||
    typeof state.local !== 'boolean' ||
    (state.local && (!state.enabled || !state.imported))
  ) {
    throw new KuroError('bad-data');
  }
  if (state.imported && state.local && state.imported.source.schemaVersion !== 1) throw new KuroError('newer-schema');
  return state;
}

export function writeState(state: DevelopmentState) {
  const file = path();
  const temp = `${file}.${randomUUID()}`;
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  try {
    writeFileSync(temp, JSON.stringify(state), { mode: 0o600 });
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
}

export function importData(state: DevelopmentState, source: DevelopmentFile, name: unknown) {
  const fileName = typeof name === 'string' ? name.split(/[/\\]/).pop()?.slice(0, 200) : undefined;
  state.imported = {
    fileName: fileName || 'data.json',
    key: randomUUID(),
    source,
    working: source.data,
    disconnected: false,
  };
  state.local = true;
}

export function status(state: DevelopmentState): DevelopmentStatus {
  const { enabled, local, imported } = state;
  if (!enabled || !imported) return { enabled, local };
  const { exportedAt, schemaVersion, pluginVersion, data } = imported.source;
  return {
    enabled,
    local,
    imported: {
      fileName: imported.fileName,
      exportedAt,
      schemaVersion,
      pluginVersion,
      disconnected: imported.disconnected,
      count: data.roles.reduce((sum, item) => sum + item.roster.order.length, 0),
      loaded: data.roles.reduce((sum, item) => sum + item.roster.characters.length, 0),
    },
  };
}

type Imported = NonNullable<DevelopmentState['imported']>;

function binding(imported: Imported) {
  const roles: Role[] = imported.working.roles.map(({ id, name }) => ({
    id,
    roleId: id,
    serverId: 'local',
    roleName: name,
  }));
  return { roles, selected: imported.working.selectedRole };
}

function selected(data: DevelopmentFile['data'], id = data.selectedRole): ExportRole {
  const item = data.roles.find(role => role.id === id);
  if (!item) throw new KuroError('unknown-role');
  return item;
}

export function localConnection(state: DevelopmentState, input: Record<string, unknown>): ConnectionView {
  const imported = state.imported;
  if (!imported) throw new KuroError('not-loaded');
  if (input.action === 'disconnect') {
    imported.disconnected = true;
    writeState(state);
    return { connected: false };
  }
  if (input.action !== 'refresh' && input.action !== 'select-role') throw new KuroError('invalid-input');
  if (imported.disconnected) return { connected: false };
  if (input.action === 'select-role') {
    if (typeof input.role !== 'string') throw new KuroError('invalid-input');
    imported.working.selectedRole = selected(imported.working, input.role).id;
    writeState(state);
  }
  const daily = selected(imported.source.data, imported.working.selectedRole).daily;
  return { connected: true, ...binding(imported), account: { id: `local:${imported.key}` }, daily };
}

export function localCharacters(
  state: DevelopmentState,
  action: 'list' | 'update',
  ids?: number[],
): CharactersView | { connected: false } {
  const imported = state.imported;
  if (!imported) throw new KuroError('not-loaded');
  if (imported.disconnected) return { connected: false };
  const current = selected(imported.working);
  const { roster } = current;
  const view = { connected: true, ...binding(imported), order: roster.order } as const;
  if (action === 'list') return { ...view, characters: roster.characters, failures: roster.failures };
  const source = selected(imported.source.data, current.id).roster;
  const wanted = new Set(ids ?? source.order);
  if (ids?.some(id => !source.order.includes(id))) throw new KuroError('invalid-input');
  const failures = source.failures.filter(row => wanted.has(row.id));
  const failed = new Set(failures.map(row => row.id));
  const characters = source.characters.filter(row => wanted.has(row.id) && !failed.has(row.id));
  const details = new Map(roster.characters.map(row => [row.id, row]));
  const fetchedAt = Date.now();
  roster.fetchedAt = fetchedAt;
  roster.updatedAt ??= {};
  for (const row of characters) {
    details.set(row.id, row);
    roster.updatedAt[row.id] = fetchedAt;
  }
  roster.characters = [...details.values()];
  roster.failures = [...roster.failures.filter(row => !wanted.has(row.id)), ...failures];
  writeState(state);
  return { ...view, characters, failures, fetchedAt };
}

export function localSnapshot(imported: Imported): { role: Role; snapshot: Snapshot } {
  const { roles, selected: id } = binding(imported);
  const { roster } = selected(imported.working);
  const details = new Map(roster.characters.map(item => [item.id, item]));
  const failures = new Map(roster.failures.map(item => [item.id, item]));
  const rows = roster.order.map(id => {
    const character = details.get(id);
    const failure = failures.get(id);
    const row = character ?? failure;
    if (!row) throw new KuroError('bad-data');
    return {
      id,
      name: row.name,
      level: row.level,
      character,
      updatedAt: roster.updatedAt?.[id],
      issue: failure?.error.code,
    };
  });
  const role = roles.find(role => role.id === id);
  if (!role) throw new KuroError('unknown-role');
  return { role, snapshot: { rows, rosterAt: roster.fetchedAt ?? Date.parse(imported.source.exportedAt) } };
}
