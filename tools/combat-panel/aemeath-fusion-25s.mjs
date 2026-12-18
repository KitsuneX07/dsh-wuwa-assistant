// Nanoka 3.8 zh, character/1210 and character/1211 skill_trees.7, C0, single target.
// Count eligible applications separately from the author's grouped damage rows.
import assert from 'node:assert/strict';
import {
  BOSS_TUNE_COEFFICIENT, createSnapshot, deserializeSnapshot, effectUnit, serializeSnapshot, settle,
} from '../../src/host/combat/index.ts';
import { templates, templateVersion } from '../../src/host/combat/templates.ts';
import { amyRows, build } from './aemeath-common.mjs';
import axis from './fixtures/rotations/aemeath-fusion-25s.json' with { type: 'json' };

const { actions } = axis;
const rows = actions.flatMap(a => a.skillHits);
const reference = actions.flatMap(a => a.nonDirectEntries).filter(e => e.name === '聚爆效应');
assert.deepEqual(reference.map(e => [e.layers, e.hits]), [[13, 1], [13, 5], [13, 1], [13, 1]]);

// Assume repeated skills clear the per-target cooldown (3s for 1210, 2s for 1211).
const applications = new Map([
  ['普攻·机兵第三段伤害', 1], ['普攻·机兵第四段伤害', 1], ['合击·突刺·启明之音伤害', 1],
  ['以旋律穿越长空伤害', 1], ['普攻·爱弥斯第三段伤害', 1], ['普攻·爱弥斯第四段伤害', 1],
  ['久疏问候！伤害', 2], ['帷幕终景·布景之形伤害', 2], ['帷幕终景·幻灭之形伤害', 2],
  ['普攻·布景之形第四段伤害', 1], ['普攻·幻灭之形第三段伤害', 1], ['普攻·幻灭之形第四段伤害', 1],
]);
const casts = rows.reduce((n, h) => n + (applications.get(h.hitName) ?? 0) * h.hits, 0);
const fieldHits = hits => hits.filter(h => h.hitName === '蚀域每次伤害').reduce((n, h) => n + h.hits, 0);
const release = actions.findIndex(a => a.skillHits.some(h => h.hitName === '帷幕终景·幻灭之形伤害'));
const early = fieldHits(actions.slice(0, release).flatMap(a => a.skillHits));
assert.deepEqual([casts, release + 1, early, fieldHits(rows)], [17, 17, 2, 7]);

// At 0 stacks assume an immediate refill to 1. The next five applications exceed 5.
// Lightwing detonations do not spend stacks. Their trace bonuses need a separate timing check.
function count(ticks, initial = 1) {
  const added = casts + 2 * ticks;
  const ordinary = Math.floor((initial - 1 + added) / 5);
  return { initial, ticks, added, ordinary, remaining: initial + added - 5 * ordinary };
}

// A 4s interval gives 6 or 7 ticks in 25s depending on the first hit and refresh.
const scenarios = [fieldHits(rows) - early, 6, 7].map(ticks => count(ticks));
assert.deepEqual(scenarios.map(s => s.ordinary), [5, 5, 6]);
const next = count(6, scenarios[2].remaining);
assert.deepEqual([next.ordinary, next.remaining], [6, 1]);
console.table([...scenarios, next]);

// Steady-state comparison, ideal coverage. Enhanced variants already include the skill boosts.
const damageRows = {
  ...amyRows,
  '变奏技能伤害': [[1508008001]], '解弦之眼伤害': [[1508200001]], '共鸣解放伤害': [[1508500001]],
  '纷裂贯穿伤害': [[1508007001, 4], [1508007005]],
  '断命之铗伤害': [[1508006001], [1508006011], [1508006111]], '断命之铗额外伤害': [[1508006002]],
  '齿轨轮回伤害': [[1508300001, 8]], '锯环·疾攻第二段伤害': [[15084020001, 8]],
  '锯环·疾攻第三段伤害': [[15084030011, 8]], '锯环·终结伤害': [[15084040011], [15084040021]],
  '久疏问候！伤害': [[1211003014]], '普攻·布景之形第四段伤害': [[1211004011]],
  '蚀域每次伤害': [[1211990011]], '拟态泡泡·布景之形伤害': [[1211006013, 3], [1211006023]],
  '帷幕终景·布景之形伤害': [[1211009001]],
  '普攻·幻灭之形第一段伤害': [[1211101002]], '普攻·幻灭之形第二段伤害': [[1211102005], [1211102006, 4]],
  '普攻·幻灭之形第三段伤害': [[1211103002]], '普攻·幻灭之形第四段伤害': [[1211104011], [1211104012]],
  '放逐·幻灭之形第一段伤害': [[12111051010, 3]], '放逐·幻灭之形第二段伤害': [[12111052130]],
  '帷幕终景·幻灭之形伤害': [[12111080120, 4]],
};

assert.equal(templateVersion, '3.8');
const gameData = { kind: 'nanoka', version: templateVersion, lang: 'zh' };
const recipes = [1210, 1211, 1508].map(id => templates.get(id));
const damage = new Map(recipes.flatMap(c => c.skills.flatMap(s => s.damage.map(d => [d.id, d]))));

function run({ swap = false, state = scenarios[2], firstTraces = 30, reduction = 12, layers = 13, video = false } = {}) {
  // Only borrow the 4/3/3/1/1 echo slots and Rejuvenating Glow tiers from 1505.
  const characters = recipes.map((c, i) => build(c, axis.team[i], swap, i === 2 ? templates.get(1505) : c));
  const [amy, denia, chisa] = characters;
  const entries = [], effects = [];
  for (const [index, action] of actions.entries()) {
    const n = index + 1;
    const actor = characters.find(c => c.name === action.character);
    function emit(label, id, hits, manual) {
      const d = damage.get(String(id));
      if (!manual) assert.ok(d && String(id).startsWith(String(actor.id)), label);
      const formula = manual?.formula ?? 'direct';
      const ownerId = formula === 'effect' ? amy.id : actor.id;
      const entry = {
        id: n + '-' + entries.length, turnId: 'cycle', ownerId, label, formula,
        skill: { type: formula, name: label }, element: manual?.element ?? d.element,
        damageType: manual?.type ?? d.type, hits, canCrit: formula === 'direct',
        baseStat: manual?.baseStat ?? 'atk', ...(formula === 'tune' ? { tuneKind: 'execution' } : {}),
        multiplier: manual ? { kind: 'manual', percent: manual.percent }
          : { kind: 'rate_lv', values: d.rate_lv, index: 9, damageId: d.id },
        source: manual ? { kind: 'manual', note: manual.note } : { ...gameData, ref: 'skill.damage/' + id },
      };
      entries.push(entry);
      function buff(note, kind, value) {
        effects.push({ id: 'b' + effects.length, kind, value, unit: effectUnit(kind),
          ...(formula === 'effect' && (kind === 'damageAmplify' || video) ? { damageType: ['effect'] } : {}),
          scope: { kind: 'entries', entryIds: [entry.id] }, source: { kind: 'manual', note } });
      }
      buff('虚湮效应', 'defenseReduction', reduction);
      // Assume each attacker obtained 虚湮之线. Only the video hypothesis treats it as effect-specific.
      buff(video && formula === 'effect' ? '视频假设：聚爆也享受虚湮之线' : '虚湮之线', 'ignoreDefense', 18);
      if (formula === 'effect') {
        buff('达妮娅延奏', 'damageAmplify', 60);
        if (n === 21 || n === 24) buff('星屑共振与聚爆轨迹', 'multiplierBoost', 200 + 10 * (n === 21 ? firstTraces : 30));
        return;
      }
      if (formula === 'tune') return;
      const liberation = entry.damageType === 2;
      buff('隐世回光', 'atkPercent', 15);
      buff('无归的谬误', 'atkPercent', 10);
      buff('昙切', 'damageBonus', 24);
      if (actor === chisa) {
        buff('爱弥斯延奏', 'damageAmplify', 10);
        if (entry.element === 6) buff('千咲固有技能', 'damageBonus', 20);
        if (liberation) buff('昙切', 'damageBonus', 24);
        return;
      }
      buff('蚀刻繁彩', 'damageBonus', 30);
      buff('赝作的矮星', 'atkPercent', 24);
      if (actor === denia) {
        buff('爱弥斯延奏', 'damageAmplify', 20);
        buff('斑驳粉饰之沫', 'damageBonus', 10);
        if (liberation) buff('赝作的矮星', 'damageBonus', 36);
        if (n >= 15 && label !== '蚀域每次伤害') buff('熵变强化·幻灭之形', 'atkPercent', 30);
        return;
      }
      buff('星与星之间', 'critDamageBonus', 60);
      buff('斑驳粉饰之沫延奏', 'damageBonus', 25);
      buff('共鸣回响·达妮娅', 'damageBonus', 12);
      buff('长路启航之星', 'critRateBonus', 20);
      buff('长路启航之星', 'damageBonus', 20);
      if (liberation) {
        buff('永远的启明星', 'ignoreDefense', 32);
        buff('永远的启明星', 'resistancePenetration', 10);
      }
      if (n === 25) buff('即刻响应', 'damageAmplify', 200);
      if (n === 26) buff('星与星之间', 'damageAmplify', 25);
    }

    for (const h of action.skillHits) {
      const name = h.hitName;
      if (h.skillType === '声骸技能') {
        emit(axis.team[characters.indexOf(actor)].lead + name, null, h.hits, {
          type: 5, element: 2, percent: actor === denia ? 273.6 : name === '伤害1' ? 68.4 : 205.2,
          note: 'echo/' + actor.rebuild.echoes[0].id,
        });
      } else if (name === '每点【锯环残响】增加倍率') {
        emit(name, null, h.hits, { type: 2, element: 6, percent: 2.59 * 2.2, note: '工程单点倍率 × 千咲解放强化' });
      } else {
        const count = name === '蚀域每次伤害' && n === 17 ? state.ticks - early : h.hits;
        for (const [id, times = 1] of damageRows[name]) emit(name, id, times * count);
      }
    }
    if (n === 10) emit('无归的谬误', null, 1, { type: 5, element: 5, baseStat: 'hp', percent: 15.86, note: 'echo/6000060 短按' });
    if (n === 22) emit('谐度破坏', null, 1, { formula: 'tune', element: 0, type: 12, percent: 1600, note: '工程处决假设' });
    // The ordinary row is a reporting group, not a claim about the time or owner of each application.
    if (n === 18 || n === 21 || n === 24) emit(n === 18 ? '普通聚爆' : '光翼聚爆', null, n === 18 ? state.ordinary : 1,
      { formula: 'effect', element: 2, type: 4, percent: layers === 13 ? 1397.26 : 698.63,
        note: '椰果 effect-data.ts 聚爆效应 ' + layers + ' 层对照倍率' });
  }
  const { 物理: physical, ...elemental } = axis.enemy.resistances;
  const result = createSnapshot({ provenance: { gameData }, characters, entries, effects, turns: [{ id: 'cycle' }],
    enemies: [{ id: 'boss', level: axis.enemy.level, resistance: { physical, ...elemental },
      dmgReduction: axis.enemy.dmgReduction, tuneCoefficient: BOSS_TUNE_COEFFICIENT }] });
  assert.ok(result.ok, JSON.stringify(result.issues.slice(0, 3)));
  const report = settle(result.snapshot);
  assert.ok(!report.blocked && !report.totals.skipped && report.reconciliation.matches, JSON.stringify(report.issues.slice(0, 4)));
  const restored = deserializeSnapshot(serializeSnapshot(result.snapshot));
  assert.ok(restored.ok);
  assert.deepEqual(settle(restored.snapshot).entries.map(x => x.total), report.entries.map(x => x.total));
  const sum = filter => entries.reduce((v, e, i) => v + (filter(e) ? report.entries[i].total.expected : 0), 0);
  const total = sum(() => true), dps = total / axis.durationSeconds;
  return { total, dps, videoDeltaPct: 100 * (dps / 96835.12 - 1),
    direct: sum(e => e.formula === 'direct'), burst: sum(e => e.formula === 'effect'),
    ordinary: sum(e => e.label === '普通聚爆') / state.ordinary, execution: sum(e => e.formula === 'tune'),
    finale: sum(e => e.label === '星辉破界而来·终结伤害'),
    ...Object.fromEntries(characters.map(c => [c.name, sum(e => e.ownerId === c.id)])) };
}

const base = run(), swapped = run({ swap: true }), secondOnly = run({ firstTraces: 0 });
assert.equal(base.burst, swapped.burst);
assert.equal(base.execution, swapped.execution);
assert.equal(base.达妮娅, swapped.达妮娅);
assert.equal(base.千咲, swapped.千咲);
const video = run({ video: true }), videoSwap = run({ video: true, swap: true });
const carried = run({ state: next });
assert.equal(carried.burst, base.burst);
assert.ok(carried.direct < base.direct);
assert.ok(swapped.total < base.total);
assert.equal(videoSwap.burst, video.burst);
assert.equal(videoSwap.direct, swapped.direct);
assert.equal(video.direct, base.direct);
assert.equal(video.execution, base.execution);
assert.equal(Math.round(base.execution), 80409);
// Independent 13-stack check without general defense ignore (ruleset 3).
assert.equal(base.ordinary, Math.round(Math.round(3674 * 13.9726) * 0.8 * 1.6 * 1520 / (1520 + 1592 * 0.88)));
// Round per hit, so the sixfold and threefold hits need not be exact multiples.
assert.ok(Math.abs(base.burst - 18 * base.ordinary) <= 8);
assert.ok(Math.abs(base.burst - secondOnly.burst - 3 * base.ordinary) <= 4);
assert.ok(Math.abs(video.burst - 673637) <= 10);
console.table({ base, swapped, video, videoSwap, secondOnly, sixTicks: run({ state: scenarios[1] }),
  carried, tenLayers: run({ layers: 10 }), threeStacks: run({ reduction: 6 }) });
