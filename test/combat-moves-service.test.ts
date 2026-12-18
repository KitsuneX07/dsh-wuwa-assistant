import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { expandMoveHits } from '../src/host/combat/moves.ts';
import type { NanokaLookup } from '../src/host/combat/nanoka-read.ts';
import { createCombatService } from '../src/host/combat/service.ts';
import { deserializeSnapshot, serializeSnapshot } from '../src/host/combat/snapshot.ts';
import { settle } from '../src/host/combat/index.ts';
import { readRecord } from '../src/host/combat/record-store.ts';
import { combatDirectory } from '../src/host/combat/record-store.ts';
import { combatTool } from '../src/host/tools/combat.ts';
import { text, ROW, DETAIL, realNanoka, role } from './combat-moves-fixtures.ts';

const nanoka: NanokaLookup = {
  character(id) {
    if (id !== 9001) return undefined;
    return { version: '3.8', lang: 'zh', fetchedAt: '2026-01-01T00:00:00.000Z', data: DETAIL };
  },
  weapon() {
    return undefined;
  },
  sonata() {
    return undefined;
  },
};

const team = [9001, 1102, 1301];

function withService<T>(body: (service: ReturnType<typeof createCombatService>, home: string) => T): T {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-moves-'));
  try {
    return body(createCombatService({ home, nanoka }), home);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------------------------
// Service: discovery, creation, read-back, settlement
test('the moves action lists names, per-segment multipliers and match state', () => {
  withService(service => {
    const listed = service.moves(role, { character: 9001, version: '3.8', lang: 'zh' });
    assert.equal(listed.ok, true);
    if (!listed.ok) return;
    const catalog = listed.value;
    assert.equal(catalog.characterName, '测试共鸣者');
    assert.equal(catalog.levelBasis, 'default');
    assert.equal(catalog.coverage.damageRows, 7);
    assert.deepEqual(
      catalog.skills.map(s => [s.key, s.description]),
      [
        ['1', '落地后接第3段。\n倍率提升100%，持续{2}秒。'],
        ['2', undefined],
      ],
    );
    const duplicate = catalog.moves.find(item => item.label === '普攻第四段伤害');
    assert.equal(duplicate?.segments[0]?.resolution, 'duplicate');
    assert.deepEqual(duplicate?.segments[0]?.candidates, ['9001004011', '9001004021']);
    assert.equal(duplicate?.segments[0]?.percent, ROW.duplicate[9] / 100);
    assert.equal(duplicate?.segments[0]?.damageId, '9001004011');
    assert.deepEqual(duplicate?.segments[0]?.resolve, []);
    const ambiguous = catalog.moves.find(item => item.label === '空中攻击伤害')?.segments[0];
    assert.equal(ambiguous?.resolution, 'unresolved');
    assert.deepEqual(ambiguous?.resolve, ['supply-damage-id']);
    assert.equal(ambiguous?.damageId, undefined);
    const absent = catalog.moves.find(item => item.label === '无匹配伤害')?.segments[0];
    assert.equal(absent?.resolution, 'unresolved');
    assert.deepEqual(absent?.resolve, ['supply-multiplier-element-type']);
    const liberation = catalog.moves.find(item => item.label === '技能伤害');
    assert.equal(liberation?.segments.length, 2);
    assert.equal(liberation?.segments[0]?.displayCount, 10);
    assert.equal(liberation?.segments[0]?.percent, ROW.liberation[9] / 100);
    assert.equal(liberation?.segments[1]?.percent, ROW.liberationEnd[9] / 100);
    assert.equal(catalog.unreachable.length, 3);
    assert.deepEqual(
      catalog.unreachable.map(item => item.reason),
      ['scaled', 'placeholder', 'no-rows'],
    );
    const filtered = service.moves(role, { character: '测试共鸣者', version: '3.8', lang: 'zh', skill: '共鸣解放' });
    assert.equal(filtered.ok && filtered.value.moves.length, 1);
    const resolvedOnly = service.moves(role, {
      character: 9001,
      version: '3.8',
      lang: 'zh',
      includeUnresolved: false,
    });
    assert.deepEqual(resolvedOnly.ok ? resolvedOnly.value.moves.map(item => item.label) : [], [
      '普攻第一段伤害',
      '普攻第二段伤害',
      '普攻第四段伤害',
      '技能伤害',
    ]);
    const byLabel = service.moves(role, { character: 9001, version: '3.8', lang: 'zh', move: '普攻第二段伤害' });
    assert.equal(byLabel.ok && byLabel.value.moves[0]?.segments.length, 2);
  });
});

test('creating from a move reproduces the raw damageId path exactly', () => {
  withService((service, home) => {
    const created = service.create(role, {
      id: 'by-move',
      characters: team,
      personalIds: [9001],
      hits: [
        { step: '布景普攻', id: 'a4', ownerId: 9001, move: '普攻第四段伤害' },
        { step: '幻灭普攻', id: 'b2', ownerId: 9001, move: 'move:9001:1:2' },
      ],
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const outline = service.read(role, 'by-move');
    assert.equal(outline.ok, true);
    if (!outline.ok) return;
    const hits = outline.value.rounds[0]?.steps.flatMap(step => step.hits) ?? [];
    const byId = new Map(hits.map(item => [item.id, item]));
    const fourth = byId.get('open-a4');
    assert.equal(fourth?.damageId, '9001004011');
    assert.equal(fourth?.multiplierPercent, ROW.duplicate[9] / 100);
    assert.equal(fourth?.move?.label, '普攻第四段伤害');
    assert.equal(fourth?.move?.resolution, 'duplicate');
    assert.deepEqual(fourth?.move?.candidates, ['9001004011', '9001004021']);
    assert.equal(fourth?.move?.skill.type, '常态攻击');
    assert.equal(fourth?.move?.skill.name, '测试布景');
    // The compound row expands into one hit per segment, so no caller-side addition is needed.
    const first = byId.get('open-b2-s1');
    const second = byId.get('open-b2-s2');
    assert.equal(first?.damageId, '9001002001');
    assert.equal(second?.damageId, '9001002002');
    assert.equal(first?.multiplierPercent, ROW.compoundA[9] / 100);
    assert.equal(second?.multiplierPercent, ROW.compoundB[9] / 100);
    assert.equal(first?.label, '普攻第二段伤害 #1');
    assert.equal(second?.label, '普攻第二段伤害 #2');
    assert.equal(second?.hits, 1);

    // The same two hits written by hand must settle to the same total.
    const raw = service.create(role, {
      id: 'raw',
      characters: team,
      personalIds: [9001],
      hits: [
        { step: '布景普攻', id: 'a4', ownerId: 9001, damageId: '9001004011', hits: 1 },
        { step: '幻灭普攻', id: 'b2-s1', ownerId: 9001, damageId: '9001002001', hits: 1 },
        { step: '幻灭普攻', id: 'b2-s2', ownerId: 9001, damageId: '9001002002', hits: 1 },
      ],
    });
    assert.equal(raw.ok, true);
    const moved = service.calculate(role, 'by-move');
    const hand = service.calculate(role, 'raw');
    assert.equal(moved.ok && hand.ok, true);
    if (!moved.ok || !hand.ok) return;
    assert.equal(moved.value.expected, hand.value.expected);
    assert.equal(moved.value.hits, hand.value.hits);
    assert.ok(moved.value.expected > 0);

    // Persisted plan re-settles offline from its own serialized snapshot.
    const record = readRecord(combatDirectory(home), role.roleKey, 'by-move');
    if (!record) throw new Error('record was not written');
    const restored = deserializeSnapshot(serializeSnapshot(record.baseline));
    if (!restored.ok) throw new Error(restored.issues.map(item => item.detail).join('; '));
    const snapshot = restored.snapshot;
    const offline = settle(snapshot);
    assert.equal(offline.totals.expected, moved.value.expected);
    assert.equal(offline.totals.hits, moved.value.hits);
    assert.equal(offline.entries.filter(item => item.status === 'computed').length, moved.value.hits);
    const plan = snapshot.plan;
    const movedHit = plan?.rounds[0]?.steps?.[0]?.hits[0];
    assert.equal(movedHit?.move?.id, 'move:9001:1:3');
    const movedMultiplier = movedHit?.multiplier;
    assert.equal(
      movedMultiplier && movedMultiplier.kind === 'rate_lv' ? movedMultiplier.damageId : undefined,
      '9001004011',
    );
  });
});

test('independent rotations expand above 48 entries, share cycles and preserve single-round edits', () => {
  withService((service, home) => {
    const hits = (count: number, doubles: number) =>
      Array.from({ length: count }, (_, index) => ({
        id: `h${index}`,
        ownerId: 9001,
        step: `s${index}`,
        displayHits: true,
        move: index < doubles ? '普攻第二段伤害' : '普攻第四段伤害',
      }));
    const base = { characters: team, personalIds: [9001] };
    const opener = { durationSeconds: 30, hits: hits(43, 23) };
    const cycle = { durationSeconds: 25, repeat: 3, hits: hits(35, 17) };
    const made = service.create(role, { ...base, id: 'mixed', rotation: { opener, cycle } });
    if (!made.ok) throw Error(JSON.stringify(made.issues));
    const read = service.read(role, 'mixed');
    if (!read.ok) throw Error(JSON.stringify(read.issues));
    assert.equal(read.value.windowSeconds, 105);
    assert.deepEqual(
      read.value.rounds.map(r => [
        r.durationSeconds,
        r.steps.length,
        r.steps.flatMap(s => s.hits).length,
        r.templateId,
      ]),
      [
        [30, 43, 66, undefined],
        [25, 35, 52, 'cycle'],
        [25, 35, 52, 'cycle'],
        [25, 35, 52, 'cycle'],
      ],
    );
    const saved = readRecord(combatDirectory(home), role.roleKey, 'mixed');
    if (!saved) throw Error('missing rotation');
    const report = settle(saved.baseline);
    assert.equal(report.entries.length, 222);
    assert.equal(report.rotation?.dps, report.totals.expected / 105);
    const changed = service.round(role, 'mixed', 1, 'round-3', {
      hitCounts: { 'cycle-h34': 2 },
      durationSeconds: 24,
      durationSource: 'stated',
    });
    if (!changed.ok) throw Error(JSON.stringify(changed.issues));
    const edited = service.read(role, 'mixed');
    if (!edited.ok) throw Error(JSON.stringify(edited.issues));
    assert.deepEqual(
      edited.value.rounds.slice(1).map(r => [r.durationSeconds, r.steps.at(-1)?.hits[0]?.hits]),
      [
        [25, 1],
        [24, 2],
        [25, 1],
      ],
    );
    assert.match(
      edited.value.assumptions.find(a => a.id === 'declared-timing')?.text ?? '',
      /105.*30 \/ 25 \/ 24 \/ 25/,
    );
    const end = service.create(role, {
      ...base,
      id: 'end',
      rotation: { cycle: { ...cycle, repeat: 1 }, finisher: { durationSeconds: 5, hits: hits(1, 0) } },
    });
    if (!end.ok) throw Error(JSON.stringify(end.issues));
    assert.deepEqual(
      end.value.rounds.map(r => r.role),
      ['cycle', 'finisher'],
    );
    assert.equal(end.value.windowSeconds, 30);
    for (const [count, doubles] of [
      [48, 0],
      [48, 1],
      [47, 23],
    ]) {
      const sample = service.create(role, { ...base, hits: hits(count, doubles) });
      if (!sample.ok) throw Error(JSON.stringify(sample.issues));
      assert.equal(sample.value.rounds[0].steps.flatMap(s => s.hits).length, count + doubles);
    }
    const invalid: [Partial<Parameters<typeof service.create>[1]>, string][] = [
      [{ hits: hits(49, 0) }, 'hits'],
      [{ hits: hits(1, 0), rotation: { cycle } }, 'rotation'],
      [{ rotation: { cycle: { ...cycle, repeat: 0 } } }, 'rotation.cycle.repeat'],
      [{ rotation: { cycle: { ...cycle, repeat: 17 } } }, 'rotation.cycle.repeat'],
      [{ rotation: { cycle, opener: { ...opener, durationSeconds: 0 } } }, 'rotation.opener.durationSeconds'],
      [{ rotation: { cycle, finisher: { durationSeconds: 15, hits: [] } } }, 'rotation.finisher.hits'],
      [
        { rotation: { cycle: { ...cycle, hits: [{ id: 'bad', ownerId: 9001, move: '未知' }] } } },
        'rotation.cycle.hits.bad.move',
      ],
    ];
    for (const [input, path] of invalid) {
      const failed = service.create(role, { ...base, id: 'invalid', ...input });
      if (failed.ok) assert.fail('invalid rotation saved');
      assert.equal(failed.issues[0].path, path);
    }
    assert.equal(service.read(role, 'invalid').ok, false);
  });
});

test('display counts stay a declared assumption and never become silent hits', () => {
  withService(service => {
    const single = service.create(role, {
      id: 'single',
      characters: team,
      personalIds: [9001],
      hits: [{ id: 'lib', ownerId: 9001, move: '技能伤害', segments: [0] }],
    });
    assert.equal(single.ok, true);
    if (single.ok) {
      assert.equal(single.value.rounds[0]?.steps[0]?.hits[0]?.hits, 1, 'one hit without displayHits');
      assert.equal(single.value.rounds[0]?.steps[0]?.hits[0]?.move?.displayCount, 10);
    }
    const declared = service.create(role, {
      id: 'display',
      characters: team,
      personalIds: [9001],
      hits: [{ id: 'lib', ownerId: 9001, move: '技能伤害', displayHits: true }],
    });
    assert.equal(declared.ok, true);
    if (!declared.ok) return;
    const declaredHits = declared.value.rounds[0]?.steps[0]?.hits ?? [];
    // Both segments of the row, one hit each per displayed count: 10 + 1.
    assert.deepEqual(
      declaredHits.map(item => item.hits),
      [10, 1],
    );
    assert.deepEqual(
      declaredHits.map(item => item.move?.hitCountSource),
      ['display-count', 'display-count'],
    );
    assert.equal(declaredHits[0]?.move?.displayCount, 10);
    assert.ok(declared.value.assumptions.some(item => item.id === 'move-display-hits'));
    const full = service.read(role, 'display');
    assert.equal(full.ok, true);
    const rounds = full.ok ? full.value.rounds.length : 0;
    const calculated = service.calculate(role, 'display');
    assert.equal(calculated.ok, true);
    if (calculated.ok) assert.equal(calculated.value.hits, 11 * rounds);
  });
});

test('a display count on a compound segment only warns when the caller ignores it', () => {
  withService(service => {
    const created = service.create(role, {
      id: 'warn',
      characters: team,
      personalIds: [9001],
      hits: [{ id: 'b2', ownerId: 9001, move: '普攻第二段伤害' }],
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    assert.ok(created.notices.some(item => item.includes('shows *4')));
  });
});

test('undecided segments are refused with located issues and a resolution hint', () => {
  withService(service => {
    const ambiguous = service.create(role, {
      id: 'ambiguous',
      characters: team,
      personalIds: [9001],
      hits: [{ id: 'air', ownerId: 9001, move: '空中攻击伤害' }],
    });
    assert.equal(ambiguous.ok, false);
    if (!ambiguous.ok) {
      const first = ambiguous.issues[0];
      assert.equal(first.code, 'missing-input');
      assert.equal(first.path, 'hits.air.segments');
      assert.match(first.detail, /9001005011, 9001005012/);
    }
    const absent = service.create(role, {
      id: 'absent',
      characters: team,
      personalIds: [9001],
      hits: [{ id: 'none', ownerId: 9001, move: '无匹配伤害' }],
    });
    assert.equal(absent.ok, false);
    if (!absent.ok) {
      assert.equal(absent.issues[0].path, 'hits.none.segments');
      assert.match(absent.issues[0].detail, /\(none\)/);
    }
    const short = service.create(role, {
      id: 'short',
      characters: team,
      personalIds: [9001],
      hits: [{ id: 'short', ownerId: 9001, move: '证据不足伤害' }],
    });
    assert.equal(short.ok, false);
    if (!short.ok) assert.match(short.issues[0].detail, /too few levels/);
    const wrong = service.create(role, {
      id: 'wrong',
      characters: team,
      personalIds: [9001],
      hits: [{ id: 'air', ownerId: 9001, move: '空中攻击伤害', damageId: '9001001001' }],
    });
    assert.equal(wrong.ok, false);
    if (!wrong.ok) {
      assert.equal(wrong.issues[0].path, 'hits.air.damageId');
      assert.match(wrong.issues[0].detail, /does not share/);
    }
    const unknown = service.create(role, {
      id: 'unknown',
      characters: team,
      personalIds: [9001],
      hits: [{ id: 'x', ownerId: 9001, move: '不存在的招式' }],
    });
    assert.equal(unknown.ok, false);
    if (!unknown.ok) assert.equal(unknown.issues[0].code, 'unknown-reference');
  });
});

test('an explicit damageId resolves an ambiguous segment without guessing', () => {
  withService(service => {
    const created = service.create(role, {
      id: 'chosen',
      characters: team,
      personalIds: [9001],
      hits: [{ id: 'air', ownerId: 9001, move: '空中攻击伤害', damageId: '9001005012' }],
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const read = service.read(role, 'chosen');
    assert.equal(read.ok, true);
    if (!read.ok) return;
    const first = read.value.rounds[0]?.steps[0]?.hits[0];
    assert.equal(first?.damageId, '9001005012');
    assert.equal(first?.move?.resolution, 'chosen');
    assert.deepEqual(first?.move?.candidates, ['9001005011', '9001005012']);
  });
});

test('a missing or mismatched cache is reported instead of substituted', () => {
  const missing: NanokaLookup = { character: () => undefined, weapon: () => undefined, sonata: () => undefined };
  const home = mkdtempSync(join(tmpdir(), 'wuwa-moves-'));
  try {
    const service = createCombatService({ home, nanoka: missing });
    const listed = service.moves(role, { character: 9001, version: '3.8', lang: 'zh' });
    assert.equal(listed.ok, false);
    if (!listed.ok) {
      assert.equal(listed.code, 'missing-input');
      assert.match(listed.notices[0], /not cached/);
    }
    const created = service.create(role, {
      id: 'no-cache',
      characters: team,
      personalIds: [9001],
      hits: [{ id: 'a4', ownerId: 9001, move: '普攻第四段伤害' }],
    });
    assert.equal(created.ok, false);
    if (!created.ok) assert.match(created.issues[0].detail, /are not cached/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
  const otherVersion: NanokaLookup = {
    character: id => (id === 9001 ? { version: '3.9', lang: 'zh', data: DETAIL } : undefined),
    weapon: () => undefined,
    sonata: () => undefined,
  };
  const mismatchHome = mkdtempSync(join(tmpdir(), 'wuwa-moves-'));
  try {
    const service = createCombatService({ home: mismatchHome, nanoka: otherVersion });
    const listed = service.moves(role, { character: 9001, version: '3.8', lang: 'zh' });
    assert.equal(listed.ok, false);
    if (!listed.ok) {
      assert.equal(listed.code, 'invalid');
      assert.equal(listed.issues[0].path, 'character.9001.version');
    }
    const unversioned = service.moves(role, { character: 9001 });
    assert.equal(unversioned.ok, false);
  } finally {
    rmSync(mismatchHome, { recursive: true, force: true });
  }
});

test('move expansion rejects fields that would silently change the matched entry', () => {
  const result = expandMoveHits(
    [
      { id: 'a', ownerId: 9001, move: '普攻第一段伤害', multiplierPercent: 50 },
      { id: 'b', ownerId: 9001, move: '普攻第二段伤害', damageId: '9001002001' },
      { id: 'c', ownerId: 9001, move: '普攻第二段伤害', segments: [5] },
      { id: 'd', ownerId: 9001, move: '普攻第二段伤害', segments: [0, 0] },
    ],
    {
      characters: [{ id: 9001 } as never],
      gameData: { kind: 'nanoka', version: '3.8', lang: 'zh' },
      nanoka,
    },
  );
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.deepEqual(
    result.issues.map(item => item.path),
    ['hits.a', 'hits.b.damageId', 'hits.c.segments', 'hits.d.segments'],
  );
});

test('the tool exposes the moves action and keeps read-back hits addressable', async () => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-moves-'));
  try {
    const service = createCombatService({ home, nanoka });
    const created = service.create(role, {
      id: 'tool',
      characters: team,
      personalIds: [9001],
      hits: [{ id: 'a4', ownerId: 9001, move: '普攻第四段伤害' }],
    });
    assert.equal(created.ok, true);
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
      { home, nanoka },
    );
    const exec = { signal: new AbortController().signal };
    await assert.rejects(tool.execute({ action: 'moves' }, exec), /参数|query/);
    const short = await tool.execute({ action: 'moves', query: { character: 9001 } }, exec);
    const full = await tool.execute({ action: 'moves', query: { character: 9001, full: true } }, exec);
    const catalog = short.detail as {
      moves: { label: string; segments: { percent: number; displayCount: number }[] }[];
    };
    assert.deepEqual(
      catalog.moves.find(row => row.label === '普攻第二段伤害')?.segments.map(s => [s.percent, s.displayCount]),
      [
        [ROW.compoundA[9] / 100, 1],
        [ROW.compoundB[9] / 100, 4],
      ],
    );
    const skill = await tool.execute({ action: 'moves', query: { character: 9001, skill: '常态攻击' } }, exec);
    assert.match(JSON.stringify(skill.detail), /落地后接第3段/);
    const passive = await tool.execute({ action: 'moves', query: { character: 9001, skill: '固有技能' } }, exec);
    const passiveDetail = passive.detail;
    assert.ok(passiveDetail && typeof passiveDetail === 'object' && 'skills' in passiveDetail);
    assert.ok(Array.isArray(passiveDetail.skills));
    assert.deepEqual(
      passiveDetail.skills.map(node => node.skillName),
      ['测试固有'],
    );
    assert.doesNotMatch(JSON.stringify(short.detail), /落地后接第3段/);
    assert.doesNotMatch(JSON.stringify(short.detail), /"candidates"/);
    assert.match(JSON.stringify(full.detail), /"candidates"/);
    const tune = { id: 'tune', ownerId: 1413, formula: 'tune' };
    const made = await tool.execute(
      {
        action: 'create',
        characters: [1413, 1211, 1209],
        rotation: {
          opener: { durationSeconds: 30, hits: [tune] },
          cycle: { durationSeconds: 25, repeat: 3, hits: [{ ...tune, ownerId: 1211 }] },
        },
      },
      exec,
    );
    assert.equal(made.ok, true);
    type Outline = {
      id: string;
      windowSeconds: number;
      rounds: {
        sameStepsAs?: string;
        steps?: { hits: { id: string; entryId?: string; ownerId: number; hits: number }[] }[];
      }[];
    };
    const plan = made.plan as Outline;
    assert.equal(plan.windowSeconds, 105);
    assert.deepEqual(
      plan.rounds.map(r => r.sameStepsAs ?? r.steps?.[0].hits[0].ownerId),
      [1413, 1211, 'round-2', 'round-2'],
    );
    const readRound = (roundId: string) => tool.execute({ action: 'read', planId: plan.id, query: { roundId } }, exec);
    const third = (await readRound('round-3')).plan as Outline;
    assert.equal(third.rounds[0].steps?.[0].hits[0].entryId, 'round-3::cycle-tune');
    assert.equal((await readRound('round-6')).ok, false);
    await tool.execute(
      { action: 'round', planId: plan.id, revision: 1, round: { roundId: 'round-3', hitCounts: { 'cycle-tune': 2 } } },
      exec,
    );
    const edited = (await tool.execute({ action: 'read', planId: plan.id }, exec)).plan as Outline;
    assert.equal(edited.rounds[2].steps?.[0].hits[0].hits, 2);
    assert.equal(edited.rounds[3].sameStepsAs, 'round-2');
    const listed = await tool.execute({ action: 'moves', query: { character: 9001, move: '普攻第四段伤害' } }, exec);
    assert.equal(listed.ok, true);
    const detail = listed.detail as {
      skills: { key: string; description: string }[];
      moves: { id: string; segments: { damageId?: string; resolution: string }[] }[];
      gameData: { version: string };
    };
    assert.equal(detail.gameData.version, '3.8');
    assert.deepEqual(
      detail.skills.map(skill => skill.key),
      ['1'],
    );
    assert.match(detail.skills[0].description, /落地后接第3段/);
    assert.equal(detail.moves[0]?.id, 'move:9001:1:3');
    assert.equal(detail.moves[0]?.segments[0]?.damageId, '9001004011');
    assert.equal(detail.moves[0]?.segments[0]?.resolution, 'duplicate');
    // The guest role has no saved plan; the frozen plan is only reachable through planId.
    const byPlan = await tool.execute({ action: 'moves', planId: 'guest-missing', query: { character: 9001 } }, exec);
    assert.equal(byPlan.ok, false);
    assert.equal(byPlan.code, 'not-found');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('real move links reach the tool and validate diagnoses an early segment without blocking a deliberate combo', async () => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-links-'));
  try {
    const nanokaReal = realNanoka();
    const service = createCombatService({ home, nanoka: nanokaReal });
    const listed = service.moves(role, { character: 1413, version: '3.8', lang: 'zh' });
    assert.equal(listed.ok, true);
    if (!listed.ok) return;
    assert.ok(listed.value.checklist.length > 0);
    assert.ok(
      listed.value.links.some(
        link =>
          link.kind === 'follow-up' &&
          link.from.some(row => row.label === '空中攻击·弦剑第三段伤害') &&
          link.to.some(row => row.label === '普攻·弦剑第三段伤害'),
      ),
    );
    const air3 = listed.value.moves.find(row => row.label === '空中攻击·弦剑第三段伤害');
    assert.deepEqual(
      air3?.links?.map(link => link.kind),
      ['follow-up'],
    );
    assert.deepEqual(
      air3?.links?.[0]?.to.map(row => row.label),
      ['普攻·弦剑第三段伤害'],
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
      { home, nanoka: nanokaReal },
    );
    const exec = { signal: new AbortController().signal };
    const compact = await tool.execute({ action: 'moves', query: { character: 1413 } }, exec);
    assert.equal(compact.ok, true);
    assert.deepEqual(JSON.parse(JSON.stringify(compact)), compact, 'DSH requires lossless JSON for move links');
    const detail = compact.detail as {
      links: { id: string; kind: string; quote: string; to: { label: string }[] }[];
      hints: { quote: string }[];
      skillsOmitted: number;
      moves: { label: string; links?: { kind: string; linkId: string }[] }[];
    };
    assert.ok(detail.links.some(link => link.kind === 'follow-up' && /落地后/.test(link.quote)));
    assert.ok(detail.hints.some(hint => /共鸣技能替换为浮声一刹·凌霄/.test(hint.quote)));
    assert.ok(detail.skillsOmitted > 0);
    const air = detail.moves.find(row => row.label === '空中攻击·弦剑第三段伤害');
    const follow = detail.links.find(link => link.id === air?.links?.[0].linkId);
    assert.equal(follow?.kind, 'follow-up');
    assert.deepEqual(
      follow?.to.map(row => row.label),
      ['普攻·弦剑第三段伤害'],
    );
    assert.doesNotMatch(JSON.stringify(compact), /"(damageId|resolve|attributes)":/);
    const full = await tool.execute(
      { action: 'moves', query: { character: 1413, move: '空中攻击·弦剑第三段伤害' } },
      exec,
    );
    const fullDetail = full.detail as { moves: { segments: { candidates: string[] }[] }[]; checklist: string[] };
    assert.ok(fullDetail.moves[0]?.segments[0]?.candidates.length);
    assert.ok(fullDetail.checklist.some(item => /Same-node candidates/.test(item)));

    const bad = service.validate(role, {
      characters: [1413, 1211, 1209],
      hits: [
        { step: '落地', id: 'air3', ownerId: 1413, move: '空中攻击·弦剑第三段伤害' },
        { step: '普攻', id: 'a1', ownerId: 1413, move: '普攻·弦剑第一段伤害' },
        { step: '普攻', id: 'a2', ownerId: 1413, move: '普攻·弦剑第二段伤害' },
      ],
    });
    assert.equal(bad.ok, true, bad.ok ? '' : bad.issues.map(item => item.detail).join('; '));
    if (!bad.ok) return;
    const followNotice = bad.notices.find(notice => notice.startsWith('move link: hit air3'));
    assert.ok(followNotice);
    assert.match(followNotice ?? '', /普攻·弦剑第三段伤害/);
    assert.match(followNotice ?? '', /普攻·弦剑第一段伤害/);
    assert.match(followNotice ?? '', /dummy combo/);

    const good = service.validate(role, {
      characters: [1413, 1211, 1209],
      hits: [
        { step: '落地', id: 'air3', ownerId: 1413, move: '空中攻击·弦剑第三段伤害' },
        { step: '普攻', id: 'a3', ownerId: 1413, move: '普攻·弦剑第三段伤害' },
      ],
    });
    assert.equal(good.ok, true);
    if (!good.ok) return;
    assert.equal(
      good.notices.some(notice => notice.startsWith('move link:')),
      false,
    );

    const enhanced = service.validate(role, {
      characters: [1413, 1211, 1209],
      hits: [
        { step: '重击', id: 'heavy', ownerId: 1413, move: '重击·弦剑伤害' },
        { step: '天钧', id: 'tj', ownerId: 1413, move: '天钧荡煞·昙体仙身伤害' },
      ],
    });
    assert.equal(enhanced.ok, true);
    if (!enhanced.ok) return;
    const enhanceNotice = enhanced.notices.find(notice => notice.startsWith('move link: hit tj'));
    assert.ok(enhanceNotice);
    assert.match(enhanceNotice ?? '', /base multiplier/);
    assert.match(enhanceNotice ?? '', /player-confirmed/);
    assert.match(enhanceNotice ?? '', /scaled variant/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
