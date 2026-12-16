// Pin the input, including untranslated indexes. Only the reviewed `rules` column can emit definitions.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { matchMoveTree, parseMoveTree } from '../../src/shared/combat/moves.ts';
import { supportedOperation, mechanismEvidenceValues } from '../../src/shared/combat/mechanics.ts';
import { DAMAGE_TYPES, DAMAGE_TYPE_BY_ID, ELEMENT_BY_ID } from '../../src/shared/combat/units.ts';
import { SUPPORTED_EFFECT_KINDS } from '../../src/shared/combat/contracts.ts';
import templates from '../../src/host/combat/templates.generated.json' with { type: 'json' };
import review from './mechanism-review.json' with { type: 'json' };

const [cache, ...flags] = process.argv.slice(2);
assert(cache && !cache.startsWith('--'), 'node tools/combat-panel/mechanisms.mjs <cache> [--fetch] [--write]');
const version = '3.8';
const lang = 'zh';
assert.equal(templates.version, version);
const base = `https://static.nanoka.cc/ww/${version}`;
const generated = new URL('../../src/host/combat/mechanisms.generated.json', import.meta.url);
const units = new Map();
const moves = new Map();
const echoMoves = new Map();
const errors = [];
mkdirSync(cache, { recursive: true });
async function load(key, path) {
  const file = join(cache, `${key}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  assert(flags.includes('--fetch'), `Missing ${file}`);
  const response = await fetch(`${base}/${path}.json`);
  assert(response.ok, `${path}: HTTP ${response.status}`);
  const data = await response.json();
  writeFileSync(file, JSON.stringify(data));
  return data;
}
function record(key, name, node, label) {
  const text = (node?.desc ?? '').replace(/<[^>]+>/g, '').trim();
  const param = node?.param ?? [];
  const hash = createHash('sha256')
    .update(JSON.stringify([text, param]))
    .digest('hex')
    .slice(0, 20);
  if (review[key]?.hash !== hash) errors.push(`${key}: changed or unreviewed (${hash})`);
  units.set(key, { name, label, text, param, hash, bindings: [] });
}
for (const { id } of templates.characters) {
  const c = await load(`char-${id}`, `${lang}/character/${id}`);
  assert.equal(c.id, id);
  const tree = matchMoveTree(parseMoveTree(c, c));
  const damage = {};
  for (const [key, node] of Object.entries(c.skill_trees)) {
    const skill = node.skill;
    if (!skill?.desc || skill.type === undefined) continue;
    record(`skill:${id}:skill_trees.${key}`, c.name, skill, skill.name);
    for (const [hitId, hit] of Object.entries(skill.damage ?? {})) {
      const { element, type, related_property, rate_lv } = hit;
      damage[hitId] = { key, element, type, related_property, rate_lv };
    }
  }
  const rows = tree.rows
    .filter(row => row.kind === 'damage')
    .map(row => ({ node: row.nodeKey, label: row.label, segments: row.segments.map(segment => segment.candidates) }));
  moves.set(id, {
    damage,
    rows,
    variants: tree.entries?.filter(hit => hit.orphanKind === 'scaled' || hit.orphanKind === 'offset'),
  });
  for (const [key, chain] of Object.entries(c.chains))
    if (chain?.desc) record(`chain:${id}:chains.${key}`, c.name, chain, chain.name);
}
for (const kind of ['weapon', 'echo']) {
  const ids = Object.keys(await load(`${kind}-index`, kind));
  for (let i = 0; i < ids.length; i += 8) {
    const chunk = ids.slice(i, i + 8);
    const items = await Promise.all(chunk.map(id => load(`${kind}-${id}`, `${lang}/${kind}/${id}`)));
    for (const [j, item] of items.entries()) {
      assert.equal(String(item.id), chunk[j]);
      if (kind === 'weapon')
        record(`weapon:${item.id}:effect`, item.name, { desc: item.effect, param: item.param }, item.effect_name);
      else {
        record(`echo:${item.id}:skill`, item.name, item.skill, item.skill?.name);
        const damage = {};
        for (const [hitId, hit] of Object.entries(item.skill?.damage ?? {})) {
          const { element, type, related_property, rate_lv } = hit;
          damage[hitId] = { element, type, related_property, rate_lv };
        }
        echoMoves.set(Number(item.id), { damage });
      }
    }
  }
}
for (const [id, set] of Object.entries(await load('sonata', `${lang}/sonata`))) {
  for (const [count, node] of Object.entries(set.set))
    if (node.desc) record(`sonata:${id}:${count}`, set.name, node, `${count}件套`);
}
for (const key of Object.keys(review)) if (!units.has(key)) errors.push(`Missing source ${key}`);
const indexFile = join(cache, 'mechanism-index.json');
function saveIndex() {
  writeFileSync(
    indexFile,
    JSON.stringify({ version, lang, units: Object.fromEntries(units), characters: Object.fromEntries(moves), errors }),
  );
  if (errors.length) throw Error(errors.join('\n'));
}
if (errors.length) saveIndex();
const numeric = text => {
  assert(/^\d+(?:\.\d+)?%?$/.test(text), `invalid number ${text}`);
  return parseFloat(text);
};
function compile(key, spec) {
  const unit = units.get(key);
  const [kind, rawId, field] = key.split(':');
  const owner = Number(rawId);
  const character = kind === 'chain' || kind === 'skill';
  const ref = `${character ? 'character' : kind}/${owner}`;
  const tier = Number(field.split('.').at(-1));
  const source = character ? field : kind === 'sonata' ? `${ref}.set.${field}` : `${ref}.${field}`;
  const prefix = character
    ? `character.${owner}.${kind === 'chain' ? 'chain' : 'inherent'}${tier}`
    : `${kind}.${owner}${kind === 'sonata' ? `.piece${tier}` : ''}`;
  const id = `${prefix}.${spec.tag}`;
  const scope = {};
  if (spec.target === 'team') scope.team = true;
  if (spec.target === 'next' || spec.target === 'selected') scope.selectedTargets = true;
  if (spec.target === 'next') scope.nextCharacter = true;
  if (spec.types) scope.damageTypes = spec.types;
  if (spec.element) scope.elements = [spec.element];
  if (spec.rows || spec.damageIds) {
    const ids = new Set();
    if (spec.rows) {
      assert(spec.rows.length, 'Empty row filter');
      for (const label of spec.rows) {
        const rows = moves.get(owner).rows.filter(r => label === r.label || label === `${r.node}:${r.label}`);
        assert.equal(rows.length, 1, `Unresolved move ${label}`);
        for (const segment of rows[0].segments) {
          assert(segment.length, `No matching curve ${label}`);
          for (const hit of segment) ids.add(hit);
        }
      }
    }
    for (const hit of spec.damageIds ?? []) ids.add(hit);
    scope.damageIds = [...ids];
  }
  const notes = new Map();
  function slotValues(slot) {
    const values =
      kind === 'echo' ? unit.param.map(row => row[slot]) : kind === 'weapon' ? unit.param[slot] : [unit.param[slot]];
    assert(values?.length && (kind !== 'weapon' || values.length === 5), `Missing rank at param[${slot}]`);
    assert(unit.text.includes(`{${slot}}`) || unit.text.includes(values[0]), `Missing placeholder ${slot}`);
    notes.set(slot, [...new Set(values)].join('/'));
    return values;
  }
  function fixed(slot) {
    if (slot !== null && typeof slot === 'object' && 'literal' in slot) {
      assert(Number.isFinite(slot.literal), 'Literal must be a finite number');
      return slot.literal;
    }
    if (typeof slot === 'string') {
      const n = parseFloat(slot);
      const literal = slot.endsWith('s') ? `${n}秒` : slot.endsWith('x') ? `${n}层` : slot;
      if (spec.capParam !== undefined && slot === spec.stacks) {
        const maximum = n * fixed(Object.values(spec.effects)[0]);
        const cap = fixed(spec.capParam);
        if (spec.limitSource) assert(maximum <= cap, 'Stack limit exceeds effect cap');
        else assert.equal(maximum, cap);
      } else
        assert(
          unit.text.includes(literal) ||
            (spec.limitSource && slot === spec.stacks) ||
            (unit.text.includes('四层') && n === 4),
          `Missing literal ${slot}`,
        );
      return n;
    }
    const values = slotValues(slot);
    assert.equal(new Set(values).size, 1, `Nonconstant parameter ${slot}`);
    return numeric(values[0]);
  }
  const parameters = [];
  if (spec.stacks !== undefined) {
    const max = fixed(spec.stacks);
    if (spec.limitSource) {
      const limit = units.get(spec.limitSource);
      if (spec.limitParam === undefined) assert(limit.text.includes(`上限${max}层`));
      else assert.equal(max, numeric(limit.param[spec.limitParam]));
    }
    assert(Number.isInteger(max) && max > 0);
    parameters.push({
      id: 'stacks',
      sharedKey: spec.sharedKey,
      name: `${unit.name}${spec.title}层数`,
      aliases: ['层数'],
      unit: 'count',
      min: 0,
      max,
      integer: true,
      default: spec.defaultStacks ?? 1,
      source: 'player',
      description: `声明实际生效层数，最多 ${max} 层。`,
    });
  }
  if (spec.regen) {
    assert(!parameters.length && kind !== 'weapon');
    parameters.push({
      id: 'energyRegen',
      name: `${unit.name}共鸣效率`,
      aliases: ['共鸣效率'],
      unit: 'percent',
      min: 0,
      max: 300,
      default: 100,
      source: 'player',
      description: '声明触发时的共鸣效率百分比。',
    });
  }
  if (spec.linearParameter) {
    const p = spec.linearParameter;
    assert(!parameters.some(item => item.id === p.id), `Duplicate parameter ${p.id}`);
    parameters.push({
      id: p.id,
      name: p.name,
      aliases: p.aliases ?? [],
      unit: p.unit,
      min: p.min,
      max: p.max,
      ...(p.integer === undefined ? {} : { integer: p.integer }),
      default: p.default,
      source: 'player',
      description: p.description,
    });
  }
  const operations = Object.entries(spec.effects).map(([target, slot]) => {
    const stack = spec.stacks === undefined ? {} : { parameter: 'stacks' };
    if (typeof slot === 'number') {
      const values = slotValues(slot);
      const points = target === 'breakBonus';
      assert(
        values.every(
          value =>
            value.endsWith('%') || unit.text.includes(`{${slot}}%`) || (points && unit.text.includes(`{${slot}}点`)),
        ),
        `Unit mismatch param[${slot}]`,
      );
    }
    let amount;
    if (kind === 'weapon') amount = { formula: 'weaponRank', values: slotValues(slot).map(numeric), ...stack };
    else if (spec.linear && spec.linear[target]) {
      assert(spec.linearParameter, 'linear formula needs linearParameter');
      const [offset, perUnit, cap] = spec.linear[target];
      amount = {
        formula: 'linearCap',
        parameter: spec.linearParameter.id,
        offset: fixed(offset),
        perUnit: fixed(perUnit),
        cap: fixed(cap),
      };
    } else if (spec.regen) {
      const [offset, step, cap] = spec.regen.map(fixed);
      assert.equal(step, 1);
      amount = { formula: 'linearCap', parameter: 'energyRegen', offset, perUnit: fixed(slot), cap };
    } else if (spec.stacks !== undefined) amount = { formula: 'perStack', perStack: fixed(slot), ...stack };
    else amount = { formula: 'constant', value: fixed(slot) };
    const op = SUPPORTED_EFFECT_KINDS.includes(target)
      ? { id: target, kind: 'damageEffect', effectKind: target, amount }
      : { id: target, kind: 'statModifier', stat: target, amount };
    assert(supportedOperation(op).ok, `Invalid operation ${target}`);
    return op;
  });
  const duration = spec.duration === undefined ? undefined : fixed(spec.duration);
  const trigger = spec.condition ?? (spec.trigger ? `${kind}:${owner}:${spec.trigger}` : id);
  const evidenceIds = [...(scope.damageIds ?? []), ...(spec.variant ? [spec.variant] : [])];
  const title = character ? `${unit.name}${kind === 'chain' ? `${tier}链` : unit.label}` : unit.name;
  const rule = {
    id,
    version: spec.version ?? '1.0.0',
    name: title + spec.title,
    aliases: [unit.name, unit.label, spec.alias].filter(Boolean),
    kind: character ? (kind === 'chain' ? 'resonance-chain' : 'inherent-skill') : kind,
    characterIds: character ? [owner] : (spec.owners ?? []),
    characterNames: character ? [unit.name] : [],
    ...(kind === 'chain' && { requiresChain: tier }),
    ...(!character && { equipment: { kind, id: owner, ...(kind === 'sonata' && { pieces: tier }) } }),
    ...(!spec.always && { requiresConditions: [trigger] }),
    ...(duration && { timing: { durationSeconds: duration, ...(spec.eventBehavior && { trigger }) } }),
    eventBehavior: spec.eventBehavior,
    scope,
    entrySelection: spec.selection,
    parameters,
    operations,
    family: id,
    source: { kind: 'nanoka', version, lang, ref },
    evidence: {
      quote: unit.text,
      refs: [
        source,
        ...(spec.limitSource ? [spec.limitSource.split(':')[2]] : []),
        ...evidenceIds.map(hit => `skill.damage/${hit}`),
      ],
      version,
      lang,
    },
    assumptions: [
      !spec.eventBehavior && (spec.always
        ? '仅计所列条款，确认解锁及适用范围后生效。'
        : '仅计所列条款，需声明触发和实际覆盖，切人、互斥、消耗与刷新按原文确认。'),
      spec.assumption,
    ].filter(Boolean),
    verification: 'verified',
    notes: [...notes].map(([i, v]) => `{${i}}=${v}`).join('，'),
  };
  return rule;
}
const additions = [];
for (const [key, decision] of Object.entries(review)) {
  for (const spec of decision.rules ?? []) {
    try {
      additions.push(compile(key, spec));
    } catch (e) {
      errors.push(`${key}.${spec.tag}: ${e.message}`);
    }
  }
}
if (errors.length) saveIndex();
const json = `[\n${additions.map(r => `  ${JSON.stringify(r)}`).join(',\n')}\n]\n`;
if (!flags.includes('--write'))
  assert(readFileSync(generated, 'utf8').replaceAll('\r\n', '\n') === json, 'Generated catalog is stale');
const { BUILTIN_MECHANISMS } = await import('../../src/host/combat/mechanism-catalog.ts');
const { inspectMechanismPlan, emptyMechanismPlan } = await import('../../src/host/combat/mechanisms.ts');
const rules = [...BUILTIN_MECHANISMS, ...additions];
for (const issue of inspectMechanismPlan({ ...emptyMechanismPlan(), definitions: rules }, 'catalog'))
  errors.push(`${issue.path}: ${issue.detail}`);
const seen = new Set();
const normalize = text => text.replace(/[\s·，。、；：【】「」“”]/g, '');
for (const rule of rules) {
  try {
    assert(!seen.has(rule.id), 'Duplicate id');
    seen.add(rule.id);
    assert(
      rule.source.version === version &&
        rule.source.lang === lang &&
        rule.evidence.version === version &&
        rule.evidence.lang === lang,
      'Wrong source version',
    );
    assert(rule.scope.damageTypes?.every(t => DAMAGE_TYPES.includes(t)) ?? true, 'Invalid damage type');
    for (const op of rule.operations) {
      assert(supportedOperation(op).ok, `Unsupported operation ${op.id}`);
      if (op.amount?.parameter)
        assert(
          rule.parameters.some(p => p.id === op.amount.parameter),
          'Unbound parameter',
        );
      if (op.kind === 'statModifier')
        assert(
          !rule.scope.damageIds && !rule.scope.damageTypes && !rule.scope.elements && !rule.entrySelection,
          'Scoped stat would apply globally',
        );
    }
    for (const p of rule.parameters) assert(p.min <= p.default && p.default <= p.max, `Invalid default ${p.id}`);
    const eq = rule.equipment;
    for (const id of eq ? [eq.id] : rule.characterIds) {
      const keys = eq
        ? [`${eq.kind}:${id}:${eq.pieces ?? (eq.kind === 'weapon' ? 'effect' : 'skill')}`]
        : rule.evidence.refs.flatMap(ref => {
            const path = /^(chains|skill_trees)\.(\d+)/.exec(ref);
            return path ? [`${path[1] === 'chains' ? 'chain' : 'skill'}:${id}:${path[0]}`] : [];
          });
      const quote = rule.evidence.quote.replace(
        /\{(\d+)\}/g,
        (v, i) => mechanismEvidenceValues(rule)[i]?.replace(/秒$/, '') ?? v,
      );
      const key = keys.find(k =>
        [rule.evidence.quote, quote].some(text => normalize(units.get(k)?.text ?? '').includes(normalize(text))),
      );
      assert(key, `Quote mismatch ${keys.join(',')}`);
      const u = units.get(key);
      if (!eq && rule.kind === 'resonance-chain') assert.equal(key, `chain:${id}:chains.${rule.requiresChain}`);
      const ids = rule.scope.damageIds ?? [];
      assert.equal(ids.length, new Set(ids).size, 'Duplicate damage ID');
      const multiplierRefs = rule.evidence.refs.filter(r => r.startsWith('skill.damage/'));
      if (rule.operations.some(op => op.effectKind === 'multiplierAdd') && multiplierRefs.length === 2) {
        const [baseId, variantId] = multiplierRefs.map(r => r.split('/')[1]);
        assert.deepEqual(ids, [baseId]);
        const { damage } = moves.get(id);
        const base = damage[baseId],
          variant = damage[variantId];
        const delta = rule.operations.find(op => op.effectKind === 'multiplierAdd').amount.value * 100;
        assert.equal(base.key, variant.key);
        assert.equal(base.type, variant.type);
        assert.equal(base.element, variant.element);
        assert.equal(base.related_property, variant.related_property);
        assert.deepEqual(
          variant.rate_lv,
          base.rate_lv.map(value => value + delta),
        );
      }
      for (const d of ids) {
        let hit;
        if (eq?.kind === 'echo') {
          const table = echoMoves.get(id);
          assert(table, `Missing echo table ${id}`);
          hit = table.damage[d];
          assert(hit?.rate_lv?.length >= 1 && hit.rate_lv.some(n => n > 0), `Missing curve ${d}`);
        } else {
          const tree = moves.get(id);
          hit = tree?.damage[d];
          assert(hit?.rate_lv?.length >= 10 && hit.rate_lv.some(n => n > 0), `Missing curve ${d}`);
          assert(DAMAGE_TYPE_BY_ID[hit.type] && ELEMENT_BY_ID[hit.element], `Unsupported hit ${d}`);
          assert(tree.rows.some(r => r.segments.some(seg => seg.includes(d))), `No base move ${d}`);
        }
        if (rule.scope.damageTypes)
          assert(rule.scope.damageTypes.includes(DAMAGE_TYPE_BY_ID[hit.type]), `Wrong damage type ${d}`);
        if (rule.scope.elements)
          assert(ELEMENT_BY_ID[hit.element] && rule.scope.elements.includes(ELEMENT_BY_ID[hit.element]), `Wrong element ${d}`);
      }
      u.bindings.push({
        id: rule.id,
        version: rule.version,
        status: rule.verification,
        scope: rule.scope,
        conditions: rule.requiresConditions,
        timing: rule.timing,
        selection: rule.entrySelection,
        parameters: rule.parameters,
        operations: rule.operations,
        refs: rule.evidence.refs,
      });
    }
  } catch (e) {
    errors.push(`${rule.id}: ${e.message}`);
  }
}
for (const [key, unit] of units) {
  unit.proposal = review[key].proposal;
  unit.summary = review[key].summary;
  unit.status = unit.bindings.some(r => r.status === 'verified') ? 'verified' : unit.proposal;
  const state = review[key].actionState;
  if (state) {
    assert(state.covered?.trim() && state.limit?.trim(), `${key}: missing action coverage or limit`);
    if (state.resolvesState) assert.equal(unit.status, 'needs_state', `${key}: stale state resolution`);
    unit.actionState = state;
  }
}
saveIndex();
if (flags.includes('--write')) writeFileSync(generated, json);
console.log(
  `Nanoka ${version} ${lang}: ${units.size} sources, ${moves.size} characters, ${seen.size} rules (${additions.length} generated)`,
);
for (const kind of ['chain', 'skill', 'weapon', 'sonata', 'echo']) {
  const group = [...units].filter(([k]) => k.startsWith(`${kind}:`)).map(([, u]) => u);
  console.log(
    kind,
    group.length,
    'sources,',
    group.filter(u => u.status === 'verified').length,
    'with verified clauses,',
    group.flatMap(u => u.bindings).filter(b => b.status === 'verified').length,
    'bindings',
  );
}
