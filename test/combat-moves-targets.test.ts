import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { CompactHit } from '../src/shared/combat/service.ts';
import { createCombatService } from '../src/host/combat/service.ts';
import { deserializeSnapshot, serializeSnapshot } from '../src/host/combat/snapshot.ts';
import { settle } from '../src/host/combat/index.ts';
import { readRecord } from '../src/host/combat/record-store.ts';
import { combatDirectory } from '../src/host/combat/record-store.ts';
import { combatTool } from '../src/host/tools/combat.ts';
import { text, realNanoka, role } from './combat-moves-fixtures.ts';

const arena = ['A', 'B', 'C', 'D'].map(id => ({ id, level: 100, resistance: { 气动: 20, 热熔: 20 } }));

test('15.3 wind stacks belong to the enemy, are read before damage and clear after one cast', () => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-wind-'));
  try {
    const service = createCombatService({ home, nanoka: realNanoka() });
    const hit = (id: string, ownerId: number, move: string, enemyId = 'A') => ({
      id,
      ownerId,
      move,
      enemyId,
      step: 'combo',
      displayHits: true,
    });
    const hits = [
      hit('chord', 1407, 'move:1407:7:1'),
      hit('other', 1407, 'move:1407:6:1', 'B'),
      hit('future', 1409, 'move:1409:6:22'),
      hit('past', 1409, 'move:1409:6:9'),
      hit('blade', 1409, 'move:1409:3:31'),
      hit('again', 1407, 'move:1407:6:1'),
    ];
    const input = (resolve = 120, aero = 0) => ({
      characters: [1407, 1409, 1209],
      enemies: arena.slice(0, 2),
      rotation: { cycle: { hits, repeat: 1, durationSeconds: 30 } },
      edits: [
        {
          op: 'set-state-model',
          state: {
            actionResources: 'v2',
            initialTargets: [
              { enemyId: 'A', aero, aeroMax: 8 },
              { enemyId: 'B', aero: 0, aeroMax: 3 },
            ],
            initialResources: [{ characterId: 1409, resources: { 决意: resolve } }],
          },
        },
      ],
    });
    const made = service.create(role, { ...input(), id: 'wind' });
    assert.ok(made.ok, JSON.stringify(made));
    const state = service.state(role, 'wind');
    assert.ok(state.ok);
    assert.deepEqual(
      state.value.report.targetActions?.map(a => [a.enemyId, a.before.aero, a.after.aero]),
      [
        ['A', 0, 1],
        ['B', 0, 1],
        ['A', 1, 1],
        ['A', 1, 3],
        ['A', 3, 0],
        ['A', 0, 1],
      ],
    );
    assert.equal(
      state.value.report.characters.find(c => c.characterId === 1409)?.resources.find(r => r.resource === '决意')
        ?.value,
      0,
    );
    const record = readRecord(combatDirectory(home), role.roleKey, 'wind');
    assert.ok(record);
    const saved = deserializeSnapshot(serializeSnapshot(record.baseline));
    assert.ok(saved.ok);
    const report = settle(saved.snapshot);
    const blade = report.entries.find(item => item.entryId.endsWith('blade'));
    assert.ok(blade);
    assert.equal(blade.hits, 7);
    assert.deepEqual(
      report.entries.flatMap(item =>
        item.effects
          .filter(e => e.applied && e.rule?.definitionId === 'cartethyia.blade.erosion')
          .map(e => [item.entryId, e.value]),
      ),
      [[blade.entryId, 60]],
    );
    const detail = service.detail(role, 'wind', blade.entryId);
    assert.ok(detail.ok);
    assert.deepEqual(detail.value.target, { enemyId: 'A', aero: 3, aeroMax: 8 });
    const trial = service.trial(role, 'wind', { character: 1409, chains: 6 });
    assert.ok(trial.ok, JSON.stringify(trial));
    assert.ok(
      trial.value.comparison.checks.states.changes.some(line => line.includes('again') && line.includes('aero=8/8')),
    );
    const plan = structuredClone(saved.snapshot.plan);
    assert.ok(plan?.state?.initialTargets);
    plan.state.bladeFill = 'after';
    const late = service.trial(role, 'wind', { character: 1409, chains: 6, plan });
    assert.ok(late.ok);
    assert.ok(
      late.value.comparison.checks.states.changes.some(line => line.includes('again') && line.includes('aero=8/8')),
    );
    assert.ok(!late.value.comparison.checks.states.changes.some(line => line.includes('blade')));
    plan.state.initialTargets[0].aero = 5;
    const full = structuredClone(saved.snapshot);
    full.plan = plan;
    assert.equal(
      settle(full)
        .entries.find(item => item.entryId === blade.entryId)
        ?.effects.find(e => e.applied && e.rule?.definitionId === 'cartethyia.blade.erosion')?.value,
      100,
    );
    const changed = service.trial(role, 'wind', { plan });
    assert.ok(changed.ok);
    assert.ok(
      changed.value.comparison.checks.states.changes.some(line => line.includes('blade') && line.includes('aero=8/8')),
    );
    const baseline = service.calculate(role, 'wind');
    assert.ok(baseline.ok);
    assert.equal(baseline.value.expected, report.totals.expected);
    assert.equal(service.validate(role, input(119)).ok, false);
    assert.equal(service.validate(role, input(120, 9)).ok, false);
    for (const enemyId of ['', 'X']) {
      const bad = structuredClone(input());
      bad.rotation.cycle.hits[0].enemyId = enemyId;
      assert.equal(service.validate(role, bad).ok, false);
    }
    const bad = structuredClone(input());
    bad.edits[0].state.initialTargets[1].enemyId = 'A';
    assert.equal(service.validate(role, bad).ok, false);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('15.3 combat tool keeps enemy IDs and filters target history across repeated rounds', async () => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-target-tool-'));
  try {
    const tool = combatTool(
      {
        async readRecord() {
          return undefined;
        },
        async modifyRecord() {
          throw new Error('unexpected write');
        },
        async deleteRecord() {
          throw new Error('unexpected delete');
        },
      },
      text,
      { home, nanoka: realNanoka() },
    );
    const exec = { signal: new AbortController().signal };
    const enemies = arena.slice(0, 2);
    const args = {
      planId: 'target-tool',
      characters: [1407, 1409, 1209],
      enemies,
      rotation: {
        cycle: {
          durationSeconds: 15,
          repeat: 2,
          hits: enemies.map(({ id }) => ({ id, enemyId: id, ownerId: 1407, move: 'move:1407:6:1' })),
        },
      },
      edits: [
        {
          op: 'set-state-model',
          state: {
            actionResources: 'v2',
            initialTargets: enemies.map(({ id }) => ({ enemyId: id, aero: 0, aeroMax: 3 })),
          },
        },
      ],
    };
    const created = await tool.execute({ ...args, action: 'create' }, exec);
    assert.ok(created.ok, JSON.stringify(created));
    const read = await tool.execute({ action: 'read', planId: args.planId, query: { roundId: 'round-2' } }, exec);
    assert.ok(read.ok);
    assert.match(JSON.stringify(read.plan), /"enemyId":"B"/);
    const state = await tool.execute(
      { action: 'state', planId: args.planId, query: { enemyId: 'B', roundId: 'round-2' } },
      exec,
    );
    assert.ok(state.ok);
    assert.deepEqual(state, JSON.parse(JSON.stringify(state)));
    const ownerState = await tool.execute({ action: 'state', planId: args.planId, query: { characterId: 1407 } }, exec);
    assert.ok(ownerState.ok);
    assert.deepEqual(ownerState, JSON.parse(JSON.stringify(ownerState)));
    const detail = state.detail as {
      report: { targetActions: { enemyId: string; before: { aero: number }; after: { aero: number } }[] };
    };
    assert.deepEqual(
      detail.report.targetActions.map(a => [a.enemyId, a.before.aero, a.after.aero]),
      [['B', 1, 2]],
    );
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('15.3 direct defeat carries the highest lock and focus transfers only once per enemy after damage', () => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-targets-'));
  try {
    const service = createCombatService({ home, nanoka: realNanoka() });
    const hit = (id: string, enemyId: string, defeat = false) => ({
      id,
      enemyId,
      defeat,
      ownerId: 1211,
      element: 2,
      damageType: 0,
      multiplierPercent: 100,
      step: 'combo',
    });
    const hits: CompactHit[] = [
      hit('kill', 'A', true),
      hit('transfer', 'B'),
      hit('repeat', 'B'),
      { id: 'illusion', enemyId: 'B', ownerId: 1413, move: 'move:1413:7:24', step: 'combo' },
      hit('low', 'C', true),
      hit('high', 'D', true),
    ];
    const input = {
      characters: [1413, 1211, 1209],
      enemies: arena,
      rotation: { cycle: { repeat: 1, durationSeconds: 30, hits } },
      edits: [
        {
          op: 'set-state-model',
          state: {
            actionResources: 'v2',
            initialTargets: arena.map(({ id }, i) => ({ enemyId: id, heartLock: [8, 0, 3, 12][i] })),
            initialResources: [{ characterId: 1413, resources: { 凝识: 0 } }],
          },
        },
      ],
    };
    const made = service.create(role, { ...input, id: 'focus' });
    assert.ok(made.ok, JSON.stringify(made));
    const state = service.state(role, 'focus');
    assert.ok(state.ok);
    assert.deepEqual(
      state.value.report.targetActions?.map(a => [a.before.heartLock, a.after.heartLock, a.focusAfter]),
      [
        [8, 8, 8],
        [0, 8, 8],
        [8, 8, 8],
        [8, 8, 8],
        [3, 11, 8],
        [12, 15, 12],
      ],
    );
    const record = readRecord(combatDirectory(home), role.roleKey, 'focus');
    assert.ok(record);
    const restored = deserializeSnapshot(serializeSnapshot(record.baseline));
    assert.ok(restored.ok);
    const values = () =>
      settle(restored.snapshot)
        .entries.filter(entry => entry.entryId.includes('illusion'))
        .map(entry =>
          entry.effects
            .filter(e => e.applied && e.rule?.definitionId === 'qingxiao.heart-lock.deepen')
            .reduce((sum, e) => sum + e.value, 0),
        );
    assert.deepEqual(values(), [51, 51]);
    const initial = restored.snapshot.plan?.state?.initialResources?.[0];
    assert.ok(initial);
    initial.resources.凝识 = 1;
    const steps = restored.snapshot.plan?.templates[0].steps;
    assert.ok(steps);
    steps[0].hits[0].formula = 'triggered';
    assert.deepEqual(values(), [7, 7]);
    const dead = structuredClone(input);
    dead.rotation.cycle.hits.push(hit('dead', 'A'));
    assert.equal(service.validate(role, dead).ok, false);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
