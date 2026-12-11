#!/usr/bin/env node
// Bundle the WWUID weight snapshot into one typed JSON module for the client.
// Deterministic: vendor/wwuid alone decides the output bytes.

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const VENDOR = join(ROOT, 'vendor', 'wwuid');
const CHARACTER_ROOT = join(VENDOR, 'character');
const MAP_FILE = join(VENDOR, 'map', 'CharId2Data.json');
const SOURCE_FILE = join(VENDOR, 'source.json');
const OUTPUT = join(ROOT, 'src', 'shared', 'scoring', 'weights.generated.json');

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function collect() {
  assert(existsSync(CHARACTER_ROOT), `missing ${CHARACTER_ROOT}`);
  const characters = readJson(MAP_FILE);
  const source = readJson(SOURCE_FILE);
  const directories = readdirSync(CHARACTER_ROOT, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .sort();

  assert(directories.includes('default'), 'character/default is missing');

  const defaultFiles = {};
  for (const file of readdirSync(join(CHARACTER_ROOT, 'default')).sort()) {
    if (file.endsWith('.json')) defaultFiles[file] = readJson(join(CHARACTER_ROOT, 'default', file));
  }
  assert(defaultFiles['calc.json'], 'character/default/calc.json is missing');

  const weights = {};
  for (const name of directories) {
    if (name === 'default') continue;
    const files = {};
    for (const file of readdirSync(join(CHARACTER_ROOT, name)).sort()) {
      if (!file.endsWith('.json')) continue;
      files[file] = readJson(join(CHARACTER_ROOT, name, file));
    }
    assert(files['calc.json'], `character/${name}/calc.json is missing`);
    weights[name] = files;
  }

  const mapped = Object.fromEntries(
    Object.entries(characters)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([roleId, value]) => [roleId, { name: value.name }]),
  );

  return {
    source: { repo: source.repo, ref: source.ref, commit: source.commit },
    characters: mapped,
    default: defaultFiles,
    weights,
  };
}

const data = collect();
writeFileSync(OUTPUT, `${JSON.stringify(data, null, 2)}\n`);
console.log(`bundled ${Object.keys(data.weights).length} characters into ${OUTPUT}`);
