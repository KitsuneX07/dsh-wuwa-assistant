// Stages 8.1/8.2: pending buffs under the panel total and non-persistent single-item gain preview
// through the shared assumption settlement path.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { deserializeSnapshot, serializeSnapshot } from '../src/host/combat/snapshot.ts';
import { settle } from '../src/host/combat/index.ts';
import { assemblePlan } from '../src/host/combat/assemble.ts';
import { addMechanism } from '../src/host/combat/mechanisms.ts';
import { buildPendingMechanisms } from '../src/host/combat/pending.ts';
import { combatDirectory, readRecord } from '../src/host/combat/record-store.ts';
import { createCombatService, roleKeyFor } from '../src/host/combat/service.ts';
import type { CombatRole } from '../src/host/combat/service.ts';
import type { NanokaLookup } from '../src/host/combat/nanoka-read.ts';
import type { CombatDraft, EditorState } from '../src/shared/combat/editor.ts';

const emptyNanoka: NanokaLookup = {
  character: () => undefined,
  weapon: () => undefined,
  sonata: () => undefined,
};
const team = [1413, 1211, 1209];
// Two 25 s rounds: 昙体普攻第一段 (2 segments: hits 1 + 2), 第二段 (1 segment: hits 5),
// 浮声一刹·行罚 (2 segments: hits 2 + 1). Baseline 27,523.66.
const HITS = [
  { id: 'first-a', step: '普攻', ownerId: 1413, damageId: '1413080010', hits: 1 },
  { id: 'first-b', step: '普攻', ownerId: 1413, damageId: '1413080020', hits: 2 },
  { id: 'second', step: '普攻', ownerId: 1413, damageId: '1413081010', hits: 5 },
  { id: 'xingfa-a', step: '行罚', ownerId: 1413, damageId: '1413060010', hits: 2 },
  { id: 'xingfa-b', step: '行罚', ownerId: 1413, damageId: '1413060030', hits: 1 },
];

function harness(label: string) {
  const home = mkdtempSync(join(tmpdir(), `wuwa-preview-${label}-`));
  const role: CombatRole = {
    roleKey: roleKeyFor(['tests', 'preview', label]),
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

function planFiles(home: string, roleKey: string): string[] {
  const directory = join(combatDirectory(home), roleKey);
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter(name => name.endsWith('.json'))
    .sort();
}

function recordBytes(home: string, roleKey: string, planId: string) {
  return readFileSync(join(combatDirectory(home), roleKey, `${planId}.json`), 'utf8');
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
      name: '清宵单项预览',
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

test('acceptance scenario: pending buffs and single-item previews match 27523.66 / 30960.95 / 31108.045 without writing', () => {
  const { home, role, service } = harness('accept');
  try {
    acceptancePlan(service, role, 'accept');
    const base = assertOk(service.calculate(role, 'accept'));
    near(base.expected, 27523.66);
    assert.equal(base.windowSeconds, 50);

    const opened = assertOk(service.editor(role, { action: 'open', id: 'accept' }));
    assert.equal(opened.report.totals.expected !== undefined, true);
    near(opened.report.totals.expected, 27523.66);
    const pending = opened.pending ?? [];
    assert.equal(pending.length, 2);
    assert.ok(pending.every(item => item.status === 'unknown' && item.condition.status === 'unknown'));
    const heartPending = pending.find(item => item.definitionId === 'qingxiao.heart-lock.deepen');
    const illusionPending = pending.find(item => item.definitionId === 'qingxiao.illusion-basic.multiplier');
    assert.ok(heartPending);
    assert.ok(illusionPending);
    assert.equal(heartPending.parameters[0]?.name, '心识锁定层数');
    assert.equal(heartPending.parameters[0]?.min, 0);
    assert.equal(heartPending.parameters[0]?.max, 15);
    assert.match(heartPending.evidenceReadable, /伤害加深2%/);
    assert.match(heartPending.evidenceReadable, /前7层每层额外加深5%/);
    assert.doesNotMatch(heartPending.evidenceReadable, /\{3\}|\{4\}|\{5\}/);
    assert.match(heartPending.evidence.quote, /\{3\}/);
    assert.match(illusionPending.evidenceReadable, /倍率提升100%/);
    const heartRecord = readRecord(combatDirectory(home), role.roleKey, 'accept');
    const storedHeart = heartRecord?.baseline.mechanisms?.definitions.find(
      definition => definition.id === 'qingxiao.heart-lock.deepen',
    );
    assert.match(storedHeart?.evidence.quote ?? '', /伤害加深\{3\}/);
    assert.equal(heartPending.condition.statement, undefined);
    assert.equal(heartPending.estimate?.comparable, true);
    near(heartPending.estimate?.delta ?? null, 0, 0.01, 'default 0 layers ');
    assert.equal(heartPending.gaps.length, 0);
    assert.ok(illusionPending.gaps.some(gap => gap.kind === 'selection'));
    assert.equal(illusionPending.estimate, undefined);
    assert.equal(illusionPending.selectionRequired, true);
    assert.equal(illusionPending.entries.length, 6);

    const draft = openDraft(opened);
    const draftBefore = JSON.stringify(draft);
    const fileBefore = recordBytes(home, role.roleKey, 'accept');
    const revisionBefore = opened.revision;

    const heart = assertOk(
      service.editor(role, {
        action: 'preview',
        draft,
        assume: [
          {
            mechanism: 'qingxiao.heart-lock.deepen:1413',
            character: 1413,
            statement: '面板单项收益预览：假设心识锁定 3 层',
            parameters: { layers: 3 },
          },
        ],
      }),
    );
    const heartPreview = heart.gainPreview;
    assert.ok(heartPreview);
    assert.equal(heartPreview.comparable, true);
    assert.equal(heartPreview.conclusion, 'same-rotation-gain');
    near(heartPreview.baseline.windowExpected, 27523.66);
    near(heartPreview.trial.windowExpected, 30960.95);
    near(heartPreview.delta, 3437.29);
    near(heartPreview.percent, (3437.29 * 100) / 27523.66, 0.01);
    assert.equal(heartPreview.affectedEntries.length, 6);
    assert.ok(heartPreview.affectedEntries.every(entry => !entry.entryId.includes('xingfa')));
    assert.equal(heartPreview.gaps.length, 0);
    // Preview never changes the baseline report, pending state, draft or saved file.
    near(heart.report.totals.expected, 27523.66);
    assert.equal(heart.mechanisms?.find(item => item.definitionId === 'qingxiao.heart-lock.deepen')?.active, false);
    assert.equal(
      heart.mechanisms?.find(item => item.definitionId === 'qingxiao.heart-lock.deepen')?.condition.status,
      'unknown',
    );
    assert.equal(heart.pending?.length, 2);
    assert.equal(JSON.stringify(draft), draftBefore);
    assert.equal(recordBytes(home, role.roleKey, 'accept'), fileBefore);

    const illusion = assertOk(
      service.editor(role, {
        action: 'preview',
        draft,
        assume: [
          {
            mechanism: 'qingxiao.illusion-basic.multiplier:1413',
            character: 1413,
            statement: '面板单项收益预览：仅第一轮第一段全部分段',
            selectedEntryIds: ['round-1::cycle-first-a', 'round-1::cycle-first-b'],
          },
        ],
      }),
    );
    const illusionPreview = illusion.gainPreview;
    assert.ok(illusionPreview);
    assert.equal(illusionPreview.comparable, true);
    near(illusionPreview.baseline.windowExpected, 27523.66);
    near(illusionPreview.trial.windowExpected, 31108.045);
    near(illusionPreview.delta, 3584.385);
    assert.deepEqual(
      illusionPreview.affectedEntries.map(entry => entry.entryId),
      ['round-1::cycle-first-a', 'round-1::cycle-first-b'],
    );
    // The second round and 行罚 never receive the first-round basic boost.
    for (const entryId of [
      'round-2::cycle-first-a',
      'round-2::cycle-first-b',
      'round-1::cycle-xingfa-a',
      'round-2::cycle-xingfa-b',
    ]) {
      assert.ok(!illusionPreview.affectedEntries.some(entry => entry.entryId === entryId), entryId);
    }
    assert.equal(recordBytes(home, role.roleKey, 'accept'), fileBefore);
    assert.equal(assertOk(service.calculate(role, 'accept')).revision, revisionBefore);
    near(assertOk(service.calculate(role, 'accept')).expected, 27523.66);

    // Out-of-scope segments produce an explained rejection instead of a guessed gain.
    const invalid = assertOk(
      service.editor(role, {
        action: 'preview',
        draft,
        assume: [
          {
            mechanism: 'qingxiao.illusion-basic.multiplier:1413',
            character: 1413,
            statement: '范围外',
            selectedEntryIds: ['round-1::cycle-xingfa-a'],
          },
        ],
      }),
    );
    assert.equal(invalid.gainPreview?.comparable, false);
    assert.equal(invalid.gainPreview?.reason, 'assumption-rejected');
    assert.ok(invalid.gainPreview?.gaps.some(gap => gap.code === 'mechanism-entry-selection'));
    assert.equal(recordBytes(home, role.roleKey, 'accept'), fileBefore);

    const incomplete = assertOk(
      service.editor(role, {
        action: 'preview',
        draft,
        assume: [
          {
            mechanism: 'qingxiao.illusion-basic.multiplier:1413',
            character: 1413,
            statement: '未选择受益范围',
            selectedEntryIds: [],
          },
        ],
      }),
    );
    assert.equal(incomplete.gainPreview?.comparable, false);
    assert.equal(incomplete.gainPreview?.reason, 'assumption-incomplete');
    assert.ok((incomplete.gainPreview?.gaps.filter(gap => gap.code === 'mechanism-entry-selection').length ?? 0) >= 1);
    assert.equal(recordBytes(home, role.roleKey, 'accept'), fileBefore);

    const noAssume = assertOk(service.editor(role, { action: 'preview', draft }));
    assert.equal(noAssume.gainPreview, undefined);
    assert.equal(recordBytes(home, role.roleKey, 'accept'), fileBefore);
    assert.deepEqual(planFiles(home, role.roleKey), ['accept.json']);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('pending list sorts by comparable gain, updates coverage metadata, and player confirmation saves through the draft', () => {
  const { home, role, service } = harness('sort');
  try {
    acceptancePlan(service, role, 'sort');
    assertOk(
      service.batch(role, 'sort', 2, [
        { op: 'set-parameter', mechanism: '心识锁定伤害加深', parameter: '心识锁定层数', value: 3 },
        {
          op: 'select-entries',
          instanceId: 'qingxiao.illusion-basic.multiplier:1413',
          entryIds: ['round-1::cycle-first-a', 'round-1::cycle-first-b'],
        },
      ]),
    );
    const opened = assertOk(service.editor(role, { action: 'open', id: 'sort' }));
    const pending = opened.pending ?? [];
    assert.equal(pending.length, 2);
    // 3,584.385 > 3,437.29, so the first-round basic boost ranks first.
    assert.equal(pending[0]?.definitionId, 'qingxiao.illusion-basic.multiplier');
    assert.equal(pending[1]?.definitionId, 'qingxiao.heart-lock.deepen');
    near(pending[0]?.estimate?.delta ?? null, 3584.385);
    near(pending[1]?.estimate?.delta ?? null, 3437.29);
    assert.equal(pending[0]?.coverage.entries, 2);
    assert.equal(pending[0]?.coverage.hits, 3);
    assert.deepEqual(
      pending[0]?.coverage.rounds.map(round => round.id),
      ['round-1'],
    );
    const secondSegment = pending[0]?.entries.find(entry => entry.entryId === 'round-1::cycle-first-b');
    assert.equal(secondSegment?.key, 'step:cycle-cast');
    assert.equal(secondSegment?.moveLabel, '普攻');
    assert.equal(secondSegment?.segmentLabel, '无相心剑');
    assert.equal(secondSegment?.stepLabel, '普攻');
    assert.equal(secondSegment?.stepIndex, 1);
    assert.equal(secondSegment?.roundIndex, 1);
    assert.equal(secondSegment?.segment, 2);
    assert.equal(secondSegment?.segments, 3);
    assert.equal(secondSegment?.damageId, '1413080020');
    assert.equal(secondSegment?.hits, 2);
    assert.equal(
      pending[0]?.entries.filter(entry => entry.key === 'step:cycle-cast' && entry.roundIndex === 2).length,
      3,
    );
    assert.deepEqual(
      pending[0]?.entries.filter(entry => entry.roundIndex === 1).map(entry => `${entry.segment}/${entry.segments}`),
      ['1/3', '2/3', '3/3'],
    );
    assert.equal(pending[1]?.coverage.entries, 6);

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
    const both = assertOk(service.editor(role, { action: 'save', draft }));
    assert.equal(both.revision, 4);
    assert.equal(both.pending?.length, 0);
    // Heart-lock 3 layers also amplifies the boosted first-round basic.
    assert.ok(preview.report.totals.expected > 31108.045 + 3437.29);
    near(both.report.totals.expected, preview.report.totals.expected, 0.001);

    const record = readRecord(combatDirectory(home), role.roleKey, 'sort');
    assert.ok(record?.baseline);
    if (record) {
      const restored = deserializeSnapshot(serializeSnapshot(record.baseline));
      assert.equal(restored.ok, true);
      if (restored.ok) near(settle(restored.snapshot).totals.expected, preview.report.totals.expected, 0.001);
    }
    const fresh = createCombatService({ home, nanoka: emptyNanoka });
    near(assertOk(fresh.calculate(role, 'sort')).expected, preview.report.totals.expected, 0.001);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('stale confirmation is listed separately, previewed without writing, and reconfirmed through draft revision protection', () => {
  const { home, role, service } = harness('stale');
  try {
    assertOk(
      service.create(role, {
        id: 'stale',
        name: '过期重确认',
        characters: team,
        rotation: { cycle: { durationSeconds: 25, repeat: 2, hits: HITS } },
      }),
    );
    assertOk(
      service.batch(role, 'stale', 1, [
        { op: 'add-mechanism', definitionId: 'qingxiao.heart-lock.deepen', characterId: 1413 },
        { op: 'set-parameter', mechanism: '心识锁定伤害加深', parameter: '心识锁定层数', value: 3 },
        {
          op: 'set-condition',
          instanceId: 'qingxiao.heart-lock.deepen:1413',
          status: 'confirmed',
          basis: 'player',
          statement: '玩家明确：3 层心识锁定',
        },
      ]),
    );
    const confirmed = assertOk(service.calculate(role, 'stale'));
    near(confirmed.expected, 30960.95);

    // Changing the layers after confirmation makes the saved confirmation stale and excluded.
    assertOk(
      service.batch(role, 'stale', 2, [
        { op: 'set-parameter', mechanism: '心识锁定伤害加深', parameter: '心识锁定层数', value: 4 },
      ]),
    );
    const base = assertOk(service.calculate(role, 'stale'));
    near(base.expected, 27523.66);
    assert.ok(base.issues.some(issue => issue.code === 'mechanism-stale'));

    const opened = assertOk(service.editor(role, { action: 'open', id: 'stale' }));
    const item = opened.pending?.find(entry => entry.definitionId === 'qingxiao.heart-lock.deepen');
    assert.ok(item);
    assert.equal(item.status, 'stale');
    assert.equal(item.condition.status, 'confirmed');
    assert.ok(item.changes.length > 0);
    assert.equal(item.estimate?.comparable, true);
    assert.ok((item.estimate?.delta ?? 0) > 3437.29);

    const draft = openDraft(opened);
    const bytes = recordBytes(home, role.roleKey, 'stale');
    const preview = assertOk(
      service.editor(role, {
        action: 'preview',
        draft,
        assume: [
          {
            mechanism: 'qingxiao.heart-lock.deepen:1413',
            character: 1413,
            statement: '假设 4 层',
            parameters: { layers: 4 },
          },
        ],
      }),
    );
    assert.equal(preview.gainPreview?.comparable, true);
    near(preview.gainPreview?.baseline.windowExpected, 27523.66);
    near(preview.gainPreview?.trial.windowExpected, item.estimate?.trial ?? 0);
    near(preview.report.totals.expected, 27523.66);
    assert.equal(recordBytes(home, role.roleKey, 'stale'), bytes);

    draft.edits.push({
      op: 'set-condition',
      instanceId: 'qingxiao.heart-lock.deepen:1413',
      status: 'confirmed',
      basis: 'player',
      statement: '玩家重新确认：4 层心识锁定',
    });
    const reconfirmed = assertOk(service.editor(role, { action: 'preview', draft }));
    assert.equal(reconfirmed.pending?.length, 0);
    near(reconfirmed.report.totals.expected, preview.gainPreview?.trial.windowExpected ?? 0, 0.001);
    const saved = assertOk(service.editor(role, { action: 'save', draft }));
    assert.equal(saved.revision, 4);
    // An old revision cannot overwrite the reconfirmed plan.
    const staleDraft = structuredClone(draft);
    staleDraft.revision = 3;
    const conflict = service.editor(role, { action: 'save', draft: staleDraft });
    assert.equal(conflict.ok, false);
    if (!conflict.ok) assert.equal(conflict.code, 'stale-revision');
    const fresh = createCombatService({ home, nanoka: emptyNanoka });
    near(assertOk(fresh.calculate(role, 'stale')).expected, preview.gainPreview?.trial.windowExpected ?? 0, 0.001);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('unreviewed candidate mechanisms stay visible as pending, cannot be previewed or counted, and existing records are unchanged', () => {
  const { home, role, service } = harness('candidate');
  try {
    acceptancePlan(service, role, 'candidate');
    const candidate = assertOk(
      service.candidate(
        role,
        'candidate',
        2,
        {
          declaration: {
            id: 'test.unreviewed.candidate',
            version: '1.0.0',
            name: '未审核候选',
            kind: 'inherent-skill',
            characterIds: [1413],
            scope: { characterIds: [1413], damageTypes: ['basic'] },
            operations: [
              {
                id: 'bonus',
                kind: 'damageEffect',
                effectKind: 'damageBonus',
                amount: { formula: 'constant', value: 10 },
              },
            ],
            family: 'test.unreviewed.candidate',
          },
          nanoka: {
            version: '3.8',
            lang: 'zh',
            ref: 'character/1413',
            quote: '普攻伤害加成10%。',
            damageIds: ['1413080010'],
          },
        },
        1413,
      ),
    );
    near(candidate.expected, 27523.66);
    const opened = assertOk(service.editor(role, { action: 'open', id: 'candidate' }));
    const item = opened.pending?.find(entry => entry.definitionId === 'test.unreviewed.candidate');
    assert.ok(item);
    assert.equal(item.status, 'unknown');
    assert.equal(item.verification, 'candidate');
    assert.ok(item.gaps.some(gap => gap.kind === 'verification'));
    assert.equal(item.estimate, undefined);

    const draft = openDraft(opened);
    const bytes = recordBytes(home, role.roleKey, 'candidate');
    const preview = assertOk(
      service.editor(role, {
        action: 'preview',
        draft,
        assume: [
          {
            mechanism: 'test.unreviewed.candidate:1413',
            character: 1413,
            statement: '假设候选生效',
          },
        ],
      }),
    );
    assert.equal(preview.gainPreview?.comparable, false);
    assert.equal(preview.gainPreview?.reason, 'assumption-rejected');
    assert.ok(preview.gainPreview?.gaps.some(gap => gap.code === 'mechanism-candidate'));
    near(preview.report.totals.expected, 27523.66);
    assert.equal(recordBytes(home, role.roleKey, 'candidate'), bytes);
    assert.equal(assertOk(service.calculate(role, 'candidate')).expected, 27523.66);

    // Old confirmed snapshots still recompute offline without relying on the UI preview.
    const record = readRecord(combatDirectory(home), role.roleKey, 'candidate');
    assert.ok(record?.baseline);
    if (record) {
      const restored = deserializeSnapshot(serializeSnapshot(record.baseline));
      assert.equal(restored.ok, true);
      if (restored.ok) near(settle(restored.snapshot).totals.expected as number, 27523.66);
    }
    assert.ok(existsSync(join(combatDirectory(home), role.roleKey, 'candidate.json')));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('player-kept assumption records player basis, reset to unknown stays pending, and legacy Agent assumptions still validate', () => {
  const { home, role, service } = harness('player-assumed');
  try {
    acceptancePlan(service, role, 'player-assumed');
    const opened = assertOk(service.editor(role, { action: 'open', id: 'player-assumed' }));
    const draft = openDraft(opened);
    draft.edits.push(
      { op: 'set-parameter', mechanism: 'qingxiao.heart-lock.deepen', character: 1413, parameter: 'layers', value: 5 },
      {
        op: 'set-condition',
        instanceId: 'qingxiao.heart-lock.deepen:1413',
        status: 'assumed',
        basis: 'player',
        statement: '推定（不计入）：玩家保留 5 层心识锁定',
      },
    );
    const saved = assertOk(service.editor(role, { action: 'save', draft }));
    assert.equal(saved.revision, 3);
    near(saved.report.totals.expected, 27523.66);
    const heart = saved.mechanisms?.find(item => item.definitionId === 'qingxiao.heart-lock.deepen');
    assert.equal(heart?.condition.status, 'assumed');
    assert.equal(heart?.condition.basis, 'player');
    assert.equal(heart?.condition.statement, '推定（不计入）：玩家保留 5 层心识锁定');
    assert.equal(heart?.active, false);
    const pendingHeart = saved.pending?.find(item => item.definitionId === 'qingxiao.heart-lock.deepen');
    assert.ok(pendingHeart);
    assert.equal(pendingHeart?.status, 'assumed');
    assert.equal(pendingHeart?.condition.basis, 'player');
    assert.equal(pendingHeart?.parameters[0]?.current, 5);
    assert.equal(pendingHeart?.estimate?.comparable, true);

    // Persisted player assumption survives reopening, validation and offline settle.
    const fresh = createCombatService({ home, nanoka: emptyNanoka });
    const reopened = assertOk(fresh.editor(role, { action: 'open', id: 'player-assumed' }));
    assert.equal(
      reopened.mechanisms?.find(item => item.definitionId === 'qingxiao.heart-lock.deepen')?.condition.basis,
      'player',
    );
    near(reopened.report.totals.expected, 27523.66);
    const record = readRecord(combatDirectory(home), role.roleKey, 'player-assumed');
    assert.ok(record?.baseline);
    if (record) {
      const restored = deserializeSnapshot(serializeSnapshot(record.baseline));
      assert.equal(restored.ok, true);
      if (restored.ok) {
        near(settle(restored.snapshot).totals.expected, 27523.66);
        assert.equal(
          restored.snapshot.mechanisms?.instances.find(item => item.definitionId === 'qingxiao.heart-lock.deepen')
            ?.condition?.basis,
          'player',
        );
      }
    }

    // "Reset to unknown" returns to the original third state and keeps the item pending.
    const unknownDraft = openDraft(reopened);
    unknownDraft.edits.push({
      op: 'set-condition',
      instanceId: 'qingxiao.heart-lock.deepen:1413',
      status: 'unknown',
    });
    const unknownSaved = assertOk(service.editor(role, { action: 'save', draft: unknownDraft }));
    assert.equal(unknownSaved.revision, 4);
    near(unknownSaved.report.totals.expected, 27523.66);
    const unknownHeart = unknownSaved.mechanisms?.find(item => item.definitionId === 'qingxiao.heart-lock.deepen');
    assert.equal(unknownHeart?.condition.status, 'unknown');
    assert.equal(unknownHeart?.condition.basis, undefined);
    assert.equal(unknownHeart?.condition.statement, undefined);
    assert.equal(unknownHeart?.active, false);
    const unknownPending = unknownSaved.pending?.find(item => item.definitionId === 'qingxiao.heart-lock.deepen');
    assert.ok(unknownPending);
    assert.equal(unknownPending?.status, 'unknown');
    assert.equal(unknownPending?.condition.basis, undefined);

    // A basis-less assumption is still rejected; Agent assumptions with basis agent stay compatible.
    const missingBasis = service.batch(role, 'player-assumed', 4, [
      {
        op: 'set-condition',
        instanceId: 'qingxiao.heart-lock.deepen:1413',
        status: 'assumed',
        statement: '无来源推定',
      },
    ]);
    assert.equal(missingBasis.ok, false);
    if (!missingBasis.ok) assert.ok(missingBasis.issues.some(item => item.code === 'mechanism-condition'));
    const agentAssumed = assertOk(
      service.batch(role, 'player-assumed', 4, [
        {
          op: 'set-condition',
          instanceId: 'qingxiao.heart-lock.deepen:1413',
          status: 'assumed',
          basis: 'agent',
          statement: 'Agent 推定：5 层心识锁定',
        },
      ]),
    );
    assert.equal(agentAssumed.revision, 5);
    const agentRead = assertOk(service.read(role, 'player-assumed'));
    const agentView = agentRead.mechanisms.find(item => item.definitionId === 'qingxiao.heart-lock.deepen');
    assert.equal(agentView?.condition.status, 'assumed');
    assert.equal(agentView?.condition.basis, 'agent');
    assert.equal(agentView?.active, false);
    const agentRecord = readRecord(combatDirectory(home), role.roleKey, 'player-assumed');
    assert.ok(agentRecord?.baseline);
    if (agentRecord) {
      const restored = deserializeSnapshot(serializeSnapshot(agentRecord.baseline));
      assert.equal(restored.ok, true);
      if (restored.ok) near(settle(restored.snapshot).totals.expected, 27523.66);
    }

    const zh = JSON.parse(readFileSync('locale/zh.json', 'utf8')).messages;
    const en = JSON.parse(readFileSync('locale/en.json', 'utf8')).messages;
    assert.equal(zh.cbPendingKeepUnknown, '恢复未知（不计入）');
    assert.match(en.cbPendingKeepUnknown, /unknown/i);
    assert.equal(zh.cbPendingBasisPlayerAssumed, '玩家推定');
    assert.equal(en.cbPendingBasisPlayerAssumed, 'Player assumption');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('pending coverage keeps move rows and concrete segments when hits came from named moves', () => {
  const built = assemblePlan({
    characters: team,
    rows: [],
    rotation: { cycle: { durationSeconds: 25, repeat: 2, hits: HITS } },
  }).result;
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const snapshot = structuredClone(built.snapshot);
  const template = snapshot.plan?.templates[0];
  assert.ok(template);
  if (!template) return;
  const rows = [
    {
      match: 'first-a',
      label: '普攻·昙体仙身第一段伤害',
      moveId: 'move:1413:7:1',
      segment: 0,
      segments: 2,
      damageId: '1413080010',
    },
    {
      match: 'first-b',
      label: '普攻·昙体仙身第一段伤害',
      moveId: 'move:1413:7:1',
      segment: 1,
      segments: 2,
      damageId: '1413080020',
    },
    {
      match: 'second',
      label: '普攻·昙体仙身第二段伤害',
      moveId: 'move:1413:7:2',
      segment: 0,
      segments: 1,
      damageId: '1413081010',
    },
  ];
  for (const step of template.steps) {
    for (const hit of step.hits) {
      const row = rows.find(item => hit.id.endsWith(item.match));
      if (!row) continue;
      hit.move = {
        id: row.moveId,
        label: row.label,
        skill: { type: '常态攻击', name: '无相心剑' },
        segment: row.segment,
        segments: row.segments,
        displayCount: 1,
        resolution: 'damage-id',
        damageId: row.damageId,
        hitCountSource: 'single',
      };
    }
  }
  const added = addMechanism(snapshot, {
    definitionId: 'qingxiao.illusion-basic.multiplier',
    characterId: 1413,
  });
  assert.equal(added.ok, true);
  if (!added.ok) return;
  const pending = buildPendingMechanisms(added.snapshot, settle(added.snapshot));
  const item = pending.find(entry => entry.definitionId === 'qingxiao.illusion-basic.multiplier');
  assert.ok(item);
  if (!item) return;
  const firstRoundFirst = item.entries.find(entry => entry.entryId === 'round-1::cycle-first-a');
  const firstRoundSecond = item.entries.find(entry => entry.entryId === 'round-1::cycle-first-b');
  assert.equal(firstRoundFirst?.key, 'move:1413:7:1');
  assert.equal(firstRoundFirst?.moveLabel, '普攻·昙体仙身第一段伤害');
  assert.equal(firstRoundFirst?.segment, 1);
  assert.equal(firstRoundFirst?.segments, 2);
  assert.equal(firstRoundFirst?.segmentLabel, '#1');
  assert.equal(firstRoundFirst?.damageId, '1413080010');
  assert.equal(firstRoundSecond?.segment, 2);
  assert.equal(firstRoundSecond?.segments, 2);
  assert.equal(firstRoundSecond?.segmentLabel, '#2');
  assert.ok(!firstRoundFirst?.moveLabel.includes('1413080010'));
  assert.equal(item.entries.filter(entry => entry.key === 'move:1413:7:1' && entry.segmentLabel === '#2').length, 2);
  assert.deepEqual(
    [...new Set(item.entries.filter(entry => entry.key === 'move:1413:7:1').map(entry => entry.roundIndex))],
    [1, 2],
  );
});
