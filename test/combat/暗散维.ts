import {
  createTeam,
  prepareTemplate,
  readLedger,
  settleCharacterDamage,
  千古洑流,
  无常凶鹭,
  梦魇无冠者,
  奇幻变奏,
  沉日劫明,
  无归的谬误,
  隐世回光,
  轻云出月,
  type Input,
  type SwapMode,
  type DamageSetup,
} from '../../src/combat/index.ts';
const skillLevels = { 1: 10, 2: 10, 3: 10, 6: 10, 7: 10 };
const enemy = { id: 'enemy', level: 100 };
const videoBuilds: Record<number, DamageSetup> = {
  1604: {
    level: 90,
    attack: 2088,
    baseAttack: 999,
    critRate: 0.698,
    critDamage: 2.75,
    havocBonus: 0.82,
    skillLevels,
    enemy: { ...enemy, havocResistance: 0.1 },
  },
  1102: {
    level: 90,
    attack: 1850,
    baseAttack: 862,
    critRate: 0.698,
    critDamage: 2.75,
    glacioBonus: 0.72,
    skillLevels,
    enemy: { ...enemy, glacioResistance: 0.1, havocResistance: 0.1 },
  },
  1503: {
    level: 90,
    attack: 1523,
    baseAttack: 674,
    maxHp: 18798,
    critRate: 0.293,
    critDamage: 1.986,
    skillLevels,
    enemy: { ...enemy, spectroResistance: 0.1 },
  },
};
// 轴来自 https://www.bilibili.com/video/BV1Abes6FEGZ/ 的 01:55–06:28：散华战技、解放、爆裂后普通切入维里奈（04:45–05:04），
// 散华补一次普攻后暗主第二次变奏（05:04–05:15），暗主变身、战技、普攻、解放、声骸（05:15–05:36），维里奈无解放轮转（05:34–06:13）。
// 后台成员按 https://wutheringwaves.wiki.gg/wiki/Energy 取命中基础共鸣的 50%，各自乘自己的共鸣效率。
// 轮内不推进秒数，轮间声明状态到期、冷却恢复与声骸次数；该口径只判断量级，不证明 20 秒循环可持续。
// 修正散华切入攻击后，模型四轮平均低于视频构成图约 18.1%，差距来源未逐项取证。
// The guide is a scenario, not an automatic rotation or a guarantee of sufficient energy.
// Every handover names 普通切入 or 变奏交接. Resonance is never checked: a cast spends what the gauge holds and
// records the declared cost, so an interval between two liberations can be read back from the ledger.
export function replay(options: { rounds?: number; rover?: 'template' | 'video' } = {}) {
  if (Object.keys(options).some(key => key !== 'rounds' && key !== 'rover')) throw new RangeError('invalid_options');
  const { rounds = 3, rover = 'template' } = options;
  if (rover !== 'template' && rover !== 'video') throw new RangeError('invalid_options');
  const template = rover === 'template' ? prepareTemplate(1604) : undefined;
  if (rover === 'template' && !template) throw new RangeError('missing_build');
  const builds = template ? { ...videoBuilds, 1604: template.setup } : videoBuilds;
  const team = createTeam([
    {
      character: 1102,
      sequence: 6,
      energyRegen: 1.2,
      passives: ['凝冰', '瀑雪'],
      resources: { resonance: 100 },
      equipment: { weapon: 千古洑流(1), echo: 无常凶鹭(5), sonata: 轻云出月(5) },
    },
    {
      character: 1503,
      sequence: 2,
      energyRegen: 2.2,
      passives: ['自然的献礼', '生命的恩惠'],
      resources: { resonance: 175 },
      equipment: { weapon: 奇幻变奏(1), echo: 无归的谬误(5), sonata: 隐世回光(5) },
    },
    template
      ? { character: 1604, resources: { resonance: 125 } }
      : {
          character: 1604,
          sequence: 6,
          energyRegen: 1.3,
          passives: ['变格', '拢音'],
          resources: { resonance: 125 },
          equipment: { weapon: 千古洑流(1), echo: 梦魇无冠者(5), sonata: 沉日劫明(5) },
        },
  ]);
  function check(result: { ok: boolean; reason?: unknown }) {
    if (!result.ok) throw new Error(JSON.stringify({ character: team.active, ...(result.reason as object) }));
  }
  function press(input: Input, count = 1) {
    for (let i = 0; i < count; i++) check(team.act({ type: 'input', input }));
  }
  function execute(action: string) {
    check(team.act({ type: 'execute', action }));
  }
  function swap(to: number, mode: SwapMode) {
    check(team.swap(to, mode));
  }
  function renew(skipLiberation: boolean) {
    for (const id of [1102, 1503, 1604]) {
      const state = team.observe(id);
      for (const group of state.cooldowns)
        if (!(id === 1503 && group === 'liberation' && skipLiberation)) check(team.ready(id, group));
      for (const name of new Set([
        ...state.states,
        ...state.debuffs,
        ...state.buffs.map(b => b.source),
        ...state.received.map(b => b.source),
        ...Object.keys(state.equipment?.stacks ?? {}),
      ]))
        check(team.expire(id, name));
    }
    for (const [id, name] of [
      [1102, '无常凶鹭'],
      [1503, '无归的谬误'],
      [1604, '梦魇·无冠者'],
    ] as const)
      check(team.ready(id, name));
  }
  if (rounds !== 3 && rounds !== 4) throw new RangeError('invalid_rounds');
  return ['启动', '循环一', '循环二', '循环一'].slice(0, rounds).map((name, index) => {
    const skipLiberation = name === '循环一';
    const start = team.trace.length;
    const opening = Object.fromEntries([1102, 1503, 1604].map(id => [id, team.observe(id).resources.resonance.value]));
    if (index) {
      renew(skipLiberation);
      swap(1102, 'intro');
    }
    press('resonanceSkill');
    press('liberation');
    execute('重击·爆裂');
    swap(1503, 'normal');
    if (skipLiberation) press('basicAttack', 2);
    press('resonanceSkill');
    if (!skipLiberation) press('liberation');
    press('jump');
    press('basicAttack', 2);
    press('land');
    execute('无归的谬误');
    swap(1604, 'intro');
    press('resonanceSkill');
    swap(1102, 'normal');
    press('basicAttack');
    execute('无常凶鹭');
    swap(1604, 'intro');
    press('heavyAttack');
    press('resonanceSkill');
    press('basicAttack', 5);
    press('liberation');
    press('basicAttack', 5);
    press('basicAttack', skipLiberation ? 1 : 3);
    execute('梦魇·无冠者');
    const trace = team.trace.slice(start);
    const damage: Record<number, number> = {};
    const details = Object.entries(builds).map(([key, setup]) => {
      const id = Number(key);
      const result = settleCharacterDamage(
        id,
        trace.map(s => (s.character === id ? s.events : [])),
        setup,
      );
      if (result.totalExpected === null) throw new Error(JSON.stringify(result.unresolved));
      damage[id] = result.totalExpected;
      return result;
    });
    const ledger = readLedger(trace);
    // 每轮给出各人的共鸣快照与逐条台账，供后续按相邻两次解放的区间取数。
    const energy = Object.fromEntries(
      ([1102, 1503, 1604] as const).map(id => [
        id,
        {
          start: opening[id],
          end: team.observe(id).resources.resonance.value,
          entries: ledger.filter(entry => entry.character === id && entry.resource === 'resonance'),
        },
      ]),
    );
    const intros = trace.flatMap(s => s.events).filter(e => e.type === 'cast' && e.action === '化刹').length;
    return { name, damage, details, energy, intros, total: Object.values(damage).reduce((a, b) => a + b, 0) };
  });
}
