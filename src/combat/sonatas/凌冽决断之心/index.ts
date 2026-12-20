// Nanoka 3.8 zh/sonata.json set 10. The panel owns the two-piece skill damage bonus.
export function 凌冽决断之心(pieces: number) {
  if (pieces < 5) return;
  return {
    id: 10,
    source: '凌冽决断之心',
    version: '1',
    dataVersion: '3.8',
    pieces,
    effects: [
      { key: '凌冽决断之心·冷凝', trigger: ['resonanceSkill'], stat: 'glacioBonus', value: 0.225, seconds: 15 },
      {
        key: '凌冽决断之心·共鸣技能',
        trigger: ['liberation'],
        stat: 'resonanceSkillBonus',
        value: 0.18,
        max: 2,
        seconds: 5,
      },
    ],
  } as const;
}
