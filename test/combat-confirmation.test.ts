// Stage 8 follow-up: confirmed/assumed/unknown trigger and coverage conditions,
// explicit assumption trials and non-persistent plan validation.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createCombatService, roleKeyFor } from '../src/host/combat/service.ts';
import type { CombatRole } from '../src/host/combat/service.ts';
import { combatDirectory, readRecord } from '../src/host/combat/record-store.ts';
import { combatTool, guestKey } from '../src/host/tools/combat.ts';
import { toolText } from '../src/host/tools/common.ts';
import { deserializeSnapshot, serializeSnapshot } from '../src/host/combat/snapshot.ts';
import { settle } from '../src/host/combat/index.ts';
import type { CombatSnapshot } from '../src/shared/combat/contracts.ts';
import type { NanokaLookup } from '../src/host/combat/nanoka-read.ts';

const text = toolText('zh');
const emptyNanoka: NanokaLookup = {
  character: () => undefined,
  weapon: () => undefined,
  sonata: () => undefined,
};
const team = [1413, 1211, 1209];
const HEART_LOCK_SCOPE = [
  '1413080010',
  '1413080020',
  '1413081010',
  '1413081020',
  '1413082010',
  '1413083010',
  '1413083030',
];
// All seven are inside both Qingxiao basic-attack rules; the near miss is outside heart-lock scope.
const HEART_HIT_IDS = [...HEART_LOCK_SCOPE, '1413050010'];

function rotation(hits: string[]) {
  const part = (durationSeconds: number) => ({
    durationSeconds,
    hits: hits.map((damageId, i) => ({ id: `h${i}`, step: '普攻', ownerId: 1413, damageId, hits: 1 })),
  });
  return { opener: part(30), cycle: { ...part(25), repeat: 3 } };
}

function twoRoundRotation(hits: string[]) {
  return {
    cycle: {
      durationSeconds: 25,
      repeat: 2,
      hits: hits.map((damageId, i) => ({ id: `h${i}`, step: '普攻', ownerId: 1413, damageId, hits: 1 })),
    },
  };
}

function harness() {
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

function planFiles(home: string, roleKey: string): string[] {
  const directory = join(combatDirectory(home), roleKey);
  if (!existsSync(directory)) return [];
  return readdirSync(directory).filter(name => name.endsWith('.json'));
}

function assertOk<T>(result: { ok: true; value: T } | { ok: false; issues: { path: string; detail: string }[] }) {
  assert.equal(result.ok, true, result.ok ? '' : result.issues.map(item => `${item.path}: ${item.detail}`).join('; '));
  if (!result.ok) throw new Error('unreachable');
  return result.value;
}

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

test('editor preview reports stale global and single-round changes, supports reconfirm, and abandonment or unconfirmed saves stay excluded', () => {
  const { home, role, service } = harness();
  try {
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
    const baseDraft = {
      id: 'ui',
      revision: opened.revision,
      name: opened.name,
      team,
      personalIds: [] as number[],
      plan: structuredClone(opened.snapshot.plan!),
      edits: [] as import('../src/shared/combat/service.ts').PlanEdit[],
      trials: [],
    };
    const staleDraft = structuredClone(baseDraft);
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
    const staleSaveDraft = structuredClone(baseDraft);
    staleSaveDraft.revision = reopened.revision;
    staleSaveDraft.plan = structuredClone(reopened.snapshot.plan!);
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
  const { home, role, service } = harness();
  try {
    assertOk(
      service.create(role, {
        id: 'ui-round',
        name: '面板单轮过期',
        characters: team,
        rotation: twoRoundRotation(HEART_HIT_IDS),
      }),
    );
    const baseSummary = assertOk(service.calculate(role, 'ui-round'));
    const confirmed = assertOk(
      service.batch(role, 'ui-round', 1, [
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
    const opened = assertOk(service.editor(role, { action: 'open', id: 'ui-round' }));
    const draft = {
      id: 'ui-round',
      revision: opened.revision,
      name: opened.name,
      team,
      personalIds: [] as number[],
      plan: structuredClone(opened.snapshot.plan!),
      edits: [] as import('../src/shared/combat/service.ts').PlanEdit[],
      trials: [],
    };
    const round1 = draft.plan.rounds.find(item => item.id === 'round-1');
    assert.ok(round1);
    if (!round1) return;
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
    const reopened = assertOk(fresh.editor(role, { action: 'open', id: 'ui-round' }));
    assert.equal(reopened.report.totals.expected, reconfirmedPreview.report.totals.expected);
    assert.equal(reopened.mechanisms?.[0]?.active, true);
    assert.ok((reopened.report.turns[0]?.summary.expected ?? 0) > (reopened.report.turns[1]?.summary.expected ?? 0));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('preflight validation leaves no draft, locates input errors, applies edits atomically and saves once', () => {
  const { home, role, service } = harness();
  try {
    const input = {
      characters: team,
      rotation: rotation(HEART_LOCK_SCOPE),
      name: '预检方案',
    };
    const before = planFiles(home, role.roleKey);
    assert.deepEqual(before, []);
    const preview = assertOk(service.validate(role, input));
    assert.equal(preview.summary.expected, assertOk(service.validate(role, input)).summary.expected);
    assert.equal(preview.plan.revision, 0);
    assert.ok(preview.summary.expected > 0);
    assert.deepEqual(planFiles(home, role.roleKey), []);

    // Invalid base input returns the input path and still writes nothing.
    const invalidBase = service.validate(role, {
      ...input,
      rotation: {
        opener: { durationSeconds: 30, hits: [{ id: 'bad', ownerId: 1413, damageId: 'missing' }] },
        cycle: { durationSeconds: 25, repeat: 0, hits: [] },
      },
    });
    assert.equal(invalidBase.ok, false);
    if (!invalidBase.ok) {
      assert.ok(
        invalidBase.issues.some(issue => issue.path.startsWith('rotation.cycle')),
        JSON.stringify(invalidBase.issues),
      );
    }
    assert.deepEqual(planFiles(home, role.roleKey), []);

    const confirmedEdits = [
      { op: 'add-mechanism', definitionId: 'qingxiao.illusion-basic.multiplier', characterId: 1413 },
      {
        op: 'select-entries',
        instanceId: 'qingxiao.illusion-basic.multiplier:1413',
        entryIds: ['round-1::open-h0'],
      },
      {
        op: 'set-condition',
        instanceId: 'qingxiao.illusion-basic.multiplier:1413',
        status: 'confirmed',
        basis: 'player',
        statement: '玩家明确：仅第一轮第一段享受倍率提升',
      },
    ];
    const previewWithEdits = assertOk(service.validate(role, { ...input, id: 'once', edits: confirmedEdits }));
    assert.ok(previewWithEdits.summary.expected > preview.summary.expected);
    assert.equal(previewWithEdits.plan.mechanisms[0]?.condition.status, 'confirmed');
    assert.equal(previewWithEdits.plan.mechanisms[0]?.active, true);
    assert.deepEqual(planFiles(home, role.roleKey), []);

    // Invalid edit batch fails with edits[i] paths and writes nothing.
    const failedCreate = service.create(role, {
      ...input,
      id: 'bad-edit',
      edits: [
        confirmedEdits[0],
        {
          op: 'set-condition',
          instanceId: 'qingxiao.illusion-basic.multiplier:1413',
          status: 'confirmed',
          basis: 'agent',
          statement: 'not player',
        },
      ],
    });
    assert.equal(failedCreate.ok, false);
    if (!failedCreate.ok) {
      assert.ok(
        failedCreate.issues.some(issue => issue.path.startsWith('edits[1]')),
        JSON.stringify(failedCreate.issues),
      );
    }
    assert.deepEqual(planFiles(home, role.roleKey), []);

    const created = assertOk(service.create(role, { ...input, id: 'once', edits: confirmedEdits }));
    assert.equal(created.revision, 1);
    assert.equal(created.mechanisms[0]?.condition.status, 'confirmed');
    const files = planFiles(home, role.roleKey);
    assert.deepEqual(files, ['once.json']);
    const duplicate = service.create(role, { ...input, id: 'once', edits: confirmedEdits });
    assert.equal(duplicate.ok, false);
    if (!duplicate.ok) assert.equal(duplicate.code, 'conflict');
    assert.deepEqual(planFiles(home, role.roleKey), ['once.json']);
    const createdSummary = assertOk(service.calculate(role, 'once'));
    assert.equal(createdSummary.expected, previewWithEdits.summary.expected);
    const reopened = createCombatService({ home, nanoka: emptyNanoka });
    assert.equal(assertOk(reopened.calculate(role, 'once')).expected, previewWithEdits.summary.expected);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('wuwa_combat validate preflights without files, trial.assume explains counts and candidates stay inert', async () => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-confirmation-tool-'));
  try {
    const credentials = {
      async readRecord() {
        return undefined;
      },
      async modifyRecord() {
        throw new Error('unexpected write');
      },
      async deleteRecord() {
        throw new Error('unexpected delete');
      },
    };
    const tool = combatTool(credentials, text, { home, nanoka: emptyNanoka });
    const exec = { signal: new AbortController().signal };
    const guestRoleKey = guestKey;
    assert.deepEqual(planFiles(home, guestRoleKey), []);

    const validated = await tool.execute(
      { action: 'validate', characters: team, name: '工具预检', rotation: rotation(HEART_LOCK_SCOPE) },
      exec,
    );
    assert.equal(validated.ok, true);
    assert.equal((validated as { summary: { expected: number } }).summary.expected > 0, true);
    assert.equal(planFiles(home, guestRoleKey).length, 0);

    const bad = await tool.execute(
      {
        action: 'validate',
        characters: team,
        rotation: {
          opener: { durationSeconds: 30, hits: [{ id: 'bad', ownerId: 1413 }] },
          cycle: { durationSeconds: 25, repeat: 1, hits: [] },
        },
      },
      exec,
    );
    assert.equal(bad.ok, false);
    const badIssues = (bad as { detail: { issues: { path: string; detail: string }[] } }).detail.issues;
    assert.ok(
      badIssues.some(issue => issue.path.includes('rotation')),
      JSON.stringify(bad),
    );
    assert.equal(planFiles(home, guestRoleKey).length, 0);

    const edits = [
      { op: 'add-mechanism', definitionId: 'qingxiao.heart-lock.deepen', characterId: 1413 },
      { op: 'set-parameter', mechanism: '心识锁定伤害加深', parameter: '心识锁定层数', value: 3 },
    ];
    const made = await tool.execute(
      {
        action: 'create',
        planId: 'assumed-plan',
        characters: team,
        rotation: rotation(HEART_LOCK_SCOPE),
        edits,
      },
      exec,
    );
    assert.equal(made.ok, true);
    assert.equal(planFiles(home, guestRoleKey).length, 1);
    const baseExpected = (await tool.execute({ action: 'calculate', planId: 'assumed-plan' }, exec)).summary as {
      expected: number;
      revision: number;
    };
    assert.equal(baseExpected.revision, 1);

    const trial = await tool.execute(
      {
        action: 'trial',
        planId: 'assumed-plan',
        trial: {
          assume: [
            {
              mechanism: '心识锁定伤害加深',
              character: 1413,
              statement: '假设目标当前有3层心识锁定',
              parameters: { 心识锁定层数: 3 },
            },
          ],
        },
      },
      exec,
    );
    assert.equal(trial.ok, true);
    const trialValue = trial as {
      comparison: { comparable: boolean };
      assumptions: unknown[];
      affectedEntries: unknown[];
    };
    assert.equal(trialValue.comparison.comparable, true);
    assert.equal(trialValue.assumptions.length, 1);
    assert.equal(trialValue.affectedEntries.length, 28);
    const afterTrial = (await tool.execute({ action: 'calculate', planId: 'assumed-plan' }, exec)).summary as {
      expected: number;
      revision: number;
    };
    assert.equal(afterTrial.expected, baseExpected.expected);
    assert.equal(afterTrial.revision, 1);
    const read = await tool.execute({ action: 'read', planId: 'assumed-plan' }, exec);
    assert.equal(read.ok, true);
    const mechanism = (read.plan as { mechanisms: { condition: { status: string }; active: boolean }[] }).mechanisms[0];
    assert.equal(mechanism?.condition.status, 'unknown');
    assert.equal(mechanism?.active, false);

    // Unreviewed candidate rules cannot take effect through trial.assume.
    const service = createCombatService({ home, nanoka: emptyNanoka });
    const guestRole: CombatRole = { roleKey: guestRoleKey, roleName: '', rows: [] };
    const candidate = assertOk(
      service.candidate(
        guestRole,
        'assumed-plan',
        1,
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
    assert.equal(candidate.revision, 2);
    assert.equal(candidate.expected, baseExpected.expected);
    const rejectedTrial = service.trial(guestRole, 'assumed-plan', {
      assume: [{ mechanism: 'test.unreviewed.candidate', character: 1413, statement: '假设候选生效' }],
    });
    assert.equal(rejectedTrial.ok, false);
    if (!rejectedTrial.ok) {
      assert.ok(rejectedTrial.issues.some(issue => issue.code === 'mechanism-candidate'));
    }
    const candidateRead = assertOk(service.read(guestRole, 'assumed-plan'));
    assert.equal(candidateRead.revision, 2);
    const candidateView = candidateRead.mechanisms.find(item => item.definitionId === 'test.unreviewed.candidate');
    assert.equal(candidateView?.condition.status, 'unknown');
    assert.equal(candidateView?.active, false);
    assert.equal(assertOk(service.calculate(guestRole, 'assumed-plan')).expected, baseExpected.expected);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('wuwa_combat cannot self-confirm conditions; assumed stays inert and trusted service confirmation still counts', async () => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-confirmation-tool-confirm-'));
  try {
    const credentials = {
      async readRecord() {
        return undefined;
      },
      async modifyRecord() {
        throw new Error('unexpected write');
      },
      async deleteRecord() {
        throw new Error('unexpected delete');
      },
    };
    const tool = combatTool(credentials, text, { home, nanoka: emptyNanoka });
    const exec = { signal: new AbortController().signal };
    const role: CombatRole = { roleKey: guestKey, roleName: '', rows: [] };
    const created = await tool.execute(
      {
        action: 'create',
        planId: 'tool-confirm',
        characters: team,
        rotation: twoRoundRotation(HEART_LOCK_SCOPE),
        edits: [
          { op: 'add-mechanism', definitionId: 'qingxiao.heart-lock.deepen', characterId: 1413 },
          { op: 'set-parameter', mechanism: '心识锁定伤害加深', parameter: '心识锁定层数', value: 3 },
        ],
      },
      exec,
    );
    assert.equal(created.ok, true);
    const base = (await tool.execute({ action: 'calculate', planId: 'tool-confirm' }, exec)).summary as {
      expected: number;
      revision: number;
    };
    assert.equal(base.revision, 1);

    const denied = await tool.execute(
      {
        action: 'batch',
        planId: 'tool-confirm',
        revision: 1,
        edits: [
          {
            op: 'set-condition',
            instanceId: 'qingxiao.heart-lock.deepen:1413',
            status: 'confirmed',
            basis: 'player',
            statement: 'Agent 推定：目标当前有3层心识锁定',
          },
        ],
      },
      exec,
    );
    assert.equal(denied.ok, false);
    assert.equal((denied as { code: string }).code, 'mechanism-condition');
    assert.ok((denied as { notices: string[] }).notices.some(notice => /assumed|面板/.test(notice)));
    assert.ok(
      (denied as { detail: { issues: { path: string }[] } }).detail.issues.some(issue => issue.path === 'edits[0]'),
    );
    const stillUnknown = await tool.execute({ action: 'read', planId: 'tool-confirm' }, exec);
    const unknownViews = (
      stillUnknown as { plan: { mechanisms: { condition: { status: string }; active: boolean }[] } }
    ).plan.mechanisms;
    assert.equal(unknownViews[0]?.condition.status, 'unknown');
    assert.equal(unknownViews[0]?.active, false);
    const afterDenied = (await tool.execute({ action: 'calculate', planId: 'tool-confirm' }, exec)).summary as {
      expected: number;
      revision: number;
    };
    assert.equal(afterDenied.expected, base.expected);
    assert.equal(afterDenied.revision, 1);

    // The Agent cannot forge a player-kept assumption either.
    const deniedPlayerAssumption = await tool.execute(
      {
        action: 'batch',
        planId: 'tool-confirm',
        revision: 1,
        edits: [
          {
            op: 'set-condition',
            instanceId: 'qingxiao.heart-lock.deepen:1413',
            status: 'assumed',
            basis: 'player',
            statement: '冒充玩家推定：目标当前有 3 层心识锁定',
          },
        ],
      },
      exec,
    );
    assert.equal(deniedPlayerAssumption.ok, false);
    assert.equal((deniedPlayerAssumption as { code: string }).code, 'mechanism-condition');
    const afterAssumptionDenied = (await tool.execute({ action: 'read', planId: 'tool-confirm' }, exec)) as {
      plan: { revision: number; mechanisms: { condition: { status: string }; active: boolean }[] };
    };
    assert.equal(afterAssumptionDenied.plan.mechanisms[0]?.condition.status, 'unknown');
    assert.equal(afterAssumptionDenied.plan.mechanisms[0]?.active, false);
    const afterAssumptionDeniedSummary = (await tool.execute({ action: 'calculate', planId: 'tool-confirm' }, exec))
      .summary as { expected: number; revision: number };
    assert.equal(afterAssumptionDeniedSummary.expected, base.expected);
    assert.equal(afterAssumptionDeniedSummary.revision, 1);

    const confirmedEdits = [
      { op: 'add-mechanism', definitionId: 'qingxiao.heart-lock.deepen', characterId: 1413 },
      {
        op: 'set-condition',
        instanceId: 'qingxiao.heart-lock.deepen:1413',
        status: 'confirmed',
        basis: 'player',
        statement: 'Agent 推定：目标当前有3层心识锁定',
      },
    ];
    const refusedValidate = await tool.execute(
      {
        action: 'validate',
        characters: team,
        rotation: twoRoundRotation(HEART_LOCK_SCOPE),
        edits: confirmedEdits,
      },
      exec,
    );
    assert.equal(refusedValidate.ok, false);
    assert.ok(
      (refusedValidate as { detail: { issues: { path: string }[] } }).detail.issues.some(
        issue => issue.path === 'edits[1]',
      ),
    );
    const refusedCreate = await tool.execute(
      {
        action: 'create',
        planId: 'self-confirmed',
        characters: team,
        rotation: twoRoundRotation(HEART_LOCK_SCOPE),
        edits: confirmedEdits,
      },
      exec,
    );
    assert.equal(refusedCreate.ok, false);
    assert.deepEqual(planFiles(home, guestKey), ['tool-confirm.json']);

    const assumed = await tool.execute(
      {
        action: 'batch',
        planId: 'tool-confirm',
        revision: 1,
        edits: [
          {
            op: 'set-condition',
            instanceId: 'qingxiao.heart-lock.deepen:1413',
            status: 'assumed',
            basis: 'agent',
            statement: '推定：目标当前有3层心识锁定',
          },
        ],
      },
      exec,
    );
    const assumedSummary = assumed as { ok: boolean; summary: { expected: number; revision: number } };
    assert.equal(assumedSummary.ok, true);
    assert.equal(assumedSummary.summary.revision, 2);
    assert.equal(assumedSummary.summary.expected, base.expected);
    const assumedRead = await tool.execute({ action: 'read', planId: 'tool-confirm' }, exec);
    const assumedViews = (
      assumedRead as { plan: { mechanisms: { condition: { status: string; basis: string }; active: boolean }[] } }
    ).plan.mechanisms;
    assert.equal(assumedViews[0]?.condition.status, 'assumed');
    assert.equal(assumedViews[0]?.condition.basis, 'agent');
    assert.equal(assumedViews[0]?.active, false);

    // Direct service (and the Web editor, covered above) is still trusted to record player confirmation.
    const service = createCombatService({ home, nanoka: emptyNanoka, now: () => new Date('2026-12-15T00:00:00.000Z') });
    const confirmed = assertOk(
      service.batch(role, 'tool-confirm', 2, [
        {
          op: 'set-condition',
          instanceId: 'qingxiao.heart-lock.deepen:1413',
          status: 'confirmed',
          basis: 'player',
          statement: '玩家明确：目标当前有3层心识锁定',
        },
      ]),
    );
    assert.equal(confirmed.revision, 3);
    assert.ok(confirmed.expected > base.expected);
    const confirmedRead = assertOk(service.read(role, 'tool-confirm'));
    assert.equal(confirmedRead.mechanisms[0]?.condition.status, 'confirmed');
    assert.equal(confirmedRead.mechanisms[0]?.condition.basis, 'player');
    assert.equal(confirmedRead.mechanisms[0]?.active, true);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('wuwa_combat cannot hand-fill catalog mechanism effects to bypass unknown conditions; trusted service still accepts player effects', async () => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-confirmation-tool-effects-'));
  try {
    const credentials = {
      async readRecord() {
        return undefined;
      },
      async modifyRecord() {
        throw new Error('unexpected write');
      },
      async deleteRecord() {
        throw new Error('unexpected delete');
      },
    };
    const tool = combatTool(credentials, text, { home, nanoka: emptyNanoka });
    const exec = { signal: new AbortController().signal };
    const role: CombatRole = { roleKey: guestKey, roleName: '', rows: [] };
    const rotation = {
      cycle: {
        durationSeconds: 25,
        repeat: 2,
        hits: [{ id: 'd', step: '普攻', ownerId: 1211, damageId: '1211001001', hits: 1 }],
      },
    };
    const mimic = {
      id: 'moning-mimic',
      label: '莫宁干涉标记手填',
      kind: 'damageBonus',
      value: 25,
      unit: 'percent',
      scope: { kind: 'global' },
      source: { kind: 'manual' },
    };
    const refusedValidate = await tool.execute(
      { action: 'validate', characters: team, rotation, effects: [mimic] },
      exec,
    );
    assert.equal(refusedValidate.ok, false);
    assert.ok(
      (refusedValidate as { detail: { issues: { path: string }[] } }).detail.issues.some(
        issue => issue.path === 'effects[0].kind',
      ),
    );
    const refusedCreate = await tool.execute(
      { action: 'create', planId: 'effect-bypass', characters: team, rotation, effects: [mimic] },
      exec,
    );
    assert.equal(refusedCreate.ok, false);
    assert.deepEqual(planFiles(home, guestKey), []);

    // The trusted service (used by the Web editor and tests) still accepts declared player effects.
    const service = createCombatService({ home, nanoka: emptyNanoka, now: () => new Date('2026-12-15T00:00:00.000Z') });
    assertOk(
      service.create(role, {
        id: 'trusted-effect',
        name: '玩家手填效果',
        characters: team,
        rotation,
        effects: [mimic as never],
      }),
    );
    const trustedExpected = assertOk(service.calculate(role, 'trusted-effect')).expected;
    assert.ok(trustedExpected > 0);

    // The mechanism route through the tool stays unknown/unconfirmed and therefore excluded.
    const made = await tool.execute(
      {
        action: 'create',
        planId: 'mechanism-unconfirmed',
        characters: team,
        rotation,
        edits: [
          { op: 'add-mechanism', definitionId: 'moning.interference-mark.team-damage', characterId: 1209 },
          { op: 'set-parameter', mechanism: '干涉标记队伤提升', parameter: '共鸣效率', value: 200 },
        ],
      },
      exec,
    );
    assert.equal(made.ok, true);
    const unconfirmed = (await tool.execute({ action: 'calculate', planId: 'mechanism-unconfirmed' }, exec))
      .summary as { expected: number; issues: { code: string }[] };
    assert.ok(unconfirmed.expected < trustedExpected);
    assert.ok(unconfirmed.issues.some(issue => issue.code === 'mechanism-condition'));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
