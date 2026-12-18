import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addMechanism,
  auditMechanismState,
  catalogMechanisms,
  confirmMechanismState,
  inspectDamageParameters,
  selectMechanismEntries,
  setMechanismParameter,
  setMechanismTargets,
} from '../src/host/combat/index.ts';
import type { CombatSnapshot } from '../src/shared/combat/contracts.ts';
import { deserializeSnapshot, serializeSnapshot } from '../src/host/combat/snapshot.ts';
import { settle } from '../src/host/combat/index.ts';
import { entry } from './combat-fixtures.ts';
import { withSnapshot, equipmentCharacter } from './combat-mechanics-fixtures.ts';

function activateRule(
  snapshot: CombatSnapshot,
  characterId: number,
  definitionId: string,
  parameters?: Record<string, number>,
) {
  const result = addMechanism(snapshot, { characterId, definitionId, parameters });
  if (!result.ok) throw Error(JSON.stringify(result.issues));
  const active = confirmMechanismState(result.snapshot, `${definitionId}:${characterId}`);
  if (!active.ok) throw Error(JSON.stringify(active.issues));
  return active.snapshot;
}

test('9.5 Nanoka 3.8 fixed offsets reproduce the enhanced curve without boosting the variant twice', () => {
  for (const [ownerId, definitionId, chain, damageType, basic, enhanced, level1, level2, delta] of [
    [1410, 'younuo.chain6.perfection-multiplier', 6, 2, '1410205002', '1410205003', 8000, 8656, 160000],
    [1411, 'character.1411.chain3.liberation', 3, 5, '1411230001', '1411230011', 40000, 43280, 50000],
  ] as const) {
    const character = equipmentCharacter(ownerId, ownerId === 1410 ? '尤诺' : '仇远', '气动', 21020106);
    const entries = [basic, enhanced].flatMap((damageId, i) =>
      [0, 1].map(index =>
        entry({
          id: `${damageId}-${index}`,
          ownerId,
          element: 4,
          damageType,
          multiplier: { kind: 'rate_lv', damageId, index, values: [level1 + i * delta, level2 + i * delta] },
        }),
      ),
    );
    const make = (chains: number) => withSnapshot({ characters: [{ ...character, chains }], entries });
    assert.ok(
      addMechanism(make(chain - 1), { definitionId, characterId: ownerId }).issues.some(
        i => i.code === 'mechanism-chain',
      ),
    );
    const original = make(chain);
    const baseline = settle(original);
    const active = activateRule(original, ownerId, definitionId);
    const report = settle(active);
    for (const i of [0, 1]) {
      const expected = baseline.entries[i + 2].perHit;
      assert.ok(expected);
      assert.deepEqual(report.entries[i].perHit, expected);
      assert.deepEqual(report.entries[i + 2].perHit, expected);
      assert.equal(
        report.entries[i + 2].effects.some(e => e.applied),
        false,
      );
    }
    const restored = deserializeSnapshot(serializeSnapshot(active));
    if (!restored.ok) throw Error(JSON.stringify(restored.issues));
    assert.deepEqual(settle(restored.snapshot).entries, report.entries);
  }
});

test('9.5 秧秧四链只保留释羽候选，排除普通空中攻击并阻止直接实例化', () => {
  const definitionId = 'yangyang.chain4.aerial-bonus';
  const rule = catalogMechanisms({ character: 1402, mechanism: definitionId, includeCandidates: true })[0].definition;
  assert.equal(rule.verification, 'candidate');
  assert.deepEqual(rule.scope.damageIds?.slice().sort(), ['1402203003', '1402203004', '1402203005', '1402203009']);
  const character = { ...equipmentCharacter(1402, '秧秧', '气动', 21020106), chains: 4 };
  const snapshot = withSnapshot({
    characters: [character],
    entries: [
      entry({
        id: 'ordinary',
        ownerId: 1402,
        element: 4,
        damageType: 0,
        multiplier: { kind: 'rate_lv', damageId: '1402006001', index: 0, values: [4650] },
      }),
    ],
  });
  assert.ok(
    addMechanism(snapshot, { characterId: 1402, definitionId }).issues.some(i => i.code === 'mechanism-candidate'),
  );
});

test('9.6 长离潜谋只影响明确选中的心眼·征，层数可反查，心眼·劫不受益', () => {
  const definitionId = 'character.1205.inherent4.fusion';
  const character = equipmentCharacter(1205, '长离', '热熔', 21020106);
  const entries = ['1205005001', '1205005001', '1205201001'].map((damageId, i) =>
    entry({
      id: `hit-${i}`,
      ownerId: 1205,
      element: 2,
      damageType: 4,
      multiplier: { kind: 'rate_lv', damageId, index: 0, values: [i === 2 ? 4119 : 2965] },
    }),
  );
  const original = withSnapshot({ characters: [character], entries, conditions: [definitionId] });
  const added = addMechanism(original, { characterId: 1205, definitionId, instanceId: 'fusion' });
  if (!added.ok) throw Error(JSON.stringify(added.issues));
  const edit = (value: number) =>
    setMechanismParameter(added.snapshot, { mechanism: '潜谋', parameter: '层数', value });
  assert.equal(edit(5).ok, false);
  const full = edit(4);
  if (!full.ok) throw Error(JSON.stringify(full.issues));
  assert.equal(selectMechanismEntries(full.snapshot, { instanceId: 'fusion', entryIds: ['hit-2'] }).ok, false);
  const selected = selectMechanismEntries(full.snapshot, { instanceId: 'fusion', entryIds: ['hit-0'] });
  if (!selected.ok) throw Error(JSON.stringify(selected.issues));
  assert.deepEqual(settle(selected.snapshot).totals, settle(original).totals);
  const active = confirmMechanismState(selected.snapshot, 'fusion');
  if (!active.ok) throw Error(JSON.stringify(active.issues));
  const view = inspectDamageParameters(active.snapshot, 'hit-0');
  assert.deepEqual(view.ok && view.value.mechanisms[0].parameters[0].affectedEntries, ['hit-0']);
  const report = settle(active.snapshot);
  assert.deepEqual(
    report.entries.map(e => e.zones?.damageBonus),
    [1.2, 1, 1],
  );
});

test('9.6 锁暝两条延奏增益共用同奏基础层数，受益人只能为一名队友', () => {
  const wearer = { ...equipmentCharacter(1312, '锁暝', '导电', 21020106), chains: 2 };
  const characters = [
    wearer,
    equipmentCharacter(1311, '心', '导电', 21020106),
    equipmentCharacter(1306, '奥古斯塔', '导电', 21020106),
  ];
  const conditions = ['character.1312.inherent5.extra', 'character.1312.chain2.next-stack'];
  const entries = characters.map(({ id }) => entry({ id: `hit-${id}`, ownerId: id, element: 3, damageType: 0 }));
  let current = withSnapshot({ characters, entries, conditions });
  for (const definitionId of conditions) {
    const added = addMechanism(current, { characterId: 1312, definitionId, instanceId: definitionId });
    if (!added.ok) throw Error(JSON.stringify(added.issues));
    const target = (targetCharacterIds: number[]) =>
      setMechanismTargets(added.snapshot, { instanceId: definitionId, targetCharacterIds });
    assert.equal(target([1311, 1306]).ok, false);
    const selected = target([1306]);
    if (!selected.ok) throw Error(JSON.stringify(selected.issues));
    current = selected.snapshot;
  }
  const change = (value: number) =>
    setMechanismParameter(current, { mechanism: conditions[0], parameter: '层数', value });
  assert.equal(change(3).ok, false);
  const edited = change(2);
  if (!edited.ok) throw Error(JSON.stringify(edited.issues));
  current = edited.snapshot;
  for (const id of conditions) {
    const active = confirmMechanismState(current, id);
    if (!active.ok) throw Error(JSON.stringify(active.issues));
    current = active.snapshot;
  }
  const report = settle(current);
  assert.deepEqual(
    report.entries.map(e => e.zones?.damageBonus),
    [1, 1, 1.4],
  );
  assert.deepEqual(
    report.entries.map(e => e.trace.find(t => t.step === 'crit-damage')?.value),
    [150, 150, 162],
  );
});

test('9.7 云琅 uses the frozen weapon rank, invalidates stale coverage and replays rankless v1 rules', () => {
  const definitionId = 'weapon.21020106.offset-stack-bonus';
  function make(rank?: number) {
    const character = equipmentCharacter(1413, '清宵', '气动', 21020106);
    const weapon = character.rebuild?.weapon;
    assert.ok(weapon);
    if (rank === undefined) delete weapon.resonanceLevel;
    else weapon.resonanceLevel = rank;
    return withSnapshot({
      characters: [character],
      conditions: ['weapon:21020106:offset-active'],
      entries: [entry({ id: 'hit', ownerId: 1413, element: 4, damageType: 0 })],
    });
  }
  assert.ok(
    addMechanism(make(), { characterId: 1413, definitionId }).issues.some(i => i.code === 'mechanism-equipment'),
  );
  for (const [i, perLayer] of [11.2, 14, 16.8, 19.6, 22.4].entries()) {
    const active = activateRule(make(i + 1), 1413, definitionId, { stacks: 3 });
    assert.ok(Math.abs((settle(active).entries[0].zones?.damageBonus ?? 0) - (1 + (perLayer * 3) / 100)) < 1e-9);
  }
  const active = activateRule(make(1), 1413, definitionId);
  const weapon = active.characters[0].rebuild?.weapon;
  assert.ok(weapon);
  weapon.resonanceLevel = 5;
  assert.ok(auditMechanismState(active)[0].changes.some(c => c.label === '武器谐振阶数'));
  assert.equal(settle(active).entries[0].zones?.damageBonus, 1);
  weapon.resonanceLevel = 6;
  const invalid = deserializeSnapshot(serializeSnapshot(active));
  assert.ok(!invalid.ok && invalid.issues.some(i => i.path.endsWith('weapon.resonanceLevel')));
  delete weapon.resonanceLevel;
  const plan = active.mechanisms;
  assert.ok(plan);
  const op = plan.definitions[0].operations[0];
  assert.ok(op.kind === 'statModifier');
  op.amount = { formula: 'perStack', parameter: 'stacks', perStack: 11.2 };
  plan.definitions[0].version = plan.instances[0].definitionVersion = '1.0.0';
  const legacy = confirmMechanismState(active, plan.instances[0].id);
  if (!legacy.ok) throw Error(JSON.stringify(legacy.issues));
  const restored = deserializeSnapshot(serializeSnapshot(legacy.snapshot));
  if (!restored.ok) throw Error(JSON.stringify(restored.issues));
  assert.equal(settle(restored.snapshot).entries[0].zones?.damageBonus, 1.56);
});

test('9.7 malformed rank curves are rejected at the amount path before settlement', () => {
  const character = equipmentCharacter(1211, '达妮娅', '热熔', 21050076);
  const snapshot = activateRule(
    withSnapshot({
      characters: [character],
      conditions: ['weapon:21050076:self-buff-active'],
      entries: [entry({ id: 'hit', ownerId: 1211, element: 2, damageType: 2 })],
    }),
    1211,
    'weapon.21050076.liberation-bonus',
  );
  const op = snapshot.mechanisms?.definitions[0].operations[0];
  assert.ok(op?.kind === 'damageEffect' && op.amount.formula === 'weaponRank');
  op.amount.values.pop();
  const result = deserializeSnapshot(serializeSnapshot(snapshot));
  assert.ok(!result.ok && result.issues.some(i => i.path.endsWith('operations[0].amount.values')));
  assert.ok(settle(snapshot).issues.some(i => i.path.endsWith('operations[0].amount.values')));
});

test('9.8 首位声骸的两项增益独立匹配元素和伤害类型，换位后均失效', () => {
  const definitionId = 'echo.6000044.hit';
  const character = equipmentCharacter(1102, '散华', '冷凝', 21020106);
  assert.ok(character.rebuild);
  character.rebuild.echoes = [{ id: 6000044, slot: 1, contributions: [] }];
  const entries = [
    [1, 4],
    [1, 0],
    [2, 4],
    [2, 0],
  ].map(([element, damageType], i) => entry({ id: `echo-${i}`, ownerId: 1102, element, damageType }));
  const make = () => withSnapshot({ characters: [character], entries, conditions: [definitionId] });
  assert.equal(addMechanism(make(), { characterId: 1102, definitionId }).ok, false);
  character.rebuild.echoes[0].slot = 0;
  const active = activateRule(make(), 1102, definitionId, { stacks: 3 });
  const view = inspectDamageParameters(active, 'echo-2');
  assert.deepEqual(view.ok && view.value.mechanisms[0]?.parameters[0]?.affectedEntries, ['echo-0', 'echo-1', 'echo-2']);
  assert.deepEqual(
    settle(active).entries.map(e => e.zones?.damageBonus),
    [1.24, 1.12, 1.12, 1],
  );
  const rebuild = active.characters[0].rebuild;
  assert.ok(rebuild);
  rebuild.echoes[0].slot = 1;
  assert.ok(settle(active).issues.some(i => i.code === 'mechanism-equipment'));
});

test('9.8 荣斗铸锋之冠 requires three pieces and caps shield stacks at five', () => {
  const definitionId = 'sonata.20.piece3.shield';
  const make = (pieces: number) =>
    withSnapshot({
      characters: [equipmentCharacter(1102, '散华', '冷凝', 21020106, { id: 20, pieces })],
      conditions: [definitionId],
      entries: [entry({ id: 'hit', ownerId: 1102, damageType: 1 })],
    });
  assert.equal(addMechanism(make(2), { characterId: 1102, definitionId }).ok, false);
  assert.equal(addMechanism(make(3), { characterId: 1102, definitionId, parameters: { stacks: 6 } }).ok, false);
  const report = settle(activateRule(make(3), 1102, definitionId, { stacks: 5 }));
  assert.equal(report.entries[0].baseValue, 1950);
  assert.equal(report.entries[0].trace.find(t => t.step === 'crit-damage')?.value, 170);
});
