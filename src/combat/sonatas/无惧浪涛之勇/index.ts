// Nanoka 3.8 zh/sonata.json set 14. Panel owns 2pc efficiency and 5pc static attack.
export function 无惧浪涛之勇(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 14,
    source: '无惧浪涛之勇',
    version: '1',
    dataVersion: '3.8',
    pieces,
    passive: true,
    energyRegenAtLeast: 2.5,
    stat: 'damageBonus',
    value: 0.3,
  } as const;
}
