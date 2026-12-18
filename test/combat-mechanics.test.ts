import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addMechanism,
  addMechanismCandidate,
  auditMechanismState,
  catalogMechanisms,
  confirmMechanismState,
  createMechanismCandidate,
  exportVerifiedMechanisms,
  importVerifiedMechanisms,
  inspectDamageParameters,
  mechanismDependencyKey,
  removeMechanism,
  reviewMechanismCandidate,
  selectMechanismEntries,
  setMechanismParameter,
} from '../src/host/combat/index.ts';
import type { CombatSnapshot, MechanismDefinition, MechanismInstance } from '../src/shared/combat/contracts.ts';
import { buildFromManual, characterFromBuild } from '../src/host/combat/build.ts';
import { deserializeSnapshot, serializeSnapshot } from '../src/host/combat/snapshot.ts';
import { settle } from '../src/host/combat/index.ts';
import { entry, sanhuaCharacter } from './combat-fixtures.ts';
import { withSnapshot } from './combat-mechanics-fixtures.ts';

test('霜渐专属加深与队伍全伤加深按实际伤害类别分别生效', () => {
  const luosela = { ...sanhuaCharacter(), id: 1109, name: '洛瑟菈' };
  const moning = { ...sanhuaCharacter(), id: 1209, name: '莫宁' };
  const frost = 'character.1109.inherent8.frost';
  const general = 'moning.outro.all-damage';
  let snapshot = withSnapshot({
    characters: [luosela, moning, sanhuaCharacter()],
    conditions: [frost],
    entries: [
      entry({ id: 'frost', ownerId: 1102, damageType: 4, formula: 'effect', canCrit: false }),
      entry({ id: 'erosion', ownerId: 1102, damageType: 4, formula: 'effect', element: 4, canCrit: false }),
      entry({ id: 'direct', ownerId: 1102, damageType: 4 }),
    ],
  });
  for (const [definitionId, characterId] of [
    [frost, 1109],
    [general, 1209],
  ] as const) {
    const added = addMechanism(snapshot, { definitionId, characterId, instanceId: definitionId });
    assert.ok(added.ok);
    const confirmed = confirmMechanismState(added.snapshot, definitionId);
    assert.ok(confirmed.ok);
    snapshot = confirmed.snapshot;
  }
  const report = settle(snapshot);
  assert.deepEqual(
    report.entries.map(hit => hit.zones?.amplify),
    [1.6, 1, 1.25],
  );
  assert.deepEqual(
    report.entries[0].effects.filter(e => e.applied).map(e => e.rule?.definitionId),
    [frost],
  );
  assert.equal(report.entries[0].effects.find(e => e.rule?.definitionId === general)?.applied, false);
  const restored = deserializeSnapshot(serializeSnapshot(snapshot));
  assert.ok(restored.ok);
  assert.deepEqual(settle(restored.snapshot).entries, report.entries);
});

function sanhua(entries = true) {
  const character = sanhuaCharacter();
  character.name = '散华';
  character.chains = 5;
  const rows = entries
    ? [
        entry({
          id: 'ice-heavy',
          ownerId: 1102,
          damageType: 1,
          canCrit: true,
          skill: { type: '共鸣回路', name: '无明心音' },
          multiplier: { kind: 'rate_lv', values: [9370], index: 0, damageId: '1102011001' },
        }),
        entry({
          id: 'ice-glacier',
          ownerId: 1102,
          damageType: 4,
          canCrit: true,
          skill: { type: '共鸣回路', name: '无明心音' },
          multiplier: { kind: 'rate_lv', values: [7000], index: 0, damageId: '1102030010' },
        }),
        entry({
          id: 'ice-ridge',
          ownerId: 1102,
          damageType: 4,
          canCrit: false,
          skill: { type: '共鸣回路', name: '无明心音' },
          multiplier: { kind: 'rate_lv', values: [4000], index: 0, damageId: '1102020003' },
        }),
        entry({
          id: 'unrelated-skill',
          ownerId: 1102,
          damageType: 4,
          canCrit: true,
          skill: { type: '共鸣技能', name: '朔雪永冻' },
          multiplier: { kind: 'rate_lv', values: [18100], index: 0, damageId: '1102020011' },
        }),
      ]
    : [];
  return { character, entries: rows };
}

function add(snapshot: CombatSnapshot, id: string, instanceId?: string): CombatSnapshot {
  const characterId = Number(id.startsWith('sanhua') ? 1102 : 1306);
  const result = addMechanism(snapshot, {
    definitionId: id,
    characterId,
    ...(instanceId === undefined ? {} : { instanceId }),
  });
  assert.equal(result.ok, true, result.issues.map(issue => issue.detail).join('; '));
  if (!result.ok) throw new Error('mechanism add failed');
  const confirmed = confirmMechanismState(
    result.snapshot,
    instanceId ?? `${id}:${characterId}`,
    '2026-12-14T00:00:00.000Z',
    '测试用例：玩家确认当前条件',
  );
  assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(issue => issue.detail).join('; '));
  if (!confirmed.ok) throw new Error('mechanism player confirmation failed');
  return confirmed.snapshot;
}

function result(snapshot: CombatSnapshot, id: string) {
  return settle(snapshot).entries.find(item => item.entryId === id);
}

test('Sanhua chain 5 boosts crit damage only for the verified Ice Blossom skill damage IDs', () => {
  const { character, entries } = sanhua();
  let snapshot = withSnapshot({ characters: [character], entries });
  snapshot = add(snapshot, 'sanhua.chain5.ice-burst-crit-damage');

  const heavy = result(snapshot, 'ice-heavy');
  const glacier = result(snapshot, 'ice-glacier');
  const ridge = result(snapshot, 'ice-ridge');
  const unrelated = result(snapshot, 'unrelated-skill');
  assert.equal(heavy?.status, 'computed');
  assert.equal(glacier?.status, 'computed');
  assert.equal(ridge?.status, 'computed');
  assert.equal(unrelated?.status, 'computed');
  assert.equal(heavy?.trace.find(step => step.step === 'crit-damage')?.value, 150); // Heavy keeps baseline crit damage.
  assert.ok((glacier?.perHit?.crit ?? 0) > 0);
  assert.equal(glacier?.trace.find(step => step.step === 'crit-damage')?.value, 250);
  assert.equal(ridge?.perHit?.crit, null); // Non-crit damage is independent of the crit-damage rule.
  assert.equal(unrelated?.trace.find(step => step.step === 'crit-damage')?.value, 150);
  assert.equal(
    glacier?.effects.some(effect => effect.effectId.startsWith('mechanism:') && effect.applied),
    true,
  );
  assert.equal(
    heavy?.effects.some(effect => effect.kind === 'critDamageBonus' && effect.applied),
    false,
  );
});

test('full Augusta chain-2 stack and conversion combine with Sanhua post-half skill-only rule', () => {
  const { character: sanhuaCharacterInput, entries: sanhuaEntries } = sanhua();
  const augustaBuild = buildFromManual({
    stats: { atk: 2000, hp: 20000, def: 2000, critRate: 80, critDmg: 200, 'elementDmg:导电': 20 },
  });
  const augusta = characterFromBuild({ id: 1306, name: '奥古斯塔', level: 90, element: '导电' }, augustaBuild);
  augusta.chains = 2;
  const augustaEntry = entry({
    id: 'augusta-heavy',
    ownerId: 1306,
    element: 3,
    damageType: 1,
    skill: { type: '共鸣回路', name: '不败恒阳·落袭' },
    multiplier: { kind: 'manual', percent: 100 },
  });
  let snapshot = withSnapshot({
    characters: [sanhuaCharacterInput, augusta],
    entries: [...sanhuaEntries, augustaEntry],
    conditions: ['augusta:crown-active'],
  });
  snapshot = add(snapshot, 'sanhua.chain5.ice-burst-crit-damage');
  snapshot = add(snapshot, 'augusta.crown.electro-bonus');
  snapshot = add(snapshot, 'augusta.crown.crit-per-stack');
  snapshot = add(snapshot, 'augusta.chain2.crit-overflow-to-crit-damage');

  const augustaDamage = result(snapshot, 'augusta-heavy');
  const glacier = result(snapshot, 'ice-glacier');
  const heavy = result(snapshot, 'ice-heavy');
  assert.equal(augustaDamage?.status, 'computed');
  assert.equal(augustaDamage?.zones?.damageBonus, 1.5); // 20% panel + 30% from two stacks.
  assert.equal(augustaDamage?.trace.find(step => step.step === 'crit-rate')?.value, 100);
  assert.equal(augustaDamage?.trace.find(step => step.step === 'crit-damage')?.value, 240); // +40% conversion.
  assert.ok(
    augustaDamage?.mechanisms?.some(item => item.kind === 'attributeConversion' && item.applied && item.value === 40),
  );
  assert.equal(glacier?.trace.find(step => step.step === 'crit-damage')?.value, 250);
  assert.equal(heavy?.trace.find(step => step.step === 'crit-damage')?.value, 150);
  assert.equal(glacier?.mechanisms, undefined); // Damage effect attribution is carried in EffectDecision.rule.
  assert.equal(
    glacier?.effects.find(effect => effect.applied && effect.kind === 'critDamageBonus')?.rule?.definitionId,
    'sanhua.chain5.ice-burst-crit-damage',
  );
  const inspected = inspectDamageParameters(snapshot, 'ice-glacier');
  assert.equal(inspected.ok, true);
  if (!inspected.ok) throw new Error('lookup failed');
  const rule = inspected.value.mechanisms.find(item => item.name === '冰绽暴击伤害提升');
  assert.equal(rule?.verification, 'verified');
  assert.deepEqual(rule?.parameters, []);
  assert.equal(inspected.value.damageType, 'skill');
  assert.deepEqual(inspected.value.mechanisms[0]?.parameters, []);
  const sharedEdit = setMechanismParameter(snapshot, {
    character: 1306,
    mechanism: '以众愿为冕导电伤害加成',
    parameter: '层数',
    value: 1,
  });
  assert.equal(sharedEdit.ok, true);
  if (!sharedEdit.ok) throw new Error('shared crown stack edit failed');
  const crownInstances =
    sharedEdit.snapshot.mechanisms?.instances.filter(item => item.definitionId.startsWith('augusta.crown.')) ?? [];
  assert.equal(crownInstances.length, 2);
  assert.deepEqual(
    crownInstances.map(item => item.parameters.stacks),
    [1, 1],
  );
  assert.ok(settle(sharedEdit.snapshot).issues.some(issue => issue.code === 'mechanism-stale'));
  const divergent = structuredClone(sharedEdit.snapshot);
  const otherCrown = divergent.mechanisms?.instances.find(item => item.definitionId === 'augusta.crown.crit-per-stack');
  assert.ok(otherCrown);
  if (otherCrown) otherCrown.parameters.stacks = 2;
  const conflict = settle(divergent);
  assert.ok(
    conflict.issues.some(
      issue => issue.code === 'mechanism-conflict' && /共享状态 augusta\.crown\.stacks/.test(issue.detail),
    ),
  );
  assert.equal(conflict.entries.find(item => item.entryId === 'augusta-heavy')?.zones?.damageBonus, 1.2);
});

test('mechanism discovery and player-facing parameter edits preserve invalid input atomically', () => {
  const characterInput = sanhuaCharacter();
  characterInput.name = '散华';
  let snapshot = withSnapshot({
    characters: [Object.assign(characterInput, { chains: 6 })],
    conditions: ['sanhua:ice-detonated'],
  });
  snapshot = add(snapshot, 'sanhua.chain6.team-atk');
  const found = catalogMechanisms({ character: '散华', mechanism: '曙色天光' }, snapshot.mechanisms);
  assert.equal(found.length, 1);
  assert.equal(found[0]?.definition.name, '曙色天光队伍攻击提升');

  const before = JSON.stringify(snapshot);
  const invalid = setMechanismParameter(snapshot, {
    character: '散华',
    mechanism: '曙色天光',
    parameter: '当前层数',
    value: 3,
  });
  assert.equal(invalid.ok, false);
  assert.equal(JSON.stringify(invalid.snapshot), before);
  assert.match(invalid.issues[0]?.detail ?? '', /0–2/);

  const valid = setMechanismParameter(snapshot, {
    character: '散华',
    mechanism: '曙色天光',
    parameter: '当前层数',
    value: 1,
  });
  assert.equal(valid.ok, true);
  if (!valid.ok) throw new Error('valid edit rejected');
  assert.equal(valid.snapshot.mechanisms?.instances[0]?.parameters.stacks, 1);
  // Editing a parameter never confirms or refreshes the player-confirmation digest.
  assert.equal(
    valid.snapshot.mechanisms?.instances[0]?.confirmedDependency,
    snapshot.mechanisms?.instances[0]?.confirmedDependency,
  );
  assert.ok(settle(valid.snapshot).issues.some(issue => issue.code === 'mechanism-stale'));
  const reconfirmed = confirmMechanismState(valid.snapshot, 'sanhua.chain6.team-atk:1102', '2026-12-14T00:01:00.000Z');
  assert.equal(reconfirmed.ok, true);
  if (reconfirmed.ok) {
    assert.notEqual(
      reconfirmed.snapshot.mechanisms?.instances[0]?.confirmedDependency,
      snapshot.mechanisms?.instances[0]?.confirmedDependency,
    );
    assert.equal(
      settle(reconfirmed.snapshot).issues.some(issue => issue.code === 'mechanism-stale'),
      false,
    );
  }
});

test('chain thresholds, candidate review, verified reuse, no overwrite, and unsupported rules are explicit', () => {
  const { character, entries } = sanhua();
  character.chains = 4;
  const snapshot = withSnapshot({ characters: [character], entries });
  const tooEarly = addMechanism(snapshot, { definitionId: 'sanhua.chain5.ice-burst-crit-damage', characterId: 1102 });
  assert.equal(tooEarly.ok, false);
  assert.ok(tooEarly.issues.some(issue => issue.code === 'mechanism-chain'));

  const candidate = createMechanismCandidate({
    declaration: {
      id: 'sanhua.local.test-bonus',
      version: '1.0.0',
      name: '本地测试候选',
      kind: 'resonance-chain',
      characterIds: [1102],
      characterNames: ['散华'],
      requiresChain: 4,
      scope: { characterIds: [1102], damageTypes: ['skill'] },
      parameters: [
        {
          id: 'bonus',
          name: '加成',
          unit: 'percent',
          min: 0,
          max: 40,
          default: 10,
          source: 'player',
          description: '玩家声明的加成值',
        },
      ],
      operations: [
        { id: 'bonus', kind: 'damageEffect', effectKind: 'damageBonus', amount: { formula: 'constant', value: 10 } },
      ],
      family: 'sanhua.local.test',
      assumptions: ['仅测试方案，需复核。'],
    },
    nanoka: {
      version: '3.8',
      lang: 'zh',
      fetchedAt: '2026-12-13',
      ref: 'character/1102/chains.4',
      quote: '测试机制提升10%。',
      param: ['10%'],
      damageIds: ['1102030010'],
    },
  });
  assert.equal(candidate.ok, true);
  assert.equal(candidate.definition.verification, 'candidate');
  const added = addMechanismCandidate(snapshot, { definition: candidate.definition, characterId: 1102 });
  assert.equal(added.ok, true);
  if (!added.ok) throw new Error('candidate add failed');
  assert.equal(result(added.snapshot, 'ice-glacier')?.status, 'computed');
  assert.equal(
    result(added.snapshot, 'ice-glacier')?.effects.some(
      effect => effect.effectId.startsWith('mechanism:') && effect.applied,
    ),
    false,
  );
  assert.ok(settle(added.snapshot).issues.some(issue => issue.code === 'mechanism-candidate'));

  const reviewed = reviewMechanismCandidate(added.snapshot, 'sanhua.local.test-bonus:1102', {
    reviewer: 'test-reviewer',
    accept: true,
    reviewedAt: '2026-12-13T00:00:00.000Z',
  });
  assert.equal(reviewed.ok, true);
  if (!reviewed.ok) throw new Error('review failed');
  const verified = reviewed.snapshot.mechanisms?.definitions.find(item => item.id === candidate.definition.id);
  assert.equal(verified?.verification, 'verified');
  assert.equal(verified?.review?.reviewer, 'test-reviewer');
  const exported = exportVerifiedMechanisms(reviewed.snapshot.mechanisms as NonNullable<CombatSnapshot['mechanisms']>);
  const characterInput = sanhuaCharacter();
  characterInput.name = '散华';
  let otherPlan = withSnapshot({ characters: [Object.assign(characterInput, { chains: 4 })], entries });
  const imported = importVerifiedMechanisms(otherPlan, { definitions: exported });
  assert.equal(imported.ok, true);
  if (!imported.ok) throw new Error('verified import failed');
  otherPlan = imported.snapshot;
  assert.equal(
    otherPlan.mechanisms?.definitions.some(item => item.id === candidate.definition.id),
    true,
  );

  const duplicate = addMechanismCandidate(reviewed.snapshot, { definition: candidate.definition, characterId: 1102 });
  assert.equal(duplicate.ok, false);
  assert.ok(duplicate.issues.some(issue => issue.code === 'mechanism-overwrite'));
  const unsupported = createMechanismCandidate({
    declaration: {
      id: 'test.flat-damage',
      version: '1.0.0',
      name: '固定伤害候选',
      kind: 'resonance-chain',
      characterIds: [1102],
      scope: { characterIds: [1102] },
      operations: [
        {
          id: 'flat',
          kind: 'damageEffect',
          effectKind: 'flatDamage' as never,
          amount: { formula: 'constant', value: 30 },
        },
      ],
      family: 'test.flat',
    },
    nanoka: {
      version: '3.8',
      lang: 'zh',
      ref: 'character/1102/chains.6',
      quote: '固定伤害30',
      param: ['30'],
    },
  });
  assert.equal(unsupported.ok, false);
  assert.equal(unsupported.definition.verification, 'rejected');
  assert.ok(unsupported.definition.unsupported?.reason.includes('未定义的伤害运算'));
});

test('parameter reverse lookup shows derived versus player input and an audit points to changed hits', () => {
  const { character: sanhuaInput, entries: entriesInput } = sanhua();
  const augustaBuild = buildFromManual({
    stats: { atk: 2000, hp: 20000, def: 2000, critRate: 80, critDmg: 200, 'elementDmg:导电': 0 },
  });
  const augusta = characterFromBuild({ id: 1306, level: 90, element: '导电' }, augustaBuild);
  augusta.chains = 2;
  let snapshot = withSnapshot({
    characters: [sanhuaInput, augusta],
    entries: [...entriesInput, entry({ id: 'augusta-hit', ownerId: 1306, element: 3, damageType: 1 })],
    conditions: ['augusta:crown-active'],
  });
  snapshot = add(snapshot, 'augusta.chain2.crit-overflow-to-crit-damage');
  const instance = snapshot.mechanisms?.instances[0] as MechanismInstance;
  const definition = snapshot.mechanisms?.definitions[0] as MechanismDefinition;
  const key = mechanismDependencyKey(snapshot, instance, definition);
  instance.confirmedDependency = key;
  const first = setMechanismParameter(snapshot, {
    character: 1306,
    mechanism: '暴击溢出转暴击伤害',
    parameter: '暴伤转化量',
    value: 20,
  });
  assert.equal(first.ok, false); // Derived values cannot be directly overwritten.
  assert.ok(first.issues.some(issue => issue.code === 'mechanism-derived'));

  // Add a stack-gated source that crosses 100%, then verify reverse lookup describes its public name.
  const conversion = snapshot.mechanisms?.definitions[0] as MechanismDefinition;
  const inspect = inspectDamageParameters(snapshot, 'augusta-hit');
  assert.equal(inspect.ok, true);
  if (!inspect.ok) throw new Error('inspect failed');
  const param = inspect.value.mechanisms[0]?.parameters[0];
  assert.equal(param?.name, '转化获得的暴击伤害');
  assert.equal(param?.unit, 'percent');
  assert.equal(param?.editable, false);
  assert.equal(param?.changeInstead, '当前暴击率');
  assert.ok(param?.affectedEntries.includes('augusta-hit'));
  assert.ok(conversion);

  const changed = structuredClone(snapshot);
  const changedEntry = changed.entries.find(item => item.id === 'augusta-hit');
  if (changedEntry) changedEntry.hits = 2;
  const audits = settle(changed).issues.filter(issue => issue.code === 'mechanism-stale');
  assert.equal(audits.length, 1);
  assert.match(audits[0]?.detail ?? '', /hits/);
  const confirmed = confirmMechanismState(changed, instance.id, '2026-12-13T00:01:00.000Z');
  assert.equal(confirmed.ok, true);
  if (!confirmed.ok) throw new Error('confirmation failed');
  assert.equal(
    settle(confirmed.snapshot).issues.some(issue => issue.code === 'mechanism-stale'),
    false,
  );
});

test('mechanism snapshots serialize and re-settle; stage-2 schema 1 snapshots remain supported', () => {
  const { character, entries } = sanhua();
  let snapshot = withSnapshot({ characters: [character], entries });
  snapshot = add(snapshot, 'sanhua.chain5.ice-burst-crit-damage');
  const fromText = deserializeSnapshot(serializeSnapshot(snapshot));
  assert.equal(fromText.ok, true);
  if (!fromText.ok) throw new Error('snapshot rejected');
  assert.deepEqual(settle(fromText.snapshot).entries, settle(snapshot).entries);

  const old = withSnapshot({ entries });
  old.schemaVersion = 1;
  old.kernel.version = '0.1.0';
  delete old.mechanisms;
  const legacy = deserializeSnapshot(serializeSnapshot(old));
  assert.equal(legacy.ok, true);
  if (!legacy.ok) throw new Error('stage-2 snapshot rejected');
  assert.equal(settle(legacy.snapshot).totals.entries, entries.length);
});

test('malformed nested mechanism definitions are rejected with precise paths before settlement', () => {
  const { character, entries } = sanhua();
  character.chains = 6;
  let snapshot = withSnapshot({ characters: [character], entries, conditions: ['sanhua:ice-detonated'] });
  snapshot = add(snapshot, 'sanhua.chain5.ice-burst-crit-damage');
  snapshot = add(snapshot, 'sanhua.chain6.team-atk');
  const cases: { path: string; mutate: (copy: CombatSnapshot) => void }[] = [
    {
      path: 'mechanisms.definitions[0].operations[0]',
      mutate: copy => {
        (copy.mechanisms?.definitions[0]?.operations as unknown[])[0] = null;
      },
    },
    {
      path: 'mechanisms.definitions[1].parameters[0]',
      mutate: copy => {
        (copy.mechanisms?.definitions[1]?.parameters as unknown[])[0] = null;
      },
    },
    {
      path: 'mechanisms.definitions[0].scope',
      mutate: copy => {
        (copy.mechanisms?.definitions[0] as unknown as Record<string, unknown>).scope = null;
      },
    },
    {
      path: 'mechanisms.definitions[0].operations[0].amount',
      mutate: copy => {
        const operation = copy.mechanisms?.definitions[0]?.operations[0] as unknown as Record<string, unknown>;
        delete operation.amount;
      },
    },
  ];
  for (const item of cases) {
    const broken = structuredClone(snapshot);
    item.mutate(broken);
    const restored = deserializeSnapshot(serializeSnapshot(broken));
    assert.equal(restored.ok, false);
    assert.ok(
      restored.issues.some(issue => issue.path === item.path),
      item.path,
    );
    const report = settle(broken);
    assert.equal(report.blocked, true);
    assert.ok(
      report.issues.some(issue => issue.path === item.path),
      item.path,
    );
  }
});

test('outro damage follows its per-entry damage type rather than the triggering skill type', () => {
  const { character, entries } = sanhua();
  const triggered = entry({
    id: 'triggered-basic',
    ownerId: 1102,
    damageType: 0,
    formula: 'triggered',
    triggeredBy: { event: 'liberation cast' },
    skill: { type: '共鸣解放', name: '协同攻击' },
  });
  const snapshot = withSnapshot({
    characters: [character],
    entries: [...entries, triggered],
    effects: [
      {
        id: 'liberation-only',
        kind: 'damageBonus',
        value: 30,
        unit: 'percent',
        scope: { kind: 'character', characterId: 1102 },
        damageType: ['liberation'],
        source: { kind: 'manual' },
      },
      {
        id: 'basic-only',
        kind: 'damageBonus',
        value: 20,
        unit: 'percent',
        scope: { kind: 'character', characterId: 1102 },
        damageType: ['basic'],
        source: { kind: 'manual' },
      },
    ],
  });
  assert.equal(snapshot.effects.length, 2);
  const damage = result(snapshot, 'triggered-basic');
  assert.equal(damage?.damageType, 'basic');
  assert.equal(damage?.zones?.damageBonus, 1.6, JSON.stringify(damage?.effects)); // 40% elemental panel + 20% basic, not liberation.
  assert.equal(damage?.effects.find(item => item.effectId === 'basic-only')?.applied, true);
  assert.equal(damage?.effects.find(item => item.effectId === 'liberation-only')?.applied, false);
  assert.equal(damage?.effects.find(item => item.effectId === 'basic-only')?.reason, 'applied');
});

test('removing a mechanism instance isolates the base plan', () => {
  const { character, entries } = sanhua();
  let snapshot = withSnapshot({ characters: [character], entries });
  snapshot = add(snapshot, 'sanhua.chain5.ice-burst-crit-damage');
  const removed = removeMechanism(snapshot, 'sanhua.chain5.ice-burst-crit-damage:1102');
  assert.equal(removed.ok, true);
  if (!removed.ok) throw new Error('remove failed');
  assert.equal(snapshot.mechanisms?.instances.length, 1);
  assert.equal(removed.snapshot.mechanisms?.instances.length, 0);
  assert.equal(result(removed.snapshot, 'ice-glacier')?.trace.find(step => step.step === 'crit-damage')?.value, 150);
  assert.equal(result(snapshot, 'ice-glacier')?.trace.find(step => step.step === 'crit-damage')?.value, 250);
});

test('entry-scoped stat modifiers are rejected instead of leaking into character-wide stats', () => {
  const { character, entries } = sanhua();
  const snapshot = withSnapshot({ characters: [character], entries });
  const candidate = createMechanismCandidate({
    declaration: {
      id: 'test.entry-stat-modifier',
      version: '1.0.0',
      name: '逐条攻击修正测试',
      kind: 'resonance-chain',
      characterIds: [1102],
      scope: { characterIds: [1102], entryIds: ['ice-heavy'] },
      operations: [{ id: 'atk', kind: 'statModifier', stat: 'atkPct', amount: { formula: 'constant', value: 30 } }],
      family: 'test.entry-stat-modifier',
    },
    nanoka: { version: '3.8', lang: 'zh', ref: 'character/1102/chains.4', quote: '攻击提升30%。' },
  });
  assert.equal(candidate.ok, true);
  const added = addMechanismCandidate(snapshot, { definition: candidate.definition, characterId: 1102 });
  assert.equal(added.ok, true);
  if (!added.ok) throw new Error('candidate add failed');
  const reviewed = reviewMechanismCandidate(added.snapshot, 'test.entry-stat-modifier:1102', {
    reviewer: 'regression-test',
    accept: true,
    reviewedAt: '2026-12-13T00:00:00.000Z',
  });
  assert.equal(reviewed.ok, true);
  if (!reviewed.ok) throw new Error('candidate review failed');
  const selection = selectMechanismEntries(reviewed.snapshot, {
    instanceId: 'test.entry-stat-modifier:1102',
    entryIds: ['ice-heavy'],
  });
  assert.equal(selection.ok, false);
  assert.ok(selection.issues.some(issue => issue.code === 'mechanism-unsupported'));
  const report = settle(reviewed.snapshot);
  assert.ok(report.issues.some(issue => issue.code === 'mechanism-unsupported'));
  assert.equal(
    report.entries.find(item => item.entryId === 'ice-heavy')?.total?.expected,
    result(snapshot, 'ice-heavy')?.total?.expected,
  );
});

test('Sanhua chain 4 remains an inert candidate and requires an explicit next-hit choice', () => {
  const character = sanhuaCharacter();
  character.name = '散华';
  character.chains = 5;
  const shared = {
    ownerId: 1102,
    damageType: 1,
    skill: { type: '共鸣回路', name: '无明心音' },
    multiplier: { kind: 'rate_lv' as const, values: [9370], index: 0, damageId: '1102011001' },
  };
  const entries = [entry({ id: 'first', ...shared }), entry({ id: 'second', ...shared })];
  const snapshot = withSnapshot({
    characters: [character],
    entries,
    conditions: ['sanhua:liberation-cast-within-5s'],
  });
  const candidate = catalogMechanisms({ character: 1102, mechanism: '剑修五蕴', includeCandidates: true })[0]
    ?.definition;
  assert.equal(candidate?.verification, 'candidate');
  assert.equal(candidate?.evidence.quote.includes('下次重击'), true);
  assert.equal(candidate?.evidence.quote.includes('伤害提升{2}'), true);
  assert.equal(candidate?.operations[0]?.kind, 'damageEffect');
  assert.equal(
    candidate?.operations[0]?.kind === 'damageEffect' ? candidate.operations[0].effectKind : '',
    'multiplierBoost',
  );
  const baseFirst = result(snapshot, 'first')?.total?.expected;
  const baseSecond = result(snapshot, 'second')?.total?.expected;
  const added = addMechanismCandidate(snapshot, { definition: candidate as MechanismDefinition, characterId: 1102 });
  assert.equal(added.ok, true);
  if (!added.ok) throw new Error('candidate add failed');
  const unselected = settle(added.snapshot);
  assert.equal(unselected.entries.find(item => item.entryId === 'first')?.total?.expected, baseFirst);
  assert.equal(unselected.entries.find(item => item.entryId === 'second')?.total?.expected, baseSecond);
  assert.ok(unselected.issues.some(issue => issue.code === 'mechanism-candidate'));
  assert.ok(
    unselected.issues.some(issue => issue.code === 'mechanism-entry-selection' && issue.severity === 'assumption'),
  );
  const ambiguousLookup = inspectDamageParameters(added.snapshot, 'first');
  assert.equal(ambiguousLookup.ok && ambiguousLookup.value.mechanisms[0]?.selectionRequired, true);
  assert.deepEqual(ambiguousLookup.ok ? ambiguousLookup.value.mechanisms[0]?.selectedEntryIds : [], []);
  const invalidSelection = selectMechanismEntries(added.snapshot, {
    instanceId: 'sanhua.chain4.burst-multiplier:1102',
    entryIds: ['unrelated'],
  });
  assert.equal(invalidSelection.ok, false);
  assert.ok(invalidSelection.issues.some(issue => issue.path.endsWith('selectedEntryIds')));
  const selected = selectMechanismEntries(added.snapshot, {
    instanceId: 'sanhua.chain4.burst-multiplier:1102',
    entryIds: ['second'],
  });
  assert.equal(selected.ok, true);
  if (!selected.ok) throw new Error('candidate entry selection failed');
  const report = settle(selected.snapshot);
  assert.equal(report.entries.find(item => item.entryId === 'first')?.total?.expected, baseFirst);
  assert.equal(report.entries.find(item => item.entryId === 'second')?.total?.expected, baseSecond);
  assert.ok(report.issues.some(issue => issue.code === 'mechanism-candidate'));
});

test('Calcharo chain 2 can select one covered hit; attribution, reverse lookup, audit and settlement agree', () => {
  const calcharo = characterFromBuild(
    { id: 1301, name: '卡卡罗', level: 90, element: '导电' },
    buildFromManual({
      stats: { atk: 2000, hp: 20000, def: 2000, critRate: 0, critDmg: 150, 'elementDmg:导电': 0, skillDmg: 10 },
    }),
  );
  calcharo.chains = 2;
  const skillEntry = (id: string) =>
    entry({
      id,
      ownerId: 1301,
      element: 3,
      damageType: 4,
      skill: { type: '共鸣技能', name: '灭杀指令' },
      multiplier: { kind: 'rate_lv', values: [2594], index: 0, damageId: '1301011001' },
    });
  const triggeredBasic = entry({
    id: 'calcharo-liberation-triggered-basic',
    ownerId: 1301,
    element: 3,
    damageType: 0,
    formula: 'triggered',
    triggeredBy: { event: 'liberation summon' },
    skill: { type: '共鸣解放', name: '召唤攻击' },
    multiplier: { kind: 'manual', percent: 100 },
  });
  const snapshot = withSnapshot({
    characters: [calcharo],
    entries: [skillEntry('before-intro'), skillEntry('after-intro'), triggeredBasic],
    conditions: ['calcharo:intro-cast'],
  });
  const baseBefore = result(snapshot, 'before-intro')?.total?.expected;
  const baseAfter = result(snapshot, 'after-intro')?.total?.expected;
  const added = addMechanism(snapshot, {
    definitionId: 'calcharo.chain2.resonance-skill-bonus',
    characterId: 1301,
  });
  assert.equal(added.ok, true);
  if (!added.ok) throw new Error('Calcharo rule add failed');
  const selected = selectMechanismEntries(added.snapshot, {
    instanceId: 'calcharo.chain2.resonance-skill-bonus:1301',
    entryIds: ['after-intro'],
  });
  assert.equal(selected.ok, true);
  if (!selected.ok) throw new Error('Calcharo hit selection failed');
  // Selecting a covered hit is not player confirmation; the unconfirmed rule still does not count.
  assert.equal(
    settle(selected.snapshot).entries.find(item => item.entryId === 'after-intro')?.total?.expected,
    baseAfter,
  );
  const confirmed = confirmMechanismState(
    selected.snapshot,
    'calcharo.chain2.resonance-skill-bonus:1301',
    '2026-12-14T00:00:00.000Z',
    '测试用例：玩家确认变奏后覆盖此共鸣技能',
  );
  assert.equal(confirmed.ok, true);
  if (!confirmed.ok) throw new Error('Calcharo condition confirmation failed');
  const afterReport = settle(confirmed.snapshot);
  const restoredSelection = deserializeSnapshot(serializeSnapshot(confirmed.snapshot));
  assert.equal(restoredSelection.ok, true);
  if (!restoredSelection.ok) throw new Error('selected mechanism snapshot rejected');
  assert.deepEqual(settle(restoredSelection.snapshot).entries, afterReport.entries);
  const before = afterReport.entries.find(item => item.entryId === 'before-intro');
  const after = afterReport.entries.find(item => item.entryId === 'after-intro');
  const triggeredResult = afterReport.entries.find(item => item.entryId === 'calcharo-liberation-triggered-basic');
  assert.equal(before?.total?.expected, baseBefore);
  assert.ok((after?.total?.expected ?? 0) > (baseAfter ?? 0));
  assert.equal(
    after?.effects.find(effect => effect.applied && effect.value === 30)?.rule?.definitionId,
    'calcharo.chain2.resonance-skill-bonus',
  );
  assert.equal(
    before?.effects.some(effect => effect.applied && effect.value === 30),
    false,
  );
  assert.equal(triggeredResult?.damageType, 'basic');
  assert.equal(
    triggeredResult?.effects.some(effect => effect.applied && effect.value === 30),
    false,
  );
  const beforeLookup = inspectDamageParameters(confirmed.snapshot, 'before-intro');
  const afterLookup = inspectDamageParameters(confirmed.snapshot, 'after-intro');
  assert.equal(beforeLookup.ok && beforeLookup.value.mechanisms.length, 0);
  assert.equal(afterLookup.ok && afterLookup.value.mechanisms[0]?.selectedEntryIds[0], 'after-intro');
  assert.equal(afterLookup.ok && afterLookup.value.mechanisms[0]?.selectionRequired, false);

  const changedSelection = structuredClone(confirmed.snapshot);
  const instance = changedSelection.mechanisms?.instances.find(
    item => item.id === 'calcharo.chain2.resonance-skill-bonus:1301',
  );
  assert.ok(instance);
  if (!instance) throw new Error('Calcharo instance missing');
  instance.selectedEntryIds = ['before-intro'];
  const audit = auditMechanismState(changedSelection);
  assert.ok(audit[0]?.changes.some(change => change.field === 'coverage' && change.label === '明确选择的伤害条目'));
  const changedReport = settle(changedSelection);
  assert.ok(changedReport.issues.some(issue => issue.code === 'mechanism-stale'));
  assert.equal(changedReport.entries.find(item => item.entryId === 'before-intro')?.total?.expected, baseBefore);
  assert.equal(changedReport.entries.find(item => item.entryId === 'after-intro')?.total?.expected, baseAfter);
  const reconfirmed = confirmMechanismState(
    changedSelection,
    instance.id,
    '2026-12-14T00:02:00.000Z',
    '测试用例：玩家重新确认改选后的命中',
  );
  assert.equal(reconfirmed.ok, true);
  if (reconfirmed.ok) {
    const reconfirmedReport = settle(reconfirmed.snapshot);
    assert.ok(
      (reconfirmedReport.entries.find(item => item.entryId === 'before-intro')?.total?.expected ?? 0) >
        (baseBefore ?? 0),
    );
    assert.equal(reconfirmedReport.entries.find(item => item.entryId === 'after-intro')?.total?.expected, baseAfter);
  }
});
