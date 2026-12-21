import type { Action, CharacterModel, Gain, Modifier, State } from '../../../engine/model.ts';
import type { FollowUp, Support } from '../../../engine/support.ts';
import { 余响倍率, hitEnergy } from './data.ts';

const 乐声 = '乐声';
const 余响 = '余响';
const 溢出 = '余响溢出';
const 重世 = '重世';
const 定音 = '定音';
const 指挥 = '指挥状态';
const 谱曲 = '谱曲';
const 变音符 = '变音符';
const 八重奏 = '八重奏';
const 变音待用 = '彩乐待用';
const 永生待用 = '永生组歌待用';
const 谢幕待用 = '谢幕待用';
const 后台普攻 = '赫卡忒后台普攻';
const 普攻已用 = ['赫卡忒普攻第一段已用', '赫卡忒普攻第二段已用'];
const 脱战四秒 = '脱战4秒';
const 脱战三十秒 = '脱战30秒';
const 声骸触发 = '赫卡忒声骸触发次数';
const 声骸标记 = '赫卡忒已响应·';
const 普攻 = ['普攻第一段', '普攻第二段', '普攻第三段'];
const 技能 = '稍纵即逝的梦呓';
const 强化普攻 = '亡与死的乐章';
const 强化技能 = '永不消逝的梦呓';
const 终末 = '谱曲终末';
const 解放 = '往日深渊的圆舞曲';
const 谢幕 = '谢幕';
const 谢幕切入 = '谢幕（普通切入）';
const 变奏 = '致命组歌';
const 强化变奏 = '永生组歌';
const 延奏 = '未完成的曲目';
const 赫卡忒普攻 = ['普攻·赫卡忒第一段', '普攻·赫卡忒第二段'];
const 音色 = ['弦乐', '管乐', '彩乐'] as const;
type Note = (typeof 音色)[number];
const 强化攻击 = (note: Note) => `强化攻击·${note}·赫卡忒`;
const 音符状态 = (i: number, note: Note) => `乐声${i + 1}·${note}`;
const 演奏状态 = (i: number) => `演奏第${i + 1}枚乐声`;
const 音符状态集 = Array.from({ length: 6 }, (_, i) => 音色.map(note => 音符状态(i, note))).flat();
const 演奏状态集 = Array.from({ length: 6 }, (_, i) => 演奏状态(i));
const preserveMarks = ['迷梦'];
const gain = (resource: string, amount: number): Gain => ({ resource, amount });
const value = (s: State, name: string) => s.resources[name].value;
const conducting = (s: State) => s.states.has(指挥);
const notes = (s: Pick<State, 'states'>): Note[] =>
  Array.from({ length: 6 }, (_, i) => 音色.find(note => s.states.has(音符状态(i, note)))).filter(
    (note): note is Note => note !== undefined,
  );
const musicIndex = (s: State) => 演奏状态集.findIndex(name => s.states.has(name));
const currentNote = (s: State) => notes(s)[musicIndex(s)];
const attack = (
  id: string,
  input: Action['input'],
  node: number,
  damageType: NonNullable<Action['damageType']>,
  hits: number[],
): Extract<Action, { damageType: string }> => ({ id, input, node, damageType, hits });
const repeat = (id: number, count: number) => Array<number>(count).fill(id);
const hecateHits = (note: Note, sequence: number, active: boolean) => {
  const base = sequence >= 6 ? 1608361100 : 1608301100;
  const offset = note === '弦乐' ? 10 : note === '管乐' ? 20 : 30;
  const variant = active ? 1 : note === '彩乐' ? 4 : 3;
  return [base + offset + variant, base + offset + variant + 1];
};
const normalHecate = (second: boolean, sequence: number) => {
  const base = sequence >= 6 ? 1608361000 : 1608301000;
  return second ? [base + 2, base + 3] : [base + 1];
};
const actions: Action[] = [
  attack(普攻[0], 'basicAttack', 1, 'basic', [1608001001, 1608001002]),
  attack(普攻[1], 'basicAttack', 1, 'basic', [1608002001]),
  { ...attack(普攻[2], 'basicAttack', 1, 'basic', repeat(1608003002, 6)), selectionResource: 乐声 },
  { ...attack('重击', 'heavyAttack', 1, 'heavy', [1608005001, 1608005002]), staminaCost: 25 },
  { ...attack('空中攻击', 'basicAttack', 1, 'basic', [1608006001]), staminaCost: 30 },
  { ...attack('闪避反击', 'basicAttack', 1, 'basic', [1608009001]), counter: true },
  {
    ...attack(技能, 'resonanceSkill', 2, 'resonanceSkill', [1608101001, 1608101004]),
    cooldown: 'resonanceSkill',
    cooldownSeconds: 12,
    selectionResource: 乐声,
  },
  {
    ...attack(强化普攻, 'basicAttack', 7, 'resonanceSkill', [...repeat(1608004013, 4), ...repeat(1608004014, 3)]),
    selectionResource: 乐声,
  },
  {
    ...attack(强化技能, 'resonanceSkill', 7, 'resonanceSkill', [...repeat(1608102001, 4), 1608102002, 1608102004]),
    selectionResource: 乐声,
  },
  {
    ...attack(终末, 'heavyAttack', 1, 'resonanceSkill', [1608008001, ...repeat(1608008002, 8), 1608008005, 1608008003]),
    staminaCost: 25,
    cooldown: 谱曲,
    cooldownSeconds: 25,
    echoCast: true,
    selectionResource: 乐声,
  },
  { id: 解放, input: 'liberation', hits: [], cost: { resource: 'resonance', amount: 0 } },
  { ...attack(谢幕, 'liberation', 3, 'liberation', [1608302006]), explicitVariant: true },
  { ...attack(谢幕切入, 'swapIn', 3, 'liberation', [1608302006]), swap: 'in', castInput: 'liberation' },
  ...赫卡忒普攻.map(
    (id, i): Action => ({
      ...attack(id, 'basicAttack', 3, 'echo', normalHecate(i === 1, 0)),
      preserveMarks,
    }),
  ),
  ...音色.map(
    (note): Action => ({
      ...attack(强化攻击(note), 'basicAttack', 3, 'echo', hecateHits(note, 0, true)),
      preserveMarks,
    }),
  ),
  { id: '指令·闪避', input: 'dodge', hits: [] },
  { id: '指令·复位', input: 'jump', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { ...attack('切入', 'swapIn', 1, 'basic', [1608001001, 1608001002]), swap: 'in' },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: 延奏, input: 'swapOut', swap: 'out', handover: true, explicitVariant: true, hits: [] },
  { ...attack(变奏, 'intro', 6, 'intro', [1608201001, 1608201002]), swap: 'in' },
  { ...attack(强化变奏, 'intro', 6, 'resonanceSkill', [1608302002]), swap: 'in' },
];

function writeNotes(s: State, next: readonly Note[]): Support {
  const previous = notes(s);
  return {
    removeStates: previous.flatMap((note, i) => (next[i] === note ? [] : [音符状态(i, note)])),
    states: next.flatMap((note, i) => (previous[i] === note ? [] : [{ name: 音符状态(i, note) }])),
    gains: next.length > previous.length ? [gain(乐声, next.length - previous.length)] : [],
    costs: next.length < previous.length ? [gain(乐声, previous.length - next.length)] : [],
  };
}
function acquireNote(s: State, raw: Note): Support {
  if (s.states.has(定音) || conducting(s)) return {};
  const colorful = s.states.has(变音待用);
  const note = colorful ? '彩乐' : raw;
  const next = notes(s);
  const full = next.length === 6;
  const firstPlain = full ? next.findIndex(n => n !== '彩乐') : -1;
  if (firstPlain !== -1) next.splice(firstPlain, 1);
  if (next.length < 6) next.push(note);
  const effect = writeNotes(s, next);
  return {
    ...effect,
    // At capacity an ordinary note is removed before the new note is credited.
    ...(full && {
      costs: firstPlain !== -1 ? [gain(乐声, 1)] : [],
      gains: [gain(乐声, 1)],
    }),
    removeStates: [...(effect.removeStates ?? []), ...(colorful ? [变音待用] : [])],
  };
}

function 余响收益(s: State, count: number): Gain[] {
  const overflow = s.passives.has(八重奏) ? Math.max(value(s, 余响) + count - 24, 0) : 0;
  return [gain(余响, count), ...(overflow ? [gain(溢出, overflow)] : [])];
}
function hecateFollow(s: State, note: Note): FollowUp[] {
  return hecateHits(note, s.sequence, s.active).map(damageId => ({
    source: 强化攻击(note),
    node: 3,
    damageType: 'echo',
    damageId,
    preserveMarks,
  }));
}
function backgroundEnhanced(s: State, count: 1 | 2): Support {
  const note = currentNote(s);
  if (!note) return {};
  const hits = hecateFollow(s, note);
  const firstGains = 余响收益(s, 1);
  if (count === 2) {
    // The second enhanced attack gains an Aftertone at its own start, between the two pairs of hits.
    const overflow = s.passives.has(八重奏) && value(s, 余响) + 1 >= 24;
    hits[1] = { ...hits[1], gain: gain(余响, 1), ...(overflow && { extraGain: gain(溢出, 1) }) };
    hits.push(...hecateFollow(s, note));
  }
  return { hits, gains: firstGains };
}

function clearConduct(s: State, preserveIntro = false): Support {
  const effect = writeNotes(s, []);
  return {
    ...effect,
    removeStates: [
      ...(effect.removeStates ?? []),
      指挥,
      定音,
      重世,
      后台普攻,
      ...普攻已用,
      ...演奏状态集,
      ...[...s.states].filter(name => name.startsWith(声骸标记)),
      ...(!preserveIntro ? [永生待用, 谢幕待用] : []),
    ],
    costs: [...(effect.costs ?? []), gain(声骸触发, value(s, 声骸触发))],
  };
}

const airborne = (s: State) => !conducting(s) && s.previous === '起跳';
const onGround = (s: State) => !airborne(s) && !conducting(s);

export const phrolova: CharacterModel = {
  id: 1608,
  version: '1',
  dataVersion: '3.8',
  hitEnergy,
  modeledSequences: [1, 2, 3, 4, 5, 6],
  resources: { resonance: 0, [乐声]: 6, [余响]: 24, [溢出]: 100, [声骸触发]: 10 },
  passives: [变音符, 八重奏],
  passiveCooldowns: [],
  actions,
  initialResources(s) {
    return {
      [乐声]: notes(s).length,
      [余响]: s.passives.has(八重奏) && !s.states.has(脱战四秒) && !s.states.has(脱战三十秒) ? 10 : 0,
      [声骸触发]: [...s.states].filter(name => name.startsWith(声骸标记)).length,
    };
  },
  validInitialState(s) {
    if ([乐声, 余响, 溢出, 声骸触发].some(name => !Number.isInteger(value(s, name)))) return false;
    const queue = notes(s);
    if (
      queue.length !== value(s, 乐声) ||
      音符状态集.filter(name => s.states.has(name)).length !== queue.length ||
      queue.some((note, i) => !s.states.has(音符状态(i, note))) ||
      (value(s, 溢出) && (!s.passives.has(八重奏) || value(s, 余响) !== 24)) ||
      (s.states.has(变音待用) && !s.passives.has(变音符))
    )
      return false;
    const triggers = [...s.states].filter(name => name.startsWith(声骸标记)).length;
    if (triggers !== value(s, 声骸触发)) return false;
    const timers = 演奏状态集.filter(name => s.states.has(name)).length;
    if (conducting(s)) {
      if (queue.length !== 6 || timers !== 1 || s.states.has(定音) || s.states.has(重世) || s.states.has(谢幕待用))
        return false;
    } else if (timers || triggers || 普攻已用.some(name => s.states.has(name)) || s.states.has(后台普攻)) return false;
    if (s.states.has(定音) && queue.length !== 6) return false;
    if (s.states.has(普攻已用[1]) && !s.states.has(普攻已用[0])) return false;
    if (s.states.has(谢幕待用) && !s.states.has(永生待用)) return false;
    return [...s.states].every(
      name =>
        [
          重世,
          定音,
          指挥,
          变音待用,
          永生待用,
          谢幕待用,
          后台普攻,
          脱战四秒,
          脱战三十秒,
          ...音符状态集,
          ...演奏状态集,
          ...普攻已用,
        ].includes(name) || name.startsWith(声骸标记),
    );
  },
  isDerivedState: name => name.startsWith(声骸标记),
  derivedStates: [...音符状态集, ...普攻已用, 变音待用, 永生待用, 谢幕待用, 后台普攻],
  airborne(s) {
    return airborne(s) || conducting(s);
  },
  resolve(s) {
    const previous = s.previous;
    const command = conducting(s);
    const basic = command
      ? s.states.has(普攻已用[1])
        ? 强化攻击(currentNote(s) ?? '弦乐')
        : s.states.has(普攻已用[0])
          ? 赫卡忒普攻[1]
          : 赫卡忒普攻[0]
      : airborne(s)
        ? '空中攻击'
        : s.states.has(重世)
          ? 强化普攻
          : previous === 'dodgeSuccess'
            ? '闪避反击'
            : previous === 变奏 || previous === 强化变奏 || previous === '闪避反击' || previous === 普攻[1]
              ? 普攻[2]
              : previous === '切入' || previous === '重击' || previous === 普攻[0]
                ? 普攻[1]
                : 普攻[0];
    return {
      basicAttack: basic,
      resonanceSkill: command ? '' : s.states.has(重世) ? 强化技能 : 技能,
      heavyAttack:
        command || airborne(s)
          ? ''
          : value(s, 乐声) === 6 && !s.states.has(定音) && !s.cooldowns.has(谱曲)
            ? 终末
            : '重击',
      liberation: command ? 谢幕 : 解放,
      jump: command ? '指令·复位' : '起跳',
      dodge: command ? '指令·闪避' : '闪避',
      land: command ? '' : '落地',
      swapIn: command || s.states.has(谢幕待用) ? 谢幕切入 : '切入',
      swapOut: '切出',
      intro: s.states.has(永生待用) || command ? 强化变奏 : 变奏,
    };
  },
  check(id, s) {
    if (id === 解放 && !s.states.has(定音)) return { type: 'pending_state', state: 定音 };
    if (id === 谢幕 && !conducting(s) && !s.states.has(定音)) return { type: 'not_applicable' };
    if (id === 终末) {
      if (value(s, 乐声) < 6)
        return { type: 'insufficient_resource', resource: 乐声, current: value(s, 乐声), required: 6 };
      if (s.cooldowns.has(谱曲)) return { type: 'cooldown', group: 谱曲 };
      if (s.states.has(定音)) return { type: 'not_applicable' };
    }
    if ((id === 强化普攻 || id === 强化技能) && !s.states.has(重世)) return { type: 'pending_state', state: 重世 };
    if (['重击', 终末, 强化普攻, 强化技能, 技能, '起跳'].includes(id) && !onGround(s)) return { type: 'airborne' };
    if (id === '落地' && !airborne(s)) return { type: 'grounded' };
  },
  adjustAction(a, s) {
    if (!a.damageType) return a;
    if (a.id === 终末) {
      const boosted = s.sequence >= 2;
      const hits = boosted ? [1608028001, ...repeat(1608028002, 8), 1608028004, 1608028003] : a.hits;
      const stacks = Math.min(24, value(s, 余响) + (boosted ? 14 : 0));
      return {
        ...a,
        hits,
        hitRateBonus: { [hits[hits.length - 1]]: 余响倍率.map(rate => rate * stacks * (boosted ? 1.75 : 1)) },
      };
    }
    if (s.sequence >= 1 && a.id === 强化普攻)
      return { ...a, hits: [...repeat(1608014013, 4), ...repeat(1608014014, 3)] };
    if (s.sequence >= 1 && a.id === 强化技能) return { ...a, hits: [...repeat(1608112001, 4), 1608112002, 1608112004] };
    const hecate = 赫卡忒普攻.indexOf(a.id);
    if (hecate !== -1) return { ...a, hits: normalHecate(hecate === 1, s.sequence) };
    const note = 音色.find(n => a.id === 强化攻击(n));
    if (note) return { ...a, hits: hecateHits(note, s.sequence, true) };
    return a;
  },
  onEchoCast(s) {
    const buffs: Support['buffs'] =
      s.sequence >= 4
        ? (['fusionBonus', 'electroBonus', 'aeroBonus', 'glacioBonus', 'spectroBonus', 'havocBonus'] as const).map(
            stat => ({ source: '火炬，新径启行的引导', scope: 'team', stat, value: 0.2, seconds: 30 }),
          )
        : [];
    return { buffs, states: s.passives.has(变音符) ? [{ name: 变音待用 }] : [] };
  },
  onCast(a, s) {
    if (a.id === 普攻[2] || a.id === 技能) return { states: [{ name: 重世 }] };
    if (a.id === 强化普攻 || a.id === 强化技能) return { removeStates: [重世] };
    if (a.id === 终末) {
      const replace = s.sequence >= 3 ? writeNotes(s, Array<Note>(6).fill('彩乐')) : {};
      return {
        ...replace,
        gains: s.sequence >= 2 ? 余响收益(s, 14) : [],
        removeStates: [...(replace.removeStates ?? []), 重世],
      };
    }
    if (a.id === 解放)
      return {
        removeStates: [定音, 重世],
        states: [{ name: 指挥, seconds: 24 }, { name: 永生待用 }, { name: 演奏状态(0), seconds: 4 }],
      };
    if (a.id === 谢幕 || a.id === 谢幕切入) return clearConduct(s);
    if (a.id === 变奏 || a.id === 强化变奏) {
      const effect = conducting(s) || s.states.has(谢幕待用) ? clearConduct(s) : { removeStates: [永生待用, 重世] };
      return {
        ...effect,
        states: [...(effect.states ?? []), ...(s.passives.has(变音符) ? [{ name: 变音待用 }] : [])],
      };
    }
    if (a.swap === 'out') {
      if (conducting(s)) {
        return {
          states: [{ name: 后台普攻 }],
          removeStates: 普攻已用,
        };
      }
      return { removeStates: [重世] };
    }
    return {};
  },
  onHit(a, s, index) {
    if (index !== 0) return {};
    if (a.id === 普攻[2] || a.id === 强化普攻) return acquireNote(s, '弦乐');
    if (a.id === 技能 || a.id === 强化技能) return acquireNote(s, '管乐');
    return {};
  },
  onFinish(a) {
    if (a.id === 终末) return { states: [{ name: 定音 }] };
    if (a.id === 赫卡忒普攻[0]) return { states: [{ name: 普攻已用[0] }] };
    if (a.id === 赫卡忒普攻[1]) return { states: [{ name: 普攻已用[1] }] };
    if (音色.some(note => a.id === 强化攻击(note))) return { removeStates: 普攻已用 };
    return {};
  },
  onComplete(a, s) {
    if (s.sequence < 6 || (a.id !== 强化普攻 && a.id !== 强化技能)) return [];
    const [echo, overflow] = 余响收益(s, 8);
    return [
      {
        node: 7,
        source: '重世幻象·赫卡忒',
        damageType: 'echo',
        attackMultiplier: 2.1642,
        preserveMarks,
        gain: echo,
        extraGain: overflow,
      },
    ];
  },
  onHandover(s) {
    return conducting(s) ? backgroundEnhanced(s, 2) : undefined;
  },
  onAllyCast(cast, s) {
    if (!conducting(s) || s.active || !cast.echoCast || value(s, 声骸触发) >= 10) return;
    const id = `${声骸标记}${cast.echoCast}·${cast.action}`;
    if (s.states.has(id)) return;
    const effect = backgroundEnhanced(s, 1);
    return { ...effect, gains: [...(effect.gains ?? []), gain(声骸触发, 1)], states: [{ name: id }] };
  },
  delayedAttack: {
    state: 后台普攻,
    tick(s) {
      if (s.active || !conducting(s)) return;
      const second = s.states.has(普攻已用[0]);
      return {
        hits: normalHecate(second, s.sequence).map(damageId => ({
          node: 3,
          source: 赫卡忒普攻[second ? 1 : 0],
          damageType: 'echo',
          damageId,
          preserveMarks,
        })),
        effect: second ? { removeStates: [普攻已用[0]] } : { states: [{ name: 普攻已用[0] }] },
      };
    },
  },
  expiryAction(name, s) {
    if (s.active && conducting(s) && (name === 指挥 || name === 演奏状态(5))) return 谢幕;
  },
  offFieldPresence: 指挥,
  onExpiryEffect(name, s) {
    if (name === 脱战四秒 && s.sequence >= 1 && !conducting(s) && value(s, 乐声) < 2)
      return writeNotes(s, [...notes(s), ...Array<Note>(2 - value(s, 乐声)).fill('彩乐')]);
    if (name === 脱战三十秒) return { costs: [gain(余响, value(s, 余响)), gain(溢出, value(s, 溢出))] };
    if (name === 指挥 || name === 演奏状态(5)) {
      const effect = clearConduct(s, true);
      return { ...effect, states: [{ name: 永生待用 }, { name: 谢幕待用 }] };
    }
    const index = 演奏状态集.indexOf(name);
    if (index !== -1 && conducting(s)) return { states: [{ name: 演奏状态(index + 1), seconds: 4 }] };
  },
  modifiers(a, s) {
    const result: Modifier[] = [];
    if (s.passives.has(八重奏))
      result.push({ source: 八重奏, stat: 'critDamage', value: value(s, 余响) * 0.025 + value(s, 溢出) * 0.01 });
    if (conducting(s)) {
      result.push({ source: 指挥, stat: 'attackPercent', value: 1.2 });
      if (s.sequence >= 6)
        result.push(
          s.active
            ? { source: '深夜，走出安息与终结', stat: 'havocBonus', value: 0.6 }
            : { source: '深夜，走出安息与终结', stat: 'independentMultiplier', value: 1.4 },
        );
    }
    if (s.sequence >= 3 && a.damageType === 'echo')
      result.push({ source: '匕首，消弭妄想的力量', stat: 'echoAmplification', value: 0.8 });
    return result;
  },
  transfer: [
    { source: 延奏, stat: 'havocAmplification', value: 0.2, seconds: 14, untilSwap: true },
    { source: 延奏, stat: 'amplification', damageType: 'heavy', value: 0.25, seconds: 14, untilSwap: true },
  ],
};
