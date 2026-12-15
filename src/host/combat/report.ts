// Report: global, turn, character, skill and damage-type rollups plus per-entry traces.
//
// Completeness is derived, not declared:
//   - any error issue (unknown type, missing input, unsupported effect)
//     makes the report partial;
//   - any assumption (conditional passive, partial skill tree, display precision) makes it estimated;
//   - only a report with neither is complete.
// Entries that could not settle stay in the report with their issues, so a missing formula or input
// points at the exact entry instead of silently shrinking the total.

import type {
  CombatIssue,
  CombatReport,
  CombatSnapshot,
  CombatSummary,
  DamageResult,
  MergeGroup,
  SummaryGroup,
} from '../../shared/combat/contracts.ts';
import { DAMAGE_TYPE_BY_ID, DAMAGE_TYPE_LABEL, DAMAGE_TYPE_STAT, ELEMENT_BY_ID } from '../../shared/combat/units.ts';
import { isCoefficientFormula } from '../../shared/combat/contracts.ts';
import { settleSnapshot, skillReference } from './settle.ts';
import { resolveMechanismPlan } from './mechanisms.ts';

export function emptySummary(): CombatSummary {
  return { entries: 0, computed: 0, skipped: 0, hits: 0, nonCrit: 0, crit: 0, expected: 0 };
}

function addResult(summary: CombatSummary, result: DamageResult): void {
  summary.entries += 1;
  if (result.status !== 'computed' || !result.total) {
    summary.skipped += 1;
    return;
  }
  summary.computed += 1;
  summary.hits += result.hits;
  summary.nonCrit += result.total.nonCrit;
  summary.crit += result.total.crit ?? 0;
  summary.expected += result.total.expected;
}

function group(
  results: DamageResult[],
  key: (result: DamageResult) => string,
  label: (key: string) => string,
): SummaryGroup[] {
  const sums = new Map<string, CombatSummary>();
  for (const result of results) {
    const groupKey = key(result);
    const summary = sums.get(groupKey) ?? emptySummary();
    addResult(summary, result);
    sums.set(groupKey, summary);
  }
  return [...sums.entries()].map(([groupKey, summary]) => ({ key: groupKey, label: label(groupKey), summary }));
}

function usedStats(entry: CombatSnapshot['entries'][number]): Set<string> {
  if (isCoefficientFormula(entry.formula)) return new Set<string>();
  const used = new Set<string>([entry.baseStat]);
  if (entry.canCrit) {
    used.add('critRate');
    used.add('critDmg');
  }
  const element = ELEMENT_BY_ID[entry.element];
  if (element) used.add(`elementDmg:${element}`);
  const type = DAMAGE_TYPE_BY_ID[entry.damageType];
  if (type) used.add(DAMAGE_TYPE_STAT[type]);
  return used;
}

function buildGapIssues(snapshot: CombatSnapshot): CombatIssue[] {
  const issues: CombatIssue[] = [];
  const usedByCharacter = new Map<number, Set<string>>();
  for (const entry of snapshot.entries) {
    const used = usedByCharacter.get(entry.ownerId) ?? new Set<string>();
    for (const stat of usedStats(entry)) used.add(stat);
    usedByCharacter.set(entry.ownerId, used);
  }
  for (const character of snapshot.characters) {
    const used = usedByCharacter.get(character.id) ?? new Set<string>();
    for (const gap of character.build.gaps) {
      if (gap.stat !== undefined && !used.has(gap.stat)) continue;
      issues.push({
        code: 'build-gap',
        severity: gap.certainty === 'unknown' ? 'error' : 'assumption',
        path: `characters.${character.id}.build`,
        detail: `${gap.origin}: ${gap.reason}`,
      });
    }
    if (character.build.limits.precision === 'display') {
      issues.push({
        code: 'unit-anomaly',
        severity: 'assumption',
        path: `characters.${character.id}.build.limits.precision`,
        detail: 'stats come from display strings; values carry display precision',
      });
    }
  }
  return issues;
}

/** Merge only entries whose settlement conditions are identical. */
export function mergeResults(results: DamageResult[]): MergeGroup[] {
  const groups = new Map<string, MergeGroup>();
  for (const result of results) {
    if (result.status !== 'computed' || result.mergeKey === undefined || result.total === undefined) continue;
    const group = groups.get(result.mergeKey) ?? {
      key: result.mergeKey,
      entryIds: [],
      hits: 0,
      nonCrit: 0,
      crit: 0,
      expected: 0,
    };
    group.entryIds.push(result.entryId);
    group.hits += result.hits;
    group.nonCrit += result.total.nonCrit;
    group.crit += result.total.crit ?? 0;
    group.expected += result.total.expected;
    groups.set(result.mergeKey, group);
  }
  return [...groups.values()].filter(group => group.entryIds.length > 1);
}

export function buildReport(
  snapshot: CombatSnapshot,
  compileIssues: CombatIssue[] = [],
  options: import('./mechanisms.ts').MechanismSettlementOptions = {},
): CombatReport {
  const mechanismContext = resolveMechanismPlan(snapshot, options);
  const results = settleSnapshot(snapshot, mechanismContext);
  return reportFromResults(snapshot, results, [...compileIssues, ...mechanismContext.issues]);
}

/** Assemble a report from results already settled, including per-round plan slices. */
export function reportFromResults(
  snapshot: CombatSnapshot,
  results: DamageResult[],
  compileIssues: CombatIssue[] = [],
): CombatReport {
  const totals = emptySummary();
  for (const result of results) addResult(totals, result);

  const issues: CombatIssue[] = [...compileIssues, ...buildGapIssues(snapshot)];
  for (const result of results) issues.push(...result.issues);

  const turns = group(
    results,
    result => result.turnId,
    key => snapshot.turns.find(turn => turn.id === key)?.label ?? key,
  );
  const characters = group(
    results,
    result => String(result.ownerId),
    key => snapshot.characters.find(character => character.id === Number(key))?.name ?? key,
  );
  const skillLabels = new Map<string, string>();
  const skills = group(
    results,
    result => {
      const reference = skillReference(result.skill);
      const key = `${result.ownerId}|${reference.key}`;
      const owner =
        snapshot.characters.find(character => character.id === result.ownerId)?.name ?? String(result.ownerId);
      if (!skillLabels.has(key)) skillLabels.set(key, `${owner} · ${reference.label}`);
      return key;
    },
    key => skillLabels.get(key) ?? key,
  );
  const damageTypes = group(
    results,
    result => String(result.damageType ?? 'unknown'),
    key => (key === 'unknown' ? 'unknown' : (DAMAGE_TYPE_LABEL[key as keyof typeof DAMAGE_TYPE_LABEL] ?? key)),
  );

  const turnSum = turns.reduce((sum, turn) => sum + turn.summary.expected, 0);
  const severity = issues.reduce<'complete' | 'estimated' | 'partial'>((current, item) => {
    if (item.severity === 'error') return 'partial';
    if (item.severity === 'assumption' && current === 'complete') return 'estimated';
    return current;
  }, 'complete');

  const gameData: CombatReport['versions']['gameData'] = {
    version: snapshot.provenance.gameData.version,
    lang: snapshot.provenance.gameData.lang,
  };
  if (snapshot.provenance.gameData.fetchedAt !== undefined) gameData.fetchedAt = snapshot.provenance.gameData.fetchedAt;
  const personal = snapshot.provenance.personal
    ? {
        kind: snapshot.provenance.personal.kind,
        ...(snapshot.provenance.personal.fetchedAt === undefined
          ? {}
          : { capturedAt: snapshot.provenance.personal.fetchedAt }),
      }
    : null;

  return {
    blocked: false,
    versions: {
      schema: { id: snapshot.schema, version: snapshot.schemaVersion },
      kernel: snapshot.kernel,
      ruleset: snapshot.ruleset,
      gameData,
      personal,
    },
    completeness: severity,
    totals,
    turns,
    characters,
    skills,
    damageTypes,
    entries: results,
    merges: mergeResults(results),
    issues,
    reconciliation: {
      globalExpected: totals.expected,
      turnSumExpected: turnSum,
      matches: Math.abs(totals.expected - turnSum) < 1e-6,
      skippedEntries: results.filter(result => result.status !== 'computed').map(result => result.entryId),
    },
  };
}

/**
 * A report for a snapshot whose structure/version makes the current formulas inapplicable. No entry
 * is settled and the blocking issues carry their paths, so an incompatible snapshot never produces
 * plausible-looking damage numbers.
 */
export function blockedReport(snapshot: CombatSnapshot, issues: CombatIssue[]): CombatReport {
  const raw = (snapshot ?? {}) as Partial<CombatSnapshot>;
  const gameData = raw.provenance?.gameData as Partial<CombatSnapshot['provenance']['gameData']> | undefined;
  const personalRaw = raw.provenance?.personal as
    | Partial<NonNullable<CombatSnapshot['provenance']['personal']>>
    | null
    | undefined;
  const entries = Array.isArray(raw.entries) ? raw.entries : [];
  return {
    blocked: true,
    versions: {
      schema: {
        id: typeof raw.schema === 'string' ? raw.schema : 'unknown',
        version: typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 0,
      },
      kernel: {
        id: typeof raw.kernel?.id === 'string' ? raw.kernel.id : 'unknown',
        version: typeof raw.kernel?.version === 'string' ? raw.kernel.version : 'unknown',
      },
      ruleset: {
        id: typeof raw.ruleset?.id === 'string' ? raw.ruleset.id : 'unknown',
        version: typeof raw.ruleset?.version === 'string' ? raw.ruleset.version : 'unknown',
      },
      gameData: {
        version: typeof gameData?.version === 'string' ? gameData.version : 'unknown',
        lang: typeof gameData?.lang === 'string' ? gameData.lang : 'unknown',
        ...(typeof gameData?.fetchedAt === 'string' ? { fetchedAt: gameData.fetchedAt } : {}),
      },
      personal: personalRaw
        ? {
            kind: String(personalRaw.kind ?? 'unknown'),
            ...(typeof personalRaw.fetchedAt === 'string' ? { capturedAt: personalRaw.fetchedAt } : {}),
          }
        : null,
    },
    completeness: 'partial',
    totals: emptySummary(),
    turns: [],
    characters: [],
    skills: [],
    damageTypes: [],
    entries: [],
    merges: [],
    issues,
    reconciliation: {
      globalExpected: 0,
      turnSumExpected: 0,
      matches: true,
      skippedEntries: entries.map((entry, index) => {
        const id = (entry as { id?: unknown } | null)?.id;
        return typeof id === 'string' ? id : `entries[${index}]`;
      }),
    },
  };
}
