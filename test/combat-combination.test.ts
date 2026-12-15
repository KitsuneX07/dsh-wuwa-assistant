// Stage 8.3: combined assumptions on one shared baseline, marginal contributions, conflicts,
// shared-stack synchronization and atomic batch confirmation through the draft save path.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { deserializeSnapshot, serializeSnapshot } from '../src/host/combat/snapshot.ts';
import { settle } from '../src/host/combat/index.ts';
import { combatDirectory, readRecord } from '../src/host/combat/record-store.ts';
import { createCombatService, roleKeyFor } from '../src/host/combat/service.ts';
import type { CombatRole } from '../src/host/combat/service.ts';
import type { NanokaLookup } from '../src/host/combat/nanoka-read.ts';
import type { CombatDraft, EditorState } from '../src/shared/combat/editor.ts';
import type { CandidateInput } from '../src/host/combat/mechanisms.ts';

const emptyNanoka: NanokaLookup = {
  character: () => undefined,
  weapon: () => undefined,
  sonata: () => undefined,
};
const team = [1413, 1211, 1209];
const HITS = [
  { id: 'first-a', step: '普攻', ownerId: 1413, damageId: '1413080010', hits: 1 },
  { id: 'first-b', step: '普攻', ownerId: 1413, damageId: '1413080020', hits: 2 },
  { id: 'second', step: '普攻', ownerId: 1413, damageId: '1413081010', hits: 5 },
  { id: 'xingfa-a', step: '行罚', ownerId: 1413, damageId: '1413060010', hits: 2 },
  { id: 'xingfa-b', step: '行罚', ownerId: 1413, damageId: '1413060030', hits: 1 },
];

function harness(label: string) {
  const home = mkdtempSync(join(tmpdir(), `wuwa-combination-${label}-`));
  const role: CombatRole = {
    roleKey: roleKeyFor(['tests', 'combination', label]),
    roleName: '玩家',
    rows: [],
    rosterAt: new Date(1_000).toISOString(),
  };
  const service = createCombatService({ home, nanoka: emptyNanoka, now: () => new Date('2026-12-15T00:00:00.000Z') });
  return { home, role, service };
}

function assertOk<T>(
  result: { ok: true; value: T } | { ok: false; code?: string; issues: { path: string; detail: string }[] },
): T {
  assert.equal(
    result.ok,
    true,
    result.ok ? '' : `${result.code ?? ''} ${result.issues.map(item => `${item.path}: ${item.detail}`).join('; ')}`,
  );
  if (!result.ok) throw new Error('unreachable');
  return result.value;
}

function near(actual: number | null | undefined, expected: number, epsilon = 0.01, label = '') {
  assert.ok(
    typeof actual === 'number' && Math.abs(actual - expected) <= epsilon,
    `${label}${String(actual)} != ${expected}`,
  );
}

function recordBytes(home: string, roleKey: string, planId: string) {
  return readFileSync(join(combatDirectory(home), roleKey, `${planId}.json`), 'utf8');
}

function planFiles(home: string, roleKey: string): string[] {
  const directory = join(combatDirectory(home), roleKey);
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter(name => name.endsWith('.json'))
    .sort();
}

function openDraft(state: EditorState): CombatDraft {
  const plan = state.snapshot.plan;
  if (!plan) throw new Error('expected a planned snapshot');
  return {
    id: state.id,
    revision: state.revision,
    name: state.name,
    team,
    personalIds: [],
    plan: structuredClone(plan),
    edits: [],
    trials: [],
  };
}

function acceptancePlan(service: ReturnType<typeof createCombatService>, role: CombatRole, id: string) {
  assertOk(
    service.create(role, {
      id,
      name: '清宵组合试算',
      characters: team,
      rotation: { cycle: { durationSeconds: 25, repeat: 2, hits: HITS } },
    }),
  );
  assertOk(
    service.batch(role, id, 1, [
      { op: 'add-mechanism', definitionId: 'qingxiao.heart-lock.deepen', characterId: 1413 },
      { op: 'add-mechanism', definitionId: 'qingxiao.illusion-basic.multiplier', characterId: 1413 },
    ]),
  );
}

test('acceptance scenario combines heart-lock 3 layers and first-round basic segments into 35300.55 with marginals', () => {
  const { home, role, service } = harness('accept');
  try {
    acceptancePlan(service, role, 'accept');
    const base = assertOk(service.calculate(role, 'accept'));
    near(base.expected, 27523.66);
    assert.equal(base.windowSeconds, 50);
    const opened = assertOk(service.editor(role, { action: 'open', id: 'accept' }));
    const draft = openDraft(opened);
    const draftBefore = JSON.stringify(draft);
    const bytesBefore = recordBytes(home, role.roleKey, 'accept');
    const revisionBefore = opened.revision;

    const combined = assertOk(
      service.editor(role, {
        action: 'preview',
        draft,
        combination: [
          {
            mechanism: 'qingxiao.heart-lock.deepen:1413',
            character: 1413,
            statement: '组合假设：心识锁定 3 层',
            parameters: { layers: 3 },
          },
          {
            mechanism: 'qingxiao.illusion-basic.multiplier:1413',
            character: 1413,
            statement: '组合假设：仅第一轮昙体普攻第一段全部分段',
            selectedEntryIds: ['round-1::cycle-first-a', 'round-1::cycle-first-b'],
          },
        ],
      }),
    );
    const preview = combined.combinationPreview;
    assert.ok(preview);
    if (!preview) return;
    assert.equal(preview.comparable, true);
    assert.equal(preview.conclusion, 'same-rotation-gain');
    assert.deepEqual(preview.conflicts, []);
    near(preview.baseline.windowExpected, 27523.66);
    near(preview.trial.windowExpected, 35300.55);
    near(preview.delta, 7776.89);
    near(preview.percent, (7776.89 * 100) / 27523.66);
    assert.equal(preview.items.length, 2);

    const heart = preview.items.find(item => item.definitionId === 'qingxiao.heart-lock.deepen');
    const illusion = preview.items.find(item => item.definitionId === 'qingxiao.illusion-basic.multiplier');
    assert.ok(heart);
    assert.ok(illusion);
    if (!heart || !illusion) return;

    // Single-item gains still match the existing 8.2 values and use the same baseline.
    near(heart.solo.baseline.windowExpected, 27523.66);
    near(heart.solo.trial.windowExpected, 30960.95);
    near(heart.solo.delta, 3437.29);
    near(heart.solo.percent, (3437.29 * 100) / 27523.66);
    near(illusion.solo.baseline.windowExpected, 27523.66);
    near(illusion.solo.trial.windowExpected, 31108.045);
    near(illusion.solo.delta, 3584.385);
    near(illusion.solo.percent, (3584.385 * 100) / 27523.66);

    // Marginals are absolute changes against the same baseline with the other assumption active.
    near(heart.marginal.baseline.windowExpected, 31108.045);
    near(heart.marginal.trial.windowExpected, 35300.55);
    near(heart.marginal.delta, 35300.55 - 31108.045);
    near(heart.marginal.percent, ((35300.55 - 31108.045) * 100) / 31108.045);
    assert.notEqual(heart.marginal.delta, heart.solo.percent);
    assert.notEqual(heart.marginal.delta, heart.marginal.percent);
    near(illusion.marginal.baseline.windowExpected, 30960.95);
    near(illusion.marginal.trial.windowExpected, 35300.55);
    near(illusion.marginal.delta, 35300.55 - 30960.95);
    near(illusion.marginal.percent, ((35300.55 - 30960.95) * 100) / 30960.95);

    // 行罚 is untouched; the second round only receives heart-lock, not the first-round boost.
    assert.ok(!preview.affectedEntries.some(entry => entry.entryId.includes('xingfa')));
    const heartSecondRound = heart.solo.affectedEntries.find(entry => entry.entryId === 'round-2::cycle-first-a');
    const combinedSecondRound = preview.affectedEntries.find(entry => entry.entryId === 'round-2::cycle-first-a');
    assert.ok(heartSecondRound);
    assert.ok(combinedSecondRound);
    if (heartSecondRound && combinedSecondRound) near(combinedSecondRound.delta, heartSecondRound.delta, 1e-6);
    assert.ok(heart.marginal.affectedEntries.some(entry => entry.entryId === 'round-1::cycle-first-a'));

    // The combination preview is read-only and keeps the draft, baseline and record unchanged.
    near(combined.report.totals.expected, 27523.66);
    assert.equal(combined.gainPreview, undefined);
    assert.equal(JSON.stringify(draft), draftBefore);
    assert.equal(recordBytes(home, role.roleKey, 'accept'), bytesBefore);
    assert.equal(assertOk(service.calculate(role, 'accept')).revision, revisionBefore);
    assert.deepEqual(planFiles(home, role.roleKey), ['accept.json']);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('duplicate, incomplete range and dependency conflicts are explicit and never silently counted', () => {
  const { home, role, service } = harness('conflicts');
  try {
    acceptancePlan(service, role, 'conflicts');
    const opened = assertOk(service.editor(role, { action: 'open', id: 'conflicts' }));
    const draft = openDraft(opened);
    const bytesBefore = recordBytes(home, role.roleKey, 'conflicts');

    const heartbeat = {
      mechanism: 'qingxiao.heart-lock.deepen:1413',
      character: 1413,
      statement: '心识锁定 3 层',
      parameters: { layers: 3 },
    };
    const duplicate = assertOk(service.editor(role, { action: 'preview', draft, combination: [heartbeat, heartbeat] }));
    assert.ok(duplicate.combinationPreview);
    assert.equal(duplicate.combinationPreview?.comparable, false);
    assert.equal(duplicate.combinationPreview?.reason, 'assumption-conflict');
    assert.equal(duplicate.combinationPreview?.delta, null);
    assert.ok(duplicate.combinationPreview?.conflicts.some(item => item.kind === 'duplicate' && item.blocking));

    const incomplete = assertOk(
      service.editor(role, {
        action: 'preview',
        draft,
        combination: [
          heartbeat,
          {
            mechanism: 'qingxiao.illusion-basic.multiplier:1413',
            character: 1413,
            statement: '未选范围',
            selectedEntryIds: [],
          },
        ],
      }),
    );
    assert.equal(incomplete.combinationPreview?.comparable, false);
    assert.ok(incomplete.combinationPreview?.conflicts.some(item => item.kind === 'range'));
    assert.ok(incomplete.combinationPreview?.gaps.some(gap => gap.code === 'mechanism-entry-selection'));

    // An out-of-scope segment is rejected explicitly, not ignored.
    const outside = assertOk(
      service.editor(role, {
        action: 'preview',
        draft,
        combination: [
          heartbeat,
          {
            mechanism: 'qingxiao.illusion-basic.multiplier:1413',
            character: 1413,
            statement: '范围外',
            selectedEntryIds: ['round-1::cycle-xingfa-a'],
          },
        ],
      }),
    );
    assert.equal(outside.combinationPreview?.comparable, false);
    assert.ok(outside.combinationPreview?.gaps.some(gap => gap.code === 'mechanism-entry-selection'));
    assert.equal(recordBytes(home, role.roleKey, 'conflicts'), bytesBefore);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

function sharedCandidate(id: string, name: string, perStack: number): CandidateInput {
  return {
    declaration: {
      id,
      version: '1.0.0',
      name,
      kind: 'inherent-skill',
      characterIds: [1413],
      scope: { characterIds: [1413], damageIds: ['1413080010'] },
      parameters: [
        {
          id: 'stacks',
          name: '共享层数',
          sharedKey: 'test.shared.stacks',
          unit: 'count',
          min: 0,
          max: 5,
          integer: true,
          default: 2,
          source: 'player',
          description: '共享层数测试参数',
        },
      ],
      operations: [
        {
          id: 'bonus',
          kind: 'damageEffect',
          effectKind: 'damageBonus',
          amount: { formula: 'perStack', perStack, parameter: 'stacks' },
        },
      ],
      family: id,
    },
    nanoka: {
      version: '3.8',
      lang: 'zh',
      ref: 'character/1413',
      quote: `每层普攻伤害加成${perStack}%。`,
      damageIds: ['1413080010'],
    },
  };
}

test('shared-key values must stay synchronized, conflicting values block, and one assumption does not activate its sibling', () => {
  const { home, role, service } = harness('shared');
  try {
    acceptancePlan(service, role, 'shared');
    // Plan revision is 2 after adding the two Qingxiao rules. Add, review and verify two
    // candidate rules that share the same stack parameter.
    let revision = 2;
    for (const [id, name, perStack] of [
      ['test.shared.a', '共享测试甲', 10],
      ['test.shared.b', '共享测试乙', 5],
    ] as const) {
      const added = assertOk(service.candidate(role, 'shared', revision, sharedCandidate(id, name, perStack), 1413));
      revision = added.revision;
      const reviewed = assertOk(
        service.review(role, 'shared', revision, `${id}:1413`, {
          reviewer: '玩家',
          accept: true,
          notes: '测试共享层数',
        }),
      );
      revision = reviewed.revision;
    }
    const opened = assertOk(service.editor(role, { action: 'open', id: 'shared' }));
    const draft = openDraft(opened);
    const bytesBefore = recordBytes(home, role.roleKey, 'shared');

    const soloA = assertOk(
      service.editor(role, {
        action: 'preview',
        draft,
        assume: [
          {
            mechanism: 'test.shared.a:1413',
            character: 1413,
            statement: '仅假设甲',
            parameters: { stacks: 1 },
          },
        ],
      }),
    );
    assert.equal(soloA.gainPreview?.comparable, true);
    // Only the selected rule is active; the sibling sharing the stack key still has an
    // unconfirmed condition and must not be activated automatically.
    assert.equal(soloA.gainPreview?.affectedEntries.length, 2);
    const soloATrial = soloA.gainPreview?.trial.windowExpected ?? 0;

    const combo = assertOk(
      service.editor(role, {
        action: 'preview',
        draft,
        combination: [
          {
            mechanism: 'test.shared.a:1413',
            character: 1413,
            statement: '假设甲',
            parameters: { stacks: 1 },
          },
          {
            mechanism: 'test.shared.b:1413',
            character: 1413,
            statement: '假设乙',
            parameters: { stacks: 1 },
          },
        ],
      }),
    );
    assert.equal(combo.combinationPreview?.comparable, true);
    assert.deepEqual(combo.combinationPreview?.conflicts, []);
    assert.ok((combo.combinationPreview?.trial.windowExpected ?? 0) > soloATrial);

    // Editing one shared stack value synchronizes the sibling even when it omitted parameters.
    const synced = assertOk(
      service.editor(role, {
        action: 'preview',
        draft,
        combination: [
          {
            mechanism: 'test.shared.b:1413',
            character: 1413,
            statement: '假设乙使用默认层数',
          },
          {
            mechanism: 'test.shared.a:1413',
            character: 1413,
            statement: '假设甲设置共享层数',
            parameters: { stacks: 1 },
          },
        ],
      }),
    );
    assert.equal(synced.combinationPreview?.comparable, true);
    assert.ok(synced.combinationPreview?.items.every(item => item.parameters.stacks === 1));
    const comboTrial = combo.combinationPreview?.trial.windowExpected;
    assert.ok(typeof comboTrial === 'number');
    near(synced.combinationPreview?.trial.windowExpected, comboTrial ?? 0);

    const conflict = assertOk(
      service.editor(role, {
        action: 'preview',
        draft,
        combination: [
          {
            mechanism: 'test.shared.a:1413',
            character: 1413,
            statement: '假设甲 1 层',
            parameters: { stacks: 1 },
          },
          {
            mechanism: 'test.shared.b:1413',
            character: 1413,
            statement: '假设乙 2 层',
            parameters: { stacks: 2 },
          },
        ],
      }),
    );
    assert.equal(conflict.combinationPreview?.comparable, false);
    assert.equal(conflict.combinationPreview?.reason, 'assumption-conflict');
    assert.ok(
      conflict.combinationPreview?.conflicts.some(
        item => item.kind === 'shared-key' && item.sharedKey === 'test.shared.stacks' && item.blocking,
      ),
    );
    assert.equal(recordBytes(home, role.roleKey, 'shared'), bytesBefore);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('batch player confirmation saves multiple pending items as one revision and a failed batch leaves draft and baseline unchanged', () => {
  const { home, role, service } = harness('batch');
  try {
    acceptancePlan(service, role, 'batch');
    const opened = assertOk(service.editor(role, { action: 'open', id: 'batch' }));
    assert.equal(opened.revision, 2);
    const draft = openDraft(opened);
    draft.edits.push(
      { op: 'set-parameter', mechanism: 'qingxiao.heart-lock.deepen', character: 1413, parameter: 'layers', value: 3 },
      {
        op: 'select-entries',
        instanceId: 'qingxiao.illusion-basic.multiplier:1413',
        entryIds: ['round-1::cycle-first-a', 'round-1::cycle-first-b'],
      },
      {
        op: 'set-condition',
        instanceId: 'qingxiao.heart-lock.deepen:1413',
        status: 'confirmed',
        basis: 'player',
        statement: '玩家在面板确认：心识锁定 3 层',
      },
      {
        op: 'set-condition',
        instanceId: 'qingxiao.illusion-basic.multiplier:1413',
        status: 'confirmed',
        basis: 'player',
        statement: '玩家在面板确认：仅第一轮昙体普攻第一段全部分段',
      },
    );
    const preview = assertOk(service.editor(role, { action: 'preview', draft }));
    assert.equal(preview.pending?.length, 0);
    near(preview.report.totals.expected, 35300.55);
    const saved = assertOk(service.editor(role, { action: 'save', draft }));
    assert.equal(saved.revision, 3);
    near(saved.report.totals.expected, 35300.55);
    const record = readRecord(combatDirectory(home), role.roleKey, 'batch');
    assert.ok(record?.baseline);
    if (record) {
      const restored = deserializeSnapshot(serializeSnapshot(record.baseline));
      assert.equal(restored.ok, true);
      if (restored.ok) near(settle(restored.snapshot).totals.expected, 35300.55);
    }

    // One invalid item makes the whole batch fail without changing the saved plan.
    const bytesAfterSave = recordBytes(home, role.roleKey, 'batch');
    const badDraft = openDraft(saved);
    badDraft.edits.push(
      { op: 'set-parameter', mechanism: 'qingxiao.heart-lock.deepen', character: 1413, parameter: 'layers', value: 4 },
      {
        op: 'select-entries',
        instanceId: 'qingxiao.illusion-basic.multiplier:1413',
        entryIds: ['round-1::cycle-xingfa-a'],
      },
      {
        op: 'set-condition',
        instanceId: 'qingxiao.heart-lock.deepen:1413',
        status: 'confirmed',
        basis: 'player',
        statement: '不应保存',
      },
    );
    const badBefore = JSON.stringify(badDraft);
    const failed = service.editor(role, { action: 'save', draft: badDraft });
    assert.equal(failed.ok, false);
    assert.equal(JSON.stringify(badDraft), badBefore);
    assert.equal(recordBytes(home, role.roleKey, 'batch'), bytesAfterSave);
    const after = assertOk(service.calculate(role, 'batch'));
    assert.equal(after.revision, 3);
    near(after.expected, 35300.55);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
