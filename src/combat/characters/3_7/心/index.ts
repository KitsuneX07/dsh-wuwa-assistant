import {
  ELECTRO_FLARE,
  type Action,
  type CharacterModel,
  type Gain,
  type Input,
  type State,
} from '../../../engine/model.ts';
import type { Buff, Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 照世 = '照世相';
const 心相 = '心相心生';
const 统御 = '统御众机';
const 心锁 = '活字心锁';
const 空中 = '心空中';
const 照世空中 = '心照世相空中';
const 入战 = '心已入战';
const 同奏 = '同奏';
const 溯意 = '溯意';
const 同奏待用 = '转相·同奏待用';
const 照夜明 = '照夜明';
const 灯同辉 = '灯同辉·';
const 电磁来源 = '循流引兴替·';
const 固有一 = '循流引兴替';
const 固有二 = '信步拾清欢';
const 四链 = '浮灯照水藏微愿';
const 六链 = '不教朝月负今人';
const 应世心 = '应世心';
const 照世心 = '照世心';
const 霆心域 = '霆心域';
const 霆霓 = '霆霓';
const 电磁次数 = '万阙连衡电磁剩余次数';
const 心锁额外 = '活字心锁·额外照世心待用';
const 敕令 = '敕令';
const 飞阙 = '飞阙';
const 飞阙窗口 = '飞阙待命';
const 飞阙次数 = '飞阙待命次数';
const 了尘愿 = '了尘愿';
const 承天则 = '承天则';
const 入战链 = '一念初醒问此身';
const 转相 = '转相';
const 万阙垂天 = '万阙垂天';
const 转相待用 = '转相待用';
const 垂天待用 = '万阙垂天待用';
const 借应 = '借相·应世';
const 借照 = '借相·照世';
const 借相 = '借相';
const 应重 = '重击·应世相';
const 闲重 = '重击·应世相·闲中御';
const 闲空 = '空中攻击·应世相·闲中御';
const 闲中御 = '闲中御持续';
const 心狐 = '心狐';
const 心狐待用 = '心狐待用';
const 退狐 = '退出心狐';
const 应空 = '空中攻击·应世相';
const 应反 = '闪避反击·应世相';
const 照重 = '重击·照世相';
const 照空 = '空中攻击·照世相';
const 照挑 = '上挑攻击·照世相';
const 照反 = '闪避反击·照世相';
const 连反 = '闪避反击·照世相·万阙连衡';
const 步 = '重击·应世相·步红尘';
const 镇红 = '重击·应世相·镇红尘';
const 临 = '重击·照世相·临寰宇';
const 镇寰 = '重击·照世相·镇寰宇';
const 应技 = '共鸣技能·应世相';
const 照技 = '共鸣技能·照世相';
const 连技 = '共鸣技能·照世相·万阙连衡';
const 应奏 = '变奏技能·应世相';
const 照奏 = '变奏技能·照世相';
const 应同 = '变奏技能·应世相·诸相同奏';
const 照同 = '变奏技能·照世相·诸相同奏';
const 应电 = '变奏技能·应世相·电磁';
const 照电 = '变奏技能·照世相·电磁';
const 延奏 = '身作千灯';
const 应连 = ['一', '二', '三', '四'].map(n => `普攻·应世相第${n}段`);
const 照连 = ['一', '二', '三'].map(n => `普攻·照世相第${n}段`);
const 万连 = ['一', '二', '三', '四'].map(n => `普攻·照世相·万阙连衡第${n}段`);
const 接续 = [...应连.slice(1), ...照连.slice(1), ...万连.slice(1)].map(n => `${n}待用`);
const 应重击 = [步, 镇红];
const 照重击 = [临, 镇寰];
const 应变奏 = [应奏, 应电, 应同];
const 照变奏 = [照奏, 照电, 照同];
const 强变奏 = [应同, 照同];
const 万阙普攻 = [...万连, 连反];
const pending = [应技, 照技].map(n => `${n}·尾击待命`);
const has = (s: State, n: string) => s.states.has(n);
const value = (s: State, n: string) => s.resources[n].value;
const isElectro = (s: Pick<State, 'resonanceMode'>) => s.resonanceMode === '电磁';
const gold = (s: State) => has(s, 照世);
const air = (s: State) => has(s, 空中) || has(s, 照世空中);
const state = (name: string, seconds?: number) => ({ name, seconds });
const clear = (s: State, resource: string) => ({ resource, amount: value(s, resource) });
const repeat = (id: number, count: number) => Array<number>(count).fill(id);
const estimate = {
  source: '鱼头·心 回路/技能解析；BV1dqa96bE2S 02:22–03:03、07:54–08:34、09:38–09:50、18:14–19:10、21:04–21:14',
  method: 'gauge_reading',
} as const;
const credit = (resource: string, amount: number): Gain => ({ resource, amount, estimate });
function amounts(hits: readonly number[], resource: string, total: number) {
  return Object.fromEntries(
    hits.map((_, i) => [i, credit(resource, Math.floor(total / hits.length) + (i < total % hits.length ? 1 : 0))]),
  );
}
type HitAction = Extract<Action, { damageType: string }>;
function attack(
  id: string,
  input: Input,
  node: number,
  damageType: HitAction['damageType'],
  hits: number[],
  resource?: string,
  amount = 0,
  other: Partial<HitAction> = {},
): HitAction {
  return {
    id,
    input,
    node,
    damageType,
    hits,
    ...(resource && { hitGains: amounts(hits, resource, amount) }),
    ...other,
  };
}
const normalRed = [
  attack(应连[0], 'basicAttack', 1, 'basic', [1311100101, 1311100102], 应世心, 5),
  attack(应连[1], 'basicAttack', 1, 'basic', [1311100201, 1311100201, 1311100202, 1311100203], 应世心, 15),
  attack(应连[2], 'basicAttack', 1, 'basic', [1311100301, 1311100301, 1311100302, 1311100302, 1311100303], 应世心, 20),
  attack(应连[3], 'basicAttack', 1, 'basic', [1311100401, 1311100402, 1311100404], 应世心, 40),
];
const normalGold = [
  attack(照连[0], 'basicAttack', 1, 'basic', [1311200101, 1311200101, 1311200106], 照世心, 30),
  attack(照连[1], 'basicAttack', 1, 'basic', repeat(1311200204, 2), 照世心, 30),
  attack(
    照连[2],
    'basicAttack',
    1,
    'basic',
    [...repeat(1311200301, 4), ...repeat(1311200302, 2), ...repeat(1311200303, 4)],
    照世心,
    90,
  ),
];
function commandBasic(id: string, hits: number[], total: number, counter = false): HitAction {
  return {
    ...attack(id, 'basicAttack', 1, 'basic', hits, undefined, 0, { counter }),
    hitCosts: Object.fromEntries(
      Object.entries(amounts(hits, 照世心, total)).map(([i, gain]) => [i, { ...gain, timing: 'after' as const }]),
    ),
  };
}
const enhanced = [
  commandBasic(万连[0], repeat(1311220101, 3), 50),
  commandBasic(万连[1], repeat(1311220201, 3), 50),
  commandBasic(万连[2], repeat(1311220301, 5), 75),
  commandBasic(万连[3], [...repeat(1311220402, 7), 1311220403], 125),
  commandBasic(连反, repeat(1311200601, 3), 75, true),
];
const redSkill = attack(
  应技,
  'resonanceSkill',
  2,
  'resonanceSkill',
  [1311120101, 1311120102, 1311120103, 1311120104, 1311120104, 1311120105],
  应世心,
  10,
  { cooldown: 应技, cooldownSeconds: 12 },
);
const goldSkill = attack(
  照技,
  'resonanceSkill',
  2,
  'resonanceSkill',
  [...repeat(1311210102, 4), 1311210103],
  照世心,
  100,
  {
    cooldown: 照技,
    cooldownSeconds: 20,
    selectionResource: 照世心,
    hitGains: Object.fromEntries([5, 5, 5, 5, 80].map((amount, index) => [index, credit(照世心, amount)])),
  },
);
const early = [redSkill, goldSkill].map(a => ({
  ...a,
  id: `${a.id}·前段`,
  hits: a.hits.slice(0, -1),
  explicitVariant: true,
  hitGains: Object.fromEntries(Object.entries(a.hitGains ?? {}).filter(([i]) => Number(i) < a.hits.length - 1)),
}));
const intro = (id: string, hits: number[], damageType: HitAction['damageType'], red: boolean, gain = 0) =>
  attack(id, 'intro', 6, damageType, hits, red ? undefined : 照世心, gain, {
    swap: 'in',
    ...(red && { gain: { resource: 应世心, amount: 60 } }),
  });
const redAir = attack(应空, 'basicAttack', 1, 'basic', [1311100801], 应世心, 10, { staminaCost: 30 });
const goldAir = attack(照空, 'resonanceSkill', 1, 'basic', [1311201101, 1311201102], 照世心, 30, {
  staminaCost: 30,
  circuitCast: true,
});
const goldJump = attack(照挑, 'jump', 1, 'basic', [1311201201, 1311201202], 照世心, 30);
const redHeavy = (id: string, ids: number[], enhanced: boolean): HitAction =>
  attack(id, 'heavyAttack', 7, 'resonanceSkill', ids, undefined, 0, {
    staminaCost: 20,
    cost: { resource: 应世心, amount: 100 },
    selectionResource: 应世心,
    ...(enhanced && { cooldown: 了尘愿, cooldownSeconds: 24 }),
  });
const goldHeavy = (id: string, ids: number[], enhanced: boolean): HitAction =>
  attack(id, 'heavyAttack', 7, 'resonanceSkill', ids, undefined, 0, {
    staminaCost: 20,
    selectionResource: 照世心,
    freezeTimers: true,
    ...(enhanced && { cooldown: 承天则, cooldownSeconds: 24 }),
  });
const actions: Action[] = [
  ...normalRed,
  ...normalGold,
  ...enhanced,
  attack(
    应重,
    'heavyAttack',
    1,
    'heavy',
    [1311100406, 1311100407, 1311100409, 1311100408, 1311100408, 1311100408],
    应世心,
    15,
    { staminaCost: 20 },
  ),
  attack(闲重, 'heavyAttack', 1, 'heavy', [1311100601], undefined, 0, {
    staminaCost: 5,
    hold: { min: 1, max: 25, damageId: 1311100601, finisherHits: 0, defaultHits: 25 },
    hitGains: amounts(repeat(1311100601, 25), 应世心, 50),
  }),
  redAir,
  { ...redAir, id: 闲空, hits: [1311110101] },
  attack(应反, 'basicAttack', 1, 'basic', [1311150101, 1311150101, 1311150102, 1311150103], 应世心, 20, {
    counter: true,
  }),
  attack(照重, 'heavyAttack', 1, 'heavy', repeat(1311200402, 2), 照世心, 30, {
    staminaCost: 20,
    selectionResource: 照世心,
  }),
  goldAir,
  goldJump,
  attack(照反, 'basicAttack', 1, 'basic', repeat(1311200502, 2), 照世心, 50, { counter: true }),
  redSkill,
  goldSkill,
  ...early,
  attack(
    连技,
    'resonanceSkill',
    7,
    'resonanceSkill',
    [...repeat(1311220001, 4), 1311220011, ...repeat(1311220012, 2), ...repeat(1311220013, 2)],
    undefined,
    0,
    { cooldown: 连技, cooldownSeconds: 12, selectionResource: 照世心 },
  ),
  redHeavy(步, [13111202010, ...repeat(13111202020, 6), 13111202030], false),
  redHeavy(镇红, [13111202110, ...repeat(13111202120, 6), 13111202130], true),
  goldHeavy(临, [...repeat(13112205010, 4), 13112205020], false),
  goldHeavy(镇寰, [...repeat(13112205110, 4), 13112205120], true),
  { id: 转相, input: 'liberation', hits: [], cooldown: 转相, cooldownSeconds: 25 },
  {
    ...normalRed[1],
    id: `${借应}·地面`,
    input: 'liberation',
    castInput: 'liberation',
    cooldown: 借相,
    cooldownSeconds: 1.5,
  },
  { ...redAir, id: `${借应}·空中`, input: 'liberation', castInput: 'liberation', cooldown: 借相, cooldownSeconds: 1.5 },
  {
    ...goldJump,
    id: `${借照}·地面`,
    input: 'liberation',
    castInput: 'liberation',
    cooldown: 借相,
    cooldownSeconds: 1.5,
  },
  {
    ...goldAir,
    id: `${借照}·空中`,
    input: 'liberation',
    castInput: 'liberation',
    cooldown: 借相,
    cooldownSeconds: 1.5,
  },
  attack(
    万阙垂天,
    'liberation',
    3,
    'resonanceSkill',
    [13112401010, 13112401020, 13112401030, 13112401040, 13112401050, 13112401060],
    undefined,
    0,
    { cost: { resource: 'resonance', amount: 125 } },
  ),
  intro(应奏, [1311130201, 1311130202, 1311130203, 1311130204, 1311130204, 1311130204], 'intro', true),
  intro(应电, [1311130101, 1311130101, 1311130102, 1311130102, 1311130103], 'intro', true),
  intro(应同, [1311130301, 1311130302, 1311130303, 1311130304, 1311130304, 1311130304], 'resonanceSkill', true),
  intro(
    照奏,
    [...repeat(1311230201, 4), 1311230211, ...repeat(1311230212, 2), ...repeat(1311230213, 2)],
    'intro',
    false,
  ),
  intro(照电, [...repeat(1311230101, 4), ...repeat(1311230102, 2), ...repeat(1311230103, 4)], 'intro', false, 100),
  intro(
    照同,
    [...repeat(1311230301, 4), 1311230311, ...repeat(1311230312, 2), ...repeat(1311230313, 2)],
    'resonanceSkill',
    false,
  ),
  { ...normalRed[0], id: '切入·应世相', input: 'swapIn', swap: 'in' },
  { ...normalGold[0], id: '切入·照世相', input: 'swapIn', swap: 'in' },
  { ...enhanced[0], id: '切入·万阙连衡', input: 'swapIn', swap: 'in' },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  {
    id: 延奏,
    input: 'swapOut',
    swap: 'out',
    handover: true,
    explicitVariant: true,
    hits: [],
    outro: { node: 8, count: 1, attackMultiplier: 1 },
  },
  { id: 退狐, input: 'resonanceSkill', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
];
function nextBasic(s: State) {
  if (has(s, 心狐)) return 应连[3];
  if (s.previous === 'dodgeSuccess') return gold(s) ? (has(s, 统御) ? 连反 : 照反) : 应反;
  if (!gold(s) && has(s, 闲中御)) return 闲空;
  if (!gold(s) && air(s)) return 应空;
  const list = gold(s) ? (has(s, 统御) ? 万连 : 照连) : 应连;
  return list.find(n => has(s, `${n}待用`)) ?? list[0];
}
function nextHeavy(s: State) {
  if (gold(s)) {
    if (has(s, 统御) && value(s, 照世心) === 0) return s.cooldowns.has(承天则) ? 临 : 镇寰;
    return 照重;
  }
  if (air(s)) return 闲重;
  if (value(s, 应世心) === 100) return s.cooldowns.has(了尘愿) ? 步 : 镇红;
  return 应重;
}
function nextSkill(s: State) {
  if (has(s, 心狐)) return 退狐;
  if (!gold(s)) return 应技;
  if (air(s)) return 照空;
  return !has(s, 统御) && value(s, 照世心) === 300 ? 连技 : 照技;
}
function nextLiberation(s: State) {
  if (gold(s)) return has(s, 垂天待用) ? 万阙垂天 : `${借应}·${air(s) ? '空中' : '地面'}`;
  if (has(s, 心相)) return `${借照}·${air(s) ? '空中' : '地面'}`;
  return 转相;
}
function nextIntro(s: State) {
  if (isElectro(s)) return gold(s) ? 照电 : 应电;
  if (s.respondingToUnison || has(s, 溯意)) return gold(s) ? 照同 : 应同;
  return gold(s) ? 照奏 : 应奏;
}
function allElementBuff(): Buff {
  return { source: 四链, scope: 'team', stat: 'damageBonus', value: 0.2, seconds: 30 };
}
function clearField(s: State) {
  return {
    removeStates: [心相, 统御, 心锁, 心锁额外, 垂天待用, ...接续],
    costs: [clear(s, 照世心), clear(s, 霆霓), clear(s, 电磁次数)],
  };
}
function flareFinish(s: State): Support {
  const stacks = value(s, 霆心域);
  return isElectro(s)
    ? {
        ...(s.active &&
          stacks > 0 &&
          s.electroFlareStacks > 0 && { electroFlareDamage: (s.sequence >= 1 ? 0.42 : 0.35) * stacks }),
        costs: [clear(s, 霆心域)],
      }
    : {};
}
function armFlyingPavilion(s: State): Support | undefined {
  if (value(s, 敕令) === 0 || !has(s, 敕令)) return;
  const remaining = value(s, 飞阙次数);
  return {
    states: [state(飞阙窗口, 3)],
    ...(remaining < 3 && { gains: [{ resource: 飞阙次数, amount: 3 - remaining }] }),
  };
}
const known = [
  照世,
  心相,
  统御,
  心锁,
  空中,
  照世空中,
  心狐,
  心狐待用,
  入战,
  同奏,
  溯意,
  同奏待用,
  照夜明,
  心锁额外,
  飞阙窗口,
  敕令,
  转相待用,
  垂天待用,
  闲中御,
  ...接续,
  ...pending,
];
export const xin: CharacterModel = {
  id: 1311,
  version: '1',
  dataVersion: '3.8',
  resonanceModes: ['同奏', '电磁'],
  resources: {
    应世心: 100,
    照世心: 300,
    霆心域: 100,
    霆霓: 10,
    万阙连衡电磁剩余次数: 5,
    敕令: 21,
    飞阙待命次数: 3,
    resonance: 125,
  },
  hitEnergy,
  actions,
  passives: [固有一, 固有二],
  passiveCooldowns: [],
  cooldownGroups: [应技, 照技, 连技, 转相, 借相, 了尘愿, 承天则, 入战链, '授以舟楫渡潮生'],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  tuning: { baseBoost: 0 },
  derivedStates: [入战, 心锁额外],
  isDerivedState: n => n.startsWith(灯同辉) || n.startsWith(电磁来源),
  airborne: air,
  staminaRecoveryBlockedBy: 照世空中,
  periodicResources: [
    {
      state: 闲中御,
      interval: 1,
      staminaCost: 5,
      enabled: s => has(s, 闲中御),
      afterTick: s => (s.stamina === 0 ? { removeStates: [闲中御] } : undefined),
    },
  ],
  unison: s =>
    isElectro(s)
      ? undefined
      : {
          extraSources: [...(s.passives.has(固有二) ? [固有二] : []), ...(s.sequence >= 6 ? [六链] : [])],
        },
  electroFlare(s) {
    if (!isElectro(s)) return;
    return {
      preserve: has(s, 入战),
      ...(s.sequence >= 6 && has(s, 入战) && { fixedCrit: { critRate: 0.8, critDamage: 2.3 } }),
      conversion: { resource: 霆心域, source: 霆心域 },
      ...(s.passives.has(固有二) &&
        has(s, 心相) && { refill: { source: 固有二, mark: '疾霆', ready: value(s, 霆霓) === 10, cap: 16 } }),
    };
  },
  validInitialState(s) {
    return (
      [...s.states].every(n => known.includes(n)) &&
      Object.entries(s.resources).every(([name, r]) => name === 'resonance' || Number.isInteger(r.value)) &&
      (!has(s, 统御) || gold(s)) &&
      (!has(s, 照世空中) || gold(s)) &&
      (!has(s, 心狐) || (!gold(s) && !air(s))) &&
      has(s, 敕令) === value(s, 敕令) > 0 &&
      has(s, 飞阙窗口) === value(s, 飞阙次数) > 0 &&
      (!has(s, 心锁) || (gold(s) && !has(s, 统御))) &&
      (!has(s, 垂天待用) || !has(s, 统御)) &&
      (!isElectro(s) || ![同奏, 溯意, 同奏待用].some(n => has(s, n))) &&
      (isElectro(s) || [霆心域, 霆霓, 电磁次数].every(n => value(s, n) === 0)) &&
      接续.filter(n => has(s, n)).length <= 1
    );
  },
  resolve(s) {
    return {
      basicAttack: nextBasic(s),
      heavyAttack: nextHeavy(s),
      resonanceSkill: nextSkill(s),
      liberation: nextLiberation(s),
      intro: nextIntro(s),
      swapIn: !gold(s) ? '切入·应世相' : has(s, 统御) ? '切入·万阙连衡' : '切入·照世相',
      swapOut: '切出',
      dodge: '闪避',
      jump: gold(s) ? 照挑 : '起跳',
      land: '落地',
    };
  },
  check(id, s) {
    if (has(s, 心狐) && actions.some(a => a.id === id && a.input === 'liberation'))
      return { type: 'pending_state', state: 退狐 };
    if (id === 转相 && !has(s, 转相待用)) return { type: 'pending_state', state: 转相待用 };
    if (id === 万阙垂天 && !has(s, 垂天待用)) return { type: 'pending_state', state: 垂天待用 };
    if (id === 连技 && value(s, 照世心) < 300)
      return { type: 'insufficient_resource', resource: 照世心, current: value(s, 照世心), required: 300 };
    if ((id === '起跳' || id === 照挑) && air(s)) return { type: 'airborne' };
    if (id === '落地' && !air(s)) return { type: 'grounded' };
    if (id === 闲重 && has(s, 闲中御)) return { type: 'pending_state', state: 闲中御 };
    const variant = early.find(a => a.id === id);
    if (variant || [应技, 照技].includes(id)) {
      const base = id.replace('·前段', '');
      if (base !== nextSkill(s)) return { type: 'replaced', by: nextSkill(s) };
      const waiting = pending.find(n => has(s, n));
      if (waiting) return { type: 'pending_state', state: waiting };
    }
    if (id === '切出' && has(s, 同奏)) return { type: 'replaced', by: 延奏 };
  },
  adjustAction(a, s) {
    if (!a.damageType) return a;
    let result = a;
    const borrowed = a.id.startsWith(借应) || a.id.startsWith(借照);
    if ((!s.active && a.swap !== 'in') || (gold(s) && has(s, 统御) && !borrowed))
      result = { ...result, hitGains: undefined, hitCosts: !s.active && a.swap !== 'in' ? undefined : a.hitCosts };
    if (air(s) && gold(s) && (照连.includes(a.id) || 万连.includes(a.id) || a.id === 连反 || a.id === 照反))
      result = { ...result, staminaCost: 5 };
    if ((s.sequence >= 2 && [...应重击, ...照重击].includes(a.id)) || (s.sequence >= 3 && a.id === 万阙垂天))
      result = { ...result, hits: a.hits.map(id => id + 1) };
    return result;
  },
  hitRateScale(a, s) {
    if (s.sequence >= 1 && 强变奏.includes(a.id))
      return { multiplier: 1.15 + 0.1 * Math.min(4, s.unisonStacks), confidence: 'confirmed' };
  },
  modifiers(a, s) {
    if (a.damageType !== 'resonanceSkill') return [];
    return [
      ...(s.sequence >= 3 && !isElectro(s) && a.id === 万阙垂天
        ? [{ source: '溪山深处留归梦', stat: 'critDamage' as const, value: 0.2 + 0.15 * Math.min(4, s.unisonStacks) }]
        : []),
      ...(s.sequence >= 6
        ? [
            { source: 六链, stat: 'vulnerability' as const, value: 0.4 },
            { source: 六链, stat: 'defenseIgnore' as const, value: 0.2 },
          ]
        : []),
    ];
  },
  onCombatState(inCombat, s) {
    if (inCombat === has(s, 入战)) return;
    if (!inCombat) return { removeStates: [入战] };
    const gains: Gain[] = [];
    const cooldowns: NonNullable<Support['cooldowns']>[number][] = [];
    const cooldownResets: string[] = [];
    if (isElectro(s) && s.sequence >= 1 && value(s, 霆心域) < 50 && !s.cooldowns.has('授以舟楫渡潮生')) {
      gains.push({ resource: 霆心域, amount: 50 - value(s, 霆心域) });
      cooldowns.push({ group: '授以舟楫渡潮生', seconds: 12 });
    }
    if (s.sequence >= 2 && !s.cooldowns.has(入战链)) {
      gains.push({ resource: 应世心, amount: 100 });
      cooldownResets.push(了尘愿, 承天则);
      cooldowns.push({ group: 入战链, seconds: 12 });
    }
    return { states: [state(入战), state(照夜明)], gains, cooldowns, cooldownResets };
  },
  onPartyUnison(e, s) {
    const states = !isElectro(s) && e.type === 'gained' && e.origin !== 1311 ? [state(`${灯同辉}${e.origin}`)] : [];
    return { states, ...(s.sequence >= 4 && { buffs: [allElementBuff()] }) };
  },
  onAllyCast(cast, s) {
    if (isElectro(s) && s.passives.has(固有一) && [1309, 1310].includes(cast.origin) && cast.action === '不啻惊雷')
      return {
        buffs: [
          {
            source: '循流引兴替·不啻惊雷',
            scope: 'team',
            characters: [1311, cast.origin],
            stat: 'electroBonus',
            value: 0.2,
            seconds: 30,
          },
        ],
      };
  },
  onPartyStatusApplied(e, s) {
    if (e.status !== ELECTRO_FLARE) return;
    const effect: NonNullable<ReturnType<NonNullable<CharacterModel['onPartyStatusApplied']>>> = {};
    const added = (e.added ?? 0) + (e.burstAdded ?? 0);
    if (added <= 0) return effect;
    if (s.sequence >= 4) effect.buffs = [allElementBuff()];
    if (!isElectro(s)) return effect;
    const origin = `${电磁来源}${e.origin}`;
    if (s.passives.has(固有一) && !has(s, origin) && [...s.states].filter(n => n.startsWith(电磁来源)).length < 2) {
      effect.states = [state(origin)];
      effect.buffs = [
        ...(effect.buffs ?? []),
        { source: origin, scope: 'self', stat: 'electroBonus', value: 0.25, untilState: origin },
      ];
    }
    if (s.passives.has(固有二) && e.origin !== 1311 && !has(s, 心相))
      effect.gains = [{ resource: 霆霓, amount: e.added ?? 0 }];
    return effect;
  },
  onActiveDamage: armFlyingPavilion,
  onTargetEvent(e, s) {
    if (e.type === 'defeat' && has(s, 心锁)) return { removeStates: [心锁] };
    if (
      e.originActive &&
      (e.type === 'statusDamage' || (e.type === 'hit' && e.coordinated && !(e.origin === 1311 && e.source === 飞阙)))
    )
      return armFlyingPavilion(s);
  },
  delayedAttack: [
    {
      state: 飞阙窗口,
      tick(s) {
        if (!has(s, 飞阙窗口) || !has(s, 敕令) || value(s, 敕令) === 0 || value(s, 飞阙次数) === 0) return;
        return {
          hits: [{ source: 飞阙, node: 3, damageType: 'liberation', damageId: 1311240404, coordinated: true }],
          effect: {
            costs: [
              { resource: 敕令, amount: 1 },
              { resource: 飞阙次数, amount: 1 },
            ],
            removeStates: [...(value(s, 敕令) === 1 ? [敕令, 飞阙窗口] : value(s, 飞阙次数) === 1 ? [飞阙窗口] : [])],
          },
        };
      },
    },
    ...[redSkill, goldSkill].map((a, i) => ({
      state: pending[i],
      tick(s: State) {
        if (!has(s, pending[i])) return;
        return { action: a.id, fromHit: a.hits.length - 1, effect: { removeStates: [pending[i]] } };
      },
    })),
  ],
  onCast(a, s) {
    if (应变奏.includes(a.id) || 照变奏.includes(a.id)) {
      const effect: Support = {};
      if (强变奏.includes(a.id) && s.passives.has(固有一))
        effect.buffs = [
          { source: 固有一, scope: 'self', stat: 'attackPercent', value: 0.5, seconds: 8, untilSwap: true },
        ];
      if (照变奏.includes(a.id) && !isElectro(s)) {
        effect.states = [state(统御, 13)];
        effect.gains = [{ resource: 照世心, amount: 300 }];
        effect.removeStates = [心锁];
      }
      return effect;
    }
    if (a.id === 转相) {
      return {
        states: [
          state(照世),
          state(心相, 45),
          state(敕令, 45),
          ...(isElectro(s) ? [state(心锁额外)] : has(s, 同奏待用) ? [state(同奏, 5)] : []),
        ],
        removeStates: [转相待用, 同奏待用, 统御, 心锁, ...接续],
        costs: [clear(s, 照世心), clear(s, 飞阙次数)],
        gains: [{ resource: 敕令, amount: 21 }, ...(isElectro(s) ? [{ resource: 电磁次数, amount: 5 }] : [])],
        ...(isElectro(s) && { negativeStatus: { name: ELECTRO_FLARE, stacks: 5 } }),
      };
    }
    if (a.id.startsWith(借应))
      return { removeStates: [照世, 照世空中, 统御, 心锁, ...接续], costs: [clear(s, 照世心)] };
    if (a.id.startsWith(借照)) return { states: [state(照世)], removeStates: [...接续] };
    if (a.id === 连技) return { states: [state(统御, 13)], removeStates: [心锁, ...接续] };
    if (照重击.includes(a.id)) return { removeStates: [统御], states: [state(垂天待用)] };
    if (a.id === 延奏 && has(s, 照夜明)) {
      const ids = [...s.states].filter(n => n.startsWith(灯同辉)).map(n => Number(n.slice(灯同辉.length)));
      return {
        removeStates: [照夜明],
        buffs: isElectro(s)
          ? [{ source: 延奏, scope: 'allies', stat: 'electroAmplification', value: 0.2, seconds: 20 }]
          : ids.length
            ? [{ source: 延奏, scope: 'allies', characters: ids, stat: 'amplification', value: 0.2, seconds: 30 }]
            : [],
      };
    }
    return {};
  },
  onHit(a, s, index) {
    const effect: Support = {};
    const id = a.id === '切入·万阙连衡' ? 万连[0] : a.id.replace('·前段', '');
    const last = index === a.hits.length - 1 && !a.id.endsWith('·前段');
    if (last && [照连[1], 照重, 照反, 照技].includes(id) && has(s, 心锁)) {
      const bonus = isElectro(s) && has(s, 心锁额外) && s.active && !has(s, 统御);
      effect.removeStates = [心锁, ...(bonus ? [心锁额外] : [])];
      effect.hits = repeat(1311200104, 2).map(damageId => ({
        source: 心锁,
        node: 1,
        damageType: 'basic',
        damageId,
        hitEnergy: true,
        ...(s.active && !has(s, 统御) && { gain: credit(照世心, 10) }),
      }));
      if (bonus) effect.gains = [{ resource: 照世心, amount: 150 }];
    }
    if (isElectro(s)) {
      if (last && [应电, 照电, 镇红, 连技, 镇寰].includes(id))
        effect.negativeStatus = { name: ELECTRO_FLARE, stacks: [连技, 镇寰].includes(id) ? 5 : 1 };
      if (万阙普攻.includes(id) && value(s, 电磁次数) > 0) {
        effect.negativeStatus = { name: ELECTRO_FLARE, stacks: 1 };
        effect.costs = [{ resource: 电磁次数, amount: 1 }];
      }
      if (last && [应技, 照技].includes(id)) Object.assign(effect, flareFinish(s));
      if (last && id === 万阙垂天 && s.sequence >= 3 && s.electroFlareStacks > 0) effect.electroFlareDamage = 15;
    }
    return effect;
  },
  onFinish(a, s) {
    const id = a.id;
    if (id === 转相) return { removeStates: [空中, 照世空中, 飞阙窗口, 心狐, 心狐待用] };
    if (id === 万阙垂天) {
      const field = clearField(s);
      return { ...field, removeStates: [照世, 空中, 照世空中, ...field.removeStates], states: [state(照夜明)] };
    }
    if (id === 延奏 || id === '切出') return { removeStates: [空中, 照世空中, 闲中御, 心狐, 心狐待用, ...接续] };
    const states: NonNullable<Support['states']> = [];
    const removeStates = [...接续, 闲中御, 心狐, 心狐待用];
    const effect: Support = { states, removeStates };
    const ordinary =
      id === '切入·应世相' ? 应连[0] : id === '切入·照世相' ? 照连[0] : id === '切入·万阙连衡' ? 万连[0] : id;
    for (const list of [应连, 照连, 万连]) {
      const index = list.indexOf(ordinary);
      if (index >= 0 && index < list.length - 1) states.push(state(`${list[index + 1]}待用`));
    }
    if (ordinary === 照连[0]) states.push(state(心锁));
    if ([应重, 应空, 闲空, `${借应}·空中`].includes(id)) states.push(state(`${应连[1]}待用`));
    if (id === `${借应}·地面`) states.push(state(`${应连[2]}待用`));
    if (id === 应反) states.push(state(`${应连[2]}待用`));
    if ([应技, early[0].id, 应电].includes(id)) states.push(state(`${应连[3]}待用`));
    if ([照重, 照反, 连反].includes(id)) states.push(state(`${(id === 连反 ? 万连 : 照连)[2]}待用`));
    if (id === 闲重) states.push(state(闲中御), state(空中));
    if (['起跳'].includes(id)) states.push(state(空中));
    if ([照挑, `${借照}·地面`].includes(id)) states.push(state(照世空中));
    if ([应空, 闲空, 照空, `${借照}·空中`, `${借应}·空中`, '落地'].includes(id)) removeStates.push(空中, 照世空中);
    if (应变奏.includes(id)) {
      removeStates.push(空中, 照世空中);
      if (!isElectro(s)) states.push(state(同奏待用), state(`${应连[2]}待用`));
    }
    if (强变奏.includes(id)) {
      if (s.respondingToUnison) states.push(state(溯意));
      else removeStates.push(溯意);
    }
    if (应重击.includes(id) && !has(s, 心相)) states.push(state(转相待用));
    const earlyIndex = early.findIndex(a => a.id === id);
    if (id === 应技 && !air(s)) states.push(state(心狐待用));
    if (earlyIndex >= 0) states.push(state(pending[earlyIndex]));
    else if (id !== '闪避' && ![应技, 照技].includes(id) && pending.some(n => has(s, n))) {
      removeStates.push(...pending);
      if (isElectro(s)) effect.costs = [clear(s, 霆心域)];
    }
    if (id === '闪避') {
      removeStates.push(...pending);
      if (isElectro(s) && pending.some(n => has(s, n))) effect.costs = [clear(s, 霆心域)];
    }
    return effect;
  },
  onSprint(s) {
    if (has(s, 心狐待用) && !air(s)) return { states: [state(心狐)], removeStates: [心狐待用] };
  },
  onDamageTaken(s) {
    if (has(s, 心狐)) return { removeStates: [心狐], states: [state(`${应连[3]}待用`)] };
  },
  onDodgeSuccess: () => ({ removeStates: [...接续, 心狐, 心狐待用, 闲中御] }),
  onExpiryEffect(name, s) {
    if (name === 统御) return { costs: [clear(s, 照世心)], removeStates: [...接续] };
    if (name === 心相) return { costs: [clear(s, 霆霓)] };
    if (name === 敕令) return { costs: [clear(s, 敕令), clear(s, 飞阙次数)], removeStates: [飞阙窗口] };
    if (name === 飞阙窗口) return { costs: [clear(s, 飞阙次数)] };
    if (pending.includes(name) && isElectro(s)) return { costs: [clear(s, 霆心域)] };
  },
};
