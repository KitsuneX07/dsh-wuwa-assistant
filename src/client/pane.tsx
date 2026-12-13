import type * as React from 'react';
import { checkInClock } from '../shared/protocol.ts';
import type { CheckInView } from '../shared/protocol.ts';
import { createAccountCard } from './account-card.tsx';
import type { ConnectionStore } from './connection.ts';
import { CHARACTERS_TAB_KIND } from './characters.ts';
import { COMBAT_TAB } from '../shared/combat/editor.ts';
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

/** Sidebar summary and daily actions for the selected role. */
export function createPane(React: ReactRuntime, connection: ConnectionStore): React.ComponentType<PaneProps> {
  const { useEffect, useState, useSyncExternalStore } = React;
  const AccountCard = createAccountCard(React);

  function CheckIn({ t, role, state, busy }: { t: Translate; role: string; state: CheckInView; busy: boolean }) {
    const [time, setTime] = useState(state.time ?? '08:00');
    useEffect(() => {
      // Only read the Host's saved result. The Host owns all scheduled requests.
      function sync() {
        const now = checkInClock();
        if (state.day !== now.day || (state.time && now.time >= state.time && !state.done && !state.failure)) {
          void connection.run({ action: 'check-in-status', role });
        }
      }
      sync();
      const timer = window.setInterval(sync, 60_000);
      return () => window.clearInterval(timer);
    }, [role, state.day, state.time, state.done, state.failure]);

    function schedule(value: string | null) {
      void connection.run({ action: 'schedule-check-in', role, time: value });
    }

    return (
      <section className="wuwa-check-in">
        <div>
          <span role="status">
            {t(state.done ? 'checkedIn' : state.done === false ? 'notCheckedIn' : 'gameCheckIn')}
          </span>
          {!state.done && (
            <button type="button" disabled={busy} onClick={() => void connection.run({ action: 'check-in', role })}>
              {t('checkInNow')}
            </button>
          )}
        </div>
        {state.failure && (
          <p className="wuwa-alert" role="alert">
            {t(state.failure)}
          </p>
        )}
        <div>
          <label>
            {t('autoCheckIn')}
            <input type="time" value={time} disabled={busy} onChange={event => setTime(event.target.value)} />
          </label>
          {time !== state.time && (
            <button type="button" disabled={busy || !time} onClick={() => schedule(time)}>
              {t(state.time ? 'saveCheckIn' : 'enableCheckIn')}
            </button>
          )}
          {state.time && (
            <button type="button" disabled={busy} onClick={() => schedule(null)}>
              {t('disableCheckIn')}
            </button>
          )}
        </div>
        <p className="wuwa-secondary">{t('checkInHint')}</p>
      </section>
    );
  }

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
      <div className="wuwa-daily" aria-busy={busy}>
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
          <section className="wuwa-hint">
            <p className="wuwa-secondary">
              {connected ? (connected.roles.length ? t('bindHint') : t('empty')) : t('connectHint')}
            </p>
            {view == null && !busy && (
              <button type="button" onClick={() => void connection.run({ action: 'refresh' })}>
                {t('retry')}
              </button>
            )}
          </section>
        )}
        {role && connected?.checkIn && (
          <CheckIn key={role.id} t={t} role={role.id} state={connected.checkIn} busy={busy} />
        )}
        {busy && (
          <p role="status" className="wuwa-secondary">
            {t('loading')}
          </p>
        )}
        {status && (
          <p className="wuwa-alert" role="alert">
            {t(status.code)}
            {status.upstreamCode != null && ` (${status.upstreamCode})`}
          </p>
        )}
        <button type="button" onClick={() => tab.actions.openTab(CHARACTERS_TAB_KIND)}>
          {t('viewResonators')}
        </button>
        <button type="button" onClick={() => tab.actions.openTab(COMBAT_TAB)}>
          {t('combatTitle')}
        </button>
      </div>
    );
  };
}
