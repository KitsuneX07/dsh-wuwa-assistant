// Nanoka 3.8 zh/sonata.json set 3. The panel owns the two-piece bonus.
export function 彻空冥雷(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 3,
    source: '彻空冥雷',
    pieces,
    version: '1',
    dataVersion: '3.8',
    trigger: ['heavyAttack', 'resonanceSkill'],
    stat: 'electroBonus',
    value: 0.15,
    max: 2,
    seconds: 15,
    independentStacks: true,
  } as const;
}
