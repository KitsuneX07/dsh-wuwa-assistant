import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { test } from 'node:test';
import { createCombatService } from '../src/host/combat/service.ts';
import { combatDirectory, readRecord } from '../src/host/combat/record-store.ts';
import { deserializeSnapshot, serializeSnapshot } from '../src/host/combat/snapshot.ts';
import { settle } from '../src/host/combat/index.ts';
import type { CombatSnapshot } from '../src/shared/combat/contracts.ts';
import type { CombatDraft, EditorState } from '../src/shared/combat/editor.ts';
import {
  emptyNanoka,
  team,
  HEART_LOCK_SCOPE,
  rotation,
  twoRoundRotation,
  harness,
  assertOk,
} from './combat-confirmation-fixtures.ts';

// All seven are inside both Qingxiao basic-attack rules; the near miss is outside heart-lock scope.
const HEART_HIT_IDS = [...HEART_LOCK_SCOPE, '1413050010'];

function entriesByExpected(snapshot: CombatSnapshot): Record<string, number> {
  return Object.fromEntries(
    settle(snapshot).entries.map(entry => [entry.entryId, Math.round((entry.total?.expected ?? 0) * 1e6) / 1e6]),
  );
}

test('unconfirmed basic-attack segments never count; explicit partial assumption trial isolates the delta and confirmation persists partial coverage', () => {
  const { home, role, service } = harness();
  try {
    const base = assertOk(
      service.create(role, {
        id: 'illusion',
        name: '清宵昙体',
        characters: team,
        rotation: rotation(HEART_LOCK_SCOPE),
      }),
    );
    const baseSnapshot = readRecord(combatDirectory(home), role.roleKey, 'illusion')?.baseline;
    assert.ok(baseSnapshot);
    assert.equal(base.revision, 1);
    const baseSummary = assertOk(service.calculate(role, 'illusion'));
    assert.equal(baseSummary.windowSeconds, 105);

    const added = service.batch(role, 'illusion', 1, [
      { op: 'add-mechanism', definitionId: 'qingxiao.illusion-basic.multiplier', characterId: 1413 },
    ]);
    assertOk(added);
    assert.equal(assertOk(service.calculate(role, 'illusion')).expected, baseSummary.expected);
    const pending = assertOk(service.read(role, 'illusion'));
    assert.equal(pending.mechanisms[0]?.condition.status, 'unknown');
    assert.equal(pending.mechanisms[0]?.active, false);

    // Reproduce the previous bug: selecting all 28 segments by the Agent still cannot count without confirmation.
    const allEntryIds = pending.rounds.flatMap(round => round.steps.flatMap(step => step.hits.map(hit => hit.entryId)));
    assert.equal(allEntryIds.length, 28);
    const selectedAll = service.batch(role, 'illusion', 2, [
      { op: 'select-entries', instanceId: 'qingxiao.illusion-basic.multiplier:1413', entryIds: allEntryIds },
    ]);
    const allSummary = assertOk(selectedAll);
    assert.equal(allSummary.expected, baseSummary.expected);
    assert.equal(allSummary.revision, 3);
    assert.ok(allSummary.issues.some(issue => issue.code === 'mechanism-condition'));
    const allRead = assertOk(service.read(role, 'illusion'));
    assert.equal(allRead.mechanisms[0]?.condition.status, 'unknown');
    assert.equal(allRead.mechanisms[0]?.selectedEntryIds.length, 28);
    assert.equal(allRead.mechanisms[0]?.active, false);

    const partial = ['round-1::open-h0', 'round-1::open-h1'];
    const trial = assertOk(
      service.trial(role, 'illusion', {
        assume: [
          {
            mechanism: '昙体普攻倍率提升',
            character: 1413,
            statement: '假设仅第一轮昙体普攻前两段享受解锁前倍率提升',
            selectedEntryIds: partial,
          },
        ],
      }),
    );
    assert.equal(trial.comparison.comparable, true);
    assert.equal(trial.comparison.conclusion, 'same-rotation-gain');
    assert.ok((trial.comparison.gain?.windowExpected ?? 0) > 0);
    assert.equal(trial.assumptions?.length, 1);
    assert.equal(trial.assumptions?.[0]?.savedCondition.status, 'unknown');
    assert.deepEqual(
      trial.affectedEntries?.map(item => item.entryId),
      partial,
    );
    assert.ok((trial.affectedEntries ?? []).every(item => item.delta > 0));
    // The trial changes neither the saved confirmation state, parameters, selection, revision nor personal build.
    const afterTrial = assertOk(service.calculate(role, 'illusion'));
    assert.equal(afterTrial.revision, 3);
    assert.equal(afterTrial.expected, baseSummary.expected);
    const stillUnknown = assertOk(service.read(role, 'illusion'));
    assert.equal(stillUnknown.mechanisms[0]?.condition.status, 'unknown');
    assert.equal(stillUnknown.mechanisms[0]?.selectedEntryIds.length, 28);

    const saved = service.batch(role, 'illusion', 3, [
      {
        op: 'select-entries',
        instanceId: 'qingxiao.illusion-basic.multiplier:1413',
        entryIds: partial,
      },
      {
        op: 'set-condition',
        instanceId: 'qingxiao.illusion-basic.multiplier:1413',
        status: 'confirmed',
        basis: 'player',
        statement: '玩家明确：仅第一轮昙体普攻前两段享受解锁前倍率提升',
      },
    ]);
    const savedSummary = assertOk(saved);
    assert.equal(savedSummary.revision, 4);
    assert.ok(savedSummary.expected > baseSummary.expected);
    assert.equal(savedSummary.rounds[1]?.expected, baseSummary.rounds[1]?.expected);
    assert.equal(savedSummary.rounds[2]?.expected, baseSummary.rounds[2]?.expected);
    assert.equal(savedSummary.rounds[3]?.expected, baseSummary.rounds[3]?.expected);

    const record = readRecord(combatDirectory(home), role.roleKey, 'illusion');
    assert.ok(record);
    if (record) {
      const report = settle(record.baseline);
      const baseEntries = entriesByExpected(baseSnapshot as CombatSnapshot);
      const changed = report.entries
        .filter(entry => Math.abs((entry.total?.expected ?? 0) - (baseEntries[entry.entryId] ?? 0)) > 1e-6)
        .map(entry => entry.entryId);
      assert.deepEqual(changed.sort(), [...partial].sort());
      const savedRead = assertOk(service.read(role, 'illusion'));
      assert.equal(savedRead.mechanisms[0]?.condition.status, 'confirmed');
      assert.equal(savedRead.mechanisms[0]?.condition.basis, 'player');
      assert.match(savedRead.mechanisms[0]?.condition.statement ?? '', /玩家明确/);
      assert.equal(savedRead.mechanisms[0]?.active, true);
      assert.deepEqual(savedRead.mechanisms[0]?.selectedEntryIds, partial);

      const restored = deserializeSnapshot(serializeSnapshot(record.baseline));
      assert.equal(restored.ok, true);
      if (restored.ok) {
        const reopened = createCombatService({ home, nanoka: emptyNanoka });
        const reopenedSummary = assertOk(reopened.calculate(role, 'illusion'));
        assert.equal(reopenedSummary.expected, savedSummary.expected);
        assert.equal(settle(restored.snapshot).totals.expected, savedSummary.expected);
      }
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('heart-lock unknown versus player-confirmed 3 layers, assumption trial scope, stale edits and offline readback', () => {
  const { home, role, service } = harness();
  try {
    assertOk(
      service.create(role, {
        id: 'heart',
        name: '清宵心识锁定',
        characters: team,
        rotation: rotation(HEART_HIT_IDS),
      }),
    );
    const baseSnapshot = readRecord(combatDirectory(home), role.roleKey, 'heart')?.baseline;
    assert.ok(baseSnapshot);
    const baseSummary = assertOk(service.calculate(role, 'heart'));
    assertOk(
      service.batch(role, 'heart', 1, [
        { op: 'add-mechanism', definitionId: 'qingxiao.heart-lock.deepen', characterId: 1413 },
        { op: 'set-parameter', mechanism: '心识锁定伤害加深', parameter: '心识锁定层数', value: 3 },
      ]),
    );
    // Layers were filled by the Agent, but the condition is still unknown and excluded by default.
    const unknown = assertOk(service.calculate(role, 'heart'));
    assert.equal(unknown.revision, 2);
    assert.equal(unknown.expected, baseSummary.expected);
    assert.ok(unknown.issues.some(issue => issue.code === 'mechanism-condition'));
    const unknownRead = assertOk(service.read(role, 'heart'));
    assert.equal(unknownRead.mechanisms[0]?.condition.status, 'unknown');
    assert.equal(unknownRead.mechanisms[0]?.parameters.layers, 3);
    assert.equal(unknownRead.mechanisms[0]?.active, false);

    const assumedSaved = assertOk(
      service.batch(role, 'heart', 2, [
        {
          op: 'set-condition',
          instanceId: 'qingxiao.heart-lock.deepen:1413',
          status: 'assumed',
          basis: 'agent',
          statement: '推定：目标可能有3层心识锁定',
        },
      ]),
    );
    assert.equal(assumedSaved.revision, 3);
    assert.equal(assumedSaved.expected, baseSummary.expected);
    const assumedRead = assertOk(service.read(role, 'heart'));
    assert.equal(assumedRead.mechanisms[0]?.condition.status, 'assumed');
    assert.equal(assumedRead.mechanisms[0]?.condition.basis, 'agent');
    assert.match(assumedRead.mechanisms[0]?.condition.statement ?? '', /推定/);
    assert.equal(assumedRead.mechanisms[0]?.active, false);

    const assumed = assertOk(
      service.trial(role, 'heart', {
        assume: [
          {
            mechanism: '心识锁定伤害加深',
            character: 1413,
            statement: '假设目标当前有3层心识锁定',
            parameters: { 心识锁定层数: 3 },
          },
        ],
      }),
    );
    assert.equal(assumed.comparison.conclusion, 'same-rotation-gain');
    assert.equal(assumed.comparison.checks.duration.match, true);
    assert.equal(assumed.assessment.rankable, false);
    assert.ok(assumed.assessment.reasons.includes('assumption-only'));
    assert.ok((assumed.comparison.gain?.windowExpected ?? 0) > 0);
    assert.equal(assumed.affectedEntries?.length, 28); // 7 scoped hits × 4 rounds; near miss unchanged.
    assert.ok((assumed.affectedEntries ?? []).every(item => !item.entryId.endsWith('h7')));
    assert.equal(assertOk(service.calculate(role, 'heart')).expected, baseSummary.expected);
    assert.equal(assertOk(service.read(role, 'heart')).mechanisms[0]?.condition.status, 'assumed');

    const confirmed = service.batch(role, 'heart', 3, [
      {
        op: 'set-condition',
        instanceId: 'qingxiao.heart-lock.deepen:1413',
        status: 'confirmed',
        basis: 'player',
        statement: '玩家明确：目标当前有3层心识锁定',
      },
    ]);
    const confirmedSummary = assertOk(confirmed);
    assert.equal(confirmedSummary.revision, 4);
    assert.ok(confirmedSummary.expected > baseSummary.expected);
    assert.ok(
      Math.abs(confirmedSummary.expected - baseSummary.expected - (assumed.comparison.gain?.windowExpected ?? 0)) <
        0.05,
    );
    const confirmedRead = assertOk(service.read(role, 'heart'));
    assert.equal(confirmedRead.mechanisms[0]?.condition.status, 'confirmed');
    assert.equal(confirmedRead.mechanisms[0]?.active, true);

    const record = readRecord(combatDirectory(home), role.roleKey, 'heart');
    assert.ok(record);
    if (record) {
      const before = entriesByExpected(baseSnapshot as CombatSnapshot);
      const after = entriesByExpected(record.baseline);
      for (const [entryId, value] of Object.entries(after)) {
        const ratio = value / (before[entryId] ?? 1);
        if (entryId.endsWith('h7')) assert.ok(Math.abs(ratio - 1) < 1e-9, entryId);
        else assert.ok(Math.abs(ratio - 1.21) < 0.02, `${entryId} ${ratio}`);
      }
    }

    // A parameter edit after confirmation is not a new confirmation: stale state is excluded until reconfirmed.
    const edited = service.batch(role, 'heart', 4, [
      { op: 'set-parameter', mechanism: '心识锁定伤害加深', parameter: '心识锁定层数', value: 10 },
    ]);
    const editedSummary = assertOk(edited);
    assert.equal(editedSummary.expected, baseSummary.expected);
    assert.ok(editedSummary.issues.some(issue => issue.code === 'mechanism-stale'));
    const staleRead = assertOk(service.read(role, 'heart'));
    assert.equal(staleRead.mechanisms[0]?.condition.status, 'confirmed');
    assert.equal(staleRead.mechanisms[0]?.needsReconfirmation, true);
    assert.equal(staleRead.mechanisms[0]?.active, false);

    const reconfirmed = assertOk(
      service.batch(role, 'heart', 5, [
        {
          op: 'set-condition',
          instanceId: 'qingxiao.heart-lock.deepen:1413',
          status: 'confirmed',
          basis: 'player',
          statement: '玩家重新确认：目标当前有10层心识锁定',
        },
      ]),
    );
    assert.equal(reconfirmed.revision, 6);
    assert.ok(reconfirmed.expected > confirmedSummary.expected);
    const reopened = createCombatService({ home, nanoka: emptyNanoka });
    assert.equal(assertOk(reopened.calculate(role, 'heart')).expected, reconfirmed.expected);
    const reopenedRead = assertOk(reopened.read(role, 'heart'));
    assert.equal(reopenedRead.mechanisms[0]?.parameters.layers, 10);
    assert.equal(reopenedRead.mechanisms[0]?.condition.status, 'confirmed');
    assert.equal(reopenedRead.mechanisms[0]?.active, true);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('single-round parameter and hit-range overrides enter dependency audit, support reconfirmation and leave unrelated rules active', () => {
  const { home, role, service } = harness();
  try {
    assertOk(
      service.create(role, {
        id: 'rounds',
        name: '单轮覆盖',
        characters: team,
        rotation: twoRoundRotation(HEART_HIT_IDS),
      }),
    );
    const baseSummary = assertOk(service.calculate(role, 'rounds'));
    const initial = assertOk(
      service.batch(role, 'rounds', 1, [
        { op: 'add-mechanism', definitionId: 'qingxiao.heart-lock.deepen', characterId: 1413 },
        { op: 'add-mechanism', definitionId: 'qingxiao.tune-response.final-damage', characterId: 1413 },
        { op: 'set-parameter', mechanism: '心识锁定伤害加深', parameter: '心识锁定层数', value: 3 },
        {
          op: 'set-condition',
          instanceId: 'qingxiao.heart-lock.deepen:1413',
          status: 'confirmed',
          basis: 'player',
          statement: '玩家明确：全程3层心识锁定',
        },
        {
          op: 'set-condition',
          instanceId: 'qingxiao.tune-response.final-damage:1413',
          status: 'confirmed',
          basis: 'player',
          statement: '玩家明确：目标2层干涉响应、10点谐度破坏增幅',
        },
      ]),
    );
    const bothExpected = initial.expected;
    assert.ok(bothExpected > baseSummary.expected);
    const initialRead = assertOk(service.read(role, 'rounds'));
    assert.equal(
      initialRead.mechanisms.find(item => item.definitionId === 'qingxiao.tune-response.final-damage')?.active,
      true,
    );

    // Direct snapshot mutation mirrors independent acceptance: the old confirmation must not apply to the override.
    const record = readRecord(combatDirectory(home), role.roleKey, 'rounds');
    assert.ok(record);
    if (record) {
      const mutated = structuredClone(record.baseline);
      const round1 = mutated.plan?.rounds.find(item => item.id === 'round-1');
      assert.ok(round1);
      if (round1) {
        round1.mechanismOverrides = [{ instanceId: 'qingxiao.heart-lock.deepen:1413', parameters: { layers: 15 } }];
      }
      const staleReport = settle(mutated);
      assert.ok(
        staleReport.issues.some(
          item =>
            item.code === 'mechanism-stale' && item.detail.includes('round-1') && item.detail.includes('参数覆盖'),
        ),
      );
      assert.equal(staleReport.issues.filter(item => item.code === 'mechanism-stale').length, 1);
      assert.ok(staleReport.totals.expected < bothExpected);
      assert.ok(staleReport.totals.expected > baseSummary.expected);
    }

    const stale = assertOk(
      service.batch(role, 'rounds', 2, [
        {
          op: 'round',
          roundId: 'round-1',
          mechanismOverrides: [{ instanceId: 'qingxiao.heart-lock.deepen:1413', parameters: { layers: 15 } }],
        },
      ]),
    );
    assert.equal(stale.revision, 3);
    assert.ok(stale.issues.some(item => item.code === 'mechanism-stale' && item.detail.includes('round-1')));
    assert.ok(stale.expected < bothExpected);
    assert.ok(stale.expected > baseSummary.expected);
    const staleRead = assertOk(service.read(role, 'rounds'));
    const staleHeart = staleRead.mechanisms.find(item => item.definitionId === 'qingxiao.heart-lock.deepen');
    const staleTune = staleRead.mechanisms.find(item => item.definitionId === 'qingxiao.tune-response.final-damage');
    assert.equal(staleHeart?.condition.status, 'confirmed');
    assert.equal(staleHeart?.needsReconfirmation, true);
    assert.equal(staleHeart?.active, false);
    assert.ok(
      staleHeart?.changes.some(change => change.label.includes('round-1') && change.label.includes('参数覆盖')),
    );
    assert.equal(staleTune?.active, true);
    assert.equal(staleTune?.needsReconfirmation, false);

    const reconfirmed = assertOk(
      service.batch(role, 'rounds', 3, [
        {
          op: 'set-condition',
          instanceId: 'qingxiao.heart-lock.deepen:1413',
          status: 'confirmed',
          basis: 'player',
          statement: '玩家重新确认：第一轮15层，其余轮3层',
        },
      ]),
    );
    assert.equal(reconfirmed.revision, 4);
    assert.ok(reconfirmed.expected > bothExpected);
    const reconfirmedRead = assertOk(service.read(role, 'rounds'));
    assert.equal(
      reconfirmedRead.mechanisms.find(item => item.definitionId === 'qingxiao.heart-lock.deepen')?.active,
      true,
    );
    assert.equal(
      reconfirmedRead.mechanisms.find(item => item.definitionId === 'qingxiao.tune-response.final-damage')?.active,
      true,
    );

    const hitStale = assertOk(
      service.batch(role, 'rounds', 4, [
        {
          op: 'round',
          roundId: 'round-2',
          mechanismOverrides: [
            {
              instanceId: 'qingxiao.heart-lock.deepen:1413',
              hitIds: ['round-2::cycle-h0', 'round-2::cycle-h1'],
            },
          ],
        },
      ]),
    );
    assert.equal(hitStale.revision, 5);
    assert.ok(hitStale.issues.some(item => item.code === 'mechanism-stale' && item.detail.includes('round-2')));
    const hitStaleRead = assertOk(service.read(role, 'rounds'));
    const hitStaleHeart = hitStaleRead.mechanisms.find(item => item.definitionId === 'qingxiao.heart-lock.deepen');
    assert.equal(hitStaleHeart?.needsReconfirmation, true);
    assert.equal(hitStaleHeart?.active, false);
    assert.ok(
      hitStaleHeart?.changes.some(change => change.label.includes('round-2') && change.label.includes('命中覆盖')),
    );
    assert.equal(
      hitStaleRead.mechanisms.find(item => item.definitionId === 'qingxiao.tune-response.final-damage')?.active,
      true,
    );

    const final = assertOk(
      service.batch(role, 'rounds', 5, [
        {
          op: 'set-condition',
          instanceId: 'qingxiao.heart-lock.deepen:1413',
          status: 'confirmed',
          basis: 'player',
          statement: '玩家重新确认：第一轮15层，第二轮仅前两段',
        },
      ]),
    );
    assert.equal(final.revision, 6);
    const finalRead = assertOk(service.read(role, 'rounds'));
    assert.equal(finalRead.mechanisms.find(item => item.definitionId === 'qingxiao.heart-lock.deepen')?.active, true);
    const savedRecord = readRecord(combatDirectory(home), role.roleKey, 'rounds');
    assert.ok(savedRecord);
    if (savedRecord) {
      const offline = deserializeSnapshot(serializeSnapshot(savedRecord.baseline));
      assert.equal(offline.ok, true);
      if (offline.ok) assert.equal(settle(offline.snapshot).totals.expected, final.expected);
    }
    const reopened = createCombatService({ home, nanoka: emptyNanoka });
    assert.equal(assertOk(reopened.calculate(role, 'rounds')).expected, final.expected);
    const reopenedRead = assertOk(reopened.read(role, 'rounds'));
    assert.equal(
      reopenedRead.mechanisms.find(item => item.definitionId === 'qingxiao.heart-lock.deepen')?.active,
      true,
    );
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

function draftFromEditor(state: EditorState): CombatDraft {
  assert.ok(state.snapshot.plan);
  return {
    id: state.id,
    revision: state.revision,
    name: state.name,
    team,
    personalIds: [],
    plan: structuredClone(state.snapshot.plan),
    edits: [],
    trials: [],
  };
}

function confirmedEditor({ service, role }: ReturnType<typeof harness>) {
  assertOk(
    service.create(role, {
      id: 'ui',
      name: '面板过期',
      characters: team,
      rotation: twoRoundRotation(HEART_HIT_IDS),
    }),
  );
  const baseSummary = assertOk(service.calculate(role, 'ui'));
  const confirmed = assertOk(
    service.batch(role, 'ui', 1, [
      { op: 'add-mechanism', definitionId: 'qingxiao.heart-lock.deepen', characterId: 1413 },
      { op: 'set-parameter', mechanism: '心识锁定伤害加深', parameter: '心识锁定层数', value: 3 },
      {
        op: 'set-condition',
        instanceId: 'qingxiao.heart-lock.deepen:1413',
        status: 'confirmed',
        basis: 'player',
        statement: '玩家明确：全程3层心识锁定',
      },
    ]),
  );
  const opened = assertOk(service.editor(role, { action: 'open', id: 'ui' }));
  assert.equal(opened.mechanisms?.[0]?.active, true);
  return { baseSummary, confirmed, draft: draftFromEditor(opened) };
}

test('global edits require reconfirmation and abandoning a preview leaves the saved plan untouched', () => {
  const context = harness();
  const { home, role, service } = context;
  try {
    const { baseSummary, confirmed, draft: staleDraft } = confirmedEditor(context);
    staleDraft.edits.push({
      op: 'set-parameter',
      mechanism: '心识锁定伤害加深',
      parameter: '心识锁定层数',
      value: 4,
    });
    const stalePreview = assertOk(service.editor(role, { action: 'preview', draft: staleDraft }));
    assert.equal(stalePreview.report.totals.expected, baseSummary.expected);
    assert.equal(stalePreview.mechanisms?.[0]?.condition.status, 'confirmed');
    assert.match(stalePreview.mechanisms?.[0]?.condition.statement ?? '', /3层/);
    assert.equal(stalePreview.mechanisms?.[0]?.needsReconfirmation, true);
    assert.equal(stalePreview.mechanisms?.[0]?.active, false);
    assert.ok((stalePreview.mechanisms?.[0]?.changes ?? []).length > 0);

    // Abandoning the preview leaves the saved confirmation and result untouched.
    const before = readRecord(combatDirectory(home), role.roleKey, 'ui');
    const reopenedOriginal = assertOk(service.editor(role, { action: 'open', id: 'ui' }));
    assert.equal(reopenedOriginal.report.totals.expected, confirmed.expected);
    assert.equal(reopenedOriginal.mechanisms?.[0]?.active, true);
    assert.equal(reopenedOriginal.mechanisms?.[0]?.condition.statement, '玩家明确：全程3层心识锁定');
    const after = readRecord(combatDirectory(home), role.roleKey, 'ui');
    assert.deepEqual(after, before);

    staleDraft.edits.push({
      op: 'set-condition',
      instanceId: 'qingxiao.heart-lock.deepen:1413',
      status: 'confirmed',
      basis: 'player',
      statement: '玩家在面板重新确认当前触发、参数与覆盖条件',
    });
    const reconfirmedPreview = assertOk(service.editor(role, { action: 'preview', draft: staleDraft }));
    assert.equal(reconfirmedPreview.mechanisms?.[0]?.needsReconfirmation, false);
    assert.equal(reconfirmedPreview.mechanisms?.[0]?.active, true);
    assert.equal(reconfirmedPreview.mechanisms?.[0]?.condition.statement, '玩家在面板重新确认当前触发、参数与覆盖条件');
    assert.ok(reconfirmedPreview.report.totals.expected > confirmed.expected);
    const saved = assertOk(service.editor(role, { action: 'save', draft: staleDraft }));
    assert.equal(saved.revision, 3);
    const fresh = createCombatService({ home, nanoka: emptyNanoka });
    const reopened = assertOk(fresh.editor(role, { action: 'open', id: 'ui' }));
    assert.equal(reopened.report.totals.expected, reconfirmedPreview.report.totals.expected);
    assert.equal(reopened.mechanisms?.[0]?.active, true);
    assert.equal(reopened.mechanisms?.[0]?.parameters.layers, 4);
    assert.equal(reopened.mechanisms?.[0]?.condition.statement, '玩家在面板重新确认当前触发、参数与覆盖条件');

    // Saving an unconfirmed parameter change persists stale state and never counts the old confirmation.
    const staleSaveDraft = draftFromEditor(reopened);
    staleSaveDraft.edits.push({
      op: 'set-parameter',
      mechanism: '心识锁定伤害加深',
      parameter: '心识锁定层数',
      value: 5,
    });
    const staleSaved = assertOk(service.editor(role, { action: 'save', draft: staleSaveDraft }));
    assert.equal(staleSaved.report.totals.expected, baseSummary.expected);
    assert.equal(staleSaved.mechanisms?.[0]?.needsReconfirmation, true);
    assert.equal(staleSaved.mechanisms?.[0]?.active, false);
    const reopenedStale = assertOk(fresh.editor(role, { action: 'open', id: 'ui' }));
    assert.equal(reopenedStale.report.totals.expected, baseSummary.expected);
    assert.equal(reopenedStale.mechanisms?.[0]?.condition.status, 'confirmed');
    assert.equal(reopenedStale.mechanisms?.[0]?.needsReconfirmation, true);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('editor preview covers single-round overrides with stale state and reconfirmation applied to that round only', () => {
  const context = harness();
  const { home, role, service } = context;
  try {
    const { baseSummary, confirmed, draft } = confirmedEditor(context);
    const round1 = draft.plan.rounds.find(item => item.id === 'round-1');
    assert.ok(round1);
    round1.mechanismOverrides = [{ instanceId: 'qingxiao.heart-lock.deepen:1413', parameters: { layers: 15 } }];
    const stalePreview = assertOk(service.editor(role, { action: 'preview', draft }));
    assert.equal(stalePreview.report.totals.expected, baseSummary.expected);
    assert.equal(stalePreview.mechanisms?.[0]?.needsReconfirmation, true);
    assert.equal(stalePreview.mechanisms?.[0]?.active, false);
    assert.ok(stalePreview.mechanisms?.[0]?.changes.some(change => change.label.includes('round-1')));

    draft.edits.push({
      op: 'set-condition',
      instanceId: 'qingxiao.heart-lock.deepen:1413',
      status: 'confirmed',
      basis: 'player',
      statement: '玩家在面板重新确认第一轮覆盖条件',
    });
    const reconfirmedPreview = assertOk(service.editor(role, { action: 'preview', draft }));
    assert.equal(reconfirmedPreview.mechanisms?.[0]?.needsReconfirmation, false);
    assert.equal(reconfirmedPreview.mechanisms?.[0]?.active, true);
    assert.ok(reconfirmedPreview.report.totals.expected > confirmed.expected);
    assert.ok(
      (reconfirmedPreview.report.turns[0]?.summary.expected ?? 0) >
        (reconfirmedPreview.report.turns[1]?.summary.expected ?? 0),
    );
    const saved = assertOk(service.editor(role, { action: 'save', draft }));
    assert.equal(saved.revision, 3);
    const fresh = createCombatService({ home, nanoka: emptyNanoka });
    const reopened = assertOk(fresh.editor(role, { action: 'open', id: 'ui' }));
    assert.equal(reopened.report.totals.expected, reconfirmedPreview.report.totals.expected);
    assert.equal(reopened.mechanisms?.[0]?.active, true);
    assert.ok((reopened.report.turns[0]?.summary.expected ?? 0) > (reopened.report.turns[1]?.summary.expected ?? 0));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
