#!/usr/bin/env node
// Snapshot the WWUID weight data into vendor/wwuid.
// Deterministic: the same upstream commit always produces the same files.
// Fails loudly instead of writing a partial snapshot.

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_URL = process.env.WWUID_REPO_URL ?? 'https://github.com/MoonShadow1976/WutheringWavesUID.git';
const REF = process.env.WWUID_REF ?? 'master';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEST = resolve(ROOT, process.env.WWUID_DEST ?? 'vendor/wwuid');
const STAGING = `${DEST}.tmp-${process.pid}`;
const MAP = 'WutheringWavesUID/utils/map';
const CHARACTER_DIR = `${MAP}/character`;
const META_FILE = 'CharId2Data.json';
const MIN_CHARACTERS = 55;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function remove(path) {
  rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function gitShow(cwd, path) {
  return execFileSync('git', ['-C', cwd, 'show', `HEAD:${path}`], { stdio: ['ignore', 'pipe', 'pipe'] });
}

function readJson(path, label) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`${label} is not valid JSON: ${error.message}`);
  }
}

function validateWeight(weight, label) {
  assert(
    Array.isArray(weight.score_max) && weight.score_max.length === 3 && weight.score_max.every(n => typeof n === 'number' && n > 0),
    `${label}: score_max must be three positive numbers`,
  );
  assert(weight.main_props && typeof weight.main_props === 'object', `${label}: main_props missing`);
  assert(weight.sub_props && typeof weight.sub_props === 'object', `${label}: sub_props missing`);
  assert(Array.isArray(weight.props_grade) && weight.props_grade.length === 3, `${label}: props_grade must have three entries`);
  assert(Array.isArray(weight.total_grade) && weight.total_grade.length > 0, `${label}: total_grade missing`);
}

function validateConditions(value, label) {
  assert(Array.isArray(value), `${label}: condition file must be an array`);
  for (const [index, condition] of value.entries()) {
    assert(condition && typeof condition === 'object' && typeof condition.op === 'string', `${label}[${index}]: op missing`);
    assert(typeof condition.choose === 'string', `${label}[${index}]: choose missing`);
  }
}

function validateSnapshot(dir) {
  const characterRoot = join(dir, 'character');
  const entries = readdirSync(characterRoot, { withFileTypes: true });
  const names = entries.filter(entry => entry.isDirectory() && entry.name !== 'default').map(entry => entry.name);
  assert(names.length >= MIN_CHARACTERS, `only ${names.length} characters found, expected at least ${MIN_CHARACTERS}`);

  for (const name of names) {
    const base = join(characterRoot, name);
    validateWeight(readJson(join(base, 'calc.json'), `character/${name}/calc.json`), `character/${name}/calc.json`);
    for (const file of readdirSync(base)) {
      if (file.startsWith('condition') && file.endsWith('.json')) {
        validateConditions(readJson(join(base, file), `character/${name}/${file}`), `character/${name}/${file}`);
      }
    }
  }
  validateWeight(readJson(join(characterRoot, 'default', 'calc.json'), 'character/default/calc.json'), 'character/default/calc.json');
  readJson(join(dir, 'map', META_FILE), `map/${META_FILE}`);
  return names.length;
}

function currentCommit() {
  const sourcePath = join(DEST, 'source.json');
  if (!existsSync(sourcePath)) return null;
  try {
    return JSON.parse(readFileSync(sourcePath, 'utf8')).commit ?? null;
  } catch {
    return null;
  }
}

function sync() {
  const clone = join(tmpdir(), `wwuid-resources-${process.pid}`);

  try {
    remove(clone);
    execFileSync(
      'git',
      ['clone', '--depth', '1', '--filter=blob:none', '--sparse', '--branch', REF, REPO_URL, clone],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    git(clone, 'sparse-checkout', 'set', CHARACTER_DIR);
    assert(existsSync(join(clone, CHARACTER_DIR)), `upstream no longer has ${CHARACTER_DIR} at ${REF}`);

    const commit = git(clone, 'rev-parse', 'HEAD');
    if (commit === currentCommit() && existsSync(DEST)) {
      console.log(`up to date at ${commit}`);
      return;
    }

    remove(STAGING);
    mkdirSync(STAGING, { recursive: true });
    cpSync(join(clone, CHARACTER_DIR), join(STAGING, 'character'), { recursive: true });
    mkdirSync(join(STAGING, 'map'), { recursive: true });
    writeFileSync(join(STAGING, 'map', META_FILE), gitShow(clone, `${MAP}/${META_FILE}`));

    const characters = validateSnapshot(STAGING);
    writeFileSync(
      join(STAGING, 'source.json'),
      `${JSON.stringify({ repo: REPO_URL, ref: REF, commit, syncedAt: new Date().toISOString(), characters }, null, 2)}\n`,
    );

    remove(DEST);
    renameSync(STAGING, DEST);
    console.log(`synced ${characters} characters at ${commit}`);
  } finally {
    remove(clone);
    remove(STAGING);
  }
}

sync();
