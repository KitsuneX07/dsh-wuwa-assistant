import type { CharactersView } from '../shared/protocol.ts';

/** The roster saved after a load, so the list opens without another request. */
export interface RosterCache {
  savedAt: number;
  view: CharactersView;
}

const databaseName = '@kitsunex07/dsh-wuwa-assistant/characters';
const storeName = 'roster';

function openDatabase(): Promise<IDBDatabase> {
  const { promise, resolve, reject } = Promise.withResolvers<IDBDatabase>();
  const request = indexedDB.open(databaseName, 1);
  request.onupgradeneeded = () => request.result.createObjectStore(storeName);
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
  return promise;
}

/** Reject anything this build cannot render, rather than trusting an older record. */
function asCache(value: unknown): RosterCache | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const entry = value as Partial<RosterCache>;
  const view = entry.view as Partial<CharactersView> | undefined;
  if (typeof entry.savedAt !== 'number' || !view || view.connected !== true) return undefined;
  if (!Array.isArray(view.roles) || !Array.isArray(view.characters) || !Array.isArray(view.failures)) return undefined;
  return entry as RosterCache;
}

/** The saved roster for one binding, or `undefined` when none can be read. */
export async function readRoster(key: string): Promise<RosterCache | undefined> {
  try {
    const database = await openDatabase();
    try {
      const { promise, resolve, reject } = Promise.withResolvers<unknown>();
      const request = database.transaction(storeName).objectStore(storeName).get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      return asCache(await promise);
    } finally {
      database.close();
    }
  } catch {
    // No IndexedDB means no saved roster; the list then fetches as before.
    return undefined;
  }
}

export async function writeRoster(key: string, entry: RosterCache): Promise<void> {
  try {
    const database = await openDatabase();
    try {
      const { promise, resolve, reject } = Promise.withResolvers<void>();
      const transaction = database.transaction(storeName, 'readwrite');
      transaction.objectStore(storeName).put(entry, key);
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
      await promise;
    } finally {
      database.close();
    }
  } catch {
    // A cache that cannot be written only costs a fetch on the next entry.
  }
}
