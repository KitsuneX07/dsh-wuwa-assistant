import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addMechanism,
  confirmMechanismState,
  createMechanismCandidate,
  setMechanismTargets,
} from '../src/host/combat/index.ts';
import { templateCharacter, templates } from '../src/host/combat/templates.ts';
import { deserializeSnapshot, serializeSnapshot } from '../src/host/combat/snapshot.ts';
import { settle } from '../src/host/combat/index.ts';
import { entry } from './combat-fixtures.ts';
import { withSnapshot, qingxiaoCharacter, equipmentCharacter } from './combat-mechanics-fixtures.ts';

test('9.2 equipment rules require matching weapon/sonata rebuilds and apply their static and conditional effects', () => {
  const conditions = [
    'weapon:21020106:offset-active',
    'weapon:21020106:max-stack-active',
    'weapon:21050076:self-buff-active',
    'weapon:21010066:heal-triggered',
    'sonata:34:offset-applied',
    'sonata:28:burst-applied',
    'sonata:25:heal-triggered',
  ];
  const qingxiao = equipmentCharacter(1413, '清宵', '气动', 21020106, { id: 34, pieces: 5 });
  const daniya = equipmentCharacter(1211, '达妮娅', '热熔', 21050076, { id: 28, pieces: 5 });
  const moning = equipmentCharacter(1209, '莫宁', '热熔', 21010066, { id: 25, pieces: 5 });
  const makeEntry = (id: string, ownerId: number, element: number, damageType: number, canCrit = false) =>
    entry({
      id,
      ownerId,
      element,
      damageType,
      canCrit,
      skill: { type: '共鸣技能', name: '测试技能' },
      multiplier: { kind: 'manual', percent: 1000 },
    });
  const entries = [
    makeEntry('q-aero', 1413, 4, 0),
    makeEntry('q-other', 1413, 2, 0),
    makeEntry('q-crit', 1413, 4, 0, true),
    makeEntry('d-lib', 1211, 2, 2),
    makeEntry('d-skill', 1211, 2, 4),
  ];
  const baseSnapshot = withSnapshot({ characters: [qingxiao, daniya, moning], entries, conditions });
  const base = settle(baseSnapshot);

  const wrongWeapon = addMechanism(baseSnapshot, {
    definitionId: 'weapon.21020106.offset-stack-bonus',
    characterId: 1211,
  });
  assert.equal(wrongWeapon.ok, false);
  assert.ok(wrongWeapon.issues.some(item => item.code === 'mechanism-equipment'));
  const wrongSonata = addMechanism(baseSnapshot, {
    definitionId: 'sonata.34.piece5',
    characterId: 1211,
  });
  assert.equal(wrongSonata.ok, false);
  assert.ok(wrongSonata.issues.some(item => item.code === 'mechanism-equipment'));
  const manualOnly = withSnapshot({
    characters: [qingxiaoCharacter()],
    entries: [makeEntry('manual-aero', 1413, 4, 0)],
  });
  const noRebuild = addMechanism(manualOnly, {
    definitionId: 'weapon.21020106.offset-stack-bonus',
    characterId: 1413,
  });
  assert.equal(noRebuild.ok, false);
  assert.ok(noRebuild.issues.some(item => item.code === 'mechanism-equipment'));

  const templateRecipe = templates.get(1413);
  assert.ok(templateRecipe);
  const templateSnapshot = withSnapshot({
    characters: [templateCharacter(templateRecipe)],
    entries: [makeEntry('template-aero', 1413, 4, 0)],
    conditions: ['weapon:21020106:offset-active'],
  });
  assert.equal(
    addMechanism(templateSnapshot, {
      definitionId: 'weapon.21020106.offset-stack-bonus',
      characterId: 1413,
    }).ok,
    true,
  );

  const applyRule = (definitionId: string, characterId: number) => {
    const added = addMechanism(baseSnapshot, { definitionId, characterId });
    assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
    if (!added.ok) throw new Error('equipment mechanism add failed');
    const confirmed = confirmMechanismState(
      added.snapshot,
      `${definitionId}:${characterId}`,
      '2026-12-15T00:00:00.000Z',
      '玩家明确：装备触发条件与覆盖已确认',
    );
    assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(item => item.detail).join('; '));
    if (!confirmed.ok) throw new Error('equipment mechanism confirmation failed');
    return { snapshot: confirmed.snapshot, report: settle(confirmed.snapshot) };
  };
  const zone = (report: ReturnType<typeof settle>, id: string) =>
    report.entries.find(item => item.entryId === id)?.zones?.damageBonus ?? 0;
  const expected = (report: ReturnType<typeof settle>, id: string) =>
    report.entries.find(item => item.entryId === id)?.perHit?.expected ?? 0;
  const critDamage = (report: ReturnType<typeof settle>, id: string) =>
    report.entries.find(item => item.entryId === id)?.trace.find(step => step.step === 'crit-damage')?.value ?? 0;

  const yunlang = applyRule('weapon.21020106.offset-stack-bonus', 1413);
  assert.ok(Math.abs(zone(yunlang.report, 'q-aero') - zone(base, 'q-aero') - 0.56) < 1e-6);
  assert.ok(Math.abs(zone(yunlang.report, 'q-other') - zone(base, 'q-other')) < 1e-9);
  const roundTrip = deserializeSnapshot(serializeSnapshot(yunlang.snapshot));
  assert.equal(roundTrip.ok, true);
  if (roundTrip.ok) assert.deepEqual(settle(roundTrip.snapshot).entries, yunlang.report.entries);

  const defense = applyRule('weapon.21020106.max-stack-defense-ignore', 1413);
  assert.ok(expected(defense.report, 'q-aero') > expected(base, 'q-aero'));
  assert.equal(expected(defense.report, 'q-other'), expected(base, 'q-other'));

  const fakedStar = applyRule('weapon.21050076.liberation-bonus', 1211);
  assert.ok(Math.abs(zone(fakedStar.report, 'd-lib') - zone(base, 'd-lib') - 0.36) < 1e-6);
  assert.ok(Math.abs(zone(fakedStar.report, 'd-skill') - zone(base, 'd-skill')) < 1e-9);

  const orrery = applyRule('weapon.21010066.heal-crit-damage', 1209);
  assert.ok(Math.abs(critDamage(orrery.report, 'q-crit') - critDamage(base, 'q-crit') - 20) < 1e-9);

  const clearHeart = applyRule('sonata.34.piece5', 1413);
  assert.ok(Math.abs(zone(clearHeart.report, 'q-aero') - zone(base, 'q-aero') - 0.3) < 1e-6);
  assert.ok(Math.abs(zone(clearHeart.report, 'q-other') - zone(base, 'q-other')) < 1e-9);
  assert.ok(Math.abs(critDamage(clearHeart.report, 'q-crit') - critDamage(base, 'q-crit') - 20) < 1e-9);

  const motley = applyRule('sonata.28.piece5.self', 1211);
  assert.ok(Math.abs(zone(motley.report, 'd-skill') - zone(base, 'd-skill') - 0.1) < 1e-6);

  const starOrbit = applyRule('sonata.25.piece5', 1209);
  assert.ok(Math.abs(expected(starOrbit.report, 'q-aero') / expected(base, 'q-aero') - 1.2) < 0.005);

  const created = createMechanismCandidate({
    declaration: {
      id: 'test.equipment.weapon-bound',
      version: '1.0.0',
      name: '装备候选',
      kind: 'weapon',
      characterIds: [],
      equipment: { kind: 'weapon', id: 21020106 },
      scope: {},
      operations: [
        {
          id: 'bonus',
          kind: 'statModifier',
          stat: 'atkPct',
          amount: { formula: 'constant', value: 12 },
        },
      ],
      family: 'test.equipment',
    },
    nanoka: {
      version: '3.8',
      lang: 'zh',
      ref: 'weapon/21020106',
      quote: '攻击提升{0}。',
      param: ['12%'],
    },
  });
  assert.equal(created.ok, true, created.ok ? '' : created.issues.map(item => item.detail).join('; '));
  if (created.ok) assert.deepEqual(created.definition.equipment, { kind: 'weapon', id: 21020106 });
});

test('five-piece bonuses apply to the expected damage and crit zones', () => {
  const rules = [
    { definitionId: 'sonata.1.piece5', setId: 1, condition: 'sonata:1:basic-or-heavy', hitElement: 1, bonus: 0.3 },
    {
      definitionId: 'sonata.14.piece5.energy-250',
      setId: 14,
      condition: 'sonata:14:energy-250',
      hitElement: 1,
      bonus: 0.3,
    },
    {
      definitionId: 'sonata.10.piece5.skill',
      setId: 10,
      condition: 'sonata:10:liberation-cast',
      hitElement: 1,
      damageType: 4,
      bonus: 0.36,
    },
    {
      definitionId: 'sonata.17.piece5',
      setId: 17,
      condition: 'sonata:17:wind-eroded-hit',
      hitElement: 4,
      bonus: 0.3,
      critRateDelta: 10,
    },
    {
      definitionId: 'sonata.33.piece5.purge',
      setId: 33,
      condition: 'sonata:33:void-applied',
      hitElement: 1,
      damageType: 1,
      bonus: 0.35,
      critRateDelta: 20,
    },
  ];
  for (const rule of rules) {
    const character = equipmentCharacter(1413, '测试角色', '热熔', 21020106, { id: rule.setId, pieces: 5 });
    const snapshot = withSnapshot({
      characters: [character],
      entries: [
        entry({
          id: 'hit',
          ownerId: 1413,
          element: rule.hitElement,
          damageType: rule.damageType ?? 0,
          canCrit: true,
          skill: { type: '共鸣技能', name: '测试技能' },
          multiplier: { kind: 'manual', percent: 1000 },
        }),
      ],
      conditions: [rule.condition],
    });
    const base = settle(snapshot);
    const added = addMechanism(snapshot, { definitionId: rule.definitionId, characterId: 1413 });
    assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
    if (!added.ok) continue;
    const confirmed = confirmMechanismState(
      added.snapshot,
      `${rule.definitionId}:1413`,
      '2026-12-15T00:00:00.000Z',
      '玩家明确：套装触发条件与覆盖已确认',
    );
    assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(item => item.detail).join('; '));
    if (!confirmed.ok) continue;
    const report = settle(confirmed.snapshot);
    const hit = report.entries.find(item => item.entryId === 'hit');
    const attributed =
      hit?.mechanisms?.some(item => item.definitionId === rule.definitionId && item.applied) ||
      hit?.effects?.some(effect => effect.applied && effect.rule?.definitionId === rule.definitionId);
    assert.equal(attributed, true, rule.definitionId);
    const beforeZone = base.entries[0]?.zones?.damageBonus ?? 0;
    const afterZone = hit?.zones?.damageBonus ?? 0;
    assert.ok(Math.abs(afterZone - beforeZone - rule.bonus) < 1e-6, `${rule.definitionId} bonus`);

    const beforeRate = base.entries[0]?.trace.find(step => step.step === 'crit-rate')?.value ?? 0;
    const afterRate = hit?.trace.find(step => step.step === 'crit-rate')?.value ?? 0;
    assert.ok(Math.abs(afterRate - beforeRate - (rule.critRateDelta ?? 0)) < 1e-9, `${rule.definitionId} crit-rate`);
  }
});

test('five-piece bonuses distinguish wearer, team and selected ally regardless of roster position', () => {
  // Ratios follow hit order (wearer, target, other), independent of the roster order.
  const rules = [
    { id: 'sonata.14.piece5.attack', setId: 14, ratios: [1.15, 1, 1] },
    { id: 'sonata.7.piece5', setId: 7, condition: 'sonata:7:heal-ally', ratios: [1.15, 1.15, 1.15] },
    { id: 'sonata.18.piece5.team', setId: 18, condition: 'sonata:18:liberation-cast', ratios: [1.15, 1.15, 1.15] },
    { id: 'sonata.33.piece5.frost', setId: 33, condition: 'sonata:33:frost-applied', ratios: [1.1, 1.1, 1.1] },
    // Break bonus has no effect on ordinary hits.
    { id: 'sonata.31.piece5', setId: 31, condition: 'sonata:31:offset-applied', ratios: [1, 1, 1] },
    { id: 'sonata.8.piece5', setId: 8, condition: 'sonata:8:outro-next-active', targeted: true, ratios: [1, 1.225, 1] },
    {
      id: 'sonata.24.piece5',
      setId: 24,
      condition: 'sonata:24:outro-next-active',
      targeted: true,
      ratios: [1, 1.18, 1],
    },
    {
      id: 'sonata.37.piece5.outro',
      setId: 37,
      condition: 'sonata:37:outro-next-active',
      targeted: true,
      element: 3,
      ratios: [1, 1.25, 1],
    },
  ];
  const target = equipmentCharacter(1413, '目标', '气动', 21020106);
  const other = equipmentCharacter(1211, '其他', '热熔', 21050076);
  for (const rule of rules) {
    const wearer = equipmentCharacter(1209, '佩戴者', '热熔', 21010066, { id: rule.setId, pieces: 5 });
    const entries = [wearer, target, other].map(({ id }) =>
      entry({ id: String(id), ownerId: id, element: rule.element ?? 2, damageType: 0, canCrit: false }),
    );
    for (const characters of [
      [wearer, target, other],
      [target, other, wearer],
      [other, wearer, target],
    ]) {
      const snapshot = withSnapshot({ characters, entries, conditions: rule.condition ? [rule.condition] : [] });
      const base = settle(snapshot);
      const added = addMechanism(snapshot, { definitionId: rule.id, characterId: wearer.id });
      assert.ok(added.ok, rule.id);
      const instanceId = `${rule.id}:${wearer.id}`;
      const selected = rule.targeted
        ? setMechanismTargets(added.snapshot, { instanceId, targetCharacterIds: [target.id] })
        : added;
      assert.ok(selected.ok, rule.id);
      const confirmed = confirmMechanismState(
        selected.snapshot,
        instanceId,
        '2026-12-15T00:00:00.000Z',
        '玩家明确：套装触发条件与覆盖已确认',
      );
      assert.ok(confirmed.ok, rule.id);
      const report = settle(confirmed.snapshot);
      assert.ok(
        report.issues.every(issue => issue.severity !== 'error'),
        rule.id,
      );
      for (const [i, hit] of entries.entries()) {
        const before = base.entries.find(item => item.entryId === hit.id)?.perHit?.expected ?? 0;
        const after = report.entries.find(item => item.entryId === hit.id)?.perHit?.expected ?? 0;
        assert.ok(
          Math.abs(after / before - rule.ratios[i]) < 0.005,
          `${rule.id} owner ${hit.ownerId}: ${after / before}`,
        );
      }
    }
  }
});

test('9.2 selected target rules require an explicit beneficiary and stay scoped to it', () => {
  const wearer = equipmentCharacter(1211, '佩戴者', '热熔', 21050076, { id: 28, pieces: 5 });
  const target = equipmentCharacter(1413, '目标', '气动', 21020106);
  const other = equipmentCharacter(1209, '其他', '热熔', 21010066);
  const makeEntry = (id: string, ownerId: number) =>
    entry({
      id,
      ownerId,
      element: 2,
      damageType: 0,
      canCrit: false,
      skill: { type: '共鸣技能', name: '测试技能' },
      multiplier: { kind: 'manual', percent: 1000 },
    });
  const snapshot = withSnapshot({
    characters: [wearer, target, other],
    entries: [makeEntry('target-hit', 1413), makeEntry('wearer-hit', 1211), makeEntry('other-hit', 1209)],
    conditions: ['weapon:21050076:ally-proc-active'],
  });
  const base = settle(snapshot);
  const added = addMechanism(snapshot, { definitionId: 'weapon.21050076.team-attack', characterId: 1211 });
  assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
  if (!added.ok) return;
  assert.ok(settle(added.snapshot).issues.some(item => item.code === 'mechanism-target'));
  const invalid = setMechanismTargets(added.snapshot, {
    instanceId: 'weapon.21050076.team-attack:1211',
    targetCharacterIds: [9999],
  });
  assert.equal(invalid.ok, false);
  assert.ok(invalid.issues.some(item => item.code === 'mechanism-target'));
  const duplicate = setMechanismTargets(added.snapshot, {
    instanceId: 'weapon.21050076.team-attack:1211',
    targetCharacterIds: [1413, 1413],
  });
  assert.equal(duplicate.ok, false);
  const liberation = addMechanism(added.snapshot, {
    definitionId: 'weapon.21050076.liberation-bonus',
    characterId: 1211,
  });
  assert.equal(liberation.ok, true);
  if (!liberation.ok) return;
  const nonTargeted = setMechanismTargets(liberation.snapshot, {
    instanceId: 'weapon.21050076.liberation-bonus:1211',
    targetCharacterIds: [1413],
  });
  assert.equal(nonTargeted.ok, false);
  assert.ok(nonTargeted.issues.some(item => item.code === 'mechanism-target'));

  const targeted = setMechanismTargets(added.snapshot, {
    instanceId: 'weapon.21050076.team-attack:1211',
    targetCharacterIds: [1413],
  });
  assert.equal(targeted.ok, true, targeted.ok ? '' : targeted.issues.map(item => item.detail).join('; '));
  if (!targeted.ok) return;
  const confirmed = confirmMechanismState(
    targeted.snapshot,
    'weapon.21050076.team-attack:1211',
    '2026-12-15T00:00:00.000Z',
    '玩家明确：清宵触发武器效果并获得攻击提升',
  );
  assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(item => item.detail).join('; '));
  if (!confirmed.ok) return;
  const report = settle(confirmed.snapshot);
  const ratio = (settled: ReturnType<typeof settle>, id: string) =>
    (settled.entries.find(item => item.entryId === id)?.perHit?.expected ?? 0) /
    (base.entries.find(item => item.entryId === id)?.perHit?.expected ?? 1);
  assert.ok(Math.abs(ratio(report, 'target-hit') - 1.24) < 0.005);
  assert.ok(Math.abs(ratio(report, 'wearer-hit') - 1) < 1e-9);
  assert.ok(Math.abs(ratio(report, 'other-hit') - 1) < 1e-9);

  const changed = setMechanismTargets(confirmed.snapshot, {
    instanceId: 'weapon.21050076.team-attack:1211',
    targetCharacterIds: [1209],
  });
  assert.equal(changed.ok, true);
  if (!changed.ok) return;
  assert.ok(settle(changed.snapshot).issues.some(item => item.code === 'mechanism-stale'));
  const reconfirmed = confirmMechanismState(
    changed.snapshot,
    'weapon.21050076.team-attack:1211',
    '2026-12-15T00:01:00.000Z',
    '玩家明确：受益角色改为莫宁',
  );
  assert.equal(reconfirmed.ok, true);
  if (!reconfirmed.ok) return;
  const changedReport = settle(reconfirmed.snapshot);
  assert.ok(Math.abs(ratio(changedReport, 'target-hit') - 1) < 1e-9);
  assert.ok(Math.abs(ratio(changedReport, 'other-hit') - 1.24) < 0.005);
});
