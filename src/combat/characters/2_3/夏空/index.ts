import type { Action, CharacterModel, State } from '../../../engine/model.ts';
import type { Buff, FollowUp, Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 普攻 = ['一', '二', '三', '四'].map(n => `普攻第${n}段`);
const 重击 = '重击';
const 瞄准 = '瞄准攻击';
const 蓄力 = '瞄准完全蓄力';
const 空攻 = ['空中攻击第一段', '空中攻击第二段'];
const 闪反 = '闪避反击';
const 技能 = '谐律速奏';
const 重奏 = '重击·四拍重奏';
const 重奏起手 = '重击·四拍重奏·起手';
const 发射 = '重击·四拍重奏·发射';
const 音符 = '四拍重奏·音符';
const 待发射 = '四拍重奏·待发射';
const 解放 = '歌者的三重华彩';
const 绿 = '交响诗·主音·绿色';
const 黄 = '交响诗·主音·黄色';
const 错过 = '交响诗·主音·错过';
const 主音 = '交响诗·主音';
const 黄音 = '交响诗·黄色主音';
const 演绎 = '演绎状态';
const 结束 = '结束演绎';
const 回场 = '结束演绎·切入';
const 变奏 = '携风吟游';
const 延奏 = '和声引风';
const 独奏 = '音律独奏状态';
const 有效独奏 = '音律独奏·有效';
const 抗打断 = '故风的吟游序曲·抗打断';
const 空中 = '空中';
const 空中二段 = '空中攻击第二段可用';
const 四段窗口 = '普攻第四段衔接';
const 二段窗口 = '普攻第二段衔接';
const 三段窗口 = '普攻第三段衔接';
const 后摇 = '攻击后摇';
const 音律 = '音律';
const 技能次数 = '谐律速奏次数';
const 剩余音符 = '四拍重奏剩余命中';
const 剩余主音 = '演绎剩余主音';
const comboStates = [空中二段, 四段窗口, 二段窗口, 三段窗口, 后摇];
const repeat = (id: number, count: number) => Array<number>(count).fill(id);
const 四段: Action = {
  id: 普攻[3],
  input: 'basicAttack',
  node: 1,
  damageType: 'basic',
  hits: [1407004010, 1407004020, 1407004030, 1407004040],
  gain: { resource: 音律, amount: 1 },
};
const 地面: Action[] = [
  { id: 普攻[0], input: 'basicAttack', node: 1, damageType: 'basic', hits: [1407001010] },
  {
    id: 普攻[1],
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    hits: [1407002010, 1407002020, 1407002020, 1407002030],
  },
  {
    id: 普攻[2],
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    hits: [1407003010, 1407003020, 1407003030, 1407003040],
  },
  四段,
  { id: 重击, input: 'heavyAttack', node: 1, damageType: 'heavy', hits: [1407010010], staminaCost: 25 },
  { id: 瞄准, input: 'heavyAttack', node: 1, damageType: 'heavy', hits: [1407100020], explicitVariant: true },
  { id: 蓄力, input: 'heavyAttack', node: 1, damageType: 'heavy', hits: [1407100010], explicitVariant: true },
  { id: 空攻[0], input: 'basicAttack', node: 1, damageType: 'basic', hits: [1407021010, 1407021020], staminaCost: 15 },
  { id: 空攻[1], input: 'basicAttack', node: 1, damageType: 'basic', hits: repeat(1407022010, 4), staminaCost: 15 },
  {
    id: 闪反,
    input: 'basicAttack',
    node: 1,
    damageType: 'basic',
    counter: true,
    hits: [1407030010, 1407030011, 1407030012, 1407030013],
  },
];
const pending = (id: string) => `${id}·待命中`;
const start = (id: string) => `${id}·起手`;
const land = (id: string) => `${id}·落击`;
const repeatWindow = (id: string) => `${id}·闪避衔接`;
const repeatWindows = 普攻.slice(0, 3).map(repeatWindow);
const original = (id: string | undefined) => 地面.find(a => a.id === id || start(a.id) === id || land(a.id) === id);
const pendingAttack = (s: State) => 地面.find(a => s.states.has(pending(a.id)));
const 音影 = ['合奏音影一', '合奏音影二'];
const newer = (slot: string) => `${slot}·最新`;
const solo = (slot: string) => `${slot}·独奏`;
const recitalShadow = (slot: string) => `${slot}·演绎`;
const idle = (slot: string) => `${slot}·静立`;
const shadowAttack = (slot: string, id: string) => `${slot}·${id}`;
const shadowStates = (slot: string) => [
  slot,
  newer(slot),
  solo(slot),
  recitalShadow(slot),
  idle(slot),
  ...地面.map(a => shadowAttack(slot, a.id)),
];
const allShadowStates = 音影.flatMap(shadowStates);
const pendingStates = 地面.map(a => pending(a.id));
const isAir = (s: State) => s.states.has(空中);
const full = (s: State) => s.resources.音律.value === 3;
const soloBuff: Buff = {
  source: '音律独奏',
  stat: 'aeroBonus',
  value: 0.24,
  scope: 'team',
  uniqueTeam: true,
  untilState: 有效独奏,
};
const sixthHit: FollowUp = { source: '终曲未终', node: 3, damageType: 'liberation', attackMultiplier: 2.2 };

function projected(s: State, effect: Support) {
  const states = new Set(s.states);
  for (const name of effect.removeStates ?? []) states.delete(name);
  for (const { name } of effect.states ?? []) states.add(name);
  return states;
}
function withSolo(s: State, effect: Support, entries = 0): Support {
  const next = projected(s, effect);
  const active = next.has(独奏) || 音影.some(slot => next.has(solo(slot)) || next.has(recitalShadow(slot)));
  if (active && !s.states.has(有效独奏)) {
    effect.states = [...(effect.states ?? []), { name: 有效独奏 }];
    effect.buffs = [...(effect.buffs ?? []), soloBuff];
  }
  if (!active && s.states.has(有效独奏)) effect.removeStates = [...(effect.removeStates ?? []), 有效独奏];
  if (s.sequence >= 6 && entries)
    effect.hits = [...(effect.hits ?? []), ...Array.from({ length: entries }, () => sixthHit)];
  return effect;
}
function shadow(s: State, mode: 'solo' | 'idle' | Action): Support {
  const slot = 音影.find(name => !s.states.has(name)) ?? (s.states.has(newer(音影[0])) ? 音影[1] : 音影[0]);
  const marker = mode === 'solo' ? solo(slot) : mode === 'idle' ? idle(slot) : shadowAttack(slot, mode.id);
  return {
    removeStates: [...shadowStates(slot), ...音影.map(newer)],
    states: [{ name: slot }, { name: newer(slot) }, { name: marker }],
  };
}
function interrupt(s: State, skill = false): Support {
  const current = pendingAttack(s);
  const performed = original(s.previous);
  let effect: Support = {};
  if (current && (current.id === 普攻[3] || skill)) effect = shadow(s, current);
  else if (s.states.has(独奏)) effect = shadow(s, 'solo');
  else if (skill && s.states.has(后摇) && performed) effect = shadow(s, 'idle');
  return withSolo(s, { ...effect, removeStates: [...(effect.removeStates ?? []), ...pendingStates, 独奏, 后摇] });
}
function endRecital(s: State): Support {
  return withSolo(s, {
    removeStates: [演绎, 黄音, ...allShadowStates],
    costs: s.resources[剩余主音].value ? [{ resource: 剩余主音, amount: s.resources[剩余主音].value }] : [],
  });
}

const 强化动作: Action = {
  id: 重奏,
  input: 'heavyAttack',
  node: 7,
  damageType: 'heavy',
  hits: [...repeat(1407103010, 10), 1407103011],
  cost: { resource: 音律, amount: 3 },
  selectionResource: 音律,
};
const 主音动作: Action = {
  id: 绿,
  input: 'basicAttack',
  node: 3,
  damageType: 'liberation',
  hits: [1407200010],
  cost: { resource: 剩余主音, amount: 1 },
  continuation: true,
  explicitVariant: true,
};
const actions: Action[] = [
  ...地面,
  ...地面.flatMap((a): Action[] => [
    {
      id: start(a.id),
      input: a.input,
      hits: [],
      explicitVariant: true,
      gain: a.gain,
      staminaCost: a.staminaCost,
      counter: a.counter,
    },
    { ...a, id: land(a.id), explicitVariant: true, continuation: true, gain: undefined, staminaCost: undefined },
  ]),
  {
    id: 技能,
    input: 'resonanceSkill',
    node: 2,
    damageType: 'resonanceSkill',
    hits: repeat(1407101010, 4),
    cost: { resource: 技能次数, amount: 1 },
  },
  强化动作,
  { id: 重奏起手, input: 'heavyAttack', hits: [], explicitVariant: true, cost: 强化动作.cost, selectionResource: 音律 },
  { id: 发射, input: 'heavyAttack', hits: [], explicitVariant: true, cost: 强化动作.cost, selectionResource: 音律 },
  {
    id: 解放,
    input: 'liberation',
    node: 3,
    damageType: 'liberation',
    hits: [1407200070],
    cost: { resource: 'resonance', amount: 125 },
    cooldown: 'liberation',
    cooldownSeconds: 20,
  },
  { id: 结束, input: 'liberation', hits: [], continuation: true },
  主音动作,
  { ...主音动作, id: 黄, input: 'resonanceSkill' },
  {
    id: 错过,
    input: 'basicAttack',
    hits: [],
    cost: { resource: 剩余主音, amount: 1 },
    explicitVariant: true,
    continuation: true,
  },
  {
    id: 变奏,
    input: 'intro',
    swap: 'in',
    node: 6,
    damageType: 'intro',
    hits: [1407601001],
    gain: { resource: 音律, amount: 1 },
  },
  { ...地面[0], id: '切入', input: 'swapIn', swap: 'in' },
  {
    ...(地面.find(a => a.id === 空攻[1]) as Action),
    id: '空中切入',
    input: 'swapIn',
    swap: 'in',
    explicitVariant: true,
  },
  { id: '空中攻击切回', input: 'swapIn', swap: 'in', hits: [] },
  { id: 回场, input: 'swapIn', swap: 'in', hits: [] },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: 延奏, input: 'swapOut', swap: 'out', handover: true, explicitVariant: true, hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
];

function basic(s: State): string {
  const current = pendingAttack(s);
  if (current?.input === 'basicAttack') return land(current.id);
  if (s.states.has(演绎)) return 绿;
  if (s.previous === 'dodgeSuccess') return 闪反;
  if (isAir(s)) return s.states.has(空中二段) ? 空攻[1] : 空攻[0];
  const interrupted = 普攻.slice(0, 3).find(id => s.states.has(repeatWindow(id)));
  if (interrupted) return interrupted;
  if (s.states.has(四段窗口)) return 普攻[3];
  if (s.states.has(三段窗口)) return 普攻[2];
  if (s.states.has(二段窗口)) return 普攻[1];
  return 普攻[0];
}
function heavy(s: State): string {
  const current = pendingAttack(s);
  if (current?.input === 'heavyAttack') return land(current.id);
  if (s.states.has(待发射)) return 发射;
  return full(s) ? 重奏 : 重击;
}
function follow(action: Action, source: string): FollowUp[] {
  if (action.node === undefined) return [];
  const { node, damageType, hits } = action;
  return hits.map(damageId => ({ source, node, damageType, damageId, hitEnergy: true }));
}

export const ciaccona: CharacterModel = {
  id: 1407,
  version: '1',
  dataVersion: '3.8',
  actions,
  hitEnergy,
  resources: { [音律]: 3, [技能次数]: 1, [剩余音符]: 11, [剩余主音]: 20, resonance: 125 },
  resourceMax: (resource, sequence) => (resource === 技能次数 && sequence >= 3 ? 2 : undefined),
  recharges: { [技能次数]: { group: 技能, seconds: 10 } },
  passives: ['幕间伴奏', '黎那汐塔之风'],
  passiveCooldowns: [],
  modeledSequences: [1, 2, 3, 4, 5, 6],
  airborne: isAir,
  derivedStates: [有效独奏, 黄音, ...音影.flatMap(slot => shadowStates(slot).filter(name => name !== slot))],
  validInitialState(s) {
    return (
      [...s.states].every(name => [空中, 抗打断, ...comboStates, ...repeatWindows, ...pendingStates].includes(name)) &&
      [音律, 技能次数, 剩余音符, 剩余主音].every(name => Number.isInteger(s.resources[name].value)) &&
      (!s.states.has(抗打断) || s.sequence >= 1) &&
      !s.resources[剩余音符].value &&
      !s.resources[剩余主音].value &&
      pendingStates.filter(name => s.states.has(name)).length <= 1 &&
      (!s.states.has(空中二段) || isAir(s))
    );
  },
  resolve: s => ({
    basicAttack: basic(s),
    heavyAttack: heavy(s),
    resonanceSkill: s.states.has(演绎) ? 黄 : 技能,
    liberation: s.states.has(演绎) ? 结束 : 解放,
    intro: 变奏,
    swapIn: s.states.has(演绎) ? 回场 : s.states.has(空中二段) ? '空中攻击切回' : '切入',
    swapOut: '切出',
    jump: '起跳',
    land: '落地',
    dodge: '闪避',
  }),
  check(id, s) {
    if (s.states.has(演绎) && ![绿, 黄, 错过, 结束, '切出', 延奏, 回场, 变奏].includes(id))
      return { type: 'pending_state', state: 演绎 };
    if ([绿, 黄, 错过, 结束, 回场].includes(id) && !s.states.has(演绎)) return { type: 'pending_state', state: 演绎 };
    if ([重奏, 重奏起手, 发射].includes(id) && !full(s) && !(id === 发射 && s.states.has(待发射)))
      return { type: 'insufficient_resource', resource: 音律, current: s.resources.音律.value, required: 3 };
    if ([重奏起手, 发射].includes(id) && s.resources[剩余音符].value > 0) return { type: 'pending_state', state: 音符 };
    const base = original(id);
    if (base && id === start(base.id)) {
      const selected = base.input === 'basicAttack' ? basic(s) : heavy(s);
      if (id !== start(瞄准) && id !== start(蓄力) && selected !== base.id) return { type: 'replaced', by: selected };
    }
    if (base && id === land(base.id) && !s.states.has(pending(base.id)))
      return { type: 'pending_state', state: pending(base.id) };
    if (id === '起跳' && isAir(s)) return { type: 'airborne' };
    if (id === '落地' && !isAir(s)) return { type: 'grounded' };
  },
  actionOnExit: s => (s.states.has(待发射) ? 发射 : undefined),
  adjustAction(a, s) {
    if (a.id === 技能 && isAir(s)) return { ...a, node: 2, damageType: 'resonanceSkill', hits: repeat(1407102010, 4) };
    if ([普攻[3], start(普攻[3])].includes(a.id) && s.sequence >= 3)
      return { ...a, gain: { resource: 音律, amount: 2 } };
    if (a.id === 发射 && s.states.has(待发射)) return { ...a, cost: undefined, continuation: true };
    return a;
  },
  modifiers(a, s) {
    return [
      ...(a.node === 7 && s.passives.has('黎那汐塔之风')
        ? [{ source: '黎那汐塔之风', stat: 'heavyBonus' as const, value: 0.3 }]
        : []),
      ...(s.sequence >= 4 && (a.node === 7 || a.damageType === 'liberation')
        ? [{ source: '托卡塔与赋格', stat: 'defenseIgnore' as const, value: 0.45 }]
        : []),
      ...(s.sequence >= 5 && a.damageType === 'liberation'
        ? [{ source: '献予长夏的永恒叙诗', stat: 'liberationBonus' as const, value: 0.4 }]
        : []),
    ];
  },
  onCast(a, s) {
    const id = a.id;
    if (id === 结束 || id === 回场 || (id === 变奏 && s.states.has(演绎))) return endRecital(s);
    if (id === 解放) {
      const effect: Support = {
        removeStates: [
          ...allShadowStates,
          ...pendingStates,
          ...comboStates,
          ...repeatWindows,
          独奏,
          空中,
          待发射,
          黄音,
        ],
        states: [{ name: 演绎, seconds: 30 }, ...音影.flatMap(slot => [{ name: slot }, { name: recitalShadow(slot) }])],
        gains: [{ resource: 剩余主音, amount: 20 }],
        buffs:
          s.sequence >= 2
            ? [
                {
                  source: '四季的连奏之音',
                  stat: 'aeroBonus',
                  scope: 'team',
                  value: 0.4,
                  seconds: 30,
                  untilState: 演绎,
                },
              ]
            : [],
      };
      return withSolo(s, effect);
    }
    if (s.states.has(演绎))
      return id === 延奏
        ? { targetModifiers: [{ source: 延奏, stat: 'erosionAmplification', value: 1, seconds: 30 }] }
        : {};
    const originalAction = original(id);
    const effect: Support = originalAction && id === land(originalAction.id) ? {} : interrupt(s, id === 技能);
    if (id !== 发射 && id !== 重奏起手 && s.states.has(待发射))
      effect.removeStates = [...(effect.removeStates ?? []), 待发射];
    if (
      originalAction &&
      id !== land(originalAction.id) &&
      originalAction.input === 'basicAttack' &&
      !originalAction.counter &&
      s.sequence >= 1
    )
      effect.buffs = [
        ...(effect.buffs ?? []),
        { source: '故风的吟游序曲', stat: 'attackPercent', scope: 'self', value: 0.35, seconds: 10 },
      ];
    if (id === 技能 && s.sequence >= 1) effect.states = [...(effect.states ?? []), { name: 抗打断, seconds: 3 }];
    if (id === 延奏) effect.targetModifiers = [{ source: 延奏, stat: 'erosionAmplification', value: 1, seconds: 30 }];
    return effect;
  },
  onHit(a, _, index) {
    if (index !== a.hits.length - 1) return {};
    if ([普攻[3], land(普攻[3]), 技能, 重奏, 变奏, 绿].includes(a.id)) return { erosion: { stacks: 1 } };
    if (a.id === 黄) return { frazzle: { stacks: 1 } };
    return {};
  },
  onFinish(a, s) {
    const id = a.id;
    if ([绿, 黄, 错过].includes(id)) {
      if (!s.resources[剩余主音].value) return endRecital(s);
      if (id === 黄) return { states: [{ name: 黄音 }] };
      if (id === 绿) return { removeStates: [黄音] };
      return {};
    }
    if ([解放, 结束, 回场].includes(id) || s.states.has(演绎)) return {};
    const base = original(id);
    const effect: Support = { removeStates: [...comboStates, ...repeatWindows, ...pendingStates, 空中] };
    if (id === 发射)
      return {
        ...effect,
        removeStates: [...(effect.removeStates ?? []), 待发射],
        states: isAir(s) ? [{ name: 空中 }, { name: 音符 }] : [{ name: 音符 }],
        gains: [{ resource: 剩余音符, amount: 11 }],
      };
    if (id === 重奏起手) return { ...effect, states: [{ name: 待发射 }, ...(isAir(s) ? [{ name: 空中 }] : [])] };
    if (base && id === start(base.id)) {
      effect.states = [{ name: pending(base.id) }, ...(isAir(s) || base.id === 重击 ? [{ name: 空中 }] : [])];
      return effect;
    }
    if (base) {
      effect.states = [{ name: 后摇 }];
      if (base.id === 普攻[0]) effect.states.push({ name: 二段窗口 });
      if (base.id === 普攻[1]) effect.states.push({ name: 三段窗口 });
      if ([普攻[2], 闪反, 空攻[1]].includes(base.id)) effect.states.push({ name: 四段窗口 });
      if (base.id === 重击) effect.states.push({ name: 空中 });
      if (base.id === 空攻[0]) effect.states.push({ name: 空中 }, { name: 空中二段 });
      if (base.id === 普攻[3]) {
        effect.states.push({ name: 独奏 });
        return withSolo(s, effect, 1);
      }
      return effect;
    }
    if (id === 变奏) effect.states = [{ name: 三段窗口 }];
    if (id === '切入') effect.states = [{ name: 二段窗口 }];
    if (id === '空中切入') effect.states = [{ name: 四段窗口 }];
    if (id === '空中攻击切回') return {};
    if (id === 技能) effect.states = isAir(s) ? [{ name: 空中 }] : [{ name: 二段窗口 }];
    if (id === 重奏 && isAir(s)) effect.states = [{ name: 空中 }];
    if (id === '起跳') effect.states = [{ name: 空中 }];
    if (id === '闪避') {
      const previous = original(s.previous);
      effect.states = [
        ...(isAir(s) ? [{ name: 空中 }] : []),
        ...(previous && 普攻.slice(0, 3).includes(previous.id) ? [{ name: repeatWindow(previous.id) }] : []),
      ];
    }
    if (a.swap === 'out' && s.states.has(空中二段))
      effect.removeStates = effect.removeStates?.filter(name => name !== 空中 && name !== 空中二段);
    return effect;
  },
  onEchoCast(s) {
    const effect = interrupt(s);
    return { ...effect, removeStates: [...(effect.removeStates ?? []), ...comboStates, ...repeatWindows, 待发射] };
  },
  onDamageTaken(s) {
    if (!s.active || (!s.states.has(独奏) && !pendingAttack(s) && !s.states.has(待发射))) return;
    if (s.states.has(抗打断)) return {};
    const effect = interrupt(s);
    return { ...effect, removeStates: [...(effect.removeStates ?? []), 待发射] };
  },
  offFieldPresence: 演绎,
  onExpiryEffect(name, s) {
    if (name === 演绎) return endRecital(s);
    if (name === 音符) return { costs: [{ resource: 剩余音符, amount: s.resources[剩余音符].value }] };
    if (音影.includes(name)) return withSolo(s, { removeStates: shadowStates(name) });
    if (name === 独奏) return withSolo(s, {});
  },
  delayedAttack: [
    ...音影.map(slot => ({
      state: slot,
      tick(s: State) {
        if (!s.states.has(slot)) return;
        const attack = 地面.find(a => s.states.has(shadowAttack(slot, a.id)));
        if (!attack) return;
        const isSolo = attack.id === 普攻[3];
        const effect = withSolo(
          s,
          {
            removeStates: [shadowAttack(slot, attack.id)],
            states: [{ name: isSolo ? solo(slot) : idle(slot) }],
            ...(isSolo && { erosion: { stacks: 1 } }),
          },
          isSolo ? 1 : 0,
        );
        return { hits: follow(attack, shadowAttack(slot, attack.id)), effect };
      },
    })),
    {
      state: 音符,
      tick(s) {
        const remaining = s.resources[剩余音符].value;
        if (!s.states.has(音符) || !remaining) return;
        return {
          hits: [
            {
              source: 重奏,
              node: 7,
              damageType: 'heavy',
              damageId: remaining === 1 ? 1407103011 : 1407103010,
              hitEnergy: true,
            },
          ],
          effect: {
            costs: [{ resource: 剩余音符, amount: 1 }],
            ...(remaining === 1 && { erosion: { stacks: 1 }, removeStates: [音符] }),
          },
        };
      },
    },
    {
      state: 主音,
      tick(s) {
        const remaining = s.resources[剩余主音].value;
        if (!s.states.has(演绎) || s.active || !remaining) return;
        const yellow = s.states.has(黄音);
        return {
          hits: [
            { source: yellow ? 黄 : 绿, node: 3, damageType: 'liberation', damageId: 1407200010, hitEnergy: true },
          ],
          effect: {
            ...(remaining === 1 ? endRecital(s) : { costs: [{ resource: 剩余主音, amount: 1 }] }),
            ...(yellow ? { frazzle: { stacks: 1 } } : { erosion: { stacks: 1 } }),
          },
        };
      },
    },
  ],
};
