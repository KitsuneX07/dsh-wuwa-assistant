// Stage 8: named combat moves. The pure parse/match fixtures are synthetic, and the service cases use
// one synthetic resonator plus two bundled template members, so nothing here reads the operator cache.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Character } from '../src/shared/protocol.ts';
import type { CompactHit } from '../src/shared/combat/service.ts';
import type { SavedRow } from '../src/host/snapshot.ts';
import { matchMoveTree, parseMovePercentTerms, parseMoveTree, rowSegmentCurves } from '../src/shared/combat/moves.ts';
import { expandMoveHits } from '../src/host/combat/moves.ts';
import type { NanokaLookup } from '../src/host/combat/nanoka-read.ts';
import { createCombatService, roleKeyFor } from '../src/host/combat/service.ts';
import type { CombatRole } from '../src/host/combat/service.ts';
import { deserializeSnapshot, serializeSnapshot } from '../src/host/combat/snapshot.ts';
import { settle } from '../src/host/combat/index.ts';
import { readRecord } from '../src/host/combat/record-store.ts';
import { combatDirectory } from '../src/host/combat/record-store.ts';
import { combatTool, guestKey } from '../src/host/tools/combat.ts';
import { toolText } from '../src/host/tools/common.ts';

const text = toolText('zh');
const LEVELS = 20;
/** Ten-thousandth curve with the usual growth, so a level can be told from another. */
const curve = (base: number, step = 0.0852) =>
  Array.from({ length: LEVELS }, (_, index) => Math.round(base * (1 + step * index)));

const ROW = {
  first: curve(1644),
  compoundA: curve(1887),
  compoundB: curve(708),
  duplicate: curve(6438),
  ambiguous: curve(1488),
  absent: curve(5610),
  short: curve(3000),
  liberation: curve(1680),
  liberationEnd: curve(67200),
};

/** `param[0]`: one `a%+b%*N` string per level column. */
function columnsOf(segments: { curve: number[]; count?: number }[]): string[][] {
  return [
    Array.from({ length: LEVELS }, (_, level) =>
      segments
        .map(segment => {
          const count = segment.count ?? 1;
          return `${(segment.curve[level] / 100).toFixed(2)}%${count > 1 ? `*${count}` : ''}`;
        })
        .join('+'),
    ),
  ];
}

function entry(element: number, type: number, rate: number[]) {
  return { element, type, related_property: '攻击', rate_lv: rate };
}

const DETAIL = {
  id: 9001,
  skill_trees: {
    '1': {
      skill: {
        name: '测试布景',
        desc: '<color=Title>落地</color>后接第{1}段。\n倍率提升{0}，持续{2}秒。',
        param: ['100%', 3],
        type: '常态攻击',
        damage: {
          '9001001001': entry(2, 0, ROW.first),
          '9001002001': entry(2, 0, ROW.compoundA),
          '9001002002': entry(2, 0, ROW.compoundB),
          '9001004011': entry(2, 0, ROW.duplicate),
          '9001004021': entry(2, 0, ROW.duplicate),
          '9001005011': entry(2, 0, ROW.ambiguous),
          '9001005012': entry(2, 1, ROW.ambiguous),
          '9001007011': entry(2, 0, [ROW.short[0]]),
          '9001008011': entry(
            2,
            0,
            ROW.duplicate.map(value => value * 2),
          ),
          '9001009011': entry(0, 0, ROW.first),
        },
        level: {
          '1': { name: '普攻第一段伤害', param: columnsOf([{ curve: ROW.first }]) },
          '2': {
            name: '普攻第二段伤害',
            param: columnsOf([{ curve: ROW.compoundA }, { curve: ROW.compoundB, count: 4 }]),
          },
          '3': { name: '普攻第四段伤害', param: columnsOf([{ curve: ROW.duplicate }]) },
          '4': { name: '空中攻击伤害', param: columnsOf([{ curve: ROW.ambiguous }]) },
          '5': { name: '无匹配伤害', param: columnsOf([{ curve: ROW.absent }]) },
          '6': { name: '冷却时间', param: columnsOf([{ curve: ROW.first }]) },
          '7': { name: '证据不足伤害', param: columnsOf([{ curve: ROW.short }]) },
          '8': { name: '混合伤害', param: [['1000']] },
        },
      },
    },
    '2': {
      skill: {
        name: '测试解放',
        type: '共鸣解放',
        damage: {
          '9003100010': entry(2, 2, ROW.liberation),
          '9003100020': entry(2, 2, ROW.liberation),
          '9003100030': entry(2, 2, ROW.liberationEnd),
        },
        level: {
          '1': {
            name: '技能伤害',
            param: columnsOf([{ curve: ROW.liberation, count: 10 }, { curve: ROW.liberationEnd }]),
          },
        },
      },
    },
    '3': { skill: { name: '测试固有', type: '固有技能', damage: { '9003001001': entry(2, 0, ROW.first) } } },
  },
};

const LINK_DETAIL = {
  id: 9002,
  skill_trees: {
    '1': {
      skill: {
        name: '测试连招',
        type: '常态攻击',
        desc: [
          '<size=40><color=Title>测试普攻</color></size>',
          '连续攻击。',
          '<size=10></size>',
          '<size=40><color=Title>测试空中</color></size>',
          '施放测试空中第3段落地后，在一定时间内按下普攻，将会施放测试普攻第3段。',
          '<size=10></size>',
          '<size=40><color=Title>测试重击</color></size>',
          '施放该技能时，使下一次测试强化重击获得强化：伤害倍率提升{0}。',
          '<size=10></size>',
          '<size=40><color=Title>测试普攻</color></size>',
          '测试强化重击解锁前，该技能伤害倍率提升{0}。',
          '<size=10></size>',
          '拥有测试状态时，测试普攻第一段替换为测试普攻第三段。',
          '<size=10></size>',
          '施放隐藏连招后，短按普攻，将会施放不存在招式。',
        ].join('\n'),
        param: ['100%'],
        damage: {
          '9002001001': entry(2, 0, ROW.first),
          '9002002001': entry(2, 0, ROW.duplicate),
          '9002002002': entry(2, 0, ROW.duplicate),
          '9002003001': entry(2, 0, ROW.liberation),
          '9002004001': entry(2, 1, ROW.ambiguous),
          '9002005001': entry(2, 1, ROW.compoundB),
        },
        level: {
          '1': { name: '测试普攻第一段伤害', param: columnsOf([{ curve: ROW.first }]) },
          '2': { name: '测试普攻第三段伤害', param: columnsOf([{ curve: ROW.duplicate }]) },
          '3': { name: '测试空中第三段伤害', param: columnsOf([{ curve: ROW.liberation }]) },
          '4': { name: '测试强化重击伤害', param: columnsOf([{ curve: ROW.ambiguous }]) },
          '5': { name: '测试重击伤害', param: columnsOf([{ curve: ROW.compoundB }]) },
        },
      },
    },
  },
};

const REAL_FIXTURE = JSON.parse(readFileSync(new URL('./combat-moves-real-3.8-zh.json', import.meta.url), 'utf8')) as {
  Qingxiao: { id: number; name: string; version: string; lang: string; fetchedAt: string; data: unknown };
  Daniya: { id: number; name: string; version: string; lang: string; fetchedAt: string; data: unknown };
};

const erosionFixture = JSON.parse(readFileSync(new URL('./combat-erosion-3.8-zh.json', import.meta.url), 'utf8')) as {
  id: number;
  version: string;
  lang: string;
  data: unknown;
}[];

const lingyang = JSON.parse(
  readFileSync(new URL('./combat-lingyang-3.8-zh.json', import.meta.url), 'utf8'),
) as (typeof erosionFixture)[number];
function realNanoka(): NanokaLookup {
  return {
    character(id) {
      if (id === 1104) return lingyang;
      if (id === 1413) return REAL_FIXTURE.Qingxiao;
      if (id === 1211) return REAL_FIXTURE.Daniya;
      return erosionFixture.find(item => item.id === id);
    },
    weapon() {
      return undefined;
    },
    sonata() {
      return undefined;
    },
  };
}

function character(): Character {
  return {
    id: 9001,
    name: '测试共鸣者',
    level: 90,
    breach: 0,
    starLevel: 5,
    element: { id: 2, name: '热熔' },
    weaponType: { id: 1, name: '迅刀' },
    chainUnlocked: 0,
    skillBreakList: [],
    skills: [
      { type: '常态攻击', name: '测试布景', level: 10 },
      { type: '共鸣解放', name: '测试解放', level: 10 },
    ],
    chains: [],
    attributes: [
      { name: '攻击', value: '2000' },
      { name: '暴击', value: '50%' },
      { name: '暴击伤害', value: '200%' },
      { name: '防御', value: '1000' },
      { name: '生命', value: '10000' },
    ],
    echoes: { cost: 0, items: [] },
    weapon: {
      id: 21000001,
      name: '测试刃',
      typeId: 1,
      starLevel: 5,
      level: 90,
      breach: 0,
      resonanceLevel: 1,
      mainStats: [{ name: '攻击', value: '400' }],
    },
  };
}

function rows(): SavedRow[] {
  return [{ id: 9001, name: '测试共鸣者', character: character(), updatedAt: 1 }];
}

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

const role: CombatRole = { roleKey: roleKeyFor(['combat', 'moves']), roleName: '测试', rows: rows() };

function withService<T>(body: (service: ReturnType<typeof createCombatService>, home: string) => T): T {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-moves-'));
  try {
    return body(createCombatService({ home, nanoka }), home);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------------------------
// Pure parse and match

test('parses damage rows, segments and display counts without inventing hits', () => {
  const tree = parseMoveTree(DETAIL, { id: 9001, name: '测试共鸣者' });
  assert.equal(tree.metaRows, 1);
  const damage = tree.rows.filter(row => row.kind === 'damage');
  assert.equal(damage.length, 7);
  assert.equal(tree.rows.filter(row => row.kind === 'unparseable').length, 1);
  const compound = damage.find(row => row.label === '普攻第二段伤害');
  assert.deepEqual(
    compound?.segments.map(segment => segment.display),
    ['18.87%', '7.08%*4'],
  );
  assert.deepEqual(
    compound?.segments.map(segment => segment.displayCount),
    [1, 4],
  );
  assert.equal(compound?.segments[0]?.countsPerLevel.length, LEVELS);
  assert.equal(damage.find(row => row.label === '普攻第二段伤害')?.columns, LEVELS);
  assert.equal(parseMovePercentTerms('8.76%*3+26.28%')?.length, 2);
  assert.equal(parseMovePercentTerms('18'), undefined);
  assert.equal(rowSegmentCurves(['12%', '13']), undefined);
});

test('matches every segment inside its own node and classifies the outcome', () => {
  const matched = matchMoveTree(parseMoveTree(DETAIL, { id: 9001, name: '测试共鸣者' }));
  const byLabel = new Map(matched.rows.filter(row => row.kind === 'damage').map(row => [row.label, row]));
  assert.deepEqual(
    [...byLabel.values()].map(row => [row.label, row.status]),
    [
      ['普攻第一段伤害', 'resolved'],
      ['普攻第二段伤害', 'resolved'],
      ['普攻第四段伤害', 'duplicate'],
      ['空中攻击伤害', 'review'],
      ['无匹配伤害', 'review'],
      ['证据不足伤害', 'review'],
      ['技能伤害', 'duplicate'],
    ],
  );
  const duplicate = byLabel.get('普攻第四段伤害')?.segments[0];
  assert.equal(duplicate?.status, 'duplicate');
  assert.deepEqual(duplicate?.candidates, ['9001004011', '9001004021']);
  assert.deepEqual(duplicate?.attributes, ['2|0|攻击']);
  const ambiguous = byLabel.get('空中攻击伤害')?.segments[0];
  assert.equal(ambiguous?.status, 'ambiguous');
  assert.deepEqual(ambiguous?.attributes, ['2|0|攻击', '2|1|攻击']);
  // The parent skill type accepts both candidates here, so the hint cannot decide it either.
  assert.equal(ambiguous?.expectedTypeCandidates.length, 2);
  assert.equal(byLabel.get('无匹配伤害')?.segments[0]?.status, 'unmatched');
  const short = byLabel.get('证据不足伤害')?.segments[0];
  assert.equal(short?.status, 'unique');
  assert.equal(short?.lowEvidence, true);
  assert.equal(short?.comparableLevels, 1);
  assert.equal(byLabel.get('普攻第一段伤害')?.segments[0]?.maxResidual, 0);
});

test('reports unreachable entries by cause and never turns a scale into a move', () => {
  const matched = matchMoveTree(parseMoveTree(DETAIL, { id: 9001, name: '测试共鸣者' }));
  const coverage = matched.coverage;
  assert.equal(coverage.entries, 14);
  assert.equal(coverage.reachableEntries, 11);
  assert.equal(coverage.orphanEntries, 3);
  assert.deepEqual(coverage.orphanKinds, {
    placeholder: 1,
    'no-rows': 1,
    'short-curve': 0,
    scaled: 1,
    offset: 0,
    unmapped: 0,
  });
  assert.equal(matched.entries.find(item => item.id === '9001008011')?.orphanKind, 'scaled');
  assert.equal(typeof matched.entries.find(item => item.id === '9001008011')?.scale, 'number');
  // The node-3 entry shares the first row's curve but is in another node, so it is not a candidate.
  assert.equal(matched.entries.find(item => item.id === '9003001001')?.orphanKind, 'no-rows');
  assert.equal(coverage.unique + coverage.duplicate + coverage.ambiguous + coverage.unmatched, coverage.segments);
  assert.equal(coverage.segments, 9);
});

test('extracts follow-up, enhancement, replacement and conditional boost hints with unresolved text preserved', () => {
  const matched = matchMoveTree(parseMoveTree(LINK_DETAIL, { id: 9002, name: '测试连招者' }));
  const byLabel = (label: string) => matched.rows.find(row => row.label === label);
  const follow = matched.links.find(link => link.kind === 'follow-up');
  assert.ok(follow);
  assert.deepEqual(
    follow?.from.map(row => row.label),
    ['测试空中第三段伤害'],
  );
  assert.deepEqual(
    follow?.to.map(row => row.label),
    ['测试普攻第三段伤害'],
  );
  assert.match(follow?.when ?? '', /落地后.*按下普攻/);
  assert.match(follow?.quote ?? '', /将会施放测试普攻第3段/);
  const enhancement = matched.links.find(link => link.kind === 'enhancement');
  assert.deepEqual(
    enhancement?.from.map(row => row.label),
    ['测试重击伤害'],
  );
  assert.deepEqual(
    enhancement?.to.map(row => row.label),
    ['测试强化重击伤害'],
  );
  assert.match(enhancement?.effect ?? '', /伤害倍率提升100%/);
  assert.deepEqual(enhancement?.params, [{ index: 0, value: '100%' }]);
  const replacement = matched.links.find(link => link.kind === 'replacement');
  assert.deepEqual(
    replacement?.from.map(row => row.label),
    ['测试普攻第一段伤害'],
  );
  assert.deepEqual(
    replacement?.to.map(row => row.label),
    ['测试普攻第三段伤害'],
  );
  const boost = matched.links.find(link => link.kind === 'conditional-boost');
  assert.deepEqual(boost?.to.map(row => row.label).sort(), ['测试普攻第三段伤害', '测试普攻第一段伤害'].sort());
  assert.match(boost?.when ?? '', /解锁前/);
  const hint = matched.hints.find(item => item.quote.includes('隐藏连招'));
  assert.ok(hint);
  assert.match(hint?.quote ?? '', /不存在招式/);
  assert.match(hint?.reason ?? '', /does not match|no target/);
  assert.ok(byLabel('测试普攻第三段伤害')?.segments[0]?.status === 'duplicate');
});

test('real Nanoka 3.8 Qingxiao and Daniya rows produce follow-up and enhancement links without confusing candidates', () => {
  const qingxiao = matchMoveTree(parseMoveTree(REAL_FIXTURE.Qingxiao.data, { id: 1413, name: '清宵' }));
  const qingFollow = qingxiao.links.find(
    link => link.kind === 'follow-up' && link.from.some(row => row.label === '空中攻击·弦剑第三段伤害'),
  );
  assert.deepEqual(
    qingFollow?.to.map(row => row.label),
    ['普攻·弦剑第三段伤害'],
  );
  assert.match(qingFollow?.quote ?? '', /落地后.*将会施放普攻·弦剑第3段/);
  assert.equal(
    qingxiao.links.some(
      link =>
        link.kind === 'follow-up' &&
        link.from.some(row => row.label === '空中攻击·弦剑第一段伤害' || row.label === '空中攻击·弦剑第二段伤害'),
    ),
    false,
  );
  const skillFollow = qingxiao.links.find(
    link => link.kind === 'follow-up' && link.from.some(row => row.label === '浮声一刹·行罚伤害'),
  );
  assert.deepEqual(
    skillFollow?.to.map(row => row.label),
    ['普攻·弦剑第四段伤害'],
  );
  const enhancement = qingxiao.links.find(link => link.kind === 'enhancement');
  assert.deepEqual(
    enhancement?.from.map(row => row.label),
    ['重击·弦剑伤害'],
  );
  assert.deepEqual(
    enhancement?.to.map(row => row.label),
    ['天钧荡煞·昙体仙身伤害'],
  );
  assert.match(enhancement?.effect ?? '', /伤害倍率提升100%/);
  assert.deepEqual(enhancement?.params, [{ index: 7, value: '100%' }]);
  const selfBoost = qingxiao.links.find(
    link => link.kind === 'conditional-boost' && link.to.some(row => row.label === '普攻·昙体仙身第一段伤害'),
  );
  assert.equal(selfBoost?.to.length, 4);
  assert.match(selfBoost?.effect ?? '', /伤害倍率提升100%/);

  const daniya = matchMoveTree(parseMoveTree(REAL_FIXTURE.Daniya.data, { id: 1211, name: '达妮娅' }));
  const exile = daniya.links.find(
    link => link.kind === 'follow-up' && link.from.some(row => row.label === '放逐·幻灭之形第一段伤害'),
  );
  assert.deepEqual(
    exile?.to.map(row => row.label),
    ['放逐·幻灭之形第二段伤害'],
  );
  const dodge = daniya.links.find(
    link => link.kind === 'follow-up' && link.from.some(row => row.label === '闪避反击·幻灭之形伤害'),
  );
  assert.deepEqual(
    dodge?.to.map(row => row.label).sort(),
    ['普攻·幻灭之形第四段伤害', '空中攻击·幻灭之形第四段伤害'].sort(),
  );
  assert.match(dodge?.note ?? '', /alternatives/);
  const fourth = daniya.rows.find(row => row.label === '普攻·布景之形第四段伤害');
  assert.equal(fourth?.status, 'duplicate');
  assert.deepEqual(fourth?.segments[0]?.candidates, ['1211004011', '1211004021']);
  assert.equal(
    daniya.links.some(
      link =>
        link.kind === 'follow-up' &&
        link.from.some(row => row.label === '普攻·布景之形第一段伤害' || row.label === '普攻·布景之形第二段伤害'),
    ),
    false,
  );
  assert.ok(daniya.links.every(link => [...link.from, ...link.to].every(row => row.id.startsWith('move:'))));
  const replaceHint = daniya.hints.find(hint => hint.quote.includes('轻唤·幻灭之形替换为放逐·幻灭之形'));
  assert.ok(replaceHint);
  assert.deepEqual(
    replaceHint?.candidates?.map(candidate => candidate.label).sort(),
    ['放逐·幻灭之形第一段伤害', '放逐·幻灭之形第二段伤害'].sort(),
  );
});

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

const arena = ['A', 'B', 'C', 'D'].map(id => ({ id, level: 100, resistance: { 气动: 20, 热熔: 20 } }));

test('15.3 wind stacks belong to the enemy, are read before damage and clear after one cast', () => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-wind-'));
  try {
    const service = createCombatService({ home, nanoka: realNanoka() });
    const hit = (id: string, ownerId: number, move: string, enemyId = 'A') => ({
      id,
      ownerId,
      move,
      enemyId,
      step: 'combo',
      displayHits: true,
    });
    const hits = [
      hit('chord', 1407, 'move:1407:7:1'),
      hit('other', 1407, 'move:1407:6:1', 'B'),
      hit('future', 1409, 'move:1409:6:22'),
      hit('past', 1409, 'move:1409:6:9'),
      hit('blade', 1409, 'move:1409:3:31'),
      hit('again', 1407, 'move:1407:6:1'),
    ];
    const input = (resolve = 120, aero = 0) => ({
      characters: [1407, 1409, 1209],
      enemies: arena.slice(0, 2),
      rotation: { cycle: { hits, repeat: 1, durationSeconds: 30 } },
      edits: [
        {
          op: 'set-state-model',
          state: {
            actionResources: 'v2',
            initialTargets: [
              { enemyId: 'A', aero, aeroMax: 8 },
              { enemyId: 'B', aero: 0, aeroMax: 3 },
            ],
            initialResources: [{ characterId: 1409, resources: { 决意: resolve } }],
          },
        },
      ],
    });
    const made = service.create(role, { ...input(), id: 'wind' });
    assert.ok(made.ok, JSON.stringify(made));
    const state = service.state(role, 'wind');
    assert.ok(state.ok);
    assert.deepEqual(
      state.value.report.targetActions?.map(a => [a.enemyId, a.before.aero, a.after.aero]),
      [
        ['A', 0, 1],
        ['B', 0, 1],
        ['A', 1, 1],
        ['A', 1, 3],
        ['A', 3, 0],
        ['A', 0, 1],
      ],
    );
    assert.equal(
      state.value.report.characters.find(c => c.characterId === 1409)?.resources.find(r => r.resource === '决意')
        ?.value,
      0,
    );
    const record = readRecord(combatDirectory(home), role.roleKey, 'wind');
    assert.ok(record);
    const saved = deserializeSnapshot(serializeSnapshot(record.baseline));
    assert.ok(saved.ok);
    const report = settle(saved.snapshot);
    const blade = report.entries.find(item => item.entryId.endsWith('blade'));
    assert.ok(blade);
    assert.equal(blade.hits, 7);
    assert.deepEqual(
      report.entries.flatMap(item =>
        item.effects
          .filter(e => e.applied && e.rule?.definitionId === 'cartethyia.blade.erosion')
          .map(e => [item.entryId, e.value]),
      ),
      [[blade.entryId, 60]],
    );
    const detail = service.detail(role, 'wind', blade.entryId);
    assert.ok(detail.ok);
    assert.deepEqual(detail.value.target, { enemyId: 'A', aero: 3, aeroMax: 8 });
    const trial = service.trial(role, 'wind', { character: 1409, chains: 6 });
    assert.ok(trial.ok, JSON.stringify(trial));
    assert.ok(
      trial.value.comparison.checks.states.changes.some(line => line.includes('again') && line.includes('aero=8/8')),
    );
    const plan = structuredClone(saved.snapshot.plan);
    assert.ok(plan?.state?.initialTargets);
    plan.state.bladeFill = 'after';
    const late = service.trial(role, 'wind', { character: 1409, chains: 6, plan });
    assert.ok(late.ok);
    assert.ok(
      late.value.comparison.checks.states.changes.some(line => line.includes('again') && line.includes('aero=8/8')),
    );
    assert.ok(!late.value.comparison.checks.states.changes.some(line => line.includes('blade')));
    plan.state.initialTargets[0].aero = 5;
    const full = structuredClone(saved.snapshot);
    full.plan = plan;
    assert.equal(
      settle(full)
        .entries.find(item => item.entryId === blade.entryId)
        ?.effects.find(e => e.applied && e.rule?.definitionId === 'cartethyia.blade.erosion')?.value,
      100,
    );
    const changed = service.trial(role, 'wind', { plan });
    assert.ok(changed.ok);
    assert.ok(
      changed.value.comparison.checks.states.changes.some(line => line.includes('blade') && line.includes('aero=8/8')),
    );
    const baseline = service.calculate(role, 'wind');
    assert.ok(baseline.ok);
    assert.equal(baseline.value.expected, report.totals.expected);
    assert.equal(service.validate(role, input(119)).ok, false);
    assert.equal(service.validate(role, input(120, 9)).ok, false);
    for (const enemyId of ['', 'X']) {
      const bad = structuredClone(input());
      bad.rotation.cycle.hits[0].enemyId = enemyId;
      assert.equal(service.validate(role, bad).ok, false);
    }
    const bad = structuredClone(input());
    bad.edits[0].state.initialTargets[1].enemyId = 'A';
    assert.equal(service.validate(role, bad).ok, false);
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
test('15.3 combat tool keeps enemy IDs and filters target history across repeated rounds', async () => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-target-tool-'));
  try {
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
    const exec = { signal: new AbortController().signal };
    const enemies = arena.slice(0, 2);
    const args = {
      planId: 'target-tool',
      characters: [1407, 1409, 1209],
      enemies,
      rotation: {
        cycle: {
          durationSeconds: 15,
          repeat: 2,
          hits: enemies.map(({ id }) => ({ id, enemyId: id, ownerId: 1407, move: 'move:1407:6:1' })),
        },
      },
      edits: [
        {
          op: 'set-state-model',
          state: {
            actionResources: 'v2',
            initialTargets: enemies.map(({ id }) => ({ enemyId: id, aero: 0, aeroMax: 3 })),
          },
        },
      ],
    };
    const created = await tool.execute({ ...args, action: 'create' }, exec);
    assert.ok(created.ok, JSON.stringify(created));
    const read = await tool.execute({ action: 'read', planId: args.planId, query: { roundId: 'round-2' } }, exec);
    assert.ok(read.ok);
    assert.match(JSON.stringify(read.plan), /"enemyId":"B"/);
    const state = await tool.execute(
      { action: 'state', planId: args.planId, query: { enemyId: 'B', roundId: 'round-2' } },
      exec,
    );
    assert.ok(state.ok);
    assert.deepEqual(state, JSON.parse(JSON.stringify(state)));
    const ownerState = await tool.execute({ action: 'state', planId: args.planId, query: { characterId: 1407 } }, exec);
    assert.ok(ownerState.ok);
    assert.deepEqual(ownerState, JSON.parse(JSON.stringify(ownerState)));
    const detail = state.detail as {
      report: { targetActions: { enemyId: string; before: { aero: number }; after: { aero: number } }[] };
    };
    assert.deepEqual(
      detail.report.targetActions.map(a => [a.enemyId, a.before.aero, a.after.aero]),
      [['B', 1, 2]],
    );
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('15.3 direct defeat carries the highest lock and focus transfers only once per enemy after damage', () => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-targets-'));
  try {
    const service = createCombatService({ home, nanoka: realNanoka() });
    const hit = (id: string, enemyId: string, defeat = false) => ({
      id,
      enemyId,
      defeat,
      ownerId: 1211,
      element: 2,
      damageType: 0,
      multiplierPercent: 100,
      step: 'combo',
    });
    const hits: CompactHit[] = [
      hit('kill', 'A', true),
      hit('transfer', 'B'),
      hit('repeat', 'B'),
      { id: 'illusion', enemyId: 'B', ownerId: 1413, move: 'move:1413:7:24', step: 'combo' },
      hit('low', 'C', true),
      hit('high', 'D', true),
    ];
    const input = {
      characters: [1413, 1211, 1209],
      enemies: arena,
      rotation: { cycle: { repeat: 1, durationSeconds: 30, hits } },
      edits: [
        {
          op: 'set-state-model',
          state: {
            actionResources: 'v2',
            initialTargets: arena.map(({ id }, i) => ({ enemyId: id, heartLock: [8, 0, 3, 12][i] })),
            initialResources: [{ characterId: 1413, resources: { 凝识: 0 } }],
          },
        },
      ],
    };
    const made = service.create(role, { ...input, id: 'focus' });
    assert.ok(made.ok, JSON.stringify(made));
    const state = service.state(role, 'focus');
    assert.ok(state.ok);
    assert.deepEqual(
      state.value.report.targetActions?.map(a => [a.before.heartLock, a.after.heartLock, a.focusAfter]),
      [
        [8, 8, 8],
        [0, 8, 8],
        [8, 8, 8],
        [8, 8, 8],
        [3, 11, 8],
        [12, 15, 12],
      ],
    );
    const record = readRecord(combatDirectory(home), role.roleKey, 'focus');
    assert.ok(record);
    const restored = deserializeSnapshot(serializeSnapshot(record.baseline));
    assert.ok(restored.ok);
    const values = () =>
      settle(restored.snapshot)
        .entries.filter(entry => entry.entryId.includes('illusion'))
        .map(entry =>
          entry.effects
            .filter(e => e.applied && e.rule?.definitionId === 'qingxiao.heart-lock.deepen')
            .reduce((sum, e) => sum + e.value, 0),
        );
    assert.deepEqual(values(), [51, 51]);
    const initial = restored.snapshot.plan?.state?.initialResources?.[0];
    assert.ok(initial);
    initial.resources.凝识 = 1;
    const steps = restored.snapshot.plan?.templates[0].steps;
    assert.ok(steps);
    steps[0].hits[0].formula = 'triggered';
    assert.deepEqual(values(), [7, 7]);
    const dead = structuredClone(input);
    dead.rotation.cycle.hits.push(hit('dead', 'A'));
    assert.equal(service.validate(role, dead).ok, false);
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
