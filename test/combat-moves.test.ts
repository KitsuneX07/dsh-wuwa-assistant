import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchMoveTree, parseMovePercentTerms, parseMoveTree, rowSegmentCurves } from '../src/shared/combat/moves.ts';
import { LEVELS, ROW, columnsOf, entry, DETAIL, REAL_FIXTURE } from './combat-moves-fixtures.ts';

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
