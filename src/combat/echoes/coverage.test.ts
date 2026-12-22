import assert from 'node:assert/strict';
import { test } from 'node:test';
import { leadEchoEffects } from '../../shared/effects/lead-echo-effects.ts';
import { prepareCombatant } from '../builds/combatant.ts';
import { templateCharacter } from '../builds/templates.ts';
import { startBattle } from '../engine/battle.ts';
import { sanhua } from '../characters/1_0/散华/index.ts';
import { mortefi } from '../characters/1_0/莫特斐/index.ts';
import { verina } from '../characters/1_0/维里奈/index.ts';
import { startTeam } from '../engine/team.ts';
import { createBattle, settleCharacterDamage } from '../index.ts';
import { startEquipment } from '../engine/equipment.ts';

function build(id: number, level = 5, companion?: number) {
  const c = templateCharacter(id === 6000201 ? 1511 : 1304);
  assert.ok(c);
  const items = c.echoes.items.map((item, slot) => {
    const replacement = slot === 0 ? id : slot === 1 ? companion : undefined;
    return replacement
      ? {
          ...item,
          slot,
          id: replacement,
          name: leadEchoEffects.find(x => x.id === replacement)?.name ?? String(replacement),
        }
      : { ...item, slot };
  });
  return prepareCombatant({ ...c, echoes: { ...c.echoes, items } }, { enemyLevel: 90, echoSkillLevel: level });
}
test('快照中的每个首位声骸均可从配装进入战斗，五档技能等级均有倍率', () => {
  for (const { id, name } of leadEchoEffects)
    for (let level = 1; level <= 5; level++) {
      const {
        equipment: { echo },
        panel,
      } = build(id, level);
      assert.equal(echo?.id, id, name);
      assert.ok(echo && echo.level === level && echo.multiplier > 0, name);
      assert.ok(!panel.excluded.includes('echo_active'));
    }
});
function battle(id: number, companion?: number) {
  return startBattle(sanhua, { character: sanhua.id, equipment: { echo: build(id, 5, companion).equipment.echo } });
}
test('角鳄二次短按只在首击开启的窗口内可用', () => {
  const b = battle(6000112);
  for (const damageId of [20009401, 20009402]) {
    const cast = b.execute('角鳄');
    assert.ok(cast.ok);
    assert.equal(cast.events.find(e => e.type === 'echoHit')?.damageId, damageId);
  }
  assert.ok(!b.execute('角鳄').ok);
  assert.ok(b.assumeCooldownReady('角鳄').ok);
  assert.ok(b.execute('角鳄').ok);
  assert.ok(b.assumeStateExpired('角鳄·冲锋').ok);
  assert.ok(!b.execute('角鳄').ok);
});
test('凯尔匹延奏召唤与主动独立，普通切换不召唤', () => {
  for (const mode of ['normal', 'intro'] as const) {
    const team = startTeam(
      [
        { character: sanhua.id, equipment: { echo: build(6000113).equipment.echo } },
        { character: verina.id },
        { character: mortefi.id },
      ],
      id => ({ model: id === sanhua.id ? sanhua : id === verina.id ? verina : mortefi }),
    );
    const cast = team.act({ type: 'execute', action: '梦魇·凯尔匹' });
    assert.ok(cast.ok);
    assert.equal(cast.events.find(e => e.type === 'echoHit')?.element, 'glacio');
    const swap = team.swap(verina.id, mode);
    assert.ok(swap.ok);
    assert.deepEqual(
      team.trace
        .slice(1)
        .flatMap(step => step.events)
        .filter(e => e.type === 'echoHit')
        .map(e => [e.damageId, e.element]),
      mode === 'normal' ? [] : [[28002702, 'aero']],
    );
  }
});
test('双极联动保留首位名，律动仅强化本次技能，交替形态共享充能', () => {
  for (const id of [6000179, 6000180]) {
    const other = id === 6000179 ? 6000180 : 6000179;
    const b = battle(id, other);
    const name = id === 6000179 ? '双极·星升辉铳' : '双极·渊陨重锋';
    assert.ok(b.input('basicAttack').ok);
    assert.ok(b.input('resonanceSkill').ok);
    for (const i of [0, 1]) {
      assert.equal(
        b.observe().equipment?.nextEcho,
        (i === 0 ? id : other) === 6000179 ? '双极·星升辉铳' : '双极·渊陨重锋',
      );
      const r = b.execute(name);
      assert.ok(r.ok);
      const hits = r.events.filter(e => e.type === 'echoHit');
      assert.deepEqual(
        hits.map(h => h.damageId),
        (i === 0 ? id : other) === 6000179 ? [20011701, 20011701] : [20011602],
      );
      for (const hit of hits) {
        assert.equal(hit.element, 'spectro');
        assert.deepEqual(
          hit.modifiers.filter(m => m.source === '双极律动').map(m => m.value),
          i ? [] : [0.4],
        );
      }
    }
    assert.ok(!b.execute(name).ok);
    assert.ok(b.assumeCooldownReady(name).ok);
    assert.ok(b.execute(name).ok);
  }
});

test('辉萤军势逐次命中叠加，冷却恢复不移除增益', () => {
  const b = battle(6000044);
  const cast = b.execute('辉萤军势');
  assert.ok(cast.ok);
  assert.deepEqual(
    cast.events.filter(e => e.type === 'echoHit').map(h => h.modifiers.find(m => m.stat === 'glacioBonus')?.value),
    [undefined, 0.04, 0.08],
  );
  assert.ok(b.assumeCooldownReady('辉萤军势').ok);
  assert.equal(b.observe().equipment?.stacks.辉萤军势, 3);
  assert.ok(b.assumeStateExpired('辉萤军势').ok);
});
test('迷胧幻蛾长按以命中次数结算，触发延奏传递', () => {
  const team = startTeam(
    [
      { character: sanhua.id, equipment: { echo: build(6000198).equipment.echo } },
      { character: verina.id },
      { character: mortefi.id },
    ],
    id => ({ model: id === sanhua.id ? sanhua : id === verina.id ? verina : mortefi }),
  );
  assert.ok(!team.act({ type: 'execute', action: '迷胧幻蛾', holdHits: 13 }).ok);
  const r = team.act({ type: 'execute', action: '迷胧幻蛾', holdHits: 12 });
  assert.ok(r.ok);
  assert.equal(r.events.filter(e => e.type === 'echoHit' && e.damageId === 20013402).length, 12);
  assert.ok(team.swap(verina.id, 'intro').ok);
  assert.ok(
    team
      .observe(verina.id)
      .received.some(m => m.source === '迷胧幻蛾' && m.stat === 'attackPercent' && m.value === 0.12),
  );
});

test('双极换首位与单独装备按实际属性结算，首位衍射只加一次', () => {
  for (const paired of [true, false]) {
    const { character, equipment, panel, setup } = build(6000180, 5, paired ? 6000179 : undefined);
    assert.equal(
      panel.leadBonuses.some(b => b.stat === '衍射伤害加成' && b.value === 12),
      paired,
    );
    const result = createBattle({ character, equipment: { echo: equipment.echo } }).run([
      { type: 'execute', action: '双极·渊陨重锋', holdHits: 4 },
    ]);
    assert.ok(result.ok);
    const damage = settleCharacterDamage(character, result.events, {
      ...setup,
      enemy: { ...setup.enemy, spectroResistance: 0.1, ...(!paired && { electroResistance: 0.3 }) },
    });
    assert.equal(damage.hits.length, 4);
    for (const h of damage.hits) {
      assert.equal(h.input.resistance, paired ? 0.1 : 0.3);
      assert.equal(h.input.multiplier, 0.0201);
      assert.equal(h.input.bonus, ((paired ? setup.spectroBonus : setup.electroBonus) ?? 0) + 0.12);
    }
  }
});
test('双极律动到期、上限、失败动作与重复回放相互独立', () => {
  const b = battle(6000179, 6000180);
  assert.ok(b.input('basicAttack').ok);
  assert.ok(b.assumeStateExpired('双极律动').ok);
  assert.ok(!b.assumeStateExpired('双极律动').ok);
  for (let i = 0; i < 3; i++) {
    assert.ok(b.input('resonanceSkill').ok);
    assert.ok(b.assumeCooldownReady('resonanceSkill').ok);
  }
  const before = b.observe();
  assert.equal(before.equipment?.stacks.双极律动, 6);
  assert.ok(!b.run([{ type: 'execute', action: '双极·星升辉铳', holdHits: 2 }]).ok);
  assert.deepEqual(b.observe(), before);
  assert.equal(battle(6000179, 6000180).observe().equipment?.stacks.双极律动, undefined);
});
test('梦魇·辉萤军势的协同增益只对协同攻击生效', () => {
  const gear = startEquipment({ echo: build(6000105).equipment.echo });
  assert.deepEqual(
    gear.modifiers('basic', false).map(m => m.value),
    [0.12],
  );
  assert.deepEqual(
    gear.modifiers('basic', true).map(m => m.value),
    [0.3, 0.12],
  );
});
test('聚械机偶废料按延奏伤害归属，攻击增益覆盖废料', () => {
  const r = battle(6000048).execute('聚械机偶');
  assert.ok(r.ok);
  assert.equal(r.events.filter(e => e.type === 'echoHit').length, 1);
  const scrap = r.events.filter(e => e.type === 'outroHit');
  assert.deepEqual(
    scrap.map(h => h.attackMultiplier),
    [3.2, 1.6],
  );
  assert.ok(
    scrap.every(h => h.modifiers.some(m => m.source === '聚械机偶' && m.stat === 'attackPercent' && m.value === 0.12)),
  );
});

test('原始槽位决定罗蕾莱普攻增益，换位不改变常驻面板', () => {
  const c = templateCharacter(1304);
  assert.ok(c);
  const items = c.echoes.items.map((item, slot) =>
    slot === 0 ? { ...item, slot, id: 6000082, name: '罗蕾莱' } : { ...item, slot },
  );
  const prepare = (swap: boolean) =>
    prepareCombatant(
      {
        ...c,
        echoes: {
          ...c.echoes,
          items: items.map(item => (swap && item.slot < 2 ? { ...item, slot: 1 - item.slot } : item)),
        },
      },
      { enemyLevel: 90, spectroResistance: 0.1 },
    );
  const a = prepare(false),
    b = prepare(true);
  assert.deepEqual(a.panel.stats, b.panel.stats);
  const basic = (build: typeof a) => {
    const r = createBattle({ character: c.id, equipment: { echo: build.equipment.echo } }).input('basicAttack');
    assert.ok(r.ok);
    return settleCharacterDamage(c.id, [r.events], build.setup).hits[0].input;
  };
  assert.ok(Math.abs((basic(a).bonus ?? 0) - (basic(b).bonus ?? 0) - 0.12) < 1e-8);
});
test('主动声骸的命中段数与末击增益时点', () => {
  for (const [id, name, count] of [
    [6000053, '无妄者', 6],
    [6000042, '无冠者', 7],
    [6000045, '哀声鸷', 2],
    [6000043, '飞廉之猩', 2],
    [6000074, '幻昼骑士', 1],
    [6000195, '格洛犸图', 1],
    [6000224, '绝息魄', 3],
    [6000039, '朔雷之鳞', 2],
    [390080003, '云闪之鳞', 7],
  ] as const) {
    const b = battle(id);
    const r = b.execute(name);
    assert.ok(r.ok, name);
    const hits = r.events.filter(e => e.type === 'echoHit');
    assert.equal(hits.length, count, name);
    if (id === 390080003)
      assert.deepEqual(
        hits.map(h => h.modifiers.some(m => m.stat === 'electroBonus')),
        [false, false, false, false, false, false, true],
      );
    assert.ok(!b.execute(name).ok);
  }
});
