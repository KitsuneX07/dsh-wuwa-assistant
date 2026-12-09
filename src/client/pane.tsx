import type * as React from 'react';
import { API_PATH, MOBILE_NUMBER, SMS_CODE } from '../shared/protocol.ts';
import type { ConnectionRequest, ConnectionResponse, ConnectionView, Progress, SmsTicket } from '../shared/protocol.ts';
import { isTextKey } from './locales.ts';
import type { TextKey, Translate } from './locales.ts';
import css from './pane.css';
import { createVerification } from './verification.tsx';
import type { VerificationResult } from './verification.tsx';

export interface PaneProps {
  t: Translate;
}

type TransportWindow = Window & { __DSH_TRANSPORT__?: { fetch?: typeof fetch } };

async function callHost(payload: ConnectionRequest, signal: AbortSignal): Promise<ConnectionView | SmsTicket> {
  const transport = (window as TransportWindow).__DSH_TRANSPORT__;
  const path = API_PATH.slice(1);
  const options = {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  };
  const response = await (transport?.fetch ? transport.fetch(path, options) : fetch(path, options));
  const value: ConnectionResponse = await response.json();
  if (response.ok && ('connected' in value || 'ticket' in value)) return value;
  throw new Error('error' in value ? (value.error?.code ?? 'transport') : 'transport');
}

type ReactRuntime = typeof React;

export function createPane(React: ReactRuntime): React.ComponentType<PaneProps> {
  const { useCallback, useEffect, useRef, useState } = React;
  const Verification = createVerification(React);

  return function Pane({ t }: PaneProps) {
    const [view, setView] = useState<ConnectionView | null>(null);
    const [phone, setPhone] = useState('');
    const [code, setCode] = useState('');
    const [ticket, setTicket] = useState('');
    const [waiting, setWaiting] = useState(false);
    const [captcha, setCaptcha] = useState<((result: VerificationResult) => void) | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<TextKey>();
    const active = useRef<AbortController | null>(null);
    const resend = useRef<number | undefined>(undefined);

    const run = useCallback(async (request: ConnectionRequest) => {
      if (active.current) return;
      const controller = new AbortController();
      active.current = controller;
      setBusy(true);
      setError(undefined);
      try {
        const next = await callHost(request, controller.signal);
        if (controller.signal.aborted) return;
        if ('ticket' in next) {
          setTicket(next.ticket);
          setWaiting(true);
          clearTimeout(resend.current);
          resend.current = window.setTimeout(() => setWaiting(false), next.resendIn);
          return;
        }
        setView(previous =>
          next.connected && !next.daily && previous?.connected && previous.selected === next.selected
            ? { ...next, daily: previous.daily }
            : next,
        );
        if (request.action === 'sign-in' || request.action === 'disconnect' || next.error?.code === 'login-expired') {
          setTicket('');
          setCode('');
          setPhone('');
        }
      } catch (failure) {
        if (!controller.signal.aborted) {
          const reason = failure instanceof Error ? failure.message : 'transport';
          setError(isTextKey(reason) ? reason : 'transport');
          if (reason === 'sms-expired') setTicket('');
        }
      } finally {
        if (active.current === controller) {
          active.current = null;
          setBusy(false);
        }
      }
    }, []);

    useEffect(() => {
      void run({ action: 'refresh' });
      return () => {
        const request = active.current;
        active.current = null;
        request?.abort();
        clearTimeout(resend.current);
      };
    }, [run]);

    function startVerification() {
      setError(undefined);
      setCaptcha(() => (result: VerificationResult) => {
        setCaptcha(null);
        if (result.kind === 'error') setError('captchaFailed');
        if (result.kind === 'done') void run({ action: 'send-code', phone, proof: result.proof });
      });
    }

    const status = error || view?.error?.code;
    const connection = view?.connected ? view : undefined;
    const role = connection?.roles.find(item => item.id === connection.selected);
    const daily = connection?.daily;
    const rows: [string, Progress][] = daily
      ? [
          [t('energy'), daily.energy],
          [t('activity'), daily.liveness],
          ...daily.battlePass.map((item): [string, Progress] => [item.name || t('battlePass'), item]),
        ]
      : [];

    return (
      <div className="ww-daily" aria-busy={busy}>
        <style>{css}</style>
        <section>
          <h2>{t('daily')}</h2>
          {busy && (
            <p role="status" className="ww-secondary">
              {t('loading')}
            </p>
          )}
          {status && (
            <p role="alert">
              {t(status)}
              {view?.error?.upstreamCode != null && ` (${view.error.upstreamCode})`}
            </p>
          )}
          {view == null && !busy && (
            <div>
              <button type="button" onClick={() => run({ action: 'refresh' })}>
                {t('retry')}
              </button>
            </div>
          )}
          {view?.connected === false && (
            <form
              onSubmit={event => {
                event.preventDefault();
                if (ticket && SMS_CODE.test(code) && !captcha) void run({ action: 'sign-in', ticket, code });
              }}
            >
              <p className="ww-secondary">
                {t('connect')} · {t('consent')}
              </p>
              <label>
                {t('phone')}
                <input
                  name="mobile"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  maxLength={11}
                  value={phone}
                  disabled={busy || Boolean(captcha)}
                  onChange={event => {
                    setPhone(event.target.value);
                    setTicket('');
                    setCode('');
                  }}
                />
              </label>
              <div className="ww-row">
                <button
                  type="button"
                  disabled={busy || waiting || Boolean(captcha) || !MOBILE_NUMBER.test(phone)}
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
                    disabled={busy || Boolean(captcha)}
                    onChange={event => setCode(event.target.value)}
                  />
                </label>
              )}
              {ticket && (
                <div>
                  <button type="submit" disabled={busy || Boolean(captcha) || !SMS_CODE.test(code)}>
                    {t('login')}
                  </button>
                </div>
              )}
            </form>
          )}
          {connection && (
            <section>
              {connection.roles.length > 1 && (
                <label>
                  {t('role')}
                  <select
                    value={connection.selected ?? ''}
                    disabled={busy}
                    onChange={event => run({ action: 'select-role', role: event.target.value })}
                  >
                    <option value="" disabled>
                      {t('select')}
                    </option>
                    {connection.roles.map(item => (
                      <option key={item.id} value={item.id}>
                        {item.roleName} · {item.roleId}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {connection.roles.length === 1 && role && (
                <p>
                  {role.roleName} · {role.roleId}
                </p>
              )}
              {!connection.roles.length && !status && <p>{t('empty')}</p>}
              {daily && (
                <dl>
                  {rows.map(([label, metric], index) => (
                    <div key={index} className="ww-metric">
                      <dt>{label}</dt>
                      <dd>
                        {metric.current} / {metric.total}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
              {daily && (
                <p className="ww-secondary">
                  {t('updated')} ·{' '}
                  {new Date(daily.fetchedAt).toLocaleString(document.documentElement.lang || undefined)}
                </p>
              )}
              <div className="ww-row">
                <button type="button" disabled={busy} onClick={() => run({ action: 'refresh' })}>
                  {t('refresh')}
                </button>
                <button type="button" disabled={busy} onClick={() => run({ action: 'disconnect' })}>
                  {t('disconnect')}
                </button>
              </div>
            </section>
          )}
        </section>
      </div>
    );
  };
}
