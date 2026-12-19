import assert from 'node:assert/strict';
import { test } from 'node:test';
import { replay } from './忌莫维.ts';

test('忌莫维教学轴五套 120 秒，固定配装、输入和高天触发假设，仅改变破阵之枪的段内间隔', () => {
  const compressed = replay({ timed: false });
  const timed = replay();
  assert.deepEqual(compressed.shots, [32, 40, 42, 42, 42]);
  assert.deepEqual(timed.shots, [56, 64, 66, 66, 66]);
  assert.equal(timed.last, 117.55);
  assert.equal(Math.round(compressed.dps), 45780);
  assert.equal(Math.round(timed.dps), 49207);
  assert.equal(timed.totals[0], compressed.totals[0]);
  assert.ok(timed.totals[1] > compressed.totals[1]);
  assert.ok(timed.totals[2] > compressed.totals[2]);
});
