// Nanoka 3.8 zh/weapon/21050036.json. Permanent HP is included in the panel.
import type { Equipment } from '../../../engine/equipment.ts';

export function 星序协响(rank: number): NonNullable<Equipment['weapon']> {
  const value = [0.14, 0.175, 0.21, 0.245, 0.28][rank - 1];
  if (value === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21050036,
    source: '星序协响',
    rank,
    version: '1',
    dataVersion: '3.8',
    onSkillHeal: { source: '星序协响', scope: 'team', stat: 'attackPercent', value, seconds: 30, uniqueTeam: true },
  };
}
