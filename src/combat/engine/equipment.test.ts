import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanhua } from '../characters/1_0/散华/index.ts';
import { mortefi } from '../characters/1_0/莫特斐/index.ts';
import { verina } from '../characters/1_0/维里奈/index.ts';
import { 无常凶鹭 } from '../echoes/无常凶鹭/index.ts';
import { startBattle } from './battle.ts';
import type { CharacterModel } from './model.ts';
import { settleDamage } from './settlement.ts';
import { startTeam } from './team.ts';

test('按伤害类别延长窗口，只有成功延长才给全队增益，重开后恢复次数', () => {
  const b = startBattle(sanhua, {
    character: sanhua.id,
    equipment: {
      weapon: {
        id: 1,
        version: '1',
        dataVersion: '1',
        rank: 1,
        source: 'weapon',
        effects: [
          {
            trigger: ['basicAttack'],
            seconds: 6,
            stat: 'liberationBonus',
            value: 0.24,
            extend: { damageType: 'heavy', seconds: 4, max: 1 },
            onExtendBuffs: [
              { source: 'team', stat: 'fusionBonus', value: 0.24, seconds: 30, scope: 'team', uniqueTeam: true },
            ],
          },
        ],
      },
    },
  });
  function heavy(extended: boolean) {
    const result = b.input('heavyAttack');
    assert.ok(result.ok);
    assert.deepEqual(
      result.events.flatMap(e =>
        e.type === 'equipment' && e.extensionSeconds ? [[e.seconds, e.extensionSeconds]] : [],
      ),
      extended ? [[10, 4]] : [],
    );
    assert.equal(result.events.filter(e => e.type === 'buff' && e.source === 'team').length, extended ? 1 : 0);
    if (extended)
      assert.deepEqual(
        result.events.filter(e => e.type === 'hit').map(e => e.modifiers.some(m => m.source === 'team')),
        [false, true, true, true, true],
      );
  }
  heavy(false);
  assert.ok(b.input('basicAttack').ok);
  heavy(true);
  assert.ok(b.assumeStateExpired('team').ok);
  heavy(false);
  assert.ok(b.input('basicAttack').ok);
  heavy(true);
  assert.ok(b.assumeStateExpired('weapon').ok);
  heavy(false);
});

test('装备窗口内逐击读取实际风蚀层数，加深与无视防御分别判断', () => {
  const model: CharacterModel = {
    ...sanhua,
    onHit(a, _, index) {
      if (a.input !== 'heavyAttack') return {};
      if (index === 0) return { erosion: { stacks: 1 } };
      if (index === 1) return { erosion: { clear: true } };
      return {};
    },
  };
  const b = startBattle(model, {
    character: model.id,
    targetStates: ['风蚀效应'],
    equipment: {
      weapon: {
        id: 1,
        version: '1',
        dataVersion: '1',
        source: 'weapon',
        rank: 1,
        effects: [
          { key: 'window', trigger: ['basicAttack'], window: true, seconds: 15, stat: 'defenseIgnore', value: 0.08 },
          {
            key: 'conditional',
            passive: true,
            requiresWindow: 'window',
            minErosionStacks: 1,
            stat: 'amplification',
            value: 0.2,
          },
        ],
      },
    },
  });
  const start = b.input('basicAttack');
  assert.ok(start.ok);
  assert.deepEqual(
    start.events.find(e => e.type === 'hit')?.modifiers.map(m => m.stat),
    ['defenseIgnore'],
  );
  const during = b.input('heavyAttack');
  assert.ok(during.ok);
  assert.deepEqual(
    during.events.filter(e => e.type === 'hit').map(h => h.modifiers.map(m => m.stat)),
    [['defenseIgnore'], ['defenseIgnore', 'amplification'], ['defenseIgnore'], ['defenseIgnore'], ['defenseIgnore']],
  );
  assert.ok(b.assumeStateExpired('window').ok);
  const after = b.input('heavyAttack');
  assert.ok(after.ok);
  assert.ok(after.events.filter(e => e.type === 'hit').every(h => h.modifiers.length === 0));
});

test('角色击败事件先读取层数，再与装备触发一并记账，无可用效果时拒绝', () => {
  const model: CharacterModel = {
    ...sanhua,
    onDefeat: s =>
      s.erosionStacks
        ? {
            erosion: { clear: true },
            states: [{ name: 'stored', seconds: 10 }],
            gains: [{ resource: '透视', amount: s.erosionStacks }],
          }
        : undefined,
  };
  const options = { character: model.id, targetStacks: { 风蚀效应: 2 } };
  const b = startBattle(model, options);
  const first = b.assumeDefeat();
  assert.ok(first.ok);
  assert.equal(b.observe().resources.透视.value, 2);
  assert.equal(b.observe().erosion, undefined);
  assert.deepEqual(b.observe().states, ['stored']);
  const before = b.record();
  assert.equal(b.assumeDefeat().ok, false);
  assert.deepEqual(b.record(), before);
  const both = startBattle(model, {
    ...options,
    equipment: {
      weapon: {
        id: 1,
        version: '1',
        dataVersion: '1',
        source: 'weapon',
        rank: 1,
        defeatStacks: 1,
        stat: 'attackPercent',
        value: 0.1,
      },
    },
  });
  assert.ok(both.assumeDefeat().ok);
  assert.equal(both.observe().equipment?.stacks.weapon, 1);
  assert.equal(both.observe().resources.透视.value, 2);
  assert.equal(startBattle(model, { ...options, active: false }).assumeDefeat().ok, false);
});

test('施放时按生命上限限血和固定回复，逐击检查血线，不产生受击或治疗事件', () => {
  const model: CharacterModel = {
    ...sanhua,
    onCast: a => (a.input === 'basicAttack' ? { hpChange: { capRatio: 0.5 } } : { hpChange: { restoreRatio: 0.5 } }),
  };
  for (const current of [undefined, 250, 500, 750, 1000]) {
    const b = startBattle(model, {
      character: model.id,
      hp: current === undefined ? undefined : { current, max: 1000 },
      healingStats: { attack: 100, baseAttack: 100, healingBonus: 1, skillLevels: {} },
      equipment: {
        weapon: {
          id: 1,
          version: '1',
          dataVersion: '1',
          source: 'weapon',
          rank: 1,
          passive: true,
          hpAbove: 0.5,
          stat: 'critRate',
          value: 0.2,
          onHeal: { scope: 'team', source: 'heal', stat: 'attackPercent', value: 0.15, seconds: 20 },
        },
      },
    });
    const down = b.input('basicAttack');
    assert.ok(down.ok);
    assert.equal(b.observe().hp?.current, current === undefined ? undefined : Math.min(current, 500));
    assert.equal(
      down.events.some(e => e.type === 'hpChange'),
      current !== undefined && current > 500,
    );
    assert.deepEqual(down.events.find(e => e.type === 'hit')?.modifiers, []);
    const up = b.input('resonanceSkill');
    assert.ok(up.ok);
    assert.equal(b.observe().hp?.current, current === undefined ? undefined : Math.min(1000, current + 500));
    assert.equal(
      up.events.find(e => e.type === 'hit')?.modifiers.some(m => m.source === 'weapon'),
      current !== undefined,
    );
    assert.ok(
      ![...down.events, ...up.events].some(e => e.type === 'damageTaken' || e.type === 'healing' || e.type === 'buff'),
    );
  }
});

test('可单独排除闪反触发普攻装备，保留其他普攻和反击效果，已生效增益不被清除', () => {
  const b = startBattle(sanhua, {
    character: sanhua.id,
    equipment: {
      weapon: {
        id: 1,
        version: '1',
        dataVersion: '1',
        rank: 1,
        source: 'weapon',
        effects: [
          {
            key: 'plain',
            trigger: ['basicAttack'],
            excludeCounter: true,
            stat: 'defenseIgnore',
            value: 0.08,
            seconds: 6,
          },
          { key: 'normal', trigger: ['basicAttack'], stat: 'critDamage', value: 0.1, seconds: 6 },
          { key: 'counter', onCounter: true, stat: 'attackPercent', value: 0.2, seconds: 6 },
        ],
      },
    },
  });
  for (const dodge of [true, false, true]) {
    if (dodge) assert.ok(b.assumeDodgeSuccess().ok);
    const r = b.input('basicAttack');
    assert.ok(r.ok);
    assert.deepEqual(
      r.events.filter(e => e.type === 'equipment').map(e => e.key),
      dodge ? ['normal', 'counter'] : ['plain', 'normal'],
    );
  }
  assert.equal(b.observe().equipment?.stacks.plain, 1);
});

const guard = {
  ...无常凶鹭(5),
  source: 'guard',
  element: 'glacio',
  attribute: 'defense',
  lead: [
    { stat: 'defPercent', value: 0.2 },
    { stat: 'attackPercent', value: 0.5 },
  ],
  buffs: [{ source: 'shield', scope: 'active', stat: 'damageBonus', value: 0.1, seconds: 15, hitsRemaining: 3 }],
} as const;

test('防御声骸按实际属性与抗性结算，次数和自然到期不影响声骸冷却', () => {
  const b = startBattle(mortefi, { character: mortefi.id, equipment: { echo: guard } });
  const cast = b.execute('guard');
  assert.ok(cast.ok);
  const panel = {
    level: 90,
    attack: 1000,
    defense: 500,
    baseDefense: 400,
    critRate: 0,
    critDamage: 1.5,
    fusionBonus: 1,
    glacioBonus: 0.2,
    skillLevels: {},
    enemy: { id: 'enemy', level: 90, fusionResistance: 0.3, glacioResistance: 0.1 },
  };
  const damage = settleDamage(mortefi.id, {}, [cast.events], panel, 'fusion');
  assert.equal(damage.hits[0].input.attribute, 580);
  assert.equal(damage.hits[0].input.resistance, 0.1);
  assert.equal(damage.hits[0].input.bonus, 0.2);
  assert.ok(b.assumeDamageTaken().ok);
  assert.equal(b.observe().buffs[0].hitsRemaining, 2);
  assert.ok(b.assumeCooldownReady('guard').ok);
  assert.ok(b.execute('guard').ok);
  assert.equal(b.observe().buffs[0].hitsRemaining, 3);
  assert.ok(b.assumeStateExpired('shield').ok);
  assert.equal(b.assumeDamageTaken().ok, false);
  assert.equal(b.execute('guard').ok, false);
});

test('前台护盾跨切换累计受击，第三次受击只改变后续命中', () => {
  const receiver: CharacterModel = {
    ...sanhua,
    actions: sanhua.actions.map(a => (a.id === '重击' ? { ...a, incomingHit: true } : a)),
  };
  const team = startTeam(
    [{ character: mortefi.id, equipment: { echo: guard } }, { character: receiver.id }, { character: verina.id }],
    id => ({ model: id === mortefi.id ? mortefi : id === receiver.id ? receiver : verina }),
  );
  assert.ok(team.act({ type: 'execute', action: 'guard' }).ok);
  assert.ok(team.act({ type: 'damageTaken' }).ok);
  assert.ok(team.swap(verina.id, 'normal').ok);
  assert.ok(team.act({ type: 'damageTaken' }).ok);
  assert.ok(team.swap(receiver.id, 'normal').ok);
  assert.equal(team.observe(mortefi.id).buffs[0].hitsRemaining, 1);
  const attack = team.act({ type: 'input', input: 'heavyAttack' });
  assert.ok(attack.ok);
  const hits = attack.events.filter(e => e.type === 'hit');
  assert.deepEqual(
    hits.map(hit => hit.modifiers.some(m => m.source === 'shield')),
    [true, false, false, false, false],
  );
  assert.deepEqual(team.observe(mortefi.id).buffs, []);
  const spent = team.trace.flatMap(step => step.events).filter(e => e.type === 'buffHit');
  assert.deepEqual(
    spent.map(e => e.remaining),
    [2, 1, 0],
  );
  assert.equal(team.act({ type: 'damageTaken' }).ok, false);
});

const model: CharacterModel = {
  ...sanhua,
  actions: sanhua.actions.map(action =>
    action.input === 'resonanceSkill' || action.input === 'liberation' ? { ...action, echoCast: true } : action,
  ),
};

function battle(cooldowns: string[] = []) {
  return startBattle(model, {
    character: model.id,
    cooldowns,
    equipment: {
      echo: 无常凶鹭(5),
      weapon: {
        id: 1,
        source: 'weapon',
        rank: 1,
        version: '1',
        dataVersion: '1',
        effects: [
          { key: 'window', trigger: ['intro', 'basicAttack'], window: true, seconds: 10, clearOnExit: true },
          {
            key: 'buff',
            trigger: ['echoCast'],
            requiresWindow: 'window',
            distinctCasts: true,
            interval: 10,
            seconds: 10,
            max: 2,
            clearOnExit: true,
            stats: [{ stat: 'basicBonus', value: 0.4, perStack: false }],
            atMax: [{ stat: 'havocResistance', value: -0.12 }],
          },
        ],
      },
    },
  });
}

test('施放窗口独立到期，同名不叠层，满层后不再刷新', () => {
  const b = battle();
  assert.ok(b.input('liberation').ok);
  assert.deepEqual(b.observe().equipment?.stacks, {});
  assert.ok(b.input('basicAttack').ok);
  assert.ok(b.input('resonanceSkill').ok);
  const first = b.observe().equipment;
  assert.deepEqual(first?.castSources?.buff, ['朔雪永冻']);
  assert.deepEqual(first?.cooldowns, ['buff']);
  assert.ok(b.assumeCooldownReady('resonanceSkill').ok);
  const repeat = b.input('resonanceSkill');
  assert.ok(repeat.ok);
  assert.ok(!repeat.events.some(e => e.type === 'equipment' && e.key === 'buff'));
  assert.ok(b.assumeStateExpired('window').ok);
  assert.ok(b.assumeCooldownReady('liberation').ok);
  assert.ok(b.input('liberation').ok);
  assert.equal(b.observe().equipment?.stacks.buff, 1);
  const basic = b.input('basicAttack');
  assert.ok(basic.ok);
  assert.ok(basic.events.find(e => e.type === 'hit')?.modifiers.some(m => m.stat === 'basicBonus' && m.value === 0.4));
  const echo = b.execute('无常凶鹭');
  assert.ok(echo.ok);
  assert.ok(
    echo.events.find(e => e.type === 'echoHit')?.modifiers.some(m => m.stat === 'havocResistance' && m.value === -0.12),
  );
  assert.deepEqual(b.observe().equipment?.castSources?.buff, ['朔雪永冻', '无常凶鹭']);
  assert.deepEqual(first?.castSources?.buff, ['朔雪永冻']);
  assert.ok(b.assumeCooldownReady('buff').ok);
  assert.ok(b.assumeCooldownReady('liberation').ok);
  const full = b.input('liberation');
  assert.ok(full.ok);
  assert.ok(!full.events.some(e => e.type === 'equipment' && e.key === 'buff'));
  assert.equal(b.observe().equipment?.cooldowns, undefined);
  const next = b.input('basicAttack');
  assert.ok(next.ok);
  assert.equal(next.events.find(e => e.type === 'hit')?.modifiers.find(m => m.stat === 'basicBonus')?.value, 0.4);
  assert.ok(b.assumeStateExpired('buff').ok);
  assert.equal(b.observe().equipment?.castSources, undefined);
  assert.ok(b.assumeCooldownReady('resonanceSkill').ok);
  assert.ok(b.input('resonanceSkill').ok);
  assert.equal(b.observe().equipment?.stacks.buff, 1);
});

test('切出清除窗口和施放记录，首次叠层冷却独立于切换与到期', () => {
  for (const initial of [false, true]) {
    const b = battle(initial ? ['buff'] : []);
    if (!initial) {
      assert.ok(b.input('basicAttack').ok);
      assert.ok(b.input('resonanceSkill').ok);
    }
    assert.ok(b.input('swapOut').ok);
    assert.equal(b.observe().equipment?.windows, undefined);
    assert.equal(b.observe().equipment?.castSources, undefined);
    assert.ok(b.input('intro').ok);
    assert.deepEqual(b.observe().equipment?.windows, ['window']);
    assert.ok(b.input('liberation').ok);
    assert.equal(b.observe().equipment?.stacks.buff, undefined);
    assert.ok(b.assumeCooldownReady('buff').ok);
    assert.equal(b.assumeCooldownReady('buff').ok, false);
    assert.ok(b.execute('无常凶鹭').ok);
    assert.equal(b.observe().equipment?.stacks.buff, 1);
    assert.ok(b.assumeStateExpired('buff').ok);
    assert.deepEqual(b.observe().equipment?.cooldowns, ['buff']);
  }
});
