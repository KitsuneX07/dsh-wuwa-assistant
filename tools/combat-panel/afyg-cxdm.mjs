// Read one AFYG project export and settle it through AFYG's own compile + core, without writing
// anything into the repository. Usage: node afyg-cxdm.mjs <project.json>
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { entriesOf } from './recon-core.mjs';

const path = process.argv[2];
assert.ok(path, 'project path');
const raw = JSON.parse(readFileSync(path, 'utf8'));
const p = raw.project;
const bindings = p.phases.calculation.data.damageEntryBuffSetIds;
const compact = {
  team: p.team.map((slot, i) => ({ ...slot, echoes: p.phases.config.data.characters[i].echoes })),
  current: { team: p.team.map((slot, i) => ({ ...slot, echoes: p.phases.config.data.characters[i].echoes })), conditionProfile: p.conditionProfile },
  enemy: p.phases.config.data.enemy,
  buffDeclarations: p.phases.buff.data.buffSets,
  buffBindings: (() => {
    const ids = p.phases.timeline.data.damageBlocks.map(block => block.id).sort((a, b) => b.length - a.length);
    return Object.entries(bindings).map(([key, buffs]) => {
      const damageBlock = ids.find(id => key.startsWith(`${id}-`));
      assert.ok(damageBlock, key);
      return { entry: key, damageBlock, label: key.slice(damageBlock.length + 1), buffs };
    });
  })(),
  timeline: p.phases.timeline.data,
};

const root = 'slop/wuwa-afyg-tool';
const { build } = await import('esbuild');
const { join, resolve } = await import('node:path');
const src = join(resolve(root), 'src');
const built = await build({
  stdin: { contents: "export { computeWithCore } from '$lib/calc/compute-facade'", loader: 'ts', resolveDir: src },
  tsconfigRaw: {},
  alias: { $lib: join(src, 'lib'), '$coconut-core': join(src, 'coconut-core'), '$coconut-config': join(src, 'coconut-config') },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const { computeWithCore } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`);

const info = async (kind, name) => {
  const url = `https://wuwa-afyg-share.200503.xyz/api/game/info/${kind}/${encodeURIComponent(name)}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  assert.ok(response.ok, `${url} ${response.status}`);
  return (await response.json()).info;
};
const [characters, weapons] = await Promise.all([
  Promise.all(compact.team.map(slot => info('character', slot.character))),
  Promise.all(compact.team.map(slot => info('weapon', slot.weapon))),
]);
const { entries, bindingHits } = entriesOf(compact);
const keyed = Object.fromEntries(
  [...bindingHits].flatMap(([entry, ids]) => {
    const binding = compact.buffBindings.find(item => item.entry === entry);
    return ids.map(id => [id, binding.buffs]);
  }),
);
const { result } = computeWithCore({
  entries,
  buffs: compact.buffDeclarations,
  bindings: keyed,
  config: { characters: compact.current.team.map(slot => ({ echoes: slot.echoes })), enemy: compact.enemy },
  team: compact.team.map(slot => ({ ...slot, triggerSets: slot.sets })),
  charInfo: Object.fromEntries(compact.team.map((slot, i) => [slot.character, characters[i]])),
  weaponInfo: Object.fromEntries(compact.team.map((slot, i) => [slot.weapon, weapons[i]])),
  profile: compact.current.conditionProfile,
});

const byId = new Map(entries.map(entry => [entry.id, entry]));
const blocks = new Map(p.phases.timeline.data.damageBlocks.map(block => [block.id, block]));
const ops = new Map(p.phases.timeline.data.opBlocks.map(op => [op.id, op]));
const split = p.phases.timeline.data.refLines.find(line => line.id === 'c1')?.pos ?? Infinity;
const segment = { opener: 0, cycle: 0 };
const character = new Map();
const wfield = ['attack','bonus','deepen','vuln','tuneStrain','critRate','critDmg','resistance','defense','specialFinal1','specialFinal2'];
const wsum = Object.fromEntries(wfield.map(k=>[k,0])); let w=0;
let total = 0;
for (const damage of result.damages) {
  const entry = entries[damage.entryIndex];
  const block = blocks.get(entry.sourceTimelineBlockId);
  const pos = ops.get(block.sourceId)?.pos ?? 0;
  const value = damage.expected * entry.hits;
  total += value;
  segment[pos < split ? 'opener' : 'cycle'] += value;
  character.set(entry.character, (character.get(entry.character) ?? 0) + value);
  if (entry.character === '清宵' && pos >= split) { for (const k of wfield) wsum[k] += (damage[k] ?? 0) * value; w += value; }
}
const seconds = Object.fromEntries(p.analysis.timings.map(item => [item.refLineId, item.seconds]));
const opener = seconds.c1;
const cycle = seconds.right - seconds.c1;
console.log(JSON.stringify({
  total: Math.round(total),
  opener: Math.round(segment.opener),
  cycle: Math.round(segment.cycle),
  openerSeconds: opener,
  cycleSeconds: cycle,
  openerDps: Math.round(segment.opener / opener),
  cycleDps: Math.round(segment.cycle / cycle),
  byCharacter: Object.fromEntries([...character].map(([name, value]) => [name, Math.round(value)])),
  panelWeights: Object.fromEntries(wfield.map(k=>[k, +(wsum[k]/w).toFixed(4)])),
}, null, 1));
