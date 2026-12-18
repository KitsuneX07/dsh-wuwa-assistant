// Snapshot lifecycle: create a self-contained input, validate it, serialize it, and patch it
// immutably. A snapshot that passes `checkCompatibility` can be deserialized on another machine with
// no database, network or upstream cache and settle the same numbers.

import {
  COMBAT_KERNEL_ID,
  COMBAT_KERNEL_VERSION,
  effectUnit,
  isDamageFormula,
  validTuneKind,
  COMBAT_RULESET_ID,
  COMBAT_RULESET_VERSION,
  COMBAT_SCHEMA,
  COMBAT_SCHEMA_VERSION,
  SCHEMA_KERNEL_MIN,
  SUPPORTED_KERNEL_MAJOR,
  SUPPORTED_RULESET_VERSIONS,
  SUPPORTED_SCHEMA_VERSIONS,
} from '../../shared/combat/contracts.ts';
import type {
  CombatCharacter,
  CombatEffect,
  CombatIssue,
  CombatSnapshot,
  CombatPlan,
  CombatTurn,
  DamageEntry,
  EnemyState,
  GameDataRef,
  MechanismPlan,
  PersonalDataRef,
  RebuildInput,
} from '../../shared/combat/contracts.ts';
import { buildFromRebuild, rebuildWithEquipment } from './build.ts';
import type { WeaponBuildInput } from '../../shared/combat/contracts.ts';
import { expandCombatPlan, inspectCombatPlan } from '../../shared/combat/plan.ts';
import { emptyMechanismPlan, inspectMechanismPlan, validateMechanismPlan } from './mechanisms.ts';

export type SnapshotResult =
  | { ok: true; snapshot: CombatSnapshot; issues: CombatIssue[] }
  | { ok: false; issues: CombatIssue[] };

export interface SnapshotDraft {
  provenance: {
    gameData: GameDataRef;
    personal?: PersonalDataRef | null;
    generatedAt?: string;
  };
  characters: CombatCharacter[];
  enemies: EnemyState[];
  effects?: CombatEffect[];
  entries?: DamageEntry[];
  turns: CombatTurn[];
  conditions?: string[];
  mechanisms?: MechanismPlan;
  plan?: CombatPlan;
  kernel?: { id: string; version: string };
  ruleset?: { id: string; version: string };
  schemaVersion?: number;
}

function issue(
  code: CombatIssue['code'],
  severity: CombatIssue['severity'],
  path: string,
  detail: string,
): CombatIssue {
  return { code, severity, path, detail };
}

const SOURCE_KINDS = new Set(['nanoka', 'kurobbs', 'manual', 'rule']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Structural inspection at the deserialization boundary.
 *
 * Only shape is checked here: containers and required nested objects that the kernel would otherwise
 * dereference. Values that are present but unsupported (unknown formula, unknown multiplier kind,
 * wrong effect unit, unknown damage type) stay in the snapshot and are rejected per entry during
 * settlement, so valid siblings still settle.
 */
export function inspectSnapshotStructure(input: unknown): CombatIssue[] {
  const issues: CombatIssue[] = [];
  const bad = (path: string, detail: string, code: CombatIssue['code'] = 'schema'): void => {
    issues.push(issue(code, 'error', path, detail));
  };
  if (!isRecord(input)) {
    bad('text', 'snapshot must be a JSON object');
    return issues;
  }
  if (typeof input.schemaVersion !== 'number' || !Number.isInteger(input.schemaVersion)) {
    bad('schemaVersion', 'snapshot schemaVersion must be an integer');
  }
  const schemaVersion = typeof input.schemaVersion === 'number' ? input.schemaVersion : 0;
  const kernel = input.kernel;
  if (!isRecord(kernel) || typeof kernel.id !== 'string' || typeof kernel.version !== 'string') {
    bad('kernel', 'kernel {id, version} is required', 'missing-field');
  }
  const ruleset = input.ruleset;
  if (!isRecord(ruleset) || typeof ruleset.id !== 'string' || typeof ruleset.version !== 'string') {
    bad('ruleset', 'ruleset {id, version} is required', 'missing-field');
  }
  const provenance = input.provenance;
  if (!isRecord(provenance)) {
    bad('provenance', 'provenance object is required', 'missing-field');
  } else {
    const gameData = provenance.gameData;
    if (!isRecord(gameData) || typeof gameData.version !== 'string' || typeof gameData.lang !== 'string') {
      bad('provenance.gameData', 'gameData {version, lang} is required', 'missing-field');
    }
    if (provenance.personal !== null && provenance.personal !== undefined && !isRecord(provenance.personal)) {
      bad('provenance.personal', 'personal provenance must be an object or null');
    }
  }

  for (const key of ['characters', 'enemies', 'effects', 'entries', 'turns', 'conditions']) {
    if (!Array.isArray(input[key])) bad(key, `snapshot field ${key} must be an array`);
  }
  if (input.mechanisms !== undefined) {
    issues.push(...inspectMechanismPlan(input.mechanisms, 'mechanisms'));
  } else if (schemaVersion >= 2) {
    bad('mechanisms', 'schema 2 and 3 snapshots must declare a mechanism plan', 'missing-field');
  }
  if (input.plan !== undefined) {
    issues.push(...inspectCombatPlan(input.plan));
  } else if (schemaVersion === 3) {
    bad('plan', 'schema 3 snapshots must declare a combat plan', 'missing-field');
  }
  if (schemaVersion < 3 && input.plan !== undefined) {
    bad('plan', 'schema 1 and 2 snapshots cannot carry a combat plan; use schema 3');
  }
  if (schemaVersion <= 1 && input.mechanisms !== undefined) {
    const plan = input.mechanisms as Partial<MechanismPlan>;
    if ((plan.instances?.length ?? 0) > 0 || (plan.definitions?.length ?? 0) > 0) {
      bad('mechanisms', 'schema 1 snapshots cannot carry mechanism rules; use schema 2');
    }
  }

  if (Array.isArray(input.characters)) {
    input.characters.forEach((value, index) => {
      const path = `characters[${index}]`;
      if (!isRecord(value)) {
        bad(path, 'character must be an object');
        return;
      }
      if (typeof value.id !== 'number' || !Number.isFinite(value.id))
        bad(`${path}.id`, 'character id must be a number');
      if (typeof value.level !== 'number' || !Number.isFinite(value.level))
        bad(`${path}.level`, 'level must be a number');
      if (typeof value.element !== 'string') bad(`${path}.element`, 'element must be a string');
      if (value.chains !== undefined && (typeof value.chains !== 'number' || !Number.isFinite(value.chains))) {
        bad(`${path}.chains`, 'chains must be a number when present');
      }
      if (!isRecord(value.build)) {
        bad(`${path}.build`, 'build object is required', 'missing-field');
        return;
      }
      const build = value.build;
      if (!isRecord(build.stats)) bad(`${path}.build.stats`, 'build stats must be an object');
      if (!Array.isArray(build.contributions)) bad(`${path}.build.contributions`, 'contributions must be an array');
      if (!Array.isArray(build.gaps)) bad(`${path}.build.gaps`, 'gaps must be an array');
      if (!isRecord(build.limits)) bad(`${path}.build.limits`, 'build limits must be an object');
      if (value.rebuild !== undefined && value.rebuild !== null) {
        if (!isRecord(value.rebuild)) {
          bad(`${path}.rebuild`, 'rebuild must be an object or null');
          return;
        }
        const rebuild = value.rebuild;
        if (!isRecord(rebuild.base)) bad(`${path}.rebuild.base`, 'rebuild base must be an object');
        if (!Array.isArray(rebuild.nodes)) bad(`${path}.rebuild.nodes`, 'rebuild nodes must be an array');
        if (!Array.isArray(rebuild.echoes)) bad(`${path}.rebuild.echoes`, 'rebuild echoes must be an array');
        if (!Array.isArray(rebuild.sonataTiers))
          bad(`${path}.rebuild.sonataTiers`, 'rebuild sonataTiers must be an array');
        if (rebuild.weapon !== null && !isRecord(rebuild.weapon))
          bad(`${path}.rebuild.weapon`, 'rebuild weapon must be an object or null');
        if (isRecord(rebuild.weapon) && rebuild.weapon.resonanceLevel !== undefined) {
          const rank = rebuild.weapon.resonanceLevel;
          if (typeof rank !== 'number' || !Number.isInteger(rank) || rank < 1 || rank > 5)
            bad(`${path}.rebuild.weapon.resonanceLevel`, 'weapon resonance level must be 1–5');
        }
        if (typeof rebuild.nodeState !== 'string') bad(`${path}.rebuild.nodeState`, 'nodeState must be a string');
      }
    });
  }

  if (Array.isArray(input.enemies)) {
    input.enemies.forEach((value, index) => {
      const path = `enemies[${index}]`;
      if (!isRecord(value)) {
        bad(path, 'enemy must be an object');
        return;
      }
      if (typeof value.id !== 'string') bad(`${path}.id`, 'enemy id must be a string');
      if (typeof value.level !== 'number' || !Number.isFinite(value.level))
        bad(`${path}.level`, 'enemy level must be a number');
      if (!isRecord(value.resistance)) bad(`${path}.resistance`, 'enemy resistance must be an object');
    });
  }

  if (Array.isArray(input.entries)) {
    input.entries.forEach((value, index) => {
      const path = `entries[${index}]`;
      if (!isRecord(value)) {
        bad(path, 'entry must be an object');
        return;
      }
      if (typeof value.id !== 'string') bad(`${path}.id`, 'entry id must be a string');
      if (typeof value.ownerId !== 'number') bad(`${path}.ownerId`, 'ownerId must be a number');
      if (typeof value.turnId !== 'string') bad(`${path}.turnId`, 'turnId must be a string');
      if (!isRecord(value.skill) || typeof value.skill.type !== 'string') {
        bad(`${path}.skill`, 'skill {type} is required', 'missing-field');
      }
      if (value.formula !== undefined && typeof value.formula !== 'string')
        bad(`${path}.formula`, 'formula must be a string');
      if (value.canCrit !== undefined && typeof value.canCrit !== 'boolean')
        bad(`${path}.canCrit`, 'canCrit must be a boolean');
      if (typeof value.element !== 'number') bad(`${path}.element`, 'element must be a number');
      if (typeof value.damageType !== 'number') bad(`${path}.damageType`, 'damageType must be a number');
      if (typeof value.hits !== 'number') bad(`${path}.hits`, 'hits must be a number');
      if (typeof value.baseStat !== 'string') bad(`${path}.baseStat`, 'baseStat must be a string');
      if (!isRecord(value.multiplier)) {
        bad(`${path}.multiplier`, 'multiplier object is required', 'missing-field');
        return;
      }
      const multiplier = value.multiplier;
      if (typeof multiplier.kind !== 'string') {
        bad(`${path}.multiplier.kind`, 'multiplier kind is required', 'missing-field');
        return;
      }
      if (multiplier.kind === 'rate_lv') {
        if (!Array.isArray(multiplier.values)) bad(`${path}.multiplier.values`, 'rate_lv values must be an array');
        if (typeof multiplier.index !== 'number') bad(`${path}.multiplier.index`, 'rate_lv index must be a number');
      } else if (multiplier.kind === 'manual') {
        if (typeof multiplier.percent !== 'number')
          bad(`${path}.multiplier.percent`, 'manual multiplier percent must be a number');
      }
      if (!isRecord(value.source) || typeof value.source.kind !== 'string') {
        bad(`${path}.source`, 'damage source {kind} is required', 'missing-field');
      }
      if (value.triggeredBy !== undefined) {
        if (!isRecord(value.triggeredBy)) {
          bad(`${path}.triggeredBy`, 'triggeredBy must be an object');
          return;
        }
        if (value.triggeredBy.entryId !== undefined && typeof value.triggeredBy.entryId !== 'string') {
          bad(`${path}.triggeredBy.entryId`, 'triggered-by entryId must be a string');
        }
      }
    });
  }

  if (Array.isArray(input.effects)) {
    input.effects.forEach((value, index) => {
      const path = `effects[${index}]`;
      if (!isRecord(value)) {
        bad(path, 'effect must be an object');
        return;
      }
      if (typeof value.id !== 'string') bad(`${path}.id`, 'effect id must be a string');
      if (typeof value.kind !== 'string') bad(`${path}.kind`, 'effect kind must be a string');
      if (typeof value.value !== 'number') bad(`${path}.value`, 'effect value must be a number');
      if (typeof value.unit !== 'string') bad(`${path}.unit`, 'effect unit must be a string');
      if (!isRecord(value.scope) || typeof value.scope.kind !== 'string') {
        bad(`${path}.scope`, 'effect scope {kind} is required', 'missing-field');
        return;
      }
      const scope = value.scope;
      if (!['global', 'character', 'skill', 'entry', 'entries'].includes(String(scope.kind)))
        bad(`${path}.scope.kind`, 'unknown effect scope');
      if (scope.kind === 'character' && typeof scope.characterId !== 'number')
        bad(`${path}.scope.characterId`, 'character scope needs a characterId');
      if (scope.kind === 'entry' && typeof scope.entryId !== 'string')
        bad(`${path}.scope.entryId`, 'entry scope needs an entryId');
      if (
        scope.kind === 'entries' &&
        (!Array.isArray(scope.entryIds) || scope.entryIds.some(id => typeof id !== 'string'))
      ) {
        bad(`${path}.scope.entryIds`, 'entries scope needs entry ids');
      }
      if (!isRecord(value.source) || typeof value.source.kind !== 'string') {
        bad(`${path}.source`, 'effect source {kind} is required', 'missing-field');
      }
    });
  }

  if (Array.isArray(input.turns)) {
    input.turns.forEach((value, index) => {
      if (!isRecord(value) || typeof value.id !== 'string')
        bad(`turns[${index}]`, 'turn {id} is required', 'missing-field');
    });
  }
  if (Array.isArray(input.conditions)) {
    input.conditions.forEach((value, index) => {
      if (typeof value !== 'string') bad(`conditions[${index}]`, 'condition must be a string');
    });
  }
  return issues;
}

function kernelMajor(version: string): number | undefined {
  const match = /^(\d+)\./.exec(version);
  return match ? Number(match[1]) : undefined;
}

function versionAtLeast(version: string, minimum: string): boolean {
  const left = version.split(/[.+-]/).map(part => Number(part));
  const right = minimum.split(/[.+-]/).map(part => Number(part));
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;
    if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
    if (a !== b) return a > b;
  }
  return true;
}

/** Version compatibility. Anything outside the declared schema/kernel/ruleset is rejected. */
export function checkCompatibility(snapshot: CombatSnapshot): CombatIssue[] {
  const issues: CombatIssue[] = [];
  if (snapshot.schema !== COMBAT_SCHEMA) {
    issues.push(issue('schema', 'error', 'schema', `expected schema ${COMBAT_SCHEMA}, got ${String(snapshot.schema)}`));
  }
  if (snapshot.schemaVersion !== COMBAT_SCHEMA_VERSION) {
    if (!(SUPPORTED_SCHEMA_VERSIONS as readonly number[]).includes(snapshot.schemaVersion)) {
      issues.push(
        issue(
          'schema',
          'error',
          'schemaVersion',
          `snapshot schema version ${snapshot.schemaVersion} is not supported (expected one of ${SUPPORTED_SCHEMA_VERSIONS.join(', ')})`,
        ),
      );
    }
  }
  if (snapshot.kernel.id !== COMBAT_KERNEL_ID) {
    issues.push(
      issue(
        'kernel-version',
        'error',
        'kernel.id',
        `expected kernel ${COMBAT_KERNEL_ID}, got ${String(snapshot.kernel.id)}`,
      ),
    );
  }
  const major = kernelMajor(String(snapshot.kernel.version));
  if (major === undefined) {
    issues.push(
      issue(
        'kernel-version',
        'error',
        'kernel.version',
        `kernel version "${snapshot.kernel.version}" is not parseable`,
      ),
    );
  } else if (major !== SUPPORTED_KERNEL_MAJOR) {
    issues.push(
      issue(
        'kernel-version',
        'error',
        'kernel.version',
        `kernel ${snapshot.kernel.version} has major ${major}; this build supports major ${SUPPORTED_KERNEL_MAJOR}`,
      ),
    );
  } else {
    const minimum = SCHEMA_KERNEL_MIN[snapshot.schemaVersion];
    if (minimum !== undefined && !versionAtLeast(String(snapshot.kernel.version), minimum)) {
      issues.push(
        issue(
          'kernel-version',
          'error',
          'kernel.version',
          `kernel ${snapshot.kernel.version} is too old for schema ${snapshot.schemaVersion} (needs ${minimum})`,
        ),
      );
    }
  }
  if (snapshot.ruleset.id !== COMBAT_RULESET_ID) {
    issues.push(
      issue(
        'ruleset-version',
        'error',
        'ruleset.id',
        `expected ruleset ${COMBAT_RULESET_ID}, got ${String(snapshot.ruleset.id)}`,
      ),
    );
  }
  if (!(SUPPORTED_RULESET_VERSIONS as readonly string[]).includes(snapshot.ruleset.version)) {
    issues.push(
      issue(
        'ruleset-version',
        'error',
        'ruleset.version',
        `ruleset version ${snapshot.ruleset.version} is not supported (${SUPPORTED_RULESET_VERSIONS.join(', ')})`,
      ),
    );
  }
  const gameData = snapshot.provenance.gameData;
  if (gameData?.version === undefined || gameData.version === '') {
    issues.push(issue('missing-field', 'error', 'provenance.gameData.version', 'game-data version is required'));
  }
  if (gameData?.lang === undefined || gameData.lang === '') {
    issues.push(issue('missing-field', 'error', 'provenance.gameData.lang', 'game-data language is required'));
  }
  const personal = snapshot.provenance.personal;
  if (personal) {
    if (personal.kind !== 'kurobbs' && personal.kind !== 'manual') {
      issues.push(
        issue(
          'schema',
          'error',
          'provenance.personal.kind',
          `personal source "${personal.kind}" is not kurobbs/manual`,
        ),
      );
    }
    if (personal.version !== undefined) {
      issues.push(
        issue(
          'schema',
          'error',
          'provenance.personal.version',
          'personal capture must not carry a game-data version; keep the capture time separate from the Nanoka version',
        ),
      );
    }
  }
  return issues;
}

function validateCharacter(character: CombatCharacter, path: string, issues: CombatIssue[]): void {
  if (!isRecord(character)) {
    issues.push(issue('schema', 'error', path, 'character must be an object'));
    return;
  }
  if (!isRecord(character.build) || !isRecord(character.build.stats)) {
    issues.push(issue('missing-field', 'error', `${path}.build`, 'character build stats are required'));
    return;
  }
  if (!Number.isInteger(character.id) || character.id < 0) {
    issues.push(issue('invalid-value', 'error', `${path}.id`, `character id ${character.id} is invalid`));
  }
  if (!Number.isFinite(character.level) || character.level < 1) {
    issues.push(issue('invalid-value', 'error', `${path}.level`, `level ${character.level} is invalid`));
  }
  if (typeof character.element !== 'string') {
    issues.push(issue('invalid-value', 'error', `${path}.element`, 'element is required'));
  }
  if (character.chains !== undefined) {
    if (!Number.isInteger(character.chains) || character.chains < 0 || character.chains > 6) {
      issues.push(
        issue('invalid-value', 'error', `${path}.chains`, `resonance chain count ${character.chains} is outside 0..6`),
      );
    }
  }
  for (const [key, value] of Object.entries(character.build.stats)) {
    if (!Number.isFinite(value)) {
      issues.push(issue('invalid-value', 'error', `${path}.build.stats.${key}`, `stat ${key} is not finite`));
    }
  }
  if (!Array.isArray(character.build.gaps)) return;
  for (const [index, gap] of character.build.gaps.entries()) {
    if (gap?.certainty !== 'unknown' && gap?.certainty !== 'assumption') {
      issues.push(
        issue(
          'invalid-value',
          'error',
          `${path}.build.gaps[${index}].certainty`,
          `unknown certainty ${String(gap?.certainty)}`,
        ),
      );
    }
  }
}

function validateEffect(
  effect: CombatEffect,
  path: string,
  characterIds: Set<number>,
  entryIds: Set<string>,
  issues: CombatIssue[],
): void {
  if (!isRecord(effect)) {
    issues.push(issue('schema', 'error', path, 'effect must be an object'));
    return;
  }
  if (!Number.isFinite(effect.value)) {
    issues.push(issue('invalid-value', 'error', `${path}.value`, `effect value is not finite`));
  }
  if (effect.unit !== effectUnit(effect.kind)) {
    issues.push(issue('unit-anomaly', 'error', `${path}.unit`, `expected ${effectUnit(effect.kind)}`));
  }
  if (!isRecord(effect.source) || !SOURCE_KINDS.has(String(effect.source.kind))) {
    issues.push(issue('invalid-source', 'error', `${path}.source.kind`, 'effect source kind is not a declared basis'));
  }
  if (!isRecord(effect.scope) || typeof effect.scope.kind !== 'string') {
    issues.push(issue('missing-field', 'error', `${path}.scope`, 'effect scope is required'));
    return;
  }
  const scope = effect.scope;
  if (scope.kind === 'character' && !characterIds.has(scope.characterId)) {
    issues.push(
      issue(
        'unknown-reference',
        'error',
        `${path}.scope.characterId`,
        `character ${scope.characterId} is not in the snapshot`,
      ),
    );
  }
  if (scope.kind === 'skill' && scope.characterId !== undefined && !characterIds.has(scope.characterId)) {
    issues.push(
      issue(
        'unknown-reference',
        'error',
        `${path}.scope.characterId`,
        `character ${scope.characterId} is not in the snapshot`,
      ),
    );
  }
  if (scope.kind === 'entry' && !entryIds.has(scope.entryId)) {
    issues.push(
      issue('unknown-reference', 'error', `${path}.scope.entryId`, `entry ${scope.entryId} is not in the snapshot`),
    );
  }
  if (scope.kind === 'entries') {
    if (!Array.isArray(scope.entryIds) || scope.entryIds.length === 0) {
      issues.push(issue('invalid-value', 'error', `${path}.scope.entryIds`, 'entries scope needs at least one entry'));
      return;
    }
    for (const entryId of scope.entryIds) {
      if (!entryIds.has(entryId)) {
        issues.push(
          issue('unknown-reference', 'error', `${path}.scope.entryIds`, `entry ${entryId} is not in the snapshot`),
        );
      }
    }
  }
}

function validateEntry(
  entry: DamageEntry,
  path: string,
  characterIds: Set<number>,
  turnIds: Set<string>,
  enemyIds: Set<string>,
  entryIds: Set<string>,
  issues: CombatIssue[],
): void {
  if (!isRecord(entry)) {
    issues.push(issue('schema', 'error', path, 'entry must be an object'));
    return;
  }
  if (!isRecord(entry.skill) || typeof entry.skill.type !== 'string') {
    issues.push(issue('missing-field', 'error', `${path}.skill`, 'skill reference is required'));
    return;
  }
  if (!isRecord(entry.multiplier) || typeof entry.multiplier.kind !== 'string') {
    issues.push(issue('missing-field', 'error', `${path}.multiplier`, 'multiplier source is required'));
    return;
  }
  const formula = (entry as { formula?: unknown }).formula;
  if (formula === undefined) {
    issues.push(issue('missing-field', 'error', `${path}.formula`, 'formula is required'));
  } else if (!isDamageFormula(formula)) {
    issues.push(issue('unknown-formula', 'error', `${path}.formula`, `formula "${String(formula)}" is not supported`));
  }
  if (!validTuneKind(entry)) {
    issues.push(issue('invalid-value', 'error', `${path}.tuneKind`, 'tune kind conflicts with formula or element'));
  }
  if (typeof (entry as { canCrit?: unknown }).canCrit !== 'boolean') {
    issues.push(issue('missing-field', 'error', `${path}.canCrit`, 'canCrit must be declared as a boolean'));
  }
  if (!isRecord(entry.source) || !SOURCE_KINDS.has(String(entry.source.kind))) {
    issues.push(issue('invalid-source', 'error', `${path}.source.kind`, 'damage source kind is not a declared basis'));
  }
  const triggeredById = entry.triggeredBy?.entryId;
  if (triggeredById !== undefined && !entryIds.has(triggeredById)) {
    issues.push(
      issue(
        'unknown-reference',
        'error',
        `${path}.triggeredBy.entryId`,
        `entry ${triggeredById} is not in the snapshot`,
      ),
    );
  }
  if (!characterIds.has(entry.ownerId)) {
    issues.push(
      issue('unknown-reference', 'error', `${path}.ownerId`, `character ${entry.ownerId} is not in the snapshot`),
    );
  }
  if (!turnIds.has(entry.turnId)) {
    issues.push(issue('unknown-reference', 'error', `${path}.turnId`, `turn ${entry.turnId} is not declared`));
  }
  if (entry.enemyId !== undefined && !enemyIds.has(entry.enemyId)) {
    issues.push(
      issue('unknown-reference', 'error', `${path}.enemyId`, `enemy ${entry.enemyId} is not in the snapshot`),
    );
  }
  if (!Number.isInteger(entry.element) || entry.element < (formula === 'tune' ? 0 : 1) || entry.element > 6) {
    issues.push(
      issue(
        'unknown-element',
        'error',
        `${path}.element`,
        `element ${entry.element} is not a damage element (0 is a non-damage row)`,
      ),
    );
  }
  if (!Number.isInteger(entry.damageType) || entry.damageType < 0) {
    issues.push(
      issue('unknown-damage-type', 'error', `${path}.damageType`, `damage type ${entry.damageType} is invalid`),
    );
  }
  if (!Number.isInteger(entry.hits) || entry.hits < 1) {
    issues.push(issue('invalid-value', 'error', `${path}.hits`, `hit count ${entry.hits} is not a positive integer`));
  }
  if (entry.baseStat !== 'atk' && entry.baseStat !== 'hp' && entry.baseStat !== 'def') {
    issues.push(
      issue('invalid-value', 'error', `${path}.baseStat`, `base stat ${String(entry.baseStat)} is not atk/hp/def`),
    );
  }
  const multiplier = entry.multiplier;
  if (multiplier.kind === 'rate_lv') {
    const values = Array.isArray(multiplier.values) ? multiplier.values : [];
    if (values.length === 0) {
      issues.push(issue('invalid-multiplier', 'error', `${path}.multiplier.values`, 'rate_lv array is empty'));
    } else {
      for (const [index, value] of values.entries()) {
        if (!Number.isFinite(value) || value < 0) {
          issues.push(
            issue(
              'invalid-multiplier',
              'error',
              `${path}.multiplier.values[${index}]`,
              `rate_lv value ${String(value)} is invalid`,
            ),
          );
        }
      }
    }
    if (!Number.isInteger(multiplier.index) || multiplier.index < 0 || multiplier.index >= values.length) {
      issues.push(
        issue(
          'invalid-multiplier',
          'error',
          `${path}.multiplier.index`,
          `skill level index ${multiplier.index} is outside 0..${values.length - 1}`,
        ),
      );
    }
  } else if (multiplier.kind === 'manual') {
    if (!Number.isFinite(multiplier.percent) || multiplier.percent < 0) {
      issues.push(
        issue(
          'invalid-multiplier',
          'error',
          `${path}.multiplier.percent`,
          `manual multiplier ${multiplier.percent} is invalid`,
        ),
      );
    }
  } else {
    issues.push(
      issue(
        'invalid-multiplier',
        'error',
        `${path}.multiplier.kind`,
        `unknown multiplier kind "${String(multiplier.kind)}"`,
      ),
    );
  }
}

/** Semantic validation. Errors here do not reject the snapshot; they make the report partial. */
export function validateSnapshot(snapshot: CombatSnapshot): CombatIssue[] {
  const issues: CombatIssue[] = [];
  const characters = Array.isArray(snapshot.characters) ? snapshot.characters : [];
  const turns = Array.isArray(snapshot.turns) ? snapshot.turns : [];
  const enemies = Array.isArray(snapshot.enemies) ? snapshot.enemies : [];
  const entries = Array.isArray(snapshot.entries) ? snapshot.entries : [];
  const effects = Array.isArray(snapshot.effects) ? snapshot.effects : [];

  const characterIds = new Set<number>();
  for (const [index, character] of characters.entries()) {
    const path = `characters[${index}]`;
    if (!isRecord(character)) {
      issues.push(issue('schema', 'error', path, 'character must be an object'));
      continue;
    }
    if (characterIds.has(character.id)) {
      issues.push(issue('duplicate-id', 'error', `${path}.id`, `duplicate character id ${character.id}`));
    }
    characterIds.add(character.id);
    validateCharacter(character, path, issues);
  }
  const turnIds = new Set<string>();
  for (const [index, turn] of turns.entries()) {
    if (!isRecord(turn)) {
      issues.push(issue('schema', 'error', `turns[${index}]`, 'turn must be an object'));
      continue;
    }
    if (turnIds.has(turn.id)) {
      issues.push(issue('duplicate-id', 'error', `turns[${index}].id`, `duplicate turn ${turn.id}`));
    }
    turnIds.add(turn.id);
  }
  const enemyIds = new Set<string>();
  for (const [index, enemy] of enemies.entries()) {
    if (!isRecord(enemy)) {
      issues.push(issue('schema', 'error', `enemies[${index}]`, 'enemy must be an object'));
      continue;
    }
    if (enemyIds.has(enemy.id)) {
      issues.push(issue('duplicate-id', 'error', `enemies[${index}].id`, `duplicate enemy ${enemy.id}`));
    }
    enemyIds.add(enemy.id);
    if (!Number.isFinite(enemy.level) || enemy.level < 1) {
      issues.push(issue('invalid-value', 'error', `enemies[${index}].level`, `enemy level ${enemy.level} is invalid`));
    }
    for (const key of ['tuneCoefficient', 'dmgReduction'] as const) {
      const amount = enemy[key];
      if (amount !== undefined && (!Number.isFinite(amount) || amount < 0))
        issues.push(issue('invalid-value', 'error', `enemies[${index}].${key}`, 'expected a non-negative number'));
    }
    const resistance = isRecord(enemy.resistance) ? enemy.resistance : {};
    for (const [element, value] of Object.entries(resistance)) {
      if (!Number.isFinite(value as number)) {
        issues.push(
          issue('invalid-value', 'error', `enemies[${index}].resistance.${element}`, 'resistance is not finite'),
        );
      }
    }
  }
  const entryIds = new Set<string>();
  for (const [index, entry] of entries.entries()) {
    if (!isRecord(entry)) {
      issues.push(issue('schema', 'error', `entries[${index}]`, 'entry must be an object'));
      continue;
    }
    if (entryIds.has(entry.id)) {
      issues.push(issue('duplicate-id', 'error', `entries[${index}].id`, `duplicate entry id ${entry.id}`));
    }
    entryIds.add(entry.id);
  }
  for (const [index, entry] of entries.entries()) {
    validateEntry(entry as DamageEntry, `entries[${index}]`, characterIds, turnIds, enemyIds, entryIds, issues);
  }
  const effectIds = new Set<string>();
  for (const [index, effect] of effects.entries()) {
    if (!isRecord(effect)) {
      issues.push(issue('schema', 'error', `effects[${index}]`, 'effect must be an object'));
      continue;
    }
    if (effectIds.has(effect.id)) {
      issues.push(issue('duplicate-id', 'error', `effects[${index}].id`, `duplicate effect id ${effect.id}`));
    }
    effectIds.add(effect.id);
    validateEffect(effect as CombatEffect, `effects[${index}]`, characterIds, entryIds, issues);
  }
  if (snapshot.mechanisms !== undefined) {
    issues.push(
      ...validateMechanismPlan(snapshot.mechanisms, { characterIds, entryIds, conditions: snapshot.conditions ?? [] }),
    );
  }
  return issues;
}

function assemble(draft: SnapshotDraft): CombatSnapshot {
  const gameData = { ...draft.provenance.gameData };
  const personal = draft.provenance.personal ? { ...draft.provenance.personal } : null;
  const schemaVersion = draft.plan
    ? Math.max(draft.schemaVersion ?? 3, 3)
    : (draft.schemaVersion ?? COMBAT_SCHEMA_VERSION);
  const mechanisms = draft.mechanisms ?? (schemaVersion >= 2 ? emptyMechanismPlan() : undefined);
  const snapshot: CombatSnapshot = {
    schema: COMBAT_SCHEMA,
    schemaVersion,
    kernel: draft.kernel ?? { id: COMBAT_KERNEL_ID, version: COMBAT_KERNEL_VERSION },
    ruleset: draft.ruleset ?? { id: COMBAT_RULESET_ID, version: COMBAT_RULESET_VERSION },
    provenance: {
      gameData,
      personal,
      generatedAt: draft.provenance.generatedAt ?? new Date().toISOString(),
    },
    characters: draft.characters,
    enemies: draft.enemies,
    effects: draft.effects ?? [],
    entries: draft.entries ?? [],
    turns: draft.turns,
    conditions: draft.conditions ?? [],
  };
  if (mechanisms !== undefined) snapshot.mechanisms = mechanisms;
  if (draft.plan) snapshot.plan = draft.plan;
  return snapshot;
}

function applyPlan(snapshot: CombatSnapshot): CombatIssue[] {
  if (!snapshot.plan) return [];
  const expansion = expandCombatPlan(snapshot.plan, {
    characters: snapshot.characters,
    gameData: snapshot.provenance.gameData,
    characterIds: new Set(snapshot.characters.map(character => character.id)),
    enemyIds: new Set(snapshot.enemies.map(enemy => enemy.id)),
  });
  const declared = snapshot.effects.filter(effect => effect.origin !== 'plan');
  const stageIds = new Set(snapshot.plan.stageConditions.map(condition => condition.id));
  snapshot.entries = expansion.entries;
  snapshot.effects = [...declared, ...expansion.effects];
  snapshot.turns = expansion.turns;
  snapshot.conditions = [
    ...new Set([...snapshot.conditions.filter(condition => !stageIds.has(condition)), ...expansion.conditions]),
  ];
  return expansion.issues;
}

/**
 * Create a snapshot from declared inputs. Version-incompatible or structurally unreadable input is
 * rejected with paths; a present but unsupported value stays in the snapshot and is rejected per
 * entry during settlement, so valid siblings still settle.
 */
export function createSnapshot(draft: SnapshotDraft): SnapshotResult {
  const snapshot = assemble(structuredClone(draft));
  const planIssues = snapshot.plan && inspectCombatPlan(snapshot.plan).length === 0 ? applyPlan(snapshot) : [];
  const structural = inspectSnapshotStructure(snapshot);
  if (structural.length > 0) return { ok: false, issues: structural };
  const compatibility = checkCompatibility(snapshot);
  if (compatibility.some(item => item.severity === 'error')) return { ok: false, issues: compatibility };
  return { ok: true, snapshot, issues: [...compatibility, ...validateSnapshot(snapshot), ...planIssues] };
}

export function serializeSnapshot(snapshot: CombatSnapshot): string {
  return JSON.stringify(snapshot);
}

export function deserializeSnapshot(text: string): SnapshotResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return {
      ok: false,
      issues: [
        issue(
          'schema',
          'error',
          'text',
          `snapshot is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
        ),
      ],
    };
  }
  const structural = inspectSnapshotStructure(parsed);
  if (structural.length > 0) return { ok: false, issues: structural };
  const snapshot = parsed as CombatSnapshot;
  const compatibility = checkCompatibility(snapshot);
  if (compatibility.some(item => item.severity === 'error')) return { ok: false, issues: compatibility };
  return { ok: true, snapshot, issues: [...compatibility, ...validateSnapshot(snapshot)] };
}

function reject(message: string, path: string): SnapshotResult {
  return { ok: false, issues: [issue('missing-field', 'error', path, message)] };
}

/** Copy-on-write character stat override; the input snapshot is untouched. */
export function patchCharacterStats(
  snapshot: CombatSnapshot,
  characterId: number,
  stats: Record<string, number>,
): SnapshotResult {
  const next = structuredClone(snapshot);
  const character = next.characters.find(item => item.id === characterId);
  if (!character) return reject(`character ${characterId} is not in the snapshot`, 'characters');
  for (const [key, value] of Object.entries(stats)) {
    if (!Number.isFinite(value))
      return reject(`stat ${key} is not finite`, `characters.${characterId}.build.stats.${key}`);
    character.build.stats[key] = value;
    character.build.contributions.push({
      stat: key as CombatCharacter['build']['contributions'][number]['stat'],
      amount: value,
      unit: key === 'hp' || key === 'atk' || key === 'def' || key === 'breakBonus' ? 'points' : 'percent',
      origin: 'temporary',
      confidence: 'stated',
    });
  }
  return { ok: true, snapshot: next, issues: validateSnapshot(next) };
}

/** Copy-on-write equipment swap. Requires the character to carry a replayable rebuild input. */
export function replaceLoadout(
  snapshot: CombatSnapshot,
  characterId: number,
  equipment: {
    weapon?: WeaponBuildInput | null;
    echoes?: RebuildInput['echoes'];
    sonataTiers?: RebuildInput['sonataTiers'];
  },
): SnapshotResult {
  const next = structuredClone(snapshot);
  const character = next.characters.find(item => item.id === characterId);
  if (!character) return reject(`character ${characterId} is not in the snapshot`, 'characters');
  if (!character.rebuild) {
    return reject(
      `character ${characterId} has no equipment rebuild input; only panel/manual builds cannot be re-equipped`,
      `characters.${characterId}.rebuild`,
    );
  }
  const rebuildSwap = rebuildWithEquipment(
    character.rebuild,
    structuredClone(equipment),
    `characters.${characterId}.rebuild`,
  );
  if (!rebuildSwap.rebuild) return { ok: false, issues: rebuildSwap.issues };
  character.rebuild = rebuildSwap.rebuild;
  character.build = buildFromRebuild(rebuildSwap.rebuild);
  return { ok: true, snapshot: next, issues: [...rebuildSwap.issues, ...validateSnapshot(next)] };
}

/** Copy-on-write addition of one declared effect. */
export function addEffect(snapshot: CombatSnapshot, effect: CombatEffect): SnapshotResult {
  const next = structuredClone(snapshot);
  if (next.effects.some(item => item.id === effect.id)) {
    return reject(`effect id ${effect.id} already exists`, `effects.${effect.id}`);
  }
  next.effects.push(structuredClone(effect));
  return { ok: true, snapshot: next, issues: validateSnapshot(next) };
}

/** Copy-on-write removal of one declared effect. */
export function removeEffect(snapshot: CombatSnapshot, effectId: string): SnapshotResult {
  const next = structuredClone(snapshot);
  const index = next.effects.findIndex(item => item.id === effectId);
  if (index < 0) return reject(`effect ${effectId} is not in the snapshot`, `effects.${effectId}`);
  next.effects.splice(index, 1);
  return { ok: true, snapshot: next, issues: validateSnapshot(next) };
}

export function setConditions(snapshot: CombatSnapshot, conditions: string[]): SnapshotResult {
  const next = structuredClone(snapshot);
  next.conditions = [...new Set(conditions)];
  return { ok: true, snapshot: next, issues: validateSnapshot(next) };
}
