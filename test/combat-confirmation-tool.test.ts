import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createCombatService } from '../src/host/combat/service.ts';
import type { CombatRole } from '../src/host/combat/service.ts';
import { combatDirectory } from '../src/host/combat/record-store.ts';
import { combatTool, guestKey } from '../src/host/tools/combat.ts';
import { toolText } from '../src/host/tools/common.ts';
import {
  emptyNanoka,
  team,
  HEART_LOCK_SCOPE,
  rotation,
  twoRoundRotation,
  harness,
  assertOk,
} from './combat-confirmation-fixtures.ts';

const text = toolText('zh');

function planFiles(home: string, roleKey: string): string[] {
  const directory = join(combatDirectory(home), roleKey);
  if (!existsSync(directory)) return [];
  return readdirSync(directory).filter(name => name.endsWith('.json'));
}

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
