import { catalogEcho } from './catalog.ts';
import {
  聚械机偶,
  绝息魄,
  格洛犸图,
  迷胧幻蛾,
  飞廉之猩,
  哀声鸷,
  无冠者,
  辉萤军势,
  幻昼骑士,
  无妄者,
  云闪之鳞,
  朔雷之鳞,
} from './active.ts';
import type { Character } from '../../shared/protocol.ts';
import { leadEcho, leadEffect } from '../../shared/effects/index.ts';
import type { Equipment } from '../engine/equipment.ts';
import { 毒冠贵族, 琉璃刀伶, 罗蕾莱, 梦魇辉萤军势, 角鳄, 梦魇凯尔匹, 双极 } from './lead.ts';
import { 解形煞 } from './解形煞/index.ts';
import { 共鸣回响天演溯心 } from './共鸣回响·天演溯心/index.ts';
import { 天傀劫煞 } from './天傀劫煞/index.ts';
import { 万囮牢朽躯 } from './万囮牢·朽躯/index.ts';
import { 封庭械囿 } from './封庭械囿/index.ts';
import { 千傀重楼 } from './千傀重楼/index.ts';
import { 共鸣回响梦魇亚当重锤 } from './共鸣回响·梦魇亚当·重锤/index.ts';
import { 共鸣回响达妮娅 } from './共鸣回响·达妮娅/index.ts';
import { 共鸣回响鸣式虚造神型 } from './共鸣回响·鸣式·虚造神型/index.ts';
import { 无铭探索者 } from './无铭探索者/index.ts';
import { 辛吉勒姆 } from './辛吉勒姆/index.ts';
import { 炉芯机骸 } from './炉芯机骸/index.ts';
import { 海维夏 } from './海维夏/index.ts';
import { 共鸣回响鸣式利维亚坦 } from './共鸣回响·鸣式·利维亚坦/index.ts';
import { 共鸣回响芬莱克 } from './共鸣回响·芬莱克/index.ts';
import { 蚀脊龙 } from './蚀脊龙/index.ts';
import { 海之女 } from './海之女/index.ts';
import { 伪作的神王 } from './伪作的神王/index.ts';
import { 梦魇赫卡忒 } from './梦魇·赫卡忒/index.ts';
import { 荣耀狮像 } from './荣耀狮像/index.ts';
import { 共鸣回响芙露德莉斯 } from './共鸣回响·芙露德莉斯/index.ts';
import { 荣光节使 } from './荣光节使/index.ts';
import { 鸣钟之龟 } from './鸣钟之龟/index.ts';
import { 叹息古龙 } from './叹息古龙/index.ts';
import { 梦魇哀声鸷 } from './梦魇·哀声鸷/index.ts';
import { 梦魇无常凶鹭 } from './梦魇·无常凶鹭/index.ts';
import { 异构武装 } from './异构武装/index.ts';
import { 梦魇云闪之鳞 } from './梦魇·云闪之鳞/index.ts';
import { 赫卡忒 } from './赫卡忒/index.ts';
import { 角 } from './角/index.ts';
import { 燎照之骑 } from './燎照之骑/index.ts';
import { 梦魇燎照之骑 } from './梦魇·燎照之骑/index.ts';
import { 无常凶鹭 } from './无常凶鹭/index.ts';
import { 无归的谬误 } from './无归的谬误/index.ts';
import { 梦魇无冠者 } from './梦魇·无冠者/index.ts';
import { 梦魇朔雷之鳞 } from './梦魇·朔雷之鳞/index.ts';
import { 梦魇飞廉之猩 } from './梦魇·飞廉之猩/index.ts';

type Factory = (level: number, c: Character) => Equipment['echo'];
const factories: Record<number, Factory> = {
  6000039: 朔雷之鳞,
  6000042: 无冠者,
  6000043: 飞廉之猩,
  6000044: 辉萤军势,
  6000045: 哀声鸷,
  6000048: 聚械机偶,
  6000052: 无常凶鹭,
  6000053: (level, c) => 无妄者(level, c.id),
  6000059: 角,
  6000060: 无归的谬误,
  6000074: 幻昼骑士,
  6000076: 毒冠贵族,
  6000080: 琉璃刀伶,
  6000082: 罗蕾莱,
  6000083: 异构武装,
  6000084: 叹息古龙,
  6000085: 赫卡忒,
  6000086: 梦魇飞廉之猩,
  6000087: 梦魇无常凶鹭,
  6000088: 梦魇云闪之鳞,
  6000089: 梦魇朔雷之鳞,
  6000090: 梦魇无冠者,
  6000091: 梦魇燎照之骑,
  6000092: 梦魇哀声鸷,
  6000104: 荣光节使,
  6000105: 梦魇辉萤军势,
  6000106: (level, c) => 共鸣回响芙露德莉斯(level, c.id),
  6000112: 角鳄,
  6000113: 梦魇凯尔匹,
  6000114: 荣耀狮像,
  6000115: 梦魇赫卡忒,
  6000116: 共鸣回响芬莱克,
  6000120: 蚀脊龙,
  6000121: 伪作的神王,
  6000160: 海之女,
  6000167: 共鸣回响鸣式利维亚坦,
  6000179: (level, c) => 双极(level, 6000179, c.echoes.items),
  6000180: (level, c) => 双极(level, 6000180, c.echoes.items),
  6000189: 海维夏,
  6000190: 炉芯机骸,
  6000191: (level, c) => 辛吉勒姆(level, c.id),
  6000192: 无铭探索者,
  6000195: 格洛犸图,
  6000198: 迷胧幻蛾,
  6000199: 共鸣回响鸣式虚造神型,
  6000200: 共鸣回响达妮娅,
  6000201: (level, c) => 共鸣回响梦魇亚当重锤(level, c.id),
  6000216: 封庭械囿,
  6000217: 万囮牢朽躯,
  6000218: 千傀重楼,
  6000221: 天傀劫煞,
  6000223: 解形煞,
  6000224: 绝息魄,
  6000225: (level, c) => 共鸣回响天演溯心(level, c.id),
  390080003: 云闪之鳞,
  390080005: 鸣钟之龟,
  390080007: 燎照之骑,
};

// Older saved rosters can use a rarity suffix or a different catalog id.
const aliases: Record<number, number> = {
  60000855: 6000085,
  60000915: 6000091,
  60000525: 6000052,
  60000605: 6000060,
  60000595: 6000059,
};
const activeNames: Record<string, number> = {
  鸣钟之龟: 390080005,
  燎照之骑: 390080007,
  无常凶鹭: 6000052,
  无归的谬误: 6000060,
  角: 6000059,
  共鸣回响·达妮娅: 6000200,
  海维夏: 6000189,
};
export function prepareEcho(c: Character, level: number) {
  const first = leadEcho(c.echoes.items);
  if (!first) return;
  const factory = factories[aliases[first.id] ?? first.id];
  if (factory) return factory(level, c);
  const cast = catalogEcho(first.id, level);
  if (cast) return cast;
  const fallback = leadEffect(c.echoes.items)?.id ?? activeNames[first.name];
  return factories[fallback]?.(level, c) ?? catalogEcho(first.id, level, first.name);
}
