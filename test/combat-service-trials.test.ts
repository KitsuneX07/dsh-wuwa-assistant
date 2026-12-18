import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { combatDirectory } from '../src/host/combat/record-store.ts';
import { character, team, teamRows, harness } from './combat-service-fixtures.ts';

test('skill-level trial shifts frozen rate indices and keeps the baseline unchanged', () => {
  const { home, role, service } = harness({ rate: [10000, 20000, 30000] });
  const created = service.create(role, {
    id: 'levels',
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', damageId: '9001', skillType: '共鸣技能', skillName: '斩', hits: 1, canCrit: false }],
  });
  assert.equal(created.ok, true, created.ok ? '' : created.issues.map(item => item.detail).join('; '));
  const before = service.calculate(role, 'levels');
  assert.equal(before.ok, true);
  if (!before.ok) return;
  const trial = service.trial(role, 'levels', {
    character: 1205,
    skillLevels: [{ type: '共鸣技能', level: 3 }],
  });
  assert.equal(trial.ok, true, trial.ok ? '' : trial.issues.map(item => item.detail).join('; '));
  if (!trial.ok) return;
  assert.equal(trial.value.comparison.comparable, true);
  assert.ok(trial.value.comparison.gain !== null);
  const ratio = trial.value.comparison.alternative.expected / trial.value.comparison.baseline.expected;
  assert.ok(Math.abs(ratio - 3) < 0.01, String(ratio));
  const after = service.calculate(role, 'levels');
  assert.equal(after.ok, true);
  if (after.ok) assert.equal(after.value.expected, before.value.expected);
  const invalid = service.trial(role, 'levels', {
    character: 1205,
    skillLevels: [{ type: '共鸣技能', level: 4 }],
  });
  assert.equal(invalid.ok, false);
  rmSync(home, { recursive: true, force: true });
});

test('comparison lists applied buff coverage changes between plans', () => {
  const { home, role, service } = harness();
  const baseInput = {
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', multiplierPercent: 100, element: 2, damageType: 4, hits: 1, canCrit: false }],
  };
  assert.equal(service.create(role, { ...baseInput, id: 'plain' }).ok, true);
  assert.equal(
    service.create(role, {
      ...baseInput,
      id: 'buffed',
      effects: [
        {
          id: 'test-buff',
          kind: 'damageBonus',
          unit: 'percent',
          value: 20,
          scope: { kind: 'global' },
          source: { kind: 'manual' },
        },
      ],
    }).ok,
    true,
  );
  const compared = service.compare(role, 'plain', 'buffed');
  assert.equal(compared.ok, true, compared.ok ? '' : compared.issues.map(item => item.detail).join('; '));
  if (!compared.ok) return;
  assert.equal(compared.value.comparable, true);
  assert.ok(
    compared.value.checks.coverage.changes.some(
      line => line.includes('applied:effect:') && line.includes('test-buff') && line.includes('damageBonus:20'),
    ),
  );
  assert.ok(
    compared.value.differences.some(
      item => item.kind === 'coverage' && item.detail.includes('applied:effect:') && item.detail.includes('test-buff'),
    ),
  );
  rmSync(home, { recursive: true, force: true });
});

test('saved plans with different teams compare in the same window and list character changes', () => {
  const { home, role, service } = harness();
  const extraRow = {
    id: 1400,
    name: '测试四',
    character: { ...character(), id: 1400, name: '测试四' },
    updatedAt: 1,
  };
  const four = { ...role, rows: [...role.rows, extraRow] };
  const hits = [{ id: 'skill', multiplierPercent: 100, element: 2, damageType: 4, hits: 1, canCrit: false }];
  assert.equal(service.create(four, { id: 'team-a', characters: team, personalIds: team, hits }).ok, true);
  assert.equal(
    service.create(four, {
      id: 'team-b',
      characters: [1205, 1102, 1400],
      personalIds: [1205, 1102, 1400],
      hits,
    }).ok,
    true,
  );
  const compared = service.compare(four, 'team-a', 'team-b');
  assert.equal(compared.ok, true, compared.ok ? '' : compared.issues.map(item => item.detail).join('; '));
  if (!compared.ok) return;
  assert.equal(compared.value.comparable, true);
  assert.equal(compared.value.conclusion, 'same-window-gain');
  assert.ok(compared.value.differences.some(item => item.kind === 'character' && item.detail.includes('卡卡罗')));
  assert.ok(compared.value.differences.some(item => item.kind === 'character' && item.detail.includes('测试四')));
  rmSync(home, { recursive: true, force: true });
});

test('stat-change trials compare final attribute gains without writing the plan', () => {
  const { home, role, service } = harness();
  const baseInput = {
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', multiplierPercent: 100, element: 2, damageType: 4, hits: 1, canCrit: false }],
  };
  assert.equal(service.create(role, { ...baseInput, id: 'stat-base' }).ok, true);
  const trialed = service.trial(role, 'stat-base', {
    character: 1205,
    statChanges: [
      { stat: 'skillDmg', amount: 20 },
      { stat: 'elementDmg:热熔', amount: 10 },
    ],
  });
  assert.equal(trialed.ok, true, trialed.ok ? '' : trialed.issues.map(item => item.detail).join('; '));
  if (!trialed.ok) return;
  assert.equal(trialed.value.comparison.comparable, true);
  assert.ok(trialed.value.comparison.gain !== null && trialed.value.comparison.gain.expected > 0);
  const mixed = service.trial(role, 'stat-base', {
    character: 1205,
    statChanges: [
      { stat: 'atkFlat', amount: -100 },
      { stat: 'skillDmg', amount: 20 },
      { stat: 'elementDmg:热熔', amount: 10 },
    ],
  });
  assert.ok(mixed.ok);
  assert.ok(Math.abs(mixed.value.summary.expected / trialed.value.summary.expected - 0.95) < 0.001);
  for (const amount of [-2001, Number.NaN, Infinity]) {
    const rejected = service.trial(role, 'stat-base', { character: 1205, statChanges: [{ stat: 'atkFlat', amount }] });
    assert.ok(!rejected.ok);
    assert.equal(rejected.issues[0].path, 'trial.statChanges[0].amount');
  }
  const invalid = service.trial(role, 'stat-base', {
    character: 1205,
    statChanges: [{ stat: 'atkPct', amount: 10 }],
  });
  assert.equal(invalid.ok, false);
  if (invalid.ok) return;
  assert.equal(invalid.code, 'invalid');
  assert.match(invalid.issues[0].path, /trial\.statChanges\[0\]\.stat/);
  const negative = service.trial(role, 'stat-base', {
    character: 1205,
    statChanges: [{ stat: 'critRate', amount: -1000 }],
  });
  assert.equal(negative.ok, false);
  if (negative.ok) return;
  assert.match(negative.issues[0].path, /trial\.statChanges\[0\]\.amount/);
  const member = role.rows[0].character;
  assert.ok(member);
  member.attributes = member.attributes.filter(row => row.name !== '攻击');
  assert.ok(service.create(role, { ...baseInput, id: 'missing-atk' }).ok);
  const missing = service.trial(role, 'missing-atk', {
    character: 1205,
    statChanges: [{ stat: 'atkFlat', amount: 100 }],
  });
  assert.ok(!missing.ok);
  assert.equal(missing.code, 'missing-input');
  const reopened = service.editor(role, { action: 'open', id: 'stat-base' });
  assert.equal(reopened.ok, true);
  if (!reopened.ok) return;
  assert.equal(reopened.value.revision, 1);
  rmSync(home, { recursive: true, force: true });
});

test('17.3 growth recomputes packages and leave-one-out gains, keeping independent trials on the same basis', t => {
  const { home, role, service } = harness();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const id = 'packages';
  const saved = service.create(role, {
    id,
    characters: team,
    personalIds: team,
    hits: [{ id: 'slash', damageId: '9001', skillType: '共鸣技能', skillName: '斩', canCrit: false }],
  });
  assert.ok(saved.ok);
  const file = join(combatDirectory(home), role.roleKey, `${id}.json`);
  const bytes = readFileSync(file, 'utf8');
  const attack = { trial: { character: '长离', statChanges: [{ stat: 'atkFlat', amount: 200 }] } };
  const skill = { trial: { character: 1205, skillLevels: [{ type: '共鸣技能', level: 2 }] } };
  const bonus = { trial: { character: 1205, statChanges: [{ stat: 'skillDmg', amount: 20 }] } };
  const all = service.growth(role, id, {
    variants: [attack, skill, bonus, { combine: [2, 1] }, { combine: [1, 2, 3] }, attack],
  });
  assert.ok(all.ok);
  const [a, b, c, pair, triple] = all.value.variants;
  assert.deepEqual(
    all.value.variants.map(r => r.rank),
    [3, 1, 2, 2, 1, 3],
  );
  assert.equal(a.assessment.status, 'conditional');
  assert.ok(pair.combination && triple.combination);
  assert.ok((pair.combination.interaction ?? 0) > 0);
  assert.equal(pair.combination.interaction, (pair.delta ?? 0) - ((a.delta ?? 0) + (b.delta ?? 0)));
  assert.equal(pair.combination.marginal[0].delta, pair.alternative - b.alternative);
  assert.equal(pair.combination.marginal[1].delta, pair.alternative - a.alternative);
  assert.equal(triple.combination.marginal[2].without, pair.alternative);
  assert.equal(triple.combination.marginal[2].delta, triple.alternative - pair.alternative);
  assert.ok((triple.combination.marginal[2].delta ?? 0) > (c.delta ?? 0));
  const weapon = {
    trial: { character: 1205, weapon: { id: 21000002, attack: 800, passive: { status: 'no-effect' as const } } },
  };
  const equipment = service.growth(role, id, { variants: [attack, weapon, { combine: [1, 2] }] });
  assert.ok(equipment.ok, JSON.stringify(equipment).slice(0, 400));
  assert.deepEqual(equipment.value.rebuiltCharacterIds, [1205]);
  assert.ok(
    equipment.value.variants.every(r => r.basis === 'rebuild' && r.baseline === equipment.value.baseline.expected),
  );
  const direct = service.trial(role, id, { ...weapon.trial, statChanges: attack.trial.statChanges });
  assert.ok(direct.ok);
  assert.equal(equipment.value.variants[2].alternative, direct.value.comparison.alternative.expected);
  const max = service.growth(role, id, { variants: Array.from({ length: 16 }, () => attack) });
  assert.ok(max.ok && max.value.variants.every(r => r.rank === 1 && r.delta === a.delta));
  assert.equal(service.growth(role, id, { variants: Array.from({ length: 17 }, () => attack) }).ok, false);
  assert.equal(service.growth(role, id, { variants: [] }).ok, false);
  for (const variants of [
    [attack, { combine: [1, 1] }],
    [attack, { combine: [1, 3] }, skill],
    [attack, skill, { combine: [1, 2] }, { combine: [1, 3] }],
    [skill, skill, { combine: [1, 2] }],
    [weapon, weapon, { combine: [1, 2] }],
  ]) {
    assert.equal(service.growth(role, id, { variants }).ok, false);
  }
  assert.equal(readFileSync(file, 'utf8'), bytes);
});

test('17.4 unknown chains, unmatched skills and stale personal builds stay out of rankings', t => {
  const { home, role, service } = harness();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const id = 'trust';
  assert.ok(
    service.create(role, {
      id,
      characters: team,
      personalIds: team,
      hits: [{ id: 'manual', multiplierPercent: 100, skillType: '共鸣技能', element: 2, damageType: 4 }],
    }).ok,
  );
  const attack = { trial: { character: 1205, statChanges: [{ stat: 'atkFlat', amount: 100 }] } };
  const result = service.growth(role, id, {
    variants: [
      attack,
      { trial: { character: 1205, chains: 6 } },
      { trial: { character: 1205, skillLevels: [{ type: '共鸣技能', level: 3 }] } },
      { combine: [1, 2] },
    ],
  });
  assert.ok(result.ok);
  const [, chain, manual, pair] = result.value.variants;
  assert.deepEqual(
    result.value.variants.map(row => row.rank),
    [1, null, null, null],
  );
  assert.equal(chain.assessment.status, 'insufficient-evidence');
  assert.equal(result.value.variants[0].eligibleCount, 1);
  assert.equal(result.value.variants[0].assessment.advice, 'sole-eligible-no-priority');
  assert.equal(result.value.variants[0].rankAppliesTo, 'forward-only');
  assert.equal(chain.rankAppliesTo, null);
  assert.equal(pair.eligibleCount, 0);
  assert.equal(pair.assessment.advice, 'report-only');
  assert.ok(chain.assessment.gaps.includes('unverified-chain:1205:6'));
  assert.ok(manual.assessment.gaps.some(s => s.startsWith('no-rate-lv:1205')));
  assert.ok((pair.delta ?? 0) > 0 && !pair.assessment.rankable);
  role.rows = teamRows(character('2400'), 2);
  const stale = service.growth(role, id, { variants: [attack] });
  assert.ok(stale.ok && stale.value.personalStale);
  assert.equal(stale.value.variants[0].rank, null);
  assert.ok(stale.value.variants[0].assessment.gaps.includes('personal-build-stale'));
});

test('growth compares multiple temporary variants against the saved baseline', () => {
  const { home, role, service } = harness({ rate: [10000, 20000, 30000] });
  const created = service.create(role, {
    id: 'growth',
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', damageId: '9001', skillType: '共鸣技能', skillName: '斩', hits: 1, canCrit: false }],
  });
  assert.equal(created.ok, true, created.ok ? '' : created.issues.map(item => item.detail).join('; '));
  const before = service.calculate(role, 'growth');
  assert.equal(before.ok, true);
  if (!before.ok) return;
  const growth = service.growth(role, 'growth', {
    variants: [
      { label: 'Lv3', trial: { character: 1205, skillLevels: [{ type: '共鸣技能', level: 3 }] } },
      { label: 'Lv1', trial: { character: 1205, skillLevels: [{ type: '共鸣技能', level: 1 }] } },
    ],
  });
  assert.equal(growth.ok, true, growth.ok ? '' : growth.issues.map(item => item.detail).join('; '));
  if (!growth.ok) return;
  assert.equal(growth.value.planId, 'growth');
  assert.equal(growth.value.baseline.expected, before.value.expected);
  assert.equal(growth.value.characters.find(item => item.characterId === 1205)?.source, 'personal');
  assert.equal(growth.value.variants.length, 2);
  const lv3 = growth.value.variants.find(item => item.label === 'Lv3');
  const lv1 = growth.value.variants.find(item => item.label === 'Lv1');
  assert.ok(lv3);
  assert.ok(lv1);
  assert.equal(lv3.comparable, true);
  assert.equal(lv3.conclusion, 'same-rotation-gain');
  assert.deepEqual(lv3.gain?.entries[0].changes, [{ field: 'multiplierPercent', before: 100, after: 300 }]);
  assert.equal(lv3.gain?.characters.find(c => c.id === '1205')?.expected, lv3.delta);
  assert.deepEqual(lv3.gain?.entries[0].levelChange, {
    direction: 'upgrade',
    lower: { level: 1, multiplierPercent: 100 },
    higher: { level: 3, multiplierPercent: 300 },
  });
  assert.deepEqual(lv1.gain?.entries, []);
  assert.ok((lv3.delta ?? 0) > 0);
  assert.ok(Math.abs((lv3.percent ?? 0) - 200) < 1);
  assert.equal(lv1.delta, 0);
  const after = service.calculate(role, 'growth');
  assert.equal(after.ok, true);
  if (after.ok) assert.equal(after.value.expected, before.value.expected);
  const invalid = service.growth(role, 'growth', {
    variants: [{ trial: { character: 1205, skillLevels: [{ type: '共鸣技能', level: 4 }] } }],
  });
  assert.equal(invalid.ok, false);
  rmSync(home, { recursive: true, force: true });
});
