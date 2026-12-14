// Offline input controls for 心锁莉. The four standard rounds repeat each isolated hit once.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { assemblePlan } from '../../src/host/combat/assemble.ts';
import { settle } from '../../src/host/combat/index.ts';
import { buildFromRebuild } from '../../src/host/combat/build.ts';
import { contributionKey } from '../../src/shared/combat/units.ts';
import project from './fixtures/afyg-xinsuoli.json' with { type: 'json' };
import { equip } from './xinsuoli-loadout.mjs';
import { deserializeSnapshot, serializeSnapshot } from '../../src/host/combat/snapshot.ts';

const { values } = parseArgs({
  options: { freeze: { type: 'boolean' }, export: { type: 'string' }, afyg: { type: 'string' } },
});
const fixture = new URL('./fixtures/xinsuoli-template.json', import.meta.url);
const controls = [
  [1311, '心', '1311240404', '飞阙伤害', 11.37, { template: 455.964, project: 419.958 }],
  [1312, '锁暝', '1312071002', '共鸣解放·凄雨瘴雷伤害', 59.65, { template: 2369.168, project: 2067.896 }],
  [1512, '莉莉', '151240011', '普攻第一段伤害', 63.62, { template: 267.55, project: 357.884 }],
];
const characters = controls.map(([id]) => id);

function prepare(rows = [], capturedAt) {
  const { result } = assemblePlan({
    planId: 'xinsuoli-controls',
    version: '3.8',
    lang: 'zh',
    enemyLevel: 100,
    resistance: 20,
    characters,
    rows,
    capturedAt,
    personalIds: rows.length ? characters : [],
    hits: controls.map(([ownerId, , damageId]) => ({ id: damageId, ownerId, damageId, hits: 1, canCrit: true })),
  });
  assert.ok(result.ok, JSON.stringify(result.issues));
  return result.snapshot;
}

// Reuse the shared project-loadout helper; the hit counts stay pinned here.
function projectLoadout(frozen) {
  const trial = equip(frozen, project);
  const hits = project.timeline.damageBlocks.flatMap(block => block.skillHits);
  for (const [i, [, name, , label, rate]] of controls.entries()) {
    const matches = hits.filter(hit => hit.character === name && hit.hitName === label && hit.ratio === `${rate}%`);
    assert.equal(
      matches.reduce((sum, hit) => sum + hit.hits, 0),
      [101, 30, 1][i],
    );
  }
  return trial;
}

function replay(text, source) {
  const personal = source === 'personal';
  const restored = deserializeSnapshot(text);
  assert.ok(restored.ok, JSON.stringify(restored.issues));
  const { snapshot } = restored;
  assert.equal(snapshot.plan.timing.windowSeconds, 120);
  assert.deepEqual(
    snapshot.characters.map(c => c.id),
    characters,
  );
  const report = settle(snapshot);
  assert.ok(
    !report.blocked && report.reconciliation.matches && !report.reconciliation.skippedEntries.length,
    JSON.stringify(report.issues),
  );
  assert.equal(report.entries.length, 12);
  for (const [id, name, damageId, label, rate, expected] of controls) {
    const member = snapshot.characters.find(c => c.id === id);
    assert.equal(Boolean(member.personalBuild), personal);
    assert.equal(Boolean(member.template), source === 'template');
    const entries = report.entries.filter(e => e.ownerId === id);
    assert.equal(entries.length, 4);
    for (const entry of entries) {
      assert.equal(entry.skill.id, damageId);
      assert.equal(entry.hits, 1);
      assert.ok(entry.perHit.expected > 0);
      assert.deepEqual(entry.perHit, entries[0].perHit);
      if (!personal) {
        assert.equal(entry.multiplierPercent, rate);
        assert.ok(Math.abs(entry.perHit.expected - expected[source]) < 1e-9, `${source} ${label}`);
      }
    }
    const { atk, hp, critRate, critDmg } = member.build.stats;
    console.log(
      source,
      name,
      { atk, hp, critRate, critDmg },
      label,
      entries[0].multiplierPercent,
      entries[0].perHit.expected,
    );
  }
  return snapshot;
}

const planPath = new URL('./fixtures/xinsuoli-plan.json', import.meta.url);
if (existsSync(planPath)) {
  const planFixture = deserializeSnapshot(
    readFileSync(new URL('./fixtures/xinsuoli-plan.json', import.meta.url), 'utf8'),
  );
  assert.ok(planFixture.ok, JSON.stringify(planFixture.issues));
  const planReport = settle(planFixture.snapshot);
  assert.ok(!planReport.blocked, JSON.stringify(planReport.issues));
  assert.equal(planReport.reconciliation.matches, true);
  assert.deepEqual(planReport.reconciliation.skippedEntries, []);
  assert.equal(planFixture.snapshot.plan.timing.windowSeconds, 120);
  assert.equal(planReport.turns.length, 5);
  assert.deepEqual(
    planReport.turns.map(turn => turn.summary.hits > 0),
    [true, true, true, true, true],
  );
  assert.ok(
    Math.abs(planReport.turns.reduce((sum, turn) => sum + turn.summary.expected, 0) - planReport.totals.expected) < 2.5,
  );
  console.log(
    'plan',
    planReport.turns.map(turn => [turn.label, Math.round(turn.summary.expected)]),
    Math.round(planReport.totals.expected),
    Math.round(planReport.totals.expected / 120),
  );
}

// The frozen plan must carry its own buff coverage: no AFYG call, no injected effects.
const coveredPath = new URL('./fixtures/xinsuoli-covered.json', import.meta.url);
if (existsSync(coveredPath)) {
  const covered = deserializeSnapshot(readFileSync(coveredPath, 'utf8'));
  assert.ok(covered.ok, JSON.stringify(covered.issues));
  const report = settle(covered.snapshot);
  assert.ok(!report.blocked && report.reconciliation.matches, JSON.stringify(report.issues));
  assert.deepEqual(report.reconciliation.skippedEntries, []);
  assert.equal(report.entries.length, 359);
  assert.equal(report.turns.length, 5);
  assert.equal(covered.snapshot.plan.timing.windowSeconds, 120);
  assert.ok(covered.snapshot.plan.rounds.every(round => (round.effects ?? []).length > 0));
  assert.ok(Math.abs(report.totals.expected - 13234279) <= 1, String(report.totals.expected));
  console.log('covered', Math.round(report.totals.expected), Math.round(report.totals.expected / 120));
}
const current = prepare();
const text = values.freeze ? serializeSnapshot(current) : readFileSync(fixture, 'utf8');
const frozen = replay(text, 'template');
const equipped = replay(serializeSnapshot(projectLoadout(frozen)), 'project');
if (values.afyg) {
  const { comparePanels } = await import('./compare-xinsuoli.mjs');
  await comparePanels(values.afyg, project, equipped);
  const { auditBindings } = await import('./audit-xinsuoli.mjs');
  console.log('audit', JSON.stringify(await auditBindings(values.afyg, project)));
}
if (values.freeze) {
  writeFileSync(fixture, `${text}\n`, { flag: 'wx' });
} else {
  current.provenance.generatedAt = frozen.provenance.generatedAt;
  assert.deepEqual(JSON.parse(serializeSnapshot(current)), frozen, 'template input differs from frozen benchmark');
}

// Keep account data in memory. A partial roster cannot supply a personal team.
if (values.export) {
  const { data } = JSON.parse(readFileSync(values.export, 'utf8'));
  const roster = data.roles.find(role => role.id === data.selectedRole)?.roster;
  assert.ok(roster, 'missing selected roster');
  const missing = controls.filter(([id, , damageId]) => {
    const character = roster.characters.find(c => c.id === id);
    const type = frozen.entries.find(entry => entry.skill.id === damageId).skill.type;
    return !character?.skills.some(skill => skill.type === type && Number.isInteger(skill.level) && skill.level > 0);
  });
  if (missing.length) {
    console.error('Missing personal builds:', missing.map(([id, name]) => `${name} (${id})`).join(', '));
    process.exitCode = 2;
  } else {
    const rows = roster.characters
      .filter(c => characters.includes(c.id))
      .map(character => ({
        id: character.id,
        name: character.name,
        character,
        updatedAt: roster.updatedAt[character.id],
      }));
    replay(serializeSnapshot(prepare(rows, new Date(roster.fetchedAt).toISOString())), 'personal');
  }
}
