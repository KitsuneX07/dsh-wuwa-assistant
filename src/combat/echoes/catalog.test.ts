import assert from 'node:assert/strict';
import { test } from 'node:test';
import { templateCharacter } from '../builds/templates.ts';
import { prepareCombatant } from '../builds/combatant.ts';
import { createTeam, createBattle, settleCharacterDamage } from '../index.ts';
import catalog from './catalog.generated.json' with { type: 'json' };

function load(id: number, level = 5) {
  const c = templateCharacter(1304);
  assert.ok(c);
  const items = c.echoes.items.map((e, slot) => (slot === 0 ? { ...e, slot, id, name: String(id) } : { ...e, slot }));
  const build = prepareCombatant(
    { ...c, echoes: { ...c.echoes, items } },
    { enemyLevel: 100, spectroResistance: 0.1, echoSkillLevel: level },
  );
  const echo = build.equipment.echo;
  assert.ok(echo, String(id));
  const battle = createBattle({
    character: c.id,
    equipment: { echo },
    hp: { current: 8000, max: 10000 },
    healingStats: build.healingStats,
  });
  return { battle, echo, build };
}
test('奇绽傀按技能顺序结算，不按伤害 ID 排序', () => {
  const { battle, echo } = load(6000222);
  const r = battle.execute(echo.source);
  assert.ok(r.ok);
  assert.deepEqual(
    r.events.filter(e => e.type === 'echoHit').map(h => h.damageId),
    [20015203, 20015201, 20015201, 20015202],
  );
});
test('先锋幼岩物理伤害使用独立抗性并计入固定值', () => {
  const { battle, echo, build } = load(390070051);
  const r = battle.execute(echo.source);
  assert.ok(r.ok);
  const d = settleCharacterDamage(build.character, [r.events], {
    ...build.setup,
    spectroBonus: 2,
    enemy: { ...build.setup.enemy, physicalResistance: 0.4 },
  });
  assert.equal(d.hits[0].damage.base, build.setup.attack * 0.32 + 64);
  assert.equal(d.hits[0].input.resistance, 0.4);
  assert.equal(d.hits[0].input.bonus, 0);
});

test('奏谕乐师逐击回复协奏，提前结束只计实际命中', () => {
  const { battle, echo } = load(390077022);
  const r = battle.run([{ type: 'execute', action: echo.source, holdHits: 4 }]);
  assert.ok(r.ok);
  assert.equal(r.events.flat().filter(e => e.type === 'concertoGain').length, 4);
});
test('格挡结果只对对应声骸有效，失败操作不消耗充能', () => {
  const { battle, echo } = load(6000161);
  const r = battle.run([{ type: 'execute', action: echo.source, echoCondition: 'specialCounter' }]);
  assert.ok(!r.ok);
  const good = battle.run([{ type: 'execute', action: echo.source, echoCondition: 'counter' }]);
  assert.ok(good.ok);
  assert.equal(good.events.flat().find(e => e.type === 'concertoGain')?.amount, 5);
});
test('振铎乐师拾取后触发十次，追加伤害不会递归触发', () => {
  const { battle, echo } = load(390077023);
  const r = battle.run([
    { type: 'execute', action: echo.source },
    { type: 'pickup', state: '湮灭回响' },
  ]);
  assert.ok(r.ok);
  assert.ok(!r.events.flat().some(e => e.type === 'echoHit'));
  const hits = [];
  for (let i = 0; i < 12; i++) {
    const a = battle.input('basicAttack');
    assert.ok(a.ok);
    hits.push(...a.events.filter(e => e.type === 'echoHit'));
  }
  assert.equal(hits.length, 10);
  assert.ok(hits.every(h => h.damageId === 20002001));
});
test('冥渊守卫扣当前生命，延迟回复需要显式到期', () => {
  const { battle, echo } = load(390077025);
  assert.ok(battle.execute(echo.source).ok);
  assert.equal(battle.observe().hp?.current, 7200);
  assert.ok(battle.assumeStateExpired('冥渊守卫·回复').ok);
  assert.equal(battle.observe().hp?.current, 8200);
  assert.ok(!battle.assumeStateExpired('冥渊守卫·回复').ok);
});

test('普通声骸的五档默认施放、逐击回能和冷却互相独立', () => {
  for (const { id, name, hits } of catalog)
    for (let level = 1; level <= 5; level++) {
      const { battle, echo } = load(id, level);
      assert.equal(echo.source, name);
      const r = battle.execute(name);
      assert.ok(r.ok, name);
      const attacks = r.events.filter(e => e.type === 'echoHit');
      assert.equal(attacks.length === 0, !!echo.castOnly, name);
      for (const e of attacks) {
        const entry = hits.find(h => h.id === e.damageId);
        assert.ok(entry, name);
        assert.equal(e.attackMultiplier, entry.rates[level - 1] / 10000, name);
      }
      const credits = r.events.filter(e => e.type === 'resource' && e.source === `echo:${name}`);
      assert.deepEqual(
        credits.map(e => (e.type === 'resource' ? e.base : undefined)),
        attacks
          .map(e => hits.find(h => h.id === e.damageId)?.energy ?? 0)
          .filter(Boolean)
          .map(v => v / 100),
        name,
      );
      const before = battle.observe();
      assert.ok(!battle.execute(name).ok, name);
      assert.deepEqual(battle.observe(), before);
      assert.ok(battle.assumeCooldownReady(name).ok, name);
    }
});
test('队友拾取湮灭回响后，仅拾取者的攻击触发后台伤害', () => {
  const { echo } = load(6000119);
  const t = createTeam([
    { character: 1304, equipment: { echo } },
    { character: 1102, equipment: {} },
    { character: 1503, equipment: {} },
  ]);
  assert.ok(t.act({ type: 'execute', action: echo.source }).ok);
  assert.ok(t.swap(1102, 'normal').ok);
  assert.ok(t.act({ type: 'pickup', state: '湮灭回响' }).ok);
  assert.ok(!t.act({ type: 'pickup', state: '湮灭回响' }).ok);
  assert.ok(t.act({ type: 'input', input: 'basicAttack' }).ok);
  const hits = () => t.trace.flatMap(s => s.events).filter(e => e.type === 'echoHit');
  assert.ok(hits().length > 0);
  const count = hits().length;
  assert.ok(t.swap(1503, 'normal').ok);
  assert.ok(t.act({ type: 'input', input: 'basicAttack' }).ok);
  assert.equal(hits().length, count);
});
test('雪鬃狼起跳后强化并落地生成六颗冰锥', () => {
  const { echo } = load(6000056);
  const b = createBattle({ character: 1102, equipment: { echo } });
  assert.ok(b.input('jump').ok);
  const r = b.execute(echo.source);
  assert.ok(r.ok);
  const hits = r.events.filter(e => e.type === 'echoHit');
  assert.equal(hits.length, 8);
  assert.equal(hits[0].attackMultiplier, 2.144 * 1.2);
  assert.equal(hits[7].attackMultiplier, 0.32);
});
test('治疗和护盾声骸不产生虚假伤害，满血仍有治疗事件', () => {
  for (const [id, count] of [
    [390070074, 4],
    [6000061, 3],
    [6000068, 4],
    [6000094, 5],
    [6000184, 0],
  ]) {
    const { echo } = load(id);
    const b = createBattle({ character: 1102, equipment: { echo }, hp: { max: 10000, current: 10000 } });
    const r = b.execute(echo.source);
    assert.ok(r.ok);
    assert.equal(r.events.filter(e => e.type === 'healing').length, count);
    assert.equal(r.events.filter(e => e.type === 'shield').length, count === 0 ? 1 : 0);
    assert.ok(!r.events.some(e => e.type === 'echoHit'));
  }
});

test('磐石守卫区分未格挡、普通反击和特殊技反击', () => {
  for (const [condition, count] of [
    [undefined, 0],
    ['counter', 2],
    ['specialCounter', 6],
  ] as const) {
    const { battle, echo } = load(390077024);
    const r = battle.run([{ type: 'execute', action: echo.source, echoCondition: condition }]);
    assert.ok(r.ok);
    const hits = r.events.flat().filter(e => e.type === 'echoHit');
    assert.equal(hits.length, count);
    assert.ok(hits.every(h => h.attribute === 'maxHp'));
    assert.equal(
      r.events.flat().some(e => e.type === 'shield' && e.ratio === 0.3),
      condition === 'specialCounter',
    );
  }
});
test('非联动角色的重锤无暴击增益，十六段物理伤害需要物理抗性', () => {
  const { battle, echo, build } = load(6000201);
  assert.deepEqual(echo.lead, []);
  const r = battle.execute(echo.source);
  assert.ok(r.ok);
  assert.equal(settleCharacterDamage(build.character, [r.events], build.setup).unresolved.length, 16);
  const d = settleCharacterDamage(build.character, [r.events], {
    ...build.setup,
    enemy: { ...build.setup.enemy, physicalResistance: 0.1 },
  });
  assert.equal(d.hits.length, 16);
  assert.ok(d.hits.every(h => h.input.multiplier === 0.1026));
});
