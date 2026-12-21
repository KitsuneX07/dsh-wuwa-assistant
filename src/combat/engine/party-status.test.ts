import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanhua } from '../characters/1_0/散华/index.ts';
import { mortefi } from '../characters/1_0/莫特斐/index.ts';
import { verina } from '../characters/1_0/维里奈/index.ts';
import { startTeam } from './team.ts';
import { startBattle } from './battle.ts';
import {
  type CharacterModel,
  type PartyStatus,
  EROSION,
  HAVOC_BANE,
  ELECTRO_FLARE,
  GLACIO_CHAFE,
  FRAZZLE,
  FUSION_BURST,
} from './model.ts';

const dodge = { type: 'input', input: 'dodge' } as const;
const basic = { type: 'input', input: 'basicAttack' } as const;
const members = [sanhua, mortefi, verina].map(m => ({ character: m.id }));

test('入场治疗按成员独立消费，周期治疗只扣缺血成员的次数且可在后台生效', () => {
  const owner: CharacterModel = {
    ...sanhua,
    onCast: a =>
      a.input === 'dodge'
        ? {
            entryHealing: {
              heal: { source: 'entry', attribute: 'maxHp', ratio: 0.1 },
              periodic: {
                state: 'pulse',
                count: 2,
                interval: 2,
                heal: { source: 'pulse', attribute: 'maxHp', ratio: 0.05 },
              },
            },
          }
        : {},
  };
  const team = startTeam(
    members.map((m, i) => ({ ...m, hp: { current: [500, 200, 990][i], max: 1000 } })),
    id => ({ model: id === owner.id ? owner : id === mortefi.id ? mortefi : verina }),
  );
  assert.ok(team.act(dodge).ok);
  assert.equal(team.observe(owner.id).hp?.current, 600);
  assert.ok(team.swap(mortefi.id, 'normal').ok);
  assert.equal(team.observe(mortefi.id).hp?.current, 300);
  assert.ok(team.swap(verina.id, 'intro').ok);
  assert.equal(team.observe(verina.id).hp?.current, 1000);
  assert.ok(team.swap(mortefi.id, 'normal').ok);
  assert.equal(team.observe(mortefi.id).hp?.current, 300);
  for (let i = 0; i < 2; i++) assert.ok(team.tick(owner.id, 'pulse').ok);
  assert.equal(team.observe(owner.id).hp?.current, 700);
  assert.equal(team.observe(mortefi.id).hp?.current, 400);
  assert.deepEqual(team.observe(owner.id).entryHealing, [
    { source: 'pulse', recipient: verina.id, remaining: 2, interval: 2 },
  ]);
  const events = team.trace.flatMap(s =>
    s.events.filter(e => e.type === 'healing').map(e => [s.character, e.recipient]),
  );
  assert.equal(events.length, 7);
  assert.ok(events.every(([id]) => id === owner.id));
  const solo = startBattle(owner, { character: owner.id, hp: { current: 100, max: 1000 } });
  const result = solo.run([dodge, { type: 'periodicTick', state: 'pulse' }]);
  assert.ok(result.ok);
  assert.equal(result.state.hp?.current, 250);
});

test('首次后台触发锁定当时前台，普通切换不转交，延奏只转交一次，离场与到期清除关联增益', () => {
  const owner: CharacterModel = {
    ...sanhua,
    onCast: a => (a.input === 'dodge' ? { states: [{ name: 'field' }] } : {}),
    delayedAttack: {
      state: 'dance',
      tick: () => ({
        hits: [],
        effect: { outroRelay: { source: 'relay', untilState: 'field', grant: { name: 'mist', seconds: 14 } } },
      }),
    },
    onPartyStatus: e =>
      e.type === 'consumed' && e.originStates.has('mist')
        ? {
            originBuffs: [
              { source: 'bonus', stat: 'attackPercent', value: 0.5, seconds: 6, untilState: 'mist', scope: 'self' },
            ],
          }
        : undefined,
  };
  const recipient: CharacterModel = {
    ...verina,
    onHit: a => (a.input === 'intro' ? { havocBane: { consume: 1 } } : {}),
  };
  for (const end of ['expiry', 'swap', 'cancel']) {
    const team = startTeam([{ ...members[0], targetStacks: { [HAVOC_BANE]: 1 } }, members[1], members[2]], id => ({
      model: id === owner.id ? owner : id === mortefi.id ? mortefi : recipient,
    }));
    assert.ok(team.act(dodge).ok);
    assert.ok(team.swap(mortefi.id, 'normal').ok);
    assert.ok(team.tick(owner.id, 'dance').ok);
    assert.equal(team.observe(mortefi.id).outroRelays?.[0].owner, owner.id);
    assert.ok(team.swap(recipient.id, 'normal').ok);
    assert.ok(!team.observe(recipient.id).states.includes('mist'));
    assert.ok(team.swap(mortefi.id, 'normal').ok);
    if (end === 'cancel') assert.ok(team.expire(owner.id, 'field').ok);
    assert.ok(team.swap(recipient.id, 'intro').ok);
    assert.equal(team.observe(mortefi.id).outroRelays, undefined);
    const received = () => team.observe(recipient.id);
    assert.equal(received().states.includes('mist'), end !== 'cancel');
    assert.equal(
      received().buffs.some(b => b.source === 'bonus'),
      end !== 'cancel',
    );
    if (end === 'expiry') assert.ok(team.expire(recipient.id, 'mist').ok);
    if (end === 'swap') assert.ok(team.swap(owner.id, 'normal').ok);
    assert.ok(!received().states.includes('mist'));
    assert.ok(!received().buffs.some(b => b.source === 'bonus'));
  }
});

test('逐种异常在实际触发之后才扩容，同源刷新，领域结束暂停暴伤，消耗者和伤害归属独立', () => {
  const seen: PartyStatus[] = [];
  const owner: CharacterModel = {
    ...sanhua,
    onCast: a => (a.input === 'dodge' ? { states: [{ name: 'field' }] } : {}),
    onPartyStatus(e, s) {
      seen.push(e);
      if (!s.states.has('field')) return;
      if (e.type === 'consumed') return;
      return {
        limit: { source: `${e.status} cap`, stacks: 3, seconds: 15 },
        originBuffs: [
          { source: 'bonus', stat: 'critDamage', value: 0.5, scope: 'self', seconds: 30, whilePartyState: 'field' },
        ],
      };
    },
    delayedAttack: { state: 'wind', tick: () => ({ hits: [], effect: { erosion: { stacks: 6 } } }) },
  };
  const ally: CharacterModel = {
    ...mortefi,
    delayedAttack: [
      { state: 'resolve', tick: () => ({ hits: [], effect: { erosion: { resolve: true, consume: 1 } } }) },
      { state: 'ice', tick: () => ({ hits: [], effect: { negativeStatus: { name: GLACIO_CHAFE, stacks: 1 } } }) },
      {
        state: 'lightning',
        tick: () => ({ hits: [], effect: { negativeStatus: { name: ELECTRO_FLARE, stacks: 13 } } }),
      },
    ],
  };
  const team = startTeam(members, id => ({ model: id === owner.id ? owner : id === ally.id ? ally : verina }));
  assert.ok(team.act(dodge).ok);
  assert.ok(team.swap(ally.id, 'normal').ok);
  assert.equal(team.observe(ally.id).statusLimits, undefined);
  assert.ok(team.tick(owner.id, 'wind').ok);
  assert.equal(team.observe(ally.id).erosion?.stacks, 3);
  assert.equal(team.observe(ally.id).statusLimits?.[EROSION], 6);
  assert.equal(team.observe(ally.id).statusLimits?.[GLACIO_CHAFE], 10);
  assert.ok(team.tick(ally.id, 'resolve').ok);
  assert.deepEqual(
    seen.map(e => [e.type, e.origin, e.count]),
    [
      ['applied', owner.id, undefined],
      ['damage', owner.id, undefined],
      ['consumed', ally.id, 1],
    ],
  );
  assert.ok(team.tick(ally.id, 'ice').ok);
  assert.equal(team.observe(ally.id).statusLimits?.[GLACIO_CHAFE], 13);
  assert.ok(team.tick(ally.id, 'lightning').ok);
  assert.equal(team.observe(ally.id).statusLimits?.[ELECTRO_FLARE], 13);
  assert.equal(team.observe(ally.id).statusLimits?.电磁爆发, 13);
  assert.ok(team.tick(ally.id, ELECTRO_FLARE).ok);
  assert.deepEqual(
    seen.filter(e => e.type === 'consumed').map(e => [e.status, e.count]),
    [
      [EROSION, 1],
      ['电磁爆发', 3],
    ],
  );
  const bonus = () => {
    const step = team.act(basic);
    assert.ok(step.ok);
    return step.events.find(e => e.type === 'hit')?.modifiers.some(m => m.source === 'bonus');
  };
  assert.equal(bonus(), true);
  assert.ok(team.expire(owner.id, 'field').ok);
  assert.equal(bonus(), false);
  assert.ok(team.expire(ally.id, `${EROSION} cap`).ok);
  assert.equal(team.observe(ally.id).statusLimits?.[EROSION], 3);
  assert.ok(team.swap(owner.id, 'normal').ok);
  assert.ok(team.act(dodge).ok);
  assert.ok(team.swap(ally.id, 'normal').ok);
  assert.equal(bonus(), true);
});

test('主动清空、转化、聚爆与霜冻扣层只记实际消耗量，自然衰减和到期不触发', () => {
  const spent: PartyStatus[] = [];
  const owner: CharacterModel = {
    ...sanhua,
    glacioBite: () => ({}),
    onPartyStatus(e) {
      if (e.type === 'consumed') spent.push(e);
      return undefined;
    },
    onCast: a =>
      a.input === 'dodge'
        ? { frostbind: 'consume', erosion: [{ clear: true }, { convert: true }] }
        : a.input === 'basicAttack'
          ? { fusionBurst: { consume: true } }
          : {},
  };
  const b = startBattle(owner, {
    character: owner.id,
    targetStacks: { [FRAZZLE]: 3, [EROSION]: 2, [FUSION_BURST]: 4, 霜冻效应: 10, [HAVOC_BANE]: 2 },
  });
  assert.ok(
    b.run([
      { type: 'periodicTick', state: FRAZZLE },
      { type: 'stateExpired', state: HAVOC_BANE },
    ]).ok,
  );
  assert.equal(spent.length, 0);
  const fusion = startBattle(owner, { character: owner.id, targetStacks: { [FUSION_BURST]: 3 } });
  assert.ok(fusion.run([basic]).ok);
  assert.ok(b.run([dodge]).ok);
  assert.deepEqual(
    spent.map(e => [e.status, e.count]),
    [
      [FUSION_BURST, 3],
      [GLACIO_CHAFE, 10],
      [EROSION, 2],
      [FRAZZLE, 2],
      [FUSION_BURST, 4],
    ],
  );
});
