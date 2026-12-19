// node tools/gen-combat-stats.mjs [directory of cached <id>.json details and character/weapon.json indexes]
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const version = '3.8';
const cache = process.argv[2];
async function read(kind, id) {
  if (cache) return JSON.parse(readFileSync(join(cache, (id ?? kind) + '.json'), 'utf8'));
  const path = id ? 'zh/' + kind + '/' + id : kind;
  const res = await fetch(`https://static.nanoka.cc/ww/${version}/${path}.json`);
  if (!res.ok) throw Error(`${path}: ${res.status}`);
  return res.json();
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
  for (const id of Object.keys(await read(kind))) {
    const item = await read(kind, id);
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
  new URL('../src/combat/builds/stats.generated.json', import.meta.url),
  JSON.stringify({ version, starts, curves, characters, weapons })
    .replaceAll('],[', '],\n[')
    .replaceAll('},"', '},\n"') + '\n',
);
