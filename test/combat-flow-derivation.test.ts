import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { combatDirectory, readRecord } from '../src/host/combat/record-store.ts';
import { createCombatService } from '../src/host/combat/service.ts';
import { settle } from '../src/host/combat/index.ts';
import { deserializeSnapshot, serializeSnapshot } from '../src/host/combat/snapshot.ts';
import type { CreatePlanInput } from '../src/host/combat/service.ts';
import type { CompactHit } from '../src/shared/combat/service.ts';
import { deriveMechanismFlow } from '../src/host/combat/derive.ts';
import { flowNanoka, flowRole, entryEffects, mainFlowHits } from './combat-flow-fixtures.ts';

test('13.1/13.2 template team validates and creates compact ordered flow with auto-derived rules', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-flow-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const service = createCombatService({ home, nanoka: flowNanoka });
  const role = flowRole('main');
  const input: CreatePlanInput = {
    id: 'flow-main',
    characters: [1211, 1413, 1209],
    rotation: { cycle: { durationSeconds: 30, repeat: 1, hits: mainFlowHits() } },
  };
  const validated = service.validate(role, input);
  assert.equal(validated.ok, true, validated.ok ? '' : JSON.stringify(validated.issues));
  if (!validated.ok) return;
  const listed = service.list(role);
  assert.equal(listed.ok && listed.value.length, 0, 'validate must not write a plan');
  const derivedIds = validated.value.plan.mechanisms.map(item => item.id).sort();
  assert.deepEqual(derivedIds, [
    'daniya.outro.all-damage:1211',
    'echo.6000221.offset:1413',
    'sonata.34.piece5:1413',
    'weapon.21020106.offset-stack-bonus:1413',
  ]);
  assert.ok(
    validated.value.plan.mechanisms.every(
      item => item.condition.status === 'assumed' && item.condition.basis === 'agent' && item.active,
    ),
  );
  assert.ok(validated.value.plan.assumptions.some(item => item.id === 'auto-mechanism:daniya.outro.all-damage:1211'));
  assert.ok(validated.notices.some(item => item.includes('自动推定')));

  const created = service.create(role, input);
  assert.equal(created.ok, true, created.ok ? '' : JSON.stringify(created.issues));
  if (!created.ok) return;
  const record = readRecord(combatDirectory(home), role.roleKey, 'flow-main');
  assert.ok(record);
  if (!record) return;
  const report = settle(record.baseline);
  const daniya = 'daniya.outro.all-damage';
  assert.deepEqual(
    entryEffects(report, 'round-1::cycle-hit1', daniya).map(effect => effect.value),
    [15],
  );
  assert.deepEqual(
    entryEffects(report, 'round-1::cycle-hit2', daniya).map(effect => effect.value),
    [40],
  );
  assert.deepEqual(entryEffects(report, 'round-1::cycle-hit3', daniya), []);
  assert.deepEqual(
    entryEffects(report, 'round-1::cycle-hit2', 'sonata.34.piece5')
      .map(effect => [effect.kind, effect.value])
      .sort(),
    [
      ['critDamageBonus', 20],
      ['damageBonus', 30],
    ],
  );
  assert.deepEqual(
    entryEffects(report, 'round-1::cycle-hit2', 'echo.6000221.offset').map(effect => [effect.kind, effect.value]),
    [['damageBonus', 10]],
  );
  assert.deepEqual(entryEffects(report, 'round-1::cycle-hit1', 'sonata.34.piece5'), []);
  assert.deepEqual(entryEffects(report, 'round-1::cycle-hit1', 'echo.6000221.offset'), []);
  assert.deepEqual(entryEffects(report, 'round-1::cycle-hit1', 'weapon.21020106.offset-stack-bonus'), []);
  assert.deepEqual(
    entryEffects(report, 'round-1::cycle-hit2', 'weapon.21020106.offset-stack-bonus').map(effect => [
      effect.kind,
      effect.value,
    ]),
    [['damageBonus', 11.2]],
  );
  assert.deepEqual(
    entryEffects(report, 'round-1::cycle-hit3', 'weapon.21020106.offset-stack-bonus').map(effect => effect.value),
    [11.2],
  );
  assert.ok(entryEffects(report, 'round-1::cycle-hit3', 'sonata.34.piece5').length > 0);
  assert.ok(entryEffects(report, 'round-1::cycle-hit3', 'echo.6000221.offset').length > 0);
  const restored = deserializeSnapshot(serializeSnapshot(record.baseline));
  assert.equal(restored.ok, true);
  if (restored.ok) assert.deepEqual(settle(restored.snapshot).totals, report.totals);

  // Unknown mode must not trigger; the hint names the missing declaration.
  const noMode = service.create(role, {
    id: 'flow-no-mode',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: mainFlowHits().map(item =>
          item.id === 'daniya-outro'
            ? { id: 'daniya-outro', ownerId: 1211, action: 'outro', step: 'daniya-outro' }
            : item,
        ),
      },
    },
  });
  assert.equal(noMode.ok, true);
  if (noMode.ok) {
    const recordNoMode = readRecord(combatDirectory(home), role.roleKey, 'flow-no-mode');
    assert.ok(recordNoMode);
    if (recordNoMode) {
      const reportNoMode = settle(recordNoMode.baseline);
      assert.deepEqual(entryEffects(reportNoMode, 'round-1::cycle-hit1', daniya), []);
      assert.deepEqual(entryEffects(reportNoMode, 'round-1::cycle-hit2', daniya), []);
      const modeMechanisms = recordNoMode.baseline.mechanisms?.instances ?? [];
      assert.equal(
        modeMechanisms.some(item => item.definitionId === 'daniya.outro.all-damage' && item.enabled !== false),
        false,
      );
      assert.equal(
        recordNoMode.baseline.plan?.assumptions.some(item => item.text.includes('自动推定：达妮娅在共鸣模态·集谐下')),
        false,
      );
      const gap = recordNoMode.baseline.plan?.assumptions.find(item => item.id.includes('daniya.outro.all-damage'));
      assert.ok(gap?.text.includes('缺少模态声明') && gap.text.includes('共鸣模态·集谐'), JSON.stringify(gap));
      assert.ok(noMode.notices.some(item => item.includes('缺少模态声明')));
      assert.equal(
        noMode.notices.some(item => item.includes('自动推定 未竟的谎言')),
        false,
      );
    }
  }

  // Wrong mode (聚爆) must not trigger the 集谐 outro or 聚爆 set rules.
  const wrongMode = service.create(role, {
    id: 'flow-wrong-mode',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: mainFlowHits().map(item =>
          item.id === 'daniya-outro'
            ? { id: 'daniya-outro', ownerId: 1211, action: 'outro', mode: '共鸣模态·聚爆', step: 'daniya-outro' }
            : item,
        ),
      },
    },
  });
  assert.equal(wrongMode.ok, true);
  if (wrongMode.ok) {
    const recordWrong = readRecord(combatDirectory(home), role.roleKey, 'flow-wrong-mode');
    assert.ok(recordWrong);
    if (recordWrong) {
      const reportWrong = settle(recordWrong.baseline);
      assert.deepEqual(entryEffects(reportWrong, 'round-1::cycle-hit1', daniya), []);
      assert.deepEqual(entryEffects(reportWrong, 'round-1::cycle-hit2', daniya), []);
      const wrongMechanisms = recordWrong.baseline.mechanisms?.instances ?? [];
      assert.equal(
        wrongMechanisms.some(item => item.definitionId === 'daniya.outro.all-damage'),
        false,
      );
      const gap = recordWrong.baseline.plan?.assumptions.find(item => item.id.includes('daniya.outro.all-damage'));
      assert.ok(gap?.text.includes('不适用') && gap.text.includes('共鸣模态·聚爆'), JSON.stringify(gap));
      assert.equal(
        wrongMode.notices.some(item => item.includes('自动推定 未竟的谎言')),
        false,
      );
      const mechanismIds = wrongMechanisms.map(item => item.definitionId);
      assert.equal(mechanismIds.includes('sonata.28.piece5.self'), false);
      assert.equal(mechanismIds.includes('weapon.21050076.liberation-bonus'), false);
    }
  }

  // An apply without a source basis is rejected instead of guessing the source.
  const missingBasis = service.validate(role, {
    id: 'flow-missing-basis',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: mainFlowHits().map(item => {
          if (item.id !== 'offset') return item;
          const { basis: _basis, ...rest } = item;
          return rest;
        }),
      },
    },
  });
  assert.equal(missingBasis.ok, false);
  if (!missingBasis.ok) assert.ok(missingBasis.issues.some(item => item.path.endsWith('.basis')));

  // An offset declared by another character is not reassigned to Qingxiao.
  const wrongActor = service.create(role, {
    id: 'flow-wrong-actor',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: mainFlowHits({ ownerId: 1209, basis: '莫宁声明附加集谐·偏移' }),
      },
    },
  });
  assert.equal(wrongActor.ok, true);
  if (wrongActor.ok) {
    const recordActor = readRecord(combatDirectory(home), role.roleKey, 'flow-wrong-actor');
    assert.ok(recordActor);
    if (recordActor) {
      const reportActor = settle(recordActor.baseline);
      assert.deepEqual(
        entryEffects(reportActor, 'round-1::cycle-hit2', daniya).map(effect => effect.value),
        [15],
      );
      const mechanismIds = recordActor.baseline.mechanisms?.instances.map(item => item.definitionId) ?? [];
      assert.equal(mechanismIds.includes('sonata.34.piece5'), false);
      assert.equal(mechanismIds.includes('echo.6000221.offset'), false);
    }
  }

  // A background hit owner never becomes the front character without an explicit switch.
  const noSwitch = service.create(role, {
    id: 'flow-no-switch',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [
          { id: 'daniya-outro', ownerId: 1211, action: 'outro', mode: '共鸣模态·集谐', step: 'outro' },
          { id: 'background-hit', ownerId: 1413, move: '普攻·弦剑第一段伤害', step: 'hit' },
        ],
      },
    },
  });
  assert.equal(noSwitch.ok, true);
  if (noSwitch.ok) {
    const recordNoSwitch = readRecord(combatDirectory(home), role.roleKey, 'flow-no-switch');
    assert.ok(recordNoSwitch);
    if (recordNoSwitch) {
      const reportNoSwitch = settle(recordNoSwitch.baseline);
      assert.deepEqual(entryEffects(reportNoSwitch, 'round-1::cycle-hit', daniya), []);
      assert.ok(reportNoSwitch.issues.some(item => item.detail.includes('没有后续切换')));
    }
  }

  // Compare exposes the coverage difference; trials stay temporary.
  const compared = service.compare(role, 'flow-main', 'flow-no-mode');
  assert.equal(compared.ok, true);
  if (compared.ok) {
    assert.ok(compared.value.differences.length > 0);
    assert.notEqual(compared.value.baseline.expected, compared.value.alternative.expected);
  }
  const trial = service.trial(role, 'flow-main', { character: 1413, echoes: [] });
  assert.equal(trial.ok, true);
  if (trial.ok) assert.ok(trial.value.comparison.alternative.expected < trial.value.comparison.baseline.expected);
  const still = service.calculate(role, 'flow-main');
  assert.equal(
    still.ok && still.value.expected,
    created.value.mechanisms.length > 0 ? (record.baseline.plan ? settle(record.baseline).totals.expected : 0) : 0,
  );
});

test('13.2 representative equipment rules trigger only on the matching wearer, effect and hit scope', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-flow-equip-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const service = createCombatService({ home, nanoka: flowNanoka });
  const role = flowRole('equip');

  const daniyaInput: CreatePlanInput = {
    id: 'flow-daniya-offset',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [
          {
            id: 'offset',
            ownerId: 1211,
            action: 'apply',
            effect: '集谐·偏移',
            basis: '达妮娅武器触发依据',
            step: 'offset',
          },
          { id: 'basic', ownerId: 1211, damageId: '1211000001', hits: 1, step: 'basic' },
          { id: 'lib', ownerId: 1211, damageId: '1211009001', hits: 1, step: 'lib' },
        ],
      },
    },
  };
  const createdDaniya = service.create(role, daniyaInput);
  assert.equal(createdDaniya.ok, true, createdDaniya.ok ? '' : JSON.stringify(createdDaniya.issues));
  if (!createdDaniya.ok) return;
  const daniyaRecord = readRecord(combatDirectory(home), role.roleKey, 'flow-daniya-offset');
  assert.ok(daniyaRecord);
  if (!daniyaRecord) return;
  const daniyaReport = settle(daniyaRecord.baseline);
  assert.deepEqual(
    entryEffects(daniyaReport, 'round-1::cycle-lib', 'weapon.21050076.liberation-bonus').map(effect => effect.value),
    [36],
  );
  assert.deepEqual(entryEffects(daniyaReport, 'round-1::cycle-basic', 'weapon.21050076.liberation-bonus'), []);
  const daniyaOps = daniyaRecord.baseline.mechanisms?.instances.map(item => item.definitionId) ?? [];
  assert.ok(daniyaOps.includes('weapon.21050076.liberation-bonus'));
  assert.equal(daniyaOps.includes('sonata.34.piece5'), false);
  assert.equal(daniyaOps.includes('echo.6000221.offset'), false);
  assert.equal(daniyaOps.includes('sonata.28.piece5.self'), false);

  const burstInput: CreatePlanInput = {
    id: 'flow-daniya-burst',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [
          { id: 'before', ownerId: 1211, damageId: '1211000001', hits: 1, step: 'before' },
          {
            id: 'burst',
            ownerId: 1211,
            action: 'apply',
            effect: '聚爆效应',
            basis: '达妮娅技能附加聚爆效应',
            step: 'burst',
          },
          { id: 'after', ownerId: 1211, damageId: '1211000001', hits: 1, step: 'after' },
        ],
      },
    },
  };
  const createdBurst = service.create(role, burstInput);
  assert.equal(createdBurst.ok, true);
  if (createdBurst.ok) {
    const recordBurst = readRecord(combatDirectory(home), role.roleKey, 'flow-daniya-burst');
    assert.ok(recordBurst);
    if (recordBurst) {
      const reportBurst = settle(recordBurst.baseline);
      assert.deepEqual(entryEffects(reportBurst, 'round-1::cycle-before', 'sonata.28.piece5.self'), []);
      assert.deepEqual(
        entryEffects(reportBurst, 'round-1::cycle-after', 'sonata.28.piece5.self').map(effect => effect.value),
        [10],
      );
      const ids = recordBurst.baseline.mechanisms?.instances.map(item => item.definitionId) ?? [];
      assert.ok(ids.includes('sonata.28.piece5.self'));
      assert.ok(ids.includes('weapon.21050076.liberation-bonus'));
      assert.equal(ids.includes('sonata.34.piece5'), false);
      assert.equal(ids.includes('echo.6000221.offset'), false);
    }
  }

  // Without Qingxiao's set/lead echo on the team, the same offset declaration creates no equipment rules.
  const wrongTeam = service.create(role, {
    id: 'flow-wrong-team',
    characters: [1211, 1105, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [
          {
            id: 'offset',
            ownerId: 1211,
            action: 'apply',
            effect: '集谐·偏移',
            basis: '达妮娅附加集谐·偏移',
            step: 'offset',
          },
          { id: 'hit', ownerId: 1211, damageId: '1211000001', hits: 1, step: 'hit' },
        ],
      },
    },
  });
  assert.equal(wrongTeam.ok, true);
  if (wrongTeam.ok) {
    const ids = wrongTeam.value.mechanisms.map(item => item.definitionId);
    assert.equal(ids.includes('sonata.34.piece5'), false);
    assert.equal(ids.includes('echo.6000221.offset'), false);
  }
});

test('13.2 Zhezhi chain 3 stacks per cast entry and Lingyang chain 6 consumes the next basic step', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-flow-chain-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const service = createCombatService({ home, nanoka: flowNanoka });
  const role = flowRole('chain');

  const zhezhiInput: CreatePlanInput = {
    id: 'flow-zhezhi',
    characters: [1105, 1104, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: ['c1', 'c2', 'c3', 'c4'].map(id => ({
          id,
          ownerId: 1105,
          move: '短按技能伤害',
          step: id,
        })),
      },
    },
  };
  const zhezhi = service.create(role, zhezhiInput);
  assert.equal(zhezhi.ok, true, zhezhi.ok ? '' : JSON.stringify(zhezhi.issues));
  if (!zhezhi.ok) return;
  assert.equal(zhezhi.value.mechanisms.length, 0, 'zero-chain template does not count chain 3');
  const zhezhiRecord = readRecord(combatDirectory(home), role.roleKey, 'flow-zhezhi');
  assert.ok(zhezhiRecord);
  if (!zhezhiRecord) return;
  const zhezhiSnapshot = structuredClone(zhezhiRecord.baseline);
  const zhezhiCharacter = zhezhiSnapshot.characters.find(item => item.id === 1105);
  assert.ok(zhezhiCharacter);
  if (!zhezhiCharacter) return;
  zhezhiCharacter.chains = 3;
  const zhezhiDerived = deriveMechanismFlow(zhezhiSnapshot).snapshot;
  const zhezhiReport = settle(zhezhiDerived);
  assert.deepEqual(
    ['c1', 'c2', 'c3', 'c4'].map(id =>
      entryEffects(zhezhiReport, `round-1::cycle-${id}`, 'character.1105.chain3.atkPct').map(effect => effect.value),
    ),
    [[15], [30], [45], [45]],
  );

  const underChained = structuredClone(zhezhiDerived);
  const underCharacter = underChained.characters.find(item => item.id === 1105);
  assert.ok(underCharacter);
  if (underCharacter) {
    underCharacter.chains = 2;
    const derivedUnder = deriveMechanismFlow(underChained);
    assert.equal(
      derivedUnder.snapshot.mechanisms?.instances.some(item => item.definitionId === 'character.1105.chain3.atkPct'),
      false,
    );
    assert.ok(derivedUnder.notices.some(item => item.includes('需要共鸣链 3')));
    const underReport = settle(derivedUnder.snapshot);
    assert.deepEqual(entryEffects(underReport, 'round-1::cycle-c1', 'character.1105.chain3.atkPct'), []);
  }

  const zhezhiTrial = service.trial(role, 'flow-zhezhi', { character: 1105, chains: 3 });
  assert.equal(zhezhiTrial.ok, true);
  if (zhezhiTrial.ok) {
    assert.ok(zhezhiTrial.value.comparison.alternative.expected > zhezhiTrial.value.comparison.baseline.expected);
    assert.ok(zhezhiTrial.value.assessment.assumptions.some(item => item.includes('计入 4 个范围内条目')));
    assert.ok(!zhezhiTrial.value.assessment.gaps.some(item => item.includes('计入 4 个范围内条目')));
  }
  // Flat attack must survive both a weapon rebuild and the chain's per-hit attack recalculation.
  const weapon = { id: 21000002, attack: 800, passive: { status: 'no-effect' as const } };
  const combined = service.trial(role, 'flow-zhezhi', {
    character: 1105,
    chains: 3,
    weapon,
    statChanges: [{ stat: 'atkFlat', amount: 100 }],
  });
  const equipped = service.trial(role, 'flow-zhezhi', {
    character: 1105,
    chains: 3,
    weapon: { ...weapon, secondary: [{ stat: 'atkFlat', amount: 100, unit: 'points' }] },
  });
  assert.ok(combined.ok && equipped.ok);
  assert.ok(combined.value.summary.expected > 0);
  assert.equal(combined.value.summary.expected, equipped.value.summary.expected);
  const zhezhiBaseline = service.calculate(role, 'flow-zhezhi');
  assert.equal(zhezhiBaseline.ok, true);
  if (zhezhiBaseline.ok) {
    assert.equal(zhezhiBaseline.value.expected, settle(zhezhiRecord.baseline).totals.expected);
  }

  const lingyangInput: CreatePlanInput = {
    id: 'flow-lingyang',
    characters: [1105, 1104, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [
          { id: 'mode', ownerId: 1104, action: 'mode', mode: '行狮', step: 'mode' },
          { id: 'cast', ownerId: 1104, move: '飞身式·翻山越涧伤害', step: 'cast' },
          { id: 'not-basic', ownerId: 1104, move: '冲掌·势式相承伤害', step: 'not-basic' },
          { id: 'basic1', ownerId: 1104, damageId: '1104001001', hits: 1, step: 'basic1' },
          { id: 'basic2', ownerId: 1104, damageId: '1104001001', hits: 1, step: 'basic2' },
          { id: 'cast2', ownerId: 1104, move: '飞身式·翻山越涧伤害', step: 'cast2' },
          { id: 'basic3', ownerId: 1104, damageId: '1104001001', hits: 1, step: 'basic3' },
        ],
      },
    },
  };
  const lingyang = service.create(role, lingyangInput);
  assert.equal(lingyang.ok, true, lingyang.ok ? '' : JSON.stringify(lingyang.issues));
  if (!lingyang.ok) return;
  const lingyangRecord = readRecord(combatDirectory(home), role.roleKey, 'flow-lingyang');
  assert.ok(lingyangRecord);
  if (!lingyangRecord) return;
  const lingyangSnapshot = structuredClone(lingyangRecord.baseline);
  const lingyangCharacter = lingyangSnapshot.characters.find(item => item.id === 1104);
  assert.ok(lingyangCharacter);
  if (!lingyangCharacter) return;
  lingyangCharacter.chains = 6;
  const lingyangDerived = deriveMechanismFlow(lingyangSnapshot).snapshot;
  const lingyangReport = settle(lingyangDerived);
  const lingyangRule = 'character.1104.chain6.basic';
  for (const id of ['cast', 'not-basic', 'basic2']) {
    assert.deepEqual(entryEffects(lingyangReport, `round-1::cycle-${id}`, lingyangRule), [], id);
  }
  assert.deepEqual(
    entryEffects(lingyangReport, 'round-1::cycle-basic1', lingyangRule).map(effect => [effect.kind, effect.value]),
    [['damageBonus', 100]],
  );
  assert.deepEqual(
    entryEffects(lingyangReport, 'round-1::cycle-basic3', lingyangRule).map(effect => [effect.kind, effect.value]),
    [['damageBonus', 100]],
  );

  const lingyangNoModeInput: CreatePlanInput = {
    id: 'flow-lingyang-no-mode',
    characters: [1105, 1104, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [
          { id: 'cast', ownerId: 1104, move: '飞身式·翻山越涧伤害', step: 'cast' },
          { id: 'basic1', ownerId: 1104, damageId: '1104001001', hits: 1, step: 'basic1' },
        ],
      },
    },
  };
  const noMode = service.create(role, lingyangNoModeInput);
  assert.equal(noMode.ok, true);
  if (noMode.ok) {
    const noModeRecord = readRecord(combatDirectory(home), role.roleKey, 'flow-lingyang-no-mode');
    assert.ok(noModeRecord);
    if (noModeRecord) {
      const noModeSnapshot = structuredClone(noModeRecord.baseline);
      const noModeCharacter = noModeSnapshot.characters.find(item => item.id === 1104);
      assert.ok(noModeCharacter);
      if (noModeCharacter) {
        noModeCharacter.chains = 6;
        const derived = deriveMechanismFlow(noModeSnapshot);
        assert.equal(
          derived.snapshot.mechanisms?.instances.some(
            item => item.definitionId === lingyangRule && item.enabled !== false,
          ),
          false,
        );
        assert.equal(
          derived.snapshot.plan?.assumptions.some(item => item.text.includes('自动推定：凌阳在行狮状态下')),
          false,
        );
        assert.ok(
          derived.snapshot.plan?.assumptions.some(
            item => item.id.includes(lingyangRule) && item.text.includes('缺少模态声明') && item.text.includes('行狮'),
          ),
        );
        const noModeReport = settle(derived.snapshot);
        assert.deepEqual(entryEffects(noModeReport, 'round-1::cycle-basic1', lingyangRule), []);
      }
    }
  }
});

test('13.2 ordered flow works across repeated template rounds and resets at round boundaries', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-flow-rounds-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const service = createCombatService({ home, nanoka: flowNanoka });
  const role = flowRole('rounds');
  const repeated = service.create(role, {
    id: 'flow-repeated',
    characters: [1211, 1413, 1209],
    rotation: { cycle: { durationSeconds: 30, repeat: 2, hits: mainFlowHits() } },
  });
  assert.equal(repeated.ok, true, repeated.ok ? '' : JSON.stringify(repeated.issues));
  if (!repeated.ok) return;
  const record = readRecord(combatDirectory(home), role.roleKey, 'flow-repeated');
  assert.ok(record);
  if (!record) return;
  const report = settle(record.baseline);
  const daniya = 'daniya.outro.all-damage';
  for (const round of ['round-1', 'round-2']) {
    assert.deepEqual(
      entryEffects(report, `${round}::cycle-hit1`, daniya).map(effect => effect.value),
      [15],
      round,
    );
    assert.deepEqual(
      entryEffects(report, `${round}::cycle-hit2`, daniya).map(effect => effect.value),
      [40],
      round,
    );
    assert.deepEqual(entryEffects(report, `${round}::cycle-hit3`, daniya), []);
  }
  const restored = deserializeSnapshot(serializeSnapshot(record.baseline));
  assert.equal(restored.ok, true);
  if (restored.ok) assert.deepEqual(settle(restored.snapshot).totals, report.totals);

  const openerOnly = service.create(role, {
    id: 'flow-opener-only',
    characters: [1211, 1413, 1209],
    rotation: {
      opener: {
        durationSeconds: 30,
        hits: [
          { id: 'daniya-outro', ownerId: 1211, action: 'outro', mode: '共鸣模态·集谐', step: 'outro' },
          { id: 'qingxiao-intro', ownerId: 1413, action: 'intro', step: 'intro' },
          { id: 'open-hit', ownerId: 1413, move: '普攻·弦剑第一段伤害', step: 'open-hit' },
        ],
      },
      cycle: {
        durationSeconds: 20,
        repeat: 2,
        hits: [{ id: 'cycle-hit', ownerId: 1413, move: '普攻·弦剑第二段伤害', step: 'cycle-hit' }],
      },
    },
  });
  assert.equal(openerOnly.ok, true, openerOnly.ok ? '' : JSON.stringify(openerOnly.issues));
  if (openerOnly.ok) {
    const openerRecord = readRecord(combatDirectory(home), role.roleKey, 'flow-opener-only');
    assert.ok(openerRecord);
    if (openerRecord) {
      const openerReport = settle(openerRecord.baseline);
      assert.deepEqual(
        entryEffects(openerReport, 'round-1::open-open-hit', daniya).map(effect => effect.value),
        [15],
      );
      assert.deepEqual(entryEffects(openerReport, 'round-2::cycle-hit', daniya), []);
      assert.deepEqual(entryEffects(openerReport, 'round-3::cycle-hit', daniya), []);
    }
  }
});

test('13.2 explicit removals, disabling and equipment trials keep derived rules from leaking or duplicating', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-flow-reconcile-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const service = createCombatService({ home, nanoka: flowNanoka });
  const role = flowRole('reconcile');
  const input: CreatePlanInput = {
    id: 'flow-reconcile',
    characters: [1211, 1413, 1209],
    rotation: { cycle: { durationSeconds: 30, repeat: 1, hits: mainFlowHits() } },
  };
  const created = service.create(role, input);
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const createdCalc = service.calculate(role, 'flow-reconcile');
  assert.equal(createdCalc.ok, true);
  const original = createdCalc.ok ? createdCalc.value.expected : 0;

  const removed = service.batch(role, 'flow-reconcile', 1, [
    { op: 'remove-mechanism', instanceId: 'sonata.34.piece5:1413' },
  ]);
  assert.equal(removed.ok, true);
  if (!removed.ok) return;
  assert.ok(removed.value.expected < original);
  const afterRemove = service.batch(role, 'flow-reconcile', removed.value.revision, [
    { op: 'set-timing', windowSeconds: 45, windowSource: 'stated' },
  ]);
  assert.equal(afterRemove.ok, true);
  const readAfterRemove = service.read(role, 'flow-reconcile');
  assert.equal(readAfterRemove.ok, true);
  if (readAfterRemove.ok) {
    assert.equal(
      readAfterRemove.value.mechanisms.some(item => item.id === 'sonata.34.piece5:1413'),
      false,
      'removed derived rule must not be resurrected by a later edit',
    );
  }
  const removedRecord = readRecord(combatDirectory(home), role.roleKey, 'flow-reconcile');
  assert.ok(removedRecord);
  if (removedRecord) {
    assert.ok(removedRecord.baseline.mechanisms?.suppressions?.some(item => item.definitionId === 'sonata.34.piece5'));
    const report = settle(removedRecord.baseline);
    assert.deepEqual(entryEffects(report, 'round-1::cycle-hit2', 'sonata.34.piece5'), []);
    assert.ok(entryEffects(report, 'round-1::cycle-hit2', 'echo.6000221.offset').length > 0);
  }

  let revision = afterRemove.ok ? afterRemove.value.revision : 2;
  const disabled = service.batch(role, 'flow-reconcile', revision, [
    { op: 'set-enabled', instanceId: 'daniya.outro.all-damage:1211', enabled: false },
  ]);
  assert.equal(disabled.ok, true);
  if (disabled.ok) revision = disabled.value.revision;
  const afterDisableRead = service.read(role, 'flow-reconcile');
  assert.equal(afterDisableRead.ok, true);
  if (afterDisableRead.ok) {
    assert.equal(
      afterDisableRead.value.mechanisms.find(item => item.id === 'daniya.outro.all-damage:1211')?.enabled,
      false,
    );
  }
  const disableRecord = readRecord(combatDirectory(home), role.roleKey, 'flow-reconcile');
  assert.ok(disableRecord);
  if (disableRecord) {
    const report = settle(disableRecord.baseline);
    assert.deepEqual(entryEffects(report, 'round-1::cycle-hit1', 'daniya.outro.all-damage'), []);
    assert.deepEqual(entryEffects(report, 'round-1::cycle-hit2', 'daniya.outro.all-damage'), []);
  }
  const unrelatedEdit = service.batch(role, 'flow-reconcile', revision, [
    { op: 'set-timing', windowSeconds: 60, windowSource: 'stated' },
  ]);
  assert.equal(unrelatedEdit.ok, true);
  if (unrelatedEdit.ok) revision = unrelatedEdit.value.revision;
  const stillDisabled = service.read(role, 'flow-reconcile');
  assert.equal(
    stillDisabled.ok &&
      stillDisabled.value.mechanisms.find(item => item.id === 'daniya.outro.all-damage:1211')?.enabled,
    false,
  );
  const reenabled = service.batch(role, 'flow-reconcile', revision, [
    { op: 'set-enabled', instanceId: 'daniya.outro.all-damage:1211', enabled: true },
  ]);
  assert.equal(reenabled.ok, true);
  const reenabledRecord = readRecord(combatDirectory(home), role.roleKey, 'flow-reconcile');
  assert.ok(reenabledRecord);
  if (reenabledRecord) {
    const report = settle(reenabledRecord.baseline);
    assert.deepEqual(
      entryEffects(report, 'round-1::cycle-hit1', 'daniya.outro.all-damage').map(effect => effect.value),
      [15],
    );
    assert.deepEqual(
      entryEffects(report, 'round-1::cycle-hit2', 'daniya.outro.all-damage').map(effect => effect.value),
      [40],
    );
  }

  // Equipment trial uses the derived snapshot for the temporary loadout and never writes the plan.
  const createdEquip = service.create(role, {
    ...input,
    id: 'flow-equip-trial',
    rotation: { cycle: { durationSeconds: 30, repeat: 1, hits: mainFlowHits() } },
  });
  assert.equal(createdEquip.ok, true);
  if (!createdEquip.ok) return;
  const beforeTrial = service.calculate(role, 'flow-equip-trial');
  assert.equal(beforeTrial.ok, true);
  const trial = service.trial(role, 'flow-equip-trial', { character: 1413, echoes: [] });
  assert.equal(trial.ok, true);
  if (trial.ok) {
    assert.ok(trial.value.comparison.alternative.expected < trial.value.comparison.baseline.expected);
  }
  const afterTrial = service.calculate(role, 'flow-equip-trial');
  assert.equal(
    afterTrial.ok && beforeTrial.ok && afterTrial.value.expected,
    beforeTrial.ok ? beforeTrial.value.expected : 0,
  );
  const savedEquip = readRecord(combatDirectory(home), role.roleKey, 'flow-equip-trial');
  assert.ok(savedEquip);
  if (savedEquip) {
    const ids = savedEquip.baseline.mechanisms?.instances.map(item => item.definitionId) ?? [];
    assert.ok(ids.includes('sonata.34.piece5'));
    assert.ok(ids.includes('echo.6000221.offset'));
  }
});

test('13.2 Yunlang stacks only on its wearer explicit offset trigger and caps at five without default full stacks', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-flow-yunlang-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const service = createCombatService({ home, nanoka: flowNanoka });
  const role = flowRole('yunlang');
  const hits: CompactHit[] = [{ id: 'pre', ownerId: 1413, move: '普攻·弦剑第一段伤害', step: 'pre' }];
  for (let index = 1; index <= 6; index++) {
    hits.push(
      {
        id: `apply${index}`,
        ownerId: 1413,
        action: 'apply',
        effect: '集谐·偏移',
        basis: `清宵第 ${index} 次明确附加集谐·偏移`,
        step: `apply${index}`,
      },
      { id: `hit${index}`, ownerId: 1413, move: '普攻·弦剑第一段伤害', step: `hit${index}` },
    );
  }
  const created = service.create(role, {
    id: 'flow-yunlang',
    characters: [1211, 1413, 1209],
    rotation: { cycle: { durationSeconds: 30, repeat: 1, hits } },
  });
  assert.equal(created.ok, true, created.ok ? '' : JSON.stringify(created.issues));
  if (!created.ok) return;
  const record = readRecord(combatDirectory(home), role.roleKey, 'flow-yunlang');
  assert.ok(record);
  if (!record) return;
  const weaponId = 'weapon.21020106.offset-stack-bonus';
  const instance = record.baseline.mechanisms?.instances.find(item => item.definitionId === weaponId);
  assert.ok(instance, 'the equipped Yunlang must be auto-derived once');
  assert.equal(instance?.parameters.stacks, 0, 'derived rule starts from zero stacks, not the manual default five');
  const definition = record.baseline.mechanisms?.definitions.find(item => item.id === weaponId);
  assert.ok(definition?.assumptions.some(text => text.includes('0.5 秒') && text.includes('理想间隔')));
  assert.equal(
    record.baseline.mechanisms?.instances.some(
      item => item.definitionId === 'weapon.21020106.max-stack-defense-ignore',
    ),
    false,
  );
  const report = settle(record.baseline);
  const values = (id: string) =>
    entryEffects(report, `round-1::cycle-${id}`, weaponId).map(effect => Number(effect.value.toFixed(4)));
  assert.deepEqual(values('pre'), []);
  assert.deepEqual(['hit1', 'hit2', 'hit3', 'hit4', 'hit5', 'hit6'].map(values), [
    [11.2],
    [22.4],
    [33.6],
    [44.8],
    [56],
    [56],
  ]);

  const wrongActor = service.create(role, {
    id: 'flow-yunlang-wrong-actor',
    characters: [1211, 1413, 1209],
    rotation: {
      cycle: {
        durationSeconds: 30,
        repeat: 1,
        hits: [
          { id: 'intro', ownerId: 1413, action: 'intro', step: 'intro' },
          {
            id: 'apply-other',
            ownerId: 1209,
            action: 'apply',
            effect: '集谐·偏移',
            basis: '莫宁声明附加集谐·偏移',
            step: 'apply',
          },
          { id: 'hit', ownerId: 1413, move: '普攻·弦剑第一段伤害', step: 'hit' },
        ],
      },
    },
  });
  assert.equal(wrongActor.ok, true);
  if (wrongActor.ok) {
    assert.equal(
      wrongActor.value.mechanisms.some(item => item.definitionId === weaponId),
      false,
      'another character applying offset must not trigger Qingxiao weapon stacks',
    );
  }

  const disabled = service.batch(role, 'flow-yunlang', 1, [
    { op: 'set-enabled', instanceId: `${weaponId}:1413`, enabled: false },
  ]);
  assert.equal(disabled.ok, true);
  if (disabled.ok) {
    const disabledRecord = readRecord(combatDirectory(home), role.roleKey, 'flow-yunlang');
    assert.ok(disabledRecord);
    if (disabledRecord) {
      const disabledReport = settle(disabledRecord.baseline);
      assert.deepEqual(entryEffects(disabledReport, 'round-1::cycle-hit1', weaponId), []);
    }
  }
});
