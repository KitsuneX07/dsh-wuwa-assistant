import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanhua } from '../characters/1_0/散华/index.ts';
import { mortefi } from '../characters/1_0/莫特斐/index.ts';
import { jinhsi } from '../characters/1_1/今汐/index.ts';
import { 无常凶鹭 } from '../echoes/无常凶鹭/index.ts';
import { startBattle } from './battle.ts';
import { settleDamage } from './settlement.ts';
import { startTeam } from './team.ts';
import type { CharacterModel } from './model.ts';

const intro = sanhua.actions.find(a => a.input === 'intro');
assert.ok(intro);
const introId = intro.id;
const responder: CharacterModel = {
  ...sanhua,
  resonanceModes: ['同奏', '电磁'],
  unison: s => (s.resonanceMode === '同奏' ? { extraSources: ['passive', 'chain'] } : undefined),
  actions: [...sanhua.actions, { ...intro, id: 'response' }],
  resolve: s => ({ ...sanhua.resolve(s), intro: s.respondingToUnison ? 'response' : introId }),
  onPartyUnison: e => ({ states: [{ name: e.type + e.origin }] }),
  onCast: a => (a.input === 'dodge' ? { states: [{ name: '同奏', seconds: 5 }] } : {}),
};
const ally: CharacterModel = {
  ...mortefi,
  unison: () => ({ bonus: 0.5 }),
  onCast: a => (a.input === 'dodge' ? { clearUnisonBuffs: true } : {}),
};
function make(mode = '同奏') {
  return startTeam(
    [
      { character: jinhsi.id, states: ['游龙廻光', '空中'] },
      { character: responder.id, resonanceMode: mode },
      { character: ally.id },
    ],
    id => ({ model: id === jinhsi.id ? jinhsi : id === responder.id ? responder : ally }),
  );
}
const dodge = { type: 'input', input: 'dodge' } as const;
const attack = { type: 'input', input: 'basicAttack' } as const;
const skill = { type: 'input', input: 'resonanceSkill' } as const;
test('今汐授予同奏，交接预判强化变奏，按来源授层且仅响应者受益', () => {
  const t = make();
  assert.ok(t.act(skill).ok);
  assert.ok(t.observe(responder.id).states.includes('gained1304'));
  const before = t.trace;
  assert.equal(t.swap(responder.id, 'normal').ok, false);
  assert.deepEqual(t.trace, before);
  assert.ok(t.observe(jinhsi.id).states.includes('同奏'));
  assert.ok(t.swap(responder.id, 'intro').ok);
  assert.ok(!t.observe(jinhsi.id).states.includes('同奏'));
  assert.ok(t.trace.some(step => step.events.some(e => e.type === 'cast' && e.action === 'response')));
  assert.deepEqual(
    t.trace.flatMap(step => step.events.flatMap(e => (e.type === 'unison' ? [e.action] : []))),
    ['gained', 'consumed', 'responded'],
  );
  assert.equal(t.observe(responder.id).unisonStacks, 3);
  assert.equal(t.observe(ally.id).unisonStacks, 3);
  assert.equal(t.observe(jinhsi.id).unisonStacks, undefined);
  assert.equal(t.observe(responder.id).inputs.intro, introId);
  const hit = t.act(attack);
  assert.ok(hit.ok);
  assert.equal(hit.events.find(e => e.type === 'hit')?.modifiers.find(m => m.source === '同奏增益')?.value, 1.135);
  assert.ok(t.act(dodge).ok);
  assert.ok(t.act(dodge).ok);
  assert.equal(
    t.trace.flatMap(step => step.events.filter(e => e.type === 'unison' && e.action === 'gained')).length,
    2,
  );
  assert.equal(t.swap(ally.id, 'normal').ok, false);
  assert.ok(t.swap(ally.id, 'intro').ok);
  assert.equal(t.observe(responder.id).unisonStacks, 4);
  assert.equal(t.observe(ally.id).unisonStacks, 4);
  assert.ok(t.expire(responder.id, 'passive').ok);
  assert.equal(t.observe(responder.id).unisonStacks, 3);
  assert.ok(t.act(dodge).ok);
  assert.equal(t.observe(ally.id).unisonStacks, 0);
  assert.equal(t.observe(responder.id).unisonStacks, 3);
});
const fieldBuffs = [
  {
    source: 'field',
    scope: 'active',
    seconds: 30,
    stat: 'attackPercent',
    value: 0,
    recipientUnison: { perStack: 0.07, maxStacks: 4 },
  },
  { source: 'field', scope: 'active', seconds: 30, stat: 'echoCritRate', value: 0.1 },
  { source: 'field', scope: 'active', seconds: 30, stat: 'echoCritDamage', value: 0.2 },
] as const;

test('前台同奏加成跟随换人和层数变化，不能响应者只享受声骸双暴', () => {
  const giver: CharacterModel = { ...jinhsi, onHandover: () => ({ buffs: fieldBuffs }) };
  const t = startTeam(
    [
      { character: giver.id, states: ['游龙廻光', '空中'], equipment: { echo: 无常凶鹭(5) } },
      { character: responder.id },
      { character: ally.id },
    ],
    id => ({ model: id === giver.id ? giver : id === responder.id ? responder : ally }),
  );
  assert.ok(t.act(skill).ok);
  assert.ok(t.swap(responder.id, 'intro').ok);
  const check = (value?: number) => {
    const r = t.act(attack);
    assert.ok(r.ok);
    const hit = r.events.find(e => e.type === 'hit');
    assert.ok(hit);
    assert.deepEqual(
      hit.modifiers.filter(m => m.source === 'field').map(m => [m.stat, m.value]),
      value ? [['attackPercent', value]] : [],
    );
  };
  check(3 * 0.07);
  assert.ok(t.act(dodge).ok);
  assert.ok(t.swap(ally.id, 'intro').ok);
  check(4 * 0.07);
  assert.ok(t.expire(ally.id, 'chain').ok);
  check(3 * 0.07);
  assert.ok(t.act(dodge).ok);
  check();
  assert.ok(t.swap(giver.id, 'normal').ok);
  check();
  const echo = t.act({ type: 'execute', action: '无常凶鹭' });
  assert.ok(echo.ok);
  const e = echo.events.find(e => e.type === 'echoHit');
  assert.ok(e);
  const setup = {
    level: 90,
    attack: 100,
    critRate: 0.2,
    critDamage: 1.5,
    skillLevels: {},
    enemy: { id: e.target, level: 90, havocResistance: 0.1 },
  };
  const input = settleDamage(giver.id, {}, [[e]], setup, 'spectro').hits[0].input;
  assert.equal(input.critRate, 0.2 + 0.1);
  assert.equal(input.critDamage, 1.7);
  assert.equal(input.attribute, 100);
});

test('单人前台加成读取自身同奏层，效果到期不清同奏', () => {
  const model: CharacterModel = {
    ...responder,
    initialBuffs: () => fieldBuffs,
    onCast: a => (a.input === 'dodge' ? { unisonBuff: true } : {}),
  };
  const b = startBattle(model, { character: model.id });
  assert.ok(b.input('dodge').ok);
  const values = () => {
    const r = b.input('basicAttack');
    assert.ok(r.ok);
    return r.events
      .find(e => e.type === 'hit')
      ?.modifiers.filter(m => m.source === 'field')
      .map(m => m.value);
  };
  assert.deepEqual(values(), [0.07]);
  assert.ok(b.assumeStateExpired('field').ok);
  assert.equal(b.observe().unisonStacks, 1);
  assert.deepEqual(values(), []);
});

test('交接加成逐击读取接收者同奏，变奏后生效，来源到期降档，切出移除', () => {
  const giver: CharacterModel = {
    ...jinhsi,
    transfer: {
      source: 'skill',
      stat: 'amplification',
      damageType: 'resonanceSkill',
      value: 0,
      recipientUnison: { perStack: 0.25, maxStacks: 1 },
      seconds: 8,
      untilSwap: true,
    },
    onHandover: () => ({
      buffs: [
        {
          source: 'element',
          scope: 'recipient',
          stat: 'electroBonus',
          value: 0.3,
          recipientUnison: { perStack: 0.2, maxStacks: 2 },
          seconds: 8,
          untilSwap: true,
        },
        {
          source: 'crit',
          scope: 'recipient',
          stat: 'critDamage',
          value: 0.1,
          recipientUnison: { perStack: 0.06, maxStacks: 4 },
          seconds: 30,
          untilSwap: true,
        },
      ],
    }),
  };
  const t = startTeam(
    [{ character: giver.id, states: ['游龙廻光', '空中'] }, { character: responder.id }, { character: ally.id }],
    id => ({ model: id === giver.id ? giver : id === responder.id ? responder : ally }),
  );
  assert.ok(t.act(skill).ok);
  assert.ok(t.swap(responder.id, 'intro').ok);
  const entry = t.trace.flatMap(s => s.events).find(e => e.type === 'hit' && e.action === 'response');
  assert.ok(entry?.type === 'hit');
  assert.equal(entry.modifiers.find(m => m.source === 'element')?.value, 0.3);
  const values = () =>
    t
      .observe(responder.id)
      .received.filter(e => ['crit', 'element', 'skill'].includes(e.source))
      .map(e => Math.round(100 * e.value));
  assert.deepEqual(values(), [25, 70, 28]);
  const hit = t.act(skill);
  assert.ok(hit.ok);
  assert.equal(hit.events.find(e => e.type === 'hit')?.modifiers.find(m => m.source === 'skill')?.value, 0.25);
  assert.ok(t.expire(responder.id, 'passive').ok);
  assert.ok(t.expire(responder.id, 'chain').ok);
  assert.deepEqual(values(), [25, 50, 16]);
  assert.ok(t.expire(responder.id, `同奏增益·${responder.id}`).ok);
  assert.deepEqual(values(), [0, 30, 10]);
  assert.ok(t.swap(ally.id, 'normal').ok);
  assert.deepEqual(values(), []);
});

test('交接者有同奏增益，不能响应的接棒者只取得基础值', () => {
  const source: CharacterModel = {
    ...responder,
    transfer: [
      {
        source: 'crit',
        stat: 'critDamage',
        value: 0.1,
        recipientUnison: { perStack: 0.06, maxStacks: 4 },
        seconds: 30,
        untilSwap: true,
      },
      {
        source: 'skill',
        stat: 'amplification',
        damageType: 'resonanceSkill',
        value: 0,
        recipientUnison: { perStack: 0.25, maxStacks: 1 },
        seconds: 8,
        untilSwap: true,
      },
    ],
  };
  const t = startTeam(
    [{ character: jinhsi.id, states: ['游龙廻光', '空中'] }, { character: source.id }, { character: mortefi.id }],
    id => ({ model: id === jinhsi.id ? jinhsi : id === source.id ? source : mortefi }),
  );
  assert.ok(t.act(skill).ok);
  assert.ok(t.swap(source.id, 'intro').ok);
  assert.equal(t.observe(source.id).unisonStacks, 3);
  assert.ok(t.act(dodge).ok);
  assert.ok(t.swap(mortefi.id, 'intro').ok);
  const hit = t.act(skill);
  assert.ok(hit.ok);
  const modifiers = hit.events.find(e => e.type === 'hit')?.modifiers;
  assert.equal(modifiers?.find(m => m.source === 'crit')?.value, 0.1);
  assert.ok(!modifiers?.some(m => m.source === 'skill'));
});

test('治疗装备区分解放和重击，获得与响应同奏各自刷新，关闭装备窗口清除关联加成', () => {
  const equipment = {
    weapon: {
      id: 1,
      source: 'weapon',
      rank: 1,
      version: '1',
      dataVersion: '1',
      key: 'song',
      trigger: ['heal'],
      healDamageType: 'heavy',
      window: true,
      seconds: 30,
      onPartyUnison: { source: 'weapon bonus', stat: 'attackPercent', value: 0.16, seconds: 30 },
    },
    sonata: {
      id: 2,
      source: 'set',
      pieces: 5,
      version: '1',
      dataVersion: '1',
      key: 'flowers',
      trigger: ['heal'],
      window: true,
      seconds: 30,
      windowBuff: { windows: ['flowers'], source: 'party', stat: 'attackPercent', value: 0.1 },
      onPartyUnison: { source: 'set bonus', stat: 'attackPercent', value: 0.15 },
    },
  } as const;
  const healer: CharacterModel = {
    ...jinhsi,
    onCast: a =>
      a.input === 'dodge'
        ? {
            periodicHealing: [
              {
                state: 'pulse',
                interval: 1,
                count: 1,
                heal: { source: 'heavy heal', target: 'team', damageType: 'heavy', maxHpRatio: 0.1 },
              },
            ],
          }
        : { heals: [{ source: 'liberation heal', target: 'team', damageType: 'liberation', maxHpRatio: 0.1 }] },
  };
  const t = startTeam(
    [{ character: healer.id, equipment }, { character: responder.id }, { character: ally.id }],
    id => ({ model: id === healer.id ? healer : id === responder.id ? responder : ally }),
  );
  const read = () => t.observe(healer.id);
  assert.ok(t.act(attack).ok);
  assert.deepEqual(read().equipment?.windows, ['flowers']);
  assert.ok(t.act(dodge).ok);
  assert.deepEqual(read().equipment?.windows, ['flowers']);
  assert.ok(t.tick(healer.id, 'pulse').ok);
  assert.deepEqual(read().equipment?.windows, ['flowers', 'song']);
  assert.ok(t.swap(responder.id, 'normal').ok);
  const bonuses = (id: number) =>
    read()
      .buffs.filter(b => b.characters?.includes(id))
      .map(b => b.value)
      .sort();
  assert.ok(t.act(dodge).ok);
  assert.deepEqual(bonuses(responder.id), [0.15, 0.16]);
  assert.deepEqual(bonuses(ally.id), []);
  assert.ok(t.swap(ally.id, 'intro').ok);
  assert.deepEqual(bonuses(ally.id), [0.15, 0.16]);
  const check = (expected: number[]) => {
    const result = t.act(attack);
    assert.ok(result.ok);
    const hit = result.events.find(e => e.type === 'hit');
    assert.deepEqual(
      hit?.modifiers
        .filter(m => m.stat === 'attackPercent')
        .map(m => m.value)
        .sort(),
      expected,
    );
  };
  check([0.1, 0.15, 0.16]);
  assert.ok(t.expire(healer.id, `weapon bonus·${responder.id}`).ok);
  assert.deepEqual(bonuses(responder.id), [0.15]);
  check([0.1, 0.15, 0.16]);
  assert.ok(t.expire(healer.id, 'song').ok);
  check([0.1, 0.15]);
  assert.ok(t.expire(healer.id, 'flowers').ok);
  check([]);
  assert.deepEqual(bonuses(responder.id), []);
});

test('自身治疗窗口只在获得或响应同奏时授予，续期不复活已失效的个人加成', () => {
  const model: CharacterModel = {
    ...responder,
    onCast: a =>
      a.input === 'dodge'
        ? { states: [{ name: '同奏' }] }
        : a.input === 'basicAttack'
          ? { unisonBuff: true, heals: [{ source: 'heal', target: 'team', damageType: 'heavy' }] }
          : { removeStates: ['同奏'] },
  };
  const b = startBattle(model, {
    character: model.id,
    equipment: {
      weapon: {
        id: 1,
        source: 'weapon',
        rank: 1,
        version: '1',
        dataVersion: '1',
        trigger: ['heal'],
        healDamageType: 'heavy',
        window: true,
        seconds: 30,
        onPartyUnison: { source: 'extra', stat: 'attackPercent', value: 0.16, seconds: 30 },
      },
    },
  });
  const granted = () => b.observe().buffs.filter(v => v.source === `extra·${model.id}`);
  assert.ok(b.input('basicAttack').ok);
  assert.deepEqual(granted(), []);
  assert.ok(b.input('dodge').ok);
  assert.equal(granted().length, 1);
  assert.ok(b.assumeStateExpired('同奏').ok);
  const again = b.input('dodge');
  assert.ok(again.ok && again.events.some(e => e.type === 'buff' && e.refresh && e.recipient === model.id));
  assert.equal(granted().length, 1);
  assert.ok(b.assumeStateExpired('weapon').ok);
  assert.ok(b.input('basicAttack').ok);
  assert.deepEqual(granted(), []);
  assert.ok(b.input('dodge').ok);
  assert.deepEqual(granted(), []);
});

test('同奏装备仅由本人首次获得或本人响应触发，响应增益在变奏之后生效', () => {
  const equipment = {
    weapon: {
      id: 1,
      rank: 1,
      source: 'weapon',
      version: '1',
      dataVersion: '1',
      trigger: ['respondUnison', 'applyNegativeStatus'],
      appliedStatus: '电磁效应',
      stat: 'amplification',
      value: 0.36,
      appliesTo: 'resonanceSkill',
      seconds: 30,
      interval: 0.1,
    },
    sonata: {
      id: 2,
      pieces: 5,
      source: 'set',
      version: '1',
      dataVersion: '1',
      trigger: ['gainUnison', 'respondUnison', 'applyNegativeStatus'],
      appliedStatus: '电磁效应',
      stat: 'critRate',
      value: 0.15,
      seconds: 30,
    },
  } as const;
  const t = startTeam(
    [
      { character: jinhsi.id, states: ['游龙廻光', '空中'], equipment },
      { character: responder.id, equipment },
      { character: ally.id, equipment },
    ],
    id => ({ model: id === jinhsi.id ? jinhsi : id === responder.id ? responder : ally }),
  );
  const stacks = (id: number) => t.observe(id).equipment?.stacks;
  assert.ok(t.act(skill).ok);
  assert.deepEqual(stacks(jinhsi.id), { set: 1 });
  assert.deepEqual(stacks(responder.id), {});
  assert.ok(t.swap(responder.id, 'intro').ok);
  assert.deepEqual(stacks(ally.id), {});
  assert.deepEqual(stacks(responder.id), { weapon: 1, set: 1 });
  const intro = t.trace.flatMap(s => s.events).find(e => e.type === 'hit' && e.action === 'response');
  assert.ok(intro?.type === 'hit' && !intro.modifiers.some(m => m.source === 'set'));
  const after = t.act(skill);
  assert.ok(after.ok);
  assert.equal(after.events.find(e => e.type === 'hit')?.modifiers.find(m => m.source === 'weapon')?.value, 0.36);
  assert.ok(t.expire(responder.id, 'set').ok);
  assert.ok(t.act(dodge).ok);
  assert.equal(stacks(responder.id)?.set, 1);
  assert.ok(t.expire(responder.id, 'set').ok);
  assert.ok(t.act(dodge).ok);
  assert.equal(stacks(responder.id)?.set, undefined);
});

test('非响应模态仍正常延奏变奏，同奏到期后可普通交接', () => {
  const t = make('电磁');
  assert.ok(t.act(skill).ok);
  assert.ok(t.swap(responder.id, 'intro').ok);
  assert.ok(t.trace.some(step => step.events.some(e => e.type === 'cast' && e.action === introId)));
  assert.equal(t.observe(ally.id).unisonStacks, 0);
  assert.ok(!t.trace.some(step => step.events.some(e => e.type === 'unison' && e.action === 'responded')));
  const b = make();
  assert.ok(b.act(skill).ok);
  assert.ok(b.expire(jinhsi.id, '同奏').ok);
  assert.ok(b.swap(responder.id, 'normal').ok);
  assert.equal(b.observe(responder.id).unisonStacks, 0);
});
