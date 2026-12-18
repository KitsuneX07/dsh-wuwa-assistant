#!/usr/bin/env node
// Prepare the public Nanoka weapon snapshots that the offline reconstruction needs.
//
//   node tools/combat-panel/prepare-weapon-data.mjs            # fetch what is missing, then stop
//   node tools/combat-panel/prepare-weapon-data.mjs --check    # no network: report what the cache holds
//   node tools/combat-panel/prepare-weapon-data.mjs --force    # re-fetch every id
//
// This is the only step that uses the network. It reads the equipment list (weapon ids only) from the
// KuroBBS development export, asks one public URL per id on `static.nanoka.cc`, and writes the raw
// responses into an isolated cache directory outside the repository. Nothing about the account is
// sent: every request is a plain GET for a public game-data file, with no credential, cookie or
// identifier. `verify-kernel.mjs` reads this cache offline.
//
// The DSH `wuwa.sqlite` cache is only *read* here, as an optional fallback: a weapon already present
// there for the pinned version and language is copied out instead of being downloaded again. The
// database itself is never written.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DEFAULT_EXPORT = join(ROOT, 'slop', 'ww-dev-data', 'wuwa-dev-2026-12-13.json');
export const PUBLIC_ORIGIN = 'https://static.nanoka.cc';
export const DEFAULT_VERSION = '3.8';
export const DEFAULT_LANG = 'zh';

/** The prepared cache lives under DSH_HOME, in its own subtree, never inside the wuwa_db cache. */
export function defaultCacheRoot(home = process.env.DSH_HOME) {
  const root = home?.trim() ? home : join(homedir(), '.dsh');
  return join(root, 'cache', 'combat-panel', 'public');
}

export function cacheDirFor(root, version, lang) {
  return join(root, String(version), String(lang));
}

export function weaponCachePath(dir, id) {
  return join(dir, 'weapon', `${id}.json`);
}

/** Every `<version>/<lang>/weapon/*.json` file in one prepared cache directory. */
export function readPreparedWeapons(dir) {
  const byId = new Map();
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  } catch {
    manifest = undefined;
  }
  const ids = Array.isArray(manifest?.ids) ? manifest.ids : [];
  for (const id of ids) {
    try {
      const detail = JSON.parse(readFileSync(weaponCachePath(dir, id), 'utf8'));
      byId.set(Number(id), detail);
    } catch {
      // A file listed in the manifest but unreadable is reported as unreadable, not as an empty detail.
      byId.set(Number(id), undefined);
    }
  }
  return { dir, manifest, byId };
}

/** Public URL of one weapon detail; the version and language are always part of the path. */
export function weaponUrl(version, lang, id) {
  return `${PUBLIC_ORIGIN}/ww/${version}/${lang}/weapon/${id}.json`;
}

function homePath(path) {
  const root = process.env.DSH_HOME?.trim() ? process.env.DSH_HOME : join(homedir(), '.dsh');
  const inside = relative(root, path);
  if (!inside.startsWith('..') && !inside.startsWith('/')) return `$DSH_HOME/${inside.replace(/\\/g, '/')}`;
  return basename(path);
}

/** Distinct weapon ids in the export, with the level/breach/refinement the characters use them at. */
export function equipmentFromExport(exportPath = DEFAULT_EXPORT) {
  const exported = JSON.parse(readFileSync(exportPath, 'utf8'));
  const characters = exported.data?.roles?.[0]?.roster?.characters ?? [];
  const byWeapon = new Map();
  for (const character of characters) {
    const weapon = character.weapon;
    if (!weapon?.id) continue;
    const entry = byWeapon.get(Number(weapon.id)) ?? {
      id: Number(weapon.id),
      name: String(weapon.name ?? ''),
      uses: [],
    };
    entry.uses.push({ level: Number(weapon.level), breach: Number(weapon.breach ?? 0), resonanceLevel: Number(weapon.resonanceLevel ?? 1) });
    byWeapon.set(entry.id, entry);
  }
  return [...byWeapon.values()].sort((left, right) => left.id - right.id);
}

/**
 * Copy a weapon detail out of the read-only DSH cache when it is already there for exactly this
 * version and language. Returns the raw JSON text, so the prepared file keeps the upstream shape.
 */
export function readFromDshCache(dbPath, version, lang, id) {
  if (!dbPath) return undefined;
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
  } catch {
    return undefined;
  }
  try {
    const row = db
      .prepare("SELECT data FROM nanoka WHERE version = ? AND lang = ? AND kind = 'weapon' AND id = ? AND level = 'detail'")
      .get(String(version), String(lang), String(id));
    return row ? String(row.data) : undefined;
  } catch {
    return undefined;
  } finally {
    db.close();
  }
}

function usable(raw) {
  try {
    const detail = JSON.parse(raw);
    if (Number(detail.id) === undefined) return false;
    if (!detail.stats || typeof detail.stats !== 'object') return false;
    if (flatParams(detail.param).some((slot) => !Array.isArray(slot) && slot !== undefined)) return false;
    return true;
  } catch {
    return false;
  }
}

export function flatParams(param) {
  return Array.isArray(param) ? param : [];
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function fetchOne(url, { retries, delay, fetchImpl = fetch }) {
  const attempts = [];
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (attempt > 0) await sleep(Math.min(delay * 2 ** attempt, 60_000));
    let response;
    try {
      response = await fetchImpl(url, { headers: { accept: 'application/json' } });
    } catch (error) {
      attempts.push(`network: ${error.message}`);
      continue;
    }
    if (response.status === 200) {
      const body = await response.text();
      if (!usable(body)) {
        attempts.push('200 but unusable body');
        continue;
      }
      return { body, status: 200, attempts };
    }
    // A Cloudflare challenge is not a data error: it is a temporary block on the caller's address.
    const mitigated = response.headers.get('cf-mitigated');
    attempts.push(`http ${response.status}${mitigated ? ` (${mitigated})` : ''}`);
    await response.body?.cancel();
    if (response.status !== 403 && response.status !== 429 && response.status < 500) break;
  }
  return { status: attempts.at(-1)?.startsWith('http') ? Number(attempts.at(-1).slice(5, 8)) : 0, attempts };
}

/**
 * Prepare (or check) the public weapon snapshots.
 * @param options.exportPath KuroBBS development export, used only for the weapon id list
 * @param options.cacheRoot  isolated cache root (default: `$DSH_HOME/cache/combat-panel/public`)
 * @param options.version    pinned game version; never resolved from the live manifest silently
 * @param options.lang       pinned language
 * @param options.check      no network at all
 * @param options.force      re-fetch even when the file exists
 * @param options.dshDb      optional read-only DSH cache used as a copy source before downloading
 */
export async function prepareWeaponData({
  exportPath = DEFAULT_EXPORT,
  cacheRoot = defaultCacheRoot(),
  version = DEFAULT_VERSION,
  lang = DEFAULT_LANG,
  check = false,
  force = false,
  retries = 3,
  delay = 2500,
  dshDb,
  fetchImpl,
} = {}) {
  const equipment = equipmentFromExport(exportPath);
  const dir = cacheDirFor(cacheRoot, version, lang);
  mkdirSync(join(dir, 'weapon'), { recursive: true });

  const entries = [];
  for (const weapon of equipment) {
    const file = weaponCachePath(dir, weapon.id);
    let raw;
    let origin;
    if (!force) {
      try {
        raw = readFileSync(file, 'utf8');
        origin = 'cache';
      } catch {
        raw = undefined;
      }
    }
    if (raw === undefined && !check) {
      raw = readFromDshCache(dshDb, version, lang, weapon.id);
      if (raw !== undefined) origin = 'dsh-cache';
    }
    if (raw === undefined && !check) {
      const result = await fetchOne(weaponUrl(version, lang, weapon.id), { retries, delay, fetchImpl });
      if (result.body !== undefined) {
        raw = result.body;
        origin = 'static.nanoka.cc';
      } else {
        entries.push({ ...weapon, state: 'missing', attempts: result.attempts });
        continue;
      }
      await sleep(delay);
    }
    if (raw === undefined) {
      entries.push({ ...weapon, state: 'missing', attempts: ['not prepared; --check does not fetch'] });
      continue;
    }
    if (origin !== 'cache') writeFileSync(file, raw, 'utf8');
    entries.push({ ...weapon, state: 'ready', origin });
  }

  const manifest = {
    source: `${PUBLIC_ORIGIN}/ww/${version}/${lang}/weapon/<id>.json`,
    version: String(version),
    lang: String(lang),
    kind: 'weapon',
    preparedAt: new Date().toISOString(),
    ids: entries.filter((entry) => entry.state === 'ready').map((entry) => entry.id),
    missing: entries.filter((entry) => entry.state !== 'ready').map((entry) => entry.id),
  };
  if (!check) writeFileSync(join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  return { version, lang, dir, entries, manifest };
}

/** Human-readable summary: counts, versions, origins and the cache location. No roster, no account. */
export function describePreparation(result) {
  const ready = result.entries.filter((entry) => entry.state === 'ready');
  const missing = result.entries.filter((entry) => entry.state !== 'ready');
  const byOrigin = new Map();
  for (const entry of ready) byOrigin.set(entry.origin, (byOrigin.get(entry.origin) ?? 0) + 1);
  const out = [
    `公开武器数据准备：版本 ${result.version}，语言 ${result.lang}`,
    `  来源模板: ${PUBLIC_ORIGIN}/ww/${result.version}/${result.lang}/weapon/<id>.json`,
    `  隔离缓存: ${homePath(result.dir)}`,
    `  装备武器: ${result.entries.length} 种；就绪 ${ready.length}，缺失 ${missing.length}`,
    `  获取方式: ${[...byOrigin].map(([origin, count]) => `${origin} ${count}`).join('；') || '无'}`,
  ];
  for (const entry of missing) {
    out.push(`  缺失 ${entry.id}: ${entry.attempts.join(' / ')}`);
  }
  if (missing.length > 0) {
    out.push('  缺失的武器在复算里记为「资料缺失」，不会被当作零，也不会退回默认假设。');
  }
  return `${out.join('\n')}\n`;
}

function parseArgs(argv) {
  const options = {
    exportPath: DEFAULT_EXPORT,
    cacheRoot: defaultCacheRoot(),
    version: DEFAULT_VERSION,
    lang: DEFAULT_LANG,
    check: false,
    force: false,
    retries: 3,
    delay: 2500,
    dshDb: process.env.DSH_HOME?.trim()
      ? join(process.env.DSH_HOME.trim(), 'cache', 'wuwa-db', 'wuwa.sqlite')
      : join(homedir(), '.dsh', 'cache', 'wuwa-db', 'wuwa.sqlite'),
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--check' || argument === '--verify') options.check = true;
    else if (argument === '--force') options.force = true;
    else if (argument === '--export') options.exportPath = resolve(argv[(index += 1)]);
    else if (argument === '--cache') options.cacheRoot = resolve(argv[(index += 1)]);
    else if (argument === '--version') options.version = argv[(index += 1)];
    else if (argument === '--lang') options.lang = argv[(index += 1)];
    else if (argument === '--retries') options.retries = Number(argv[(index += 1)]);
    else if (argument === '--delay') options.delay = Number(argv[(index += 1)]);
    else if (argument === '--no-dsh-cache') options.dshDb = undefined;
    else if (argument === '--help' || argument === '-h') options.help = true;
    else throw new Error(`unknown argument: ${argument}`);
  }
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(
      [
        'node tools/combat-panel/prepare-weapon-data.mjs [--check|--verify] [--force]',
        '  [--export <file>] [--cache <dir>] [--version 3.8] [--lang zh]',
        '  [--retries 3] [--delay 2500] [--no-dsh-cache]',
        '',
        'Fetches the public Nanoka weapon snapshots the offline reconstruction needs and writes them',
        'into an isolated cache outside the repository. Nothing about the account is transmitted.',
        '',
      ].join('\n'),
    );
    return 0;
  }
  const result = await prepareWeaponData(options);
  process.stdout.write(describePreparation(result));
  return result.manifest.missing.length === 0 ? 0 : 1;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const code = await main();
  process.exitCode = code;
}
