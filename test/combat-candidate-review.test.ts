// Stage 8.4: Web candidate review contract over the existing candidate service and save path.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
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
import { combatTool, guestKey } from '../src/host/tools/combat.ts';
import { toolText } from '../src/host/tools/common.ts';
import { createMechanismCandidate } from '../src/host/combat/index.ts';
import { supportedOperation } from '../src/shared/combat/mechanics.ts';

const emptyNanoka: NanokaLookup = {
  character: () => undefined,
  weapon: () => undefined,
  sonata: () => undefined,
};
const REAL_FIXTURE = JSON.parse(readFileSync(new URL('./combat-moves-real-3.8-zh.json', import.meta.url), 'utf8')) as {
  Qingxiao: { id: number; name: string; version: string; lang: string; fetchedAt: string; data: unknown };
  Daniya: { id: number; name: string; version: string; lang: string; fetchedAt: string; data: unknown };
};
const fixtureNanoka: NanokaLookup = {
  character(id) {
    if (id === 1413) return REAL_FIXTURE.Qingxiao;
    if (id === 1211) return REAL_FIXTURE.Daniya;
    return undefined;
  },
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
  const home = mkdtempSync(join(tmpdir(), `wuwa-candidates-${label}-`));
  const role: CombatRole = {
    roleKey: roleKeyFor(['tests', 'candidates', label]),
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

function candidateInput(): CandidateInput {
  return {
    declaration: {
      id: 'test.candidate.review',
      version: '1.2.0',
      name: '待复核的普攻加成',
      aliases: ['候选加成'],
      kind: 'inherent-skill',
      characterIds: [1413],
      scope: { characterIds: [1413], damageIds: ['1413080010'] },
      operations: [
        {
          id: 'bonus',
          kind: 'damageEffect',
          effectKind: 'damageBonus',
          amount: { formula: 'constant', value: 10 },
        },
      ],
      family: 'test.candidate.review',
    },
    nanoka: {
      version: '3.8',
      lang: 'zh',
      ref: 'character/1413',
      quote: '普攻伤害加成10%。',
      damageIds: ['1413080010'],
    },
  };
}

function basePlan(service: ReturnType<typeof createCombatService>, role: CombatRole, id: string) {
  assertOk(
    service.create(role, {
      id,
      name: '候选复核',
      characters: team,
      rotation: { cycle: { durationSeconds: 25, repeat: 2, hits: HITS } },
    }),
  );
  const added = assertOk(service.candidate(role, id, 1, candidateInput(), 1413));
  assert.equal(added.revision, 2);
  return added;
}

function offlineExpected(home: string, roleKey: string, id: string): number {
  const record = readRecord(combatDirectory(home), roleKey, id);
  assert.ok(record?.baseline);
  const restored = deserializeSnapshot(serializeSnapshot(record.baseline));
  assert.equal(restored.ok, true);
  if (!restored.ok) throw new Error('unreachable');
  return settle(restored.snapshot).totals.expected;
}

test('candidate Web contract shows quote, version, status and blockers; accepting saves through the draft without counting', () => {
  const { home, role, service } = harness('accept');
  try {
    basePlan(service, role, 'accept');
    const opened = assertOk(service.editor(role, { action: 'open', id: 'accept' }));
    near(opened.report.totals.expected, 27523.66);
    const candidate = opened.candidates?.find(item => item.definitionId === 'test.candidate.review');
    assert.ok(candidate);
    assert.equal(candidate?.definitionVersion, '1.2.0');
    assert.equal(candidate?.verification, 'candidate');
    assert.equal(candidate?.evidence.version, '3.8');
    assert.equal(candidate?.evidence.quote, '普攻伤害加成10%。');
    assert.equal(candidate?.evidenceReadable, '普攻伤害加成10%。');
    assert.deepEqual(
      candidate?.blockers.map(blocker => blocker.code),
      ['unreviewed'],
    );
    const pending = opened.pending?.find(item => item.definitionId === 'test.candidate.review');
    assert.ok(pending);
    assert.equal(pending?.verification, 'candidate');
    assert.equal(pending?.estimate, undefined);
    assert.ok(pending?.gaps.some(gap => gap.kind === 'verification'));

    // Unreviewed candidates cannot be trial-assumed or counted.
    const draft = openDraft(opened);
    const bytesBefore = recordBytes(home, role.roleKey, 'accept');
    const blocked = assertOk(
      service.editor(role, {
        action: 'preview',
        draft,
        assume: [
          {
            mechanism: 'test.candidate.review:1413',
            character: 1413,
            statement: '假设候选生效',
          },
        ],
      }),
    );
    assert.equal(blocked.gainPreview?.comparable, false);
    assert.equal(blocked.gainPreview?.reason, 'assumption-rejected');
    assert.ok(blocked.gainPreview?.gaps.some(gap => gap.code === 'mechanism-candidate'));
    assert.equal(recordBytes(home, role.roleKey, 'accept'), bytesBefore);

    // The panel review action is a normal draft edit and saves as one revision.
    draft.edits.push({
      op: 'review',
      instanceId: 'test.candidate.review:1413',
      reviewer: '玩家',
      accept: true,
      notes: '原文与 10% 数值一致，接受规则定义',
    });
    const preview = assertOk(service.editor(role, { action: 'preview', draft }));
    assert.equal(
      preview.candidates?.some(item => item.definitionId === 'test.candidate.review'),
      false,
    );
    const acceptedPending = preview.pending?.find(item => item.definitionId === 'test.candidate.review');
    assert.ok(acceptedPending);
    assert.equal(acceptedPending?.verification, 'verified');
    assert.equal(acceptedPending?.status, 'unknown');
    assert.equal(acceptedPending?.condition.status, 'unknown');
    near(preview.report.totals.expected, 27523.66);
    const saved = assertOk(service.editor(role, { action: 'save', draft }));
    assert.equal(saved.revision, 3);
    near(saved.report.totals.expected, 27523.66);
    const stored = readRecord(combatDirectory(home), role.roleKey, 'accept');
    const definition = stored?.baseline.mechanisms?.definitions.find(item => item.id === 'test.candidate.review');
    assert.equal(definition?.verification, 'verified');
    assert.equal(definition?.review?.reviewer, '玩家');
    assert.equal(definition?.review?.notes, '原文与 10% 数值一致，接受规则定义');
    const instance = stored?.baseline.mechanisms?.instances.find(item => item.id === 'test.candidate.review:1413');
    assert.equal(instance?.verification, 'verified');
    assert.equal(instance?.condition?.status, 'unknown');
    near(offlineExpected(home, role.roleKey, 'accept'), 27523.66);
    const reopened = assertOk(service.editor(role, { action: 'open', id: 'accept' }));
    assert.equal(
      reopened.candidates?.some(item => item.definitionId === 'test.candidate.review'),
      false,
    );
    assert.equal(reopened.pending?.find(item => item.definitionId === 'test.candidate.review')?.status, 'unknown');
    assert.equal(reopened.mechanisms?.find(item => item.definitionId === 'test.candidate.review')?.active, false);

    // Accepting reviews the rule only; the Agent still cannot mark the condition as player-confirmed.
    const guarded = service.batch(role, 'accept', 3, [
      {
        op: 'set-condition',
        instanceId: 'test.candidate.review:1413',
        status: 'confirmed',
        basis: 'agent',
        statement: '冒充确认',
      },
    ]);
    assert.equal(guarded.ok, false);
    near(assertOk(service.calculate(role, 'accept')).expected, 27523.66);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('the tool candidate path keeps a versioned candidate inert until the panel accepts and saves it, then rejects another', async () => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-tool-candidate-'));
  try {
    const role: CombatRole = {
      roleKey: guestKey,
      roleName: '玩家',
      rows: [],
      rosterAt: new Date(1_000).toISOString(),
    };
    const service = createCombatService({
      home,
      nanoka: fixtureNanoka,
      now: () => new Date('2026-12-15T00:00:00.000Z'),
    });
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
      toolText('zh'),
      { home, nanoka: fixtureNanoka },
    );
    const exec = { signal: new AbortController().signal };
    const made = await tool.execute(
      {
        action: 'create',
        planId: 'tool-candidate',
        name: '候选闭环',
        characters: team,
        rotation: { cycle: { durationSeconds: 25, repeat: 2, hits: HITS } },
      },
      exec,
    );
    assert.equal(made.ok, true, made.ok ? '' : JSON.stringify(made));
    const planFile = join(combatDirectory(home), role.roleKey, 'tool-candidate.json');
    const bytesBefore = readFileSync(planFile, 'utf8');
    const baseline = offlineExpected(home, role.roleKey, 'tool-candidate');
    near(baseline, 27523.66);

    const baseInput = candidateInput();
    const wrongVersion = await tool.execute(
      {
        action: 'candidate',
        planId: 'tool-candidate',
        revision: 1,
        candidate: { ...baseInput, nanoka: { ...baseInput.nanoka, version: '3.9' } },
      },
      exec,
    );
    assert.equal(wrongVersion.ok, false);
    const badDamageId = await tool.execute(
      {
        action: 'candidate',
        planId: 'tool-candidate',
        revision: 1,
        candidate: {
          ...baseInput,
          declaration: {
            ...baseInput.declaration,
            scope: { characterIds: [1413], damageIds: ['1211999999'] },
          },
          nanoka: { ...baseInput.nanoka, damageIds: ['1211999999'] },
        },
      },
      exec,
    );
    assert.equal(badDamageId.ok, false);
    assert.equal(readFileSync(planFile, 'utf8'), bytesBefore);

    const created = await tool.execute(
      { action: 'candidate', planId: 'tool-candidate', revision: 1, candidate: baseInput },
      exec,
    );
    assert.equal(created.ok, true, created.ok ? '' : JSON.stringify(created));
    assert.equal((created.summary as { revision: number }).revision, 2);
    assert.ok(created.notices.some(notice => /do not change damage until they are reviewed/.test(notice)));
    assert.equal(offlineExpected(home, role.roleKey, 'tool-candidate'), baseline);

    const readBack = await tool.execute({ action: 'read', planId: 'tool-candidate' }, exec);
    assert.equal(readBack.ok, true);
    const readPlan = readBack.plan as {
      revision: number;
      candidates?: {
        definitionId: string;
        definitionVersion: string;
        verification: string;
        condition: { status: string };
        active: boolean;
        evidence: { version: string; lang: string; quote: string; refs: string[] };
        blockers: { code: string }[];
      }[];
      mechanisms?: { definitionId: string; verification: string; condition: { status: string }; active: boolean }[];
    };
    assert.equal(readPlan.revision, 2);
    const candidateView = readPlan.candidates?.find(item => item.definitionId === 'test.candidate.review');
    assert.ok(candidateView);
    assert.equal(candidateView?.verification, 'candidate');
    assert.equal(candidateView?.condition.status, 'unknown');
    assert.equal(candidateView?.active, false);
    assert.equal(candidateView?.evidence.version, '3.8');
    assert.equal(candidateView?.evidence.lang, 'zh');
    assert.equal(candidateView?.evidence.quote, '普攻伤害加成10%。');
    assert.ok(candidateView?.evidence.refs.includes('skill.damage/1413080010'));
    assert.deepEqual(
      candidateView?.blockers.map(blocker => blocker.code),
      ['unreviewed'],
    );
    const candidateMechanism = readPlan.mechanisms?.find(item => item.definitionId === 'test.candidate.review');
    assert.equal(candidateMechanism?.verification, 'candidate');
    assert.equal(candidateMechanism?.condition.status, 'unknown');
    assert.equal(candidateMechanism?.active, false);

    const assumed = await tool.execute(
      {
        action: 'trial',
        planId: 'tool-candidate',
        trial: {
          assume: [
            {
              mechanism: 'test.candidate.review',
              character: 1413,
              statement: '假设候选规则生效',
            },
          ],
        },
      },
      exec,
    );
    assert.equal(assumed.ok, false);
    assert.ok(
      (assumed.detail as { issues: { code: string }[] }).issues.some(issue => issue.code === 'mechanism-candidate'),
    );
    const calculated = await tool.execute({ action: 'calculate', planId: 'tool-candidate' }, exec);
    assert.equal(calculated.ok, true);
    near((calculated.summary as { expected: number }).expected, baseline);

    const opened = assertOk(service.editor(role, { action: 'open', id: 'tool-candidate' }));
    assert.ok(opened.candidates?.some(item => item.definitionId === 'test.candidate.review'));
    const acceptDraft = openDraft(opened);
    acceptDraft.edits.push({
      op: 'review',
      instanceId: 'test.candidate.review:1413',
      reviewer: '玩家',
      accept: true,
      notes: '原文与 10% 数值一致，接受规则定义',
    });
    const acceptedPreview = assertOk(service.editor(role, { action: 'preview', draft: acceptDraft }));
    near(acceptedPreview.report.totals.expected, baseline);
    assert.equal(
      acceptedPreview.pending?.find(item => item.definitionId === 'test.candidate.review')?.status,
      'unknown',
    );
    const accepted = assertOk(service.editor(role, { action: 'save', draft: acceptDraft }));
    assert.equal(accepted.revision, 3);
    near(accepted.report.totals.expected, baseline);
    const acceptedRead = await tool.execute({ action: 'read', planId: 'tool-candidate' }, exec);
    const acceptedPlan = acceptedRead.plan as {
      revision: number;
      candidates?: { definitionId: string }[];
      mechanisms?: { definitionId: string; verification: string; condition: { status: string }; active: boolean }[];
    };
    assert.equal(acceptedPlan.revision, 3);
    assert.equal(
      (acceptedPlan.candidates ?? []).some(item => item.definitionId === 'test.candidate.review'),
      false,
    );
    const acceptedMechanism = acceptedPlan.mechanisms?.find(item => item.definitionId === 'test.candidate.review');
    assert.equal(acceptedMechanism?.verification, 'verified');
    assert.equal(acceptedMechanism?.condition.status, 'unknown');
    assert.equal(acceptedMechanism?.active, false);
    near(offlineExpected(home, role.roleKey, 'tool-candidate'), baseline);

    const rejectInput: CandidateInput = {
      ...baseInput,
      declaration: { ...baseInput.declaration, id: 'test.candidate.reject', name: '待拒绝的候选' },
      nanoka: { ...baseInput.nanoka, quote: '普攻伤害提升10%。' },
    };
    const secondCreated = await tool.execute(
      { action: 'candidate', planId: 'tool-candidate', revision: 3, candidate: rejectInput },
      exec,
    );
    assert.equal(secondCreated.ok, true, secondCreated.ok ? '' : JSON.stringify(secondCreated));
    const reopened = assertOk(service.editor(role, { action: 'open', id: 'tool-candidate' }));
    const rejectDraft = openDraft(reopened);
    rejectDraft.revision = 4;
    rejectDraft.edits.push({
      op: 'review',
      instanceId: 'test.candidate.reject:1413',
      reviewer: '玩家',
      accept: false,
      notes: '原文只写提升，未证明进入伤害加成区，拒绝',
    });
    const rejected = assertOk(service.editor(role, { action: 'save', draft: rejectDraft }));
    assert.equal(rejected.revision, 5);
    near(rejected.report.totals.expected, baseline);
    const rejectedRead = await tool.execute({ action: 'read', planId: 'tool-candidate' }, exec);
    const rejectedPlan = rejectedRead.plan as {
      candidates?: {
        definitionId: string;
        verification: string;
        review?: { reviewer: string; notes?: string };
        blockers: { code: string }[];
      }[];
      mechanisms?: { definitionId: string; verification: string; active: boolean }[];
    };
    const rejectedView = rejectedPlan.candidates?.find(item => item.definitionId === 'test.candidate.reject');
    assert.equal(rejectedView?.verification, 'rejected');
    assert.equal(rejectedView?.review?.reviewer, '玩家');
    assert.match(rejectedView?.review?.notes ?? '', /拒绝/);
    assert.deepEqual(
      rejectedView?.blockers.map(blocker => blocker.code),
      ['rejected'],
    );
    assert.equal(
      rejectedPlan.mechanisms?.find(item => item.definitionId === 'test.candidate.reject')?.verification,
      'rejected',
    );
    assert.equal(rejectedPlan.mechanisms?.find(item => item.definitionId === 'test.candidate.reject')?.active, false);
    near(offlineExpected(home, role.roleKey, 'tool-candidate'), baseline);
    const rejectedOpened = assertOk(service.editor(role, { action: 'open', id: 'tool-candidate' }));
    const retryDraft = openDraft(rejectedOpened);
    retryDraft.edits.push({
      op: 'review',
      instanceId: 'test.candidate.reject:1413',
      reviewer: '玩家',
      accept: true,
    });
    const retry = service.editor(role, { action: 'preview', draft: retryDraft });
    assert.equal(retry.ok, false);
    if (!retry.ok) assert.ok(retry.issues.some(item => item.code === 'mechanism-candidate'));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('malformed candidate operations return located issues instead of throwing or saving', async () => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-candidate-malformed-'));
  try {
    const role: CombatRole = {
      roleKey: guestKey,
      roleName: '玩家',
      rows: [],
      rosterAt: new Date(1_000).toISOString(),
    };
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
      toolText('zh'),
      { home, nanoka: fixtureNanoka },
    );
    const exec = { signal: new AbortController().signal };
    assert.match(toolText('zh').combatCandidate, /kind:"damageEffect"/);
    assert.match(toolText('zh').combatCandidate, /formula:"constant"/);
    assert.match(toolText('en').combatCandidate, /kind:"damageEffect"/);
    assert.match(toolText('en').combatCandidate, /formula:"constant"/);
    const made = await tool.execute(
      {
        action: 'create',
        planId: 'malformed-plan',
        name: '畸形候选',
        characters: team,
        rotation: { cycle: { durationSeconds: 25, repeat: 2, hits: HITS } },
      },
      exec,
    );
    assert.equal(made.ok, true, made.ok ? '' : JSON.stringify(made));
    const planFile = join(combatDirectory(home), role.roleKey, 'malformed-plan.json');
    const bytesBefore = readFileSync(planFile, 'utf8');
    const baseline = offlineExpected(home, role.roleKey, 'malformed-plan');

    const captured = {
      ...candidateInput(),
      declaration: {
        ...candidateInput().declaration,
        id: 'test.captured.multiplier',
        name: '捕获的畸形运算',
        operations: [{ kind: 'multiplierBoost', value: 150, unit: 'percent', per: 'cores' }] as never,
      },
      nanoka: { ...candidateInput().nanoka, quote: '伤害倍率提升150%', param: ['150%'] },
    } satisfies CandidateInput;
    const direct = createMechanismCandidate(captured);
    assert.equal(direct.ok, false);
    assert.ok(
      direct.issues.some(issue => issue.code === 'missing-field' && issue.path === 'declaration.operations[0].id'),
    );
    assert.ok(
      direct.issues.some(
        issue =>
          issue.code === 'mechanism-unsupported' &&
          issue.path === 'declaration.operations[0]' &&
          issue.detail.includes('multiplierBoost'),
      ),
    );
    assert.ok(direct.issues.every(issue => !issue.detail.includes('undefined')));

    const malformed: { label: string; operations: unknown; paths: string[] }[] = [
      {
        label: 'captured shape',
        operations: [{ kind: 'multiplierBoost', value: 150, unit: 'percent', per: 'cores' }],
        paths: ['declaration.operations[0]', 'declaration.operations[0].id'],
      },
      {
        label: 'missing amount',
        operations: [{ id: 'dmg', kind: 'damageEffect', effectKind: 'damageBonus' }],
        paths: ['declaration.operations[0].amount'],
      },
      {
        label: 'stat missing target',
        operations: [{ id: 'stat', kind: 'statModifier', amount: { formula: 'constant', value: 10 } }],
        paths: ['declaration.operations[0].stat'],
      },
      {
        label: 'unknown stat target',
        operations: [
          { id: 'stat', kind: 'statModifier', stat: 'notAStat', amount: { formula: 'constant', value: 10 } },
        ],
        paths: ['declaration.operations[0]'],
      },
      {
        label: 'incomplete conversion',
        operations: [
          { id: 'conv', kind: 'attributeConversion', fromStat: 'critRate', toStat: 'critDmg', threshold: 100 },
        ],
        paths: ['declaration.operations[0].perPoint', 'declaration.operations[0].cap'],
      },
      {
        label: 'unknown formula',
        operations: [{ id: 'dmg', kind: 'damageEffect', effectKind: 'damageBonus', amount: { formula: 'weird' } }],
        paths: ['declaration.operations[0].amount.formula'],
      },
      { label: 'non-object operation', operations: [null], paths: ['declaration.operations[0]'] },
    ];
    for (const item of malformed) {
      const input = {
        ...candidateInput(),
        declaration: {
          ...candidateInput().declaration,
          id: `test.malformed.${item.label.replace(/\s+/g, '.')}`,
          operations: item.operations,
        },
        nanoka: { ...candidateInput().nanoka, quote: '普攻伤害加成10%。' },
      } as CandidateInput;
      let result: ReturnType<typeof createMechanismCandidate> | undefined;
      assert.doesNotThrow(() => {
        result = createMechanismCandidate(input);
      }, item.label);
      assert.equal(result?.ok, false, item.label);
      for (const path of item.paths) {
        assert.ok(
          result?.issues.some(issue => issue.path === path),
          `${item.label}: ${path}`,
        );
      }
    }
    assert.equal(supportedOperation(null).ok, false);
    assert.equal(supportedOperation({ kind: 'multiplierBoost', value: 150 }).ok, false);
    assert.equal(
      supportedOperation({ id: 'stat', kind: 'statModifier', amount: { formula: 'constant', value: 10 } }).ok,
      false,
    );

    const viaTool = await tool.execute(
      { action: 'candidate', planId: 'malformed-plan', revision: 1, candidate: captured },
      exec,
    );
    assert.equal(viaTool.ok, false);
    assert.equal(viaTool.code, 'invalid');
    const toolIssues = (viaTool.detail as { issues: { code: string; path: string }[] }).issues;
    assert.ok(toolIssues.some(issue => issue.path === 'declaration.operations[0]'));
    assert.ok(toolIssues.some(issue => issue.path === 'declaration.operations[0].id'));
    assert.equal(readFileSync(planFile, 'utf8'), bytesBefore);
    const readBack = await tool.execute({ action: 'read', planId: 'malformed-plan' }, exec);
    const readPlan = readBack.plan as { revision: number; candidates?: unknown[]; mechanisms?: unknown[] };
    assert.equal(readPlan.revision, 1);
    assert.equal(readPlan.candidates, undefined);
    assert.deepEqual(readPlan.mechanisms, []);
    near(offlineExpected(home, role.roleKey, 'malformed-plan'), baseline);

    const legal = createMechanismCandidate({
      declaration: {
        id: 'test.legal.shapes',
        version: '1.0.0',
        name: '三种合法运算结构',
        kind: 'inherent-skill',
        characterIds: [1413],
        scope: { characterIds: [1413], damageIds: ['1413080010'] },
        operations: [
          { id: 'dmg', kind: 'damageEffect', effectKind: 'damageBonus', amount: { formula: 'constant', value: 10 } },
          { id: 'stat', kind: 'statModifier', stat: 'atkPct', amount: { formula: 'constant', value: 10 } },
          {
            id: 'conv',
            kind: 'attributeConversion',
            fromStat: 'critRate',
            toStat: 'critDmg',
            threshold: 100,
            perPoint: 2,
            cap: 20,
          },
        ],
        family: 'test.legal',
      },
      nanoka: {
        version: '3.8',
        lang: 'zh',
        ref: 'character/1413',
        quote: '伤害加成10%，攻击提升10%，暴击率超过100%后每点提升2%暴击伤害，上限20%。',
        param: ['10%'],
        damageIds: ['1413080010'],
      },
    });
    assert.equal(legal.ok, true, legal.issues.map(issue => `${issue.path}: ${issue.detail}`).join('; '));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('rejecting a candidate records the rejection and notes, stays out of damage, and recomputes offline', () => {
  const { home, role, service } = harness('reject');
  try {
    basePlan(service, role, 'reject');
    const opened = assertOk(service.editor(role, { action: 'open', id: 'reject' }));
    const draft = openDraft(opened);
    const bytesBefore = recordBytes(home, role.roleKey, 'reject');
    draft.edits.push({
      op: 'review',
      instanceId: 'test.candidate.review:1413',
      reviewer: '玩家',
      accept: false,
      notes: '原文未证明该效果进入伤害加成区，拒绝',
    });
    const preview = assertOk(service.editor(role, { action: 'preview', draft }));
    const rejected = preview.candidates?.find(item => item.definitionId === 'test.candidate.review');
    assert.ok(rejected);
    assert.equal(rejected?.verification, 'rejected');
    assert.equal(rejected?.review?.notes, '原文未证明该效果进入伤害加成区，拒绝');
    assert.ok(rejected?.blockers.some(blocker => blocker.code === 'rejected'));
    assert.equal(
      preview.pending?.some(item => item.definitionId === 'test.candidate.review'),
      false,
    );
    near(preview.report.totals.expected, 27523.66);
    assert.equal(recordBytes(home, role.roleKey, 'reject'), bytesBefore);
    const saved = assertOk(service.editor(role, { action: 'save', draft }));
    assert.equal(saved.revision, 3);
    near(saved.report.totals.expected, 27523.66);
    const stored = readRecord(combatDirectory(home), role.roleKey, 'reject');
    assert.equal(
      stored?.baseline.mechanisms?.definitions.find(item => item.id === 'test.candidate.review')?.verification,
      'rejected',
    );
    assert.equal(
      stored?.baseline.mechanisms?.instances.find(item => item.id === 'test.candidate.review:1413')?.verification,
      'rejected',
    );
    near(offlineExpected(home, role.roleKey, 'reject'), 27523.66);
    const reopened = assertOk(service.editor(role, { action: 'open', id: 'reject' }));
    assert.equal(
      reopened.candidates?.find(item => item.definitionId === 'test.candidate.review')?.verification,
      'rejected',
    );
    assert.ok(
      reopened.candidates?.find(item => item.definitionId === 'test.candidate.review')?.review?.notes?.includes('拒绝'),
    );
    // A rejected candidate cannot be re-reviewed or assumed.
    const again = service.editor(role, {
      action: 'preview',
      draft: {
        ...openDraft(reopened),
        edits: [
          {
            op: 'review',
            instanceId: 'test.candidate.review:1413',
            reviewer: '玩家',
            accept: true,
          },
        ],
      },
    });
    assert.equal(again.ok, false);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
