import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Character } from '../../shared/protocol.ts';
import { prepareCombatant } from '../builds/combatant.ts';
import { preparePanel } from '../builds/panel.ts';

const character: Character = {
  id: 1604,
  name: '漂泊者',
  level: 90,
  breach: 6,
  starLevel: 5,
  element: { id: 6, name: '湮灭' },
  weaponType: { id: 1, name: '长刃' },
  chainUnlocked: 0,
  chains: [],
  skillBreakList: [],
  skills: [],
  attributes: [],
  echoes: { cost: 0, items: [] },
};

const cases = [
  [21010045, '源能机锋', '攻击', [12, 15, 18, 21, 24]],
  [21010015, '浩境粼光', '共鸣效率', [12.8, 16, 19.2, 22.4, 25.6]],
  [21020045, '镭射切变', '攻击', [12, 15, 18, 21, 24]],
  [21030045, '相位涟漪', '攻击', [12, 15, 18, 21, 24]],
  [21030015, '停驻之烟', '共鸣效率', [12.8, 16, 19.2, 22.4, 25.6]],
  [21040015, '擎渊怒涛', '共鸣效率', [12.8, 16, 19.2, 22.4, 25.6]],
  [21040045, '脉冲协臂', '攻击', [12, 15, 18, 21, 24]],
  [21050045, '玻色星仪', '攻击', [12, 15, 18, 21, 24]],
  [21050015, '漪澜浮录', '共鸣效率', [12.8, 16, 19.2, 22.4, 25.6]],
] as const;

test('九把武器常驻被动按精炼进入面板，条件部分由模型覆盖并移出未计入项', () => {
  for (const [id, name, stat, values] of cases) {
    for (const rank of [1, 2, 3, 4, 5]) {
      const build: Character = {
        ...character,
        weapon: {
          id,
          name,
          typeId: 1,
          starLevel: 5,
          level: 90,
          breach: 6,
          resonanceLevel: rank,
          mainStats: [],
        },
      };
      const panel = preparePanel(build);
      assert.deepEqual(panel.gaps, []);
      assert.ok(
        panel.contributions.some(
          entry => entry.source === 'weapon_passive' && entry.stat === stat && entry.value === values[rank - 1],
        ),
        `${name} rank ${rank}`,
      );
      assert.ok(panel.excluded.includes('weapon_conditional'));
      const prepared = prepareCombatant(build, { enemyLevel: 100 });
      assert.equal(prepared.equipment.weapon?.id, id);
      assert.ok(!prepared.panel.excluded.includes('weapon_conditional'));
    }
  }
});
