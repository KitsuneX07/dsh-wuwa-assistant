import type * as React from 'react';
import type { CommunityAccount, DailyNote, Role } from '../shared/protocol.ts';
import css from './account-card.css';
import activityIcon from './artwork/activity.webp';
import waveplateIcon from './artwork/waveplate.webp';
import type { Translate } from './locales.ts';

type ReactRuntime = typeof React;

export interface AccountCardProps {
  t: Translate;
  role: Role;
  account?: CommunityAccount;
  daily?: DailyNote;
  busy: boolean;
  onRefresh(): void;
}

/** Headerless account card: identity on the left, the two daily metrics on the right. */
export function createAccountCard(React: ReactRuntime) {
  const { useState } = React;

  return function AccountCard({ t, role, account, daily, busy, onRefresh }: AccountCardProps) {
    const avatar = account?.avatarUrl;
    const [failedAvatar, setFailedAvatar] = useState<string>();
    const [tip, setTip] = useState(false);

    return (
      <div className="wuwa-account-card">
        <style>{css}</style>
        <div className="wuwa-account-grid">
          <div className="wuwa-identity">
            {avatar && failedAvatar !== avatar ? (
              <img
                className="wuwa-avatar"
                src={avatar}
                alt=""
                referrerPolicy="no-referrer"
                onError={() => setFailedAvatar(avatar)}
              />
            ) : (
              <span className="wuwa-avatar" aria-hidden="true">
                {String.fromCodePoint(role.roleName.codePointAt(0) ?? 0x003f)}
              </span>
            )}
            <div>
              <p className="wuwa-account-name">{role.roleName}</p>
              <p className="wuwa-account-id">
                {t('uid')} <bdi>{role.roleId}</bdi>
              </p>
            </div>
          </div>
          <dl className="wuwa-metrics">
            <div className="wuwa-metric">
              <dt>
                <img src={waveplateIcon} alt="" width={30} height={30} />
                {t('energy')}
              </dt>
              <dd>
                {daily ? (
                  <>
                    <strong>{daily.energy.current}</strong> / {daily.energy.total}
                  </>
                ) : (
                  t('unavailable')
                )}
              </dd>
            </div>
            <div className="wuwa-metric">
              <dt>
                <img src={activityIcon} alt="" width={30} height={30} />
                {t('activity')}
              </dt>
              <dd>
                {daily ? (
                  <>
                    <strong>{daily.liveness.current}</strong> / {daily.liveness.total}
                  </>
                ) : (
                  t('unavailable')
                )}
              </dd>
            </div>
          </dl>
          <button
            className="wuwa-refresh"
            type="button"
            aria-label={t('refresh')}
            disabled={busy}
            onClick={onRefresh}
            onMouseEnter={() => setTip(true)}
            onMouseLeave={() => setTip(false)}
            onFocus={() => setTip(true)}
            onBlur={() => setTip(false)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
              <path
                d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path d="M21 3v5h-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {tip && (
              <span className="wuwa-tip" role="tooltip">
                {t('refresh')}
              </span>
            )}
          </button>
        </div>
      </div>
    );
  };
}
