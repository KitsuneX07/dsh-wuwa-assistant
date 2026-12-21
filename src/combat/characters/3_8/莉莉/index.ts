import type { Action, CharacterModel, Gain, State } from '../../../engine/model.ts';
import type { Buff, Healing, Support } from '../../../engine/support.ts';
import { hitEnergy, healing } from './data.ts';

const 香息 = '绮梦香息';
const 祷声 = '梦铃的祷声';
const 进度 = '编织命中数';
const 梦芳 = '梦芳';
const 魇影 = '梦之魇影';
const 编织 = '编织中';
const 祈梦 = '祈梦之愿';
const 香尘 = '香尘';
const 梦乡 = '梦乡';
const 安魂语 = '摇篮的安魂语';
const 永绽待用 = '永绽待用';
const 幽梦 = '幽梦芳香';
const 眠梦 = '斑白眠梦';
const 花束 = '花束的祝福';
const 空中 = '空中';
const 入战 = '莉莉已入战';
const 解放 = '坠于幻梦摇篮';
const 结束 = '结束梦乡';
const 梦缚 = '梦缚持续伤害';
const 延奏 = '熏香绽放';

const ground = ['一', '二', '三', '四'].map(n => `普攻第${n}段`);
const basicHits = [
  [151240011],
  [151240021, 151240022, 151240022, 151240022],
  [151240032],
  [151240041, 151240041, 151240041, 151240042],
];
const basicAmounts = [70, 17.5, 70, 22.5];
const gauge = (resource: string, amount: number, source: string): Gain => ({
  resource,
  amount,
  estimate: { source, method: 'gauge_reading' },
});
const basicGain = (amount: number) =>
  gauge(香息, amount, '视频 01:06.25–01:10.50 回路条约24%/46%/70%/100%，多击段暂均分');
const heavyGain = (amount: number) =>
  gauge(祷声, amount, '视频 01:18–02:02 的满回路进程，按整招命中均分；三链速度暂按1.5倍');
const branches = [
  {
    start: '编织的梦之童话',
    finish: '梦之童话的落幕',
    first: 151250010,
    repeat: 151250011,
    final: 151250032,
    count: 20,
  },
  {
    start: '编织的梦之魇影',
    finish: '梦之魇影的终结',
    first: 151250022,
    repeat: 151250022,
    final: 151250034,
    count: 23,
  },
] as const;
const branch = (s: State) => branches[s.states.has(魇影) ? 1 : 0];
const startName = (b: (typeof branches)[number]) => `重击·${b.start}`;
const finishName = (b: (typeof branches)[number]) => `重击·${b.finish}`;
const continueName = (b: (typeof branches)[number]) => `${startName(b)}·持续`;
const isStart = (id: string) => branches.some(b => startName(b) === id);
const isContinue = (id: string) => branches.some(b => continueName(b) === id);
const isFinish = (id: string) => branches.some(b => finishName(b) === id);
const prayerHits = (count: number, length: number) =>
  Object.fromEntries(Array.from({ length }, (_, i) => [i, [heavyGain(300 / count), { resource: 进度, amount: 1 }]]));
const actions: Action[] = [
  ...basicHits.map(
    (hits, i): Action => ({
      id: ground[i],
      input: 'basicAttack',
      node: 1,
      damageType: 'basic',
      hits,
      selectionResource: 香息,
      hitGains: Object.fromEntries(hits.map((_, j) => [j, basicGain(basicAmounts[i])])),
    }),
  ),
  {
    id: '空中攻击',
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    hits: [151260012],
    consumeState: 空中,
    staminaCost: 30,
    hitGains: { 0: gauge(香息, 70, '空中攻击无直接回路观测，暂按普攻第三段量') },
  },
  {
    id: '闪避反击',
    input: 'basicAttack',
    counter: true,
    node: 1,
    damageType: 'basic',
    hits: [151240031],
    hitGains: { 0: gauge(香息, 120, '闪避反击无直接回路观测，暂按较高单次倍率估测') },
  },
  {
    id: '梦魇调和',
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: [151260011],
    cooldown: 'resonanceSkill',
    cooldownSeconds: 13,
  },
  {
    id: '美梦调和',
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: [151260011],
    cooldown: 'resonanceSkill',
    cooldownSeconds: 13,
  },
  ...branches.flatMap((b): Action[] => [
    {
      id: startName(b),
      input: 'heavyAttack',
      node: 7,
      damageType: 'heavy',
      hits: [b.first],
      selectionResource: 香息,
      cost: { resource: 香息, amount: 300 },
      hold: { min: 1, max: b.count, defaultHits: b.count, damageId: b.repeat, finisherHits: 0 },
      hitGains: prayerHits(b.count, b.count),
    },
    {
      id: continueName(b),
      input: 'basicAttack',
      explicitVariant: true,
      continuation: true,
      node: 7,
      damageType: 'heavy',
      hits: [b.repeat],
      hitGains: prayerHits(b.count, 1),
    },
    {
      id: finishName(b),
      input: 'basicAttack',
      explicitVariant: true,
      node: 7,
      damageType: 'heavy',
      attribute: 'maxHp',
      hits: [b.final],
      selectionResource: 祷声,
    },
  ]),
  {
    id: 解放,
    input: 'liberation',
    hits: [],
    cost: { resource: 'resonance', amount: 175 },
    cooldown: 'liberation',
    cooldownSeconds: 25,
  },
  { id: 结束, input: 'liberation', hits: [], continuation: true },
  {
    id: 梦缚,
    input: 'liberation',
    explicitVariant: true,
    continuation: true,
    node: 3,
    damageType: 'liberation',
    hits: [151270020],
  },
  {
    id: '初绽',
    input: 'intro',
    swap: 'in',
    node: 6,
    damageType: 'intro',
    hits: [151280012, 151280013, 151280013, 151280013],
  },
  { id: '永绽', input: 'intro', swap: 'in', node: 6, damageType: 'intro', attribute: 'maxHp', hits: [151280022] },
  { id: '切入', input: 'swapIn', swap: 'in', hits: [] },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: 延奏, input: 'swapOut', swap: 'out', handover: true, explicitVariant: true, hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '起跳', input: 'jump', hits: [], enter: 空中 },
  { id: '落地', input: 'land', hits: [], consumeState: 空中 },
];
const value = (s: State, resource: string) => s.resources[resource].value;
const attackPerStack = (s: State) => Math.min(0.07, Math.max(0, (s.energyRegen ?? 1) - 1.9) * 0.1);
const echoCrit = (s: State) => Math.min(0.1, Math.max(0, (s.energyRegen ?? 1) - 1.9) / 7);
const clearDreamFame = (s: State): Support => ({
  removeStates: [安魂语],
  costs: [{ resource: 梦芳, amount: value(s, 梦芳) }],
});
const clearWeave = (s: State, interrupted = false): Support => ({
  removeStates: [编织, 祈梦],
  costs: [
    { resource: 祷声, amount: value(s, 祷声) },
    { resource: 进度, amount: value(s, 进度) },
  ],
  ...(interrupted && {
    gains: [
      s.resources[祷声].confidence === 'estimated'
        ? gauge(香息, value(s, 祷声), '中断编织时等量返还估测的梦铃的祷声')
        : { resource: 香息, amount: value(s, 祷声) },
    ],
  }),
});
const weaveHeal = (s: State): Healing => ({
  source: startName(branch(s)),
  target: 'team',
  node: 7,
  attribute: 'maxHp',
  damageType: 'heavy',
  rates: healing.重击·编织的梦之童话治疗量,
  bonus: s.states.has(祈梦) ? 4 : 0,
});
const sleepHeal = (s: State): Healing => ({
  source: '梦乡治疗',
  target: 'active',
  node: 3,
  attribute: 'maxHp',
  damageType: 'liberation',
  rates: healing.梦乡治疗量,
  bonus: s.sequence >= 4 ? 0.3 : 0,
});
const window = (source: string, stat: Buff['stat'], value: number): Buff => ({
  source,
  stat,
  value,
  scope: 'team',
  untilState: 安魂语,
});

export const lily: CharacterModel = {
  id: 1512,
  version: '1',
  dataVersion: '3.8',
  actions,
  hitEnergy,
  resources: { [香息]: 300, [祷声]: 300, [进度]: 23, [梦芳]: 4, resonance: 175 },
  passives: ['织梦的芬芳', '献花予你'],
  passiveCooldowns: [],
  cooldownGroups: [祈梦, 眠梦, '三链·入战'],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  derivedStates: [编织, 祈梦, 入战],
  offFieldPresence: 梦乡,
  lowHpRescue: {
    state: 花束,
    passive: '献花予你',
    source: '花束的祝福·治疗',
    threshold: 0.5,
    maxHpRatio: 0.5,
    cooldown: 120,
    consumeState: true,
  },
  validInitialState(s) {
    return (
      [...s.states].every(name => [魇影, 空中, 永绽待用, 幽梦].includes(name)) &&
      (!s.states.has(空中) || s.active) &&
      [祷声, 进度, 梦芳].every(name => value(s, name) === 0)
    );
  },
  airborne: s => s.states.has(空中),
  onCombatState(inCombat, s) {
    if (s.sequence < 3 || inCombat === s.states.has(入战)) return;
    if (!inCombat) return { removeStates: [入战] };
    return {
      source: '愿您的灵魂不再迷惘',
      states: [{ name: 入战 }],
      ...(!s.cooldowns.has('三链·入战') && {
        gains: [{ resource: 香息, amount: 170 }],
        cooldowns: [{ group: '三链·入战', seconds: 12 }],
      }),
    };
  },
  onPartyIntro(s) {
    if (!s.states.has(安魂语)) return;
    const amount = Math.min(4 - value(s, 梦芳), s.sequence >= 1 ? 2 : 1);
    const stacks = value(s, 梦芳) + amount;
    if (!amount) return;
    return {
      gains: [{ resource: 梦芳, amount }],
      buffs: [
        window(梦芳, 'attackPercent', stacks * attackPerStack(s)),
        ...(s.sequence >= 2
          ? [window(梦芳, 'critRate', stacks * 0.02), window(梦芳, 'critDamage', stacks * 0.06)]
          : []),
      ],
    };
  },
  onHandover(s) {
    if (!s.states.has(香尘)) return;
    if (s.cooldowns.has(眠梦)) return { removeStates: [香尘] };
    const common = { source: 眠梦, scope: 'active', seconds: 30 } as const;
    return {
      removeStates: [香尘],
      cooldowns: [{ group: 眠梦, seconds: 20 }],
      buffs: [
        { ...common, stat: 'attackPercent', value: 0, recipientUnison: { perStack: attackPerStack(s), maxStacks: 4 } },
        { ...common, stat: 'echoCritRate', value: echoCrit(s) },
        { ...common, stat: 'echoCritDamage', value: 2 * echoCrit(s) },
      ],
    };
  },
  onExpiryEffect(name, s) {
    if (name === 安魂语) return clearDreamFame(s);
  },
  adjustHit(action, s, index) {
    if ((isStart(action.id) || isContinue(action.id)) && s.sequence >= 3)
      return { damageId: action.hits[index], damageType: 'heavy', gainScale: { resource: 祷声, multiplier: 1.5 } };
  },
  modifiers(action, s) {
    if (action.id !== '永绽' && !isFinish(action.id ?? '')) return [];
    const excess = Math.max(0, (s.energyRegen ?? 1) - 1);
    return [
      { source: '共鸣效率转化', stat: 'critRate', value: Math.min(0.8, excess * 0.5) },
      { source: '共鸣效率转化', stat: 'critDamage', value: Math.min(1.6, excess) },
    ];
  },
  hitRateScale(action, s) {
    if (s.sequence < 6) return;
    if (action.id === '永绽') return { multiplier: 8, confidence: 'confirmed' };
    if (isFinish(action.id)) return { multiplier: 2, confidence: 'confirmed' };
  },
  onCast(a, s) {
    if (a.swap === 'in') {
      const clear = clearDreamFame(s);
      if (a.id !== '永绽') return clear;
      return { ...clear, removeStates: [安魂语, 梦乡, 永绽待用], states: [{ name: 幽梦, seconds: 8 }] };
    }
    if (a.swap === 'out') {
      const effect = s.states.has(编织) ? clearWeave(s, true) : {};
      return {
        ...effect,
        removeStates: [...(effect.removeStates ?? []), 空中],
        ...(a.handover && {
          buffs: [{ source: 延奏, stat: 'amplification', scope: 'team', value: 0.25, seconds: 30 }],
        }),
      };
    }
    if (a.id === 解放)
      return {
        ...clearDreamFame(s),
        removeStates: [安魂语, 梦乡, 空中],
        states: [{ name: 安魂语, seconds: 25 }, { name: 梦乡, seconds: 50 }, { name: 永绽待用 }],
        heals: [sleepHeal(s)],
        periodicHealing: [{ state: '梦乡治疗', untilState: 梦乡, count: 16, interval: 3, heal: sleepHeal(s) }],
        shields: [{ source: 解放, seconds: 4, attribute: 'maxHp', ratio: 1 }],
      };
    if (a.id === 结束) return { removeStates: [梦乡] };
    if (isStart(a.id))
      return {
        states: [{ name: 编织 }, ...(!s.cooldowns.has(祈梦) ? [{ name: 祈梦 }] : [])],
        ...(!s.cooldowns.has(祈梦) && { cooldowns: [{ group: 祈梦, seconds: 25 }] }),
        ...(s.states.has(幽梦) && { removeStates: [幽梦], gains: [{ resource: 祷声, amount: 100 }] }),
      };
    if (isFinish(a.id)) {
      const clear = clearWeave(s);
      return {
        ...clear,
        states: [{ name: 香尘, seconds: 6 }, ...(s.passives.has('献花予你') ? [{ name: 花束, seconds: 60 }] : [])],
      };
    }
    return {};
  },
  onHit(a, s) {
    if (isStart(a.id) || isContinue(a.id)) {
      const count = value(s, 进度);
      if (count === 1 || count === Math.ceil(branch(s).count / 2) + 1) return { heals: [weaveHeal(s)] };
    }
    if (isFinish(a.id) && s.sequence >= 3) return { resonance: 10, resonanceSource: '愿您的灵魂不再迷惘' };
    return {};
  },
  onFinish(a, s) {
    if (a.id === '梦魇调和') return { states: [{ name: 魇影 }], gains: [{ resource: 香息, amount: 130 }] };
    if (a.id === '美梦调和') return { removeStates: [魇影], gains: [{ resource: 香息, amount: 130 }] };
    if (a.id === '永绽')
      return {
        gains: [{ resource: 香息, amount: 130 }, ...(s.sequence >= 3 ? [{ resource: 香息, amount: 170 }] : [])],
      };
    return {};
  },
  actionAfterFinish(a, s) {
    if ((isStart(a.id) || isContinue(a.id)) && value(s, 进度) >= branch(s).count) return finishName(branch(s));
  },
  check(id, s) {
    const b = branch(s);
    if (id === '切出' || id === 延奏 || id === '切入' || id === '初绽' || id === '永绽') return;
    if (s.states.has(梦乡)) {
      if (id !== 结束 && id !== 梦缚) return { type: 'pending_state', state: 梦乡 };
      return;
    }
    if (id === 结束 || id === 梦缚) return { type: 'not_applicable' };
    if (s.states.has(编织)) {
      if (id === continueName(b)) return;
      if (id === finishName(b)) {
        if (value(s, 进度) >= b.count || value(s, 祷声) >= 300 - 1e-8) return;
        return { type: 'insufficient_resource', resource: 祷声, current: value(s, 祷声), required: 300 };
      }
      return { type: 'pending_state', state: 编织 };
    }
    if (isContinue(id) || isFinish(id)) return { type: 'not_applicable' };
    if (isStart(id) && s.states.has(空中)) return { type: 'airborne' };
    if (id === '落地' && !s.states.has(空中)) return { type: 'grounded' };
    if (id === '起跳' && s.states.has(空中)) return { type: 'airborne' };
  },
  resolve(s) {
    const b = branch(s);
    const next =
      s.previous === '初绽' || s.previous === '永绽'
        ? 2
        : s.previous === '闪避反击'
          ? 3
          : (ground.indexOf(s.previous ?? '') + 1) % 4;
    const normal = s.states.has(空中) ? '空中攻击' : s.previous === 'dodgeSuccess' ? '闪避反击' : ground[next];
    const weaving = s.states.has(编织);
    const finish = weaving && value(s, 祷声) >= 300 - 1e-8;
    return {
      basicAttack: weaving ? (finish ? finishName(b) : continueName(b)) : normal,
      heavyAttack: weaving
        ? finish
          ? finishName(b)
          : continueName(b)
        : value(s, 香息) === 300 && !s.states.has(空中)
          ? startName(b)
          : normal,
      resonanceSkill: s.states.has(魇影) ? '美梦调和' : '梦魇调和',
      liberation: s.states.has(梦乡) ? 结束 : 解放,
      intro: s.states.has(永绽待用) ? '永绽' : '初绽',
      swapIn: '切入',
      swapOut: '切出',
      dodge: '闪避',
      jump: '起跳',
      land: '落地',
    };
  },
};
