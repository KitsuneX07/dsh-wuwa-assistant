import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { createCombatService } from '../src/host/combat/service.ts';
import { combatDirectory, readRecord } from '../src/host/combat/record-store.ts';
import { deserializeSnapshot, serializeSnapshot } from '../src/host/combat/snapshot.ts';
import { settle } from '../src/host/combat/index.ts';
import { combatTool, guestKey } from '../src/host/tools/combat.ts';
import { toolText } from '../src/host/tools/common.ts';
import type { CompactHit } from '../src/shared/combat/service.ts';
import type { CombatPlanState } from '../src/shared/combat/contracts.ts';
import { evaluatePlanState } from '../src/shared/combat/state.ts';

const role = { roleKey: guestKey, roleName: '', rows: [] };
const members = [1204, 1105, 1312];
const liberation = (ownerId: number, atSeconds = 0): CompactHit => ({
  ownerId,
  atSeconds,
  id: `lib${ownerId}`,
  cast: 'liberation',
});
const swap = (ownerId: number, atSeconds: number): CompactHit => ({
  id: `swap${atSeconds}`,
  ownerId,
  atSeconds,
  action: 'switch',
});
const hit = (ownerId: number, atSeconds: number, enemyId = 'A', damageType = 0): CompactHit => ({
  id: `h${atSeconds}`,
  ownerId,
  atSeconds,
  element: 2,
  damageType,
  enemyId,
  multiplierPercent: 100,
});
function input(
  hits: CompactHit[],
  coordination: Omit<NonNullable<CombatPlanState['coordination']>, 'version'>,
  durationSeconds = 30,
) {
  return {
    characters: members,
    enemies: ['A', 'B'].map(id => ({ id, level: 100, resistance: { 冷凝: 20, 热熔: 20, 导电: 20 } })),
    rotation: { cycle: { hits, durationSeconds, repeat: 1 } },
    edits: [
      { op: 'set-state-model', state: { actionResources: 'v3', coordination: { version: 'v1', ...coordination } } },
    ],
  };
}
function setup(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-coordination-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const service = createCombatService({ home });
  function save(args: ReturnType<typeof input>, id = 'coord') {
    const made = service.create(role, { id, ...args });
    assert.ok(made.ok, JSON.stringify(made).slice(0, 800));
    const record = readRecord(combatDirectory(home), role.roleKey, id);
    assert.ok(record);
    const replay = deserializeSnapshot(serializeSnapshot(record.baseline));
    assert.ok(replay.ok, JSON.stringify(replay).slice(0, 800));
    const snapshot = replay.snapshot;
    const plan = snapshot.plan;
    assert.ok(plan);
    const attacks = () => evaluatePlanState(plan, snapshot.characters).coordinated ?? [];
    const rows = () =>
      settle(snapshot).entries.filter(
        r => r.triggeredBy?.event?.startsWith('coordination.') || r.triggeredBy?.event?.startsWith('periodic.'),
      );
    return { snapshot, plan, attacks, rows };
  }
  return { home, service, save };
}

const estimate = { damageType: 7, canCrit: false } as const;
const periodic = (hits: CompactHit[], frontId: number, duration = 10) => ({
  ...input(hits, { frontId, encore: estimate, xiangliYao: { ...estimate, canCrit: true } }, duration),
  characters: [1203, 1305, 1204],
});
const field = (areaTargets: string[][]): CompactHit => ({
  id: 'field',
  ownerId: 1203,
  enemyId: 'A',
  action: 'outro',
  atSeconds: 0,
  areaTargets,
});
const chainOut: CompactHit = { id: 'chain', ownerId: 1305, action: 'outro', atSeconds: 0 };

test('16.4 Encore checks occupants on each tick, crosses rounds and requires explicit boundary evidence', async t => {
  const { home, save, service } = setup(t);
  const args = periodic([swap(1204, 0.2), hit(1204, 1)], 1203, 5);
  const cycle = {
    ...args,
    rotation: { ...args.rotation, opener: { durationSeconds: 2, hits: [field([['A', 'B'], [], ['B'], ['A']])] } },
  };
  const { attacks, rows, snapshot } = save(cycle);
  assert.deepEqual(
    attacks().map(a => [a.roundId, a.seconds, a.enemyId]),
    [
      ['round-1', 1.5, 'A'],
      ['round-1', 1.5, 'B'],
      ['round-2', 4.5, 'B'],
      ['round-2', 6, 'A'],
    ],
  );
  assert.deepEqual(
    rows().map(r => [r.ownerId, r.damageType, r.element, r.multiplierPercent, r.status]),
    Array(4).fill([1203, 'outro', '热熔', 176.76, 'computed']),
  );
  assert.ok(
    rows().every(r => r.source?.ref === 'character/1203/skill_trees.8' && r.total?.expected === r.total?.nonCrit),
  );
  assert.ok(snapshot.entries.filter(e => e.ownerId === 1203).every(e => e.canCrit === false));
  const normal = save(periodic([field([['A'], ['A'], ['A']]), swap(1204, 0.1)], 1203), 'normal');
  assert.deepEqual(
    normal.attacks().map(a => a.seconds),
    [1.5, 3, 4.5],
  );
  const dead = save(
    periodic([field([['A'], ['A'], ['B']]), swap(1204, 0.1), { ...hit(1204, 2), defeat: true }], 1203),
    'dead',
  );
  assert.deepEqual(
    dead.attacks().map(a => a.seconds),
    [1.5, 4.5],
  );
  const tool = combatTool(
    {
      async readRecord() {
        return undefined;
      },
      async modifyRecord() {
        throw new Error('write');
      },
      async deleteRecord() {
        throw new Error('delete');
      },
    },
    toolText('zh'),
    { home },
  );
  const result = await tool.execute(
    { action: 'state', planId: 'coord', query: { enemyId: 'B', characterId: 1203, roundId: 'round-2' } },
    { signal: new AbortController().signal },
  );
  assert.ok(result.ok);
  assert.deepEqual(result, JSON.parse(JSON.stringify(result)));
  assert.deepEqual((result.detail as { report: { coordinated: unknown[] } }).report.coordinated, [attacks()[2]]);
  for (const invalid of [
    field([['A']]),
    field([[], ['B', 'B'], []]),
    field([['C'], [], []]),
    { ...field([]), areaTargets: undefined },
  ]) {
    assert.equal(service.validate(role, periodic([invalid, swap(1204, 1), hit(1204, 2)], 1203)).ok, false);
  }
  const missing = periodic([field([['A'], [], []]), swap(1204, 1), hit(1204, 2)], 1203);
  Object.assign(missing.edits[0].state.coordination, { encore: { damageType: 7 } });
  assert.equal(service.validate(role, missing).ok, false);
});

test('16.4 Xiangli Yao requires next actor basic hits, caps at three and adds C5 only to chain', t => {
  const { save, service } = setup(t);
  const { rows, attacks, snapshot } = save(
    periodic(
      [
        chainOut,
        swap(1204, 0.1),
        { ...hit(1204, 0.5), hits: 5 },
        hit(1204, 1),
        hit(1204, 3, 'B'),
        hit(1204, 5.5),
        hit(1204, 7.6),
      ],
      1305,
    ),
  );
  assert.deepEqual(
    attacks().map(a => [a.actorId, a.seconds, a.enemyId]),
    [
      [1204, 0.5, 'A'],
      [1204, 3, 'B'],
      [1204, 5.5, 'A'],
    ],
  );
  assert.deepEqual(
    rows().map(r => [r.ownerId, r.damageType, r.element, r.multiplierPercent]),
    Array(3).fill([1305, 'outro', '导电', 237.63]),
  );
  const trial = service.trial(role, 'coord', { character: 1305, chains: 5 });
  assert.ok(trial.ok);
  assert.equal(trial.value.assessment.status, 'insufficient-evidence');
  assert.ok(trial.value.assessment.assumptions.includes('modeled-chain-only:1305:5'));
  assert.ok(trial.value.assessment.gaps.includes('unverified-chain:1305:4'));
  assert.equal(trial.value.assessment.advice, 'report-only');
  assert.equal(trial.value.assessment.scope, 'modeled-only');
  assert.deepEqual(trial.value.assessment.chains, [
    { characterId: 1305, from: 0, to: 5, modeled: [5], missing: [1, 2, 3, 4] },
  ]);
  const { conclusion, gain } = trial.value.comparison;
  assert.equal(conclusion, 'same-rotation-gain');
  assert.ok(gain);
  assert.equal(gain.characters.find(c => c.id === '1204')?.expected, 0);
  assert.ok(Math.abs((gain.characters.find(c => c.id === '1305')?.expected ?? 0) - (gain.windowExpected ?? 0)) < 1e-6);
  assert.deepEqual(
    gain.entries.map(e => [e.ownerId, e.kind, e.changes]),
    Array(3).fill([1305, 'changed', [{ field: 'multiplierPercent', before: 237.63, after: 459.63 }]]),
  );
  assert.ok(gain.entries.every(e => e.triggeredBy?.event?.includes('xiangli-yao.chain')));
  assert.deepEqual(JSON.parse(JSON.stringify(gain)), gain);
  const owner = snapshot.characters.find(c => c.id === 1305);
  assert.ok(owner);
  owner.chains = 5;
  assert.deepEqual(
    rows().map(r => r.multiplierPercent),
    [459.63, 459.63, 459.63],
  );
  assert.equal(
    trial.value.summary.expected,
    settle(snapshot).entries.reduce((n, r) => n + (r.total?.expected ?? 0), 0),
  );
  const none = save(
    periodic(
      [
        chainOut,
        swap(1204, 0.1),
        { id: 'miss', ownerId: 1204, atSeconds: 0.3, cast: 'basic' },
        hit(1204, 1, 'A', 1),
        swap(1203, 2),
        hit(1203, 3),
        hit(1204, 4),
      ],
      1305,
    ),
    'none',
  );
  assert.deepEqual(none.rows(), []);
  const edge = save(periodic([chainOut, swap(1204, 1), hit(1204, 2), hit(1204, 4), hit(1204, 8)], 1305), 'edge');
  assert.deepEqual(
    edge.attacks().map(a => a.seconds),
    [2, 4],
  );
  const duplicate = periodic([chainOut, swap(1204, 1), hit(1204, 2), hit(1305, 3, 'B', 7)], 1305);
  assert.equal(service.validate(role, duplicate).ok, false);
});
test('16.3 Mortefi uses the front actor and current enemy with one shared basic/heavy cooldown', async t => {
  const { home, service, save } = setup(t);
  const config = { frontId: 1204, mortefi: 'shared' } as const;
  const hits = [
    { id: 'opening', ownerId: 1204, damageId: '1204030015', atSeconds: 0, enemyId: 'A' },
    swap(1105, 0.5),
    { ...hit(1105, 1), hits: 4 },
    hit(1105, 1.2, 'A', 1),
    hit(1105, 1.4, 'B', 1),
    hit(1204, 2),
    swap(1312, 3),
    hit(1312, 3.1),
    hit(1312, 10),
  ];
  const { attacks, rows } = save(input(hits, config));
  assert.deepEqual(
    attacks().map(a => [a.actorId, a.seconds, a.enemyId, a.hits]),
    [
      [1105, 1, 'A', 1],
      [1105, 1.4, 'B', 2],
      [1312, 3.1, 'A', 1],
    ],
  );
  assert.deepEqual(
    rows().map(r => [r.status, r.ownerId, r.damageType, r.multiplierPercent, r.hits]),
    [1, 2, 1].map(n => ['computed', 1204, 'liberation', 31.81, n]),
  );
  const trial = service.trial(role, 'coord', { character: 1204, chains: 4 });
  assert.ok(trial.ok);
  assert.equal(trial.value.comparison.checks.hits.alternative, trial.value.comparison.checks.hits.baseline + 1);
  assert.equal(trial.value.comparison.conclusion, 'same-rotation-gain');
  assert.equal(trial.value.comparison.gain?.entries[0].kind, 'added');
  const level = service.trial(role, 'coord', { character: 1204, skillLevels: [{ type: '共鸣解放', level: 1 }] });
  assert.ok(level.ok);
  assert.ok(level.value.summary.expected < trial.value.summary.expected);
  const tool = combatTool(
    {
      async readRecord() {
        return undefined;
      },
      async modifyRecord() {
        throw new Error('write');
      },
      async deleteRecord() {
        throw new Error('delete');
      },
    },
    toolText('zh'),
    { home },
  );
  const result = await tool.execute(
    { action: 'state', planId: 'coord', query: { enemyId: 'B', characterId: 1204 } },
    { signal: new AbortController().signal },
  );
  assert.ok(result.ok);
  assert.deepEqual(result, JSON.parse(JSON.stringify(result)));
  assert.deepEqual((result.detail as { report: { coordinated: unknown[] } }).report.coordinated, [attacks()[1]]);
  for (const extra of [
    { id: 'dup', ownerId: 1204, damageId: '1204020010', atSeconds: 11, enemyId: 'A' },
    hit(1312, 9),
    { ...hit(1312, 12), atSeconds: undefined },
  ]) {
    const bad = service.validate(role, input([...hits, extra], config));
    assert.equal(bad.ok, false);
    assert.ok(bad.issues.some(i => i.code === 'state-resource'));
  }
});

test('16.3 Mortefi C1 casts without damage, C5 exact hits outside the window and scoped reduction', t => {
  const { save } = setup(t);
  const skill = (id: string, atSeconds: number, damageId: string) => ({
    id,
    atSeconds,
    ownerId: 1204,
    damageId,
    enemyId: 'A',
  });
  const { snapshot, plan, rows } = save(
    input(
      [
        skill('before', 0, '1204006010'),
        liberation(1204, 1),
        skill('inside', 2, '1204006020'),
        swap(1105, 3),
        { id: 'miss', ownerId: 1105, cast: 'skill', atSeconds: 4, enemyId: 'B' },
        hit(1105, 4.35),
        hit(1105, 17, 'B', 1),
      ],
      { frontId: 1204, mortefi: 'shared' },
    ),
  );
  const owner = snapshot.characters.find(c => c.id === 1204);
  assert.ok(owner && plan.state?.coordination);
  assert.deepEqual(
    rows().map(r => r.hits),
    [1],
  );
  owner.chains = 1;
  assert.deepEqual(
    rows().map(r => r.hits),
    [2, 2, 1],
  );
  owner.chains = 5;
  assert.deepEqual(
    rows().map(r => [r.hits, r.multiplierPercent]),
    [
      [4, 15.905],
      [4, 15.905],
      [2, 31.81],
      [1, 31.81],
      [2, 31.81],
    ],
  );
  plan.state.coordination.mortefi = 'separate';
  assert.deepEqual(
    rows().map(r => r.hits),
    [4, 4, 2, 2, 1, 2],
  );
});

test('17.3 cross-character gains preserve summon ownership and independent marginal values', t => {
  const { save, service } = setup(t);
  save(input([liberation(1105), swap(1204, 0.1), hit(1204, 1)], { frontId: 1105, zhezhi: 0 }));
  const upgrade = (character: number) => ({ trial: { character, statChanges: [{ stat: 'atkFlat', amount: 100 }] } });
  const result = service.growth(role, 'coord', { variants: [upgrade(1204), upgrade(1105), { combine: [2, 1] }] });
  assert.ok(result.ok);
  const [front, back, pair] = result.value.variants;
  assert.ok(pair.combination && pair.gain);
  assert.deepEqual(
    pair.gain.entries.map(e => e.ownerId),
    [1204, 1105, 1105, 1105],
  );
  assert.ok((front.delta ?? 0) > 0 && (back.delta ?? 0) > 0);
  assert.ok(Math.abs(pair.combination.interaction ?? Infinity) < 1e-6);
  assert.equal(pair.combination.marginal[0].without, back.alternative);
  assert.equal(pair.combination.marginal[1].without, front.alternative);
});

test('17.1 extra cranes are build gains, while declared timing and target changes are rotation edits', t => {
  const { save, service } = setup(t);
  const config = { frontId: 1105, zhezhi: 0 } as const;
  const plan = (at: number, enemy = 'A') => input([liberation(1105), hit(1105, at, enemy)], config);
  save(plan(1));
  const trial = service.trial(role, 'coord', { character: 1105, chains: 5 });
  assert.ok(trial.ok);
  const { conclusion, gain } = trial.value.comparison;
  assert.equal(conclusion, 'same-rotation-gain');
  assert.ok(gain);
  assert.deepEqual(
    gain.entries.map(e => [e.kind, e.baselineHits, e.alternativeHits, e.triggeredBy?.event]),
    [['added', 0, 1, 'coordination.zhezhi.chain5@1.0.0']],
  );
  assert.ok(Math.abs(gain.entries[0].delta - gain.expected) < 1e-6);
  for (const [i, args] of [plan(2), plan(1, 'B')].entries()) {
    const id = `edited-${i}`;
    save(args, id);
    const compared = service.compare(role, 'coord', id);
    assert.ok(compared.ok);
    assert.equal(compared.value.conclusion, 'same-window-gain');
    assert.equal(compared.value.assessment.rankable, false);
    assert.equal(compared.value.assessment.advice, 'compare-scenarios');
  }
});

test('16.5 zero-rate hits keep on-hit attacks but cannot start or redirect summons', t => {
  const { save } = setup(t);
  const { attacks } = save(
    input(
      [
        { ...hit(1105, 0, 'A', 2), cast: 'liberation', multiplierPercent: 0 },
        swap(1204, 0.1),
        liberation(1204, 0.2),
        hit(1204, 1),
        { ...hit(1204, 2, 'B'), multiplierPercent: 0 },
      ],
      { frontId: 1105, zhezhi: 0, mortefi: 'shared' },
    ),
  );
  assert.deepEqual(
    attacks().map(a => [a.characterId, a.seconds, a.enemyId]),
    [
      [1204, 1, 'A'],
      [1105, 1, 'A'],
      [1204, 2, 'B'],
      [1105, 2, 'A'],
      [1105, 3, 'A'],
    ],
  );
});

test('16.3 cranes share a per-second cap, refresh target, stop without damage and never self-trigger', t => {
  const { save } = setup(t);
  const { rows, attacks } = save(
    input([liberation(1105), hit(1105, 1), hit(1105, 1.2, 'B'), hit(1105, 2, 'B')], { frontId: 1105, zhezhi: 0 }),
  );
  assert.deepEqual(
    attacks().map(a => [a.seconds, a.enemyId]),
    [
      [1, 'A'],
      [2, 'B'],
      [3, 'B'],
      [4, 'B'],
    ],
  );
  assert.deepEqual(
    rows().map(r => [r.damageType, r.ownerId, r.multiplierPercent]),
    Array(4).fill(['basic', 1105, 65.21]),
  );
  const delayed = save(
    input([liberation(1105), hit(1105, 1), hit(1105, 2, 'B')], { frontId: 1105, zhezhi: 1 }),
    'delayed',
  );
  assert.deepEqual(
    delayed.attacks().map(a => [a.seconds, a.enemyId]),
    [
      [2, 'A'],
      [3, 'B'],
      [4, 'B'],
      [5, 'B'],
    ],
  );
  const defeated = save(
    input([liberation(1105), hit(1105, 1), { ...hit(1105, 1.5), defeat: true }], { frontId: 1105, zhezhi: 0 }),
    'defeated',
  );
  assert.deepEqual(
    defeated.attacks().map(a => a.seconds),
    [1],
  );
  const long = save(
    input(
      [liberation(1105), ...Array.from({ length: 29 }, (_, i) => hit(1105, i + 1))],
      { frontId: 1105, zhezhi: 1 },
      35,
    ),
    'long',
  );
  const owner = long.snapshot.characters.find(c => c.id === 1105);
  assert.ok(owner);
  assert.equal(long.rows().length, 21);
  owner.chains = 2;
  assert.equal(long.rows().length, 27);
  owner.chains = 5;
  assert.equal(long.rows().length, 36);
  assert.equal(long.rows().filter(r => r.multiplierPercent === 65.21 * 1.4).length, 9);
});

test('16.3 thunder requires duet at outro, shares six summons across rotations and respects expiry', t => {
  const { save } = setup(t);
  const outro = (atSeconds: number): CompactHit => ({ id: 'out', ownerId: 1312, action: 'outro', atSeconds });
  const config = { frontId: 1312, suoming: 0 } as const;
  const opener = [liberation(1312), outro(1), swap(1204, 1.5), hit(1204, 2)];
  const cycle = input([hit(1204, 1.5, 'B'), hit(1204, 3.5)], config, 5);
  const timeline = save({
    ...cycle,
    rotation: { ...cycle.rotation, opener: { durationSeconds: 3, hits: opener } },
  } as typeof cycle);
  assert.deepEqual(
    timeline.attacks().map(a => [a.roundId, a.seconds]),
    [
      ['round-1', 2],
      ['round-2', 3],
      ['round-2', 4],
      ['round-2', 5],
      ['round-2', 6],
      ['round-2', 7],
    ],
  );
  assert.equal(timeline.rows()[1].triggeredBy?.entryId, timeline.rows()[0].triggeredBy?.entryId);
  assert.ok(
    timeline
      .rows()
      .every(
        r => r.status === 'computed' && r.ownerId === 1312 && r.element === '导电' && r.multiplierPercent === 59.65,
      ),
  );
  const late = save(input([liberation(1312), outro(5), swap(1204, 6), hit(1204, 7)], config), 'late');
  assert.deepEqual(late.rows(), []);
  const expiry = save(input([liberation(1312), outro(1), swap(1204, 2), hit(1204, 8)], config), 'expiry');
  assert.deepEqual(
    expiry.attacks().map(a => a.seconds),
    [8],
  );
});
