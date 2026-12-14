// Binding-integrity diagnostic for the AFYG fixture.
//
// AFYG's engine looks a damage entry's buff set up by **damage-entry id**
// (`src/lib/calc/compute.ts: entryCandidateBuffs` → `damageEntryBuffSetIds[entry.id]`).
// The fixture stores one binding per hit, keyed by an anonymised entry (`e1…`) plus the block and
// the hit label, so a consumer has to re-key it onto the ids it builds. This script prints whether
// that re-keying reaches every entry, and — for one entry — which bound buffs write which zones.
//
//   node tools/combat-panel/binding-integrity.mjs [entryId] [zoneFilter...]
import project from './fixtures/afyg-xinsuoli.json' with { type: 'json' };
import { entriesOf } from './recon-core.mjs';

const { entries, bindingHits } = entriesOf(project);
const declared = new Map(project.buffDeclarations.map(buff => [buff.id, buff]));

const byEntry = new Map();
for (const [entry, ids] of bindingHits) {
  const binding = project.buffBindings.find(item => item.entry === entry);
  for (const id of ids) byEntry.set(id, [...(byEntry.get(id) ?? []), ...binding.buffs]);
}
const legacyKeys = new Set(project.buffBindings.map(binding => `${binding.damageBlock}-${binding.label}`));
const entryIds = new Set(entries.map(entry => entry.id));
const legacyHits = [...legacyKeys].filter(key => entryIds.has(key));
const unbound = entries.filter(entry => !byEntry.has(entry.id));

console.log(
  JSON.stringify(
    {
      hits: bindingHits.size,
      entries: entries.length,
      bindingsKeyedByEntryId: { boundEntries: byEntry.size, missingEntries: unbound.length, sample: unbound.slice(0, 5).map(entry => entry.id) },
      bindingsKeyedByBlockLabel: { keys: legacyKeys.size, matchingEntryIds: legacyHits.length },
    },
    null,
    1,
  ),
);

const id = process.argv[2];
if (id === undefined) process.exit(0);
const filters = process.argv.slice(3);
const buffs = byEntry.get(id) ?? [];
console.log(`${id}: ${buffs.length} bound buffs`);
for (const buffId of buffs) {
  const buff = declared.get(buffId);
  if (!buff) {
    console.log(`  ${buffId}  (not declared)`);
    continue;
  }
  const zones = (buff.zones ?? []).map(zone => `${zone.zoneId}=${zone.value}`).join(' ');
  if (filters.length > 0 && !filters.some(filter => zones.includes(filter))) continue;
  console.log(`  ${buffId}  ${zones}  scope=${JSON.stringify(buff.scope)} global=${buff.global}`);
}
