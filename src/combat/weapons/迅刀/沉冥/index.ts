// Nanoka 3.8 zh/weapon/21020107.json. Permanent attack bonus is in the panel.
import type { Equipment } from '../../../engine/equipment.ts';

export function 沉冥(rank: number): NonNullable<Equipment['weapon']> {
  const personal = [0.3, 0.375, 0.45, 0.525, 0.6][rank - 1];
  const team = [0.24, 0.3, 0.36, 0.42, 0.48][rank - 1];
  const alone = [0.4, 0.5, 0.6, 0.7, 0.8][rank - 1];
  if (personal === undefined || team === undefined || alone === undefined) throw new RangeError('weapon_rank');
  return {
    id: 21020107,
    source: '沉冥',
    version: '1',
    dataVersion: '3.8',
    rank,
    windowBuff: { source: '羁念', windows: ['羁念'], stat: 'electroBonus', value: team },
    effects: [
      { key: '囚雷困雨', trigger: ['gainUnison'], seconds: 30, stat: 'electroBonus', value: personal },
      {
        key: '羁念',
        trigger: ['gainUnison'],
        window: true,
        seconds: 30,
        closeWindow: { key: '怅念', scope: 'self' },
      },
      {
        key: '怅念',
        trigger: ['concertoConsumed'],
        concertoBelow: 100,
        window: true,
        seconds: 14,
        clearOnExit: true,
        stat: 'electroBonus',
        value: alone,
        closeWindow: { key: '羁念', scope: 'team' },
      },
    ],
  };
}
