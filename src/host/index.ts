import { API_PATH, asRecord, CHARACTERS_PATH } from '../shared/protocol.ts';
import type { CharactersResponse, ConnectionResponse } from '../shared/protocol.ts';
import { createAccount, issue } from './account.ts';
import type { Credentials } from './grant.ts';
import { KuroError } from './kuro.ts';

export const inject = ['connection', 'credentials'];

type Disposer = () => void | Promise<void>;

export interface ConnectionRoute {
  path: string;
  methods: readonly ['POST'];
  requestBody: 'streaming';
  fetch(request: Request): Promise<Response>;
}

export interface HostContext {
  effect(setup: () => Disposer): void;
  connection: { fetch: { register(route: ConnectionRoute): Disposer } };
  credentials: Credentials;
}

function json(value: ConnectionResponse | CharactersResponse, status = 200): Response {
  return Response.json(value, { status, headers: { 'cache-control': 'no-store' } });
}

async function readInput(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get('content-type')?.split(';', 1)[0] !== 'application/json' || !request.body) {
    throw new KuroError('invalid-input');
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 8192) {
        // The carrier drains the rest once the handler returns.
        void reader.cancel().catch(() => {});
        throw new KuroError('invalid-input');
      }
      text += decoder.decode(value, { stream: true });
    }
    const input = asRecord(JSON.parse(text + decoder.decode()));
    if (input) return input;
  } catch {
    request.signal.throwIfAborted();
  } finally {
    reader.releaseLock();
  }
  throw new KuroError('invalid-input');
}

export function apply(ctx: HostContext): void {
  const lifecycle = new AbortController();
  const account = createAccount(ctx.credentials);

  function register(
    path: string,
    operate: (input: Record<string, unknown>, signal: AbortSignal) => Promise<ConnectionResponse | CharactersResponse>,
  ): void {
    let busy = false;
    ctx.effect(() =>
      ctx.connection.fetch.register({
        path,
        methods: ['POST'],
        requestBody: 'streaming',
        async fetch(request) {
          const signal = AbortSignal.any([request.signal, lifecycle.signal]);
          try {
            const input = await readInput(request);
            signal.throwIfAborted();
            if (busy) throw new KuroError('busy');
            busy = true;
            try {
              return json(await operate(input, signal));
            } finally {
              busy = false;
            }
          } catch (error) {
            if (signal.aborted) return json({ error: { code: 'cancelled' } }, 408);
            const failure = issue(error);
            return json({ error: failure }, failure.code === 'cancelled' ? 408 : failure.code === 'busy' ? 409 : 400);
          }
        },
      }),
    );
  }

  register(API_PATH, account.operate);
  register(CHARACTERS_PATH, (input, signal) => {
    const action = input.action;
    if (action !== 'list' && action !== 'update') throw new KuroError('invalid-input');
    let ids: number[] | undefined;
    if (action === 'update' && input.ids !== undefined) {
      if (!Array.isArray(input.ids) || input.ids.some(id => typeof id !== 'number' || !Number.isInteger(id))) {
        throw new KuroError('invalid-input');
      }
      ids = input.ids as number[];
    }
    return account.characters(action, ids, signal);
  });
  ctx.effect(() => () => {
    lifecycle.abort();
    account.dispose();
  });
}
