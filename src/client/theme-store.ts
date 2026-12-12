import type { TextKey } from './locales.ts';
import { characterThemes } from './character-themes.ts';
import { themeOverrides } from './themes.ts';
import type { CharacterTheme, ThemeTokenOverrides } from './themes.ts';

export interface ThemeService {
  overrideTokens(source: string, tokens: ThemeTokenOverrides): () => void;
}

interface Preferences {
  themeId: string;
  background: File | null;
  showEchoScores: boolean;
}

const defaults: Preferences = { themeId: '', background: null, showEchoScores: false };
const storeName = 'preferences';
const preferenceKey = 'appearance';
const maxImageBytes = 12 * 1024 * 1024;
const maxImagePixels = 24_000_000;
const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];

interface ThemeState {
  theme?: CharacterTheme;
  customBackgroundName?: string;
  customBackgroundUrl?: string;
  /** Whether the resonator panel shows echo scores; off until the user turns it on. */
  showEchoScores: boolean;
  pending: boolean;
  error?: TextKey;
}

export interface ThemeStore {
  getSnapshot(): ThemeState;
  subscribe(notify: () => void): () => void;
  select(themeId: string): Promise<void>;
  importBackground(background: File): Promise<void>;
  resetBackground(): Promise<void>;
  /** Show or hide echo scores in the resonator panel. */
  setShowEchoScores(show: boolean): Promise<void>;
  dispose(): void;
}

function openDatabase(): Promise<IDBDatabase> {
  const { promise, resolve, reject } = Promise.withResolvers<IDBDatabase>();
  const request = indexedDB.open('@kitsunex07/dsh-wuwa-assistant/theme', 1);
  request.onupgradeneeded = () => request.result.createObjectStore(storeName);
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
  return promise;
}

function readPreferences(database: IDBDatabase): Promise<Preferences> {
  const { promise, resolve, reject } = Promise.withResolvers<Preferences>();
  const request = database.transaction(storeName).objectStore(storeName).get(preferenceKey);
  request.onsuccess = () => resolve(request.result ?? defaults);
  request.onerror = () => reject(request.error);
  return promise;
}

function savePreferences(database: IDBDatabase, preferences: Preferences): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  const transaction = database.transaction(storeName, 'readwrite');
  transaction.objectStore(storeName).put(preferences, preferenceKey);
  transaction.oncomplete = () => resolve();
  transaction.onabort = () => reject(transaction.error);
  return promise;
}

async function validImage(file: File): Promise<boolean> {
  if (file.size === 0 || file.size > maxImageBytes || !imageTypes.includes(file.type)) return false;
  try {
    const bitmap = await createImageBitmap(file);
    const fits = bitmap.width * bitmap.height <= maxImagePixels;
    bitmap.close();
    return fits;
  } catch {
    return false;
  }
}

export function createThemeStore(service: ThemeService): ThemeStore {
  const listeners = new Set<() => void>();
  const database = openDatabase();
  let preferences = defaults;
  let state: ThemeState = { pending: true, showEchoScores: false };
  let releasePalette: (() => void) | undefined;
  let customUrl: string | undefined;
  let disposed = false;

  function publish(next: ThemeState) {
    state = next;
    for (const notify of listeners) notify();
  }

  function apply(next: Preferences) {
    if (disposed) return;
    const theme = characterThemes.find(item => item.id === next.themeId);
    if (state.theme !== theme) {
      const previous = releasePalette;
      releasePalette = theme && service.overrideTokens('@kitsunex07/dsh-wuwa-assistant', themeOverrides(theme));
      previous?.();
    }
    if (preferences.background !== next.background) {
      if (customUrl) URL.revokeObjectURL(customUrl);
      customUrl = next.background ? URL.createObjectURL(next.background) : undefined;
    }
    preferences = next;
    publish({
      theme,
      customBackgroundName: next.background?.name,
      customBackgroundUrl: customUrl,
      showEchoScores: next.showEchoScores === true,
      pending: false,
    });
  }

  void database
    .then(readPreferences)
    .then(apply)
    .catch(() => {
      if (!disposed) publish({ pending: false, showEchoScores: false, error: 'themeStorageError' });
    });

  async function update(change: Partial<Preferences>) {
    if (disposed || state.pending) return;
    publish({ ...state, pending: true, error: undefined });
    if (change.background && !(await validImage(change.background))) {
      if (!disposed) publish({ ...state, pending: false, error: 'themeImageError' });
      return;
    }
    if (disposed) return;
    try {
      const next = { ...preferences, ...change };
      await savePreferences(await database, next);
      apply(next);
    } catch {
      if (!disposed) publish({ ...state, pending: false, error: 'themeStorageError' });
    }
  }

  return {
    getSnapshot: () => state,
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    select: (themeId: string) => update({ themeId }),
    importBackground: (background: File) => update({ background }),
    resetBackground: () => update({ background: null }),
    setShowEchoScores: (show: boolean) => update({ showEchoScores: show }),
    dispose() {
      disposed = true;
      listeners.clear();
      releasePalette?.();
      if (customUrl) URL.revokeObjectURL(customUrl);
      void database.then(
        open => open.close(),
        () => {},
      );
    },
  };
}
