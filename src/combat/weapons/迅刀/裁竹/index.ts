// Nanoka 3.8 zh/weapon/21020066.json. Permanent ATK is included in the panel.
import type { Equipment } from '../../../engine/equipment.ts';

export function 裁竹(rank: number): NonNullable<Equipment['weapon']> {
  const heavy = [0.3, 0.375, 0.45, 0.525, 0.6][rank - 1];
  const echo = [0.2, 0.25, 0.3, 0.35, 0.4][rank - 1];
  if (heavy === undefined || echo === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21020066,
    source: '裁竹',
    version: '1',
    dataVersion: '3.8',
    rank,
    effects: [
      {
        key: '解竹·前置',
        trigger: ['intro', 'basicAttack'],
        excludeCounter: true,
        window: true,
        seconds: 10,
        clearOnExit: true,
      },
      {
        key: '解竹',
        trigger: ['echoCast'],
        requiresWindow: '解竹·前置',
        distinctCasts: true,
        interval: 10,
        seconds: 12,
        max: 2,
        clearOnExit: true,
        stat: 'heavyBonus',
        value: heavy,
      },
      {
        trigger: ['intro'],
        onTriggerBuffs: [
          { source: '裁竹·人定', scope: 'team', stat: 'echoBonus', value: echo, seconds: 30, uniqueTeam: true },
        ],
      },
    ],
  };
}
