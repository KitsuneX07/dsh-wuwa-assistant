import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { prepareEcho } from '../src/combat/echoes/registry.ts';
import { templateCharacter } from '../src/combat/builds/templates.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import leadGenerated from '../src/shared/effects/lead-echo-effects.generated.json' with { type: 'json' };
import sonataGenerated from '../src/shared/effects/sonata-effects.generated.json' with { type: 'json' };
import { EFFECT_DATA_VERSION, leadEchoEffects, sonataEffects } from '../src/shared/effects/index.ts';

interface Lock {
  bytes: number;
  sha256: string;
}

interface Source {
  url: string;
  version: string;
  committed: Record<string, Lock>;
}

interface RawTier {
  desc: string;
  param: string[];
}

interface RawSet {
  id: number;
  name: string;
  set: Record<string, RawTier>;
}

interface RawEcho {
  id: number;
  name: string;
  skill?: { desc?: string; simple_desc?: string; param?: string[][] };
  group?: Record<string, { id: number }>;
}

const vendor = new URL('../vendor/nanoka/', import.meta.url);
const source = JSON.parse(readFileSync(new URL('source.json', vendor), 'utf8')) as Source;

function read<T>(relative: string): T {
  return JSON.parse(readFileSync(new URL(relative, vendor), 'utf8')) as T;
}

function filesUnder(directory: URL, prefix = ''): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const relative = `${prefix}${entry.name}`;
    return entry.isDirectory() ? filesUnder(new URL(`${entry.name}/`, directory), `${relative}/`) : [relative];
  });
}

test('pins the effect data version to the Nanoka snapshot', () => {
  assert.equal(source.version, EFFECT_DATA_VERSION);
  assert.ok(source.url.endsWith(`/ww/${source.version}`), `${source.url} serves version ${source.version}`);
});

test('holds exactly the files the snapshot locks', () => {
  const locked = Object.keys(source.committed).sort();
  assert.deepEqual(
    filesUnder(vendor).filter(relative => relative !== 'source.json'),
    locked,
    'vendor/nanoka holds no file outside source.json',
  );

  for (const relative of locked) {
    const body = readFileSync(new URL(relative, vendor));
    assert.equal(body.length, source.committed[relative].bytes, `${relative} size`);
    assert.equal(
      createHash('sha256').update(body).digest('hex'),
      source.committed[relative].sha256,
      `${relative} sha256`,
    );
  }
});

test('regenerates the bundled effect text from vendor/nanoka', () => {
  const expectedSets = Object.values(read<Record<string, RawSet>>('zh/sonata.json'))
    .map(set => ({
      id: set.id,
      name: set.name,
      tiers: Object.entries(set.set)
        .map(([pieces, tier]) => ({ pieces: Number(pieces), desc: tier.desc, params: tier.param }))
        .sort((left, right) => left.pieces - right.pieces),
    }))
    .sort((left, right) => left.id - right.id);

  const expectedEchoes = Object.keys(read<Record<string, unknown>>('echo.json'))
    .sort((left, right) => Number(left) - Number(right))
    .map(id => read<RawEcho>(`zh/echo/${id}.json`))
    .filter(echo => /首位/.test(`${echo.skill?.desc ?? ''}${echo.skill?.simple_desc ?? ''}`))
    .map(echo => {
      const skill = echo.skill ?? {};
      return {
        id: echo.id,
        name: echo.name,
        groups: Object.values(echo.group ?? {})
          .map(group => group.id)
          .sort((left, right) => left - right),
        desc: skill.desc,
        ...(skill.simple_desc === undefined ? {} : { simpleDesc: skill.simple_desc }),
        params: skill.param,
      };
    })
    .sort((left, right) => left.id - right.id);

  assert.deepEqual(sonataGenerated, expectedSets);
  assert.deepEqual(leadGenerated, expectedEchoes);
  assert.deepEqual(sonataEffects, expectedSets);
  assert.deepEqual(leadEchoEffects, expectedEchoes);
});

test('每个快照声骸都能从首位 ID 解析，生成的倍率和回能未漂移', () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('../tools/gen-effects-data.mjs', import.meta.url)), '--check']);
  const c = templateCharacter(1304);
  assert.ok(c);
  for (const id of Object.keys(read<Record<string, unknown>>('echo.json'))) {
    const first = { ...c.echoes.items[0], id: Number(id), name: '', slot: 0 };
    const echo = prepareEcho({ ...c, echoes: { ...c.echoes, items: [first] } }, 5);
    assert.equal(echo?.id, Number(id), id);
  }
});
