import { templateCharacter, battleTarget } from '../../combat/builds/templates.ts';
import { changeEcho, compareEchoBuild } from '../combat/compare.ts';
import { z } from 'zod';
import { selectedRoster } from './characters.ts';
import type { Credentials } from '../grant.ts';
import { prepareCombatant } from '../../combat/builds/combatant.ts';
import {
  TARGET_CONDITIONS,
  TARGET_RANKS,
  validResistances,
  createBattle,
  equipmentNeedsHp,
  settleCharacterDamage,
  type BattleEvent,
  type Element,
  type Estimate,
} from '../../combat/index.ts';
import { output, type Text } from './common.ts';

const name = z.string().min(1).max(64);
const targetCondition = z.enum(TARGET_CONDITIONS);
interface TraceEntry {
  step: number;
  type?: string;
  action?: string;
  casts?: Extract<BattleEvent, { type: 'cast' }>[];
  active?: boolean;
  estimatedResource?: string;
  change?: {
    confidence: string;
    before: { value: number };
    after: { value: number };
  };
  node?: number;
  damageType?: string;
  resources: Record<string, number>;
  ledger: Record<string, unknown>[];
  effects: BattleEvent[];
  damageIds: (number | null)[];
  hits?: BattleEvent[];
  hitSources?: string[];
  modifiers: { source: string; stat: string; value: number }[];
  [key: string]: unknown;
}
type TraceHit =
  | Extract<BattleEvent, { type: 'hit' | 'echoHit' }>
  | (Extract<BattleEvent, { type: 'outroHit' }> &
      ({ snapshot: string } | { damageId: number } | { rateSource: 'equipment' }));
function isTraceHit(event: BattleEvent): event is TraceHit {
  return (
    event.type === 'hit' ||
    event.type === 'echoHit' ||
    (event.type === 'outroHit' &&
      (event.rateSource === 'equipment' || event.snapshot !== undefined || event.damageId !== undefined))
  );
}
const attackOptions = {
  coordinatedCrit: z.boolean().optional(),
  hitOffsetsMs: z.array(z.int().nonnegative()).min(1).max(64).optional(),
  coordinatedGapMs: z.int().nonnegative().optional(),
};
const command = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('input'),
    ...attackOptions,
    input: z.enum([
      'basicAttack',
      'heavyAttack',
      'resonanceSkill',
      'liberation',
      'intro',
      'swapIn',
      'swapOut',
      'jump',
      'land',
      'dodge',
    ]),
  }),
  z.strictObject({
    type: z.literal('execute'),
    action: name,
    holdHits: z.int().min(0).max(64).optional(),
    ...attackOptions,
  }),
  z.strictObject({ type: z.literal('lethalHit'), remainingHp: z.number().positive() }),
  z.strictObject({ type: z.literal('dodgeSuccess') }),
  z.strictObject({ type: z.literal('sprint') }),
  z.strictObject({ type: z.literal('damageTaken'), remainingHp: z.number().positive().optional() }),
  z.strictObject({ type: z.literal('defeat') }),
  z.strictObject({ type: z.literal('pickup'), state: name }),
  z.strictObject({ type: z.literal('periodicTick'), state: name.optional(), coordinatedCrit: z.boolean().optional() }),
  z.strictObject({ type: z.literal('periodicReset') }),
  z.strictObject({ type: z.literal('partyIntro') }),
  z.strictObject({ type: z.literal('tuneBreak') }),
  z.strictObject({ type: z.literal('cooldownReady'), group: name, count: z.int().positive().optional() }),
  z.strictObject({ type: z.literal('stateExpired'), state: name }),
  z.strictObject({ type: z.literal('targetState'), state: targetCondition, active: z.boolean() }),
]);

export function combatTool(text: Text, credentials?: Credentials) {
  const target = z.strictObject({
    enemyLevel: z.int().positive().optional(),
    aeroResistance: z.number().optional(),
    fusionResistance: z.number().optional(),
    electroResistance: z.number().optional(),
    glacioResistance: z.number().optional(),
    havocResistance: z.number().optional(),
    spectroResistance: z.number().optional(),
  });
  const args = z.strictObject({
    character: z.union([
      z.literal(1207),
      z.literal(1409),
      z.literal(1407),
      z.literal(1507),
      z.literal(1406),
      z.literal(1408),
      z.literal(1607),
      z.literal(1606),
      z.literal(1107),
      z.literal(1102),
      z.literal(1105),
      z.literal(1103),
      z.literal(1604),
      z.literal(1501),
      z.literal(1502),
      z.literal(1506),
      z.literal(1603),
      z.literal(1601),
      z.literal(1503),
      z.literal(1505),
      z.literal(1404),
      z.literal(1405),
      z.literal(1302),
      z.literal(1305),
      z.literal(1304),
      z.literal(1204),
      z.literal(1203),
      z.literal(1205),
      z.literal(1206),
    ]),
    compareEcho: z
      .strictObject({
        slot: z.int().min(1).max(5),
        mainStat: z
          .enum([
            '攻击',
            '热熔伤害加成',
            '湮灭伤害加成',
            '衍射伤害加成',
            '导电伤害加成',
            '冷凝伤害加成',
            '气动伤害加成',
          ])
          .optional(),
        sonataId: z.int().positive().optional(),
      })
      .optional()
      .describe(text.combatCompare),
    targetRank: z.enum(TARGET_RANKS).optional().describe(text.combatTargetRank),
    enemy: target.optional().describe(text.combatEnemy),
    saved: target
      .extend({ echoSkillLevel: z.int().min(1).max(5).optional() })
      .optional()
      .describe(text.combatSaved),
    targetHpRatio: z.number().min(0).max(1).optional(),
    targetStates: z.array(targetCondition).max(TARGET_CONDITIONS.length).optional(),
    targetStacks: z
      .strictObject({
        光噪效应: z.int().min(1).max(10).optional(),
        风蚀效应: z.int().min(1).max(3).optional(),
        虚湮效应: z.int().min(1).max(3).optional(),
        聚爆效应: z.int().min(1).max(10).optional(),
        霜渐效应: z.int().min(1).max(10).optional(),
        电磁效应: z.int().min(1).max(10).optional(),
      })
      .optional()
      .describe(text.combatTargetStacks),
    emberStacks: z.int().min(0).max(60).optional().describe(text.combatEmberStacks),
    active: z.boolean().optional(),
    passives: z
      .array(
        z.enum([
          '幕间伴奏',
          '黎那汐塔之风',
          '快速响应',
          '无惧苦痛',
          '空渡浮尘',
          '无垠之风',
          '「药」',
          '「毒」',
          '沉浸式演出',
          '无尽引力珍奇箱',
          '无瑕净度',
          '艺术至上',
          '温床',
          '侵占',
          '死生流溢',
          '自我引力',
          '护心',
          '岿然',
          '泛音区间',
          '激策回馈',
          '凝冰',
          '瀑雪',
          '临在',
          '启示',
          '屏息',
          '静聆',
          '变格',
          '拢音',
          '自然的献礼',
          '生命的恩惠',
          '垂天平澜',
          '形释无极',
          '覆映吾身',
          '蕴风集流',
          '密接和应',
          '节奏自由',
          '浸渍痛楚',
          '目标专注',
          '生气的黑咩',
          '咩咩加油歌',
          '潜谋',
          '散势',
          '挥毫',
          '点睛',
          '睿知',
          '潜心',
        ]),
      )
      .max(2)
      .optional(),
    hp: z.strictObject({ current: z.number().positive(), max: z.number().positive() }).optional(),
    sequence: z.int().min(0).max(6).optional(),
    critRate: z.number().nonnegative().optional(),
    resources: z
      .strictObject({
        音律: z.int().min(0).max(3).optional(),
        谐律速奏次数: z.int().min(0).max(2).optional(),
        焰光: z.int().min(0).max(150).optional(),
        冗余动能: z.int().min(0).max(100).optional(),
        灼焰期间消耗焰光: z.int().min(0).max(150).optional(),
        弦风息: z.int().min(0).max(120).optional(),
        迷离: z.int().min(0).max(5).optional(),
        颤栗: z.int().min(0).max(3).optional(),
        织梦水母次数: z.int().min(0).max(26).optional(),
        织梦水母待召: z.int().min(0).max(3).optional(),
        想象力: z.number().min(0).max(300).optional(),
        海萤石层数: z.int().min(0).max(3).optional(),
        可塑晶质: z.int().min(0).max(6).optional(),
        灵萃: z.int().min(0).max(120).optional(),
        镜向箔: z.int().min(0).max(4).optional(),
        红椿·蕊: z.int().min(0).max(100).optional(),
        红椿·蕾: z.int().min(0).max(10).optional(),
        红椿·蕾进度: z.int().min(0).max(9).optional(),
        酣梦层数: z.int().min(0).max(10).optional(),
        实论数据: z.int().min(0).max(5).optional(),
        演算数据: z.int().min(0).max(5).optional(),
        坍缩核: z.int().min(0).max(5).optional(),
        灵韵: z.int().min(0).max(90).optional(),
        极意: z.int().min(0).max(2).optional(),
        墨鹤次数: z.int().min(0).max(27).optional(),
        墨鹤待召: z.int().min(0).max(3).optional(),
        演算效能: z.int().min(0).max(100).optional(),
        超算效能: z.int().min(0).max(5).optional(),
        幻方: z.int().min(0).max(3).optional(),
        邃古的遗墟次数: z.int().min(0).max(5).optional(),
        resonance: z.number().min(0).max(175).optional(),
        透视: z.int().min(0).max(2).optional(),
        念意: z.int().min(0).max(4).optional(),
        光合能量: z.int().min(0).max(4).optional(),
        气: z.number().min(0).max(120).optional(),
        破阵值: z.number().min(0).max(60).optional(),
        锐意之势: z.int().min(0).max(2).optional(),
        审判值: z.number().min(0).max(100).optional(),
        磁殛爆发次数: z.int().min(0).max(4).optional(),
        疾霆昭彰次数: z.int().min(0).max(4).optional(),
        怒气值: z.number().min(0).max(100).optional(),
        失序值: z.number().min(0).max(100).optional(),
        离火: z.int().min(0).max(4).optional(),
        赫羽三相次数: z.int().min(0).max(2).optional(),
        刚柔化势: z.int().min(0).max(3).optional(),
        磐岩护壁: z.int().min(0).max(3).optional(),
        祈愿: z.int().min(0).max(120).optional(),
        福音: z.int().min(0).max(60).optional(),
        尘微之声: z.number().min(0).max(100).optional(),
        暗流: z.number().min(0).max(100).optional(),
      })
      .optional(),
    states: z
      .array(
        z.enum([
          '故风的吟游序曲·抗打断',
          '空中攻击第二段可用',
          '攻击后摇',
          '普攻第一段·闪避衔接',
          '普攻第二段·闪避衔接',
          '普攻第三段·闪避衔接',
          '普攻第一段·待命中',
          '普攻第二段·待命中',
          '普攻第三段·待命中',
          '普攻第四段·待命中',
          '重击·待命中',
          '瞄准攻击·待命中',
          '瞄准完全蓄力·待命中',
          '空中攻击第一段·待命中',
          '空中攻击第二段·待命中',
          '闪避反击·待命中',
          '灼焰形态',
          '终绝将至之刻·8秒限制',
          '重燃后衔接',
          '格挡状态',
          '危机处理预案·准备架势',
          '危机处理预案第二段可用',
          '引燃明灯·准备架势',
          '引燃明灯·防反窗口',
          '引燃明灯·蓄满',
          '突破性进展可用',
          '突破性进展·后退窗口',
          '突破性进展·恰当时机',
          '普攻第四段衔接',
          '普攻第三段衔接',
          '普攻第二段衔接',
          '重斩·将明可用',
          '重斩·终夜可用',
          '重斩·终夜第二段可用',
          '重斩·终夜待命中',
          '重斩·终夜自动续段窗口',
          '当务之急？下班！·已回复',
          '抃风儛润第一段可用',
          '抃风儛润第二段可用',
          '下落衔接',
          '重击后衔接',
          '绞息衔接',
          '缥缈无相第二段可用',
          '缥缈无相自动续段窗口',
          '蜃境状态',
          '蛰幻第二段可用',
          '蛰幻第三段可用',
          '弥漫',
          '织梦水母·召唤窗口',
          '飞跃幻想',
          '重击蓄力',
          '幻想照进现实第二段可用',
          '幻想照进现实第三段可用',
          '构筑现实可用',
          '飞跃幻想切回窗口',
          '千万“奇藏”于箱中汇聚',
          '飞吧，乘着金色的翅膀',
          '可塑晶质',
          '枪花轮舞',
          '揭幕者',
          '示我璀璨可用',
          '盛绽状态',
          '含苞状态',
          '永生花可用',
          '缠绕强化',
          '红椿·蕾',
          '解限状态',
          '磐岩护壁',
          '磐岩守势',
          '御反之隙可用',
          '御反之隙护盾',
          '承负重之担',
          '忧昙',
          '天籁',
          '频隙回响',
          '架势姿态',
          '特殊行气反击',
          '林间青枝',
          '混元气旋护盾',
          '余音可用',
          '赦罪',
          '告解',
          '星辉可用',
          '镜之环',
          '镜之环内',
          '镜之环·传送可用',
          '空中重击一次',
          '空中重击耗尽',
          '鸣奏可用',
          '回声可用',
          '暗涌',
          '破阵状态',
          '磁殛状态',
          '召雷磁爆可用',
          '正义的践行',
          '浮翼狂想',
          '怒气额外回复',
          '密接和应',
          '心眼',
          '焰羽',
          '空中',
          '空中闪避已用',
          '构形·短按可用',
          '构形·长按可用',
          '极意',
          '虚实境趣',
          '墨鹤·召唤窗口',
          '鹤影·左',
          '鹤影·中',
          '鹤影·右',
          '鹤影·左·空中',
          '鹤影·中·空中',
          '鹤影·右·空中',
          '普攻进度1',
          '普攻进度2',
          '普攻进度3',
          '洞见',
          '解裂重构',
          '邃古的遗墟',
        ]),
      )
      .max(12)
      .optional(),
    cooldowns: z
      .array(
        z.enum([
          '谐律速奏',
          '标准防卫预案',
          '苍息破象',
          '碧霄断行',
          '流光乍隐于长夜·急救',
          '翩跹',
          '斑驳幻梦',
          '感知汲取',
          '织梦水母·触发间隔',
          '织梦水母·召唤间隔',
          '柔软的梦',
          '镀色晶',
          '一日花',
          '永生花',
          '在无人知晓的秘密小径',
          '裁春·普攻',
          '裁春·消耗',
          '承负重之担',
          'resonanceSkill',
          'liberation',
          '祈愿',
          '镜之环·折射圣辉',
          '被回应的祈愿',
          '加强音',
          '虚伪的赞美诗',
          '拢音',
          '生命的恩惠',
          'resonanceSkill2',
          '通变',
          '克己',
          '审判之雷',
          '脉冲协臂',
          '漪澜浮录',
          '灼羽',
          '以形写神',
          '虚实境趣',
          '墨鹤·触发间隔',
          '墨鹤·召唤间隔',
          '一相万殊',
          '链式',
          '纹秋',
          '容赦的沉思录',
          '风流的寓言诗',
          '叙别的罗曼史',
          '酩酊的英雄志',
          '虚饰的华尔兹',
          '凋亡频移',
          '永续坍缩',
          '悖论喷流',
          '尘云旋臂',
          '核熔星盘',
          '飞景',
          '西升',
          '东落',
          '心之锚',
          '奔雷',
          '阳焰',
          '大海的馈赠',
          '异度',
          '重破刃-41型',
          '瞬斩刀-18型',
          '钢影拳-21丁型',
          '鸣动仪-25型',
        ]),
      )
      .max(5)
      .optional(),
    stamina: z.number().nonnegative().optional(),
    steps: z.array(command).max(64).optional().describe(text.combatSteps),
  });
  const { $schema: _, ...parameters } = z.toJSONSchema(args, { target: 'draft-7' });
  const explain = <T extends Estimate>(entry: T) => ({
    ...entry,
    basis:
      entry.method === 'gauge_reading' && entry.hitIndex !== undefined
        ? text.combatHitGaugeBasis
        : text.combatBasis[entry.method],
  });
  const object = { type: 'object' };
  const list = { type: 'array', items: object };
  return {
    name: 'wuwa_combat',
    description: text.combat,
    parameters,
    output: output(
      {
        ok: { type: 'boolean' },
        state: object,
        trace: list,
        build: object,
        damage: object,
        comparison: object,
        estimates: list,
        catalog: list,
        timingCatalog: list,
        assumptions: list,
        failure: object,
        modelVersion: { type: 'string' },
        dataVersion: { type: 'string' },
      },
      ['ok', 'state', 'trace', 'estimates', 'assumptions', 'modelVersion', 'dataVersion'],
    ),
    async execute(raw: unknown, exec?: { signal: AbortSignal }) {
      const parsed = args.safeParse(raw);
      if (!parsed.success) throw new Error(text.invalid);
      const { steps = [], saved, enemy, compareEcho, ...options } = parsed.data;
      const lupa = options.character === 1207;
      const cartethyia = options.character === 1409;
      const ciaccona = options.character === 1407;
      const zani = options.character === 1507;
      const aeroRover = options.character === 1406 || options.character === 1408;
      const cantarella = options.character === 1607;
      const roccia = options.character === 1606;
      const carlotta = options.character === 1107;
      const camellya = options.character === 1603;
      const taoqi = options.character === 1601;
      const baizhi = options.character === 1103;
      const encore = options.character === 1203;
      const zhezhi = options.character === 1105;
      const changli = options.character === 1205;
      const brant = options.character === 1206;
      const mortefi = options.character === 1204;
      const xiangliyao = options.character === 1305;
      const yinlin = options.character === 1302;
      const jinhsi = options.character === 1304;
      const jianxin = options.character === 1405;
      const jiyan = options.character === 1404;
      const verina = options.character === 1503;
      const shorekeeper = options.character === 1505;
      const spectroRover = options.character === 1501 || options.character === 1502;
      const phoebe = options.character === 1506;
      const spectro = zani || verina || jinhsi || shorekeeper || spectroRover || phoebe;
      const sanhua = options.character === 1102;
      const manual = options.sequence !== undefined || options.passives !== undefined;
      if (!manual && options.critRate !== undefined) throw new Error(text.invalid);
      if (saved && (manual || enemy)) throw new Error(text.invalid);
      const template = !manual && !saved ? templateCharacter(options.character) : undefined;
      if (enemy && !template) throw new Error(text.invalid);
      let change: ReturnType<typeof changeEcho>;
      let prepared: ReturnType<typeof prepareCombatant> | undefined;
      let character = template;
      let updatedAt: number | undefined;
      let issue: string | undefined;
      let conditions = battleTarget(options.character, saved ?? enemy);
      const defaultResistances = !Object.keys(saved ?? enemy ?? {}).some(key => key.endsWith('Resistance'));
      const additionalElements: Element[] = [];
      if (options.targetStacks?.风蚀效应) additionalElements.push('aero');
      if (options.targetStacks?.光噪效应) additionalElements.push('spectro');
      if (defaultResistances) {
        if (options.targetStacks?.风蚀效应) conditions = { ...conditions, aeroResistance: 0.1 };
        if (options.targetStacks?.光噪效应) conditions = { ...conditions, spectroResistance: 0.1 };
      }
      if (compareEcho) {
        const { mainStat, sonataId } = compareEcho;
        const element =
          ciaccona || aeroRover
            ? '气动伤害加成'
            : zhezhi || carlotta
              ? '冷凝伤害加成'
              : xiangliyao
                ? '导电伤害加成'
                : changli || brant || lupa
                  ? '热熔伤害加成'
                  : zani || jinhsi || spectroRover || phoebe
                    ? '衍射伤害加成'
                    : '湮灭伤害加成';
        if (
          (!lupa &&
            !ciaccona &&
            !zani &&
            !aeroRover &&
            !cantarella &&
            !roccia &&
            !carlotta &&
            !camellya &&
            !zhezhi &&
            !xiangliyao &&
            !changli &&
            !brant &&
            !jinhsi &&
            !spectroRover &&
            !phoebe &&
            options.character !== 1604) ||
          (!mainStat && !sonataId) ||
          (mainStat && mainStat !== '攻击' && mainStat !== element)
        )
          throw new Error(text.invalid);
      }
      if (saved) {
        const { snapshot } = await selectedRoster(credentials, text, exec?.signal ?? new AbortController().signal);
        const row = snapshot?.rows.find(row => row.id === options.character);
        const fusion = encore || mortefi || changli || brant || lupa;
        if (
          row?.character?.id !== options.character ||
          row.character.element.id !==
            (fusion
              ? 2
              : yinlin || xiangliyao
                ? 3
                : cartethyia || ciaccona || aeroRover || jiyan || jianxin
                  ? 4
                  : sanhua || baizhi || zhezhi || carlotta
                    ? 1
                    : spectro
                      ? 5
                      : 6)
        )
          throw new Error(
            lupa
              ? text.lupaMissing
              : cartethyia
                ? text.cartethyiaMissing
                : ciaccona
                  ? text.ciacconaMissing
                  : zani
                    ? text.zaniMissing
                    : aeroRover
                      ? text.aeroRoverMissing
                      : cantarella
                        ? text.cantarellaMissing
                        : brant
                          ? text.brantMissing
                          : roccia
                            ? text.rocciaMissing
                            : carlotta
                              ? text.carlottaMissing
                              : camellya
                                ? text.camellyaMissing
                                : taoqi
                                  ? text.taoqiMissing
                                  : baizhi
                                    ? text.baizhiMissing
                                    : encore
                                      ? text.encoreMissing
                                      : mortefi
                                        ? text.mortefiMissing
                                        : yinlin
                                          ? text.yinlinMissing
                                          : xiangliyao
                                            ? text.xiangliyaoMissing
                                            : jiyan
                                              ? text.jiyanMissing
                                              : jianxin
                                                ? text.jianxinMissing
                                                : sanhua
                                                  ? text.sanhuaMissing
                                                  : verina
                                                    ? text.verinaMissing
                                                    : changli
                                                      ? text.changliMissing
                                                      : jinhsi
                                                        ? text.jinhsiMissing
                                                        : zhezhi
                                                          ? text.zhezhiMissing
                                                          : shorekeeper
                                                            ? text.shorekeeperMissing
                                                            : spectroRover
                                                              ? text.spectroRoverMissing
                                                              : phoebe
                                                                ? text.phoebeMissing
                                                                : text.combatMissing,
          );
        character = row.character;
        updatedAt = row.updatedAt;
        issue = row.issue;
      }
      let passives: readonly string[] | undefined = options.passives;
      if (character) {
        prepared = prepareCombatant(character, conditions, updatedAt, issue);
        const havocEquipment = prepared.equipment.sonata?.id === 12 || prepared.equipment.echo?.id === 6000087;
        if (havocEquipment && conditions.havocResistance === undefined && defaultResistances) {
          conditions = { ...conditions, havocResistance: 0.1 };
          prepared = prepareCombatant(character, conditions, updatedAt, issue);
        }
        if (prepared.equipment.echo?.id === 390080005) {
          additionalElements.push('glacio');
          if (conditions.glacioResistance === undefined && defaultResistances) {
            conditions = { ...conditions, glacioResistance: 0.1 };
            prepared = prepareCombatant(character, conditions, updatedAt, issue);
          }
        }
        if (!validResistances(options.character, conditions, false, havocEquipment, additionalElements))
          throw new Error(text.invalid);
        if (prepared.panel.gaps.length) throw new Error(text.combatGaps + prepared.panel.gaps.join(', '));
        options.sequence = prepared.sequence;
        passives = prepared.passives;
      }
      if (compareEcho) {
        if (!character) throw new Error(text.invalid);
        change = changeEcho(character, compareEcho);
        if (!change) throw new Error(text.combatCompareInvalid);
      }
      let battle: ReturnType<typeof createBattle>;
      try {
        battle = createBattle({
          ...options,
          passives,
          equipment: prepared?.equipment,
          healingStats: prepared?.healingStats,
          energyRegen: prepared && prepared.panel.stats.共鸣效率 / 100,
          critRate: options.critRate ?? prepared?.setup.critRate,
          level: prepared?.setup.level,
        });
      } catch (error) {
        if (error instanceof RangeError) throw new Error(text.invalid);
        throw error;
      }
      const result = battle.run(steps);
      const { modelVersion, dataVersion, assumptions } = battle.record();
      const timingCatalog = steps.length ? [] : battle.timingCatalog();
      const notices = [
        template ? text.combatTemplateScope : prepared ? text.combatSavedScope : text.combatScope,
        text.combatEnergy,
      ];
      if (lupa) notices.push(text.lupaScope);
      if (cartethyia) notices.push(text.cartethyiaScope);
      if (ciaccona) notices.push(text.ciacconaScope);
      if (zani) notices.push(text.zaniScope);
      if (aeroRover) notices.push(text.aeroRoverScope);
      if (spectroRover) notices.push(text.spectroRoverScope);
      if (phoebe) notices.push(text.phoebeScope);
      if (cantarella) notices.push(text.cantarellaScope);
      if (brant) notices.push(text.brantScope);
      if (mortefi) notices.push(text.mortefiScope);
      if (yinlin) notices.push(text.yinlinScope);
      if (jiyan) notices.push(text.jiyanScope);
      if (jianxin) notices.push(text.jianxinScope);
      if (sanhua) notices.push(text.sanhuaScope);
      if (verina) notices.push(text.verinaScope);
      if (shorekeeper) notices.push(text.shorekeeperScope);
      if (roccia) notices.push(text.rocciaScope);
      if (carlotta) notices.push(text.carlottaScope);
      if (camellya) notices.push(text.camellyaScope);
      if (encore) notices.push(text.encoreScope);
      if (changli) notices.push(text.changliScope);
      if (xiangliyao) notices.push(text.xiangliyaoScope);
      if (baizhi) notices.push(text.baizhiScope);
      if (taoqi) notices.push(text.taoqiScope);
      if (zhezhi) notices.push(text.zhezhiScope);
      if (jinhsi) notices.push(text.jinhsiScope);
      if (saved && prepared?.equipment.echo && saved.echoSkillLevel === undefined) notices.push(text.combatEchoDefault);
      if (prepared && options.hp === undefined && equipmentNeedsHp(prepared.equipment))
        notices.push(text.combatHpMissing);
      if (prepared?.issue) notices.push(text.update);
      if (result.estimates.length) notices.push(text.combatEstimates);
      const trace: TraceEntry[] = result.events.flatMap((events, index): TraceEntry[] => {
        const source = steps[index];
        const casts = events.filter(event => event.type === 'cast');
        const cast = casts.at(0);
        const shield = events.find(event => event.type === 'shield');
        const traceAssumption =
          source.type === 'pickup' ||
          source.type === 'targetState' ||
          source.type === 'tuneBreak' ||
          source.type === 'stateExpired' ||
          (source.type === 'cooldownReady' && events.some(event => event.type === 'resource')) ||
          (source.type === 'dodgeSuccess' && events.some(event => event.type === 'resource')) ||
          source.type === 'sprint' ||
          source.type === 'damageTaken' ||
          source.type === 'defeat' ||
          source.type === 'periodicTick' ||
          source.type === 'periodicReset' ||
          source.type === 'partyIntro';
        if (!cast && !shield && !traceAssumption) return [];
        const changes = events.filter(event => event.type === 'resource');
        const change = changes.find(
          event =>
            (lupa && ['狼焰', '狼魂', '追猎强化', '自动脱离剩余次数'].includes(event.resource)) ||
            (cartethyia && ['决意', '集意'].includes(event.resource)) ||
            (ciaccona && ['音律', '谐律速奏次数', '四拍重奏剩余命中', '演绎剩余主音'].includes(event.resource)) ||
            (zani && ['冗余动能', '焰光', '灼焰期间消耗焰光'].includes(event.resource)) ||
            (aeroRover && event.resource === '弦风息') ||
            (spectroRover && event.resource === '尘微之声') ||
            (cantarella && ['迷离', '颤栗', '织梦水母次数', '织梦水母待召'].includes(event.resource)) ||
            (brant && event.resource === '喝彩') ||
            (phoebe && (event.resource === '祈愿' || event.resource === '福音')) ||
            (roccia && ['想象力', '海萤石层数'].includes(event.resource)) ||
            (carlotta && ['可塑晶质', '灵萃', '镜向箔'].includes(event.resource)) ||
            (camellya && ['红椿·蕊', '红椿·蕾', '红椿·蕾进度', '酣梦层数'].includes(event.resource)) ||
            (shorekeeper && ['实论数据', '演算数据', '坍缩核'].includes(event.resource)) ||
            (xiangliyao && ['演算效能', '超算效能', '幻方'].includes(event.resource)) ||
            event.resource ===
              (taoqi
                ? '刚柔化势'
                : baizhi
                  ? '念意'
                  : encore
                    ? '失序值'
                    : mortefi
                      ? '怒气值'
                      : yinlin
                        ? '审判值'
                        : jianxin
                          ? '气'
                          : jiyan
                            ? '破阵值'
                            : sanhua
                              ? '透视'
                              : verina
                                ? '光合能量'
                                : changli
                                  ? '离火'
                                  : jinhsi
                                    ? '韶光'
                                    : zhezhi
                                      ? '灵韵'
                                      : '暗流'),
        );
        const resources = Object.fromEntries(changes.map(event => [event.resource, event.after.value]));
        // 逐条资源台账：来源、原始量、效率、标称消耗与溢出都可追溯，便于按相邻两次解放的区间取数。
        const ledger = changes.map(event => ({
          resource: event.resource,
          kind: event.kind,
          ...(event.hitIndex === undefined ? {} : { hitIndex: event.hitIndex }),
          source: event.source,
          amount: event.amount,
          ...(event.base === undefined ? {} : { base: event.base }),
          ...(event.efficiency === undefined ? {} : { efficiency: event.efficiency }),
          ...(event.nominal === undefined ? {} : { nominal: event.nominal }),
          ...(event.overflow === undefined ? {} : { overflow: event.overflow }),
          ...(event.origin === undefined ? {} : { origin: event.origin }),
          ...((zani || lupa) &&
            event.before.max !== event.after.max && { beforeMax: event.before.max, afterMax: event.after.max }),
          before: event.before.value,
          after: event.after.value,
          confidence: event.confidence,
        }));
        const hits = events.filter(isTraceHit);
        const effects = events.filter(
          event => event.type !== 'resource' && event.type !== 'cast' && !isTraceHit(event),
        );
        return [
          {
            step: index + 1,
            ...(cast ?? { type: source.type }),
            ...(casts.length > 1 && { casts }),
            ...(!cast && shield && { action: shield.source }),
            ...(!cast && 'state' in source && { action: source.state }),
            ...(!cast && source.type === 'cooldownReady' && { action: source.group }),
            ...(source.type === 'targetState' && { active: source.active }),
            ...(change ? { change } : {}),
            ...(hits.length
              ? {
                  node: hits[0].type === 'echoHit' ? undefined : hits[0].node,
                  damageType:
                    hits[0].type === 'hit' ? hits[0].damageType : hits[0].type === 'echoHit' ? 'echo' : 'outro',
                }
              : {}),
            resources,
            ledger,
            effects,
            damageIds: hits.map(hit => hit.damageId ?? null),
            ...(cast?.hitTiming ||
            hits.some(
              hit =>
                hit.damageId === undefined ||
                'snapshot' in hit ||
                (zani && hit.type !== 'echoHit' && hit.countsAsFrazzle) ||
                (hit.type === 'hit' &&
                  (hit.attribute ||
                    hit.rateScale !== undefined ||
                    hit.rateBonus ||
                    hit.rateBonusByLevel ||
                    'rateSource' in hit)),
            )
              ? { hits }
              : {}),
            ...(hits.some(h => h.action !== cast?.action) ? { hitSources: hits.map(h => h.action) } : {}),
            modifiers: hits[0]?.modifiers ?? [],
          },
        ];
      });
      const damage = prepared
        ? settleCharacterDamage(
            options.character,
            result.events,
            prepared.setup,
            prepared.equipment.sonata?.id === 12 || prepared.equipment.echo?.id === 6000087,
            additionalElements,
          )
        : undefined;
      const comparison =
        change && prepared && damage
          ? compareEchoBuild(
              change,
              conditions,
              options,
              steps,
              prepared,
              damage,
              result.ok,
              defaultResistances,
              additionalElements,
            )
          : undefined;
      if (comparison) {
        notices.push(text.combatComparisonScope);
        if (comparison.excluded.before.length || comparison.excluded.after.length)
          notices.push(text.combatComparisonExcluded);
      }
      return {
        ok: result.ok,
        ...(prepared
          ? {
              build: {
                ...prepared,
                source: template ? ('template' as const) : ('saved' as const),
                ...(template ? { slots: template.echoes.items } : {}),
              },
              damage,
            }
          : {}),
        ...(comparison ? { comparison } : {}),
        modelVersion,
        dataVersion,
        state: result.state,
        trace,
        estimates: result.estimates.map(explain),
        assumptions,
        notices,
        ...(steps.length ? {} : { catalog: battle.estimateCatalog().map(explain) }),
        ...(timingCatalog.length ? { timingCatalog } : {}),
        ...(result.ok
          ? {}
          : {
              failure: {
                step: result.step,
                reason: result.reason,
                ...(result.estimatedResource ? { estimatedResource: result.estimatedResource } : {}),
              },
            }),
      };
    },
  };
}
