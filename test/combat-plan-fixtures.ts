import assert from 'node:assert/strict';
import type { CombatPlan, CombatSnapshot, PlanHit, PlanStep } from '../src/shared/combat/contracts.ts';
import { createSnapshot } from '../src/host/combat/snapshot.ts';
import { settle } from '../src/host/combat/index.ts';
import { draft, exampleCharacter } from './combat-fixtures.ts';

export function hit(id: string, partial: Partial<PlanHit> = {}): PlanHit {
  return {
    id,
    ownerId: 1001,
    skill: { type: '共鸣技能', name: 'synthetic skill' },
    formula: 'direct',
    element: 1,
    damageType: 4,
    baseStat: 'atk',
    multiplier: { kind: 'manual', percent: 181 },
    hits: 1,
    canCrit: true,
    source: { kind: 'manual', note: 'plan test' },
    ...partial,
  };
}

export function step(id: string, hits: PlanHit[], partial: Partial<PlanStep> = {}): PlanStep {
  return { id, kind: 'combo', hits, ...partial };
}

export function planSnapshot(plan: CombatPlan, characters = [exampleCharacter(), exampleCharacter(1002)]) {
  const created = createSnapshot({ ...draft({ characters }), plan });
  assert.equal(created.ok, true, created.ok ? '' : created.issues.map(item => item.detail).join('; '));
  if (!created.ok || !created.snapshot.plan) throw new Error('plan snapshot was not created');
  return created.snapshot;
}

export function expectedOf(snapshot: CombatSnapshot, entryId: string): number {
  const result = settle(snapshot).entries.find(item => item.entryId === entryId);
  assert.equal(result?.status, 'computed', result?.issues.map(item => item.detail).join('; '));
  return result?.total?.expected ?? Number.NaN;
}
