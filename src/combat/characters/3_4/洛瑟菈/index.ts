import { GLACIO_CHAFE, type Action, type ActionBase, type CharacterModel, type State } from '../../../engine/model.ts';
import type { Buff, Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 印象 = '印象';
const 照片 = '照片';
const 胶卷 = '胶卷';
const 变焦 = '变焦';
const 铭记层 = '铭记层数';
const 追忆 = '追忆状态';
const 怀恋 = '怀恋';
const 非战斗 = '洛瑟菈非战斗';
const 慢镜头 = '慢镜头';
const 铭记 = '铭记';
const 二链 = '酣睡的月光';
const 四链 = '过去悄然沉默';
const 既视感 = '既视感';
const 蒙太奇 = '蒙太奇';
const 常一 = '普攻第1段';
const 常二 = '普攻第2段';
const 常三 = '普攻第3段·乏善可陈';
const 完美三 = '普攻第3段·可圈可点';
const 普攻聚焦 = '普攻第3段·展开聚焦环';
const 技能 = '幻象定帧';
const 技能聚焦 = '幻象定帧·展开聚焦环';
const 补光 = '补光';
const 追光 = '追光';
const 追光脱手 = '追光·拍照后脱手';
const 追光早切 = ['追光·第1击后脱手', '追光·第2击后脱手'];
const 追光动作 = [追光, 追光脱手, ...追光早切];
const 解放 = '历历在目';
const 追一 = '普攻·溯念留形第1段';
const 追二 = '普攻·溯念留形第2段';
const 追三 = '普攻·溯念留形第3段';
const 追三长 = '普攻·溯念留形第3段·持续';
const 断舍离 = '断舍离';
const 松手 = '普攻·溯念留形第3段·松手';
const 遗忘 = [1, 2, 3].map(n => `遗忘·第${n}张`);
const 常落 = '空中攻击';
const 追落 = '空中攻击·追忆';
const 常反 = '闪避反击';
const 追反 = '闪避反击·追忆';
const 剪辑 = '剪辑';
const 硬切 = '剪辑·硬切';
const 切入 = '切入';
const 追忆切入 = '切入·追忆';
const 续接切入 = '切入·续接追忆';
const 连二 = '普攻第2段待用';
const 连三 = '普攻第3段待用';
const 普攻环 = '聚焦环·普攻';
const 技能环 = '聚焦环·共鸣技能';
const 空中 = '洛瑟菈空中';
const 反击 = '洛瑟菈闪避反击待用';
const 待遗忘 = '遗忘待用';
const 续击 = '溯念留形持续';
const 收招 = '断舍离待用';
const 脱手待切 = '追光脱手待切';
const 连段 = [连二, 连三, 普攻环, 技能环, 反击, 续击];
const has = (s: Pick<State, 'states'>, name: string) => s.states.has(name);
const value = (s: Pick<State, 'resources'>, resource: string) => s.resources[resource].value;
const echo = (s: Pick<State, 'resonanceMode'>) => s.resonanceMode === '声骸';
const recall = (s: Pick<State, 'states'>) => has(s, 追忆);
const gain = (resource: string, amount: number) => ({ resource, amount });
const state = (name: string, seconds?: number) => ({ name, seconds });
const chafe = (stacks: number): Support => ({ negativeStatus: { name: GLACIO_CHAFE, stacks } });
const repeat = (id: number, count: number) => Array<number>(count).fill(id);
const forgotten = (s: State) => 遗忘[3 - value(s, 照片)];
const attack = (
  id: string,
  node: number,
  damageType: NonNullable<Action['damageType']>,
  hits: number[],
  extra: Partial<ActionBase> = {},
): Action => ({ id, input: 'basicAttack', node, damageType, hits, ...extra });

const actions: Action[] = [
  attack(常一, 1, 'basic', [110900101]),
  attack(常二, 1, 'basic', [110900201, 110900202]),
  attack(常三, 1, 'basic', [110900302]),
  attack(完美三, 1, 'basic', [110900301], { explicitVariant: true }),
  { id: 普攻聚焦, input: 'basicAttack', hits: [], explicitVariant: true, preparation: true },
  attack(技能, 2, 'resonanceSkill', [...repeat(110900401, 3), 110900402], {
    input: 'resonanceSkill',
    cooldown: 技能,
    cooldownSeconds: 16,
  }),
  attack(技能聚焦, 2, 'resonanceSkill', repeat(110900401, 3), {
    input: 'resonanceSkill',
    cooldown: 技能,
    cooldownSeconds: 16,
    explicitVariant: true,
  }),
  attack(补光, 2, 'resonanceSkill', [110900402], { input: 'resonanceSkill', continuation: true }),
  attack(追光, 2, 'resonanceSkill', [110900403, 110900404, 110900405, 110900406], {
    input: 'resonanceSkill',
    explicitVariant: true,
    continuation: true,
  }),
  attack(追光脱手, 2, 'resonanceSkill', [110900403, 110900404, 110900405], {
    input: 'resonanceSkill',
    explicitVariant: true,
    continuation: true,
  }),
  ...追光早切.map((id, i) =>
    attack(id, 2, 'resonanceSkill', [110900403, 110900404].slice(0, i + 1), {
      input: 'resonanceSkill',
      explicitVariant: true,
      continuation: true,
    }),
  ),
  attack(解放, 3, 'basic', [1109010011], {
    input: 'liberation',
    cooldown: 解放,
    cooldownSeconds: 25,
    cost: gain('resonance', 0),
    selectionResource: 照片,
  }),
  attack(追一, 3, 'basic', [110901101, 110901102]),
  attack(追二, 3, 'basic', [110901201, 110901202]),
  attack(追三, 3, 'basic', repeat(110901301, 8)),
  attack(追三长, 3, 'basic', repeat(110901301, 8), { explicitVariant: true }),
  ...遗忘.map(id =>
    attack(id, 7, 'basic', [1109010021], {
      cost: gain(照片, 1),
      additionalCosts: [gain(印象, 50)],
    }),
  ),
  { id: 松手, input: 'basicAttack', hits: [], explicitVariant: true, preparation: true },
  attack(断舍离, 3, 'basic', [...repeat(1109014011, 3), 1109014021]),
  attack(常落, 1, 'basic', [110900501], { staminaCost: 30 }),
  attack(追落, 3, 'basic', [110901501], { staminaCost: 30 }),
  attack(常反, 1, 'basic', [110900211, 110900212], { counter: true }),
  attack(追反, 3, 'basic', [110901211, 110901212], { counter: true }),
  attack(剪辑, 6, 'intro', [110900321], { input: 'intro', swap: 'in' }),
  attack(硬切, 6, 'intro', [110901222], { input: 'intro', swap: 'in' }),
  attack(切入, 1, 'basic', [110900101], { input: 'swapIn', swap: 'in' }),
  attack(追忆切入, 3, 'basic', [110901101, 110901102], { input: 'swapIn', swap: 'in' }),
  { id: 续接切入, input: 'swapIn', swap: 'in', hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [], staminaCost: 20 },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: 蒙太奇, input: 'swapOut', swap: 'out', handover: true, explicitVariant: true, hits: [] },
];

function impression(s: State, amount: number): Support {
  const before = value(s, 印象);
  const developed = Math.floor(Math.min(150, before + amount) / 50) - Math.floor(before / 50);
  return { gains: [gain(印象, amount), ...(developed ? [gain(照片, developed)] : [])] };
}

function shiftCombo(next?: string): Support {
  return { removeStates: 连段, states: next ? [state(next)] : [] };
}

function chainTwo(s: Pick<State, 'resonanceMode'>, after = false): Buff {
  const duration = after ? { seconds: 30 } : { untilState: 追忆 };
  return echo(s)
    ? { source: 二链, scope: 'team', stat: 'echoBonus', value: 0.4, ...duration }
    : { source: 二链, scope: 'active', stat: 'glacioChafeAmplification', value: 0.8, uniqueTeam: true, ...duration };
}

function focusBuffs(s: State): Buff[] {
  return [
    ...(echo(s) ? [{ source: 慢镜头, scope: 'team', stat: 'echoBonus', value: 0.25, seconds: 30 } as const] : []),
    ...(s.sequence >= 1
      ? [{ source: '遥远的晌午', scope: 'self', stat: 'critRate', value: 0.2, seconds: 10 } as const]
      : []),
  ];
}

function photoBuff(s: State, initial: boolean): Support {
  const resource = echo(s) ? 变焦 : 胶卷;
  const amount = echo(s) ? 1 : initial ? 4 : 2;
  const next = Math.min(s.resources[resource].max, value(s, resource) + amount);
  return {
    gains: [gain(resource, amount)],
    states: [state(resource, 30)],
    ...(echo(s) && {
      buffs: [{ source: 变焦, stat: 'echoCritDamage', value: next * 0.1, scope: 'active', seconds: 30 }],
    }),
  };
}

function longing(s: State): Support {
  return s.sequence >= 6 && has(s, 怀恋) ? { ...impression(s, 150), removeStates: [怀恋] } : {};
}

function normalBasic(s: State) {
  if (has(s, 空中)) return recall(s) ? 追落 : 常落;
  if (has(s, 反击)) return recall(s) ? 追反 : 常反;
  if (has(s, 待遗忘)) return forgotten(s);
  if (has(s, 收招)) return 断舍离;
  if (recall(s)) {
    if (has(s, 连三) || has(s, 续击)) return 追三;
    return has(s, 连二) ? 追二 : 追一;
  }
  if (has(s, 普攻环) || has(s, 连三)) return 常三;
  return has(s, 连二) ? 常二 : 常一;
}

export const luosela: CharacterModel = {
  id: 1109,
  version: '1',
  dataVersion: '3.8',
  resonanceModes: ['霜渐', '声骸'],
  actions,
  hitEnergy,
  modeledSequences: [0, 1, 2, 3, 4, 5, 6],
  resources: { resonance: 0, [印象]: 150, [照片]: 3, [胶卷]: 4, [变焦]: 1, [铭记层]: 3 },
  resourceMax(resource, sequence, _states, mode, passives) {
    if (resource === 胶卷) return mode === '声骸' ? 0 : passives.has(铭记) ? 10 : 4;
    if (resource === 变焦) return mode === '声骸' ? (passives.has(铭记) ? 4 : 1) : 0;
    if (resource === 铭记层) return sequence >= 6 ? 3 : 0;
  },
  passives: [慢镜头, 铭记],
  passiveCooldowns: [胶卷],
  derivedStates: [追忆, 怀恋, 非战斗, 待遗忘, 收招, 脱手待切, ...连段, 空中],
  exhaustOnExpiry: { [胶卷]: 胶卷, [变焦]: 变焦 },
  transfer: {
    source: 蒙太奇,
    resonanceMode: '声骸',
    stat: 'echoAmplification',
    value: 0.5,
    seconds: 14,
    untilSwap: true,
  },
  tuning: { baseBoost: 0 },
  validInitialState(s) {
    const photos = value(s, 照片);
    const impressionPoints = value(s, 印象);
    const remembered = value(s, 铭记层);
    const hasFilm = value(s, 胶卷) > 0;
    const hasZoom = value(s, 变焦) > 0;
    return (
      Object.values(s.resources).every(r => Number.isInteger(r.value)) &&
      photos === Math.floor(impressionPoints / 50) &&
      (!recall(s) || (photos > 0 && impressionPoints === photos * 50)) &&
      remembered === (recall(s) && s.sequence >= 6 ? 3 - photos : 0) &&
      (!has(s, 怀恋) || (s.sequence >= 6 && (recall(s) || !has(s, 非战斗)))) &&
      (!has(s, 续击) || (recall(s) && photos < 3)) &&
      (!recall(s) || (!has(s, 普攻环) && !has(s, 技能环))) &&
      连段.filter(name => has(s, name)).length <= 1 &&
      !(has(s, 空中) && (has(s, 普攻环) || has(s, 技能环) || has(s, 续击))) &&
      has(s, 胶卷) === hasFilm &&
      has(s, 变焦) === hasZoom &&
      [...s.states].every(name => [追忆, 怀恋, 非战斗, 胶卷, 变焦, 空中, ...连段].includes(name))
    );
  },
  initialBuffs(s) {
    return [
      ...(has(s, 变焦)
        ? [
            {
              source: 变焦,
              stat: 'echoCritDamage',
              value: value(s, 变焦) * 0.1,
              scope: 'active',
              untilState: 变焦,
            } as const,
          ]
        : []),
      ...(s.sequence >= 2 && recall(s) ? [chainTwo(s)] : []),
    ];
  },
  airborne: s => has(s, 空中),
  resolve(s) {
    return {
      basicAttack: normalBasic(s),
      resonanceSkill: has(s, 技能环) ? 补光 : recall(s) ? '' : 技能,
      heavyAttack: '',
      liberation: recall(s) ? '' : 解放,
      dodge: '闪避',
      jump: '起跳',
      land: '落地',
      swapIn: recall(s) ? (has(s, 连二) || has(s, 连三) || has(s, 续击) ? 续接切入 : 追忆切入) : 切入,
      swapOut: '切出',
      intro: recall(s) ? 硬切 : 剪辑,
    };
  },
  check(id, s) {
    if (has(s, 脱手待切) && !['切出', 蒙太奇].includes(id)) return { type: 'pending_state', state: 脱手待切 };
    if (id === 解放 && value(s, 照片) !== 3)
      return { type: 'insufficient_resource', resource: 照片, current: value(s, 照片), required: 3 };
    if (id === 技能聚焦 && (recall(s) || has(s, 技能环) || has(s, 空中))) return { type: 'not_applicable' };
    if (追光动作.includes(id) && !has(s, 技能环)) return { type: 'not_applicable' };
    if (id === 普攻聚焦 && (recall(s) || !has(s, 连三) || has(s, 普攻环))) return { type: 'not_applicable' };
    if (id === 完美三 && !has(s, 普攻环)) return { type: 'not_applicable' };
    if (id === 松手 && !has(s, 续击)) return { type: 'not_applicable' };
    if (id === 追三长 && normalBasic(s) !== 追三) return { type: 'not_applicable' };
    if (id === '起跳' && has(s, 空中)) return { type: 'airborne' };
    if (id === '落地' && !has(s, 空中)) return { type: 'grounded' };
    if (id === 技能 && has(s, 空中)) return { type: 'airborne' };
    if (has(s, 技能环) && ![补光, ...追光动作, '切出', 蒙太奇, '闪避'].includes(id))
      return { type: 'pending_state', state: 技能环 };
    if (has(s, 普攻环) && ![常三, 完美三, '切出', 蒙太奇, '闪避'].includes(id))
      return { type: 'pending_state', state: 普攻环 };
    if (遗忘.includes(id) && (!has(s, 待遗忘) || id !== forgotten(s))) return { type: 'not_applicable' };
    if (id === 断舍离 && !has(s, 收招)) return { type: 'not_applicable' };
  },
  adjustAction(a, s): Action {
    if (!a.damageType) return a;
    const modeType: NonNullable<Action['damageType']> = echo(s) ? 'echo' : 'basic';
    if (a.id === 解放 && echo(s)) return { ...a, damageType: 'echo', hits: [1109010012] };
    if (遗忘.includes(a.id)) {
      const id = echo(s) ? (s.sequence >= 5 ? 11090100225 : 1109010022) : s.sequence >= 5 ? 11090100215 : 1109010021;
      return { ...a, damageType: modeType, echoCast: echo(s), hits: [id] };
    }
    if (a.id === 断舍离) {
      const ids = echo(s)
        ? s.sequence >= 3
          ? [11090140123, 11090140223]
          : [1109014012, 1109014022]
        : s.sequence >= 3
          ? [11090140113, 11090140213]
          : [1109014011, 1109014021];
      return {
        ...a,
        damageType: modeType,
        hits: [...repeat(ids[0], 3), ids[1]],
        modifiers:
          s.sequence >= 6 && value(s, 铭记层)
            ? [{ source: '在如烟的时间里张望', stat: 'independentMultiplier', value: 1 + 2 * value(s, 铭记层) }]
            : [],
      };
    }
    return a;
  },
  onCast(a, s) {
    if (a.swap === 'out') {
      return {
        removeStates: [普攻环, 技能环, 反击, 空中, 脱手待切, ...(!recall(s) ? [连二, 连三, 续击] : [])],
        ...(a.handover &&
          !echo(s) && {
            targetModifiers: [{ source: 蒙太奇, stat: 'glacioChafeAmplification', value: 0.6, seconds: 30 }],
          }),
      };
    }
    if (a.id === 解放) {
      const film = photoBuff(s, true);
      return {
        ...film,
        removeStates: [...连段, 空中],
        states: [state(追忆), ...(film.states ?? [])],
        buffs: [
          { source: 既视感, scope: 'self', stat: echo(s) ? 'echoBonus' : 'basicBonus', value: 0.3, seconds: 10 },
          ...(film.buffs ?? []),
          ...(s.sequence >= 2 ? [chainTwo(s)] : []),
        ],
      };
    }
    if (追光动作.includes(a.id)) {
      return {
        buffs: focusBuffs(s).filter(b => b.source !== 慢镜头 || s.passives.has(慢镜头)),
        ...(s.passives.has(慢镜头) &&
          !echo(s) && { targetModifiers: [{ source: 慢镜头, stat: 'glacioResistance', value: -0.08, seconds: 30 }] }),
      };
    }
    if (a.id === 追三 || a.id === 追三长) {
      return { removeStates: [...连段, 空中], states: [state(待遗忘), ...(a.id === 追三 ? [state(收招)] : [])] };
    }
    if (遗忘.includes(a.id)) {
      const buff = s.passives.has(铭记) ? photoBuff(s, false) : {};
      return {
        ...buff,
        gains: [...(buff.gains ?? []), ...(s.sequence >= 6 ? [gain(铭记层, 1)] : [])],
        buffs: [
          ...(buff.buffs ?? []),
          ...(s.sequence >= 4
            ? [
                {
                  source: 四链,
                  scope: 'self' as const,
                  stat: 'attackPercent' as const,
                  value: 0.1,
                  maxStacks: 3,
                  seconds: 6,
                },
              ]
            : []),
        ],
      };
    }
    if (a.id === 剪辑) return impression(s, 100);
    return {};
  },
  onHit(a, s, i) {
    if ([常三, 完美三].includes(a.id)) return impression(s, a.id === 完美三 ? 50 : 25);
    if ((a.id === 技能 && i === 3) || a.id === 补光) return impression(s, 25);
    if (追光动作.includes(a.id) && i === 2) return { ...impression(s, 50), ...(!echo(s) && chafe(1)) };
    if ([剪辑, 硬切].includes(a.id) || (遗忘.includes(a.id) && !echo(s))) return chafe(1);
    return {};
  },
  onFinish(a, s) {
    const id = a.id;
    if (id === 普攻聚焦) return shiftCombo(普攻环);
    if (id === 技能聚焦) return { ...shiftCombo(技能环) };
    if (id === 技能 || id === 补光) return { ...shiftCombo(连二), cooldownReductions: [{ group: 技能, seconds: 8 }] };
    if ([追光脱手, ...追光早切].includes(id)) return { ...shiftCombo(连二), states: [state(连二), state(脱手待切)] };
    if ([追光, 常一, 追一, 切入, 追忆切入].includes(id)) return shiftCombo(连二);
    if ([常二, 追二, 常反, 追反, 硬切].includes(id)) return shiftCombo(连三);
    if ([常三, 完美三, 剪辑].includes(id)) return shiftCombo();
    if ([常落, 追落].includes(id)) return { ...shiftCombo(连二), removeStates: [...连段, 空中] };
    if (id === '起跳') return { ...shiftCombo(), states: [state(空中)] };
    if (id === '落地') return { removeStates: [空中] };
    if (id === '闪避') return shiftCombo();
    if (遗忘.includes(id))
      return {
        removeStates: [待遗忘],
        states: [state(has(s, 收招) || value(s, 照片) === 0 ? 收招 : 续击)],
      };
    if (id === 松手) return { removeStates: [续击], states: [state(收招)] };
    if (id === 断舍离) {
      const refill = has(s, 非战斗) ? longing(s) : {};
      return {
        ...refill,
        removeStates: [...连段, 追忆, 收招, ...(refill.removeStates ?? [])],
        costs: [gain(铭记层, value(s, 铭记层))],
        ...(s.sequence >= 2 && { buffs: [chainTwo(s, true)] }),
      };
    }
    return {};
  },
  actionAfterFinish(a, s) {
    if ([追三, 追三长].includes(a.id)) return forgotten(s);
    if ((遗忘.includes(a.id) || a.id === 松手) && has(s, 收招)) return 断舍离;
  },
  onDodgeSuccess: () => ({ ...shiftCombo(反击) }),
  onActiveAllyGlacio(_origin, s) {
    if (!echo(s) && value(s, 胶卷) && !s.cooldowns.has(胶卷))
      return {
        source: 胶卷,
        stacks: 2,
        costs: [gain(胶卷, 1)],
        cooldowns: [{ group: 胶卷, seconds: 0.5, hitTiming: true }],
        ...(value(s, 胶卷) === 1 && { removeStates: [胶卷] }),
      };
  },
  creditGlacioDefeat: s => !echo(s) && s.passives.has(慢镜头) && s.debuffs.has(慢镜头),
  onDefeat(s) {
    if (s.sequence < 6) return;
    if (recall(s)) return { states: [state(怀恋)] };
    if (s.previous === 断舍离) return has(s, 非战斗) ? impression(s, 150) : { states: [state(怀恋)] };
  },
  onCombatState(inCombat, s) {
    if (inCombat === !has(s, 非战斗)) return;
    if (inCombat) return { removeStates: [非战斗] };
    return { ...(recall(s) ? {} : longing(s)), states: [state(非战斗)] };
  },
};
