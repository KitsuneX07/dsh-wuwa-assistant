// Nanoka 3.8 zh/weapon/21020046.json.
import type { Equipment } from '../../../engine/equipment.ts';

export function 血誓盟约(rank: number): NonNullable<Equipment['weapon']> {
  const value = [0.1, 0.14, 0.18, 0.22, 0.26][rank - 1];
  if (value === undefined || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  return {
    id: 21020046,
    source: '血誓盟约',
    version: '1',
    dataVersion: '3.8',
    rank,
    onHeal: { source: '血誓盟约·治疗', stat: 'resonanceSkillBonus', value, seconds: 6, scope: 'self' },
    onActionCast: {
      characters: [1406, 1408],
      actions: ['缥缈无相第一段', '缥缈无相第二段'],
      buff: { source: '血誓盟约·缥缈无相', stat: 'aeroAmplification', value, seconds: 30, scope: 'active' },
    },
  };
}
