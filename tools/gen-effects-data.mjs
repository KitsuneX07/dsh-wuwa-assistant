#!/usr/bin/env node
// Bundle the Nanoka effect text snapshot into typed JSON modules.
// Deterministic: vendor/nanoka alone decides the output bytes.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCommitted, readSource } from './nanoka-source.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SONATA_OUTPUT = join(ROOT, 'src', 'shared', 'effects', 'sonata-effects.generated.json');
const LEAD_OUTPUT = join(ROOT, 'src', 'shared', 'effects', 'lead-echo-effects.generated.json');
/** An echo skill grants a first-slot effect when its text says so. */
const FIRST_SLOT = /首位/;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function collectSonata(source) {
  const sets = Object.values(readCommitted(source, 'zh/sonata.json'))
    .map(set => ({
      id: set.id,
      name: set.name,
      tiers: Object.entries(set.set)
        .map(([pieces, tier]) => ({ pieces: Number(pieces), desc: tier.desc, params: tier.param }))
        .sort((left, right) => left.pieces - right.pieces),
    }))
    .sort((left, right) => left.id - right.id);
  for (const set of sets) {
    assert(Number.isInteger(set.id) && set.tiers.length > 0, `sonata ${set.name} has no usable tiers`);
    for (const tier of set.tiers) {
      assert(
        tier.params.every(value => typeof value === 'string'),
        `sonata ${set.name} ${tier.pieces}-piece parameters are not strings`,
      );
    }
  }
  return sets;
}

function collectLeadEchoes(source, setIds) {
  const ids = Object.keys(readCommitted(source, 'echo.json')).sort((left, right) => Number(left) - Number(right));
  const effects = [];
  for (const id of ids) {
    const echo = readCommitted(source, `zh/echo/${id}.json`);
    const { desc, simple_desc: simpleDesc, param } = echo.skill ?? {};
    if (!FIRST_SLOT.test(`${desc ?? ''}${simpleDesc ?? ''}`)) continue;
    assert(typeof desc === 'string' && desc.trim(), `echo ${id} keeps its first-slot text but has no description`);
    assert(
      Array.isArray(param) && param.length > 0 && param.every(row => Array.isArray(row) && row.every(v => typeof v === 'string')),
      `echo ${id} has no usable skill parameters`,
    );
    const groups = Object.values(echo.group ?? {})
      .map(group => group.id)
      .sort((left, right) => left - right);
    assert(groups.length > 0, `echo ${id} names no sonata set`);
    for (const group of groups) assert(setIds.has(group), `echo ${id} references unknown set ${group}`);
    effects.push({
      id: echo.id,
      name: echo.name,
      groups,
      desc,
      ...(simpleDesc === undefined ? {} : { simpleDesc }),
      params: param,
    });
  }
  return effects.sort((left, right) => left.id - right.id);
}

function emit(path, content) {
  if (process.argv.includes('--check')) {
    assert(readFileSync(path, 'utf8') === content, `stale ${path}: run node tools/gen-effects-data.mjs`);
  } else writeFileSync(path, content);
}

const source = readSource();
const sonata = collectSonata(source);
const leadEchoes = collectLeadEchoes(source, new Set(sonata.map(set => set.id)));

emit(SONATA_OUTPUT, `${JSON.stringify(sonata, null, 2)}\n`);
emit(LEAD_OUTPUT, `${JSON.stringify(leadEchoes, null, 2)}\n`);
console.log(`bundled ${sonata.length} sonata sets and ${leadEchoes.length} first-slot echoes from Nanoka ${source.version}`);

// Ordinary cast-only echoes. Keep this list explicit so a new snapshot cannot silently opt
// an unreviewed skill into a one-hit default. Sequencing belongs to combat/echoes/catalog.ts.
const castIds = [
  390070051, // 先锋幼岩
  390070052, // 裂变幼岩
  390070053, // 惊蛰猎手
  390070064, // 鸣泣战士
  390070065, // 审判战士
  390070066, // 咔嚓嚓
  390070067, // 阿嗞嗞
  390070068, // 呼咻咻
  390070069, // 呜咔咔
  390070070, // 破霜猎手
  390070071, // 巡徊猎手
  390070074, // 游弋蝶
  390070075, // 碎獠猪
  390070076, // 咕咕河豚
  390070077, // 遁地鼠
  390070078, // 绿熔蜥（稚形）
  390070079, // 刺玫菇（稚形）
  390070100, // 火鬃狼
  390070105, // 寒霜陆龟
  390077004, // 紫羽鹭
  390077005, // 青羽鹭
  390077012, // 热熔棱镜
  390077013, // 冷凝棱镜
  390077016, // 衍射棱镜
  390077017, // 湮灭棱镜
  390077021, // 坚岩斗士
  390077022, // 奏谕乐师
  390077023, // 振铎乐师
  390077024, // 磐石守卫
  390077025, // 冥渊守卫
  390077028, // 绿熔蜥
  390077029, // 刺玫菇
  390077033, // 暗鬃狼
  390077038, // 箭簇熊
  6000038, // 幼猿
  6000040, // 戏猿
  6000041, // 晶螯蝎
  6000046, // 车刃镰
  6000047, // 啾啾河豚
  6000049, // 巡哨机傀
  6000050, // 通行灯偶
  6000051, // 叮咚咚
  6000054, // 融火虫
  6000055, // 侏侏鸵
  6000056, // 雪鬃狼
  6000057, // 游鳞机枢
  6000058, // 踏光兽
  6000061, // 风鬃狼
  6000062, // 雷鬃狼
  6000063, // 霜鬃狼
  6000064, // 浮灵偶·海德
  6000065, // 浮灵偶·蕾弗
  6000066, // 浮灵偶·莱特
  6000067, // 幽翎火
  6000068, // 云海妖精
  6000069, // 魔术先生
  6000070, // 寂寞小姐
  6000071, // 工头布偶
  6000072, // 欺诈奇藏
  6000073, // 巡游骑士
  6000075, // 暗夜骑士
  6000077, // 持刃贵族
  6000078, // 凝水贵族
  6000079, // 浮灵偶
  6000081, // 巨布偶
  6000093, // 愚金幼岩
  6000094, // 釉变幼岩
  6000095, // 气动棱镜
  6000096, // 重塑雕像的拳砾
  6000097, // 飓力熊
  6000098, // 卫冕节使
  6000099, // 赦罪节使
  6000100, // 慈悲节使
  6000101, // 小翼龙·气动
  6000102, // 小翼龙·导电
  6000103, // 小翼龙·冷凝
  6000107, // 小翼龙·热熔
  6000108, // 小翼龙·衍射
  6000109, // 小翼龙·湮灭
  6000110, // 苦信者的作俑
  6000111, // 传道者的遗形
  6000117, // 梦魇·审判战士
  6000118, // 梦魇·破霜猎手
  6000119, // 梦魇·振铎乐师
  6000161, // 梦魇·紫羽鹭
  6000162, // 梦魇·青羽鹭
  6000163, // 梦魇·惊蛰猎手
  6000164, // 梦魇·巡徊猎手
  6000165, // 梦魇·咕咕河豚
  6000166, // 梦魇·啾啾河豚
  6000168, // 梦魇·绿熔蜥
  6000169, // 梦魇·绿熔蜥（稚形）
  6000170, // 梦魇·刺玫菇（稚形）
  6000171, // 梦魇·呜咔咔
  6000172, // 梦魇·侏侏鸵
  6000173, // 梦魇·刺玫菇
  6000174, // 颤栗战士
  6000175, // 莳植熊蜂
  6000176, // 矿岩熊蜂
  6000177, // 岩蛛S4型
  6000178, // 噼啪啪
  6000181, // 莳植机麋
  6000182, // 矿岩机麋
  6000183, // 重工铁蹄
  6000184, // 探隧重机
  6000185, // 锯袭铁影
  6000186, // 隐迹铁影
  6000187, // 霜鳞蜃甲
  6000188, // 风鳞蜃甲
  6000193, // 冠顶械隼
  6000194, // 共鸣回响·冠顶苍隼
  6000196, // 冰盈舞者
  6000197, // 影烁者
  6000202, // 融躯战士
  6000203, // 瓷庭候
  6000204, // 石庭候
  6000205, // 金庭候
  6000206, // 心傀·喜
  6000207, // 心傀·怒
  6000208, // 心傀·忧
  6000209, // 心傀·思
  6000210, // 心傀·悲
  6000211, // 心傀·恐
  6000212, // 霁息兽尊·身
  6000213, // 霁息兽尊·首
  6000214, // 不熄猎手
  6000215, // 霁息兽尊
  6000219, // 玉冥蛇
  6000220, // 巡霄枪卫
  6000222, // 奇绽傀
];
assert(new Set(castIds).size === castIds.length, 'duplicate cast echo');
const casts = castIds.map(id => {
  const { name, skill } = readCommitted(source, `zh/echo/${id}.json`);
  const cooldown = /技能冷却：\{(\d+)\}/.exec(skill.desc);
  assert(cooldown && skill.param.length === 5, `invalid skill: ${name}`);
  const params = skill.param.map(row => row.map(value => {
    if (value.includes('+')) return 0; // Parsed separately below as a two-part attack.
    return value.endsWith('%') ? Math.round(parseFloat(value) * 100) / 10000 : Number(value);
  }));
  assert(params.every(row => row.every(Number.isFinite)), `invalid parameters: ${name}`);
  const parts = skill.param.map(row => /^([\d.]+)%\+(\d+)$/.exec(row[0]));
  const compound = parts.every(Boolean);
  const hits = Object.entries(skill.damage).map(([key, hit]) => {
    assert(Number.isFinite(hit.energy) && hit.element >= 0 && hit.element <= 6, `invalid hit: ${key}`);
    return {
      id: Number(key), element: hit.element, energy: hit.energy,
      rates: compound ? parts.map(match => Math.round(Number(match[1]) * 100)) : hit.rate_lv,
      flat: compound ? parts.map(match => Number(match[2])) : [],
    };
  });
  return { id, name, cooldown: Number(cooldown[1]), params, hits };
});
const castOutput = join(ROOT, 'src', 'combat', 'echoes', 'catalog.generated.json');
emit(castOutput, `[\n${casts.map(row => '  ' + JSON.stringify(row)).join(',\n')}\n]\n`);
