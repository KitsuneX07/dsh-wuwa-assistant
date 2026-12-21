import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanhua } from '../characters/1_0/散华/index.ts';
import { lynae } from '../characters/3_0/琳奈/index.ts';
import { mornye } from '../characters/3_0/莫宁/index.ts';
import { aemeath } from '../characters/3_1/爱弥斯/index.ts';
import { sigrika } from '../characters/3_2/西格莉卡/index.ts';
import type { CharacterModel } from './model.ts';
import { startBattle } from './battle.ts';
import { readLedger, startTeam } from './team.ts';

const leave = { type: 'combatState', inCombat: false } as const;
const enter = { type: 'combatState', inCombat: true } as const;
const unavailable = { ok: false, reason: { type: 'not_applicable' } };

test('单人离战和入战与队伍通知共用角色状态，保留可复现步骤', () => {
  const b = startBattle(lynae, { character: lynae.id });
  assert.ok(b.run([leave]).ok);
  assert.ok(b.observe().states.includes('非战斗状态'));
  assert.equal(b.run([leave]).ok, false);
  assert.ok(b.run([enter]).ok);
  assert.ok(!b.observe().states.includes('非战斗状态'));
  assert.deepEqual(b.record().steps, [leave, enter]);
  assert.equal(startBattle(sanhua, { character: sanhua.id }).run([leave]).ok, false);
});

test('全队离战在后台分别开始等待，提前入战取消等待和已开启的回能', () => {
  const t = startTeam(
    [{ character: sanhua.id }, { character: mornye.id, sequence: 6 }, { character: sigrika.id, sequence: 3 }],
    id => ({ model: id === sanhua.id ? sanhua : id === mornye.id ? mornye : sigrika }),
  );
  assert.deepEqual(t.act(enter), unavailable);
  const result = t.act(leave);
  assert.ok(result.ok);
  assert.ok(result.events.every(e => e.type === 'state'));
  assert.deepEqual(
    t.trace.map(s => s.character),
    [mornye.id, sigrika.id],
  );
  assert.deepEqual(t.act(leave), unavailable);
  assert.equal(t.active, sanhua.id);
  assert.ok(t.act(enter).ok);
  assert.equal(t.expire(mornye.id, '莫宁非战斗满4秒').ok, false);
  assert.equal(t.expire(sigrika.id, '西格莉卡非战斗满4秒').ok, false);
  assert.ok(t.act(leave).ok);
  assert.ok(t.expire(mornye.id, '莫宁非战斗满4秒').ok);
  assert.ok(t.tick(mornye.id, '莫宁·非战斗回能').ok);
  assert.equal(t.observe(mornye.id).resources.resonance.value, 17.5);
  assert.ok(t.expire(sigrika.id, '西格莉卡非战斗满4秒').ok);
  assert.ok(t.observe(sigrika.id).states.includes('专注'));
  assert.ok(t.act(enter).ok);
  assert.equal(t.tick(mornye.id, '莫宁·非战斗回能').ok, false);
  assert.equal(t.expire(sigrika.id, '西格莉卡非战斗满30秒').ok, false);
  assert.ok(t.observe(sigrika.id).states.includes('专注'));
});

test('后台入战按缺口补充资源并记录来源，冷却完成仍需下一次入战', () => {
  const source = '入战补给';
  const owner: CharacterModel = {
    ...sanhua,
    resources: { ...sanhua.resources, 储备: 100 },
    cooldownGroups: [source],
    derivedStates: ['已入战'],
    onCombatState(inCombat, s) {
      if (inCombat === s.states.has('已入战')) return;
      if (!inCombat) return { removeStates: ['已入战'] };
      const states = [{ name: '已入战' }];
      if (s.cooldowns.has(source)) return { states };
      const gains = ['透视', '储备']
        .map(resource => ({
          resource,
          amount: s.resources[resource].max - s.resources[resource].value,
        }))
        .filter(g => g.amount > 0);
      return { source, states, gains, cooldowns: [{ group: source, seconds: 12 }] };
    },
  };
  const t = startTeam([{ character: mornye.id }, { character: owner.id }, { character: lynae.id }], id => ({
    model: id === owner.id ? owner : id === mornye.id ? mornye : lynae,
  }));
  const first = t.act(enter);
  assert.ok(first.ok);
  assert.deepEqual(
    readLedger(t.trace).map(e => [e.character, e.source, e.resource, e.before, e.after]),
    [
      [owner.id, 'state:入战补给', '透视', 0, 2],
      [owner.id, 'state:入战补给', '储备', 0, 100],
    ],
  );
  assert.deepEqual(
    first.events.filter(e => e.type === 'cooldown'),
    [{ type: 'cooldown', group: source, active: true, seconds: 12 }],
  );
  assert.deepEqual(t.act(enter), unavailable);
  assert.ok(t.expire(owner.id, '透视').ok);
  assert.ok(t.act(leave).ok);
  const early = t.act(enter);
  assert.ok(early.ok);
  assert.ok(early.events.every(e => e.type === 'state'));
  assert.equal(t.observe(owner.id).resources.透视.value, 1);
  assert.ok(t.ready(owner.id, source).ok);
  assert.deepEqual(t.act(enter), unavailable);
  assert.ok(t.act(leave).ok);
  const next = t.act(enter);
  assert.ok(next.ok);
  assert.deepEqual(
    next.events.filter(e => e.type === 'resource').map(e => [e.resource, e.amount]),
    [['透视', 1]],
  );
  assert.equal(t.observe(owner.id).resources.透视.value, 2);
});

test('全队通知覆盖前台与后台，跳过未解锁的离战效果', () => {
  const t = startTeam(
    [{ character: lynae.id }, { character: aemeath.id, sequence: 1 }, { character: mornye.id }],
    id => ({ model: id === lynae.id ? lynae : id === aemeath.id ? aemeath : mornye }),
  );
  assert.ok(t.act(leave).ok);
  assert.ok(t.observe(lynae.id).states.includes('非战斗状态'));
  assert.ok(t.observe(aemeath.id).states.includes('爱弥斯非战斗等待4秒'));
  assert.ok(!t.observe(mornye.id).states.includes('非战斗状态'));
  assert.ok(t.act(enter).ok);
  assert.ok(!t.observe(lynae.id).states.includes('非战斗状态'));
  assert.ok(!t.observe(aemeath.id).states.includes('爱弥斯非战斗等待4秒'));
});
