import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assemblePlan } from '../src/host/combat/assemble.ts';
import {
  addMechanism,
  confirmMechanismState,
  inspectDamageParameters,
  selectMechanismEntries,
  setMechanismParameter,
  setMechanismTargets,
} from '../src/host/combat/index.ts';
import type { CombatSnapshot } from '../src/shared/combat/contracts.ts';
import { deserializeSnapshot, serializeSnapshot } from '../src/host/combat/snapshot.ts';
import { settle } from '../src/host/combat/index.ts';
import { entry, sanhuaCharacter } from './combat-fixtures.ts';
import { withSnapshot, qingxiaoCharacter } from './combat-mechanics-fixtures.ts';

function qingxiaoEntry(id: string, skillName: string, skillType = '共鸣回路') {
  return entry({
    id,
    ownerId: 1413,
    damageType: 0,
    canCrit: false,
    skill: { type: skillType, name: skillName },
    multiplier: { kind: 'manual', percent: 1000 },
  });
}

function qingxiaoSnapshot(entries = true) {
  const character = qingxiaoCharacter();
  const rows = entries
    ? [
        qingxiaoEntry('illusion-a1', '普攻·昙体仙身'),
        qingxiaoEntry('tianjun', '重击·天钧荡煞·昙体仙身'),
        qingxiaoEntry('sword-a1', '普攻·弦剑', '常态攻击'),
      ]
    : [];
  return withSnapshot({ characters: [character], entries: rows });
}

const QINGXIAO_HEART_LOCK_IN_SCOPE = [
  '1413070010', // 重击·弦剑
  '1413080010', // 普攻·昙体仙身第一段
  '1413081010', // 普攻·昙体仙身第二段
  '1413082010', // 普攻·昙体仙身第三段
  '1413083010', // 普攻·昙体仙身第四段
  '14130120040', // 闪避反击·昙体仙身
  '14130100010', // 重击·天钧荡煞·昙体仙身
  '1413014001', // 共鸣解放·天光云影沧澜兴
];

/** 未被两条清宵规则覆盖的相邻招式与已放大变体，均须保持原伤。 */
const QINGXIAO_NEAR_MISS = [
  '1413010010', // 普攻·弦剑第一段
  '1413050010', // 浮声一刹·行罚
  '14130150010', // 变奏技能·改韵易调
  '1413011001', // 空中下落攻击
  '1413080011', // 普攻·昙体仙身第一段的 2 倍变体
  '1413070012', // 重击·弦剑的 1.4 倍变体
];

function qingxiaoAssembly(damageIds: string[]): CombatSnapshot {
  const built = assemblePlan({
    characters: [1413, 1211, 1209],
    rows: [],
    rotation: {
      cycle: {
        repeat: 1,
        durationSeconds: 25,
        hits: damageIds.map((damageId, i) => ({ id: `h${i}`, step: 's', ownerId: 1413, damageId, hits: 1 })),
      },
    },
  }).result;
  if (!built.ok) throw Error(JSON.stringify(built.issues));
  return built.snapshot;
}

function qingxiaoRatio(base: ReturnType<typeof settle>, report: ReturnType<typeof settle>, index: number): number {
  const entryId = `round-1::cycle-h${index}`;
  const before = base.entries.find(item => item.entryId === entryId)?.perHit?.nonCrit ?? 0;
  const after = report.entries.find(item => item.entryId === entryId)?.perHit?.nonCrit ?? 0;
  return after / before;
}

test('清宵心识锁定只加深列举技能，前七层额外加成由层数换算而不另设参数', () => {
  const damageIds = [...QINGXIAO_HEART_LOCK_IN_SCOPE, ...QINGXIAO_NEAR_MISS];
  const base = settle(qingxiaoAssembly(damageIds));
  const added = addMechanism(qingxiaoAssembly(damageIds), {
    definitionId: 'qingxiao.heart-lock.deepen',
    characterId: 1413,
  });
  assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
  if (!added.ok) return;
  const view = inspectDamageParameters(added.snapshot, 'round-1::cycle-h1');
  assert.equal(view.ok, true);
  if (!view.ok) return;
  const rule = view.value.mechanisms[0];
  assert.equal(rule?.definitionVersion, '2.0.0');
  assert.deepEqual(
    rule?.parameters.map(item => item.name),
    ['心识锁定层数'],
  );
  assert.equal(rule?.parameters[0]?.allowed.max, 15);
  assert.equal(rule?.parameters[0]?.affectedEntries.length, QINGXIAO_HEART_LOCK_IN_SCOPE.length);

  const outOfRange = setMechanismParameter(added.snapshot, {
    mechanism: '心识锁定伤害加深',
    parameter: '心识锁定层数',
    value: 16,
  });
  assert.equal(outOfRange.ok, false);
  assert.match(outOfRange.issues[0]?.detail ?? '', /0–15/);
  assert.equal(JSON.stringify(outOfRange.snapshot), JSON.stringify(added.snapshot));

  const threeUnconfirmed = setMechanismParameter(added.snapshot, {
    mechanism: '心识锁定伤害加深',
    parameter: '心识锁定层数',
    value: 3,
  });
  assert.equal(threeUnconfirmed.ok, true);
  if (!threeUnconfirmed.ok) return;
  // Filling the layers parameter does not confirm the condition; unknown stays uncounted.
  const unconfirmedReport = settle(threeUnconfirmed.snapshot);
  assert.equal(unconfirmedReport.totals.expected, base.totals.expected);
  assert.ok(unconfirmedReport.issues.some(issue => issue.code === 'mechanism-condition'));
  const threeConfirmed = confirmMechanismState(
    threeUnconfirmed.snapshot,
    'qingxiao.heart-lock.deepen:1413',
    '2026-12-14T00:00:00.000Z',
    '玩家明确：目标当前有3层心识锁定',
  );
  assert.equal(threeConfirmed.ok, true);
  if (!threeConfirmed.ok) return;
  const three = { snapshot: threeConfirmed.snapshot };
  const report = settle(three.snapshot);
  // 3 层 × 2% + 前 3 层 × 5% = 21% 加深。
  for (const index of QINGXIAO_HEART_LOCK_IN_SCOPE.keys()) {
    assert.ok(Math.abs(qingxiaoRatio(base, report, index) - 1.21) < 0.02, `h${index}`);
  }
  for (const index of QINGXIAO_NEAR_MISS.keys()) {
    const offset = QINGXIAO_HEART_LOCK_IN_SCOPE.length + index;
    assert.ok(Math.abs(qingxiaoRatio(base, report, offset) - 1) < 1e-9, `h${offset}`);
  }
  // 两条运算（每层 2% 与前七层 5%）都归因到同一条规则，不覆盖也不重复实例。
  const attributed = report.entries[0]?.effects.filter(
    effect => effect.applied && effect.rule?.definitionId === 'qingxiao.heart-lock.deepen',
  );
  assert.deepEqual(
    attributed?.map(effect => effect.kind),
    ['damageAmplify', 'damageAmplify'],
  );
  const saved = deserializeSnapshot(serializeSnapshot(three.snapshot));
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  const resettled = settle(saved.snapshot);
  assert.deepEqual(
    resettled.entries.map(item => item.perHit?.nonCrit),
    report.entries.map(item => item.perHit?.nonCrit),
  );

  const tenUnconfirmed = setMechanismParameter(three.snapshot, {
    mechanism: '心识锁定伤害加深',
    parameter: '心识锁定层数',
    value: 10,
  });
  assert.equal(tenUnconfirmed.ok, true);
  if (!tenUnconfirmed.ok) return;
  assert.ok(settle(tenUnconfirmed.snapshot).issues.some(issue => issue.code === 'mechanism-stale'));
  const tenConfirmed = confirmMechanismState(
    tenUnconfirmed.snapshot,
    'qingxiao.heart-lock.deepen:1413',
    '2026-12-14T00:01:00.000Z',
    '玩家重新确认：目标当前有10层心识锁定',
  );
  assert.equal(tenConfirmed.ok, true);
  if (!tenConfirmed.ok) return;
  // 10 层 × 2% + 前 7 层（封顶）× 5% = 55%，不能按 10 层算 70%。
  const capped = settle(tenConfirmed.snapshot);
  assert.ok(Math.abs(qingxiaoRatio(base, capped, 0) - 1.55) < 0.02, String(qingxiaoRatio(base, capped, 0)));
});

test('清宵昙体普攻倍率提升只作用于基础分段，需显式声明受益分段且不预设全程覆盖', () => {
  const damageIds = [
    '1413080010',
    '1413081010',
    '1413082010',
    '1413083010',
    '14130120040',
    '14130100010',
    '1413080011',
  ];
  const base = settle(qingxiaoAssembly(damageIds));
  const added = addMechanism(qingxiaoAssembly(damageIds), {
    definitionId: 'qingxiao.illusion-basic.multiplier',
    characterId: 1413,
  });
  assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
  if (!added.ok) return;
  const instanceId = 'qingxiao.illusion-basic.multiplier:1413';
  const pending = settle(added.snapshot);
  assert.equal(pending.totals.expected, base.totals.expected);
  assert.ok(
    pending.issues.some(
      item =>
        item.code === 'mechanism-entry-selection' && item.severity === 'assumption' && /受益分段/.test(item.detail),
    ),
  );

  const outside = selectMechanismEntries(added.snapshot, { instanceId, entryIds: ['round-1::cycle-h4'] });
  assert.equal(outside.ok, false);
  assert.match(outside.issues[0]?.detail ?? '', /范围外/);

  const selected = selectMechanismEntries(added.snapshot, {
    instanceId,
    entryIds: ['round-1::cycle-h0', 'round-1::cycle-h2'],
  });
  assert.equal(selected.ok, true, selected.ok ? '' : selected.issues.map(item => item.detail).join('; '));
  if (!selected.ok) return;
  // Selecting only some segments does not confirm the trigger/coverage condition by itself.
  const selectedUnconfirmed = settle(selected.snapshot);
  assert.equal(selectedUnconfirmed.totals.expected, base.totals.expected);
  assert.ok(selectedUnconfirmed.issues.some(item => item.code === 'mechanism-condition'));
  const confirmed = confirmMechanismState(
    selected.snapshot,
    instanceId,
    '2026-12-14T00:00:00.000Z',
    '玩家明确：仅第一轮昙体普攻第一段与第三段享受解锁前倍率提升',
  );
  assert.equal(confirmed.ok, true);
  if (!confirmed.ok) return;
  const report = settle(confirmed.snapshot);
  // 只有声明的两段翻倍；同技能未选分段、闪避反击、天钧与 2 倍变体都保持原伤。
  assert.ok(Math.abs(qingxiaoRatio(base, report, 0) - 2) < 0.02);
  assert.ok(Math.abs(qingxiaoRatio(base, report, 2) - 2) < 0.02);
  for (const index of [1, 3, 4, 5, 6]) {
    assert.ok(Math.abs(qingxiaoRatio(base, report, index) - 1) < 0.02, `h${index}`);
  }
  assert.equal(
    report.entries[0]?.effects.find(effect => effect.applied && effect.kind === 'multiplierBoost')?.rule?.definitionId,
    'qingxiao.illusion-basic.multiplier',
  );
  const restored = deserializeSnapshot(serializeSnapshot(confirmed.snapshot));
  assert.equal(restored.ok, true);
  if (restored.ok) {
    assert.deepEqual(
      settle(restored.snapshot).entries.map(item => item.perHit?.nonCrit),
      report.entries.map(item => item.perHit?.nonCrit),
    );
  }
});

test('清宵天钧按无相心剑的确切基础分段强化，不重复加成或泄漏至下次施放', () => {
  const result = assemblePlan({
    characters: [1413, 1211, 1209],
    rows: [],
    rotation: {
      cycle: {
        repeat: 2,
        durationSeconds: 25,
        hits: ['14130100010', '14130100030', '14130100020', '14130100031', '1413080010'].map((damageId, i) => ({
          id: `h${i}`,
          step: i < 2 ? '强化天钧' : '其他',
          ownerId: 1413,
          damageId,
          hits: i === 0 ? 9 : 1,
        })),
      },
    },
  }).result;
  if (!result.ok) throw Error(JSON.stringify(result.issues));
  const base = settle(result.snapshot);
  const definitionId = 'qingxiao.tianjun.empowered';
  const added = addMechanism(result.snapshot, { definitionId, characterId: 1413 });
  if (!added.ok) throw Error(JSON.stringify(added.issues));
  const entryIds = ['round-1::cycle-h0', 'round-1::cycle-h1', 'round-2::cycle-h2'];
  const view = inspectDamageParameters(added.snapshot, entryIds[0]);
  assert.equal(view.ok && view.value.mechanisms[0]?.selectionRequired, true);
  assert.equal(settle(added.snapshot).totals.expected, base.totals.expected);
  const instanceId = `${definitionId}:1413`;
  assert.equal(selectMechanismEntries(added.snapshot, { instanceId, entryIds: ['round-1::cycle-h3'] }).ok, false);
  const selected = selectMechanismEntries(added.snapshot, { instanceId, entryIds });
  if (!selected.ok) throw Error(JSON.stringify(selected.issues));
  assert.equal(settle(selected.snapshot).totals.expected, base.totals.expected);
  const confirmed = confirmMechanismState(
    selected.snapshot,
    instanceId,
    '2026-12-14T00:00:00.000Z',
    '玩家明确：每次弦剑后未切人的下一次天钧为基础分段受益',
  );
  if (!confirmed.ok) throw Error(JSON.stringify(confirmed.issues));
  const saved = deserializeSnapshot(serializeSnapshot(confirmed.snapshot));
  if (!saved.ok) throw Error(JSON.stringify(saved.issues));
  const report = settle(saved.snapshot);
  assert.equal(report.entries.length, 10);
  for (const [i, hit] of report.entries.entries()) {
    const before = base.entries[i].perHit?.nonCrit ?? 0;
    assert.ok(before > 0);
    const ratio = (hit.perHit?.nonCrit ?? 0) / before;
    assert.ok(Math.abs(ratio - (entryIds.includes(hit.entryId) ? 2 : 1)) < 0.01, hit.entryId);
  }
});

test('清宵昙体闪避反击按显式分段获得 100% 倍率提升，不误伤相邻招式', () => {
  const damageIds = ['14130120040', '14130120050', '14130120060', '1413080010', '1413010010'];
  const base = settle(qingxiaoAssembly(damageIds));
  const added = addMechanism(qingxiaoAssembly(damageIds), {
    definitionId: 'qingxiao.illusion-dodge.multiplier',
    characterId: 1413,
  });
  assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
  if (!added.ok) return;
  const instanceId = 'qingxiao.illusion-dodge.multiplier:1413';
  assert.equal(settle(added.snapshot).totals.expected, base.totals.expected);
  const outside = selectMechanismEntries(added.snapshot, { instanceId, entryIds: ['round-1::cycle-h3'] });
  assert.equal(outside.ok, false);
  const selected = selectMechanismEntries(added.snapshot, {
    instanceId,
    entryIds: ['round-1::cycle-h0', 'round-1::cycle-h2'],
  });
  assert.equal(selected.ok, true, selected.ok ? '' : selected.issues.map(item => item.detail).join('; '));
  if (!selected.ok) return;
  const confirmed = confirmMechanismState(
    selected.snapshot,
    instanceId,
    '2026-12-15T00:00:00.000Z',
    '玩家明确：仅选择的昙体闪避反击分段享受解锁前倍率提升',
  );
  assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(item => item.detail).join('; '));
  if (!confirmed.ok) return;
  const report = settle(confirmed.snapshot);
  for (const [index, expected] of [
    [0, 2],
    [1, 1],
    [2, 2],
    [3, 1],
    [4, 1],
  ] as const) {
    assert.ok(Math.abs(qingxiaoRatio(base, report, index) - expected) < 0.02, `h${index}`);
  }
});

test('莫宁延奏递归对全队提供 25% 全伤害加深，未确认时不计入', () => {
  const moning = sanhuaCharacter();
  moning.id = 1209;
  moning.name = '莫宁';
  moning.element = '热熔';
  const entries = [qingxiaoEntry('illusion-a1', '普攻·昙体仙身'), qingxiaoEntry('tianjun', '重击·天钧荡煞·昙体仙身')];
  const snapshot = withSnapshot({ characters: [moning, qingxiaoCharacter()], entries });
  const base = settle(snapshot);
  const added = addMechanism(snapshot, { definitionId: 'moning.outro.all-damage', characterId: 1209 });
  assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
  if (!added.ok) return;
  assert.equal(settle(added.snapshot).totals.expected, base.totals.expected);
  const confirmed = confirmMechanismState(
    added.snapshot,
    'moning.outro.all-damage:1209',
    '2026-12-15T00:00:00.000Z',
    '玩家明确：受益角色处于莫宁延奏持续时间内',
  );
  assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(item => item.detail).join('; '));
  if (!confirmed.ok) return;
  const report = settle(confirmed.snapshot);
  for (const id of ['illusion-a1', 'tianjun']) {
    const before = base.entries.find(item => item.entryId === id)?.perHit?.expected ?? 0;
    const after = report.entries.find(item => item.entryId === id)?.perHit?.expected ?? 0;
    assert.ok(Math.abs(after / before - 1.25) < 0.01, String(after / before));
  }
});

test('达妮娅熵变强化攻击提升只作用于自身', () => {
  const built = assemblePlan({
    characters: [1211, 1413, 1209],
    rows: [],
    rotation: {
      cycle: {
        repeat: 1,
        durationSeconds: 25,
        hits: [
          { id: 'd', step: 'd', ownerId: 1211, damageId: '1211009001', hits: 1 },
          { id: 'q', step: 'q', ownerId: 1413, damageId: '1413080010', hits: 1 },
        ],
      },
    },
  }).result;
  if (!built.ok) throw Error(JSON.stringify(built.issues));
  const base = settle(built.snapshot);
  const added = addMechanism(built.snapshot, { definitionId: 'daniya.entropy-form.attack', characterId: 1211 });
  assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
  if (!added.ok) return;
  assert.equal(settle(added.snapshot).totals.expected, base.totals.expected);
  const confirmed = confirmMechanismState(
    added.snapshot,
    'daniya.entropy-form.attack:1211',
    '2026-12-15T00:00:00.000Z',
    '玩家明确：达妮娅处于熵变强化·幻灭之形',
  );
  assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(item => item.detail).join('; '));
  if (!confirmed.ok) return;
  const report = settle(confirmed.snapshot);
  const ratio = (id: string) => {
    const before = base.entries.find(item => item.entryId === id)?.perHit?.expected ?? 0;
    const after = report.entries.find(item => item.entryId === id)?.perHit?.expected ?? 0;
    return after / before;
  };
  assert.ok(ratio('round-1::cycle-d') > 1.1 && ratio('round-1::cycle-d') < 1.4, String(ratio('round-1::cycle-d')));
  assert.ok(Math.abs(ratio('round-1::cycle-q') - 1) < 1e-9, String(ratio('round-1::cycle-q')));
});

test('达妮娅延奏对受益角色提供 15% 或 40% 全伤害加深', () => {
  const base = settle(qingxiaoSnapshot());
  const daniya = sanhuaCharacter();
  daniya.id = 1211;
  daniya.name = '达妮娅';
  daniya.element = '热熔';
  const entries = [qingxiaoEntry('illusion-a1', '普攻·昙体仙身'), qingxiaoEntry('tianjun', '重击·天钧荡煞·昙体仙身')];
  const snapshot = withSnapshot({ characters: [daniya, qingxiaoCharacter()], entries });
  const added = addMechanism(snapshot, {
    definitionId: 'daniya.outro.all-damage',
    characterId: 1211,
    instanceId: 'daniya-outro',
  });
  assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
  if (!added.ok) return;
  const target = (targetCharacterIds: number[]) =>
    setMechanismTargets(added.snapshot, { instanceId: 'daniya-outro', targetCharacterIds });
  assert.equal(target([1211]).ok, false);
  assert.equal(target([1211, 1413]).ok, false);
  const next = target([1413]);
  if (!next.ok) throw Error(JSON.stringify(next.issues));
  const normal = confirmMechanismState(next.snapshot, 'daniya-outro');
  if (!normal.ok) throw Error(JSON.stringify(normal.issues));
  assert.ok(
    Math.abs(
      (settle(normal.snapshot).entries[0].perHit?.expected ?? 0) / (base.entries[0].perHit?.expected ?? 1) - 1.15,
    ) < 0.01,
  );
  const selected = selectMechanismEntries(next.snapshot, {
    instanceId: 'daniya-outro',
    entryIds: ['illusion-a1'],
  });
  assert.equal(selected.ok, true, selected.ok ? '' : selected.issues.map(item => item.detail).join('; '));
  if (!selected.ok) return;
  const enhanced = setMechanismParameter(selected.snapshot, {
    mechanism: '未竟的谎言全伤害加深',
    parameter: '附加偏移后',
    value: 1,
  });
  assert.equal(enhanced.ok, true, enhanced.ok ? '' : enhanced.issues.map(item => item.detail).join('; '));
  if (!enhanced.ok) return;
  const confirmed = confirmMechanismState(
    enhanced.snapshot,
    'daniya-outro',
    '2026-12-14T00:00:00.000Z',
    '玩家明确：受益角色在持续时间内附加偏移并处于延奏覆盖',
  );
  assert.equal(confirmed.ok, true);
  if (!confirmed.ok) return;
  const report = settle(confirmed.snapshot);
  const ratio = (id: string) => {
    const before = base.entries.find(item => item.entryId === id)?.perHit?.expected ?? 0;
    const after = report.entries.find(item => item.entryId === id)?.perHit?.expected ?? 0;
    return after / before;
  };
  assert.ok(Math.abs(ratio('illusion-a1') - 1.4) < 0.01, String(ratio('illusion-a1')));
  assert.ok(Math.abs(ratio('tianjun') - 1) < 1e-9, String(ratio('tianjun')));
});

test('干涉响应按层数与增幅点数相乘提升最终伤害', () => {
  const base = settle(qingxiaoSnapshot());
  let snapshot = qingxiaoSnapshot();
  const added = addMechanism(snapshot, {
    definitionId: 'qingxiao.tune-response.final-damage',
    characterId: 1413,
  });
  assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
  if (!added.ok) return;
  snapshot = added.snapshot;
  for (const [parameter, value] of [
    ['干涉层数', 2],
    ['谐度破坏增幅', 10],
  ] as const) {
    const set = setMechanismParameter(snapshot, { mechanism: '干涉响应最终伤害', parameter, value });
    assert.equal(set.ok, true, set.ok ? '' : set.issues.map(item => item.detail).join('; '));
    if (!set.ok) return;
    snapshot = set.snapshot;
  }
  const confirmed = confirmMechanismState(
    snapshot,
    'qingxiao.tune-response.final-damage:1413',
    '2026-12-14T00:00:00.000Z',
    '玩家明确：目标有2层干涉，清宵有10点谐度破坏增幅',
  );
  assert.equal(confirmed.ok, true);
  if (!confirmed.ok) return;
  const report = settle(confirmed.snapshot);
  const before = base.entries.find(item => item.entryId === 'illusion-a1')?.perHit?.expected ?? 0;
  const after = report.entries.find(item => item.entryId === 'illusion-a1')?.perHit?.expected ?? 0;
  // 0.12% × 2 层 × 10 点 = 2.4%
  assert.ok(Math.abs(after / before - 1.024) < 0.002, String(after / before));
});

test('旧机制快照缺少条件字段时仍按原确认行为离线复算', () => {
  const character = qingxiaoCharacter();
  character.name = '清宵';
  const base = withSnapshot({
    characters: [character],
    entries: [
      entry({
        id: 'legacy-hit',
        ownerId: 1413,
        damageType: 0,
        canCrit: false,
        skill: { type: '共鸣回路', name: '无相心剑' },
        multiplier: { kind: 'rate_lv', values: [1000], index: 0, damageId: '1413080010' },
      }),
    ],
  });
  const baseExpected = settle(base).totals.expected;
  const added = addMechanism(base, { definitionId: 'qingxiao.heart-lock.deepen', characterId: 1413 });
  assert.equal(added.ok, true);
  if (!added.ok) return;
  const set = setMechanismParameter(added.snapshot, {
    mechanism: '心识锁定伤害加深',
    parameter: '心识锁定层数',
    value: 3,
  });
  assert.equal(set.ok, true);
  if (!set.ok) return;
  const confirmed = confirmMechanismState(
    set.snapshot,
    'qingxiao.heart-lock.deepen:1413',
    '2026-12-14T00:00:00.000Z',
    '玩家明确：目标当前有3层心识锁定',
  );
  assert.equal(confirmed.ok, true);
  if (!confirmed.ok) return;
  const currentExpected = settle(confirmed.snapshot).totals.expected;
  assert.ok(currentExpected > baseExpected);
  const legacy = structuredClone(confirmed.snapshot);
  delete legacy.mechanisms?.instances[0]?.condition;
  const restored = deserializeSnapshot(serializeSnapshot(legacy));
  assert.equal(restored.ok, true, restored.ok ? '' : restored.issues.map(item => item.detail).join('; '));
  if (!restored.ok) return;
  assert.equal(restored.snapshot.mechanisms?.instances[0]?.condition, undefined);
  assert.ok(Math.abs(settle(restored.snapshot).totals.expected - currentExpected) < 1e-6);
});

test('莫宁干涉标记按共鸣效率线性提升并封顶 40%', () => {
  const moning = sanhuaCharacter();
  moning.id = 1209;
  moning.name = '莫宁';
  moning.element = '热熔';
  const entries = [qingxiaoEntry('illusion-a1', '普攻·昙体仙身')];
  const base = settle(withSnapshot({ characters: [moning, qingxiaoCharacter()], entries }));
  const before = base.entries.find(item => item.entryId === 'illusion-a1')?.zones?.damageBonus ?? 0;

  const bonusGain = (value: number) => {
    const created = withSnapshot({ characters: [moning, qingxiaoCharacter()], entries });
    const added = addMechanism(created, {
      definitionId: 'moning.interference-mark.team-damage',
      characterId: 1209,
    });
    assert.equal(added.ok, true, added.ok ? '' : added.issues.map(item => item.detail).join('; '));
    if (!added.ok) return 0;
    const set = setMechanismParameter(added.snapshot, {
      mechanism: '干涉标记队伤提升',
      parameter: '共鸣效率',
      value,
    });
    assert.equal(set.ok, true, set.ok ? '' : set.issues.map(item => item.detail).join('; '));
    if (!set.ok) return 0;
    const confirmed = confirmMechanismState(
      set.snapshot,
      'moning.interference-mark.team-damage:1209',
      '2026-12-14T00:00:00.000Z',
      `玩家明确：目标处于干涉且莫宁共鸣效率为 ${value}%`,
    );
    assert.equal(confirmed.ok, true);
    if (!confirmed.ok) return 0;
    const report = settle(confirmed.snapshot);
    const after = report.entries.find(item => item.entryId === 'illusion-a1')?.zones?.damageBonus ?? 0;
    return after - before;
  };
  // 200% 共鸣效率：(200-100)×0.25% = 25%；300%：(300-100)×0.25% = 50%，封顶 40%。
  assert.ok(Math.abs(bonusGain(200) - 0.25) < 0.002, String(bonusGain(200)));
  assert.ok(Math.abs(bonusGain(300) - 0.4) < 0.002, String(bonusGain(300)));
});
