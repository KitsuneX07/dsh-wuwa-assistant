// Character-mechanism catalog: reusable verified rules plus explicitly inert candidates.
//
// Each definition is a serializable statement of one real in-game mechanism or an evidence-backed
// hypothesis that remains a candidate. Its source quote and refs point to Nanoka 3.8 zh; parameter
// ranges bound player declarations, and operations use only the vocabulary in `shared/combat/mechanics.ts`.
//
// Sanhua 1102 and Augusta 1306 are the two end-to-end adaptations. The source data was read from
// the local `wuwa.sqlite` cache (Nanoka 3.8 zh, captured 2026-12-13); the damage ids quoted here are
// the ones used by test/combat-mechanics.test.ts.

import type { MechanismDefinition } from '../../shared/combat/contracts.ts';

const NANOKA = { kind: 'nanoka' as const, version: '3.8', lang: 'zh', fetchedAt: '2026-12-13' };

/** 散华：共鸣链 5 把“冰绽”后半段（共鸣技能类型）的暴击伤害提高 100%。 */
const SANHUA_CHAIN5_ICE_BURST_CRIT: MechanismDefinition = {
  id: 'sanhua.chain5.ice-burst-crit-damage',
  version: '1.0.0',
  name: '冰绽暴击伤害提升',
  aliases: ['冰绽暴伤', '净雪之华', '共鸣链5', '五链', '无明心音冰绽'],
  kind: 'resonance-chain',
  characterIds: [1102],
  characterNames: ['散华'],
  requiresChain: 5,
  scope: {
    characterIds: [1102],
    skillTypes: ['共鸣回路'],
    skillNames: ['无明心音'],
    damageTypes: ['skill'],
    damageIds: ['1102030010', '1102020003', '1102040003'],
  },
  parameters: [],
  operations: [
    {
      id: 'ice-burst-crit-dmg',
      kind: 'damageEffect',
      effectKind: 'critDamageBonus',
      amount: { formula: 'constant', value: 100 },
    },
  ],
  family: 'sanhua.ice-burst-crit',
  source: { ...NANOKA, ref: 'character/1102' },
  evidence: {
    quote: '共鸣回路冰绽的暴击伤害提升{0}。即使没有成功引爆，【冰棘】、【冰棱】、【冰川】也会在消失时直接爆炸。',
    refs: ['chains.5', 'skill.damage/1102030010', 'skill.damage/1102020003', 'skill.damage/1102040003'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-13',
  },
  assumptions: ['只作用于共鸣回路“无明心音”中类型为共鸣技能的冰绽条目；同技能的重击条目不吃该效果。'],
  verification: 'verified',
  notes: '该效果提高暴击伤害；算例 C 的 4812/4642 差异来自类型加成且关闭暴击。',
};

/** 散华：共鸣链 4 的下一次重击爆裂伤害提升；具体乘区尚未证实，保留为候选。 */
const SANHUA_CHAIN4_BURST_MULTIPLIER: MechanismDefinition = {
  id: 'sanhua.chain4.burst-multiplier',
  version: '1.0.0',
  name: '焦瞑冻土后重击爆裂伤害提升（待判定）',
  aliases: ['剑修五蕴', '共鸣链4', '四链', '爆裂倍率'],
  kind: 'resonance-chain',
  characterIds: [1102],
  characterNames: ['散华'],
  requiresChain: 4,
  requiresConditions: ['sanhua:liberation-cast-within-5s'],
  scope: {
    characterIds: [1102],
    skillNames: ['无明心音'],
    damageIds: ['1102011001'],
  },
  entrySelection: 'single-when-ambiguous',
  parameters: [],
  operations: [
    {
      id: 'burst-multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 120 },
    },
  ],
  family: 'sanhua.burst-multiplier',
  source: { ...NANOKA, fetchedAt: '2026-12-11T07:53:41.100Z', ref: 'character/1102' },
  evidence: {
    quote: '施放共鸣解放焦瞑冻土时，回复{0}点共鸣能量。并且{1}秒内的下次重击爆裂伤害提升{2}。',
    refs: ['chains.4', 'skill.damage/1102011001'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-11T07:53:41.100Z',
  },
  assumptions: [
    '需玩家声明“已施放共鸣解放且该次重击爆裂在 5 秒内”；规则不推导覆盖率。',
    '“伤害提升”没有说明按倍率区、伤害加成区或其他乘区结算；multiplierBoost 仅为候选解释，须查可靠公式证据后复核。',
  ],
  verification: 'candidate',
  notes: '伤害条目 multiplier 仅证明基础倍率，不证明此增益进入 multiplierBoost 区；候选不会自动结算。',
};

/** 散华：共鸣链 6 引爆冰棱/冰川后队伍攻击 +10%，持续 20 秒，可叠 2 层。 */
const SANHUA_CHAIN6_TEAM_ATK: MechanismDefinition = {
  id: 'sanhua.chain6.team-atk',
  version: '1.0.0',
  name: '曙色天光队伍攻击提升',
  aliases: ['曙色天光', '共鸣链6', '六链', '队伍攻击'],
  kind: 'resonance-chain',
  characterIds: [1102],
  characterNames: ['散华'],
  requiresChain: 6,
  requiresConditions: ['sanhua:ice-detonated'],
  scope: {
    team: true,
  },
  parameters: [
    {
      id: 'stacks',
      name: '层数',
      aliases: ['叠加层数', '当前层数'],
      unit: 'count',
      min: 0,
      max: 2,
      integer: true,
      default: 2,
      source: 'player',
      description: '引爆冰棱或冰川后获得的层数；最多 2 层。',
    },
  ],
  operations: [
    {
      id: 'team-atk',
      kind: 'statModifier',
      stat: 'atkPct',
      amount: { formula: 'perStack', perStack: 10, parameter: 'stacks' },
    },
  ],
  family: 'sanhua.team-atk',
  source: { ...NANOKA, ref: 'character/1102' },
  evidence: {
    quote: '引爆【冰棱】或【冰川】后，队伍中的角色攻击提升{0}，持续{1}秒，可叠加{2}层。',
    refs: ['chains.6'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-13',
  },
  assumptions: ['持续时间 20 秒不单独建模；需玩家声明层数与覆盖。'],
  verification: 'verified',
};

/** 奥古斯塔：以众愿为冕每层使导电伤害加成 +15%，共鸣链 1 后上限 2 层。 */
const AUGUSTA_CROWN_ELECTRO_BONUS: MechanismDefinition = {
  id: 'augusta.crown.electro-bonus',
  version: '1.0.0',
  name: '以众愿为冕导电伤害加成',
  aliases: ['以众愿为冕', '王冠', '满层', '导电加伤', '共鸣链1'],
  kind: 'outro-skill',
  characterIds: [1306],
  characterNames: ['奥古斯塔'],
  requiresChain: 1,
  requiresConditions: ['augusta:crown-active'],
  scope: {
    characterIds: [1306],
    elements: ['导电'],
  },
  parameters: [
    {
      id: 'stacks',
      name: '层数',
      aliases: ['以众愿为冕层数', '当前层数'],
      sharedKey: 'augusta.crown.stacks',
      unit: 'count',
      min: 0,
      max: 2,
      integer: true,
      default: 2,
      source: 'player',
      description: '以众愿为冕的当前层数。共鸣链 1/2 时上限 2 层；共鸣链 6 的上限 4 层需要单独版本的规则。',
    },
  ],
  operations: [
    {
      id: 'electro-bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'perStack', perStack: 15, parameter: 'stacks' },
    },
  ],
  family: 'augusta.crown-electro',
  source: { ...NANOKA, ref: 'character/1306' },
  evidence: {
    quote:
      '【以众愿为冕】每层使导电伤害加成提升{4}，上限为{5}层。共鸣解放·赫日威临·不朽者之肃结束时，清除自身全部的【以众愿为冕】。',
    refs: ['skill_trees.8.skill.desc', 'chains.1'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-13',
  },
  assumptions: [
    '满层按共鸣链 1 解锁后的 2 层上限计算；共鸣链 6 的 4 层上限未进入本版本。',
    '层数由玩家或循环声明，不从战斗过程推导；离场清除条件需玩家声明覆盖。',
  ],
  verification: 'verified',
};

/** 奥古斯塔：共鸣链 2 每层以众愿为冕使暴击 +20%。 */
const AUGUSTA_CROWN_CRIT_PER_STACK: MechanismDefinition = {
  id: 'augusta.crown.crit-per-stack',
  version: '1.0.0',
  name: '以众愿为冕暴击提升',
  aliases: ['以众愿为冕暴击', '二链暴击', '共鸣链2暴击'],
  kind: 'resonance-chain',
  characterIds: [1306],
  characterNames: ['奥古斯塔'],
  requiresChain: 2,
  requiresConditions: ['augusta:crown-active'],
  scope: {
    characterIds: [1306],
  },
  parameters: [
    {
      id: 'stacks',
      name: '层数',
      aliases: ['以众愿为冕层数', '当前层数'],
      sharedKey: 'augusta.crown.stacks',
      unit: 'count',
      min: 0,
      max: 2,
      integer: true,
      default: 2,
      source: 'player',
      description: '与导电加伤共用同一个以众愿为冕层数。',
    },
  ],
  operations: [
    {
      id: 'crit-per-stack',
      kind: 'statModifier',
      stat: 'critRate',
      amount: { formula: 'perStack', perStack: 20, parameter: 'stacks' },
    },
  ],
  family: 'augusta.crown-crit',
  source: { ...NANOKA, ref: 'character/1306' },
  evidence: {
    quote: '【以众愿为冕】获得额外效果：每层使暴击提升{0}。',
    refs: ['chains.2'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-13',
  },
  assumptions: ['与导电加伤规则共用同一个玩家声明层数，不可分开配置。'],
  verification: 'verified',
};

/** 奥古斯塔：共鸣链 2 暴击超过 100% 后，每 1% 溢出转 2% 暴击伤害，最多 +100%。 */
const AUGUSTA_CHAIN2_CRIT_CONVERSION: MechanismDefinition = {
  id: 'augusta.chain2.crit-overflow-to-crit-damage',
  version: '1.0.0',
  name: '暴击溢出转暴击伤害',
  aliases: ['暴击转暴伤', '二链转化', '暴击溢出', '共鸣链2'],
  kind: 'resonance-chain',
  characterIds: [1306],
  characterNames: ['奥古斯塔'],
  requiresChain: 2,
  scope: {
    characterIds: [1306],
  },
  parameters: [
    {
      id: 'critDamageGain',
      name: '转化获得的暴击伤害',
      aliases: ['暴伤转化量', '溢出转化'],
      unit: 'percent',
      min: 0,
      max: 100,
      default: 0,
      source: 'derived',
      derivedFrom: '当前暴击率',
      description: '由有效暴击率超过 100% 的部分按每点 2% 推导，最多 100%。',
    },
  ],
  operations: [
    {
      id: 'crit-overflow',
      kind: 'attributeConversion',
      fromStat: 'critRate',
      toStat: 'critDmg',
      threshold: 100,
      perPoint: 2,
      cap: 100,
    },
  ],
  family: 'augusta.crit-conversion',
  source: { ...NANOKA, ref: 'character/1306' },
  evidence: {
    quote: '奥古斯塔暴击高于{1}时，每多出{2}暴击，奥古斯塔暴击伤害提升{3}，最高可提升{4}暴击伤害。',
    refs: ['chains.2'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-13',
  },
  assumptions: [
    '按百分点线性折算，未验证游戏内是否向下取整。',
    '暴击率取叠层后的有效值，再与 100% 比较；结算时暴击率仍按 0–100% 裁剪用于期望。',
  ],
  verification: 'verified',
};

/** 卡卡罗：共鸣链 2 施放变奏技能后，共鸣技能伤害加成 +30%，持续 15 秒。 */
const CALCHARO_CHAIN2_SKILL_BONUS: MechanismDefinition = {
  id: 'calcharo.chain2.resonance-skill-bonus',
  version: '1.0.0',
  name: '零和博弈共鸣技能加成',
  aliases: ['零和博弈', '二链', '共鸣技能加成', '变奏后加成'],
  kind: 'resonance-chain',
  characterIds: [1301],
  characterNames: ['卡卡罗'],
  requiresChain: 2,
  requiresConditions: ['calcharo:intro-cast'],
  scope: {
    characterIds: [1301],
    damageTypes: ['skill'],
  },
  parameters: [],
  operations: [
    {
      id: 'resonance-skill-bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'constant', value: 30 },
    },
  ],
  family: 'calcharo.chain2.skill-bonus',
  source: { ...NANOKA, ref: 'character/1301' },
  evidence: {
    quote: '施放变奏技能全境通缉或变奏技能「必要的手段」后，共鸣技能伤害加成提升{0}，持续{1}秒。',
    refs: ['chains.2', 'skill.damage/1301011001', 'skill.damage/1301011005'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-13',
  },
  assumptions: ['由玩家声明变奏技能已施放且命中仍在 15 秒覆盖内；不推导操作时间或覆盖率。'],
  verification: 'verified',
};

/** 奥古斯塔：共鸣链 6 的“上限 4 层”超出本规则版本，留作待扩展而非静默放宽。 */
const AUGUSTA_CHAIN6_CROWN_CAP: MechanismDefinition = {
  id: 'augusta.chain6.crown-cap-four',
  version: '1.0.0',
  name: '以众愿为冕上限提升至四层（未支持）',
  aliases: ['六链上限', '四层王冠', '共鸣链6'],
  kind: 'resonance-chain',
  characterIds: [1306],
  characterNames: ['奥古斯塔'],
  requiresChain: 6,
  scope: { characterIds: [1306] },
  parameters: [],
  operations: [],
  family: 'augusta.crown-cap',
  source: { ...NANOKA, ref: 'character/1306' },
  evidence: {
    quote: '【以众愿为冕】的上限提升至{0}层。',
    refs: ['chains.6'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-13',
  },
  assumptions: [],
  verification: 'rejected',
  unsupported: {
    reason: '层数上限是参数范围的一部分；放宽上限需要新版本的规则定义，不能在本版本上静默改 max。',
    clause: '【以众愿为冕】的上限提升至{0}层',
  },
};

const BASE_CATALOG: MechanismDefinition[] = [
  SANHUA_CHAIN5_ICE_BURST_CRIT,
  SANHUA_CHAIN4_BURST_MULTIPLIER,
  SANHUA_CHAIN6_TEAM_ATK,
  AUGUSTA_CROWN_ELECTRO_BONUS,
  AUGUSTA_CROWN_CRIT_PER_STACK,
  AUGUSTA_CHAIN2_CRIT_CONVERSION,
  AUGUSTA_CHAIN6_CROWN_CAP,
  CALCHARO_CHAIN2_SKILL_BONUS,
];

/** 清宵：心识锁定按层加深指定技能的伤害；前 7 层每层额外 5%。 */
const QINGXIAO_HEART_LOCK_DEEPEN: MechanismDefinition = {
  id: 'qingxiao.heart-lock.deepen',
  version: '1.0.0',
  name: '心识锁定伤害加深',
  aliases: ['心识锁定', '锁定加深', '无相心剑'],
  kind: 'resonance-circuit',
  characterIds: [1413],
  characterNames: ['清宵'],
  requiresChain: 0,
  scope: {
    characterIds: [1413],
    skillNames: ['重击·弦剑', '普攻·昙体仙身', '闪避反击·昙体仙身', '重击·天钧荡煞·昙体仙身', '共鸣解放'],
  },
  parameters: [
    {
      id: 'layers',
      name: '心识锁定层数',
      unit: 'count',
      min: 0,
      max: 15,
      default: 0,
      source: 'player',
      description: '目标当前的心识锁定层数，上限 15。',
    },
    {
      id: 'first-seven',
      name: '前七层层数',
      unit: 'count',
      min: 0,
      max: 7,
      default: 0,
      source: 'player',
      description: '取 min(心识锁定层数, 7)，由调用方按层数设置。',
    },
  ],
  operations: [
    {
      id: 'per-layer',
      kind: 'damageEffect',
      effectKind: 'damageAmplify',
      amount: { formula: 'perStack', perStack: 2, parameter: 'layers' },
    },
    {
      id: 'first-seven',
      kind: 'damageEffect',
      effectKind: 'damageAmplify',
      amount: { formula: 'perStack', perStack: 5, parameter: 'first-seven' },
    },
  ],
  family: 'qingxiao.heart-lock',
  source: { ...NANOKA, ref: 'character/1413' },
  evidence: {
    quote:
      '目标每拥有1层心识锁定，受到清宵以下技能伤害加深{3}，前{4}层每层额外加深{5}。·重击·弦剑、普攻·昙体仙身、闪避反击·昙体仙身、重击·天钧荡煞·昙体仙身、共鸣解放·天光云影沧澜兴。',
    refs: ['skill_trees.7', 'skill.damage/1413110001', 'skill.damage/1413050010'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-14',
  },
  assumptions: [
    '只作用于列举的五类技能；普攻·弦剑、空中攻击、浮声一刹不吃该加深。',
    '参数 first-seven 需由调用方设为 min(层数, 7)；内核不支持 min 运算。',
  ],
  verification: 'verified',
  notes: '{3}=2%，{4}=7，{5}=5%。',
};

/** 清宵：天钧荡煞解锁前，昙体普攻的伤害倍率提升 100%。 */
const QINGXIAO_ILLUSION_BASIC_MULTIPLIER: MechanismDefinition = {
  id: 'qingxiao.illusion-basic.multiplier',
  version: '1.0.0',
  name: '昙体普攻倍率提升',
  aliases: ['昙体仙身', '解锁前倍率'],
  kind: 'resonance-circuit',
  characterIds: [1413],
  characterNames: ['清宵'],
  requiresChain: 0,
  scope: {
    characterIds: [1413],
    skillNames: ['普攻·昙体仙身'],
  },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 100 },
    },
  ],
  family: 'qingxiao.illusion-basic',
  source: { ...NANOKA, ref: 'character/1413' },
  evidence: {
    quote:
      '普攻·昙体仙身 连续短按或按住普攻，进行最多4段的连续攻击，造成气动伤害。重击·天钧荡煞·昙体仙身解锁前，该技能伤害倍率提升{0}。',
    refs: ['skill_trees.7'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-14',
  },
  assumptions: ['只在天钧荡煞尚未解锁时成立；本方案的四段普攻都发生在解锁前。'],
  verification: 'verified',
  notes: '{0}=100%。',
};

/** 清宵：重击·弦剑后的下一次天钧荡煞倍率提升 100%。 */
const QINGXIAO_TIANJUN_EMPOWERED: MechanismDefinition = {
  id: 'qingxiao.tianjun.empowered',
  version: '1.0.0',
  name: '天钧荡煞强化倍率',
  aliases: ['天钧荡煞强化', '心识锁定强化'],
  kind: 'resonance-circuit',
  characterIds: [1413],
  characterNames: ['清宵'],
  requiresChain: 0,
  scope: {
    characterIds: [1413],
    skillNames: ['重击·天钧荡煞·昙体仙身'],
  },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 100 },
    },
  ],
  family: 'qingxiao.tianjun',
  source: { ...NANOKA, ref: 'character/1413' },
  evidence: {
    quote:
      '施放重击·弦剑时，对附近的目标附加{6}层心识锁定，使自身下一次重击·天钧荡煞·昙体仙身获得强化：伤害倍率提升{7}，对目标额外累积偏谐值。切换至其他角色提前结束重击·天钧荡煞·昙体仙身强化效果。',
    refs: ['skill_trees.7'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-14',
  },
  assumptions: ['重击·弦剑与天钧荡煞之间没有切换角色，强化成立。'],
  verification: 'verified',
  notes: '{7}=100%。',
};

/** 达妮娅：延奏让下一个登场角色全伤害加深，附加偏移后提升。 */
const DANIYA_OUTRO_ALL_DMG: MechanismDefinition = {
  id: 'daniya.outro.all-damage',
  version: '1.0.0',
  name: '未竟的谎言全伤害加深',
  aliases: ['延奏加深', '未竟的谎言', '谨此致访'],
  kind: 'outro-skill',
  characterIds: [1211],
  characterNames: ['达妮娅'],
  requiresChain: 0,
  scope: { team: true },
  parameters: [
    {
      id: 'enhanced',
      name: '附加偏移后',
      unit: 'count',
      min: 0,
      max: 1,
      default: 1,
      source: 'player',
      description: '1 表示受益角色在持续时间内附加了集谐·偏移，加深提升至 40%。',
    },
  ],
  operations: [
    {
      id: 'amplify',
      kind: 'damageEffect',
      effectKind: 'damageAmplify',
      amount: { formula: 'constantPlusPerStack', base: 15, perStack: 25, parameter: 'enhanced' },
    },
  ],
  family: 'daniya.outro',
  source: { ...NANOKA, ref: 'character/1211' },
  evidence: {
    quote:
      '处于共鸣模态·集谐时，下一个登场的角色全伤害加深{2}，持续{3}秒。效果持续期间，该角色附加【集谐·偏移】后，该全伤害加深效果提升至{4}。',
    refs: ['skill_trees.8'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-14',
  },
  assumptions: ['按受益角色在本轮内已附加偏移处理；未建模 16 秒窗口与跨轮残留。'],
  verification: 'verified',
  notes: '{2}=15%，{3}=16 秒，{4}=40%。',
};

/** 清宵：响应集谐·干涉，按层数 × 谐度破坏增幅点数提升最终伤害。 */
const QINGXIAO_TUNE_RESPONSE: MechanismDefinition = {
  id: 'qingxiao.tune-response.final-damage',
  version: '1.0.0',
  name: '干涉响应最终伤害',
  aliases: ['干涉响应', '集谐响应', '谐度破坏增幅'],
  kind: 'tune-break',
  characterIds: [1413],
  characterNames: ['清宵'],
  requiresChain: 0,
  scope: { characterIds: [1413] },
  parameters: [
    {
      id: 'layers',
      name: '干涉层数',
      unit: 'count',
      min: 0,
      max: 5,
      default: 2,
      source: 'player',
      description: '目标当前集谐·干涉层数。',
    },
    {
      id: 'points',
      name: '谐度破坏增幅',
      unit: 'points',
      min: 0,
      max: 60,
      default: 10,
      source: 'player',
      description: '清宵当前的谐度破坏增幅点数。',
    },
  ],
  operations: [
    {
      id: 'final',
      kind: 'damageEffect',
      effectKind: 'finalMultiplier',
      amount: { formula: 'product', coefficient: 0.12, parameters: ['layers', 'points'] },
    },
  ],
  family: 'qingxiao.tune-response',
  source: { ...NANOKA, ref: 'character/1413' },
  evidence: {
    quote:
      '响应【集谐·干涉】：目标每有一层【集谐·干涉】效果，清宵自身的每点谐度破坏增幅会使自身对该目标造成的最终伤害提升{0}。',
    refs: ['skill_trees.17'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-14',
  },
  assumptions: ['按声明层数与增幅点数结算，不建模偏谐值累积与干涉层数上限。'],
  verification: 'verified',
  notes: '{0}=0.12%。',
};

/** 达妮娅：与清宵同式的干涉响应。 */
const DANIYA_TUNE_RESPONSE: MechanismDefinition = {
  id: 'daniya.tune-response.final-damage',
  version: '1.0.0',
  name: '达妮娅干涉响应最终伤害',
  aliases: ['达妮娅干涉响应', '计时溃灭'],
  kind: 'tune-break',
  characterIds: [1211],
  characterNames: ['达妮娅'],
  requiresChain: 0,
  scope: { characterIds: [1211] },
  parameters: [
    {
      id: 'layers',
      name: '干涉层数',
      unit: 'count',
      min: 0,
      max: 5,
      default: 2,
      source: 'player',
      description: '目标当前集谐·干涉层数。',
    },
    {
      id: 'points',
      name: '谐度破坏增幅',
      unit: 'points',
      min: 0,
      max: 60,
      default: 10,
      source: 'player',
      description: '达妮娅当前的谐度破坏增幅点数。',
    },
  ],
  operations: [
    {
      id: 'final',
      kind: 'damageEffect',
      effectKind: 'finalMultiplier',
      amount: { formula: 'product', coefficient: 0.12, parameters: ['layers', 'points'] },
    },
  ],
  family: 'daniya.tune-response',
  source: { ...NANOKA, ref: 'character/1211' },
  evidence: {
    quote:
      '响应【集谐·干涉】：目标每有一层【集谐·干涉】效果，达妮娅自身的每点谐度破坏增幅会使自身对该目标造成的最终伤害提升{0}。',
    refs: ['skill_trees.17'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-14',
  },
  assumptions: ['按声明层数与增幅点数结算，不建模偏谐值累积。'],
  verification: 'verified',
  notes: '{0}=0.12%。',
};

/** 莫宁：目标处于干涉时，按共鸣效率超出 100% 的部分提升全队伤害，上限 40%。 */
const MONING_INTERFERENCE_MARK: MechanismDefinition = {
  id: 'moning.interference-mark.team-damage',
  version: '1.0.0',
  name: '干涉标记队伤提升',
  aliases: ['干涉标记', '质能等价', '观测标记'],
  kind: 'resonance-circuit',
  characterIds: [1209],
  characterNames: ['莫宁'],
  requiresChain: 0,
  scope: { team: true },
  parameters: [
    {
      id: 'energyRegen',
      name: '共鸣效率',
      unit: 'percent',
      min: 0,
      max: 300,
      default: 100,
      source: 'player',
      description: '莫宁当前的共鸣效率百分比。',
    },
  ],
  operations: [
    {
      id: 'team-damage',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'linearCap', offset: 100, perUnit: 0.25, parameter: 'energyRegen', cap: 40 },
    },
  ],
  family: 'moning.interference-mark',
  source: { ...NANOKA, ref: 'character/1209' },
  evidence: {
    quote:
      '若目标处于【震谐·干涉】或【集谐·干涉】状态，则附近队伍中所有角色对其造成的伤害提升：莫宁自身共鸣效率大于{7}时，每超过{8}的共鸣效率计算为{9}的伤害提升，上限{10}。',
    refs: ['skill_trees.7'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-14',
  },
  assumptions: ['目标处于集谐·干涉，且莫宁在编队中；按当前共鸣效率线性换算并封顶。'],
  verification: 'verified',
  notes: '{7}=100%，{8}=1%，{9}=0.25%，{10}=40%。',
};

export const MECHANISM_CATALOG: MechanismDefinition[] = [
  ...BASE_CATALOG,
  QINGXIAO_HEART_LOCK_DEEPEN,
  QINGXIAO_ILLUSION_BASIC_MULTIPLIER,
  QINGXIAO_TIANJUN_EMPOWERED,
  DANIYA_OUTRO_ALL_DMG,
  QINGXIAO_TUNE_RESPONSE,
  DANIYA_TUNE_RESPONSE,
  MONING_INTERFERENCE_MARK,
];
