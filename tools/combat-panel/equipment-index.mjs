// Input: the versioned Nanoka echo and weapon indices saved as <kind>-index.json.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { EFFECT_DATA_VERSION } from '../../src/shared/effects/types.ts';

const [dir, version] = process.argv.slice(2);
assert.equal(version, EFFECT_DATA_VERSION);
async function index(kind, convert) {
  const data = JSON.parse(await readFile(join(dir, `${kind}-index.json`), 'utf8'));
  assert.ok(Object.keys(data).length);
  return Object.fromEntries(Object.entries(data).map(([id, item]) => {
    assert.ok(/^\d+$/.test(id));
    return [id, convert(item)];
  }));
}
const names = new Set();
const echoes = await index('echo', ({intensity, group, zh}) => {
  assert.ok(zh && !names.has(zh));
  names.add(zh);
  const cost = [1, 3, 4, 4][intensity];
  assert.ok(cost && Array.isArray(group) && group.every(Number.isInteger));
  return {cost, sets: group, name: zh};
});
const weapons = await index('weapon', ({type}) => {
  assert.ok(Number.isInteger(type));
  return type;
});
await writeFile(new URL('../../src/host/combat/equipment.generated.json', import.meta.url), JSON.stringify({version, echoes, weapons}) + '\n');
