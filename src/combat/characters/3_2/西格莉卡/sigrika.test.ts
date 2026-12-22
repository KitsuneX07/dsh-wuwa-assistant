import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createBattle,
  createTeam,
  prepareTemplate,
  settleCharacterDamage,
  昭日译注,
  听唤语义之愿,
  无铭探索者,
  鸣钟之龟,
  海维夏,
} from '../../../index.ts';
import { templateCharacter } from '../../../builds/templates.ts';
import { prepareCombatant } from '../../../builds/combatant.ts';
import type { BattleEvent, Command, Input } from '../../../engine/model.ts';
import { combatTool } from '../../../../host/tools/combat.ts';
import { toolText } from '../../../../host/tools/common.ts';

const input = (input: Input): Command => ({ type: 'input', input });
const execute = (action: string): Command => ({ type: 'execute', action });
const tick = (state: string): Command => ({ type: 'periodicTick', state });
const expire = (state: string): Command => ({ type: 'stateExpired', state });
const ready = (group: string): Command => ({ type: 'cooldownReady', group });
const basic = input('basicAttack');
const skill = input('resonanceSkill');
const heavy = input('heavyAttack');
const ult = input('liberation');
const intro = input('intro');
const swapOut = input('swapOut');
const swapIn = input('swapIn');
const full = execute('我即语义');
const outro = execute('在这一瞬间');
const echo = execute('无铭探索者');
const passives = ['语义复现', '语义共鸣'];
const shell = { character: 1412, sequence: 0, passives };
const hits = (events: BattleEvent[]) =>
  events.filter(e => e.type === 'hit' || e.type === 'echoHit' || e.type === 'outroHit');
const ids = (events: BattleEvent[]) => hits(events).map(e => e.damageId);
const runes = (events: ReturnType<ReturnType<typeof createBattle>['observe']>) =>
  events.states.filter(n => n.startsWith('符文')).sort();
const b2 = ['符文1·期望', '符文2·期望'];
const bMixed = ['符文1·期望', '符文2·答问'];
const bBlue = ['符文1·答问', '符文2·答问'];
const opener = [skill, basic, basic];
const run = (b: ReturnType<typeof createBattle>, steps: Command[]) => {
  const r = b.run(steps);
  assert.ok(r.ok, JSON.stringify(r));
  return r.events;
};

test('普攻逐段、解读及切出，命中才获得符文，每招只得一枚，闪避反击选择', () => {
  const b = createBattle(shell);
  assert.deepEqual(run(b, [basic, basic, basic, basic]).map(ids), [
    [1412001001],
    [1412002001, 1412002002],
    [1412003001, 1412003002, 1412003003],
    [1412004001, 1412004002, 1412004003, 1412004004],
  ]);
  assert.ok(b.observe().states.includes('解读'));
  assert.equal(b.observe().inputs.resonanceSkill, '大嘭嘭！');
  const rejected = b.observe();
  assert.equal(b.run([full]).ok, false);
  assert.deepEqual(b.observe(), rejected);
  assert.deepEqual(ids(run(b, [execute('普攻·明悟·0击取消')])[0]), []);
  assert.equal(b.observe().resources.符文.value, 0);
  run(
    b,
    [ready('嘭嘭！')].filter(() => false),
  );
  run(b, opener);
  assert.equal(b.observe().inputs.basicAttack, '普攻·明悟');
  run(b, [{ type: 'dodgeSuccess' }, basic]);
  assert.deepEqual(runes(b.observe()), ['符文1·期望']);
  run(b, [basic, basic, basic, basic, swapOut, swapIn]);
  assert.ok(!b.observe().states.includes('解读'));
  assert.deepEqual(runes(b.observe()), ['符文1·期望']);
  run(b, [input('jump'), { type: 'dodgeSuccess' }]);
  assert.equal(b.observe().inputs.basicAttack, '空中闪避反击');
  assert.deepEqual(ids(run(b, [basic])[0]), [1412603001]);
  assert.equal(b.observe().inputs.basicAttack, '普攻第2段');
  const c = createBattle({ ...shell, states: ['解读'] });
  run(c, [expire('解读')]);
  assert.equal(c.observe().inputs.basicAttack, '普攻第1段');
});

test('重击和空中耐力、解读强化和普通冷却独立、初始状态校验', () => {
  const b = createBattle({ ...shell, stamina: 19 });
  const before = b.observe();
  assert.equal(b.run([heavy]).ok, false);
  assert.deepEqual(b.observe(), before);
  const c = createBattle({ ...shell, stamina: 50, states: ['解读'], cooldowns: ['嘭嘭！'] });
  assert.deepEqual(ids(run(c, [skill])[0]), [1412101011, 1412101011, 1412101011, 1412101011, 1412101012]);
  assert.equal(c.run([skill]).ok, false);
  assert.deepEqual(ids(run(c, [heavy])[0]), [1412201001, 1412201001]);
  run(c, [input('jump')]);
  assert.equal(c.run([ult]).ok, false);
  assert.deepEqual(ids(run(c, [basic])[0]), [1412501001]);
  assert.equal(c.observe().inputs.basicAttack, '普攻第2段');
  assert.equal(c.run([heavy]).ok, false);
  assert.throws(() => createBattle({ ...shell, states: ['符文2·答问'], resources: { 符文: 1 } }), /invalid_state/);
  assert.throws(() => createBattle({ ...shell, resources: { 句点: 25 } }), /invalid_state/);
  assert.throws(() => createBattle({ ...shell, resonanceMode: '震谐' }), /invalid_resonance_mode/);
  const d = createBattle({ ...shell, sequence: 1, states: ['解读'] });
  assert.deepEqual(ids(run(d, [basic])[0]), [1412005021, 1412005021, 1412005021, 1412005022]);
  const e = createBattle({ ...shell, sequence: 1, states: ['解读', '西格莉卡闪避反击待用'] });
  assert.deepEqual(ids(run(e, [basic])[0]), [1412005021, 1412005021, 1412005021, 1412005022]);
  const f = createBattle({ ...shell, sequence: 1, states: ['解读'] });
  assert.deepEqual(ids(run(f, [skill])[0]), [1412101021, 1412101021, 1412101021, 1412101021, 1412101022]);
});

test('回声先于专注、同色与异色、满格左移、100句点时不消耗增益', () => {
  const b = createBattle({ ...shell, active: false });
  run(b, [intro, ult, ...opener, basic]);
  assert.deepEqual(runes(b.observe()), b2);
  assert.ok(!b.observe().states.includes('回声'));
  assert.ok(b.observe().states.includes('专注'));
  run(b, [heavy, basic, basic, basic, skill]);
  assert.deepEqual(runes(b.observe()), ['符文1·答问', '符文2·期望']);
  assert.ok(!b.observe().states.includes('专注'));
  run(b, [heavy]);
  assert.equal(b.observe().resources.句点.value, 100);
  run(b, [ready('如那期望般！'), ult, basic, basic, basic, basic]);
  assert.equal(b.observe().resources.符文.value, 0);
  assert.ok(b.observe().states.includes('专注'));
  run(b, [full]);
  assert.equal(b.observe().resources.句点.value, 0);

  const c = createBattle({ ...shell, states: [...b2, '解读'], resources: { 符文: 2 } });
  run(c, [skill]);
  assert.deepEqual(runes(c.observe()), bMixed);
  const d = createBattle({ ...shell, active: false, passives: [] });
  run(d, [intro, ...opener, basic]);
  assert.equal(d.observe().resources.符文.value, 1);
  assert.ok(!d.observe().states.includes('回声'));
});

test('三种组合逐击、日灵三档消耗、加深仅追加、天赋先叠后结算和终结冷却', () => {
  const combinations = [
    { states: b2, ids: [1412202711, 1412202711, 1412202711, 1412202711, 1412202712, 1412202712, 1412202712] },
    { states: bMixed, ids: [1412202811, 1412202812, 1412202813] },
    { states: bBlue, ids: [1412202911, 1412202912, 1412202912, 1412202912, 1412202912, 1412202913] },
  ];
  for (const { states, ids: extra } of combinations) {
    for (const solar of [0, 10, 20, 30, 60]) {
      const b = createBattle({ ...shell, states, resources: { 符文: 2, 日灵能量: solar } });
      const r = run(b, [heavy])[0];
      assert.deepEqual(ids(r), [1412202001, ...extra.map(id => id + (solar >= 30 ? 10 : 0))]);
      assert.equal(b.observe().resources.句点.value, 50);
      assert.equal(b.observe().resources.符文.value, 0);
      assert.equal(b.observe().resources.日灵能量.value, Math.max(0, solar - 30));
      assert.equal(b.observe().resources['天赋？'].value, solar >= 30 ? 1 : 0);
      const modifiers = hits(r).map(h => h.modifiers.filter(m => m.source === '天赋？' || m.source === '日灵能量'));
      assert.deepEqual(modifiers[0], []);
      assert.ok(modifiers.slice(1).every(m => m.length === (solar ? 1 : 0)));
      if (solar) assert.equal(modifiers[1][0].value, solar >= 30 ? 0.3 : (solar / 10) * 0.15);
      assert.equal(b.observe().inputs.basicAttack, '普攻第2段');
      assert.equal(settleCharacterDamage(1412, [r]).unresolved.length, 0);
    }
  }
  const b = createBattle({ ...shell, states: bMixed, resources: { 符文: 2, 日灵能量: 30, 句点: 50, '天赋？': 1 } });
  run(b, [heavy]);
  assert.equal(b.observe().resources['天赋？'].value, 2);
  const r = run(b, [full])[0];
  assert.deepEqual(ids(r), [1412104011, 1412104012]);
  assert.ok(hits(r).every(h => h.modifiers.some(m => m.source === '天赋？' && m.value === 0.6)));
  assert.equal(b.observe().resources['天赋？'].value, 0);
  assert.ok(b.observe().cooldowns.includes('我即语义'));
  const c = createBattle({ ...shell, resources: { 句点: 100 }, states: ['解读'], cooldowns: ['我即语义'] });
  const denied = c.observe();
  assert.equal(c.run([full]).ok, false);
  assert.deepEqual(c.observe(), denied);
  assert.deepEqual(ids(run(c, [skill])[0]), [1412102011, 1412102011, 1412102011, 1412102012]);
  run(c, [ready('我即语义'), full]);
  assert.equal(c.observe().resources.句点.value, 0);
});

test('符语可脱手，先结算本体，延迟追加与消耗一次，零链切出消除天赋', () => {
  const b = createBattle({ ...shell, states: bMixed, resources: { 符文: 2, 日灵能量: 30 } });
  const start = run(b, [execute('重击·符语本源·追加待命')])[0];
  assert.deepEqual(ids(start), [1412202001]);
  assert.equal(b.observe().resources.句点.value, 50);
  run(b, [swapOut]);
  assert.equal(b.observe().resources['天赋？'].value, 0);
  const tail = run(b, [tick('符语追加待命')])[0];
  assert.deepEqual(ids(tail), [1412202821, 1412202822, 1412202823]);
  assert.ok(hits(tail).every(h => !h.modifiers.some(m => m.source === '天赋？')));
  assert.equal(b.run([tick('符语追加待命')]).ok, false);
});

test('全链数据替换、二链非战斗4秒、三链保留及30秒清空、六链加深与无视防御', () => {
  for (const sequence of [0, 1, 2, 3, 4, 5, 6]) {
    const b = createBattle({
      ...shell,
      sequence,
      states: ['解读'],
      resources: { 句点: 100, '天赋？': sequence >= 3 ? 4 : 2 },
    });
    assert.deepEqual(
      ids(run(b, [skill])[0]),
      Array(3)
        .fill(sequence ? 1412102021 : 1412102011)
        .concat(sequence ? 1412102022 : 1412102012),
    );
    const r = run(b, [full])[0];
    assert.deepEqual(ids(r), sequence >= 2 ? [1412104021, 1412104022] : [1412104011, 1412104012]);
    assert.equal(b.observe().resources['天赋？'].value, sequence >= 3 ? 4 : 0);
    if (sequence === 6) {
      assert.ok(hits(r).every(h => h.modifiers.some(m => m.stat === 'defenseIgnore' && m.value === 0.3)));
      assert.ok(hits(r).every(h => h.modifiers.some(m => m.stat === 'independentMultiplier' && m.value === 1.3)));
      assert.ok(hits(r).every(h => h.modifiers.some(m => m.stat === 'amplification' && m.value === 0.6)));
    }
    assert.deepEqual(ids(run(b, [ult])[0]), [sequence >= 5 ? 1412301021 : 1412301011]);
    run(b, [swapOut, swapIn]);
    assert.equal(b.observe().resources['天赋？'].value, sequence >= 3 ? 4 : 0);
    run(b, [execute('脱离战斗')]);
    if (sequence >= 2) run(b, [expire('西格莉卡非战斗满4秒')]);
    else assert.equal(b.run([expire('西格莉卡非战斗满4秒')]).ok, false);
    if (sequence >= 3) run(b, [expire('西格莉卡非战斗满30秒')]);
    assert.equal(b.observe().resources['天赋？'].value, 0);
    run(b, [execute('进入战斗')]);
    assert.equal(b.run([expire('西格莉卡非战斗满4秒')]).ok, false);
    assert.deepEqual(ids(run(b, [outro])[0]), [1412402001]);
    assert.equal(b.observe().resources.凝语.value, sequence >= 1 ? 3 : 2);
  }
});

test('全队同名声骸记录各自周期，仇远三种答剑与普通声骸伤害区分，六层加成前台及凝语消耗', () => {
  const team = createTeam([
    {
      character: 1411,
      sequence: 0,
      passives: [],
      equipment: { echo: 无铭探索者(5) },
      resources: { 挑灯问剑: 600 },
      states: ['淋漓醉墨'],
    },
    { ...shell, sequence: 4, equipment: { echo: 无铭探索者(5) } },
    { character: 1503, sequence: 2, passives: [], equipment: { echo: 鸣钟之龟(5) } },
  ]);
  const solar = () => team.observe(1412).resources.日灵能量.value;
  const blessing = () => team.observe(1412).resources.语义的祝福.value;
  assert.ok(team.act(echo).ok);
  assert.ok(team.act(heavy).ok);
  assert.ok(team.act(basic).ok);
  assert.ok(team.act(basic).ok);
  assert.equal(solar(), 40);
  assert.equal(blessing(), 4);
  assert.ok(team.swap(1412, 'intro').ok);
  assert.ok(team.act(ult).ok);
  assert.equal(solar(), 40);
  // Same named equipped Echo on another member still only counts once.
  assert.ok(team.act(echo).ok);
  assert.equal(solar(), 40);
  assert.equal(blessing(), 4);
  assert.ok(team.swap(1503, 'intro').ok);
  assert.equal(team.observe(1412).resources.凝语.value, 3);
  assert.ok(team.act(input('land')).ok);
  assert.ok(team.act(execute('鸣钟之龟')).ok);
  assert.equal(solar(), 50);
  assert.equal(blessing(), 5);
  assert.equal(team.observe(1412).resources.凝语.value, 2);
  assert.ok(team.ready(1503, '鸣钟之龟').ok);
  assert.ok(team.act(execute('鸣钟之龟')).ok);
  assert.equal(solar(), 50);
  assert.equal(blessing(), 5);
  assert.equal(team.observe(1412).resources.凝语.value, 1);
  assert.ok(team.expire(1412, '凝语').ok);
  assert.equal(team.observe(1412).resources.凝语.value, 0);
  assert.ok(team.swap(1412, 'normal').ok);
  assert.ok(team.ready(1412, '无铭探索者').ok);
  assert.ok(team.act(echo).ok);
  assert.equal(solar(), 60);
  assert.equal(blessing(), 5);
  assert.ok(team.observe(1412).buffs.some(b => b.source === '失去着，收获着' && b.scope === 'team'));
  assert.ok(team.expire(1412, '失去着，收获着').ok);
  assert.ok(!team.observe(1412).buffs.some(b => b.source === '失去着，收获着'));
  assert.equal(team.expire(1412, '语义的祝福').ok, false);
});

test('六层祝福使前台获得18%气动与声骸加成，西格莉卡额外30%，后台只保留自身额外部分', () => {
  const team = createTeam([
    {
      character: 1411,
      sequence: 0,
      passives: [],
      equipment: { echo: 无铭探索者(5) },
      resources: { 挑灯问剑: 600 },
      states: ['淋漓醉墨'],
    },
    { ...shell, equipment: { echo: 海维夏(5) } },
    { character: 1503, sequence: 2, passives: [], equipment: { echo: 鸣钟之龟(5) } },
  ]);
  assert.ok(team.act(echo).ok);
  assert.ok(team.act(heavy).ok);
  assert.ok(team.act(basic).ok);
  assert.ok(team.act(basic).ok);
  assert.ok(team.swap(1503, 'normal').ok);
  assert.ok(team.act(execute('鸣钟之龟')).ok);
  assert.ok(team.swap(1412, 'intro').ok);
  assert.ok(team.act(execute('海维夏')).ok);
  assert.equal(team.observe(1412).resources.语义的祝福.value, 6);
  assert.equal(team.observe(1412).resources.日灵能量.value, 60);
  const lastHits = (from: number, member: number) =>
    team
      .traceSince(from)
      .filter(step => step.character === member)
      .flatMap(step => hits(step.events));
  const target = () => team.trace.length;
  let start = target();
  assert.ok(team.act(ult).ok);
  const own = lastHits(start, 1412)[0];
  const total = (hit: typeof own, stat: string) =>
    hit.modifiers.filter(m => m.source === '语义的祝福' && m.stat === stat).reduce((sum, m) => sum + m.value, 0);
  assert.equal(total(own, 'aeroBonus'), 0.48);
  assert.equal(total(own, 'echoBonus'), 0.48);
  assert.ok(team.act(skill).ok);
  assert.ok(team.act(basic).ok);
  assert.ok(team.act(basic).ok);
  assert.ok(team.act(basic).ok);
  assert.ok(team.act(execute('重击·符语本源·追加待命')).ok);
  assert.ok(team.swap(1411, 'normal').ok);
  start = target();
  assert.ok(team.tick(1412, '符语追加待命').ok);
  const delayed = lastHits(start, 1412)[0];
  assert.equal(total(delayed, 'aeroBonus'), 0.3);
  assert.equal(total(delayed, 'echoBonus'), 0.3);
  start = target();
  assert.ok(team.ready(1411, '无铭探索者').ok);
  assert.ok(team.act(echo).ok);
  const ally = lastHits(start, 1411)[0];
  assert.equal(total(ally, 'aeroBonus'), 0.18);
  assert.equal(total(ally, 'echoBonus'), 0.18);
  assert.equal(team.observe(1412).resources.语义的祝福.value, 6);
});

test('共鸣效率转声骸增伤限定类型、125与150边界；没有固有时不转换', () => {
  for (const [efficiency, expected] of [
    [1, 0],
    [1.25, 0],
    [1.35, 0.2],
    [1.5, 0.5],
    [1.8, 0.5],
  ]) {
    const b = createBattle({ ...shell, energyRegen: efficiency });
    const [normal, special] = run(b, [basic, ult]);
    assert.ok(!hits(normal)[0].modifiers.some(m => m.source === '语义共鸣'));
    const value = hits(special)[0].modifiers.find(m => m.source === '语义共鸣')?.value ?? 0;
    assert.ok(Math.abs(value - expected) < 1e-12);
  }
  const b = createBattle({ ...shell, passives: [], energyRegen: 1.5, equipment: { echo: 无铭探索者(5) } });
  const r = run(b, [ult, echo]);
  assert.equal(b.observe().resources.语义的祝福.value, 0);
  assert.equal(b.observe().resources.日灵能量.value, 10);
  assert.ok(r.flatMap(hits).every(h => !h.modifiers.some(m => m.source === '语义共鸣')));
});

test('实际专武触发与气动无视防御限定，五档精炼和二/五件套边界', () => {
  const base = prepareTemplate(1412);
  assert.ok(base);
  for (const rank of [1, 2, 3, 4, 5]) {
    const c = templateCharacter(1412);
    assert.ok(c?.weapon);
    c.weapon.resonanceLevel = rank;
    c.echoes.items[0] = { ...c.echoes.items[0], id: 390080005, name: '鸣钟之龟' };
    const prepared = prepareCombatant(c, { enemyLevel: 100, aeroResistance: 0.1, glacioResistance: 0.1 });
    assert.equal(prepared.equipment.weapon?.id, 21040066);
    assert.equal(
      prepared.panel.contributions.find(c => c.source === 'weapon_passive')?.value,
      [12, 15, 18, 21, 24][rank - 1],
    );
    const b = createBattle({ ...shell, equipment: { ...prepared.equipment, echo: 鸣钟之龟(5) }, active: false });
    const r = run(b, [intro, ult, execute('鸣钟之龟'), basic, expire('昭日译注·气动'), basic]);
    const damage = settleCharacterDamage(1412, r, prepared.setup);
    assert.equal(damage.unresolved.length, 0);
    assert.equal(damage.hits[1].input.defenseIgnore ?? 0, 0);
    assert.equal(damage.hits[2].input.defenseIgnore ?? 0, 0);
    assert.equal(damage.hits[3].input.defenseIgnore, rank === 1 ? 0.1 : [0.1, 0.125, 0.15, 0.175, 0.2][rank - 1]);
    assert.equal(damage.hits.at(-1)?.input.defenseIgnore ?? 0, 0);
    assert.equal(damage.hits[1].input.amplification, [0.32, 0.4, 0.48, 0.56, 0.64][rank - 1]);
  }
  const castOnly = createBattle({ ...shell, equipment: { weapon: 昭日译注(1), echo: 无铭探索者(5) } });
  const [liberation, summon] = run(castOnly, [ult, echo]);
  assert.ok(!hits(liberation)[0].modifiers.some(m => m.stat === 'echoAmplification'));
  assert.ok(hits(summon)[0].modifiers.some(m => m.stat === 'echoAmplification' && m.value === 0.32));
  const before = castOnly.observe();
  assert.equal(castOnly.run([echo]).ok, false);
  assert.deepEqual(castOnly.observe(), before);
  run(castOnly, [expire('昭日译注·声骸')]);
  run(castOnly, [ready('无铭探索者')]);
  assert.ok(hits(run(castOnly, [echo])[0])[0].modifiers.some(m => m.stat === 'echoAmplification'));
  assert.throws(() => 昭日译注(6), /weapon_rank/);
  assert.equal(听唤语义之愿(2), undefined);
  assert.equal(听唤语义之愿(4), undefined);
  const b = createBattle({ ...shell, equipment: { sonata: 听唤语义之愿(5) }, states: ['解读'] });
  const [r, a] = run(b, [basic, basic]);
  assert.ok(!hits(r)[0].modifiers.some(m => m.source === '听唤语义之愿'));
  assert.ok(hits(r)[1].modifiers.some(m => m.source === '听唤语义之愿' && m.stat === 'critRate' && m.value === 0.2));
  assert.ok(hits(a)[0].modifiers.some(m => m.source === '听唤语义之愿' && m.stat === 'aeroBonus' && m.value === 0.15));
  assert.ok(!hits(a)[0].modifiers.some(m => m.stat === 'critRate'));
  run(b, [expire('听唤语义之愿')]);
  assert.ok(!hits(run(b, [basic])[0])[0].modifiers.some(m => m.source === '听唤语义之愿'));
});

test('公开工具默认模板逐槽、首位去重和完整伤害、触发/拒绝、偏谐', async () => {
  const tool = combatTool(toolText('zh'));
  const initial = await tool.execute({ character: 1412 });
  assert.equal(initial.build?.source, 'template');
  assert.deepEqual(initial.build?.panel.sets, { 29: 5 });
  assert.deepEqual(initial.build?.panel.excluded, []);
  const slots = initial.build?.slots;
  assert.deepEqual(
    slots?.map(s => s.cost),
    [4, 3, 3, 1, 1],
  );
  assert.deepEqual(
    slots?.map(s => s.subStats.length),
    [2, 3, 3, 3, 3],
  );
  const contributions = (slot: number) =>
    initial.build?.panel.contributions.filter(c => c.source === `echo:${slot}`).map(c => [c.stat, c.value]);
  assert.deepEqual(contributions(1), [
    ['暴击', 22],
    ['攻击', 150],
    ['暴击', 8.1],
    ['暴击伤害', 16.2],
  ]);
  for (const slot of [2, 3])
    assert.deepEqual(contributions(slot), [
      slot === 2 ? ['气动伤害加成', 30] : ['共鸣效率', 32],
      ['攻击', 100],
      ['暴击', 8.1],
      ['暴击伤害', 16.2],
      ['共鸣效率', 9.2],
    ]);
  for (const slot of [4, 5])
    assert.deepEqual(contributions(slot), [
      ['攻击', 18],
      ['生命', 2280],
      ['暴击', 8.1],
      ['暴击伤害', 16.2],
      ['攻击', 8.6],
    ]);
  assert.equal(initial.build?.panel.stats.气动伤害加成, 40);
  assert.equal(initial.build?.panel.stats.共鸣效率, 150.4);
  assert.equal(initial.build?.panel.stats.攻击, 2164);
  assert.equal(initial.build?.panel.stats.暴击, 75.5);
  assert.equal(initial.build?.panel.stats.暴击伤害, 279.6);
  const r = await tool.execute({
    character: 1412,
    active: false,
    steps: [intro, ult, ...opener, basic, echo, heavy, basic, basic, basic, skill, heavy, full, outro],
  });
  assert.equal(r.ok, true);
  assert.equal(r.damage?.unresolved.length, 0);
  assert.ok(Math.abs((r.damage?.totalExpected ?? 0) - 421862.1957782298) < 1e-6);
  assert.equal(r.damage?.hits.length, 46);
  assert.deepEqual(r.estimates, []);
  assert.equal(r.state.resources.凝语.value, 2);
  assert.equal(r.state.resources.语义的祝福.value, 1);
  const e = r.damage?.hits.find(h => h.event.type === 'echoHit');
  assert.ok(e);
  assert.deepEqual(
    e.event.modifiers.filter(m => m.source === '无铭探索者').map(m => [m.stat, m.value]),
    [
      ['aeroBonus', 0.12],
      ['echoBonus', 0.2],
    ],
  );
  assert.equal(r.damage?.hits.filter(h => h.event.action === '符语链刃').length, 7);
  assert.equal(r.damage?.hits.filter(h => h.event.action === '符语爆破').length, 3);
  const compare = await tool.execute({ character: 1412, steps: [ult, echo], compareEcho: { slot: 2, sonataId: 4 } });
  assert.equal(compare.comparison?.ok, true);
  assert.ok((compare.comparison?.total?.delta ?? 0) < 0);
  const rejected = await tool.execute({ character: 1412, steps: [full] });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.state.resources.句点.value, 0);
  assert.equal(rejected.damage?.totalExpected, 0);
  assert.equal(rejected.state.resources.语义的祝福.value, 0);
  const tune = await tool.execute({
    character: 1412,
    steps: [{ type: 'tuneProgress', amount: 99 }, { type: 'tuneBreak' }],
  });
  assert.equal(tune.ok, false);
  const tuned = await tool.execute({
    character: 1412,
    steps: [{ type: 'tuneProgress', amount: 100 }, { type: 'tuneBreak' }],
  });
  assert.equal(tuned.ok, true);
  assert.ok((tuned.damage?.totalExpected ?? 0) > 0);
  assert.ok(!tuned.state.debuffs.includes('集谐·干涉'));
});
