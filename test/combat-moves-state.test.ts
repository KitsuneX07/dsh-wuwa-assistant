import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { CompactHit } from '../src/shared/combat/service.ts';
import { createCombatService } from '../src/host/combat/service.ts';
import type { CombatRole } from '../src/host/combat/service.ts';
import { deserializeSnapshot, serializeSnapshot } from '../src/host/combat/snapshot.ts';
import { settle } from '../src/host/combat/index.ts';
import { readRecord } from '../src/host/combat/record-store.ts';
import { combatDirectory } from '../src/host/combat/record-store.ts';
import { combatTool, guestKey } from '../src/host/tools/combat.ts';
import { text, realNanoka, role } from './combat-moves-fixtures.ts';

test('15.2 ordered cores select frozen curves once per cast and carry the balance across rounds', () => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-cores-'));
  try {
    const service = createCombatService({ home, nanoka: realNanoka() });
    const banish = { id: 'banish', step: 'cast', ownerId: 1211, move: 'move:1211:2:5', hits: 3 };
    const intro = { id: 'intro', step: 'cast', ownerId: 1211, move: 'move:1211:6:1' };
    const first = { id: 'first', step: 'cast', ownerId: 1211, move: 'move:1211:2:4' };
    const input = (cores?: number, hits: CompactHit[] = [banish], repeat = 1) => ({
      characters: [1211, 1413, 1209],
      rotation: { cycle: { durationSeconds: 30, repeat, hits } },
      edits: [
        {
          op: 'set-state-model',
          state: {
            actionResources: 'v1',
            initialResources: cores === undefined ? [] : [{ characterId: 1211, resources: { 黯核: cores } }],
          },
        },
      ],
    });
    const manual = { ...banish, damageId: '12111052120' };
    for (const bad of [
      input(),
      input(0),
      input(0, [first, banish]),
      input(1, [manual]),
      input(2, [banish], 2),
      input(1.5),
    ]) {
      const result = service.validate(role, bad);
      assert.equal(result.ok, false);
      assert.ok(result.issues.some(item => item.code === 'state-resource'));
    }
    assert.equal(service.validate(role, input(undefined, [manual])).ok, true);
    const capped = service.validate(role, input(3, [intro, banish]));
    assert.ok(capped.ok, JSON.stringify(capped));
    assert.equal(capped.value.plan.rounds[0].steps[0].hits.at(-1)?.damageId, '12111052130');
    const made = service.create(role, { ...input(1, [intro, first, banish], 2), id: 'cores' });
    assert.ok(made.ok, JSON.stringify(made));
    const outline = service.read(role, 'cores');
    assert.ok(outline.ok);
    assert.deepEqual(
      outline.value.rounds.map(round => {
        const hit = round.steps[0].hits.at(-1);
        return [hit?.damageId, hit?.move?.damageId, hit?.multiplierPercent, hit?.hits];
      }),
      [
        ['12111052120', '12111052120', 448.04, 3],
        ['12111052110', '12111052110', 280.03, 3],
      ],
    );
    const state = service.state(role, 'cores');
    assert.ok(state.ok);
    assert.deepEqual(
      state.value.report.actions?.map(item => [item.before, item.spent, item.after]),
      [
        [1, 0, 2],
        [2, 2, 0],
        [0, 0, 1],
        [1, 1, 0],
      ],
    );
    const record = readRecord(combatDirectory(home), role.roleKey, 'cores');
    assert.ok(record);
    const restored = deserializeSnapshot(serializeSnapshot(record.baseline));
    assert.ok(restored.ok);
    const report = settle(restored.snapshot);
    assert.equal(report.totals.expected, settle(record.baseline).totals.expected);
    assert.deepEqual(
      report.entries.filter(item => item.entryId.endsWith('banish')).map(item => item.skill.id),
      ['12111052120', '12111052110'],
    );
    const daniya = restored.snapshot.characters.find(member => member.id === 1211);
    const initial = restored.snapshot.plan?.state?.initialResources?.[0];
    assert.ok(daniya && initial);
    daniya.chains = 3;
    initial.resources.黯核 = 4;
    assert.equal(
      settle(restored.snapshot).entries.find(item => item.entryId.endsWith('banish'))?.skill.id,
      '12111052150',
    );
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('15.2 heart lock reads the same action once for all segments, isolates IDs and caps chain gains', () => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-heart-'));
  try {
    const service = createCombatService({ home, nanoka: realNanoka() });
    const heavy = {
      id: 'heavy',
      ownerId: 1413,
      step: 'combo',
      move: 'move:1413:1:5',
      mode: '天心空明',
      displayHits: true,
    };
    const apply = {
      id: 'apply',
      ownerId: 1211,
      step: 'combo',
      action: 'apply' as const,
      basis: '队伍明确附加',
      effect: '集谐·干涉',
    };
    const basic = { id: 'basic', ownerId: 1413, step: 'combo', move: 'move:1413:1:1' };
    const hit = { id: 'after', ownerId: 1413, step: 'combo', move: 'move:1413:7:24' };
    const made = service.create(role, {
      id: 'locks',
      characters: [1413, 1211, 1209],
      rotation: {
        cycle: {
          repeat: 2,
          durationSeconds: 30,
          hits: [heavy, { ...apply, id: 'offset', effect: '集谐·偏移' }, basic, apply, hit],
        },
      },
      edits: [
        {
          op: 'set-state-model',
          state: { actionResources: 'v1', initialResources: [{ characterId: 1413, resources: { 心识锁定: 4 } }] },
        },
      ],
    });
    assert.ok(made.ok, JSON.stringify(made));
    const state = service.state(role, 'locks');
    assert.ok(state.ok);
    assert.deepEqual(
      state.value.report.actions?.map(item => item.after),
      [7, 7, 8, 8, 11, 11, 12, 12],
    );
    const record = readRecord(combatDirectory(home), role.roleKey, 'locks');
    assert.ok(record);
    const restored = deserializeSnapshot(serializeSnapshot(record.baseline));
    assert.ok(restored.ok);
    const values = () =>
      settle(restored.snapshot).entries.map(item =>
        item.effects
          .filter(effect => effect.applied && effect.rule?.definitionId === 'qingxiao.heart-lock.deepen')
          .reduce((sum, effect) => sum + effect.value, 0),
      );
    assert.deepEqual(values(), [49, 49, 49, 0, 51, 51, 57, 57, 57, 0, 59, 59]);
    const qingxiao = restored.snapshot.characters.find(member => member.id === 1413);
    const initial = restored.snapshot.plan?.state?.initialResources?.[0];
    assert.ok(qingxiao && initial);
    initial.resources.心识锁定 = 14;
    assert.equal(values()[0], 65);
    qingxiao.chains = 2;
    assert.deepEqual(values(), [75, 75, 75, 0, 77, 77, 85, 85, 85, 0, 85, 85]);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('16.2 Lingyang consumes a single declared window, replays and rescales from the frozen circuit', async () => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-lingyang-'));
  const role: CombatRole = { roleKey: guestKey, roleName: '', rows: [] };
  try {
    const service = createCombatService({ home, nanoka: realNanoka() });
    const move = (id: string, row: number, atSeconds: number): CompactHit => ({
      id,
      ownerId: 1104,
      move: `move:1104:7:${row}`,
      atSeconds,
      displayHits: true,
      step: 'combo',
    });
    const basic = { ...move('basic', 3, 0), mode: '行狮' };
    const first = move('first', 5, 1);
    const again = move('again', 5, 2);
    const input = (hits: CompactHit[], lingyangFollowUp = 'per-hit-v1') => ({
      characters: [1104, 1209, 1413],
      rotation: { cycle: { durationSeconds: 10, repeat: 1, hits } },
      edits: [{ op: 'set-state-model', state: { actionResources: 'v3', lingyangFollowUp } }],
    });
    const made = service.create(role, { id: 'lion', ...input([basic, first, again]) });
    assert.ok(made.ok, JSON.stringify(made).slice(0, 900));
    assert.deepEqual(
      made.value.rounds[0].steps.map(s => s.atSeconds),
      [0, 1, 2],
    );
    const saved = readRecord(combatDirectory(home), role.roleKey, 'lion');
    assert.ok(saved);
    const restored = deserializeSnapshot(serializeSnapshot(saved.baseline));
    assert.ok(restored.ok);
    const rows = settle(restored.snapshot).entries;
    assert.deepEqual(
      rows.map(r => [r.hits, r.formula]),
      [
        [2, 'direct'],
        [1, 'direct'],
        [2, 'direct'],
        [1, 'triggered'],
        [2, 'direct'],
      ],
    );
    assert.deepEqual(rows[3].triggeredBy, { entryId: rows[2].entryId, event: 'lingyang.inherent.follow-up@1.0.0' });
    assert.deepEqual(
      [rows[3].status, rows[3].damageType, rows[3].element, rows[3].multiplierPercent],
      ['computed', 'skill', '冷凝', 124.32],
    );
    const tool = combatTool(
      {
        async readRecord() {
          return undefined;
        },
        async modifyRecord() {
          throw new Error('unexpected write');
        },
        async deleteRecord() {
          throw new Error('unexpected delete');
        },
      },
      text,
      { home, nanoka: realNanoka() },
    );
    const state = await tool.execute(
      { action: 'state', planId: 'lion', query: { characterId: 1104, enemyId: 'enemy' } },
      { signal: new AbortController().signal },
    );
    assert.ok(state.ok, JSON.stringify(state).slice(0, 500));
    assert.deepEqual(state, JSON.parse(JSON.stringify(state)));
    const report = (state.detail as { report: { followUps: { actionId: string; entryId: string }[] } }).report;
    assert.deepEqual(
      report.followUps.map(f => [f.actionId, f.entryId]),
      [['first', rows[3].entryId]],
    );
    const trial = service.trial(role, 'lion', { character: 1104, skillLevels: [{ type: '共鸣回路', level: 1 }] });
    assert.ok(trial.ok, JSON.stringify(trial).slice(0, 500));
    const plan = restored.snapshot.plan;
    assert.ok(plan?.state);
    for (const step of plan.templates[0].steps)
      for (const h of step.hits) if (h.multiplier.kind === 'rate_lv') h.multiplier.index = 0;
    const low = settle(restored.snapshot);
    assert.equal(low.entries[3].multiplierPercent, 62.535);
    assert.equal(
      trial.value.summary.expected,
      low.entries.reduce((sum, r) => sum + (r.total?.expected ?? 0), 0),
    );
    delete plan.state.lingyangFollowUp;
    const old = deserializeSnapshot(serializeSnapshot(restored.snapshot));
    assert.ok(old.ok);
    assert.deepEqual(
      settle(old.snapshot).entries.map(r => r.hits),
      [2, 1, 2, 2],
    );
    for (const hits of [
      [move('normal', 3, 0), first],
      [{ ...first, mode: '行狮' }],
      [basic, { ...first, mode: '普通' }],
      [basic, move('edge', 5, 3)],
      [basic, move('late', 5, 3.1)],
    ]) {
      const preview = service.validate(role, input(hits));
      assert.ok(preview.ok, JSON.stringify(preview).slice(0, 500));
      assert.ok(!preview.value.detail.entries.some(e => e.entryId.includes('follow-up')));
    }
    const whole = service.create(role, {
      id: 'whole',
      ...input([basic, move('refresh', 4, 2), move('last', 5, 4)], 'full-move-v1'),
    });
    assert.ok(whole.ok, JSON.stringify(whole).slice(0, 500));
    const full = service.state(role, 'whole');
    assert.ok(full.ok);
    assert.deepEqual(
      full.value.report.followUps?.map(f => [f.elapsedSeconds, f.multiplierPercent]),
      [[2, 248.64]],
    );
    for (const extra of [
      { ...first, atSeconds: undefined },
      { ...first, atSeconds: 11 },
      { ownerId: 1104, id: 'manual', damageId: '1104044021' },
    ]) {
      const bad = service.validate(role, input([basic, extra]));
      assert.equal(bad.ok, false);
      assert.ok(
        bad.issues.some(i => i.code === 'state-resource'),
        JSON.stringify(bad),
      );
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('15.4 Ciaccona checks heavy replacement per cast, consumes once and preserves target stacks', () => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-rhythm-'));
  try {
    const service = createCombatService({ home, nanoka: realNanoka() });
    const move = (id: string, key: string): CompactHit => ({
      id,
      ownerId: 1407,
      move: `move:1407:${key}`,
      step: 'combo',
      displayHits: true,
    });
    const heavy = move('heavy', '1:5');
    const quartet = move('quartet', '7:1');
    const fourth = move('fourth', '1:4');
    const intro = move('intro', '6:1');
    const aim = move('aim', '1:7');
    const input = (count: number | undefined, hits: CompactHit[], repeat = 1) => ({
      characters: [1407, 1409, 1209],
      rotation: { cycle: { hits, durationSeconds: 15, repeat } },
      edits: [
        {
          op: 'set-state-model',
          state: {
            actionResources: 'v3',
            initialResources: count === undefined ? [] : [{ characterId: 1407, resources: { 音律: count } }],
            initialTargets: [{ enemyId: 'enemy', aero: 0, aeroMax: 6 }],
          },
        },
      ],
    });
    for (const [bad, reason] of [
      [input(2, [quartet]), /quartet.*2\/3/],
      [input(3, [heavy]), /heavy.*四拍重奏/],
      [input(2, [intro, heavy]), /heavy.*四拍重奏/],
      [input(3, [quartet, { ...quartet, id: 'second' }]), /second.*0\/3/],
      [input(3, [{ id: 'raw', ownerId: 1407, damageId: '1407010010' }]), /raw.*四拍重奏/],
      [input(undefined, [heavy]), /音律初值/],
      [input(4, [heavy]), /0–3/],
      [input(1.5, [heavy]), /整数/],
    ] as const) {
      const rejected = service.validate(role, bad);
      assert.equal(rejected.ok, false);
      assert.ok(
        rejected.issues.some(item => item.code === 'state-resource' && reason.test(item.detail)),
        JSON.stringify(rejected),
      );
    }
    const repeated = service.validate(role, input(3, [quartet], 2));
    assert.equal(repeated.ok, false);
    assert.ok(
      repeated.issues.some(
        item => item.path.includes('round-2') && item.path.includes('actions[0]') && item.detail.includes('0/3'),
      ),
    );
    const made = service.create(role, {
      id: 'rhythm',
      ...input(2, [heavy, fourth, aim, intro, quartet, { ...heavy, id: 'after' }]),
    });
    assert.ok(made.ok, JSON.stringify(made));
    const state = service.state(role, 'rhythm');
    assert.ok(state.ok);
    assert.deepEqual(
      state.value.report.actions?.map(a => [a.actionId, a.before, a.spent, a.after]),
      [
        ['heavy', 2, 0, 2],
        ['fourth', 2, 0, 3],
        ['intro', 3, 0, 3],
        ['quartet', 3, 3, 0],
        ['after', 0, 0, 0],
      ],
    );
    assert.deepEqual(
      state.value.report.targetActions?.map(a => a.after.aero),
      [0, 1, 1, 2, 3, 3],
    );
    const record = readRecord(combatDirectory(home), role.roleKey, 'rhythm');
    assert.ok(record);
    const restored = deserializeSnapshot(serializeSnapshot(record.baseline));
    assert.ok(restored.ok);
    const report = settle(restored.snapshot);
    assert.deepEqual(
      report.entries.map(entry => [entry.skill.id, entry.hits]),
      [
        ['1407010010', 1],
        ['1407004010', 4],
        ['1407100010', 1],
        ['1407601001', 1],
        ['1407103010', 10],
        ['1407103011', 1],
        ['1407010010', 1],
      ],
    );
    const calc = service.calculate(role, 'rhythm');
    assert.ok(calc.ok);
    assert.equal(report.totals.expected, calc.value.expected);
    const changed = service.create(role, { ...input(1, [fourth, heavy]), id: 'chain' });
    assert.ok(changed.ok);
    const trial = service.trial(role, 'chain', { character: 1407, chains: 3 });
    assert.equal(trial.ok, false);
    assert.ok(trial.issues.some(item => item.detail.includes('四拍重奏')));
    const unchanged = service.state(role, 'chain');
    assert.ok(unchanged.ok);
    assert.equal(unchanged.value.report.actions?.at(-1)?.after, 2);
    const plan = restored.snapshot.plan;
    assert.ok(plan);
    plan.templates[0].steps[0].state = { ...plan.templates[0].steps[0].state, characterId: 1407, spend: { 音律: 1 } };
    const blocked = settle(restored.snapshot);
    assert.equal(blocked.totals.expected, 0);
    assert.ok(blocked.issues.some(item => item.detail.includes('重复声明')));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('Daniya banish second hit requires an explicit core variant damageId', async () => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-variants-'));
  try {
    const nanokaReal = realNanoka();
    const service = createCombatService({ home, nanoka: nanokaReal });
    const listed = service.moves(role, { character: 1211, version: '3.8', lang: 'zh', move: 'move:1211:2:5' });
    assert.equal(listed.ok, true);
    if (!listed.ok) return;
    const row = listed.value.moves[0];
    const segment = row?.segments[0];
    assert.equal(row?.id, 'move:1211:2:5');
    assert.equal(segment?.status, 'unmatched');
    assert.deepEqual(segment?.resolve, ['choose-variant-damage-id']);
    assert.equal(segment?.variants?.parameter.name, '消耗黯核数');
    assert.deepEqual(
      segment?.variants?.options.map(option => [option.value, option.damageId, option.percent]),
      [
        [1, '12111052110', 280.03],
        [2, '12111052120', 448.04],
        [3, '12111052130', 616.06],
        [4, '12111052140', 784.07],
        [5, '12111052150', 952.09],
      ],
    );
    assert.ok(!segment?.variants?.options.some(option => option.damageId === '12111051012'));
    const compactTool = combatTool(
      {
        async readRecord() {
          return undefined;
        },
        async modifyRecord() {
          throw new Error('unexpected write');
        },
        async deleteRecord() {
          throw new Error('unexpected delete');
        },
      },
      text,
      { home, nanoka: nanokaReal },
    );
    const compact = await compactTool.execute(
      { action: 'moves', query: { character: 1211, move: 'move:1211:2:5' } },
      { signal: new AbortController().signal },
    );
    assert.equal(compact.ok, true);
    const compactDetail = compact.detail as { moves: { segments: { variants?: unknown }[] }[] };
    assert.match(JSON.stringify(compactDetail.moves[0]?.segments[0]?.variants), /12111052130/);

    const missing = service.validate(role, {
      characters: [1211, 1413, 1209],
      hits: [{ id: 'banish', ownerId: 1211, move: 'move:1211:2:5' }],
    });
    assert.equal(missing.ok, false);
    assert.match(missing.issues[0]?.detail ?? '', /消耗黯核数|12111052110/);
    assert.equal(missing.issues[0]?.path, 'hits.banish.damageId');
    const wrong = service.validate(role, {
      characters: [1211, 1413, 1209],
      hits: [{ id: 'banish', ownerId: 1211, move: 'move:1211:2:5', damageId: '12111052112' }],
    });
    assert.equal(wrong.ok, false);
    const created = service.create(role, {
      id: 'banish',
      characters: [1211, 1413, 1209],
      hits: [{ step: '放逐第二段', id: 'b2', ownerId: 1211, move: 'move:1211:2:5', damageId: '12111052130', hits: 1 }],
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const outline = service.read(role, 'banish');
    assert.equal(outline.ok, true);
    if (!outline.ok) return;
    const hit = outline.value.rounds[0]?.steps.flatMap(step => step.hits).find(item => item.id.endsWith('b2'));
    assert.equal(hit?.damageId, '12111052130');
    assert.equal(hit?.multiplierPercent, 616.06);
    assert.equal(hit?.move?.resolution, 'chosen');
    const calculated = service.calculate(role, 'banish');
    assert.equal(calculated.ok, true);
    if (!calculated.ok) return;
    const record = readRecord(combatDirectory(home), role.roleKey, 'banish');
    if (!record) throw new Error('record was not written');
    const restored = deserializeSnapshot(serializeSnapshot(record.baseline));
    assert.equal(restored.ok, true);
    if (!restored.ok) return;
    assert.equal(settle(restored.snapshot).totals.expected, calculated.value.expected);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
