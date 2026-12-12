import type * as React from 'react';
import { DEVELOPMENT_PATH, MAX_IMPORT_BYTES } from '../shared/development.ts';
import type { DevelopmentFile, DevelopmentRequest, DevelopmentStatus } from '../shared/development.ts';
import type { ConnectionView, Issue } from '../shared/protocol.ts';
import type { ConnectionStore } from './connection.ts';
import { isTextKey } from './locales.ts';
import type { TextKey, Translate } from './locales.ts';

async function send(request: DevelopmentRequest, signal?: AbortSignal) {
  const transport = (window as Window & { __DSH_TRANSPORT__?: { fetch?: typeof fetch } }).__DSH_TRANSPORT__;
  const options = {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(request),
    signal,
  };
  const path = DEVELOPMENT_PATH.slice(1);
  const response = await (transport?.fetch ? transport.fetch(path, options) : fetch(path, options));
  const result: DevelopmentStatus | DevelopmentFile | { error: Issue } = await response.json();
  if ('error' in result) throw new Error(result.error.code);
  if (!response.ok) throw new Error('transport');
  return result;
}

function download(file: DevelopmentFile) {
  const blob = new Blob([JSON.stringify(file)], { type: 'application/json' });
  if (blob.size > MAX_IMPORT_BYTES) throw new Error('developerTooLarge');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `wuwa-dev-${file.exportedAt.slice(0, 10)}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

type ReactRuntime = typeof React;

export function createUseDevelopment(React: ReactRuntime, connection: ConnectionStore) {
  return function useDevelopment(t: Translate, view: ConnectionView | null, busy: boolean) {
    const [state, setState] = React.useState<DevelopmentStatus>();
    const [pending, setPending] = React.useState(true);
    const [error, setError] = React.useState<TextKey>();
    const [downloaded, setDownloaded] = React.useState(false);
    const [confirm, setConfirm] = React.useState(false);
    const local = state?.local ?? false;
    const imported = state?.imported;
    const disabled = busy || pending;

    React.useEffect(() => {
      const controller = new AbortController();
      void send({ action: 'status' }, controller.signal)
        .then(result => {
          if ('enabled' in result) setState(result);
        })
        .catch(() => {
          if (!controller.signal.aborted) setError('transport');
        })
        .finally(() => {
          if (!controller.signal.aborted) setPending(false);
        });
      return () => controller.abort();
    }, []);

    async function run(action: DevelopmentRequest | File) {
      setPending(true);
      setConfirm(false);
      setError(undefined);
      setDownloaded(false);
      try {
        let request: DevelopmentRequest;
        if (action instanceof File) {
          if (action.size > MAX_IMPORT_BYTES) throw new Error('developerTooLarge');
          request = { action: 'import', fileName: action.name, file: JSON.parse(await action.text()) };
        } else request = action;
        const result = await send(request);
        if ('format' in result) {
          download(result);
          setDownloaded(true);
          return;
        }
        setState(result);
        if (result.local !== local || request.action === 'import' || request.action === 'source') {
          await connection.run({ action: 'refresh' }, true);
        }
      } catch (reason) {
        const code = reason instanceof Error ? reason.message : '';
        setError(
          reason instanceof SyntaxError || code === 'bad-data'
            ? 'developerInvalid'
            : isTextKey(code)
              ? code
              : 'transport',
        );
      } finally {
        setPending(false);
      }
    }

    const section = (
      <section aria-labelledby="wuwa-developer">
        <h2 id="wuwa-developer">{t('developerSection')}</h2>
        <div className="wuwa-switch">
          <span id="wuwa-mode">{t('developerMode')}</span>
          <button
            type="button"
            role="switch"
            aria-labelledby="wuwa-mode"
            aria-describedby="wuwa-mode-hint"
            aria-checked={Boolean(state?.enabled)}
            disabled={disabled || !state}
            onClick={() => void run({ action: 'enable', enabled: !state?.enabled })}
          >
            <span className="wuwa-switch-track" aria-hidden="true">
              <span className="wuwa-switch-thumb" />
            </span>
          </button>
        </div>
        <p id="wuwa-mode-hint" className="wuwa-secondary">
          {t('developerHint')}
        </p>
        {state?.enabled && (
          <>
            <label>
              {t('developerSource')}
              <select
                className="wuwa-picker"
                disabled={disabled}
                value={local ? 'local' : 'live'}
                onChange={event => void run({ action: 'source', local: event.currentTarget.value === 'local' })}
              >
                <option value="live">{t('developerLive')}</option>
                <option value="local" disabled={!imported}>
                  {t('developerLocal')}
                </option>
              </select>
            </label>
            {imported && (
              <div className="wuwa-data-summary">
                <strong>{imported.fileName}</strong>
                <p>
                  {t('developerCount')} · {imported.loaded} / {imported.count}
                </p>
                <p>
                  {t('developerVersion')} · v{imported.schemaVersion} / {imported.pluginVersion}
                </p>
                <p>
                  {t('developerTime')} · {new Date(imported.exportedAt).toLocaleString()}
                </p>
              </div>
            )}
            <div className="wuwa-data-actions">
              <label className="wuwa-file">
                <span className="wuwa-file-button">{t('developerImport')}</span>
                <input
                  type="file"
                  className="wuwa-file-input"
                  accept=".json,application/json"
                  disabled={disabled}
                  onChange={event => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (file) void run(file);
                  }}
                />
              </label>
              <button
                type="button"
                disabled={disabled || (!local && !(view?.connected && view.selected))}
                onClick={() => void run({ action: 'export' })}
              >
                {t('developerExport')}
              </button>
              {imported && !confirm && (
                <button type="button" disabled={disabled} onClick={() => setConfirm(true)}>
                  {t('developerClear')}
                </button>
              )}
            </div>
            {confirm && (
              <div className="wuwa-data-actions">
                <p>{t('developerConfirm')}</p>
                <button type="button" onClick={() => setConfirm(false)}>
                  {t('developerCancel')}
                </button>
                <button type="button" disabled={disabled} onClick={() => void run({ action: 'clear' })}>
                  {t('developerClear')}
                </button>
              </div>
            )}
            {local && <p className="wuwa-secondary">{t('developerLocalHint')}</p>}
            {downloaded && <p role="status">{t('developerDownloaded')}</p>}
          </>
        )}
        {error && (
          <p className="wuwa-alert" role="alert">
            {t(error)}
          </p>
        )}
      </section>
    );
    return { section, pending, local, resume: () => void run({ action: 'source', local: true }) };
  };
}
