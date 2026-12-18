import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assemblePlan } from '../src/host/combat/assemble.ts';
import { addMechanism, confirmMechanismState, settle } from '../src/host/combat/index.ts';
import type { Element } from '../src/shared/combat/units.ts';
import { buildFromManual, characterFromBuild } from '../src/host/combat/build.ts';
import type { CombatSnapshot } from '../src/shared/combat/contracts.ts';
import { entry } from './combat-fixtures.ts';
import { withSnapshot } from './combat-mechanics-fixtures.ts';
import { MECHANISM_CATALOG } from '../src/host/combat/mechanism-catalog.ts';
import data from '../src/host/combat/templates.generated.json' with { type: 'json' };

test('verified character rules reference damage IDs in the skills of each owner', () => {
  const damageIds = new Map(
    data.characters.map(character => [
      character.id,
      new Set(character.skills.flatMap(skill => skill.damage.map(hit => hit.id))),
    ]),
  );
  for (const rule of MECHANISM_CATALOG) {
    if (rule.verification !== 'verified' || (rule.kind !== 'resonance-chain' && rule.kind !== 'inherent-skill'))
      continue;
    assert.ok(rule.characterIds.length, rule.id);
    for (const owner of rule.characterIds) {
      const ids = damageIds.get(owner);
      assert.ok(ids, `${rule.id} owner ${owner}`);
      for (const id of rule.scope.damageIds ?? []) assert.ok(ids.has(id), `${rule.id} owner ${owner} damage ${id}`);
    }
  }
});

function measureRule(snapshot: CombatSnapshot, definitionId: string, characterId: number) {
  const base = settle(snapshot);
  const added = addMechanism(snapshot, { definitionId, characterId });
  assert.ok(added.ok, definitionId);
  assert.equal(settle(added.snapshot).totals.expected, base.totals.expected, definitionId);
  const confirmed = confirmMechanismState(
    added.snapshot,
    `${definitionId}:${characterId}`,
    '2026-12-15T00:00:00.000Z',
    '玩家明确：该机制生效',
  );
  assert.ok(confirmed.ok, definitionId);
  const report = settle(confirmed.snapshot);
  function ratio(id: string) {
    const before = base.entries.find(item => item.entryId === id)?.perHit?.expected;
    const after = report.entries.find(item => item.entryId === id)?.perHit?.expected;
    assert.ok(before && after, `${definitionId} hit ${id}`);
    return after / before;
  }
  return { report, ratio };
}

test('damage ID and damage type bonuses affect only matching hits', () => {
  const rules = [
    { definitionId: 'feixue.chain2.kagami-multiplier', charId: 1108, chain: 2, damageId: '11081220010', ratio: 2.25 },
    {
      definitionId: 'rover.electro.chain3.overload-multiplier',
      charId: 1310,
      chain: 3,
      damageId: '13091110200',
      ratio: 1.2,
    },
    { definitionId: 'rover.spectro.inherent.echo-bonus', charId: 1501, chain: 0, damageId: '1502005001', ratio: 1.6 },
    {
      definitionId: 'anke.chain5.skill-bonus',
      charId: 1203,
      chain: 5,
      damageId: '1203001986',
      damageType: 4,
      ratio: 1.35,
    },
    { definitionId: 'xiakong.chain4.defense-ignore', charId: 1407, chain: 4, damageId: '1407103010', ratio: 2 / 1.55 },
    {
      definitionId: 'suisui.chain6.crit-damage',
      charId: 1110,
      chain: 6,
      damageId: '1110022001',
      crit: true,
      ratio: 650 / 150,
    },
  ];
  for (const rule of rules) {
    const character = characterFromBuild(
      { id: rule.charId, name: `测试${rule.charId}`, level: 90, element: '冷凝' },
      buildFromManual({ stats: { atk: 2000, hp: 20000, def: 2000, critRate: 100, critDmg: 150 } }),
    );
    character.chains = rule.chain;
    const makeEntry = (id: string, damageId: string, damageType: number) =>
      entry({
        id,
        ownerId: rule.charId,
        damageType,
        canCrit: rule.crit ?? false,
        skill: { type: '共鸣技能', name: '测试技能' },
        multiplier: { kind: 'rate_lv', values: [10000], index: 0, damageId },
      });
    const snapshot = withSnapshot({
      characters: [character],
      entries: [
        makeEntry('hit', rule.damageId, rule.damageType ?? 0),
        makeEntry('other', rule.damageType === undefined ? '9999999999' : rule.damageId, 0),
      ],
    });
    const { report, ratio } = measureRule(snapshot, rule.definitionId, rule.charId);
    assert.ok(Math.abs(ratio('hit') - rule.ratio) < 0.02, `${rule.definitionId} ${ratio('hit')}`);
    assert.ok(Math.abs(ratio('other') - 1) < 1e-9, `${rule.definitionId} neighbor ${ratio('other')}`);
    assert.ok(
      report.entries
        .find(item => item.entryId === 'hit')
        ?.effects.some(effect => effect.applied && effect.rule?.definitionId === rule.definitionId),
      rule.definitionId,
    );
  }
});

test('inherent and chain stat rules affect only their owner and matching scope', () => {
  const rules: {
    definitionId: string;
    charId: number;
    chain?: number;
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
  ];
  for (const rule of rules) {
    const stats = { atk: 2000, hp: 20000, def: 2000, critRate: 0, critDmg: 150, [rule.statKey]: 0 };
    const owner = characterFromBuild(
      { id: rule.charId, name: `测试${rule.charId}`, level: 90, element: rule.element },
      buildFromManual({ stats }),
    );
    owner.chains = rule.chain ?? 0;
    const otherId = 1304;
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
    const { ratio } = measureRule(snapshot, rule.definitionId, rule.charId);
    assert.ok(Math.abs(ratio('hit') - rule.expected) < 0.002, `${rule.definitionId} hit ${ratio('hit')}`);
    assert.ok(Math.abs(ratio('off-scope') - 1) < 1e-9, `${rule.definitionId} off-scope ${ratio('off-scope')}`);
    assert.ok(Math.abs(ratio('other-owner') - 1) < 1e-9, `${rule.definitionId} other ${ratio('other-owner')}`);
  }
});

test('a personal ATK bonus affects only the owner in an assembled rotation', () => {
  const built = assemblePlan({
    characters: [1411, 1211, 1209],
    rows: [],
    rotation: {
      cycle: {
        repeat: 1,
        durationSeconds: 25,
        hits: [
          { id: 'self', step: 's', ownerId: 1411, damageId: '1411001001', hits: 1 },
          { id: 'other', step: 'o', ownerId: 1211, damageId: '1211000001', hits: 1 },
        ],
      },
    },
  }).result;
  assert.ok(built.ok, JSON.stringify(built.issues));
  const owner = built.snapshot.characters.find(character => character.id === 1411);
  assert.ok(owner);
  owner.chains = 4;
  const { ratio } = measureRule(built.snapshot, 'qiuyuan.chain4.attack', owner.id);
  assert.ok(ratio('round-1::cycle-self') > 1.05);
  assert.equal(ratio('round-1::cycle-other'), 1);
});

test('a 20 point crit rate increase changes expected damage from 125% to 135%', () => {
  const qiuyuan = characterFromBuild(
    { id: 1411, name: '仇远', level: 90, element: '气动' },
    buildFromManual({ stats: { atk: 2000, hp: 20000, def: 2000, critRate: 50, critDmg: 150 } }),
  );
  qiuyuan.chains = 1;
  const hit = entry({ id: 'crit-hit', ownerId: 1411, damageType: 0 });
  const snapshot = withSnapshot({ characters: [qiuyuan], entries: [hit] });
  const { ratio } = measureRule(snapshot, 'qiuyuan.chain1.crit-rate', 1411);
  assert.ok(Math.abs(ratio(hit.id) - 135 / 125) < 0.002);
});
