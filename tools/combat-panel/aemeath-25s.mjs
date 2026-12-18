// Development case only. Nanoka 3.8 zh, C0/R1, single target, ideal windows, no AFYG buff bindings.
import assert from 'node:assert/strict';
import {
  BOSS_TUNE_COEFFICIENT, COMBAT_RULESET_ID, buildFromRebuild, characterFromBuild, contributionKey, createSnapshot,
  deserializeSnapshot, effectUnit, serializeSnapshot, settle,
} from '../../src/host/combat/index.ts';
import { templates, templateCharacter, templateVersion } from '../../src/host/combat/templates.ts';
import axis from './fixtures/rotations/aemeath-25s.json' with { type: 'json' };

assert.equal(templateVersion, '3.8');
const gameData = { kind: 'nanoka', version: templateVersion, lang: 'zh' };
const recipes = [1210, 1509, 1209].map(id => templates.get(id));
const damage = new Map(recipes.flatMap(c => c.skills.flatMap(s => s.damage.map(d => [d.id, d]))));

function build(c, index, fusion) {
  const gear = axis.team[index];
  assert.equal(c.name, gear.character);
  assert.equal(c.weaponName, gear.weapon);
  assert.equal(c.slots[0].name, gear.lead);
  assert.ok(gear.triggerSets.some(t => t.name === c.sets[0] && t.pieces === 5));
  const input = templateCharacter(c).rebuild;
  for (const slot of input.echoes) {
    const echo = gear.echoes[slot.slot];
    assert.equal(echo.cost, slot.cost);
    slot.contributions = slot.contributions.filter(x => x.origin.includes(':lead:'));
    const parts = [echo.mainStat, echo.secondMainStat, ...echo.substats];
    if (fusion && c.id === 1210 && slot.slot === 2) {
      assert.equal(parts[0].type, '攻击%');
      parts[0] = { ...parts[0], type: '热熔伤害加成' };
    }
    for (const [i, part] of parts.entries()) {
      const percent = part.unit === '%';
      const stat = contributionKey(part.type.replace(/%$/, ''), percent);
      assert.ok(stat, part.type);
      slot.contributions.push({ stat, amount: part.value, unit: percent ? 'percent' : 'points',
        origin: `echo:${slot.slot}:${i === 0 ? 'main' : i === 1 ? 'fixed' : 'sub'}`, confidence: 'stated' });
    }
  }
  // 莫宁 skill_trees.4 蓝图. Keep the shared recipe immutable.
  if (c.id === 1209) input.nodes = [...input.nodes, { stat: 'energyRegen', amount: 10, unit: 'percent',
    origin: 'character/1209/skill_trees.4', confidence: 'stated' }];
  return { ...characterFromBuild({ ...c, level: 90 }, buildFromRebuild(input), input), chains: 0 };
}

// Each pair is a representative damage id and the count of equal components in the level-10 display row.
// The two extra E rows divide one ten-hit cast into two groups. They do not spend synchronization twice.
const rows = {
  '普攻·机兵第一段伤害': [[1210200101, 3]],
  '普攻·机兵第二段伤害': [[1210200201], [1210200202]],
  '普攻·机兵第三段伤害': [[1210200301, 6], [1210200304], [1210200305]],
  '普攻·机兵第四段伤害': [[1210200401], [1210200402]],
  '合击·突刺·启明之音伤害': [[1210110401, 3], [1210110404]],
  '变奏技能伤害': [[120940001]], '谐振场伤害': [[120900502, 5]], '共鸣解放伤害': [[120920002]],
  '普攻·广域观测模式第一段伤害': [[120900701, 4]], '普攻·广域观测模式第二段伤害': [[120900801, 4]],
  '普攻·广域观测模式第三段伤害': [[120900901, 4], [120900903, 2]],
  '分布式阵列伤害': [[120902301, 4]], '重击·反演伤害': [[120900602]],
  '琳奈式创想伤害': [[1509008001], [1509008002, 3]], '爆炸喷涂伤害': [[15090050010, 10]],
  '普攻·灵感碰撞·3级伤害': [[15090230012, 2]],
  '普攻·幻光折跃·第1段': [[15090240010, 3]], '普攻·幻光折跃·第2段': [[15090250010, 6]],
  '普攻·幻光折跃·第3段': [[15090260020, 8]], '普攻·视觉冲击伤害': [[15090270020]],
  '以旋律穿越长空伤害': [[1210100801, 2], [1210100803]],
  '普攻·爱弥斯第一段伤害': [[1210100101]], '普攻·爱弥斯第二段伤害': [[1210100201], [1210100202], [1210100203]],
  '普攻·爱弥斯第三段伤害': [[1210100301, 3], [1210100304], [1210100305]],
  '普攻·爱弥斯第四段伤害': [[1210100401, 5], [1210100403]],
  '星辉破界而来·过载伤害': [[12101201010], [12101201020, 3]],
  '光翼共奏·登台伤害': [[12101105010, 4], [12101105030, 3], [12101105040]],
  '光翼共奏·降临伤害': [[12102105010], [12102105020, 6], [12102105030, 3], [12102105040, 3]],
  '重击·机兵·二段蓄力伤害': [[1210200602]], '星辉破界而来·终结伤害': [[12101202010]],
};

function rotation(characters, { includeFourth, includeIntro, lateFinale, boostedCasts = 2 }) {
  const [amy, lyn, morn] = characters;
  const entries = [], effects = new Map(), turns = [], ledger = [];
  const regen = morn.build.stats.energyRegen - 100;
  let sync = 0, resonance = 0, traces = 0, form = '爱弥斯';
  const contributors = new Set();
  for (const turnId of ['opening', 'repeat']) {
    const repeat = turnId === 'repeat';
    turns.push({ id: turnId });
    let wings = 0, color = 0, light = 0, paint = 0, intro = false, window = false;
    let mark = false, interference = false, finale = false, extraHits = 0;
    let lynOutro = repeat; // 同一前台角色延续至切莫宁，假定尚未过14秒。
    let departureSet = repeat && !lateFinale;
    for (const [index, action] of axis.actions.entries()) {
      const n = index + 1;
      const actor = characters.find(c => c.name === action.character);
      if (n === 1) { assert.equal(form, '爱弥斯'); form = '机兵'; }
      if (n === 3) form = '爱弥斯';
      if (n === 4) lynOutro = false;
      if (n === 7) mark = true; // Assume full 相对动能 after 广域三段 + 分布式阵列.
      if (n === 9) assert.ok(action.intro);
      if (n === 13) light = 120; // 满溢彩蓄力转换，未由时间轴推算。
      if (n === 16) {
        assert.ok(action.intro && form === '爱弥斯');
        intro = true;
        lynOutro = true;
        sync = Math.min(200, sync + 40);
      }
      if (n === 19) {
        assert.ok(intro && window);
        resonance += 2; // 过载 + 流光增幅, skill_trees.3/6/7
        sync = Math.min(200, sync + 30);
        form = '机兵';
      }
      if (n === 20 || n === 23) {
        assert.equal(form, n === 20 ? '机兵' : '爱弥斯');
        assert.ok(window && sync >= 100 && wings < 2);
        assert.equal(extraHits, wings * 10);
        window = false;
        sync -= 100;
        resonance++;
        wings++;
        form = wings === 1 ? '爱弥斯' : '机兵';
      }
      if (n === 25) {
        assert.equal(resonance, 4);
        assert.equal(form, '机兵');
        sync = 200;
      }
      if (n === 26) {
        assert.deepEqual([sync, resonance, wings, extraHits], [200, 4, 2, 20]);
        finale = true;
        sync = resonance = 0;
        form = '爱弥斯';
      }
      function emit(owner, name, id, hits = 1, manual) {
        const d = damage.get(String(id));
        if (!manual) assert.ok(d && String(id).startsWith(String(owner.id)), String(id));
        const tune = manual?.tune || d?.type === 12;
        const tuneKind = manual?.tune ? 'execution' : name === '光翼共奏追加伤害（每次）' ? 'additional' : 'response';
        const entry = {
          id: `${turnId}-${n}-${entries.length}`, turnId, ownerId: owner.id, label: name,
          skill: { type: tune ? '谐度' : '伤害', name }, formula: tune ? 'tune' : 'direct',
          ...(tune ? { tuneKind } : {}),
          element: manual?.element ?? d.element, damageType: manual?.type ?? d.type,
          baseStat: d?.related_property === '防御' ? 'def' : 'atk', hits, canCrit: !tune,
          multiplier: manual ? { kind: 'manual', percent: manual.percent }
            : { kind: 'rate_lv', values: d.rate_lv, index: 9, damageId: d.id },
          source: manual ? { kind: 'manual', note: manual.note } : { ...gameData, ref: `skill.damage/${id}` },
        };
        entries.push(entry);
        function buff(ref, kind, value) {
          const key = `${ref}:${kind}:${value}`;
          if (!effects.has(key)) effects.set(key, { id: key, kind, value, unit: effectUnit(kind),
            scope: { kind: 'entries', entryIds: [] }, source: { kind: 'manual', note: `3.8 zh ${ref} 理想覆盖` } });
          effects.get(key).scope.entryIds.push(entry.id);
        }
        // Explicit coverage assumptions for this axis. No implied seconds from layout positions.
        // 所有覆盖命中交给共享规则判定乘区资格。
        if (repeat || n >= 9) buff('莫宁递归', 'damageAmplify', 25);
        if (repeat || n >= 12) buff('琳奈爆炸喷涂', 'damageBonus', 24);
        if (repeat || n >= 15) buff('视觉冲击', 'tuneBreakBoost', 40);
        if (repeat || n >= 4) {
          buff('星构寻辉之环', 'atkPercent', 25);
          buff('宙算仪轨', 'critDamageBonus', 20);
        }
        const expired = lateFinale && finale;
        if (interference && !expired) buff('干涉标记', 'damageBonus', Math.min(40, Math.floor(regen) * 0.25));
        if (id === 120920002) {
          buff('临界协议', 'critRateBonus', Math.min(80, Math.floor(regen) * 0.5));
          buff('临界协议', 'critDamageBonus', Math.min(160, Math.floor(regen)));
        }
        if (owner === lyn) {
          buff('自适应光学', 'damageBonus', 25);
          if (entry.damageType === 0) buff('溢彩荧辉普攻', 'damageBonus', 36);
        }
        if (paint || repeat) buff('溢彩荧辉偏移', 'damageBonus', 8 * (repeat ? 3 : paint));
        if (owner === amy) {
          if (contributors.size) buff('星与星之间', 'critDamageBonus', contributors.size * 20);
          if (finale && contributors.size === 3) buff('星与星之间', 'damageAmplify', 25);
          if (lynOutro) {
            buff('琳奈延奏', 'damageAmplify', 15);
            if (entry.damageType === 2) buff('琳奈延奏解放', 'damageAmplify', 25);
            buff('逆光跃彩之约', 'atkPercent', 30);
            buff('海维夏', 'damageBonus', 10);
          }
          if (departureSet && !expired) {
            buff('长路启航之星', 'critRateBonus', 20);
            buff('长路启航之星', 'damageBonus', 20);
            if (entry.damageType === 2) {
              buff('永远的启明星', 'ignoreDefense', 32);
              buff('永远的启明星', 'resistancePenetration', 10);
            }
          }
          if (n === 25) buff('即刻响应', 'damageAmplify', 200);
          if (name === '光翼共奏追加伤害（每次）' && wings > 2 - boostedCasts) {
            buff('震谐轨迹', 'multiplierBoost', traces * 4);
          }
        }
      }
      if (n === 9) {
        if (includeIntro) emit(lyn, '来点儿颜色瞧瞧！', 1509044001, 10);
        contributors.add(lyn.id); // 变奏命中附加光致变染，震谐模态下附加偏移。
      }
      if (action.nonDirectEntries.length) {
        assert.ok(mark && n === 17);
        const [execution, response] = action.nonDirectEntries;
        emit(actor, execution.name, null, 1, { type: 12, element: 0, tune: true, percent: 1600, note: '椰果处决假设 1600%' });
        interference = true;
        for (const name of response.responders) {
          const responder = characters.find(c => c.name === name);
          emit(responder, response.name, { 1210: 121099004, 1509: 1509056001, 1209: 120999005 }[responder.id]);
          contributors.add(responder.id);
          traces = Math.min(30, traces + 10);
        }
      }
      for (const hit of action.skillHits) {
        // 降临后无构型切换。机兵一击 232% 与工程人形 11.60%×4+185.60% 总倍率相同。
        const name = n === 25 ? '重击·机兵·二段蓄力伤害' : hit.hitName;
        assert.equal(hit.character, actor.name);
        if (name.includes('幻光折跃')) { light -= 40; color++; assert.ok(light >= 0); }
        if (name === '普攻·视觉冲击伤害') { assert.equal(color, 3); color = 0; }
        if (hit.skillType === '声骸技能' || hit.skillType === '延奏技能') {
          const outro = hit.skillType === '延奏技能';
          const percent = outro ? 100 : actor === lyn ? 27.36 : actor === morn ? 351 : name === '伤害1' ? 68.4 : 205.2;
          emit(actor, outro ? name : axis.team[characters.indexOf(actor)].lead + name, null, hit.hits,
            { type: outro ? 7 : 5, element: actor === lyn ? 5 : 2, percent, note: outro ? '琳奈 skill_trees.8' : `echo/${actor.rebuild.echoes[0].id}` });
        } else if (name === '光翼共奏追加伤害（每次）') {
          assert.equal(traces, 30);
          emit(amy, name, wings === 1 ? 1210110507 : 1210210506, hit.hits);
          extraHits += hit.hits;
          if (extraHits === 20) traces = 0; // 过载保留首轮轨迹，第二次共奏消耗。
        } else {
          for (const [id, count = 1] of rows[name]) emit(actor, name, id, count * hit.hits);
        }
        if (actor === amy && /第三段|第四段|启明之音|穿越长空/.test(name)) {
          contributors.add(amy.id);
          departureSet = true;
        }
        if (actor === amy && name.includes('第四段')) window = true;
        if (name.includes('幻光折跃')) { contributors.add(lyn.id); paint = Math.min(3, paint + 1); }
      }
      if (n === 16) {
        // 3.8 lists the sources but not their individual gains. Assume the prior hits fill the missing amount.
        const assumedSyncFromHits = 130;
        ledger.push({ turnId, assumedSyncFromHits });
        sync = Math.min(200, sync + assumedSyncFromHits);
      }
      if (n === 22) {
        assert.equal(action.desc, 'A1234');
        window = true; // 第四段施放开窗，工程未记录伤害。另算命中分支。
        if (includeFourth) for (const [id, count] of rows['普攻·爱弥斯第四段伤害']) emit(amy, '普攻·爱弥斯第四段伤害', id, count);
      }
    }
    assert.ok(finale);
    assert.deepEqual([sync, resonance, traces, color, light], [0, 0, 0, 0, 0]);
  }
  return { entries, effects: [...effects.values()], turns, ledger };
}

function run({ fusion = false, legacyRupture = false, ...coverage } = {}) {
  const characters = recipes.map((c, i) => build(c, i, fusion));
  const { entries, effects, turns, ledger } = rotation(characters, coverage);
  const { 物理: physical, ...elemental } = axis.enemy.resistances;
  const result = createSnapshot({ provenance: { gameData }, characters, entries, effects, turns,
    ...(legacyRupture ? { ruleset: { id: COMBAT_RULESET_ID, version: '2' } } : {}),
    enemies: [{ id: 'boss', level: axis.enemy.level, resistance: { physical, ...elemental },
      dmgReduction: axis.enemy.dmgReduction, tuneCoefficient: BOSS_TUNE_COEFFICIENT }] });
  assert.ok(result.ok, JSON.stringify(result.issues.slice(0, 3)));
  const report = settle(result.snapshot);
  assert.ok(!report.blocked && !report.totals.skipped && report.reconciliation.matches, JSON.stringify(report.issues.slice(0, 4)));
  assert.deepEqual(report.issues.filter(issue => issue.severity === 'error'), []);
  for (const hit of report.entries) {
    if (hit.formula === 'tune' && (!legacyRupture || hit.tuneKind === 'execution')) {
      assert.equal(hit.zones.amplify, 1);
      assert.ok(hit.effects.some(e => e.kind === 'damageAmplify' && e.reason.endsWith('excludes general damage amplification')));
    }
  }
  const restored = deserializeSnapshot(serializeSnapshot(result.snapshot));
  assert.ok(restored.ok);
  assert.deepEqual(settle(restored.snapshot).entries.map(x => x.total), report.entries.map(x => x.total));
  return turns.map(({ id }, i) => {
    const byRole = {}, byMove = {};
    let amyRupture = 0;
    for (const [j, e] of entries.entries()) {
      if (e.turnId !== id) continue;
      const name = characters.find(c => c.id === e.ownerId).name;
      const value = report.entries[j].total.expected;
      if (e.ownerId === 1210 && e.formula === 'tune' && e.tuneKind !== 'execution') amyRupture += value;
      byRole[name] = (byRole[name] ?? 0) + value;
      byMove[e.label] = (byMove[e.label] ?? 0) + value;
    }
    const expected = report.turns[i].summary.expected;
    return { ...ledger[i], expected, dps: expected / axis.durationSeconds, byRole,
      execution: byMove.谐度破坏, response: byMove.震谐响应, extra: byMove['光翼共奏追加伤害（每次）'], amyRupture,
      top: Object.entries(byMove).sort((a, b) => b[1] - a[1]).slice(0, 6) };
  });
}

const base = run(), swapped = run({ fusion: true });
const noBoost = run({ boostedCasts: 0 }), secondOnly = run({ boostedCasts: 1 });
const amplified = run({ legacyRupture: true });
const fourth = run({ includeFourth: true }), intro = run({ includeIntro: true });
const late = run({ lateFinale: true }), lateSwap = run({ lateFinale: true, fusion: true });
for (const [i, turn] of base.entries()) {
  // BV1X9a565Eov 1:10 team damage table / 1:28–2:38 TOP03, C0/R1 all three.
  assert.equal(turn.execution, 94032);
  assert.ok(Math.abs(turn.amyRupture - 317819) <= 10);
  assert.ok(Math.abs(turn.execution + turn.response - 257100) <= 100);
  assert.equal(turn.execution, amplified[i].execution);
  assert.ok(amplified[i].response > turn.response && amplified[i].extra > turn.extra);
  assert.equal(secondOnly[i].extra * 2, noBoost[i].extra + turn.extra);
  assert.ok(Math.abs(turn.extra / noBoost[i].extra - 2.2) < 0.001);
  assert.ok(swapped[i].expected < turn.expected);
  assert.equal(swapped[i].extra, turn.extra);
  assert.equal(swapped[i].byRole.琳奈, turn.byRole.琳奈);
  assert.equal(swapped[i].byRole.莫宁, turn.byRole.莫宁);
  assert.ok(fourth[i].expected > turn.expected);
  assert.ok(intro[i].expected > turn.expected);
  assert.ok(late[i].expected < turn.expected);
  console.log({ ...turn, noBoostDps: noBoost[i].dps, secondOnlyDps: secondOnly[i].dps,
    amplifiedRuptureDps: amplified[i].dps, doubleFusionDps: swapped[i].dps,
    fusionGain: swapped[i].expected - turn.expected, fourthHitGain: fourth[i].expected - turn.expected,
    introHitGain: intro[i].expected - turn.expected, lateFinaleDps: late[i].dps,
    lateFusionGain: lateSwap[i].expected - late[i].expected });
}
