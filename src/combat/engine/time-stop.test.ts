import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanhua } from '../characters/1_0/散华/index.ts';
import { mortefi } from '../characters/1_0/莫特斐/index.ts';
import { verina } from '../characters/1_0/维里奈/index.ts';
import type { CharacterModel } from './model.ts';
import { startTeam } from './team.ts';

const owner: CharacterModel = {
  ...sanhua,
  timeStopState: '暂停',
  dismissAlliesOnFinish: '重击',
  onCast(action) {
    if (action.input === 'dodge') return { states: [{ name: '暂停', seconds: 7 }] };
    if (action.input === 'heavyAttack') return { removeStates: ['暂停'] };
    return {};
  },
  onDamage: () => ({ shields: [{ source: '命中护盾', seconds: 5 }] }),
  expiryAction: name => (name === '暂停' ? '重击' : undefined),
};

const performer: CharacterModel = {
  ...mortefi,
  offFieldPresence: '演奏',
  onCast(action, state) {
    if (action.swap === 'out') return { states: [{ name: '演奏' }] };
    return mortefi.onCast?.(action, state) ?? {};
  },
  onExpiryEffect: name => (name === '演奏' ? { states: [{ name: '已退场' }] } : undefined),
};

test('单招暂停计时保留施放、逐击和末击霜冻，动作前间隔和下一招照常推进', () => {
  const caster: CharacterModel = {
    ...sanhua,
    actions: [
      { id: 'freeze', input: 'liberation', node: 3, damageType: 'liberation', hits: [1, 1, 1], freezeTimers: true },
      { id: 'normal', input: 'basicAttack', node: 1, damageType: 'liberation', hits: [1, 1] },
    ],
    resolve: s => ({ ...sanhua.resolve(s), liberation: 'freeze', basicAttack: 'normal' }),
    hitEnergy: { 1: 0 },
    onCast: a => (a.id === 'freeze' ? { cooldowns: [{ group: 'startedAtCast', seconds: 0.5, hitTiming: true }] } : {}),
    glacioBite: () => ({}),
    onHit: (a, _, index) =>
      a.id === 'freeze' && index === 2 ? { negativeStatus: { name: '霜渐效应', stacks: 1 } } : {},
    onDamage: () => ({ shields: [{ source: 'shield', seconds: 1 }] }),
  };
  const ally: CharacterModel = {
    ...mortefi,
    coordinatedAttack: trigger =>
      trigger.type === 'hit'
        ? {
            group: 'ally',
            cooldown: 0.5,
            hits: [{ source: 'follow', node: 1, damageType: 'basic', attackMultiplier: 1, coordinated: true }],
          }
        : undefined,
    onTargetEvent: (e, s) =>
      e.type === 'hit' && e.origin === caster.id && !s.cooldowns.has('mark')
        ? { cooldowns: [{ group: 'mark', seconds: 0.5, hitTiming: true }] }
        : undefined,
  };
  const equipment = {
    weapon: {
      source: 'weapon',
      id: 1,
      version: '1',
      dataVersion: '1',
      rank: 1,
      trigger: ['liberation'],
      stat: 'critRate',
      value: 0.25,
      seconds: 6,
      extend: { damageType: 'liberation', seconds: 4, max: 6, interval: { group: 'extend', seconds: 0.5 } },
    },
  } as const;
  const team = startTeam(
    [{ character: caster.id, equipment }, { character: ally.id }, { character: verina.id }],
    id => ({ model: id === caster.id ? caster : id === ally.id ? ally : verina }),
  );
  const frozen = { type: 'input', input: 'liberation', hitOffsetsMs: [800, 1800, 2800] } as const;
  const reactions = () => team.trace.filter(step => step.character === ally.id).flatMap(step => step.events);
  const follow = () => reactions().filter(e => e.type === 'hit' && e.action === 'follow');
  const marks = () => reactions().filter(e => e.type === 'cooldown' && e.group === 'mark' && e.active);
  const first = team.act(frozen);
  assert.ok(first.ok);
  assert.ok(first.events.some(e => e.type === 'cast' && e.freezeTimers));
  const hits = first.events.filter(e => e.type === 'hit');
  assert.deepEqual(
    hits.map(e => e.offsetMs),
    frozen.hitOffsetsMs,
  );
  assert.ok(hits.every(e => e.modifiers.some(m => m.source === 'weapon')));
  assert.equal(first.events.filter(e => e.type === 'shield').length, 3);
  assert.equal(first.events.find(e => e.type === 'glacioChafeDamage')?.offsetMs, 2800);
  assert.equal(first.events.filter(e => e.type === 'equipment' && e.extensionSeconds).length, 1);
  assert.deepEqual(
    follow().map(e => e.offsetMs),
    [800],
  );
  assert.equal(marks().length, 1);

  const again = team.act({ ...frozen, coordinatedGapMs: 499 });
  assert.ok(again.ok);
  assert.equal(follow().length, 1);
  assert.equal(marks().length, 1);
  assert.ok(!again.events.some(e => e.type === 'equipment' && e.extensionSeconds));
  const next = team.act({ type: 'input', input: 'basicAttack', hitOffsetsMs: [0, 1] });
  assert.ok(next.ok);
  assert.equal(next.events.find(e => e.type === 'equipment' && e.extensionSeconds)?.offsetMs, 1);
  assert.deepEqual(
    follow().map(e => e.offsetMs),
    [800, 1],
  );
  assert.equal(marks().length, 2);
  assert.ok(team.act({ ...frozen, coordinatedGapMs: 500 }).ok);
  assert.ok(team.observe(caster.id).cooldowns.includes('startedAtCast'));
  assert.deepEqual(
    follow().map(e => e.offsetMs),
    [800, 1, 800],
  );
  assert.equal(marks().length, 3);
});

for (const timed of [false, true]) {
  test(`时停保留增益，暂停触发和计时，终结后只结束后台演奏（${timed ? '逐击手动' : '整段自动'}）`, () => {
    const team = startTeam(
      [{ character: performer.id, sequence: 6 }, { character: owner.id }, { character: verina.id }],
      id => ({ model: id === owner.id ? owner : id === performer.id ? performer : verina }),
    );
    assert.ok(team.act({ type: 'input', input: 'liberation' }).ok);
    assert.ok(team.swap(owner.id, 'intro').ok);
    assert.ok(team.act({ type: 'input', input: 'dodge' }).ok);
    const before = team.trace.length;
    for (const result of [
      team.expire(owner.id, '怒意移调'),
      team.expire(performer.id, '浮翼狂想'),
      team.ready(performer.id, 'liberation'),
      team.tick(performer.id, '演奏'),
      team.act({ type: 'combatState', inCombat: false }),
      team.act({ type: 'damageTaken' }),
    ])
      assert.deepEqual(result, { ok: false, reason: { type: 'pending_state', state: '暂停' } });
    assert.equal(team.trace.length, before);
    const attack = team.act({
      type: 'input',
      input: 'basicAttack',
      ...(timed && { hitOffsetsMs: [550], coordinatedGapMs: 700 }),
    });
    assert.ok(attack.ok);
    const hit = attack.events.find(e => e.type === 'hit');
    assert.ok(hit);
    assert.ok(hit.modifiers.some(m => m.source === '盛怒的无言歌'));
    assert.equal(hit.offsetMs, timed ? 550 : undefined);
    assert.ok(!attack.events.some(e => e.type === 'shield'));
    assert.ok(
      !team.traceSince(before).some(step => step.character === performer.id && step.events.some(e => e.type === 'hit')),
    );
    assert.ok(team.observe(performer.id).states.includes('演奏'));
    const end = timed
      ? team.act({ type: 'input', input: 'heavyAttack', hitOffsetsMs: [0, 10, 20, 30, 40] })
      : team.expire(owner.id, '暂停');
    assert.ok(end.ok);
    assert.ok(end.events.some(e => e.type === 'shield'));
    assert.ok(end.events.some(e => e.type === 'hit' && e.modifiers.some(m => m.source === '怒意移调')));
    const follow = team
      .traceSince(before)
      .filter(step => step.character === performer.id)
      .flatMap(step => step.events);
    assert.equal(follow.filter(e => e.type === 'hit' && e.coordinated).length, 2);
    assert.ok(follow.at(-1)?.type === 'state' && team.observe(performer.id).states.includes('已退场'));
    assert.ok(!team.observe(performer.id).states.includes('演奏'));
    assert.ok(team.observe(performer.id).states.includes('浮翼狂想'));
  });
}
