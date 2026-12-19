import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import generated from '../src/combat/builds/stats.generated.json' with { type: 'json' };

interface Lock {
  bytes: number;
  sha256: string;
}

interface Source {
  version: string;
  cached: Record<string, Lock>;
}

const root = new URL('../', import.meta.url);
const source = JSON.parse(readFileSync(new URL('vendor/nanoka/source.json', root), 'utf8')) as Source;
const cache = new URL(`.cache/nanoka/${source.version}/`, root);

// Character and weapon details stay out of git, so a fresh clone cannot rebuild the stats.
const missing = Object.keys(source.cached).filter(relative => !existsSync(new URL(relative, cache)));
const skip = missing.length > 0 ? `${missing.length} locked files are missing: run "npm run sync:nanoka"` : false;

test('pins the combat stats version to the Nanoka snapshot', () => {
  assert.equal(generated.version, source.version);
});

test('regenerates the bundled stats from the locked Nanoka cache', { skip }, () => {
  for (const [relative, lock] of Object.entries(source.cached)) {
    const body = readFileSync(new URL(relative, cache));
    assert.equal(body.length, lock.bytes, `${relative} size`);
    assert.equal(createHash('sha256').update(body).digest('hex'), lock.sha256, `${relative} sha256`);
  }

  const directory = mkdtempSync(join(tmpdir(), 'wuwa-stats-'));
  const output = join(directory, 'stats.generated.json');
  try {
    execFileSync(process.execPath, [fileURLToPath(new URL('tools/gen-combat-stats.mjs', root))], {
      env: { ...process.env, NANOKA_STATS_OUTPUT: output },
      stdio: 'pipe',
    });
    assert.equal(
      readFileSync(output, 'utf8'),
      readFileSync(new URL('src/combat/builds/stats.generated.json', root), 'utf8'),
      'the committed stats differ from what the locked snapshot produces',
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
