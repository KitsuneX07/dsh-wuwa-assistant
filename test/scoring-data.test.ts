import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import generated from '../src/shared/scoring/weights.generated.json' with { type: 'json' };

const characterRoot = new URL('../vendor/wwuid/character/', import.meta.url);
const mapFile = new URL('../vendor/wwuid/map/CharId2Data.json', import.meta.url);
const sourceFile = new URL('../vendor/wwuid/source.json', import.meta.url);

function filesIn(directory: URL): Record<string, unknown> {
  const files: Record<string, unknown> = {};
  for (const file of readdirSync(directory).sort()) {
    if (file.endsWith('.json')) files[file] = JSON.parse(readFileSync(new URL(file, directory), 'utf8'));
  }
  return files;
}

test('regenerates the bundled weights from vendor/wwuid', () => {
  const source = JSON.parse(readFileSync(sourceFile, 'utf8')) as { repo: string; ref: string; commit: string };
  const map = JSON.parse(readFileSync(mapFile, 'utf8')) as Record<string, { name: string }>;
  const directories = readdirSync(characterRoot, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .sort();

  const weights: Record<string, Record<string, unknown>> = {};
  for (const name of directories) {
    if (name !== 'default') weights[name] = filesIn(new URL(`${name}/`, characterRoot));
  }

  const characters = Object.fromEntries(
    Object.entries(map)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([roleId, value]) => [roleId, { name: value.name }]),
  );

  const expected = {
    source: { repo: source.repo, ref: source.ref, commit: source.commit },
    characters,
    default: filesIn(new URL('default/', characterRoot)),
    weights,
  };

  assert.deepEqual(generated, expected);
});
