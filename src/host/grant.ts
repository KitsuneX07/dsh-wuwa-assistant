import type { CommunityAccount, IssueCode, Role } from '../shared/protocol.ts';
import { KuroError } from './kuro.ts';
import type { KuroSession } from './kuro.ts';

const RECORD = 'dsh-wuwa-assistant/kuro-cn';

export interface Grant extends KuroSession {
  account?: CommunityAccount;
  // Set once the account profile was fetched, or arrived complete from sign-in.
  accountComplete?: boolean;
  roles?: Role[];
  selected?: string;
  checkIn?: { time?: string; attempted?: string; failure?: IssueCode };
}

type GrantRecord = { kind: 'grant'; payload: Grant };
type CredentialRecord = { kind: 'grant'; payload?: Grant } | { kind: 'api-key' };

export interface Credentials {
  readRecord(key: string): Promise<CredentialRecord | undefined>;
  modifyRecord(key: string, edit: () => GrantRecord): Promise<unknown>;
  deleteRecord(key: string): Promise<unknown>;
}

export interface GrantAccess {
  read(): Promise<Grant | undefined>;
  assertCurrent(): void;
  save(grant: Grant): Promise<void>;
  expire(): Promise<void>;
  replace(grant?: Grant): Promise<void>;
}

export function createGrantStore(credentials: Credentials) {
  let revision = 0;
  let pending = Promise.resolve();

  // Only credential I/O is serialized. Upstream requests run outside this queue.
  function enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = pending.then(operation);
    pending = result.then(
      () => {},
      () => {},
    );
    return result;
  }

  return function access(signal: AbortSignal): GrantAccess {
    let expected = revision;

    function assertCurrent(): void {
      signal.throwIfAborted();
      if (expected !== revision) throw new KuroError('cancelled');
    }

    function write(grant: Grant | undefined, replace: boolean): Promise<void> {
      return enqueue(async () => {
        const check = replace ? () => signal.throwIfAborted() : assertCurrent;
        check();
        if (grant) {
          await credentials.modifyRecord(RECORD, () => {
            check();
            return { kind: 'grant', payload: grant };
          });
        } else {
          await credentials.deleteRecord(RECORD);
        }
        expected = ++revision;
      });
    }

    return {
      async read(): Promise<Grant | undefined> {
        return enqueue(async () => {
          signal.throwIfAborted();
          const record = await credentials.readRecord(RECORD);
          expected = revision;
          return record?.kind === 'grant' ? record.payload : undefined;
        });
      },
      assertCurrent,
      save: (grant: Grant) => write(grant, false),
      expire: () => write(undefined, false),
      // Successful sign-in and explicit disconnect supersede every earlier read.
      replace: (grant?: Grant) => write(grant, true),
    };
  };
}
