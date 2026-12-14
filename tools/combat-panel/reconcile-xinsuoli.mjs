// Per-entry panel reconciliation against AFYG (心 / 锁暝 / 莉莉, five-round plan).
//
// ── Caliber ───────────────────────────────────────────────────────────────────────────────────────
// AFYG's damage reads one panel per entry: the **folded** panel its own core builds, i.e. the
// compiled per-entry buffs have already written into `panel.zones.bonusDmg` and friends.
//   - `resolveEntry(...).panel` is the pre-fold representation and must never be used for a
//     difference (a bonus of 335.7% one side, 77.2% the other).
//   - `computeWithCore(...).result.damages[i].panel` / `.target` are the objects the expected value
//     is literally computed from (`compute.ts: baseValueOf` + `evaluateFormula`), so they are the
//     reference here.
//   - The per-entry buff set is looked up by damage-entry id (`compute.ts: entryCandidateBuffs`,
//     `damageEntryBuffSetIds[entry.id]`). The fixture carries one binding per hit (186 bindings →
//     355 entries), so bindings must be keyed by the entry ids, not by `${block}-${label}`.
//     Reference 2 below keeps the legacy keying to explain the 1.0361 lineage.
//
// The kernel never gets AFYG's panel handed in: it reads the frozen build (`build.stats`/`.bases`)
// plus the effects a snapshot declared. So the difference between the two panels is converted into
// one kernel effect per primitive (`deltasOf`, recon-core.mjs) and settled again. What is left after
// that transfer is a formula/rounding difference of the kernel itself, not a panel difference.
//
// ── Output ───────────────────────────────────────────────────────────────────────────────────────
//   ratio            baseline (plan as authored) vs AFYG, then after the primitive transfer;
//   by character     the same two ratios per character;
//   within 3%        per-entry buckets after the transfer;
//   coverage         per primitive: entries, delta range, its share of the total damage and the
//                    worst single entry (leave-one-out from the full transfer);
//   residual         what the transfer did not remove, by cause.
//
//   node tools/combat-panel/reconcile-xinsuoli.mjs --write
//                    also freeze the settled transfer as fixtures/xinsuoli-covered.json
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import {
  afygDamages,
  deltaEffects,
  deltasOf,
  kernelSide,
  loadAfyg,
  restorePlan,
  roundsByHit,
  planSnapshot,
  settlePlan,
} from './recon-core.mjs';
import { serializeSnapshot } from '../../src/host/combat/snapshot.ts';

const NEAR = 1e-6;
const ZONE_PAIRS = [
  ['deepen', 'amplify'],
  ['bonus', 'damageBonus'],
  ['vuln', 'vulnerability'],
  ['resist', 'resistance'],
  ['defense', 'defense'],
  ['tuneStrain', 'tuneStrain'],
  ['tuneBreak', 'tuneBreak'],
  ['unison', 'unison'],
  ['final', 'finalMultiplier'],
  ['special', 'specialMultiplier'],
];

const referenceAfyg = await loadAfyg();
const restored = restorePlan();
const idToRound = roundsByHit(restored);
const roundIds = restored.plan.rounds.map(round => round.id);
const settleWith = byRound =>
  settlePlan(
    restored,
    restored.plan.rounds.map(round => ({
      ...round,
      effects: [...(round.effects ?? []), ...(byRound.get(round.id) ?? [])],
    })),
  );

// ── the plan exactly as authored (no transfer) ───────────────────────────────────────────────────
const baseline = settleWith(new Map());
const baselineByHit = new Map();
for (const entry of baseline.entries) baselineByHit.set(entry.entryId.split('::').at(-1), entry);
const kernel = kernelSide(baseline, restored);

const sumsOf = (settled, compared) => {
  const perCharacter = new Map();
  let mine = 0;
  let theirs = 0;
  const rows = [];
  for (const item of compared) {
    const entry = settled.get(item.entry.id);
    assert.ok(entry, `entry ${item.entry.id} did not settle`);
    assert.equal(entry.hits, item.entry.hits, `hit count differs on ${item.entry.id}`);
    const mineHit = entry.perHit.expected * entry.hits;
    const theirsHit = item.damage.expected * item.entry.hits;
    mine += mineHit;
    theirs += theirsHit;
    const name = item.entry.character;
    const record = perCharacter.get(name) ?? { mine: 0, theirs: 0 };
    record.mine += mineHit;
    record.theirs += theirsHit;
    perCharacter.set(name, record);
    rows.push({ id: item.entry.id, character: name, hits: entry.hits, mine: mineHit, theirs: theirsHit });
  }
  const buckets = { 'within 3%': 0, '< 0.97': 0, '> 1.03': 0 };
  for (const row of rows) {
    const ratio = row.mine / row.theirs;
    if (ratio < 0.97) buckets['< 0.97'] += 1;
    else if (ratio > 1.03) buckets['> 1.03'] += 1;
    else buckets['within 3%'] += 1;
  }
  return {
    mine,
    theirs,
    ratio: mine / theirs,
    hits: rows.reduce((sum, row) => sum + row.hits, 0),
    buckets,
    perCharacter: Object.fromEntries(
      [...perCharacter].map(([name, value]) => [name, { ratio: value.mine / value.theirs }]),
    ),
    rows,
  };
};

const analyseReference = async ({ keyByEntry }) => {
  const { entries, damages } = await afygDamages(referenceAfyg.computeWithCore, { keyByEntry });
  const deltas = [];
  const compared = [];
  for (const entry of entries) {
    const ours = kernel.get(entry.id);
    const damage = damages.get(entry.id);
    assert.ok(ours && damage, entry.id);
    compared.push({ entry, ours, damage });
    for (const delta of deltasOf(ours, damage)) deltas.push({ entryId: entry.id, ...delta });
  }

  const fullByRound = deltaEffects(deltas, idToRound, roundIds);
  const transferred = settleWith(fullByRound);
  const transferredByHit = new Map();
  for (const entry of transferred.entries) transferredByHit.set(entry.entryId.split('::').at(-1), entry);

  const base = sumsOf(baselineByHit, compared);
  const full = sumsOf(transferredByHit, compared);

  const kinds = [...new Set(deltas.map(delta => delta.kind))].sort();
  const coverage = [];
  for (const kind of kinds) {
    const rows = deltas.filter(delta => delta.kind === kind);
    const without = sumsOf(settledOf(settleWith(deltaEffects(deltas, idToRound, roundIds, [kind]))), compared);
    const affected = new Set(rows.map(row => row.entryId));
    const lift = new Map();
    for (const item of compared) {
      const entry = transferredByHit.get(item.entry.id);
      const other = without.rows.find(row => row.id === item.entry.id);
      lift.set(item.entry.id, entry.perHit.expected * entry.hits - other.mine);
    }
    let covered = 0;
    let worst = { share: 0, id: '' };
    for (const [id, gap] of lift) {
      covered += gap;
      const item = compared.find(candidate => candidate.entry.id === id);
      const share = gap / (item.damage.expected * item.entry.hits);
      if (affected.has(id) && Math.abs(share) > Math.abs(worst.share)) worst = { share, id };
    }
    coverage.push({
      kind,
      unit: rows[0].unit,
      entries: affected.size,
      min: Math.min(...rows.map(row => row.value)),
      max: Math.max(...rows.map(row => row.value)),
      coveredShare: covered / base.theirs,
      worstShare: worst.share,
      worstId: worst.id,
    });
  }
  coverage.sort((left, right) => Math.abs(right.coveredShare) - Math.abs(left.coveredShare));

  const residual = new Map();
  const residualRows = [];
  for (const item of compared) {
    const entry = transferredByHit.get(item.entry.id);
    const mineHit = entry.perHit.expected * entry.hits;
    const theirsHit = item.damage.expected * item.entry.hits;
    const ratio = mineHit / theirsHit;
    const zoneGaps = [];
    for (const [theirId, ourId] of ZONE_PAIRS) {
      const theirValue = item.damage.multipliers.find(zone => zone.id === theirId)?.value;
      const ourValue = entry.zones[ourId];
      if (theirValue === undefined || ourValue === undefined) continue;
      if (Math.abs(ourValue - theirValue) > NEAR * Math.max(1, Math.abs(theirValue))) {
        zoneGaps.push({ zone: theirId, ours: ourValue, theirs: theirValue });
      }
    }
    const statTotal =
      item.entry.formula === 'direct' || item.entry.formula === 'triggered'
        ? item.damage.panel.total[entry.baseStat]
        : undefined;
    const baseGap = statTotal === undefined ? 0 : entry.baseValue - statTotal;
    const cause = zoneGaps.length > 0 ? 'formula' : Math.abs(baseGap) > NEAR ? 'panel-total-rounding' : 'expectation-rounding';
    const record = residual.get(cause) ?? { entries: 0, mine: 0, theirs: 0, worst: 1, worstId: '' };
    record.entries += 1;
    record.mine += mineHit;
    record.theirs += theirsHit;
    if (Math.abs(ratio - 1) > Math.abs(record.worst - 1)) {
      record.worst = ratio;
      record.worstId = item.entry.id;
    }
    residual.set(cause, record);
    residualRows.push({ id: item.entry.id, ratio, cause, baseGap, zoneGaps, element: item.entry.damageElement });
  }
  const residualTable = [...residual].map(([cause, record]) => ({
    cause,
    entries: record.entries,
    ratio: record.mine / record.theirs,
    share: (record.mine - record.theirs) / full.theirs,
    worst: record.worst,
    at: record.worstId,
  }));
  residualTable.sort((left, right) => Math.abs(right.share) - Math.abs(left.share));

  return { entries, compared, deltas, base, full, coverage, residualTable, residualRows };
};

function settledOf(report) {
  const byHit = new Map();
  for (const entry of report.entries) byHit.set(entry.entryId.split('::').at(-1), entry);
  return byHit;
}

// ── output helpers ───────────────────────────────────────────────────────────────────────────────
const pct = value => `${(value * 100).toFixed(4)}%`;
const num = value => value.toFixed(4);
const pad = (value, width) => String(value).padEnd(width);
const padStart = (value, width) => String(value).padStart(width, ' ');

function printReference(title, subtitle, result) {
  const lines = [`── ${title}`, ...subtitle.map(line => `   ${line}`), ''];
  lines.push(
    `  baseline (plan as authored)   ${num(result.base.ratio).padStart(9)}   ${Math.round(
      result.base.mine,
    )} / ${Math.round(result.base.theirs)}`,
  );
  lines.push(
    `  after primitive transfer     ${num(result.full.ratio).padStart(9)}   ${Math.round(
      result.full.mine,
    )} / ${Math.round(result.full.theirs)}`,
  );
  lines.push('');
  lines.push('  by character        baseline   transferred');
  for (const name of Object.keys(result.base.perCharacter))
    lines.push(
      `    ${pad(name, 8)}          ${padStart(num(result.base.perCharacter[name].ratio), 8)}   ${padStart(
        num(result.full.perCharacter[name].ratio),
        8,
      )}`,
    );
  lines.push('');
  lines.push(
    `  within 3%: ${result.full.buckets['within 3%']}   < 0.97: ${result.full.buckets['< 0.97']}   > 1.03: ${
      result.full.buckets['> 1.03']
    }   (baseline: ${result.base.buckets['within 3%']} / ${result.base.buckets['< 0.97']} / ${
      result.base.buckets['> 1.03']
    })`,
  );
  lines.push('');
  lines.push('  coverage — baseline gap per primitive (leave-one-out from the full transfer)');
  lines.push(
    `    ${pad('kind', 30)}${pad('unit', 8)}${padStart('entries', 8)}${padStart('min', 11)}${padStart(
      'max',
      11,
    )}${padStart('share', 11)}${padStart('worst', 9)}  entry`,
  );
  for (const row of result.coverage)
    lines.push(
      `    ${pad(row.kind, 30)}${pad(row.unit, 8)}${padStart(row.entries, 8)}${padStart(
        row.min.toFixed(2),
        11,
      )}${padStart(row.max.toFixed(2), 11)}${padStart(pct(row.coveredShare), 11)}${padStart(
        pct(row.worstShare),
        9,
      )}  ${row.worstId}`,
    );
  lines.push('');
  lines.push('  residual after transfer');
  lines.push(
    `    ${pad('cause', 26)}${padStart('entries', 8)}${padStart('ratio', 10)}${padStart('share', 11)}${padStart(
      'worst',
      9,
    )}  entry`,
  );
  for (const row of result.residualTable)
    lines.push(
      `    ${pad(row.cause, 26)}${padStart(row.entries, 8)}${padStart(num(row.ratio), 10)}${padStart(
        pct(row.share),
        11,
      )}${padStart(num(row.worst), 9)}  ${row.at}`,
    );
  return lines;
}

// ── run both references ──────────────────────────────────────────────────────────────────────────
const corrected = await analyseReference({ keyByEntry: true });

if (process.argv.includes('--write')) {
  const covered = planSnapshot(
    restored,
    restored.plan.rounds.map(round => ({
      ...round,
      effects: [...(round.effects ?? []), ...(deltaEffects(corrected.deltas, idToRound, roundIds).get(round.id) ?? [])],
    })),
  );
  writeFileSync(
    new URL('./fixtures/xinsuoli-covered.json', import.meta.url),
    `${serializeSnapshot(covered)}\n`,
  );
}
const legacy = await analyseReference({ keyByEntry: false });

const out = [];
out.push('AFYG ⇄ kernel per-entry reconciliation');
out.push(
  `entries ${corrected.compared.length}   hits ${corrected.full.hits}   AFYG reference = computeWithCore(...).damages[i].panel (folded, post-bind)`,
);
out.push('');
out.push(
  ...printReference(
    'reference 1 — bindings keyed by damage-entry id (what AFYG actually binds)',
    [
      `${corrected.compared.length} entries from ${corrected.full.hits} hits: every hit carries its declared buffs, so this is the panel`,
      'AFYG’s own damage reads. “share” is each primitive’s leave-one-out share of the AFYG total,',
      'so the rows overlap (multiplicative zones).',
    ],
    corrected,
  ),
);
out.push('');
out.push(
  ...printReference(
    'reference 2 — legacy keying `${damageBlock}-${label}` (the 1.0361 lineage)',
    [
      'Those keys match no entry id, so `entryCandidateBuffs` returns nothing and every panel is',
      'echoes + weapon substat only. Kept to explain where 1.0361 came from; not a valid reference.',
    ],
    legacy,
  ),
);
out.push('');
out.push('residual cause legend');
out.push(
  '  formula               a resolved multiplier differs after the transfer (bonus/deepen/vuln/resist/',
);
out.push('                        defense/tune/final/special): AFYG coconut-config/multipliers.ts vs');
out.push('                        src/host/combat/settle.ts');
out.push(
  '  panel-total-rounding  AFYG `base + round(flat + base*pct/100)` (coconut-config/data.ts:',
);
out.push('                        PANEL_CONFIG.aggregate) vs kernel `floor(white*(1+pct/100)+flat)`');
out.push('                        (src/host/combat/build.ts, settle.ts statAdjustedIn); |Δ| ≤ 1 point');
out.push(
  '  expectation-rounding  AFYG rounds `base × Πzones` once (coconut-core/compute.ts, crit included in',
);
out.push('                        the chain) vs kernel weighting the rounded crit / no-crit endpoints');
out.push('                        (settle.ts perHit); |Δ| ≤ 1 point per hit');

if (process.argv.includes('--detail')) {
  out.push('');
  out.push('worst residual entries (reference 1)');
  for (const row of corrected.residualRows
    .filter(row => Math.abs(row.ratio - 1) > 1e-9)
    .sort((left, right) => Math.abs(right.ratio - 1) - Math.abs(left.ratio - 1))
    .slice(0, 12))
    out.push(
      `  ${row.id}  ratio ${num(row.ratio)}  base ${row.baseGap.toFixed(3)}  ${row.cause}  ${JSON.stringify(
        row.zoneGaps,
      )}`,
    );
  out.push('');
  out.push('per-kind evidence (reference 1)');
  for (const kind of ['atkPercent', 'damageBonus', 'damageAmplify', 'critRateBonus', 'extraRatio', 'unisonBoonLayer']) {
    const rows = corrected.deltas.filter(delta => delta.kind === kind);
    if (rows.length === 0) continue;
    const byValue = new Map();
    for (const row of rows) {
      const value = Number(row.value.toFixed(2));
      byValue.set(value, (byValue.get(value) ?? 0) + 1);
    }
    const sample = [...byValue]
      .sort((left, right) => right[1] - left[1])
      .slice(0, 4)
      .map(([value, count]) => `${value}×${count}`);
    out.push(`  ${pad(kind, 22)} ${rows.length} entries   most common: ${sample.join(', ')}`);
    out.push(`    first entries: ${rows.slice(0, 5).map(row => row.entryId).join(', ')}`);
  }
}
console.log(out.join('\n'));
