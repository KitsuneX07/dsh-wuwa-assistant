// Weapon inputs: one resolution path for both the prepared public snapshots and the read-only DSH
// cache, plus a passive resolver that keeps four different readings apart.
//
// A weapon passive is resolved into exactly one of:
//   applied            a leading clause states an always-on stat; its value comes from the numbered
//                      parameter slot for the weapon's refinement. Stated data.
//   conditional-only   the passive exists but its first clause only applies while something happens
//                      (a trigger, a stack, a timer). Its panel contribution is 0 under the static
//                      model A1 — that is a model assumption, never a data gap.
//   unparseable        the text names a bonus this tool cannot turn into a stat. Kept as unknown so
//                      it is not silently read as zero.
//   no-effect          the snapshot has no passive text at all. Unknown: the file may be incomplete.
//   missing            no snapshot for this weapon id at the pinned version and language. Unknown.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CONDITION_MARKERS,
  ELEMENTS,
  PERCENT_CLAUSE,
  SLOT_CLAUSE,
  canonicalStat,
  contributionKey,
  parseNanokaElement,
  parseTextPercent,
  stripMarkup,
} from './units.mjs';

/** Effect clauses in document order, markup and whitespace removed, `{n}` slots kept. */
export function effectClauses(effect) {
  return String(effect ?? '')
    .split('。')
    .map((raw) => stripMarkup(raw).replace(/[，,；;]$/, ''))
    .filter((clause) => clause !== '');
}

/**
 * Row-level stats a description could push, read backwards from each "提升"/"加深".
 *
 * Only used to say *which* panel rows a conditional effect could have touched, never to value it.
 * Returns an empty list when the text names no panel stat at all (a concerto-energy refund, say),
 * and `['*']` when it names a bonus this tool cannot map, so the flag falls back to every row.
 */
export function statsInClauses(clauses) {
  const keys = new Set();
  let mentionsBonus = false;
  for (const clause of clauses) {
    for (const match of clause.matchAll(/提升|加深/g)) {
      mentionsBonus = true;
      const before = clause.slice(0, match.index);
      for (const piece of before.split(/[，。；：、和与及使层]/)) {
        for (let length = Math.min(piece.length, 12); length >= 2; length -= 1) {
          const key = canonicalStat(piece.slice(piece.length - length));
          if (key !== undefined) {
            keys.add(key);
            break;
          }
        }
      }
    }
  }
  if (keys.size === 0) return mentionsBonus ? ['*'] : [];
  const stats = new Set();
  for (const key of keys) {
    if (key === 'allDmg') {
      stats.add('allDmg');
      for (const element of ELEMENTS) stats.add(`elementDmg:${element}`);
    } else {
      stats.add(key);
    }
  }
  return [...stats].sort();
}

function slotAmount(param, slot, refinement) {
  const column = Array.isArray(param) ? param[slot] : undefined;
  if (!Array.isArray(column)) return undefined;
  const index = Math.min(Math.max(refinement, 1), column.length) - 1;
  return parseTextPercent(column[index]);
}

/**
 * Resolve one weapon's passive.
 * @param detail    Nanoka weapon detail (`effect`, `param`)
 * @param refinement resonance level 1..5, clamped to the parameter columns that exist
 */
export function resolveWeaponPassive(detail, refinement) {
  const effect = detail?.effect;
  const clauses = effectClauses(effect);
  if (clauses.length === 0) {
    return {
      status: 'no-effect',
      clauses: [],
      stopper: undefined,
      affectedStats: [],
      reason: 'no passive text in the snapshot',
    };
  }
  const applied = [];
  let stopper;
  for (const clause of clauses) {
    // A conditional clause is recognised before its wording is parsed: "施放变奏技能时，自身共鸣
    // 技能伤害加成提升{0}" ends in a slot like an always-on clause does, but it only applies while
    // something happens.
    if (CONDITION_MARKERS.some((marker) => clause.includes(marker))) {
      stopper = { clause, kind: 'conditional' };
      break;
    }
    const slot = SLOT_CLAUSE.exec(clause);
    if (slot) {
      const key = contributionKey(slot[1], true);
      const amount = slotAmount(detail.param, Number(slot[2]), refinement);
      if (key !== undefined && amount !== undefined) {
        applied.push({ key, amount, origin: `weapon-effect:param${slot[2]}`, clause });
        continue;
      }
      stopper = { clause, kind: 'unparseable', why: key === undefined ? 'stat not modelled' : 'parameter slot empty' };
      break;
    }
    const percent = PERCENT_CLAUSE.exec(clause);
    if (percent) {
      const key = contributionKey(percent[1], true);
      const amount = parseTextPercent(`${percent[2]}%`);
      if (key !== undefined && amount !== undefined) {
        applied.push({ key, amount, origin: 'weapon-effect:literal', clause });
        continue;
      }
      stopper = { clause, kind: 'unparseable', why: 'stat not modelled' };
      break;
    }
    stopper = { clause, kind: 'unparseable', why: 'clause does not state a stat increase' };
    break;
  }
  if (applied.length > 0) {
    return { status: 'applied', clauses: applied, stopper, affectedStats: [] };
  }
  const affectedStats = statsInClauses(clauses);
  if (stopper?.kind === 'conditional') {
    return {
      status: 'conditional-only',
      clauses: [],
      stopper,
      affectedStats,
      reason: 'every clause is triggered, timed or stacked',
    };
  }
  if (stopper?.kind === 'unparseable') {
    return {
      status: 'unparseable',
      clauses: [],
      stopper,
      affectedStats,
      reason: `${stopper.why ?? 'clause shape'} in "${stopper.clause}"`,
    };
  }
  return { status: 'no-effect', clauses: [], stopper, affectedStats, reason: 'no always-on clause and no stat wording' };
}

/**
 * Static weapon inputs from one Nanoka detail: white attack, secondary stats and the passive
 * resolution. `resolution` is the display half-step of the value: 0 for raw Nanoka numbers.
 */
export function weaponFromDetail(detail, { level, breach, resonanceLevel }) {
  if (!detail) return undefined;
  const stats = detail.stats?.[String(breach)]?.[String(level)];
  if (!stats) return undefined;
  const parts = stats.map((element) => ({ name: String(element.name), ...parseNanokaElement(element) }));
  const attack = parts.find((part) => part.name === '攻击' && !part.percent);
  const secondary = parts.filter((part) => part !== attack);
  return {
    id: Number(detail.id),
    name: detail.name === undefined ? undefined : String(detail.name),
    attack: attack?.amount,
    secondary: secondary.map((part) => ({ name: part.name, amount: part.amount, percent: part.percent })),
    passive: resolveWeaponPassive(detail, Number(resonanceLevel) || 1),
    source: 'nanoka-weapon-detail',
  };
}

/** Every `<version>/<lang>/weapon/*.json` file in one prepared cache directory. */
export function readPreparedWeapons(dir) {
  const byId = new Map();
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  } catch {
    manifest = undefined;
  }
  const ids = Array.isArray(manifest?.ids) ? manifest.ids : [];
  for (const id of ids) {
    try {
      const detail = JSON.parse(readFileSync(join(dir, 'weapon', `${id}.json`), 'utf8'));
      byId.set(Number(id), detail);
    } catch {
      // A file listed in the manifest but unreadable is reported as unreadable, not as an empty detail.
      byId.set(Number(id), undefined);
    }
  }
  return { dir, manifest, byId };
}
