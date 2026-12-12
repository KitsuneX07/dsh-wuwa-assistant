import type { DevelopmentFile, DevelopmentStatus, ExportRole } from '../../shared/development.ts';
import type { ConnectionView } from '../../shared/protocol.ts';
import { createGrantStore } from '../grant.ts';
import type { Credentials } from '../grant.ts';
import { KuroError } from '../kuro.ts';
import { readSnapshot } from '../snapshot.ts';
import { envelope, parseFile } from './format.ts';
import { importData, readState, status, writeState } from './store.ts';

async function exportLive(credentials: Credentials, view: ConnectionView | undefined, signal: AbortSignal) {
  const grant = await createGrantStore(credentials)(signal).read();
  if (!grant?.roles?.length || !grant.selected) throw new KuroError('not-loaded');
  const roles = grant.roles.map((role, index): ExportRole => {
    const snapshot = readSnapshot(grant, role);
    const id = `role-${index + 1}`;
    const roster: ExportRole['roster'] = {
      order: [],
      characters: [],
      failures: [],
      fetchedAt: snapshot?.rosterAt,
      updatedAt: {},
    };
    for (const row of snapshot?.rows ?? []) {
      roster.order.push(row.id);
      if (row.character) {
        roster.characters.push(row.character);
        if (row.updatedAt !== undefined && roster.updatedAt) roster.updatedAt[row.id] = row.updatedAt;
      }
      if (row.issue || !row.character) {
        roster.failures.push({
          id: row.id,
          name: row.name,
          level: row.level,
          portraitUrl: row.portraitUrl,
          error: { code: row.issue ?? 'not-loaded' },
        });
      }
    }
    const daily =
      view?.connected && view.selected === role.id && view.account?.id === grant.account?.id ? view.daily : undefined;
    return { id, name: id, daily, roster };
  });
  const selected = roles[grant.roles.findIndex(role => role.id === grant.selected)];
  if (!selected) throw new KuroError('unknown-role');
  return parseFile(envelope(roles, selected.id));
}

export function createDevelopment(credentials: Credentials, switchSource: () => void) {
  let live: ConnectionView | undefined;
  return {
    remember(view: ConnectionView) {
      live = view;
    },
    async run(input: Record<string, unknown>, signal: AbortSignal): Promise<DevelopmentStatus | DevelopmentFile> {
      const state = readState();
      if (input.action === 'status') return status(state);
      const wasLocal = state.local;
      if (input.action === 'enable' && typeof input.enabled === 'boolean') {
        state.enabled = input.enabled;
        if (!state.enabled) state.local = false;
      } else if (!state.enabled) {
        throw new KuroError('invalid-input');
      } else if (input.action === 'import') {
        importData(state, parseFile(input.file), input.fileName);
      } else if (input.action === 'source' && typeof input.local === 'boolean') {
        if (input.local) {
          if (!state.imported) throw new KuroError('not-loaded');
          state.imported.disconnected = false;
        }
        state.local = input.local;
      } else if (input.action === 'clear') {
        delete state.imported;
        state.local = false;
      } else if (input.action === 'export') {
        if (!state.local) return exportLive(credentials, live, signal);
        if (!state.imported) throw new KuroError('not-loaded');
        const { roles, selectedRole } = state.imported.working;
        return parseFile(envelope(roles, selectedRole));
      } else {
        throw new KuroError('invalid-input');
      }
      signal.throwIfAborted();
      writeState(state);
      if (wasLocal !== state.local || input.action === 'import') switchSource();
      return status(state);
    },
  };
}
