import type { Action, CharacterModel, State, Modifier, Input } from '../../../engine/model.ts';
import type { Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 挑灯 = '挑灯问剑';
const 竹照 = '竹照';
const 醉墨 = '淋漓醉墨';
const 从容 = '且从容';
const 金药 = '金药玉馔';
const 固有二 = '与尔同销万古愁';
const 荷蓑 = '荷蓑出林';
const 三链待用 = '荷蓑出林·下次淋漓醉墨强化';
const 三链强化 = '荷蓑出林·淋漓醉墨强化';
const 新筠待用 = '新筠坠箨待用';
const 荷蓑接续 = '荷蓑出林·答剑第三段待用';
const 空中 = '空中';
const 反击窗口 = '免伤反击窗口';
const 闪反待用 = '闪避反击待用';
const 自动反击 = '自动反击待用';
const 变奏 = '攻其必救';
const 延奏 = '出其不趋';
const 新筠 = '新筠坠箨';
const 技能 = '穿林打叶';
const 长技能 = '不辞远';
const 解放 = '万钧一断';
const 下落 = '空中攻击';
const 闪反 = '闪避反击';
const 重击 = '重击';
const 普攻 = ['普攻第一段', '普攻第二段', '普攻第三段'];
const 答剑 = [
  '普攻·答剑·质黑相青第一段',
  '普攻·答剑·质黑相青第二段',
  '普攻·答剑·质黑相青第三段',
  '普攻·答剑·质黑相青第四段',
];
const 强重 = ['答剑·弦歌不辍', '答剑·割股之心', '答剑·忠烈死节'];
const 接续 = ['普攻接续第二段', '普攻接续第三段', '普攻接续第四段'];
const 强重接续 = ['答剑接续割股之心', '答剑接续忠烈死节'];
const 强制接续 = '答剑强制接续';
const 普攻状态 = [...接续, 强制接续, 闪反待用, 自动反击, 反击窗口];
const gauge = (s: State) => s.resources[挑灯].value;
const has = (s: State, name: string) => s.states.has(name);
const repeat = (id: number, count: number) => Array<number>(count).fill(id);
type Attack = Extract<Action, { damageType: string }>;
const attack = (id: string, input: Input, node: number, damageType: Attack['damageType'], hits: number[]): Attack => ({
  id,
  input,
  node,
  damageType,
  hits,
});
const actions: Action[] = [
  attack(普攻[0], 'basicAttack', 1, 'basic', [1411001001]),
  attack(普攻[1], 'basicAttack', 1, 'basic', [1411002001, 1411002002]),
  {
    ...attack(普攻[2], 'basicAttack', 1, 'basic', [1411003002, 1411003003, 1411003004, 1411003005, 1411003006]),
    selectionResource: 挑灯,
  },
  ...[
    [1411020001, 1411020002],
    [1411030001, 1411030002, 1411030003],
    [1411040001, ...repeat(1411040002, 4), 1411040003],
    [1411050001],
  ].map((hits, i) => ({ ...attack(答剑[i], 'basicAttack', 7, 'heavy', hits), selectionResource: 挑灯 })),
  { ...attack(重击, 'heavyAttack', 1, 'heavy', [1411100001]), staminaCost: 20 },
  { ...attack(下落, 'basicAttack', 1, 'basic', [1411010001]), staminaCost: 30 },
  {
    ...attack(闪反, 'basicAttack', 1, 'heavy', [1411500001, ...repeat(1411500002, 3)]),
    counter: true,
    explicitVariant: true,
  },
  ...[
    [1411110001, 1411110002, 1411110003, 1411110004, 1411110005],
    [...repeat(1411120001, 3), ...repeat(1411120002, 3)],
    [1411120003],
  ].map((hits, i) => ({
    ...attack(强重[i], i === 0 ? 'heavyAttack' : 'basicAttack', 7, 'heavy', hits),
    castInput: 'heavyAttack' as const,
    echoCast: true,
    cost: { resource: 挑灯, amount: 200 },
    selectionResource: 挑灯,
  })),
  { ...attack(技能, 'resonanceSkill', 2, 'echo', repeat(1411200001, 3)), cooldown: 技能, cooldownSeconds: 14 },
  {
    ...attack(长技能, 'resonanceSkill', 2, 'echo', [1411220000, ...repeat(1411220002, 3), 1411220003]),
    cooldown: 技能,
    cooldownSeconds: 14,
    explicitVariant: true,
  },
  {
    ...attack(荷蓑, 'resonanceSkill', 2, 'echo', [1411900002, ...repeat(1411900003, 3), 1411900004]),
    cooldown: 荷蓑,
    cooldownSeconds: 20,
    consumesConcerto: 60,
    explicitVariant: true,
  },
  {
    ...attack(解放, 'liberation', 3, 'echo', [1411230001]),
    cost: { resource: 'resonance', amount: 125 },
    cooldown: 解放,
    cooldownSeconds: 25,
  },
  { ...attack(变奏, 'intro', 6, 'heavy', [...repeat(1411900005, 5), 1411900006, 1411900007]), swap: 'in' },
  { ...attack(延奏, 'swapOut', 8, 'echo', [1411900009]), swap: 'out', handover: true, explicitVariant: true },
  { ...attack(新筠, 'swapOut', 8, 'echo', [1411900019]), swap: 'out', handover: true, explicitVariant: true },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '切入', input: 'swapIn', swap: 'in', hits: [] },
  { id: '空中切入', input: 'swapIn', swap: 'in', explicitVariant: true, hits: [] },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
];

function pendingHeavy(s: State) {
  const stage = 强重接续.findIndex(name => has(s, name));
  if (has(s, 醉墨) && stage >= 0) return 强重[stage + 1];
}

function basic(s: State) {
  if (has(s, 闪反待用) || has(s, 自动反击)) return 闪反;
  const pending = pendingHeavy(s);
  if (pending) return pending;
  if (has(s, 空中)) return 下落;
  if (has(s, 荷蓑接续)) return 答剑[2];
  const next = 接续.findIndex(name => has(s, name)) + 1;
  const enhanced = gauge(s) >= 200 || has(s, 强制接续);
  return enhanced ? 答剑[next] : 普攻[next % 普攻.length];
}

function credit(s: State, amount: number, thirdSequenceSkill = false): Support {
  if (has(s, 醉墨)) return {};
  const after = Math.min(600, gauge(s) + amount);
  const states: NonNullable<Support['states']> = [];
  const effect: Support = { gains: [{ resource: 挑灯, amount }], states, removeStates: [], buffs: [] };
  if (has(s, 金药)) {
    effect.removeStates = [...(effect.removeStates ?? []), 金药];
    effect.buffs = [{ source: 金药, stat: 'attackPercent', value: 0.1, seconds: 20, scope: 'self' }];
  }
  if (gauge(s) < 400 && after >= 400) {
    effect.buffs = [
      ...(effect.buffs ?? []),
      { source: 竹照, stat: 'echoBonus', value: 0.3, seconds: 30, scope: 'active' },
      ...(s.sequence >= 2
        ? [{ source: '二链·竹照', stat: 'echoAmplification', value: 0.3, seconds: 30, scope: 'team' } as const]
        : []),
    ];
  }
  if (after === 600) {
    states.push({ name: 醉墨, seconds: 8 });
    if (thirdSequenceSkill || has(s, 三链待用)) {
      effect.removeStates = [...(effect.removeStates ?? []), 三链待用, 从容];
      states.push({ name: 三链强化 });
    } else if (s.passives.has(从容) && !s.cooldowns.has(从容)) {
      states.push({ name: 从容, seconds: 10 });
      effect.cooldowns = [{ group: 从容, seconds: 22 }];
    }
  }
  return effect;
}

function endForm(s: State) {
  return {
    ...(gauge(s) > 0 && { costs: [{ resource: 挑灯, amount: gauge(s) }] }),
    removeStates: [醉墨, 三链强化, ...强重接续, 空中],
    ...(s.sequence >= 6 &&
      s.active && {
        hits: [{ source: '六链·退出淋漓醉墨', node: 7, damageType: 'echo' as const, damageId: 1411900008 }],
      }),
  };
}

function continueBasic(index: number, forced = false, counterWindow = false): Support {
  return {
    removeStates: [...普攻状态, 空中, ...强重接续],
    states: [
      ...(index > 0 ? [{ name: 接续[index - 1] }] : []),
      ...(forced ? [{ name: 强制接续 }] : []),
      ...(counterWindow ? [{ name: 反击窗口, seconds: 5 }] : []),
    ],
  };
}

export const qiuyuan: CharacterModel = {
  id: 1411,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  modeledSequences: [1, 2, 3, 4, 5, 6],
  resources: { resonance: 125, [挑灯]: 600 },
  passives: [从容, 固有二],
  passiveCooldowns: [从容],
  derivedStates: [三链待用, 三链强化, 新筠待用, 荷蓑接续, 金药, 强制接续, 自动反击],
  actions,
  validInitialState(s) {
    return (
      [...s.states].every(name =>
        [醉墨, 从容, 金药, 三链待用, 三链强化, 新筠待用, 荷蓑接续, 空中, ...普攻状态, ...强重接续].includes(name),
      ) &&
      gauge(s) % 100 === 0 &&
      (has(s, 醉墨) ? gauge(s) >= 200 : gauge(s) < 600) &&
      接续.filter(name => has(s, name)).length <= 1 &&
      强重接续.filter(name => has(s, name)).length <= 1 &&
      (!强重接续.some(name => has(s, name)) || has(s, 醉墨)) &&
      (!has(s, 三链强化) || (s.sequence >= 3 && has(s, 醉墨))) &&
      (!(has(s, 三链待用) || has(s, 新筠待用) || has(s, 荷蓑接续)) || s.sequence >= 3) &&
      (!has(s, 金药) || s.passives.has(固有二)) &&
      (!has(s, 从容) || s.passives.has(从容))
    );
  },
  airborne: s => has(s, 空中),
  resolve(s) {
    return {
      basicAttack: basic(s),
      heavyAttack: has(s, 醉墨) ? (pendingHeavy(s) ?? 强重[0]) : 重击,
      resonanceSkill: 技能,
      liberation: 解放,
      dodge: '闪避',
      jump: '起跳',
      land: '落地',
      intro: 变奏,
      swapIn: '切入',
      swapOut: '切出',
    };
  },
  check(id, s) {
    if (id === 延奏 && has(s, 新筠待用)) return { type: 'replaced', by: 新筠 };
    if (id === 新筠 && !has(s, 新筠待用)) return { type: 'replaced', by: 延奏 };
    if (id === 荷蓑 && (s.sequence < 3 || has(s, 醉墨))) return { type: 'not_applicable' };
    if (id === 闪反 && !has(s, 闪反待用) && !has(s, 自动反击)) return { type: 'not_applicable' };
    if ([重击, 技能, '起跳'].includes(id) && has(s, 空中)) return { type: 'airborne' };
    if (id === '落地' && !has(s, 空中)) return { type: 'grounded' };
    if (强重.includes(id) && gauge(s) < 200)
      return { type: 'insufficient_resource', resource: 挑灯, current: gauge(s), required: 200 };
  },
  adjustAction(a, s) {
    if (!a.damageType) return a;
    if (a.id === 解放 && s.sequence >= 3) return { ...a, hits: [1411230011] };
    if (强重.includes(a.id)) {
      const stage = 强重.indexOf(a.id);
      if (has(s, 三链强化)) {
        const hits = [
          [1411110011, 1411110012, 1411110013, 1411110014, 1411110015],
          [...repeat(1411120011, 3), ...repeat(1411120012, 3)],
          [1411120013],
        ];
        return { ...a, hits: hits[stage] };
      }
      if (has(s, 从容)) return { ...a, modifiers: [{ source: 从容, stat: 'independentMultiplier', value: 1.5 }] };
    }
    return a;
  },
  hitEnergyScale(a) {
    // The fixed 500% long-skill variant is inferred from the five matching Nanoka hits.
    if (a.id === 荷蓑) return { multiplier: 1, confidence: 'estimated' };
  },
  onEchoCast(s) {
    if (s.passives.has(固有二)) return { states: [{ name: 金药 }] };
  },
  clearStatesOnEcho: [反击窗口, 闪反待用, 自动反击, ...强重接续],
  onCast(a, s) {
    const id = a.id;
    if (id === 变奏 || id === 荷蓑) {
      const effect = credit(s, 400, id === 荷蓑);
      if (id === 荷蓑) {
        // This explicit action asserts concerto is full. Set the next-form rule before the 400-point credit enters it.
        effect.removeStates = [...(effect.removeStates ?? []), 从容];
        effect.states = [
          ...(effect.states ?? []),
          { name: 新筠待用 },
          { name: 荷蓑接续 },
          ...(gauge(s) + 400 < 600 ? [{ name: 三链待用 }] : []),
        ];
        if (s.sequence >= 6)
          effect.buffs = [
            ...(effect.buffs ?? []),
            { source: '六链·荷蓑出林', stat: 'critDamage', value: 1, seconds: 6, scope: 'self', untilSwap: true },
          ];
      }
      return effect;
    }
    if (id === 普攻[2] || 答剑.includes(id) || id === 闪反) return credit(s, 100);
    if (id === 解放) {
      const value = Math.min(0.3, Math.max(0, (s.critRate - 0.5) * 2));
      return value > 0 ? { buffs: [{ source: 解放, stat: 'critDamage', value, seconds: 30, scope: 'active' }] } : {};
    }
    return {};
  },
  onDamageTaken(s) {
    if (has(s, 反击窗口)) return { states: [{ name: 自动反击 }], damageReduction: [{ source: 闪反, ratio: 1 }] };
    if (强重接续.some(name => has(s, name))) return s.sequence < 1 ? { removeStates: [...强重接续, 空中] } : {};
  },
  damageTakenAction(s) {
    if (has(s, 反击窗口)) return 闪反;
  },
  onTuneBreak() {
    return { removeStates: [...普攻状态, ...强重接续, 空中] };
  },
  onDodgeSuccess() {
    return { removeStates: [...普攻状态, ...强重接续, 空中], states: [{ name: 闪反待用 }] };
  },
  onExpiryEffect(name, s) {
    if (name === 醉墨) return endForm(s);
    if (接续.includes(name)) return { removeStates: [强制接续] };
    if (name === 强重接续[0]) return { removeStates: [空中] };
  },
  onFinish(a, s) {
    const id = a.id;
    if (id === 变奏) return continueBasic(2, true);
    if (id === 荷蓑) return { removeStates: [...普攻状态, 空中, ...强重接续] };
    if (id === 重击) return continueBasic(3, true, true);
    if (id === 闪反) return continueBasic(0);
    if (普攻.includes(id)) return continueBasic((普攻.indexOf(id) + 1) % 3, false, true);
    if (答剑.includes(id)) {
      const index = 答剑.indexOf(id);
      const fromSpecial = index === 2 && has(s, 荷蓑接续);
      const effect = continueBasic((index + 1) % 4, (has(s, 强制接续) || fromSpecial) && index < 3);
      if (fromSpecial) effect.removeStates = [...(effect.removeStates ?? []), 荷蓑接续];
      return effect;
    }
    if (强重.includes(id)) {
      const index = 强重.indexOf(id);
      if (gauge(s) === 0) {
        const effect = endForm(s);
        return { ...effect, removeStates: [...effect.removeStates, ...普攻状态] };
      }
      return {
        removeStates: [...普攻状态, ...强重接续, 空中],
        states: index < 2 ? [{ name: 强重接续[index] }, ...(index === 0 ? [{ name: 空中 }] : [])] : [],
      };
    }
    if (a.swap === 'out')
      return {
        removeStates: [
          从容,
          反击窗口,
          闪反待用,
          自动反击,
          空中,
          ...(a.handover ? [...普攻状态, ...强重接续] : []),
          ...(id === 新筠 ? [新筠待用] : []),
        ],
      };
    if (a.swap === 'in') return { removeStates: [空中], ...(id === '空中切入' && { states: [{ name: 空中 }] }) };
    if (id === 技能 || id === 长技能 || id === 解放)
      return { removeStates: [空中, 反击窗口, 闪反待用, 自动反击, ...强重接续] };
    if (id === '起跳') return { removeStates: [...普攻状态, ...强重接续], states: [{ name: 空中 }] };
    if (id === '落地' || id === '闪避' || id === 下落) return { removeStates: [...普攻状态, ...强重接续, 空中] };
    return {};
  },
  onEchoFinish(airborne) {
    return { removeStates: [空中, 反击窗口, ...强重接续], ...(airborne && { states: [{ name: 空中 }] }) };
  },
  transfer: { source: 延奏, stat: 'echoAmplification', value: 0.5, seconds: 14, untilSwap: true, handoverAction: 延奏 },
  modifiers(_, s) {
    const modifiers: Modifier[] = [];
    if (s.sequence >= 1) modifiers.push({ source: '一链', stat: 'critRate', value: 0.2 });
    if (s.sequence >= 4) modifiers.push({ source: '四链', stat: 'attackPercent', value: 0.2 });
    if (s.sequence >= 5) modifiers.push({ source: '五链', stat: 'defenseIgnore', value: 0.15 });
    return modifiers;
  },
};
