import type { Equipment } from '../../../engine/equipment.ts';

// Nanoka 3.8 zh/weapon/21020056.json. The permanent HP percentage belongs to the panel.
export function 不屈命定之冠(rank: number): NonNullable<Equipment['weapon']> {
  const ignore = [0.08, 0.1, 0.12, 0.14, 0.16][rank - 1];
  const deepen = [0.2, 0.25, 0.3, 0.35, 0.4][rank - 1];
  if (ignore === undefined || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  const window = '不屈命定之冠·无视防御';
  return {
    id: 21020056,
    source: '不屈命定之冠',
    version: '1',
    dataVersion: '3.8',
    rank,
    effects: [
      {
        key: window,
        trigger: ['intro', 'basicAttack'],
        window: true,
        stat: 'defenseIgnore',
        value: ignore,
        seconds: 15,
      },
      {
        key: '不屈命定之冠·加深',
        passive: true,
        requiresWindow: window,
        minErosionStacks: 1,
        stat: 'amplification',
        value: deepen,
      },
    ],
  };
}
