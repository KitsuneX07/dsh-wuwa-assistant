import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assemblePlan } from '../src/host/combat/assemble.ts';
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
  setMechanismTargets,
} from '../src/host/combat/index.ts';
import type {
  CombatSnapshot,
  MechanismDefinition,
  MechanismInstance,
  RebuildInput,
} from '../src/shared/combat/contracts.ts';
import type { Element } from '../src/shared/combat/units.ts';
import { buildFromManual, buildFromRebuild, characterFromBuild } from '../src/host/combat/build.ts';
import { templateCharacter, templates } from '../src/host/combat/templates.ts';
import { createSnapshot, deserializeSnapshot, serializeSnapshot } from '../src/host/combat/snapshot.ts';
import { settle } from '../src/host/combat/index.ts';
import { draft, entry, enemy90, sanhuaCharacter } from './combat-fixtures.ts';

function withSnapshot(options: Parameters<typeof draft>[0] = {}): CombatSnapshot {
  const created = createSnapshot(draft(options));
  assert.equal(created.ok, true, created.ok ? '' : created.issues.map(issue => issue.detail).join('; '));
  if (!created.ok) throw new Error('unreachable');
  return created.snapshot;
}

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

void enemy90;

function qingxiaoEntry(id: string, skillName: string, skillType = '共鸣回路') {
  return entry({
    id,
    ownerId: 1413,
    damageType: 0,
    canCrit: false,
    skill: { type: skillType, name: skillName },
    multiplier: { kind: 'manual', percent: 1000 },
  });
}

function qingxiaoCharacter() {
  const character = sanhuaCharacter();
  character.id = 1413;
  character.name = '清宵';
  character.element = '气动';
  return character;
}

function qingxiaoSnapshot(entries = true) {
  const character = qingxiaoCharacter();
  const rows = entries
    ? [
        qingxiaoEntry('illusion-a1', '普攻·昙体仙身'),
        qingxiaoEntry('tianjun', '重击·天钧荡煞·昙体仙身'),
        qingxiaoEntry('sword-a1', '普攻·弦剑', '常态攻击'),
      ]
    : [];
  return withSnapshot({ characters: [character], entries: rows });
}

const QINGXIAO_HEART_LOCK_IN_SCOPE = [
  '1413070010', // 重击·弦剑
  '1413080010', // 普攻·昙体仙身第一段
  '1413081010', // 普攻·昙体仙身第二段
  '1413082010', // 普攻·昙体仙身第三段
  '1413083010', // 普攻·昙体仙身第四段
  '14130120040', // 闪避反击·昙体仙身
  '14130100010', // 重击·天钧荡煞·昙体仙身
  '1413014001', // 共鸣解放·天光云影沧澜兴
];

/** 未被两条清宵规则覆盖的相邻招式与已放大变体，均须保持原伤。 */
const QINGXIAO_NEAR_MISS = [
  '1413010010', // 普攻·弦剑第一段
  '1413050010', // 浮声一刹·行罚
  '14130150010', // 变奏技能·改韵易调
  '1413011001', // 空中下落攻击
  '1413080011', // 普攻·昙体仙身第一段的 2 倍变体
  '1413070012', // 重击·弦剑的 1.4 倍变体
];

function qingxiaoAssembly(damageIds: string[]): CombatSnapshot {
  const built = assemblePlan({
    characters: [1413, 1211, 1209],
    rows: [],
    rotation: {
      cycle: {
        repeat: 1,
        durationSeconds: 25,
        hits: damageIds.map((damageId, i) => ({ id: `h${i}`, step: 's', ownerId: 1413, damageId, hits: 1 })),
      },
    },
  }).result;
  if (!built.ok) throw Error(JSON.stringify(built.issues));
  return built.snapshot;
}

function qingxiaoRatio(base: ReturnType<typeof settle>, report: ReturnType<typeof settle>, index: number): number {
  const entryId = `round-1::cycle-h${index}`;
  const before = base.entries.find(item => item.entryId === entryId)?.perHit?.nonCrit ?? 0;
  const after = report.entries.find(item => item.entryId === entryId)?.perHit?.nonCrit ?? 0;
  return after / before;
}

test('清宵心识锁定只加深列举技能，前七层额外加成由层数换算而不另设参数', () => {
  const damageIds = [...QINGXIAO_HEART_LOCK_IN_SCOPE, ...QINGXIAO_NEAR_MISS];
  const base = settle(qingxiaoAssembly(damageIds));
  const added = addMechanism(qingxiaoAssembly(damageIds), {
    definitionId: 'qingxiao.heart-lock.deepen',
    characterId: 1413,
  });
  assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
  if (!added.ok) return;
  const view = inspectDamageParameters(added.snapshot, 'round-1::cycle-h1');
  assert.equal(view.ok, true);
  if (!view.ok) return;
  const rule = view.value.mechanisms[0];
  assert.equal(rule?.definitionVersion, '2.0.0');
  assert.deepEqual(
    rule?.parameters.map(item => item.name),
    ['心识锁定层数'],
  );
  assert.equal(rule?.parameters[0]?.allowed.max, 15);
  assert.equal(rule?.parameters[0]?.affectedEntries.length, QINGXIAO_HEART_LOCK_IN_SCOPE.length);

  const outOfRange = setMechanismParameter(added.snapshot, {
    mechanism: '心识锁定伤害加深',
    parameter: '心识锁定层数',
    value: 16,
  });
  assert.equal(outOfRange.ok, false);
  assert.match(outOfRange.issues[0]?.detail ?? '', /0–15/);
  assert.equal(JSON.stringify(outOfRange.snapshot), JSON.stringify(added.snapshot));

  const threeUnconfirmed = setMechanismParameter(added.snapshot, {
    mechanism: '心识锁定伤害加深',
    parameter: '心识锁定层数',
    value: 3,
  });
  assert.equal(threeUnconfirmed.ok, true);
  if (!threeUnconfirmed.ok) return;
  // Filling the layers parameter does not confirm the condition; unknown stays uncounted.
  const unconfirmedReport = settle(threeUnconfirmed.snapshot);
  assert.equal(unconfirmedReport.totals.expected, base.totals.expected);
  assert.ok(unconfirmedReport.issues.some(issue => issue.code === 'mechanism-condition'));
  const threeConfirmed = confirmMechanismState(
    threeUnconfirmed.snapshot,
    'qingxiao.heart-lock.deepen:1413',
    '2026-12-14T00:00:00.000Z',
    '玩家明确：目标当前有3层心识锁定',
  );
  assert.equal(threeConfirmed.ok, true);
  if (!threeConfirmed.ok) return;
  const three = { snapshot: threeConfirmed.snapshot };
  const report = settle(three.snapshot);
  // 3 层 × 2% + 前 3 层 × 5% = 21% 加深。
  for (const index of QINGXIAO_HEART_LOCK_IN_SCOPE.keys()) {
    assert.ok(Math.abs(qingxiaoRatio(base, report, index) - 1.21) < 0.02, `h${index}`);
  }
  for (const index of QINGXIAO_NEAR_MISS.keys()) {
    const offset = QINGXIAO_HEART_LOCK_IN_SCOPE.length + index;
    assert.ok(Math.abs(qingxiaoRatio(base, report, offset) - 1) < 1e-9, `h${offset}`);
  }
  // 两条运算（每层 2% 与前七层 5%）都归因到同一条规则，不覆盖也不重复实例。
  const attributed = report.entries[0]?.effects.filter(
    effect => effect.applied && effect.rule?.definitionId === 'qingxiao.heart-lock.deepen',
  );
  assert.deepEqual(
    attributed?.map(effect => effect.kind),
    ['damageAmplify', 'damageAmplify'],
  );
  const saved = deserializeSnapshot(serializeSnapshot(three.snapshot));
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  const resettled = settle(saved.snapshot);
  assert.deepEqual(
    resettled.entries.map(item => item.perHit?.nonCrit),
    report.entries.map(item => item.perHit?.nonCrit),
  );

  const tenUnconfirmed = setMechanismParameter(three.snapshot, {
    mechanism: '心识锁定伤害加深',
    parameter: '心识锁定层数',
    value: 10,
  });
  assert.equal(tenUnconfirmed.ok, true);
  if (!tenUnconfirmed.ok) return;
  assert.ok(settle(tenUnconfirmed.snapshot).issues.some(issue => issue.code === 'mechanism-stale'));
  const tenConfirmed = confirmMechanismState(
    tenUnconfirmed.snapshot,
    'qingxiao.heart-lock.deepen:1413',
    '2026-12-14T00:01:00.000Z',
    '玩家重新确认：目标当前有10层心识锁定',
  );
  assert.equal(tenConfirmed.ok, true);
  if (!tenConfirmed.ok) return;
  // 10 层 × 2% + 前 7 层（封顶）× 5% = 55%，不能按 10 层算 70%。
  const capped = settle(tenConfirmed.snapshot);
  assert.ok(Math.abs(qingxiaoRatio(base, capped, 0) - 1.55) < 0.02, String(qingxiaoRatio(base, capped, 0)));
});

test('清宵昙体普攻倍率提升只作用于基础分段，需显式声明受益分段且不预设全程覆盖', () => {
  const damageIds = [
    '1413080010',
    '1413081010',
    '1413082010',
    '1413083010',
    '14130120040',
    '14130100010',
    '1413080011',
  ];
  const base = settle(qingxiaoAssembly(damageIds));
  const added = addMechanism(qingxiaoAssembly(damageIds), {
    definitionId: 'qingxiao.illusion-basic.multiplier',
    characterId: 1413,
  });
  assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
  if (!added.ok) return;
  const instanceId = 'qingxiao.illusion-basic.multiplier:1413';
  const pending = settle(added.snapshot);
  assert.equal(pending.totals.expected, base.totals.expected);
  assert.ok(
    pending.issues.some(
      item =>
        item.code === 'mechanism-entry-selection' && item.severity === 'assumption' && /受益分段/.test(item.detail),
    ),
  );

  const outside = selectMechanismEntries(added.snapshot, { instanceId, entryIds: ['round-1::cycle-h4'] });
  assert.equal(outside.ok, false);
  assert.match(outside.issues[0]?.detail ?? '', /范围外/);

  const selected = selectMechanismEntries(added.snapshot, {
    instanceId,
    entryIds: ['round-1::cycle-h0', 'round-1::cycle-h2'],
  });
  assert.equal(selected.ok, true, selected.ok ? '' : selected.issues.map(item => item.detail).join('; '));
  if (!selected.ok) return;
  // Selecting only some segments does not confirm the trigger/coverage condition by itself.
  const selectedUnconfirmed = settle(selected.snapshot);
  assert.equal(selectedUnconfirmed.totals.expected, base.totals.expected);
  assert.ok(selectedUnconfirmed.issues.some(item => item.code === 'mechanism-condition'));
  const confirmed = confirmMechanismState(
    selected.snapshot,
    instanceId,
    '2026-12-14T00:00:00.000Z',
    '玩家明确：仅第一轮昙体普攻第一段与第三段享受解锁前倍率提升',
  );
  assert.equal(confirmed.ok, true);
  if (!confirmed.ok) return;
  const report = settle(confirmed.snapshot);
  // 只有声明的两段翻倍；同技能未选分段、闪避反击、天钧与 2 倍变体都保持原伤。
  assert.ok(Math.abs(qingxiaoRatio(base, report, 0) - 2) < 0.02);
  assert.ok(Math.abs(qingxiaoRatio(base, report, 2) - 2) < 0.02);
  for (const index of [1, 3, 4, 5, 6]) {
    assert.ok(Math.abs(qingxiaoRatio(base, report, index) - 1) < 0.02, `h${index}`);
  }
  assert.equal(
    report.entries[0]?.effects.find(effect => effect.applied && effect.kind === 'multiplierBoost')?.rule?.definitionId,
    'qingxiao.illusion-basic.multiplier',
  );
  const restored = deserializeSnapshot(serializeSnapshot(confirmed.snapshot));
  assert.equal(restored.ok, true);
  if (restored.ok) {
    assert.deepEqual(
      settle(restored.snapshot).entries.map(item => item.perHit?.nonCrit),
      report.entries.map(item => item.perHit?.nonCrit),
    );
  }
});

test('清宵天钧按无相心剑的确切基础分段强化，不重复加成或泄漏至下次施放', () => {
  const result = assemblePlan({
    characters: [1413, 1211, 1209],
    rows: [],
    rotation: {
      cycle: {
        repeat: 2,
        durationSeconds: 25,
        hits: ['14130100010', '14130100030', '14130100020', '14130100031', '1413080010'].map((damageId, i) => ({
          id: `h${i}`,
          step: i < 2 ? '强化天钧' : '其他',
          ownerId: 1413,
          damageId,
          hits: i === 0 ? 9 : 1,
        })),
      },
    },
  }).result;
  if (!result.ok) throw Error(JSON.stringify(result.issues));
  const base = settle(result.snapshot);
  const definitionId = 'qingxiao.tianjun.empowered';
  const added = addMechanism(result.snapshot, { definitionId, characterId: 1413 });
  if (!added.ok) throw Error(JSON.stringify(added.issues));
  const entryIds = ['round-1::cycle-h0', 'round-1::cycle-h1', 'round-2::cycle-h2'];
  const view = inspectDamageParameters(added.snapshot, entryIds[0]);
  assert.equal(view.ok && view.value.mechanisms[0]?.selectionRequired, true);
  assert.equal(settle(added.snapshot).totals.expected, base.totals.expected);
  const instanceId = `${definitionId}:1413`;
  assert.equal(selectMechanismEntries(added.snapshot, { instanceId, entryIds: ['round-1::cycle-h3'] }).ok, false);
  const selected = selectMechanismEntries(added.snapshot, { instanceId, entryIds });
  if (!selected.ok) throw Error(JSON.stringify(selected.issues));
  assert.equal(settle(selected.snapshot).totals.expected, base.totals.expected);
  const confirmed = confirmMechanismState(
    selected.snapshot,
    instanceId,
    '2026-12-14T00:00:00.000Z',
    '玩家明确：每次弦剑后未切人的下一次天钧为基础分段受益',
  );
  if (!confirmed.ok) throw Error(JSON.stringify(confirmed.issues));
  const saved = deserializeSnapshot(serializeSnapshot(confirmed.snapshot));
  if (!saved.ok) throw Error(JSON.stringify(saved.issues));
  const report = settle(saved.snapshot);
  assert.equal(report.entries.length, 10);
  for (const [i, hit] of report.entries.entries()) {
    const before = base.entries[i].perHit?.nonCrit ?? 0;
    assert.ok(before > 0);
    const ratio = (hit.perHit?.nonCrit ?? 0) / before;
    assert.ok(Math.abs(ratio - (entryIds.includes(hit.entryId) ? 2 : 1)) < 0.01, hit.entryId);
  }
});

test('清宵昙体闪避反击按显式分段获得 100% 倍率提升，不误伤相邻招式', () => {
  const damageIds = ['14130120040', '14130120050', '14130120060', '1413080010', '1413010010'];
  const base = settle(qingxiaoAssembly(damageIds));
  const added = addMechanism(qingxiaoAssembly(damageIds), {
    definitionId: 'qingxiao.illusion-dodge.multiplier',
    characterId: 1413,
  });
  assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
  if (!added.ok) return;
  const instanceId = 'qingxiao.illusion-dodge.multiplier:1413';
  assert.equal(settle(added.snapshot).totals.expected, base.totals.expected);
  const outside = selectMechanismEntries(added.snapshot, { instanceId, entryIds: ['round-1::cycle-h3'] });
  assert.equal(outside.ok, false);
  const selected = selectMechanismEntries(added.snapshot, {
    instanceId,
    entryIds: ['round-1::cycle-h0', 'round-1::cycle-h2'],
  });
  assert.equal(selected.ok, true, selected.ok ? '' : selected.issues.map(item => item.detail).join('; '));
  if (!selected.ok) return;
  const confirmed = confirmMechanismState(
    selected.snapshot,
    instanceId,
    '2026-12-15T00:00:00.000Z',
    '玩家明确：仅选择的昙体闪避反击分段享受解锁前倍率提升',
  );
  assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(item => item.detail).join('; '));
  if (!confirmed.ok) return;
  const report = settle(confirmed.snapshot);
  for (const [index, expected] of [
    [0, 2],
    [1, 1],
    [2, 2],
    [3, 1],
    [4, 1],
  ] as const) {
    assert.ok(Math.abs(qingxiaoRatio(base, report, index) - expected) < 0.02, `h${index}`);
  }
});

test('莫宁延奏递归对全队提供 25% 全伤害加深，未确认时不计入', () => {
  const moning = sanhuaCharacter();
  moning.id = 1209;
  moning.name = '莫宁';
  moning.element = '热熔';
  const entries = [qingxiaoEntry('illusion-a1', '普攻·昙体仙身'), qingxiaoEntry('tianjun', '重击·天钧荡煞·昙体仙身')];
  const snapshot = withSnapshot({ characters: [moning, qingxiaoCharacter()], entries });
  const base = settle(snapshot);
  const added = addMechanism(snapshot, { definitionId: 'moning.outro.all-damage', characterId: 1209 });
  assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
  if (!added.ok) return;
  assert.equal(settle(added.snapshot).totals.expected, base.totals.expected);
  const confirmed = confirmMechanismState(
    added.snapshot,
    'moning.outro.all-damage:1209',
    '2026-12-15T00:00:00.000Z',
    '玩家明确：受益角色处于莫宁延奏持续时间内',
  );
  assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(item => item.detail).join('; '));
  if (!confirmed.ok) return;
  const report = settle(confirmed.snapshot);
  for (const id of ['illusion-a1', 'tianjun']) {
    const before = base.entries.find(item => item.entryId === id)?.perHit?.expected ?? 0;
    const after = report.entries.find(item => item.entryId === id)?.perHit?.expected ?? 0;
    assert.ok(Math.abs(after / before - 1.25) < 0.01, String(after / before));
  }
});

test('达妮娅熵变强化攻击提升只作用于自身', () => {
  const built = assemblePlan({
    characters: [1211, 1413, 1209],
    rows: [],
    rotation: {
      cycle: {
        repeat: 1,
        durationSeconds: 25,
        hits: [
          { id: 'd', step: 'd', ownerId: 1211, damageId: '1211009001', hits: 1 },
          { id: 'q', step: 'q', ownerId: 1413, damageId: '1413080010', hits: 1 },
        ],
      },
    },
  }).result;
  if (!built.ok) throw Error(JSON.stringify(built.issues));
  const base = settle(built.snapshot);
  const added = addMechanism(built.snapshot, { definitionId: 'daniya.entropy-form.attack', characterId: 1211 });
  assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
  if (!added.ok) return;
  assert.equal(settle(added.snapshot).totals.expected, base.totals.expected);
  const confirmed = confirmMechanismState(
    added.snapshot,
    'daniya.entropy-form.attack:1211',
    '2026-12-15T00:00:00.000Z',
    '玩家明确：达妮娅处于熵变强化·幻灭之形',
  );
  assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(item => item.detail).join('; '));
  if (!confirmed.ok) return;
  const report = settle(confirmed.snapshot);
  const ratio = (id: string) => {
    const before = base.entries.find(item => item.entryId === id)?.perHit?.expected ?? 0;
    const after = report.entries.find(item => item.entryId === id)?.perHit?.expected ?? 0;
    return after / before;
  };
  assert.ok(ratio('round-1::cycle-d') > 1.1 && ratio('round-1::cycle-d') < 1.4, String(ratio('round-1::cycle-d')));
  assert.ok(Math.abs(ratio('round-1::cycle-q') - 1) < 1e-9, String(ratio('round-1::cycle-q')));
});

test('达妮娅延奏对受益角色提供 15% 或 40% 全伤害加深', () => {
  const base = settle(qingxiaoSnapshot());
  const daniya = sanhuaCharacter();
  daniya.id = 1211;
  daniya.name = '达妮娅';
  daniya.element = '热熔';
  const entries = [qingxiaoEntry('illusion-a1', '普攻·昙体仙身'), qingxiaoEntry('tianjun', '重击·天钧荡煞·昙体仙身')];
  const snapshot = withSnapshot({ characters: [daniya, qingxiaoCharacter()], entries });
  const added = addMechanism(snapshot, {
    definitionId: 'daniya.outro.all-damage',
    characterId: 1211,
    instanceId: 'daniya-outro',
  });
  assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
  if (!added.ok) return;
  const target = (targetCharacterIds: number[]) =>
    setMechanismTargets(added.snapshot, { instanceId: 'daniya-outro', targetCharacterIds });
  assert.equal(target([1211]).ok, false);
  assert.equal(target([1211, 1413]).ok, false);
  const next = target([1413]);
  if (!next.ok) throw Error(JSON.stringify(next.issues));
  const normal = confirmMechanismState(next.snapshot, 'daniya-outro');
  if (!normal.ok) throw Error(JSON.stringify(normal.issues));
  assert.ok(
    Math.abs(
      (settle(normal.snapshot).entries[0].perHit?.expected ?? 0) / (base.entries[0].perHit?.expected ?? 1) - 1.15,
    ) < 0.01,
  );
  const selected = selectMechanismEntries(next.snapshot, {
    instanceId: 'daniya-outro',
    entryIds: ['illusion-a1'],
  });
  assert.equal(selected.ok, true, selected.ok ? '' : selected.issues.map(item => item.detail).join('; '));
  if (!selected.ok) return;
  const enhanced = setMechanismParameter(selected.snapshot, {
    mechanism: '未竟的谎言全伤害加深',
    parameter: '附加偏移后',
    value: 1,
  });
  assert.equal(enhanced.ok, true, enhanced.ok ? '' : enhanced.issues.map(item => item.detail).join('; '));
  if (!enhanced.ok) return;
  const confirmed = confirmMechanismState(
    enhanced.snapshot,
    'daniya-outro',
    '2026-12-14T00:00:00.000Z',
    '玩家明确：受益角色在持续时间内附加偏移并处于延奏覆盖',
  );
  assert.equal(confirmed.ok, true);
  if (!confirmed.ok) return;
  const report = settle(confirmed.snapshot);
  const ratio = (id: string) => {
    const before = base.entries.find(item => item.entryId === id)?.perHit?.expected ?? 0;
    const after = report.entries.find(item => item.entryId === id)?.perHit?.expected ?? 0;
    return after / before;
  };
  assert.ok(Math.abs(ratio('illusion-a1') - 1.4) < 0.01, String(ratio('illusion-a1')));
  assert.ok(Math.abs(ratio('tianjun') - 1) < 1e-9, String(ratio('tianjun')));
});

test('干涉响应按层数与增幅点数相乘提升最终伤害', () => {
  const base = settle(qingxiaoSnapshot());
  let snapshot = qingxiaoSnapshot();
  const added = addMechanism(snapshot, {
    definitionId: 'qingxiao.tune-response.final-damage',
    characterId: 1413,
  });
  assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
  if (!added.ok) return;
  snapshot = added.snapshot;
  for (const [parameter, value] of [
    ['干涉层数', 2],
    ['谐度破坏增幅', 10],
  ] as const) {
    const set = setMechanismParameter(snapshot, { mechanism: '干涉响应最终伤害', parameter, value });
    assert.equal(set.ok, true, set.ok ? '' : set.issues.map(item => item.detail).join('; '));
    if (!set.ok) return;
    snapshot = set.snapshot;
  }
  const confirmed = confirmMechanismState(
    snapshot,
    'qingxiao.tune-response.final-damage:1413',
    '2026-12-14T00:00:00.000Z',
    '玩家明确：目标有2层干涉，清宵有10点谐度破坏增幅',
  );
  assert.equal(confirmed.ok, true);
  if (!confirmed.ok) return;
  const report = settle(confirmed.snapshot);
  const before = base.entries.find(item => item.entryId === 'illusion-a1')?.perHit?.expected ?? 0;
  const after = report.entries.find(item => item.entryId === 'illusion-a1')?.perHit?.expected ?? 0;
  // 0.12% × 2 层 × 10 点 = 2.4%
  assert.ok(Math.abs(after / before - 1.024) < 0.002, String(after / before));
});

test('旧机制快照缺少条件字段时仍按原确认行为离线复算', () => {
  const character = qingxiaoCharacter();
  character.name = '清宵';
  const base = withSnapshot({
    characters: [character],
    entries: [
      entry({
        id: 'legacy-hit',
        ownerId: 1413,
        damageType: 0,
        canCrit: false,
        skill: { type: '共鸣回路', name: '无相心剑' },
        multiplier: { kind: 'rate_lv', values: [1000], index: 0, damageId: '1413080010' },
      }),
    ],
  });
  const baseExpected = settle(base).totals.expected;
  const added = addMechanism(base, { definitionId: 'qingxiao.heart-lock.deepen', characterId: 1413 });
  assert.equal(added.ok, true);
  if (!added.ok) return;
  const set = setMechanismParameter(added.snapshot, {
    mechanism: '心识锁定伤害加深',
    parameter: '心识锁定层数',
    value: 3,
  });
  assert.equal(set.ok, true);
  if (!set.ok) return;
  const confirmed = confirmMechanismState(
    set.snapshot,
    'qingxiao.heart-lock.deepen:1413',
    '2026-12-14T00:00:00.000Z',
    '玩家明确：目标当前有3层心识锁定',
  );
  assert.equal(confirmed.ok, true);
  if (!confirmed.ok) return;
  const currentExpected = settle(confirmed.snapshot).totals.expected;
  assert.ok(currentExpected > baseExpected);
  const legacy = structuredClone(confirmed.snapshot);
  delete legacy.mechanisms?.instances[0]?.condition;
  const restored = deserializeSnapshot(serializeSnapshot(legacy));
  assert.equal(restored.ok, true, restored.ok ? '' : restored.issues.map(item => item.detail).join('; '));
  if (!restored.ok) return;
  assert.equal(restored.snapshot.mechanisms?.instances[0]?.condition, undefined);
  assert.ok(Math.abs(settle(restored.snapshot).totals.expected - currentExpected) < 1e-6);
});

test('莫宁干涉标记按共鸣效率线性提升并封顶 40%', () => {
  const moning = sanhuaCharacter();
  moning.id = 1209;
  moning.name = '莫宁';
  moning.element = '热熔';
  const entries = [qingxiaoEntry('illusion-a1', '普攻·昙体仙身')];
  const base = settle(withSnapshot({ characters: [moning, qingxiaoCharacter()], entries }));
  const before = base.entries.find(item => item.entryId === 'illusion-a1')?.zones?.damageBonus ?? 0;

  const bonusGain = (value: number) => {
    const created = withSnapshot({ characters: [moning, qingxiaoCharacter()], entries });
    const added = addMechanism(created, {
      definitionId: 'moning.interference-mark.team-damage',
      characterId: 1209,
    });
    assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
    if (!added.ok) return 0;
    const set = setMechanismParameter(added.snapshot, {
      mechanism: '干涉标记队伤提升',
      parameter: '共鸣效率',
      value,
    });
    assert.equal(set.ok, true, set.ok ? '' : set.issues.map(item => item.detail).join('; '));
    if (!set.ok) return 0;
    const confirmed = confirmMechanismState(
      set.snapshot,
      'moning.interference-mark.team-damage:1209',
      '2026-12-14T00:00:00.000Z',
      `玩家明确：目标处于干涉且莫宁共鸣效率为 ${value}%`,
    );
    assert.equal(confirmed.ok, true);
    if (!confirmed.ok) return 0;
    const report = settle(confirmed.snapshot);
    const after = report.entries.find(item => item.entryId === 'illusion-a1')?.zones?.damageBonus ?? 0;
    return after - before;
  };
  // 200% 共鸣效率：(200-100)×0.25% = 25%；300%：(300-100)×0.25% = 50%，封顶 40%。
  assert.ok(Math.abs(bonusGain(200) - 0.25) < 0.002, String(bonusGain(200)));
  assert.ok(Math.abs(bonusGain(300) - 0.4) < 0.002, String(bonusGain(300)));
});

test('9.2 verified chain multiplier rules only affect their scoped damage ids', () => {
  const rules: {
    definitionId: string;
    charId: number;
    chain: number;
    damageId: string;
    boost: number;
    damageType?: number;
    offDamageType?: number;
  }[] = [
    { definitionId: 'feixue.chain2.kagami-multiplier', charId: 1108, chain: 2, damageId: '11081220010', boost: 125 },
    { definitionId: 'luosela.chain3.duansheli-multiplier', charId: 1109, chain: 3, damageId: '1109014011', boost: 100 },
    { definitionId: 'luosela.chain5.yiwang-multiplier', charId: 1109, chain: 5, damageId: '1109010021', boost: 50 },
    { definitionId: 'yinlin.chain3.judgment-multiplier', charId: 1302, chain: 3, damageId: '1302020041', boost: 55 },
    { definitionId: 'jinhsi.chain5.yisui-multiplier', charId: 1304, chain: 5, damageId: '1304300001', boost: 120 },
    { definitionId: 'brant.chain3.flame-multiplier', charId: 1206, chain: 3, damageId: '1206203001', boost: 42 },
    { definitionId: 'lupa.chain4.wolf-multiplier', charId: 1207, chain: 4, damageId: '120751301', boost: 125 },
    { definitionId: 'anke.chain3.goat-multiplier', charId: 1203, chain: 3, damageId: '1203110002', boost: 40 },
    {
      definitionId: 'anke.chain5.skill-bonus',
      charId: 1203,
      chain: 5,
      damageId: '1203001986',
      boost: 35,
      damageType: 4,
      offDamageType: 0,
    },
    {
      definitionId: 'jiabeilina.chain3.liberation-multiplier',
      charId: 1208,
      chain: 3,
      damageId: '12083020020',
      boost: 130,
    },
    { definitionId: 'jiabeilina.chain5.skill-multiplier', charId: 1208, chain: 5, damageId: '12080070010', boost: 150 },
    {
      definitionId: 'rover.electro.chain3.overload-multiplier',
      charId: 1310,
      chain: 3,
      damageId: '13091110200',
      boost: 20,
    },
    {
      definitionId: 'rover.electro.chain4.final-strategy-multiplier',
      charId: 1310,
      chain: 4,
      damageId: '13092000100',
      boost: 20,
    },
    { definitionId: 'suoming.chain5.prison-multiplier', charId: 1312, chain: 5, damageId: '1312050001', boost: 40 },
    { definitionId: 'qiushui.chain4.mist-bullet-bonus', charId: 1403, chain: 4, damageId: '1403030030', boost: 30 },
    { definitionId: 'qianxiao.chain5.jike-bonus', charId: 1508, chain: 5, damageId: '1508500001', boost: 100 },
    { definitionId: 'linnai.chain5.spray-multiplier', charId: 1509, chain: 5, damageId: '15090050010', boost: 70 },
    { definitionId: 'chun.chain2.yirihua-multiplier', charId: 1603, chain: 2, damageId: '1603014001', boost: 120 },
    {
      definitionId: 'yangyang.chain3.skill-bonus',
      charId: 1402,
      chain: 3,
      damageId: '1402105004',
      boost: 40,
      damageType: 4,
      offDamageType: 0,
    },
    { definitionId: 'yangyang.chain5.liberation-bonus', charId: 1402, chain: 5, damageId: '1402301001', boost: 85 },
    {
      definitionId: 'xiakong.chain5.liberation-bonus',
      charId: 1407,
      chain: 5,
      damageId: '1407200070',
      boost: 40,
      damageType: 2,
      offDamageType: 0,
    },
    {
      definitionId: 'younuo.chain5.liberation-bonus',
      charId: 1410,
      chain: 5,
      damageId: '1410300001',
      boost: 20,
      damageType: 2,
      offDamageType: 0,
    },
    { definitionId: 'dengdeng.chain3.liberation-bonus', charId: 1504, chain: 3, damageId: '1504050000', boost: 30 },
    { definitionId: 'feixue.chain5.skill-multiplier', charId: 1108, chain: 5, damageId: '11080110010', boost: 80 },
    {
      definitionId: 'suisui.chain5.basic-heavy-multiplier',
      charId: 1110,
      chain: 5,
      damageId: '11100060010',
      boost: 100,
    },
    { definitionId: 'canteleila.chain1.skill-multiplier', charId: 1607, chain: 1, damageId: '1607201001', boost: 50 },
    {
      definitionId: 'canteleila.chain2.awakening-multiplier',
      charId: 1607,
      chain: 2,
      damageId: '1607210002',
      boost: 245,
    },
    {
      definitionId: 'canteleila.chain3.drowning-multiplier',
      charId: 1607,
      chain: 3,
      damageId: '1607301001',
      boost: 370,
    },
    { definitionId: 'fuluoluo.chain1.multiplier', charId: 1608, chain: 1, damageId: '1608004013', boost: 80 },
    { definitionId: 'lingyang.inherent.intro-bonus', charId: 1104, chain: 0, damageId: '1104091001', boost: 50 },
    { definitionId: 'jinhsi.inherent.intro-multiplier', charId: 1304, chain: 0, damageId: '1304402001', boost: 50 },
    { definitionId: 'xiakong.inherent.heavy-bonus', charId: 1407, chain: 0, damageId: '1407103010', boost: 30 },
    {
      definitionId: 'yuanwu.inherent.lift-thunder-multiplier',
      charId: 1303,
      chain: 0,
      damageId: '1303904005',
      boost: 40,
    },
    { definitionId: 'jianxin.inherent.liberation-bonus', charId: 1405, chain: 0, damageId: '1405041001', boost: 20 },
    {
      definitionId: 'rover.spectro.inherent.echo-bonus',
      charId: 1501,
      chain: 0,
      damageId: '1502005001',
      boost: 60,
    },
    {
      definitionId: 'rover.spectro.inherent.echo-bonus',
      charId: 1502,
      chain: 0,
      damageId: '1502005002',
      boost: 60,
    },
    { definitionId: 'feixue.chain3.heavy-multiplier', charId: 1108, chain: 3, damageId: '11080050030', boost: 160 },
    { definitionId: 'yinlin.chain1.skill-bonus', charId: 1302, chain: 1, damageId: '1302020001', boost: 70 },
    {
      definitionId: 'rover.electro.chain6.skill-multiplier',
      charId: 1310,
      chain: 6,
      damageId: '13091250010',
      boost: 20,
    },
    {
      definitionId: 'rover.aero.chain5.liberation-multiplier',
      charId: 1406,
      chain: 5,
      damageId: '1406301001',
      boost: 20,
    },
    {
      definitionId: 'rover.aero.chain6.skill-multiplier',
      charId: 1408,
      chain: 6,
      damageId: '1406202001',
      boost: 30,
    },
    {
      definitionId: 'luhesi.chain2.liberation-multiplier',
      charId: 1510,
      chain: 2,
      damageId: '1510801010',
      boost: 60,
    },
    {
      definitionId: 'calcharo.chain5.intro-damage',
      charId: 1301,
      chain: 5,
      damageId: '1301000001',
      boost: 50,
      damageType: 3,
      offDamageType: 4,
    },
    {
      definitionId: 'rover.spectro.chain5.liberation-bonus',
      charId: 1502,
      chain: 5,
      damageId: '1502000001',
      boost: 40,
      damageType: 2,
      offDamageType: 4,
    },
    {
      definitionId: 'dengdeng.chain4.basic-bonus',
      charId: 1504,
      chain: 4,
      damageId: '1504000001',
      boost: 30,
      damageType: 0,
      offDamageType: 1,
    },
    {
      definitionId: 'danjin.chain3.liberation-bonus',
      charId: 1602,
      chain: 3,
      damageId: '1602000001',
      boost: 30,
      damageType: 2,
      offDamageType: 4,
    },
    {
      definitionId: 'rover.havoc.chain1.skill-bonus',
      charId: 1604,
      chain: 1,
      damageId: '1604000001',
      boost: 30,
      damageType: 4,
      offDamageType: 0,
    },
  ];
  for (const rule of rules) {
    const character = characterFromBuild(
      { id: rule.charId, name: `测试${rule.charId}`, level: 90, element: '冷凝' },
      buildFromManual({ stats: { atk: 2000, hp: 20000, def: 2000, critRate: 0, critDmg: 150 } }),
    );
    character.chains = rule.chain;
    const makeEntry = (id: string, damageId: string, damageType: number) =>
      entry({
        id,
        ownerId: rule.charId,
        damageType,
        canCrit: false,
        skill: { type: '共鸣技能', name: '测试技能' },
        multiplier: { kind: 'rate_lv', values: [10000], index: 0, damageId },
      });
    const snapshot = withSnapshot({
      characters: [character],
      entries: [
        makeEntry('hit', rule.damageId, rule.damageType ?? 0),
        makeEntry('other', '9999999999', rule.offDamageType ?? rule.damageType ?? 0),
      ],
    });
    const base = settle(snapshot);
    const added = addMechanism(snapshot, { definitionId: rule.definitionId, characterId: rule.charId });
    assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
    if (!added.ok) continue;
    assert.equal(settle(added.snapshot).totals.expected, base.totals.expected);
    const confirmed = confirmMechanismState(
      added.snapshot,
      `${rule.definitionId}:${rule.charId}`,
      '2026-12-15T00:00:00.000Z',
      '玩家明确：已解锁该共鸣链并覆盖该招式',
    );
    assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(item => item.detail).join('; '));
    if (!confirmed.ok) continue;
    const report = settle(confirmed.snapshot);
    const ratio = (id: string) => {
      const before = base.entries.find(item => item.entryId === id)?.perHit?.expected ?? 0;
      const after = report.entries.find(item => item.entryId === id)?.perHit?.expected ?? 0;
      return after / before;
    };
    assert.ok(Math.abs(ratio('hit') - (1 + rule.boost / 100)) < 0.02, `${rule.definitionId} ${ratio('hit')}`);
    assert.ok(Math.abs(ratio('other') - 1) < 1e-9, `${rule.definitionId} neighbor ${ratio('other')}`);
    assert.ok(
      report.entries
        .find(item => item.entryId === 'hit')
        ?.effects.some(effect => effect.applied && effect.rule?.definitionId === rule.definitionId),
      rule.definitionId,
    );
  }
});

test('9.2 verified inherent stat rules affect only their owner and matching scope', () => {
  const rules: {
    definitionId: string;
    charId: number;
    element: Element;
    hitElement: number;
    damageType: number;
    offElement: number;
    offDamageType: number;
    statKey: string;
    expected: number;
  }[] = [
    {
      definitionId: 'brant.inherent.pyro-bonus',
      charId: 1206,
      element: '热熔',
      hitElement: 2,
      damageType: 0,
      offElement: 3,
      offDamageType: 0,
      statKey: 'elementDmg:热熔',
      expected: 1.15,
    },
    {
      definitionId: 'jinhsi.inherent.spectro-bonus',
      charId: 1304,
      element: '衍射',
      hitElement: 5,
      damageType: 0,
      offElement: 1,
      offDamageType: 0,
      statKey: 'elementDmg:衍射',
      expected: 1.2,
    },
    {
      definitionId: 'chun.inherent.basic-bonus',
      charId: 1603,
      element: '冷凝',
      hitElement: 1,
      damageType: 0,
      offElement: 1,
      offDamageType: 1,
      statKey: 'basicDmg',
      expected: 1.15,
    },
  ];
  for (const rule of rules) {
    const stats = { atk: 2000, hp: 20000, def: 2000, critRate: 0, critDmg: 150, [rule.statKey]: 0 };
    const owner = characterFromBuild(
      { id: rule.charId, name: `测试${rule.charId}`, level: 90, element: rule.element },
      buildFromManual({ stats }),
    );
    const otherId = rule.charId === 1206 ? 1304 : 1206;
    const other = characterFromBuild(
      { id: otherId, name: `测试${otherId}`, level: 90, element: rule.element },
      buildFromManual({ stats }),
    );
    const makeEntry = (id: string, ownerId: number, element: number, damageType: number) =>
      entry({
        id,
        ownerId,
        element,
        damageType,
        canCrit: false,
        skill: { type: '共鸣技能', name: '测试技能' },
        multiplier: { kind: 'manual', percent: 1000 },
      });
    const snapshot = withSnapshot({
      characters: [owner, other],
      entries: [
        makeEntry('hit', rule.charId, rule.hitElement, rule.damageType),
        makeEntry('off-scope', rule.charId, rule.offElement, rule.offDamageType),
        makeEntry('other-owner', otherId, rule.hitElement, rule.damageType),
      ],
    });
    const base = settle(snapshot);
    const added = addMechanism(snapshot, { definitionId: rule.definitionId, characterId: rule.charId });
    assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
    if (!added.ok) continue;
    const confirmed = confirmMechanismState(
      added.snapshot,
      `${rule.definitionId}:${rule.charId}`,
      '2026-12-15T00:00:00.000Z',
      '玩家明确：固有技能生效',
    );
    assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(item => item.detail).join('; '));
    if (!confirmed.ok) continue;
    const report = settle(confirmed.snapshot);
    const ratio = (id: string) => {
      const before = base.entries.find(item => item.entryId === id)?.perHit?.expected ?? 0;
      const after = report.entries.find(item => item.entryId === id)?.perHit?.expected ?? 0;
      return after / before;
    };
    assert.ok(Math.abs(ratio('hit') - rule.expected) < 0.002, `${rule.definitionId} hit ${ratio('hit')}`);
    assert.ok(Math.abs(ratio('off-scope') - 1) < 1e-9, `${rule.definitionId} off-scope ${ratio('off-scope')}`);
    assert.ok(Math.abs(ratio('other-owner') - 1) < 1e-9, `${rule.definitionId} other ${ratio('other-owner')}`);
  }
});

test('9.2 verified chain element stat rules affect only their owner and matching element', () => {
  const rules: {
    definitionId: string;
    charId: number;
    chain: number;
    element: Element;
    hitElement: number;
    offElement: number;
    damageType: number;
    offDamageType: number;
    statKey: string;
    expected: number;
  }[] = [
    {
      definitionId: 'rover.aero.chain3.aero-bonus',
      charId: 1408,
      chain: 3,
      element: '气动',
      hitElement: 4,
      offElement: 3,
      damageType: 0,
      offDamageType: 0,
      statKey: 'elementDmg:气动',
      expected: 1.15,
    },
    {
      definitionId: 'rover.spectro.chain2.spectro-bonus',
      charId: 1501,
      chain: 2,
      element: '衍射',
      hitElement: 5,
      offElement: 1,
      damageType: 0,
      offDamageType: 0,
      statKey: 'elementDmg:衍射',
      expected: 1.2,
    },
  ];
  for (const rule of rules) {
    const stats = { atk: 2000, hp: 20000, def: 2000, critRate: 0, critDmg: 150, [rule.statKey]: 0 };
    const owner = characterFromBuild(
      { id: rule.charId, name: `测试${rule.charId}`, level: 90, element: rule.element },
      buildFromManual({ stats }),
    );
    owner.chains = rule.chain;
    const otherId = 1299;
    const other = characterFromBuild(
      { id: otherId, name: '测试其他', level: 90, element: rule.element },
      buildFromManual({ stats }),
    );
    const makeEntry = (id: string, ownerId: number, element: number, damageType: number) =>
      entry({
        id,
        ownerId,
        element,
        damageType,
        canCrit: false,
        skill: { type: '共鸣技能', name: '测试技能' },
        multiplier: { kind: 'manual', percent: 1000 },
      });
    const snapshot = withSnapshot({
      characters: [owner, other],
      entries: [
        makeEntry('hit', rule.charId, rule.hitElement, rule.damageType),
        makeEntry('off-scope', rule.charId, rule.offElement, rule.offDamageType),
        makeEntry('other-owner', otherId, rule.hitElement, rule.damageType),
      ],
    });
    const base = settle(snapshot);
    const added = addMechanism(snapshot, { definitionId: rule.definitionId, characterId: rule.charId });
    assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
    if (!added.ok) continue;
    const confirmed = confirmMechanismState(
      added.snapshot,
      `${rule.definitionId}:${rule.charId}`,
      '2026-12-15T00:00:00.000Z',
      '玩家明确：该共鸣链生效',
    );
    assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(item => item.detail).join('; '));
    if (!confirmed.ok) continue;
    const report = settle(confirmed.snapshot);
    const ratio = (id: string) => {
      const before = base.entries.find(item => item.entryId === id)?.perHit?.expected ?? 0;
      const after = report.entries.find(item => item.entryId === id)?.perHit?.expected ?? 0;
      return after / before;
    };
    assert.ok(Math.abs(ratio('hit') - rule.expected) < 0.002, `${rule.definitionId} hit ${ratio('hit')}`);
    assert.ok(Math.abs(ratio('off-scope') - 1) < 1e-9, `${rule.definitionId} off-scope ${ratio('off-scope')}`);
    assert.ok(Math.abs(ratio('other-owner') - 1) < 1e-9, `${rule.definitionId} other ${ratio('other-owner')}`);
  }
});

test('9.2 verified chain stat rules affect only their owner', () => {
  const attackRules = [
    { definitionId: 'youhu.chain3.attack', charId: 1106, chain: 3, damageId: '1106001001' },
    { definitionId: 'suoming.chain4.attack', charId: 1312, chain: 4, damageId: '1312001001' },
    { definitionId: 'qiuyuan.chain4.attack', charId: 1411, chain: 4, damageId: '1411001001' },
    { definitionId: 'linnai.chain4.attack', charId: 1509, chain: 4, damageId: '1509001001' },
  ];
  for (const rule of attackRules) {
    const built = assemblePlan({
      characters: [rule.charId, 1211, 1209],
      rows: [],
      rotation: {
        cycle: {
          repeat: 1,
          durationSeconds: 25,
          hits: [
            { id: 'self', step: 's', ownerId: rule.charId, damageId: rule.damageId, hits: 1 },
            { id: 'other', step: 'o', ownerId: 1211, damageId: '1211000001', hits: 1 },
          ],
        },
      },
    }).result;
    if (!built.ok) throw Error(JSON.stringify(built.issues));
    const owner = built.snapshot.characters.find(character => character.id === rule.charId);
    if (!owner) throw Error('owner missing');
    owner.chains = rule.chain;
    const base = settle(built.snapshot);
    const added = addMechanism(built.snapshot, { definitionId: rule.definitionId, characterId: rule.charId });
    assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
    if (!added.ok) continue;
    const confirmed = confirmMechanismState(
      added.snapshot,
      `${rule.definitionId}:${rule.charId}`,
      '2026-12-15T00:00:00.000Z',
      '玩家明确：攻击提升生效',
    );
    assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(item => item.detail).join('; '));
    if (!confirmed.ok) continue;
    const report = settle(confirmed.snapshot);
    const ratio = (id: string) => {
      const before = base.entries.find(item => item.entryId === `round-1::cycle-${id}`)?.perHit?.expected ?? 0;
      const after = report.entries.find(item => item.entryId === `round-1::cycle-${id}`)?.perHit?.expected ?? 0;
      return after / before;
    };
    assert.ok(ratio('self') > 1.05, `${rule.definitionId} ${ratio('self')}`);
    assert.ok(Math.abs(ratio('other') - 1) < 1e-9, `${rule.definitionId} other ${ratio('other')}`);
  }

  const qiuyuan = characterFromBuild(
    { id: 1411, name: '仇远', level: 90, element: '导电' },
    buildFromManual({ stats: { atk: 2000, hp: 20000, def: 2000, critRate: 50, critDmg: 150 } }),
  );
  qiuyuan.chains = 1;
  const hit = entry({
    id: 'crit-hit',
    ownerId: 1411,
    damageType: 0,
    canCrit: true,
    skill: { type: '共鸣技能', name: '测试技能' },
    multiplier: { kind: 'manual', percent: 1000 },
  });
  const snapshot = withSnapshot({ characters: [qiuyuan], entries: [hit] });
  const base = settle(snapshot);
  const added = addMechanism(snapshot, { definitionId: 'qiuyuan.chain1.crit-rate', characterId: 1411 });
  assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
  if (!added.ok) return;
  const confirmed = confirmMechanismState(
    added.snapshot,
    'qiuyuan.chain1.crit-rate:1411',
    '2026-12-15T00:00:00.000Z',
    '玩家明确：暴击率提升生效',
  );
  assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(item => item.detail).join('; '));
  if (!confirmed.ok) return;
  const report = settle(confirmed.snapshot);
  const before = base.entries[0]?.perHit?.expected ?? 0;
  const after = report.entries[0]?.perHit?.expected ?? 0;
  assert.ok(after / before > 1.05 && after / before < 1.2, String(after / before));
});

function equipmentCharacter(
  id: number,
  name: string,
  element: Element,
  weaponId: number,
  sonata?: { id: number; pieces: number },
) {
  const rebuild: RebuildInput = {
    base: { hp: 10000, atk: 1000, def: 1000 },
    element,
    nodes: [],
    nodeState: 'complete',
    weapon: {
      id: weaponId,
      resonanceLevel: 1,
      attack: 500,
      secondary: [],
      passive: { status: 'applied', contributions: [], affectedStats: [] },
    },
    echoes: [],
    sonataTiers: sonata
      ? [{ setId: sonata.id, pieces: sonata.pieces, decision: 'conditional', contributions: [] }]
      : [],
  };
  return characterFromBuild({ id, name, level: 90, element }, buildFromRebuild(rebuild), rebuild);
}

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

test('9.2 sonata five-piece batch rules apply expected stat effects', () => {
  const rules: {
    definitionId: string;
    setId: number;
    condition: string;
    hitElement: number;
    bonus: number;
    critRateDelta?: number;
  }[] = [
    { definitionId: 'sonata.2.piece5', setId: 2, condition: 'sonata:2:skill-cast', hitElement: 2, bonus: 0.3 },
    { definitionId: 'sonata.4.piece5', setId: 4, condition: 'sonata:4:intro-cast', hitElement: 4, bonus: 0.3 },
    { definitionId: 'sonata.5.piece5', setId: 5, condition: 'sonata:5:intro-cast', hitElement: 5, bonus: 0.3 },
    {
      definitionId: 'sonata.14.piece5.energy-250',
      setId: 14,
      condition: 'sonata:14:energy-250',
      hitElement: 1,
      bonus: 0.3,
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
      definitionId: 'sonata.27.piece5',
      setId: 27,
      condition: 'sonata:27:fusion-or-offset-applied',
      hitElement: 2,
      bonus: 0.2,
      critRateDelta: 20,
    },
    {
      definitionId: 'sonata.36.piece5',
      setId: 36,
      condition: 'sonata:36:electromagnetic-or-resonance',
      hitElement: 3,
      bonus: 0.225,
      critRateDelta: 15,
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
          damageType: 0,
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
    assert.equal(
      hit?.mechanisms?.some(item => item.definitionId === rule.definitionId && item.applied),
      true,
    );
    const beforeZone = base.entries[0]?.zones?.damageBonus ?? 0;
    const afterZone = hit?.zones?.damageBonus ?? 0;
    assert.ok(Math.abs(afterZone - beforeZone - rule.bonus) < 1e-6, `${rule.definitionId} bonus`);
    if (rule.critRateDelta !== undefined) {
      const beforeRate = base.entries[0]?.trace.find(step => step.step === 'crit-rate')?.value ?? 0;
      const afterRate = hit?.trace.find(step => step.step === 'crit-rate')?.value ?? 0;
      assert.ok(Math.abs(afterRate - beforeRate - rule.critRateDelta) < 1e-9, `${rule.definitionId} crit-rate`);
    }
  }

  const teamRules: {
    definitionId: string;
    setId: number;
    condition?: string;
    wearerId: number;
    entryOwnerId: number;
  }[] = [
    {
      definitionId: 'sonata.7.piece5',
      setId: 7,
      condition: 'sonata:7:heal-ally',
      wearerId: 1209,
      entryOwnerId: 1413,
    },
    { definitionId: 'sonata.14.piece5.attack', setId: 14, wearerId: 1413, entryOwnerId: 1413 },
    {
      definitionId: 'sonata.31.piece5',
      setId: 31,
      condition: 'sonata:31:offset-applied',
      wearerId: 1209,
      entryOwnerId: 1413,
    },
  ];
  for (const rule of teamRules) {
    const wearer = equipmentCharacter(rule.wearerId, '佩戴者', '热熔', 21010066, { id: rule.setId, pieces: 5 });
    const teammate = equipmentCharacter(1413, '队友', '气动', 21020106);
    const snapshot = withSnapshot({
      characters: rule.wearerId === 1413 ? [wearer] : [wearer, teammate],
      entries: [
        entry({
          id: 'hit',
          ownerId: rule.entryOwnerId,
          element: 4,
          damageType: 0,
          canCrit: false,
          skill: { type: '共鸣技能', name: '测试技能' },
          multiplier: { kind: 'manual', percent: 1000 },
        }),
      ],
      ...(rule.condition === undefined ? {} : { conditions: [rule.condition] }),
    });
    const base = settle(snapshot);
    const added = addMechanism(snapshot, { definitionId: rule.definitionId, characterId: rule.wearerId });
    assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
    if (!added.ok) continue;
    const confirmed = confirmMechanismState(
      added.snapshot,
      `${rule.definitionId}:${rule.wearerId}`,
      '2026-12-15T00:00:00.000Z',
      '玩家明确：套装触发条件与覆盖已确认',
    );
    assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(item => item.detail).join('; '));
    if (!confirmed.ok) continue;
    const report = settle(confirmed.snapshot);
    const hit = report.entries.find(item => item.entryId === 'hit');
    if (rule.definitionId === 'sonata.31.piece5') {
      assert.ok(report.issues.every(issue => issue.severity !== 'error'));
    } else {
      assert.equal(
        hit?.mechanisms?.some(item => item.definitionId === rule.definitionId && item.applied),
        true,
      );
      const before = base.entries[0]?.perHit?.expected ?? 0;
      const after = hit?.perHit?.expected ?? 0;
      assert.ok(Math.abs(after / before - 1.15) < 0.005, `${rule.definitionId} ratio ${after / before}`);
    }
  }
});

test('9.2 additional sonata five-piece rules apply expected scoped effects', () => {
  const rules: {
    definitionId: string;
    setId: number;
    condition: string;
    hitElement: number;
    damageType: number;
    bonus: number;
    critRateDelta?: number;
  }[] = [
    {
      definitionId: 'sonata.1.piece5',
      setId: 1,
      condition: 'sonata:1:basic-or-heavy',
      hitElement: 1,
      damageType: 0,
      bonus: 0.3,
    },
    {
      definitionId: 'sonata.3.piece5',
      setId: 3,
      condition: 'sonata:3:heavy-or-skill',
      hitElement: 3,
      damageType: 0,
      bonus: 0.3,
    },
    {
      definitionId: 'sonata.10.piece5.cryo',
      setId: 10,
      condition: 'sonata:10:skill-cast',
      hitElement: 1,
      damageType: 0,
      bonus: 0.225,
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
      definitionId: 'sonata.11.piece5.crit',
      setId: 11,
      condition: 'sonata:11:light-noise-applied',
      hitElement: 1,
      damageType: 0,
      bonus: 0,
      critRateDelta: 20,
    },
    {
      definitionId: 'sonata.11.piece5.spectro',
      setId: 11,
      condition: 'sonata:11:light-noise-10-hit',
      hitElement: 5,
      damageType: 0,
      bonus: 0.15,
    },
    {
      definitionId: 'sonata.18.piece5.self-liberation',
      setId: 18,
      condition: 'sonata:18:liberation-cast',
      hitElement: 2,
      damageType: 2,
      bonus: 0.2,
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
    {
      definitionId: 'sonata.37.piece5.self',
      setId: 37,
      condition: 'sonata:37:electromagnetic-applied',
      hitElement: 3,
      damageType: 0,
      bonus: 0.1,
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
          damageType: rule.damageType,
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
    if (rule.critRateDelta !== undefined) {
      const beforeRate = base.entries[0]?.trace.find(step => step.step === 'crit-rate')?.value ?? 0;
      const afterRate = hit?.trace.find(step => step.step === 'crit-rate')?.value ?? 0;
      assert.ok(Math.abs(afterRate - beforeRate - rule.critRateDelta) < 1e-9, `${rule.definitionId} crit-rate`);
    }
  }

  const teamRules: {
    definitionId: string;
    setId: number;
    condition: string;
    expectedRatio: number;
    element: number;
  }[] = [
    {
      definitionId: 'sonata.18.piece5.team',
      setId: 18,
      condition: 'sonata:18:liberation-cast',
      expectedRatio: 1.15,
      element: 2,
    },
    {
      definitionId: 'sonata.33.piece5.frost',
      setId: 33,
      condition: 'sonata:33:frost-applied',
      expectedRatio: 1.1,
      element: 1,
    },
  ];
  for (const rule of teamRules) {
    const wearer = equipmentCharacter(1209, '佩戴者', '热熔', 21010066, { id: rule.setId, pieces: 5 });
    const teammate = equipmentCharacter(1413, '队友', '气动', 21020106);
    const snapshot = withSnapshot({
      characters: [wearer, teammate],
      entries: [
        entry({
          id: 'hit',
          ownerId: 1413,
          element: rule.element,
          damageType: 0,
          canCrit: false,
          skill: { type: '共鸣技能', name: '测试技能' },
          multiplier: { kind: 'manual', percent: 1000 },
        }),
      ],
      conditions: [rule.condition],
    });
    const base = settle(snapshot);
    const added = addMechanism(snapshot, { definitionId: rule.definitionId, characterId: 1209 });
    assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
    if (!added.ok) continue;
    const confirmed = confirmMechanismState(
      added.snapshot,
      `${rule.definitionId}:1209`,
      '2026-12-15T00:00:00.000Z',
      '玩家明确：套装触发条件与覆盖已确认',
    );
    assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(item => item.detail).join('; '));
    if (!confirmed.ok) continue;
    const report = settle(confirmed.snapshot);
    const before = base.entries[0]?.perHit?.expected ?? 0;
    const after = report.entries.find(item => item.entryId === 'hit')?.perHit?.expected ?? 0;
    assert.ok(Math.abs(after / before - rule.expectedRatio) < 0.005, `${rule.definitionId} ratio ${after / before}`);
  }

  const targeted: {
    definitionId: string;
    setId: number;
    condition: string;
    element: number;
    expectedRatio?: number;
    expectedBonus?: number;
  }[] = [
    {
      definitionId: 'sonata.24.piece5',
      setId: 24,
      condition: 'sonata:24:outro-next-active',
      element: 1,
      expectedRatio: 1.18,
    },
    {
      definitionId: 'sonata.37.piece5.outro',
      setId: 37,
      condition: 'sonata:37:outro-next-active',
      element: 3,
      expectedBonus: 0.25,
    },
  ];
  for (const rule of targeted) {
    const wearer = equipmentCharacter(1209, '佩戴者', '热熔', 21010066, { id: rule.setId, pieces: 5 });
    const target = equipmentCharacter(1413, '目标', '气动', 21020106);
    const snapshot = withSnapshot({
      characters: [wearer, target],
      entries: [
        entry({
          id: 'hit',
          ownerId: 1413,
          element: rule.element,
          damageType: 0,
          canCrit: false,
          skill: { type: '共鸣技能', name: '测试技能' },
          multiplier: { kind: 'manual', percent: 1000 },
        }),
      ],
      conditions: [rule.condition],
    });
    const base = settle(snapshot);
    const added = addMechanism(snapshot, { definitionId: rule.definitionId, characterId: 1209 });
    assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
    if (!added.ok) continue;
    const targetedSnapshot = setMechanismTargets(added.snapshot, {
      instanceId: `${rule.definitionId}:1209`,
      targetCharacterIds: [1413],
    });
    assert.equal(targetedSnapshot.ok, true);
    if (!targetedSnapshot.ok) continue;
    const confirmed = confirmMechanismState(
      targetedSnapshot.snapshot,
      `${rule.definitionId}:1209`,
      '2026-12-15T00:00:00.000Z',
      '玩家明确：清宵为下一个登场角色',
    );
    assert.equal(confirmed.ok, true);
    if (!confirmed.ok) continue;
    const hit = settle(confirmed.snapshot).entries.find(item => item.entryId === 'hit');
    if (rule.expectedRatio !== undefined) {
      const after = hit?.perHit?.expected ?? 0;
      const before = base.entries[0]?.perHit?.expected ?? 0;
      assert.ok(Math.abs(after / before - rule.expectedRatio) < 0.005, `${rule.definitionId} ratio ${after / before}`);
    }
    if (rule.expectedBonus !== undefined) {
      const afterZone = hit?.zones?.damageBonus ?? 0;
      const beforeZone = base.entries[0]?.zones?.damageBonus ?? 0;
      assert.ok(Math.abs(afterZone - beforeZone - rule.expectedBonus) < 1e-6, `${rule.definitionId} bonus`);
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
    conditions: ['weapon:21050076:ally-proc-active', 'sonata:8:outro-next-active'],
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

  const set8Wearer = equipmentCharacter(1209, '轻云佩戴者', '热熔', 21010066, { id: 8, pieces: 5 });
  const set8Snapshot = withSnapshot({
    characters: [set8Wearer, target],
    entries: [makeEntry('outro-target', 1413), makeEntry('outro-wearer', 1209)],
    conditions: ['sonata:8:outro-next-active'],
  });
  const set8Base = settle(set8Snapshot);
  const set8Added = addMechanism(set8Snapshot, { definitionId: 'sonata.8.piece5', characterId: 1209 });
  assert.equal(set8Added.ok, true);
  if (!set8Added.ok) return;
  const set8Targeted = setMechanismTargets(set8Added.snapshot, {
    instanceId: 'sonata.8.piece5:1209',
    targetCharacterIds: [1413],
  });
  assert.equal(set8Targeted.ok, true);
  if (!set8Targeted.ok) return;
  const set8Confirmed = confirmMechanismState(
    set8Targeted.snapshot,
    'sonata.8.piece5:1209',
    '2026-12-15T00:00:00.000Z',
    '玩家明确：清宵为下一个登场角色',
  );
  assert.equal(set8Confirmed.ok, true);
  if (!set8Confirmed.ok) return;
  const set8Report = settle(set8Confirmed.snapshot);
  const set8Ratio = (id: string) =>
    (set8Report.entries.find(item => item.entryId === id)?.perHit?.expected ?? 0) /
    (set8Base.entries.find(item => item.entryId === id)?.perHit?.expected ?? 1);
  assert.ok(Math.abs(set8Ratio('outro-target') - 1.225) < 0.005);
  assert.ok(Math.abs(set8Ratio('outro-wearer') - 1) < 1e-9);
});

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

test('9.2 verified chain ignore-defense and crit-damage rules apply to scoped hits', () => {
  const ignoreRules = [
    { definitionId: 'xiakong.chain4.defense-ignore', charId: 1407, chain: 4, damageId: '1407103010' },
    { definitionId: 'dengdeng.chain2.defense-ignore', charId: 1504, chain: 2, damageId: '1504042000' },
    { definitionId: 'lupa.chain6.defense-ignore', charId: 1207, chain: 6, damageId: '120751301' },
  ];
  const makeEntry = (charId: number, id: string, damageId: string, canCrit = false) =>
    entry({
      id,
      ownerId: charId,
      damageType: 0,
      canCrit,
      skill: { type: '共鸣技能', name: '测试技能' },
      multiplier: { kind: 'rate_lv', values: [10000], index: 0, damageId },
    });
  for (const rule of ignoreRules) {
    const character = characterFromBuild(
      { id: rule.charId, name: `测试${rule.charId}`, level: 90, element: '冷凝' },
      buildFromManual({ stats: { atk: 2000, hp: 20000, def: 2000, critRate: 0, critDmg: 150 } }),
    );
    character.chains = rule.chain;
    const snapshot = withSnapshot({
      characters: [character],
      entries: [makeEntry(rule.charId, 'hit', rule.damageId), makeEntry(rule.charId, 'other', '9999999999')],
    });
    const base = settle(snapshot);
    const added = addMechanism(snapshot, { definitionId: rule.definitionId, characterId: rule.charId });
    assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
    if (!added.ok) continue;
    const confirmed = confirmMechanismState(
      added.snapshot,
      `${rule.definitionId}:${rule.charId}`,
      '2026-12-15T00:00:00.000Z',
      '玩家明确：已解锁该共鸣链并覆盖该招式',
    );
    assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(item => item.detail).join('; '));
    if (!confirmed.ok) continue;
    const report = settle(confirmed.snapshot);
    const ratio = (id: string) => {
      const before = base.entries.find(item => item.entryId === id)?.perHit?.expected ?? 0;
      const after = report.entries.find(item => item.entryId === id)?.perHit?.expected ?? 0;
      return after / before;
    };
    assert.ok(ratio('hit') > 1, `${rule.definitionId} ${ratio('hit')}`);
    assert.ok(Math.abs(ratio('other') - 1) < 1e-9, `${rule.definitionId} other ${ratio('other')}`);
    assert.ok(
      report.entries
        .find(item => item.entryId === 'hit')
        ?.effects.some(effect => effect.applied && effect.rule?.definitionId === rule.definitionId),
      rule.definitionId,
    );
  }

  const character = characterFromBuild(
    { id: 1110, name: '测试1110', level: 90, element: '冷凝' },
    buildFromManual({ stats: { atk: 2000, hp: 20000, def: 2000, critRate: 100, critDmg: 150 } }),
  );
  character.chains = 6;
  const snapshot = withSnapshot({
    characters: [character],
    entries: [makeEntry(1110, 'hit', '1110022001', true), makeEntry(1110, 'other', '9999999999', true)],
  });
  const base = settle(snapshot);
  const added = addMechanism(snapshot, { definitionId: 'suisui.chain6.crit-damage', characterId: 1110 });
  assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
  if (!added.ok) return;
  const confirmed = confirmMechanismState(
    added.snapshot,
    'suisui.chain6.crit-damage:1110',
    '2026-12-15T00:00:00.000Z',
    '玩家明确：已解锁该共鸣链并覆盖该招式',
  );
  assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(item => item.detail).join('; '));
  if (!confirmed.ok) return;
  const report = settle(confirmed.snapshot);
  const before = base.entries.find(item => item.entryId === 'hit')?.perHit?.expected ?? 0;
  const after = report.entries.find(item => item.entryId === 'hit')?.perHit?.expected ?? 0;
  assert.ok(after / before > 2, String(after / before));
  assert.equal(
    report.entries.find(item => item.entryId === 'other')?.perHit?.expected,
    base.entries.find(item => item.entryId === 'other')?.perHit?.expected,
  );
});
