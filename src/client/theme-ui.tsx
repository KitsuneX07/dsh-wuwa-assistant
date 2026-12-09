import type * as React from 'react';
import type { Translate } from './locales.ts';
import type { ThemeStore } from './theme-store.ts';
import settingsCss from './theme-settings.css';
import css from './theme.css';
import { characterThemes } from './character-themes.ts';

function subscribeOnline(notify: () => void) {
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
}

const isOnline = () => navigator.onLine;

export interface ThemeViews {
  ShellWallpaper: React.ComponentType;
  ThemeControls: React.ComponentType<{ t: Translate }>;
}

type ReactRuntime = typeof React;

export function createThemeViews(React: ReactRuntime, store: ThemeStore): ThemeViews {
  const { useState, useSyncExternalStore } = React;
  const useThemeState = () => useSyncExternalStore(store.subscribe, store.getSnapshot);

  function Wallpaper({ source }: { source: string }) {
    const [loaded, setLoaded] = useState(false);
    return (
      <>
        <img
          alt=""
          hidden
          aria-hidden="true"
          decoding="async"
          referrerPolicy="no-referrer"
          src={source}
          onLoad={() => setLoaded(true)}
        />
        {loaded && (
          <style data-ww-shell-wallpaper>{`
            :has(> [data-shell-overlay] [data-ww-shell-wallpaper]) {
              --ww-shell-image: url(${CSS.escape(source)});
            }
            ${css}
          `}</style>
        )}
      </>
    );
  }

  function ShellWallpaper() {
    const { theme, customBackgroundUrl } = useThemeState();
    const online = useSyncExternalStore(subscribeOnline, isOnline);
    const source = theme && (customBackgroundUrl ?? (online ? theme.background : undefined));
    return source ? <Wallpaper key={source} source={source} /> : null;
  }

  function ThemeControls({ t }: { t: Translate }) {
    const { theme, customBackgroundName, pending, error } = useThemeState();
    return (
      <section className="ww-theme-controls">
        <style>{settingsCss}</style>
        <label>
          {t('characterTheme')}
          <select value={theme?.id ?? ''} disabled={pending} onChange={event => void store.select(event.target.value)}>
            <option value="">{t('themeDefault')}</option>
            {characterThemes.map(item => (
              <option key={item.id} value={item.id}>
                {t(item.label)}
              </option>
            ))}
          </select>
        </label>
        {theme && (
          <>
            <label>
              {t('themeImportBackground')}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={pending}
                onChange={event => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (file) void store.importBackground(file);
                }}
              />
            </label>
            {customBackgroundName && (
              <div className="ww-theme-custom-background">
                <span>{customBackgroundName}</span>
                <button type="button" disabled={pending} onClick={() => void store.resetBackground()}>
                  {t('themeResetBackground')}
                </button>
              </div>
            )}
          </>
        )}
        {error && <p role="alert">{t(error)}</p>}
      </section>
    );
  }

  return { ShellWallpaper, ThemeControls };
}
