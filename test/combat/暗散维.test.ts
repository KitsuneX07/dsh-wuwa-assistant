import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replay } from './暗散维.ts';

const max = { 1102: 100, 1503: 175, 1604: 125 } as const;

test('截图三轮按显式交接执行，四轮均伤与修正后算例一致', () => {
  const rounds = replay();
  assert.equal(rounds.length, 3);
  for (const round of rounds) {
    assert.ok(round.damage[1604] > round.damage[1102]);
    assert.equal(round.intros, 2);
    assert.equal('gaps' in round, false);
  }
  const four = replay({ rounds: 4, rover: 'video' });
  assert.deepEqual(
    four.map(r => r.name),
    ['启动', '循环一', '循环二', '循环一'],
  );
  const average = four.reduce((sum, r) => sum + r.total, 0) / 4;
  // 取消共鸣检查只改资源口径；无归的谬误按生命上限计伤后不再叠入队伍攻击百分比。
  assert.ok(Math.abs(average - 784396.8) < 1);
  assert.ok(Math.abs(average / 964663 - 1) < 0.3);
});

test('回放不再接受已删除的严格模式选项', () => {
  assert.throws(() => replay({ strict: true } as never), /invalid_options/);
  assert.throws(() => replay({ diagnostics: true } as never), /invalid_options/);
  assert.throws(() => replay({ rounds: 5 }), /invalid_rounds/);
});

test('每轮给出可取数的回能台账与资源快照', () => {
  for (const round of replay()) {
    for (const id of [1102, 1503, 1604] as const) {
      const ledger = round.energy[id];
      assert.equal(typeof ledger.start, 'number');
      assert.equal(typeof ledger.end, 'number');
      assert.ok(ledger.entries.every(e => e.resource === 'resonance' && e.after >= 0 && e.after <= max[id]));
      // 台账自洽：上一条的 after 就是下一条的 before。
      for (const [index, entry] of ledger.entries.entries())
        if (index) assert.equal(entry.before, ledger.entries[index - 1].after);
    }
    // 暗主每轮一次解放，标称消耗保持 125。
    const costs = round.energy[1604].entries.filter(e => e.kind === 'cost');
    assert.equal(costs.length, 1);
    assert.equal(costs[0].nominal, 125);
    assert.equal(costs[0].source, 'cost:临渊死寂');
  }
});

test('台账区分可乘效率的命中回能与固定回复，并保留溢出', () => {
  const [start] = replay();
  const hits = start.energy[1604].entries.filter(e => e.kind === 'hit');
  assert.ok(hits.length > 0);
  assert.ok(
    hits.every(
      e =>
        e.base !== undefined &&
        e.efficiency !== undefined &&
        (e.source.startsWith('hit:') || e.source.startsWith('echo:')),
    ),
  );
  const fixed = start.energy[1102].entries.filter(e => e.kind === 'fixed');
  assert.ok(fixed.length > 0);
  assert.ok(fixed.every(e => e.efficiency === undefined && e.base !== undefined));
  assert.ok(start.energy[1102].entries.some(e => e.source === 'fixed:焦瞑冻土'));
  assert.ok(start.energy[1102].entries.some(e => e.source === 'fixed:无常凶鹭'));
  // 维里奈开场满能，溢出量仍然记录。
  assert.ok(start.energy[1503].entries.some(e => (e.overflow ?? 0) > 0));
});
test('暗散维默认使用暗主标准模板，视频练度显式对照', () => {
  const [r] = replay();
  const hit = r.details.flatMap(d => d.hits).find(h => h.event.action === '化刹');
  assert.ok(hit && Math.abs(hit.input.critRate - 0.698) < 1e-10);
  const gain = r.energy[1604].entries.find(e => e.kind === 'hit');
  assert.ok(gain?.efficiency !== undefined && Math.abs(gain.efficiency - 1.128) < 1e-10);
  assert.notEqual(r.total, replay({ rover: 'video' })[0].total);
});
