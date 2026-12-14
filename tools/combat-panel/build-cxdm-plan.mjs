// 清宵 / 达妮娅 / 莫宁 four-round plan from the two rotation screenshots.
// A/2A/3A/4A mean A1, A1+A2, A1..A3 and A1..A4; 闪 has no damage; →变奏X is X's intro.
// Round 1 is the opener, rounds 2-4 repeat the cycle, 30 seconds each.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
  BOSS_TUNE_COEFFICIENT,
  COMBAT_PLAN_SCHEMA,
  COMBAT_PLAN_VERSION,
  MECHANISM_SCHEMA,
  MECHANISM_SCHEMA_VERSION,
} from '../../src/shared/combat/contracts.ts';
import { ELEMENT_ID } from '../../src/shared/combat/units.ts';
import { damageEntryFromNanoka } from '../../src/host/combat/adapters.ts';
import { createSnapshot, deserializeSnapshot, serializeSnapshot } from '../../src/host/combat/snapshot.ts';
import { MECHANISM_CATALOG } from '../../src/host/combat/mechanism-catalog.ts';
import { templateCharacter, templates } from '../../src/host/combat/templates.ts';
import { settle } from '../../src/host/combat/index.ts';

const { values } = parseArgs({ options: { freeze: { type: 'boolean' } } });
const fixture = new URL('./fixtures/cxdm-plan.json', import.meta.url);
const GAME = { version: '3.8', lang: 'zh' };
const ROUND_SECONDS = 30;

const TEAM = [
  { id: 1413, name: '清宵' },
  { id: 1211, name: '达妮娅' },
  { id: 1209, name: '莫宁' },
];

// key → [skill type, workshop value name]. Multipliers resolve against the Nanoka cache.
const group = (name) => name.replace(/第[一二三四五六七八九十]+段/, '').replace(/伤害$/, '');

const S = {
  qs_a1: ['常态攻击', '普攻·弦剑第一段伤害'],
  qs_a2: ['常态攻击', '普攻·弦剑第二段伤害'],
  qs_a3: ['常态攻击', '普攻·弦剑第三段伤害'],
  qs_a4: ['常态攻击', '普攻·弦剑第四段伤害'],
  qs_air1: ['常态攻击', '空中攻击·弦剑第一段伤害'],
  qs_air2: ['常态攻击', '空中攻击·弦剑第二段伤害'],
  qs_air3: ['常态攻击', '空中攻击·弦剑第三段伤害'],
  qs_heavy: ['常态攻击', '重击·弦剑伤害'],
  qs_lingxiao: ['共鸣技能', '浮声一刹·凌霄伤害'],
  qs_r: ['共鸣解放', '共鸣解放伤害'],
  qs_t1: ['共鸣回路', '普攻·昙体仙身第一段伤害'],
  qs_t2: ['共鸣回路', '普攻·昙体仙身第二段伤害'],
  qs_t3: ['共鸣回路', '普攻·昙体仙身第三段伤害'],
  qs_t4: ['共鸣回路', '普攻·昙体仙身第四段伤害'],
  qs_tianjun: ['共鸣回路', '天钧荡煞·昙体仙身伤害'],

  dy_b1: ['常态攻击', '普攻·布景之形第一段伤害'],
  dy_b2: ['常态攻击', '普攻·布景之形第二段伤害'],
  dy_b3: ['常态攻击', '普攻·布景之形第三段伤害'],
  dy_b4: ['常态攻击', '普攻·布景之形第四段伤害'],
  dy_p1: ['常态攻击', '普攻·幻灭之形第一段伤害'],
  dy_p2: ['常态攻击', '普攻·幻灭之形第二段伤害'],
  dy_p3: ['常态攻击', '普攻·幻灭之形第三段伤害'],
  dy_p4: ['常态攻击', '普攻·幻灭之形第四段伤害'],
  dy_bubble: ['共鸣技能', '拟态泡泡·布景之形伤害'],
  dy_banish1: ['共鸣技能', '放逐·幻灭之形第一段伤害'],
  dy_banish2: ['共鸣技能', '放逐·幻灭之形第二段伤害'],
  dy_r_bu: ['共鸣解放', '帷幕终景·布景之形伤害'],
  dy_r_huan: ['共鸣解放', '帷幕终景·幻灭之形伤害'],

  mn_n1: ['常态攻击', '普攻第一段伤害'],
  mn_n2: ['常态攻击', '普攻第二段伤害'],
  mn_w1: ['常态攻击', '普攻·广域观测模式第一段伤害'],
  mn_w2: ['常态攻击', '普攻·广域观测模式第二段伤害'],
  mn_w3: ['常态攻击', '普攻·广域观测模式第三段伤害'],
  mn_pos: ['共鸣回路', '重击·位势转换伤害'],
  mn_inv: ['共鸣回路', '重击·反演伤害'],
  mn_e: ['共鸣技能', '最优求解伤害'],
  mn_array: ['共鸣技能', '分布式阵列伤害'],
  mn_r: ['共鸣解放', '共鸣解放伤害'],
};

const skill = (owner, ...keys) => ({ owner, tokens: keys.map(key => ['技能', key]) });
const intro = owner => ({ owner, tokens: [['变奏']] });
const mixed = (owner, ...tokens) => ({
  owner,
  tokens: tokens.map(token => (typeof token === 'string' ? ['技能', token] : token)),
});

const OPENER = [
  skill('莫宁', 'mn_e', 'mn_r', 'mn_n2'),
  skill('清宵', 'qs_a1', 'qs_r', 'qs_a1', 'qs_a2'),
  skill('莫宁', 'mn_n1', 'mn_n2', 'mn_pos'),
  mixed('莫宁', 'mn_w1', 'mn_w2', 'mn_w3', 'mn_array', 'mn_inv', ['声骸']),
  intro('达妮娅'),
  mixed('达妮娅', 'dy_b1', 'dy_b2', 'dy_b3', 'dy_b4', 'dy_bubble', ['声骸'], 'dy_r_bu'),
  mixed('达妮娅', ['处决'], 'dy_p1', 'dy_p2', 'dy_p3', 'dy_p4'),
  skill('达妮娅', 'dy_banish1', 'dy_banish2', 'dy_r_huan'),
  intro('清宵'),
  skill('清宵', 'qs_air1', 'qs_air2', 'qs_air3', 'qs_a3', 'qs_a4'),
  skill('清宵', 'qs_lingxiao', 'qs_heavy'),
  skill('清宵', 'qs_t1', 'qs_t2', 'qs_t3', 'qs_t4', 'qs_tianjun'),
  mixed('清宵', ['处决'], 'qs_r', ['声骸']),
  intro('莫宁'),
];

const CYCLE = [
  mixed('莫宁', 'mn_w1', 'mn_w2', 'mn_w3', 'mn_array', 'mn_inv'),
  mixed('莫宁', 'mn_r', ['声骸']),
  intro('达妮娅'),
  mixed('达妮娅', 'dy_b1', 'dy_b2', 'dy_b3', 'dy_b4', 'dy_bubble', ['声骸'], 'dy_r_bu'),
  skill('达妮娅', 'dy_p1', 'dy_p2', 'dy_p1', 'dy_p2'),
  skill('达妮娅', 'dy_banish1', 'dy_banish2', 'dy_r_huan'),
  intro('清宵'),
  skill('清宵', 'qs_air1', 'qs_air2', 'qs_air3', 'qs_a3', 'qs_a4'),
  mixed('清宵', 'qs_lingxiao', ['处决'], 'qs_heavy'),
  skill('清宵', 'qs_t1', 'qs_t2', 'qs_t3', 'qs_t4', 'qs_tianjun'),
  mixed('清宵', 'qs_r', ['声骸']),
  intro('莫宁'),
];

const ROUNDS = [OPENER, CYCLE, CYCLE, CYCLE];
const INTRO_NAME = { 清宵: '变奏技能伤害', 达妮娅: '久疏问候！伤害', 莫宁: '变奏技能伤害' };
const unmatched = [];
const DAMAGE_TYPE = { 常态攻击: 0, 共鸣技能: 4, 共鸣解放: 2, 变奏技能: 3 };
const SOURCE = { kind: 'manual', note: 'rotation screenshot', version: GAME.version, lang: GAME.lang };

async function info(kind, name) {
  const url = `https://wuwa-afyg-share.200503.xyz/api/game/info/${kind}/${encodeURIComponent(name)}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  assert.ok(response.ok, `${url} ${response.status}`);
  return (await response.json()).info;
}

async function nanokaEcho(id) {
  const url = `https://static.nanoka.cc/ww/${GAME.version}/${GAME.lang}/echo/${id}.json`;
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  assert.ok(response.ok, `${url} ${response.status}`);
  return response.json();
}

function parts(ratio) {
  const found = [...ratio.matchAll(/(\d+(?:\.\d+)?)%(?:\*(\d+))?/g)];
  assert.ok(found.length > 0, ratio);
  return found.map(match => ({ value: Math.round(Number(match[1]) * 100), count: Number(match[2] ?? 1) }));
}

async function build() {
  const characters = TEAM.map(({ id }) => templateCharacter(templates.get(id)));
  const members = TEAM.map((entry, index) => ({
    ...entry,
    index,
    template: characters[index].template,
    recipe: templates.get(entry.id),
  }));
  const infoByName = new Map();
  const echoByName = new Map();
  for (const member of members) {
    infoByName.set(member.name, await info('character', member.name));
    echoByName.set(member.name, await nanokaEcho(member.template.slots[0].id));
  }

  function value(owner, type, name) {
    const ownerInfo = infoByName.get(owner);
    const row = ownerInfo.skills.find(item => item.type === type)?.values.find(item => item[0] === name);
    assert.ok(row, `${owner} ${type} ${name}`);
    return row;
  }

  function nanokaHits(owner, type, name, prefix) {
    const member = members.find(item => item.name === owner);
    const skill = member.recipe.skills.find(item => item.type === type);
    assert.ok(skill, `${owner} ${type}`);
    const row = value(owner, type, name);
    const element = ELEMENT_ID[row[2]];
    assert.ok(element !== undefined, `${owner} ${name} element ${row[2]}`);
    const taken = new Set();
    const hits = [];
    for (const [n, part] of parts(row[1]).entries()) {
      const candidates = skill.damage.filter(
        item => item.rate_lv[9] === part.value && item.element === element && !taken.has(item.id),
      );
      if (candidates.length === 0) {
        unmatched.push(`${owner} ${name} ${part.value / 100}%`);
        hits.push({
          id: `${prefix}-${n}`,
          ownerId: member.id,
          skill: { type, name: group(name) },
          formula: 'direct',
          element,
          damageType: DAMAGE_TYPE[type] ?? 0,
          baseStat: 'atk',
          multiplier: { kind: 'manual', percent: part.value / 100 },
          hits: part.count,
          canCrit: true,
          source: SOURCE,
        });
        continue;
      }
      for (const item of candidates) assert.deepEqual(item.rate_lv, candidates[0].rate_lv, `${owner} ${name} curve`);
      const chosen = candidates.toSorted((a, b) => String(a.id).localeCompare(String(b.id)))[0];
      taken.add(chosen.id);
      const adapted = damageEntryFromNanoka(chosen, {
        id: `${prefix}-${n}`,
        ownerId: member.id,
        turnId: prefix,
        skill: { type, name: group(name), id: String(chosen.id) },
        skillLevel: 10,
        hits: part.count,
        canCrit: true,
        gameData: GAME,
      });
      assert.ok(adapted.value, JSON.stringify(adapted.issues));
      const {
        skill: adaptedSkill,
        formula,
        element: adaptedElement,
        damageType,
        baseStat,
        multiplier,
        hits: count,
        canCrit,
        source,
      } = adapted.value;
      hits.push({
        id: adapted.value.id,
        ownerId: member.id,
        skill: adaptedSkill,
        formula,
        element: adaptedElement,
        damageType,
        baseStat,
        multiplier,
        hits: count,
        canCrit,
        source,
      });
    }
    return hits;
  }

  function echoHits(owner, prefix) {
    const member = members.find(item => item.name === owner);
    const echo = echoByName.get(owner);
    const text = echo.skill.desc.replace(/<[^>]*>/g, '');
    const element = /的(\S+?)伤害/.exec(text)?.[1];
    assert.ok(element, `${owner} echo element`);
    return parts(echo.skill.param[4][0]).map((part, n) => ({
      id: `${prefix}-${n}`,
      ownerId: member.id,
      skill: { type: '声骸技能', name: echo.name },
      formula: 'direct',
      element: ELEMENT_ID[element],
      damageType: 5,
      baseStat: 'atk',
      multiplier: { kind: 'manual', percent: part.value / 100 },
      hits: part.count,
      canCrit: true,
      source: SOURCE,
    }));
  }

  function tuneHits(owner, prefix) {
    const member = members.find(item => item.name === owner);
    return [
      {
        id: prefix,
        ownerId: member.id,
        skill: { type: '谐度破坏', name: '谐度破坏' },
        formula: 'tune',
        element: 0,
        damageType: 0,
        baseStat: 'atk',
        multiplier: { kind: 'manual', percent: 1600 },
        hits: 1,
        canCrit: false,
        source: SOURCE,
      },
    ];
  }

  const rounds = ROUNDS.map((lines, roundIndex) => {
    const roundId = `round${roundIndex + 1}`;
    const steps = lines.map((entry, lineIndex) => {
      const member = members.find(item => item.name === entry.owner);
      const hits = entry.tokens.flatMap(([kind, key], tokenIndex) => {
        const prefix = `${roundId}-l${lineIndex + 1}-t${tokenIndex + 1}`;
        if (kind === '处决') return tuneHits(entry.owner, `${prefix}-tune`);
        if (kind === '声骸') return echoHits(entry.owner, `${prefix}-echo`);
        if (kind === '变奏') return nanokaHits(entry.owner, '变奏技能', INTRO_NAME[entry.owner], prefix);
        const [type, name] = S[key];
        return nanokaHits(entry.owner, type, name, prefix);
      });
      const labels = entry.tokens.map(([kind, key]) => (kind === '技能' ? S[key][1].replace('伤害', '') : kind));
      return {
        id: `${roundId}-s${lineIndex + 1}`,
        kind: 'combo',
        label: `${entry.owner} · ${labels.join(' · ')}`,
        hits,
      };
    });
    return {
      id: roundId,
      label: `第${roundIndex + 1}轮`,
      role: roundIndex === 0 ? 'opener' : 'cycle',
      durationSeconds: ROUND_SECONDS,
      durationSource: 'stated',
      steps,
      effects: [],
    };
  });

  // Hit order inside a round decides which entries sit after a lock or an outro.
  const ordered = rounds.flatMap((round, roundIndex) =>
    round.steps.flatMap(step => step.hits.map(hit => ({ roundIndex, hit }))),
  );
  const perRound = (roundIndex) => ordered.filter(item => item.roundIndex === roundIndex);
  const definition = (id) => {
    const found = MECHANISM_CATALOG.find(item => item.id === id && item.verification === 'verified');
    assert.ok(found, id);
    return structuredClone(found);
  };
  const instances = [];
  const LOCK_SKILLS = new Set([
    '重击·弦剑',
    '普攻·昙体仙身',
    '闪避反击·昙体仙身',
    '重击·天钧荡煞·昙体仙身',
    '共鸣解放·天光云影沧澜兴',
  ]);
  for (const [roundIndex, round] of rounds.entries()) {
    const items = perRound(roundIndex);
    const heavy = items.find(item => item.hit.skill.name === '重击·弦剑');
    assert.ok(heavy, `${round.id} 缺少重击·弦剑`);
    const heavyAt = items.indexOf(heavy);
    const layers = Math.min(15, 3 * (roundIndex + 1));
    const locked = items
      .slice(heavyAt + 1)
      .filter(item => item.hit.ownerId === 1413 && LOCK_SKILLS.has(item.hit.skill.name))
      .map(item => item.hit.id);
    if (locked.length > 0) {
      instances.push({
        id: `qx-lock-${round.id}`,
        definitionId: 'qingxiao.heart-lock.deepen',
        definitionVersion: '1.0.0',
        characterId: 1413,
        selectedEntryIds: locked,
        parameters: { layers, 'first-seven': Math.min(layers, 7) },
        verification: 'verified',
        enabled: true,
        source: definition('qingxiao.heart-lock.deepen').source,
        assumptions: ['每轮重击·弦剑附加 3 层，层数跨轮累积，上限 15；第 8 层起只吃每层 2%。'],
      });
    }
    const introAt = items.findIndex(item => item.hit.ownerId === 1413 && item.hit.skill.name === '变奏技能');
    assert.ok(introAt >= 0, `${round.id} 缺少清宵变奏`);
    const benefited = items
      .slice(introAt)
      .filter(item => item.hit.ownerId === 1413)
      .map(item => item.hit.id);
    instances.push({
      id: `dy-outro-${round.id}`,
      definitionId: 'daniya.outro.all-damage',
      definitionVersion: '1.0.0',
      characterId: 1211,
      selectedEntryIds: benefited,
      parameters: { enhanced: 1 },
      verification: 'verified',
      enabled: true,
      source: definition('daniya.outro.all-damage').source,
      assumptions: ['清宵入场后即附加集谐·偏移，按提升后的 40% 计算，不建模 16 秒边界。'],
    });
  }
  const energyRegen = Math.round((characters[2].build.stats.energyRegen ?? 100) * 100) / 100;
  for (const [roundIndex, round] of rounds.entries()) {
    const items = perRound(roundIndex);
    const tuneAt = items.findIndex(item => item.hit.skill.type === '谐度破坏');
    if (tuneAt < 0) continue;
    const after = items.slice(tuneAt);
    for (const [definitionId, ownerId, id] of [
      ['qingxiao.tune-response.final-damage', 1413, `qx-response-${round.id}`],
      ['daniya.tune-response.final-damage', 1211, `dy-response-${round.id}`],
    ]) {
      const selected = after.filter(item => item.hit.ownerId === ownerId).map(item => item.hit.id);
      if (selected.length === 0) continue;
      const def = definition(definitionId);
      instances.push({
        id,
        definitionId,
        definitionVersion: def.version,
        characterId: ownerId,
        selectedEntryIds: selected,
        parameters: { layers: 2, points: 50 },
        verification: 'verified',
        enabled: true,
        source: def.source,
        assumptions: [
          '首次谐度破坏后目标带 2 层集谐·干涉；增幅点数按达妮娅固有 10 点加谐振场带来的 40 点计 50。',
        ],
      });
    }
    instances.push({
      id: `mn-mark-${round.id}`,
      definitionId: 'moning.interference-mark.team-damage',
      definitionVersion: '1.0.0',
      characterId: 1209,
      selectedEntryIds: after.map(item => item.hit.id),
      parameters: { energyRegen },
      verification: 'verified',
      enabled: true,
      source: definition('moning.interference-mark.team-damage').source,
      assumptions: ['目标在首次谐度破坏后处于集谐·干涉，干涉标记覆盖本轮剩余命中。'],
    });
  }
  // Project-derived buffs without a Nanoka rule entry: keep them as plan effects with explicit
  // coverage. Vulnerability and tune strain come from the AFYG project's own buff list.
  const addEffect = (roundIndex, id, kind, value, unit, hitIds, note) => {
    if (hitIds.length === 0) return;
    rounds[roundIndex].effects.push({
      id,
      kind,
      value,
      unit,
      scope: { kind: 'hits', hitIds },
      source: { kind: 'manual', note, version: GAME.version, lang: GAME.lang },
      assumptions: ['覆盖范围由轮切顺序推定，未按时间轴校验。'],
    });
  };
  for (const [roundIndex] of rounds.entries()) {
    const items = perRound(roundIndex);
    const tunes = items.map((item, index) => (item.hit.skill.type === '谐度破坏' ? index : -1)).filter(i => i >= 0);
    if (tunes.length === 0) continue;
    const afterFirst = items.slice(tunes[0]).map(item => item.hit.id);
    const afterSecond = tunes.length > 1 ? items.slice(tunes[1]).map(item => item.hit.id) : [];
    addEffect(roundIndex, `vuln-${roundIndex}`, 'vulnerability', 40, 'percent', afterSecond.length ? afterSecond : afterFirst, '莫宁干涉处决后易伤');
    const layer = roundIndex >= 2 ? 3 : 2;
    addEffect(roundIndex, `strain-${roundIndex}`, 'tuneStrainLayer', layer, 'layers', afterSecond.length ? afterSecond : afterFirst, '集协应变层');
    addEffect(roundIndex, `boost-${roundIndex}`, 'tuneBreakBoost', 50, 'points', afterSecond.length ? afterSecond : afterFirst, '达妮娅谐度破坏增幅');
    addEffect(
      roundIndex,
      `qx-echo-${roundIndex}`,
      'damageBonus',
      40,
      'percent',
      items.slice(tunes[0]).filter(item => item.hit.ownerId === 1413).map(item => item.hit.id),
      '清宵声骸附加集协后加伤',
    );
    addEffect(
      roundIndex,
      `qx-echo-crit-${roundIndex}`,
      'critDamageBonus',
      20,
      'percent',
      items.slice(tunes[0]).filter(item => item.hit.ownerId === 1413).map(item => item.hit.id),
      '清宵声骸附加集协后暴伤',
    );
  }
  const illusion = ordered.filter(item => item.hit.skill.name === '普攻·昙体仙身').map(item => item.hit.id);
  const tianjun = ordered.filter(item => item.hit.skill.name === '重击·天钧荡煞·昙体仙身').map(item => item.hit.id);
  for (const [id, definitionId, hits] of [
    ['qx-illusion', 'qingxiao.illusion-basic.multiplier', illusion],
    ['qx-tianjun', 'qingxiao.tianjun.empowered', tianjun],
  ]) {
    const def = definition(definitionId);
    instances.push({
      id,
      definitionId,
      definitionVersion: def.version,
      characterId: 1413,
      selectedEntryIds: hits,
      parameters: {},
      verification: 'verified',
      enabled: true,
      source: def.source,
      assumptions: def.assumptions,
    });
  }
  const mechanisms = {
    schema: MECHANISM_SCHEMA,
    version: MECHANISM_SCHEMA_VERSION,
    definitions: [
      definition('qingxiao.heart-lock.deepen'),
      definition('qingxiao.illusion-basic.multiplier'),
      definition('qingxiao.tianjun.empowered'),
      definition('daniya.outro.all-damage'),
      definition('qingxiao.tune-response.final-damage'),
      definition('daniya.tune-response.final-damage'),
      definition('moning.interference-mark.team-damage'),
    ],
    instances,
  };

  const plan = {
    schema: COMBAT_PLAN_SCHEMA,
    version: COMBAT_PLAN_VERSION,
    id: 'cxdm-four-rounds',
    team: members.map((member, slot) => ({ id: `slot${slot}`, slot, characterId: member.id })),
    mode: 'steps',
    templates: [],
    teamOrder: members.map(member => member.id),
    reactions: [],
    stageConditions: [],
    assumptions: [
      { id: 'a1', text: '四轮各 30 秒：第一轮为启动轴，后三轮重复循环轴。' },
      { id: 'a2', text: 'A/2A/3A/4A 指 A1、A1+A2、A1..A3、A1..A4；闪避只取消后摇，不计伤害。' },
      {
        id: 'a3',
        text: '清宵：空中3A-2A 为空中 A1..A3，落地后按普攻接弦剑第3、4段；两次 E 都处于替换判定内，取凌霄；重击·弦剑进入昙体，4A-强化重击按昙体 A1..A4 接天钧荡煞。',
      },
      { id: 'a4', text: '达妮娅：共鸣模态·集谐；a4 为布景之形、4A 为幻灭之形；2E 为放逐第一、二段；R 切换形态。' },
      { id: 'a5', text: '达妮娅变奏按「久疏问候！」结算，未区分轻叩门扉变体。' },
      {
        id: 'a6',
        text: '莫宁：基准模式 E 为最优求解；广域观测模式 E 为分布式阵列、重击为反演；2A-重击为位势转换；启动首行 E-R-A 的 A 为普攻第二段。',
      },
      { id: 'a7', text: '谐度破坏按 1600% 偏谐系数、不可暴击结算。' },
      { id: 'a8', text: '战斗增益尚未写入方案，当前只含静态面板与命中。' },
    ],
    timing: { windowSeconds: ROUNDS.length * ROUND_SECONDS, windowSource: 'stated' },
    rounds,
    effects: [],
  };

  if (unmatched.length) {
    plan.assumptions.push({
      id: 'a9',
      text: `Nanoka 3.8 缺少以下倍率行，按工坊倍率以显式伤害结算：${[...new Set(unmatched)].join('、')}。`,
    });
  }

  const built = createSnapshot({
    provenance: { gameData: { kind: 'nanoka', ...GAME }, personal: null, generatedAt: '2026-12-14T00:00:00.000Z' },
    characters,
    enemies: [
      {
        id: 'enemy',
        label: 'Lv100 首领',
        level: 100,
        resistance: Object.fromEntries(
          ['冷凝', '热熔', '导电', '气动', '衍射', '湮灭', 'physical'].map(key => [key, 20]),
        ),
        tuneCoefficient: BOSS_TUNE_COEFFICIENT,
      },
    ],
    turns: [],
    conditions: [],
    mechanisms,
    plan,
  });
  assert.ok(built.ok, JSON.stringify(built.issues));
  return built.snapshot;
}

const snapshot = await build();
const text = serializeSnapshot(snapshot);
if (values.freeze) writeFileSync(fixture, `${text}\n`, { flag: 'wx' });
else assert.equal(text, readFileSync(fixture, 'utf8').trimEnd(), 'frozen plan differs');
const restored = deserializeSnapshot(text);
assert.ok(restored.ok, JSON.stringify(restored.issues));
const report = settle(restored.snapshot);
assert.ok(!report.blocked && report.reconciliation.matches, JSON.stringify(report.issues));
if (report.reconciliation.skippedEntries.length) {
  const id = report.reconciliation.skippedEntries[0];
  console.error(
    JSON.stringify({
      skipped: report.reconciliation.skippedEntries.length,
      id,
      issues: report.issues.filter(i => i.entryId === id).slice(0, 4),
    }),
  );
}
assert.deepEqual(report.reconciliation.skippedEntries, []);
assert.equal(report.turns.length, 4);
console.log(
  JSON.stringify({
    hits: report.entries.length,
    total: Math.round(report.totals.expected),
    dps: Math.round(report.totals.expected / 120),
    rounds: report.turns.map(turn => [turn.label, Math.round(turn.summary.expected)]),
  }),
);
