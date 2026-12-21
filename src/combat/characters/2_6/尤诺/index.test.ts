import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, type BattleOptions, type BattleEvent, type Input } from '../../../index.ts';
import { battleTarget, templateCharacter } from '../../../builds/templates.ts';
import { prepareCombatant } from '../../../builds/combatant.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { rates, hitEnergy } from './data.ts';
import { 万物持存的注释 } from '../../../weapons/臂铠/万物持存的注释/index.ts';
import { 海之女 } from '../../../echoes/海之女/index.ts';

const character = 1410;
const passives = ['盈昇', '新衍'];
const b = (options: Partial<BattleOptions> = {}) => createBattle({ character, passives, ...options });
const input = (input: Input) => ({ type: 'input' as const, input });
const execute = (action: string) => ({ type: 'execute' as const, action });
const ready = (group: string) => ({ type: 'cooldownReady' as const, group });
const expire = (state: string) => ({ type: 'stateExpired' as const, state });
const tick = (state: string) => ({ type: 'periodicTick' as const, state });
const basic = input('basicAttack'),
  heavy = input('heavyAttack'),
  skill = input('resonanceSkill'),
  jump = input('jump'),
  burst = input('liberation');
const perfect = execute('重击·至臻的完满'),
  start = execute('重击·至臻的完满·起手');
const newMoon = ['月相流转', '月相流转·新月', '空中'];
const blessing = '苍白死光的祝颂',
  interval = `${blessing}·触发间隔`;
const hits = (events: readonly BattleEvent[]) => events.filter(e => e.type === 'hit');
const mod = (
  event: { modifiers: readonly { source: string; stat: string; value: number }[] },
  source: string,
  stat: string,
) => event.modifiers.find(m => m.source === source && m.stat === stat)?.value;
const near = (a: number | undefined, v: number) => assert.ok(a !== undefined && Math.abs(a - v) < 1e-8, `${a} != ${v}`);
function run(battle: ReturnType<typeof b>, steps: Parameters<ReturnType<typeof b>['run']>[0]) {
  const r = battle.run(steps);
  assert.ok(r.ok, JSON.stringify(r));
  return r.events;
}
function build() {
  const template = templateCharacter(character);
  assert.ok(template);
  return prepareCombatant(template, battleTarget(character));
}

test('公开默认模板、逐槽属性、首位去重、伤害与估测目录', async () => {
  const tool = combatTool(toolText('zh'));
  const q = await tool.execute({ character });
  assert.equal(q.build?.source, 'template');
  assert.deepEqual(q.build?.passives, passives);
  assert.deepEqual(q.build?.panel.gaps, []);
  assert.deepEqual(q.build?.panel.excluded, []);
  assert.deepEqual(q.build?.weapon, { id: 21040046, level: 90, breach: 6, rank: 1 });
  assert.deepEqual(
    q.build?.slots?.map(s => [s.cost, s.sonata?.id, ...s.mainStats.map(x => x.value)]),
    [
      [4, 20, '44%', '150'],
      [3, 20, '30%', '100'],
      [3, 20, '30%', '100'],
      [1, 4, '18%', '2280'],
      [1, 4, '18%', '2280'],
    ],
  );
  assert.deepEqual(
    q.build?.slots?.map(s => s.subStats.map(x => x.value)),
    [
      ['8.1%', '16.2%'],
      ['8.1%', '16.2%', '8.6%'],
      ['8.1%', '16.2%', '8.6%'],
      ['8.1%', '16.2%', '8.6%'],
      ['8.1%', '16.2%', '8.6%'],
    ],
  );
  near(q.build?.setup.aeroBonus, 0.7);
  near(q.build?.setup.typeBonus?.liberation, 0.172);
  assert.deepEqual(q.build?.panel.leadBonuses, [
    { stat: '气动伤害加成', value: 12 },
    { stat: '共鸣解放伤害加成', value: 12 },
  ]);
  assert.ok(q.catalog?.some(e => e.resource === '灵性' && e.action === '月环·普攻第二段'));
  const r = await tool.execute({
    character,
    steps: [skill, skill, basic, basic, basic, burst, jump, skill, skill, basic, basic, basic, perfect],
  });
  assert.ok(r.ok, JSON.stringify(r.failure));
  assert.equal(r.damage?.unresolved.length, 0);
  assert.equal(r.state.resources.灵性.value, 0);
  assert.equal(r.state.resources.灵性.confidence, 'confirmed');
  assert.ok(r.estimates.some(e => e.resource === '灵性'));
  assert.ok(r.damage?.hits.every(h => h.damage.expected > 0));
  assert.ok(
    r.trace.some(step => step.effects?.some(e => e.type === 'healing' && e.amount !== undefined && e.amount > 0)),
  );
  near(r.damage?.hits[0].input.multiplier, rates[2][1410201001][9] / 10000);
  const blocked = await tool.execute({ character, steps: [skill, skill, skill] });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.state.resources.灵性.value, 25);
  assert.equal(blocked.damage?.hits.length, 11);
  const compare = await tool.execute({
    character,
    compareEcho: { slot: 2, mainStat: '攻击' },
    steps: [burst, jump, basic],
  });
  assert.ok(compare.ok);
  assert.ok(compare.comparison);
  const handover = await tool.execute({ character, steps: [start, execute('晦渡为明'), tick('至臻的完满待命中')] });
  assert.ok(handover.ok);
  assert.equal(handover.damage?.unresolved.length, 0);
  assert.deepEqual(
    handover.damage?.hits.map(h => h.event.type),
    ['outroHit', 'hit'],
  );
  const invalid = await tool.execute({ character, steps: [execute('越限的弦引')] });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.state.resources.越限的弦引次数.value, 2);
});

test('月环、月弓输入、逐击回复、落地、闪反以及共享冷却和充能', () => {
  const battle = b({ stamina: 150 });
  const initial = run(battle, [basic, heavy, basic]);
  assert.deepEqual(
    initial.map(e => hits(e).length),
    [1, 3, 3],
  );
  assert.equal(battle.observe().resources.灵性.value, 0);
  assert.equal(battle.observe().inputs.resonanceSkill, '告终的喧响');
  const e = run(battle, [skill]);
  assert.equal(hits(e[0])[0].damageType, 'resonanceSkill');
  assert.equal(battle.observe().resources.灵性.value, 25);
  assert.equal(battle.observe().inputs.resonanceSkill, '未终的喧响');
  assert.equal(battle.run([skill]).ok, false);
  run(battle, [basic, basic, basic, ready('告终与未终的喧响'), skill]);
  assert.equal(battle.observe().resources.灵性.value, 85);
  assert.equal(battle.observe().resources.灵性.confidence, 'estimated');
  run(battle, [burst]);
  assert.equal(battle.observe().resources.灵性.value, 100);
  assert.equal(battle.observe().resources.灵性.confidence, 'confirmed');
  const j = run(battle, [jump]);
  assert.equal(hits(j[0])[0].damageType, 'liberation');
  assert.equal(battle.observe().stamina, 125);
  const es = run(battle, [skill, skill, basic, basic, basic]);
  assert.deepEqual(
    es.map(e => hits(e).map(h => h.damageId)),
    [
      [1410204011, 1410204012],
      [1410204011, 1410204012],
      [1410101011],
      [1410102011, 1410102011, 1410102011],
      [1410103011, 1410103012],
    ],
  );
  assert.ok(es.every(e => e.some(x => x.type === 'healing' && x.target === 'team')));
  assert.equal(battle.observe().resources.灵性.value, 0);
  assert.equal(battle.observe().resources.越限的弦引次数.value, 0);
  const before = battle.observe();
  assert.equal(battle.run([skill]).ok, false);
  assert.deepEqual(battle.observe(), before);
  const empty = run(battle, [ready('越限的弦引'), skill])[1];
  assert.deepEqual(
    hits(empty).map(e => e.damageId),
    [1410204021, 1410204022],
  );
  assert.ok(!empty.some(e => e.type === 'healing'));
  const back = run(battle, [jump]);
  assert.equal(hits(back[0]).length, 4);
  assert.ok(battle.observe().states.includes('月相流转·弦月'));
  run(battle, [{ type: 'dodgeSuccess' }, basic]);
  assert.equal(battle.observe().inputs.basicAttack, '月环·普攻第三段');
  run(battle, [expire('月相流转'), jump]);
  const plunge = run(battle, [basic]);
  assert.deepEqual(
    hits(plunge[0]).map(h => h.damageId),
    [1410100001, 1410100002],
  );
  assert.ok(!plunge[0].some(e => e.type === 'shield'));
  assert.equal(battle.observe().stamina, 70);
});

test('不足灵性仍用整招强化倍率、空资源普通倍率及回能一致', () => {
  const a = b({ states: newMoon, resources: { 灵性: 1 } });
  const e = run(a, [skill])[0];
  assert.equal(hits(e)[0].node, 7);
  const spend = e.find(e => e.type === 'resource' && e.resource === '灵性' && e.kind === 'cost');
  assert.ok(spend?.type === 'resource');
  assert.equal(spend.nominal, 25);
  assert.equal(spend.amount, -1);
  assert.equal(a.observe().resources.灵性.value, 0);
  const c = b({ states: newMoon });
  const f = run(c, [skill])[0];
  assert.equal(hits(f)[0].node, 2);
  assert.equal(c.observe().resources.resonance.value, a.observe().resources.resonance.value);
  assert.equal(hitEnergy[1410204011], hitEnergy[1410204021]);
  assert.ok(!f.some(e => e.type === 'healing'));
  assert.equal(b({ states: newMoon, stamina: 24 }).run([jump]).ok, false);
  assert.throws(() => b({ states: ['月相流转·新月'] }), RangeError);
  assert.equal(b({ states: newMoon }).run([expire('月相流转·新月')]).ok, false);
});

test('固有技能、各链的增益范围、六链重置全部充能、四链独立护盾', () => {
  const a = b({ active: false, sequence: 2 });
  const intro = run(a, [input('intro')])[0];
  near(mod(hits(intro)[0], blessing, 'amplification'), 0.2);
  const r = run(a, [burst])[0];
  near(mod(hits(r)[0], blessing, 'amplification'), 0.8);
  near(mod(hits(r)[0], '圆与缺，皆替金枝镀色', 'attackPercent'), 0.4);
  assert.ok(
    !b({ passives: [] })
      .run([basic])
      .events[0].some(e => e.type === 'shield'),
  );
  for (const sequence of [0, 3, 5, 6]) {
    const c = b({ sequence, states: newMoon, resources: { 灵性: 100 } });
    const es = run(c, [basic, skill, basic]);
    assert.equal(hits(es[2])[0].action, sequence >= 3 ? '月弓·普攻第二段' : '月弓·普攻第一段');
    if (sequence >= 3) near(mod(hits(es[1])[0], '我痛饮他者的遗忘', 'amplification'), 0.65);
    if (sequence >= 5) near(mod(hits(es[0])[0], '万千次虚掷的注视', 'liberationBonus'), 0.2);
    run(c, [skill]);
    assert.equal(c.observe().resources.越限的弦引次数.value, 0);
    const p = run(c, [perfect])[0];
    assert.equal(hits(p)[0].damageId, sequence === 6 ? 1410205003 : 1410205002);
    assert.equal(c.observe().resources.越限的弦引次数.value, sequence === 6 ? 2 : 0);
    assert.equal(c.observe().states.includes('月相流转·新月'), sequence === 6);
    if (sequence === 6) assert.equal(c.observe().resources.灵性.value, 100);
    assert.equal(
      p.some(x => x.type === 'shield' && x.source === '任雨季栖息于眼眸'),
      sequence >= 4,
    );
  }
});

test('满月立即治疗、后续五跳、有领域冷却时仍可满协奏重击', () => {
  const a = b({ stamina: 20 });
  const first = run(a, [perfect])[0];
  assert.equal(first.filter(e => e.type === 'healing').length, 2);
  assert.equal(a.observe().stamina, 40);
  for (let i = 0; i < 5; i++) run(a, [tick('满月领域·周期治疗')]);
  assert.equal(a.observe().stamina, 140);
  assert.equal(a.run([tick('满月领域·周期治疗')]).ok, false);
  const second = run(a, [perfect])[0];
  assert.equal(second.filter(e => e.type === 'healing').length, 1);
  assert.equal(a.observe().stamina, 140);
  run(a, [ready('满月领域'), perfect]);
  assert.equal(a.observe().periodicHealing?.[0].remaining, 5);
});

test('真实队伍在领域内获盾、重击加深交接、独立周期、延奏不中断完满伤害', () => {
  const t = createTeam([
    { character, sequence: 4, passives, stamina: 40 },
    {
      character: 1306,
      passives: ['荣誉的加护', '炽盛决意'],
      states: ['王之界域'],
      stamina: 50,
      resources: { 战势: 100 },
    },
    { character: 1503 },
  ]);
  const p = t.act(start);
  assert.ok(p.ok);
  assert.equal(p.events.filter(e => e.type === 'healing').length, 2);
  assert.equal(p.events.filter(e => e.type === 'hit').length, 0);
  const shields = t.trace
    .flatMap(s => s.events)
    .filter(e => e.type === 'shield')
    .filter(e => e.source === '任雨季栖息于眼眸');
  assert.deepEqual(shields.map(e => e.recipient).sort(), [1306, 1410, 1503]);
  const intro = t.swap(1306, 'intro');
  assert.ok(intro.ok);
  const first = hits(intro.events)[0];
  near(mod(first, blessing, 'amplification'), 0.04);
  assert.equal(mod(first, '晦渡为明', 'amplification'), undefined);
  const pending = t.tick(character, '至臻的完满待命中');
  assert.ok(pending.ok);
  assert.equal(hits(pending.events)[0].damageId, 1410205002);
  assert.equal(t.tick(character, '至臻的完满待命中').ok, false);
  const h = t.act(heavy);
  assert.ok(h.ok);
  near(mod(hits(h.events)[0], '晦渡为明', 'amplification'), 0.5);
  near(mod(hits(h.events)[0], blessing, 'amplification'), 0.04);
  assert.ok(t.ready(1306, interval).ok);
  assert.ok(t.ready(1306, '荣誉的加护').ok);
  const next = t.act(basic);
  assert.ok(next.ok);
  near(mod(hits(next.events)[0], blessing, 'amplification'), 0.04);
  const after = t.act(basic);
  assert.ok(after.ok);
  near(mod(hits(after.events)[0], blessing, 'amplification'), 0.08);
  for (let i = 2; i < 10; i++) {
    assert.ok(t.ready(1306, interval).ok);
    assert.ok(t.ready(1306, '荣誉的加护').ok);
    assert.ok(t.act(basic).ok);
  }
  const capped = t.act(basic);
  assert.ok(capped.ok);
  near(mod(hits(capped.events)[0], blessing, 'amplification'), 0.8);
  assert.ok(t.ready(1306, interval).ok);
  assert.ok(t.ready(1306, '荣誉的加护').ok);
  assert.ok(t.act(basic).ok);
  assert.equal(t.observe(1306).buffs.find(e => e.source === blessing)?.stacks, 10);
  const stamina = t.observe(1306).stamina;
  const pulse = t.tick(character, '满月领域·周期治疗');
  assert.ok(pulse.ok);
  assert.ok(pulse.events.some(e => e.type === 'healing' && e.recipient === 1306));
  assert.ok(stamina !== undefined);
  assert.equal(t.observe(1306).stamina, stamina + 20);
  const energy = t.observe(character).resources.resonance.value;
  assert.ok(t.tick(character, '满月领域·周期回能').ok);
  near(t.observe(character).resources.resonance.value, energy + 1);
  assert.ok(t.swap(1503, 'normal').ok);
  assert.ok(t.swap(1306, 'normal').ok);
  assert.ok(!t.observe(1306).buffs.some(e => e.source === blessing && (e.stacks ?? 0) > 1));
  assert.ok(t.expire(character, '满月领域').ok);
  assert.equal(t.tick(character, '满月领域·周期治疗').ok, false);
  assert.equal(t.tick(character, '满月领域·周期回能').ok, false);
});

test('专武五精炼、变奏满层窗口独立到期，冠套与海之女充能及命中', () => {
  for (let rank = 1; rank <= 5; rank++) {
    const template = templateCharacter(character);
    assert.ok(template?.weapon);
    template.weapon.resonanceLevel = rank;
    const gear = prepareCombatant(template, battleTarget(character));
    assert.deepEqual(gear.equipment.weapon, 万物持存的注释(rank));
    assert.deepEqual(gear.equipment.echo, 海之女(5));
    const a = b({ active: false, equipment: gear.equipment });
    const intro = run(a, [input('intro')])[0];
    assert.ok(intro.some(e => e.type === 'shield'));
    const fire = run(a, [burst])[0];
    const rate = [0.072, 0.084, 0.096, 0.108, 0.12][rank - 1];
    near(mod(hits(fire)[0], '万物持存的注释', 'defenseIgnore'), rate * 5);
    run(a, [expire('万物持存的注释·变奏满层'), jump]);
    const arrow = run(a, [basic])[0];
    near(mod(hits(arrow)[0], '万物持存的注释', 'defenseIgnore'), rate);
    near(mod(hits(arrow)[0], '荣斗铸锋之冠', 'attackPercent'), 0.06);
    run(a, [ready('万物持存的注释·护盾'), ready('荣斗铸锋之冠')]);
    const arrow2 = run(a, [basic])[0];
    near(mod(hits(arrow2)[0], '万物持存的注释', 'defenseIgnore'), rate * 2);
    near(mod(hits(arrow2)[0], '荣斗铸锋之冠', 'attackPercent'), 0.12);
  }
  const c = b({ equipment: build().equipment });
  const echo = run(c, [execute('海之女')])[0];
  assert.deepEqual(
    echo.filter(e => e.type === 'echoHit').map(e => e.damageId),
    [...Array(10).fill(28003201), 28003202],
  );
  assert.equal(c.execute('海之女').ok, false);
  run(c, [ready('海之女'), execute('海之女')]);
});
