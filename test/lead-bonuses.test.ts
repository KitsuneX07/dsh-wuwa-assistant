import assert from 'node:assert/strict';
import { test } from 'node:test';
import { permanentLeadBonuses } from '../src/shared/effects/lead-bonuses.ts';
import { permanentSonataBonuses } from '../src/shared/effects/sonata-bonuses.ts';
import type { CharacterEcho } from '../src/shared/protocol.ts';

function echo(id: number, sonataId?: number, slot?: number): CharacterEcho {
  const item: CharacterEcho = {
    id,
    name: `echo ${id}`,
    cost: 1,
    quality: 5,
    level: 0,
    mainStats: [],
    subStats: [],
  };
  if (sonataId) item.sonata = { id: sonataId, name: `set ${sonataId}`, pieces: 0 };
  if (slot !== undefined) item.slot = slot;
  return item;
}

test('reads the permanent stats of the first-slot echo only', () => {
  assert.deepEqual(permanentLeadBonuses([echo(6000082, undefined, 0)], '湮灭'), [
    { key: 'elementDmg', amount: 12 },
    { key: 'basicDmg', amount: 12 },
  ]);

  const second = [echo(1, undefined, 0), echo(6000082, undefined, 1)];
  assert.deepEqual(permanentLeadBonuses(second, '湮灭'), []);

  const first = [echo(6000082, undefined, 0), echo(1, undefined, 1)];
  assert.equal(permanentLeadBonuses(first, '湮灭').length, 2);
});

test('does not guess a lead effect when the original slot is unknown', () => {
  assert.deepEqual(permanentLeadBonuses([echo(6000082)], '湮灭'), []);
  assert.deepEqual(permanentLeadBonuses([echo(1, undefined, 1), echo(6000082, undefined, 2)], '湮灭'), []);
});

test('keeps the saved order for an old full five-echo roster', () => {
  const legacy = [echo(6000082), echo(1), echo(2), echo(3), echo(4)];
  assert.equal(permanentLeadBonuses(legacy, '湮灭').length, 2);
  assert.deepEqual(permanentLeadBonuses(legacy.slice(0, 4), '湮灭'), []);
});

test('matches a lead effect by name when its id differs', () => {
  const hecate = echo(999999, undefined, 0);
  hecate.name = '梦魇·赫卡忒';
  assert.deepEqual(permanentLeadBonuses([hecate], '湮灭'), [{ key: 'elementDmg', amount: 12 }]);
});

test('keeps element filtering and both elements on a two-element echo', () => {
  const lorelei = [echo(6000082, undefined, 0)];
  assert.deepEqual(permanentLeadBonuses(lorelei, '热熔'), [{ key: 'basicDmg', amount: 12 }]);

  const kelpie = [echo(6000113, undefined, 0)];
  assert.deepEqual(permanentLeadBonuses(kelpie, '冷凝'), [{ key: 'elementDmg', amount: 12 }]);
  assert.deepEqual(permanentLeadBonuses(kelpie, '气动'), [{ key: 'elementDmg', amount: 12 }]);
  assert.deepEqual(permanentLeadBonuses(kelpie, '热熔'), []);
});

test('drops conditional and character-specific lead effects', () => {
  assert.deepEqual(permanentLeadBonuses([echo(6000191, undefined, 0)], '热熔'), []);

  const fleurdelys = [echo(6000106, undefined, 0)];
  assert.deepEqual(permanentLeadBonuses(fleurdelys, '气动'), [{ key: 'elementDmg', amount: 10 }]);

  const tianyan = [echo(6000225, undefined, 0)];
  assert.deepEqual(permanentLeadBonuses(tianyan, '导电'), [{ key: 'elementDmg', amount: 10 }]);
});

test('applies character-restricted lead effects', () => {
  const aemeath = [echo(6000191, undefined, 0)];
  assert.deepEqual(permanentLeadBonuses(aemeath, '热熔', { name: '爱弥斯' }), [
    { key: 'resonanceLiberationDmg', amount: 25 },
  ]);
  assert.deepEqual(permanentLeadBonuses(aemeath, '热熔', { name: '弗洛洛' }), []);

  const adam = [echo(6000201, undefined, 0)];
  assert.deepEqual(permanentLeadBonuses(adam, '湮灭', { name: '露西' }), [{ key: 'critRate', amount: 15 }]);
  assert.deepEqual(permanentLeadBonuses(adam, '湮灭', { name: '丽贝卡' }), [{ key: 'critRate', amount: 15 }]);
  assert.deepEqual(permanentLeadBonuses(adam, '湮灭', { name: '弗洛洛' }), []);

  const fleur = [echo(6000106, undefined, 0)];
  assert.deepEqual(permanentLeadBonuses(fleur, '气动', { name: '漂泊者·气动' }), [
    { key: 'elementDmg', amount: 10 },
    { key: 'elementDmg', amount: 10 },
  ]);
  assert.deepEqual(permanentLeadBonuses(fleur, '气动', { name: '卡提希娅' }), [
    { key: 'elementDmg', amount: 10 },
    { key: 'elementDmg', amount: 10 },
  ]);
  assert.deepEqual(permanentLeadBonuses(fleur, '气动', { name: '弗洛洛' }), [{ key: 'elementDmg', amount: 10 }]);
});

test('combines Frolova set and lead bonuses', () => {
  const items = [echo(6000115, 19, 0), echo(1, 19, 1), echo(2, 19, 2), echo(3, 6, 3), echo(4, 6, 4)];
  const bonuses = [...permanentSonataBonuses(items, '湮灭', { id: 1608 }), ...permanentLeadBonuses(items, '湮灭')];
  assert.deepEqual(bonuses, [
    { key: 'critRate', amount: 20 },
    { key: 'elementDmg', amount: 10 },
    { key: 'elementDmg', amount: 12 },
  ]);
});

test('combines a lead bonus with its sonata set bonus', () => {
  const items = [echo(6000076, undefined, 0), echo(1, 9, 1), echo(2, 9, 2)];
  const bonuses = [...permanentSonataBonuses(items, '冷凝'), ...permanentLeadBonuses(items, '冷凝')];
  assert.deepEqual(bonuses, [
    { key: 'atkPercent', amount: 10 },
    { key: 'elementDmg', amount: 12 },
  ]);
});
