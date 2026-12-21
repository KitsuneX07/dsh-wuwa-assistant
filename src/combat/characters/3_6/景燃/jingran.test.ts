import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, createTeam, prepareTemplate, 千般渡 } from '../../../index.ts';
import { templateCharacter } from '../../../builds/templates.ts';
import type { BattleEvent, BattleOptions, Command, Input } from '../../../engine/model.ts';
import { startBattle } from '../../../engine/battle.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';
import { jingran } from './index.ts';
import { rates, lifeRate } from './data.ts';
import { 冥途夜行之灯 } from '../../../sonatas/冥途夜行之灯/index.ts';
import { 万囮牢朽躯 } from '../../../echoes/万囮牢·朽躯/index.ts';

const input = (input: Input): Command => ({ type: 'input', input });
const execute = (action: string): Command => ({ type: 'execute', action });
const ready = (group: string): Command => ({ type: 'cooldownReady', group });
const expire = (state: string): Command => ({ type: 'stateExpired', state });
const enter = { type: 'combatState', inCombat: true } as const;
const leave = { type: 'combatState', inCombat: false } as const;
const basic = input('basicAttack'),
  heavy = input('heavyAttack'),
  skill = input('resonanceSkill'),
  ult = input('liberation');
const passives = jingran.passives;
const hp = { current: 50000, max: 50000 };
const battle = (options: Partial<BattleOptions> = {}) =>
  startBattle(jingran, { character: 1212, passives, hp, ...options });
const hits = (events: BattleEvent[]) => events.filter(e => e.type === 'hit');
function run(b: ReturnType<typeof startBattle>, ...commands: Command[]) {
  const r = b.run(commands);
  assert.ok(r.ok, JSON.stringify(r));
  return r.events.flat();
}
const v = (b: ReturnType<typeof startBattle>, r: string) => b.observe().resources[r].value;
const near = (actual: number | null | undefined, expected: number) =>
  assert.ok(actual != null && Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
const modifier = (hit: ReturnType<typeof hits>[number], source: string, stat: string) =>
  hit.modifiers.find(m => m.source === source && m.stat === stat)?.value;

test('抱阳、负阴战内切换，普攻/闪反回路及破秽的空中、离场、到期条件', () => {
  const b = battle({ stamina: 100 });
  assert.equal(b.observe().inputs.basicAttack, '普攻·灭煞第1段');
  const before = b.observe();
  assert.ok(!b.run([execute('重击·踏罡')]).ok);
  assert.deepEqual(b.observe(), before);
  const normal = run(b, basic, basic, basic, basic);
  assert.equal(hits(normal).length, 10);
  assert.equal(v(b, '炁'), 100);
  run(b, skill);
  assert.equal(b.observe().inputs.basicAttack, '往生送');
  run(b, input('land'));
  assert.equal(b.observe().inputs.basicAttack, '普攻·灭煞第1段');
  assert.ok(!b.run([execute('往生送')]).ok);
  run(b, input('jump'));
  assert.equal(b.observe().inputs.basicAttack, '往生送');
  run(b, basic);
  assert.equal(v(b, '炁'), 200);
  assert.equal(b.observe().inputs.basicAttack, '普攻·灭煞第2段');
  run(b, { type: 'dodgeSuccess' }, basic);
  assert.equal(v(b, '炁'), 300);
  const slash = run(b, heavy);
  assert.equal(hits(slash).length, 4);
  assert.ok(b.observe().states.includes('负阴'));
  assert.equal(b.observe().inputs.resonanceSkill, '阴蚀骨');
  run(b, skill, basic);
  assert.equal(v(b, '炁'), 100);
  assert.equal(b.observe().inputs.basicAttack, '普攻·摄召第2段');
  run(b, ready('阴蚀骨'), skill, expire('破秽'));
  assert.equal(b.observe().inputs.basicAttack, '空中攻击');
  run(b, basic);
  assert.equal(b.observe().stamina, 70);
  run(b, ready('阴蚀骨'), skill, input('swapOut'), input('swapIn'), input('jump'));
  assert.ok(!b.observe().states.includes('破秽'));
  assert.equal(b.observe().inputs.basicAttack, '空中攻击');
  const airYin = battle({ resources: { 炁: 300 }, states: ['负阴', '景燃空中'] });
  assert.ok(!airYin.run([execute('重击·劫魄')]).ok);
  const airYang = battle({ resources: { 炁: 300 }, states: ['破秽', '景燃空中'] });
  run(airYang, heavy);
  assert.ok(!airYang.observe().states.includes('破秽'));
  assert.equal(airYang.observe().inputs.basicAttack, '普攻·摄召第2段');
  assert.throws(() => battle({ resonanceMode: '负阴' }), /invalid_resonance_mode/);
  assert.ok(!b.run([execute('抱阳')]).ok);
});

test('解放首轮压血、炁返还、命火逐击倍率及荧惑独立追加', () => {
  const b = battle({ resources: { 炁: 100 } });
  const liberation = run(b, ult);
  assert.equal(hits(liberation).length, 8);
  const hpIndex = liberation.findIndex(e => e.type === 'hpChange');
  const lastHit = hits(liberation).at(-1);
  assert.ok(lastHit);
  assert.ok(hpIndex > liberation.findIndex(e => e.type === 'hit') && hpIndex < liberation.lastIndexOf(lastHit));
  assert.equal(b.observe().hp?.current, 25000);
  assert.equal(v(b, '炁'), 300);
  assert.equal(v(b, '命火'), 100);
  assert.equal(v(b, '行途'), 3);
  for (let i = 0; i < 4; i++) {
    const e = run(b, heavy);
    const primary = hits(e).filter(h => h.action.startsWith('重击'));
    const ghosts = hits(e).filter(h => h.action === '魑魅魍魉');
    assert.equal(ghosts.length, 1);
    assert.equal(hits(e).at(-1), ghosts[0]);
    assert.equal(primary.length, i % 2 === 0 ? 4 : 6);
    near(primary[0].rateBonusByLevel?.[9], (i % 2 === 0 ? lifeRate.踏罡[9][0] : lifeRate.劫魄[9][0]) * 25);
    assert.equal(v(b, '命火'), 75 - i * 25);
    assert.equal(v(b, '炁'), i < 3 ? 200 : 0);
    assert.equal(v(b, '行途'), Math.max(2 - i, 0));
    if (i < 2) run(b, skill, basic);
    else if (i === 2) run(b, basic, basic, basic);
  }
  run(b, expire('荧惑'));
  assert.equal(v(b, '命火'), 0);
  const low = battle({ hp: { current: 20000, max: 50000 }, resources: { 炁: 100 } });
  assert.ok(!run(low, ult).some(e => e.type === 'hpChange'));
  assert.equal(low.observe().hp?.current, 20000);
  run(low, expire('荧惑'), expire('行途'), heavy);
  assert.equal(v(low, '命火'), 0);
  assert.equal(v(low, '炁'), 0);
  assert.ok(!low.observe().states.includes('荧惑'));
  const zero = battle({ hp: { current: 25000, max: 25000 }, resources: { 炁: 100 } });
  run(zero, ult);
  assert.ok(hits(run(zero, heavy)).every(h => !h.rateBonusByLevel?.some(n => n !== 0)));
});

test('入战、尤诺实际获盾、敛神独立和变奏转换，普通切出清理且下一轮保留鬼护', () => {
  const t = createTeam([{ character: 1212 }, { character: 1410 }, { character: 1505 }]);
  assert.ok(t.act(enter).ok);
  assert.equal(t.observe(1212).resources.鬼护.value, 25);
  assert.ok(t.observe(1212).states.includes('敛神'));
  assert.ok(t.swap(1410, 'normal').ok);
  assert.ok(t.act(basic).ok);
  assert.equal(t.observe(1212).resources.鬼护.value, 42);
  assert.ok(!t.observe(1212).states.includes('敛神'));
  const first = t.trace
    .flatMap(s => s.events)
    .filter(e => e.type === 'resource' && e.resource === '鬼护' && e.origin === 1410);
  assert.deepEqual(
    first.map(e => (e.type === 'resource' ? e.amount : undefined)),
    [2, 15],
  );
  assert.ok(t.act(basic).ok);
  assert.equal(t.observe(1212).resources.鬼护.value, 42);
  assert.ok(t.ready(1212, '鬼护·队友获盾').ok);
  assert.ok(t.act(basic).ok);
  assert.equal(t.observe(1212).resources.鬼护.value, 44);
  assert.ok(t.swap(1212, 'intro').ok);
  assert.equal(t.observe(1212).resources.祸兮福兮.value, 44);
  assert.equal(t.observe(1212).resources.鬼护.value, 1);
  const intro = hits(t.trace.flatMap(s => s.events)).find(h => h.action === '挑灯问冢');
  assert.ok(intro);
  const maxHp = prepareTemplate(1212)?.setup.maxHp;
  assert.ok(maxHp);
  near(modifier(intro, '祸兮福兮', 'fusionBonus'), 44 * maxHp * 0.0000005);
  assert.ok(t.swap(1505, 'normal').ok);
  assert.equal(t.observe(1212).resources.祸兮福兮.value, 0);
  assert.equal(t.observe(1212).resources.鬼护.value, 1);
  assert.ok(!t.observe(1212).states.includes('敛神'));
  assert.ok(t.swap(1212, 'normal').ok);
  assert.ok(t.swap(1410, 'intro').ok);
  assert.ok(!t.observe(1212).states.includes('敛神'));
  assert.ok(t.observe(1212).resources.鬼护.value >= 16);
});

test('画地与荧惑实际双盾、鬼护自身间隔及冷却内敛神独立消耗', () => {
  const b = battle({ states: ['画地', '荧惑'], resources: { 鬼护: 49 } });
  const e = run(b, basic);
  const shields = e.filter(e => e.type === 'shield');
  assert.deepEqual(
    shields.map(e => [e.source, e.amount]),
    [
      ['画地', 1500],
      ['荧惑', 750],
    ],
  );
  assert.equal(v(b, '鬼护'), 50);
  assert.ok(!run(b, basic).some(e => e.type === 'shield'));
  run(b, ready('画地·护盾'), ready('荧惑·护盾'), ready('鬼护·本人获盾'));
  assert.equal(run(b, basic).filter(e => e.type === 'shield').length, 2);
  const t = createTeam([
    { character: 1410 },
    { character: 1212, states: ['敛神'], cooldowns: ['鬼护·队友获盾'], resources: { 鬼护: 25 } },
    { character: 1505 },
  ]);
  assert.ok(t.act(basic).ok);
  assert.equal(t.observe(1212).resources.鬼护.value, 40);
  assert.ok(!t.observe(1212).states.includes('敛神'));
  const locked = battle({ passives: [] });
  run(locked, enter, skill);
  assert.equal(v(locked, '鬼护'), 0);
  assert.ok(!locked.observe().states.includes('画地'));
});

test('一二三链倍率和通幽、四链队伍、五链实际获盾及六链追加次数', () => {
  const b = battle({ sequence: 1 });
  assert.equal(hits(run(b, skill))[0].damageId, 12120301018);
  assert.equal(hits(run(b, basic))[0].damageId, 12120401018);
  const c = battle({ sequence: 3 });
  run(c, enter);
  assert.equal(v(c, '炁'), 300);
  const through = hits(run(c, heavy));
  assert.equal(through[0].damageId, 12120601018);
  near(modifier(through[0], '孤灯踩影，有迹山河', 'amplification'), 1.8);
  assert.ok(v(c, 'resonance') >= 31.25);
  assert.equal(v(c, '鬼护'), 30);
  run(c, ult);
  const r = hits(run(c, skill, basic, basic, basic, basic, heavy)).find(e => e.action === '重击·劫魄');
  assert.ok(r);
  near(modifier(r, '阴阳交错', 'attackFlat'), 2500);
  near(r.rateBonusByLevel?.[9], lifeRate.劫魄[9][0] * 25 * 1.46);
  run(c, leave, enter);
  assert.ok(!c.observe().states.includes('通幽'));
  const t = createTeam([{ character: 1410 }, { character: 1212, sequence: 4 }, { character: 1505 }]);
  assert.ok(t.act(basic).ok);
  const last = hits(t.trace.flatMap(s => s.events)).at(-1);
  assert.ok(last);
  near(modifier(last, '虚实莫辨，人鬼无间', 'damageBonus'), 0.2);
  const fifth = battle({ sequence: 5 });
  assert.equal(run(fifth, { type: 'lethalHit', remainingHp: 1 }).filter(e => e.type === 'shield')[0]?.amount, 25000);
  assert.equal(v(fifth, '鬼护'), 1);
  assert.ok(!fifth.run([{ type: 'lethalHit', remainingHp: 1 }]).ok);
  const sixth = battle({ sequence: 6, resources: { 炁: 100 } });
  run(sixth, ult);
  for (let i = 0; i < 8; i++) {
    if (i > 0) run(sixth, ready('万鬼同行·间隔'));
    const damage = hits(run(sixth, basic));
    assert.equal(damage.filter(h => h.action === '万鬼同行').length, 1);
    near(
      modifier(damage[0], '恩仇了了，后文有期', 'vulnerability') ?? (damage[0].damageType === 'heavy' ? undefined : 0),
      damage[0].damageType === 'heavy' ? 0.4 : 0,
    );
  }
  assert.equal(v(sixth, '万鬼同行剩余次数'), 0);
  run(sixth, ready('万鬼同行·间隔'));
  const lastGhost = hits(run(sixth, heavy));
  assert.equal(lastGhost.filter(e => e.action === '万鬼同行').length, 0);
  assert.equal(lastGhost.filter(e => e.action === '魑魅魍魉')[0]?.damageId, 12120801028);
  run(sixth, expire('荧惑'));
  assert.ok(!sixth.observe().states.includes('万鬼同行'));
});

test('默认模板及公开工具单人回放、逐击值与装备触发及失败场景', async () => {
  const tool = combatTool(toolText('zh'));
  const initial = await tool.execute({ character: 1212 });
  assert.equal(initial.build?.source, 'template');
  const p = prepareTemplate(1212);
  assert.ok(p);
  assert.deepEqual(p.panel.sets, { 35: 5 });
  assert.deepEqual(
    templateCharacter(1212)?.echoes.items.map(e => e.cost),
    [4, 4, 1, 1, 1],
  );
  assert.equal(p.panel.stats.生命, 48971);
  assert.equal(p.panel.stats.防御, 0);
  assert.equal(p.panel.stats.热熔伤害加成, 12);
  assert.equal(p.panel.contributions.filter(c => c.source.startsWith('echo:')).length, 23);
  const r = await tool.execute({ character: 1212, active: false, steps: [enter, input('intro'), ult, heavy] });
  assert.ok(r.ok, JSON.stringify(r.failure));
  near(r.damage?.totalExpected, 157583.66468267122);
  const primary = r.damage?.hits.find(h => h.event.action === '重击·踏罡');
  assert.ok(primary);
  assert.equal(primary.input.defenseIgnore, 0.3);
  assert.equal(primary.event.modifiers.filter(m => m.source === '万囮牢·朽躯' && m.stat === 'fusionBonus').length, 1);
  const absent = await tool.execute({ character: 1212, steps: [execute('往生送')] });
  assert.equal(absent.ok, false);
  assert.ok(!absent.damage?.totalExpected);
  const echo = await tool.execute({ character: 1212, steps: [execute('万囮牢·朽躯')] });
  assert.ok(echo.ok);
  assert.equal(echo.damage?.hits.length, 20);
  near(echo.damage?.totalExpected, 17000.59457120568);
  const echoHit = echo.damage?.hits[0]?.event;
  assert.ok(echoHit?.type === 'echoHit');
  assert.equal(echoHit.attribute, 'maxHp');
  const raw = await tool.execute({ character: 1212, sequence: 0, hp, steps: [enter, ult] });
  assert.ok(raw.ok);
  assert.equal(raw.state.hp?.current, 25000);
  for (let rank = 1; rank <= 5; rank++) {
    const effects = 千般渡(rank).effects;
    assert.ok(effects);
    near(effects[0].value, [0.04, 0.05, 0.06, 0.07, 0.08][rank - 1]);
    near(effects[1].value, [0.15, 0.175, 0.2, 0.225, 0.25][rank - 1]);
  }
  assert.equal(冥途夜行之灯(4), undefined);
  assert.equal(万囮牢朽躯(1).multiplier, 0.0567);
  assert.equal(万囮牢朽躯(5).additionalHits.length, 19);
  for (const action of jingran.actions)
    if (action.damageType)
      for (const id of action.hits)
        assert.ok((rates as Record<number, Record<number, readonly number[]>>)[action.node][id]);
});

test('真实模板的逐击盾间隔分别推进角色、专武、套装和四层/六层奖励', () => {
  const t = createBattle({ character: 1212, active: false });
  const intro = run(t, enter, input('intro'));
  assert.equal(t.observe().equipment?.stacks.千般渡·承天, 2);
  assert.equal(t.observe().equipment?.stacks.千般渡·载物, 2);
  assert.equal(t.observe().equipment?.stacks.冥途夜行之灯, 1);
  const first = hits(intro)[0];
  near(modifier(first, '千般渡', 'critDamage'), 0.04);
  const timed = run(t, { type: 'input', input: 'resonanceSkill', hitOffsetsMs: [0, 500, 1000, 1500] });
  assert.equal(timed.filter(e => e.type === 'shield').length, 3);
  assert.equal(v(t, '鬼护'), 4);
  assert.equal(t.observe().equipment?.stacks.千般渡·承天, 5);
  assert.equal(t.observe().equipment?.stacks.千般渡·载物, 5);
  assert.equal(t.observe().equipment?.stacks.冥途夜行之灯, 4);
  const next = run(t, { type: 'input', input: 'basicAttack', hitOffsetsMs: [0, 500, 1000] });
  assert.equal(t.observe().equipment?.stacks.千般渡·承天, 6);
  assert.equal(t.observe().equipment?.stacks.千般渡·载物, 6);
  assert.ok(hits(next).some(h => modifier(h, '冥途夜行之灯', 'fusionBonus') === 0.15));
  assert.ok(hits(next).some(h => modifier(h, '千般渡', 'critRate') === 0.12));
  const normal = hits(run(t, basic))[0];
  assert.equal(modifier(normal, '千般渡', 'critRate'), undefined);
  run(t, ult);
  const h = hits(run(t, heavy))[0];
  near(modifier(h, '千般渡', 'defenseIgnore'), 0.3);
  near(modifier(h, '千般渡', 'critRate'), 0.12);
  assert.equal(t.observe().equipment?.stacks.千般渡·载物, 4);
  assert.equal(t.observe().equipment?.stacks.千般渡·承天, 6);
  run(t, expire('千般渡·无视防御'));
  assert.ok(!t.observe().equipment?.stacks.千般渡·无视防御);
  run(t, input('swapOut'));
  assert.equal(t.observe().equipment?.stacks.千般渡·承天, undefined);
  assert.equal(t.observe().equipment?.stacks.千般渡·载物, undefined);
  const plain = createBattle({ character: 1212, active: false });
  run(plain, enter, input('intro'), skill);
  assert.equal(plain.observe().equipment?.stacks.千般渡·承天, 2);
  assert.equal(plain.observe().equipment?.stacks.冥途夜行之灯, 1);
});

test('潜影固定两击、空中普通闪避和估测目录、满炁恢复可信度', async () => {
  const b = battle({ stamina: 100 });
  run(b, enter);
  const fixed = hits(run(b, input('dodge')));
  assert.deepEqual(
    fixed.map(h => ('fixedDamage' in h ? h.fixedDamage : undefined)),
    [30, 25],
  );
  assert.equal(b.observe().stamina, 80);
  assert.equal(b.observe().inputs.basicAttack, '普攻·灭煞第2段');
  run(b, input('jump'), input('dodge'));
  assert.equal(b.observe().stamina, 80);
  const tool = combatTool(toolText('zh'));
  const initial = await tool.execute({ character: 1212 });
  assert.ok(initial.catalog?.some(e => e.action === '普攻·灭煞第3段'));
  const r = await tool.execute({ character: 1212, resources: { 炁: 200 }, steps: [basic, basic, basic] });
  assert.ok(r.ok);
  assert.ok(r.estimates.length > 0);
  assert.equal(r.state.resources.炁.confidence, 'estimated');
  const cap = await tool.execute({ character: 1212, resources: { 炁: 200 }, steps: [basic, basic, basic, ult] });
  assert.equal(cap.state.resources.炁.value, 300);
  assert.equal(cap.state.resources.炁.confidence, 'confirmed');
  assert.ok(cap.estimates.length > 0);
});
