// Nanoka 3.8 zh/sonata.json set 38. Two-piece healing bonus is in the panel.
import type { Equipment } from '../../engine/equipment.ts';

export function 茜染怀想之花(pieces: number): Equipment['sonata'] {
  if (pieces < 5) return;
  return {
    id: 38,
    source: '茜染怀想之花',
    version: '1',
    dataVersion: '3.8',
    pieces,
    windowBuff: { source: '茜染怀想之花', windows: ['茜染怀想之花'], stat: 'attackPercent', value: 0.1 },
    effects: [
      {
        key: '茜染怀想之花',
        trigger: ['heal'],
        window: true,
        seconds: 30,
        onPartyUnison: { source: '茜染怀想之花·同奏', stat: 'attackPercent', value: 0.15 },
      },
    ],
  };
}
