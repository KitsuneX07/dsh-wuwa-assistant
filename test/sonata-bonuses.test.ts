import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeSonataTiers, permanentSonataBonuses } from '../src/client/effects/sonata-bonuses.ts';
import type { CharacterEcho } from '../src/shared/protocol.ts';

function echo(id: number, sonataId: number): CharacterEcho {
  return {
    id,
    name: `echo ${id}`,
    cost: 1,
    quality: 5,
    level: 0,
    mainStats: [],
    subStats: [],
    sonata: { id: sonataId, name: `set ${sonataId}`, pieces: 0 },
  };
}

test('counts every equipped echo toward a sonata set', () => {
  const duplicated = [echo(101, 9), echo(101, 9)];
  assert.deepEqual(
    activeSonataTiers(duplicated).map(entry => [entry.set.id, entry.pieceCount, entry.tier.pieces]),
    [[9, 2, 2]],
  );
  assert.deepEqual(permanentSonataBonuses(duplicated, '热熔'), [{ key: 'atkPercent', amount: 10 }]);

  const filled = [...duplicated, echo(102, 9)];
  assert.deepEqual(
    activeSonataTiers(filled).map(entry => [entry.set.id, entry.pieceCount, entry.tier.pieces]),
    [[9, 3, 2]],
  );
  assert.deepEqual(permanentSonataBonuses(filled, '热熔'), [{ key: 'atkPercent', amount: 10 }]);
});

test('activates a five-piece tier with five equipped pieces', () => {
  const five = [1, 2, 3, 4, 5].map(id => echo(id, 14));
  assert.deepEqual(permanentSonataBonuses(five, '热熔'), [
    { key: 'energyRegen', amount: 10 },
    { key: 'atkPercent', amount: 15 },
  ]);

  const duplicated = [...five.slice(0, 4), echo(1, 14)];
  assert.deepEqual(permanentSonataBonuses(duplicated, '热熔'), [
    { key: 'energyRegen', amount: 10 },
    { key: 'atkPercent', amount: 15 },
  ]);
});

test('leaves triggered effects out of the permanent totals', () => {
  const fiveFrost = [1, 2, 3, 4, 5].map(id => echo(id, 1));
  assert.deepEqual(permanentSonataBonuses(fiveFrost, '冷凝'), [{ key: 'elementDmg', amount: 10 }]);
  assert.deepEqual(permanentSonataBonuses(fiveFrost, '热熔'), []);
});

test('activates a zero-energy set only for a resonator with no energy cap', () => {
  const threeDreams = [1, 2, 3].map(id => echo(id, 19));
  assert.deepEqual(permanentSonataBonuses(threeDreams, '湮灭'), []);
  for (const id of [1109, 1608]) {
    assert.deepEqual(permanentSonataBonuses(threeDreams, '湮灭', { id }), [{ key: 'critRate', amount: 20 }]);
  }
  assert.deepEqual(permanentSonataBonuses(threeDreams, '湮灭', { id: 1102 }), []);
});

test('adds the five-piece all-element bonus at 250 resonance efficiency', () => {
  const five = [1, 2, 3, 4, 5].map(id => echo(id, 14));
  assert.deepEqual(permanentSonataBonuses(five, '热熔', { resonanceEfficiency: 249.9 }), [
    { key: 'energyRegen', amount: 10 },
    { key: 'atkPercent', amount: 15 },
  ]);
  assert.deepEqual(permanentSonataBonuses(five, '热熔', { resonanceEfficiency: 250 }), [
    { key: 'energyRegen', amount: 10 },
    { key: 'atkPercent', amount: 15 },
    { key: 'elementDmg', amount: 30 },
  ]);
  assert.deepEqual(permanentSonataBonuses(five, '湮灭', { resonanceEfficiency: 300 }), [
    { key: 'energyRegen', amount: 10 },
    { key: 'atkPercent', amount: 15 },
    { key: 'elementDmg', amount: 30 },
  ]);
});

test('counts 3+2 and 1+2+2 combinations per set', () => {
  const threeTwo = [echo(1, 20), echo(2, 20), echo(3, 20), echo(4, 9), echo(5, 9)];
  assert.deepEqual(permanentSonataBonuses(threeTwo, '热熔'), [{ key: 'atkPercent', amount: 10 }]);

  const oneTwoTwo = [echo(6, 32), echo(7, 8), echo(8, 8), echo(9, 9), echo(10, 9)];
  assert.deepEqual(permanentSonataBonuses(oneTwoTwo, '热熔'), [
    { key: 'energyRegen', amount: 10 },
    { key: 'atkPercent', amount: 10 },
  ]);
});

test('stacks matching element bonuses and drops other elements', () => {
  const items = [echo(1, 2), echo(2, 2), echo(3, 18), echo(4, 18)];
  assert.deepEqual(permanentSonataBonuses(items, '热熔'), [
    { key: 'elementDmg', amount: 10 },
    { key: 'elementDmg', amount: 10 },
  ]);
  assert.deepEqual(permanentSonataBonuses(items, '冷凝'), []);
});
