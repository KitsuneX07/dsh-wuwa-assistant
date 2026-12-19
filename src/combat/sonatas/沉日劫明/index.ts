// Nanoka 3.8 zh/sonata.json set 6. The literal five-piece description overrides unused parameters.
export function 沉日劫明(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 6,
    pieces,
    source: '沉日劫明',
    version: '1',
    dataVersion: '3.8',
    trigger: ['basicAttack', 'heavyAttack'],
    stat: 'havocBonus',
    value: 0.075,
    max: 4,
    seconds: 15,
  } as const;
}
