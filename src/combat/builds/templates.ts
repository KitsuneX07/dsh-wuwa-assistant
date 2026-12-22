import { lilyTemplate } from '../characters/3_8/莉莉/template.ts';
import { suomingTemplate } from '../characters/3_7/锁暝/template.ts';
import { xinTemplate } from '../characters/3_7/心/template.ts';
import { jingranTemplate } from '../characters/3_6/景燃/template.ts';
import { qingxiaoTemplate } from '../characters/3_6/清宵/template.ts';
import { suisuiTemplate } from '../characters/3_5/穗穗/template.ts';
import { xuanlingTemplate } from '../characters/3_5/秧秧·玄翎/template.ts';
import { luoselaTemplate } from '../characters/3_4/洛瑟菈/template.ts';
import { rebeccaTemplate } from '../characters/3_4/丽贝卡/template.ts';
import { lucyTemplate } from '../characters/3_4/露西/template.ts';
import { deniaTemplate } from '../characters/3_3/达妮娅/template.ts';
import { hiyukiTemplate } from '../characters/3_3/绯雪/template.ts';
import { sigrikaTemplate } from '../characters/3_2/西格莉卡/template.ts';
import { luukTemplate } from '../characters/3_1/陆·赫斯/template.ts';
import { aemeathTemplate } from '../characters/3_1/爱弥斯/template.ts';
import { mornyeTemplate } from '../characters/3_0/莫宁/template.ts';
import { lynaeTemplate } from '../characters/3_0/琳奈/template.ts';
import { bulingTemplate } from '../characters/2_8/卜灵/template.ts';
import { chisaTemplate } from '../characters/2_8/千咲/template.ts';
import { qiuyuanTemplate } from '../characters/2_7/仇远/template.ts';
import { galbrenaTemplate } from '../characters/2_7/嘉贝莉娜/template.ts';
import { iunoTemplate } from '../characters/2_6/尤诺/template.ts';
import { augustaTemplate } from '../characters/2_6/奥古斯塔/template.ts';
import { phrolovaTemplate } from '../characters/2_5/弗洛洛/template.ts';
import { lupaTemplate } from '../characters/2_4/露帕/template.ts';
import { cartethyiaTemplate } from '../characters/2_4/卡提希娅/template.ts';
import { ciacconaTemplate } from '../characters/2_3/夏空/template.ts';
import { zaniTemplate } from '../characters/2_3/赞妮/template.ts';
import { electroRoverTemplate, femaleElectroRoverTemplate } from '../characters/3_5/漂泊者-导电/template.ts';
import { aeroRoverTemplate, maleAeroRoverTemplate } from '../characters/2_2/漂泊者-气动/template.ts';
import { cantarellaTemplate } from '../characters/2_2/坎特蕾拉/template.ts';
import { brantTemplate } from '../characters/2_1/布兰特/template.ts';
import { phoebeTemplate } from '../characters/2_1/菲比/template.ts';
import { spectroTemplate, maleSpectroTemplate } from '../characters/2_1/漂泊者-衍射/template.ts';
import { rocciaTemplate } from '../characters/2_0/洛可可/template.ts';
import { carlottaTemplate } from '../characters/2_0/珂莱塔/template.ts';
import { camellyaTemplate } from '../characters/1_4/椿/template.ts';
import { shorekeeperTemplate } from '../characters/1_3/守岸人/template.ts';
import { xiangliyaoTemplate } from '../characters/1_2/相里要/template.ts';
import { zhezhiTemplate } from '../characters/1_2/折枝/template.ts';
import { taoqiTemplate } from '../characters/1_0/桃祈/template.ts';
import { changliTemplate } from '../characters/1_1/长离/template.ts';
import { jinhsiTemplate } from '../characters/1_1/今汐/template.ts';
import { baizhiTemplate } from '../characters/1_0/白芷/template.ts';
import { jianxinTemplate } from '../characters/1_0/鉴心/template.ts';
import { encoreTemplate } from '../characters/1_0/安可/template.ts';
import type { Character, CharacterStat } from '../../shared/protocol.ts';
import { prepareCombatant } from './combatant.ts';
import { extraSkillElements } from './skill-elements.ts';
import { mortefiTemplate } from '../characters/1_0/莫特斐/template.ts';
import { yinlinTemplate } from '../characters/1_0/吟霖/template.ts';
import { jiyanTemplate } from '../characters/1_0/忌炎/template.ts';
import { verinaTemplate } from '../characters/1_0/维里奈/template.ts';
import { sanhuaTemplate } from '../characters/1_0/散华/template.ts';
import { havocTemplate } from '../characters/1_0/漂泊者-湮灭/template.ts';

import data from './stats.generated.json' with { type: 'json' };

type Stat = readonly [name: string, value: string];
type Slot = readonly [cost: 1 | 3 | 4, main: Stat, secondary: Stat, ...substats: Stat[]];
type Slots = readonly [Slot, Slot, Slot, Slot, Slot];
type Sonata = { id: number; name: string };
type DamageBonus = '普攻伤害加成' | '重击伤害加成' | '共鸣技能伤害加成' | '共鸣解放伤害加成';
type DefaultSlots = { damageBonus: DamageBonus; leadMain?: Stat; layout?: '43311' | '34311' };
export interface BuildTemplate {
  id: number;
  name: string;
  element: Character['element'];
  sequence: number;
  starLevel: number;
  weapon: { id: number; name: string; rank: number; starLevel: number; type: Character['weaponType'] };
  /** A single set for all slots or one set per slot in original equip order. */
  sonata: Sonata | readonly [Sonata, Sonata, Sonata, Sonata, Sonata];
  lead: { id: number; name: string };
  /** Keyed by one-based slot number, as in compareEcho. */
  otherEchoes?: Partial<Record<number, BuildTemplate['lead']>>;
  slots: Slots | DefaultSlots;
}

function defaultLeadMain(t: BuildTemplate): Stat {
  const weaponStat = data.weapons[String(t.weapon.id) as keyof typeof data.weapons]?.stat;
  if (weaponStat !== '暴击' && weaponStat !== '暴击伤害' && weaponStat !== '攻击')
    throw new RangeError('missing_template_echo_main_stat');
  return weaponStat === '暴击' ? ['暴击伤害', '44%'] : ['暴击', '22%'];
}

function defaultSlots(t: BuildTemplate, { damageBonus, leadMain, layout }: DefaultSlots): Slots {
  const main = leadMain ?? defaultLeadMain(t);
  const crit: Stat = ['暴击', '8.1%'];
  const cd: Stat = ['暴击伤害', '16.2%'];
  const elemental: Slot = [3, [`${t.element.name}伤害加成`, '30%'], ['攻击', '100'], crit, cd, [damageBonus, '8.6%']];
  const attack: Slot = [1, ['攻击', '18%'], ['生命', '2280'], crit, cd, ['攻击', '8.6%']];
  const fourCost: Slot = [4, main, ['攻击', '150'], crit, cd];
  return layout === '34311'
    ? [elemental, fourCost, elemental, attack, attack]
    : [fourCost, elemental, elemental, attack, attack];
}

const templates = new Map<number, BuildTemplate>([
  [lilyTemplate.id, lilyTemplate],
  [suomingTemplate.id, suomingTemplate],
  [xinTemplate.id, xinTemplate],
  [jingranTemplate.id, jingranTemplate],
  [qingxiaoTemplate.id, qingxiaoTemplate],
  [suisuiTemplate.id, suisuiTemplate],
  [xuanlingTemplate.id, xuanlingTemplate],
  [lucyTemplate.id, lucyTemplate],
  [luoselaTemplate.id, luoselaTemplate],
  [rebeccaTemplate.id, rebeccaTemplate],
  [deniaTemplate.id, deniaTemplate],
  [hiyukiTemplate.id, hiyukiTemplate],
  [sigrikaTemplate.id, sigrikaTemplate],
  [luukTemplate.id, luukTemplate],
  [aemeathTemplate.id, aemeathTemplate],
  [mornyeTemplate.id, mornyeTemplate],
  [lynaeTemplate.id, lynaeTemplate],
  [bulingTemplate.id, bulingTemplate],
  [chisaTemplate.id, chisaTemplate],
  [qiuyuanTemplate.id, qiuyuanTemplate],
  [galbrenaTemplate.id, galbrenaTemplate],
  [augustaTemplate.id, augustaTemplate],
  [iunoTemplate.id, iunoTemplate],
  [phrolovaTemplate.id, phrolovaTemplate],
  [lupaTemplate.id, lupaTemplate],
  [cartethyiaTemplate.id, cartethyiaTemplate],
  [ciacconaTemplate.id, ciacconaTemplate],
  [zaniTemplate.id, zaniTemplate],
  [electroRoverTemplate.id, electroRoverTemplate],
  [femaleElectroRoverTemplate.id, femaleElectroRoverTemplate],
  [aeroRoverTemplate.id, aeroRoverTemplate],
  [maleAeroRoverTemplate.id, maleAeroRoverTemplate],
  [cantarellaTemplate.id, cantarellaTemplate],
  [brantTemplate.id, brantTemplate],
  [phoebeTemplate.id, phoebeTemplate],
  [spectroTemplate.id, spectroTemplate],
  [maleSpectroTemplate.id, maleSpectroTemplate],
  [rocciaTemplate.id, rocciaTemplate],
  [carlottaTemplate.id, carlottaTemplate],
  [camellyaTemplate.id, camellyaTemplate],
  [shorekeeperTemplate.id, shorekeeperTemplate],
  [xiangliyaoTemplate.id, xiangliyaoTemplate],
  [zhezhiTemplate.id, zhezhiTemplate],
  [changliTemplate.id, changliTemplate],
  [jinhsiTemplate.id, jinhsiTemplate],
  [taoqiTemplate.id, taoqiTemplate],
  [baizhiTemplate.id, baizhiTemplate],
  [encoreTemplate.id, encoreTemplate],
  [jianxinTemplate.id, jianxinTemplate],
  [mortefiTemplate.id, mortefiTemplate],
  [yinlinTemplate.id, yinlinTemplate],
  [jiyanTemplate.id, jiyanTemplate],
  [havocTemplate.id, havocTemplate],
  [sanhuaTemplate.id, sanhuaTemplate],
  [verinaTemplate.id, verinaTemplate],
]);
const stat = ([name, value]: Stat): CharacterStat => ({ name, value });
const skills = ['常态攻击', '共鸣技能', '共鸣解放', '变奏技能', '共鸣回路'];
// Produce fresh input for the same panel reconstruction used by saved builds.
// Only name non-lead Echoes when their identity affects the build.
export function templateCharacter(id: number): Character | undefined {
  const t = templates.get(id);
  if (!t) return;
  const { weapon } = t;
  const slots = 'damageBonus' in t.slots ? defaultSlots(t, t.slots) : t.slots;
  const sets = 'id' in t.sonata ? Array<Sonata>(slots.length).fill(t.sonata) : t.sonata;
  const items = slots.map(([cost, main, secondary, ...subs], slot) => ({
    ...(slot === 0 ? t.lead : (t.otherEchoes?.[slot + 1] ?? { id: 0, name: '' })),
    slot,
    cost,
    quality: 5,
    level: 25,
    sonata: { ...sets[slot], pieces: sets.filter(set => set.id === sets[slot].id).length },
    mainStats: [stat(main), stat(secondary)],
    subStats: subs.map(stat),
  }));
  return {
    id,
    name: t.name,
    starLevel: t.starLevel,
    element: { ...t.element },
    level: 90,
    breach: 6,
    weaponType: { ...weapon.type },
    weapon: {
      id: weapon.id,
      name: weapon.name,
      typeId: weapon.type.id,
      starLevel: weapon.starLevel,
      level: 90,
      breach: 6,
      resonanceLevel: weapon.rank,
      mainStats: [],
    },
    chainUnlocked: t.sequence,
    chains: [],
    attributes: [],
    skills: skills.map(type => ({ type, name: type, level: 10 })),
    skillBreakList: [2, 3].flatMap(row => skills.map((_, i) => `${row}-${i + 1}`)),
    echoes: { cost: items.reduce((sum, item) => sum + item.cost, 0), items },
  };
}
type Target = Parameters<typeof prepareCombatant>[1];
export function battleTarget(id: number, options: Partial<Target> = {}): Target {
  const target: Target = { ...options, enemyLevel: options.enemyLevel ?? 100 };
  if (
    options.fusionResistance !== undefined ||
    options.electroResistance !== undefined ||
    options.aeroResistance !== undefined ||
    options.glacioResistance !== undefined ||
    options.spectroResistance !== undefined ||
    options.havocResistance !== undefined
  )
    return target;
  for (const { element } of extraSkillElements(id)) target[`${element}Resistance`] = 0.1;
  switch (id) {
    case 1203:
    case 1205:
    case 1212:
    case 1211:
    case 1210:
    case 1209:
    case 1208:
    case 1207:
    case 1206:
      return { ...target, fusionResistance: 0.1 };
    case 1204:
      return { ...target, fusionResistance: 0.1, havocResistance: 0.1 };
    case 1312:
    case 1311:
    case 1310:
    case 1309:
    case 1308:
    case 1307:
    case 1306:
    case 1305:
    case 1302:
      return { ...target, electroResistance: 0.1 };
    case 1405:
      return { ...target, aeroResistance: 0.1, havocResistance: 0.1 };
    case 1413:
    case 1412:
    case 1411:
    case 1410:
    case 1406:
    case 1408:
    case 1409:
    case 1407:
    case 1404:
      return { ...target, aeroResistance: 0.1 };
    case 1110:
    case 1109:
    case 1108:
    case 1107:
      return { ...target, glacioResistance: 0.1 };
    case 1103:
      return { ...target, glacioResistance: 0.1, spectroResistance: 0.1 };
    case 1105:
    case 1102:
      return { ...target, glacioResistance: 0.1, havocResistance: 0.1 };
    case 1512:
      return { ...target, spectroResistance: 0.1, fusionResistance: 0.1 };
    case 1304:
    case 1501:
    case 1502:
    case 1511:
    case 1510:
    case 1509:
    case 1507:
    case 1506:
    case 1505:
    case 1503:
      return { ...target, spectroResistance: 0.1 };
    case 1508:
    case 1610:
    case 1606:
    case 1607:
    case 1608:
    case 1603:
    case 1601:
    case 1604:
      return { ...target, havocResistance: 0.1 };
    default:
      throw new RangeError('unknown_character');
  }
}
export function prepareTemplate(id: number, enemy?: Partial<Target>) {
  const c = templateCharacter(id);
  if (!c) return;
  const build = prepareCombatant(c, battleTarget(id, enemy));
  if (build.panel.gaps.length) throw new RangeError('invalid_template');
  return build;
}
