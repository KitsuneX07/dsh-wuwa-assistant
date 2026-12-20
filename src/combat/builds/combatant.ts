import { 焰痕 } from '../weapons/长刃/焰痕/index.ts';
import { 奔狼燎原之焰 } from '../sonatas/奔狼燎原之焰/index.ts';
import { 荣耀狮像 } from '../echoes/荣耀狮像/index.ts';
import { 不屈命定之冠 } from '../weapons/迅刀/不屈命定之冠/index.ts';
import { 愿戴荣光之旅 } from '../sonatas/愿戴荣光之旅/index.ts';
import { 林间的咏叹调 } from '../weapons/佩枪/林间的咏叹调/index.ts';
import { 流云逝尽之空 } from '../sonatas/流云逝尽之空/index.ts';
import { 共鸣回响芙露德莉斯 } from '../echoes/共鸣回响·芙露德莉斯/index.ts';
import { 焰光裁定 } from '../weapons/臂铠/焰光裁定/index.ts';
import { 荣光节使 } from '../echoes/荣光节使/index.ts';
import { 血誓盟约 } from '../weapons/迅刀/血誓盟约/index.ts';
import { 鸣钟之龟 } from '../echoes/鸣钟之龟/index.ts';
import { 海的呢喃 } from '../weapons/音感仪/海的呢喃/index.ts';
import { 不灭航路 } from '../weapons/迅刀/不灭航路/index.ts';
import { 叹息古龙 } from '../echoes/叹息古龙/index.ts';
import { 无惧浪涛之勇 } from '../sonatas/无惧浪涛之勇/index.ts';
import { 和光回唱 } from '../weapons/音感仪/和光回唱/index.ts';
import { 梦魇哀声鸷 } from '../echoes/梦魇·哀声鸷/index.ts';
import { 此间永驻之光 } from '../sonatas/此间永驻之光/index.ts';
import { 悲喜剧 } from '../weapons/臂铠/悲喜剧/index.ts';
import { 梦魇无常凶鹭 } from '../echoes/梦魇·无常凶鹭/index.ts';
import { 幽夜隐匿之帷 } from '../sonatas/幽夜隐匿之帷/index.ts';
import { 死与舞 } from '../weapons/佩枪/死与舞/index.ts';
import { 异构武装 } from '../echoes/异构武装/index.ts';
import { 凌冽决断之心 } from '../sonatas/凌冽决断之心/index.ts';
import { 裁春 } from '../weapons/迅刀/裁春/index.ts';
import { 星序协响 } from '../weapons/音感仪/星序协响/index.ts';
import { 诸方玄枢 } from '../weapons/臂铠/诸方玄枢/index.ts';
import { 彻空冥雷 } from '../sonatas/彻空冥雷/index.ts';
import { 梦魇云闪之鳞 } from '../echoes/梦魇·云闪之鳞/index.ts';
import { 琼枝冰绡 } from '../weapons/音感仪/琼枝冰绡/index.ts';
import type { Character } from '../../shared/protocol.ts';
import { leadEcho, leadEffect } from '../../shared/effects/index.ts';
import { 赫卡忒 } from '../echoes/赫卡忒/index.ts';
import { 角 } from '../echoes/角/index.ts';
import { 燎照之骑 } from '../echoes/燎照之骑/index.ts';
import { 梦魇燎照之骑 } from '../echoes/梦魇·燎照之骑/index.ts';
import { 无常凶鹭 } from '../echoes/无常凶鹭/index.ts';
import { 无归的谬误 } from '../echoes/无归的谬误/index.ts';
import { 梦魇无冠者 } from '../echoes/梦魇·无冠者/index.ts';
import { 轻云出月 } from '../sonatas/轻云出月/index.ts';
import { 隐世回光 } from '../sonatas/隐世回光/index.ts';
import { 沉日劫明 } from '../sonatas/沉日劫明/index.ts';
import { 熔山裂谷 } from '../sonatas/熔山裂谷/index.ts';
import { 浮星祛暗 } from '../sonatas/浮星祛暗/index.ts';
import { 时和岁稔 } from '../weapons/长刃/时和岁稔/index.ts';
import { 掣傀之手 } from '../weapons/音感仪/掣傀之手/index.ts';
import { 梦魇朔雷之鳞 } from '../echoes/梦魇·朔雷之鳞/index.ts';
import { 高天共奏之曲 } from '../sonatas/高天共奏之曲/index.ts';
import { 苍鳞千嶂 } from '../weapons/长刃/苍鳞千嶂/index.ts';
import { 啸谷长风 } from '../sonatas/啸谷长风/index.ts';
import { 梦魇飞廉之猩 } from '../echoes/梦魇·飞廉之猩/index.ts';
import { 千古洑流 } from '../weapons/迅刀/千古洑流/index.ts';
import { 赫奕流明 } from '../weapons/迅刀/赫奕流明/index.ts';
import { 源能机锋 } from '../weapons/长刃/源能机锋/index.ts';
import { 浩境粼光 } from '../weapons/长刃/浩境粼光/index.ts';
import { 镭射切变 } from '../weapons/迅刀/镭射切变/index.ts';
import { 相位涟漪 } from '../weapons/佩枪/相位涟漪/index.ts';
import { 停驻之烟 } from '../weapons/佩枪/停驻之烟/index.ts';
import { 擎渊怒涛 } from '../weapons/臂铠/擎渊怒涛/index.ts';
import { 脉冲协臂 } from '../weapons/臂铠/脉冲协臂/index.ts';
import { 玻色星仪 } from '../weapons/音感仪/玻色星仪/index.ts';
import { 漪澜浮录 } from '../weapons/音感仪/漪澜浮录/index.ts';
import { modeledFourStarWeapon } from '../weapons/families.ts';
import type { Equipment } from '../engine/equipment.ts';
import type { DamageSetup } from '../engine/settlement.ts';
import { preparePanel } from './panel.ts';

const weapons: Record<number, (rank: number) => NonNullable<Equipment['weapon']>> = {
  21010036: 焰痕,
  21020056: 不屈命定之冠,
  21030026: 林间的咏叹调,
  21020036: 不灭航路,
  21040026: 悲喜剧,
  21030016: 死与舞,
  21020026: 裁春,
  21050036: 星序协响,
  21020015: 千古洑流,
  21020016: 赫奕流明,
  21040016: 诸方玄枢,
  21010016: 苍鳞千嶂,
  21010026: 时和岁稔,
  21050026: 琼枝冰绡,
  21050016: 掣傀之手,
  21010045: 源能机锋,
  21010015: 浩境粼光,
  21020045: 镭射切变,
  21030045: 相位涟漪,
  21030015: 停驻之烟,
  21040015: 擎渊怒涛,
  21040045: 脉冲协臂,
  21050045: 玻色星仪,
  21050015: 漪澜浮录,
  21050046: 和光回唱,
  21050056: 海的呢喃,
  21020046: 血誓盟约,
  21040036: 焰光裁定,
};
const passivesByCharacter: Record<number, string[]> = {
  1207: ['记住我的名字', '胜利为我呼嚎'],
  1409: ['以心织就颂愿', '以风刻痕留蚀'],
  1407: ['幕间伴奏', '黎那汐塔之风'],
  1507: ['快速响应', '无惧苦痛'],
  1607: ['「药」', '「毒」'],
  1406: ['空渡浮尘', '无垠之风'],
  1408: ['空渡浮尘', '无垠之风'],
  1206: ['领航之焰', '迎海投火的决意'],
  1501: ['屏息', '静聆'],
  1502: ['屏息', '静聆'],
  1506: ['临在', '启示'],
  1606: ['沉浸式演出', '无尽引力珍奇箱'],
  1107: ['无瑕净度', '艺术至上'],
  1105: ['挥毫', '点睛'],
  1102: ['凝冰', '瀑雪'],
  1103: ['泛音区间', '激策回馈'],
  1203: ['生气的黑咩', '咩咩加油歌'],
  1204: ['密接和应', '节奏自由'],
  1205: ['潜谋', '散势'],
  1305: ['睿知', '潜心'],
  1302: ['浸渍痛楚', '目标专注'],
  1304: ['沐光', '凝神'],
  1404: ['垂天平澜', '蕴风集流'],
  1405: ['形释无极', '覆映吾身'],
  1503: ['自然的献礼', '生命的恩惠'],
  1505: ['死生流溢', '自我引力'],
  1603: ['温床', '侵占'],
  1601: ['护心', '岿然'],
  1604: ['变格', '拢音'],
};

const nodes = new Map([
  ['常态攻击', 1],
  ['共鸣技能', 2],
  ['共鸣解放', 3],
  ['变奏技能', 6],
  ['共鸣回路', 7],
]);

export function prepareCombatant(
  c: Character,
  enemy: {
    enemyLevel: number;
    aeroResistance?: number;
    fusionResistance?: number;
    electroResistance?: number;
    glacioResistance?: number;
    havocResistance?: number;
    spectroResistance?: number;
    echoSkillLevel?: number;
  },
  updatedAt?: number,
  issue?: string,
) {
  const panel = preparePanel(c);
  const lead = leadEffect(c.echoes.items);
  const first = leadEcho(c.echoes.items);
  const turtle = first && (first.id === 390080005 || first.name === '鸣钟之龟');
  const hecate = first && (first.id === 6000085 || first.id === 60000855);
  const rider = first && (first.id === 390080007 || first.name === '燎照之骑');
  const nightmareRider = first && (first.id === 6000091 || first.id === 60000915 || first.name === '梦魇·燎照之骑');
  const heron = first && (first.id === 6000052 || first.id === 60000525 || first.name === '无常凶鹭');
  const fallacy = first && (first.id === 6000060 || first.id === 60000605 || first.name === '无归的谬误');
  const jue = first && (first.id === 6000059 || first.id === 60000595 || first.name === '角');
  const weaponRank = c.weapon?.resonanceLevel;
  const equipment = {
    // 五把仅回协奏的四星武器沿用奇幻变奏口径，不注册战斗模型，面板的 weapon_conditional 继续列为未计入项。
    weapon:
      c.weapon && weaponRank !== undefined && !panel.gaps.includes('weapon_rank') && !panel.gaps.includes('weapon_base')
        ? (weapons[c.weapon.id]?.(weaponRank) ?? modeledFourStarWeapon(c.weapon.id, weaponRank))
        : undefined,
    sonata:
      奔狼燎原之焰(panel.sets[18] ?? 0) ??
      愿戴荣光之旅(panel.sets[17] ?? 0) ??
      流云逝尽之空(panel.sets[16] ?? 0) ??
      无惧浪涛之勇(panel.sets[14] ?? 0) ??
      幽夜隐匿之帷(panel.sets[12] ?? 0) ??
      (c.element.id === 1 ? 凌冽决断之心(panel.sets[10] ?? 0) : undefined) ??
      (c.element.id === 4 ? 啸谷长风(panel.sets[4] ?? 0) : undefined) ??
      (c.element.id === 3 ? 彻空冥雷(panel.sets[3] ?? 0) : undefined) ??
      (c.element.id === 2 ? 熔山裂谷(panel.sets[2] ?? 0) : undefined) ??
      (c.element.id === 5 ? 此间永驻之光(panel.sets[11] ?? 0) : undefined) ??
      (c.element.id === 5 ? 浮星祛暗(panel.sets[5] ?? 0) : undefined) ??
      高天共奏之曲(panel.sets[13] ?? 0) ??
      轻云出月(panel.sets[8] ?? 0) ??
      隐世回光(panel.sets[7] ?? 0) ??
      (c.element.id === 6 ? 沉日劫明(panel.sets[6] ?? 0) : undefined),
    echo:
      c.element.id === 2 && lead?.id === 6000114
        ? 荣耀狮像(enemy.echoSkillLevel ?? 5)
        : c.element.id === 4 && lead?.id === 6000106
          ? 共鸣回响芙露德莉斯(enemy.echoSkillLevel ?? 5, c.id)
          : c.element.id === 5 && lead?.id === 6000104
            ? 荣光节使(enemy.echoSkillLevel ?? 5)
            : turtle
              ? 鸣钟之龟(enemy.echoSkillLevel ?? 5)
              : c.element.id === 2 && lead?.id === 6000084
                ? 叹息古龙(enemy.echoSkillLevel ?? 5)
                : c.element.id === 5 && lead?.id === 6000092
                  ? 梦魇哀声鸷(enemy.echoSkillLevel ?? 5)
                  : lead?.id === 6000087
                    ? 梦魇无常凶鹭(enemy.echoSkillLevel ?? 5)
                    : c.element.id === 1 && lead?.id === 6000083
                      ? 异构武装(enemy.echoSkillLevel ?? 5)
                      : c.element.id === 2 && rider
                        ? 燎照之骑(enemy.echoSkillLevel ?? 5)
                        : c.id === 1204 && hecate
                          ? 赫卡忒(enemy.echoSkillLevel ?? 5)
                          : c.element.id === 3 && lead?.id === 6000088
                            ? 梦魇云闪之鳞(enemy.echoSkillLevel ?? 5)
                            : c.element.id === 3 && lead?.id === 6000089
                              ? 梦魇朔雷之鳞(enemy.echoSkillLevel ?? 5)
                              : c.element.id === 4 && lead?.id === 6000086
                                ? 梦魇飞廉之猩(enemy.echoSkillLevel ?? 5)
                                : (c.id === 1105 || c.id === 1102 || c.id === 1405 || c.id === 1601) && heron
                                  ? 无常凶鹭(enemy.echoSkillLevel ?? 5)
                                  : (c.element.id === 5 || c.id === 1103) && fallacy
                                    ? 无归的谬误(enemy.echoSkillLevel ?? 5)
                                    : c.element.id === 6 && lead?.id === 6000090
                                      ? 梦魇无冠者(enemy.echoSkillLevel ?? 5)
                                      : c.element.id === 2 && nightmareRider
                                        ? 梦魇燎照之骑(enemy.echoSkillLevel ?? 5)
                                        : c.element.id === 5 && jue
                                          ? 角(enemy.echoSkillLevel ?? 5)
                                          : undefined,
  };
  const covered = new Set([
    equipment.weapon && 'weapon_conditional',
    equipment.sonata && `sonata:${equipment.sonata.id}:5`,
    equipment.echo && 'echo_active',
  ]);
  panel.excluded = panel.excluded.filter(effect => !covered.has(effect));
  // Modeled lead effects are applied on individual hits.
  const stats = { ...panel.stats };
  if (!equipment.echo) for (const { stat, value } of panel.leadBonuses) stats[stat] = (stats[stat] ?? 0) + value;
  const skillLevels: Record<number, number> = {};
  for (const skill of c.skills) {
    const node = nodes.get(skill.type);
    if (node !== undefined) skillLevels[node] = skill.level;
  }
  const percent = (stat: string) => (stats[stat] ?? 0) / 100;
  const setup: DamageSetup = {
    level: c.level,
    attack: stats.攻击,
    baseAttack: panel.baseAttack,
    ...((c.id === 1601 || turtle) && { defense: stats.防御, baseDefense: panel.breakdown.防御?.base }),
    critRate: percent('暴击'),
    critDamage: percent('暴击伤害'),
    ...(c.element.id === 2 && { fusionBonus: percent('热熔伤害加成') }),
    ...(c.element.id === 3 && { electroBonus: percent('导电伤害加成') }),
    ...(c.element.id === 4 && { aeroBonus: percent('气动伤害加成') }),
    ...((c.element.id === 1 || turtle) && { glacioBonus: percent('冷凝伤害加成') }),
    maxHp: stats.生命,
    baseHp: panel.breakdown.生命?.base,
    ...((c.element.id === 5 || fallacy) && { spectroBonus: percent('衍射伤害加成') }),
    ...((c.id === 1105 ||
      c.id === 1102 ||
      c.element.id === 6 ||
      c.id === 1204 ||
      (panel.sets[12] ?? 0) >= 2 ||
      equipment.echo?.id === 6000087) && {
      havocBonus: percent('湮灭伤害加成'),
    }),
    skillLevels,
    typeBonus: {
      basic: percent('普攻伤害加成'),
      heavy: percent('重击伤害加成'),
      resonanceSkill: percent('共鸣技能伤害加成'),
      liberation: percent('共鸣解放伤害加成'),
    },
    enemy: {
      id: 'enemy',
      level: enemy.enemyLevel,
      aeroResistance: enemy.aeroResistance,
      ...(enemy.fusionResistance !== undefined && { fusionResistance: enemy.fusionResistance }),
      ...(enemy.electroResistance !== undefined && { electroResistance: enemy.electroResistance }),
      glacioResistance: enemy.glacioResistance,
      havocResistance: enemy.havocResistance,
      spectroResistance: enemy.spectroResistance,
    },
  };
  const passives = panel.full ? (passivesByCharacter[c.id] ?? []) : [];
  const healingStats = {
    attack: stats.攻击,
    baseAttack: panel.baseAttack,
    ...((c.id === 1601 || turtle) && { defense: stats.防御, baseDefense: panel.breakdown.防御?.base }),
    maxHp: stats.生命,
    baseHp: panel.breakdown.生命?.base,
    skillLevels,
    healingBonus: percent('治疗效果加成'),
  };
  const weapon = c.weapon && {
    id: c.weapon.id,
    level: c.weapon.level,
    breach: c.weapon.breach,
    rank: c.weapon.resonanceLevel,
  };
  return {
    character: c.id,
    breach: c.breach,
    weapon,
    equipment,
    sequence: c.chainUnlocked,
    passives,
    healingStats,
    panel,
    setup,
    updatedAt,
    issue,
  };
}
