import type * as React from 'react';
import { MOBILE_NUMBER, SMS_CODE } from '../shared/protocol.ts';
import type { SmsTicket } from '../shared/protocol.ts';
import { createAccountCard } from './account-card.tsx';
import { createUseDevelopment } from './development.tsx';
import type { ConnectionStore } from './connection.ts';
import type { Translate } from './locales.ts';
import controls from './controls.css';
import css from './settings.css';
import type { ThemeStore } from './theme-store.ts';
import { characterThemes } from './character-themes.ts';
import { createVerification } from './verification.tsx';
import type { VerificationResult } from './verification.tsx';

type ReactRuntime = typeof React;

export interface SettingsProps {
  t: Translate;
}

/** Wuthering Waves settings page: KuroBBS account, roles, sign-in, and appearance. */
export function createSettings(
  React: ReactRuntime,
  connection: ConnectionStore,
  theme: ThemeStore,
): React.ComponentType<SettingsProps> {
  const { useCallback, useEffect, useRef, useState, useSyncExternalStore } = React;
  const Verification = createVerification(React);
  const AccountCard = createAccountCard(React);
  const useDevelopment = createUseDevelopment(React, connection);

  return function Settings({ t }: SettingsProps) {
    const { view, busy, error } = useSyncExternalStore(connection.subscribe, connection.getSnapshot);
    const themeState = useSyncExternalStore(theme.subscribe, theme.getSnapshot);
    const [phone, setPhone] = useState('');
    const [code, setCode] = useState('');
    const [ticket, setTicket] = useState('');
    const [method, setMethod] = useState<'sms' | 'token'>('sms');
    const [token, setToken] = useState('');
    const [waiting, setWaiting] = useState(false);
    const [captcha, setCaptcha] = useState<((result: VerificationResult) => void) | null>(null);
    const resend = useRef<number | undefined>(undefined);

    useEffect(() => {
      connection.ensure();
    }, []);

    const connected = view?.connected ? view : undefined;
    const role = connected?.roles.find(item => item.id === connected.selected);
    const status = error ?? view?.error;
    const development = useDevelopment(t, view, busy || Boolean(captcha));
    const connectionBusy = busy || Boolean(captcha) || development.pending;

    useEffect(() => {
      if (!connected) return;
      setPhone('');
      setCode('');
      setTicket('');
      setToken('');
    }, [connected]);

    useEffect(() => {
      if (error?.code === 'sms-expired') setTicket('');
    }, [error]);

    useEffect(
      () => () => {
        clearTimeout(resend.current);
      },
      [],
    );

    const sendTicket = useCallback((next: SmsTicket) => {
      setTicket(next.ticket);
      setWaiting(true);
      clearTimeout(resend.current);
      resend.current = window.setTimeout(() => setWaiting(false), next.resendIn);
    }, []);

    function startVerification() {
      setCaptcha(() => (result: VerificationResult) => {
        setCaptcha(null);
        if (result.kind === 'error') return;
        if (result.kind !== 'done') return;
        void connection.run({ action: 'send-code', phone, proof: result.proof }).then(outcome => {
          if (outcome.ticket) sendTicket(outcome.ticket);
        });
      });
    }

    return (
      <div className="wuwa-settings">
        <style>{controls}</style>
        <style>{css}</style>
        <section aria-labelledby="wuwa-settings-account">
          <h2 id="wuwa-settings-account">{t('accountSection')}</h2>
          {!connected && !development.local && (
            <form
              onSubmit={event => {
                event.preventDefault();
                if (connectionBusy) return;
                if (method === 'token') {
                  if (token.trim()) void connection.run({ action: 'token-login', token });
                } else if (ticket && SMS_CODE.test(code) && !captcha) {
                  void connection.run({ action: 'sign-in', ticket, code });
                }
              }}
            >
              <label>
                {t('loginMethod')}
                <select
                  className="wuwa-picker"
                  value={method}
                  disabled={connectionBusy}
                  onChange={event => setMethod(event.target.value === 'token' ? 'token' : 'sms')}
                >
                  <option value="sms">{t('loginSms')}</option>
                  <option value="token">{t('loginToken')}</option>
                </select>
              </label>
              {method === 'sms' ? (
                <>
                  <p className="wuwa-secondary">{t('consent')}</p>
                  <label>
                    {t('phone')}
                    <input
                      name="mobile"
                      type="tel"
                      inputMode="numeric"
                      autoComplete="tel-national"
                      maxLength={11}
                      value={phone}
                      disabled={connectionBusy}
                      onChange={event => {
                        setPhone(event.target.value);
                        setTicket('');
                        setCode('');
                      }}
                    />
                  </label>
                  <div className="wuwa-actions">
                    <button
                      type="button"
                      disabled={connectionBusy || waiting || !MOBILE_NUMBER.test(phone)}
                      onClick={startVerification}
                    >
                      {t('sms')}
                    </button>
                  </div>
                  {captcha && <Verification t={t} finish={captcha} />}
                  {ticket && (
                    <label>
                      {t('code')}
                      <input
                        name="sms-code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={code}
                        disabled={connectionBusy}
                        onChange={event => setCode(event.target.value)}
                      />
                    </label>
                  )}
                  {ticket && (
                    <div className="wuwa-actions">
                      <button className="wuwa-primary" type="submit" disabled={connectionBusy || !SMS_CODE.test(code)}>
                        {t('login')}
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p className="wuwa-secondary">{t('tokenConsent')}</p>
                  <label>
                    {t('token')}
                    <textarea
                      name="token"
                      rows={3}
                      spellCheck={false}
                      autoComplete="off"
                      value={token}
                      disabled={connectionBusy}
                      onChange={event => setToken(event.target.value)}
                    />
                  </label>
                  <p className="wuwa-secondary">{t('tokenHint')}</p>
                  <div className="wuwa-actions">
                    <button className="wuwa-primary" type="submit" disabled={connectionBusy || !token.trim()}>
                      {t('login')}
                    </button>
                  </div>
                </>
              )}
            </form>
          )}
          {development.local && !connected && (
            <button type="button" disabled={connectionBusy} onClick={development.resume}>
              {t('developerResume')}
            </button>
          )}
          {development.local && connected && connected.roles.length > 1 && (
            <label>
              {t('bindRole')}
              <select
                className="wuwa-picker"
                value={connected.selected}
                disabled={connectionBusy}
                onChange={event => void connection.run({ action: 'select-role', role: event.target.value })}
              >
                {connected.roles.map(item => (
                  <option key={item.id} value={item.id}>
                    {item.roleName}
                  </option>
                ))}
              </select>
            </label>
          )}
          {connected && role && (
            <AccountCard
              t={t}
              role={role}
              account={connected.account}
              daily={connected.daily}
              busy={busy}
              onRefresh={() => void connection.run({ action: 'refresh' })}
            />
          )}
          {connected && !role && (
            <div className="wuwa-actions">
              {connected.roles.length > 0 ? (
                <label>
                  {t('bindRole')}
                  <select
                    className="wuwa-picker"
                    value=""
                    disabled={busy}
                    onChange={event => void connection.run({ action: 'select-role', role: event.target.value })}
                  >
                    <option value="" disabled>
                      {t('select')}
                    </option>
                    {connected.roles.map(item => (
                      <option key={item.id} value={item.id}>
                        {item.roleName} · {item.roleId}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p className="wuwa-secondary">{t('empty')}</p>
              )}
              <button type="button" disabled={busy} onClick={() => void connection.run({ action: 'refresh' })}>
                {t('refresh')}
              </button>
            </div>
          )}
          {connected && (
            <div className="wuwa-actions">
              <button type="button" disabled={busy} onClick={() => void connection.run({ action: 'disconnect' })}>
                {t('disconnect')}
              </button>
            </div>
          )}
          {status && (
            <p className="wuwa-alert" role="alert">
              {t(status.code)}
              {status.upstreamCode != null && ` (${status.upstreamCode})`}
              {status.upstreamPath && <code> · {status.upstreamPath}</code>}
            </p>
          )}
        </section>

        <section aria-labelledby="wuwa-settings-appearance">
          <h2 id="wuwa-settings-appearance">{t('appearanceSection')}</h2>
          <label>
            {t('characterTheme')}
            <select
              className="wuwa-picker"
              value={themeState.theme?.id ?? ''}
              disabled={themeState.pending}
              onChange={event => void theme.select(event.target.value)}
            >
              <option value="">{t('themeDefault')}</option>
              {characterThemes.map(item => (
                <option key={item.id} value={item.id}>
                  {t(item.label)}
                </option>
              ))}
            </select>
          </label>
          {themeState.theme && (
            <>
              <label className="wuwa-file">
                <span>{t('themeImportBackground')}</span>
                <span className="wuwa-file-button" aria-hidden="true">
                  {t('chooseImage')}
                </span>
                <input
                  className="wuwa-file-input"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={themeState.pending}
                  onChange={event => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (file) void theme.importBackground(file);
                  }}
                />
              </label>
              {themeState.customBackgroundName && (
                <div className="wuwa-wallpaper">
                  <span className="wuwa-secondary">{themeState.customBackgroundName}</span>
                  <button type="button" disabled={themeState.pending} onClick={() => void theme.resetBackground()}>
                    {t('themeResetBackground')}
                  </button>
                </div>
              )}
            </>
          )}
          {themeState.error && (
            <p className="wuwa-alert" role="alert">
              {t(themeState.error)}
            </p>
          )}
          <div className="wuwa-switch">
            <span id="wuwa-settings-echo-scores">{t('showEchoScores')}</span>
            <button
              type="button"
              role="switch"
              aria-checked={themeState.showEchoScores}
              aria-labelledby="wuwa-settings-echo-scores"
              aria-describedby="wuwa-settings-echo-scores-hint"
              disabled={themeState.pending}
              onClick={() => void theme.setShowEchoScores(!themeState.showEchoScores)}
            >
              <span className="wuwa-switch-track" aria-hidden="true">
                <span className="wuwa-switch-thumb" />
              </span>
            </button>
          </div>
          <p id="wuwa-settings-echo-scores-hint" className="wuwa-secondary">
            {t('showEchoScoresHint')}
          </p>
        </section>
        {development.section}
      </div>
    );
  };
}
