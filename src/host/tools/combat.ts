import { extraSkillElements } from '../../combat/builds/skill-elements.ts';
import { templateCharacter, battleTarget } from '../../combat/builds/templates.ts';
import { changeEcho, compareEchoBuild } from '../combat/compare.ts';
import { z } from 'zod';
import { selectedRoster } from './characters.ts';
import type { Credentials } from '../grant.ts';
import { prepareCombatant } from '../../combat/builds/combatant.ts';
import {
  DEFEAT_CAUSES,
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
  inCombat?: boolean;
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
    echoCondition: z.enum(['counter', 'specialCounter']).optional(),
    ...attackOptions,
  }),
  z.strictObject({ type: z.literal('lethalHit'), remainingHp: z.number().positive() }),
  z.strictObject({ type: z.literal('dodgeSuccess') }),
  z.strictObject({ type: z.literal('sprint') }),
  z.strictObject({
    type: z.literal('damageTaken'),
    remainingHp: z.number().positive().optional(),
    reaction: z.enum(['knockup', 'interrupted']).optional(),
    protection: z.enum(['damageCap', 'lethal']).optional(),
  }),
  z.strictObject({ type: z.literal('defeat'), cause: z.enum(DEFEAT_CAUSES).optional() }),
  z.strictObject({ type: z.literal('combatState'), inCombat: z.boolean() }),
  z.strictObject({ type: z.literal('lockTarget') }),
  z.strictObject({ type: z.literal('pickup'), state: name }),
  z.strictObject({ type: z.literal('periodicTick'), state: name.optional(), coordinatedCrit: z.boolean().optional() }),
  z.strictObject({ type: z.literal('periodicReset') }),
  z.strictObject({ type: z.literal('partyIntro') }),
  z.strictObject({ type: z.literal('tuneBreak') }),
  z.strictObject({ type: z.literal('tuneProgress'), amount: z.number().positive().max(100) }),
  z.strictObject({ type: z.literal('cooldownReady'), group: name, count: z.int().positive().optional() }),
  z.strictObject({ type: z.literal('stateExpired'), state: name }),
  z.strictObject({ type: z.literal('targetState'), state: targetCondition, active: z.boolean() }),
]);

export function combatTool(text: Text, credentials?: Credentials) {
  const target = z.strictObject({
    enemyLevel: z.int().positive().optional(),
    physicalResistance: z.number().optional(),
    tuneResistance: z.number().optional(),
    aeroResistance: z.number().optional(),
    fusionResistance: z.number().optional(),
    electroResistance: z.number().optional(),
    glacioResistance: z.number().optional(),
    havocResistance: z.number().optional(),
    spectroResistance: z.number().optional(),
  });
  const args = z.strictObject({
    character: z.union([
      z.literal(1512),
      z.literal(1312),
      z.literal(1311),
      z.literal(1212),
      z.literal(1413),
      z.literal(1110),
      z.literal(1610),
      z.literal(1208),
      z.literal(1608),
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
      z.literal(1306),
      z.literal(1410),
      z.literal(1411),
      z.literal(1307),
      z.literal(1508),
      z.literal(1509),
      z.literal(1511),
      z.literal(1308),
      z.literal(1309),
      z.literal(1310),
      z.literal(1510),
      z.literal(1211),
      z.literal(1109),
      z.literal(1108),
      z.literal(1412),
      z.literal(1210),
      z.literal(1209),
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
    targetMaxHp: z.number().positive().optional(),
    targetStates: z.array(targetCondition).max(TARGET_CONDITIONS.length).optional(),
    targetStacks: z
      .strictObject({
        光噪效应: z.int().min(1).max(10).optional(),
        风蚀效应: z.int().min(1).max(3).optional(),
        虚湮效应: z.int().min(1).max(3).optional(),
        聚爆效应: z.int().min(1).max(10).optional(),
        霜渐效应: z.int().min(1).max(10).optional(),
        霜冻效应: z.int().min(1).max(10).optional(),
        电磁效应: z.int().min(1).max(10).optional(),
        电磁爆发: z.int().min(1).max(10).optional(),
      })
      .optional()
      .describe(text.combatTargetStacks),
    emberStacks: z.int().min(0).max(60).optional().describe(text.combatEmberStacks),
    active: z.boolean().optional(),
    passives: z
      .array(
        z.enum([
          '织梦的芬芳',
          '献花予你',
          '解明',
          '归枢',
          '循流引兴替',
          '信步拾清欢',
          '贴壁听尘',
          '扫痕观迹',
          '识海浩渺，尘世万千',
          '通晓万物，指名破祟',
          '近水纳天光',
          '浮光跃金处',
          '恒守之誓',
          '一生一器',
          '幽灵义体',
          '进程破解',
          '伪物弥留',
          '蚀刻繁彩',
          '慢镜头',
          '铭记',
          '细雪',
          '无常世',
          '语义复现',
          '语义共鸣',
          '雪下的脉搏',
          '无因的医谕',
          '蓝图',
          '有界',
          '于万籁之前',
          '星与星之间',
          '永不褪色！',
          '《自适应光学在生活中的实际应用》',
          '吉时已至，厄运退散',
          '我名地上仙',
          '无解的命途',
          '终点在此处',
          '誓猎',
          '食罪',
          '荣誉的加护',
          '炽盛决意',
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
    resonanceMode: name.optional().describe(text.combatResonanceMode),
    critRate: z.number().nonnegative().optional(),
    resources: z
      .strictObject({
        绮梦香息: z.number().min(0).max(300).optional(),
        梦铃的祷声: z.number().min(0).max(300).optional(),
        编织命中数: z.int().min(0).max(23).optional(),
        梦芳: z.int().min(0).max(4).optional(),
        应世心: z.int().min(0).max(100).optional(),
        照世心: z.int().min(0).max(300).optional(),
        霆心域: z.int().min(0).max(100).optional(),
        霆霓: z.int().min(0).max(10).optional(),
        万阙连衡电磁剩余次数: z.int().min(0).max(5).optional(),
        敕令: z.int().min(0).max(21).optional(),
        飞阙待命次数: z.int().min(0).max(3).optional(),
        炁: z.number().min(0).max(300).optional(),
        命火: z.int().min(0).max(100).optional(),
        行途: z.int().min(0).max(3).optional(),
        鬼护: z.int().min(0).max(50).optional(),
        祸兮福兮: z.int().min(0).max(50).optional(),
        万鬼同行剩余次数: z.int().min(0).max(8).optional(),
        琴心: z.number().min(0).max(100).optional(),
        剑韵: z.number().min(0).max(100).optional(),
        心剑意: z.number().min(0).max(100).optional(),
        凝识: z.int().min(0).max(25).optional(),
        清邪剑诀: z.int().min(0).max(25).optional(),
        万物和鸣: z.int().min(0).max(25).optional(),
        护体剑光: z.int().min(0).max(2).optional(),
        御剑气劲: z.number().min(0).max(100).optional(),
        水云息: z.number().min(0).max(120).optional(),
        芳菲信: z.number().min(0).max(600).optional(),
        翾舞剩余次数: z.int().min(0).max(3).optional(),
        电涌: z.int().min(0).max(120).optional(),
        霆怒: z.int().min(0).max(100).optional(),
        传输协议: z.number().min(0).max(100).optional(),
        根权限: z.number().min(0).max(100).optional(),
        Ram: z.int().min(0).max(32).optional(),
        光学欺骗: z.int().min(0).max(2).optional(),
        印象: z.int().min(0).max(150).optional(),
        照片: z.int().min(0).max(3).optional(),
        胶卷: z.int().min(0).max(10).optional(),
        变焦: z.int().min(0).max(4).optional(),
        铭记层数: z.int().min(0).max(3).optional(),
        心念: z.int().min(0).max(300).optional(),
        寒意: z.int().min(0).max(300).optional(),
        武霜·居合: z.int().min(0).max(3).optional(),
        淬寒·枯霜: z.int().min(0).max(3).optional(),
        锻雪·归刃: z.int().min(0).max(3).optional(),
        雪锈: z.int().min(0).max(3).optional(),
        霜罚剩余次数: z.int().min(0).max(2).optional(),
        霜罚额外寒意次数: z.int().min(0).max(2).optional(),
        符文: z.int().min(0).max(2).optional(),
        句点: z.int().min(0).max(100).optional(),
        日灵能量: z.int().min(0).max(60).optional(),
        '天赋？': z.int().min(0).max(4).optional(),
        凝语: z.int().min(0).max(3).optional(),
        同步率: z.number().min(0).max(200).optional(),
        共鸣率: z.int().min(0).max(4).optional(),
        轨迹层数: z.int().min(0).max(60).optional(),
        封存轨迹层数: z.int().min(0).max(60).optional(),
        星屑共振剩余次数: z.int().min(0).max(2).optional(),
        星与星之间: z.int().min(0).max(3).optional(),
        光翼震谐倍率层数: z.int().min(0).max(5).optional(),
        静质量能: z.number().min(0).max(100).optional(),
        相对动能: z.number().min(0).max(100).optional(),
        广域观测脱离剩余次数: z.int().min(0).max(3).optional(),
        有界性证明剩余次数: z.int().min(0).max(3).optional(),
        卦象一: z.int().min(0).max(2).optional(),
        卦象二: z.int().min(0).max(2).optional(),
        卦象三: z.int().min(0).max(2).optional(),
        卦象四: z.int().min(0).max(2).optional(),
        锯环残响: z.number().min(0).max(100).optional(),
        命弦·本流: z.number().min(0).max(100).optional(),
        已消耗锯环残响: z.number().min(0).max(100).optional(),
        罪火: z.number().min(0).max(100).optional(),
        净炼火: z.number().min(0).max(100).optional(),
        余火: z.number().min(0).max(40).optional(),
        死运既定: z.int().min(0).max(4).optional(),
        战势: z.number().min(0).max(100).optional(),
        权炳: z.number().min(0).max(100).optional(),
        威慑: z.int().min(0).max(2).optional(),
        以众愿为冕: z.int().min(0).max(4).optional(),
        烈阳次数: z.int().min(0).max(9).optional(),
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
        溢彩: z.number().min(0).max(120).optional(),
        流光: z.number().min(0).max(360).optional(),
        本色: z.int().min(0).max(3).optional(),
        预调色: z.int().min(0).max(25).optional(),
        心之彩: z.int().min(0).max(3).optional(),
        颜料剩余次数: z.int().min(0).max(5).optional(),
        坍缩核: z.int().min(0).max(5).optional(),
        灵韵: z.int().min(0).max(90).optional(),
        极意: z.int().min(0).max(2).optional(),
        墨鹤次数: z.int().min(0).max(27).optional(),
        墨鹤待召: z.int().min(0).max(3).optional(),
        演算效能: z.int().min(0).max(100).optional(),
        超算效能: z.int().min(0).max(5).optional(),
        幻方: z.int().min(0).max(3).optional(),
        邃古的遗墟次数: z.int().min(0).max(5).optional(),
        光雨裁下受击剩余次数: z.int().min(0).max(3).optional(),
        日髓能流: z.number().min(0).max(300).optional(),
        终局之释义: z.int().min(0).max(3).optional(),
        续写白昼: z.int().min(0).max(4).optional(),
        流金回潮次数: z.int().min(0).max(3).optional(),
        飞刃剩余命中: z.int().min(0).max(30).optional(),
        日髓碎刃剩余命中: z.int().min(0).max(33).optional(),
        黯核: z.int().min(0).max(5).optional(),
        虚质粒子: z.number().min(0).max(100).optional(),
        共形能量: z.number().min(0).max(100).optional(),
        resonance: z.number().min(0).max(175).optional(),
        透视: z.int().min(0).max(2).optional(),
        念意: z.int().min(0).max(4).optional(),
        光合能量: z.int().min(0).max(4).optional(),
        气: z.number().min(0).max(120).optional(),
        破阵值: z.number().min(0).max(60).optional(),
        锐意之势: z.int().min(0).max(2).optional(),
        审判值: z.number().min(0).max(100).optional(),
        磁殛爆发次数: z.int().min(0).max(4).optional(),
        流响: z.number().min(0).max(100).optional(),
        苍翎: z.int().min(0).max(2).optional(),
        羽誓: z.int().min(0).max(6).optional(),
        风息相依: z.int().min(0).max(5).optional(),
        止如槁木召唤次数: z.int().min(0).max(4).optional(),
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
          '梦之魇影',
          '永绽待用',
          '幽梦芳香',
          '照世相',
          '心相心生',
          '统御众机',
          '活字心锁',
          '心空中',
          '心照世相空中',
          '心狐',
          '心狐待用',
          '心已入战',
          '溯意',
          '转相·同奏待用',
          '照夜明',
          '活字心锁·额外照世心待用',
          '飞阙待命',
          '敕令',
          '转相待用',
          '万阙垂天待用',
          '闲中御持续',
          '普攻·应世相第二段待用',
          '普攻·应世相第三段待用',
          '普攻·应世相第四段待用',
          '普攻·照世相第二段待用',
          '普攻·照世相第三段待用',
          '普攻·照世相·万阙连衡第二段待用',
          '普攻·照世相·万阙连衡第三段待用',
          '普攻·照世相·万阙连衡第四段待用',
          '共鸣技能·应世相·尾击待命',
          '共鸣技能·照世相·尾击待命',
          '负阴',
          '荧惑',
          '破秽',
          '画地',
          '敛神',
          '行途',
          '祸兮福兮',
          '通幽',
          '通幽·重击加深',
          '阴阳交错',
          '万鬼同行',
          '景燃空中',
          '景燃已入战',
          '景燃闪避反击待用',
          '景燃普攻第2段待用',
          '景燃普攻第3段待用',
          '景燃普攻第4段待用',
          '昙体仙身',
          '天心空明',
          '天钧荡煞·强化',
          '金声玉振',
          '凝识',
          '清宵已入战',
          '护体剑光·生效',
          '御剑飞行',
          '清宵空中',
          '清绝剑遁已用',
          '清宵闪避反击待用',
          '浮声一刹·凌霄待用',
          '清宵地面第2段待用',
          '清宵地面第3段待用',
          '清宵地面第4段待用',
          '清宵空中第2段待用',
          '清宵空中第3段待用',
          '清宵仙身第2段待用',
          '清宵仙身第3段待用',
          '清宵仙身第4段待用',
          '濯雨时',
          '山河水境',
          '仙游碧落',
          '重明照影',
          '穗穗空中',
          '点翠',
          '烟岚',
          '仙游碧落·四百档',
          '仙游碧落·六百档首舞',
          '仙游碧落·三次翾舞',
          '拨云雾见待用',
          '拨云雾见后',
          '穗穗闪避反击待用',
          '重击·濯雨时收招待用',
          '重击·濯雨时松手待用',
          '格挡架势',
          '临界共鸣',
          '逆转一击·崩解待用',
          '普攻·克敌待用',
          '千声翻涌·剑止万律待用',
          '千声翻涌·剑止万律·聚气持续',
          '千声翻涌·剑止万律·剑气待命中',
          '千声翻涌·气动下落攻击待用',
          '普攻第三段待用',
          '普攻第四段待用',
          '空中攻击·湮灭第一段待用',
          '空中攻击·湮灭第二段待用',
          '空中攻击·湮灭第三段待用',
          '千声翻涌·衍射第一段待用',
          '千声翻涌·衍射第二段待用',
          '千声翻涌·衍射第三段待用',
          '千声翻涌·湮灭第一段待用',
          '千声翻涌·湮灭第二段待用',
          '千声翻涌·湮灭第三段待用',
          '千声翻涌·湮灭空中攻击第一段待用',
          '千声翻涌·湮灭空中攻击第二段待用',
          '千声翻涌·湮灭空中攻击第三段待用',
          '千声翻涌·气动空中攻击第一段待用',
          '千声翻涌·气动空中攻击第二段待用',
          '羽剑式',
          '玄翎空中',
          '剑式切换待用',
          '剑式成功闪避待用',
          '玄翎成功闪避待用',
          '玄翎闪避反击待用',
          '声之幻身待流转',
          '声声流转',
          '绝息',
          '流岚',
          '聆风祀声',
          '剑式普攻第2段待用',
          '剑式普攻第3段待用',
          '剑式普攻第4段待用',
          '湮象风华第2段待用',
          '湮象风华第3段待用',
          '风我同频',
          '羽誓',
          '贯珠',
          '玄翎非战斗',
          '玄翎离战等待',
          '万声皆流',
          '止如槁木',
          '移宫换羽',
          '一纸信笺遥眷',
          '追忆状态',
          '怀恋',
          '洛瑟菈非战斗',
          '胶卷',
          '变焦',
          '洛瑟菈空中',
          '聚焦环·普攻',
          '聚焦环·共鸣技能',
          '洛瑟菈闪避反击待用',
          '溯念留形持续',
          '空中攻击第3段·镰刀·剖解·末击待命',
          '算法压缩',
          '算法压缩·衍射增益',
          '算法压缩·多线程倒计时',
          'SQL',
          '非正式握手',
          '脉冲干扰待用',
          '过时幻觉·传输协议待用',
          '多线程待用',
          '暗网深潜待用',
          '露西空中',
          '露西闪避反击待用',
          '协议界面',
          '协议界面·无标记',
          '协议界面·暗网深潜',
          '反制程序',
          '快捷响应',
          '重击第二段待用',
          '重击第一段待用',
          '追加射击待用',
          '欺骗程式·集群入侵·已选',
          '欺骗程式·义体故障·已选',
          '欺骗程式·突破协议·已选',
          '欺骗程式·突触熔融·已选',
          '欺骗程式·运动失能·已选',
          '欺骗程式·武装故障·已选',
          '欺骗程式·赛博精神病·已选',
          '欺骗程式·义体故障·快捷响应记录',
          '欺骗程式·突破协议·快捷响应记录',
          '欺骗程式·运动失能·快捷响应记录',
          '欺骗程式·武装故障·快捷响应记录',
          '欺骗程式·赛博精神病·快捷响应记录',
          '非自愿共享',
          '普攻第2段待用',
          '普攻第3段待用',
          '普攻第4段待用',
          '普攻·线程撕裂第2段待用',
          '普攻·线程撕裂第3段待用',
          '普攻·线程撕裂第4段待用',
          '解读',
          '回声',
          '专注',
          '凝语',
          '符文1·期望',
          '符文1·答问',
          '符文2·期望',
          '符文2·答问',
          '幻灭之形',
          '达妮娅空中',
          '达妮娅闪避反击待用',
          '放逐·幻灭之形第2段待用',
          '达妮娅已入战',
          '普攻·布景之形第2段待用',
          '普攻·布景之形第3段待用',
          '普攻·布景之形第4段待用',
          '普攻·幻灭之形第2段待用',
          '普攻·幻灭之形第3段待用',
          '普攻·幻灭之形第4段待用',
          '空中攻击·幻灭之形第2段待用',
          '空中攻击·幻灭之形第3段待用',
          '空中攻击·幻灭之形第4段待用',
          '预求身',
          '绯雪空中',
          '居合架势',
          '绯雪闪避反击待用',
          '常世身第三段强化',
          '预求我身·见心待用',
          '沉息',
          '绯雪非战斗',
          '绯雪非战斗满4秒',
          '雪锈编队满2秒',
          '不见春·第一段待用',
          '不见春·第二段待用',
          '普攻·常世身第2段待用',
          '普攻·常世身第3段待用',
          '普攻·预求身第2段待用',
          '普攻·预求身第3段待用',
          '普攻·预求身第4段待用',
          '普攻·预求身第5段待用',
          '空中攻击·预求身第2段待用',
          '空中攻击·预求身第3段待用',
          '西格莉卡空中',
          '西格莉卡闪避反击待用',
          '西格莉卡普攻第2段待用',
          '西格莉卡普攻第3段待用',
          '西格莉卡普攻第4段待用',
          '西格莉卡非战斗满4秒',
          '西格莉卡非战斗满30秒',
          '陆·赫斯受击浮空',
          '光雨裁下·悬空',
          '光雨裁下·次数刷新',
          '黄金的裁量',
          '陆·赫斯闪避反击待用',
          '陆·赫斯普攻第2段待用',
          '陆·赫斯普攻第3段待用',
          '陆·赫斯普攻第4段待用',
          '陆·赫斯空中攻击第2段待用',
          '陆·赫斯空中攻击第3段待用',
          '陆·赫斯空中攻击第4段待用',
          '斩杀日冕待用',
          '斩杀日冕·破顺序',
          '斩杀日冕·曜顺序',
          '流金贯行待用',
          '判决大地裂响待用',
          '日髓阵列',
          '日髓阵列·黄金强化',
          '飞刃',
          '日髓碎刃',
          '冰原之上，铺开无垠曦光',
          '绮彩巡游',
          '非战斗状态',
          '轮滑移动',
          '流光回复窗口',
          '机兵形态',
          '爱弥斯闪避反击待用',
          '光翼共奏之时',
          '星辉破界而来·于此释放',
          '星屑共振',
          '光翼共奏免耗轨迹',
          '流光增幅',
          '即刻响应',
          '即刻响应·辉芒',
          '爱弥斯轨迹',
          '轨迹封存',
          '光翼震谐倍率提升',
          '不可见的守候',
          '爱弥斯非战斗等待4秒',
          '二维电子幽灵',
          '合击·突刺待用',
          '爱弥斯普攻第2段待用',
          '爱弥斯普攻第3段待用',
          '爱弥斯普攻第4段待用',
          '构型切换自动普攻第2段',
          '构型切换自动普攻第3段',
          '广域观测模式',
          '广域观测·缓慢降落',
          '广域观测·受击',
          '期望误差·格挡',
          '期望误差·普攻第二段待用',
          '莫宁闪避反击待用',
          '莫宁普攻第二段待用',
          '莫宁普攻第三段待用',
          '莫宁普攻第四段待用',
          '广域观测普攻第二段待用',
          '广域观测普攻第三段待用',
          '视域',
          '有界性证明',
          '莫宁非战斗满4秒',
          '莫宁非战斗共鸣回复',
          '琳奈普攻第2段待用',
          '琳奈普攻第3段待用',
          '琳奈普攻第4段待用',
          '琳奈普攻第5段待用',
          '幻光折跃第二段待用',
          '幻光折跃第三段待用',
          '幻光折跃待落地',
          '绮彩巡游·空中重击已用',
          '绮彩巡游·地面重击中',
          '向着多彩的明天待用',
          '少阴',
          '少阳',
          '阴阳相生',
          '卜灵普攻二段待用',
          '卜灵普攻三段待用',
          '卜灵普攻四段待用',
          '电锯模式',
          '电锯热力',
          '熄火状态',
          '命弦·本流回复暂停',
          '万缕·汇终',
          '解弦之眼·纷裂贯穿待用',
          '齿轨轮回·标记窗口',
          '解弦视界',
          '普攻第二段待用',
          '纷裂贯穿待用',
          '断命之铗待用',
          '撤弦待用',
          '锯环第二段待用',
          '锯环第三段待用',
          '锯环终结待用',
          '命弦·掠行待用',
          '重击后空中派生',
          '重击腾空',
          '碎响切面已用',
          '碎响切面已重置',
          '恶魔位格',
          '永恒位格',
          '炼净',
          '死运既定',
          '扫射中',
          '扫射中断',
          '地狱穿行待用',
          '普攻接续第1段',
          '普攻接续第2段',
          '普攻接续第3段',
          '普攻接续第4段',
          '普攻接续第5段',
          '重击接续第1段',
          '重击接续第2段',
          '重击接续第3段',
          '退魔接续第二段',
          '退魔接续第三段',
          '退魔接续第四段',
          '俯首之刻',
          '王之界域',
          '脱战4秒',
          '闪避反击待用',
          '旋切待用',
          '升拳待用',
          '斩锋升拳待用',
          '跃空待用',
          '落袭待用',
          '普攻第一段已用',
          '普攻第二段已用',
          '普攻第三段已用',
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
          '祈梦之愿',
          '斑白眠梦',
          '三链·入战',
          '花束的祝福·治疗',
          '解形煞',
          '共鸣技能·应世相',
          '共鸣技能·照世相',
          '共鸣技能·照世相·万阙连衡',
          '转相',
          '借相',
          '了尘愿',
          '承天则',
          '一念初醒问此身',
          '授以舟楫渡潮生',
          '百巧琢锋',
          '共鸣回响·天演溯心',
          '阴蚀骨',
          '阳焚身',
          '万鬼同葬',
          '鬼护·入战',
          '敛神·入战',
          '通幽·入战',
          '鬼护·本人获盾',
          '鬼护·队友获盾',
          '画地·护盾',
          '荧惑·护盾',
          '万鬼同行·间隔',
          '原始反终，故知死生',
          '千般渡·承天',
          '冥途夜行之灯',
          '万囮牢·朽躯',
          '浮声一刹·行罚',
          '天光云影沧澜兴',
          '巨阙灭迹',
          '护体剑光',
          '清绝剑遁',
          '天傀劫煞',
          '却邪',
          '浣尘时/濯雨时共鸣技能',
          '醒春潮',
          '康衢之谣',
          '润物',
          '近水纳天光',
          '点翠',
          '雷引',
          '超负荷',
          '裁羽寂万音',
          '绝息',
          '流岚',
          '羽誓·获得间隔',
          '风息相依·获得间隔',
          '止如槁木',
          '止如槁木·召唤间隔',
          '封庭械囿',
          '千傀重楼',
          '千忆剑声',
          '幻象定帧',
          '历历在目',
          '胶卷',
          '伪物弥留',
          '拟态泡泡·布景之形',
          '轻唤·幻灭之形/放逐·幻灭之形',
          '帷幕终景·布景之形',
          '帷幕终景·幻灭之形',
          '有效载荷',
          '死锁',
          '网络行者/暗网深潜',
          '光学欺骗·触发间隔',
          '光学欺骗·五链间隔',
          '共鸣回响·梦魇亚当·重锤',
          '共鸣回响·达妮娅',
          '达妮娅偏谐累积间隔',
          '达妮娅六链集谐间隔',
          '蚀域·六链聚爆重置间隔',
          '久疏问候！·附加间隔',
          '轻叩门扉·附加间隔',
          '帷幕终景·布景之形·附加间隔',
          '帷幕终景·幻灭之形·附加间隔',
          '普攻·布景之形第3段·附加间隔',
          '普攻·布景之形第4段·附加间隔',
          '普攻·幻灭之形第3段·附加间隔',
          '普攻·幻灭之形第4段·附加间隔',
          '空中攻击·幻灭之形第3段·附加间隔',
          '空中攻击·幻灭之形第4段·附加间隔',
          '共鸣技能·常世身',
          '霜罚·白玉切/霜罚·落华',
          '预求我身·见心',
          '预求我身·归刃',
          '共鸣回响·鸣式·虚造神型',
          '嘭嘭！',
          '我即语义',
          '如那期望般！',
          '无铭探索者',
          '流金回潮',
          '于永冻中释义',
          '黄金诊律',
          '雪下的脉搏',
          '构型切换',
          '星辉破界而来·过载',
          '星辉破界而来·终结',
          '轨迹封存',
          '普攻·爱弥斯第3段·附加间隔',
          '普攻·爱弥斯第4段·附加间隔',
          '普攻·机兵第3段·附加间隔',
          '普攻·机兵第4段·附加间隔',
          '合击·突刺·兵装融合·附加间隔',
          '合击·突刺·启明之音·附加间隔',
          '以旋律穿越长空·附加间隔',
          '携星辉降临于此·附加间隔',
          '辛吉勒姆',
          '远航至那星海尽处',
          '期望误差',
          '分布式阵列',
          '临界协议',
          '递归的蓝图',
          '有界',
          '琳奈式创想',
          '普攻·视觉冲击',
          '爆炸喷涂',
          '我名地上仙',
          '符法通玄，神鬼咸听',
          '召灵遣将，窥探天机',
          '虚无绞痕·附加间隔',
          '无解的命途·重置间隔',
          '坍缩核心',
          '共鸣技能·迫近',
          '共鸣技能·恶翼扬升',
          '炼净',
          '死运既定·普攻',
          '死运既定·炽天猎杀',
          '死运既定·燧发杀戮',
          '死运既定·炼羽裁决',
          '死运既定·空中攻击',
          '死运既定·闪避反击',
          '死运既定·地狱穿行',
          '死运既定·共鸣技能·迫近',
          '死运既定·共鸣技能·恶翼扬升',
          '死运既定·炼净',
          '死运既定·永火上膛',
          '荣誉的加护',
          '于耀光中刻名',
          '誓锋不殒',
          '赫日威临',
          '赫日威临·不朽者之肃',
          '驭冕铸雷之权·护盾',
          '荣斗铸锋之冠',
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
    staminaMax: z.number().positive().optional(),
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
      const lily = options.character === 1512;
      const suoming = options.character === 1312;
      const xin = options.character === 1311;
      const jingran = options.character === 1212;
      const qingxiao = options.character === 1413;
      const suisui = options.character === 1110;
      const xuanling = options.character === 1610;
      const lucy = options.character === 1511;
      const rebecca = options.character === 1308;
      const denia = options.character === 1211;
      const luosela = options.character === 1109;
      const hiyuki = options.character === 1108;
      const sigrika = options.character === 1412;
      const luuk = options.character === 1510;
      const aemeath = options.character === 1210;
      const mornye = options.character === 1209;
      const lynae = options.character === 1509;
      const buling = options.character === 1307;
      const chisa = options.character === 1508;
      const qiuyuan = options.character === 1411;
      const galbrena = options.character === 1208;
      const iuno = options.character === 1410;
      const augusta = options.character === 1306;
      const phrolova = options.character === 1608;
      const lupa = options.character === 1207;
      const cartethyia = options.character === 1409;
      const ciaccona = options.character === 1407;
      const zani = options.character === 1507;
      const electroRover = options.character === 1309 || options.character === 1310;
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
      const spectro =
        lily || lucy || luuk || lynae || zani || verina || jinhsi || shorekeeper || spectroRover || phoebe;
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
      const defaultResistances = !Object.keys(saved ?? enemy ?? {}).some(
        key => key !== 'tuneResistance' && key.endsWith('Resistance'),
      );
      const additionalElements: Element[] = [];
      if (options.targetStacks?.风蚀效应) additionalElements.push('aero');
      if (options.targetStacks?.光噪效应) additionalElements.push('spectro');
      if (options.targetStacks?.电磁效应) additionalElements.push('electro');
      if (defaultResistances) {
        if (options.targetStacks?.风蚀效应) conditions = { ...conditions, aeroResistance: 0.1 };
        if (options.targetStacks?.光噪效应) conditions = { ...conditions, spectroResistance: 0.1 };
        if (options.targetStacks?.电磁效应) conditions = { ...conditions, electroResistance: 0.1 };
      }
      if (compareEcho) {
        const { mainStat, sonataId } = compareEcho;
        const element =
          qingxiao || sigrika || qiuyuan || iuno || ciaccona || aeroRover
            ? '气动伤害加成'
            : suisui || luosela || hiyuki || zhezhi || carlotta
              ? '冷凝伤害加成'
              : suoming || xin || xiangliyao || augusta || buling || rebecca || electroRover
                ? '导电伤害加成'
                : jingran || changli || brant || lupa || galbrena || mornye || aemeath || denia
                  ? '热熔伤害加成'
                  : lily || lucy || luuk || lynae || zani || jinhsi || spectroRover || phoebe
                    ? '衍射伤害加成'
                    : '湮灭伤害加成';
        if (
          (!lily &&
            !suoming &&
            !xin &&
            !jingran &&
            !qingxiao &&
            !suisui &&
            !xuanling &&
            !lucy &&
            !rebecca &&
            !denia &&
            !luosela &&
            !hiyuki &&
            !sigrika &&
            !luuk &&
            !aemeath &&
            !mornye &&
            !lynae &&
            !buling &&
            !chisa &&
            !qiuyuan &&
            !galbrena &&
            !iuno &&
            !augusta &&
            !phrolova &&
            !lupa &&
            !ciaccona &&
            !zani &&
            !aeroRover &&
            !electroRover &&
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
          (mainStat &&
            mainStat !== '攻击' &&
            mainStat !== element &&
            !extraSkillElements(options.character).some(skill => skill.bonus === mainStat))
        )
          throw new Error(text.invalid);
      }
      if (saved) {
        const { snapshot } = await selectedRoster(credentials, text, exec?.signal ?? new AbortController().signal);
        const row = snapshot?.rows.find(row => row.id === options.character);
        const fusion =
          jingran || encore || mortefi || changli || brant || lupa || galbrena || mornye || aemeath || denia;
        if (
          row?.character?.id !== options.character ||
          row.character.element.id !==
            (fusion
              ? 2
              : yinlin || suoming || xin || xiangliyao || augusta || buling || rebecca || electroRover
                ? 3
                : qingxiao || sigrika || qiuyuan || iuno || cartethyia || ciaccona || aeroRover || jiyan || jianxin
                  ? 4
                  : suisui || luosela || hiyuki || sanhua || baizhi || zhezhi || carlotta
                    ? 1
                    : spectro
                      ? 5
                      : 6)
        )
          throw new Error(
            suoming
              ? text.suomingMissing
              : xin
                ? text.xinMissing
                : jingran
                  ? text.jingranMissing
                  : qingxiao
                    ? text.qingxiaoMissing
                    : electroRover
                      ? text.electroRoverMissing
                      : xuanling
                        ? text.xuanlingMissing
                        : rebecca
                          ? text.rebeccaMissing
                          : lucy
                            ? text.lucyMissing
                            : luosela
                              ? text.luoselaMissing
                              : hiyuki
                                ? text.hiyukiMissing
                                : sigrika
                                  ? text.sigrikaMissing
                                  : luuk
                                    ? text.luukMissing
                                    : aemeath
                                      ? text.aemeathMissing
                                      : mornye
                                        ? text.mornyeMissing
                                        : lynae
                                          ? text.lynaeMissing
                                          : buling
                                            ? text.bulingMissing
                                            : chisa
                                              ? text.chisaMissing
                                              : qiuyuan
                                                ? text.qiuyuanMissing
                                                : galbrena
                                                  ? text.galbrenaMissing
                                                  : lupa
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
                                                                                                      : phrolova
                                                                                                        ? text.phrolovaMissing
                                                                                                        : augusta
                                                                                                          ? text.augustaMissing
                                                                                                          : iuno
                                                                                                            ? text.iunoMissing
                                                                                                            : denia
                                                                                                              ? text.deniaMissing
                                                                                                              : suisui
                                                                                                                ? text.suisuiMissing
                                                                                                                : lily
                                                                                                                  ? text.lilyMissing
                                                                                                                  : text.combatMissing,
          );
        character = row.character;
        updatedAt = row.updatedAt;
        issue = row.issue;
      }
      let passives: readonly string[] | undefined = options.passives;
      if (character) {
        prepared = prepareCombatant(character, conditions, updatedAt, issue);
        if (prepared.equipment.echo?.physical && conditions.physicalResistance === undefined && defaultResistances) {
          conditions = { ...conditions, physicalResistance: 0.1 };
          prepared = prepareCombatant(character, conditions, updatedAt, issue);
        }
        const havocEquipment = prepared.equipment.sonata?.id === 12 || prepared.equipment.echo?.element === 'havoc';
        if (havocEquipment && conditions.havocResistance === undefined && defaultResistances) {
          conditions = { ...conditions, havocResistance: 0.1 };
          prepared = prepareCombatant(character, conditions, updatedAt, issue);
        }
        for (const echoElement of [prepared.equipment.echo?.element, prepared.equipment.echo?.outroHit?.element]) {
          if (!echoElement) continue;
          additionalElements.push(echoElement);
          const resistance = `${echoElement}Resistance` as const;
          if (conditions[resistance] === undefined && defaultResistances) {
            conditions = { ...conditions, [resistance]: 0.1 };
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
          tuneBoost: prepared?.panel.stats.谐度破坏增幅,
          tuneProgressEfficiency: prepared && prepared.panel.stats.偏谐值累积效率 / 100,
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
      if (lucy) notices.push(text.lucyScope);
      if (rebecca) notices.push(text.rebeccaScope);
      if (denia) notices.push(text.deniaScope);
      if (lily) notices.push(text.lilyScope);
      if (suoming) notices.push(text.suomingScope);
      if (xin) notices.push(text.xinScope);
      if (jingran) notices.push(text.jingranScope);
      if (qingxiao) notices.push(text.qingxiaoScope);
      if (suisui) notices.push(text.suisuiScope);
      if (luosela) notices.push(text.luoselaScope);
      if (xuanling) notices.push(text.xuanlingScope);
      if (hiyuki) notices.push(text.hiyukiScope);
      if (sigrika) notices.push(text.sigrikaScope);
      if (luuk) notices.push(text.luukScope);
      if (aemeath) notices.push(text.aemeathScope);
      if (mornye) notices.push(text.mornyeScope);
      if (lynae) notices.push(text.lynaeScope);
      if (buling) notices.push(text.bulingScope);
      if (chisa) notices.push(text.chisaScope);
      if (qiuyuan) notices.push(text.qiuyuanScope);
      if (galbrena) notices.push(text.galbrenaScope);
      if (iuno) notices.push(text.iunoScope);
      if (augusta) notices.push(text.augustaScope);
      if (phrolova) notices.push(text.phrolovaScope);
      if (lupa) notices.push(text.lupaScope);
      if (cartethyia) notices.push(text.cartethyiaScope);
      if (ciaccona) notices.push(text.ciacconaScope);
      if (zani) notices.push(text.zaniScope);
      if (electroRover) notices.push(text.electroRoverScope);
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
          source.type === 'tuneProgress' ||
          source.type === 'stateExpired' ||
          (source.type === 'cooldownReady' && events.some(event => event.type === 'resource')) ||
          (source.type === 'dodgeSuccess' && events.some(event => event.type === 'resource')) ||
          source.type === 'sprint' ||
          source.type === 'damageTaken' ||
          source.type === 'defeat' ||
          source.type === 'combatState' ||
          source.type === 'lockTarget' ||
          source.type === 'periodicTick' ||
          source.type === 'periodicReset' ||
          source.type === 'partyIntro';
        if (!cast && !shield && !traceAssumption) return [];
        const changes = events.filter(event => event.type === 'resource');
        const change = changes.find(
          event =>
            (lily && ['绮梦香息', '梦铃的祷声', '编织命中数', '梦芳'].includes(event.resource)) ||
            (suoming && ['妄执', '雷痕剩余次数', '雷痕待命次数'].includes(event.resource)) ||
            (xin &&
              ['应世心', '照世心', '霆心域', '霆霓', '万阙连衡电磁剩余次数', '敕令', '飞阙待命次数'].includes(
                event.resource,
              )) ||
            (jingran && ['炁', '命火', '行途', '鬼护', '祸兮福兮', '万鬼同行剩余次数'].includes(event.resource)) ||
            (qingxiao &&
              ['琴心', '剑韵', '心剑意', '凝识', '清邪剑诀', '万物和鸣', '护体剑光', '御剑气劲'].includes(
                event.resource,
              )) ||
            (suisui && ['水云息', '芳菲信', '翾舞剩余次数'].includes(event.resource)) ||
            (xuanling && ['流响', '苍翎', '羽誓', '风息相依', '止如槁木召唤次数'].includes(event.resource)) ||
            (luosela && ['印象', '照片', '胶卷', '变焦', '铭记层数'].includes(event.resource)) ||
            (denia && ['黯核', '虚质粒子', '共形能量'].includes(event.resource)) ||
            (hiyuki &&
              [
                '心念',
                '寒意',
                '武霜·居合',
                '淬寒·枯霜',
                '锻雪·归刃',
                '雪锈',
                '霜罚剩余次数',
                '霜罚额外寒意次数',
              ].includes(event.resource)) ||
            (sigrika && ['符文', '句点', '日灵能量', '天赋？', '凝语', '语义的祝福'].includes(event.resource)) ||
            (luuk &&
              [
                '日髓能流',
                '终局之释义',
                '续写白昼',
                '流金回潮次数',
                '飞刃剩余命中',
                '日髓碎刃剩余命中',
                '光雨裁下受击剩余次数',
              ].includes(event.resource)) ||
            (aemeath &&
              [
                '同步率',
                '共鸣率',
                '轨迹层数',
                '封存轨迹层数',
                '星屑共振剩余次数',
                '星与星之间',
                '光翼震谐倍率层数',
              ].includes(event.resource)) ||
            (mornye &&
              ['静质量能', '相对动能', '广域观测脱离剩余次数', '有界性证明剩余次数'].includes(event.resource)) ||
            (lynae && ['溢彩', '流光', '本色', '预调色', '心之彩', '颜料剩余次数'].includes(event.resource)) ||
            (buling &&
              ['卦象一', '卦象二', '卦象三', '卦象四', '五雷荡煞阵剩余跳数', '牵引剩余命中'].includes(
                event.resource,
              )) ||
            (chisa && ['锯环残响', '命弦·本流', '已消耗锯环残响'].includes(event.resource)) ||
            (qiuyuan && event.resource === '挑灯问剑') ||
            (galbrena && ['罪火', '净炼火', '余火', '死运既定'].includes(event.resource)) ||
            (iuno && ['灵性', '越限的弦引次数'].includes(event.resource)) ||
            (augusta && ['战势', '权炳', '威慑', '以众愿为冕', '烈阳次数'].includes(event.resource)) ||
            (phrolova && ['乐声', '余响', '余响溢出', '赫卡忒声骸触发次数'].includes(event.resource)) ||
            (lupa && ['狼焰', '狼魂', '追猎强化', '自动脱离剩余次数'].includes(event.resource)) ||
            (cartethyia && ['决意', '集意'].includes(event.resource)) ||
            (ciaccona && ['音律', '谐律速奏次数', '四拍重奏剩余命中', '演绎剩余主音'].includes(event.resource)) ||
            (zani && ['冗余动能', '焰光', '灼焰期间消耗焰光'].includes(event.resource)) ||
            (electroRover && ['电涌', '霆怒'].includes(event.resource)) ||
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
            ...(source.type === 'combatState' && { inCombat: source.inCombat }),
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
            (cast && hits.some(hit => hit.type === 'echoHit' && hit.action !== cast.action)) ||
            hits.some(
              hit =>
                hit.damageId === undefined ||
                (hit.type === 'hit' && hits[0].type === 'hit' && hit.damageType !== hits[0].damageType) ||
                'snapshot' in hit ||
                (zani && hit.type !== 'echoHit' && hit.countsAsFrazzle) ||
                (hit.type === 'hit' &&
                  (hit.element ||
                    hit.attribute ||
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
            prepared.equipment.sonata?.id === 12 || prepared.equipment.echo?.element === 'havoc',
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
