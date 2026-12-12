import type * as React from 'react';
import { createAccountCard } from './account-card.tsx';
import type { ConnectionStore } from './connection.ts';
import { CHARACTERS_TAB_KIND } from './characters.ts';
import type { Translate } from './locales.ts';
import controls from './controls.css';
import css from './pane.css';

type ReactRuntime = typeof React;

/** The part of the host's tab hook this pane uses. */
export interface PaneTabInfo {
  tab: { actions: { openTab(kind: string): void } };
}

export interface PaneProps {
  t: Translate;
  useTabInfo(): PaneTabInfo;
}

/** Sidebar summary: the read-only account card, or where to connect and bind. */
export function createPane(React: ReactRuntime, connection: ConnectionStore): React.ComponentType<PaneProps> {
  const { useEffect, useSyncExternalStore } = React;
  const AccountCard = createAccountCard(React);

  return function Pane({ t, useTabInfo }: PaneProps) {
    const { view, busy, error } = useSyncExternalStore(connection.subscribe, connection.getSnapshot);
    const { tab } = useTabInfo();

    useEffect(() => {
      connection.ensure();
    }, []);

    const connected = view?.connected ? view : undefined;
    const role = connected?.roles.find(item => item.id === connected.selected);
    const status = error ?? view?.error;

    return (
      <div className="ww-daily" aria-busy={busy}>
        <style>{controls}</style>
        <style>{css}</style>
        {role && connected ? (
          <AccountCard
            t={t}
            role={role}
            account={connected.account}
            daily={connected.daily}
            busy={busy}
            onRefresh={() => void connection.run({ action: 'refresh' })}
          />
        ) : (
          <section className="ww-hint">
            <p className="ww-secondary">
              {connected ? (connected.roles.length ? t('bindHint') : t('empty')) : t('connectHint')}
            </p>
            {view == null && !busy && (
              <button type="button" onClick={() => void connection.run({ action: 'refresh' })}>
                {t('retry')}
              </button>
            )}
          </section>
        )}
        {busy && (
          <p role="status" className="ww-secondary">
            {t('loading')}
          </p>
        )}
        {status && (
          <p className="ww-alert" role="alert">
            {t(status.code)}
            {status.upstreamCode != null && ` (${status.upstreamCode})`}
          </p>
        )}
        <button type="button" onClick={() => tab.actions.openTab(CHARACTERS_TAB_KIND)}>
          {t('viewResonators')}
        </button>
      </div>
    );
  };
}
