import { lupa } from './characters/2_4/露帕/index.ts';
import { rates as lupaRates } from './characters/2_4/露帕/data.ts';
import { cartethyia } from './characters/2_4/卡提希娅/index.ts';
import { rates as cartethyiaRates } from './characters/2_4/卡提希娅/data.ts';
import { ciaccona } from './characters/2_3/夏空/index.ts';
import { rates as ciacconaRates } from './characters/2_3/夏空/data.ts';
import { zani } from './characters/2_3/赞妮/index.ts';
import { rates as zaniRates } from './characters/2_3/赞妮/data.ts';
import { aeroRover, maleAeroRover } from './characters/2_2/漂泊者-气动/index.ts';
import { rates as aeroRoverRates } from './characters/2_2/漂泊者-气动/data.ts';
import { cantarella } from './characters/2_2/坎特蕾拉/index.ts';
import { rates as cantarellaRates } from './characters/2_2/坎特蕾拉/data.ts';
import { brant } from './characters/2_1/布兰特/index.ts';
import { rates as brantRates } from './characters/2_1/布兰特/data.ts';
import { phoebe } from './characters/2_1/菲比/index.ts';
import { rates as phoebeRates } from './characters/2_1/菲比/data.ts';
import { spectroRover, maleSpectroRover } from './characters/2_1/漂泊者-衍射/index.ts';
import { rates as spectroRoverRates } from './characters/2_1/漂泊者-衍射/data.ts';
import { roccia } from './characters/2_0/洛可可/index.ts';
import { rates as rocciaRates } from './characters/2_0/洛可可/data.ts';
import { carlotta } from './characters/2_0/珂莱塔/index.ts';
import { rates as carlottaRates } from './characters/2_0/珂莱塔/data.ts';
import { camellya } from './characters/1_4/椿/index.ts';
import { rates as camellyaRates } from './characters/1_4/椿/data.ts';
import { shorekeeper } from './characters/1_3/守岸人/index.ts';
import { rates as shorekeeperRates } from './characters/1_3/守岸人/data.ts';
import { xiangliyao } from './characters/1_2/相里要/index.ts';
import { rates as xiangliyaoRates } from './characters/1_2/相里要/data.ts';
import { zhezhi } from './characters/1_2/折枝/index.ts';
import { rates as zhezhiRates } from './characters/1_2/折枝/data.ts';
import { taoqi } from './characters/1_0/桃祈/index.ts';
import { changli } from './characters/1_1/长离/index.ts';
import { rates as changliRates } from './characters/1_1/长离/data.ts';
import { rates as taoqiRates } from './characters/1_0/桃祈/data.ts';
import { jinhsi } from './characters/1_1/今汐/index.ts';
import { rates as jinhsiRates } from './characters/1_1/今汐/data.ts';
import { baizhi } from './characters/1_0/白芷/index.ts';
import { rates as baizhiRates } from './characters/1_0/白芷/data.ts';
import { jianxin } from './characters/1_0/鉴心/index.ts';
import { encore } from './characters/1_0/安可/index.ts';
import { rates as encoreRates } from './characters/1_0/安可/data.ts';
import { rates as jianxinRates } from './characters/1_0/鉴心/data.ts';
import { extraSkillElements } from './builds/skill-elements.ts';
import { prepareTemplate } from './builds/templates.ts';
export { prepareTemplate };
import { mortefi } from './characters/1_0/莫特斐/index.ts';
import { rates as mortefiRates } from './characters/1_0/莫特斐/data.ts';
import { yinlin } from './characters/1_0/吟霖/index.ts';
import { rates as yinlinRates } from './characters/1_0/吟霖/data.ts';
import { jiyan } from './characters/1_0/忌炎/index.ts';
import { rates as jiyanRates } from './characters/1_0/忌炎/data.ts';
import { sanhua } from './characters/1_0/散华/index.ts';
import { rates as sanhuaRates } from './characters/1_0/散华/data.ts';
import { rates as verinaRates } from './characters/1_0/维里奈/data.ts';
import { rates as roverRates } from './characters/1_0/漂泊者-湮灭/rates.ts';
import { settleDamage, type DamageSetup } from './engine/settlement.ts';
import { verina } from './characters/1_0/维里奈/index.ts';
import { havocRover } from './characters/1_0/漂泊者-湮灭/index.ts';
import { startBattle } from './engine/battle.ts';
import type { BattleOptions, BattleEvent, Element } from './engine/model.ts';
export { NEGATIVE_STATUSES, TARGET_CONDITIONS, TARGET_RANKS } from './engine/model.ts';
export { equipmentNeedsHp } from './engine/equipment.ts';

export type {
  BattleOptions,
  Element,
  BattleEvent,
  Input,
  Command,
  Blocked,
  Resource,
  ResourceKind,
  Confidence,
} from './engine/model.ts';

export type { Estimate, UsedEstimate } from './engine/estimates.ts';
export { calculateDirectDamage, type DirectDamageInput } from './engine/damage.ts';
export { settleHavocRoverDamage, type HavocRoverDamageSetup } from './characters/1_0/漂泊者-湮灭/damage.ts';

export type { DamageSetup };
const models = [
  { model: lupa, rates: lupaRates, element: 'fusion' },
  { model: cartethyia, rates: cartethyiaRates, element: 'aero' },
  { model: ciaccona, rates: ciacconaRates, element: 'aero' },
  { model: zani, rates: zaniRates, element: 'spectro' },
  { model: aeroRover, rates: aeroRoverRates, element: 'aero' },
  { model: maleAeroRover, rates: aeroRoverRates, element: 'aero' },
  { model: cantarella, rates: cantarellaRates, element: 'havoc' },
  { model: brant, rates: brantRates, element: 'fusion' },
  { model: phoebe, rates: phoebeRates, element: 'spectro' },
  { model: spectroRover, rates: spectroRoverRates, element: 'spectro' },
  { model: maleSpectroRover, rates: spectroRoverRates, element: 'spectro' },
  { model: roccia, rates: rocciaRates, element: 'havoc' },
  { model: carlotta, rates: carlottaRates, element: 'glacio' },
  { model: camellya, rates: camellyaRates, element: 'havoc' },
  { model: shorekeeper, rates: shorekeeperRates, element: 'spectro' },
  { model: xiangliyao, rates: xiangliyaoRates, element: 'electro' },
  { model: zhezhi, rates: zhezhiRates, element: 'glacio' },
  { model: changli, rates: changliRates, element: 'fusion' },
  { model: jinhsi, rates: jinhsiRates, element: 'spectro' },
  { model: taoqi, rates: taoqiRates, element: 'havoc' },
  { model: baizhi, rates: baizhiRates, element: 'glacio' },
  { model: encore, rates: encoreRates, element: 'fusion' },
  { model: jianxin, rates: jianxinRates, element: 'aero' },
  { model: mortefi, rates: mortefiRates, element: 'fusion' },
  { model: yinlin, rates: yinlinRates, element: 'electro' },
  { model: jiyan, rates: jiyanRates, element: 'aero' },
  { model: sanhua, rates: sanhuaRates, element: 'glacio' },
  { model: havocRover, rates: roverRates, element: 'havoc' },
  { model: verina, rates: verinaRates, element: 'spectro' },
] as const;
function lookup(character: number) {
  const entry = models.find(({ model }) => model.id === character);
  if (!entry) throw new RangeError('unknown_character');
  return entry;
}
// Sanhua and Mortefi can land Havoc hits with their lead Echo. Resolve missing Echo resistance per hit.
export function validResistances(
  character: number,
  enemy: Partial<DamageSetup['enemy']>,
  spectroEcho = false,
  havocEquipment = false,
  additionalElements: readonly Element[] = [],
) {
  const { element } = lookup(character);
  const allowed = new Set([
    element,
    ...(character === 1512 ? ['fusion' as const] : []),
    ...additionalElements,
    ...extraSkillElements(character).map(skill => skill.element),
  ]);
  if (enemy[`${element}Resistance`] === undefined) return false;
  if (!allowed.has('fusion') && enemy.fusionResistance !== undefined) return false;
  if (!allowed.has('electro') && enemy.electroResistance !== undefined) return false;
  if (!allowed.has('aero') && enemy.aeroResistance !== undefined) return false;
  if (!allowed.has('glacio') && character !== 1406 && character !== 1408 && enemy.glacioResistance !== undefined)
    return false;
  if (!allowed.has('spectro') && character !== 1103 && !spectroEcho && enemy.spectroResistance !== undefined)
    return false;
  return (
    havocEquipment ||
    character === 1405 ||
    allowed.has('havoc') ||
    element === 'glacio' ||
    character === 1204 ||
    enemy.havocResistance === undefined
  );
}
export function settleCharacterDamage(
  character: number,
  events: readonly (readonly BattleEvent[])[],
  setup: DamageSetup | undefined = prepareTemplate(character)?.setup,
  havocEquipment = false,
  additionalElements: readonly Element[] = [],
) {
  const { rates, element } = lookup(character);
  if (!setup) throw new RangeError('missing_build');
  const extraElements = new Set(additionalElements);
  for (const event of events.flat()) {
    if (event.type === 'hit' && event.element) extraElements.add(event.element);
    if (event.type === 'echoHit' && (event.element === 'glacio' || event.element === 'electro'))
      extraElements.add(event.element);
    if (event.type === 'erosionDamage') extraElements.add('aero');
    if (event.type === 'frazzleDamage') extraElements.add('spectro');
    if (event.type === 'electroFlareDamage') extraElements.add('electro');
    if (event.type === 'fusionBurstDamage') extraElements.add('fusion');
    if (event.type === 'glacioChafeDamage') extraElements.add('glacio');
  }
  if (
    !validResistances(
      character,
      setup.enemy,
      events.some(step => step.some(event => event.type === 'echoHit' && event.element === 'spectro')),
      havocEquipment ||
        events.some(step =>
          step.some(event => (event.type === 'echoHit' || event.type === 'outroHit') && event.element === 'havoc'),
        ),
      [...extraElements],
    )
  )
    throw new RangeError('invalid_resistance');
  return settleDamage(character, rates, events, setup, element);
}

// Explicit build inputs are complete overrides. Never mix saved or test equipment with a template.
function defaultBuild(options: BattleOptions) {
  if (
    options.sequence !== undefined ||
    options.passives !== undefined ||
    options.equipment !== undefined ||
    options.healingStats !== undefined
  )
    return;
  return prepareTemplate(options.character);
}
function withBuild(options: BattleOptions, build: ReturnType<typeof prepareTemplate>) {
  if (!build) {
    if (
      (options.character === 1501 || options.character === 1502) &&
      (options.sequence ?? 0) >= 3 &&
      options.energyRegen === undefined
    )
      return { ...options, energyRegen: 1.2 };
    return options;
  }
  const { sequence, passives, equipment, healingStats } = build;
  return {
    ...options,
    sequence,
    passives,
    equipment,
    healingStats,
    energyRegen: options.energyRegen ?? build.panel.stats.共鸣效率 / 100,
    critRate: options.critRate ?? build.setup.critRate,
    tuneBoost: options.tuneBoost ?? build.panel.stats.谐度破坏增幅,
    tuneProgressEfficiency: options.tuneProgressEfficiency ?? build.panel.stats.偏谐值累积效率 / 100,
    level: options.level ?? build.setup.level,
  };
}
export function createBattle(options: BattleOptions) {
  const { model, element } = lookup(options.character);
  return startBattle(model, withBuild(options, defaultBuild(options)), undefined, element);
}
export { 宙算仪轨 } from './weapons/长刃/宙算仪轨/index.ts';
export { 星构寻辉之环 } from './sonatas/星构寻辉之环/index.ts';
export { 炉芯机骸 } from './echoes/炉芯机骸/index.ts';
export { 溢彩荧辉 } from './weapons/佩枪/溢彩荧辉/index.ts';
export { 逆光跃彩之约 } from './sonatas/逆光跃彩之约/index.ts';
export { 海维夏 } from './echoes/海维夏/index.ts';
export { 昙切 } from './weapons/长刃/昙切/index.ts';
export { 命理崩毁之弦 } from './sonatas/命理崩毁之弦/index.ts';
export { 共鸣回响鸣式利维亚坦 } from './echoes/共鸣回响·鸣式·利维亚坦/index.ts';
export { 万物持存的注释 } from './weapons/臂铠/万物持存的注释/index.ts';
export { 海之女 } from './echoes/海之女/index.ts';
export { 驭冕铸雷之权 } from './weapons/长刃/驭冕铸雷之权/index.ts';
export { 荣斗铸锋之冠 } from './sonatas/荣斗铸锋之冠/index.ts';
export { 伪作的神王 } from './echoes/伪作的神王/index.ts';
export { 千古洑流 } from './weapons/迅刀/千古洑流/index.ts';
export { 源能机锋 } from './weapons/长刃/源能机锋/index.ts';
export { 浩境粼光 } from './weapons/长刃/浩境粼光/index.ts';
export { 镭射切变 } from './weapons/迅刀/镭射切变/index.ts';
export { 相位涟漪 } from './weapons/佩枪/相位涟漪/index.ts';
export { 停驻之烟 } from './weapons/佩枪/停驻之烟/index.ts';
export { 擎渊怒涛 } from './weapons/臂铠/擎渊怒涛/index.ts';
export { 脉冲协臂 } from './weapons/臂铠/脉冲协臂/index.ts';
export { 玻色星仪 } from './weapons/音感仪/玻色星仪/index.ts';
export { 漪澜浮录 } from './weapons/音感仪/漪澜浮录/index.ts';
export { 异响空灵 } from './weapons/长刃/异响空灵/index.ts';
export { 重破刃41型 } from './weapons/长刃/重破刃-41型/index.ts';
export { 永夜长明 } from './weapons/长刃/永夜长明/index.ts';
export { 东落 } from './weapons/长刃/东落/index.ts';
export { 纹秋 } from './weapons/长刃/纹秋/index.ts';
export { 凋亡频移 } from './weapons/长刃/凋亡频移/index.ts';
export { 容赦的沉思录 } from './weapons/长刃/容赦的沉思录/index.ts';
export { 金穹 } from './weapons/长刃/金穹/index.ts';
export { 心之锚 } from './weapons/迅刀/心之锚/index.ts';
export { 行进序曲 } from './weapons/迅刀/行进序曲/index.ts';
export { 瞬斩刀18型 } from './weapons/迅刀/瞬斩刀-18型/index.ts';
export { 不归孤军 } from './weapons/迅刀/不归孤军/index.ts';
export { 西升 } from './weapons/迅刀/西升/index.ts';
export { 飞景 } from './weapons/迅刀/飞景/index.ts';
export { 永续坍缩 } from './weapons/迅刀/永续坍缩/index.ts';
export { 风流的寓言诗 } from './weapons/迅刀/风流的寓言诗/index.ts';
export { 翼锋 } from './weapons/迅刀/翼锋/index.ts';
export { 华彩乐段 } from './weapons/佩枪/华彩乐段/index.ts';
export { 穿击枪26型 } from './weapons/佩枪/穿击枪-26型/index.ts';
export { 无眠烈火 } from './weapons/佩枪/无眠烈火/index.ts';
export { 飞逝 } from './weapons/佩枪/飞逝/index.ts';
export { 奔雷 } from './weapons/佩枪/奔雷/index.ts';
export { 悖论喷流 } from './weapons/佩枪/悖论喷流/index.ts';
export { 叙别的罗曼史 } from './weapons/佩枪/叙别的罗曼史/index.ts';
export { 阳焰 } from './weapons/佩枪/阳焰/index.ts';
export { 呼啸重音 } from './weapons/臂铠/呼啸重音/index.ts';
export { 钢影拳21丁型 } from './weapons/臂铠/钢影拳-21丁型/index.ts';
export { 袍泽之固 } from './weapons/臂铠/袍泽之固/index.ts';
export { 骇行 } from './weapons/臂铠/骇行/index.ts';
export { 金掌 } from './weapons/臂铠/金掌/index.ts';
export { 尘云旋臂 } from './weapons/臂铠/尘云旋臂/index.ts';
export { 酩酊的英雄志 } from './weapons/臂铠/酩酊的英雄志/index.ts';
export { 凌空 } from './weapons/臂铠/凌空/index.ts';
export { 渊海回声 } from './weapons/音感仪/渊海回声/index.ts';
export { 奇幻变奏 } from './weapons/音感仪/奇幻变奏/index.ts';
export { 大海的馈赠 } from './weapons/音感仪/大海的馈赠/index.ts';
export { 鸣动仪25型 } from './weapons/音感仪/鸣动仪-25型/index.ts';
export { 今州守望 } from './weapons/音感仪/今州守望/index.ts';
export { 异度 } from './weapons/音感仪/异度/index.ts';
export { 清音 } from './weapons/音感仪/清音/index.ts';
export { 核熔星盘 } from './weapons/音感仪/核熔星盘/index.ts';
export { 虚饰的华尔兹 } from './weapons/音感仪/虚饰的华尔兹/index.ts';
export { 曜光 } from './weapons/音感仪/曜光/index.ts';
export { 梦魇无冠者 } from './echoes/梦魇·无冠者/index.ts';
export { 沉日劫明 } from './sonatas/沉日劫明/index.ts';
export { 隐世回光 } from './sonatas/隐世回光/index.ts';
export { 无归的谬误 } from './echoes/无归的谬误/index.ts';
export { 无常凶鹭 } from './echoes/无常凶鹭/index.ts';

import {
  startTeam,
  readLedger,
  type TeamMember,
  type SwapMode,
  type TeamStep,
  type LedgerEntry,
} from './engine/team.ts';
export type { TeamMember, SwapMode, TeamStep, LedgerEntry };
export { readLedger };
export function createTeam(...args: [members: readonly TeamMember[]]) {
  // 已删除的严格模式与诊断选项不再被静默忽略。
  if (args.length > 1) throw new RangeError('unsupported_options');
  if (args.length !== 1) throw new RangeError('invalid_team');
  const members = args[0].map(member => {
    const build = defaultBuild(member);
    return withBuild(member, build);
  });
  return startTeam(members, lookup);
}
export { 轻云出月 } from './sonatas/轻云出月/index.ts';

export { 星序协响 } from './weapons/音感仪/星序协响/index.ts';

export { 裁春 } from './weapons/迅刀/裁春/index.ts';

export { 死与舞 } from './weapons/佩枪/死与舞/index.ts';
export { 异构武装 } from './echoes/异构武装/index.ts';
export { 凌冽决断之心 } from './sonatas/凌冽决断之心/index.ts';

export { 悲喜剧 } from './weapons/臂铠/悲喜剧/index.ts';
export { 梦魇无常凶鹭 } from './echoes/梦魇·无常凶鹭/index.ts';
export { 幽夜隐匿之帷 } from './sonatas/幽夜隐匿之帷/index.ts';

export { 梦魇哀声鸷 } from './echoes/梦魇·哀声鸷/index.ts';
export { 此间永驻之光 } from './sonatas/此间永驻之光/index.ts';

export { 血誓盟约 } from './weapons/迅刀/血誓盟约/index.ts';
export { 鸣钟之龟 } from './echoes/鸣钟之龟/index.ts';
export { 海的呢喃 } from './weapons/音感仪/海的呢喃/index.ts';
export { 和光回唱 } from './weapons/音感仪/和光回唱/index.ts';

export { 不灭航路 } from './weapons/迅刀/不灭航路/index.ts';
export { 叹息古龙 } from './echoes/叹息古龙/index.ts';
export { 无惧浪涛之勇 } from './sonatas/无惧浪涛之勇/index.ts';

export { 焰光裁定 } from './weapons/臂铠/焰光裁定/index.ts';
export { 荣光节使 } from './echoes/荣光节使/index.ts';

export { 林间的咏叹调 } from './weapons/佩枪/林间的咏叹调/index.ts';
export { 流云逝尽之空 } from './sonatas/流云逝尽之空/index.ts';
export { 共鸣回响芙露德莉斯 } from './echoes/共鸣回响·芙露德莉斯/index.ts';

export { 不屈命定之冠 } from './weapons/迅刀/不屈命定之冠/index.ts';
export { 愿戴荣光之旅 } from './sonatas/愿戴荣光之旅/index.ts';

export { 焰痕 } from './weapons/长刃/焰痕/index.ts';
export { 奔狼燎原之焰 } from './sonatas/奔狼燎原之焰/index.ts';
export { 荣耀狮像 } from './echoes/荣耀狮像/index.ts';
export { 幽冥的忘忧章 } from './weapons/音感仪/幽冥的忘忧章/index.ts';
export { 梦魇赫卡忒 } from './echoes/梦魇·赫卡忒/index.ts';
export { 失序彼岸之梦 } from './sonatas/失序彼岸之梦/index.ts';

export { 光影双生 } from './weapons/佩枪/光影双生/index.ts';
export { 焚羽猎魔之影 } from './sonatas/焚羽猎魔之影/index.ts';
export { 蚀脊龙 } from './echoes/蚀脊龙/index.ts';

export { 永远的启明星 } from './weapons/迅刀/永远的启明星/index.ts';
export { 长路启航之星 } from './sonatas/长路启航之星/index.ts';
export { 辛吉勒姆 } from './echoes/辛吉勒姆/index.ts';

export { 白昼之脊 } from './weapons/臂铠/白昼之脊/index.ts';
export { 流金溯真之式 } from './sonatas/流金溯真之式/index.ts';
export { 昭日译注 } from './weapons/臂铠/昭日译注/index.ts';
export { 听唤语义之愿 } from './sonatas/听唤语义之愿/index.ts';
export { 无铭探索者 } from './echoes/无铭探索者/index.ts';

export { 灼霜 } from './weapons/迅刀/灼霜/index.ts';
export { 雪落无声之愿 } from './sonatas/雪落无声之愿/index.ts';
export { 共鸣回响鸣式虚造神型 } from './echoes/共鸣回响·鸣式·虚造神型/index.ts';

export { 赝作的矮星 } from './weapons/音感仪/赝作的矮星/index.ts';
export { 斑驳粉饰之沫 } from './sonatas/斑驳粉饰之沫/index.ts';
export { 共鸣回响达妮娅 } from './echoes/共鸣回响·达妮娅/index.ts';

export { 蜃影 } from './weapons/佩枪/蜃影/index.ts';
export { 碎梦亡鬼之魇 } from './sonatas/碎梦亡鬼之魇/index.ts';
export { 共鸣回响梦魇亚当重锤 } from './echoes/共鸣回响·梦魇亚当·重锤/index.ts';

export { 碎骨 } from './weapons/佩枪/碎骨/index.ts';

export { 存帧 } from './weapons/音感仪/存帧/index.ts';

export { 天之苍苍 } from './weapons/迅刀/天之苍苍/index.ts';
export { 羽落空尘之歌 } from './sonatas/羽落空尘之歌/index.ts';
export { 千傀重楼 } from './echoes/千傀重楼/index.ts';

export { 栖霞饮露 } from './weapons/音感仪/栖霞饮露/index.ts';
export { 封庭械囿 } from './echoes/封庭械囿/index.ts';

export { 云琅 } from './weapons/迅刀/云琅/index.ts';
export { 天傀劫煞 } from './echoes/天傀劫煞/index.ts';
export { 清邪荡煞之心 } from './sonatas/清邪荡煞之心/index.ts';

export { 千般渡 } from './weapons/长刃/千般渡/index.ts';
export { 冥途夜行之灯 } from './sonatas/冥途夜行之灯/index.ts';
export { 万囮牢朽躯 } from './echoes/万囮牢·朽躯/index.ts';

export { 玉阙玄华 } from './weapons/音感仪/玉阙玄华/index.ts';
export { 衔梦照世之心 } from './sonatas/衔梦照世之心/index.ts';
export { 共鸣回响天演溯心 } from './echoes/共鸣回响·天演溯心/index.ts';

export { 沉冥 } from './weapons/迅刀/沉冥/index.ts';

export { 安魂 } from './weapons/佩枪/安魂/index.ts';
export { 解形煞 } from './echoes/解形煞/index.ts';
export { 茜染怀想之花 } from './sonatas/茜染怀想之花/index.ts';
