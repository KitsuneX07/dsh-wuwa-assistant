// Nanoka 3.8 zh/sonata.json set 2. The panel owns the two-piece bonus.
export function 熔山裂谷(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 2,
    source: '熔山裂谷',
    pieces,
    version: '1',
    dataVersion: '3.8',
    trigger: ['resonanceSkill'],
    stat: 'fusionBonus',
    value: 0.3,
    max: 1,
    seconds: 15,
  } as const;
}
