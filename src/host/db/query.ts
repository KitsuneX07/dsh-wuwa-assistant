/** Read-only SQLite execution in a disposable child process. */
import { spawn } from 'node:child_process';

export const MAX_SQL_LENGTH = 20_000;
export const QUERY_TIMEOUT = 5_000;
export const MAX_ROWS = 500;
export const MAX_BYTES = 64 * 1024;

export interface QueryLimits {
  maxRows: number;
  timeoutMs: number;
}

export type QueryOutcome =
  | { kind: 'rows'; columns: string[]; rows: unknown[][]; truncated: boolean }
  | { kind: 'failure'; message: string }
  | { kind: 'timeout' };

/**
 * The query engine runs in a child process because a synchronous
 * `DatabaseSync` call cannot be interrupted inside the Host's own event loop
 * or in a worker thread: only the process boundary can end it.
 */
const SCRIPT = `
const fs = require('node:fs');
const { DatabaseSync, constants } = require('node:sqlite');

const ALLOWED = new Set([
  constants.SQLITE_SELECT,
  constants.SQLITE_READ,
  constants.SQLITE_RECURSIVE,
  constants.SQLITE_FUNCTION,
]);
const DENIED_FUNCTIONS = new Set(['load_extension', 'readfile', 'writefile', 'edit', 'fts3_tokenizer', 'zipfile', 'shell']);

function text(error) {
  return error && typeof error.message === 'string' ? error.message : String(error);
}

function post(payload) {
  process.stdout.write(JSON.stringify(payload));
}

function cell(item) {
  if (typeof item === 'bigint') return Number(item);
  if (item instanceof Uint8Array) return '<' + item.byteLength + ' byte blob>';
  return item;
}

function refusal(error) {
  const message = text(error);
  return /not authori[sz]ed/.test(message)
    ? 'the statement is not allowed on this read-only cache: ' + message
    : message;
}

function main() {
  const request = JSON.parse(fs.readFileSync(0, 'utf8'));
  let db;
  try {
    db = new DatabaseSync(request.file, { readOnly: true });
  } catch (error) {
    post({ kind: 'failure', message: 'cannot open the local cache: ' + text(error) });
    return;
  }
  db.setAuthorizer((action, argument, name) => {
    if (action === constants.SQLITE_FUNCTION) {
      // SQLite reports the function name in the second argument, not the first.
      return DENIED_FUNCTIONS.has(String(name ?? argument).toLowerCase())
        ? constants.SQLITE_DENY
        : constants.SQLITE_OK;
    }
    return ALLOWED.has(action) ? constants.SQLITE_OK : constants.SQLITE_DENY;
  });
  let statement;
  try {
    statement = db.prepare(request.sql);
    statement.setReturnArrays(true);
  } catch (error) {
    db.close();
    post({ kind: 'failure', message: refusal(error) });
    return;
  }
  let columns;
  try {
    columns = statement.columns().map(column => column.name);
  } catch (error) {
    db.close();
    post({ kind: 'failure', message: text(error) });
    return;
  }
  const rows = [];
  let bytes = 0;
  let truncated = false;
  const started = Date.now();
  try {
    for (const row of statement.iterate()) {
      if (rows.length === request.maxRows) {
        truncated = true;
        break;
      }
      if (Date.now() - started > request.deadline) {
        post({ kind: 'timeout' });
        return;
      }
      const item = Array.from(row, cell);
      const size = Buffer.byteLength(JSON.stringify(item));
      if (bytes + size > request.maxBytes) {
        truncated = true;
        break;
      }
      bytes += size;
      rows.push(item);
    }
  } catch (error) {
    post({ kind: 'failure', message: refusal(error) });
    return;
  }
  post({ kind: 'rows', columns, rows, truncated });
}

main();
`;

/** Describe why a statement is refused, or `undefined` when it may run. */
export function checkStatement(sql: string): string | undefined {
  if (sql.trim().length === 0) return 'the query is empty';
  if (sql.length > MAX_SQL_LENGTH) return `the query is longer than ${MAX_SQL_LENGTH} characters`;
  const code = stripLiterals(sql);
  if (!/^\s*(select|with)\b/i.test(code)) return 'only SELECT and WITH ... SELECT statements may run';
  const trimmed = code.replace(/[\s;]+$/, '');
  if (trimmed.includes(';')) return 'only one statement may run';
  return undefined;
}

/** Blank out comments and quoted literals so keywords and `;` stay reliable. */
export function stripLiterals(sql: string): string {
  let out = '';
  let index = 0;
  while (index < sql.length) {
    const char = sql[index];
    const next = sql[index + 1];
    if (char === '-' && next === '-') {
      const end = sql.indexOf('\n', index);
      index = end === -1 ? sql.length : end;
      out += ' ';
      continue;
    }
    if (char === '/' && next === '*') {
      const end = sql.indexOf('*/', index + 2);
      index = end === -1 ? sql.length : end + 2;
      out += ' ';
      continue;
    }
    if (char === "'" || char === '"' || char === '`' || char === '[') {
      const close = char === '[' ? ']' : char;
      index += 1;
      while (index < sql.length) {
        if (sql[index] === close) {
          if (close !== ']' && sql[index + 1] === close) {
            index += 2;
            continue;
          }
          index += 1;
          break;
        }
        index += 1;
      }
      out += ' ';
      continue;
    }
    out += char;
    index += 1;
  }
  return out;
}

function readOutcome(stdout: string, stderr: string, code: number | null): QueryOutcome {
  try {
    const parsed = JSON.parse(stdout) as QueryOutcome;
    if (parsed.kind === 'rows' || parsed.kind === 'failure' || parsed.kind === 'timeout') return parsed;
  } catch {
    // Fall through to the exit diagnostics below.
  }
  const detail = stderr.trim();
  return {
    kind: 'failure',
    message: `the query process exited with code ${code ?? 'unknown'}${detail.length > 0 ? `: ${detail}` : ''}`,
  };
}

/** Run one statement in a child process the Host can terminate. */
export async function runReadOnlyQuery(file: string, sql: string, limits: QueryLimits): Promise<QueryOutcome> {
  const child = spawn(process.execPath, ['-e', SCRIPT], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    stdout += chunk;
  });
  child.stderr.on('data', chunk => {
    stderr += chunk;
  });
  child.stdin.on('error', () => {});
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill();
  }, limits.timeoutMs);
  const closed = new Promise<number | null>(resolve => child.once('close', code => resolve(code)));
  child.stdin.end(
    JSON.stringify({
      file,
      sql,
      maxRows: limits.maxRows,
      maxBytes: MAX_BYTES,
      deadline: Math.max(1, Math.floor(limits.timeoutMs * 0.8)),
    }),
  );
  const code = await closed;
  clearTimeout(timer);
  // The process is gone by now, so a terminated statement cannot keep running.
  if (timedOut) return { kind: 'timeout' };
  return readOutcome(stdout, stderr, code);
}
