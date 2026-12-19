#!/usr/bin/env node
// Bundle the Nanoka effect text snapshot into typed JSON modules.
// Deterministic: vendor/nanoka alone decides the output bytes.

import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCommitted, readSource } from './nanoka-source.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SONATA_OUTPUT = join(ROOT, 'src', 'shared', 'effects', 'sonata-effects.generated.json');
const LEAD_OUTPUT = join(ROOT, 'src', 'shared', 'effects', 'lead-echo-effects.generated.json');
/** An echo skill grants a first-slot effect when its text says so. */
const FIRST_SLOT = /首位/;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function collectSonata(source) {
  const sets = Object.values(readCommitted(source, 'zh/sonata.json'))
    .map(set => ({
      id: set.id,
      name: set.name,
      tiers: Object.entries(set.set)
        .map(([pieces, tier]) => ({ pieces: Number(pieces), desc: tier.desc, params: tier.param }))
        .sort((left, right) => left.pieces - right.pieces),
    }))
    .sort((left, right) => left.id - right.id);
  for (const set of sets) {
    assert(Number.isInteger(set.id) && set.tiers.length > 0, `sonata ${set.name} has no usable tiers`);
    for (const tier of set.tiers) {
      assert(
        tier.params.every(value => typeof value === 'string'),
        `sonata ${set.name} ${tier.pieces}-piece parameters are not strings`,
      );
    }
  }
  return sets;
}

function collectLeadEchoes(source, setIds) {
  const ids = Object.keys(readCommitted(source, 'echo.json')).sort((left, right) => Number(left) - Number(right));
  const effects = [];
  for (const id of ids) {
    const echo = readCommitted(source, `zh/echo/${id}.json`);
    const { desc, simple_desc: simpleDesc, param } = echo.skill ?? {};
    if (!FIRST_SLOT.test(`${desc ?? ''}${simpleDesc ?? ''}`)) continue;
    assert(typeof desc === 'string' && desc.trim(), `echo ${id} keeps its first-slot text but has no description`);
    assert(
      Array.isArray(param) && param.length > 0 && param.every(row => Array.isArray(row) && row.every(v => typeof v === 'string')),
      `echo ${id} has no usable skill parameters`,
    );
    const groups = Object.values(echo.group ?? {})
      .map(group => group.id)
      .sort((left, right) => left - right);
    assert(groups.length > 0, `echo ${id} names no sonata set`);
    for (const group of groups) assert(setIds.has(group), `echo ${id} references unknown set ${group}`);
    effects.push({
      id: echo.id,
      name: echo.name,
      groups,
      desc,
      ...(simpleDesc === undefined ? {} : { simpleDesc }),
      params: param,
    });
  }
  return effects.sort((left, right) => left.id - right.id);
}

const source = readSource();
const sonata = collectSonata(source);
const leadEchoes = collectLeadEchoes(source, new Set(sonata.map(set => set.id)));

writeFileSync(SONATA_OUTPUT, `${JSON.stringify(sonata, null, 2)}\n`);
writeFileSync(LEAD_OUTPUT, `${JSON.stringify(leadEchoes, null, 2)}\n`);
console.log(`bundled ${sonata.length} sonata sets and ${leadEchoes.length} first-slot echoes from Nanoka ${source.version}`);
