import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Character } from '../../shared/protocol.ts';
import { prepareCombatant } from '../builds/combatant.ts';
import { preparePanel } from '../builds/panel.ts';
import { createBattle, createTeam, settleCharacterDamage, type BattleEvent } from '../index.ts';
import { FOUR_STAR_CONCERTO_ONLY, FOUR_STAR_COVERAGE, FOUR_STAR_WEAPON_IDS, fourStarWeapon } from './families.ts';

const expectedIds = [
  21010024, 21010034, 21010044, 21010064, 21010074, 21010084, 21010094, 21010104, 21020017, 21020024, 21020034,
  21020044, 21020064, 21020074, 21020084, 21020094, 21020104, 21030024, 21030034, 21030044, 21030064, 21030074,
  21030084, 21030094, 21030104, 21040024, 21040034, 21040044, 21040064, 21040074, 21040084, 21040094, 21040104,
  21050017, 21050024, 21050027, 21050034, 21050044, 21050064, 21050074, 21050084, 21050094, 21050104,
];

const base: Character = {
  id: 1604,
  name: '漂泊者',
  level: 90,
  breach: 6,
  starLevel: 5,
  element: { id: 6, name: '湮灭' },
  weaponType: { id: 1, name: '长刃' },
  chainUnlocked: 0,
  chains: [],
  skillBreakList: [],
  skills: [],
  attributes: [],
  echoes: { cost: 0, items: [] },
};
const verina: Character = {
  ...base,
  id: 1503,
  name: '维里奈',
  element: { id: 5, name: '衍射' },
  skills: [
    { type: '常态攻击', name: '育苗', level: 10 },
    { type: '共鸣技能', name: '扩繁试验', level: 10 },
    { type: '共鸣解放', name: '草木生长', level: 10 },
    { type: '变奏技能', name: '蔓延', level: 10 },
    { type: '共鸣回路', name: '星星花绽放', level: 10 },
  ],
};

function build(c: Character, id: number, rank = 1): Character {
  return {
    ...c,
    weapon: {
      id,
      name: String(id),
      typeId: 1,
      starLevel: 4,
      level: 90,
      breach: 6,
      resonanceLevel: rank,
      mainStats: [],
    },
  };
}
function prepared(id: number, rank = 1, c: Character = base) {
  return prepareCombatant(build(c, id, rank), { enemyLevel: 100 });
}
function battle(id: number, rank = 1, options: Partial<Parameters<typeof createBattle>[0]> = {}, c: Character = base) {
  const p = prepared(id, rank, c);
  return createBattle({
    character: c.id,
    equipment: p.equipment,
    healingStats: p.healingStats,
    ...(c.id === 1503 ? { energyRegen: 1 } : {}),
    ...options,
  });
}
function mods(hit: BattleEvent, source: string) {
  if (hit.type !== 'hit' && hit.type !== 'outroHit' && hit.type !== 'echoHit') return [];
  return hit.modifiers.filter(m => m.source === source).map(({ stat, value }) => ({ stat, value }));
}
function hits(events: readonly BattleEvent[]) {
  return events.filter(e => e.type === 'hit');
}
function healings(events: readonly BattleEvent[]) {
  return events.filter(e => e.type === 'healing');
}

test('四星覆盖清单、43 把注册与面板：38 把覆盖条件效果，5 把仅回协奏保留未计入项', () => {
  assert.deepEqual(
    [...FOUR_STAR_WEAPON_IDS].sort((a, b) => a - b),
    expectedIds,
  );
  assert.deepEqual(
    FOUR_STAR_COVERAGE.map(([id]) => id).sort((a, b) => a - b),
    expectedIds,
  );
  assert.deepEqual(
    [...FOUR_STAR_CONCERTO_ONLY].sort((a, b) => a - b),
    [21010024, 21020024, 21030024, 21040024, 21050024],
  );
  assert.equal(FOUR_STAR_COVERAGE.filter(([, , , modeled]) => modeled).length, 38);
  const concerto = new Set<number>(FOUR_STAR_CONCERTO_ONLY);

  for (const [id, name, , modeled] of FOUR_STAR_COVERAGE) {
    for (const rank of [1, 2, 3, 4, 5]) {
      const model = fourStarWeapon(id, rank);
      assert.equal(model.id, id);
      assert.equal(model.source, name);
      assert.equal(model.rank, rank);
      assert.equal(model.version, '1');
      assert.equal(model.dataVersion, '3.8');
      assert.equal('effects' in model && model.effects ? model.effects.length > 0 : false, modeled);

      const c = build(base, id, rank);
      const panel = preparePanel(c);
      assert.deepEqual(panel.gaps, [], `${name} rank ${rank}`);
      assert.ok(panel.excluded.includes('weapon_conditional'), `${name} keeps conditional`);
      const weaponContributions = panel.contributions.filter(entry => entry.source === 'weapon');
      assert.equal(weaponContributions.length, 2, `${name} base and secondary`);
      assert.ok(weaponContributions.some(entry => entry.stat === '攻击' && entry.unit === 'base' && entry.value > 0));
      if (rank > 1)
        assert.deepEqual(
          weaponContributions,
          panel.contributions.filter(entry => entry.source === 'weapon'),
        );

      const prep = prepared(id, rank);
      if (concerto.has(id)) {
        assert.equal(prep.equipment.weapon, undefined);
        assert.ok(prep.panel.excluded.includes('weapon_conditional'));
      } else {
        assert.equal(prep.equipment.weapon?.id, id);
        assert.ok(!prep.panel.excluded.includes('weapon_conditional'));
      }
    }
    assert.throws(() => fourStarWeapon(id, 0), /weapon_rank/);
    assert.throws(() => fourStarWeapon(id, 6), /weapon_rank/);
    assert.throws(() => fourStarWeapon(id, 1.5), /weapon_rank/);
  }
  assert.throws(() => fourStarWeapon(21049999, 1), /unknown_weapon/);
});

test('五把仅回协奏武器不产生额外战斗状态，保留未计入项', () => {
  for (const id of FOUR_STAR_CONCERTO_ONLY) {
    const b = battle(id);
    const result = b.input('resonanceSkill');
    assert.ok(result.ok);
    assert.deepEqual(b.observe().equipment, { stacks: {} });
    assert.ok(!result.events.some(e => e.type === 'equipment'));
    assert.ok(!result.events.some(e => e.type === 'cooldown' && !['resonanceSkill', 'liberation'].includes(e.group)));
    assert.ok(b.observe().cooldowns.every(group => group === 'resonanceSkill'));
    assert.ok(prepared(id).panel.excluded.includes('weapon_conditional'));
    assert.equal(b.assumeCooldownReady('奇幻变奏').ok, false);
  }
});

test('施放战技回固定共鸣能量并提升攻击：五把同族精炼、封顶、20 秒触发间隔独立', () => {
  const ids = [21010084, 21020084, 21030084, 21040084, 21050084];
  const names = ['凋亡频移', '永续坍缩', '悖论喷流', '尘云旋臂', '核熔星盘'];
  const energyTable = [6, 7, 8, 9, 10];
  const atkTable = [0.1, 0.125, 0.15, 0.175, 0.2];
  for (const [index, id] of ids.entries()) {
    const name = names[index];
    for (const rank of [1, 2, 3, 4, 5]) {
      const energy = energyTable[rank - 1];
      const atk = atkTable[rank - 1];
      const b = battle(id, rank);
      const first = b.input('resonanceSkill');
      assert.ok(first.ok);
      const fixed = first.events.find(e => e.type === 'resource' && e.kind === 'fixed');
      assert.ok(fixed?.type === 'resource');
      assert.equal(fixed.source, `fixed:${name}`);
      assert.equal(fixed.base, energy);
      assert.equal(fixed.efficiency, undefined);
      assert.equal(fixed.overflow, 0);
      assert.equal(b.observe().equipment?.stacks[name], 1);
      assert.ok(b.observe().cooldowns.includes(name));
      for (const hit of hits(first.events)) assert.deepEqual(mods(hit, name), [{ stat: 'attackPercent', value: atk }]);

      assert.ok(b.assumeCooldownReady('resonanceSkill').ok);
      const second = b.input('resonanceSkill');
      assert.ok(second.ok);
      assert.ok(!second.events.some(e => e.type === 'resource' && e.kind === 'fixed'));
      assert.equal(b.observe().equipment?.stacks[name], 1);
      for (const hit of hits(second.events)) assert.deepEqual(mods(hit, name), [{ stat: 'attackPercent', value: atk }]);

      assert.ok(b.assumeCooldownReady(name).ok);
      assert.ok(b.assumeCooldownReady('resonanceSkill').ok);
      const third = b.input('resonanceSkill');
      assert.ok(third.ok);
      assert.ok(third.events.some(e => e.type === 'resource' && e.kind === 'fixed' && e.base === energy));
      assert.deepEqual(
        b.observe().cooldowns.filter(g => g === name),
        [name],
      );

      const capped = battle(id, rank, { resources: { resonance: 124 } });
      const cast = capped.input('resonanceSkill');
      assert.ok(cast.ok);
      const overflowFixed = cast.events.find(e => e.type === 'resource' && e.kind === 'fixed');
      assert.ok(overflowFixed?.type === 'resource');
      assert.equal(overflowFixed.overflow, 124 + energy - 125);
    }
  }
});

test('异常效应目标叠层：五把同族精炼、目标条件共享、每秒触发与显式到期', () => {
  const ids = [21010094, 21020094, 21030094, 21040094, 21050094];
  const names = ['容赦的沉思录', '风流的寓言诗', '叙别的罗曼史', '酩酊的英雄志', '虚饰的华尔兹'];
  const values = [0.04, 0.05, 0.06, 0.07, 0.08];
  for (const [index, id] of ids.entries()) {
    const name = names[index];
    for (const rank of [1, 2, 3, 4, 5]) {
      const value = values[rank - 1];
      const unmarked = battle(id, rank);
      assert.ok(unmarked.input('basicAttack').ok);
      assert.equal(unmarked.observe().equipment?.stacks[name], undefined);
      assert.ok(!unmarked.observe().cooldowns.includes(name));

      const b = battle(id, rank, { targetStates: ['异常效应'] });
      const first = b.input('basicAttack');
      assert.ok(first.ok);
      assert.ok(hits(first.events).every(hit => !hit.modifiers.some(m => m.source === name)));
      assert.equal(b.observe().equipment?.stacks[name], 1);
      assert.ok(b.observe().cooldowns.includes(name));
      const blocked = b.input('basicAttack');
      assert.ok(blocked.ok);
      assert.ok(hits(blocked.events).some(hit => mods(hit, name).some(m => m.value === value)));
      assert.equal(b.observe().equipment?.stacks[name], 1);
      for (const expected of [2, 3, 4, 4]) {
        assert.ok(b.assumeCooldownReady(name).ok);
        assert.ok(b.input('basicAttack').ok);
        assert.equal(b.observe().equipment?.stacks[name], expected);
      }
      assert.ok(b.assumeStateExpired(name).ok);
      assert.equal(b.observe().equipment?.stacks[name], undefined);
      assert.ok(b.observe().cooldowns.includes(name));
      assert.ok(b.assumeCooldownReady(name).ok);
      assert.ok(b.input('basicAttack').ok);
      assert.equal(b.observe().equipment?.stacks[name], 1);
    }
  }
});

test('变奏技能触发自身增益：五把同族精炼、普通切换不触发、防御与生命增益可观察', () => {
  const cases = [
    [
      21010044,
      '永夜长明',
      [
        { stat: 'attackPercent', values: [0.08, 0.1, 0.12, 0.14, 0.16] },
        { stat: 'defPercent', values: [0.15, 0.1875, 0.225, 0.2625, 0.3] },
      ],
    ],
    [21020044, '不归孤军', [{ stat: 'attackPercent', values: [0.15, 0.1875, 0.225, 0.2625, 0.3] }]],
    [21030044, '无眠烈火', [{ stat: 'resonanceSkillBonus', values: [0.2, 0.25, 0.3, 0.35, 0.4] }]],
    [21040044, '袍泽之固', [{ stat: 'liberationBonus', values: [0.2, 0.25, 0.3, 0.35, 0.4] }]],
    [
      21050044,
      '今州守望',
      [
        { stat: 'attackPercent', values: [0.08, 0.1, 0.12, 0.14, 0.16] },
        { stat: 'hpPercent', values: [0.1, 0.125, 0.15, 0.175, 0.2] },
      ],
    ],
  ] as const;
  for (const [id, name, rows] of cases) {
    for (const rank of [1, 2, 3, 4, 5]) {
      const expected = rows.map(row => ({ stat: row.stat, value: row.values[rank - 1] }));
      const normal = battle(id, rank, { active: false });
      assert.ok(normal.input('swapIn').ok);
      const normalHit = normal.input('basicAttack');
      assert.ok(normalHit.ok);
      assert.ok(hits(normalHit.events).every(hit => mods(hit, name).length === 0));

      const b = battle(id, rank, { active: false });
      const intro = b.input('intro');
      assert.ok(intro.ok);
      assert.equal(b.observe().equipment?.stacks[name], 1);
      const basicHit = b.input('basicAttack');
      assert.ok(basicHit.ok);
      const firstBasic = hits(basicHit.events)[0];
      assert.ok(firstBasic);
      if (id === 21030044) {
        const skill = b.input('resonanceSkill');
        assert.ok(skill.ok);
        assert.deepEqual(mods(hits(skill.events)[0], name), expected);
      } else if (id === 21040044) {
        const lib = b.input('liberation');
        assert.ok(lib.ok);
        assert.deepEqual(mods(hits(lib.events)[0], name), expected);
      } else {
        const attackMods = mods(firstBasic, name).filter(
          m => m.stat === 'attackPercent' || m.stat === 'defPercent' || m.stat === 'hpPercent',
        );
        assert.ok(attackMods.length > 0);
        assert.deepEqual(mods(firstBasic, name), expected);
      }
      assert.ok(b.assumeStateExpired(name).ok);
      const expired = b.input('basicAttack');
      assert.ok(expired.ok);
      assert.ok(hits(expired.events).every(hit => mods(hit, name).length === 0));
    }
  }
});

test('共鸣解放增益：五把武器精炼 1 至 5 的攻击、重击、解放与治疗加成', () => {
  const atkValues = [0.072, 0.111, 0.151, 0.19, 0.23];
  const secondValues = [0.108, 0.167, 0.226, 0.286, 0.345];
  for (const [id, name, secondStat] of [
    [21010104, '金穹', 'heavyBonus'],
    [21020104, '翼锋', 'liberationBonus'],
    [21040104, '凌空', 'liberationBonus'],
  ] as const) {
    for (const rank of [1, 2, 3, 4, 5]) {
      const b = battle(id, rank);
      const lib = b.input('liberation');
      assert.ok(lib.ok);
      for (const hit of hits(lib.events)) {
        const expected = [{ stat: 'attackPercent', value: atkValues[rank - 1] }];
        if (secondStat === 'liberationBonus') expected.push({ stat: 'liberationBonus', value: secondValues[rank - 1] });
        assert.deepEqual(mods(hit, name), expected);
      }
      if (secondStat === 'heavyBonus') {
        const heavy = b.input('heavyAttack');
        assert.ok(heavy.ok);
        assert.deepEqual(mods(hits(heavy.events)[0], name), [
          { stat: 'attackPercent', value: atkValues[rank - 1] },
          { stat: 'heavyBonus', value: secondValues[rank - 1] },
        ]);
      }
    }
  }
  for (const rank of [1, 2, 3, 4, 5]) {
    const b = battle(21050074, rank);
    const lib = b.input('liberation');
    assert.ok(lib.ok);
    for (const hit of hits(lib.events))
      assert.deepEqual(mods(hit, '清音'), [
        { stat: 'attackPercent', value: [0.15, 0.2325, 0.315, 0.3975, 0.48][rank - 1] },
      ]);

    const p = prepared(21050017, rank, verina);
    const v = createBattle({
      character: 1503,
      equipment: p.equipment,
      healingStats: p.healingStats,
      hp: { current: 500, max: 2000 },
    });
    const cast = v.input('liberation');
    assert.ok(cast.ok);
    assert.deepEqual(mods(hits(cast.events)[0], '渊海回声'), [
      { stat: 'healingBonus', value: [0.16, 0.2, 0.24, 0.28, 0.32][rank - 1] },
    ]);
    const heal = healings(cast.events).find(e => e.source === '草木生长');
    assert.ok(heal?.type === 'healing');
    const bonus = [0.16, 0.2, 0.24, 0.28, 0.32][rank - 1];
    const stats = p.healingStats;
    assert.ok(stats);
    const expected = (950 + 0.238 * stats.attack) * (1 + stats.healingBonus + bonus);
    assert.ok(Math.abs((heal.amount ?? 0) - expected) < 1e-8);
  }
});

test('施放战技增益：飞景、金掌、曜光的精炼、伤害类型过滤与独立冷却', () => {
  const cases = [
    [
      21020074,
      '飞景',
      [
        { stat: 'basicBonus', values: [0.2, 0.31, 0.42, 0.53, 0.64] },
        { stat: 'heavyBonus', values: [0.2, 0.31, 0.42, 0.53, 0.64] },
      ],
      10,
    ],
    [21040074, '金掌', [{ stat: 'liberationBonus', values: [0.18, 0.27, 0.36, 0.45, 0.54] }], 15],
    [
      21050104,
      '曜光',
      [
        { stat: 'attackPercent', values: [0.09, 0.139, 0.189, 0.238, 0.288] },
        { stat: 'basicBonus', values: [0.09, 0.139, 0.189, 0.238, 0.288] },
      ],
      10,
    ],
  ] as const;
  for (const [id, name, rows, seconds] of cases) {
    for (const rank of [1, 2, 3, 4, 5]) {
      const expected = rows.map(row => ({ stat: row.stat, value: row.values[rank - 1] }));
      const b = battle(id, rank);
      const skill = b.input('resonanceSkill');
      assert.ok(skill.ok);
      assert.equal(b.observe().equipment?.stacks[name], 1);
      if (id === 21050104) {
        assert.deepEqual(mods(hits(skill.events)[0], name), [
          { stat: 'attackPercent', value: rows[0].values[rank - 1] },
        ]);
      } else {
        assert.ok(hits(skill.events).every(hit => mods(hit, name).length === 0));
      }
      const basic = b.input('basicAttack');
      assert.ok(basic.ok);
      const basicMods = mods(hits(basic.events)[0], name);
      if (id === 21020074) assert.deepEqual(basicMods, [{ stat: 'basicBonus', value: rows[0].values[rank - 1] }]);
      if (id === 21040074) assert.deepEqual(basicMods, []);
      if (id === 21050104) assert.deepEqual(basicMods, expected);
      if (id === 21020074) {
        const heavy = b.input('heavyAttack');
        assert.ok(heavy.ok);
        assert.deepEqual(mods(hits(heavy.events)[0], name), [{ stat: 'heavyBonus', value: rows[1].values[rank - 1] }]);
      }
      if (id === 21040074) {
        const lib = b.input('liberation');
        assert.ok(lib.ok);
        assert.deepEqual(mods(hits(lib.events)[0], name), expected);
      }
      if (id === 21020074) {
        assert.ok(b.observe().cooldowns.includes(name));
        assert.ok(b.assumeCooldownReady('resonanceSkill').ok);
        const blocked = b.input('resonanceSkill');
        assert.ok(blocked.ok);
        assert.ok(blocked.events.some(e => e.type === 'equipment' && e.stacks === 1) === false);
        assert.ok(b.assumeCooldownReady(name).ok);
        assert.ok(b.assumeCooldownReady('resonanceSkill').ok);
        const again = b.input('resonanceSkill');
        assert.ok(again.ok);
        assert.ok(again.events.some(e => e.type === 'equipment' && e.source === name && e.seconds === seconds));
      }
    }
  }
});

test('普攻与重击命中叠层：纹秋、奔雷、阳焰、异度的精炼、逐击时序、上限和触发间隔', () => {
  const cases = [
    [21010074, '纹秋', [{ stat: 'attackPercent', values: [0.04, 0.062, 0.084, 0.106, 0.128] }], 5, 7],
    [21030074, '奔雷', [{ stat: 'resonanceSkillBonus', values: [0.07, 0.11, 0.15, 0.19, 0.23] }], 3, 10],
    [
      21030104,
      '阳焰',
      [
        { stat: 'attackPercent', values: [0.022, 0.034, 0.047, 0.059, 0.072] },
        { stat: 'heavyBonus', values: [0.022, 0.034, 0.047, 0.059, 0.072] },
      ],
      4,
      7,
    ],
    [21050064, '异度', [{ stat: 'healingBonus', values: [0.03, 0.0375, 0.045, 0.0525, 0.06] }], 3, 8],
  ] as const;
  for (const [id, name, rows, max, seconds] of cases) {
    for (const rank of [1, 2, 3, 4, 5]) {
      const value = rows[0].values[rank - 1];
      const basicRows = rows.filter(row => row.stat === 'attackPercent' || row.stat === 'healingBonus');
      const b = battle(id, rank);
      const first = b.input('basicAttack');
      assert.ok(first.ok);
      assert.ok(hits(first.events).every(hit => mods(hit, name).length === 0));
      assert.equal(b.observe().equipment?.stacks[name], 1);
      assert.ok(b.observe().cooldowns.includes(name));
      assert.ok(b.assumeCooldownReady(name).ok);
      const second = b.input('basicAttack');
      assert.ok(second.ok);
      const secondHits = hits(second.events);
      assert.equal(secondHits.length, 2);
      assert.deepEqual(
        mods(secondHits[0], name),
        basicRows.map(row => ({ stat: row.stat, value })),
      );
      assert.deepEqual(
        mods(secondHits[1], name),
        basicRows.map(row => ({ stat: row.stat, value: value * 2 })),
      );
      assert.equal(b.observe().equipment?.stacks[name], 2);
      for (const expected of [3, 4, 5].filter(n => n <= max)) {
        assert.ok(b.assumeCooldownReady(name).ok);
        assert.ok(b.input('basicAttack').ok);
        assert.equal(b.observe().equipment?.stacks[name], expected);
      }
      assert.ok(b.assumeCooldownReady(name).ok);
      assert.ok(b.input('basicAttack').ok);
      assert.equal(b.observe().equipment?.stacks[name], max);
      assert.ok(b.assumeStateExpired(name).ok);
      assert.ok(b.observe().cooldowns.includes(name));
      assert.ok(b.assumeCooldownReady(name).ok);
      assert.ok(b.input('basicAttack').ok);
      assert.equal(b.observe().equipment?.stacks[name], 1);

      const trigger = battle(id, rank).input('basicAttack');
      assert.ok(trigger.ok);
      const event = trigger.events.find(e => e.type === 'equipment' && e.source === name);
      assert.ok(event?.type === 'equipment');
      assert.equal(event.seconds, seconds);

      if (id === 21030074) {
        const skill = battle(id, rank);
        assert.ok(skill.input('basicAttack').ok);
        const cast = skill.input('resonanceSkill');
        assert.ok(cast.ok);
        assert.deepEqual(mods(hits(cast.events)[0], name), [{ stat: 'resonanceSkillBonus', value }]);
        const heavy = battle(id, rank);
        assert.ok(heavy.input('heavyAttack').ok);
        assert.equal(heavy.observe().equipment?.stacks[name], 1);
      }
      if (id === 21030104) {
        const heavy = battle(id, rank);
        assert.ok(heavy.input('basicAttack').ok);
        const cast = heavy.input('heavyAttack');
        assert.ok(cast.ok);
        assert.deepEqual(mods(hits(cast.events)[0], name), [
          { stat: 'attackPercent', value },
          { stat: 'heavyBonus', value },
        ]);
      }
      if (id === 21010074) {
        const heavy = battle(id, rank);
        assert.ok(heavy.input('heavyAttack').ok);
        assert.equal(heavy.observe().equipment?.stacks[name], 1);
        assert.equal(heavy.observe().equipment?.stacks[name], 1);
      }
    }
  }
});

test('阳焰精5按用户截图确认满层 4 层，并核对第 5 次触发仍止于上限', () => {
  const value = 0.072;
  const b = battle(21030104, 5);
  assert.ok(b.input('basicAttack').ok);
  assert.equal(b.observe().equipment?.stacks['阳焰'], 1);
  for (const expected of [2, 3, 4]) {
    assert.ok(b.assumeCooldownReady('阳焰').ok);
    assert.ok(b.input('basicAttack').ok);
    assert.equal(b.observe().equipment?.stacks['阳焰'], expected);
  }
  assert.ok(b.assumeCooldownReady('阳焰').ok);
  const fifth = b.input('basicAttack');
  assert.ok(fifth.ok);
  assert.equal(b.observe().equipment?.stacks['阳焰'], 4);
  const heavy = b.input('heavyAttack');
  assert.ok(heavy.ok);
  assert.deepEqual(mods(hits(heavy.events)[0], '阳焰'), [
    { stat: 'attackPercent', value: value * 4 },
    { stat: 'heavyBonus', value: value * 4 },
  ]);
});

test('低生命阈值：重破刃与瞬斩刀的高/低血攻击、防御/重击加成、治疗与 8 秒间隔', () => {
  const lowThresholds = [0.4, 0.5, 0.6, 0.7, 0.8];
  const heals = [0.05, 0.0625, 0.075, 0.0875, 0.1];
  for (const rank of [1, 2, 3, 4, 5]) {
    const high = battle(21010034, rank, { hp: { current: 900, max: 1000 } });
    const highHit = high.input('basicAttack');
    assert.ok(highHit.ok);
    assert.deepEqual(mods(hits(highHit.events)[0], '重破刃-41型'), [
      { stat: 'attackPercent', value: [0.12, 0.15, 0.18, 0.21, 0.24][rank - 1] },
    ]);
    const edge = battle(21010034, rank, { hp: { current: 800, max: 1000 } });
    const edgeHit = edge.input('basicAttack');
    assert.ok(edgeHit.ok);
    assert.deepEqual(mods(hits(edgeHit.events)[0], '重破刃-41型'), []);
    assert.equal(healings(edgeHit.events).length, 0);

    const low = battle(21010034, rank, { hp: { current: 300, max: 1000 } });
    const lowHit = low.input('basicAttack');
    assert.ok(lowHit.ok);
    assert.deepEqual(mods(hits(lowHit.events)[0], '重破刃-41型'), []);
    const heal = healings(lowHit.events)[0];
    assert.ok(heal?.type === 'healing');
    assert.equal(heal.source, '重破刃-41型');
    assert.equal(heal.restored, 1000 * heals[rank - 1]);
    assert.ok(low.observe().cooldowns.includes('重破刃-41型'));
    const cooling = low.input('basicAttack');
    assert.ok(cooling.ok);
    assert.equal(healings(cooling.events).length, 0);
    assert.ok(low.assumeCooldownReady('重破刃-41型').ok);
    const again = low.input('basicAttack');
    assert.ok(again.ok);
    assert.equal(healings(again.events).length, 1);

    const lowHeavy = battle(21010034, rank, { hp: { current: 300, max: 1000 } });
    const heavyHit = lowHeavy.input('heavyAttack');
    assert.ok(heavyHit.ok);
    assert.equal(healings(heavyHit.events).length, 1);

    const heavyLow = battle(21020034, rank, { hp: { current: 300, max: 1000 } });
    const heavyLowHit = heavyLow.input('heavyAttack');
    assert.ok(heavyLowHit.ok);
    assert.deepEqual(mods(hits(heavyLowHit.events)[0], '瞬斩刀-18型'), [
      { stat: 'heavyBonus', value: [0.18, 0.225, 0.27, 0.315, 0.36][rank - 1] },
    ]);
    const heal2 = healings(heavyLowHit.events)[0];
    assert.ok(heal2?.type === 'healing');
    assert.equal(heal2.source, '瞬斩刀-18型');
    assert.equal(heal2.restored, 1000 * heals[rank - 1]);
    assert.ok(heavyLow.observe().cooldowns.includes('瞬斩刀-18型'));

    const basicLow = battle(21020034, rank, { hp: { current: 300, max: 1000 } });
    const basicLowHit = basicLow.input('basicAttack');
    assert.ok(basicLowHit.ok);
    assert.deepEqual(mods(hits(basicLowHit.events)[0], '瞬斩刀-18型'), []);
    assert.equal(healings(basicLowHit.events).length, 0);

    const edge2 = battle(21020034, rank, { hp: { current: Math.round(1000 * lowThresholds[rank - 1]), max: 1000 } });
    const edge2Hit = edge2.input('heavyAttack');
    assert.ok(edge2Hit.ok);
    assert.deepEqual(mods(hits(edge2Hit.events)[0], '瞬斩刀-18型'), []);
    assert.equal(healings(edge2Hit.events).length, 0);
  }
});

test('定时与受击事件：东落、西升、穿击枪的显式假设、叠层上限、重置与失败无副作用', () => {
  for (const rank of [1, 2, 3, 4, 5]) {
    const value = [0.03, 0.0375, 0.045, 0.0525, 0.06][rank - 1];
    const initial = battle(21010064, rank, { cooldowns: ['东落'] });
    assert.ok(initial.run([{ type: 'periodicTick' }]).ok);
    assert.equal(initial.observe().equipment?.stacks['东落'], undefined);
    assert.equal(initial.observe().equipment?.windows, undefined);
    assert.ok(initial.observe().equipment?.cooldowns?.includes('东落'));
    assert.ok(initial.input('resonanceSkill').ok);
    assert.equal(initial.observe().equipment?.windows, undefined);
    assert.equal(initial.observe().equipment?.stacks['东落'], undefined);

    const drop = battle(21010064, rank);
    assert.ok(drop.input('resonanceSkill').ok);
    assert.deepEqual(drop.observe().equipment?.windows, ['东落']);
    assert.equal(drop.observe().equipment?.stacks['东落'], undefined);
    assert.ok(drop.observe().cooldowns.includes('东落'));
    for (const expected of [1, 2, 3, 4]) {
      assert.ok(drop.assumePeriodicTick().ok);
      assert.equal(drop.observe().equipment?.stacks['东落'], expected);
    }
    const buffHit = drop.input('basicAttack');
    assert.ok(buffHit.ok);
    assert.deepEqual(mods(hits(buffHit.events)[0], '东落'), [{ stat: 'attackPercent', value: value * 4 }]);
    assert.ok(drop.assumeCooldownReady('东落').ok);
    assert.deepEqual(drop.observe().equipment?.windows, ['东落']);
    const reset = drop.run([{ type: 'periodicReset' }]);
    assert.ok(reset.ok);
    assert.equal(drop.observe().equipment?.stacks['东落'], undefined);
    assert.equal(drop.observe().equipment?.windows, undefined);
    assert.equal(drop.observe().cooldowns.includes('东落'), false);
    assert.ok(drop.assumePeriodicTick().ok);
    assert.equal(drop.observe().equipment?.stacks['东落'], undefined);
    assert.equal(drop.observe().equipment?.windows, undefined);
    const blockedReset = drop.run([{ type: 'periodicReset' }]);
    assert.equal(blockedReset.ok, false);
    if (!blockedReset.ok) assert.deepEqual(blockedReset.reason, { type: 'not_applicable' });

    const reopen = battle(21010064, rank);
    assert.ok(reopen.input('resonanceSkill').ok);
    assert.ok(reopen.assumePeriodicTick().ok);
    assert.equal(reopen.observe().equipment?.stacks['东落'], 1);
    assert.ok(reopen.assumeCooldownReady('东落').ok);
    assert.deepEqual(reopen.observe().equipment?.windows, ['东落']);
    assert.ok(reopen.assumePeriodicTick().ok);
    assert.equal(reopen.observe().equipment?.stacks['东落'], 2);
    assert.ok(reopen.assumeStateExpired('东落').ok);
    assert.equal(reopen.observe().equipment?.stacks['东落'], undefined);
    assert.equal(reopen.observe().equipment?.windows, undefined);
    assert.ok(reopen.assumePeriodicTick().ok);
    assert.equal(reopen.observe().equipment?.stacks['东落'], undefined);
    assert.ok(reopen.assumeCooldownReady('resonanceSkill').ok);
    assert.ok(reopen.input('resonanceSkill').ok);
    assert.deepEqual(reopen.observe().equipment?.windows, ['东落']);
    assert.ok(reopen.assumePeriodicTick().ok);
    assert.equal(reopen.observe().equipment?.stacks['东落'], 1);

    const capped = battle(21010064, rank);
    assert.ok(capped.input('resonanceSkill').ok);
    for (let index = 0; index < 4; index++) assert.ok(capped.assumePeriodicTick().ok);
    assert.equal(capped.observe().equipment?.stacks['东落'], 4);
    assert.ok(capped.assumePeriodicTick().ok);
    assert.equal(capped.observe().equipment?.stacks['东落'], 4);
    assert.deepEqual(capped.observe().equipment?.windows, ['东落']);
    assert.ok(capped.assumePeriodicReset().ok);
    assert.equal(capped.observe().equipment?.stacks['东落'], undefined);
    assert.equal(capped.observe().equipment?.windows, undefined);
    assert.ok(capped.assumePeriodicTick().ok);
    assert.equal(capped.observe().equipment?.stacks['东落'], undefined);
    assert.equal(capped.observe().equipment?.windows, undefined);

    const heavy = battle(21030034, rank, { hp: { current: 500, max: 1000 } });
    assert.ok(heavy.assumePeriodicTick().ok);
    assert.equal(heavy.observe().equipment?.stacks['穿击枪-26型'], 1);
    assert.ok(heavy.assumePeriodicTick().ok);
    assert.equal(heavy.observe().equipment?.stacks['穿击枪-26型'], 2);
    const maxed = heavy.input('basicAttack');
    assert.ok(maxed.ok);
    assert.deepEqual(mods(hits(maxed.events)[0], '穿击枪-26型'), [
      { stat: 'attackPercent', value: [0.06, 0.075, 0.09, 0.105, 0.12][rank - 1] * 2 },
    ]);
    const heal = heavy.run([{ type: 'damageTaken' }]);
    assert.ok(heal.ok);
    assert.equal(heavy.observe().equipment?.stacks['穿击枪-26型'], 1);
    const healingEvent = heal.events[0].find(e => e.type === 'healing');
    assert.ok(healingEvent?.type === 'healing');
    assert.equal(healingEvent.amount, 1000 * [0.05, 0.0625, 0.075, 0.0875, 0.1][rank - 1]);

    const west = battle(21020064, rank, { active: false, hp: { current: 1000, max: 1000 } });
    const enter = west.input('swapIn');
    assert.ok(enter.ok);
    assert.equal(west.observe().equipment?.stacks['西升'], 6);
    assert.ok(west.observe().cooldowns.includes('西升'));
    const atk = [0.02, 0.025, 0.03, 0.035, 0.04][rank - 1];
    const hit = west.input('basicAttack');
    assert.ok(hit.ok);
    assert.deepEqual(mods(hits(hit.events)[0], '西升'), [{ stat: 'attackPercent', value: atk * 6 }]);
    for (const expected of [5, 4]) {
      assert.ok(west.assumePeriodicTick().ok);
      assert.equal(west.observe().equipment?.stacks['西升'], expected);
    }
    assert.ok(west.input('swapOut').ok);
    const blocked = west.input('swapIn');
    assert.ok(blocked.ok);
    assert.equal(west.observe().equipment?.stacks['西升'], 4);
    assert.ok(west.assumeCooldownReady('西升').ok);
    const defeat = west.run([{ type: 'defeat' }]);
    assert.ok(defeat.ok);
    assert.equal(west.observe().equipment?.stacks['西升'], 6);
    assert.ok(west.input('swapOut').ok);
    assert.ok(west.input('swapIn').ok);
    assert.equal(west.observe().equipment?.stacks['西升'], 6);
  }
  const invalid = battle(21050015, 1);
  const before = invalid.observe();
  for (const command of [
    { type: 'periodicTick' as const },
    { type: 'periodicReset' as const },
    { type: 'defeat' as const },
    { type: 'damageTaken' as const },
    { type: 'sprint' as const },
  ]) {
    const result = invalid.run([command]);
    assert.equal(result.ok, false);
    if (!result.ok) assert.deepEqual(result.reason, { type: 'not_applicable' });
  }
  assert.deepEqual(invalid.observe(), before);
  const off = battle(21010064, 1, { active: false });
  const offBefore = off.observe();
  const offResult = off.run([{ type: 'periodicTick' }]);
  assert.equal(offResult.ok, false);
  if (!offResult.ok) assert.deepEqual(offResult.reason, { type: 'off_field' });
  assert.deepEqual(off.observe(), offBefore);
});

test('飞逝：冲刺或闪避触发攻击叠层，精炼 1 至 5、上限与显式到期', () => {
  for (const rank of [1, 2, 3, 4, 5]) {
    const value = [0.04, 0.05, 0.06, 0.07, 0.08][rank - 1];
    const b = battle(21030064, rank);
    assert.ok(b.input('dodge').ok);
    assert.equal(b.observe().equipment?.stacks['飞逝'], 1);
    const hit = b.input('basicAttack');
    assert.ok(hit.ok);
    assert.deepEqual(mods(hits(hit.events)[0], '飞逝'), [{ stat: 'attackPercent', value }]);
    for (const expected of [2, 3, 3]) {
      assert.ok(b.assumeSprint().ok);
      assert.equal(b.observe().equipment?.stacks['飞逝'], expected);
    }
    const full = b.input('basicAttack');
    assert.ok(full.ok);
    assert.deepEqual(mods(hits(full.events)[0], '飞逝'), [{ stat: 'attackPercent', value: value * 3 }]);
    assert.ok(b.assumeStateExpired('飞逝').ok);
    const after = b.input('basicAttack');
    assert.ok(after.ok);
    assert.deepEqual(mods(hits(after.events)[0], '飞逝'), []);
  }
});

test('心之锚：在场伤害叠层、满层额外暴击、离场清层与触发间隔独立', () => {
  for (const rank of [1, 2, 3, 4, 5]) {
    const atk = [0.02, 0.025, 0.03, 0.035, 0.04][rank - 1];
    const crit = [0.06, 0.075, 0.09, 0.105, 0.12][rank - 1];
    const b = battle(21020017, rank, { hp: { current: 1000, max: 1000 } });
    for (let i = 1; i <= 10; i++) {
      const hit = b.input('basicAttack');
      assert.ok(hit.ok);
      assert.equal(b.observe().equipment?.stacks['心之锚'], i);
      assert.ok(b.observe().cooldowns.includes('心之锚'));
      assert.ok(b.assumeCooldownReady('心之锚').ok);
    }
    const full = b.input('basicAttack');
    assert.ok(full.ok);
    assert.deepEqual(mods(hits(full.events)[0], '心之锚'), [
      { stat: 'attackPercent', value: atk * 10 },
      { stat: 'critRate', value: crit },
    ]);
    assert.equal(b.observe().equipment?.stacks['心之锚'], 10);
    assert.ok(b.assumeCooldownReady('心之锚').ok);
    const refresh = b.input('basicAttack');
    assert.ok(refresh.ok);
    assert.equal(b.observe().equipment?.stacks['心之锚'], 10);
    assert.deepEqual(mods(hits(refresh.events)[0], '心之锚'), [
      { stat: 'attackPercent', value: atk * 10 },
      { stat: 'critRate', value: crit },
    ]);
    assert.ok(b.input('swapOut').ok);
    assert.equal(b.observe().equipment?.stacks['心之锚'], undefined);
    assert.ok(b.observe().cooldowns.includes('心之锚'));
  }
});

test('骇行叠层与受击消耗：解放得三层、攻防可观察、受击逐层减少且可显式到期', () => {
  for (const rank of [1, 2, 3, 4, 5]) {
    const value = [0.03, 0.035, 0.04, 0.045, 0.05][rank - 1];
    const b = battle(21040064, rank);
    const lib = b.input('liberation');
    assert.ok(lib.ok);
    assert.equal(b.observe().equipment?.stacks['骇行'], 3);
    assert.deepEqual(mods(hits(lib.events)[0], '骇行'), [
      { stat: 'attackPercent', value: value * 3 },
      { stat: 'defPercent', value: value * 3 },
    ]);
    for (const expected of [2, 1, undefined]) {
      const taken = b.run([{ type: 'damageTaken' }]);
      assert.ok(taken.ok);
      assert.equal(b.observe().equipment?.stacks['骇行'], expected);
    }
    assert.ok(b.assumeCooldownReady('liberation').ok);
    assert.ok(b.input('liberation').ok);
    assert.ok(b.assumeStateExpired('骇行').ok);
    assert.equal(b.observe().equipment?.stacks['骇行'], undefined);
  }
});

test('钢影拳：闪避或冲刺触发攻击与闪避反击增伤，反击治疗 6 秒间隔，伤害类型按实际反击过滤', () => {
  for (const rank of [1, 2, 3, 4, 5]) {
    const atk = [0.08, 0.1, 0.12, 0.14, 0.16][rank - 1];
    const counter = [0.5, 0.625, 0.75, 0.875, 1][rank - 1];
    const healAmount = 1000 * [0.05, 0.0625, 0.075, 0.0875, 0.1][rank - 1];
    const b = battle(21040034, rank, { hp: { current: 500, max: 1000 } });
    assert.ok(b.input('dodge').ok);
    assert.equal(b.observe().equipment?.stacks['钢影拳-21丁型'], 1);
    const basic = b.input('basicAttack');
    assert.ok(basic.ok);
    assert.deepEqual(mods(hits(basic.events)[0], '钢影拳-21丁型'), [{ stat: 'attackPercent', value: atk }]);

    assert.ok(b.assumeDodgeSuccess().ok);
    const counterCast = b.input('basicAttack');
    assert.ok(counterCast.ok);
    assert.equal(counterCast.action, '闪避反击');
    assert.deepEqual(mods(hits(counterCast.events)[0], '钢影拳-21丁型'), [
      { stat: 'attackPercent', value: atk },
      { stat: 'counterBonus', value: counter },
    ]);
    const firstHeal = healings(counterCast.events)[0];
    assert.ok(firstHeal?.type === 'healing');
    assert.equal(firstHeal.amount, healAmount);
    assert.ok(b.observe().cooldowns.includes('钢影拳-21丁型'));
    assert.ok(b.assumeDodgeSuccess().ok);
    const blocked = b.input('basicAttack');
    assert.ok(blocked.ok);
    assert.equal(healings(blocked.events).length, 0);
    assert.ok(b.assumeCooldownReady('钢影拳-21丁型').ok);
    assert.ok(b.assumeDodgeSuccess().ok);
    const second = b.input('basicAttack');
    assert.ok(second.ok);
    assert.equal(healings(second.events).length, 1);
    assert.ok(b.assumeStateExpired('钢影拳-21丁型').ok);
    assert.equal(b.observe().equipment?.stacks['钢影拳-21丁型'], undefined);
    assert.ok(b.observe().cooldowns.includes('钢影拳-21丁型'));

    const sprint = battle(21040034, rank);
    assert.ok(sprint.assumeSprint().ok);
    assert.equal(sprint.observe().equipment?.stacks['钢影拳-21丁型'], 1);
    assert.equal(healings(sprint.run([{ type: 'damageTaken' }]).events.flat()).length, 0);
  }
  const sanhua = createBattle({
    character: 1102,
    equipment: { weapon: fourStarWeapon(21040034, 1) },
    hp: { current: 500, max: 1000 },
  });
  assert.ok(sanhua.input('dodge').ok);
  assert.ok(sanhua.assumeDodgeSuccess().ok);
  const counter = sanhua.input('basicAttack');
  assert.ok(counter.ok);
  assert.equal(counter.action, '闪避反击');
  assert.ok(hits(counter.events)[0].damageType === 'heavy');
  assert.ok(mods(hits(counter.events)[0], '钢影拳-21丁型').some(m => m.stat === 'counterBonus'));
  const heavy = sanhua.input('heavyAttack');
  assert.ok(heavy.ok);
  assert.ok(mods(hits(heavy.events)[0], '钢影拳-21丁型').every(m => m.stat !== 'counterBonus'));
});

test('大海的馈赠：光噪效应共享条件、每秒叠层与衍射伤害过滤', () => {
  const values = [0.06, 0.07, 0.08, 0.09, 0.1];
  for (const rank of [1, 2, 3, 4, 5]) {
    const unmarked = battle(21050027, rank);
    assert.ok(unmarked.input('basicAttack').ok);
    assert.equal(unmarked.observe().equipment?.stacks['大海的馈赠'], undefined);
    const b = battle(21050027, rank, { targetStates: ['光噪效应'] });
    const first = b.input('basicAttack');
    assert.ok(first.ok);
    assert.ok(hits(first.events).every(hit => mods(hit, '大海的馈赠').length === 0));
    assert.equal(b.observe().equipment?.stacks['大海的馈赠'], 1);
    for (const expected of [2, 3, 4, 4]) {
      assert.ok(b.assumeCooldownReady('大海的馈赠').ok);
      const cast = b.input('basicAttack');
      assert.ok(cast.ok);
      assert.equal(b.observe().equipment?.stacks['大海的馈赠'], expected);
    }
    const full = b.input('basicAttack');
    assert.ok(full.ok);
    const hit = hits(full.events)[0];
    assert.deepEqual(mods(hit, '大海的馈赠'), [{ stat: 'spectroBonus', value: values[rank - 1] * 4 }]);
    assert.ok(b.assumeTargetState('光噪效应', false).ok);
    assert.ok(b.assumeStateExpired('大海的馈赠').ok);
    assert.ok(b.assumeCooldownReady('大海的馈赠').ok);
    const after = b.input('basicAttack');
    assert.ok(after.ok);
    assert.equal(b.observe().equipment?.stacks['大海的馈赠'], undefined);
  }
});

test('鸣动仪：生命阈值分支、治疗 8 秒间隔、攻击增益与边界', () => {
  for (const rank of [1, 2, 3, 4, 5]) {
    const atk = [0.12, 0.15, 0.18, 0.21, 0.24][rank - 1];
    const healAmount = 1000 * [0.05, 0.0625, 0.075, 0.0875, 0.1][rank - 1];
    const high = battle(21050034, rank, { hp: { current: 700, max: 1000 } });
    const castHigh = high.input('resonanceSkill');
    assert.ok(castHigh.ok);
    assert.equal(high.observe().equipment?.stacks['鸣动仪-25型'], 1);
    assert.equal(healings(castHigh.events).length, 0);
    assert.deepEqual(mods(hits(castHigh.events)[0], '鸣动仪-25型'), [{ stat: 'attackPercent', value: atk }]);

    const low = battle(21050034, rank, { hp: { current: 400, max: 1000 } });
    const castLow = low.input('resonanceSkill');
    assert.ok(castLow.ok);
    const heal = healings(castLow.events)[0];
    assert.ok(heal?.type === 'healing');
    assert.equal(heal.amount, healAmount);
    assert.equal(low.observe().equipment?.stacks['鸣动仪-25型'], undefined);
    assert.ok(low.observe().cooldowns.includes('鸣动仪-25型'));
    assert.ok(low.assumeCooldownReady('resonanceSkill').ok);
    const cooling = low.input('resonanceSkill');
    assert.ok(cooling.ok);
    assert.equal(healings(cooling.events).length, 0);
    assert.ok(low.assumeCooldownReady('鸣动仪-25型').ok);
    assert.ok(low.assumeCooldownReady('resonanceSkill').ok);
    const healedAgain = low.input('resonanceSkill');
    assert.ok(healedAgain.ok);
    assert.equal(healings(healedAgain.events).length, 1);

    const crossing = battle(21050034, rank, { hp: { current: 590, max: 1000 } });
    const castCrossing = crossing.input('resonanceSkill');
    assert.ok(castCrossing.ok);
    const crossingHeal = healings(castCrossing.events)[0];
    assert.ok(crossingHeal?.type === 'healing');
    assert.ok((crossing.observe().hp?.current ?? 0) > 600);
    assert.equal(crossing.observe().equipment?.stacks['鸣动仪-25型'], undefined);
    assert.ok(hits(castCrossing.events).every(hit => mods(hit, '鸣动仪-25型').length === 0));

    const edge = battle(21050034, rank, { hp: { current: 600, max: 1000 } });
    const castEdge = edge.input('resonanceSkill');
    assert.ok(castEdge.ok);
    assert.equal(healings(castEdge.events).length, 0);
    assert.equal(edge.observe().equipment?.stacks['鸣动仪-25型'], undefined);
    assert.equal(edge.observe().cooldowns.includes('鸣动仪-25型'), false);
  }
});

test('异度治疗加成与曜光/清音攻击实际参与维里奈治疗，治疗加成和攻击均来自装备', () => {
  for (const rank of [1, 2, 3, 4, 5]) {
    const healBonus = [0.03, 0.0375, 0.045, 0.0525, 0.06][rank - 1];
    const p = prepared(21050064, rank, verina);
    const v = createBattle({
      character: 1503,
      equipment: p.equipment,
      healingStats: p.healingStats,
      hp: { current: 500, max: 3000 },
    });
    assert.ok(v.input('basicAttack').ok);
    assert.equal(v.observe().equipment?.stacks['异度'], 1);
    const lib = v.input('liberation');
    assert.ok(lib.ok);
    const heal = healings(lib.events).find(e => e.source === '草木生长');
    assert.ok(heal?.type === 'healing');
    const stats = p.healingStats;
    assert.ok(stats);
    const expected = (950 + 0.238 * stats.attack) * (1 + stats.healingBonus + healBonus);
    assert.ok(Math.abs((heal.amount ?? 0) - expected) < 1e-8);

    const atk = [0.15, 0.2325, 0.315, 0.3975, 0.48][rank - 1];
    const p2 = prepared(21050074, rank, verina);
    const v2 = createBattle({
      character: 1503,
      equipment: p2.equipment,
      healingStats: p2.healingStats,
      hp: { current: 500, max: 3000 },
    });
    const lib2 = v2.input('liberation');
    assert.ok(lib2.ok);
    const heal2 = healings(lib2.events).find(e => e.source === '草木生长');
    assert.ok(heal2?.type === 'healing');
    const stats2 = p2.healingStats;
    assert.ok(stats2);
    const attack2 = stats2.attack + p2.panel.baseAttack * atk;
    const expected2 = (950 + 0.238 * attack2) * (1 + stats2.healingBonus);
    assert.ok(Math.abs((heal2.amount ?? 0) - expected2) < 1e-8);
  }
});

test('维里奈今州守望变奏按面板基础生命提升无归的谬误生命上限，攻与生命各适用并到期回退', () => {
  const echo = {
    id: 6000060,
    name: '无归的谬误',
    cost: 4,
    slot: 0,
    quality: 5,
    level: 25,
    sonata: { id: 7, name: '隐世回光', pieces: 1 },
    mainStats: [{ name: '治疗效果加成', value: '26%' }],
    subStats: [],
  };
  for (const rank of [1, 2, 3, 4, 5]) {
    const c = build({ ...verina, echoes: { cost: 4, items: [echo] } }, 21050044, rank);
    const p = prepareCombatant(c, { enemyLevel: 100, spectroResistance: 0.1 });
    assert.deepEqual(p.panel.gaps, []);
    assert.ok(p.equipment.echo);
    const baseHp = p.setup.baseHp;
    const maxHp = p.setup.maxHp;
    const baseAttack = p.setup.baseAttack;
    assert.ok(baseHp !== undefined && maxHp !== undefined && baseAttack !== undefined);
    assert.equal(baseHp, p.panel.breakdown.生命.base);
    const atk = [0.08, 0.1, 0.12, 0.14, 0.16][rank - 1];
    const hpPct = [0.1, 0.125, 0.15, 0.175, 0.2][rank - 1];
    const b = createBattle({
      character: 1503,
      equipment: p.equipment,
      healingStats: p.healingStats,
      active: false,
    });
    assert.ok(b.input('intro').ok);
    assert.ok(b.input('land').ok);
    const cast = b.execute('无归的谬误');
    assert.ok(cast.ok);
    const echoHit = cast.events.find(e => e.type === 'echoHit');
    assert.ok(echoHit);
    assert.ok(echoHit.modifiers.some(m => m.source === '今州守望' && m.stat === 'attackPercent' && m.value === atk));
    assert.ok(echoHit.modifiers.some(m => m.source === '今州守望' && m.stat === 'hpPercent' && m.value === hpPct));
    const echoSettled = settleCharacterDamage(1503, [cast.events], p.setup);
    assert.deepEqual(echoSettled.unresolved, []);
    assert.ok(Math.abs(echoSettled.hits[0].input.attribute - (maxHp + baseHp * hpPct)) < 1e-8);
    assert.throws(
      () => settleCharacterDamage(1503, [cast.events], { ...p.setup, baseHp: undefined }),
      /missing_base_hp/,
    );

    assert.ok(b.assumeStateExpired('无归的谬误').ok);
    const basic = b.input('basicAttack');
    assert.ok(basic.ok);
    const basicSettled = settleCharacterDamage(1503, [basic.events], p.setup);
    assert.ok(Math.abs(basicSettled.hits[0].input.attribute - (p.setup.attack + baseAttack * atk)) < 1e-8);

    assert.ok(b.assumeStateExpired('今州守望').ok);
    const afterBasic = b.input('basicAttack');
    assert.ok(afterBasic.ok);
    const afterBasicSettled = settleCharacterDamage(1503, [afterBasic.events], p.setup);
    assert.equal(afterBasicSettled.hits[0].input.attribute, p.setup.attack);
    assert.ok(b.assumeCooldownReady('无归的谬误').ok);
    const echoAfter = b.execute('无归的谬误');
    assert.ok(echoAfter.ok);
    const afterEcho = settleCharacterDamage(1503, [echoAfter.events], p.setup);
    assert.equal(afterEcho.hits[0].input.attribute, maxHp);
  }
});

test('队伍入口按装备者归属触发与到期，保持后台归属与共享目标条件', () => {
  const team = createTeam([
    { character: 1604, equipment: { weapon: fourStarWeapon(21020017, 1) } },
    { character: 1102, equipment: { weapon: fourStarWeapon(21050027, 1) } },
    { character: 1503, equipment: { weapon: fourStarWeapon(21040064, 1) } },
  ]);
  assert.ok(team.swap(1102, 'intro').ok);
  const sanhuaSkill = team.act({ type: 'input', input: 'resonanceSkill' });
  assert.ok(sanhuaSkill.ok);
  assert.ok(team.act({ type: 'targetState', state: '光噪效应', active: true }).ok);
  assert.ok(team.act({ type: 'input', input: 'basicAttack' }).ok);
  assert.equal(team.observe(1102).equipment?.stacks['大海的馈赠'], 1);
  assert.ok(team.trace.flatMap(s => s.events).some(e => e.type === 'equipment' && e.source === '大海的馈赠'));
  assert.ok(team.act({ type: 'tuneBreak' }).ok);
  assert.ok(team.swap(1503, 'intro').ok);
  assert.ok(team.act({ type: 'input', input: 'land' }).ok);
  assert.ok(team.act({ type: 'input', input: 'liberation' }).ok);
  assert.equal(team.observe(1503).equipment?.stacks['骇行'], 3);
  assert.ok(team.act({ type: 'damageTaken' }).ok);
  assert.equal(team.observe(1503).equipment?.stacks['骇行'], 2);
  assert.ok(team.expire(1503, '骇行').ok);
  assert.equal(team.observe(1503).equipment?.stacks['骇行'], undefined);
  assert.deepEqual(team.act({ type: 'periodicTick' }).reason, { type: 'not_applicable' });
});

test('需要 hp 的武器缺 hp 时不触发无效治疗、不消耗层数或冷却，非维里奈治疗读取面板治疗加成', () => {
  const glove = battle(21040034, 1);
  assert.ok(glove.input('dodge').ok);
  assert.ok(glove.assumeDodgeSuccess().ok);
  const counter = glove.input('basicAttack');
  assert.ok(counter.ok);
  assert.equal(healings(counter.events).length, 0);
  assert.equal(glove.observe().cooldowns.includes('钢影拳-21丁型'), false);
  assert.equal(glove.observe().equipment?.stacks['钢影拳-21丁型'], 1);

  const piercing = battle(21030034, 1);
  assert.ok(piercing.assumePeriodicTick().ok);
  const taken = piercing.run([{ type: 'damageTaken' }]);
  assert.ok(taken.ok);
  assert.equal(piercing.observe().equipment?.stacks['穿击枪-26型'], 1);
  assert.equal(healings(taken.events.flat()).length, 0);

  const breaker = battle(21010034, 1);
  const basic = breaker.input('basicAttack');
  assert.ok(basic.ok);
  assert.deepEqual(mods(hits(basic.events)[0], '重破刃-41型'), []);
  assert.equal(healings(basic.events).length, 0);
  assert.equal(breaker.observe().cooldowns.includes('重破刃-41型'), false);

  const echo = {
    id: 1,
    name: '治疗测试声骸',
    cost: 4,
    slot: 0,
    quality: 5,
    level: 25,
    sonata: { id: 7, name: '隐世回光', pieces: 1 },
    mainStats: [{ name: '治疗效果加成', value: '20%' }],
    subStats: [],
  };
  const rover = build({ ...base, echoes: { cost: 4, items: [echo] } }, 21010034, 1);
  const p = prepareCombatant(rover, { enemyLevel: 100 });
  assert.deepEqual(p.panel.gaps, []);
  assert.equal(p.healingStats?.healingBonus, 0.2);
  const healed = createBattle({
    character: 1604,
    equipment: p.equipment,
    healingStats: p.healingStats,
    hp: { current: 300, max: 1000 },
  });
  const low = healed.input('basicAttack');
  assert.ok(low.ok);
  const heal = healings(low.events)[0];
  assert.ok(heal?.type === 'healing');
  assert.equal(heal.source, '重破刃-41型');
  assert.ok(Math.abs((heal.amount ?? 0) - 60) < 1e-8);
  assert.ok(Math.abs((heal.restored ?? 0) - 60) < 1e-8);
});

test('光噪效应属于异常效应：显式光噪触发异常效应族，反向不成立，可同时声明与独立移除', () => {
  const abnormalFromLight = battle(21010094, 1, { targetStates: ['光噪效应'] });
  const first = abnormalFromLight.input('basicAttack');
  assert.ok(first.ok);
  assert.equal(abnormalFromLight.observe().equipment?.stacks['容赦的沉思录'], 1);
  assert.ok(abnormalFromLight.assumeCooldownReady('容赦的沉思录').ok);
  assert.ok(abnormalFromLight.input('basicAttack').ok);
  assert.equal(abnormalFromLight.observe().equipment?.stacks['容赦的沉思录'], 2);

  const lightFromAbnormal = battle(21050027, 1, { targetStates: ['异常效应'] });
  const notTriggered = lightFromAbnormal.input('basicAttack');
  assert.ok(notTriggered.ok);
  assert.equal(lightFromAbnormal.observe().equipment?.stacks['大海的馈赠'], undefined);

  const both = battle(21010094, 1, { targetStates: ['异常效应', '光噪效应'] });
  assert.ok(both.input('basicAttack').ok);
  assert.equal(both.observe().equipment?.stacks['容赦的沉思录'], 1);
  assert.ok(both.assumeCooldownReady('容赦的沉思录').ok);
  assert.ok(both.assumeStateExpired('容赦的沉思录').ok);
  assert.ok(both.assumeTargetState('异常效应', false).ok);
  assert.deepEqual(both.observe().debuffs, ['光噪效应']);
  assert.ok(both.input('basicAttack').ok);
  assert.equal(both.observe().equipment?.stacks['容赦的沉思录'], 1);
  assert.ok(both.assumeCooldownReady('容赦的沉思录').ok);
  assert.ok(both.assumeTargetState('光噪效应', false).ok);
  assert.deepEqual(both.observe().debuffs, []);
  assert.ok(both.assumeStateExpired('容赦的沉思录').ok);
  assert.ok(both.input('basicAttack').ok);
  assert.equal(both.observe().equipment?.stacks['容赦的沉思录'], undefined);

  const seaBoth = battle(21050027, 1, { targetStates: ['异常效应', '光噪效应'] });
  assert.ok(seaBoth.input('basicAttack').ok);
  assert.equal(seaBoth.observe().equipment?.stacks['大海的馈赠'], 1);
  assert.ok(seaBoth.assumeCooldownReady('大海的馈赠').ok);
  assert.ok(seaBoth.assumeStateExpired('大海的馈赠').ok);
  assert.ok(seaBoth.assumeTargetState('光噪效应', false).ok);
  assert.deepEqual(seaBoth.observe().debuffs, ['异常效应']);
  assert.ok(seaBoth.input('basicAttack').ok);
  assert.equal(seaBoth.observe().equipment?.stacks['大海的馈赠'], undefined);

  const team = createTeam([
    { character: 1604, equipment: { weapon: fourStarWeapon(21010094, 1) }, targetStates: ['光噪效应'] },
    { character: 1102, equipment: {} },
    { character: 1503, equipment: {} },
  ]);
  assert.deepEqual(team.observe(1102).debuffs, ['光噪效应']);
  assert.ok(team.act({ type: 'input', input: 'basicAttack' }).ok);
  assert.equal(team.observe(1604).equipment?.stacks['容赦的沉思录'], 1);
  assert.ok(team.act({ type: 'targetState', state: '异常效应', active: true }).ok);
  assert.deepEqual(team.observe(1604).debuffs, ['光噪效应', '异常效应']);
  assert.ok(team.act({ type: 'targetState', state: '异常效应', active: false }).ok);
  assert.deepEqual(team.observe(1604).debuffs, ['光噪效应']);
  assert.ok(team.ready(1604, '容赦的沉思录').ok);
  assert.ok(team.act({ type: 'input', input: 'basicAttack' }).ok);
  assert.equal(team.observe(1604).equipment?.stacks['容赦的沉思录'], 2);
  assert.ok(team.expire(1604, '光噪效应').ok);
  assert.deepEqual(team.observe(1604).debuffs, []);
  assert.ok(team.ready(1604, '容赦的沉思录').ok);
  assert.ok(team.act({ type: 'stateExpired', state: '容赦的沉思录' }).ok);
  assert.ok(team.act({ type: 'input', input: 'basicAttack' }).ok);
  assert.equal(team.observe(1604).equipment?.stacks['容赦的沉思录'], undefined);
});
