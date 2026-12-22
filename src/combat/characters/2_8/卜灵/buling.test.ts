import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, prepareTemplate, settleCharacterDamage } from '../../../index.ts';
import { templateCharacter } from '../../../builds/templates.ts';
import type { BattleEvent, Command } from '../../../engine/model.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { 隐世回光 } from '../../../sonatas/隐世回光/index.ts';

const character = 1307;
const passives = ['吉时已至，厄运退散', '我名地上仙'];
const basic = { type: 'input', input: 'basicAttack' } as const;
const skill = { type: 'input', input: 'resonanceSkill' } as const;
const heavy = { type: 'input', input: 'heavyAttack' } as const;
const liberation = { type: 'input', input: 'liberation' } as const;
const execute = (action: string): Command => ({ type: 'execute', action });
const tick = (state: string): Command => ({ type: 'periodicTick', state });
const ready = (group: string): Command => ({ type: 'cooldownReady', group });
const expire = (state: string): Command => ({ type: 'stateExpired', state });
const positions = ['卦象一', '卦象二', '卦象三', '卦象四'];
const gauges = (values: number[]) => Object.fromEntries(positions.map((n, i) => [n, values[i]]));
const queue = (b: ReturnType<typeof createBattle>) => positions.map(n => b.observe().resources[n].value);
const field = '五雷荡煞阵';
const electro = '电磁效应';
const skillTick = '遁影牵雷·牵引';
const hitIds = (events: BattleEvent[]) => events.filter(e => e.type === 'hit').map(e => e.damageId);
const initial = ['少阴', '少阳', '阴阳相生'];
const mixedAndSame = gauges([1, 2, 2, 2]);

test('卦象从右进入，满四枚淘汰左端，重击按高亮两枚从左到右选招', () => {
  const b = createBattle({ character, sequence: 0 });
  assert.ok(b.run([basic, basic, basic, basic]).ok);
  assert.deepEqual(queue(b), [0, 0, 1, 2]);
  assert.equal(b.observe().inputs.heavyAttack, '重击·山雷颐');
  assert.ok(b.run([skill, basic]).ok);
  assert.deepEqual(queue(b), [1, 2, 2, 2]);
  assert.ok(b.run([basic, basic]).ok);
  assert.deepEqual(queue(b), [2, 2, 2, 1]);
  assert.equal(b.observe().inputs.heavyAttack, '重击·雷山小过');
  const r = b.run([heavy]);
  assert.ok(r.ok);
  assert.deepEqual(hitIds(r.events[0]), [1307005004]);
  assert.deepEqual(queue(b), [0, 0, 2, 2]);
  assert.ok(b.observe().states.includes('少阳'));
  assert.equal(b.observe().inputs.heavyAttack, '重击·震为雷');
  assert.ok(b.run([heavy]).ok);
  assert.deepEqual(queue(b), [0, 0, 0, 0]);
  assert.equal(b.observe().inputs.liberation, '飞雷诀·归一');
  assert.throws(() => createBattle({ character, sequence: 0, resources: gauges([1, 0, 2, 2]) }), /invalid_state/);
});

test('艮为山即时治疗，震为雷首跳与后续七跳，异色伤害及重击失败的生命消耗', () => {
  for (const [pair, action, id] of [
    [[1, 2], '重击·山雷颐', 1307005002],
    [[2, 1], '重击·雷山小过', 1307005004],
    [[1, 1], '重击·艮为山', undefined],
    [[2, 2], '重击·震为雷', undefined],
  ] as const) {
    const b = createBattle({ character, sequence: 0, resources: gauges([0, 0, ...pair]), stamina: 20 });
    const r = b.run([heavy]);
    assert.ok(r.ok);
    assert.equal(b.record().steps.length, 1);
    assert.equal(r.events[0].find(e => e.type === 'cast')?.action, action);
    assert.deepEqual(hitIds(r.events[0]), id ? [id] : []);
    assert.equal(
      r.events[0].some(e => e.type === 'healing'),
      pair[0] === pair[1],
    );
    if (action === '重击·震为雷') {
      for (let i = 0; i < 7; ++i) {
        const pulse = b.run([tick('震为雷治疗')]);
        assert.ok(pulse.ok && pulse.events[0].some(e => e.type === 'healing' && e.target === 'team'));
      }
      assert.equal(b.run([tick('震为雷治疗')]).ok, false);
    }
    assert.equal(b.run([heavy]).ok, false);
  }
  for (const [current, after] of [
    [6000, 4800],
    [99, 99],
    [100, 80],
  ]) {
    const b = createBattle({ character, sequence: 0, resources: gauges([0, 0, 0, 1]), hp: { current, max: 10000 } });
    assert.ok(b.run([heavy]).ok);
    assert.deepEqual(queue(b), [0, 0, 0, 0]);
    assert.equal(b.observe().hp?.current, after);
    assert.ok(b.observe().states.includes('卜卦失败'));
  }
});

test('解放取消未生效重击与正常收招分开，二链仅在进入阴阳相生时回能', () => {
  const b = createBattle({ character, sequence: 2, resources: mixedAndSame, stamina: 100 });
  assert.ok(b.run([heavy, execute('重击·占卦起手')]).ok);
  assert.deepEqual(queue(b), [0, 0, 1, 2]);
  assert.equal(b.observe().inputs.liberation, '飞雷诀');
  assert.ok(b.run([liberation]).ok);
  assert.deepEqual(queue(b), [0, 0, 1, 2]);
  assert.equal(b.observe().states.includes('占卦待生效'), false);
  const c = createBattle({ character, sequence: 2, resources: mixedAndSame, stamina: 40 });
  assert.ok(c.run([heavy, execute('重击·占卦起手')]).ok);
  const r = c.run([heavy]);
  assert.ok(r.ok);
  assert.ok(r.events[0].some(e => e.type === 'resource' && e.source === 'fixed:符法通玄，神鬼咸听' && e.amount === 25));
  assert.equal(c.observe().inputs.liberation, '飞雷诀·归一');
  assert.equal(c.observe().stamina, 0);
  assert.ok(c.run([liberation]).ok);
  assert.ok(!c.observe().states.includes('阴阳相生'));
  assert.equal(c.observe().inputs.liberation, '飞雷诀');
  const rejected = c.run([execute('飞雷诀·归一')]);
  assert.equal(rejected.ok, false);
});

test('技能与闪反后接普攻四；空中命中给一震；技能持续十跳可在后台结算', () => {
  const b = createBattle({ character, sequence: 0, stamina: 30 });
  assert.ok(b.run([skill]).ok);
  assert.deepEqual(queue(b), [0, 0, 0, 2]);
  assert.equal(b.observe().inputs.basicAttack, '普攻第四段');
  assert.ok(b.run([basic, { type: 'dodgeSuccess' }, basic]).ok);
  assert.equal(b.observe().inputs.basicAttack, '普攻第四段');
  assert.ok(b.run([basic, { type: 'input', input: 'jump' }, basic]).ok);
  assert.deepEqual(queue(b), [2, 2, 2, 2]);
  assert.ok(b.run([{ type: 'input', input: 'swapOut' }]).ok);
  for (let i = 0; i < 10; ++i) {
    const r = b.run([tick(skillTick)]);
    assert.ok(r.ok);
    assert.deepEqual(hitIds(r.events[0]), [1307005021]);
  }
  assert.equal(b.run([tick(skillTick)]).ok, false);
});

test('变奏附加4层、10秒限频；电磁独立跳伤；归一五链立即附加6层和12次法阵命中', () => {
  const b = createBattle({ character, sequence: 5, active: false, states: initial, passives, level: 90 });
  assert.ok(b.run([{ type: 'input', input: 'intro' }]).ok);
  assert.equal(b.observe().targetStacks?.电磁效应.stacks, 4);
  const first = b.run([tick(electro)]);
  assert.ok(first.ok);
  assert.ok(first.events[0].some(e => e.type === 'electroFlareDamage' && e.stacks === 4 && e.rageStacks === 0));
  assert.equal(b.observe().targetStacks?.电磁效应.stacks, 2);
  assert.ok(
    b.run([
      { type: 'input', input: 'swapOut' },
      { type: 'input', input: 'intro' },
    ]).ok,
  );
  assert.equal(b.observe().targetStacks?.电磁效应.stacks, 2);
  assert.ok(b.run([ready(passives[1]), { type: 'input', input: 'swapOut' }, { type: 'input', input: 'intro' }]).ok);
  assert.equal(b.observe().targetStacks?.电磁效应.stacks, 6);
  const r = b.run([liberation]);
  assert.ok(r.ok);
  assert.deepEqual(hitIds(r.events[0]), [1307019101]);
  assert.ok(r.events[0].some(e => e.type === 'hit' && e.modifiers.some(m => m.stat === 'critRate' && m.value === 0.2)));
  assert.equal(b.observe().targetStacks?.电磁爆发.stacks, 2);
  const pulse = b.run([tick(field)]);
  assert.ok(pulse.ok);
  assert.deepEqual(hitIds(pulse.events[0]), [1307019002]);
  assert.equal(b.observe().targetStacks?.电磁爆发.stacks, 4);
  const rage = b.run([tick(electro)]);
  assert.ok(rage.ok);
  assert.equal(b.observe().targetStacks?.电磁效应.stacks, 5);
  assert.equal(b.observe().targetStacks?.电磁爆发, undefined);
  const settled = settleCharacterDamage(character, rage.events);
  assert.equal(settled.unresolved[0].reason, 'missing_electro_rage_multiplier');
  for (let i = 0; i < 11; ++i) assert.ok(b.run([tick(field)]).ok);
  assert.equal(b.run([tick(field)]).ok, false);
  assert.ok(b.run([expire(field)]).ok);
  assert.equal(
    b.observe().states.some(s => s.startsWith('雷法')),
    false,
  );
  const c = createBattle({ character, sequence: 0, active: false, states: initial, passives: [] });
  assert.ok(c.run([{ type: 'input', input: 'intro' }, liberation]).ok);
  assert.equal(c.observe().targetStacks?.电磁效应, undefined);
});

test('队友变奏推进雷法且不叠加，普通切人不升级，延奏全伤加深及治疗跟随登场者', () => {
  for (const sequence of [0, 6]) {
    const t = createTeam([
      { character, sequence, states: initial },
      { character: 1107, sequence: 0 },
      { character: 1105, sequence: 0 },
    ]);
    assert.ok(t.act(liberation).ok);
    assert.ok(t.swap(1107, 'intro').ok);
    const first = t.act(skill);
    assert.ok(first.ok);
    assert.ok(
      first.events.some(
        e => e.type === 'hit' && e.modifiers.some(m => m.source === '雷法·两仪交泰' && m.value === 0.1),
      ),
    );
    assert.ok(t.tick(character, '役将驱邪治疗').ok);
    const pulse = t.trace.at(-1)?.events.find(e => e.type === 'healing');
    assert.ok(pulse?.type === 'healing' && pulse.recipient === 1107);
    assert.ok(t.swap(1105, 'normal').ok);
    const second = t.act(skill);
    assert.ok(second.ok);
    assert.ok(second.events.some(e => e.type === 'hit' && e.modifiers.some(m => m.source === '雷法·两仪交泰')));
    assert.ok(t.swap(1107, 'intro').ok);
    const upgraded = t.observe(character).buffs.filter(b => b.source.startsWith('雷法'));
    assert.deepEqual(
      upgraded.map(b => [b.source, b.value]),
      [['雷法·三才合一', sequence === 6 ? 0.5 : 0.25]],
    );
    assert.ok(t.tick(character, '役将驱邪治疗').ok);
    assert.ok(t.expire(character, field).ok);
    assert.equal(
      t.observe(character).buffs.some(b => b.source.startsWith('雷法')),
      false,
    );
    assert.ok(t.observe(character).buffs.some(b => b.source === '役将驱邪' && b.value === 0.15));
  }
});

test('第三链急救按低血触发，第四链治疗加成及固有低血加成生效', () => {
  const build = prepareTemplate(character);
  assert.ok(build);
  const party = createTeam([
    {
      character,
      sequence: 4,
      passives,
      states: initial,
      equipment: { sonata: 隐世回光(5) },
      healingStats: build.healingStats,
    },
    { character: 1107, sequence: 0, hp: { current: 4900, max: 10000 } },
    { character: 1105, sequence: 0, hp: { current: 8000, max: 10000 } },
  ]);
  assert.ok(party.act(liberation).ok);
  const heal = party.trace.flatMap(s => s.events).find(e => e.type === 'healing' && e.source === '召灵遣将，窥探天机');
  assert.ok(heal?.type === 'healing' && heal.recipients?.[0].character === 1107 && heal.lowBonus === 0.25);
  assert.ok(
    Math.abs(
      (heal.amount ?? 0) - (350 + build.healingStats.attack * 1.5) * (1 + build.healingStats.healingBonus + 0.2 + 0.25),
    ) < 1e-7,
  );
  assert.ok(party.observe(character).buffs.some(b => b.source === '隐世回光'));
  const b = createBattle({ character, sequence: 2, states: initial, hp: { current: 4900, max: 10000 } });
  const r = b.run([liberation]);
  assert.ok(r.ok && !r.events[0].some(e => e.type === 'healing'));
});

test('冷启动按鱼头心法从空卦打到飞雷诀·归一', async () => {
  const tool = combatTool(toolText('zh'));
  const r = await tool.execute({
    character,
    steps: [basic, basic, { type: 'input', input: 'jump' }, basic, heavy, skill, basic, heavy, liberation],
  });
  assert.ok(r.ok);
  assert.deepEqual(
    r.trace.filter(s => s.type === 'cast').map(s => s.action),
    [
      '普攻第一段',
      '普攻第二段',
      '起跳',
      '空中攻击',
      '重击·山雷颐',
      '遁影牵雷',
      '普攻第四段',
      '重击·震为雷',
      '飞雷诀·归一',
    ],
  );
  assert.ok(r.state.states.includes(field));
});

test('公开工具默认面板、声骸伤害、电磁周期、估测和失败动作', async () => {
  const tool = combatTool(toolText('zh'));
  const initialResult = await tool.execute({ character });
  assert.equal(initialResult.build?.source, 'template');
  const build = prepareTemplate(character);
  assert.ok(build);
  assert.deepEqual(build.panel.sets, { 7: 5 });
  assert.equal(build.weapon?.id, 21050024);
  // 奇幻变奏仅回复协奏，面板仍明确列出未模拟的武器被动。
  assert.deepEqual(build.panel.excluded, ['weapon_conditional']);
  assert.equal(build.equipment.echo?.id, 6000060);
  assert.deepEqual(build.panel.leadBonuses, []);
  assert.equal(build.panel.contributions.filter(c => c.source.startsWith('echo:')).length, 24);
  const slots = templateCharacter(character)?.echoes.items;
  assert.deepEqual(
    slots?.map(item => [item.cost, ...item.mainStats.map(stat => stat.value)]),
    [
      [4, '26%', '150'],
      [3, '32%', '100'],
      [3, '32%', '100'],
      [1, '18%', '2280'],
      [1, '18%', '2280'],
    ],
  );
  assert.deepEqual(
    slots?.map(item => item.subStats.map(stat => stat.value)),
    [
      ['8.1%', '16.2%'],
      ['8.1%', '16.2%', '9.2%'],
      ['8.1%', '16.2%', '9.2%'],
      ['8.1%', '16.2%', '8.6%'],
      ['8.1%', '16.2%', '8.6%'],
    ],
  );
  assert.equal(build.panel.stats.治疗效果加成, 48);
  assert.equal(build.panel.stats.共鸣效率, 234.2);
  const r = await tool.execute({
    character,
    active: false,
    resources: mixedAndSame,
    steps: [
      { type: 'input', input: 'intro' },
      tick(electro),
      heavy,
      heavy,
      liberation,
      tick(field),
      execute('无归的谬误'),
    ],
  });
  assert.ok(r.ok);
  assert.ok(Math.abs((r.damage?.totalExpected ?? 0) - 12672.687752872136) < 1e-6);
  assert.ok(r.damage?.hits.some(h => h.event.action === field));
  const echoHit = r.damage?.hits.find(h => h.event.action === '无归的谬误');
  assert.equal(echoHit?.input.attribute, build.panel.stats.生命);
  assert.equal(echoHit?.input.multiplier, 0.1585);
  assert.equal(echoHit?.input.resistance, 0.1);
  assert.ok(r.trace.some(s => s.effects.some(h => h.type === 'electroFlareDamage')));
  assert.equal(Math.round(r.damage?.additional.find(h => h.event.type === 'electroFlareDamage')?.expected ?? 0), 2778);
  assert.ok(
    r.damage?.additional.some(
      h => h.event.type === 'electroFlareDamage' && h.confidence === 'estimated' && h.expected > 0,
    ),
  );
  const rejected = await tool.execute({ character, steps: [execute('飞雷诀·归一')] });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.failure?.reason.type, 'replaced');
  assert.equal(rejected.state.resources.resonance.value, 0);
  assert.ok(r.trace[0].effects.some(e => e.type === 'buff' && e.source === '隐世回光'));
  const noTick = await tool.execute({ character, steps: [tick(field)] });
  assert.equal(noTick.ok, false);
});
