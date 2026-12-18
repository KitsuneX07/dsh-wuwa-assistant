import assert from 'node:assert/strict';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { personalFingerprint } from '../src/host/combat/assemble.ts';
import { combatDirectory, parseRecord } from '../src/host/combat/record-store.ts';
import { createCombatService } from '../src/host/combat/service.ts';
import { guestKey } from '../src/host/tools/combat.ts';
import { character, team, teamRows, harness } from './combat-service-fixtures.ts';

test('same window with different hit counts reports the window gain and the cast difference', () => {
  const { home, role, service } = harness();
  const once = service.create(role, {
    id: 'once',
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', multiplierPercent: 100, element: 2, damageType: 4, hits: 1, canCrit: true }],
  });
  const twice = service.create(role, {
    id: 'twice',
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', multiplierPercent: 100, element: 2, damageType: 4, hits: 2, canCrit: true }],
  });
  assert.equal(once.ok && twice.ok, true);
  const compared = service.compare(role, 'once', 'twice');
  assert.equal(compared.ok, true);
  if (!compared.ok || !once.ok || !twice.ok) return;
  const left = service.calculate(role, 'once');
  const right = service.calculate(role, 'twice');
  assert.equal(left.ok && right.ok, true);
  if (!left.ok || !right.ok) return;
  assert.equal(left.value.windowSeconds, 120);
  assert.equal(right.value.dps, (left.value.dps ?? 0) * 2);
  assert.equal(compared.value.conclusion, 'same-window-gain');
  assert.equal(compared.value.reason, 'rotation-differs');
  assert.equal(compared.value.gain?.dps, (right.value.dps ?? 0) - (left.value.dps ?? 0));
  assert.ok(compared.value.differences.some(item => item.kind === 'hit' && item.detail.includes('hits=')));
  assert.ok(compared.value.differences.some(item => item.kind === 'round'));
  assert.ok(once.value.assumptions.some(item => item.id === 'default-enemy'));
  rmSync(home, { recursive: true, force: true });
});

test('a different enemy or a different window does not get a gain', () => {
  const { home, role, service } = harness();
  service.create(role, {
    id: 'base',
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', multiplierPercent: 100, element: 2, damageType: 4, hits: 1, canCrit: true }],
  });
  service.saveAs(role, 'base', 'enemy');
  service.saveAs(role, 'base', 'shorter');
  const enemy = service.batch(role, 'enemy', 1, [
    {
      op: 'set-enemy',
      enemy: { id: 'boss', level: 90, resistance: { 热熔: 10 } },
    },
  ]);
  assert.equal(enemy.ok, true, enemy.ok ? '' : enemy.issues.map(item => item.detail).join('; '));
  const updated = service.read(role, 'enemy');
  assert.ok(updated.ok && !updated.value.assumptions.some(item => item.id === 'default-enemy'));
  const byEnemy = service.compare(role, 'base', 'enemy');
  assert.equal(byEnemy.ok && byEnemy.value.conclusion, 'not-comparable');
  assert.equal(byEnemy.ok && byEnemy.value.reason, 'enemy-differs');
  assert.equal(byEnemy.ok && byEnemy.value.assessment.status, 'not-comparable');
  assert.equal(byEnemy.ok && byEnemy.value.gain, null);
  service.batch(role, 'shorter', 1, [{ op: 'set-timing', windowSeconds: 90, windowSource: 'stated' }]);
  const byWindow = service.compare(role, 'base', 'shorter');
  assert.equal(byWindow.ok && byWindow.value.conclusion, 'not-comparable');
  assert.equal(byWindow.ok && byWindow.value.reason, 'duration-differs');
  assert.equal(byWindow.ok && byWindow.value.gain, null);
  rmSync(home, { recursive: true, force: true });
});

test('confirmed refresh keeps the rotation and undo restores the old fingerprint', () => {
  const { home, lookup, role, service } = harness();
  const created = service.create(role, {
    id: 'skill',
    characters: team,
    personalIds: team,
    enemy: { id: 'enemy', level: 90, resistance: { 热熔: 10 } },
    hits: [{ id: 'skill', damageId: '9001', skillType: '共鸣技能', skillName: '斩', hits: 1, canCrit: true }],
  });
  assert.equal(created.ok, true, created.ok ? '' : created.issues.map(item => item.detail).join('; '));
  const labeled = service.batch(role, 'skill', 1, [
    { op: 'round', roundId: 'round-2', label: '自定义' },
    { op: 'set-conditions', conditions: ['站场'] },
  ]);
  assert.equal(labeled.ok, true, labeled.ok ? '' : labeled.issues.map(item => item.detail).join('; '));
  const before = service.calculate(role, 'skill');
  assert.equal(before.ok, true);
  if (!before.ok) return;
  const next = character();
  next.skills = [{ type: '共鸣技能', name: '斩', level: 2 }];
  role.rows = teamRows(next, 2);
  const stale = service.refresh(role, 'skill', before.value.revision, false);
  assert.equal(stale.ok, true);
  if (stale.ok) assert.equal(stale.value.personalStale, true);
  const confirmed = service.refresh(role, 'skill', before.value.revision, true);
  assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(item => item.detail).join('; '));
  const refreshed = service.calculate(role, 'skill');
  assert.equal(refreshed.ok, true);
  if (!refreshed.ok || !confirmed.ok) return;
  assert.equal(refreshed.value.personalStale, false);
  const editor = service.editor(role, { action: 'open', id: 'skill' });
  assert.ok(editor.ok);
  assert.deepEqual(editor.value.snapshot.enemies, [{ id: 'enemy', level: 90, resistance: { 热熔: 10 } }]);
  assert.ok(refreshed.value.expected > before.value.expected);
  const outline = service.read(role, 'skill');
  assert.equal(outline.ok && outline.value.rounds[1]?.steps.some(step => step.hits.length > 0), true);
  if (outline.ok) assert.ok(outline.value.rounds[1]?.steps.length);
  const undone = service.undo(role, 'skill', refreshed.value.revision);
  assert.equal(undone.ok, true);
  if (!undone.ok) return;
  assert.equal(undone.value.expected, before.value.expected);
  assert.equal(undone.value.personalStale, true);
  const file = parseRecord(readFileSync(join(combatDirectory(home), role.roleKey, 'skill.json'), 'utf8'));
  assert.equal(file.personalFingerprint === personalFingerprint(role.rows, team), false);
  assert.ok(file.history.some(item => item.baseline.plan?.rounds[1]?.label === '自定义'));
  assert.equal(file.baseline.conditions.includes('站场'), true);
  const reopened = createCombatService({ home, nanoka: lookup }).calculate(role, 'skill');
  assert.equal(reopened.ok && reopened.value.personalStale, true);
  assert.equal(reopened.ok && reopened.value.expected, before.value.expected);
  rmSync(home, { recursive: true, force: true });
});

test('illegal batch input is rejected with a path and does not change the plan', () => {
  const { home, role, service } = harness();
  service.create(role, {
    id: 'batch',
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', multiplierPercent: 100, element: 2, damageType: 4, hits: 1, canCrit: true }],
  });
  const bogus = service.batch(role, 'batch', 1, [{ op: 'bogus' }]);
  assert.equal(bogus.ok, false);
  if (!bogus.ok) {
    assert.equal(bogus.code, 'invalid');
    assert.equal(bogus.issues[0]?.path, 'edits[0].op');
  }
  const nested = service.batch(role, 'batch', 1, [{ op: 'round', roundId: 'round-1', steps: 'nope' }]);
  assert.equal(nested.ok, false);
  if (!nested.ok) assert.equal(nested.issues[0]?.path, 'edits[0].steps');
  const half = service.batch(role, 'batch', 1, [
    { op: 'set-parameter', mechanism: '不存在', parameter: '层数', value: 1 },
    { op: 'set-timing', windowSeconds: 10, windowSource: 'stated' },
  ]);
  assert.equal(half.ok, false);
  const still = service.calculate(role, 'batch');
  assert.equal(still.ok && still.value.revision, 1);
  assert.equal(still.ok && still.value.windowSeconds, 120);
  const bare = service.trial(role, 'batch', { character: 1205, weapon: { id: 1 } });
  assert.equal(bare.ok, false);
  if (!bare.ok)
    assert.equal(
      bare.issues.some(item => item.path === 'trial.weapon.attack'),
      true,
    );
  rmSync(home, { recursive: true, force: true });
});

test('inspect previews all candidate branches and uses saved stats and skill levels after roster changes', t => {
  const { home, role, service } = harness();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const preview = service.inspect(role, { characters: [1413, 1211, 1209], character: '清宵' });
  assert.ok(preview.ok);
  assert.deepEqual(JSON.parse(JSON.stringify(preview)), preview);
  const member = preview.value.members[0];
  assert.equal(member.ownerId, 1413);
  assert.equal(preview.value.excluded['1413011013'], 'multiplier-placeholder');
  const rates = Object.assign({}, ...member.candidates.map(group => group.percentByDamageId));
  assert.equal(rates['1413010010'], 30.13);
  assert.equal(rates['1413011013'], undefined);
  assert.ok(
    member.candidates.some(
      group => group.skill.type === '共鸣解放' && group.percentByDamageId['1413014003'] === 1336.01,
    ),
  );
  const listed = service.list(role);
  assert.ok(listed.ok);
  assert.deepEqual(listed.value, []);
  const input = { characters: team, personalIds: [1205] };
  assert.ok(service.create(role, { ...input, id: 'frozen', hits: [{ id: 'a', damageId: '9001' }] }).ok);
  const changed = character('3000');
  changed.skills[0].level = 2;
  role.rows = teamRows(changed, 2);
  const filter = { character: 1205, skill: '斩' };
  const frozen = service.inspect(role, { ...filter, planId: 'frozen' });
  const current = service.inspect(role, { ...filter, ...input });
  assert.ok(frozen.ok && current.ok);
  assert.deepEqual(JSON.parse(JSON.stringify(current)), current);
  assert.deepEqual(JSON.parse(JSON.stringify(frozen)), frozen);
  assert.equal(frozen.value.personalStale, true);
  assert.equal(frozen.value.members[0].stats.atk, 2000);
  assert.equal(current.value.members[0].stats.atk, 3000);
  assert.equal(frozen.value.members[0].candidates.find(g => g.damageType === 4)?.percentByDamageId['9001'], 100);
  assert.equal(current.value.members[0].candidates.find(g => g.damageType === 4)?.percentByDamageId['9001'], 200);
});

test('local counts preserve ordered steps, prior overrides, the shared template and other rounds', t => {
  const { home, role, service } = harness();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const id = 'ordered';
  const hits = ['入场', '输出', '输出', '入场'].map((step, i) => ({ step, id: `h${i}`, damageId: '9001', hits: 1 }));
  const created = service.create(role, { id, characters: team, personalIds: [1205], hits });
  assert.ok(created.ok);
  const cycle = created.value.rounds[1];
  assert.deepEqual(
    cycle.steps.map(s => s.label),
    ['入场', '输出', '入场'],
  );
  const patch = { roundId: 'round-3', hitCounts: { 'cycle-h1': 2 } };
  const trial = service.trial(role, id, { character: 1205, round: patch });
  assert.ok(trial.ok);
  assert.deepEqual(
    trial.value.summary.rounds.map(r => r.hits),
    [4, 4, 5, 4],
  );
  for (const hitCounts of [{ missing: 2 }, { 'cycle-h2': 0 }, { 'cycle-h2': 1.5 }, {}]) {
    const bad = service.batch(role, id, 1, [
      { op: 'round', ...patch },
      { op: 'round', roundId: patch.roundId, hitCounts },
    ]);
    assert.ok(!bad.ok);
    assert.match(bad.issues[0].path, /hitCounts/);
  }
  const changed = service.batch(role, id, 1, [
    { op: 'round', ...patch },
    { op: 'round', roundId: patch.roundId, hitCounts: { 'cycle-h2': 3 } },
  ]);
  assert.ok(changed.ok);
  assert.deepEqual(
    changed.value.rounds.map(r => r.hits),
    [4, 4, 7, 4],
  );
  const read = service.read(role, id);
  assert.ok(read.ok);
  assert.deepEqual(read.value.rounds[1], cycle);
  assert.equal(read.value.rounds[2].templateId, cycle.templateId);
  assert.deepEqual(
    read.value.rounds[2].steps[1].hits.map(h => h.hits),
    [2, 3],
  );
  const undo = service.undo(role, id, 2);
  assert.ok(undo.ok);
  assert.deepEqual(
    undo.value.rounds.map(r => r.hits),
    [4, 4, 4, 4],
  );
});

test('unsupported owner scopes fail before saving and characterIds filters only the intended member', t => {
  const { home, role, service } = harness();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const input = {
    id: 'scoped',
    characters: team,
    hits: team.map(ownerId => ({
      id: String(ownerId),
      ownerId,
      multiplierPercent: 100,
      element: 2,
      damageType: 4,
    })),
  };
  const effect = { id: 'crit', kind: 'critRateBonus', unit: 'percent', value: 80, source: { kind: 'manual' } } as const;
  for (const scope of [{ kind: 'character', id: 1205 }, { kind: 'hits' }]) {
    const bad = service.create(role, { ...input, effects: [{ ...effect, scope: scope as never }] });
    assert.ok(!bad.ok);
    assert.match(bad.issues[0].path, /effects\[0\]\.scope\./);
  }
  const saved = service.create(role, {
    ...input,
    effects: [{ ...effect, scope: { kind: 'global' }, characterIds: [1205] }],
  });
  assert.ok(saved.ok);
  const opened = service.editor(role, { action: 'open', id: input.id });
  assert.ok(opened.ok);
  const affected = opened.value.report.entries.filter(e =>
    e.effects.some(f => f.applied && f.kind === 'critRateBonus'),
  );
  assert.deepEqual(
    affected.map(e => e.ownerId),
    [1205, 1205, 1205, 1205],
  );
});

test('a skipped template hit exposes the reason in lossless JSON for the Agent', t => {
  const { home, service } = harness();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const guest = { roleKey: guestKey, roleName: '', rows: [] };
  const plan = {
    id: 'placeholder',
    characters: [1211, 1413, 1209],
    hits: [{ id: 'hit', damageId: '1413011013', hits: 1 }],
  };
  const missingOwner = service.create(guest, plan);
  assert.ok(!missingOwner.ok);
  assert.match(missingOwner.issues[0].detail, /ownerId 1211/);
  const saved = service.create(guest, { ...plan, hits: [{ ...plan.hits[0], ownerId: 1413 }] });
  assert.ok(saved.ok);
  const result = service.detail(guest, plan.id, 'round-1::open-hit');
  assert.ok(result.ok);
  assert.equal(result.value.status, 'skipped');
  assert.equal(result.value.baseValue, null);
  assert.equal(result.value.multiplierPercent, null);
  assert.ok((result.value.issues as { code: string }[]).some(issue => issue.code === 'multiplier-placeholder'));
  assert.deepEqual(JSON.parse(JSON.stringify(result.value)), result.value);
});

test('omitted hits stay uncounted and a same-version sonata tier is frozen', () => {
  const { home, role, service, lookup } = harness();
  const missing = service.create(role, { id: 'empty', characters: team, personalIds: team });
  assert.equal(missing.ok, false);
  if (!missing.ok) {
    assert.match(missing.issues.map(item => item.detail).join(' '), /alternate branches/);
    assert.match(missing.notices.join(' '), /9001/);
    assert.match(missing.notices.join(' '), /9002/);
  }
  assert.equal(
    readdirSync(join(combatDirectory(home), role.roleKey), { withFileTypes: true }).some(item =>
      item.name.endsWith('.json'),
    ),
    false,
  );
  const equipped = character();
  equipped.echoes = {
    cost: 4,
    items: [1, 2, 3].map(slot => ({
      id: slot,
      name: '声骸',
      cost: 1,
      quality: 5,
      level: 25,
      sonata: { id: 19, name: '无归的谬误', pieces: 3 },
      mainStats: [{ name: '攻击', value: '100' }],
      subStats: [],
    })),
  };
  role.rows = teamRows(equipped, 1);
  const created = service.create(role, {
    id: 'set',
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', multiplierPercent: 100, element: 2, damageType: 4, hits: 1, canCrit: true }],
  });
  assert.equal(created.ok, true, created.ok ? '' : created.notices.join('; '));
  const file = parseRecord(readFileSync(join(combatDirectory(home), role.roleKey, 'set.json'), 'utf8'));
  const tiers = file.baseline.characters[0]?.rebuild?.sonataTiers.map(item => item.pieces) ?? [];
  assert.deepEqual(tiers, [2, 3]);
  const mixed = createCombatService({
    home,
    nanoka: {
      ...lookup,
      weapon() {
        return {
          version: '3.9',
          lang: 'zh',
          data: { id: 21000001, stats: { '0': { '90': [{ name: '攻击', value: 400 }] } } },
        };
      },
    },
    now: () => new Date('2026-06-01T00:00:00.000Z'),
  });
  const rejected = mixed.create(role, {
    id: 'mixed',
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', multiplierPercent: 100, element: 2, damageType: 4, hits: 1, canCrit: true }],
  });
  assert.equal(rejected.ok, true);
  if (rejected.ok) assert.match(rejected.notices.join(' '), /weapon 21000001/);
  const mixedFile = parseRecord(readFileSync(join(combatDirectory(home), role.roleKey, 'mixed.json'), 'utf8'));
  assert.equal(mixedFile.baseline.characters[0]?.rebuild, undefined);
  rmSync(home, { recursive: true, force: true });
});
