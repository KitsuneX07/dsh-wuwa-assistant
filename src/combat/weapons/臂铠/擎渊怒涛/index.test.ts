import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, 擎渊怒涛 } from '../../../index.ts';

const skillKey = '擎渊怒涛·技能后普攻';
const basicKey = '擎渊怒涛·普攻后技能';

test('擎渊怒涛按精炼在技能与普攻伤害后互增另一类伤害，两个增益独立失效', () => {
  for (const [rank, value] of [
    [1, 0.1],
    [2, 0.125],
    [3, 0.15],
    [4, 0.175],
    [5, 0.2],
  ] as const) {
    const battle = createBattle({ character: 1604, equipment: { weapon: 擎渊怒涛(rank) } });
    const skill = battle.input('resonanceSkill');
    assert.ok(skill.ok);
    assert.equal(battle.observe().equipment?.stacks[skillKey], 1);
    assert.equal(battle.observe().equipment?.stacks[basicKey], undefined);
    assert.ok(
      !skill.events.filter(e => e.type === 'hit').some(hit => hit.modifiers.some(m => m.source === '擎渊怒涛')),
    );
    const basic = battle.input('basicAttack');
    assert.ok(basic.ok);
    const basicHit = basic.events.find(e => e.type === 'hit');
    assert.ok(basicHit);
    assert.deepEqual(
      basicHit.modifiers.filter(m => m.source === '擎渊怒涛'),
      [{ source: '擎渊怒涛', stat: 'basicBonus', value }],
    );
    assert.equal(battle.observe().equipment?.stacks[basicKey], 1);
    assert.ok(battle.assumeCooldownReady('resonanceSkill').ok);
    const nextSkill = battle.input('resonanceSkill');
    assert.ok(nextSkill.ok);
    const skillHit = nextSkill.events.find(e => e.type === 'hit');
    assert.ok(skillHit);
    assert.deepEqual(
      skillHit.modifiers.filter(m => m.source === '擎渊怒涛'),
      [{ source: '擎渊怒涛', stat: 'resonanceSkillBonus', value }],
    );

    assert.ok(battle.assumeStateExpired(skillKey).ok);
    assert.equal(battle.observe().equipment?.stacks[skillKey], undefined);
    assert.equal(battle.observe().equipment?.stacks[basicKey], 1);
    const withoutBasic = battle.input('basicAttack');
    assert.ok(withoutBasic.ok);
    assert.ok(
      !withoutBasic.events
        .filter(e => e.type === 'hit')
        .some(hit => hit.modifiers.some(m => m.stat === 'basicBonus' && m.source === '擎渊怒涛')),
    );
    assert.ok(battle.assumeStateExpired(basicKey).ok);
    assert.ok(battle.assumeCooldownReady('resonanceSkill').ok);
    const bare = battle.input('resonanceSkill');
    assert.ok(bare.ok);
    assert.ok(!bare.events.filter(e => e.type === 'hit').some(hit => hit.modifiers.some(m => m.source === '擎渊怒涛')));
  }

  const whole = createBattle({ character: 1604, equipment: { weapon: 擎渊怒涛(1) } });
  assert.ok(whole.input('resonanceSkill').ok);
  assert.ok(whole.input('basicAttack').ok);
  assert.equal(whole.observe().equipment?.stacks[skillKey], 1);
  assert.equal(whole.observe().equipment?.stacks[basicKey], 1);
  assert.ok(whole.assumeStateExpired('擎渊怒涛').ok);
  assert.deepEqual(whole.observe().equipment?.stacks, {});
  assert.throws(() => 擎渊怒涛(0));
});
