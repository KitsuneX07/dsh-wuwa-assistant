import { channel } from 'node:diagnostics_channel';
import type { EditorRequest, Library } from '../../shared/combat/editor.ts';
import { createGrantStore, type Credentials } from '../grant.ts';
import { loadRole } from '../tools/combat.ts';
import { toolText } from '../tools/common.ts';
import { createCombatService } from './service.ts';
import { createCache } from '../db/loader.ts';
import { databaseFile, BUDGET_BYTES } from '../db/store.ts';
import { dbLocale } from '../db/text.ts';
import { KuroError } from '../kuro.ts';

// The Host and the preset load separate bundles. Keep trial offers in memory only.
export function createEditor(credentials: Credentials, signal: AbortSignal) {
  const access = createGrantStore(credentials);
  const offers = channel('dsh-wuwa-assistant.combat.trial');
  type Offer = { roleKey: string; trial: Library['trial'] };
  let last: Offer | undefined;
  const receive = (value: unknown) => {
    last = value as Offer;
  };
  offers.subscribe(receive);
  signal.addEventListener('abort', () => offers.unsubscribe(receive), { once: true });
  return async (input: Record<string, unknown>, signal: AbortSignal) => {
    const role = await loadRole(access, signal, toolText()).catch(() => {
      throw new KuroError('not-loaded');
    });
    signal.throwIfAborted();
    const service = createCombatService();
    const req = input as unknown as EditorRequest;
    if (req.action === 'library') {
      const plans = service.list(role);
      if (!plans.ok) return plans;
      const value: Library = {
        roleKey: role.roleKey,
        plans: plans.value.map(({ id, name, revision, personalStale }) => ({ id, name, revision, personalStale })),
        roster: role.rows.map(({ id, name, level, character }) => ({
          id,
          name,
          level: character?.level ?? level,
          ready: !!character,
        })),
        trial: last?.roleKey === role.roleKey ? last.trial : undefined,
      };
      return { ok: true as const, value };
    }
    if (input.roleKey !== role.roleKey) throw new KuroError('invalid-input');
    if ('team' in req && (!Array.isArray(req.team) || !req.team.every(Number.isSafeInteger)))
      throw new KuroError('invalid-input');
    if (
      (req.action === 'preview' || req.action === 'save' || req.action === 'copy') &&
      (!req.draft || !Array.isArray(req.draft.team) || !req.draft.team.every(Number.isSafeInteger))
    )
      throw new KuroError('invalid-input');
    if (req.action === 'undo' || req.action === 'refresh') {
      const changed =
        req.action === 'undo'
          ? service.undo(role, req.id, req.revision)
          : service.refresh(role, req.id, req.revision, true);
      return changed.ok ? service.editor(role, { action: 'open', id: req.id }) : changed;
    }
    if (req.action === 'download') {
      const team = role.rows.filter(r => req.team?.includes(r.id) && r.character);
      if (team.length !== 3) throw new KuroError('invalid-input');
      const weapons = team.flatMap(r => (r.character?.weapon ? [String(r.character.weapon.id)] : []));
      const cache = createCache({
        file: databaseFile(),
        now: Date.now,
        fetch: undefined,
        budgetBytes: BUDGET_BYTES,
        t: dbLocale('zh').t,
      });
      try {
        await cache.load(
          [
            { source: 'nanoka', kind: 'character', ids: team.map(r => String(r.id)) },
            ...weapons.map(id => ({ source: 'nanoka' as const, kind: 'weapon' as const, ids: [id] })),
            { source: 'nanoka', kind: 'sonata' },
          ],
          'live',
          'zh',
          signal,
          [],
        );
      } finally {
        cache.dispose();
      }
    }
    if (
      req.action === 'open' ||
      req.action === 'prepare' ||
      req.action === 'download' ||
      req.action === 'preview' ||
      req.action === 'save' ||
      req.action === 'copy'
    )
      return service.editor(role, req);
    throw new KuroError('invalid-input');
  };
}
