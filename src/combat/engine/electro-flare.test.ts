import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combatTool } from '../../host/tools/combat.ts';
import { toolText } from '../../host/tools/common.ts';
import { mortefi } from '../characters/1_0/莫特斐/index.ts';
import { sanhua } from '../characters/1_0/散华/index.ts';
import { verina } from '../characters/1_0/维里奈/index.ts';
import { startBattle } from './battle.ts';
import { ELECTRO_FLARE, type CharacterModel } from './model.ts';
import { settleDamage } from './settlement.ts';
import { startTeam } from './team.ts';

const tick = { type: 'periodicTick', state: ELECTRO_FLARE } as const;
const setup = {
  level: 90,
  attack: 9999,
  critRate: 1,
  critDamage: 2,
  electroBonus: 1,
  amplification: 1,
  skillLevels: {},
  enemy: { id: 'enemy', level: 100, electroResistance: 0.2 },
};

test('电磁按跳伤前层数估算，末跳清空，布尔条件无法跳伤', () => {
  const character = sanhua.id;
  const b = startBattle(sanhua, { character, targetStacks: { 电磁效应: 4 } });
  const result = b.run([tick, tick, tick]);
  assert.ok(result.ok);
  const damage = settleDamage(character, {}, result.events, setup, 'glacio');
  assert.deepEqual(
    damage.additional.map(d => Math.round(d.expected)),
    [2469, 1302, 718],
  );
  const ticks = result.events.flat().filter(e => e.type === 'electroFlareDamage');
  assert.deepEqual(
    ticks.map(e => [e.stacks, e.nextIntervalSeconds]),
    [
      [4, 5],
      [2, 5],
      [1, undefined],
    ],
  );
  assert.equal(b.observe().targetStacks, undefined);
  assert.equal(b.run([tick]).ok, false);
  assert.equal(startBattle(sanhua, { character, targetStates: [ELECTRO_FLARE] }).run([tick]).ok, false);
});

test('电磁溢出生成爆发，下一跳记录并清空爆发，缺少系数时不冒充完整总伤', () => {
  const model: CharacterModel = { ...sanhua, onHit: () => ({ negativeStatus: { name: ELECTRO_FLARE, stacks: 4 } }) };
  const b = startBattle(model, { character: model.id, targetStacks: { 电磁效应: 8 } });
  assert.ok(b.run([{ type: 'input', input: 'basicAttack' }]).ok);
  assert.equal(b.observe().targetStacks?.电磁爆发.stacks, 2);
  const result = b.run([tick, tick]);
  assert.ok(result.ok);
  assert.deepEqual(
    result.events
      .flat()
      .filter(e => e.type === 'electroFlareDamage')
      .map(e => [e.stacks, e.rageStacks]),
    [
      [10, 2],
      [5, 0],
    ],
  );
  assert.equal(b.observe().targetStacks?.电磁爆发, undefined);
  assert.equal(b.observe().targetStacks?.电磁效应.stacks, 2);
  const damage = settleDamage(model.id, {}, result.events, setup, 'glacio');
  assert.equal(damage.totalExpected, null);
  assert.deepEqual(
    damage.unresolved.map(d => d.reason),
    ['missing_electro_rage_multiplier'],
  );
  assert.equal(Math.round(damage.unresolved[0].expectedWithoutRage ?? 0), 5970);
  assert.equal(Math.round(damage.subtotalExpected), 3053);
});

test('电磁扩容至13层后剩6层，按后台来源与当跳标记加深结算', () => {
  const marker: CharacterModel = {
    ...sanhua,
    onTargetEvent: e =>
      e.type === 'lockTarget' ? { targetMark: { source: 'mark', seconds: 30, statusAmplification: 0.3 } } : undefined,
    onCast: action =>
      action.handover
        ? { partyHitWindow: { source: 'window', seconds: 20, statusLimit: { source: 'cap', seconds: 15, stacks: 3 } } }
        : {},
  };
  const ally: CharacterModel = {
    ...verina,
    onHit: action => (action.input === 'basicAttack' ? { negativeStatus: { name: ELECTRO_FLARE, stacks: 3 } } : {}),
  };
  const team = startTeam(
    [
      { character: marker.id },
      { character: ally.id, level: 90, targetStacks: { 电磁效应: 10 } },
      { character: mortefi.id },
    ],
    id => ({ model: id === marker.id ? marker : id === ally.id ? ally : mortefi }),
  );
  assert.ok(team.act({ type: 'lockTarget' }).ok);
  assert.ok(team.swap(ally.id, 'intro').ok);
  assert.ok(team.act({ type: 'input', input: 'basicAttack' }).ok);
  assert.ok(team.swap(marker.id, 'normal').ok);
  const result = team.act(tick);
  assert.ok(result.ok);
  const event = result.events.find(e => e.type === 'electroFlareDamage');
  assert.ok(event && event.source === ally.id && event.stacks === 13 && event.level === 90);
  assert.equal(team.observe(marker.id).targetStacks?.电磁效应.stacks, 6);
  const damage = settleDamage(ally.id, {}, [[event]], { ...setup, level: 50 }, 'spectro');
  assert.ok(Math.abs((damage.totalExpected ?? 0) / 1.3 - 11940) < 1);
});

const convert: CharacterModel = {
  ...sanhua,
  resources: { ...sanhua.resources, meter: 100, charge: 10 },
  resonanceModes: ['电磁', '同奏'],
  onCombatState: active => (active ? { states: [{ name: 'battle' }] } : { removeStates: ['battle'] }),
  electroFlare: s =>
    s.resonanceMode === '电磁'
      ? {
          conversion: { resource: 'meter', source: 'convert' },
          preserve: s.states.has('battle'),
          fixedCrit: s.sequence >= 6 && s.states.has('battle') ? { critRate: 0.8, critDamage: 2.3 } : undefined,
          refill: s.states.has('field')
            ? { source: 'refill', mark: 'mark', ready: s.resources.charge.value === 10, cap: 16 }
            : undefined,
        }
      : undefined,
  onPartyStatusApplied: (e, s) =>
    e.status === ELECTRO_FLARE && e.origin !== sanhua.id && !s.states.has('field')
      ? {
          gains: [{ resource: 'charge', amount: e.added ?? 0 }],
          states: [{ name: `overflow:${e.burstAdded}` }],
        }
      : undefined,
  onCast: (a, s) =>
    a.input === 'dodge'
      ? { states: [{ name: 'field' }] }
      : a.input === 'jump'
        ? { removeStates: ['field'] }
        : a.input === 'resonanceSkill'
          ? { electroFlareDamage: s.resources.meter.value * 0.35 }
          : {},
};
const enemyApplier: CharacterModel = {
  ...mortefi,
  onCast: a => (a.input === 'dodge' ? { negativeStatus: { name: ELECTRO_FLARE, stacks: 5 } } : {}),
};
const dodge = { type: 'input', input: 'dodge' } as const;
test('队友电磁溢出即时转换，主动与自然跳伤各自归属，共享固定暴击，离战恢复衰减', () => {
  const t = startTeam(
    [{ character: mortefi.id, level: 90 }, { character: convert.id, sequence: 6, level: 90 }, { character: verina.id }],
    id => ({ model: id === convert.id ? convert : id === mortefi.id ? enemyApplier : verina }),
  );
  const read = () => t.observe(convert.id);
  assert.ok(t.act({ type: 'combatState', inCombat: true }).ok);
  for (let i = 0; i < 3; i++) assert.ok(t.act(dodge).ok);
  assert.equal(read().targetStacks?.电磁效应.stacks, 10);
  assert.equal(read().targetStacks?.电磁爆发, undefined);
  assert.equal(read().resources.meter.value, 5);
  assert.equal(read().resources.charge.value, 10);
  assert.ok(read().states.includes('overflow:5'));
  assert.ok(
    t.trace.some(
      step =>
        step.character === convert.id &&
        step.events.some(e => e.type === 'resource' && e.resource === 'meter' && e.origin === mortefi.id),
    ),
  );
  assert.ok(t.swap(convert.id, 'normal').ok);
  const cast = t.act({ type: 'input', input: 'resonanceSkill' });
  assert.ok(cast.ok);
  const extra = cast.events.find(e => e.type === 'electroFlareDamage');
  assert.ok(extra?.immediate && extra.source === convert.id && extra.rateMultiplier === 1.75);
  const periodic = t.act(tick);
  assert.ok(periodic.ok);
  const natural = periodic.events.find(e => e.type === 'electroFlareDamage');
  assert.ok(natural && natural.source === mortefi.id && natural.stacks === 10);
  assert.equal(natural.nextIntervalSeconds, 5);
  assert.equal(extra.nextIntervalSeconds, undefined);
  assert.deepEqual(natural.fixedCrit, { critRate: 0.8, critDamage: 2.3 });
  const amount = (e: typeof natural) => {
    const result = settleDamage(e.source, {}, [[e]], setup, 'electro').totalExpected;
    assert.ok(result !== null);
    return result;
  };
  assert.ok(Math.abs(amount(extra) / amount(natural) - 1.75) < 1e-8);
  assert.equal(read().targetStacks?.电磁效应.stacks, 10);
  assert.ok(t.act({ type: 'combatState', inCombat: false }).ok);
  const after = t.act(tick);
  assert.ok(after.ok);
  const decayed = after.events.find(e => e.type === 'electroFlareDamage');
  assert.ok(decayed && !decayed.fixedCrit);
  assert.ok(Math.abs(amount(natural) / amount(decayed) - 2.04) < 1e-8);
  assert.equal(read().targetStacks?.电磁效应.stacks, 5);
});
test('电磁仅按实际新增授予资源，零层补一，满资源时标记随上限扩容，退出清理', () => {
  const field: CharacterModel = {
    ...verina,
    onPartyStatus: e =>
      e.status === ELECTRO_FLARE && e.type === 'damage'
        ? { limit: { source: 'cap', stacks: 3, seconds: 15 } }
        : undefined,
  };
  const t = startTeam(
    [
      { character: mortefi.id, targetStacks: { 电磁效应: 8 } },
      { character: convert.id, resources: { charge: 8 } },
      { character: field.id },
    ],
    id => ({ model: id === convert.id ? convert : id === mortefi.id ? enemyApplier : field }),
  );
  assert.ok(t.act(dodge).ok);
  const read = () => t.observe(convert.id);
  assert.equal(read().resources.meter.value, 3);
  assert.ok(
    t.trace.some(step => step.events.some(e => e.type === 'resource' && e.resource === 'charge' && e.amount === 2)),
  );
  assert.ok(t.swap(convert.id, 'normal').ok);
  assert.ok(t.act({ type: 'combatState', inCombat: true }).ok);
  assert.ok(t.act(dodge).ok);
  assert.ok(read().debuffs.includes('mark'));
  assert.ok(t.expire(convert.id, 'mark').ok);
  assert.ok(!read().debuffs.includes('mark'));
  assert.ok(t.expire(convert.id, ELECTRO_FLARE).ok);
  assert.ok(read().debuffs.includes('mark'));
  assert.equal(read().targetStacks?.电磁效应.stacks, 10);
  assert.ok(t.act(tick).ok);
  assert.equal(read().targetStacks?.电磁效应.stacks, 13);
  assert.equal(read().targetStacks?.电磁爆发, undefined);
  assert.ok(t.act({ type: 'input', input: 'jump' }).ok);
  assert.ok(!read().debuffs.includes('mark'));
  assert.ok(t.expire(convert.id, ELECTRO_FLARE).ok);
  assert.equal(read().targetStacks, undefined);
  const solo = startBattle(convert, { character: convert.id });
  assert.ok(solo.input('dodge').ok);
  assert.equal(solo.observe().targetStacks?.电磁效应.stacks, 1);
  const off = startBattle(convert, { character: convert.id, resonanceMode: '同奏' });
  assert.ok(off.input('dodge').ok);
  assert.equal(off.observe().targetStacks, undefined);
});

test('满资源首次开场域先补12至13，转相追加5层全部转化，未满时只转化4层', () => {
  const model: CharacterModel = {
    ...convert,
    onPartyStatus: e =>
      e.type === 'applied' && e.status === ELECTRO_FLARE
        ? { limit: { source: 'cap', stacks: 3, seconds: 15 } }
        : undefined,
    onCast: a =>
      a.input === 'dodge'
        ? { states: [{ name: 'field' }], negativeStatus: { name: ELECTRO_FLARE, stacks: 5 } }
        : { negativeStatus: { name: ELECTRO_FLARE, stacks: 2 } },
  };
  for (const charge of [10, 9]) {
    const b = startBattle(model, { character: model.id, targetStacks: { 电磁效应: 8 }, resources: { charge } });
    assert.ok(b.input('basicAttack').ok);
    assert.ok(b.input('basicAttack').ok);
    assert.equal(b.observe().targetStacks?.电磁效应.stacks, 12);
    assert.equal(b.observe().resources.meter.value, 0);
    assert.ok(b.input('dodge').ok);
    assert.equal(b.observe().resources.meter.value, charge === 10 ? 5 : 4);
    assert.equal(b.observe().targetStacks?.电磁效应.stacks, 13);
    assert.equal(b.observe().debuffs.includes('mark'), charge === 10);
    if (charge === 10) {
      assert.ok(b.run([{ type: 'stateExpired', state: 'mark' }]).ok);
      assert.ok(b.input('dodge').ok);
      assert.ok(!b.observe().debuffs.includes('mark'));
    }
  }
});

test('转相先观察空目标再追加电磁，电磁爆发按实际新增转化，旧目标标记不跨目标', () => {
  const model: CharacterModel = {
    ...convert,
    onCast: () => ({ states: [{ name: 'field' }], negativeStatus: { name: ELECTRO_FLARE, stacks: 5 } }),
  };
  const b = startBattle(model, { character: model.id, resources: { charge: 10 } });
  const result = b.input('dodge');
  assert.ok(result.ok);
  assert.equal(b.observe().resources.meter.value, 5);
  assert.equal(b.observe().targetStacks?.电磁效应.stacks, 10);
  assert.ok(b.run([{ type: 'defeat' }]).ok);
  assert.equal(b.observe().targetStacks?.电磁效应.stacks, 10);
  assert.equal(b.observe().resources.meter.value, 5);
  const capped = startBattle(model, { character: model.id, targetStacks: { 电磁效应: 10, 电磁爆发: 9 } });
  assert.ok(capped.input('dodge').ok);
  assert.equal(capped.observe().resources.meter.value, 1);
  assert.equal(capped.observe().targetStacks?.电磁爆发, undefined);
});

test('前台电磁加深同名取最高，按跳伤时的前台读取，切回与到期独立', () => {
  const data = { id: 1, source: 'field', version: '1', dataVersion: '1' } as const;
  const equipment = {
    weapon: {
      ...data,
      rank: 1,
      effects: [
        {
          key: 'window',
          trigger: ['applyNegativeStatus'],
          appliedStatus: ELECTRO_FLARE,
          window: true,
          seconds: 30,
          interval: 0.1,
          hitTiming: true,
        },
        {
          key: 'amp',
          passive: true,
          activeOnly: true,
          requiresWindow: 'window',
          stat: 'electroFlareAmplification',
          value: 0.3,
        },
      ],
    },
    sonata: {
      ...data,
      pieces: 5,
      passive: true,
      requiresWindow: 'window',
      stat: 'electroFlareAmplification',
      value: 0.2,
    },
  } as const;
  const holder: CharacterModel = { ...enemyApplier, onHit: () => ({ electroFlareDamage: 1.5 }) };
  const t = startTeam(
    [{ character: holder.id, equipment }, { character: convert.id }, { character: verina.id }],
    id => ({ model: id === holder.id ? holder : id === convert.id ? convert : verina }),
  );
  assert.ok(t.act({ type: 'combatState', inCombat: true }).ok);
  assert.ok(t.act(dodge).ok);
  const hit = t.act({ type: 'input', input: 'basicAttack' });
  assert.ok(hit.ok);
  assert.ok(!hit.events.find(e => e.type === 'hit')?.modifiers.some(m => m.source === 'field'));
  assert.deepEqual(
    hit.events.find(e => e.type === 'electroFlareDamage')?.modifiers.map(m => m.value),
    [0.3],
  );
  const read = () => {
    const r = t.act(tick);
    assert.ok(r.ok);
    const e = r.events.find(e => e.type === 'electroFlareDamage');
    assert.ok(e);
    return settleDamage(e.source, {}, [[e]], setup, 'electro').totalExpected ?? 0;
  };
  const boosted = read();
  assert.ok(t.swap(convert.id, 'normal').ok);
  assert.ok(t.act(dodge).ok);
  const base = read();
  assert.ok(Math.abs(boosted / base - 1.3) < 1e-9);
  assert.ok(t.swap(holder.id, 'normal').ok);
  assert.equal(read(), boosted);
  assert.ok(t.expire(holder.id, 'window').ok);
  assert.equal(read(), base);
});

test('公开工具对非导电角色初始电磁使用独立抗性', async () => {
  const tool = combatTool(toolText('zh'));
  const options = { character: 1508, targetStacks: { 电磁效应: 4 }, steps: [tick] };
  const result = await tool.execute(options);
  assert.ok(result.ok);
  assert.equal(Math.round(result.damage?.totalExpected ?? 0), 2778);
  const custom = await tool.execute({
    ...options,
    enemy: { enemyLevel: 100, havocResistance: 0.1, electroResistance: 0.2 },
  });
  assert.equal(Math.round(custom.damage?.totalExpected ?? 0), 2469);
});
