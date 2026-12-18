import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { combatDirectory, readRecord } from '../src/host/combat/record-store.ts';
import { createCombatService, roleKeyFor } from '../src/host/combat/service.ts';
import { settle } from '../src/host/combat/index.ts';
import { deserializeSnapshot, serializeSnapshot } from '../src/host/combat/snapshot.ts';
import type { CombatRole } from '../src/host/combat/service.ts';
import type { CombatComparison, GrowthReport } from '../src/shared/combat/service.ts';
import type { CombatDraft } from '../src/shared/combat/editor.ts';
import { team, harness } from './combat-service-fixtures.ts';
import { flowNanoka, blindRotation, guestCombat } from './combat-flow-fixtures.ts';

test('19 personal exchanges debit the donor, preserve original builds and reject double spending', t => {
  const { home, role, lookup } = harness();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const candidates = [21020011, 21020012];
  for (const [i, row] of role.rows.entries()) {
    const c = row.character;
    assert.ok(c?.weapon);
    c.weaponType.id = i === 2 ? 1 : 2;
    c.weapon.id = candidates[i] ?? 21010011;
    c.weapon.typeId = c.weaponType.id;
    c.attributes = [
      { name: '攻击', value: String(710 + i * 110) },
      { name: '生命', value: '10000' },
      { name: '防御', value: '400' },
      { name: '暴击', value: '5%' },
      { name: '暴击伤害', value: '160%' },
      { name: '共鸣效率', value: '100%' },
    ];
    c.echoes = {
      cost: 1,
      items: [
        {
          id: 60002055,
          slot: 3,
          cost: 1,
          name: '金庭候',
          quality: 5,
          level: 25,
          sonata: { id: 34, name: '合鸣', pieces: 1 },
          mainStats: [{ name: '攻击', value: String(10 + i * 10) }],
          subStats: [],
        },
      ],
    };
  }
  const service = createCombatService({
    home,
    nanoka: {
      ...lookup,
      character(id) {
        return {
          version: '3.8',
          lang: 'zh',
          data: { id, stats: { '0': { '90': { life: 10000, atk: 300, def: 400 } } } },
        };
      },
      weapon(id) {
        return {
          version: '3.8',
          lang: 'zh',
          data: {
            id,
            effect: '暴击伤害提升10%',
            stats: { '0': { '90': [{ name: '攻击', value: id === 21020011 ? 400 : id === 21020012 ? 500 : 600 }] } },
          },
        };
      },
    },
  });
  const id = 'personal-exchange';
  const hits = team.slice(0, 2).map((ownerId, i) => ({
    id: `hit-${i}`,
    ownerId,
    skillType: '常态攻击',
    multiplierPercent: 100,
    element: 2,
    damageType: 1,
    hits: 1,
    canCrit: false,
  }));
  const saved = service.create(role, {
    id,
    characters: team,
    personalIds: team,
    rotation: { cycle: { durationSeconds: 30, repeat: 1, hits } },
  });
  assert.ok(saved.ok, JSON.stringify(saved.notices));
  const file = join(combatDirectory(home), role.roleKey, `${id}.json`);
  const bytes = readFileSync(file, 'utf8');
  const inspect = service.inspect(role, { planId: id });
  assert.ok(inspect.ok);
  assert.deepEqual(
    inspect.value.members.map(c => c.audit.status),
    ['matched', 'matched', 'matched'],
  );
  const character = 1205;
  const exchange = {
    character,
    echoSwaps: [{ slot: 3, from: { characterId: 1102, slot: 3 } }],
    cost: { unit: '材料', amount: 2 },
  };
  const weapon = { character, weaponFrom: 1102, cost: { unit: '材料', amount: 3 } };
  const result = service.growth(role, id, { variants: [{ trial: exchange }, { trial: weapon }, { combine: [1, 2] }] });
  assert.ok(result.ok, JSON.stringify(result.notices));
  assert.deepEqual(result.value.rebuiltCharacterIds, [1205, 1102]);
  const [echo, gear, both] = result.value.variants;
  assert.equal(echo.assessment.equipment?.availability, 'equipped');
  assert.deepEqual(both.assessment.equipment?.cost, { unit: '材料', amount: 5 });
  assert.deepEqual(
    gear.assessment.equipment?.loadouts.map(x => x.weaponId),
    candidates.slice().reverse(),
  );
  assert.ok(echo.gain && both.gain);
  assert.ok(echo.gain.characters.some(r => r.id === '1102' && r.expected < 0));
  assert.ok(echo.gain.characters.some(r => r.id === '1205' && r.expected > 0));
  assert.ok(Math.abs(both.gain.expected) < 0.001);
  assert.deepEqual(JSON.parse(JSON.stringify(result.value)), result.value);
  const trial = service.trial(role, id, exchange);
  assert.ok(trial.ok);
  assert.deepEqual(trial.value.comparison.gain, echo.gain);
  const mixed = service.growth(role, id, {
    variants: [{ trial: exchange }, { trial: { ...weapon, cost: { unit: '金币', amount: 10 } } }, { combine: [1, 2] }],
  });
  assert.ok(mixed.ok && mixed.value.variants[2].assessment.equipment?.cost === null);
  for (const bad of [
    { character, weaponFrom: 1301 },
    { ...exchange, cost: { unit: '材料', amount: -1 } },
    { ...exchange, echoes: [] },
    { ...weapon, weapon: null },
  ])
    assert.equal(service.trial(role, id, bad).ok, false);
  assert.equal(
    service.growth(role, id, { variants: [{ trial: exchange }, { trial: exchange }, { combine: [1, 2] }] }).ok,
    false,
  );
  assert.equal(readFileSync(file, 'utf8'), bytes);
  role.rows[0].updatedAt = 2;
  const stale = service.trial(role, id, exchange);
  assert.ok(
    stale.ok && !stale.value.assessment.rankable && stale.value.assessment.equipment?.availability === 'unverified',
  );
});

test('19 slot changes remove old lead and set effects and keep separate slots composable', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-slots-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const run = guestCombat(home, flowNanoka);
  const planId = 'slot-test';
  const saved = await run({ action: 'create', planId, characters: [1211, 1413, 1209], rotation: blindRotation() });
  assert.ok(saved.ok, JSON.stringify(saved.notices));
  const character = 1413;
  const echo = { id: 6000217, cost: 4, setId: 35, contributions: [{ stat: 'atkFlat', amount: 150, unit: 'points' }] };
  const trial = { character, echoSwaps: [{ slot: 0, echo }] };
  const response = await run({ action: 'trial', planId, trial });
  assert.ok(response.ok, JSON.stringify(response.notices));
  const gain = (response.comparison as CombatComparison).gain;
  assert.ok(gain && gain.coverage.alternative !== 'same-as-baseline');
  assert.ok(gain.coverage.baseline.entries[1].applied.some(x => x.includes('echo.6000221')));
  assert.ok(
    gain.coverage.alternative.entries.every(row =>
      row.applied.every(x => !x.includes('echo.6000221') && !x.includes('sonata.34.piece5')),
    ),
  );
  const slot = (slot: number) => ({
    trial: { character, echoSwaps: [{ slot, changes: [{ stat: 'atkFlat', amount: 50 }] }] },
  });
  const result = await run({ action: 'growth', planId, variants: [slot(3), slot(4), { combine: [1, 2] }] });
  assert.ok(result.ok, JSON.stringify(result.notices));
  const row = (result.detail as GrowthReport).variants[2];
  assert.equal(row.delta?.toFixed(2), '528.89');
  assert.equal(row.assessment.equipment?.availability, 'hypothetical');
  assert.equal(row.assessment.equipment?.cost, null);
  for (const item of [
    { ...echo, cost: 1 },
    { ...echo, setId: 1 },
    { ...echo, id: 123 },
  ])
    assert.equal(
      (await run({ action: 'trial', planId, trial: { character, echoSwaps: [{ slot: 0, echo: item }] } })).ok,
      false,
    );
});

test('a parsed weapon passive can report a fixed-rotation gain', () => {
  const { home, role, lookup } = harness();
  const plans = createCombatService({
    home,
    nanoka: {
      ...lookup,
      weapon(id) {
        if (id !== 21000001) return undefined;
        return {
          version: '3.8',
          lang: 'zh',
          data: {
            id,
            stats: { '0': { '90': [{ name: '攻击', value: 400 }] } },
            effect: '攻击提升12%',
          },
        };
      },
    },
    now: () => new Date('2026-06-01T00:00:00.000Z'),
  });
  const created = plans.create(role, {
    id: 'weapon',
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', multiplierPercent: 100, element: 2, damageType: 4, hits: 1, canCrit: true }],
  });
  assert.equal(created.ok, true, created.ok ? '' : created.notices.join('; '));
  for (const contributions of [undefined, []]) {
    const incomplete = plans.trial(role, 'weapon', {
      character: 1205,
      weapon: { id: 21000002, attack: 800, passive: { status: 'applied', contributions } },
    });
    assert.ok(!incomplete.ok);
    assert.equal(incomplete.code, 'missing-input');
    assert.equal(incomplete.issues[0].path, 'trial.weapon.passive.contributions');
  }
  for (const [stat, unit, field] of [
    ['atkPercent', 'percent', 'stat'],
    ['basicDamageBonus', 'percent', 'stat'],
    ['atkPct', 'points', 'unit'],
  ] as const) {
    const invalid = plans.trial(role, 'weapon', {
      character: 1205,
      weapon: {
        id: 21000002,
        attack: 800,
        passive: { status: 'applied', contributions: [{ stat, unit, amount: 12 }] },
      },
    });
    assert.ok(!invalid.ok);
    assert.equal(invalid.issues[0].path, `trial.weapon.passive.contributions[0].${field}`);
  }
  const trial = plans.trial(role, 'weapon', {
    character: 1205,
    weapon: {
      id: 21000002,
      attack: 800,
      passive: { status: 'applied', contributions: [{ stat: 'atkPct', amount: 12, unit: 'percent' }] },
    },
  });
  assert.equal(trial.ok, true, trial.ok ? '' : trial.issues.map(item => item.detail).join('; '));
  if (!trial.ok) return;
  assert.equal(trial.value.comparison.conclusion, 'same-rotation-gain');
  assert.ok((trial.value.comparison.gain?.expected ?? 0) > 0);
  assert.deepEqual(trial.value.comparison.differences, []);
  const saved = plans.calculate(role, 'weapon');
  assert.equal(saved.ok && saved.value.revision, 1);
  rmSync(home, { recursive: true, force: true });
});

test('a full 105-second saved plan can trial a weapon without changing the baseline, revision or files', () => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-trial-full-'));
  try {
    const role: CombatRole = {
      roleKey: roleKeyFor(['tests', 'trial-full']),
      roleName: '玩家',
      rows: [],
      rosterAt: new Date(1_000).toISOString(),
    };
    const service = createCombatService({ home, now: () => new Date('2026-06-01T00:00:00.000Z') });
    const team = [1413, 1211, 1209];
    const created = service.create(role, {
      id: 'full105',
      characters: team,
      rotation: {
        opener: {
          durationSeconds: 30,
          hits: [{ id: 'skill', ownerId: 1413, damageId: '1413060010', hits: 2 }],
        },
        cycle: {
          durationSeconds: 25,
          repeat: 3,
          hits: [
            { id: 'skill', ownerId: 1413, damageId: '1413060010', hits: 1 },
            { id: 'tianjun', ownerId: 1413, damageId: '14130100030', hits: 1 },
          ],
        },
      },
    });
    assert.equal(created.ok, true, created.ok ? '' : created.issues.map(item => item.detail).join('; '));
    if (!created.ok) return;
    assert.equal(created.value.windowSeconds, 105);
    assert.deepEqual(
      created.value.rounds.map(round => round.durationSeconds),
      [30, 25, 25, 25],
    );
    assert.equal(created.value.revision, 1);

    const directory = combatDirectory(home);
    const file = join(directory, role.roleKey, 'full105.json');
    const bytesBefore = readFileSync(file, 'utf8');
    const baseline = service.calculate(role, 'full105');
    assert.equal(baseline.ok, true);
    if (!baseline.ok) return;
    assert.ok(baseline.value.expected > 0);
    assert.equal(baseline.value.windowSeconds, 105);
    const readBefore = service.read(role, 'full105');
    if (!readBefore.ok) throw new Error('read failed');
    const recordBefore = readRecord(directory, role.roleKey, 'full105');
    if (!recordBefore) throw new Error('missing record');
    const restored = deserializeSnapshot(serializeSnapshot(recordBefore.baseline));
    if (!restored.ok) throw new Error('snapshot failed to restore');
    assert.equal(settle(restored.snapshot).totals.expected, baseline.value.expected);

    const secondary = [{ stat: 'critRate', amount: 24.3, unit: 'percent' as const }];
    const applied = service.trial(role, 'full105', {
      character: 1413,
      weapon: {
        id: 21000002,
        attack: 800,
        secondary,
        passive: { status: 'applied', contributions: [{ stat: 'atkPct', amount: 12, unit: 'percent' }] },
      },
    });
    assert.equal(applied.ok, true, applied.ok ? '' : applied.issues.map(item => item.detail).join('; '));
    if (!applied.ok) return;
    assert.equal(applied.value.comparison.conclusion, 'same-rotation-gain');
    assert.equal(applied.value.comparison.baseline.expected, baseline.value.expected);
    assert.notEqual(applied.value.comparison.alternative.expected, baseline.value.expected);
    assert.ok(applied.value.comparison.gain);
    assert.equal(
      applied.value.comparison.gain?.expected,
      applied.value.comparison.alternative.expected - baseline.value.expected,
    );
    assert.ok(applied.notices.some(notice => /weapon passive counted as static contributions/.test(notice)));
    assert.equal(applied.value.summary.revision, 1);
    assert.equal(JSON.parse(bytesBefore).baseline.plan.rounds.length, 4);

    const noEffect = service.trial(role, 'full105', {
      character: 1413,
      weapon: { id: 21000002, attack: 800, secondary, passive: { status: 'no-effect' } },
    });
    assert.equal(noEffect.ok, true, noEffect.ok ? '' : noEffect.issues.map(item => item.detail).join('; '));
    if (!noEffect.ok) return;
    assert.ok(noEffect.notices.some(notice => /no static effect/.test(notice)));
    assert.ok(!noEffect.value.assessment.gaps.some(gap => gap.includes('weapon:passive:no-effect')));
    const conditional = service.trial(role, 'full105', {
      character: 1413,
      weapon: { id: 21000002, attack: 800, secondary, passive: { status: 'conditional-only' } },
    });
    assert.equal(conditional.ok, true, conditional.ok ? '' : conditional.issues.map(item => item.detail).join('; '));
    if (!conditional.ok) return;
    assert.ok(conditional.notices.some(notice => /conditional-only.*excluded/.test(notice)));
    assert.ok(
      !conditional.value.assessment.rankable && conditional.value.assessment.reasons.includes('conditional-equipment'),
    );
    assert.equal(conditional.value.comparison.alternative.expected, noEffect.value.comparison.alternative.expected);
    assert.ok(applied.value.comparison.alternative.expected > noEffect.value.comparison.alternative.expected);

    const rejected = service.trial(role, 'full105', {
      character: 1413,
      weapon: {
        id: 21000002,
        attack: 800,
        secondary,
        passive: {
          status: 'conditional-only',
          contributions: [{ stat: 'atkPct', amount: 12, unit: 'percent' }],
        },
      },
    });
    assert.equal(rejected.ok, false);
    if (!rejected.ok) {
      assert.equal(rejected.code, 'invalid');
      assert.equal(rejected.issues[0]?.path, 'trial.weapon.passive.contributions');
    }

    const opened = service.editor(role, { action: 'open', id: 'full105' });
    assert.equal(opened.ok, true);
    if (opened.ok) {
      const plan = opened.value.snapshot.plan;
      assert.ok(plan);
      const draft: CombatDraft = {
        id: opened.value.id ?? 'full105',
        revision: opened.value.revision ?? 1,
        name: opened.value.name,
        team,
        personalIds: [],
        plan: structuredClone(plan),
        edits: [],
        trials: [
          {
            character: 1413,
            weapon: {
              id: 21000002,
              attack: 800,
              secondary,
              passive: { status: 'applied', contributions: [{ stat: 'atkPct', amount: 12, unit: 'percent' }] },
            },
          },
        ],
      };
      const preview = service.editor(role, { action: 'preview', draft });
      assert.equal(preview.ok, true, preview.ok ? '' : preview.issues.map(item => item.detail).join('; '));
      if (preview.ok) {
        assert.notEqual(preview.value.report.totals.expected, baseline.value.expected);
        assert.equal(preview.value.revision, 1);
      }
      const afterDiscard = service.editor(role, { action: 'open', id: 'full105' });
      assert.equal(afterDiscard.ok, true);
      if (afterDiscard.ok) {
        assert.equal(afterDiscard.value.report.totals.expected, baseline.value.expected);
        assert.equal(afterDiscard.value.revision, 1);
      }
    }

    assert.equal(readFileSync(file, 'utf8'), bytesBefore);
    assert.deepEqual(readdirSync(join(directory, role.roleKey)), ['full105.json']);
    const readAfter = service.read(role, 'full105');
    assert.deepEqual(readAfter, readBefore);
    const savedAfter = service.calculate(role, 'full105');
    assert.equal(savedAfter.ok && savedAfter.value.expected, baseline.value.expected);
    assert.equal(savedAfter.ok && savedAfter.value.revision, 1);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
