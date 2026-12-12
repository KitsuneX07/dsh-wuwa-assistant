import { API_PATH } from '../shared/protocol.ts';
import type { ConnectionRequest, ConnectionResponse, ConnectionView, SmsTicket } from '../shared/protocol.ts';
import { isTextKey } from './locales.ts';
import type { TextKey } from './locales.ts';

export interface ConnectionState {
  view: ConnectionView | null;
  busy: boolean;
  switching?: boolean;
  error?: { code: TextKey; upstreamCode?: number; upstreamPath?: string };
}

export interface RunResult {
  ticket?: SmsTicket;
}

export interface ConnectionStore {
  getSnapshot(): ConnectionState;
  subscribe(listener: () => void): () => void;
  /** Load the connection once; later calls are no-ops. */
  ensure(): void;
  run(request: ConnectionRequest, switching?: boolean): Promise<RunResult>;
  dispose(): void;
}

type TransportWindow = Window & { __DSH_TRANSPORT__?: { fetch?: typeof fetch } };

async function callHost(payload: ConnectionRequest, signal: AbortSignal): Promise<ConnectionResponse> {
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
  if ('connected' in value || 'ticket' in value) {
    if (response.ok) return value;
  } else if (value.error && isTextKey(value.error.code)) {
    return value;
  }
  throw new Error('transport');
}

/** Shared connection state for the sidebar pane and the settings section. */
export function createConnection(): ConnectionStore {
  const listeners = new Set<() => void>();
  let state: ConnectionState = { view: null, busy: false };
  let active: AbortController | null = null;
  let started = false;
  let disposed = false;

  function publish(next: ConnectionState) {
    state = next;
    for (const listener of listeners) listener();
  }

  async function run(request: ConnectionRequest, switching = false): Promise<RunResult> {
    if (disposed || (active && !switching)) return {};
    if (switching) active?.abort();
    const controller = new AbortController();
    active = controller;
    publish(switching ? { view: null, busy: true, switching } : { ...state, busy: true, error: undefined });
    try {
      const next = await callHost(request, controller.signal);
      if (controller.signal.aborted || disposed) return {};
      if ('ticket' in next) {
        publish({ ...state, busy: false });
        return { ticket: next };
      }
      if (!('connected' in next)) {
        publish({ view: state.view, busy: false, error: next.error });
        return {};
      }
      const previous = state.view;
      if (next.connected && previous?.connected && previous.selected === next.selected) {
        if (
          request.action === 'refresh' ||
          request.action === 'check-in' ||
          request.action === 'schedule-check-in' ||
          request.action === 'check-in-status'
        ) {
          next.daily ??= previous.daily;
          if (next.checkIn && next.checkIn.day === previous.checkIn?.day) {
            next.checkIn.done ??= previous.checkIn.done;
          }
        }
      }
      publish({ view: next, busy: false });
      return {};
    } catch {
      if (controller.signal.aborted || disposed) return {};
      publish({ view: state.view, busy: false, error: { code: 'transport' } });
      return {};
    } finally {
      if (active === controller) active = null;
    }
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    ensure() {
      if (started) return;
      started = true;
      void run({ action: 'refresh' });
    },
    run,
    dispose() {
      disposed = true;
      active?.abort();
      active = null;
      listeners.clear();
    },
  };
}
