// Nanoka 3.8 zh/weapon/21050056.json. Permanent ATK is included in the panel.
import type { Equipment } from '../../../engine/equipment.ts';

export function 海的呢喃(rank: number): NonNullable<Equipment['weapon']> {
  const basic = [0.4, 0.5, 0.6, 0.7, 0.8][rank - 1];
  const resistance = [0.12, 0.15, 0.18, 0.21, 0.24][rank - 1];
  if (basic === undefined || resistance === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21050056,
    source: '海的呢喃',
    version: '1',
    dataVersion: '3.8',
    rank,
    effects: [
      { key: '柔软的梦·前置', trigger: ['intro', 'basicAttack'], window: true, seconds: 10, clearOnExit: true },
      {
        key: '柔软的梦',
        trigger: ['echoCast'],
        requiresWindow: '柔软的梦·前置',
        distinctCasts: true,
        interval: 10,
        seconds: 10,
        max: 2,
        clearOnExit: true,
        stats: [{ stat: 'basicBonus', value: basic, perStack: false }],
        atMax: [{ stat: 'havocResistance', value: -resistance }],
      },
    ],
  };
}
