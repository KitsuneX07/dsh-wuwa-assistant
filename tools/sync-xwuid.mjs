#!/usr/bin/env node
// Snapshot the XWUID weight data into vendor/xwuid.
// Deterministic: the same upstream commit always produces the same files.
// Fails loudly instead of writing a partial snapshot.

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_URL = process.env.XWUID_REPO_URL ?? 'https://cnb.cool/loping151/XutheringWavesUID-Resources.git';
const REF = process.env.XWUID_REF ?? 'main';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEST = resolve(ROOT, process.env.XWUID_DEST ?? 'vendor/xwuid');
const STAGING = `${DEST}.tmp-${process.pid}`;
const MAP = 'XutheringWavesUID/resource/map';
const CHARACTER_DIR = `${MAP}/character`;
const META_FILES = ['CharId2Data.json', 'id2name.json'];
const MIN_CHARACTERS = 60;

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

function validateSnapshot(dir) {
  const characterRoot = join(dir, 'character');
  const entries = readdirSync(characterRoot, { withFileTypes: true });
  const ids = entries.filter(entry => entry.isDirectory() && /^\d{4}$/.test(entry.name)).map(entry => entry.name);
  assert(ids.length >= MIN_CHARACTERS, `only ${ids.length} characters found, expected at least ${MIN_CHARACTERS}`);

  for (const id of ids) {
    validateWeight(readJson(join(characterRoot, id, 'calc.json'), `character/${id}/calc.json`), `character/${id}/calc.json`);
  }
  validateWeight(readJson(join(characterRoot, 'default', 'calc.json'), 'character/default/calc.json'), 'character/default/calc.json');

  for (const name of META_FILES) {
    readJson(join(dir, 'map', name), `map/${name}`);
  }
  return ids.length;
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
  const clone = join(tmpdir(), `xwuid-resources-${process.pid}`);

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
    for (const name of META_FILES) {
      writeFileSync(join(STAGING, 'map', name), gitShow(clone, `${MAP}/${name}`));
    }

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
