// Nanoka 3.8 zh/weapon/21030076.json. Permanent HP bonus is in the panel.
import type { Equipment } from '../../../engine/equipment.ts';

export function 安魂(rank: number): NonNullable<Equipment['weapon']> {
  const attack = [0.16, 0.2, 0.24, 0.28, 0.32][rank - 1];
  const echo = [0.24, 0.3, 0.36, 0.42, 0.48][rank - 1];
  if (attack === undefined || echo === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21030076,
    source: '安魂',
    version: '1',
    dataVersion: '3.8',
    rank,
    effects: [
      {
        key: '落梦归魂',
        trigger: ['heal'],
        healDamageType: 'heavy',
        window: true,
        seconds: 30,
        onPartyUnison: { source: '安魂·同奏', stat: 'attackPercent', value: attack, seconds: 30 },
        onTriggerBuffs: [
          { source: '落梦归魂', stat: 'echoBonus', scope: 'active', value: echo, uniqueTeam: true, seconds: 30 },
        ],
      },
    ],
  };
}
