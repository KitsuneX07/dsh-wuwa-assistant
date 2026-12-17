import type {
  CombatCharacter,
  CombatSnapshot,
  EchoBuildInput,
  RebuildInput,
  StatContribution,
} from '../../shared/combat/contracts.ts';
import type { EchoSwap, EquipmentAssessment, TrialSpec } from '../../shared/combat/service.ts';
import { permanentLeadBonuses } from '../../shared/effects/lead-bonuses.ts';
import { sonataEffects } from '../../shared/effects/sonata-effects.ts';
import { sonataTierInputs } from './adapters.ts';
import { swapEchoes } from './echo-swap.ts';
import catalog from './equipment.generated.json' with { type: 'json' };

const echoIndex: Record<string, { cost: number; sets: number[] }> = catalog.echoes;
const echoNames = new Map(Object.entries(catalog.echoes).map(([id, item]) => [item.name, Number(id)]));

// KuroBBS exports equipment IDs, while Nanoka and combat rules use species IDs.
export function echoSpecies(echo: { id: number; name: string }) {
  return echoIndex[echo.id] ? echo.id : (echoNames.get(echo.name) ?? echo.id);
}

const weaponTypes: Record<string, number> = catalog.weapons;
const tiers = new Map(sonataEffects.map(set => [set.id, set]));

export function leadStats(member: Pick<CombatCharacter, 'name' | 'element'>, id: number): StatContribution[] {
  return permanentLeadBonuses([{ id, slot: 0, name: '' }], member.element, member).map(({ key, amount }, i) => ({
    stat: (key === 'elementDmg'
      ? `elementDmg:${member.element}`
      : key === 'resonanceSkillDmg'
        ? 'skillDmg'
        : key === 'resonanceLiberationDmg'
          ? 'liberationDmg'
          : key) as StatContribution['stat'],
    amount,
    unit: 'percent',
    origin: `echo:0:lead:${i}`,
    confidence: 'stated',
  }));
}

export function hasEquipment(spec: TrialSpec) {
  return (
    spec.echoSwaps !== undefined ||
    spec.weaponFrom !== undefined ||
    spec.weapon !== undefined ||
    spec.echoes !== undefined
  );
}

export function equipmentOwners(spec: TrialSpec, owner: number) {
  const ids = new Set([owner]);
  if (spec.weaponFrom !== undefined) ids.add(spec.weaponFrom);
  if (Array.isArray(spec.echoSwaps)) for (const swap of spec.echoSwaps) if (swap?.from) ids.add(swap.from.characterId);
  return ids;
}

function stripLead(echo: EchoBuildInput) {
  return echo.slot === 0
    ? { ...echo, contributions: echo.contributions.filter(c => !c.origin.startsWith('echo:0:lead:')) }
    : echo;
}

function sourceEcho(member: CombatCharacter, slot: number) {
  const item = member.rebuild?.echoes.find(e => e.slot === slot);
  if (!item?.cost || !item.setId) return;
  return { id: item.id, cost: item.cost, setId: item.setId, contributions: stripLead(item).contributions };
}

// Expand each exchange against the original team. A donor gives up exactly what the recipient gains.
export function exchanges(snapshot: CombatSnapshot, specs: TrialSpec[]): TrialSpec[] | string {
  if (!specs.some(s => s.echoSwaps !== undefined || s.weaponFrom !== undefined)) return specs;
  if (snapshot.provenance.gameData.version !== catalog.version)
    return 'equipment exchanges require the matching Nanoka equipment index';
  const result = new Map<number, TrialSpec>();
  for (const spec of specs) {
    const member = snapshot.characters.find(
      c => c.id === spec.character || c.name === spec.character || String(c.id) === spec.character,
    );
    if (!member) return 'equipment exchanges require a team member';
    if (
      spec.echoSwaps !== undefined &&
      (!Array.isArray(spec.echoSwaps) || !spec.echoSwaps.length || spec.echoSwaps.length > 5)
    )
      return 'echoSwaps needs 1–5 slots';
    result.set(member.id, { ...spec, character: member.id, ...(spec.echoSwaps && { echoSwaps: [] }) });
  }
  for (const spec of specs) {
    const target = snapshot.characters.find(
      c => c.id === spec.character || c.name === spec.character || String(c.id) === spec.character,
    );
    if (!target) return 'unknown equipment recipient';
    const own = result.get(target.id) as TrialSpec;
    function donor(id: number) {
      const member = snapshot.characters.find(c => c.id === id);
      if (!member?.personalBuild || !target?.personalBuild || !member.rebuild || !target.rebuild) return;
      const trial = result.get(id) ?? { character: id };
      result.set(id, trial);
      return { member, trial };
    }
    if (spec.weaponFrom !== undefined) {
      const source = donor(spec.weaponFrom);
      if (
        !source ||
        source.member === target ||
        spec.weapon !== undefined ||
        source.trial.weapon !== undefined ||
        source.trial.weaponFrom !== undefined
      )
        return 'weaponFrom requires two distinct personal owners with no conflicting weapon trials';
      const a = target.rebuild,
        b = source.member.rebuild;
      if (
        !a?.weapon ||
        !b?.weapon ||
        !a.weaponType ||
        a.weaponType !== b.weaponType ||
        weaponTypes[a.weapon.id] !== a.weaponType ||
        weaponTypes[b.weapon.id] !== b.weaponType
      )
        return 'incompatible or unknown weapon types';
      source.trial.weaponFrom = target.id;
    }
    for (const swap of spec.echoSwaps ?? []) {
      if (!swap || [swap.from, swap.changes, swap.echo].filter(x => x !== undefined).length !== 1)
        return 'choose one of from, changes or echo for each slot';
      if (swap.from !== undefined) {
        const source = swap.from && donor(swap.from.characterId);
        if (!source || !Number.isInteger(swap.from.slot) || (target === source.member && swap.from.slot === swap.slot))
          return 'from requires another equipped personal slot';
        const a = sourceEcho(target, swap.slot),
          b = sourceEcho(source.member, swap.from.slot);
        if (!a || !b) return 'both exchange slots must have frozen cost and set data';
        source.trial.echoSwaps ??= [];
        source.trial.echoSwaps.push({ slot: swap.from.slot, echo: a });
        own.echoSwaps ??= [];
        own.echoSwaps.push({ slot: swap.slot, echo: b });
      } else {
        if (swap.echo !== undefined && !swap.echo?.contributions?.length)
          return 'provide all main and substats for a replacement';
        own.echoSwaps ??= [];
        own.echoSwaps.push(swap);
      }
    }
  }
  for (const spec of result.values())
    if (spec.echoSwaps && (spec.echoes !== undefined || spec.sonataTiers !== undefined))
      return 'echoSwaps cannot be combined with a full loadout or manual set tiers';
  return [...result.values()];
}

export function replaceSlots(member: CombatCharacter, rebuild: RebuildInput, swaps: EchoSwap[]) {
  if (rebuild.echoes.some(e => e.slot === undefined))
    return { error: 'missing echo slot, refresh the plan before swapping' };
  const catalogTiers = [...(rebuild.sonataCatalog ?? rebuild.sonataTiers)];
  const sets = new Set(catalogTiers.map(t => t.setId));
  for (const item of [...rebuild.echoes, ...swaps.flatMap(s => (s.echo ? [s.echo] : []))]) {
    const row = echoIndex[item.id];
    if (!row || !item.setId || row.cost !== item.cost || !row.sets.includes(item.setId))
      return { error: 'unknown echo, cost or set mismatch; refresh old plans before swapping' };
    if (sets.has(item.setId)) continue;
    const set = tiers.get(item.setId);
    if (!set) return { error: 'missing sonata data' };
    const table = Object.fromEntries(set.tiers.map(t => [t.pieces, { desc: t.desc, param: t.params }]));
    const parsed = sonataTierInputs({ [set.id]: table }, new Map([[set.id, 5]]));
    if (!parsed.value) return { error: 'cannot resolve sonata tiers' };
    catalogTiers.push(...parsed.value);
    sets.add(set.id);
  }
  const swapped = swapEchoes({ ...rebuild, echoes: rebuild.echoes.map(stripLead), sonataCatalog: catalogTiers }, swaps);
  if ('error' in swapped) return swapped;
  const lead = swapped.echoes.find(e => e.slot === 0);
  if (lead) lead.contributions = [...lead.contributions, ...leadStats(member, lead.id)];
  return swapped;
}

export function loadout(member: CombatCharacter): EquipmentAssessment['loadouts'][number] {
  const equipment = member.rebuild;
  return {
    characterId: member.id,
    weaponId: equipment?.weapon?.id ?? null,
    leadId: equipment?.echoes.find(e => e.slot === 0)?.id ?? null,
    cost: equipment?.echoes.every(e => e.cost !== undefined)
      ? equipment.echoes.reduce((sum, e) => sum + (e.cost ?? 0), 0)
      : null,
    tiers: equipment?.sonataTiers.map(({ setId, pieces }) => ({ setId, pieces })) ?? [],
  };
}
