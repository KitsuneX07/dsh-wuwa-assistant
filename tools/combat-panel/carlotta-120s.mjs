// Development comparison only. Nanoka 3.8 zh, C0/R1, one target, explicitly assumed windows.
import assert from 'node:assert/strict';
import {
  BOSS_TUNE_COEFFICIENT, buildFromRebuild, characterFromBuild, createSnapshot, deserializeSnapshot,
  effectUnit, serializeSnapshot, settle,
} from '../../src/host/combat/index.ts';
import { templates, templateCharacter, templateVersion } from '../../src/host/combat/templates.ts';
import { applyEchoStats } from './lib/rotation-echoes.mjs';
import axis from './fixtures/rotations/carlotta-120s.json' with { type: 'json' };

assert.equal(templateVersion, '3.8');
const gameData = { kind: 'nanoka', version: templateVersion, lang: 'zh' };
const recipes = [1107, 1601, 1307].map(id => templates.get(id));
const damage = new Map(recipes.flatMap(c => c.skills.flatMap(s => s.damage.map(d => [d.id, d]))));
const turns = axis.timings.slice(0, -1).map((_, i) => ({ id: 'turn-' + (i + 1) }));
assert.deepEqual(axis.timings, [17.5, 43, 68.5, 94, 119.5, 120]);

function build(c, i, swap) {
  const gear = axis.team[i];
  assert.equal(c.name, gear.character);
  const input = templateCharacter(c).rebuild;
  if (i) {
    // 3.8 weapon stats[6][90]. Both passives restore Concerto, without a damage modifier.
    const id = i === 1 ? 21010024 : 21050024;
    assert.equal(gear.weapon, i === 1 ? '异响空灵' : '奇幻变奏');
    input.weapon = { id, attack: 337.5, resonanceLevel: 1,
      secondary: [{ stat: 'energyRegen', amount: 51.84, unit: 'percent', origin: 'weapon/' + id, confidence: 'stated' }],
      passive: { status: 'conditional-only', contributions: [], affectedStats: [] } };
  } else assert.equal(c.weaponName, gear.weapon);
  if (i === 2) {
    const healer = templates.get(1505);
    assert.equal(healer.slots[0].name, gear.lead);
    input.echoes = templateCharacter(healer).rebuild.echoes;
  } else assert.equal(c.slots[0].name, gear.lead);
  assert.ok(gear.triggerSets.some(t => t.name === c.sets[0] && t.pieces === 5));
  applyEchoStats(input, gear, swap && !i && { from: '冷凝伤害加成', to: '攻击%' });
  return { ...characterFromBuild({ ...c, level: 90 }, buildFromRebuild(input), input), chains: 0 };
}

// Equal subhits use one representative damage ID. C0 variants only.
const rows = {
  珂莱塔: {
    共鸣技能伤害: [[110705101, 2]], 示我璀璨伤害: [[110705201, 2], [110705203]],
    变奏技能伤害: [[110708101], [110708102, 2]], 限制性策略伤害: [[110706101, 4], [110706103]],
    末路见行伤害: [[110706201, 5], [110706203]], 共鸣解放伤害: [[110709101]],
    致死以终伤害: [[110709201]], 延奏技能伤害: [[110708501]],
  },
  桃祈: {
    第一段伤害: [[1601001001]], 第二段伤害: [[1601002001]], 第三段伤害: [[1601003002, 2]],
    第四段伤害: [[1601004001]], 共鸣技能伤害: [[1601030001]], 共鸣解放伤害: [[1601040001]],
    变奏技能伤害: [[1601061001]],
  },
  卜灵: {
    第一段伤害: [[1307001001, 2]], 第二段伤害: [[1307002001, 2]], 第四段伤害: [[1307004001]],
    引雷符伤害: [[1307005014]], 牵引持续伤害: [[1307005021, 10]], '重击·雷山小过伤害': [[1307005004]],
    空中攻击伤害: [[1307001101]], '飞雷诀·归一伤害': [[1307019101]], 五雷荡煞阵持续伤害: [[1307019002, 12]],
  },
};

function run({ swap = false, enhanced = false, overlap = false, late = false, lastOutro = true } = {}) {
  const characters = recipes.map((c, i) => build(c, i, swap));
  const [carlotta, taoqi, buling] = characters;
  const entries = [], effects = [], ledger = [];
  let essence = 0, crystals = 0, actions = 0;
  for (const [i, turn] of turns.entries()) {
    const rotation = i ? axis.repeat : axis.opening;
    let shots = 0, intros = 0, revealed = false, liberation = false, shield = false;
    let field = false, moonlit = false, healing = i > 0, fallacy = i > 0;
    // Assume the preceding end-of-turn E still covers the early echo in the next turn.
    let lesserYang = false, lesserYin = false, marked = false, glacio = i > 0;
    function emit(actor, label, id, hits = 1, manual) {
      const d = damage.get(String(id));
      if (!manual) assert.ok(d && String(id).startsWith(String(actor.id)), label);
      const formula = manual?.formula ?? 'direct';
      const entry = {
        id: 'hit-' + entries.length, ownerId: actor.id, turnId: turn.id, label, formula,
        skill: { type: formula, name: label }, element: manual?.element ?? d.element,
        damageType: manual?.type ?? d.type, hits, canCrit: formula === 'direct',
        baseStat: manual?.baseStat ?? (d?.related_property === '防御' ? 'def' : 'atk'),
        ...(formula === 'tune' ? { tuneKind: 'execution' } : {}),
        multiplier: manual ? { kind: 'manual', percent: manual.percent }
          : { kind: 'rate_lv', values: d.rate_lv, index: d.rate_lv.length === 1 ? 0 : 9, damageId: d.id },
        source: manual ? { kind: 'manual', note: manual.note } : { ...gameData, ref: 'skill.damage/' + id },
      };
      entries.push(entry);
      function buff(note, kind, value) {
        effects.push({ id: 'buff-' + effects.length, kind, value, unit: effectUnit(kind),
          scope: { kind: 'entries', entryIds: [entry.id] }, source: { kind: 'manual', note } });
      }
      if (formula !== 'direct') return;
      if (healing) buff('隐世回光', 'atkPercent', 15);
      if (fallacy) buff('无归的谬误', 'atkPercent', 10);
      if (i || intros) buff('卜灵延奏', 'damageAmplify', 15);
      if (actor === taoqi && shield) buff('磐岩护壁', 'defPercent', 15);
      const skill = entry.damageType === 4;
      if (skill && intros) buff('卜灵雷法', 'damageBonus', intros === 1 ? 10 : overlap ? 35 : 25);
      if (actor !== carlotta) return;
      if (glacio) buff('凌冽决断之心', 'damageBonus', 22.5);
      if (marked) buff('解离', 'ignoreDefense', 18);
      if (moonlit) {
        buff('轻云出月', 'atkPercent', 22.5);
        if (i) buff('无常凶鹭', 'damageBonus', 12);
        if (skill) buff('桃祈延奏', 'damageAmplify', 38);
      }
      if (skill && intros && !(late && label === '致死以终伤害')) {
        buff('死与舞', 'damageBonus', 48);
        if (liberation) buff('凌冽决断之心', 'damageBonus', shots ? 36 : 18);
      }
      if (revealed && ['共鸣解放伤害', '死兆伤害', '致死以终伤害'].includes(label))
        buff('揭幕者', 'multiplierBoost', 80);
    }

    for (const action of rotation) {
      actions++;
      const actor = characters.find(c => c.name === action.character);
      // Assume the declared trigram order succeeds. No timestamps for the individual inputs.
      if (action.desc === 'Z 震艮') lesserYang = true;
      if (action.desc === 'Z 震震') lesserYin = healing = true;
      if (action.intro) {
        assert.ok(field);
        intros++;
        if (actor === carlotta) {
          moonlit = intros === 2;
          crystals = Math.min(6, crystals + 3);
          essence = Math.min(120, essence + 30);
        }
      }
      if (action.execution) emit(actor, '谐度破坏', null, 1, { formula: 'tune', element: 0, type: 12,
        percent: 1600, note: '工具箱处决假设' });
      for (const name of action.hits) {
        if (name.startsWith('伤害')) {
          const hp = actor === buling;
          const percent = hp ? (name === '伤害1' ? 15.86 : 19.82) : actor === taoqi ? 310.56 : 405;
          emit(actor, axis.team[characters.indexOf(actor)].lead + name, null, 1, { type: 5, percent,
            baseStat: hp ? 'hp' : 'atk', element: hp ? 5 : actor === taoqi ? 6 : 1,
            note: 'echo/' + actor.rebuild.echoes[0].id });
          if (hp) fallacy = true;
          continue;
        }
        if (name === '飞雷诀·归一伤害') {
          assert.ok(lesserYang && lesserYin);
          field = true;
        }
        if (actor === taoqi && name === '共鸣技能伤害') shield = true;
        if (actor === taoqi && name === '第四段伤害') shield = false;
        if (actor === carlotta) {
          if (name === '共鸣技能伤害') {
            crystals = Math.min(6, crystals + 3);
            glacio = true;
          }
          if (name === '示我璀璨伤害') {
            essence = Math.min(120, essence + crystals * 10);
            crystals = 0;
          }
          if (name === '限制性策略伤害') {
            assert.equal(essence, 120);
            revealed = true;
            essence = 0;
          }
          if (name === '共鸣解放伤害') {
            assert.ok(revealed);
            liberation = true;
          }
          if (name === '死兆伤害') {
            assert.ok(liberation && shots < 4);
            emit(actor, name, 110703101 + shots * 100);
            emit(actor, name, 110701102 + shots, 4);
            shots++;
            continue;
          }
          if (name === '致死以终伤害') assert.equal(shots, 4);
          if (name === '延奏技能伤害' && i === 4 && !lastOutro) continue;
        }
        const label = enhanced && name === '限制性策略伤害' ? '末路见行伤害' : name;
        for (const [id, hits] of rows[actor.name][label]) emit(actor, label, id, hits);
        if (actor === carlotta && ['变奏技能伤害', '示我璀璨伤害', '末路见行伤害', '共鸣解放伤害'].includes(label)) marked = true;
      }
    }
    // Reference lines contain grouped status entries, not timestamped applications.
    for (const group of i ? axis.effects.slice(i * 2 - 1, i * 2 + 1) : axis.effects.slice(0, 1)) {
      const [status, burst] = group;
      assert.equal(status.layers, 10);
      const extra = burst ? { 1: 50, 5: 212.6 }[burst.layers] : 0;
      emit(buling, '电磁效应', null, status.hits, { formula: 'effect', type: 4, element: 3,
        percent: 415.85 + extra, note: '工具箱 effect-data.ts，工程电磁与爆发层数' });
    }
    // The opening has a second Carlotta intro after her first crystal spend.
    assert.deepEqual([shots, intros, crystals, essence], [4, 2, 0, i === 0 ? 60 : 30]);
    ledger.push({ turn: turn.id, shots, intros, crystals, essence });
  }
  assert.equal(actions, 131);
  const { 物理: physical, ...elemental } = axis.enemy.resistances;
  const result = createSnapshot({ provenance: { gameData }, characters, entries, effects, turns,
    enemies: [{ id: 'boss', level: axis.enemy.level, resistance: { physical, ...elemental },
      dmgReduction: axis.enemy.dmgReduction, tuneCoefficient: BOSS_TUNE_COEFFICIENT }] });
  assert.ok(result.ok, JSON.stringify(result.issues.slice(0, 3)));
  const report = settle(result.snapshot);
  assert.ok(!report.blocked && !report.totals.skipped && report.reconciliation.matches, JSON.stringify(report.issues.slice(0, 4)));
  const restored = deserializeSnapshot(serializeSnapshot(result.snapshot));
  assert.ok(restored.ok);
  assert.deepEqual(settle(restored.snapshot).entries.map(x => x.total), report.entries.map(x => x.total));
  const sum = filter => entries.reduce((v, e, i) => v + (filter(e) ? report.entries[i].total.expected : 0), 0);
  const total = sum(() => true);
  return { total, dps: total / axis.timings.at(-1), ledger,
    turns: report.turns.map(t => t.summary.expected),
    ...Object.fromEntries(characters.map(c => [c.name, sum(e => e.ownerId === c.id)])),
    status: sum(e => e.formula === 'effect'), execution: sum(e => e.formula === 'tune'),
    death: sum(e => e.label === '死兆伤害'), finale: sum(e => e.label === '致死以终伤害') };
}

const base = run(), swapped = run({ swap: true }), enhanced = run({ enhanced: true });
const both = run({ enhanced: true, swap: true }), overlap = run({ overlap: true });
const late = run({ late: true }), cutoff = run({ lastOutro: false });
assert.equal(new Set(base.turns.slice(1)).size, 1);
assert.equal(base.execution, 4 * 62688);
assert.equal(base.status, 177074);
assert.deepEqual(base.turns.map(Math.round), [878617, 1073438, 1073438, 1073438, 1073438]);
assert.ok(swapped.total > base.total && both.total > enhanced.total);
assert.ok(enhanced.total > base.total && overlap.total > base.total);
assert.ok(late.finale < base.finale && late.death === base.death);
assert.deepEqual(cutoff.turns.slice(0, 4), base.turns.slice(0, 4));
assert.ok(cutoff.turns[4] < base.turns[4]);
for (const other of [swapped, enhanced, both, overlap, late, cutoff]) {
  assert.equal(other.桃祈, base.桃祈);
  assert.equal(other.卜灵, base.卜灵);
  assert.equal(other.execution, base.execution);
  assert.equal(other.status, base.status);
}
console.log(base.ledger);
console.table(Object.entries({ base, swapped, enhanced, both, overlap, late, cutoff }).map(
  ([scenario, { turns, ledger, ...summary }]) => ({ scenario, first: turns[0], repeat: turns[1], ...summary }),
));
