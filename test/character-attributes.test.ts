import assert from 'node:assert/strict';
import { test } from 'node:test';
import { panelAttributes } from '../src/client/character-attributes.ts';
import type { CharacterAttribute } from '../src/shared/protocol.ts';

const attribute = (name: string, value = '12.0%'): CharacterAttribute => ({ name, value });

test('keeps the resonator element damage and drops the other five', () => {
  const attributes = [
    attribute('生命', '16940'),
    attribute('攻击', '2169'),
    attribute('重击伤害加成', '17.3%'),
    attribute('冷凝伤害加成'),
    attribute('热熔伤害加成', '82.0%'),
    attribute('导电伤害加成'),
    attribute('气动伤害加成'),
    attribute('衍射伤害加成'),
    attribute('湮灭伤害加成'),
  ];
  assert.deepEqual(
    panelAttributes({ element: { id: 3, name: '热熔' }, attributes }).map(item => item.name),
    ['生命', '攻击', '重击伤害加成', '热熔伤害加成'],
  );
});

test('keeps non-element damage rows for every element', () => {
  const attributes = [
    attribute('共鸣解放伤害加成', '29.6%'),
    attribute('暴击伤害', '277.4%'),
    attribute('衍射伤害加成', '82.0%'),
  ];
  assert.deepEqual(
    panelAttributes({ element: { id: 6, name: '湮灭' }, attributes }).map(item => item.name),
    ['共鸣解放伤害加成', '暴击伤害'],
  );
});

test('keeps stats when the element has no matching row', () => {
  const attributes = [attribute('生命', '10000'), attribute('热熔伤害加成')];
  assert.deepEqual(
    panelAttributes({ element: { id: 99, name: '未知' }, attributes }).map(item => item.name),
    ['生命'],
  );
});
