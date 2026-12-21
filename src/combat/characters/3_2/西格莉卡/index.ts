import type { Action, CharacterModel, Modifier, State } from '../../../engine/model.ts';
import type { FollowUp, Support } from '../../../engine/support.ts';
import { hitEnergy } from './data.ts';

const 复现 = '语义复现';
const 共鸣 = '语义共鸣';
const 祝福 = '语义的祝福';
const 声骸记录 = '语义的祝福·';
const 日灵记录 = '日灵能量·';
const 句点 = '句点';
const 日灵 = '日灵能量';
const 符文 = '符文';
const 天赋 = '天赋？';
const 凝语 = '凝语';
const 回声 = '回声';
const 专注 = '专注';
const 解读 = '解读';
const 空中 = '西格莉卡空中';
const 反击 = '西格莉卡闪避反击待用';
const 非战斗 = '非战斗状态';
const 专注等待 = '西格莉卡非战斗满4秒';
const 天赋等待 = '西格莉卡非战斗满30秒';
const 入战 = '进入战斗';
const 离战 = '脱离战斗';
const 普攻 = ['普攻第1段', '普攻第2段', '普攻第3段', '普攻第4段'];
const 连段 = 普攻.slice(1).map(name => `西格莉卡${name}待用`);
const 明悟 = '普攻·明悟';
const 重击 = '重击';
const 下落 = '空中攻击';
const 空重 = '空中攻击·长按';
const 地反 = '闪避反击';
const 解读反 = '闪避反击·解读';
const 空反 = '空中闪避反击';
const 战技 = '嘭嘭！';
const 大战技 = '大嘭嘭！';
const 日灵战技 = '日灵帮帮忙';
const 符语 = '重击·符语本源';
const 终结 = '我即语义';
const 解放 = '如那期望般！';
const 变奏 = '昭日的语源';
const 延奏 = '在这一瞬间';
const 四链 = '失去着，收获着';
const 六链 = '语义点亮，光芒升起';
const 符语待命 = '符语追加待命';
const 追加类型 = ['符语链刃', '符语爆破', '符语日灵'] as const;
const 追加消耗 = '符语追加已耗日灵能量';

type Rune = '期望' | '答问';
const 符文位置 = [1, 2].flatMap(i => (['期望', '答问'] as const).map(rune => `符文${i}·${rune}`));
const state = (name: string, seconds?: number) => ({ name, seconds });
const gain = (resource: string, amount: number) => ({ resource, amount });
const value = (s: State, resource: string) => s.resources[resource].value;
const has = (s: State, name: string) => s.states.has(name);
const clear = (s: State, resource: string) => gain(resource, value(s, resource));
const repeat = (id: number, count: number) => Array<number>(count).fill(id);

function attack(
  id: string,
  input: Action['input'],
  node: number,
  damageType: NonNullable<Action['damageType']>,
  hits: number[],
) {
  return { id, input, node, damageType, hits };
}

const 基本连段 = [
  [1412001001],
  [1412002001, 1412002002],
  [1412003001, 1412003002, 1412003003],
  [1412004001, 1412004002, 1412004003, 1412004004],
].map((hits, i) => attack(普攻[i], 'basicAttack', 1, 'basic', hits));
const 强化招式 = [
  attack(明悟, 'basicAttack', 1, 'echo', [...repeat(1412005011, 3), 1412005012]),
  attack(解读反, 'basicAttack', 1, 'echo', [...repeat(1412005011, 3), 1412005012]),
  attack(大战技, 'resonanceSkill', 2, 'echo', [...repeat(1412101011, 4), 1412101012]),
  attack(日灵战技, 'resonanceSkill', 2, 'echo', [...repeat(1412102011, 3), 1412102012]),
];
const 取消来源 = new Map<string, string>();
const 取消招式 = 强化招式.slice(0, 1).flatMap(action =>
  Array.from({ length: action.hits.length }, (_, hits) => {
    const id = `${action.id}·${hits}击取消`;
    取消来源.set(id, action.id);
    return { ...action, id, hits: action.hits.slice(0, hits), explicitVariant: true };
  }),
);
const 后续符语 = `${符语}·追加待命`;
const actions: Action[] = [
  ...基本连段,
  ...强化招式.map(action => (action.id === 解读反 ? { ...action, counter: true } : action)),
  ...取消招式,
  { ...attack(重击, 'heavyAttack', 1, 'heavy', repeat(1412201001, 2)), staminaCost: 20 },
  { ...attack(下落, 'basicAttack', 1, 'basic', [1412501001]), staminaCost: 30 },
  { ...attack(空重, 'heavyAttack', 1, 'basic', [1412501001]), castInput: 'basicAttack', staminaCost: 30 },
  { ...attack(地反, 'basicAttack', 1, 'basic', [1412601001, 1412601002, 1412601003]), counter: true },
  { ...attack(空反, 'basicAttack', 1, 'basic', [1412603001]), staminaCost: 30, counter: true },
  {
    ...attack(战技, 'resonanceSkill', 2, 'resonanceSkill', [1412100001, 1412100002, 1412100003, 1412100004]),
    cooldown: 战技,
    cooldownSeconds: 10,
  },
  attack(符语, 'heavyAttack', 7, 'echo', [1412202001]),
  { ...attack(后续符语, 'heavyAttack', 7, 'echo', [1412202001]), explicitVariant: true },
  {
    ...attack(终结, 'resonanceSkill', 7, 'echo', [1412104011, 1412104012]),
    explicitVariant: true,
    circuitCast: true,
    cost: gain(句点, 100),
    cooldown: 终结,
    cooldownSeconds: 25,
  },
  {
    ...attack(解放, 'liberation', 3, 'echo', [1412301011]),
    cost: gain('resonance', 125),
    cooldown: 解放,
    cooldownSeconds: 25,
  },
  { ...attack(变奏, 'intro', 6, 'intro', [1412401001]), swap: 'in' },
  {
    id: 延奏,
    input: 'swapOut',
    swap: 'out',
    handover: true,
    explicitVariant: true,
    hits: [],
    outro: { node: 8, count: 1, attackMultiplier: 7.95, damageId: 1412402001 },
  },
  { id: '切入', input: 'swapIn', swap: 'in', hits: [] },
  { id: '切出', input: 'swapOut', swap: 'out', hits: [] },
  { id: '起跳', input: 'jump', hits: [] },
  { id: '落地', input: 'land', hits: [] },
  { id: '闪避', input: 'dodge', hits: [] },
  ...[离战, 入战].map(id => ({
    id,
    input: 'basicAttack' as const,
    hits: [] as const,
    explicitVariant: true,
    preparation: true,
  })),
];

function runes(s: State): Rune[] {
  return [1, 2].flatMap(i => {
    const rune = (['期望', '答问'] as const).find(type => has(s, `符文${i}·${type}`));
    return rune ? [rune] : [];
  });
}

function addRune(s: State, rune: Rune): Support {
  if (value(s, 句点) === 100) return {};
  const extra = has(s, 回声) ? 回声 : has(s, 专注) ? 专注 : undefined;
  const current = runes(s);
  const incoming = [rune];
  if (extra === 回声) incoming.push(rune);
  if (extra === 专注) incoming.push(rune === '期望' ? '答问' : '期望');
  const retained = [...current, ...incoming].slice(-2);
  const markers = retained.map((kind, i) => `符文${i + 1}·${kind}`);
  return {
    removeStates: [...符文位置.filter(name => !markers.includes(name)), ...(extra ? [extra] : [])],
    gains: [gain(符文, incoming.length)],
    states: markers.filter(name => !has(s, name)).map(name => state(name)),
  };
}

function echoCast(name: string, s: State): Support {
  const semantic = 声骸记录 + name;
  const solar = 日灵记录 + name;
  const blessing = value(s, 祝福);
  const blessingProc = s.passives.has(共鸣) && blessing < 6 && !has(s, semantic);
  const solarProc = !has(s, solar);
  const coagulated = value(s, 凝语);
  const buffs: NonNullable<Support['buffs']>[number][] = [];
  if (blessingProc) {
    const value = (blessing + 1) * 0.03;
    buffs.push(
      { source: 祝福, stat: 'aeroBonus', value, scope: 'active', untilState: 祝福 },
      { source: 祝福, stat: 'echoBonus', value, scope: 'active', untilState: 祝福 },
    );
  }
  if (s.sequence >= 4) buffs.push({ source: 四链, stat: 'attackPercent', value: 0.2, scope: 'team', seconds: 20 });
  return {
    buffs,
    gains: [...(blessingProc ? [gain(祝福, 1)] : []), ...(solarProc ? [gain(日灵, 10)] : [])],
    costs: coagulated ? [gain(凝语, 1)] : [],
    states: [...(blessingProc ? [state(祝福), state(semantic)] : []), ...(solarProc ? [state(solar)] : [])],
    removeStates: coagulated === 1 ? [凝语] : [],
  };
}

function basic(s: State) {
  if (has(s, 空中)) return has(s, 反击) ? 空反 : 下落;
  if (has(s, 反击)) return has(s, 解读) ? 解读反 : 地反;
  if (has(s, 解读)) return 明悟;
  const next = 连段.findIndex(name => has(s, name));
  return 普攻[next >= 0 ? next + 1 : Number(value(s, 句点) >= 50)];
}

function runeHits(index: number, energized: boolean) {
  const alt = energized ? 10 : 0;
  switch (index) {
    case 0:
      return [...repeat(1412202711 + alt, 4), ...repeat(1412202712 + alt, 3)];
    case 1:
      return [1412202811 + alt, 1412202812 + alt, 1412202813 + alt];
    default:
      return [1412202911 + alt, ...repeat(1412202912 + alt, 4), 1412202913 + alt];
  }
}

function talentModifiers(s: State, talent: number): Modifier[] {
  if (!talent) return [];
  return s.sequence >= 6
    ? [
        { source: 天赋, stat: 'amplification', value: talent * 0.3 },
        { source: 六链, stat: 'amplification', value: talent * 0.15 },
        { source: 六链, stat: 'defenseIgnore', value: talent * 0.075 },
      ]
    : [{ source: 天赋, stat: 'amplification', value: talent * 0.3 }];
}

function runeFollowUps(s: State, kind: number, spent: number): FollowUp[] {
  const modifiers = talentModifiers(s, value(s, 天赋));
  if (spent > 0 && spent < 30) modifiers.push({ source: 日灵, stat: 'amplification', value: (spent / 10) * 0.15 });
  return runeHits(kind, spent >= 30).map(damageId => ({
    source: 追加类型[kind],
    damageId,
    node: 7,
    damageType: 'echo',
    hitEnergy: true,
    modifiers,
  }));
}

const ownStates = [
  ...连段,
  ...符文位置,
  解读,
  回声,
  专注,
  空中,
  反击,
  非战斗,
  专注等待,
  天赋等待,
  凝语,
  符语待命,
  ...追加类型,
];
function onCombatState(inCombat: boolean, s: State) {
  if (inCombat !== s.states.has(非战斗)) return;
  return inCombat
    ? { removeStates: [非战斗, 专注等待, 天赋等待] }
    : {
        states: [
          state(非战斗),
          ...(s.sequence >= 2 ? [state(专注等待, 4)] : []),
          ...(s.sequence >= 3 ? [state(天赋等待, 30)] : []),
        ],
      };
}

export const sigrika: CharacterModel = {
  onCombatState,
  id: 1412,
  version: '1',
  dataVersion: '3.8',
  actions,
  hitEnergy,
  modeledSequences: [0, 1, 2, 3, 4, 5, 6],
  resources: { resonance: 125, [符文]: 2, [句点]: 100, [日灵]: 60, [天赋]: 2, [凝语]: 2, [祝福]: 6, [追加消耗]: 30 },
  passives: [复现, 共鸣],
  passiveCooldowns: [],
  tuning: { baseBoost: 0 },
  resourceMax(name, sequence) {
    if (name === 天赋) return sequence >= 3 ? 4 : 2;
    if (name === 凝语) return sequence >= 1 ? 3 : 2;
  },
  derivedStates: [...符文位置, 祝福, 符语待命, ...追加类型, 非战斗],
  isDerivedState: name => name.startsWith(声骸记录) || name.startsWith(日灵记录),
  airborne: s => has(s, 空中),
  validInitialState(s) {
    return (
      [...s.states].every(name => ownStates.includes(name)) &&
      [0, 50, 100].includes(value(s, 句点)) &&
      [符文, 日灵, 天赋, 凝语, 追加消耗].every(name => Number.isInteger(value(s, name))) &&
      runes(s).length === value(s, 符文) &&
      符文位置.filter(name => has(s, name)).length === value(s, 符文) &&
      (value(s, 符文) === 0 || 符文位置.slice(0, 2).some(name => has(s, name))) &&
      (value(s, 句点) < 100 || value(s, 符文) === 0) &&
      value(s, 祝福) === 0 &&
      has(s, 凝语) === value(s, 凝语) > 0 &&
      [0, 10, 20, 30, 40, 50, 60].includes(value(s, 日灵)) &&
      [0, 10, 20, 30].includes(value(s, 追加消耗)) &&
      (has(s, 符语待命)
        ? 追加类型.filter(name => has(s, name)).length === 1
        : !追加类型.some(name => has(s, name)) && !value(s, 追加消耗)) &&
      (!has(s, 回声) || s.passives.has(复现)) &&
      (!has(s, 专注等待) || (s.sequence >= 2 && has(s, 非战斗))) &&
      (!has(s, 天赋等待) || (s.sequence >= 3 && has(s, 非战斗))) &&
      连段.filter(name => has(s, name)).length <= 1 &&
      (!has(s, 解读) || !连段.some(name => has(s, name))) &&
      (s.active || (![解读, 空中, 反击, ...连段].some(name => has(s, name)) && (s.sequence >= 3 || !value(s, 天赋))))
    );
  },
  resolve(s) {
    return {
      basicAttack: basic(s),
      heavyAttack: has(s, 空中) ? 空重 : value(s, 符文) === 2 ? 符语 : 重击,
      resonanceSkill: !has(s, 空中) && has(s, 解读) ? (value(s, 句点) < 50 ? 大战技 : 日灵战技) : 战技,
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
    if (id === 终结 && value(s, 句点) < 100)
      return { type: 'insufficient_resource', resource: 句点, current: value(s, 句点), required: 100 };
    if (has(s, 空中) && [战技, 解放, 终结, 符语, 后续符语, '起跳'].includes(id)) return { type: 'airborne' };
    if (id === '落地' && !has(s, 空中)) return { type: 'grounded' };
    if ([符语, 后续符语].includes(id) && value(s, 符文) < 2)
      return { type: 'insufficient_resource', resource: 符文, current: value(s, 符文), required: 2 };
    if ([符语, 后续符语].includes(id) && has(s, 符语待命)) return { type: 'pending_state', state: 符语待命 };
    const original = 取消来源.get(id);
    if (original && basic(s) !== original) return { type: 'replaced', by: basic(s) };
    if ((id === 入战 && !has(s, 非战斗)) || (id === 离战 && has(s, 非战斗))) return { type: 'not_applicable' };
  },
  adjustAction(a, s) {
    if (!a.damageType) return a;
    if (s.sequence >= 1 && 强化招式.some(action => action.id === (取消来源.get(a.id) ?? a.id)))
      return { ...a, hits: a.hits.map(id => id + 10) };
    if (s.sequence >= 2 && a.id === 终结) return { ...a, hits: [1412104021, 1412104022] };
    if (s.sequence >= 5 && a.id === 解放) return { ...a, hits: [1412301021] };
    return a;
  },
  modifiers(a, s) {
    const mods: Modifier[] = [];
    if (s.sequence >= 6) mods.push({ source: 六链, stat: 'independentMultiplier', value: 1.3 });
    if ('id' in a && a.id === 终结) mods.push(...talentModifiers(s, value(s, 天赋)));
    if (s.passives.has(共鸣)) {
      if (value(s, 祝福) === 6) {
        mods.push({ source: 祝福, stat: 'aeroBonus', value: 0.3 });
        if (a.damageType === 'echo') mods.push({ source: 祝福, stat: 'echoBonus', value: 0.3 });
      }
      const bonus = Math.min(0.5, Math.max(0, ((s.energyRegen ?? 1) - 1.25) * 2));
      if (bonus && a.damageType === 'echo') mods.push({ source: 共鸣, stat: 'echoBonus', value: bonus });
    }
    return mods;
  },
  onCast(a, s) {
    if (a.swap === 'out')
      return {
        removeStates: [
          解读,
          空中,
          反击,
          ...连段,
          ...(a.handover ? [...s.states].filter(name => name.startsWith(日灵记录)) : []),
        ],
        costs: s.sequence < 3 && value(s, 天赋) ? [clear(s, 天赋)] : [],
        ...(a.handover && {
          gains: [gain(凝语, s.resources[凝语].max)],
          states: [state(凝语, 30)],
        }),
      };
    if (a.id === 入战 || a.id === 离战) return onCombatState(a.id === 入战, s) ?? {};
    const removeStates = a.damageType ? [非战斗, 专注等待, 天赋等待] : [];
    if (a.id === 变奏)
      return {
        removeStates: [...removeStates, ...连段],
        states: [state(连段[0]), ...(s.passives.has(复现) ? [state(回声, 20)] : [])],
      };
    if (a.id === 解放) return { removeStates, states: [state(专注, 20)] };
    if (a.id === 普攻[3]) return { removeStates: [...removeStates, ...连段], states: [state(解读, 5)] };
    if ([符语, 后续符语].includes(a.id)) {
      const kind = runes(s).filter(rune => rune === '答问').length;
      const spent = Math.min(30, value(s, 日灵));
      return {
        removeStates: [...removeStates, ...符文位置, ...连段],
        costs: [clear(s, 符文), gain(日灵, spent)],
        gains: [gain(句点, 50), gain(追加消耗, spent), ...(spent === 30 ? [gain(天赋, 1)] : [])],
        states: [state(符语待命), state(追加类型[kind])],
      };
    }
    if (强化招式.some(action => action.id === (取消来源.get(a.id) ?? a.id)))
      return { removeStates: [...removeStates, 解读, 反击, ...连段] };
    return { removeStates };
  },
  onHit(a, s, index) {
    if (index !== 0) return {};
    if ([明悟, 解读反].includes(取消来源.get(a.id) ?? a.id)) return addRune(s, '期望');
    if ([大战技, 日灵战技].includes(a.id)) return addRune(s, '答问');
    return {};
  },
  onComplete(a, s) {
    return a.id === 符语
      ? runeFollowUps(
          s,
          追加类型.findIndex(name => has(s, name)),
          value(s, 追加消耗),
        )
      : [];
  },
  onFinish(a, s) {
    if (a.id === 符语) return { removeStates: [符语待命, ...追加类型], costs: [clear(s, 追加消耗)] };
    if (a.id === 终结) return { removeStates: [...连段], costs: s.sequence < 3 ? [clear(s, 天赋)] : [] };
    const stage = 普攻.indexOf(a.id);
    if (stage >= 0 && stage < 3) return { removeStates: [...连段, 反击], states: [state(连段[stage])] };
    if (a.id === 战技) return { removeStates: [...连段, 反击], states: [state(连段[1])] };
    if (a.id === 地反) return { removeStates: [...连段, 反击], states: [state(连段[2])] };
    if ([重击, 下落, 空重, 空反].includes(a.id))
      return {
        removeStates: [...连段, 空中, 反击],
        states: [state(连段[0])],
      };
    if (a.id === '起跳') return { removeStates: [...连段, 反击], states: [state(空中)] };
    if (a.id === '落地') return { removeStates: [...连段, 空中, 反击] };
    if (a.id === '闪避') return { removeStates: [...连段, 反击] };
    return {};
  },
  onEchoCast(s, cast) {
    return echoCast(cast.action, s);
  },
  onAllyCast(cast, s) {
    if (cast.echoCast) return echoCast(cast.action, s);
  },
  onDodgeSuccess: () => ({ removeStates: 连段, states: [state(反击)] }),
  onHitReaction(reaction) {
    if (reaction === 'knockup') return { removeStates: [...连段, 反击], states: [state(空中)] };
    if (reaction === 'interrupted') return { removeStates: [...连段, 反击] };
  },
  onExpiryEffect(name, s) {
    if (name === 凝语) return { costs: [clear(s, 凝语)] };
    if (name === 专注等待 && has(s, 非战斗)) return { states: [state(专注, 20), state(专注等待, 4)] };
    if (name === 天赋等待 && has(s, 非战斗)) return { costs: [clear(s, 天赋)], states: [state(天赋等待, 30)] };
  },
  delayedAttack: {
    state: 符语待命,
    tick(s) {
      if (!has(s, 符语待命)) return;
      return {
        hits: runeFollowUps(
          s,
          追加类型.findIndex(name => has(s, name)),
          value(s, 追加消耗),
        ),
        effect: { removeStates: [符语待命, ...追加类型], costs: [clear(s, 追加消耗)] },
      };
    },
  },
};
