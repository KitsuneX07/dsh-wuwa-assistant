import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCombatService, roleKeyFor } from '../src/host/combat/service.ts';
import type { CombatRole } from '../src/host/combat/service.ts';
import type { NanokaLookup } from '../src/host/combat/nanoka-read.ts';

export const emptyNanoka: NanokaLookup = {
  character: () => undefined,
  weapon: () => undefined,
  sonata: () => undefined,
};

export const team = [1413, 1211, 1209];

export const HEART_LOCK_SCOPE = [
  '1413080010',
  '1413080020',
  '1413081010',
  '1413081020',
  '1413082010',
  '1413083010',
  '1413083030',
];

export function rotation(hits: string[]) {
  const part = (durationSeconds: number) => ({
    durationSeconds,
    hits: hits.map((damageId, i) => ({ id: `h${i}`, step: '普攻', ownerId: 1413, damageId, hits: 1 })),
  });
  return { opener: part(30), cycle: { ...part(25), repeat: 3 } };
}

export function twoRoundRotation(hits: string[]) {
  return {
    cycle: {
      durationSeconds: 25,
      repeat: 2,
      hits: hits.map((damageId, i) => ({ id: `h${i}`, step: '普攻', ownerId: 1413, damageId, hits: 1 })),
    },
  };
}

export function harness() {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-confirmation-'));
  const role: CombatRole = {
    roleKey: roleKeyFor(['tests', 'confirmation', '1']),
    roleName: '玩家',
    rows: [],
    rosterAt: new Date(1_000).toISOString(),
  };
  const service = createCombatService({ home, nanoka: emptyNanoka, now: () => new Date('2026-12-15T00:00:00.000Z') });
  return { home, role, service };
}

export function assertOk<T>(
  result: { ok: true; value: T } | { ok: false; issues: { path: string; detail: string }[] },
) {
  assert.equal(result.ok, true, result.ok ? '' : result.issues.map(item => `${item.path}: ${item.detail}`).join('; '));
  if (!result.ok) throw new Error('unreachable');
  return result.value;
}
