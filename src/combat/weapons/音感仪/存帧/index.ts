import type { Equipment } from '../../../engine/equipment.ts';

// Nanoka 3.8 zh/weapon/21050086.json. Permanent attack is included in the panel.
export function 存帧(rank: number): NonNullable<Equipment['weapon']> {
  const glacio = [0.3, 0.375, 0.45, 0.525, 0.6][rank - 1];
  const attack = [0.24, 0.3, 0.36, 0.42, 0.48][rank - 1];
  if (glacio === undefined || attack === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21050086,
    rank,
    source: '存帧',
    version: '1',
    dataVersion: '3.8',
    trigger: ['applyNegativeStatus'],
    appliedStatus: '霜渐效应',
    stat: 'glacioBonus',
    value: glacio,
    seconds: 12,
    onTriggerBuffs: [
      { source: '存帧·光殉', stat: 'attackPercent', value: attack, scope: 'team', seconds: 30, uniqueTeam: true },
    ],
  };
}
