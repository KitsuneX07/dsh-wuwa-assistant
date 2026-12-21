// Nanoka 3.8 zh/weapon/21050116.json. Permanent all-element bonus is in the panel.
import type { Equipment } from '../../../engine/equipment.ts';

export function 玉阙玄华(rank: number): NonNullable<Equipment['weapon']> {
  const amplification = [0.36, 0.45, 0.54, 0.63, 0.72][rank - 1];
  const resistance = [0.1, 0.135, 0.17, 0.205, 0.24][rank - 1];
  const electro = [0.3, 0.375, 0.45, 0.525, 0.6][rank - 1];
  if (amplification === undefined || resistance === undefined || electro === undefined)
    throw new RangeError('weapon_rank');
  return {
    id: 21050116,
    source: '玉阙玄华',
    version: '1',
    dataVersion: '3.8',
    rank,
    effects: [
      {
        key: '百巧琢锋',
        trigger: ['applyNegativeStatus', 'respondUnison'],
        appliedStatus: '电磁效应',
        window: true,
        seconds: 30,
        interval: 0.1,
        hitTiming: true,
        appliesTo: 'resonanceSkill',
        stats: [
          { stat: 'amplification', value: amplification },
          { stat: 'electroResistance', value: -resistance },
        ],
      },
      {
        key: '百巧琢锋·电磁',
        passive: true,
        requiresWindow: '百巧琢锋',
        activeOnly: true,
        stat: 'electroFlareAmplification',
        value: electro,
      },
    ],
  };
}
