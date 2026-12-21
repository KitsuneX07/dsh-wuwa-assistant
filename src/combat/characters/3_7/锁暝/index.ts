import type { Action, CharacterModel, Gain, Input, State } from '../../../engine/model.ts';
import type { Buff, Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 妄执 = '妄执';
const 念深 = '念深';
const 念劫 = '念劫';
const 同奏 = '同奏';
const 协契 = '协契';
const 禁锁契主 = '禁锁契主';
const 刻心待用 = '刻心念待用';
const 增援窗口 = '沉契凝锁·延奏窗口';
const 凄雨 = '凄雨瘴雷';
const 雷痕 = '雷痕';
const 雷痕待命 = '雷痕待命';
const 雷痕次数 = '雷痕剩余次数';
const 雷痕连续次数 = '雷痕待命次数';
const 雨浸旧契 = '雨浸旧契';
const 沉契凝锁 = '沉契凝锁';
const 孤伞独行 = '孤伞独行';
const 破雷斩恶 = '破雷斩恶';
const 承印于心 = '承印于心';
const 空中 = '空中';
const 破隙 = '共鸣技能·拢伞形·破隙';
const 赤芒 = '共鸣技能·解伞形·赤芒瞬闪';
const 破隙反击 = `${破隙}·受击`;
const 赤芒待用 = '赤芒瞬闪待用';
const 锁妄 = '共鸣技能·拢伞形·锁妄念';
const 无舍 = '共鸣技能·解伞形·无舍念';
const 无舍长 = `${无舍}·长按`;
const 刻心 = '普攻·暝伞形·刻心念';
const 刻心长 = `${刻心}·长按`;
const 刻心收招 = `${刻心}·收招`;
const 重锁 = '共鸣解放·暝伞形·重锁狱瘴';
const 延奏 = '伞机鸣动';
const 拢伞 = ['普攻第一段', '普攻第二段', '普攻第三段'];
const 解伞 = [1, 2, 3, 4].map(n => `普攻·解伞形第${n}段`);
const 旋雷 = [1, 2].map(n => `普攻·解伞形·旋雷破第${n}段`);
const 反击 = '闪避反击';
const 解反 = '闪避反击·解伞形';
const 下落 = '空中攻击';
const 变奏 = [
  '变奏技能·拢伞形·闪裂',
  '变奏技能·解伞形·碎霆',
  '变奏技能·拢伞形·锁妄念·同奏',
  '变奏技能·解伞形·旋雷破·同奏',
];
const 接续 = [...拢伞, ...解伞, ...旋雷].map(n => `${n}待用`);
const 旋雷待用 = '旋雷破待用';
const has = (s: State, name: string) => s.states.has(name);
const value = (s: State, name: string) => s.resources[name].value;
const state = (name: string, seconds?: number) => ({ name, ...(seconds !== undefined && { seconds }) });
const clear = (s: State, resource: string) => ({ resource, amount: value(s, resource) });
const repeat = (id: number, count: number) => Array<number>(count).fill(id);
const credit = (amount: number): Gain => ({
  resource: 妄执,
  amount,
  estimate: { method: 'gauge_reading', source: 'BV1xmnC6QEig 06:00–06:05、06:16–06:23回路条及同类动作比例' },
});
type Attack = Extract<Action, { damageType: string }>;
function attack(id: string, input: Input, node: number, damageType: Attack['damageType'], hits: number[]): Attack {
  return { id, input, node, damageType, hits };
}
function basic(id: string, hits: number[], gains: number[], input: Input = 'basicAttack'): Attack {
  return {
    ...attack(id, input, 1, 'basic', hits),
    hitGains: Object.fromEntries(gains.map((amount, i) => [i, [credit(amount)]])),
  };
}
const normals = [
  basic(拢伞[0], [1312001001], [100]),
  basic(拢伞[1], [1312002001, 1312002001, 1312002002], [40, 40, 80]),
  basic(拢伞[2], [...repeat(1312003001, 3), 1312003002], [44, 44, 44, 88]),
];
const enhanced = [
  basic(解伞[0], [1312011001, 1312011003, 1312011003], [50, 25, 25]),
  basic(解伞[1], [1312012001, ...repeat(1312012002, 3)], [100, 33, 33, 34]),
  basic(解伞[2], [1312013001, 1312013001, 1312013002, 1312013002], [50, 50, 50, 50]),
  basic(解伞[3], [1312014001, 1312014002, ...repeat(1312014004, 3)], [75, 75, 33, 33, 34]),
];
const rotating = [
  {
    ...basic(
      旋雷[0],
      [1312021001, 1312021002, 1312021002, 1312021003, 1312021004],
      [50, 25, 25, 50, 50],
      'heavyAttack',
    ),
    castInput: 'basicAttack' as const,
  },
  basic(旋雷[1], repeat(1312022001, 5), repeat(50, 5)),
];
const skill = {
  ...attack(破隙, 'resonanceSkill', 2, 'resonanceSkill', [1312005005]),
  cooldown: 破隙,
  cooldownSeconds: 8,
  selectionResource: 妄执,
  consumesConcerto: (s: State) => (s.passives.has(沉契凝锁) && has(s, 同奏) ? 20 : 0),
};
const counterSkill = {
  ...attack(赤芒, 'resonanceSkill', 2, 'resonanceSkill', [1312053001, 1312053002, 1312053002, 1312053003]),
  hitGains: { 0: [credit(60)], 1: [credit(30)], 2: [credit(30)], 3: [credit(80)] },
  explicitVariant: true,
};
const finisherPrefix = [
  1312031001,
  ...repeat(1312031002, 2),
  1312031003,
  1312031004,
  ...repeat(1312031005, 2),
  ...repeat(1312031011, 4),
];
const finisher = attack(刻心, 'basicAttack', 7, 'basic', [...finisherPrefix, 1312031008]);
const finishers = [finisher, { ...finisher, id: `${刻心}·技能`, input: 'resonanceSkill' as const, circuitCast: true }];
const holdName = (count: number) => (count === 18 ? 刻心长 : `${刻心}·长按${count}击`);
const finishName = (count: number) => `${刻心收招}·${count}击`;
const heldStarts = Array.from({ length: 18 }, (_, index) => ({
  ...finisher,
  id: holdName(index + 1),
  input: 'heavyAttack' as const,
  hits: finisherPrefix,
  explicitVariant: true,
  castInput: 'basicAttack' as const,
}));
const heldEnds = Array.from({ length: 18 }, (_, index) => {
  const count = index + 1;
  return {
    ...attack(finishName(count), 'basicAttack', 7, 'basic', [
      ...repeat(1312031006, Math.min(count, 10)),
      ...repeat(1312031007, Math.max(0, count - 10)),
      1312031008,
    ]),
    explicitVariant: true,
    continuation: true,
    freezeTimers: true as const,
  };
});
const introHits = [
  [...repeat(1312040001, 2), ...repeat(1312040002, 4)],
  [1312040003, 1312040004, 1312040004, 1312040005, 1312040006],
  [...repeat(1312041001, 2), ...repeat(1312041002, 4)],
  [1312041003, 1312041004, 1312041004, 1312041005, 1312041006],
];
const pendingAttacks = [
  normals[2],
  enhanced[2],
  rotating[0],
  rotating[1],
  attack(锁妄, 'resonanceSkill', 7, 'basic', [...repeat(1312010001, 2), ...repeat(1312010002, 4)]),
];
const earlyAttacks = pendingAttacks.flatMap(a =>
  Array.from({ length: a.hits.length - 1 }, (_, index) => {
    const count = index + 1;
    const id = `${a.id}·${count}击后脱手`;
    return {
      id,
      base: a.id,
      pending: `${id}·待命`,
      count,
      action: {
        ...a,
        id,
        hits: a.hits.slice(0, count),
        explicitVariant: true,
        ...(a.hitGains && {
          hitGains: Object.fromEntries(Object.entries(a.hitGains).filter(([i]) => Number(i) < count)),
        }),
        ...(a.id === 锁妄 && { cost: { resource: 妄执, amount: 800 }, selectionResource: 妄执 }),
      },
    };
  }),
);
const interrupted = Array.from({ length: enhanced[3].hits.length - 1 }, (_, i) => ({
  ...enhanced[3],
  id: `${解伞[3]}·${i + 1}击后中断`,
  hits: enhanced[3].hits.slice(0, i + 1),
  explicitVariant: true,
  hitGains: Object.fromEntries(Object.entries(enhanced[3].hitGains ?? {}).filter(([index]) => Number(index) <= i)),
}));
const actions: Action[] = [
  ...earlyAttacks.map(a => a.action),
  ...interrupted,
  ...normals,
  ...enhanced,
  ...rotating,
  ...[...normals, ...enhanced, rotating[1]].map(a => ({
    ...a,
    id: `${a.id}·长按`,
    input: 'heavyAttack' as const,
    castInput: 'basicAttack' as const,
  })),
  { ...basic(反击, [1312004001, 1312004001, 1312004002], [50, 50, 100]), counter: true },
  { ...basic(解反, [1312015001, ...repeat(1312015002, 3)], [100, 33, 33, 34]), counter: true },
  { ...attack(下落, 'basicAttack', 1, 'basic', [1312007001]), staminaCost: 30 },
  skill,
  { ...skill, id: 破隙反击, incomingHit: true, explicitVariant: true },
  counterSkill,
  {
    ...attack(锁妄, 'resonanceSkill', 7, 'basic', [...repeat(1312010001, 2), ...repeat(1312010002, 4)]),
    cost: { resource: 妄执, amount: 800 },
    selectionResource: 妄执,
  },
  { ...attack(无舍, 'resonanceSkill', 7, 'basic', [1312030001]), selectionResource: 妄执 },
  { ...attack(无舍长, 'resonanceSkill', 7, 'basic', [1312030001]), selectionResource: 妄执, explicitVariant: true },
  ...finishers,
  ...heldStarts,
  ...heldEnds,
  {
    ...attack(重锁, 'liberation', 3, 'liberation', [...repeat(1312050001, 8), 1312050002]),
    cooldown: 重锁,
    cooldownSeconds: 25,
    cost: { resource: 'resonance', amount: 125 },
  },
  ...变奏.map((id, i) => ({ ...attack(id, 'intro', 6, 'basic', introHits[i]), swap: 'in' as const })),
  { ...normals[0], id: '切入·拢伞形', input: 'swapIn', swap: 'in' },
  { ...enhanced[0], id: '切入·解伞形', input: 'swapIn', swap: 'in' },
  { id: '切入·接续', input: 'swapIn', swap: 'in', hits: [] },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: 延奏, input: 'swapOut', swap: 'out', handover: true, explicitVariant: true, hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
];
const baseName = (id: string) => earlyAttacks.find(a => a.id === id)?.base ?? id.replace(/·长按$/, '');
const entersDeep = (id: string) => [锁妄, 变奏[0], 变奏[2]].includes(id);
function nextBasic(s: State) {
  if (has(s, 刻心待用)) return 刻心;
  if (has(s, 空中)) return 下落;
  if (s.previous === 'dodgeSuccess') return has(s, 念深) ? 解反 : 反击;
  const list = has(s, 念深) ? [...解伞, 旋雷[1]] : 拢伞;
  return list.find(id => has(s, `${id}待用`)) ?? list[0];
}
function nextHeavy(s: State) {
  if (has(s, 刻心待用)) return 刻心长;
  if (has(s, 空中)) return 下落;
  if (s.previous === 'dodgeSuccess') return has(s, 念深) ? 解反 : 反击;
  if (has(s, 念深) && has(s, 旋雷待用) && has(s, `${解伞[2]}待用`)) return 旋雷[0];
  const id = nextBasic(s);
  return `${id}·长按`;
}
function nextSkill(s: State) {
  if (has(s, 刻心待用)) return finishers[1].id;
  if (value(s, 妄执) === 800) return has(s, 念深) ? 无舍 : 锁妄;
  return 破隙;
}
function nextIntro(s: State) {
  return 变奏[(has(s, 念深) ? 1 : 0) + (s.respondingToUnison ? 2 : 0)];
}
function armThunder(s: State): Support | undefined {
  if (!has(s, 凄雨) || value(s, 雷痕次数) === 0 || s.cooldowns.has(雷痕待命)) return;
  return {
    states: [state(雷痕待命, 3)],
    cooldowns: [{ group: 雷痕待命, seconds: 1 }],
    gains: [{ resource: 雷痕连续次数, amount: 3 - value(s, 雷痕连续次数) }],
  };
}
function selfBuff(source: string, stat: Buff['stat'], value: number, seconds: number): Buff {
  return { source, stat, value, seconds, scope: 'self', untilSwap: true };
}
export const suoming: CharacterModel = {
  id: 1312,
  version: '1',
  dataVersion: '3.8',
  resources: { 妄执: 800, resonance: 125, 雷痕剩余次数: 6, 雷痕待命次数: 3 },
  hitEnergy,
  actions,
  passives: [雨浸旧契, 沉契凝锁],
  passiveCooldowns: [],
  cooldownGroups: [破隙, 重锁, 孤伞独行, 雷痕待命],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  tuning: { baseBoost: 0 },
  unison: s => (s.sequence >= 6 ? { bonus: 0.5 } : {}),
  derivedStates: [念劫, 赤芒待用, ...earlyAttacks.map(a => a.pending)],
  airborne: s => has(s, 空中),
  transfer: [
    { source: 延奏, stat: 'electroAmplification', value: 0.2, seconds: 8, untilSwap: true },
    {
      source: 延奏,
      stat: 'amplification',
      damageType: 'resonanceSkill',
      value: 0,
      recipientUnison: { perStack: 0.25, maxStacks: 1 },
      seconds: 8,
      untilSwap: true,
    },
  ],
  validInitialState(s) {
    const known = [念深, 同奏, 协契, 禁锁契主, 刻心待用, 增援窗口, 凄雨, 雷痕待命, 空中, 旋雷待用, ...接续];
    return (
      [...s.states].every(n => known.includes(n)) &&
      Object.entries(s.resources).every(
        ([name, resource]) => name === 'resonance' || Number.isInteger(resource.value),
      ) &&
      接续.filter(n => has(s, n)).length <= 1 &&
      (!has(s, 旋雷待用) || (has(s, 念深) && has(s, `${解伞[2]}待用`))) &&
      (has(s, 念深) ? !拢伞.some(n => has(s, `${n}待用`)) : ![...解伞, ...旋雷].some(n => has(s, `${n}待用`))) &&
      (!has(s, 刻心待用) || (has(s, 念深) && value(s, 妄执) === 800)) &&
      (!has(s, 禁锁契主) || (!has(s, 同奏) && !has(s, 协契) && s.active && s.passives.has(沉契凝锁))) &&
      (!has(s, 协契) || s.passives.has(沉契凝锁)) &&
      has(s, 凄雨) === value(s, 雷痕次数) > 0 &&
      has(s, 雷痕待命) === value(s, 雷痕连续次数) > 0 &&
      (!has(s, 雷痕待命) || has(s, 凄雨))
    );
  },
  resolve(s) {
    return {
      basicAttack: nextBasic(s),
      heavyAttack: nextHeavy(s),
      resonanceSkill: nextSkill(s),
      liberation: 重锁,
      intro: nextIntro(s),
      swapIn:
        has(s, 刻心待用) || 接续.some(n => has(s, n)) ? '切入·接续' : has(s, 念深) ? '切入·解伞形' : '切入·拢伞形',
      swapOut: '切出',
      dodge: '闪避',
      jump: '起跳',
      land: '落地',
    };
  },
  check(id, s) {
    if (has(s, 念劫)) {
      if (heldEnds.some(a => a.id === id)) return;
      return { type: 'pending_state', state: 念劫 };
    }
    if (heldEnds.some(a => a.id === id)) return { type: 'pending_state', state: 念劫 };
    if (interrupted.some(a => a.id === id) && nextBasic(s) !== 解伞[3]) return { type: 'replaced', by: nextBasic(s) };
    if (heldStarts.some(a => a.id === id) && !has(s, 刻心待用)) return { type: 'pending_state', state: 刻心待用 };
    if (id === 重锁 && (!has(s, 念深) || has(s, 刻心待用))) return { type: 'pending_state', state: 念深 };
    if ([无舍, 无舍长].includes(id) && value(s, 妄执) < 800)
      return { type: 'insufficient_resource', resource: 妄执, current: value(s, 妄执), required: 800 };
    if (id === 无舍长 && nextSkill(s) !== 无舍) return { type: 'replaced', by: nextSkill(s) };
    if (id === 赤芒 && !has(s, 赤芒待用)) return { type: 'pending_state', state: 赤芒待用 };
    const early = earlyAttacks.find(a => a.id === id);
    if (early) {
      const pending = earlyAttacks.find(a => has(s, a.pending));
      if (pending) return { type: 'pending_state', state: pending.pending };
      if (has(s, 空中)) return { type: 'airborne' };
      const next =
        early.action.input === 'resonanceSkill'
          ? nextSkill(s)
          : early.action.input === 'heavyAttack'
            ? nextHeavy(s)
            : nextBasic(s);
      if (early.base !== next) return { type: 'replaced', by: next };
    }
    if (id === 破隙反击 && nextSkill(s) !== 破隙) return { type: 'replaced', by: nextSkill(s) };
    if (id === '起跳' && has(s, 空中)) return { type: 'airborne' };
    if (id === '落地' && !has(s, 空中)) return { type: 'grounded' };
    if (has(s, 空中) && (id === 破隙 || id === 破隙反击 || id === 锁妄 || id === 无舍 || id === 无舍长))
      return { type: 'airborne' };
  },
  adjustAction(a, s) {
    if (!a.damageType) return a;
    if (!s.active && a.swap !== 'in') return { ...a, hitGains: undefined };
    return a;
  },
  hitRateScale(a, s) {
    const id = baseName(a.id);
    if (has(s, 禁锁契主) && ([...解伞, ...旋雷].includes(id) || interrupted.some(a => a.id === id)))
      return { multiplier: 2, confidence: 'confirmed' };
    if (s.sequence >= 1 && 变奏.includes(id)) return { multiplier: 1.6, confidence: 'confirmed' };
    if (s.sequence >= 5 && id === 重锁) return { multiplier: 1.4, confidence: 'confirmed' };
    if (s.sequence >= 6 && id.startsWith(刻心)) return { multiplier: 1.5, confidence: 'confirmed' };
  },
  modifiers(_a, s) {
    return [
      ...(s.sequence >= 2 ? [{ source: 破雷斩恶, stat: 'critDamage' as const, value: 0.4 }] : []),
      ...(s.sequence >= 4 ? [{ source: 承印于心, stat: 'attackPercent' as const, value: 0.2 }] : []),
      ...(has(s, 禁锁契主) ? [{ source: 禁锁契主, stat: 'critDamage' as const, value: s.sequence >= 6 ? 3 : 1 }] : []),
    ];
  },
  onCast(a, s) {
    if (变奏.includes(a.id)) {
      const effect: Support = {
        ...(entersDeep(a.id)
          ? { states: [state(念深)], costs: [clear(s, 妄执)], cooldownResets: [破隙] }
          : { gains: [{ resource: 妄执, amount: 200 }] }),
        removeStates: [空中, 刻心待用, ...接续, 旋雷待用],
      };
      if (s.passives.has(雨浸旧契)) effect.buffs = [selfBuff(雨浸旧契, 'electroBonus', 0.5, 15)];
      if (s.sequence >= 3 && !s.respondingToUnison && !s.cooldowns.has(孤伞独行)) {
        effect.unisonBuff = true;
        effect.cooldowns = [{ group: 孤伞独行, seconds: 25 }];
      }
      return effect;
    }
    if (baseName(a.id) === 锁妄) return { states: [state(念深)], cooldownResets: [破隙] };
    if ([无舍, 无舍长].includes(a.id)) return { states: [state(刻心待用)] };
    if (a.id === 重锁)
      return {
        states: [state(同奏, 5), state(增援窗口, 8)],
        removeStates: [禁锁契主, 空中],
        gains: [{ resource: 妄执, amount: 200 }],
        ...(s.sequence >= 3 && {
          buffs: [
            { source: 孤伞独行, scope: 'self', stat: 'amplification', damageType: 'basic', value: 0.3, seconds: 25 },
          ],
        }),
      };
    if ([破隙, 破隙反击].includes(a.id) && has(s, 同奏) && s.passives.has(沉契凝锁)) {
      return {
        clearUnisonBuffs: true,
        removeStates: [同奏],
        costs: [clear(s, 妄执)],
        ...(!has(s, 协契) && { states: [state(禁锁契主, 12)] }),
      };
    }
    if (a.id.startsWith(刻心) && !a.continuation) {
      return {
        states: [state(念劫), state(增援窗口, 8)],
        removeStates: [念深, 刻心待用, ...接续, 旋雷待用],
        costs: [clear(s, 妄执)],
      };
    }
    if (a.id === 延奏 && has(s, 同奏)) {
      return {
        states: [state(凄雨, 8), ...(s.passives.has(沉契凝锁) ? [state(协契, 30)] : [])],
        gains: [{ resource: 雷痕次数, amount: 6 - value(s, 雷痕次数) }],
        costs: [clear(s, 雷痕连续次数)],
        removeStates: [雷痕待命, 禁锁契主, ...earlyAttacks.map(a => a.pending)],
      };
    }
    return {};
  },
  onHandover(s) {
    const buffs: Buff[] = [];
    if (has(s, 协契) && has(s, 增援窗口) && s.passives.has(沉契凝锁))
      buffs.push({
        source: 沉契凝锁,
        scope: 'recipient',
        stat: 'electroBonus',
        value: 0.3,
        recipientUnison: { perStack: 0.2, maxStacks: 2 },
        seconds: 8,
        untilSwap: true,
      });
    if (s.sequence >= 2)
      buffs.push({
        source: 破雷斩恶,
        scope: 'recipient',
        stat: 'critDamage',
        value: 0.1,
        recipientUnison: { perStack: 0.06, maxStacks: 4 },
        seconds: 30,
        untilSwap: true,
      });
    return { buffs };
  },
  onTargetEvent(e, s) {
    if (e.originActive && (e.type === 'hit' || e.type === 'statusDamage') && !(e.origin === 1312 && e.source === 雷痕))
      return armThunder(s);
  },
  delayedAttack: [
    {
      state: 雷痕待命,
      tick(s) {
        if (!has(s, 凄雨) || !has(s, 雷痕待命) || value(s, 雷痕次数) === 0 || value(s, 雷痕连续次数) === 0) return;
        return {
          hits: [{ source: 雷痕, node: 3, damageType: 'liberation', damageId: 1312071002, coordinated: true }],
          effect: {
            costs: [
              { resource: 雷痕次数, amount: 1 },
              { resource: 雷痕连续次数, amount: value(s, 雷痕次数) === 1 ? value(s, 雷痕连续次数) : 1 },
            ],
            removeStates: value(s, 雷痕次数) === 1 ? [凄雨, 雷痕待命] : value(s, 雷痕连续次数) === 1 ? [雷痕待命] : [],
          },
        };
      },
    },
    ...earlyAttacks.map(early => ({
      state: early.pending,
      tick(s: State) {
        if (!has(s, early.pending)) return;
        return { action: early.base, fromHit: early.count, effect: { removeStates: [early.pending] } };
      },
    })),
  ],
  onFinish(a, s) {
    const id = baseName(a.id);
    if (interrupted.some(a => a.id === id)) return { removeStates: [...接续, 旋雷待用] };
    if (heldStarts.some(start => start.id === a.id)) return {};
    if (id.startsWith(刻心)) return { removeStates: [念劫, 念深, ...接续, 旋雷待用] };
    if (id === '切入·接续') return {};
    if (id === '切出' || id === 延奏) return { removeStates: [禁锁契主, 空中] };
    const states: NonNullable<Support['states']> = [];
    const removeStates = [...接续, 赤芒待用, 旋雷待用];
    const early = earlyAttacks.find(e => e.id === a.id);
    if (early) states.push(state(early.pending));
    if (id === 破隙反击) states.push(state(赤芒待用));
    const ordinary = id === '切入·拢伞形' ? 拢伞[0] : id === '切入·解伞形' ? 解伞[0] : id;
    for (const list of [拢伞, 解伞, 旋雷]) {
      const index = list.indexOf(ordinary);
      if (index >= 0 && index < list.length - 1) states.push(state(`${list[index + 1]}待用`));
    }
    if (id === 解伞[3] && has(s, 禁锁契主)) states.push(state(`${解伞[1]}待用`));
    if (id === 反击) states.push(state(`${拢伞[2]}待用`));
    if (id === 解反) states.push(state(`${解伞[2]}待用`));
    if (id === 解反 || ordinary === 解伞[1]) states.push(state(旋雷待用));
    if ([破隙, 赤芒].includes(id))
      states.push(state(`${has(s, 念深) ? 解伞[id === 破隙 ? 2 : 3] : 拢伞[id === 破隙 ? 1 : 2]}待用`));
    if ([变奏[1], 变奏[3]].includes(id)) states.push(state(`${旋雷[1]}待用`));
    if (id === '起跳') states.push(state(空中));
    if (id === '落地' || id === 下落) removeStates.push(空中);
    return { states, removeStates };
  },
  actionAfterFinish(a) {
    if (a.id === 破隙反击) return 赤芒;
    if (a.id === 无舍长) return 刻心长;
    const i = heldStarts.findIndex(start => start.id === a.id);
    if (i >= 0) return finishName(i + 1);
  },
  onDodgeSuccess: () => ({ removeStates: [...接续, 旋雷待用] }),
  onExpiryEffect(name, s) {
    if (name === 凄雨) return { costs: [clear(s, 雷痕次数), clear(s, 雷痕连续次数)], removeStates: [雷痕待命] };
    if (name === 雷痕待命) return { costs: [clear(s, 雷痕连续次数)] };
  },
};
