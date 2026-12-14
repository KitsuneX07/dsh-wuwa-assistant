// Build the five-segment plan from the AFYG export fixture. Segments follow the project's ref lines
// (28/25/25/25/17 s, 120 s total). Multiplicity comes from `*N` in the ratio string or the row's own
// `hits`; the two never co-occur in this export, so a part is never counted twice.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { damageEntryFromNanoka } from '../../src/host/combat/adapters.ts';
import { settle } from '../../src/host/combat/index.ts';
import { createSnapshot, serializeSnapshot } from '../../src/host/combat/snapshot.ts';
import { templateCharacter, templates } from '../../src/host/combat/templates.ts';
import { BOSS_TUNE_COEFFICIENT, COMBAT_PLAN_SCHEMA, COMBAT_PLAN_VERSION } from '../../src/shared/combat/contracts.ts';
import { ELEMENTS, ELEMENT_ID } from '../../src/shared/combat/units.ts';
import project from './fixtures/afyg-xinsuoli.json' with { type: 'json' };

const { values } = parseArgs({ options: { freeze: { type: 'boolean' } } });
// Same-value rows are told apart by the workshop's row-level damage type, so building needs network.
const fixture = new URL('./fixtures/xinsuoli-plan.json', import.meta.url);
const GAME = { kind: 'nanoka', version: '3.8', lang: 'zh' };
const SEGMENTS = [28, 25, 25, 25, 17];
const ROLES = ['opener', 'cycle', 'cycle', 'cycle', 'finisher'];
const TYPE_ID = {
  普攻伤害: 0,
  重击伤害: 1,
  共鸣解放伤害: 2,
  变奏技能伤害: 3,
  共鸣技能伤害: 4,
  声骸技能伤害: 5,
  延奏技能伤害: 7,
};

const characters = project.current.team.map(slot => slot.character);
const recipes = characters.map(name => [...templates.values()].find(item => item.name === name));
const refLines = new Map(project.timeline.refLines.map(line => [line.id, line]));
const boundaries = project.timeline.timings.map(timing => refLines.get(timing.refLineId).pos);
assert.equal(boundaries.length, 5);
assert.deepEqual(
  boundaries,
  boundaries.toSorted((left, right) => left - right),
);
assert.deepEqual(
  project.timeline.timings.map((timing, index, all) => timing.seconds - (all[index - 1]?.seconds ?? 0)),
  SEGMENTS,
);

const segmentOf = block => {
  const op = project.timeline.opBlocks.find(item => item.id === block.sourceId);
  assert.ok(op, block.id);
  const index = boundaries.findIndex(pos => op.pos <= pos);
  return index < 0 ? 4 : index;
};

const parts = ratio =>
  ratio
    .replace(/生命$/, '')
    .split('+')
    .map(text => {
      const [value, count] = text.split('*');
      return {
        value: Math.round(Number(value.replace('%', '')) * 100),
        count: count === undefined ? 1 : Number(count),
      };
    });

// Row-level damage type from the workshop, used only to break same-value ties.
const rowType = new Map();
{
  for (const name of characters) {
    const url = `https://wuwa-afyg-share.200503.xyz/api/game/info/character/${encodeURIComponent(name)}`;
    const { info } = await (await fetch(url, { signal: AbortSignal.timeout(15000) })).json();
    for (const skill of info.skills)
      skill.values.forEach((value, index) => {
        const type = skill.damageTypes?.[index]?.[0];
        if (type !== undefined) rowType.set(`${name}|${skill.type}|${value[0]}`, TYPE_ID[type]);
      });
  }
}

const manual = (hit, id, part, damageType) => ({
  id,
  ownerId: recipes[characters.indexOf(hit.character)].id,
  skill: { type: hit.skillType, name: hit.hitName, id: hit.skillType },
  formula: 'direct',
  element: ELEMENT_ID[hit.element],
  damageType,
  baseStat: 'atk',
  multiplier: { kind: 'manual', percent: part.value / 100 },
  hits: part.count * hit.hits,
  canCrit: true,
  source: { kind: 'manual', note: 'AFYG ratio without a Nanoka row', version: GAME.version, lang: GAME.lang },
});

const ambiguous = [];
const absent = [];
const excluded = [];
const strikes = [];
for (const block of project.timeline.damageBlocks) {
  block.skillHits.forEach((hit, row) => {
    if (hit.skillType === 'nd') return;
    const recipe = recipes[characters.indexOf(hit.character)];
    parts(hit.ratio).forEach((part, index) => {
      const id = `${block.id}-${row}-${index}`;
      if (hit.skillType === '声骸技能' || hit.skillType === '延奏技能')
        return strikes.push(manual(hit, id, part, hit.skillType === '延奏技能' ? 7 : 5));
      const skill = recipe.skills.find(item => item.type === hit.skillType);
      assert.ok(skill, `${hit.character} ${hit.skillType}`);
      const matches = skill.damage.filter(item => item.rate_lv[9] === part.value);
      const expected = rowType.get(`${hit.character}|${hit.skillType}|${hit.hitName}`);
      const typed = expected === undefined ? matches : matches.filter(item => item.type === expected);
      if (matches.length === 0) {
        // The workshop row carries a multiplier that Nanoka 3.8 does not have for this skill.
        assert.ok(!skill.damage.some(item => item.rate_lv[9] === part.value));
        absent.push({ hitName: hit.hitName, percent: part.value / 100 });
        const type = { 常态攻击: 0, 共鸣技能: 4, 共鸣解放: 2, 变奏技能: 3 }[hit.skillType] ?? 0;
        return strikes.push(manual(hit, id, part, expected ?? type));
      }
      // Rows sharing a value are interchangeable only when element and the full curve agree.
      assert.ok(typed.length > 0, `${hit.hitName} ${part.value} has ${matches.length} rows, none type ${expected}`);
      for (const item of typed) {
        assert.equal(item.element, ELEMENT_ID[hit.element], `${hit.hitName} ${part.value} element`);
        assert.deepEqual(item.rate_lv, typed[0].rate_lv, `${hit.hitName} ${part.value} curve`);
      }
      const chosen = typed.toSorted((left, right) => Number(left.id) - Number(right.id))[0];
      if (matches.length > 1)
        ambiguous.push({
          hitName: hit.hitName,
          value: part.value,
          ids: matches.map(item => item.id),
          chosen: chosen.id,
        });
      const adapted = damageEntryFromNanoka(chosen, {
        id,
        ownerId: recipe.id,
        turnId: 'segment',
        skill: { type: hit.skillType, name: skill.name, id: chosen.id },
        skillLevel: 10,
        hits: part.count * hit.hits,
        canCrit: true,
        gameData: GAME,
        echoSkill: false,
      });
      assert.ok(adapted.value, JSON.stringify(adapted.issues));
      const { turnId, label, enemyId, triggeredBy, requires, ...rest } = adapted.value;
      strikes.push(rest);
    });
  });
}
for (const block of project.timeline.damageBlocks)
  for (const [index, entry] of block.nonDirectEntries.entries()) {
    if (entry.category !== '处决') {
      excluded.push(`${block.id} ${entry.name} (${entry.category})`);
      continue;
    }
    const slot = characters.indexOf(entry.responders[0]);
    assert.ok(slot >= 0, `unknown tune responder ${entry.responders[0]}`);
    // AFYG scores 谐度破坏 as 1600% of the enemy's 偏谐系数; the kernel derives the same default.
    strikes.push({
      id: `${block.id}-nd${index}`,
      ownerId: recipes[slot].id,
      skill: { type: '谐度破坏', name: '谐度破坏', id: '谐度破坏' },
      formula: 'tune',
      element: 0,
      damageType: 0,
      baseStat: 'atk',
      multiplier: { kind: 'manual', percent: 1600 },
      hits: 1,
      canCrit: false,
      source: { kind: 'manual', note: 'AFYG tune break (1600% of 偏谐系数)', version: GAME.version, lang: GAME.lang },
    });
  }

const ranked = project.timeline.opBlocks.toSorted((left, right) => left.pos - right.pos);
const rounds = SEGMENTS.map((seconds, index) => {
  const steps = [];
  for (const block of project.timeline.damageBlocks) {
    if (segmentOf(block) !== index) continue;
    const own = strikes.filter(hit => hit.id.startsWith(`${block.id}-`));
    if (own.length === 0) continue;
    steps.push({
      id: `seg${index + 1}-${block.id}`,
      kind: 'combo',
      label: block.skillHits[0]?.hitName ?? block.id,
      hits: own,
    });
  }
  return {
    id: `seg${index + 1}`,
    label: `第${index + 1}段 ${SEGMENTS.slice(0, index).reduce((sum, value) => sum + value, 0)}–${SEGMENTS.slice(0, index + 1).reduce((sum, value) => sum + value, 0)}s`,
    role: ROLES[index],
    steps,
    durationSeconds: seconds,
    durationSource: 'stated',
  };
});
assert.equal(
  rounds.reduce((sum, round) => sum + round.durationSeconds, 0),
  120,
);
assert.equal(new Set(strikes.map(hit => hit.id)).size, strikes.length);

const enemy = {
  id: 'enemy',
  label: `level ${project.enemy.level}`,
  tuneCoefficient: BOSS_TUNE_COEFFICIENT,
  level: project.enemy.level,
  resistance: Object.fromEntries([...ELEMENTS, 'physical'].map(name => [name, project.enemy.resistances[name === 'physical' ? '物理' : name] ?? 0])),
};
const built = createSnapshot({
  provenance: { gameData: GAME, personal: null },
  characters: recipes.map(templateCharacter),
  enemies: [enemy],
  turns: [],
  conditions: [],
  plan: {
    id: 'xinsuoli-4r5z',
    schema: COMBAT_PLAN_SCHEMA,
    version: COMBAT_PLAN_VERSION,
    mode: 'steps',
    team: recipes.map((recipe, index) => ({ id: `slot-${index + 1}`, characterId: recipe.id, label: recipe.name })),
    enemyIds: [enemy.id],
    stageConditions: [],
    assumptions: [
      { id: 'segments', text: '五段按工程参考线 28/25/25/25/17 秒划分，合计 120 秒，来自工程分析时间点。' },
      { id: 'multiplicity', text: '命中次数取自工程倍率串的 *N 或该行 hits；本工程两者从未同时出现。' },
      { id: 'order', text: `操作顺序按伤害块所属操作的位置排序，共 ${ranked.length} 个操作块。` },
      {
        id: 'absent',
        text: `${absent.map(item => `${item.hitName} ${item.percent}%`).join('、') || '无'} 在 Nanoka 3.8 无对应伤害行，按工坊倍率显式结算。`,
      },
      { id: 'excluded', text: `未纳入 ${excluded.length} 条非直伤条目：${excluded.join('；') || '无'}。` },
      { id: 'tune', text: '谐度破坏按敌人偏谐系数 1600% 结算，物理、命中 1 次、不可暴击，与 AFYG 口径一致。' },
    ],
    timing: { windowSeconds: 120, windowSource: 'stated' },
    templates: [],
    rounds,
    effects: [],
  },
});
assert.ok(built.ok, JSON.stringify(built.issues));
const snapshot = built.snapshot;
const report = settle(snapshot);
assert.ok(!report.blocked, JSON.stringify(report.issues));
assert.equal(report.reconciliation.matches, true);
assert.deepEqual(report.reconciliation.skippedEntries, []);
assert.equal(report.turns.length, 5);
assert.equal(report.entries.length, strikes.length);
const turnSum = report.turns.reduce((sum, turn) => sum + turn.summary.expected, 0);
assert.ok(Math.abs(report.totals.expected - turnSum) < 2.5, `${report.totals.expected} vs ${turnSum}`);
for (const turn of report.turns) assert.ok(turn.summary.expected > 0, turn.label);
assert.equal(report.totals.expected, report.reconciliation.globalExpected);

console.log({
  hits: strikes.length,
  excluded,
  absent,
  ambiguous: ambiguous.length,
  ambiguousSample: ambiguous.slice(0, 3),
  segments: report.turns.map(turn => [turn.label, Math.round(turn.summary.expected)]),
  total: Math.round(report.totals.expected * 100) / 100,
  dps: Math.round(report.totals.expected / 120),
});
const text = serializeSnapshot(snapshot);
const strip = value => {
  const copy = JSON.parse(value);
  delete copy.provenance.generatedAt;
  return JSON.stringify(copy);
};
if (values.freeze) writeFileSync(fixture, `${text}\n`);
else assert.equal(strip(text), strip(readFileSync(fixture, 'utf8')), 'plan differs from the frozen fixture');
