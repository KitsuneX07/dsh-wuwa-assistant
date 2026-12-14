#!/usr/bin/env node
// Extract a compact, privacy-scrubbed AFYG engineering fixture from the local export.
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const inputPath = resolve(root, process.argv[2] ?? 'slop/ww-dev-data/心锁莉 4r5z轮切.json');
const outputPath = resolve(root, process.argv[3] ?? 'tools/combat-panel/fixtures/afyg-xinsuoli.json');
const bytes = await readFile(inputPath);
const source = JSON.parse(bytes.toString('utf8'));
const project = source.project;
const timeline = project.phases.timeline.data;
const calc = project.phases.calculation.data;
const config = project.phases.config.data;
const buffs = project.phases.buff.data.buffSets;
const sha256 = createHash('sha256').update(bytes).digest('hex');
const idMap = (items, prefix) => new Map(items.map((item, i) => [item.id, `${prefix}${i + 1}`]));
const opIds = idMap(timeline.opBlocks, 'o');
const damageIds = idMap(timeline.damageBlocks, 'd');
const refIds = idMap(timeline.refLines, 'r');
const buffIds = idMap(buffs, 'b');
const buffIdByIndex = index => `b${index + 1}`;
const displayNames = calc.damageEntryDisplayNames ?? {};
const bindings = calc.damageEntryBuffSetIds ?? {};
const entrySource = entryId =>
  [...damageIds.keys()].filter(id => entryId.startsWith(id + '-')).sort((a, b) => b.length - a.length)[0];

const team = project.team.map((member, i) => ({
  slot: i + 1,
  character: member.character,
  lead: member.echoes?.[0] ? { name: member.echoes[0].name, cost: member.echoes[0].cost } : null,
  weapon: member.weapon,
  weaponRefinement: member.refinement,
  chain: member.chain,
  sets: (member.triggerSets ?? []).map(set => ({ name: set.name, pieces: set.pieces })),
  echoes: (config.characters?.[i]?.echoes ?? []).map(echo => ({
    cost: echo.cost,
    mainStat: echo.mainStat,
    secondMainStat: echo.secondMainStat,
    substats: echo.substats,
  })),
}));

const opBlocks = timeline.opBlocks.map(block => ({
  id: opIds.get(block.id),
  track: block.trackIndex,
  pos: block.pos,
  key: block.key,
  hasCustomDescription: Boolean(block.desc),
  intro: block.intro,
  switchback: block.switchback,
}));
const damageBlocks = timeline.damageBlocks.map(block => ({
  id: damageIds.get(block.id),
  track: block.trackIndex,
  sourceType: block.sourceType,
  sourceId: (block.sourceType === 'op' ? opIds : refIds).get(block.sourceId) ?? 'MISSING',
  skillHits: block.skillHits,
  nonDirectEntries: block.nonDirectEntries,
}));
const refLines = timeline.refLines.map(line => ({ id: refIds.get(line.id), name: line.name, pos: line.pos }));
const timings = (project.analysis?.timings ?? []).map(timing => ({
  refLineId: refIds.get(timing.refLineId) ?? 'MISSING',
  seconds: timing.seconds,
}));
const entryIdMap = new Map(Object.keys(bindings).map((id, i) => [id, `e${i + 1}`]));
const buffBindings = Object.entries(bindings).map(([entryId, ids]) => ({
  entry: entryIdMap.get(entryId),
  damageBlock: damageIds.get(entrySource(entryId)) ?? 'MISSING',
  label: displayNames[entryId] ?? (entrySource(entryId) ? entryId.slice(entrySource(entryId).length + 1) : null),
  buffs: ids.map(id => buffIds.get(id) ?? 'MISSING'),
}));
const scrubReferences = value => {
  if (typeof value === 'string') {
    return value.replace(/buffSet-\d+-[\w-]+/g, id => buffIds.get(id) ?? 'MISSING');
  }
  if (Array.isArray(value)) return value.map(scrubReferences);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, scrubReferences(item)]));
  }
  return value;
};
const buffDeclarations = buffs.map((buff, i) => ({
  id: buffIdByIndex(i),
  scope: buff.scope,
  rules: scrubReferences(buff.rules),
  zones: scrubReferences(buff.zones),
  global: buff.global,
}));

const referencedBuffs = new Set(Object.values(bindings).flat());
const idCounts = (items, key) =>
  items.reduce((map, item) => map.set(item[key], (map.get(item[key]) ?? 0) + 1), new Map());
const duplicateBuffSignatures = new Map();
for (const buff of buffs) {
  const signature = JSON.stringify({
    name: buff.name,
    scope: buff.scope,
    rules: buff.rules,
    zones: buff.zones,
    global: buff.global,
  });
  duplicateBuffSignatures.set(signature, (duplicateBuffSignatures.get(signature) ?? 0) + 1);
}
const duplicateSignatureGroups = [...duplicateBuffSignatures.values()].filter(n => n > 1).length;
const buffsInDuplicateSignatures = [...duplicateBuffSignatures.values()]
  .filter(n => n > 1)
  .reduce((sum, n) => sum + n, 0);
const missingDamageSources = timeline.damageBlocks
  .filter(block => !(block.sourceType === 'op' ? opIds : refIds).has(block.sourceId))
  .map(block => damageIds.get(block.id));
const orphanTimingRefs = (project.analysis?.timings ?? []).filter(t => !refIds.has(t.refLineId)).map(t => t.refLineId);
const orphanBoundBuffs = [...referencedBuffs].filter(id => !buffIds.has(id)).length;
const unboundEntries = Object.keys(displayNames).filter(id => !Object.hasOwn(bindings, id)).length;
const orphanBindingEntries = Object.keys(bindings).filter(id => !entrySource(id)).length;
const duplicatePerEntryBindings = Object.values(bindings).reduce((n, ids) => n + ids.length - new Set(ids).size, 0);
const specialBuffEntries = [135, 136].map(
  index =>
    new Set(
      Object.entries(bindings)
        .filter(([, ids]) => ids.includes(buffs[index]?.id))
        .map(([entryId]) => entryId),
    ),
);
const specialBuffOverlap = {
  b136EntryCount: specialBuffEntries[0].size,
  b137EntryCount: specialBuffEntries[1].size,
  sharedEntryCount: [...specialBuffEntries[0]].filter(entryId => specialBuffEntries[1].has(entryId)).length,
};
const bindingSummary = {
  buffCount: buffs.length,
  boundEntryCount: Object.keys(bindings).length,
  boundReferenceCount: Object.values(bindings).reduce((n, ids) => n + ids.length, 0),
  byDamageBlock: [...new Set(buffBindings.map(binding => binding.damageBlock))].map(damageBlock => {
    const entries = buffBindings.filter(binding => binding.damageBlock === damageBlock);
    return {
      damageBlock,
      entryCount: entries.length,
      buffReferenceCount: entries.reduce((n, entry) => n + entry.buffs.length, 0),
    };
  }),
  buffUsage: buffs
    .map((buff, i) => ({
      buff: `b${i + 1}`,
      entryCount: buffBindings.filter(entry => entry.buffs.includes(`b${i + 1}`)).length,
    }))
    .filter(item => item.entryCount > 0),
};

const fixture = {
  schema: 'afyg-xinsuoli/v1',
  source: { file: '心锁莉 4r5z轮切.json', sha256, exportVersion: source.version, projectVersion: project.version },
  current: { conditionProfile: project.conditionProfile, team },
  comparison: (project.comparison ?? []).map((profile, i) => ({
    profile: i + 1,
    chains: profile.chains,
    refinements: profile.refinements,
  })),
  enemy: config.enemy,
  timeline: { refLines, timings, opBlocks, damageBlocks },
  buffBindings,
  buffDeclarations,
  buffBindingSummary: bindingSummary,
  integrity: {
    missingDamageSources,
    orphanTimingRefs,
    orphanBoundBuffCount: orphanBoundBuffs,
    unboundDisplayEntryCount: unboundEntries,
    danglingBindingEntryCount: orphanBindingEntries,
    duplicateBuffIds: [...idCounts(buffs, 'id')].filter(([, n]) => n > 1).length,
    duplicateBuffSignatureGroupCount: duplicateSignatureGroups,
    buffsInDuplicateSignatures,
    duplicateBuffRefsWithinEntry: duplicatePerEntryBindings,
    b136b137Overlap: specialBuffOverlap,
    duplicateOperationIds: [...idCounts(timeline.opBlocks, 'id')].filter(([, n]) => n > 1).length,
    duplicateDamageIds: [...idCounts(timeline.damageBlocks, 'id')].filter(([, n]) => n > 1).length,
  },
  sourceNotes: {
    timingSemantics:
      'analysis.timings stores seconds by refLineId; AFYG parses the last time fragment in refLine.name, units min/sec/frame and bare standalone numbers, and the end boundary defaults to 120s extended by 30s until after the prior mark.',
    statSemantics:
      'Each echo carries mainStat, optional secondMainStat and ordered substats; values and units are preserved as exported.',
    sourceLocations: [
      'src/lib/timeline/ref-line-timing.ts: parseRefLineSeconds, resolveRefLineSeconds',
      'src/lib/calc/timeline.types.ts: DamageBlock',
      'src/lib/calc/compute.ts: entryCandidateBuffs',
      'src/lib/substat/standard.ts: normalizeEchoSlot',
    ],
  },
};

await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(fixture)}\n`, 'utf8');
console.log(
  JSON.stringify(
    {
      outputPath,
      sha256,
      operationBlocks: opBlocks.length,
      damageBlocks: damageBlocks.length,
      refLines: refLines.length,
      buffs: buffs.length,
      boundEntries: buffBindings.length,
      integrity: fixture.integrity,
    },
    null,
    2,
  ),
);
