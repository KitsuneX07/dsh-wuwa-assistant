#!/usr/bin/env node
// Snapshot the pinned Nanoka game data into vendor/nanoka and .cache/nanoka.
// Deterministic: the same upstream files always produce the same snapshot and lock.
// Fails loudly instead of writing a partial snapshot.
//
// Committed: the three indexes, zh/sonata.json and every zh/echo/<id>.json.
// Locked only: zh/character/<id>.json and zh/weapon/<id>.json, which together are about 14 MB.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CACHE_ROOT, VENDOR, sha256 } from './nanoka-source.mjs';

const ORIGIN = process.env.NANOKA_ORIGIN ?? 'https://static.nanoka.cc';
const STAGING = `${VENDOR}.tmp-${process.pid}`;
const KINDS = ['character', 'weapon', 'echo'];
const MINIMUM = { character: 55, weapon: 100, echo: 150 };
const CONCURRENCY = 8;
const ATTEMPTS = 3;
const TIMEOUT = 30_000;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function remove(path) {
  rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

/** The version already pinned, unless NANOKA_VERSION asks for another one. */
function resolveVersion() {
  const requested = process.env.NANOKA_VERSION?.trim();
  if (requested) return requested;
  const path = join(VENDOR, 'source.json');
  if (existsSync(path)) {
    const version = JSON.parse(readFileSync(path, 'utf8')).version;
    if (typeof version === 'string' && version) return version;
  }
  throw new Error('set NANOKA_VERSION to the Nanoka data version to snapshot, for example NANOKA_VERSION=3.8');
}

async function fetchBody(base, path) {
  const url = `${base}/${path}`;
  let failure = 'no attempt';
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) });
      if (response.ok) return Buffer.from(await response.arrayBuffer());
      failure = `${response.status}`;
      // A missing file or a bad request will not fix itself.
      if (response.status < 500 && response.status !== 429) break;
    } catch (error) {
      failure = error.message;
    }
  }
  throw new Error(`${path}: ${failure}`);
}

async function mapPool(items, worker) {
  const queue = [...items];
  const results = new Map();
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
      while (queue.length) {
        const item = queue.shift();
        results.set(item, await worker(item));
      }
    }),
  );
  return results;
}

function parse(body, path) {
  try {
    return JSON.parse(body.toString('utf8'));
  } catch (error) {
    throw new Error(`${path} is not valid JSON: ${error.message}`);
  }
}

function validateIndex(value, kind, path) {
  assert(value && typeof value === 'object' && !Array.isArray(value), `${path} must map ids to entries`);
  const ids = Object.keys(value);
  assert(ids.length >= MINIMUM[kind], `${path}: only ${ids.length} ${kind} entries, expected at least ${MINIMUM[kind]}`);
  for (const id of ids) assert(/^\d+$/.test(id), `${path}: ${id} is not a numeric id`);
  return ids;
}

function validateSonata(value, path) {
  const sets = Object.values(value ?? {});
  assert(sets.length >= 30, `${path}: only ${sets.length} sets, expected at least 30`);
  for (const set of sets) {
    assert(Number.isInteger(set?.id) && typeof set.name === 'string', `${path}: a set lacks an id or a name`);
    const tiers = Object.entries(set.set ?? {});
    assert(tiers.length > 0, `${path}: set ${set.id} defines no piece threshold`);
    for (const [pieces, tier] of tiers) {
      assert(Number.isInteger(Number(pieces)), `${path}: set ${set.id} has a non-numeric threshold ${pieces}`);
      assert(typeof tier?.desc === 'string' && tier.desc.trim(), `${path}: set ${set.id} ${pieces}-piece text is missing`);
      assert(
        Array.isArray(tier.param) && tier.param.every(entry => typeof entry === 'string'),
        `${path}: set ${set.id} ${pieces}-piece parameters are missing`,
      );
    }
  }
}

// Identity only: a truncated or substituted response fails here. What a generator consumes is
// asserted by that generator, so unrelated upstream changes never block the snapshot.
function validateDetail(value, id, path) {
  assert(Number(value?.id) === Number(id), `${path}: id ${value?.id} does not match ${id}`);
  assert(typeof value?.name === 'string' && value.name.trim(), `${path}: name is missing`);
}

function lockOf(files) {
  return Object.fromEntries(
    [...files]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([path, body]) => [path, { bytes: body.length, sha256: sha256(body) }]),
  );
}

function sameLock(left = {}, right = {}) {
  const paths = Object.keys(left);
  return paths.length === Object.keys(right).length && paths.every(path => left[path]?.sha256 === right[path]?.sha256);
}

function matchesDisk(lock, base) {
  return Object.entries(lock).every(([path, entry]) => {
    const file = join(base, path);
    return existsSync(file) && sha256(readFileSync(file)) === entry.sha256;
  });
}

async function sync() {
  const version = resolveVersion();
  const base = `${ORIGIN}/ww/${version}`;
  const cache = join(CACHE_ROOT, version);

  const committed = new Map();
  const ids = {};
  for (const kind of KINDS) {
    const path = `${kind}.json`;
    const body = await fetchBody(base, path);
    ids[kind] = validateIndex(parse(body, path), kind, path);
    committed.set(path, body);
  }
  const sonataPath = 'zh/sonata.json';
  const sonataBody = await fetchBody(base, sonataPath);
  validateSonata(parse(sonataBody, sonataPath), sonataPath);
  committed.set(sonataPath, sonataBody);

  const locked = new Map();
  for (const kind of KINDS) {
    const paths = ids[kind].map(id => `zh/${kind}/${id}.json`);
    const bodies = await mapPool(paths, path => fetchBody(base, path));
    for (const [path, body] of bodies) {
      const id = path.slice(path.lastIndexOf('/') + 1, -'.json'.length);
      validateDetail(parse(body, path), id, path);
      (kind === 'echo' ? committed : locked).set(path, body);
    }
  }

  const lock = { committed: lockOf(committed), cached: lockOf(locked) };
  const sourcePath = join(VENDOR, 'source.json');
  const previous = existsSync(sourcePath) ? JSON.parse(readFileSync(sourcePath, 'utf8')) : null;
  if (
    previous?.version === version &&
    sameLock(previous.committed, lock.committed) &&
    sameLock(previous.cached, lock.cached) &&
    matchesDisk(lock.committed, VENDOR)
  ) {
    console.log(`up to date at ${version}`);
    return;
  }

  // Fill the cache first: a crash then leaves the committed snapshot and its lock consistent.
  for (const [path, body] of locked) {
    const file = join(cache, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, body);
  }

  try {
    remove(STAGING);
    for (const [path, body] of committed) {
      const file = join(STAGING, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, body);
    }
    const source = {
      url: base,
      version,
      syncedAt: new Date().toISOString(),
      committed: lock.committed,
      cached: lock.cached,
    };
    writeFileSync(join(STAGING, 'source.json'), `${JSON.stringify(source, null, 2)}\n`);
    remove(VENDOR);
    renameSync(STAGING, VENDOR);
  } finally {
    remove(STAGING);
  }

  console.log(
    `synced ${ids.character.length} characters, ${ids.weapon.length} weapons and ${ids.echo.length} echoes at ${version}; ` +
      `${committed.size} files committed, ${locked.size} files locked in ${cache}`,
  );
}

await sync();
