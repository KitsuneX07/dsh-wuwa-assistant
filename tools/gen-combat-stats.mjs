#!/usr/bin/env node
// Bundle the pinned Nanoka character and weapon stats into one JSON module.
// Deterministic: vendor/nanoka and its locked cache decide the output bytes.

import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCached, readCommitted, readSource } from './nanoka-source.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = process.env.NANOKA_STATS_OUTPUT ?? join(ROOT, 'src', 'combat', 'builds', 'stats.generated.json');

const source = readSource();
const version = source.version;
function read(kind, id) {
  return id === undefined ? readCommitted(source, `${kind}.json`) : readCached(source, `zh/${kind}/${id}.json`);
}

// Every ascension shares its first level with the previous one. Retain both values.
const starts = [1, 20, 40, 50, 60, 70, 80];
const curves = [];
const indices = new Map();
function curve(rows, select) {
  const values = rows.map(select);
  if (!values.every(Number.isFinite)) throw Error('Invalid stat');
  const key = JSON.stringify(values);
  if (!indices.has(key)) indices.set(key, curves.push(values) - 1);
  return indices.get(key);
}
const characters = {};
const weapons = {};
for (const kind of ['character', 'weapon']) {
  for (const id of Object.keys(read(kind))) {
    const item = read(kind, id);
    if (!item.stats && kind === 'weapon' && id.startsWith('8008')) continue;
    const rows = starts.flatMap((start, i) =>
      Array.from({ length: (starts[i + 1] ?? 90) - start + 1 }, (_, j) => item.stats[i][start + j]),
    );
    if (kind === 'character') {
      const nodes = Object.entries(item.skill_trees)
        .filter(([, n]) => n.node_type === 4)
        .map(([key, { skill }]) => ({
          id: Number(key),
          stat: skill.name.replace(/提升$/, ''),
          value: Number(skill.param[0].replace(/%$/, '')),
        }));
      if (nodes.length !== 8 || nodes.some(n => !Number.isFinite(n.value))) throw Error(id);
      characters[id] = {
        mastery: item.stats_weakness.weakness_mastery,
        efficiency: item.stats_weakness.break_weakness_ratio / 100,
        hp: curve(rows, s => s.life),
        attack: curve(rows, s => s.atk),
        defense: curve(rows, s => s.def),
        nodes,
      };
    } else {
      const [first, ...rest] = item.effect.split(/[。；]/).filter(Boolean);
      const permanent =
        /^(攻击|防御|生命值?|共鸣效率|暴击|全属性伤害加成|普攻和重击伤害加成|共鸣技能伤害加成|共鸣解放伤害加成)提升\{0\}$/.exec(
          first,
        );
      const passive = permanent
        ? { stat: permanent[1].replace('生命值', '生命'), values: item.param[0].map(v => Number(v.replace(/%$/, ''))) }
        : null;
      if (passive?.values.some(v => !Number.isFinite(v))) throw Error(id);
      weapons[id] = {
        attack: curve(rows, s => s[0].value),
        stat: rows[0][1].name,
        secondary: curve(rows, ([, s]) => (s.is_percent ? s.value / 100 : s.is_ratio ? s.value * 100 : NaN)),
        passive,
        conditional: !passive || rest.length > 0,
      };
    }
  }
}
writeFileSync(
  OUTPUT,
  JSON.stringify({ version, starts, curves, characters, weapons })
    .replaceAll('],[', '],\n[')
    .replaceAll('},"', '},\n"') + '\n',
);
console.log(`bundled ${Object.keys(characters).length} characters and ${Object.keys(weapons).length} weapons from Nanoka ${version}`);
