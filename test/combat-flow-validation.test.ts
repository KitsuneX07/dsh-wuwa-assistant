import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { combatDirectory } from '../src/host/combat/record-store.ts';
import type { PlanOutline, PlanPreview } from '../src/host/combat/service.ts';
import type { CombatComparison, GrowthReport } from '../src/shared/combat/service.ts';
import { guestKey } from '../src/host/tools/combat.ts';
import { flowNanoka, blindRotation, guestCombat } from './combat-flow-fixtures.ts';

test('14.1 the 30s blind rotation saves once, retains both switches and replays six hits offline', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-blind-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const run = guestCombat(home, flowNanoka);
  const planId = 'blind';
  const input = { planId, characters: [1211, 1413, 1209], rotation: blindRotation() };
  await assert.rejects(run({ action: 'validate', rotation: input.rotation }), /characters/);
  await assert.rejects(run({ action: 'create', rotation: input.rotation }), /characters/);
  const preview = await run({ action: 'validate', ...input });
  assert.ok(preview.ok, JSON.stringify(preview.notices));
  assert.deepEqual((await run({ action: 'list' })).plans, []);
  const summary = preview.summary as PlanPreview['summary'];
  assert.equal(summary.windowSeconds, 30);
  assert.equal(summary.hits, 6);
  assert.equal(summary.skipped, 0);
  assert.equal(summary.expected.toFixed(2), '11722.41');
  assert.ok((await run({ action: 'create', ...input })).ok);

  // A new tool without the move cache must replay the persisted snapshot on its own.
  const offline = guestCombat(home);
  const saved = (await offline({ action: 'list' })).plans as PlanOutline[];
  assert.deepEqual(
    saved.map(plan => [plan.id, plan.revision]),
    [[planId, 1]],
  );
  const file = join(combatDirectory(home), guestKey, `${planId}.json`);
  const before = readFileSync(file, 'utf8');
  const trial = { character: 1413, statChanges: [{ stat: 'atkFlat', amount: 100 }] };
  const result = await offline({ action: 'trial', planId, trial });
  assert.ok(result.ok, JSON.stringify(result.notices));
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
  const comparison = result.comparison as CombatComparison;
  assert.equal(comparison.conclusion, 'same-rotation-gain');
  assert.equal(comparison.baseline.expected.toFixed(2), '11722.41');
  assert.equal(comparison.alternative.expected.toFixed(2), '12251.30');
  assert.equal(comparison.gain?.expected.toFixed(2), '528.89');
  assert.equal(comparison.gain?.coverage.alternative, 'same-as-baseline');
  assert.deepEqual(
    comparison.gain?.coverage.baseline.entries.map(e => [
      e.hits,
      e.applied.some(id => id.includes('daniya.outro')),
      e.applied.filter(id => id.includes('weapon.21020106')).length,
    ]),
    [
      [2, true, 0],
      [2, true, 1],
      [2, false, 1],
    ],
  );
  const down = await offline({
    action: 'trial',
    planId,
    trial: { character: 1413, skillLevels: [{ type: '常态攻击', level: 9 }] },
  });
  assert.ok(down.ok);
  const gain = (down.comparison as CombatComparison).gain;
  assert.ok(gain);
  assert.equal(gain.forward.percent?.toFixed(2), '-7.01');
  assert.equal(gain.reverse.percent?.toFixed(2), '7.54');
  assert.equal(gain.reverse.from.toFixed(2), '10900.96');
  assert.deepEqual(gain.entries[0].levelChange, {
    direction: 'downgrade',
    lower: { level: 9, multiplierPercent: 28.02 },
    higher: { level: 10, multiplierPercent: 30.13 },
  });
  assert.deepEqual(comparison.gain?.entries[0].changes, [{ field: 'atk', before: 2221, after: 2321 }]);
  const growth = await offline({ action: 'growth', planId, variants: [{ trial }] });
  assert.ok(growth.ok);
  assert.equal((growth.detail as GrowthReport).variants[0].percent?.toFixed(2), '4.51');
  assert.deepEqual((growth.detail as GrowthReport).variants[0].gain, comparison.gain);
  assert.deepEqual(JSON.parse(JSON.stringify(growth)), growth);
  const combined = await offline({
    action: 'growth',
    planId,
    variants: [
      { trial },
      { trial: { character: 1413, statChanges: [{ stat: 'critDmg', amount: 10 }] } },
      { combine: [1, 2] },
    ],
  });
  assert.ok(combined.ok);
  assert.deepEqual(JSON.parse(JSON.stringify(combined)), combined);
  const [flat, crit, packageRow] = (combined.detail as GrowthReport).variants;
  assert.deepEqual([flat.rankGroup, flat.eligibleCount, flat.assessment.advice], ['single', 2, 'conditional-ranking']);
  assert.deepEqual([packageRow.rankGroup, packageRow.eligibleCount], ['combination', 1]);
  assert.equal(packageRow.combination?.marginal[1].without, flat.alternative);
  assert.ok(packageRow.alternative > Math.max(flat.alternative, crit.alternative));
  assert.ok('assessment' in result);
  assert.deepEqual(result.assessment, flat.assessment);
  assert.equal(readFileSync(file, 'utf8'), before);
  const plan = (await offline({ action: 'read', planId })).plan as PlanOutline;
  assert.equal(plan.revision, 1);
  const full = (await offline({ action: 'read', planId, query: { roundId: 'round-1' } })).plan as PlanOutline;
  const compact = plan.team[1].template as { leadEcho?: { id: number }; buildDetailsOmitted?: boolean };
  assert.ok(compact.buildDetailsOmitted);
  assert.equal(compact.leadEcho?.id, 6000221);
  assert.equal(full.team[1].template?.slots.length, 5);
  assert.equal(full.team[1].template?.slots[0].id, compact.leadEcho?.id);
  const actions = plan.rounds[0].steps.flatMap(step => step.actions ?? []);
  assert.deepEqual(
    actions.map(a => [a.id, a.action, a.characterId]),
    [
      ['outro', 'outro', 1211],
      ['intro', 'intro', 1413],
      ['first', 'skill', 1413],
      ['offset', 'apply', 1413],
      ['second', 'skill', 1413],
      ['leave', 'switch', 1209],
      ['return', 'switch', 1413],
      ['last', 'skill', 1413],
    ],
  );
  assert.equal(actions[0].mode, '共鸣模态·集谐');
  assert.equal(actions[3].effect, '集谐·偏移');
  assert.equal(actions[3].basis, '清宵技能为敌人附加集谐·偏移');
  assert.equal(actions[7].moveId, actions[2].moveId);
  assert.ok(plan.mechanisms.every(m => m.origin === 'derived' && m.condition.status === 'assumed'));
  const replay = (await offline({ action: 'calculate', planId })).summary as PlanPreview['summary'];
  assert.equal(replay.expected, summary.expected);
  const rows = [];
  for (const hit of plan.rounds[0].steps.flatMap(step => step.hits)) {
    const entryId = `round-1::${hit.id}`;
    const { detail } = await offline({ action: 'detail', planId, entryId });
    const entry = detail as {
      hits: number;
      total: { expected: number };
      effects: { id: string; value: number; applied: boolean }[];
    };
    const applied = entry.effects.filter(e => e.applied);
    rows.push([
      entry.hits,
      entry.total.expected.toFixed(2),
      applied.filter(e => e.id.includes('daniya.outro.all-damage')).map(e => e.value),
      applied.filter(e => e.id.includes('weapon.21020106.offset-stack-bonus')).map(e => e.value),
    ]);
  }
  assert.deepEqual(rows, [
    [2, '2767.42', [15], []],
    [2, '5666.74', [40], [11.2]],
    [2, '3288.25', [], [11.2]],
  ]);
});

test('14.2 validate explains the actual per-action bonuses and their frozen evidence before saving', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-explain-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const run = guestCombat(home, flowNanoka);
  const rotation = blindRotation();
  const input = { action: 'validate', characters: [1211, 1413, 1209], rotation };
  const result = await run(input);
  assert.ok(result.ok, JSON.stringify(result.notices));
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result, 'DSH requires lossless JSON for preview sources');
  const detail = result.detail as PlanPreview['detail'];
  const daniya = 'daniya.outro.all-damage:1211';
  const weapon = 'weapon.21020106.offset-stack-bonus:1413';
  const set = 'sonata.34.piece5:1413';
  const echo = 'echo.6000221.offset:1413';
  const offset = [
    [weapon, 'damageBonus', 11.2],
    [set, 'critDamageBonus', 20],
    [set, 'damageBonus', 30],
    [echo, 'damageBonus', 10],
  ];
  assert.deepEqual(
    detail.entries.map(row => [row.actionId, row.ownerId, row.hits, row.expected?.toFixed(2)]),
    [
      ['first', 1413, 2, '2767.42'],
      ['second', 1413, 2, '5666.74'],
      ['last', 1413, 2, '3288.25'],
    ],
  );
  assert.deepEqual(
    detail.entries.map(row => row.applied.map(e => [e.instanceId, e.kind, e.value]).sort()),
    [[[daniya, 'damageAmplify', 15]], [[daniya, 'damageAmplify', 40], ...offset].sort(), offset.sort()],
  );
  assert.ok(detail.entries.every(row => row.applied.every(e => e.unit === 'percent')));
  assert.equal(detail.sources[daniya].coverageMode, 'ideal-flow');
  assert.equal(detail.sources[daniya].expiresOnTargetSwitch, true);
  assert.equal(detail.sources[daniya].ref, 'character/1211');
  assert.ok(detail.sources[daniya].refs.includes('skill_trees.8'));
  assert.match(detail.sources[daniya].quote, /集谐·偏移/);
  assert.equal(detail.sources[weapon].ref, 'weapon/21020106');
  assert.equal(detail.sources[weapon].version, '3.8');
  assert.deepEqual((await run({ action: 'list' })).plans, []);

  delete rotation.cycle.hits[0].mode;
  const missing = await run(input);
  const partial = missing.detail as PlanPreview['detail'];
  assert.ok(partial.entries.every(row => row.applied.every(e => e.instanceId !== daniya)));
  assert.ok((missing.summary as PlanPreview['summary']).gaps.some(gap => gap.detail.includes('缺少模态')));
});

test('14.2 validate keeps skipped hits distinct from zero damage and explains the missing input', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-skipped-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const result = await guestCombat(
    home,
    flowNanoka,
  )({
    action: 'validate',
    characters: [1211, 1413, 1209],
    enemy: {
      id: 'enemy',
      level: 100,
      resistance: { 冷凝: 20, 热熔: 20, 导电: 20, 气动: 20, 衍射: 20, 湮灭: 20, physical: 20 },
    },
    rotation: { cycle: { durationSeconds: 30, repeat: 1, hits: [{ id: 'tune', ownerId: 1413, formula: 'tune' }] } },
  });
  assert.ok(result.ok, JSON.stringify(result.notices));
  const [entry] = (result.detail as PlanPreview['detail']).entries;
  assert.equal(entry.status, 'skipped');
  assert.equal(entry.expected, null);
  assert.deepEqual(entry.applied, []);
  assert.ok(entry.issues?.some(issue => issue.code === 'missing-input' && issue.path.endsWith('.tuneCoefficient')));
});

test('14.2 validate marks truncated entries without shrinking totals or confusing repeated round IDs', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-long-preview-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const rotation = blindRotation();
  rotation.cycle.repeat = 16;
  const result = await guestCombat(home, flowNanoka)({ action: 'validate', characters: [1211, 1413, 1209], rotation });
  assert.ok(result.ok, JSON.stringify(result.notices));
  const detail = result.detail as PlanPreview['detail'];
  assert.equal((result.summary as PlanPreview['summary']).hits, 96);
  assert.equal(detail.entryCount, 48);
  assert.ok(detail.entriesTruncated && detail.entriesTruncated > 0);
  assert.equal(detail.entries.length + detail.entriesTruncated, 48);
  assert.equal(detail.entries[3].entryId, 'round-2::cycle-first');
  assert.deepEqual(detail.entries[3].applied, detail.entries[0].applied);
});
