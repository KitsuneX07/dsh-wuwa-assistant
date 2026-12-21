import type { Equipment } from '../../../engine/equipment.ts';

// Nanoka 3.8 zh/weapon/21010046.json. Permanent ATK belongs to the panel.
export function 驭冕铸雷之权(rank: number): NonNullable<Equipment['weapon']> {
  const heavy = [0.2, 0.25, 0.3, 0.35, 0.4][rank - 1];
  const ignore = [0.072, 0.084, 0.096, 0.108, 0.12][rank - 1];
  if (heavy === undefined || ignore === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21010046,
    source: '驭冕铸雷之权',
    rank,
    version: '1',
    dataVersion: '3.8',
    effects: [
      { key: '驭冕铸雷之权·重击', trigger: ['intro', 'resonanceSkill'], stat: 'heavyBonus', value: heavy, seconds: 15 },
      {
        key: '驭冕铸雷之权·护盾',
        trigger: ['shield'],
        appliesTo: 'heavy',
        stat: 'defenseIgnore',
        value: ignore,
        max: 5,
        seconds: 7,
        interval: 0.5,
      },
    ],
  };
}
