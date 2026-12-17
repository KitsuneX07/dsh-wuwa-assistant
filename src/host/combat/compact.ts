// Compact move/action input helpers shared by plan assembly and ordered-event derivation.
// They validate the small action vocabulary and never infer a trigger from damage ownership.

import type { CombatCharacter, CombatIssue } from '../../shared/combat/contracts.ts';
import type { CompactHit } from '../../shared/combat/service.ts';

export type CompactActionKind = 'skill' | 'outro' | 'intro' | 'switch' | 'apply' | 'mode';

const COMPACT_ACTIONS = new Set<CompactActionKind>(['outro', 'intro', 'switch', 'apply', 'mode']);
const KNOWN_EFFECTS = [
  '集谐·偏移',
  '聚爆效应',
  '震谐·偏移',
  '光噪效应',
  '风蚀效应',
  '霜渐效应',
  '电磁效应',
  '虚湮效应',
];

function issue(code: CombatIssue['code'], path: string, detail: string): CombatIssue {
  return { code, severity: 'error', path, detail };
}

function effectKey(value: string): string {
  return value.replace(/[\s·・.]/g, '');
}

/** Canonicalize a player-declared effect name against the known game effect vocabulary. */
export function normalizeCompactEffect(value: string): string {
  const trimmed = value.trim();
  const key = effectKey(trimmed);
  return KNOWN_EFFECTS.find(effect => effectKey(effect) === key) ?? trimmed;
}

export function hasCompactDamage(input: CompactHit): boolean {
  return (
    input.move !== undefined ||
    input.damageId !== undefined ||
    input.status !== undefined ||
    input.multiplierPercent !== undefined ||
    input.formula !== undefined
  );
}

export function inferredCompactAction(input: CompactHit): CompactActionKind | undefined {
  if (input.action !== undefined) return input.action;
  if (input.cast !== undefined) return 'skill';
  if (input.effect !== undefined) return 'apply';
  if (!hasCompactDamage(input) && input.mode !== undefined) return 'mode';
  return undefined;
}

export function isCompactActionOnly(input: CompactHit): boolean {
  return (
    !hasCompactDamage(input) &&
    (input.cast !== undefined ||
      input.action !== undefined ||
      input.mode !== undefined ||
      input.effect !== undefined ||
      input.basis !== undefined)
  );
}

export function hasCompactActionFields(input: CompactHit): boolean {
  return (
    input.move !== undefined ||
    input.action !== undefined ||
    input.cast !== undefined ||
    input.mode !== undefined ||
    input.effect !== undefined ||
    input.basis !== undefined
  );
}

/** Validate the readable compact action fields before a plan is frozen. Paths are relative to a part. */
export function inspectCompactEntries(
  raw: readonly CompactHit[],
  characters: readonly CombatCharacter[],
): CombatIssue[] {
  const issues: CombatIssue[] = [];
  const teamIds = new Set(characters.map(character => character.id));
  const seenIds = new Map<string, number>();
  for (const [index, input] of raw.entries()) {
    if (!input || typeof input !== 'object') continue;
    const entryId = typeof input.id === 'string' && input.id.trim() !== '' ? input.id : undefined;
    if (entryId !== undefined) {
      if (seenIds.has(entryId)) {
        issues.push(
          issue(
            'duplicate-id',
            `hits.${entryId}.id`,
            `entry id "${entryId}" is duplicated within this part; damage and action entries share one id space`,
          ),
        );
      } else {
        seenIds.set(entryId, index);
      }
    }
    if (!hasCompactActionFields(input)) continue;
    const id = typeof input.id === 'string' && input.id.trim() !== '' ? input.id : `#${index + 1}`;
    const at = `hits.${id}`;
    const actionOnly = isCompactActionOnly(input);
    if (autoString(input.id, `${at}.id`, issues) === undefined) continue;

    if (input.action !== undefined && !COMPACT_ACTIONS.has(input.action)) {
      issues.push(
        issue(
          'invalid-value',
          `${at}.action`,
          `unknown compact action "${String(input.action)}"; use outro, intro, switch, apply or mode`,
        ),
      );
    }
    if (input.mode !== undefined) {
      if (typeof input.mode !== 'string' || input.mode.trim() === '') {
        issues.push(issue('invalid-value', `${at}.mode`, 'mode must be a non-empty string'));
      }
    }
    if (input.basis !== undefined) {
      if (typeof input.basis !== 'string' || input.basis.trim() === '') {
        issues.push(issue('invalid-value', `${at}.basis`, 'basis must be a non-empty statement'));
      }
    }
    if (input.effect !== undefined) {
      if (typeof input.effect !== 'string' || input.effect.trim() === '') {
        issues.push(issue('invalid-value', `${at}.effect`, 'effect must be a non-empty name'));
      }
    }
    const action = inferredCompactAction(input);
    if (input.effect !== undefined && action !== 'apply') {
      issues.push(issue('invalid-value', `${at}.effect`, 'effect is only valid with action "apply"'));
    }
    if (action === 'apply') {
      if (typeof input.effect !== 'string' || input.effect.trim() === '') {
        issues.push(issue('missing-input', `${at}.effect`, 'apply action needs the applied effect name'));
      }
      if (typeof input.basis !== 'string' || input.basis.trim() === '') {
        issues.push(
          issue('missing-input', `${at}.basis`, 'apply action needs an explicit basis so the source is not guessed'),
        );
      }
    }
    if (action === 'mode' && (typeof input.mode !== 'string' || input.mode.trim() === '')) {
      issues.push(issue('missing-input', `${at}.mode`, 'mode action needs a declared mode name'));
    }
    if (actionOnly) {
      if (input.step !== undefined && (typeof input.step !== 'string' || input.step.trim() === '')) {
        issues.push(issue('invalid-value', `${at}.step`, 'expected a non-empty step label'));
      }
      if (typeof input.ownerId !== 'number' || !Number.isInteger(input.ownerId)) {
        issues.push(issue('missing-input', `${at}.ownerId`, 'an action-only entry needs the numeric ownerId'));
      } else if (!teamIds.has(input.ownerId)) {
        issues.push(issue('unknown-reference', `${at}.ownerId`, 'action owner is not on the team'));
      }
      if (action === undefined) {
        issues.push(
          issue('missing-input', at, 'supply damage fields or a compact action: outro, intro, switch, apply or mode'),
        );
      }
    } else if (input.ownerId !== undefined && !teamIds.has(input.ownerId)) {
      issues.push(issue('unknown-reference', `${at}.ownerId`, 'hit owner is not on the team'));
    }
  }
  return issues;
}

function autoString(value: unknown, path: string, issues: CombatIssue[]): string | undefined {
  if (typeof value !== 'string' || value.trim() === '') {
    issues.push(issue('missing-field', path, 'expected a non-empty string id'));
    return undefined;
  }
  return value;
}
