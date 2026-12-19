// Shared reader for the pinned Nanoka snapshot in vendor/nanoka.
//
// vendor/nanoka commits the small files and locks the large ones. Character and weapon details are
// about 14 MB, so they stay out of git: source.json records their sha256 and tools/sync-nanoka.mjs
// downloads them into .cache/nanoka/<version>/. Every read verifies the hash.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const VENDOR = join(ROOT, 'vendor', 'nanoka');
export const CACHE_ROOT = join(ROOT, '.cache', 'nanoka');

export const SYNC_HINT = 'run "npm run sync:nanoka"';

export function sha256(body) {
  return createHash('sha256').update(body).digest('hex');
}

/** The lock written by tools/sync-nanoka.mjs: where the data came from and what each file hashes to. */
export function readSource() {
  const path = join(VENDOR, 'source.json');
  if (!existsSync(path)) throw new Error(`missing ${path}: ${SYNC_HINT}`);
  const source = JSON.parse(readFileSync(path, 'utf8'));
  if (typeof source?.version !== 'string' || !source.version) throw new Error(`${path} has no version: ${SYNC_HINT}`);
  if (!source.committed || !source.cached) throw new Error(`${path} has no file locks: ${SYNC_HINT}`);
  return source;
}

export function cachedPath(source, relative) {
  return join(CACHE_ROOT, source.version, relative);
}

function readVerified(path, relative, lock) {
  if (!lock) throw new Error(`${relative} is not locked in vendor/nanoka/source.json: ${SYNC_HINT}`);
  if (!existsSync(path)) throw new Error(`missing ${path}: ${SYNC_HINT}`);
  const body = readFileSync(path);
  if (sha256(body) !== lock.sha256) throw new Error(`${relative} does not match its locked sha256: ${SYNC_HINT}`);
  try {
    return JSON.parse(body.toString('utf8'));
  } catch (error) {
    throw new Error(`${relative} is not valid JSON: ${error.message}`);
  }
}

/** Read one file committed under vendor/nanoka. */
export function readCommitted(source, relative) {
  return readVerified(join(VENDOR, relative), relative, source.committed[relative]);
}

/** Read one locked file from .cache/nanoka/<version>. */
export function readCached(source, relative) {
  return readVerified(cachedPath(source, relative), relative, source.cached[relative]);
}
