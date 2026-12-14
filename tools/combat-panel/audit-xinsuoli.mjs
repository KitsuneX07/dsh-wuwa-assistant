// Per-entry activation audit. Calls AFYG's own `resolveEntry` on every bound entry, then checks the
// result against a direct reading of the rule kinds this project uses: chain, refinement and the
// unison-layer comparison. Entry ids are rebuilt from the scrubbed block id and label.
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';

const UNISON = 'unisonBoonLayer';

async function loadResolve(root) {
  const src = resolve(root, 'src');
  const bundle = await build({
    stdin: { contents: "export { resolveEntry } from '$lib/calc/compute'", loader: 'ts', resolveDir: src },
    tsconfigRaw: {},
    alias: {
      $lib: join(src, 'lib'),
      '$coconut-core': join(src, 'coconut-core'),
      '$coconut-config': join(src, 'coconut-config'),
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
  });
  return (await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`))
    .resolveEntry;
}

async function info(kind, name) {
  const url = `https://wuwa-afyg-share.200503.xyz/api/game/info/${kind}/${encodeURIComponent(name)}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  assert.ok(response.ok, `${url} ${response.status}`);
  return (await response.json()).info;
}

const unisonAmount = buff =>
  buff.zones.filter(zone => zone.zoneId === UNISON).reduce((sum, zone) => sum + zone.value, 0);
const scopeHas = (buff, index) => buff.scope === 'all' || buff.scope.includes(index);
const lookupRule = (rule, profile) =>
  rule.kind === 'chain'
    ? rule.min <= profile.chains[rule.charIdx]
    : rule.kind === 'refinement'
      ? rule.min <= profile.refinements[rule.charIdx]
      : true;

// Mirrors `panelBuffsOf`: chain/refinement gate the panel, unison comparisons do not.
const paneleligible = (buff, index, profile) =>
  scopeHas(buff, index) && buff.rules.every(rule => lookupRule(rule, profile));

// Mirrors `activeBoundForChar`: the unison comparison now reads the panel without the buff's own zones.
function active(buff, index, profile, layerWithout) {
  if (!paneleligible(buff, index, profile)) return false;
  return buff.rules.every(rule => {
    if (rule.kind !== 'zoneCompare' || rule.zone !== UNISON) return true;
    const value = layerWithout(buff);
    return rule.op === 'lt' ? value < rule.value : rule.op === 'ge' ? value >= rule.value : value > rule.value;
  });
}

function zoneHolds(condition, element, types) {
  if (condition?.elements && !condition.elements.includes(element)) return false;
  if (condition?.damageTypes && !condition.damageTypes.some(type => types.includes(type))) return false;
  return true;
}

export async function auditBindings(root, project) {
  const resolveEntry = await loadResolve(root);
  const { team, conditionProfile: profile } = project.current;
  const [characters, weapons, echoes] = await Promise.all([
    Promise.all(team.map(slot => info('character', slot.character))),
    Promise.all(team.map(slot => info('weapon', slot.weapon))),
    Promise.all(team.map(slot => info('echo', slot.lead.name))),
  ]);
  const ctx = {
    buffSets: project.buffDeclarations,
    damageEntryBuffSetIds: Object.fromEntries(
      project.buffBindings.map(binding => [`${binding.damageBlock}-${binding.label}`, binding.buffs]),
    ),
    configState: { characters: team.map(slot => ({ echoes: slot.echoes })), enemy: project.enemy },
    team: team.map(slot => ({ ...slot, triggerSets: slot.sets })),
    charInfoMap: Object.fromEntries(team.map((slot, i) => [slot.character, characters[i]])),
    weaponInfoMap: Object.fromEntries(team.map((slot, i) => [slot.weapon, weapons[i]])),
    conditionProfile: profile,
    echoSkillText: Object.fromEntries(
      project.buffBindings
        .filter(binding => binding.label.startsWith('声骸技能|'))
        .flatMap(binding => {
          const block = project.timeline.damageBlocks.find(item => item.id === binding.damageBlock);
          const slot = team.findIndex(({ character }) => character === block?.skillHits[0]?.character);
          return slot < 0 ? [] : [[binding.entry, echoes[slot]?.skill?.desc ?? '']];
        }),
    ),
  };
  const byId = new Map(project.buffDeclarations.map(buff => [buff.id, buff]));
  const blocks = new Map(project.timeline.damageBlocks.map(block => [block.id, block]));
  const stats = {
    active: 0,
    inactive: 0,
    dead: 0,
    deadByBuff: new Map(),
    mismatches: [],
    activeByBuff: new Map(),
    inactiveByBuff: new Map(),
    layers: new Map(),
    zones: new Map(),
  };

  for (const binding of project.buffBindings) {
    const block = blocks.get(binding.damageBlock);
    const [skillType, rest] = binding.label.split('|');
    const hitName = rest.split('#')[0];
    const hit = block.skillHits.find(item => item.skillType === skillType && item.hitName === hitName);
    const nonDirect = skillType === 'nd' ? block.nonDirectEntries[0] : undefined;
    const character = nonDirect ? nonDirect.responders[0] : hit.character;
    const index = team.findIndex(slot => slot.character === character);
    assert.ok(hit || nonDirect, binding.label);
    const entry = {
      id: `${binding.damageBlock}-${binding.label}`,
      character,
      skillType,
      hitName,
      displayName: rest,
      formula: nonDirect ? 'tune' : 'direct',
      ratioValue: 1,
      ratioUnit: '%',
      damageBaseType: '攻击',
      damageElement: nonDirect ? '物理' : hit.element,
      sourceTimelineBlockId: binding.damageBlock,
      hits: hit?.hits ?? 1,
    };
    const resolution = resolveEntry(entry, ctx);
    assert.ok(!resolution.stub, entry.id);
    const layerWithout = exclude =>
      binding.buffs.reduce((sum, other) => {
        const item = byId.get(other);
        return item && item.id !== exclude?.id && paneleligible(item, index, profile) ? sum + unisonAmount(item) : sum;
      }, 0);

    for (const id of binding.buffs) {
      const buff = byId.get(id);
      const expected = active(buff, index, profile, layerWithout);
      const actual = resolution.boundBuffs.some(item => item.id === id);
      if (expected !== actual) stats.mismatches.push(`${entry.id} ${id} model=${expected} afyg=${actual}`);
      if (!scopeHas(buff, index)) continue;
      if (!actual) {
        stats.inactive++;
        stats.inactiveByBuff.set(id, (stats.inactiveByBuff.get(id) ?? 0) + 1);
        continue;
      }
      stats.active++;
      for (const zone of buff.zones) {
        const record = stats.zones.get(zone.zoneId) ?? { refs: 0, sum: 0, buffs: new Set() };
        record.refs++;
        record.sum += zone.value;
        record.buffs.add(id);
        stats.zones.set(zone.zoneId, record);
      }
      stats.activeByBuff.set(id, (stats.activeByBuff.get(id) ?? 0) + 1);
      if (unisonAmount(buff) > 0) {
        const layer = layerWithout(buff);
        stats.layers.set(layer, (stats.layers.get(layer) ?? 0) + 1);
      }
      if (
        buff.zones.every(
          zone => zone.condition && !zoneHolds(zone.condition, entry.damageElement, resolution.damageTypes),
        )
      ) {
        stats.dead++;
        stats.deadByBuff.set(id, (stats.deadByBuff.get(id) ?? 0) + 1);
      }
    }
  }
  assert.deepEqual(stats.mismatches, []);
  return {
    bindings: project.buffBindings.length,
    active: stats.active,
    inactive: stats.inactive,
    dead: stats.dead,
    layers: [...stats.layers].sort((a, b) => a[0] - b[0]),
    inactiveByBuff: [...stats.inactiveByBuff],
    zones: [...stats.zones].map(([zoneId, record]) => [zoneId, record.refs, Math.round(record.sum), record.buffs.size]),
    deadByBuff: [...stats.deadByBuff],
    unison: ['b136', 'b137', 'b138', 'b139', 'b105', 'b106', 'b107', 'b108'].map(id => ({
      id,
      active: stats.activeByBuff.get(id) ?? 0,
      inactive: stats.inactiveByBuff.get(id) ?? 0,
    })),
  };
}
