import assert from 'node:assert/strict';
import type { CombatSnapshot, RebuildInput } from '../src/shared/combat/contracts.ts';
import type { Element } from '../src/shared/combat/units.ts';
import { buildFromRebuild, characterFromBuild } from '../src/host/combat/build.ts';
import { createSnapshot } from '../src/host/combat/snapshot.ts';
import { draft, sanhuaCharacter } from './combat-fixtures.ts';

export function withSnapshot(options: Parameters<typeof draft>[0] = {}): CombatSnapshot {
  const created = createSnapshot(draft(options));
  assert.equal(created.ok, true, created.ok ? '' : created.issues.map(issue => issue.detail).join('; '));
  if (!created.ok) throw new Error('unreachable');
  return created.snapshot;
}

export function qingxiaoCharacter() {
  const character = sanhuaCharacter();
  character.id = 1413;
  character.name = '清宵';
  character.element = '气动';
  return character;
}

export function equipmentCharacter(
  id: number,
  name: string,
  element: Element,
  weaponId: number,
  sonata?: { id: number; pieces: number },
) {
  const rebuild: RebuildInput = {
    base: { hp: 10000, atk: 1000, def: 1000 },
    element,
    nodes: [],
    nodeState: 'complete',
    weapon: {
      id: weaponId,
      resonanceLevel: 1,
      attack: 500,
      secondary: [],
      passive: { status: 'applied', contributions: [], affectedStats: [] },
    },
    echoes: [],
    sonataTiers: sonata
      ? [{ setId: sonata.id, pieces: sonata.pieces, decision: 'conditional', contributions: [] }]
      : [],
  };
  return characterFromBuild({ id, name, level: 90, element }, buildFromRebuild(rebuild), rebuild);
}
