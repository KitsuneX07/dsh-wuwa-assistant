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
  version: '2.0.0',
  name: '心识锁定伤害加深',
  aliases: ['心识锁定', '锁定加深', '无相心剑'],
  kind: 'resonance-circuit',
  characterIds: [1413],
  characterNames: ['清宵'],
  requiresChain: 0,
  // 五个技能对应 skill_trees 里的招式行；skill.damage 条目的父技能名是「化弦为剑」/「无相心剑」/
  // 「天光云影沧澜兴」，不是招式名，因此只能按冻结的 skill.damage ID 绑定。
  scope: {
    characterIds: [1413],
    damageIds: [
      // 重击·弦剑
      '1413070010',
      '1413070020',
      '1413070030',
      '1413070040',
      // 普攻·昙体仙身（四段基础条目）
      '1413080010',
      '1413080020',
      '1413080030',
      '1413081010',
      '1413081020',
      '1413082010',
      '1413082020',
      '1413083010',
      '1413083020',
      '1413083030',
      // 闪避反击·昙体仙身
      '14130120040',
      '14130120050',
      '14130120060',
      // 重击·天钧荡煞·昙体仙身
      '14130100010',
      '14130100020',
      '14130100030',
      // 共鸣解放·天光云影沧澜兴
      '1413014001',
      '1413014002',
      '1413014003',
    ],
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
      description: '目标当前的心识锁定层数，上限 15；前 7 层额外加成由同一层数换算。',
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
      amount: { formula: 'linearCap', offset: 0, perUnit: 5, parameter: 'layers', cap: 35 },
    },
  ],
  family: 'qingxiao.heart-lock',
  source: { ...NANOKA, ref: 'character/1413' },
  evidence: {
    quote:
      '目标每拥有1层心识锁定，受到清宵以下技能伤害加深{3}，前{4}层每层额外加深{5}。·重击·弦剑、普攻·昙体仙身、闪避反击·昙体仙身、重击·天钧荡煞·昙体仙身、共鸣解放·天光云影沧澜兴。',
    refs: [
      'skill_trees.5.skill.desc',
      'skill_trees.5.skill.param[0]',
      'skill_trees.5.skill.param[1]',
      'skill_trees.5.skill.param[2]',
      'skill_trees.7.skill.desc',
      'skill.damage/1413070010',
      'skill.damage/1413080010',
      'skill.damage/14130120040',
      'skill.damage/14130100010',
      'skill.damage/1413014001',
    ],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-14',
  },
  assumptions: [
    '只作用于列举的五类技能；普攻·弦剑、空中攻击、浮声一刹、变奏技能不吃该加深。',
    '层数由玩家声明且不推导；前 7 层额外加成由 linearCap 从同一层数换算，不能另设。',
    '绑定基础 skill.damage 条目；节点 7 的 2 倍变体（如 1413080011、14130100011）是同一招式已放大的条目，未纳入以免重复加成。',
  ],
  verification: 'verified',
  notes: '{3}=2%，{4}=7，{5}=5%；2.0.0 起 scope 改用 skill.damage ID，前七层额外加成由 linearCap 从同一层数换算。',
};

/** 清宵：天钧荡煞解锁前，昙体普攻的伤害倍率提升 100%。 */
const QINGXIAO_ILLUSION_BASIC_MULTIPLIER: MechanismDefinition = {
  id: 'qingxiao.illusion-basic.multiplier',
  version: '2.0.0',
  name: '昙体普攻倍率提升',
  aliases: ['昙体仙身', '解锁前倍率'],
  kind: 'resonance-circuit',
  characterIds: [1413],
  characterNames: ['清宵'],
  requiresChain: 0,
  // 「普攻·昙体仙身」是 skill_trees.7 里的招式行；条目父技能名是「无相心剑」，所以按冻结 ID 绑定。
  scope: {
    characterIds: [1413],
    elements: ['气动'],
    damageTypes: ['basic'],
    damageIds: [
      // 第一段 22.58% + 11.29%×2
      '1413080010',
      '1413080020',
      '1413080030',
      // 第二段 11.62%×5
      '1413081010',
      '1413081020',
      // 第三段 10.50%×3 + 15.75%×2
      '1413082010',
      '1413082020',
      // 第四段 9.10%×4 + 54.60%
      '1413083010',
      '1413083020',
      '1413083030',
    ],
  },
  entrySelection: 'explicit',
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
    refs: ['skill_trees.7.skill.desc', 'skill_trees.7.skill.param[0]', 'skill_trees.7.skill.level.24'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-14',
  },
  assumptions: [
    '只在重击·天钧荡煞·昙体仙身尚未解锁时适用；原文未说明这是技能等级解锁还是心剑意未满，证据不足，不自动推导。',
    '受益分段由玩家逐条声明；未选不计，不推定本次昙体阶段全部四段都被提升。',
    '绑定基础 skill.damage 条目；节点 7 的 2 倍条目（如 1413080011、1413081011）是同一招式已放大的变体，未纳入以免重复加成。',
  ],
  verification: 'verified',
  notes: '{0}=100%；2.0.0 起 scope 改用 skill.damage ID，1.0.0 的招式名永不命中真实条目。',
};

/** 清宵：重击·弦剑后的下一次天钧荡煞倍率提升 100%。 */
const QINGXIAO_TIANJUN_EMPOWERED: MechanismDefinition = {
  id: 'qingxiao.tianjun.empowered',
  version: '1.1.0',
  name: '天钧荡煞强化倍率',
  aliases: ['天钧荡煞强化', '心识锁定强化'],
  kind: 'resonance-circuit',
  characterIds: [1413],
  characterNames: ['清宵'],
  requiresChain: 0,
  scope: {
    characterIds: [1413],
    skillNames: ['无相心剑'],
    elements: ['气动'],
    damageTypes: ['heavy'],
    damageIds: ['14130100010', '14130100020', '14130100030'],
  },
  entrySelection: 'explicit',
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
    refs: [
      'skill_trees.7.skill.desc',
      'skill_trees.7.skill.param[7]',
      'skill_trees.7.skill.level.29',
      'skill_trees.7.skill.damage',
    ],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-14',
  },
  assumptions: ['仅选择每次重击·弦剑后未切人的下一次天钧荡煞的全部基础伤害分段。'],
  verification: 'verified',
  notes: '{7}=100%。',
};

/** 清宵：天钧荡煞解锁前，闪避反击·昙体仙身的伤害倍率提升 100%。 */
const QINGXIAO_ILLUSION_DODGE_MULTIPLIER: MechanismDefinition = {
  id: 'qingxiao.illusion-dodge.multiplier',
  version: '1.0.0',
  name: '昙体闪避反击倍率提升',
  aliases: ['昙体闪避反击', '闪避反击倍率'],
  kind: 'resonance-circuit',
  characterIds: [1413],
  characterNames: ['清宵'],
  requiresChain: 0,
  scope: {
    characterIds: [1413],
    elements: ['气动'],
    damageTypes: ['basic'],
    damageIds: ['14130120040', '14130120050', '14130120060'],
  },
  entrySelection: 'explicit',
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 100 },
    },
  ],
  family: 'qingxiao.illusion-dodge',
  source: { ...NANOKA, ref: 'character/1413' },
  evidence: {
    quote:
      '闪避反击·昙体仙身\n成功闪避后一定时间内按下普攻，将会攻击目标，造成气动伤害。\n重击·天钧荡煞·昙体仙身解锁前，该技能伤害倍率提升{0}。',
    refs: ['skill_trees.7.skill.desc', 'skill_trees.7.skill.param[0]', 'skill_trees.7.skill.damage'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '只在重击·天钧荡煞·昙体仙身尚未解锁时适用；原文未说明解锁条件，不自动推导。',
    '受益分段由玩家逐条声明；未选不计，不推定整段闪避反击都被提升。',
    '绑定基础 skill.damage 条目；节点 7 的 2 倍变体未纳入以免重复加成。',
  ],
  verification: 'verified',
  notes: '{0}=100%；与昙体普攻、心识锁定、天钧的作用范围分开。',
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

/** 达妮娅：熵变强化·幻灭之形期间自身攻击提升 30%。 */
const DANIYA_ENTROPY_ATTACK: MechanismDefinition = {
  id: 'daniya.entropy-form.attack',
  version: '1.0.0',
  name: '熵变强化攻击提升',
  aliases: ['熵变强化', '幻灭之形攻击', '帷幕终景'],
  kind: 'resonance-circuit',
  characterIds: [1211],
  characterNames: ['达妮娅'],
  requiresChain: 0,
  scope: { characterIds: [1211] },
  parameters: [],
  operations: [
    {
      id: 'attack',
      kind: 'statModifier',
      stat: 'atkPct',
      amount: { formula: 'constant', value: 30 },
    },
  ],
  family: 'daniya.entropy-form',
  source: { ...NANOKA, ref: 'character/1211' },
  evidence: {
    quote: '熵变强化·幻灭之形\n攻击提升{2}。\n获得该效果时，移除熵变强化·布景之形。',
    refs: ['skill_trees.3.skill.desc', 'skill_trees.3.skill.param[2]'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '原文未标注队伍时按仅作用于达妮娅自身处理；若实际为全队应升级版本。',
    '仅在熵变强化·幻灭之形期间生效；12 秒持续、切换移除与循环覆盖不自动推导。',
  ],
  verification: 'verified',
  notes: '{2}=30%；{0}=12 秒。',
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

/** 莫宁：延奏技能「递归」使队伍全伤害加深 25%，持续 30 秒。 */
const MONING_OUTRO_ALL_DMG: MechanismDefinition = {
  id: 'moning.outro.all-damage',
  version: '1.0.0',
  name: '递归全伤害加深',
  aliases: ['延奏加深', '递归', '莫宁延奏'],
  kind: 'outro-skill',
  characterIds: [1209],
  characterNames: ['莫宁'],
  requiresChain: 0,
  scope: { team: true },
  parameters: [],
  operations: [
    {
      id: 'amplify',
      kind: 'damageEffect',
      effectKind: 'damageAmplify',
      amount: { formula: 'constant', value: 25 },
    },
  ],
  family: 'moning.outro',
  source: { ...NANOKA, ref: 'character/1209' },
  evidence: {
    quote: '队伍中的角色全伤害加深{0}，持续{1}秒。',
    refs: ['skill_trees.8', 'skill_trees.8.skill.param[0]', 'skill_trees.8.skill.param[1]'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['按受益角色处于延奏持续时间内处理；未建模 30 秒窗口与提前失效。'],
  verification: 'verified',
  notes: '{0}=25%，{1}=30 秒。',
};

// Stage 9.2 batch-verified chain rules: each quote and damage-id set was checked against the
// Nanoka 3.8 zh character detail and the move-row candidate list before entering the catalog.

/** 釉瑚：共鸣链 3 使自身攻击提升 20%。 */
const YOUHU_CHAIN3_ATTACK: MechanismDefinition = {
  id: 'youhu.chain3.attack',
  version: '1.0.0',
  name: '火中噩魇攻击提升',
  aliases: ['火中噩魇', '釉瑚攻击提升'],
  kind: 'resonance-chain',
  characterIds: [1106],
  characterNames: ['釉瑚'],
  requiresChain: 3,
  scope: { characterIds: [1106] },
  parameters: [],
  operations: [
    {
      id: 'attack',
      kind: 'statModifier',
      stat: 'atkPct',
      amount: { formula: 'constant', value: 20 },
    },
  ],
  family: 'youhu.chain3',
  source: { ...NANOKA, ref: 'character/1106' },
  evidence: {
    quote: '釉瑚的攻击提升{0}。',
    refs: ['chains.3'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['仅在解锁共鸣链 3 后可用；攻击提升作用于釉瑚自身。'],
  verification: 'verified',
  notes: '{0}=20%。',
};

/** 绯雪：共鸣链 2 使普攻·居合伤害倍率提升 125%。 */
const FEIXUE_CHAIN2_KAGAMI: MechanismDefinition = {
  id: 'feixue.chain2.kagami-multiplier',
  version: '1.0.0',
  name: '居合伤害倍率提升',
  aliases: ['于无声处冰冷燃烧', '居合', '绯雪共鸣链2'],
  kind: 'resonance-chain',
  characterIds: [1108],
  characterNames: ['绯雪'],
  requiresChain: 2,
  scope: {
    characterIds: [1108],
    damageIds: ['11081220010', '11081220020', '11081220030', '11081220040'],
  },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 125 },
    },
  ],
  family: 'feixue.chain2',
  source: { ...NANOKA, ref: 'character/1108' },
  evidence: {
    quote: '普攻·居合的伤害倍率提升{0}。',
    refs: ['chains.2'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖普攻·居合显示行对应的四个候选条目；同链其他非战斗效果未纳入。'],
  verification: 'verified',
  notes: '{0}=125%。',
};

/** 洛瑟菈：共鸣链 3 使断舍离伤害倍率提升 100%。 */
const LUOSELA_CHAIN3_DUANSHELI: MechanismDefinition = {
  id: 'luosela.chain3.duansheli-multiplier',
  version: '1.0.0',
  name: '断舍离伤害倍率提升',
  aliases: ['时间自无声处消逝', '断舍离'],
  kind: 'resonance-chain',
  characterIds: [1109],
  characterNames: ['洛瑟菈'],
  requiresChain: 3,
  scope: {
    characterIds: [1109],
    damageIds: ['1109014011', '1109014012', '1109014021', '1109014022'],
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
  family: 'luosela.chain3',
  source: { ...NANOKA, ref: 'character/1109' },
  evidence: {
    quote: '断舍离的伤害倍率提升{0}。',
    refs: ['chains.3'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['覆盖断舍离两个分段及两类候选条目；不自动推导模态切换条件。'],
  verification: 'verified',
  notes: '{0}=100%。',
};

/** 洛瑟菈：共鸣链 5 使遗忘伤害倍率提升 50%。 */
const LUOSELA_CHAIN5_YIWANG: MechanismDefinition = {
  id: 'luosela.chain5.yiwang-multiplier',
  version: '1.0.0',
  name: '遗忘伤害倍率提升',
  aliases: ['岁月如溪水', '遗忘'],
  kind: 'resonance-chain',
  characterIds: [1109],
  characterNames: ['洛瑟菈'],
  requiresChain: 5,
  scope: { characterIds: [1109], damageIds: ['1109010021', '1109010022'] },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 50 },
    },
  ],
  family: 'luosela.chain5',
  source: { ...NANOKA, ref: 'character/1109' },
  evidence: {
    quote: '遗忘的伤害倍率提升{0}。',
    refs: ['chains.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['覆盖遗忘的两类候选条目；不自动推导模态切换条件。'],
  verification: 'verified',
  notes: '{0}=50%。',
};

/** 吟霖：共鸣链 3 使共鸣回路审判之雷伤害倍率提升 55%。 */
const YINLIN_CHAIN3_JUDGMENT: MechanismDefinition = {
  id: 'yinlin.chain3.judgment-multiplier',
  version: '1.0.0',
  name: '审判之雷伤害倍率提升',
  aliases: ['无情的断罪', '审判之雷'],
  kind: 'resonance-chain',
  characterIds: [1302],
  characterNames: ['吟霖'],
  requiresChain: 3,
  scope: { characterIds: [1302], damageIds: ['1302020041'] },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 55 },
    },
  ],
  family: 'yinlin.chain3',
  source: { ...NANOKA, ref: 'character/1302' },
  evidence: {
    quote: '共鸣回路审判之雷伤害倍率提升55%。',
    refs: ['chains.3'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖审判之雷伤害条目 1302020041。'],
  verification: 'verified',
  notes: '原文固定提升 55%。',
};

/** 今汐：共鸣链 5 使共鸣解放移岁诛邪伤害倍率提升 120%。 */
const JINHSI_CHAIN5_YISUI: MechanismDefinition = {
  id: 'jinhsi.chain5.yisui-multiplier',
  version: '1.0.0',
  name: '移岁诛邪伤害倍率提升',
  aliases: ['流光化霜雪', '移岁诛邪'],
  kind: 'resonance-chain',
  characterIds: [1304],
  characterNames: ['今汐'],
  requiresChain: 5,
  scope: { characterIds: [1304], damageIds: ['1304300001', '1304300003'] },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 120 },
    },
  ],
  family: 'jinhsi.chain5',
  source: { ...NANOKA, ref: 'character/1304' },
  evidence: {
    quote: '共鸣解放移岁诛邪伤害倍率提升{0}。',
    refs: ['chains.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖移岁诛邪对应的两个技能伤害条目。'],
  verification: 'verified',
  notes: '{0}=120%。',
};

/** 布兰特：共鸣链 3 使火焰归亡曲伤害倍率提升 42%。 */
const BRANT_CHAIN3_FLAME: MechanismDefinition = {
  id: 'brant.chain3.flame-multiplier',
  version: '1.0.0',
  name: '火焰归亡曲伤害倍率提升',
  aliases: ['无惧惊涛骇浪', '火焰归亡曲'],
  kind: 'resonance-chain',
  characterIds: [1206],
  characterNames: ['布兰特'],
  requiresChain: 3,
  scope: {
    characterIds: [1206],
    damageIds: ['1206203001', '1206203002', '1206203005', '1206203006'],
  },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 42 },
    },
  ],
  family: 'brant.chain3',
  source: { ...NANOKA, ref: 'character/1206' },
  evidence: {
    quote: '火焰归亡曲伤害倍率提升{0}。',
    refs: ['chains.3'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖火焰归亡曲显示行的四个伤害条目。'],
  verification: 'verified',
  notes: '{0}=42%。',
};

/** 露帕：共鸣链 4 使狼舞的决意·极伤害倍率提升 125%。 */
const LUPA_CHAIN4_WOLF: MechanismDefinition = {
  id: 'lupa.chain4.wolf-multiplier',
  version: '1.0.0',
  name: '狼舞的决意·极伤害倍率提升',
  aliases: ['旗帜于火飞扬', '狼舞的决意·极'],
  kind: 'resonance-chain',
  characterIds: [1207],
  characterNames: ['露帕'],
  requiresChain: 4,
  scope: {
    characterIds: [1207],
    damageIds: ['120751301', '120751302', '120751303'],
  },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 125 },
    },
  ],
  family: 'lupa.chain4',
  source: { ...NANOKA, ref: 'character/1207' },
  evidence: {
    quote: '狼舞的决意·极的伤害倍率提升{0}。',
    refs: ['chains.4'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖狼舞的决意·极显示行的三个伤害条目。'],
  verification: 'verified',
  notes: '{0}=125%。',
};

/** 锁暝：共鸣链 4 使自身攻击提升 20%。 */
const SUOMING_CHAIN4_ATTACK: MechanismDefinition = {
  id: 'suoming.chain4.attack',
  version: '1.0.0',
  name: '承印于心攻击提升',
  aliases: ['承印于心', '锁暝攻击提升'],
  kind: 'resonance-chain',
  characterIds: [1312],
  characterNames: ['锁暝'],
  requiresChain: 4,
  scope: { characterIds: [1312] },
  parameters: [],
  operations: [
    {
      id: 'attack',
      kind: 'statModifier',
      stat: 'atkPct',
      amount: { formula: 'constant', value: 20 },
    },
  ],
  family: 'suoming.chain4',
  source: { ...NANOKA, ref: 'character/1312' },
  evidence: {
    quote: '锁暝攻击提升{0}。',
    refs: ['chains.4'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['仅在解锁共鸣链 4 后可用；攻击提升作用于锁暝自身。'],
  verification: 'verified',
  notes: '{0}=20%。',
};

/** 仇远：共鸣链 1 使自身暴击率提升 20%。 */
const QIUYUAN_CHAIN1_CRIT: MechanismDefinition = {
  id: 'qiuyuan.chain1.crit-rate',
  version: '1.0.0',
  name: '如剑不动相由心生暴击提升',
  aliases: ['如剑不动，相由心生', '仇远暴击提升'],
  kind: 'resonance-chain',
  characterIds: [1411],
  characterNames: ['仇远'],
  requiresChain: 1,
  scope: { characterIds: [1411] },
  parameters: [],
  operations: [
    {
      id: 'crit-rate',
      kind: 'statModifier',
      stat: 'critRate',
      amount: { formula: 'constant', value: 20 },
    },
  ],
  family: 'qiuyuan.chain1',
  source: { ...NANOKA, ref: 'character/1411' },
  evidence: {
    quote: '仇远暴击提升{0}。',
    refs: ['chains.1'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['原文“暴击提升”按暴击率提升处理；同链的免疫打断未纳入伤害模型。'],
  verification: 'verified',
  notes: '{0}=20%。',
};

/** 安可：共鸣链 3 使白咩·失控之炎与黑咩·暴走之炎伤害倍率提升 40%。 */
const ANKE_CHAIN3_GOAT: MechanismDefinition = {
  id: 'anke.chain3.goat-multiplier',
  version: '1.0.0',
  name: '迷雾黑海岸羊咩倍率提升',
  aliases: ['迷雾？黑海岸！', '白咩', '黑咩', '安可共鸣链3'],
  kind: 'resonance-chain',
  characterIds: [1203],
  characterNames: ['安可'],
  requiresChain: 3,
  scope: {
    characterIds: [1203],
    damageIds: ['1203110002', '1203001990', '1203311001'],
  },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 40 },
    },
  ],
  family: 'anke.chain3',
  source: { ...NANOKA, ref: 'character/1203' },
  evidence: {
    quote: '重击白咩·失控之炎、重击黑咩·暴走之炎的伤害倍率提升{0}。',
    refs: ['chains.3'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖白咩·失控之炎与黑咩·暴走之炎的两个招式行共三个伤害条目。'],
  verification: 'verified',
  notes: '{0}=40%。',
};

/** 安可：共鸣链 5 使共鸣技能伤害加成提升 35%。 */
const ANKE_CHAIN5_SKILL: MechanismDefinition = {
  id: 'anke.chain5.skill-bonus',
  version: '1.0.0',
  name: '聚光灯勇士登场共鸣技能加成提升',
  aliases: ['聚光灯，勇士登场！', '安可共鸣链5'],
  kind: 'resonance-chain',
  characterIds: [1203],
  characterNames: ['安可'],
  requiresChain: 5,
  scope: { characterIds: [1203], damageIds: ['1203001986', '1203201001'] },
  parameters: [],
  operations: [
    {
      id: 'bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'constant', value: 35 },
    },
  ],
  family: 'anke.chain5',
  source: { ...NANOKA, ref: 'character/1203' },
  evidence: {
    quote: '共鸣技能伤害加成提升{0}。',
    refs: ['chains.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['覆盖热力羊咩与热情欢迎式两条共鸣技能伤害条目。'],
  verification: 'verified',
  notes: '{0}=35%。',
};

/** 嘉贝莉娜：共鸣链 3 使共鸣解放炼净伤害倍率提升 130%。 */
const JIABEILINA_CHAIN3_LIBERATION: MechanismDefinition = {
  id: 'jiabeilina.chain3.liberation-multiplier',
  version: '1.0.0',
  name: '再燃血狩死猎之誓炼净倍率提升',
  aliases: ['再燃血狩死猎之誓', '炼净', '嘉贝莉娜共鸣链3'],
  kind: 'resonance-chain',
  characterIds: [1208],
  characterNames: ['嘉贝莉娜'],
  requiresChain: 3,
  scope: { characterIds: [1208], damageIds: ['12083020020', '12083020030'] },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 130 },
    },
  ],
  family: 'jiabeilina.chain3',
  source: { ...NANOKA, ref: 'character/1208' },
  evidence: {
    quote: '共鸣解放的伤害倍率提升{0}。',
    refs: ['chains.3'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖共鸣解放·炼净伤害的两个条目。'],
  verification: 'verified',
  notes: '{0}=130%。',
};

/** 嘉贝莉娜：共鸣链 5 使迫近、恶翼扬升与掠袭伤害倍率提升 150%。 */
const JIABEILINA_CHAIN5_SKILLS: MechanismDefinition = {
  id: 'jiabeilina.chain5.skill-multiplier',
  version: '1.0.0',
  name: '纵使光明远去厄难焚身倍率提升',
  aliases: ['纵使光明远去，厄难焚身', '迫近', '恶翼扬升', '掠袭'],
  kind: 'resonance-chain',
  characterIds: [1208],
  characterNames: ['嘉贝莉娜'],
  requiresChain: 5,
  scope: {
    characterIds: [1208],
    damageIds: ['12080070010', '12080070020', '12081010020', '12081010030', '120800701101', '120800703201'],
  },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 150 },
    },
  ],
  family: 'jiabeilina.chain5',
  source: { ...NANOKA, ref: 'character/1208' },
  evidence: {
    quote: '共鸣技能·迫近，共鸣技能·恶翼扬升，共鸣技能·掠袭的伤害倍率提升{0}。',
    refs: ['chains.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['覆盖三个共鸣技能招式行中的六个伤害条目；不覆盖其他技能。'],
  verification: 'verified',
  notes: '{0}=150%。',
};

/** 漂泊者·导电：共鸣链 3 使超负荷伤害倍率提升 20%。 */
const ROVER_ELECTRO_CHAIN3_OVERLOAD: MechanismDefinition = {
  id: 'rover.electro.chain3.overload-multiplier',
  version: '1.0.0',
  name: '化朽为奇超负荷倍率提升',
  aliases: ['化朽为奇', '超负荷', '漂泊者导电共鸣链3'],
  kind: 'resonance-chain',
  characterIds: [1310],
  characterNames: ['漂泊者·导电'],
  requiresChain: 3,
  scope: {
    characterIds: [1310],
    damageIds: ['13091110200', '13091110300', '13091110310'],
  },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 20 },
    },
  ],
  family: 'rover.electro.chain3',
  source: { ...NANOKA, ref: 'character/1310' },
  evidence: {
    quote: '共鸣技能超负荷伤害倍率提升{0}。',
    refs: ['chains.3'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖超负荷伤害行的三个候选条目。'],
  verification: 'verified',
  notes: '{0}=20%。',
};

/** 漂泊者·导电：共鸣链 4 使最终战略伤害倍率提升 20%。 */
const ROVER_ELECTRO_CHAIN4_FINAL: MechanismDefinition = {
  id: 'rover.electro.chain4.final-strategy-multiplier',
  version: '1.0.0',
  name: '声动霄壤最终战略倍率提升',
  aliases: ['声动霄壤', '最终战略', '漂泊者导电共鸣链4'],
  kind: 'resonance-chain',
  characterIds: [1310],
  characterNames: ['漂泊者·导电'],
  requiresChain: 4,
  scope: { characterIds: [1310], damageIds: ['13092000100'] },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 20 },
    },
  ],
  family: 'rover.electro.chain4',
  source: { ...NANOKA, ref: 'character/1310' },
  evidence: {
    quote: '共鸣解放最终战略伤害倍率提升{0}。',
    refs: ['chains.4'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖最终战略的技能伤害条目 13092000100。'],
  verification: 'verified',
  notes: '{0}=20%。',
};

/** 锁暝：共鸣链 5 使暝伞形·重锁狱瘴伤害倍率提升 40%。 */
const SUOMING_CHAIN5_PRISON: MechanismDefinition = {
  id: 'suoming.chain5.prison-multiplier',
  version: '1.0.0',
  name: '契深未忘重锁狱瘴倍率提升',
  aliases: ['契深未忘', '暝伞形·重锁狱瘴', '锁暝共鸣链5'],
  kind: 'resonance-chain',
  characterIds: [1312],
  characterNames: ['锁暝'],
  requiresChain: 5,
  scope: {
    characterIds: [1312],
    damageIds: ['1312050001', '1312050101', '1312050002', '1312050102'],
  },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 40 },
    },
  ],
  family: 'suoming.chain5',
  source: { ...NANOKA, ref: 'character/1312' },
  evidence: {
    quote: '共鸣解放·暝伞形·重锁狱瘴的伤害倍率提升{0}。',
    refs: ['chains.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖暝伞形·重锁狱瘴伤害行的四个候选条目。'],
  verification: 'verified',
  notes: '{0}=40%。',
};

/** 秋水：共鸣链 4 使雾化子弹伤害提升 30%，防御减伤不纳入伤害规则。 */
const QIUSHUI_CHAIN4_MIST_BULLET: MechanismDefinition = {
  id: 'qiushui.chain4.mist-bullet-bonus',
  version: '1.0.0',
  name: '终幕的黑花雾化子弹伤害提升',
  aliases: ['终幕的黑花', '雾化子弹', '秋水共鸣链4'],
  kind: 'resonance-chain',
  characterIds: [1403],
  characterNames: ['秋水'],
  requiresChain: 4,
  scope: { characterIds: [1403], damageIds: ['1403030030'] },
  parameters: [],
  operations: [
    {
      id: 'bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'constant', value: 30 },
    },
  ],
  family: 'qiushui.chain4',
  source: { ...NANOKA, ref: 'character/1403' },
  evidence: {
    quote: '共鸣技能雾化子弹伤害提升{0}，共鸣回路迷雾潜行状态下秋水受到的伤害降低{1}。',
    refs: ['chains.4'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['仅纳入雾化子弹的伤害提升；受到的伤害降低属于防御效果，不进入输出模型。'],
  verification: 'verified',
  notes: '{0}=30%。',
};

/** 尤诺：共鸣链 6 使至臻的完满伤害倍率增加 1600%。 */
const YOUNUO_CHAIN6_PERFECTION: MechanismDefinition = {
  id: 'younuo.chain6.perfection-multiplier',
  version: '1.0.0',
  name: '唯一至臻的完满倍率提升',
  aliases: ['我所在，即为不变的独一', '至臻的完满', '尤诺共鸣链6'],
  kind: 'resonance-chain',
  characterIds: [1410],
  characterNames: ['尤诺'],
  requiresChain: 6,
  scope: { characterIds: [1410], damageIds: ['1410205002'] },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 1600 },
    },
  ],
  family: 'younuo.chain6',
  source: { ...NANOKA, ref: 'character/1410' },
  evidence: {
    quote: '重击·至臻的完满伤害倍率增加{0}。',
    refs: ['chains.6'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖重击·至臻的完满伤害条目 1410205002；同链状态/冷却效果未纳入。'],
  verification: 'verified',
  notes: '{0}=1600%。',
};

/** 千咲：共鸣链 5 使共鸣解放即刻·归无伤害加成提升 100%。 */
const QIANXIAO_CHAIN5_JIKE: MechanismDefinition = {
  id: 'qianxiao.chain5.jike-bonus',
  version: '1.0.0',
  name: '万盏灯火即刻归无加成提升',
  aliases: ['万盏灯火将照亮归途所向', '即刻·归无', '千咲共鸣链5'],
  kind: 'resonance-chain',
  characterIds: [1508],
  characterNames: ['千咲'],
  requiresChain: 5,
  scope: { characterIds: [1508], damageIds: ['1508500001'] },
  parameters: [],
  operations: [
    {
      id: 'bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'constant', value: 100 },
    },
  ],
  family: 'qianxiao.chain5',
  source: { ...NANOKA, ref: 'character/1508' },
  evidence: {
    quote: '共鸣解放即刻·归无的伤害加成提升{0}。',
    refs: ['chains.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖即刻·归无的技能伤害条目 1508500001。'],
  verification: 'verified',
  notes: '{0}=100%。',
};

/** 琳奈：共鸣链 5 使暴雨喷涂伤害倍率提升 70%。 */
const LINNAI_CHAIN5_SPRAY: MechanismDefinition = {
  id: 'linnai.chain5.spray-multiplier',
  version: '1.0.0',
  name: '不羁未来的映想爆炸喷涂倍率提升',
  aliases: ['不羁未来的映想', '爆炸喷涂', '琳奈共鸣链5'],
  kind: 'resonance-chain',
  characterIds: [1509],
  characterNames: ['琳奈'],
  requiresChain: 5,
  scope: { characterIds: [1509], damageIds: ['15090050010'] },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 70 },
    },
  ],
  family: 'linnai.chain5',
  source: { ...NANOKA, ref: 'character/1509' },
  evidence: {
    quote: '共鸣解放·爆炸喷涂的伤害倍率提升{0}。',
    refs: ['chains.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖爆炸喷涂的伤害条目 15090050010。'],
  verification: 'verified',
  notes: '{0}=70%。',
};

/** 椿：共鸣链 2 使一日花伤害倍率提升 120%。 */
const CHUN_CHAIN2_YIRIHUA: MechanismDefinition = {
  id: 'chun.chain2.yirihua-multiplier',
  version: '1.0.0',
  name: '一日花伤害倍率提升',
  aliases: ['呼唤那沉默之花的芬芳', '一日花', '椿共鸣链2'],
  kind: 'resonance-chain',
  characterIds: [1603],
  characterNames: ['椿'],
  requiresChain: 2,
  scope: { characterIds: [1603], damageIds: ['1603014001'] },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 120 },
    },
  ],
  family: 'chun.chain2',
  source: { ...NANOKA, ref: 'character/1603' },
  evidence: {
    quote: '共鸣回路一日花伤害倍率提升{0}。',
    refs: ['chains.2'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖一日花伤害条目 1603014001。'],
  verification: 'verified',
  notes: '{0}=120%。',
};

/** 仇远：共鸣链 4 使自身攻击提升 20%。 */
const QIUYUAN_CHAIN4_ATTACK: MechanismDefinition = {
  id: 'qiuyuan.chain4.attack',
  version: '1.0.0',
  name: '剑啊谓我弃绝忠烈死节攻击提升',
  aliases: ['剑啊，谓我弃绝忠烈死节', '仇远共鸣链4'],
  kind: 'resonance-chain',
  characterIds: [1411],
  characterNames: ['仇远'],
  requiresChain: 4,
  scope: { characterIds: [1411] },
  parameters: [],
  operations: [
    {
      id: 'attack',
      kind: 'statModifier',
      stat: 'atkPct',
      amount: { formula: 'constant', value: 20 },
    },
  ],
  family: 'qiuyuan.chain4',
  source: { ...NANOKA, ref: 'character/1411' },
  evidence: {
    quote: '仇远攻击提升{0}。',
    refs: ['chains.4'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['仅在解锁共鸣链 4 后可用；攻击提升作用于仇远自身。'],
  verification: 'verified',
  notes: '{0}=20%。',
};

/** 穗穗：共鸣链 6 使泠泠漱玉声与醒春潮暴击伤害提升 500%。 */
const SUISUI_CHAIN6_CRIT_DAMAGE: MechanismDefinition = {
  id: 'suisui.chain6.crit-damage',
  version: '1.0.0',
  name: '不负江山锦绣心暴击伤害提升',
  aliases: ['不负江山锦绣心', '泠泠漱玉声', '醒春潮'],
  kind: 'resonance-chain',
  characterIds: [1110],
  characterNames: ['穗穗'],
  requiresChain: 6,
  scope: {
    characterIds: [1110],
    damageIds: ['1110022001', '1110022002', '1110010001', '1110010002'],
  },
  parameters: [],
  operations: [
    {
      id: 'crit-damage-bonus',
      kind: 'damageEffect',
      effectKind: 'critDamageBonus',
      amount: { formula: 'constant', value: 500 },
    },
  ],
  family: 'suisui.chain6',
  source: { ...NANOKA, ref: 'character/1110' },
  evidence: {
    quote: '变奏技能·泠泠漱玉声和共鸣技能·醒春潮的暴击伤害提升{0}。',
    refs: ['chains.6'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖变奏技能·泠泠漱玉声与共鸣技能·醒春潮的两组伤害条目。'],
  verification: 'verified',
  notes: '{0}=500%。',
};

/** 秧秧：共鸣链 3 使共鸣技能伤害加成提升 40%。 */
const YANGYANG_CHAIN3_SKILL: MechanismDefinition = {
  id: 'yangyang.chain3.skill-bonus',
  version: '1.0.0',
  name: '流息声声不绝共鸣技能加成提升',
  aliases: ['流息声声不绝', '秧秧共鸣链3'],
  kind: 'resonance-chain',
  characterIds: [1402],
  characterNames: ['秧秧'],
  requiresChain: 3,
  scope: { characterIds: [1402], damageIds: ['1402105004', '1402105005'] },
  parameters: [],
  operations: [
    {
      id: 'bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'constant', value: 40 },
    },
  ],
  family: 'yangyang.chain3',
  source: { ...NANOKA, ref: 'character/1402' },
  evidence: {
    quote: '共鸣技能伤害加成提升{0}，风场对周围目标的牵引效果增强，牵引范围增加{1}。',
    refs: ['chains.3'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['仅纳入共鸣技能伤害加成提升；风场牵引增强不进入伤害模型。'],
  verification: 'verified',
  notes: '{0}=40%。',
};

/** 秧秧：共鸣链 4 使空中攻击释羽伤害提升 95%。 */
const YANGYANG_CHAIN4_AERIAL: MechanismDefinition = {
  id: 'yangyang.chain4.aerial-bonus',
  version: '1.0.0',
  name: '若可侧耳倾听释羽伤害提升',
  aliases: ['若可侧耳倾听', '空中攻击释羽', '秧秧共鸣链4'],
  kind: 'resonance-chain',
  characterIds: [1402],
  characterNames: ['秧秧'],
  requiresChain: 4,
  scope: { characterIds: [1402], damageIds: ['1402006001'] },
  parameters: [],
  operations: [
    {
      id: 'bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'constant', value: 95 },
    },
  ],
  family: 'yangyang.chain4',
  source: { ...NANOKA, ref: 'character/1402' },
  evidence: {
    quote: '空中攻击释羽的伤害提升{0}。',
    refs: ['chains.4'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖空中攻击释羽伤害条目 1402006001。'],
  verification: 'verified',
  notes: '{0}=95%。',
};

/** 秧秧：共鸣链 5 使共鸣解放朔风旋涌伤害提升 85%。 */
const YANGYANG_CHAIN5_LIBERATION: MechanismDefinition = {
  id: 'yangyang.chain5.liberation-bonus',
  version: '1.0.0',
  name: '绪风于此响彻朔风旋涌伤害提升',
  aliases: ['绪风于此响彻', '朔风旋涌', '秧秧共鸣链5'],
  kind: 'resonance-chain',
  characterIds: [1402],
  characterNames: ['秧秧'],
  requiresChain: 5,
  scope: { characterIds: [1402], damageIds: ['1402301001', '1402301002'] },
  parameters: [],
  operations: [
    {
      id: 'bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'constant', value: 85 },
    },
  ],
  family: 'yangyang.chain5',
  source: { ...NANOKA, ref: 'character/1402' },
  evidence: {
    quote: '共鸣解放朔风旋涌的伤害提升{0}。',
    refs: ['chains.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖朔风旋涌的两个伤害条目。'],
  verification: 'verified',
  notes: '{0}=85%。',
};

/** 夏空：共鸣链 4 使四拍重奏与共鸣解放伤害忽视目标 45% 防御。 */
const XIAKONG_CHAIN4_DEFENSE_IGNORE: MechanismDefinition = {
  id: 'xiakong.chain4.defense-ignore',
  version: '1.0.0',
  name: '托卡塔与赋格无视防御',
  aliases: ['托卡塔与赋格', '四拍重奏', '夏空共鸣链4'],
  kind: 'resonance-chain',
  characterIds: [1407],
  characterNames: ['夏空'],
  requiresChain: 4,
  scope: {
    characterIds: [1407],
    damageIds: ['1407103010', '1407103011', '1407200070', '1407200010'],
  },
  parameters: [],
  operations: [
    {
      id: 'ignore-defense',
      kind: 'damageEffect',
      effectKind: 'ignoreDefense',
      amount: { formula: 'constant', value: 45 },
    },
  ],
  family: 'xiakong.chain4',
  source: { ...NANOKA, ref: 'character/1407' },
  evidence: {
    quote: '夏空重击四拍重奏造成伤害时无视敌人{0}的防御；\n夏空造成共鸣解放伤害时无视敌人{0}的防御。',
    refs: ['chains.4'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['覆盖四拍重奏的两个条目以及共鸣解放的两个条目。'],
  verification: 'verified',
  notes: '{0}=45%。',
};

/** 夏空：共鸣链 5 使共鸣解放伤害加成提升 40%，防御类减伤不纳入。 */
const XIAKONG_CHAIN5_LIBERATION: MechanismDefinition = {
  id: 'xiakong.chain5.liberation-bonus',
  version: '1.0.0',
  name: '献予长夏的永恒叙诗解放加成提升',
  aliases: ['献予长夏的永恒叙诗', '夏空共鸣链5'],
  kind: 'resonance-chain',
  characterIds: [1407],
  characterNames: ['夏空'],
  requiresChain: 5,
  scope: { characterIds: [1407], damageIds: ['1407200070', '1407200010'] },
  parameters: [],
  operations: [
    {
      id: 'bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'constant', value: 40 },
    },
  ],
  family: 'xiakong.chain5',
  source: { ...NANOKA, ref: 'character/1407' },
  evidence: {
    quote: '夏空共鸣解放伤害加成提升{0}；\n夏空共鸣解放歌者的三重华彩附近范围内的角色受到的伤害降低{1}。',
    refs: ['chains.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['仅纳入共鸣解放伤害加成提升；范围内角色受伤降低属于防御效果。'],
  verification: 'verified',
  notes: '{0}=40%。',
};

/** 尤诺：共鸣链 5 使共鸣解放伤害加成提升 20%。 */
const YOUNUO_CHAIN5_LIBERATION: MechanismDefinition = {
  id: 'younuo.chain5.liberation-bonus',
  version: '1.0.0',
  name: '万千次虚掷的注视解放加成提升',
  aliases: ['万千次虚掷的注视', '尤诺共鸣链5'],
  kind: 'resonance-chain',
  characterIds: [1410],
  characterNames: ['尤诺'],
  requiresChain: 5,
  scope: { characterIds: [1410], damageIds: ['1410300001'] },
  parameters: [],
  operations: [
    {
      id: 'bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'constant', value: 20 },
    },
  ],
  family: 'younuo.chain5',
  source: { ...NANOKA, ref: 'character/1410' },
  evidence: {
    quote: '共鸣解放伤害加成提升{0}。',
    refs: ['chains.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖尤诺共鸣解放技能伤害条目 1410300001。'],
  verification: 'verified',
  notes: '{0}=20%。',
};

/** 灯灯：共鸣链 2 使强化前扑与强化后撤无视目标 20% 防御。 */
const DENGDENG_CHAIN2_DEFENSE_IGNORE: MechanismDefinition = {
  id: 'dengdeng.chain2.defense-ignore',
  version: '1.0.0',
  name: '呜呜物流已收件无视防御',
  aliases: ['呜呜物流已收件', '强化前扑', '强化后撤', '灯灯共鸣链2'],
  kind: 'resonance-chain',
  characterIds: [1504],
  characterNames: ['灯灯'],
  requiresChain: 2,
  scope: {
    characterIds: [1504],
    damageIds: ['1504042000', '1504142000', '1504043000'],
  },
  parameters: [],
  operations: [
    {
      id: 'ignore-defense',
      kind: 'damageEffect',
      effectKind: 'ignoreDefense',
      amount: { formula: 'constant', value: 20 },
    },
  ],
  family: 'dengdeng.chain2',
  source: { ...NANOKA, ref: 'character/1504' },
  evidence: {
    quote: '强化·前扑和强化·后撤攻击敌人时，无视对方{0}的防御。',
    refs: ['chains.2'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['覆盖强化前扑的两个候选条目与强化后撤的一个条目。'],
  verification: 'verified',
  notes: '{0}=20%。',
};

/** 灯灯：共鸣链 3 使共鸣解放啾啾专送伤害提升 30%。 */
const DENGDENG_CHAIN3_LIBERATION: MechanismDefinition = {
  id: 'dengdeng.chain3.liberation-bonus',
  version: '1.0.0',
  name: '特快专递运输中啾啾专送伤害提升',
  aliases: ['特快专递运输中', '啾啾专送', '灯灯共鸣链3'],
  kind: 'resonance-chain',
  characterIds: [1504],
  characterNames: ['灯灯'],
  requiresChain: 3,
  scope: { characterIds: [1504], damageIds: ['1504050000'] },
  parameters: [],
  operations: [
    {
      id: 'bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'constant', value: 30 },
    },
  ],
  family: 'dengdeng.chain3',
  source: { ...NANOKA, ref: 'character/1504' },
  evidence: {
    quote: '共鸣解放啾啾专送造成的伤害提升{0}。',
    refs: ['chains.3'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖啾啾专送技能伤害条目 1504050000。'],
  verification: 'verified',
  notes: '{0}=30%。',
};

/** 琳奈：共鸣链 4 使自身攻击提升 20%。 */
const LINNAI_CHAIN4_ATTACK: MechanismDefinition = {
  id: 'linnai.chain4.attack',
  version: '1.0.0',
  name: '灰影随风呼啸而去攻击提升',
  aliases: ['灰影随风呼啸而去', '琳奈共鸣链4'],
  kind: 'resonance-chain',
  characterIds: [1509],
  characterNames: ['琳奈'],
  requiresChain: 4,
  scope: { characterIds: [1509] },
  parameters: [],
  operations: [
    {
      id: 'attack',
      kind: 'statModifier',
      stat: 'atkPct',
      amount: { formula: 'constant', value: 20 },
    },
  ],
  family: 'linnai.chain4',
  source: { ...NANOKA, ref: 'character/1509' },
  evidence: {
    quote: '攻击提升{0}。',
    refs: ['chains.4'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['仅作用于琳奈自身。'],
  verification: 'verified',
  notes: '{0}=20%。',
};

/** 露帕：共鸣链 6 使狼舞的决意·极、荣光欢酣于火、你无法逃离！无视 30% 防御。 */
const LUPA_CHAIN6_DEFENSE_IGNORE: MechanismDefinition = {
  id: 'lupa.chain6.defense-ignore',
  version: '1.0.0',
  name: '致那最闪耀的焰星无视防御',
  aliases: ['致那最闪耀的焰星', '露帕共鸣链6'],
  kind: 'resonance-chain',
  characterIds: [1207],
  characterNames: ['露帕'],
  requiresChain: 6,
  scope: {
    characterIds: [1207],
    damageIds: ['120751301', '120751302', '120751303', '120790101', '120761101', '120780101', '120780102'],
  },
  parameters: [],
  operations: [
    {
      id: 'ignore-defense',
      kind: 'damageEffect',
      effectKind: 'ignoreDefense',
      amount: { formula: 'constant', value: 30 },
    },
  ],
  family: 'lupa.chain6',
  source: { ...NANOKA, ref: 'character/1207' },
  evidence: {
    quote: '·共鸣回路狼舞的决意·极、共鸣解放荣光欢酣于火、变奏技能你无法逃离！攻击造成伤害时忽视目标{0}防御。',
    refs: ['chains.6'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['仅纳入三个招式的无视防御效果；同链狼焰回复、替换与追猎延长未纳入伤害模型。'],
  verification: 'verified',
  notes: '{0}=30%。',
};

/** 绯雪：共鸣链 5 使常世身、霜罚·白玉切与霜罚·落华伤害倍率提升 80%。 */
const FEIXUE_CHAIN5_SKILLS: MechanismDefinition = {
  id: 'feixue.chain5.skill-multiplier',
  version: '1.0.0',
  name: '千祈万愿尽求我身技能倍率提升',
  aliases: ['千祈万愿尽求我身', '常世身', '霜罚·白玉切', '霜罚·落华'],
  kind: 'resonance-chain',
  characterIds: [1108],
  characterNames: ['绯雪'],
  requiresChain: 5,
  scope: {
    characterIds: [1108],
    damageIds: ['11080110010', '11080110030', '11081110010', '11081120010', '11081120030'],
  },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 80 },
    },
  ],
  family: 'feixue.chain5',
  source: { ...NANOKA, ref: 'character/1108' },
  evidence: {
    quote: '共鸣技能·常世身、霜罚·白玉切、霜罚·落华的伤害倍率提升{0}。',
    refs: ['chains.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['覆盖三个招式行中的五个伤害条目；不覆盖其他技能。'],
  verification: 'verified',
  notes: '{0}=80%。',
};

/** 穗穗：共鸣链 5 使普攻·濯雨时与重击·濯雨时伤害倍率提升 100%。 */
const SUISUI_CHAIN5_BASIC_HEAVY: MechanismDefinition = {
  id: 'suisui.chain5.basic-heavy-multiplier',
  version: '1.0.0',
  name: '愿乘东风千万里普攻重击倍率提升',
  aliases: ['愿乘东风千万里', '濯雨时', '穗穗共鸣链5'],
  kind: 'resonance-chain',
  characterIds: [1110],
  characterNames: ['穗穗'],
  requiresChain: 5,
  scope: {
    characterIds: [1110],
    damageIds: [
      '11100060010',
      '11100060020',
      '11100070000',
      '11100070030',
      '11100070040',
      '11100070011',
      '11100070021',
      '11100070010',
      '11100070020',
      '11100080010',
      '11100080020',
      '11100080030',
      '11100080040',
      '11100090020',
      '11100140010',
      '11100140020',
    ],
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
  family: 'suisui.chain5',
  source: { ...NANOKA, ref: 'character/1110' },
  evidence: {
    quote: '普攻·濯雨时和重击·濯雨时的伤害倍率提升{0}。',
    refs: ['chains.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['覆盖普攻·濯雨时四段与重击·濯雨时显示行的全部候选伤害条目。'],
  verification: 'verified',
  notes: '{0}=100%。',
};

/** 坎特蕾拉：共鸣链 1 使翩跹、斑驳幻梦与感知汲取伤害倍率提升 50%。 */
const CANTELEILA_CHAIN1_SKILLS: MechanismDefinition = {
  id: 'canteleila.chain1.skill-multiplier',
  version: '1.0.0',
  name: '在无尽展开的波涛里技能倍率提升',
  aliases: ['在无尽展开的波涛里', '翩跹', '斑驳幻梦', '感知汲取'],
  kind: 'resonance-chain',
  characterIds: [1607],
  characterNames: ['坎特蕾拉'],
  requiresChain: 1,
  scope: {
    characterIds: [1607],
    damageIds: ['1607201001', '1607201002', '1607210011', '1607210021', '1607014001', '1607014002'],
  },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 50 },
    },
  ],
  family: 'canteleila.chain1',
  source: { ...NANOKA, ref: 'character/1607' },
  evidence: {
    quote:
      '施放共鸣技能时，回复{0}点【迷离】。共鸣技能翩跹、共鸣技能斑驳幻梦、共鸣回路感知汲取的伤害倍率提升{1}。共鸣回路感知汲取免疫打断。',
    refs: ['chains.1'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['仅纳入三个技能的倍率提升；迷离回复与免疫打断不进入伤害模型。'],
  verification: 'verified',
  notes: '{1}=50%。',
};

/** 坎特蕾拉：共鸣链 2 使惊醒伤害倍率提升 245%。 */
const CANTELEILA_CHAIN2_AWAKENING: MechanismDefinition = {
  id: 'canteleila.chain2.awakening-multiplier',
  version: '1.0.0',
  name: '坠入迷离幻梦惊醒倍率提升',
  aliases: ['坠入迷离幻梦', '惊醒', '坎特蕾拉共鸣链2'],
  kind: 'resonance-chain',
  characterIds: [1607],
  characterNames: ['坎特蕾拉'],
  requiresChain: 2,
  scope: { characterIds: [1607], damageIds: ['1607210002', '1607210004'] },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 245 },
    },
  ],
  family: 'canteleila.chain2',
  source: { ...NANOKA, ref: 'character/1607' },
  evidence: {
    quote: '共鸣解放陷溺可以使目标进入迷梦，坎特蕾拉触发惊醒的伤害倍率提升{0}。',
    refs: ['chains.2'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['覆盖惊醒伤害行的两个候选条目；迷梦状态触发由玩家声明。'],
  verification: 'verified',
  notes: '{0}=245%。',
};

/** 坎特蕾拉：共鸣链 3 使共鸣解放陷溺伤害倍率提升 370%。 */
const CANTELEILA_CHAIN3_DROWNING: MechanismDefinition = {
  id: 'canteleila.chain3.drowning-multiplier',
  version: '1.0.0',
  name: '凝视着深渊陷溺倍率提升',
  aliases: ['凝视着深渊', '陷溺', '坎特蕾拉共鸣链3'],
  kind: 'resonance-chain',
  characterIds: [1607],
  characterNames: ['坎特蕾拉'],
  requiresChain: 3,
  scope: { characterIds: [1607], damageIds: ['1607301001'] },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 370 },
    },
  ],
  family: 'canteleila.chain3',
  source: { ...NANOKA, ref: 'character/1607' },
  evidence: {
    quote:
      '共鸣解放陷溺的伤害倍率提升{0}。施放共鸣解放陷溺后，直接进入蜃境状态。若当前已处于蜃境状态，施放共鸣解放陷溺不会重复进入。',
    refs: ['chains.3'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖陷溺伤害条目 1607301001；蜃境状态进入逻辑未纳入伤害模型。'],
  verification: 'verified',
  notes: '{0}=370%。',
};

/** 弗洛洛：共鸣链 1 使亡与死的乐章与永不消逝的梦呓伤害倍率提升 80%。 */
const FULUOLUO_CHAIN1_MULTIPLIER: MechanismDefinition = {
  id: 'fuluoluo.chain1.multiplier',
  version: '1.0.0',
  name: '通往冥界的奥秘乐章倍率提升',
  aliases: ['钥匙，通往冥界的奥秘', '亡与死的乐章', '永不消逝的梦呓'],
  kind: 'resonance-chain',
  characterIds: [1608],
  characterNames: ['弗洛洛'],
  requiresChain: 1,
  scope: {
    characterIds: [1608],
    damageIds: ['1608004013', '1608004014', '1608102001', '1608102002', '1608102004'],
  },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 80 },
    },
  ],
  family: 'fuluoluo.chain1',
  source: { ...NANOKA, ref: 'character/1608' },
  evidence: {
    quote: '亡与死的乐章伤害倍率提升{0}。\n永不消逝的梦呓伤害倍率提升{1}。',
    refs: ['chains.1'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['两个技能的提升均为 80%，合并为同一规则；非战斗资源回复条款未纳入。'],
  verification: 'verified',
  notes: '{0}=80%，{1}=80%。',
};

/** 凌阳：固有技能使变奏技能出洞·睡狮蛰醒伤害提升 50%。 */
const LINGYANG_INHERENT_INTRO: MechanismDefinition = {
  id: 'lingyang.inherent.intro-bonus',
  version: '1.0.0',
  name: '狮班免掠变奏技能伤害提升',
  aliases: ['狮班免掠，逢场避让', '出洞·睡狮蛰醒', '凌阳变奏增伤'],
  kind: 'inherent-skill',
  characterIds: [1104],
  characterNames: ['凌阳'],
  requiresChain: 0,
  scope: { characterIds: [1104], damageIds: ['1104091001'] },
  parameters: [],
  operations: [
    {
      id: 'bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'constant', value: 50 },
    },
  ],
  family: 'lingyang.inherent.intro',
  source: { ...NANOKA, ref: 'character/1104' },
  evidence: {
    quote: '变奏技能出洞·睡狮蛰醒的伤害提升{0}。',
    refs: ['skill_trees.4'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖出洞·睡狮蛰醒的变奏技能伤害条目 1104091001。'],
  verification: 'verified',
  notes: '{0}=50%。',
};

/** 布兰特：固有技能使热熔伤害加成提升 15%。 */
const BRANT_INHERENT_PYRO: MechanismDefinition = {
  id: 'brant.inherent.pyro-bonus',
  version: '1.0.0',
  name: '迎海投火决意热熔伤害加成',
  aliases: ['迎海投火的决意', '布兰特热熔加成'],
  kind: 'inherent-skill',
  characterIds: [1206],
  characterNames: ['布兰特'],
  requiresChain: 0,
  scope: { characterIds: [1206] },
  parameters: [],
  operations: [
    {
      id: 'pyro-bonus',
      kind: 'statModifier',
      stat: 'elementDmg:热熔',
      amount: { formula: 'constant', value: 15 },
    },
  ],
  family: 'brant.inherent.pyro',
  source: { ...NANOKA, ref: 'character/1206' },
  evidence: {
    quote: '布兰特空中攻击抗打断提升，热熔伤害加成提升{0}。',
    refs: ['skill_trees.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['仅纳入热熔伤害加成；抗打断不进入伤害模型。'],
  verification: 'verified',
  notes: '{0}=15%。',
};

/** 今汐：固有技能沐光使衍射伤害加成提升 20%。 */
const JINHSI_INHERENT_SPECTRO: MechanismDefinition = {
  id: 'jinhsi.inherent.spectro-bonus',
  version: '1.0.0',
  name: '沐光衍射伤害加成',
  aliases: ['沐光', '今汐衍射加成'],
  kind: 'inherent-skill',
  characterIds: [1304],
  characterNames: ['今汐'],
  requiresChain: 0,
  scope: { characterIds: [1304] },
  parameters: [],
  operations: [
    {
      id: 'spectro-bonus',
      kind: 'statModifier',
      stat: 'elementDmg:衍射',
      amount: { formula: 'constant', value: 20 },
    },
  ],
  family: 'jinhsi.inherent.spectro',
  source: { ...NANOKA, ref: 'character/1304' },
  evidence: {
    quote: '今汐的衍射伤害加成提升{0}。',
    refs: ['skill_trees.4'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['作用于今汐自身的衍射伤害加成。'],
  verification: 'verified',
  notes: '{0}=20%。',
};

/** 今汐：固有技能凝神使变奏技能蟠龙清辉伤害倍率提升 50%。 */
const JINHSI_INHERENT_INTRO: MechanismDefinition = {
  id: 'jinhsi.inherent.intro-multiplier',
  version: '1.0.0',
  name: '凝神蟠龙清辉倍率提升',
  aliases: ['凝神', '蟠龙清辉'],
  kind: 'inherent-skill',
  characterIds: [1304],
  characterNames: ['今汐'],
  requiresChain: 0,
  scope: { characterIds: [1304], damageIds: ['1304402001'] },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 50 },
    },
  ],
  family: 'jinhsi.inherent.intro',
  source: { ...NANOKA, ref: 'character/1304' },
  evidence: {
    quote: '变奏技能蟠龙清辉伤害倍率提升{0}。',
    refs: ['skill_trees.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖变奏技能蟠龙清辉伤害条目 1304402001。'],
  verification: 'verified',
  notes: '{0}=50%。',
};

/** 夏空：固有技能使重击·四拍重奏伤害提升 30%。 */
const XIAKONG_INHERENT_HEAVY: MechanismDefinition = {
  id: 'xiakong.inherent.heavy-bonus',
  version: '1.0.0',
  name: '黎那汐塔之风四拍重奏增伤',
  aliases: ['黎那汐塔之风', '四拍重奏增伤'],
  kind: 'inherent-skill',
  characterIds: [1407],
  characterNames: ['夏空'],
  requiresChain: 0,
  scope: { characterIds: [1407], damageIds: ['1407103010', '1407103011'] },
  parameters: [],
  operations: [
    {
      id: 'bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'constant', value: 30 },
    },
  ],
  family: 'xiakong.inherent.heavy',
  source: { ...NANOKA, ref: 'character/1407' },
  evidence: {
    quote: '重击·四拍重奏造成的伤害提升{0}。',
    refs: ['skill_trees.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖四拍重奏伤害行的两个候选条目；不扩大到其他重击。'],
  verification: 'verified',
  notes: '{0}=30%。',
};

/** 渊武：固有技能决电使共鸣技能掀雷伤害倍率提升 40%。 */
const YUANWU_INHERENT_LIFT_THUNDER: MechanismDefinition = {
  id: 'yuanwu.inherent.lift-thunder-multiplier',
  version: '1.0.0',
  name: '决电掀雷倍率提升',
  aliases: ['决电', '掀雷'],
  kind: 'inherent-skill',
  characterIds: [1303],
  characterNames: ['渊武'],
  requiresChain: 0,
  scope: { characterIds: [1303], damageIds: ['1303904005'] },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 40 },
    },
  ],
  family: 'yuanwu.inherent.lift-thunder',
  source: { ...NANOKA, ref: 'character/1303' },
  evidence: {
    quote: '共鸣技能掀雷的伤害倍率获得提升{0}，并且削减怪物共振度的能力提升。',
    refs: ['skill_trees.4'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['仅纳入掀雷的伤害倍率提升；削减共振度不进入伤害模型。'],
  verification: 'verified',
  notes: '{0}=40%。',
};

/** 鉴心：固有技能形释无极使共鸣解放涤净力场伤害提升 20%。 */
const JIANXIN_INHERENT_LIBERATION: MechanismDefinition = {
  id: 'jianxin.inherent.liberation-bonus',
  version: '1.0.0',
  name: '形释无极涤净力场增伤',
  aliases: ['形释无极', '涤净力场增伤'],
  kind: 'inherent-skill',
  characterIds: [1405],
  characterNames: ['鉴心'],
  requiresChain: 0,
  scope: { characterIds: [1405], damageIds: ['1405041001', '1405042001'] },
  parameters: [],
  operations: [
    {
      id: 'bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'constant', value: 20 },
    },
  ],
  family: 'jianxin.inherent.liberation',
  source: { ...NANOKA, ref: 'character/1405' },
  evidence: {
    quote: '共鸣解放涤净力场伤害提升{0}。',
    refs: ['skill_trees.4'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['覆盖涤净力场的炸裂与持续伤害条目 1405041001/1405042001。'],
  verification: 'verified',
  notes: '{0}=20%。',
};

/** 衍射漂泊者：固有技能屏息使普攻浮声千斩·回声伤害提升 60%。 */
const ROVER_SPECTRO_INHERENT_ECHO: MechanismDefinition = {
  id: 'rover.spectro.inherent.echo-bonus',
  version: '1.0.0',
  name: '屏息回声增伤',
  aliases: ['屏息', '浮声千斩·回声'],
  kind: 'inherent-skill',
  characterIds: [1501, 1502],
  characterNames: ['漂泊者·衍射'],
  requiresChain: 0,
  scope: { characterIds: [1501, 1502], damageIds: ['1502005001', '1502005002'] },
  parameters: [],
  operations: [
    {
      id: 'bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'constant', value: 60 },
    },
  ],
  family: 'rover.spectro.inherent.echo',
  source: { ...NANOKA, ref: 'character/1502' },
  evidence: {
    quote: '普攻浮声千斩·回声的伤害提升{0}。',
    refs: ['skill_trees.4'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['覆盖浮声千斩·回声一段/二段伤害 1502005001/1502005002；两个衍射漂泊者角色共用该条目。'],
  verification: 'verified',
  notes: '{0}=60%。',
};

/** 椿：固有技能使普攻伤害加成提升 15%。 */
const CHUN_INHERENT_BASIC: MechanismDefinition = {
  id: 'chun.inherent.basic-bonus',
  version: '1.0.0',
  name: '侵占普攻伤害加成',
  aliases: ['侵占', '椿普攻加成'],
  kind: 'inherent-skill',
  characterIds: [1603],
  characterNames: ['椿'],
  requiresChain: 0,
  scope: { characterIds: [1603] },
  parameters: [],
  operations: [
    {
      id: 'basic-bonus',
      kind: 'statModifier',
      stat: 'basicDmg',
      amount: { formula: 'constant', value: 15 },
    },
  ],
  family: 'chun.inherent.basic',
  source: { ...NANOKA, ref: 'character/1603' },
  evidence: {
    quote: '普攻伤害加成提升{0}，普攻和普攻蔓舞、普攻烬华蔓舞的抗打断能力提升。',
    refs: ['skill_trees.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['仅纳入普攻伤害加成；抗打断不进入伤害模型。'],
  verification: 'verified',
  notes: '{0}=15%。',
};

/** 绯雪：共鸣链 3 使重击·寒簇·常世身和重击·枯霜·预求身倍率提升 160%。 */
const FEIXUE_CHAIN3_HEAVY: MechanismDefinition = {
  id: 'feixue.chain3.heavy-multiplier',
  version: '1.0.0',
  name: '我身无我亦无穷重击倍率提升',
  aliases: ['我身无我亦无穷', '寒簇常世身', '枯霜预求身'],
  kind: 'resonance-chain',
  characterIds: [1108],
  characterNames: ['绯雪'],
  requiresChain: 3,
  scope: {
    characterIds: [1108],
    damageIds: ['11080050030', '11080050070', '11081070010', '11081070020'],
  },
  parameters: [],
  operations: [
    {
      id: 'heavy-multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 160 },
    },
  ],
  family: 'feixue.chain3.heavy',
  source: { ...NANOKA, ref: 'character/1108' },
  evidence: {
    quote: '重击·寒簇·常世身和重击·枯霜·预求身的伤害倍率提升{1}。',
    refs: ['chains.3'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只纳入重击倍率提升条款；雪锈获取与霜渐效应异常倍率未纳入。'],
  verification: 'verified',
  notes: '{1}=160%。',
};

/** 卡卡罗：共鸣链 5 使变奏技能全境通缉及变奏技能「必要的手段」伤害提升 50%。 */
const CALCHARO_CHAIN5_INTRO: MechanismDefinition = {
  id: 'calcharo.chain5.intro-damage',
  version: '1.0.0',
  name: '替代协议变奏技能增伤',
  aliases: ['替代协议', '全境通缉', '必要的手段'],
  kind: 'resonance-chain',
  characterIds: [1301],
  characterNames: ['卡卡罗'],
  requiresChain: 5,
  scope: { characterIds: [1301], damageTypes: ['intro'] },
  parameters: [],
  operations: [
    {
      id: 'intro-bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'constant', value: 50 },
    },
  ],
  family: 'calcharo.chain5.intro',
  source: { ...NANOKA, ref: 'character/1301' },
  evidence: {
    quote: '变奏技能全境通缉及变奏技能「必要的手段」的伤害提升{0}。',
    refs: ['chains.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['作用于卡卡罗的变奏技能伤害加成。'],
  verification: 'verified',
  notes: '{0}=50%。',
};

/** 吟霖：共鸣链 1 使共鸣技能磁殛咆哮和召雷磁爆伤害提升 70%。 */
const YINLIN_CHAIN1_SKILL: MechanismDefinition = {
  id: 'yinlin.chain1.skill-bonus',
  version: '1.0.0',
  name: '矛盾的抉择技能增伤',
  aliases: ['矛盾的抉择', '磁殛咆哮', '召雷磁爆'],
  kind: 'resonance-chain',
  characterIds: [1302],
  characterNames: ['吟霖'],
  requiresChain: 1,
  scope: {
    characterIds: [1302],
    damageIds: ['1302020001', '1302021001', '1302021010'],
  },
  parameters: [],
  operations: [
    {
      id: 'skill-bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'constant', value: 70 },
    },
  ],
  family: 'yinlin.chain1.skill',
  source: { ...NANOKA, ref: 'character/1302' },
  evidence: {
    quote: '共鸣技能磁殛咆哮和召雷磁爆伤害提升{0}。',
    refs: ['chains.1'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只覆盖磁殛咆哮与召雷磁爆三个伤害条目；同属共鸣技能的磁殛爆发 1302020030 不在本条范围。'],
  verification: 'verified',
  notes: '{0}=70%。',
};

/** 漂泊者·导电：共鸣链 6 使共鸣技能千声翻涌和雷陨伤害倍率提升 20%。 */
const ROVER_ELECTRO_CHAIN6_SKILLS: MechanismDefinition = {
  id: 'rover.electro.chain6.skill-multiplier',
  version: '1.0.0',
  name: '匣中心渊千声翻涌雷陨倍率提升',
  aliases: ['匣中心渊', '千声翻涌', '雷陨'],
  kind: 'resonance-chain',
  characterIds: [1310],
  characterNames: ['漂泊者·导电'],
  requiresChain: 6,
  scope: {
    characterIds: [1310],
    damageIds: [
      '13091250010',
      '13091170100',
      '13091170200',
      '13091170300',
      '13091180100',
      '13091180200',
      '13091190100',
      '13091190200',
      '13091200100',
      '13091200200',
      '13091210010',
      '13091210020',
      '13091210030',
      '13091210040',
      '13091210050',
      '13091210060',
      '13091260010',
      '13091260020',
      '13091160100',
      '13091220010',
      '13091230010',
      '13091240010',
      '13091240020',
      '13091240030',
      '13091140100',
      '13091150100',
      '13091130100',
      '13091110500',
    ],
  },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 20 },
    },
  ],
  family: 'rover.electro.chain6.skills',
  source: { ...NANOKA, ref: 'character/1310' },
  evidence: {
    quote: '共鸣技能千声翻涌和雷陨伤害倍率提升{0}。',
    refs: ['chains.6'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['覆盖千声翻涌全部伤害条目与雷陨；非伤害条目不纳入。'],
  verification: 'verified',
  notes: '{0}=20%。',
};

/** 漂泊者·气动：共鸣链 3 使气动伤害加成提升 15%（两个气动漂泊者共用）。 */
const ROVER_AERO_CHAIN3_AERO: MechanismDefinition = {
  id: 'rover.aero.chain3.aero-bonus',
  version: '1.0.0',
  name: '虚相陷落于掌中气动加成',
  aliases: ['虚相陷落于掌中', '气动伤害加成提升'],
  kind: 'resonance-chain',
  characterIds: [1406, 1408],
  characterNames: ['漂泊者·气动'],
  requiresChain: 3,
  scope: { characterIds: [1406, 1408] },
  parameters: [],
  operations: [
    {
      id: 'aero-bonus',
      kind: 'statModifier',
      stat: 'elementDmg:气动',
      amount: { formula: 'constant', value: 15 },
    },
  ],
  family: 'rover.aero.chain3.aero',
  source: { ...NANOKA, ref: 'character/1406' },
  evidence: {
    quote: '气动伤害加成提升{0}。',
    refs: ['chains.3'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['两个气动漂泊者角色共用该伤害条目与规则。'],
  verification: 'verified',
  notes: '{0}=15%。',
};

/** 漂泊者·气动：共鸣链 5 使共鸣解放万象归墟伤害倍率提升 20%。 */
const ROVER_AERO_CHAIN5_LIBERATION: MechanismDefinition = {
  id: 'rover.aero.chain5.liberation-multiplier',
  version: '1.0.0',
  name: '生灭交错于来路万象归墟倍率提升',
  aliases: ['生灭交错于来路', '万象归墟'],
  kind: 'resonance-chain',
  characterIds: [1406, 1408],
  characterNames: ['漂泊者·气动'],
  requiresChain: 5,
  scope: { characterIds: [1406, 1408], damageIds: ['1406301001'] },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 20 },
    },
  ],
  family: 'rover.aero.chain5.liberation',
  source: { ...NANOKA, ref: 'character/1406' },
  evidence: {
    quote: '共鸣解放万象归墟伤害倍率提升{0}。',
    refs: ['chains.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['覆盖万象归墟伤害条目 1406301001；两个气动漂泊者共用。'],
  verification: 'verified',
  notes: '{0}=20%。',
};

/** 漂泊者·气动：共鸣链 6 使共鸣技能缥缈无相伤害倍率提升 30%。 */
const ROVER_AERO_CHAIN6_SKILL: MechanismDefinition = {
  id: 'rover.aero.chain6.skill-multiplier',
  version: '1.0.0',
  name: '万象崩落于风间缥缈无相倍率提升',
  aliases: ['万象崩落于风间', '缥缈无相'],
  kind: 'resonance-chain',
  characterIds: [1406, 1408],
  characterNames: ['漂泊者·气动'],
  requiresChain: 6,
  scope: {
    characterIds: [1406, 1408],
    damageIds: ['1406202001', '1406202002'],
  },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 30 },
    },
  ],
  family: 'rover.aero.chain6.skill',
  source: { ...NANOKA, ref: 'character/1406' },
  evidence: {
    quote: '共鸣技能缥缈无相伤害倍率提升{0}。',
    refs: ['chains.6'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['覆盖缥缈无相第一段/第二段伤害 1406202001/1406202002；两个气动漂泊者共用。'],
  verification: 'verified',
  notes: '{0}=30%。',
};

/** 漂泊者·衍射：共鸣链 2 使衍射伤害加成提升 20%。 */
const ROVER_SPECTRO_CHAIN2_SPECTRO: MechanismDefinition = {
  id: 'rover.spectro.chain2.spectro-bonus',
  version: '1.0.0',
  name: '微物细语衍射加成',
  aliases: ['微物细语', '衍射伤害加成提升'],
  kind: 'resonance-chain',
  characterIds: [1501, 1502],
  characterNames: ['漂泊者·衍射'],
  requiresChain: 2,
  scope: { characterIds: [1501, 1502] },
  parameters: [],
  operations: [
    {
      id: 'spectro-bonus',
      kind: 'statModifier',
      stat: 'elementDmg:衍射',
      amount: { formula: 'constant', value: 20 },
    },
  ],
  family: 'rover.spectro.chain2.spectro',
  source: { ...NANOKA, ref: 'character/1501' },
  evidence: {
    quote: '漂泊者的衍射伤害加成提升{0}。',
    refs: ['chains.2'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['两个衍射漂泊者角色共用该规则。'],
  verification: 'verified',
  notes: '{0}=20%。',
};

/** 漂泊者·衍射：共鸣链 5 使共鸣解放伤害加成提升 40%。 */
const ROVER_SPECTRO_CHAIN5_LIBERATION: MechanismDefinition = {
  id: 'rover.spectro.chain5.liberation-bonus',
  version: '1.0.0',
  name: '回声流转解放加成',
  aliases: ['回声流转', '共鸣解放伤害加成提升'],
  kind: 'resonance-chain',
  characterIds: [1501, 1502],
  characterNames: ['漂泊者·衍射'],
  requiresChain: 5,
  scope: { characterIds: [1501, 1502], damageTypes: ['liberation'] },
  parameters: [],
  operations: [
    {
      id: 'liberation-bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'constant', value: 40 },
    },
  ],
  family: 'rover.spectro.chain5.liberation',
  source: { ...NANOKA, ref: 'character/1501' },
  evidence: {
    quote: '共鸣解放伤害加成提升{0}。',
    refs: ['chains.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['作用于两个衍射漂泊者角色的全部共鸣解放伤害。'],
  verification: 'verified',
  notes: '{0}=40%。',
};

/** 灯灯：共鸣链 4 使普攻伤害加成提升 30%。 */
const DENGDENG_CHAIN4_BASIC: MechanismDefinition = {
  id: 'dengdeng.chain4.basic-bonus',
  version: '1.0.0',
  name: '灯灯正为您派送普攻加成',
  aliases: ['灯灯正为您派送', '普攻伤害加成提升'],
  kind: 'resonance-chain',
  characterIds: [1504],
  characterNames: ['灯灯'],
  requiresChain: 4,
  scope: { characterIds: [1504], damageTypes: ['basic'] },
  parameters: [],
  operations: [
    {
      id: 'basic-bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'constant', value: 30 },
    },
  ],
  family: 'dengdeng.chain4.basic',
  source: { ...NANOKA, ref: 'character/1504' },
  evidence: {
    quote: '灯灯普攻伤害加成提升{0}。',
    refs: ['chains.4'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['作用于灯灯的全部普攻伤害。'],
  verification: 'verified',
  notes: '{0}=30%。',
};

/** 陆·赫斯：共鸣链 2 使共鸣解放于永冻中释义伤害倍率提升 60%。 */
const LUHESI_CHAIN2_LIBERATION: MechanismDefinition = {
  id: 'luhesi.chain2.liberation-multiplier',
  version: '1.0.0',
  name: '眼底尚有雪崩未止解放倍率提升',
  aliases: ['眼底尚有雪崩未止', '于永冻中释义'],
  kind: 'resonance-chain',
  characterIds: [1510],
  characterNames: ['陆·赫斯'],
  requiresChain: 2,
  scope: { characterIds: [1510], damageIds: ['1510801010', '1510801110'] },
  parameters: [],
  operations: [
    {
      id: 'multiplier',
      kind: 'damageEffect',
      effectKind: 'multiplierBoost',
      amount: { formula: 'constant', value: 60 },
    },
  ],
  family: 'luhesi.chain2.liberation',
  source: { ...NANOKA, ref: 'character/1510' },
  evidence: {
    quote: '共鸣解放于永冻中释义伤害倍率提升{0}，该倍率提升效果与【终局之释义】的倍率提升效果相互叠加。',
    refs: ['chains.2'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只纳入于永冻中释义的倍率提升；谐度破坏增幅/伤害加深条款未纳入。'],
  verification: 'verified',
  notes: '{0}=60%。',
};

/** 丹瑾：共鸣链 3 使共鸣解放伤害加成提升 30%。 */
const DANJIN_CHAIN3_LIBERATION: MechanismDefinition = {
  id: 'danjin.chain3.liberation-bonus',
  version: '1.0.0',
  name: '刹那芳华不长久解放加成',
  aliases: ['刹那芳华不长久', '共鸣解放伤害加成提升'],
  kind: 'resonance-chain',
  characterIds: [1602],
  characterNames: ['丹瑾'],
  requiresChain: 3,
  scope: { characterIds: [1602], damageTypes: ['liberation'] },
  parameters: [],
  operations: [
    {
      id: 'liberation-bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'constant', value: 30 },
    },
  ],
  family: 'danjin.chain3.liberation',
  source: { ...NANOKA, ref: 'character/1602' },
  evidence: {
    quote: '共鸣解放伤害加成提升{0}。',
    refs: ['chains.3'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['作用于丹瑾的全部共鸣解放伤害。'],
  verification: 'verified',
  notes: '{0}=30%。',
};

/** 云琅（谐振 1 阶）：附加集谐·偏移后按层获得气动伤害加成。 */
const YUNLANG_OFFSET_STACK: MechanismDefinition = {
  id: 'weapon.21020106.offset-stack-bonus',
  version: '1.0.0',
  name: '云琅集谐偏移气动加成',
  aliases: ['云琅', '清宵专武', '集谐偏移气动加成'],
  kind: 'weapon',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'weapon', id: 21020106 },
  requiresConditions: ['weapon:21020106:offset-active'],
  scope: {},
  parameters: [
    {
      id: 'stacks',
      name: '云琅气动加成层数',
      aliases: ['气动层数', '集谐偏移层数'],
      unit: 'count',
      min: 0,
      max: 5,
      integer: true,
      default: 5,
      source: 'player',
      description: '附加集谐·偏移后获得的层数；最多 5 层，每层气动伤害加成 11.2%。',
    },
  ],
  operations: [
    {
      id: 'aero-per-stack',
      kind: 'statModifier',
      stat: 'elementDmg:气动',
      amount: { formula: 'perStack', perStack: 11.2, parameter: 'stacks' },
    },
  ],
  family: 'weapon.21020106.stack',
  source: { ...NANOKA, ref: 'weapon/21020106' },
  evidence: {
    quote: '附加集谐偏移后，获得气动伤害加成提升{1}，持续{2}秒，最多叠加{3}层，该效果每{4}秒可触发1次。',
    refs: ['weapon/21020106.effect'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '按谐振 1 阶数值；模板默认武器谐振 1 阶。',
    '静态“攻击提升12%”已由模板重建计入，本条不重复收录。',
    '玩家声明已附加集谐·偏移且效果覆盖命中；层数默认 5，可调低；不推导 0.5 秒触发间隔与持续时间。',
  ],
  verification: 'verified',
  notes: '{1}=11.2%，{2}=2秒，{3}=5，{4}=0.5秒。',
};

/** 云琅（谐振 1 阶）：叠满 5 层后，效果持续期间气动伤害无视 10% 防御。 */
const YUNLANG_MAX_STACK_DEFENSE: MechanismDefinition = {
  id: 'weapon.21020106.max-stack-defense-ignore',
  version: '1.0.0',
  name: '云琅满层气动无视防御',
  aliases: ['云琅无视防御', '云琅满层', '气动无视防御'],
  kind: 'weapon',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'weapon', id: 21020106 },
  timing: { durationSeconds: 30 },
  requiresConditions: ['weapon:21020106:max-stack-active'],
  scope: { elements: ['气动'] },
  parameters: [],
  operations: [
    {
      id: 'ignore-defense',
      kind: 'damageEffect',
      effectKind: 'ignoreDefense',
      amount: { formula: 'constant', value: 10 },
    },
  ],
  family: 'weapon.21020106.max-stack',
  source: { ...NANOKA, ref: 'weapon/21020106' },
  evidence: {
    quote:
      '达到上限后，获得下列效果：·该气动伤害加成提升效果持续时间延长至{5}秒。·效果持续期间，气动伤害无视目标{6}的防御。',
    refs: ['weapon/21020106.effect'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '按谐振 1 阶数值；需要玩家另行确认已叠满 5 层且效果仍覆盖命中。',
    '只作用于气动伤害条目；持续时间延长由同一条件覆盖，不单独建模。',
  ],
  verification: 'verified',
  notes: '{5}=30秒，{6}=10%。',
};

/** 赝作的矮星（谐振 1 阶）：附加聚爆效应或集谐·偏移后，共鸣解放伤害加成提升 36%。 */
const FAKED_STAR_LIBERATION: MechanismDefinition = {
  id: 'weapon.21050076.liberation-bonus',
  version: '1.0.0',
  name: '赝作的矮星解放增伤',
  aliases: ['赝作的矮星', '达妮娅专武', '解放伤害加成'],
  kind: 'weapon',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'weapon', id: 21050076 },
  timing: { durationSeconds: 5 },
  requiresConditions: ['weapon:21050076:self-buff-active'],
  scope: { damageTypes: ['liberation'] },
  parameters: [],
  operations: [
    {
      id: 'liberation-bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'constant', value: 36 },
    },
  ],
  family: 'weapon.21050076.self',
  source: { ...NANOKA, ref: 'weapon/21050076' },
  evidence: {
    quote: '附加聚爆效应或集谐·偏移后，共鸣解放伤害加成提升{1}，持续{2}秒。',
    refs: ['weapon/21050076.effect'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '按谐振 1 阶数值；静态“攻击提升12%”已由模板重建计入。',
    '玩家声明佩戴者已附加聚爆效应或集谐·偏移且 5 秒效果覆盖共鸣解放命中；不推导持续时间。',
    '同行“队伍中的角色附加...后该角色攻击提升24%”需要按触发者动态选定目标，当前规则未纳入。',
  ],
  verification: 'verified',
  notes: '{0}=12%，{1}=36%，{2}=5秒，{3}=24%，{4}=15秒。',
};

/** 宙算仪轨（谐振 1 阶）：造成治疗时，附近队伍全体暴击伤害提升 20%。 */
const ORRERY_HEAL_CRIT_DAMAGE: MechanismDefinition = {
  id: 'weapon.21010066.heal-crit-damage',
  version: '1.0.0',
  name: '宙算仪轨治疗暴伤提升',
  aliases: ['宙算仪轨', '莫宁专武', '治疗暴击伤害'],
  kind: 'weapon',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'weapon', id: 21010066 },
  timing: { durationSeconds: 4 },
  requiresConditions: ['weapon:21010066:heal-triggered'],
  scope: { team: true },
  parameters: [],
  operations: [
    {
      id: 'team-crit-damage',
      kind: 'damageEffect',
      effectKind: 'critDamageBonus',
      amount: { formula: 'constant', value: 20 },
    },
  ],
  family: 'weapon.21010066.heal',
  source: { ...NANOKA, ref: 'weapon/21010066' },
  evidence: {
    quote: '造成治疗时，使附近队伍中所有角色的暴击伤害提升{4}，持续{5}秒，同名效果之间不可叠加。',
    refs: ['weapon/21010066.effect'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '按谐振 1 阶数值；静态“防御提升16%”已由模板重建计入。',
    '玩家声明佩戴者已造成治疗且 4 秒效果覆盖命中；不推导治疗频率与覆盖率。',
    '协奏能量回复不进入伤害模型；同名不可叠加按单实例处理。',
  ],
  verification: 'verified',
  notes: '{0}=16%，{1}=8，{2}=20秒，{3}=1，{4}=20%，{5}=4秒。',
};

/** 清邪荡煞之心 5 件套：为敌人添加集谐·偏移时，自身暴击伤害 +20%、气动伤害 +30%。 */
const CLEAR_EVIL_HEART_PIECE5: MechanismDefinition = {
  id: 'sonata.34.piece5',
  version: '1.0.0',
  name: '清邪荡煞之心五件套增益',
  aliases: ['清邪荡煞之心', '清宵套装', '集谐偏移套装'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 34, pieces: 5 },
  timing: { durationSeconds: 15 },
  requiresConditions: ['sonata:34:offset-applied'],
  scope: {},
  parameters: [],
  operations: [
    {
      id: 'crit-damage',
      kind: 'damageEffect',
      effectKind: 'critDamageBonus',
      amount: { formula: 'constant', value: 20 },
    },
    {
      id: 'aero-bonus',
      kind: 'statModifier',
      stat: 'elementDmg:气动',
      amount: { formula: 'constant', value: 30 },
    },
  ],
  family: 'sonata.34.piece5',
  source: { ...NANOKA, ref: 'sonata/34' },
  evidence: {
    quote: '角色为敌人添加【集谐·偏移】时，自身暴击伤害提升{0}，气动伤害提升{1}，持续{2}秒。',
    refs: ['sonata/34.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家声明佩戴者已为敌人添加【集谐·偏移】且 15 秒效果覆盖命中；不推导覆盖率。',
    '2 件套气动伤害提升 10% 已由模板静态档计入，本条不重复收录。',
  ],
  verification: 'verified',
  notes: '{0}=20%，{1}=30%，{2}=15秒。',
};

/** 斑驳粉饰之沫 5 件套：为敌人添加聚爆效应时，自身热熔伤害提升 10%。 */
const MOTLEY_PIECE5: MechanismDefinition = {
  id: 'sonata.28.piece5.self',
  version: '1.0.0',
  name: '斑驳粉饰之沫五件套自身增益',
  aliases: ['斑驳粉饰之沫', '达妮娅套装', '聚爆效应热熔'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 28, pieces: 5 },
  timing: { durationSeconds: 15 },
  requiresConditions: ['sonata:28:burst-applied'],
  scope: {},
  parameters: [],
  operations: [
    {
      id: 'pyro-bonus',
      kind: 'statModifier',
      stat: 'elementDmg:热熔',
      amount: { formula: 'constant', value: 10 },
    },
  ],
  family: 'sonata.28.piece5',
  source: { ...NANOKA, ref: 'sonata/28' },
  evidence: {
    quote: '角色为敌人添加【聚爆效应】时，自身获得下述效果：热熔伤害提升{0}，持续{1}秒。',
    refs: ['sonata/28.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家声明佩戴者已为敌人添加【聚爆效应】且 15 秒效果覆盖命中；不推导覆盖率。',
    '2 件套热熔伤害提升 10% 已由模板静态档计入；延奏后下一个登场角色的热熔加成需要动态目标，未纳入。',
  ],
  verification: 'verified',
  notes: '{0}=10%，{1}=15秒。',
};

/** 星构寻辉之环 5 件套：治疗队伍角色时，按偏谐值累积效率提升全队攻击。 */
const STAR_ORBIT_PIECE5: MechanismDefinition = {
  id: 'sonata.25.piece5',
  version: '1.0.0',
  name: '星构寻辉之环五件套攻击提升',
  aliases: ['星构寻辉之环', '莫宁套装', '偏谐值累积效率'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 25, pieces: 5 },
  timing: { durationSeconds: 4 },
  requiresConditions: ['sonata:25:heal-triggered'],
  scope: { team: true },
  parameters: [
    {
      id: 'offTuneRate',
      name: '偏谐值累积效率',
      aliases: ['偏谐效率', '累积效率'],
      unit: 'percent',
      min: 0,
      max: 500,
      default: 100,
      source: 'player',
      description: '佩戴者当前的偏谐值累积效率百分比；每 1% 提升队伍攻击 0.2%，上限 25%。',
    },
  ],
  operations: [
    {
      id: 'team-attack',
      kind: 'statModifier',
      stat: 'atkPct',
      amount: { formula: 'linearCap', offset: 0, perUnit: 0.2, parameter: 'offTuneRate', cap: 25 },
    },
  ],
  family: 'sonata.25.piece5',
  source: { ...NANOKA, ref: 'sonata/25' },
  evidence: {
    quote:
      '为队伍中角色提供治疗时，自身每{0}的偏谐值累积效率使队伍中角色攻击提升{1}，上限{2}，持续{3}秒，同名效果之间不可叠加。',
    refs: ['sonata/25.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家声明佩戴者已为队伍角色提供治疗且 4 秒效果覆盖命中；不推导治疗频率与覆盖率。',
    '偏谐值累积效率默认 100%（模板值），由玩家按实际面板调整；按每 1% 提升 0.2% 线性换算并封顶 25%。',
    '2 件套治疗效果提升 10% 已由模板静态档计入；同名效果不可叠加按单实例处理。',
  ],
  verification: 'verified',
  notes: '{0}=1%，{1}=0.2%，{2}=25%，{3}=4秒。',
};

/** 熔山裂谷 5 件套：使用共鸣技能时，热熔伤害提升 30%。 */
const SONATA_2_PIECE5: MechanismDefinition = {
  id: 'sonata.2.piece5',
  version: '1.0.0',
  name: '熔山裂谷五件套热熔增益',
  aliases: ['熔山裂谷', '热熔套装', '共鸣技能热熔'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 2, pieces: 5 },
  timing: { durationSeconds: 15 },
  requiresConditions: ['sonata:2:skill-cast'],
  scope: {},
  parameters: [],
  operations: [
    {
      id: 'pyro-bonus',
      kind: 'statModifier',
      stat: 'elementDmg:热熔',
      amount: { formula: 'constant', value: 30 },
    },
  ],
  family: 'sonata.2.piece5',
  source: { ...NANOKA, ref: 'sonata/2' },
  evidence: {
    quote: '使用共鸣技能时，热熔伤害提升{0}，持续{1}秒。',
    refs: ['sonata/2.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家声明施放共鸣技能后 15 秒效果覆盖命中；不推导覆盖率。',
    '2 件套热熔伤害提升 10% 已由模板静态档计入，本条不重复收录。',
  ],
  verification: 'verified',
  notes: '{0}=30%，{1}=15秒。',
};

/** 啸谷长风 5 件套：使用变奏技能登场时，气动伤害提升 30%。 */
const SONATA_4_PIECE5: MechanismDefinition = {
  id: 'sonata.4.piece5',
  version: '1.0.0',
  name: '啸谷长风五件套气动增益',
  aliases: ['啸谷长风', '气动套装', '登场气动'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 4, pieces: 5 },
  requiresConditions: ['sonata:4:intro-cast'],
  scope: {},
  parameters: [],
  operations: [
    {
      id: 'aero-bonus',
      kind: 'statModifier',
      stat: 'elementDmg:气动',
      amount: { formula: 'constant', value: 30 },
    },
  ],
  family: 'sonata.4.piece5',
  source: { ...NANOKA, ref: 'sonata/4' },
  evidence: {
    quote: '使用变奏技能登场时，气动伤害提升{0}，持续{1}秒。',
    refs: ['sonata/4.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家声明已通过变奏技能登场且 15 秒效果覆盖命中；不推导覆盖率。',
    '2 件套气动伤害提升 10% 已由模板静态档计入，本条不重复收录。',
  ],
  verification: 'verified',
  notes: '{0}=30%，{1}=15秒。',
};

/** 浮星祛暗 5 件套：使用变奏技能登场时，衍射伤害提升 30%。 */
const SONATA_5_PIECE5: MechanismDefinition = {
  id: 'sonata.5.piece5',
  version: '1.0.0',
  name: '浮星祛暗五件套衍射增益',
  aliases: ['浮星祛暗', '衍射套装', '登场衍射'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 5, pieces: 5 },
  requiresConditions: ['sonata:5:intro-cast'],
  scope: {},
  parameters: [],
  operations: [
    {
      id: 'spectro-bonus',
      kind: 'statModifier',
      stat: 'elementDmg:衍射',
      amount: { formula: 'constant', value: 30 },
    },
  ],
  family: 'sonata.5.piece5',
  source: { ...NANOKA, ref: 'sonata/5' },
  evidence: {
    quote: '使用变奏技能登场时，衍射伤害提升{0}，持续{1}秒。',
    refs: ['sonata/5.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家声明已通过变奏技能登场且 15 秒效果覆盖命中；不推导覆盖率。',
    '2 件套衍射伤害提升 10% 已由模板静态档计入，本条不重复收录。',
  ],
  verification: 'verified',
  notes: '{0}=30%，{1}=15秒。',
};

/** 隐世回光 5 件套：治疗友方时，全队攻击提升 15%。 */
const SONATA_7_PIECE5: MechanismDefinition = {
  id: 'sonata.7.piece5',
  version: '1.0.0',
  name: '隐世回光五件套全队攻击提升',
  aliases: ['隐世回光', '治疗套装', '全队攻击'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 7, pieces: 5 },
  requiresConditions: ['sonata:7:heal-ally'],
  scope: { team: true },
  parameters: [],
  operations: [
    {
      id: 'team-attack',
      kind: 'statModifier',
      stat: 'atkPct',
      amount: { formula: 'constant', value: 15 },
    },
  ],
  family: 'sonata.7.piece5',
  source: { ...NANOKA, ref: 'sonata/7' },
  evidence: {
    quote: '自身为友方提供治疗时，全队共鸣者攻击提升{0}，持续{1}秒。',
    refs: ['sonata/7.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家声明佩戴者已为友方提供治疗且 30 秒效果覆盖命中；不推导治疗频率与覆盖率。',
    '2 件套治疗效果提升 10% 已由模板静态档计入。',
  ],
  verification: 'verified',
  notes: '{0}=15%，{1}=30秒。',
};

/** 无惧浪涛之勇 5 件套：攻击提升 15%（同套另有共鸣效率达标后的全属性伤害提升）。 */
const SONATA_14_PIECE5_ATTACK: MechanismDefinition = {
  id: 'sonata.14.piece5.attack',
  version: '1.0.0',
  name: '无惧浪涛之勇五件套攻击提升',
  aliases: ['无惧浪涛之勇', '攻击提升五件套'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 14, pieces: 5 },
  scope: {},
  parameters: [],
  operations: [
    {
      id: 'attack',
      kind: 'statModifier',
      stat: 'atkPct',
      amount: { formula: 'constant', value: 15 },
    },
  ],
  family: 'sonata.14.piece5.attack',
  source: { ...NANOKA, ref: 'sonata/14' },
  evidence: {
    quote: '角色攻击提升{0}，共鸣效率达到{1}后，当前角色全属性伤害提升{2}。',
    refs: ['sonata/14.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '只纳入第一条常驻“角色攻击提升15%”；全属性伤害提升另见 sonata.14.piece5.energy-250。',
    '2 件套共鸣效率提升 10% 已由模板静态档计入。',
  ],
  verification: 'verified',
  notes: '{0}=15%，{1}=250%，{2}=30%。',
};

/** 无惧浪涛之勇 5 件套：共鸣效率达到 250% 后，当前角色全属性伤害提升 30%。 */
const SONATA_14_PIECE5_ENERGY: MechanismDefinition = {
  id: 'sonata.14.piece5.energy-250',
  version: '1.0.0',
  name: '无惧浪涛之勇五件套属性增伤',
  aliases: ['无惧浪涛之勇', '共鸣效率250', '全属性伤害提升'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 14, pieces: 5 },
  requiresConditions: ['sonata:14:energy-250'],
  scope: {},
  parameters: [],
  operations: [
    {
      id: 'all-damage',
      kind: 'statModifier',
      stat: 'allDmg',
      amount: { formula: 'constant', value: 30 },
    },
  ],
  family: 'sonata.14.piece5.energy',
  source: { ...NANOKA, ref: 'sonata/14' },
  evidence: {
    quote: '角色攻击提升{0}，共鸣效率达到{1}后，当前角色全属性伤害提升{2}。',
    refs: ['sonata/14.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家声明当前共鸣效率已达到 250% 且效果覆盖命中；本条只纳入全属性伤害提升 30%。',
    '常驻攻击提升由 sonata.14.piece5.attack 单独承担，避免重复。',
  ],
  verification: 'verified',
  notes: '{0}=15%，{1}=250%，{2}=30%。',
};

/** 愿戴荣光之旅 5 件套：命中风蚀敌人时，自身暴击与气动伤害提升。 */
const SONATA_17_PIECE5: MechanismDefinition = {
  id: 'sonata.17.piece5',
  version: '1.0.0',
  name: '愿戴荣光之旅五件套增益',
  aliases: ['愿戴荣光之旅', '风蚀套装', '气动暴击'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 17, pieces: 5 },
  requiresConditions: ['sonata:17:wind-eroded-hit'],
  scope: {},
  parameters: [],
  operations: [
    {
      id: 'crit-rate',
      kind: 'statModifier',
      stat: 'critRate',
      amount: { formula: 'constant', value: 10 },
    },
    {
      id: 'aero-bonus',
      kind: 'statModifier',
      stat: 'elementDmg:气动',
      amount: { formula: 'constant', value: 30 },
    },
  ],
  family: 'sonata.17.piece5',
  source: { ...NANOKA, ref: 'sonata/17' },
  evidence: {
    quote: '攻击命中存在【风蚀效应】的敌人时，自身暴击提升{0}，气动伤害提升{1}，持续{2}秒。',
    refs: ['sonata/17.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家声明已命中存在【风蚀效应】的敌人且 10 秒效果覆盖命中；不推导敌人状态与覆盖率。',
    '2 件套气动伤害提升 10% 已由模板静态档计入。',
  ],
  verification: 'verified',
  notes: '{0}=10%，{1}=30%，{2}=10秒。',
};

/** 长路启航之星 5 件套：添加聚爆效应或震谐·偏移时，自身暴击与热熔伤害提升。 */
const SONATA_27_PIECE5: MechanismDefinition = {
  id: 'sonata.27.piece5',
  version: '1.0.0',
  name: '长路启航之星五件套增益',
  aliases: ['长路启航之星', '聚爆套装', '热熔暴击'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 27, pieces: 5 },
  requiresConditions: ['sonata:27:fusion-or-offset-applied'],
  scope: {},
  parameters: [],
  operations: [
    {
      id: 'crit-rate',
      kind: 'statModifier',
      stat: 'critRate',
      amount: { formula: 'constant', value: 20 },
    },
    {
      id: 'pyro-bonus',
      kind: 'statModifier',
      stat: 'elementDmg:热熔',
      amount: { formula: 'constant', value: 20 },
    },
  ],
  family: 'sonata.27.piece5',
  source: { ...NANOKA, ref: 'sonata/27' },
  evidence: {
    quote: '角色为敌人添加【聚爆效应】或【震谐·偏移】时，自身暴击提升{0}，热熔伤害提升{1}，持续{2}秒。',
    refs: ['sonata/27.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家声明已为敌人添加聚爆效应或震谐·偏移且 8 秒效果覆盖命中；不推导覆盖率。',
    '2 件套热熔伤害提升 10% 已由模板静态档计入。',
  ],
  verification: 'verified',
  notes: '{0}=20%，{1}=20%，{2}=8秒。',
};

/** 剪心辑梦之影 5 件套：添加震谐/集谐·偏移时，全队谐度破坏增幅提升 20 点。 */
const SONATA_31_PIECE5: MechanismDefinition = {
  id: 'sonata.31.piece5',
  version: '1.0.0',
  name: '剪心辑梦之影五件套增幅提升',
  aliases: ['剪心辑梦之影', '谐度破坏增幅', '偏移套装'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 31, pieces: 5 },
  requiresConditions: ['sonata:31:offset-applied'],
  scope: { team: true },
  parameters: [],
  operations: [
    {
      id: 'team-break-bonus',
      kind: 'statModifier',
      stat: 'breakBonus',
      amount: { formula: 'constant', value: 20 },
    },
  ],
  family: 'sonata.31.piece5',
  source: { ...NANOKA, ref: 'sonata/31' },
  evidence: {
    quote:
      '角色为敌人添加【震谐·偏移】或【集谐·偏移】时，队伍中角色谐度破坏增幅提升{0}点，持续{1}秒，同名效果之间不可叠加。',
    refs: ['sonata/31.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家声明已为敌人添加震谐·偏移或集谐·偏移且 30 秒效果覆盖命中；不推导覆盖率。',
    '2 件套攻击提升 10% 已由模板静态档计入；同名不可叠加按单实例处理。',
  ],
  verification: 'verified',
  notes: '{0}=20点，{1}=30秒。',
};

/** 衔梦照世之心 5 件套：添加电磁效应或同奏/响应同奏时，自身暴击与导电伤害提升。 */
const SONATA_36_PIECE5: MechanismDefinition = {
  id: 'sonata.36.piece5',
  version: '1.0.0',
  name: '衔梦照世之心五件套增益',
  aliases: ['衔梦照世之心', '电磁套装', '导电暴击'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 36, pieces: 5 },
  requiresConditions: ['sonata:36:electromagnetic-or-resonance'],
  scope: {},
  parameters: [],
  operations: [
    {
      id: 'crit-rate',
      kind: 'statModifier',
      stat: 'critRate',
      amount: { formula: 'constant', value: 15 },
    },
    {
      id: 'electro-bonus',
      kind: 'statModifier',
      stat: 'elementDmg:导电',
      amount: { formula: 'constant', value: 22.5 },
    },
  ],
  family: 'sonata.36.piece5',
  source: { ...NANOKA, ref: 'sonata/36' },
  evidence: {
    quote: '角色为敌人添加【电磁效应】时，或自身获得同奏、响应同奏时，自身暴击提升{0}，导电伤害提升{1}，持续{2}秒。',
    refs: ['sonata/36.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家声明已为敌人添加电磁效应或自身获得同奏/响应同奏且 30 秒效果覆盖命中；不推导覆盖率。',
    '2 件套导电伤害提升 10% 已由模板静态档计入。',
  ],
  verification: 'verified',
  notes: '{0}=15%，{1}=22.5%，{2}=30秒。',
};

/** 赝作的矮星（谐振 1 阶）：效果生效期间，触发聚爆/偏移的队伍角色攻击提升 24%。 */
const FAKED_STAR_TEAM_ATTACK: MechanismDefinition = {
  id: 'weapon.21050076.team-attack',
  version: '1.0.0',
  name: '赝作的矮星队友攻击提升',
  aliases: ['赝作的矮星', '达妮娅专武', '队伍攻击提升'],
  kind: 'weapon',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'weapon', id: 21050076 },
  timing: { durationSeconds: 15 },
  requiresConditions: ['weapon:21050076:ally-proc-active'],
  scope: { selectedTargets: true },
  parameters: [],
  operations: [
    {
      id: 'ally-attack',
      kind: 'statModifier',
      stat: 'atkPct',
      amount: { formula: 'constant', value: 24 },
    },
  ],
  family: 'weapon.21050076.team',
  source: { ...NANOKA, ref: 'weapon/21050076' },
  evidence: {
    quote:
      '该效果生效期间，队伍中的角色附加聚爆效应或集谐·偏移后，该角色攻击提升{3}，持续{4}秒，同名效果之间不可叠加。',
    refs: ['weapon/21050076.effect'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家选择实际附加聚爆效应或集谐·偏移的队伍角色作为受益角色，并确认 15 秒效果覆盖命中。',
    '需要先由佩戴者触发武器自身效果；按谐振 1 阶数值，不推导切人顺序与覆盖率。',
  ],
  verification: 'verified',
  notes: '{3}=24%，{4}=15秒。',
};

/** 轻云出月 5 件套：使用延奏技能后，下一个登场角色攻击提升 22.5%。 */
const SONATA_8_PIECE5: MechanismDefinition = {
  id: 'sonata.8.piece5',
  version: '1.0.0',
  name: '轻云出月五件套登场攻击提升',
  aliases: ['轻云出月', '延奏套装', '下一个登场角色'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 8, pieces: 5 },
  timing: { durationSeconds: 15 },
  requiresConditions: ['sonata:8:outro-next-active'],
  scope: { selectedTargets: true },
  parameters: [],
  operations: [
    {
      id: 'next-attack',
      kind: 'statModifier',
      stat: 'atkPct',
      amount: { formula: 'constant', value: 22.5 },
    },
  ],
  family: 'sonata.8.piece5',
  source: { ...NANOKA, ref: 'sonata/8' },
  evidence: {
    quote: '使用延奏技能后，下一个登场的共鸣者攻击提升{0}，持续{1}秒。',
    refs: ['sonata/8.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家指定下一个登场的受益角色，并确认其处于延奏后 15 秒覆盖内；不推导切人顺序与覆盖率。',
    '2 件套共鸣效率提升 10% 已由模板静态档计入。',
  ],
  verification: 'verified',
  notes: '{0}=22.5%，{1}=15秒。',
};

/** 斑驳粉饰之沫 5 件套：延奏后下一个变奏登场角色热熔伤害提升 25%。 */
const MOTLEY_PIECE5_OUTRO: MechanismDefinition = {
  id: 'sonata.28.piece5.outro-pyro',
  version: '1.0.0',
  name: '斑驳粉饰之沫五件套延奏热熔',
  aliases: ['斑驳粉饰之沫', '达妮娅套装', '下一个登场角色热熔'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 28, pieces: 5 },
  timing: { durationSeconds: 15 },
  requiresConditions: ['sonata:28:outro-next-active'],
  scope: { selectedTargets: true },
  parameters: [],
  operations: [
    {
      id: 'next-pyro',
      kind: 'statModifier',
      stat: 'elementDmg:热熔',
      amount: { formula: 'constant', value: 25 },
    },
  ],
  family: 'sonata.28.piece5.outro',
  source: { ...NANOKA, ref: 'sonata/28' },
  evidence: {
    quote: '持续期间内施放延奏技能后，下一个变奏技能登场的角色热熔伤害提升{2}，持续{3}秒。',
    refs: ['sonata/28.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家指定下一个变奏技能登场的受益角色，并确认其处于延奏后 15 秒覆盖内；不推导切人顺序与覆盖率。',
    '需要先由佩戴者触发聚爆效应获得自身增益；与 sonata.28.piece5.self 分开录入。',
  ],
  verification: 'verified',
  notes: '{2}=25%，{3}=15秒。',
};

/** 凝夜白霜 5 件套：使用普攻或重击时，冷凝伤害提升 10%/层，最多 3 层。 */
const SONATA_1_PIECE5: MechanismDefinition = {
  id: 'sonata.1.piece5',
  version: '1.0.0',
  name: '凝夜白霜五件套层数增益',
  aliases: ['凝夜白霜', '冰套', '冷凝层数'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 1, pieces: 5 },
  requiresConditions: ['sonata:1:basic-or-heavy'],
  scope: {},
  parameters: [
    {
      id: 'stacks',
      name: '凝夜白霜层数',
      unit: 'count',
      min: 0,
      max: 3,
      integer: true,
      default: 3,
      source: 'player',
      description: '使用普攻或重击获得的层数；每层冷凝伤害 +10%，最多 3 层。',
    },
  ],
  operations: [
    {
      id: 'cryo-per-stack',
      kind: 'statModifier',
      stat: 'elementDmg:冷凝',
      amount: { formula: 'perStack', perStack: 10, parameter: 'stacks' },
    },
  ],
  family: 'sonata.1.piece5',
  source: { ...NANOKA, ref: 'sonata/1' },
  evidence: {
    quote: '使用普攻或重击时，冷凝伤害提升10%，该效果可叠加三层，持续15秒',
    refs: ['sonata/1.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家声明使用普攻或重击后 15 秒效果覆盖命中；层数默认 3，可调低；不推导覆盖率。',
    '原文每层 10%、最多 3 层（合计 30%）；2 件套冷凝伤害 +10% 已由模板静态档计入。',
  ],
  verification: 'verified',
  notes: '{0}=30%，{1}=15秒。',
};

/** 彻空冥雷 5 件套：使用重击或共鸣技能时，导电伤害提升 15%/层，最多 2 层。 */
const SONATA_3_PIECE5: MechanismDefinition = {
  id: 'sonata.3.piece5',
  version: '1.0.0',
  name: '彻空冥雷五件套层数增益',
  aliases: ['彻空冥雷', '导电层数'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 3, pieces: 5 },
  requiresConditions: ['sonata:3:heavy-or-skill'],
  scope: {},
  parameters: [
    {
      id: 'stacks',
      name: '彻空冥雷层数',
      unit: 'count',
      min: 0,
      max: 2,
      integer: true,
      default: 2,
      source: 'player',
      description: '使用重击或共鸣技能获得的层数；每层导电伤害 +15%，最多 2 层。',
    },
  ],
  operations: [
    {
      id: 'electro-per-stack',
      kind: 'statModifier',
      stat: 'elementDmg:导电',
      amount: { formula: 'perStack', perStack: 15, parameter: 'stacks' },
    },
  ],
  family: 'sonata.3.piece5',
  source: { ...NANOKA, ref: 'sonata/3' },
  evidence: {
    quote: '使用重击或共鸣技能时，各获得一层导电伤害提升15%的效果，该效果可叠加两层，每层各持续15秒',
    refs: ['sonata/3.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家声明触发方式与两层覆盖；层数默认 2，可调低；不推导各层独立持续时间。',
    '2 件套导电伤害 +10% 已由模板静态档计入。',
  ],
  verification: 'verified',
  notes: '{0}=15%，{1}=15秒。',
};

/** 凌冽决断之心 5 件套：施放共鸣技能时冷凝伤害提升 22.5%。 */
const SONATA_10_PIECE5_CRYO: MechanismDefinition = {
  id: 'sonata.10.piece5.cryo',
  version: '1.0.0',
  name: '凌冽决断之心五件套冷凝增益',
  aliases: ['凌冽决断之心', '冷凝技能套装'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 10, pieces: 5 },
  requiresConditions: ['sonata:10:skill-cast'],
  scope: {},
  parameters: [],
  operations: [
    {
      id: 'cryo-bonus',
      kind: 'statModifier',
      stat: 'elementDmg:冷凝',
      amount: { formula: 'constant', value: 22.5 },
    },
  ],
  family: 'sonata.10.piece5.cryo',
  source: { ...NANOKA, ref: 'sonata/10' },
  evidence: {
    quote:
      '施放共鸣技能时，自身冷凝伤害提升{0}，持续{1}秒；施放共鸣解放时，自身共鸣技能伤害提升{2}，持续{3}秒，可叠加{4}层。',
    refs: ['sonata/10.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['只纳入施放共鸣技能后的冷凝伤害提升；共鸣技能伤害层数由 sonata.10.piece5.skill 单独录入。'],
  verification: 'verified',
  notes: '{0}=22.5%，{1}=15秒，{2}=18%，{3}=5秒，{4}=2。',
};

/** 凌冽决断之心 5 件套：施放共鸣解放时，共鸣技能伤害提升 18%/层，最多 2 层。 */
const SONATA_10_PIECE5_SKILL: MechanismDefinition = {
  id: 'sonata.10.piece5.skill',
  version: '1.0.0',
  name: '凌冽决断之心五件套技能增伤',
  aliases: ['凌冽决断之心', '解放后技能增伤'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 10, pieces: 5 },
  requiresConditions: ['sonata:10:liberation-cast'],
  scope: { damageTypes: ['skill'] },
  parameters: [
    {
      id: 'stacks',
      name: '技能增伤层数',
      unit: 'count',
      min: 0,
      max: 2,
      integer: true,
      default: 2,
      source: 'player',
      description: '施放共鸣解放获得的层数；每层共鸣技能伤害 +18%，最多 2 层。',
    },
  ],
  operations: [
    {
      id: 'skill-per-stack',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'perStack', perStack: 18, parameter: 'stacks' },
    },
  ],
  family: 'sonata.10.piece5.skill',
  source: { ...NANOKA, ref: 'sonata/10' },
  evidence: {
    quote:
      '施放共鸣技能时，自身冷凝伤害提升{0}，持续{1}秒；施放共鸣解放时，自身共鸣技能伤害提升{2}，持续{3}秒，可叠加{4}层。',
    refs: ['sonata/10.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家声明共鸣解放触发、层数与 5 秒覆盖；层数默认 2，可调低；不推导每层独立持续时间。',
    '只作用于共鸣技能伤害条目；冷凝伤害部分由 sonata.10.piece5.cryo 单独录入。',
  ],
  verification: 'verified',
  notes: '{0}=22.5%，{1}=15秒，{2}=18%，{3}=5秒，{4}=2。',
};

/** 此间永驻之光 5 件套：添加光噪效应时，自身暴击提升 20%。 */
const SONATA_11_PIECE5_CRIT: MechanismDefinition = {
  id: 'sonata.11.piece5.crit',
  version: '1.0.0',
  name: '此间永驻之光五件套暴击提升',
  aliases: ['此间永驻之光', '光噪效应暴击'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 11, pieces: 5 },
  requiresConditions: ['sonata:11:light-noise-applied'],
  scope: {},
  parameters: [],
  operations: [
    {
      id: 'crit-rate',
      kind: 'statModifier',
      stat: 'critRate',
      amount: { formula: 'constant', value: 20 },
    },
  ],
  family: 'sonata.11.piece5.crit',
  source: { ...NANOKA, ref: 'sonata/11' },
  evidence: {
    quote:
      '角色为敌人添加【光噪效应】时，自身暴击提升{0}，持续{1}秒；攻击存在{2}层【光噪效应】的敌人时，自身衍射伤害加成提升{3}，持续{4}秒。',
    refs: ['sonata/11.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家声明已为敌人添加光噪效应且 15 秒效果覆盖命中；不推导光噪层数与覆盖率。',
    '衍射伤害加成部分由 sonata.11.piece5.spectro 单独录入。',
  ],
  verification: 'verified',
  notes: '{0}=20%，{1}=15秒，{2}=10，{3}=15%，{4}=15秒。',
};

/** 此间永驻之光 5 件套：攻击 10 层光噪效应敌人时，自身衍射伤害提升 15%。 */
const SONATA_11_PIECE5_SPECTRO: MechanismDefinition = {
  id: 'sonata.11.piece5.spectro',
  version: '1.0.0',
  name: '此间永驻之光五件套衍射加成',
  aliases: ['此间永驻之光', '十层光噪衍射'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 11, pieces: 5 },
  requiresConditions: ['sonata:11:light-noise-10-hit'],
  scope: {},
  parameters: [],
  operations: [
    {
      id: 'spectro-bonus',
      kind: 'statModifier',
      stat: 'elementDmg:衍射',
      amount: { formula: 'constant', value: 15 },
    },
  ],
  family: 'sonata.11.piece5.spectro',
  source: { ...NANOKA, ref: 'sonata/11' },
  evidence: {
    quote: '攻击存在{2}层【光噪效应】的敌人时，自身衍射伤害加成提升{3}，持续{4}秒。',
    refs: ['sonata/11.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家声明目标存在至少 10 层光噪效应且 15 秒效果覆盖命中；不推导目标状态与覆盖率。',
    '2 件套衍射伤害 +10% 已由模板静态档计入；暴击部分由 sonata.11.piece5.crit 单独录入。',
  ],
  verification: 'verified',
  notes: '{2}=10，{3}=15%，{4}=15秒。',
};

/** 奔狼燎原之焰 5 件套：施放共鸣解放时，队伍热熔伤害提升 15%。 */
const SONATA_18_PIECE5_TEAM: MechanismDefinition = {
  id: 'sonata.18.piece5.team',
  version: '1.0.0',
  name: '奔狼燎原之焰五件套全队热熔',
  aliases: ['奔狼燎原之焰', '解放全队热熔'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 18, pieces: 5 },
  requiresConditions: ['sonata:18:liberation-cast'],
  scope: { team: true },
  parameters: [],
  operations: [
    {
      id: 'team-pyro',
      kind: 'statModifier',
      stat: 'elementDmg:热熔',
      amount: { formula: 'constant', value: 15 },
    },
  ],
  family: 'sonata.18.piece5.team',
  source: { ...NANOKA, ref: 'sonata/18' },
  evidence: {
    quote: '施放共鸣解放时，队伍中角色热熔伤害提升{0}，自身共鸣解放伤害提升{1}，持续{2}秒。',
    refs: ['sonata/18.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家声明佩戴者施放共鸣解放且 35 秒效果覆盖命中；不推导覆盖率。',
    '队伍热熔部分作用于全队；自身共鸣解放伤害部分由 sonata.18.piece5.self-liberation 单独录入。',
  ],
  verification: 'verified',
  notes: '{0}=15%，{1}=20%，{2}=35秒。',
};

/** 奔狼燎原之焰 5 件套：施放共鸣解放时，自身共鸣解放伤害提升 20%。 */
const SONATA_18_PIECE5_SELF_LIB: MechanismDefinition = {
  id: 'sonata.18.piece5.self-liberation',
  version: '1.0.0',
  name: '奔狼燎原之焰五件套解放增伤',
  aliases: ['奔狼燎原之焰', '解放自身增伤'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 18, pieces: 5 },
  requiresConditions: ['sonata:18:liberation-cast'],
  scope: { damageTypes: ['liberation'] },
  parameters: [],
  operations: [
    {
      id: 'liberation-bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'constant', value: 20 },
    },
  ],
  family: 'sonata.18.piece5.self',
  source: { ...NANOKA, ref: 'sonata/18' },
  evidence: {
    quote: '施放共鸣解放时，队伍中角色热熔伤害提升{0}，自身共鸣解放伤害提升{1}，持续{2}秒。',
    refs: ['sonata/18.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '只作用于佩戴者自身的共鸣解放伤害条目；全队热熔部分由 sonata.18.piece5.team 单独录入。',
    '玩家声明施放共鸣解放且 35 秒效果覆盖命中；不推导覆盖率。',
  ],
  verification: 'verified',
  notes: '{0}=15%，{1}=20%，{2}=35秒。',
};

/** 逆光跃彩之约 5 件套：延奏后下一个登场角色攻击提升，并按谐度破坏增幅追加。 */
const SONATA_24_PIECE5: MechanismDefinition = {
  id: 'sonata.24.piece5',
  version: '1.0.0',
  name: '逆光跃彩之约五件套登场攻击',
  aliases: ['逆光跃彩之约', '延奏攻击套', '下一个登场角色'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 24, pieces: 5 },
  requiresConditions: ['sonata:24:outro-next-active'],
  scope: { selectedTargets: true },
  parameters: [
    {
      id: 'breakBonus',
      name: '谐度破坏增幅点数',
      aliases: ['破坏增幅', '破防点数'],
      unit: 'points',
      min: 0,
      max: 500,
      default: 10,
      source: 'player',
      description: '下一个登场角色当前的谐度破坏增幅点数；每点额外提升攻击 0.3%，上限 15%。',
    },
  ],
  operations: [
    {
      id: 'base-attack',
      kind: 'statModifier',
      stat: 'atkPct',
      amount: { formula: 'constant', value: 15 },
    },
    {
      id: 'break-bonus-attack',
      kind: 'statModifier',
      stat: 'atkPct',
      amount: { formula: 'linearCap', offset: 0, perUnit: 0.3, parameter: 'breakBonus', cap: 15 },
    },
  ],
  family: 'sonata.24.piece5',
  source: { ...NANOKA, ref: 'sonata/24' },
  evidence: {
    quote:
      '角色施放延奏技能后，下一个变奏技能登场的角色攻击提升{0}，其每点谐度破坏增幅还会使攻击额外提升{1}，上限{2}，持续{3}秒，若切换至其他角色则该效果提前结束。',
    refs: ['sonata/24.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家指定下一个变奏技能登场的受益角色，并确认 15 秒覆盖且未提前切换到其他角色。',
    '基础攻击提升 15%；谐度破坏增幅默认 10 点（模板基础值），每点额外 0.3%、上限 15%，由玩家按实际面板调整。',
    '2 件套衍射伤害 +10% 已由模板静态档计入。',
  ],
  verification: 'verified',
  notes: '{0}=15%，{1}=0.3%，{2}=15%，{3}=15秒。',
};

/** 羽落空尘之歌 5 件套：添加虚湮效应后，自身暴击 +20%、重击伤害 +35%。 */
const SONATA_33_PIECE5_PURGE: MechanismDefinition = {
  id: 'sonata.33.piece5.purge',
  version: '1.0.0',
  name: '羽落空尘之歌五件套玄翎之羽',
  aliases: ['羽落空尘之歌', '玄翎之羽', '虚湮套装'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 33, pieces: 5 },
  requiresConditions: ['sonata:33:void-applied'],
  scope: {},
  parameters: [],
  operations: [
    {
      id: 'crit-rate',
      kind: 'statModifier',
      stat: 'critRate',
      amount: { formula: 'constant', value: 20 },
    },
    {
      id: 'heavy-bonus',
      kind: 'statModifier',
      stat: 'heavyDmg',
      amount: { formula: 'constant', value: 35 },
    },
  ],
  family: 'sonata.33.piece5.purge',
  source: { ...NANOKA, ref: 'sonata/33' },
  evidence: {
    quote: '角色为敌人添加【虚湮效应】时，获得【玄翎之羽】：自身暴击提升{0}，重击伤害加成提升{1}，持续{2}秒。',
    refs: ['sonata/33.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家声明已为敌人添加虚湮效应且 15 秒效果覆盖命中；不推导覆盖率。',
    '2 件套共鸣效率 +10% 已由模板静态档计入；霜渐效应分支由 sonata.33.piece5.frost 单独录入。',
  ],
  verification: 'verified',
  notes: '{0}=20%，{1}=35%，{2}=15秒。',
};

/** 羽落空尘之歌 5 件套：添加霜渐效应后，按共鸣效率提升全队攻击。 */
const SONATA_33_PIECE5_FROST: MechanismDefinition = {
  id: 'sonata.33.piece5.frost',
  version: '1.0.0',
  name: '羽落空尘之歌五件套重明之羽',
  aliases: ['羽落空尘之歌', '重明之羽', '霜渐套装'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 33, pieces: 5 },
  requiresConditions: ['sonata:33:frost-applied'],
  scope: { team: true },
  parameters: [
    {
      id: 'energyRegen',
      name: '共鸣效率',
      aliases: ['共鸣效率百分比'],
      unit: 'percent',
      min: 0,
      max: 500,
      default: 100,
      source: 'player',
      description: '佩戴者当前的共鸣效率百分比；每 1% 使队伍攻击 +0.1%，上限 25%。',
    },
  ],
  operations: [
    {
      id: 'team-attack',
      kind: 'statModifier',
      stat: 'atkPct',
      amount: { formula: 'linearCap', offset: 0, perUnit: 0.1, parameter: 'energyRegen', cap: 25 },
    },
  ],
  family: 'sonata.33.piece5.frost',
  source: { ...NANOKA, ref: 'sonata/33' },
  evidence: {
    quote:
      '角色为敌人添加【霜渐效应】时，获得【重明之羽】：自身每{3}的共鸣效率使队伍中角色攻击提升{4}，上限{5}，持续{6}秒。',
    refs: ['sonata/33.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家声明已为敌人添加霜渐效应且 10 秒效果覆盖命中；不推导覆盖率。',
    '共鸣效率默认 100%，由玩家按实际面板调整；每 1% 提升全队攻击 0.1%，上限 25%。',
  ],
  verification: 'verified',
  notes: '{3}=1%，{4}=0.1%，{5}=25%，{6}=10秒。',
};

/** 镜影流电之瞬 5 件套：添加电磁效应时，自身导电伤害提升 10%。 */
const SONATA_37_PIECE5_SELF: MechanismDefinition = {
  id: 'sonata.37.piece5.self',
  version: '1.0.0',
  name: '镜影流电之瞬五件套自身导电',
  aliases: ['镜影流电之瞬', '电磁效应自身增益'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 37, pieces: 5 },
  requiresConditions: ['sonata:37:electromagnetic-applied'],
  scope: {},
  parameters: [],
  operations: [
    {
      id: 'electro-bonus',
      kind: 'statModifier',
      stat: 'elementDmg:导电',
      amount: { formula: 'constant', value: 10 },
    },
  ],
  family: 'sonata.37.piece5.self',
  source: { ...NANOKA, ref: 'sonata/37' },
  evidence: {
    quote: '角色为敌人添加【电磁效应】时，自身获得下述效果：导电伤害提升{0}，持续{1}秒。',
    refs: ['sonata/37.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家声明已为敌人添加电磁效应且 15 秒效果覆盖命中；不推导覆盖率。',
    '2 件套导电伤害 +10% 已由模板静态档计入；延奏后下一个登场角色效果由 sonata.37.piece5.outro 单独录入。',
  ],
  verification: 'verified',
  notes: '{0}=10%，{1}=15秒。',
};

/** 镜影流电之瞬 5 件套：延奏后下一个变奏登场角色导电伤害提升 25%。 */
const SONATA_37_PIECE5_OUTRO: MechanismDefinition = {
  id: 'sonata.37.piece5.outro',
  version: '1.0.0',
  name: '镜影流电之瞬五件套延奏导电',
  aliases: ['镜影流电之瞬', '下一个登场角色导电'],
  kind: 'sonata',
  characterIds: [],
  characterNames: [],
  equipment: { kind: 'sonata', id: 37, pieces: 5 },
  requiresConditions: ['sonata:37:outro-next-active'],
  scope: { selectedTargets: true },
  parameters: [],
  operations: [
    {
      id: 'next-electro',
      kind: 'statModifier',
      stat: 'elementDmg:导电',
      amount: { formula: 'constant', value: 25 },
    },
  ],
  family: 'sonata.37.piece5.outro',
  source: { ...NANOKA, ref: 'sonata/37' },
  evidence: {
    quote: '持续期间内施放延奏技能后，下一个变奏技能登场的角色导电伤害提升{2}，持续{3}秒。',
    refs: ['sonata/37.set.5'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: [
    '玩家指定下一个变奏技能登场的受益角色，并确认其处于延奏后 15 秒覆盖内。',
    '需要先由佩戴者添加电磁效应获得自身增益；与 sonata.37.piece5.self 分开录入。',
  ],
  verification: 'verified',
  notes: '{2}=25%，{3}=15秒。',
};

/** 漂泊者·湮灭：共鸣链 1 使共鸣技能伤害加成提升 30%。 */
const ROVER_HAVOC_CHAIN1_SKILL: MechanismDefinition = {
  id: 'rover.havoc.chain1.skill-bonus',
  version: '1.0.0',
  name: '弦外知机技能加成',
  aliases: ['弦外知机', '共鸣技能伤害加成提升'],
  kind: 'resonance-chain',
  characterIds: [1604, 1605],
  characterNames: ['漂泊者·湮灭'],
  requiresChain: 1,
  scope: { characterIds: [1604, 1605], damageTypes: ['skill'] },
  parameters: [],
  operations: [
    {
      id: 'skill-bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'constant', value: 30 },
    },
  ],
  family: 'rover.havoc.chain1.skill',
  source: { ...NANOKA, ref: 'character/1604' },
  evidence: {
    quote: '共鸣技能伤害加成提升{0}。',
    refs: ['chains.1'],
    version: '3.8',
    lang: 'zh',
    fetchedAt: '2026-12-15',
  },
  assumptions: ['两个湮灭漂泊者角色共用该规则。'],
  verification: 'verified',
  notes: '{0}=30%。',
};

export const MECHANISM_CATALOG: MechanismDefinition[] = [
  ...BASE_CATALOG,
  QINGXIAO_HEART_LOCK_DEEPEN,
  QINGXIAO_ILLUSION_BASIC_MULTIPLIER,
  QINGXIAO_ILLUSION_DODGE_MULTIPLIER,
  QINGXIAO_TIANJUN_EMPOWERED,
  DANIYA_OUTRO_ALL_DMG,
  DANIYA_ENTROPY_ATTACK,
  QINGXIAO_TUNE_RESPONSE,
  DANIYA_TUNE_RESPONSE,
  MONING_INTERFERENCE_MARK,
  MONING_OUTRO_ALL_DMG,
  YOUHU_CHAIN3_ATTACK,
  FEIXUE_CHAIN2_KAGAMI,
  LUOSELA_CHAIN3_DUANSHELI,
  LUOSELA_CHAIN5_YIWANG,
  YINLIN_CHAIN3_JUDGMENT,
  JINHSI_CHAIN5_YISUI,
  BRANT_CHAIN3_FLAME,
  LUPA_CHAIN4_WOLF,
  SUOMING_CHAIN4_ATTACK,
  QIUYUAN_CHAIN1_CRIT,
  ANKE_CHAIN3_GOAT,
  ANKE_CHAIN5_SKILL,
  JIABEILINA_CHAIN3_LIBERATION,
  JIABEILINA_CHAIN5_SKILLS,
  ROVER_ELECTRO_CHAIN3_OVERLOAD,
  ROVER_ELECTRO_CHAIN4_FINAL,
  SUOMING_CHAIN5_PRISON,
  QIUSHUI_CHAIN4_MIST_BULLET,
  YOUNUO_CHAIN6_PERFECTION,
  QIANXIAO_CHAIN5_JIKE,
  LINNAI_CHAIN5_SPRAY,
  CHUN_CHAIN2_YIRIHUA,
  QIUYUAN_CHAIN4_ATTACK,
  SUISUI_CHAIN6_CRIT_DAMAGE,
  YANGYANG_CHAIN3_SKILL,
  YANGYANG_CHAIN4_AERIAL,
  YANGYANG_CHAIN5_LIBERATION,
  XIAKONG_CHAIN4_DEFENSE_IGNORE,
  XIAKONG_CHAIN5_LIBERATION,
  YOUNUO_CHAIN5_LIBERATION,
  DENGDENG_CHAIN2_DEFENSE_IGNORE,
  DENGDENG_CHAIN3_LIBERATION,
  LINNAI_CHAIN4_ATTACK,
  LUPA_CHAIN6_DEFENSE_IGNORE,
  FEIXUE_CHAIN5_SKILLS,
  SUISUI_CHAIN5_BASIC_HEAVY,
  CANTELEILA_CHAIN1_SKILLS,
  CANTELEILA_CHAIN2_AWAKENING,
  CANTELEILA_CHAIN3_DROWNING,
  FULUOLUO_CHAIN1_MULTIPLIER,
  LINGYANG_INHERENT_INTRO,
  BRANT_INHERENT_PYRO,
  JINHSI_INHERENT_SPECTRO,
  JINHSI_INHERENT_INTRO,
  XIAKONG_INHERENT_HEAVY,
  CHUN_INHERENT_BASIC,
  YUANWU_INHERENT_LIFT_THUNDER,
  JIANXIN_INHERENT_LIBERATION,
  ROVER_SPECTRO_INHERENT_ECHO,
  FEIXUE_CHAIN3_HEAVY,
  CALCHARO_CHAIN5_INTRO,
  YINLIN_CHAIN1_SKILL,
  ROVER_ELECTRO_CHAIN6_SKILLS,
  ROVER_AERO_CHAIN3_AERO,
  ROVER_AERO_CHAIN5_LIBERATION,
  ROVER_AERO_CHAIN6_SKILL,
  ROVER_SPECTRO_CHAIN2_SPECTRO,
  ROVER_SPECTRO_CHAIN5_LIBERATION,
  DENGDENG_CHAIN4_BASIC,
  LUHESI_CHAIN2_LIBERATION,
  DANJIN_CHAIN3_LIBERATION,
  ROVER_HAVOC_CHAIN1_SKILL,
  YUNLANG_OFFSET_STACK,
  YUNLANG_MAX_STACK_DEFENSE,
  FAKED_STAR_LIBERATION,
  ORRERY_HEAL_CRIT_DAMAGE,
  CLEAR_EVIL_HEART_PIECE5,
  MOTLEY_PIECE5,
  STAR_ORBIT_PIECE5,
  SONATA_2_PIECE5,
  SONATA_4_PIECE5,
  SONATA_5_PIECE5,
  SONATA_7_PIECE5,
  SONATA_14_PIECE5_ATTACK,
  SONATA_14_PIECE5_ENERGY,
  SONATA_17_PIECE5,
  SONATA_27_PIECE5,
  SONATA_31_PIECE5,
  SONATA_36_PIECE5,
  FAKED_STAR_TEAM_ATTACK,
  SONATA_8_PIECE5,
  MOTLEY_PIECE5_OUTRO,
  SONATA_1_PIECE5,
  SONATA_3_PIECE5,
  SONATA_10_PIECE5_CRYO,
  SONATA_10_PIECE5_SKILL,
  SONATA_11_PIECE5_CRIT,
  SONATA_11_PIECE5_SPECTRO,
  SONATA_18_PIECE5_TEAM,
  SONATA_18_PIECE5_SELF_LIB,
  SONATA_24_PIECE5,
  SONATA_33_PIECE5_PURGE,
  SONATA_33_PIECE5_FROST,
  SONATA_37_PIECE5_SELF,
  SONATA_37_PIECE5_OUTRO,
];
