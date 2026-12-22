import { sonataEffects } from '../../shared/effects/index.ts';
import {
  createBattle,
  settleCharacterDamage,
  type BattleOptions,
  type Command,
  type Element,
} from '../../combat/index.ts';
import type { Character } from '../../shared/protocol.ts';
import { prepareCombatant } from '../../combat/builds/combatant.ts';

interface EchoChange {
  slot: number;
  sonataId?: number;
  mainStat?:
    | '攻击'
    | '热熔伤害加成'
    | '湮灭伤害加成'
    | '衍射伤害加成'
    | '导电伤害加成'
    | '冷凝伤害加成'
    | '气动伤害加成';
}

export function changeEcho(c: Character, change: EchoChange) {
  const items = c.echoes.items;
  const legacy = items.length === 5 && items.every(item => item.slot === undefined);
  const original = items.find((item, i) => (legacy ? i : item.slot) === change.slot - 1);
  if (original?.cost !== 3 || original.quality !== 5 || original.level !== 25) return;
  const main = original.mainStats.filter(x => x.value.endsWith('%'));
  if (main.length !== 1) return;
  const set = sonataEffects.find(s => s.id === (change.sonataId ?? original.sonata?.id));
  if (!set || !original.sonata) return;
  const old = { name: main[0].name, value: main[0].value };
  const next = change.mainStat ? { name: change.mainStat, value: '30%' } : old;
  const replacement = {
    ...original,
    sonata: { id: set.id, name: set.name, pieces: 0 },
    mainStats: original.mainStats.map(x => (x === main[0] ? next : x)),
  };
  const replaced = items.map(item => (item === original ? replacement : item));
  const updated = replaced.map(item =>
    item.sonata
      ? { ...item, sonata: { ...item.sonata, pieces: replaced.filter(e => e.sonata?.id === item.sonata?.id).length } }
      : item,
  );
  const character = { ...c, attributes: [], echoes: { ...c.echoes, items: updated } };
  return {
    character,
    slot: change.slot,
    before: { mainStat: old, sonataId: original.sonata.id },
    after: { mainStat: next, sonataId: set.id },
  };
}

function difference(before: number, after: number) {
  return { before, after, delta: after - before, relative: before === 0 ? null : (after - before) / before };
}

type Damage = ReturnType<typeof settleCharacterDamage>;
function stepExpected(damage: Damage, step: number) {
  const direct = damage.hits.filter(h => h.step === step).reduce((n, h) => n + h.damage.expected, 0);
  return damage.additional.filter(h => h.step === step).reduce((n, h) => n + h.expected, direct);
}

export function compareEchoBuild(
  change: NonNullable<ReturnType<typeof changeEcho>>,
  saved: Parameters<typeof prepareCombatant>[1],
  options: BattleOptions,
  commands: readonly Command[],
  original: ReturnType<typeof prepareCombatant>,
  damage: Damage,
  originalOk: boolean,
  defaultResistances = false,
  additionalElements: readonly Element[] = [],
) {
  const { character, ...swap } = change;
  let candidate = prepareCombatant(character, saved);
  const candidateHavoc = candidate.equipment.sonata?.id === 12 || candidate.equipment.echo?.element === 'havoc';
  if (candidateHavoc && defaultResistances && saved.havocResistance === undefined)
    candidate = prepareCombatant(character, { ...saved, havocResistance: 0.1 });
  const before = original.panel.stats,
    after = candidate.panel.stats;
  const panel = Object.fromEntries(
    [...new Set([...Object.keys(before), ...Object.keys(after)])].map(key => [
      key,
      difference(before[key] ?? 0, after[key] ?? 0),
    ]),
  );
  const replay = createBattle({
    ...options,
    sequence: candidate.sequence,
    passives: candidate.passives,
    equipment: candidate.equipment,
    healingStats: candidate.healingStats,
    energyRegen: candidate.panel.stats.共鸣效率 / 100,
    critRate: candidate.setup.critRate,
    tuneBoost: candidate.panel.stats.谐度破坏增幅,
    tuneProgressEfficiency: candidate.panel.stats.偏谐值累积效率 / 100,
    level: candidate.setup.level,
  }).run(commands);
  const next = settleCharacterDamage(
    character.id,
    replay.events,
    candidate.setup,
    candidateHavoc || original.equipment.sonata?.id === 12 || original.equipment.echo?.element === 'havoc',
    additionalElements,
  );
  // Set-triggered Outro hits may legitimately appear or disappear when the five-piece threshold changes.
  const regularHits = (result: Damage) =>
    result.hits.filter(hit => hit.event.type !== 'outroHit' || hit.event.rateSource !== 'equipment');
  function align(beforeHits: Damage['hits'], afterHits: Damage['hits']) {
    return (
      beforeHits.length === afterHits.length &&
      beforeHits.every(({ step, event }, i) => {
        const other = afterHits[i];
        return (
          other.step === step &&
          other.event.action === event.action &&
          other.event.type === event.type &&
          other.event.element === event.element &&
          (event.type === 'outroHit' || (other.event.type !== 'outroHit' && other.event.damageId === event.damageId))
        );
      })
    );
  }
  const identical = align(damage.hits, next.hits);
  const beforeHits = identical ? damage.hits : regularHits(damage);
  const afterHits = identical ? next.hits : regularHits(next);
  const aligned = identical || align(beforeHits, afterHits);
  const complete =
    (damage.hits.length > 0 || next.hits.length > 0 || damage.additional.length > 0 || next.additional.length > 0) &&
    aligned &&
    originalOk &&
    replay.ok &&
    damage.totalExpected !== null &&
    next.totalExpected !== null;
  const steps = complete
    ? [...new Set([...damage.hits, ...next.hits, ...damage.additional, ...next.additional].map(h => h.step))]
        .sort((a, b) => a - b)
        .map(step => {
          const hits = beforeHits.flatMap((hit, i) => {
            if (hit.step !== step) return [];
            const other = afterHits[i];
            return [
              {
                damageId: 'damageId' in hit.event ? hit.event.damageId : undefined,
                afterAttribute: other.input.attribute,
                afterBonus: other.input.bonus ?? 0,
                expected: difference(hit.damage.expected, other.damage.expected),
              },
            ];
          });
          const command = commands[step - 1];
          const periodicAction = command?.type === 'periodicTick' ? command.state : undefined;
          return {
            step,
            action:
              damage.hits.find(h => h.step === step)?.event.action ??
              next.hits.find(h => h.step === step)?.event.action ??
              periodicAction,
            hits,
            expected: difference(stepExpected(damage, step), stepExpected(next, step)),
          };
        })
    : [];
  return {
    swap,
    panel,
    steps,
    ok: replay.ok,
    unresolved: next.unresolved,
    failure: replay.ok ? undefined : { step: replay.step, reason: replay.reason },
    sets: { before: original.panel.sets, after: candidate.panel.sets },
    excluded: { before: original.panel.excluded, after: candidate.panel.excluded },
    total: complete ? difference(damage.subtotalExpected, next.subtotalExpected) : null,
  };
}
