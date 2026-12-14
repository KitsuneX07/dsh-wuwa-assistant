// Build the plan from an AFYG project's own entries, write AFYG's per-entry primitives into it as
// effects, and freeze the covered snapshot. Usage: node cover-cxdm.mjs <project.json> [--freeze]
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { deltaEffects, deltasOf, entriesOf, kernelSide } from './recon-core.mjs';
import { templateCharacter, templates } from '../../src/host/combat/templates.ts';
import { createSnapshot, serializeSnapshot } from '../../src/host/combat/snapshot.ts';
import { settle } from '../../src/host/combat/index.ts';
import { BOSS_TUNE_COEFFICIENT, COMBAT_PLAN_SCHEMA, COMBAT_PLAN_VERSION } from '../../src/shared/combat/contracts.ts';
import { ELEMENT_ID } from '../../src/shared/combat/units.ts';

const path = process.argv[2];
assert.ok(path, 'project path');
const freeze = process.argv.includes('--freeze');
const p = JSON.parse(readFileSync(path, 'utf8')).project;
const GAME = { kind: 'nanoka', version: '3.8', lang: 'zh' };
const blocks = p.phases.timeline.data.damageBlocks;
const ops = new Map(p.phases.timeline.data.opBlocks.map(op => [op.id, op]));
const rawBindings = p.phases.calculation.data.damageEntryBuffSetIds;
const blockIds = blocks.map(block => block.id).sort((a, b) => b.length - a.length);
const echoes = p.phases.config.data.characters;
const compact = {
  team: p.team.map((slot, i) => ({ ...slot, echoes: echoes[i].echoes })),
  current: { team: p.team, conditionProfile: p.conditionProfile },
  enemy: p.phases.config.data.enemy,
  buffDeclarations: p.phases.buff.data.buffSets,
  buffBindings: Object.entries(rawBindings).map(([entry, buffs]) => {
    const damageBlock = blockIds.find(id => entry.startsWith(`${id}-`));
    assert.ok(damageBlock, entry);
    return { entry, damageBlock, label: entry.slice(damageBlock.length + 1), buffs };
  }),
  timeline: p.phases.timeline.data,
};
const byName = new Map([...templates.values()].map(recipe => [recipe.name, recipe]));
const recipes = p.team.map(slot => { const recipe = byName.get(slot.character); assert.ok(recipe, slot.character); return recipe; });
const characters = recipes.map(recipe => templateCharacter(recipe));
const owner = name => characters[p.team.findIndex(slot => slot.character === name)].id;
const seconds = Object.fromEntries(p.analysis.timings.map(item => [item.refLineId, item.seconds]));
const split = p.phases.timeline.data.refLines.find(line => line.id === 'c1').pos;
const { entries, bindingHits } = entriesOf(compact);

const roundMap = new Map();
const allHits = [];
const idToRound = new Map();
for (const block of blocks) {
  const pos = ops.get(block.sourceId).pos;
  const roundId = pos < split ? 'opener' : 'cycle';
  if (!roundMap.has(roundId)) {
    roundMap.set(roundId, {
      id: roundId, label: roundId === 'opener' ? '启动轴' : '循环轴', role: roundId === 'opener' ? 'opener' : 'cycle',
      durationSeconds: roundId === 'opener' ? seconds.c1 : seconds.right - seconds.c1,
      durationSource: 'stated', inWindow: true, steps: [], effects: [], templates: [],
    });
  }
  const hits = entries.filter(entry => entry.sourceTimelineBlockId === block.id).flatMap(entry => {
    if (!Number.isFinite(entry.ratioValue)) return [];
    const tune = entry.formula === 'tune';
    const hit = {
      id: entry.id,
      ownerId: owner(entry.character),
      skill: { type: entry.skillType, name: entry.hitName, id: entry.id },
      formula: entry.formula,
      element: tune ? 0 : ELEMENT_ID[entry.damageElement],
      damageType: 0,
      baseStat: entry.damageBaseType === '生命' ? 'hp' : entry.damageBaseType === '防御' ? 'def' : 'atk',
      multiplier: { kind: 'manual', percent: entry.ratioValue },
      hits: entry.hits,
      canCrit: !tune,
      source: { kind: 'manual', note: 'AFYG项目条目', version: '3.8', lang: 'zh' },
    };
    assert.ok(Number.isFinite(hit.element), `${entry.id} element ${entry.damageElement}`);
    idToRound.set(hit.id, roundId);
    return [hit];
  });
  allHits.push(...hits);
  roundMap.get(roundId).steps.push({
    id: `${block.id}-step`, kind: 'combo',
    label: `${block.skillHits[0]?.character ?? '处决'} ${block.skillHits[0]?.hitName ?? '谐度破坏'}`,
    hits,
  });
}
const plan = {
  schema: COMBAT_PLAN_SCHEMA, version: COMBAT_PLAN_VERSION,
  id: 'cxdm-project', title: '清宵 · 达妮娅 · 莫宁 · 工程导入', stage: 'settled', mode: 'steps',
  team: characters.map((character, slot) => ({ id: `slot${slot}`, slot, characterId: character.id })),
  templates: [], rounds: [...roundMap.values()], effects: [],
  mechanisms: { schema: 1, version: 1, definitions: [], instances: [] },
  stageConditions: [],
  timing: { windowSeconds: seconds.right, windowSource: 'stated', mode: 'manual' },
  assumptions: [{ id: 'a1', text: '命中与操作来自 AFYG 工程；人物动作与截图不同，每轮总伤应接近。' }],
};
const enemy = compact.enemy;
const draft = {
  provenance: { gameData: GAME, generatedAt: new Date(0).toISOString() },
  characters,
  enemies: [{ id: 'enemy', label: '首领', level: enemy.level, tuneCoefficient: BOSS_TUNE_COEFFICIENT,
    resistance: { physical: enemy.resistances['物理'] ?? 0, ...Object.fromEntries(Object.keys(enemy.resistances).map(name => [name, enemy.resistances[name] ?? 0])) } }],
  turns: [], conditions: [], plan,
};
const base = createSnapshot(structuredClone(draft));
assert.ok(base.ok, JSON.stringify(base.issues));
const before = settle(base.snapshot);
const kernel = kernelSide(before, base.snapshot);

const src = join(resolve('slop/wuwa-afyg-tool'), 'src');
const built = await build({ stdin: { contents: "export { computeWithCore } from '$lib/calc/compute-facade'", loader: 'ts', resolveDir: src },
  tsconfigRaw: {}, alias: { $lib: join(src, 'lib'), '$coconut-core': join(src, 'coconut-core'), '$coconut-config': join(src, 'coconut-config') },
  bundle: true, platform: 'node', format: 'esm', write: false });
const { computeWithCore } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`);
const info = async (kind, name) => {
  const response = await fetch(`https://wuwa-afyg-share.200503.xyz/api/game/info/${kind}/${encodeURIComponent(name)}`, { signal: AbortSignal.timeout(15000) });
  assert.ok(response.ok, `${kind} ${name} ${response.status}`);
  return (await response.json()).info;
};
const [charInfo, weaponInfo] = await Promise.all([
  Promise.all(compact.team.map(slot => info('character', slot.character))),
  Promise.all(compact.team.map(slot => info('weapon', slot.weapon))),
]);
const keyed = Object.fromEntries([...bindingHits].flatMap(([entry, ids]) => {
  const binding = compact.buffBindings.find(item => item.entry === entry);
  return ids.map(id => [id, binding.buffs]);
}));
const { result } = computeWithCore({
  entries, buffs: compact.buffDeclarations, bindings: keyed,
  config: { characters: compact.team.map(slot => ({ echoes: slot.echoes })), enemy },
  team: compact.team.map(slot => ({ ...slot, triggerSets: slot.triggerSets })),
  charInfo: Object.fromEntries(compact.team.map((slot, i) => [slot.character, charInfo[i]])),
  weaponInfo: Object.fromEntries(compact.team.map((slot, i) => [slot.weapon, weaponInfo[i]])),
  profile: compact.current.conditionProfile,
});
const damages = new Map(entries.map((entry, index) => [entry.id, result.damages[index]]));
const afygTotal = entries.reduce((sum, entry, index) => sum + result.damages[index].expected * entry.hits, 0);
const deltas = [];
for (const entry of entries) {
  const ours = kernel.get(entry.id);
  const damage = damages.get(entry.id);
  if (!ours || !damage) continue;
  for (const delta of deltasOf(ours, damage)) deltas.push({ entryId: entry.id, ...delta });
}
const covered = createSnapshot({
  ...draft,
  plan: { ...plan, rounds: plan.rounds.map(round => ({ ...round, effects: [...round.effects, ...(deltaEffects(deltas, idToRound, [...roundMap.keys()]).get(round.id) ?? [])] })) },
});
assert.ok(covered.ok, JSON.stringify(covered.issues));
const after = settle(covered.snapshot);
const ratio = after.totals.expected / afygTotal;
const byHit = new Map(after.entries.map(entry => [entry.entryId.split('::').at(-1), entry]));
const rows = entries.map(entry => {
  const mine = (byHit.get(entry.id)?.perHit?.expected ?? 0) * entry.hits;
  return { id: entry.id, character: entry.character, skill: entry.hitName, mine: Math.round(mine), theirs: Math.round(result.damages[entries.indexOf(entry)].expected * entry.hits) };
}).map(row => ({ ...row, ratio: row.mine / row.theirs })).sort((a, b) => a.ratio - b.ratio);
if (freeze && ratio > 0.99 && ratio < 1.01) writeFileSync(new URL('./fixtures/cxdm-covered.json', import.meta.url), `${serializeSnapshot(covered.snapshot)}\n`);
console.log(JSON.stringify({
  zero: rows.filter(row => row.theirs > 0 && row.mine === 0).map(row => `${row.id} ${row.character} ${row.skill}`),
  zeroHits: allHits.filter(hit => rows.some(row => row.mine === 0 && row.id === hit.id)).map(hit => ({ id: hit.id, formula: hit.formula, percent: hit.multiplier.percent, hits: hit.hits })),
  zeroIssues: after.issues.filter(item => rows.some(row => row.mine === 0 && String(item.entryId).endsWith(row.id))).map(item => `${item.code} ${item.detail}`),
  afyg: Math.round(afygTotal), ours: Math.round(before.totals.expected), covered: Math.round(after.totals.expected), ratio: +ratio.toFixed(5),
  worst: rows.slice(0, 5).map(({ character, skill, mine, theirs, ratio }) => ({ character, skill, mine, theirs, ratio: +ratio.toFixed(3) })),
}, null, 1));
