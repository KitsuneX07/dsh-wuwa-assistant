import type { Equipment } from '../../../engine/equipment.ts';

// Nanoka 3.8 zh/weapon/21030036.json. Permanent attack is already credited by the panel.
export function 光影双生(rank: number): NonNullable<Equipment['weapon']> {
  const amplification = [0.24, 0.3, 0.36, 0.42, 0.48][rank - 1];
  const defenseIgnore = [0.08, 0.1, 0.12, 0.14, 0.16][rank - 1];
  if (amplification === undefined || !Number.isInteger(rank)) throw new RangeError('weapon_rank');
  const heavy = '光影双生·重击加深';
  const echo = '光影双生·声骸加深';
  return {
    id: 21030036,
    source: '光影双生',
    version: '1',
    dataVersion: '3.8',
    rank,
    effects: [
      {
        key: heavy,
        hitTypes: ['echo'],
        appliesTo: 'heavy',
        stat: 'amplification',
        value: amplification,
        seconds: 6,
        window: true,
      },
      {
        key: echo,
        hitTypes: ['heavy'],
        appliesTo: 'echo',
        stat: 'amplification',
        value: amplification,
        seconds: 6,
        window: true,
      },
      {
        key: '光影双生·无视防御',
        passive: true,
        requiresWindow: [heavy, echo],
        stat: 'defenseIgnore',
        value: defenseIgnore,
      },
    ],
  };
}
