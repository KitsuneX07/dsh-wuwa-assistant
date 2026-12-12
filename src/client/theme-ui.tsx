import type * as React from 'react';
import type { ThemeStore } from './theme-store.ts';
import css from './theme.css';

function subscribeOnline(notify: () => void) {
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
}

const isOnline = () => navigator.onLine;

type ReactRuntime = typeof React;

/** Shell wallpaper for the selected character theme. */
export function createShellWallpaper(React: ReactRuntime, store: ThemeStore): React.ComponentType {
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
          <style data-wuwa-shell-wallpaper>{`
            :has(> [data-shell-overlay] [data-wuwa-shell-wallpaper]) {
              --wuwa-shell-image: url(${CSS.escape(source)});
            }
            ${css}
          `}</style>
        )}
      </>
    );
  }

  return function ShellWallpaper() {
    const { theme, customBackgroundUrl } = useThemeState();
    const online = useSyncExternalStore(subscribeOnline, isOnline);
    const source = theme && (customBackgroundUrl ?? (online ? theme.background : undefined));
    return source ? <Wallpaper key={source} source={source} /> : null;
  };
}
