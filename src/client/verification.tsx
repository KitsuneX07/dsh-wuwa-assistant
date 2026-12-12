import type * as React from 'react';
import { SMS_CAPTCHA_ID } from '../shared/protocol.ts';
import type { CaptchaProof } from '../shared/protocol.ts';
import type { Translate } from './locales.ts';

type VerificationResult = { kind: 'done'; proof: CaptchaProof } | { kind: 'closed' | 'error' };
type VerificationMessage = VerificationResult | { kind: 'ready' };

interface GeetestWidget {
  showCaptcha(): void;
  getValidate(): CaptchaProof | false;
  onReady(callback: () => void): void;
  onSuccess(callback: () => void): void;
  onError(callback: () => void): void;
  onClose(callback: () => void): void;
}

declare global {
  interface Window {
    initGeetest4?: (
      options: {
        captchaId: string;
        product: 'bind';
        protocol: 'https://';
        onError: () => void;
        offlineCb: () => void;
      },
      callback: (captcha: GeetestWidget) => void,
    ) => void;
  }
}

// This function runs in the sandboxed frame. It takes its configuration as an argument.
function loadVerification(captchaId: string) {
  const send = (kind: VerificationMessage['kind'], proof?: CaptchaProof) => {
    parent.postMessage({ source: 'wuwa-kuro-verification', kind, proof }, '*');
  };
  const fail = () => send('error');
  const script = document.createElement('script');
  script.src = 'https://static.geetest.com/v4/gt4.js';
  script.onerror = fail;
  script.onload = () => {
    if (typeof window.initGeetest4 !== 'function') return fail();
    window.initGeetest4(
      {
        captchaId,
        product: 'bind',
        protocol: 'https://', // The SDK otherwise inherits the iframe's blob: protocol.
        onError: fail,
        offlineCb: fail,
      },
      captcha => {
        captcha.onReady(() => {
          captcha.showCaptcha();
          send('ready');
        });
        captcha.onSuccess(() => {
          const result = captcha.getValidate();
          if (!result) return fail();
          const { lot_number, captcha_output, pass_token, gen_time } = result;
          send('done', { lot_number, captcha_output, pass_token, gen_time });
        });
        captcha.onError(fail);
        captcha.onClose(() => send('closed'));
      },
    );
  };
  document.head.append(script);
}

interface VerificationProps {
  t: Translate;
  finish(result: VerificationResult): void;
}

type ReactRuntime = typeof React;

export function createVerification(React: ReactRuntime) {
  const { useEffect, useRef, useState } = React;

  return function Verification({ t, finish }: VerificationProps) {
    const frame = useRef<HTMLIFrameElement>(null);
    const [url, setUrl] = useState<string>();
    const [ready, setReady] = useState(false);

    useEffect(() => {
      const script = `(${loadVerification.toString()})(${JSON.stringify(SMS_CAPTCHA_ID)})`;
      const html = `<!doctype html><meta charset="utf-8"><body><script>${script}</script></body>`;
      const blob = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
      const timeout = window.setTimeout(() => finish({ kind: 'error' }), 30_000);
      const onMessage = (event: MessageEvent<{ source: string } & VerificationMessage>) => {
        if (event.source !== frame.current?.contentWindow || event.origin !== 'null') return;
        const message = event.data;
        if (message?.source !== 'wuwa-kuro-verification') return;
        if (message.kind === 'ready') {
          clearTimeout(timeout);
          setReady(true);
        } else if (message.kind === 'done' || message.kind === 'error' || message.kind === 'closed') {
          finish(message);
        }
      };
      window.addEventListener('message', onMessage);
      setUrl(blob);
      return () => {
        clearTimeout(timeout);
        window.removeEventListener('message', onMessage);
        URL.revokeObjectURL(blob);
      };
    }, [finish]);

    return (
      <section>
        {!ready && (
          <p role="status" className="wuwa-secondary">
            {t('captchaLoading')}
          </p>
        )}
        <iframe ref={frame} title={t('captcha')} sandbox="allow-scripts" src={url} />
        <div>
          <button type="button" onClick={() => finish({ kind: 'closed' })}>
            {t('cancel')}
          </button>
        </div>
      </section>
    );
  };
}

export type { VerificationResult };
